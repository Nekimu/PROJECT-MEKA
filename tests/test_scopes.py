"""T-110 (H-C): cada cliente entra con su token y sus scopes solo restan a lo del remoto."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from core.clients import SCOPES, ClientStore
from server.access import REMOTE_ACCESS
from server.app import create_app
from server.permissions import ROUTE_SCOPES
from server.routes.contract import rest_routes
from tests.test_server import REMOTE, make_engine

OWNER, SECOND = "111", "222"
ALL = list(SCOPES)


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def make_app(tmp_path, telegram=None, **server):
    engine = make_engine(tmp_path)
    store = ClientStore(tmp_path / "clientes")
    config = {
        "telegram": telegram or {"allowed_user_ids": [int(OWNER), int(SECOND)]},
        "server": {
            "token": "secreto",
            "remote_token": "remoto",
            "allowed_hosts": ["testserver"],
            **server,
        },
    }
    return create_app(config, engine, startup_checks=False, clients=store), engine, store


def token_for(store, name, scopes=ALL):
    return bearer(store.create(name, scopes)[1])


def url(path):
    for name, value in (
        ("{session}", "remote:claude"),
        ("{user}", "me"),
        ("{folder}", "nada"),
        ("{task_id}", "1"),
        ("{audio_id}", "x"),
        ("{notification_id}", "1"),
        ("{confirmation_id}", "x"),
    ):
        path = path.replace(name, value)
    return path


def record(engine, name, result):
    calls = []

    async def fake(*args, **kwargs):
        calls.append(args)
        return result

    setattr(engine, name, fake)
    return calls


PROTECTED = [
    (r["method"], r["path"]) for r in rest_routes() if r["auth"] and r["method"] != "WEBSOCKET"
]
OPEN = [key for key in PROTECTED if REMOTE_ACCESS.get(key)]


# ---------------------------------------------------------------------- tabla ruta → scope


def test_toda_ruta_abierta_al_remoto_tiene_scope_y_ninguna_cerrada():
    """Una ruta abierta sin scope queda en 403 para los clientes: aquí salta el rojo."""
    assert set(ROUTE_SCOPES) == {key for key, is_open in REMOTE_ACCESS.items() if is_open}
    assert all(set(scopes) <= set(SCOPES) and scopes for scopes in ROUTE_SCOPES.values())
    assert set(OPEN) <= set(ROUTE_SCOPES)


@pytest.mark.parametrize(("method", "path"), PROTECTED)
def test_ningun_scope_abre_lo_que_el_remoto_tiene_cerrado(tmp_path, method, path):
    app, _, store = make_app(tmp_path)
    if REMOTE_ACCESS.get((method, path)):
        return
    with TestClient(app) as client:
        r = client.request(method, url(path), json={}, headers=token_for(store, "claude"))
        assert (r.status_code, r.json()["code"]) == (403, "forbidden")


@pytest.mark.parametrize(("method", "path"), OPEN)
def test_sin_el_scope_de_la_ruta_es_scope_missing(tmp_path, method, path):
    app, engine, store = make_app(tmp_path)
    record(engine.confirmations, "ask", False)  # Sin esperar a una isla que no hay
    needed = ROUTE_SCOPES[(method, path)]
    with TestClient(app) as client:
        headers = token_for(store, "claude", ["base"])
        r = client.request(method, url(path), json={}, headers=headers)
        if "base" in needed:
            assert r.status_code == 200
            return
        assert (r.status_code, r.json()["code"]) == (403, "scope_missing")
        assert any(f"«{scope}»" in r.json()["detail"] for scope in needed)
        full = token_for(store, "gemini")
        r = client.request(method, url(path), json={}, headers=full)
        assert r.status_code < 400 or r.json()["code"] != "scope_missing"


@pytest.mark.parametrize(("path", "extra"), [("/v1/voice", "voz"), ("/v1/files", "archivos")])
def test_voz_y_archivos_piden_tambien_chat(tmp_path, path, extra):
    app, _, store = make_app(tmp_path)
    assert set(ROUTE_SCOPES[("POST", path)]) == {"chat", extra}
    with TestClient(app) as client:
        r = client.post(path, headers=token_for(store, "claude", ["chat"]))
        assert r.json()["code"] == "scope_missing" and f"«{extra}»" in r.json()["detail"]


def test_una_ruta_abierta_sin_scope_esta_cerrada_para_clientes(tmp_path, monkeypatch):
    app, _, store = make_app(tmp_path)
    monkeypatch.delitem(ROUTE_SCOPES, ("GET", "/v1/persona"))
    with TestClient(app) as client:
        r = client.get("/v1/persona", headers=token_for(store, "claude"))
        assert r.status_code == 403
        assert client.get("/v1/persona", headers=REMOTE).status_code == 200


def test_cliente_con_todos_los_scopes_no_ve_lo_privado(tmp_path):
    app, engine, store = make_app(tmp_path)
    engine.remember(OWNER, "dato privado", private=True)
    engine.tasks.add(OWNER, "tarea privada", private=True)
    with TestClient(app) as client:
        headers = token_for(store, "claude")
        for path in ("/v1/users/me/memories", "/v1/users/me/tasks"):
            r = client.get(path, params={"include_private": "true"}, headers=headers)
            assert r.status_code == 200 and "privad" not in r.text


# ---------------------------------------------------------------------- eventos y WebSocket


@pytest.mark.parametrize(
    ("scope", "allowed", "denied"),
    [
        ("estado", ("emotion", {"emotion": "happy"}), ("radar.alert", {"id": "r", "title": "t"})),
        ("radar", ("radar.alert", {"id": "r", "title": "t"}), ("agent.done", {})),
    ],
)
def test_el_scope_del_evento_depende_del_tipo(tmp_path, scope, allowed, denied):
    app, _, store = make_app(tmp_path)
    with TestClient(app) as client:
        headers = token_for(store, "claude", [scope])
        for (type_, data), status in ((allowed, 202), (denied, 403)):
            r = client.post("/v1/events", json={"type": type_, "data": data}, headers=headers)
            assert r.status_code == status, r.text
        assert r.json()["code"] == "scope_missing"


def test_un_cliente_no_publica_tipos_que_el_remoto_no_puede(tmp_path):
    app, _, store = make_app(tmp_path)
    with TestClient(app) as client:
        body = {"type": "message", "data": {"text": "hola"}}
        r = client.post("/v1/events", json=body, headers=token_for(store, "claude"))
        assert (r.status_code, r.json()["code"]) == (403, "forbidden")


def test_ws_sin_avisos_se_rechaza_y_con_avisos_va_filtrado(tmp_path):
    app, engine, store = make_app(tmp_path)
    sin = store.create("claude", ["chat"])[1]
    con = store.create("telegram", ["avisos", "tareas:leer"])[1]
    with TestClient(app) as client:
        protocols = [f"meka.token.{sin}"]
        with (
            pytest.raises(WebSocketDisconnect) as error,
            client.websocket_connect("/v1/events", subprotocols=protocols) as ws,
        ):
            ws.receive_json()
        assert error.value.code == 1008
        with client.websocket_connect("/v1/events", headers=bearer(con)) as ws:
            ws.send_json({"type": "client.hello", "data": {"client": "pet"}})
            engine.bus.publish("message", text="secreto")
            engine.bus.publish("reminder.due", id=1, title="x", text="x", remote=True)
            assert ws.receive_json()["type"] == "reminder.due"
            assert not engine.clients["pet"]
