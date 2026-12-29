"""Contexto de escritorio de la isla (T-126): `client.context`, privacidad y proactiva."""

import logging
import time

import pytest

from core import contract
from tests.test_proactive import MORNING, Inbox, nudges, setup
from tests.test_server import AUTH, REMOTE, make_client, make_engine

SECRET = "Extracto bancario - banco.exe"


def wait_for(condition):
    limit = time.monotonic() + 5
    while not condition():
        assert time.monotonic() < limit, "no llegó a tiempo"
        time.sleep(0.01)


def send_context(ws, **data):
    ws.send_json({"type": "client.context", "data": data})


def context_of(engine) -> dict:
    return engine.proactive.context.public()


# ---------------------------------------------------------------------- canal y privacidad


def test_el_contrato_admite_solo_los_dos_campos():
    assert contract.INBOUND["client.context"] == {"mode": "str?", "locked": "bool?"}
    assert "client.context" not in contract.OUTBOUND
    assert contract.validate("client.context", {"mode": "coding"}, inbound=True) == []


def test_los_campos_extra_no_se_guardan_ni_se_registran(tmp_path):
    engine = make_engine(tmp_path, "vale")
    lines = []
    handler = logging.Handler()
    handler.emit = lambda record: lines.append(record.getMessage())
    root = logging.getLogger("meka")
    level = root.level
    root.addHandler(handler)
    root.setLevel(logging.DEBUG)
    try:
        with make_client(engine) as client, client.websocket_connect("/v1/events") as ws:
            send_context(ws, mode="coding", window_title=SECRET, process=SECRET)
            send_context(ws, mode=SECRET, locked=SECRET)  # Valores no válidos
            send_context(ws, mode=["gaming"], locked=1)
            wait_for(lambda: sum("client.context" in line for line in lines) == 2)
            assert context_of(engine) == {"context_mode": "coding"}
            status = client.get("/v1/proactive").json()
            assert status["context_mode"] == "coding" and "locked" not in status
            assert SECRET not in client.get("/v1/bootstrap").text
            client.post("/v1/chat", json={"session": "ws:pet", "user": "u", "text": "hola"})
            prompt = str(engine.ai.providers["ollama"].client.calls)
    finally:
        root.removeHandler(handler)
        root.setLevel(level)
    assert SECRET not in "\n".join(lines) and SECRET not in prompt
    assert "window_title" not in prompt and "context_mode" not in prompt
    for path in tmp_path.rglob("*"):
        if path.is_file():
            assert SECRET.encode() not in path.read_bytes(), path.name


def test_un_mensaje_parcial_solo_cambia_su_campo(tmp_path):
    engine = make_engine(tmp_path)
    with make_client(engine) as client, client.websocket_connect("/v1/events") as ws:
        send_context(ws, mode="meeting", locked=True)
        send_context(ws, locked=False)
        wait_for(lambda: context_of(engine) == {"context_mode": "meeting", "locked": False})
        send_context(ws, mode="normal")
        wait_for(lambda: context_of(engine) == {"context_mode": "normal", "locked": False})


def test_sin_contexto_no_hay_campos_nuevos(tmp_path):
    with make_client(make_engine(tmp_path)) as client:
        status = client.get("/v1/proactive").json()
    assert "context_mode" not in status and "locked" not in status


def test_el_remoto_no_envia_ni_lee_el_contexto(tmp_path):
    engine = make_engine(tmp_path)
    with make_client(engine) as client:
        with client.websocket_connect("/v1/events", headers=REMOTE) as ws:
            send_context(ws, mode="gaming", locked=True)
            ws.send_json({"type": "client.hello", "data": {"client": "x"}})
            ws.send_json({"type": "client.context", "data": {"locked": True}})
            time.sleep(0.2)
            assert context_of(engine) == {}
        assert client.get("/v1/proactive", headers=REMOTE).status_code == 403
        body = {"type": "client.context", "data": {"locked": True}}
        for headers in (REMOTE, AUTH):  # Es solo de entrada por el WebSocket
            assert client.post("/v1/events", json=body, headers=headers).status_code == 422
        assert context_of(engine) == {}


# ---------------------------------------------------------------------- desconexión


def test_al_desconectar_la_isla_se_olvida(tmp_path):
    engine = make_engine(tmp_path)
    with make_client(engine) as client:
        with client.websocket_connect("/v1/events") as ws:
            send_context(ws, mode="gaming", locked=True)
            wait_for(lambda: engine.proactive.context.locked)
        wait_for(lambda: context_of(engine) == {})
        assert not engine.proactive.busy_mode()


def test_reconexion_solapada_y_dos_conexiones(tmp_path):
    engine = make_engine(tmp_path)
    with make_client(engine) as client:
        old = client.websocket_connect("/v1/events")
        with old as first:
            send_context(first, mode="gaming", locked=True)
            wait_for(lambda: engine.proactive.context.locked)
            with client.websocket_connect("/v1/events") as second:
                send_context(second, mode="coding", locked=False)
                wait_for(lambda: engine.proactive.context.mode == "coding")
            # Se cierra la nueva: vale lo que dijo la que sigue abierta
            wait_for(lambda: context_of(engine) == {"context_mode": "gaming", "locked": True})
            new = client.websocket_connect("/v1/events")
            third = new.__enter__()
            send_context(third, mode="meeting", locked=False)
            wait_for(lambda: engine.proactive.context.mode == "meeting")
        # Se cierra la vieja con la nueva ya conectada: la nueva no pierde lo suyo
        time.sleep(0.2)
        assert context_of(engine) == {"context_mode": "meeting", "locked": False}
        new.__exit__(None, None, None)
        wait_for(lambda: context_of(engine) == {})


# ---------------------------------------------------------------------- proactiva


@pytest.mark.parametrize("mode", ["gaming", "meeting", "media_fullscreen"])
def test_modo_ocupado_retiene_el_resumen_pero_no_los_recordatorios(tmp_path, mode):
    proactive, tasks, events = setup(tmp_path)
    tasks.add("u", "llamar", due_at=MORNING - 60, remind_at=MORNING - 60)
    tasks.add("u", "vencida", due_at=MORNING - 7200)
    proactive.set_context("isla", {"mode": mode}, now=MORNING)
    events_before = events.qsize()
    result = proactive.tick(MORNING)
    assert result == {"reminded": 1, "nudge": None, "skipped": "modo ocupado"}
    seen = [events.get_nowait()["type"] for _ in range(events.qsize())]
    assert "reminder.due" in seen[events_before:] and "nudge" not in seen
    proactive.context.drop("isla")
    assert proactive.why_not(MORNING) is None


@pytest.mark.parametrize("mode", ["normal", "coding"])
def test_los_demas_modos_no_retienen(tmp_path, mode):
    proactive, _, _ = setup(tmp_path)
    proactive.set_context("isla", {"mode": mode}, now=MORNING)
    assert proactive.why_not(MORNING) is None


def test_bloqueado_es_ausencia_inmediata_y_al_desbloquear_vuelves(tmp_path):
    notes = Inbox()
    proactive, tasks, events = setup(tmp_path, inbox=notes)
    proactive.idle = lambda: 0.0  # Acabas de tocar el teclado (Win+L)
    proactive.at_desk = lambda: True
    assert proactive.remote() is False
    proactive.set_context("isla", {"locked": True}, now=MORNING)
    assert proactive.remote() is True and proactive.away_since == MORNING
    tasks.add("u", "llamar", remind_at=MORNING + 30)
    notes.items.append({"id": 1, "app": "Correo", "time": MORNING + 10})
    away = proactive.tick(MORNING + 60)["nudge"]  # El resumen periódico, como con inactividad
    assert away["kind"] != "welcome" and proactive.away_since == MORNING  # Sigues fuera
    proactive.set_context("isla", {"locked": False}, now=MORNING + 120)
    assert proactive.remote() is False
    welcome = proactive.tick(MORNING + 130)["nudge"]
    assert welcome["kind"] == "welcome" and "llamar" in welcome["text"]
    assert welcome["notifications"] == 1 and welcome["remote"] is False
    assert [m["data"]["kind"] for m in nudges(events)].count("welcome") == 1
    assert proactive.away_since is None


def test_volver_en_modo_ocupado_no_da_la_bienvenida(tmp_path):
    proactive, tasks, events = setup(tmp_path)
    tasks.add("u", "vencida", due_at=MORNING - 7200)
    proactive.idle = lambda: 0.0
    proactive.set_context("isla", {"locked": True}, now=MORNING)
    proactive.set_context("isla", {"locked": False, "mode": "meeting"}, now=MORNING + 3600)
    assert proactive.tick(MORNING + 3600)["nudge"] is None
    assert nudges(events) == [] and proactive.away_since is None


@pytest.mark.parametrize(("remote", "expected"), [("never", False), ("always", True)])
def test_el_bloqueo_respeta_proactive_remote(tmp_path, remote, expected):
    proactive, _, _ = setup(tmp_path, remote=remote)
    proactive.set_context("isla", {"locked": True}, now=MORNING)
    assert proactive.remote() is expected


def test_bloqueado_el_privado_no_sale_al_movil(tmp_path):
    proactive, tasks, events = setup(tmp_path)
    tasks.add("u", "médico", remind_at=MORNING - 60, private=True)
    proactive.set_context("isla", {"locked": True}, now=MORNING)
    proactive.tick(MORNING)
    due = [events.get_nowait() for _ in range(events.qsize())]
    due = [m["data"] for m in due if m["type"] == "reminder.due"]
    assert [(d["private"], d["remote"]) for d in due] == [(True, False)]


def test_un_bloqueo_breve_sin_avisos_no_da_la_bienvenida(tmp_path):
    proactive, tasks, _ = setup(tmp_path)
    tasks.add("u", "vencida", due_at=MORNING - 7200)
    proactive.idle = lambda: 0.0
    for seconds, welcomed in ((10, False), (3600, True)):
        proactive.set_context("isla", {"locked": True}, now=MORNING)
        proactive.set_context("isla", {"locked": False}, now=MORNING + seconds)
        nudge = proactive.track_presence(MORNING + seconds)
        assert (nudge is not None) is welcomed and proactive.away_since is None


def test_bloqueado_con_un_juego_abierto_no_retiene_lo_del_movil(tmp_path):
    proactive, tasks, _ = setup(tmp_path)
    tasks.add("u", "vencida", due_at=MORNING - 7200)
    proactive.set_context("isla", {"mode": "gaming", "locked": True}, now=MORNING)
    assert proactive.why_not(MORNING) is None
    assert proactive.tick(MORNING)["nudge"]["remote"] is True
    proactive.set_context("isla", {"locked": False}, now=MORNING + 60)
    assert proactive.why_not(MORNING + 86400) == "modo ocupado"
