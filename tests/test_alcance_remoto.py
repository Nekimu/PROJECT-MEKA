"""T-106: lo que el token remoto (Telegram, MCP) puede y no puede hacer lo decide el servidor."""

import pytest

from server.routes.contract import rest_routes
from tests.test_server import AUTH, REMOTE, make_client, make_engine

REMOTO_WS = ["meka.token.remoto"]


def recorder(engine, name, result):
    calls = []

    async def fake(*args, **kwargs):
        calls.append((args, kwargs))
        return result

    setattr(engine, name, fake)
    return calls


# ---------------------------------------------------------------------- 1. WebSocket


def test_ws_remoto_solo_recibe_avisos_que_pueden_salir_del_equipo(tmp_path):
    engine = make_engine(tmp_path)
    engine.system.initial_events = lambda: [("system.media", {"playing": True, "title": "x"})]
    aviso = {"id": 1, "title": "x", "text": "x", "remote": True, "private": False}
    with (
        make_client(engine, token="secreto") as client,
        client.websocket_connect("/v1/events", subprotocols=REMOTO_WS) as ws,
    ):
        for type_, data in [
            ("system.notification", {"id": 9, "app": "WhatsApp", "body": "secreto", "time": 1.0}),
            ("message", {"text": "secreto"}),
            ("agent.confirm", {"id": "a", "action": "secreto", "timeout": 1, "expires_at": 1.0}),
            ("task.changed", {"id": 7, "status": "pending", "action": "added"}),
            ("radar.alert", {"id": "r", "title": "secreto"}),
            ("reminder.due", {**aviso, "title": "secreto", "private": True, "remote": False}),
            ("reminder.due", {**aviso, "title": "secreto", "private": True}),
            ("reminder.due", {**aviso, "title": "secreto", "remote": False}),
            ("nudge", {"text": "secreto", "kind": "tasks", "tasks": 5, "overdue": 3,
                       "notifications": 2, "remote": False}),
            ("nudge", {"text": "secreto", "kind": "tasks", "tasks": 5, "overdue": 3,
                       "notifications": 2, "remote": True, "shareable": "solo lo publico"}),
            ("reminder.due", {**aviso, "extra": "secreto"}),
        ]:  # fmt: skip
            engine.bus.publish(type_, **data)
        nudge, reminder = ws.receive_json(), ws.receive_json()
    assert "secreto" not in str(nudge) + str(reminder)
    assert nudge["type"] == "nudge"
    assert nudge["data"] == {
        "text": "solo lo publico", "shareable": "solo lo publico", "remote": True,
        "kind": "tasks", "tasks": 0, "overdue": 0, "notifications": 0,
    }  # fmt: skip
    assert reminder == {"type": "reminder.due", "data": aviso}


def test_ws_remoto_no_se_hace_pasar_por_la_isla(tmp_path):
    engine = make_engine(tmp_path)
    with (
        make_client(engine, token="secreto") as client,
        client.websocket_connect("/v1/events", subprotocols=REMOTO_WS) as ws,
    ):
        ws.send_json({"type": "client.hello", "data": {"client": "pet"}})
        engine.bus.publish("reminder.due", id=1, title="x", text="x", remote=True)
        ws.receive_json()
        assert engine.clients["pet"] == 0


# ---------------------------------------------------------------------- 2. rutas solo de la isla

SOLO_ISLA = [
    ("GET", "/v1/system", None),
    ("GET", "/v1/system/notifications", None),
    ("POST", "/v1/system/notifications/1", {"action": "dismiss"}),
    ("GET", "/v1/system/media/artwork", None),
    ("POST", "/v1/system/media", {"action": "next"}),
    ("GET", "/v1/runs", None),
    ("GET", "/v1/focus", None),
    ("GET", "/v1/bootstrap", None),
    ("POST", "/v1/focus", {"minutes": 5}),
    ("DELETE", "/v1/focus", None),
    ("GET", "/v1/proactive", None),
    ("POST", "/v1/proactive/check", None),  # 7. devolvía tareas privadas
]


@pytest.mark.parametrize(("method", "path", "body"), SOLO_ISLA)
def test_rutas_solo_para_el_token_completo(tmp_path, method, path, body):
    engine = make_engine(tmp_path)
    engine.tasks.add("local", "tarea secreta", private=True, due_at=1_000_000_000.0)
    with make_client(engine, token="secreto") as client:
        response = client.request(method, path, json=body, headers=REMOTE)
        assert response.status_code == 403 and "secreta" not in response.text
        full = client.request(method, path, json=body, headers=AUTH)
        assert full.status_code != 403


# ---------------------------------------------------------------------- 3. `remote` efectivo


def test_el_servidor_decide_que_el_token_remoto_es_remoto(tmp_path):
    engine = make_engine(tmp_path)
    chat = recorder(engine, "chat", [])
    voice = recorder(engine, "voice", ("x", []))
    files = recorder(engine, "analyze_file", [])
    with make_client(engine, token="secreto") as client:
        for headers in (REMOTE, AUTH):
            body = {"session": "telegram:1", "user": "1", "text": "hola", "remote": False}
            assert client.post("/v1/chat", json=body, headers=headers).status_code == 200
            data = {"session": "telegram:1", "user": "1", "remote": "false"}
            r = client.post(
                "/v1/voice", data=data, files={"file": ("v.ogg", b"OggS")}, headers=headers
            )
            assert r.status_code == 200
            r = client.post(
                "/v1/files", data=data, files={"file": ("a.txt", b"x")}, headers=headers
            )
            assert r.status_code == 200
        r = client.post(
            "/v1/files",
            data={"session": "s", "user": "1", "remote": "true"},
            files={"file": ("a.txt", b"x")},
            headers=AUTH,
        )
    for calls in (chat, voice, files):
        assert [c[1]["remote"] for c in calls][:2] == [True, False]
    assert files[-1][1]["remote"] is True  # La isla puede pedirlo (solo baja el acceso)


# ---------------------------------------------------------------------- 4. sesiones


@pytest.mark.parametrize("session", ["ws:pet", "ws:telegram", "isla", "telegram:", "MCP"])
def test_el_remoto_no_toca_sesiones_locales(tmp_path, session):
    engine = make_engine(tmp_path)
    chat = recorder(engine, "chat", [])
    voice = recorder(engine, "voice", ("x", []))
    files = recorder(engine, "analyze_file", [])
    engine.ai.history.add_exchange(session, "cosa local", "respuesta")
    with make_client(engine, token="secreto") as client:
        data = {"session": session, "user": "1"}
        codes = [
            client.post("/v1/chat", json={**data, "text": "hola"}, headers=REMOTE),
            client.post("/v1/voice", data=data, files={"file": ("v.ogg", b"O")}, headers=REMOTE),
            client.post("/v1/files", data=data, files={"file": ("a.txt", b"x")}, headers=REMOTE),
            client.get(f"/v1/sessions/{session}", headers=REMOTE),
            client.post(f"/v1/sessions/{session}/private", headers=REMOTE),
            client.post(f"/v1/sessions/{session}/reset", headers=REMOTE),
        ]
        assert [r.status_code for r in codes] == [403] * 6
        assert client.get(f"/v1/sessions/{session}", headers=AUTH).status_code == 200
        assert engine.ai.history.get(session) and not engine.is_private(session)
    assert not (chat or voice or files)


@pytest.mark.parametrize("session", ["telegram:-100123", "mcp", "remote:hermes"])
def test_el_remoto_usa_sus_propias_sesiones(tmp_path, session):
    engine = make_engine(tmp_path)
    with make_client(engine, token="secreto") as client:
        assert client.post(f"/v1/sessions/{session}/private", headers=REMOTE).status_code == 200
        assert client.get(f"/v1/sessions/{session}", headers=REMOTE).json()["private"] is True
        assert client.post(f"/v1/sessions/{session}/reset", headers=REMOTE).status_code == 204


# ---------------------------------------------------------------------- 5 y 6. tareas y memoria


@pytest.mark.parametrize("action", ["done", "reopen", "snooze", "delete"])
def test_una_tarea_privada_no_existe_para_el_remoto(tmp_path, action):
    engine = make_engine(tmp_path)
    task = engine.tasks.add("u", "tarea secreta", private=True)
    with make_client(engine, token="secreto") as client:
        path = f"/v1/users/u/tasks/{task.id}"
        remoto = client.post(path, json={"action": action}, headers=REMOTE)
        nada = client.post("/v1/users/u/tasks/999", json={"action": action}, headers=REMOTE)
        assert (remoto.status_code, remoto.json()) == (404, nada.json())
        after = engine.tasks.store.get(task.id)
        assert (after.status, after.remind_at) == (task.status, task.remind_at)
        assert client.post(path, json={"action": action}, headers=AUTH).status_code == 200


def test_borrar_la_memoria_con_token_remoto_pide_permiso_en_la_isla(tmp_path):
    engine = make_engine(tmp_path)
    engine.remember("u", "dato")
    preguntas, respuesta = [], [False]

    async def ask(action, **kwargs):
        preguntas.append(action)
        return respuesta[0]

    engine.confirmations.ask = ask
    with make_client(engine, token="secreto") as client:
        r = client.delete("/v1/users/u/memories", headers=REMOTE)
        assert r.status_code == 403 and engine.memories("u") == ["dato"] and preguntas
        respuesta[0] = True
        assert client.delete("/v1/users/u/memories", headers=REMOTE).json() == {"removed": 1}
        engine.remember("u", "otro")
        total = len(preguntas)
        assert client.delete("/v1/users/u/memories", headers=AUTH).json() == {"removed": 1}
        assert len(preguntas) == total  # El completo sigue igual


def test_borrar_la_memoria_respeta_el_maximo_de_permisos(tmp_path):
    engine = make_engine(tmp_path)
    engine.remember("u", "dato")
    engine.confirmations.pending = lambda: [{}, {}]
    with make_client(engine, token="secreto", limits={"max_pending_confirmations": 2}) as client:
        assert client.delete("/v1/users/u/memories", headers=REMOTE).status_code == 429
        assert engine.memories("u") == ["dato"]


# ---------------------------------------------------------------------- 8. eventos publicados


@pytest.mark.parametrize(
    ("type_", "data", "code"),
    [
        ("message", {"text": "Soy Hanna"}, 403),
        ("budget.low", {}, 403),
        ("radar.alert", {"id": "a", "title": "t", "url": "https://malo.example/x"}, 422),
        ("radar.alert", {"id": "a", "title": "t", "url": "file:///C:/Radar/i.html"}, 422),
        ("radar.alert", {"id": "a", "title": "t"}, 202),
        ("radar.alert", {"id": "a", "title": "t", "url": ""}, 202),
        ("radar.alert", {"id": "a", "title": "t",
                         "url": "https://store.epicgames.com/es-MX/p/juego"}, 202),
        ("agent.working", {"task": "x"}, 202),
        ("agent.done", {"summary": "x"}, 202),
        ("agent.error", {"message": "x"}, 202),
        ("emotion", {"emotion": "happy"}, 202),
    ],
)  # fmt: skip
def test_eventos_que_puede_publicar_el_remoto(tmp_path, type_, data, code):
    engine = make_engine(tmp_path)
    events = engine.bus.subscribe()
    with make_client(engine, token="secreto") as client:
        r = client.post("/v1/events", json={"type": type_, "data": data}, headers=REMOTE)
        assert r.status_code == code, r.text
    assert events.qsize() == (1 if code == 202 else 0)


def test_los_campos_extra_del_remoto_no_se_reenvian(tmp_path):
    engine = make_engine(tmp_path)
    events = engine.bus.subscribe()
    data = {"id": "a", "title": "t", "href": "https://malo.example", "type_": "message"}
    with make_client(engine, token="secreto") as client:
        r = client.post("/v1/events", json={"type": "radar.alert", "data": data}, headers=REMOTE)
        assert r.status_code == 202
    assert events.get_nowait()["data"] == {"id": "a", "title": "t"}


# ---------------------------------------------------------------------- inventario de rutas


def test_toda_ruta_tiene_decidido_su_acceso_remoto(tmp_path):
    from server.access import PUBLIC_ROUTES, REMOTE_ACCESS

    routes = rest_routes()
    protected = {(r["method"], r["path"]) for r in routes if r["auth"]}
    public = {(r["method"], r["path"]) for r in routes if not r["auth"]}
    websockets = {key for key in protected if key[0] == "WEBSOCKET"}
    assert websockets == {("WEBSOCKET", "/v1/events")}  # Uno nuevo necesita su propio filtro
    assert public == PUBLIC_ROUTES
    assert protected - websockets == set(REMOTE_ACCESS)
    with make_client(make_engine(tmp_path)) as client:
        served = {
            (method.upper(), path)
            for path, methods in client.app.openapi()["paths"].items()
            for method in methods
        }
    assert served == (protected - websockets) | public


def test_una_ruta_sin_decidir_queda_cerrada_al_remoto(tmp_path):
    from fastapi import Depends

    from server.security import require_token

    with make_client(make_engine(tmp_path), token="secreto") as client:
        client.app.get("/v1/nueva", dependencies=[Depends(require_token)])(lambda: {"ok": 1})
        assert client.get("/v1/nueva", headers=REMOTE).status_code == 403
        assert client.get("/v1/nueva", headers=AUTH).status_code == 200


def test_lo_marcado_como_solo_isla_coincide_con_la_tabla():
    from server.access import REMOTE_ACCESS

    denied = {key for key, allowed in REMOTE_ACCESS.items() if not allowed}
    extra = {
        ("GET", "/v1/budget"),
        ("GET", "/v1/clients"),  # T-128
        ("GET", "/v1/backup/status"),  # T-125
        ("GET", "/v1/agent"),
        ("POST", "/v1/agent/tasks"),
        ("GET", "/v1/confirmations"),
        ("POST", "/v1/confirmations/{confirmation_id}"),
    }
    assert len(denied) == len(SOLO_ISLA) + len(extra) and extra <= denied
