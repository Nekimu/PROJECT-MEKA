"""T-111 (H-D): revocar en caliente (permisos pendientes y WebSocket) y ritmo por cliente."""

import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from server.routes import events
from tests.test_clientes_permisos import (
    WAIT,
    answer,
    ask,
    background,
    confirmed,
    delete,
    git,
    wait_pending,
    with_hands,
)
from tests.test_scopes import ALL, make_app, token_for
from tests.test_server import AUTH, REMOTE

# ---------------------------------------------------------------------- revocación


def revoke(store):
    store.revoke("claude")


def lose_scope(store):
    store.set_scopes("claude", remove=["permisos:pedir", "manos:cambiar", "memoria:borrar"])


def rotate(store):
    store.rotate("claude")


@pytest.mark.parametrize("change", [revoke, lose_scope, rotate])
def test_aprobado_tras_perder_el_acceso_cuenta_como_no(tmp_path, change):
    app, engine, store = make_app(tmp_path)
    queue = engine.bus.subscribe()
    with TestClient(app) as client, background(engine) as start:
        response = start(ask, client, token_for(store, "claude"))
        [pending] = wait_pending(engine)
        change(store)
        answer(client, pending["id"])
        assert response.result(WAIT).json() == {"approved": False}
    assert confirmed(queue) == [False]


def test_heredado_revocado_con_permiso_pendiente(tmp_path):
    app, engine, store = make_app(tmp_path)
    queue = engine.bus.subscribe()
    with TestClient(app) as client, background(engine) as start:
        response = start(ask, client, REMOTE)
        [pending] = wait_pending(engine)
        store.revoke("remoto")
        answer(client, pending["id"])
        assert response.result(WAIT).json() == {"approved": False}
    assert confirmed(queue) == [False]


def test_ganar_un_scope_no_anula_lo_pendiente(tmp_path):
    app, engine, store = make_app(tmp_path)
    with TestClient(app) as client, background(engine) as start:
        response = start(ask, client, token_for(store, "claude", ["permisos:pedir"]))
        [pending] = wait_pending(engine)
        store.set_scopes("claude", add=["chat"])
        answer(client, pending["id"])
        assert response.result(WAIT).json() == {"approved": True}


@git
@pytest.mark.parametrize("change", [revoke, lose_scope])
def test_revocado_no_ejecuta_manos_ni_borra_memoria(tmp_path, change):
    app, engine, store = make_app(tmp_path)
    folder = with_hands(tmp_path, engine)
    engine.remember("111", "dato")
    claude = token_for(store, "claude")
    with TestClient(app) as client, background(engine) as start:
        hands = start(delete, client, claude)
        wait_pending(engine)
        memory = start(client.delete, "/v1/users/me/memories", headers=claude)
        pending = wait_pending(engine, 2)
        change(store)
        for item in pending:
            answer(client, item["id"])
        assert hands.result(WAIT).status_code == 403 and memory.result(WAIT).status_code == 403
        assert engine.memories("111") == ["dato"]
    assert (folder / "nota.txt").exists()


# ---------------------------------------------------------------------- WebSocket abierto


WARNED = ["avisos", "tareas:leer"]  # Los avisos de tareas piden los dos
REMINDER = {"id": 1, "title": "x", "text": "x", "remote": True}


def connected(engine, total):
    limit = time.monotonic() + WAIT
    while engine.bus.subscribers < total and time.monotonic() < limit:
        time.sleep(0.01)


@pytest.mark.parametrize("case", ["revocado", "sin_avisos", "heredado"])
def test_ws_abierto_se_cierra_antes_de_enviar(tmp_path, monkeypatch, case):
    monkeypatch.setattr(events, "REVALIDATE_SECONDS", WAIT * 10)  # Solo el control por envío
    app, engine, store = make_app(tmp_path)
    headers = REMOTE if case == "heredado" else token_for(store, "telegram", WARNED)
    with TestClient(app) as client, client.websocket_connect("/v1/events", headers=headers) as ws:
        connected(engine, 1)
        engine.bus.publish("reminder.due", **REMINDER)
        assert ws.receive_json()["type"] == "reminder.due"
        if case == "revocado":
            store.revoke("telegram")
        elif case == "sin_avisos":
            store.set_scopes("telegram", remove=["avisos"])
        else:
            store.revoke("remoto")
        engine.bus.publish("reminder.due", **REMINDER)
        with pytest.raises(WebSocketDisconnect) as error:
            ws.receive_json()
        assert error.value.code == 1008
        assert engine.bus.subscribers == 0


def test_ws_revocado_se_cierra_aunque_no_haya_eventos_y_la_isla_sigue(tmp_path, monkeypatch):
    monkeypatch.setattr(events, "REVALIDATE_SECONDS", 0.05)
    app, engine, store = make_app(tmp_path)
    headers = token_for(store, "telegram", ["avisos"])
    with (
        TestClient(app) as client,
        client.websocket_connect("/v1/events", headers=AUTH) as island,
        client.websocket_connect("/v1/events", headers=headers) as ws,
    ):
        connected(engine, 2)
        store.revoke("telegram")
        with pytest.raises(WebSocketDisconnect) as error:
            ws.receive_json()
        assert error.value.code == 1008
        engine.bus.publish("message", text="hola", emotion="happy")
        while island.receive_json()["type"] != "message":
            pass


# ---------------------------------------------------------------------- ritmo por cliente


def test_el_limite_de_ritmo_es_por_cliente_y_cambia_en_caliente(tmp_path):
    app, _, store = make_app(tmp_path, limits={"rate_per_min_remote": 1})
    claude, telegram = token_for(store, "claude", ALL), token_for(store, "telegram", ALL)

    def post(client, headers, session):
        return client.post(f"/v1/sessions/{session}/private", headers=headers).status_code

    with TestClient(app) as client:
        assert post(client, claude, "remote:claude") == 200
        assert post(client, claude, "remote:claude") == 429
        assert post(client, telegram, "telegram:1") == 200
        assert post(client, REMOTE, "mcp") == 200
        assert post(client, AUTH, "ws:pet") == 200
        store.set_limits("claude", requests_per_min=3)
        assert post(client, claude, "remote:claude") == 200
        assert post(client, claude, "remote:claude") == 200
        assert post(client, claude, "remote:claude") == 429


# ---------------------------------------------------------------------- avisos de tareas


NUDGE = {"text": "todo", "kind": "tasks", "tasks": 1, "overdue": 0, "notifications": 0,
         "remote": True, "shareable": "público"}  # fmt: skip


def spy_views(monkeypatch) -> list:
    """Lo que el socket decide enviar de cada evento (None = nada)."""
    seen, original = [], events.remote_view

    def view(message, **kwargs):
        seen.append(original(message, **kwargs))
        return seen[-1]

    monkeypatch.setattr(events, "remote_view", view)
    return seen


def test_ws_con_avisos_sin_tareas_leer_no_recibe_tareas(tmp_path, monkeypatch):
    monkeypatch.setattr(events, "REVALIDATE_SECONDS", WAIT * 10)
    seen = spy_views(monkeypatch)
    app, engine, store = make_app(tmp_path)
    headers = token_for(store, "telegram", ["avisos"])
    with TestClient(app) as client, client.websocket_connect("/v1/events", headers=headers) as ws:
        connected(engine, 1)
        engine.bus.publish("reminder.due", **REMINDER)
        engine.bus.publish("nudge", **NUDGE)
        limit = time.monotonic() + WAIT
        while len(seen) < 2 and time.monotonic() < limit:
            time.sleep(0.01)
        assert seen == [None, None]
        store.revoke("telegram")  # Cierra: si algo se hubiera enviado, llegaría antes
        engine.bus.publish("reminder.due", **REMINDER)
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_quitar_tareas_leer_con_el_ws_abierto_surte_efecto(tmp_path):
    app, engine, store = make_app(tmp_path)
    headers = token_for(store, "telegram", WARNED)
    with TestClient(app) as client, client.websocket_connect("/v1/events", headers=headers) as ws:
        connected(engine, 1)
        engine.bus.publish("nudge", **NUDGE)
        assert ws.receive_json()["type"] == "nudge"
        store.set_scopes("telegram", remove=["tareas:leer"])
        engine.bus.publish("reminder.due", **REMINDER)
        with pytest.raises(WebSocketDisconnect) as error:
            ws.receive_json()
        assert error.value.code == 1008
