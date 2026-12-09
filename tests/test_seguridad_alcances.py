"""Alcance del token remoto (Telegram, MCP): lo local y lo privado no salen del equipo.

Regresión de la auditoría del 9 dic 2026 (P1-01, P1-02, P1-05, P2-01, P2-03 y S1).
"""

import logging

from core.events import event, for_remote
from server.app import RedactToken
from tests.test_server import AUTH, REMOTE, make_client, make_engine


def test_token_remoto_no_toca_notificaciones_ni_musica(tmp_path):
    engine = make_engine(tmp_path)
    llamadas = []
    engine.system.notifications = lambda: [{"id": 1, "title": "Banco: código 123456"}]

    async def media(action):
        llamadas.append(action)
        return True

    engine.system.media_control = media
    with make_client(engine, token="secreto") as client:
        assert client.get("/v1/system", headers=REMOTE).status_code == 403
        assert client.get("/v1/system/notifications", headers=REMOTE).status_code == 403
        answer = client.post("/v1/system/media", json={"action": "pause"}, headers=REMOTE)
        assert answer.status_code == 403
        answer = client.post(
            "/v1/system/notifications/1", json={"action": "dismiss"}, headers=REMOTE
        )
        assert answer.status_code == 403
        # La isla (token completo) sigue pudiendo
        assert "123456" in client.get("/v1/system/notifications", headers=AUTH).text
        assert client.post("/v1/system/media", json={"action": "pause"}, headers=AUTH).json()
    assert llamadas == ["pause"]


def test_websocket_remoto_no_recibe_eventos_locales(tmp_path):
    engine = make_engine(tmp_path)
    with make_client(engine, token="secreto") as client:
        with client.websocket_connect("/v1/events?token=remoto") as ws:
            engine.bus.publish("system.notification", id=9, app="Banco", title="OTP 654321")
            engine.bus.publish("message", text="tu dato privado", emotion="happy")
            client.post("/v1/events", json={"type": "budget.low"}, headers=AUTH)
            # Lo primero que llega es budget.low: lo anterior se descartó para este cliente
            assert ws.receive_json()["type"] == "budget.low"
        with client.websocket_connect("/v1/events?token=secreto") as ws:
            engine.bus.publish("system.notification", id=9, app="Banco", title="OTP 654321")
            assert ws.receive_json()["type"] == "system.notification"


def test_for_remote_deja_solo_lo_que_puede_salir():
    assert for_remote(event("budget.low")) == event("budget.low")
    assert for_remote(event("agent.confirm", id="x", action="borrar")) is None
    assert for_remote(event("system.media", title="x")) is None
    assert for_remote(event("message", text="hola")) is None
    # Avisos: solo los marcados para el móvil y no privados
    aviso = event("reminder.due", id=1, title="t", text="t", remote=True, private=False)
    assert for_remote(aviso) == aviso
    assert (
        for_remote(event("reminder.due", id=1, title="t", text="t", remote=True, private=True))
        is None
    )
    assert for_remote(event("reminder.due", id=1, title="t", text="t")) is None
    # Resumen: solo la versión compartible, nunca el texto completo
    nudge = event(
        "nudge", text="Tienes 2 tareas, una de salud", kind="tasks", tasks=2, overdue=0,
        notifications=3, remote=True, shareable="Tienes tareas pendientes",
    )  # fmt: skip
    salida = for_remote(nudge)
    assert salida["data"]["text"] == "Tienes tareas pendientes"
    assert "salud" not in str(salida)
    assert (
        for_remote(event("nudge", text="x", kind="tasks", tasks=1, overdue=0, notifications=0))
        is None
    )


def test_token_remoto_no_puede_declararse_local_en_el_chat(tmp_path):
    engine = make_engine(tmp_path)
    vistos = []

    async def chat(session, user, text, **options):
        vistos.append(options["remote"])
        return []

    engine.chat = chat
    body = {"session": "s", "user": "u", "text": "hola", "remote": False}
    with make_client(engine, token="secreto") as client:
        assert client.post("/v1/chat", json=body, headers=REMOTE).status_code == 200
        assert client.post("/v1/chat", json=body, headers=AUTH).status_code == 200
    assert vistos == [True, False]


def test_token_remoto_solo_borra_recuerdos_no_privados(tmp_path):
    engine = make_engine(tmp_path)
    engine.remember("u", "dato publico")
    engine.remember("u", "dato secreto", private=True)
    with make_client(engine, token="secreto") as client:
        assert client.delete("/v1/users/u/memories", headers=REMOTE).json() == {"removed": 1}
        assert engine.memory.get_facts("u") == ["dato secreto"]
        assert client.delete("/v1/users/u/memories", headers=AUTH).json() == {"removed": 1}
        assert engine.memory.get_facts("u") == []


def test_user_confirm_solo_acepta_booleanos(tmp_path):
    engine = make_engine(tmp_path)
    resueltos = []
    engine.confirmations.resolve = lambda id_, approved, by=None: resueltos.append(approved) or True
    with (
        make_client(engine, token="secreto") as client,
        client.websocket_connect("/v1/events?token=secreto") as ws,
    ):
        for valor in ("false", 0, None, {"x": 1}, True, False):
            ws.send_json({"type": "user.confirm", "data": {"id": "x", "approved": valor}})
        client.post("/v1/events", json={"type": "budget.low"}, headers=AUTH)
        ws.receive_json()
    assert resueltos == [True, False]


def test_el_token_no_queda_en_el_registro(caplog):
    logger = logging.getLogger("uvicorn.error")
    logger.addFilter(RedactToken())
    with caplog.at_level(logging.INFO, logger="uvicorn.error"):
        logger.info(
            '%s - "WebSocket %s" [accepted]', "127.0.0.1:5000", "/v1/events?token=SECRETO&x=1"
        )
        logger.info("texto sin argumentos con token=OTRO")
    assert "SECRETO" not in caplog.text and "OTRO" not in caplog.text
    assert "token=***&x=1" in caplog.text
