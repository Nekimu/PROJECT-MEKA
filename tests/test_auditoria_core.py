"""Auditoría del backend: avisos sin oyente, borrados desde fuera, eventos, arranque y apagado."""

import asyncio
import contextvars
import threading
import time
from pathlib import Path

import pytest

import run
from ai.providers import ollama
from core import caller, contract
from core.confirmations import ConfirmationRegistry
from core.events import EventBus
from core.tasks import TaskService, TaskStore
from core.tasks.proactive import Proactive
from server.remote_view import remote_view
from tests.test_proactive import MORNING, drain
from tests.test_server import PERSONA, REMOTE, make_client, make_engine

# ---------------------------------------------------------------- 1. quién puede recibir el aviso


def only_bot(bus: EventBus):
    """Un WebSocket con token remoto, suscrito como lo hace la ruta (con su `caller`)."""

    def subscribe():
        caller.set_caller(caller.Caller("remoto"))
        return bus.subscribe()

    return contextvars.copy_context().run(subscribe)


def watcher_for(tmp_path, **cfg):
    bus = EventBus()
    tasks = TaskService({}, TaskStore(tmp_path / "meka.db"), bus, PERSONA)
    config = {"proactive": {"enabled": True, "startup_minutes": 0, **cfg}}
    watcher = Proactive(config, tasks, bus, user="u", at_desk=lambda: False)
    watcher.started_at = MORNING - 3600
    return watcher, tasks, bus


@pytest.mark.parametrize("repeat", [None, {"freq": "daily"}])
def test_una_privada_espera_a_la_isla_aunque_el_bot_escuche(tmp_path, repeat):
    watcher, tasks, bus = watcher_for(tmp_path)
    phone = only_bot(bus)
    task = tasks.store.add(
        "u", "cita médica", remind_at=MORNING - 60, due_at=MORNING - 60, private=True, repeat=repeat
    )
    assert watcher.tick(MORNING)["reminded"] == 0
    assert tasks.store.get(task.id).remind_at == MORNING - 60
    assert tasks.store.get(task.id).reminded_at is None
    assert "reminder.due" not in [m["type"] for m in drain(phone)]
    island = bus.subscribe()
    assert watcher.tick(MORNING + 60)["reminded"] == 1
    assert "reminder.due" in [m["type"] for m in drain(island)]


def test_sin_aviso_al_movil_espera_a_la_isla_y_con_el_llega_al_bot(tmp_path):
    watcher, tasks, bus = watcher_for(tmp_path, remote="never")
    only_bot(bus)
    tasks.store.add("u", "pagar la luz", remind_at=MORNING - 60)
    assert watcher.tick(MORNING)["reminded"] == 0
    watcher.remote_mode = "always"
    assert watcher.tick(MORNING)["reminded"] == 1


# ---------------------------------------------------------------- 4. borrar desde fuera pide permiso


@pytest.mark.parametrize(("approved", "code"), [(False, 403), (True, 200)])
def test_borrar_una_tarea_desde_fuera_pide_permiso(tmp_path, approved, code):
    engine = make_engine(tmp_path)
    asked = []

    async def ask(action, **kwargs):
        asked.append(action)
        return approved

    engine.confirmations.ask = ask
    task = engine.tasks.add("u", "pagar la luz")
    with make_client(engine, token="secreto") as client:
        url = f"/v1/users/u/tasks/{task.id}"
        response = client.post(url, json={"action": "delete"}, headers=REMOTE)
        assert response.status_code == code and len(asked) == 1
        assert (engine.tasks.store.get(task.id) is None) is approved


def test_la_isla_borra_sin_preguntar(tmp_path):
    engine = make_engine(tmp_path)

    async def ask(action, **kwargs):
        raise AssertionError("la isla no pide permiso")

    engine.confirmations.ask = ask
    task = engine.tasks.add("u", "pagar la luz")
    with make_client(engine) as client:
        assert client.post(f"/v1/users/u/tasks/{task.id}", json={"action": "delete"}).is_success
        assert engine.tasks.store.get(task.id) is None


@pytest.mark.parametrize("approved", [True, False])
def test_parar_una_serie_desde_fuera_espera_al_permiso(approved):
    async def scenario():
        bus = EventBus()
        service = TaskService({}, TaskStore(":memory:"), bus, PERSONA)
        service.confirmations = ConfirmationRegistry(bus)
        service.add("u", "tomar la pastilla", repeat={"freq": "daily"})
        said = "deja de recordarme tomar la pastilla"
        agenda = service.handle("u", said, private=False, local=False, remote=True)
        assert "isla" in agenda.replies[0]
        await asyncio.sleep(0)
        [asked] = service.confirmations.pending()
        assert len(service.store.list("u")) == 1
        service.confirmations.resolve(asked["id"], approved)
        await asyncio.sleep(0.05)
        assert len(service.store.list("u")) == (0 if approved else 1)

    asyncio.run(scenario())


def test_sin_forma_de_pedir_permiso_no_se_para_nada():
    service = TaskService({}, TaskStore(":memory:"), EventBus(), PERSONA)
    service.add("u", "tomar la pastilla", repeat={"freq": "daily"})
    said = "deja de recordarme tomar la pastilla"
    agenda = service.handle("u", said, private=False, local=False, remote=True)
    assert "isla" in agenda.replies[0] and len(service.store.list("u")) == 1


# ---------------------------------------------------------------- 6 y 7. el evento `message`


def voice(engine, tmp_path, session, remote):
    note = tmp_path / "nota.ogg"
    note.write_bytes(b"OggS")
    events = engine.bus.subscribe()
    asyncio.run(engine.voice(session, "u", note, audio=False, remote=remote))
    return [m for m in drain(events) if m["type"] == "message"]


def test_la_voz_de_la_isla_no_vuelve_por_el_evento(tmp_path):
    engine = make_engine(tmp_path, "¡Hola!", "¡Hola!")
    assert voice(engine, tmp_path, "ws:pet", False) == []
    assert len(voice(engine, tmp_path, "telegram:1", True)) == 1


def test_el_evento_message_dice_si_es_privado_y_no_sale_del_equipo(tmp_path):
    engine = make_engine(tmp_path, "uno", "dos")
    events = engine.bus.subscribe()
    asyncio.run(engine.chat("ws:pet", "u", "hola", audio=False))
    asyncio.run(engine.chat("ws:pet", "u", "secreto", audio=False, private=True))
    messages = [m for m in drain(events) if m["type"] == "message"]
    assert [m["data"]["private"] for m in messages] == [False, True]
    assert contract.OUTBOUND["message"]["private"] == "bool?"
    assert all(remote_view(m, tasks=True) is None for m in messages)


def test_lo_hablado_en_otro_canal_no_toca_el_candado_de_la_isla(tmp_path):
    engine = make_engine(tmp_path, "uno", "dos")
    events = engine.bus.subscribe()
    asyncio.run(engine.chat("telegram:1", "u", "hola", audio=False, remote=True))
    asyncio.run(engine.chat("telegram:1", "u", "secreto", audio=False, private=True, remote=True))
    messages = [m for m in drain(events) if m["type"] == "message"]
    assert len(messages) == 2 and all("private" not in m["data"] for m in messages)


# ---------------------------------------------------------------- 8. el servidor abre primero


def test_el_bot_se_importa_en_un_hilo_y_despues_de_abrir(monkeypatch):
    import importlib

    from channels.telegram import app

    seen, real = [], importlib.import_module

    class Server:
        started = False

        async def serve(self):
            await asyncio.sleep(0.1)
            self.started = True
            await asyncio.sleep(0.2)

    server = Server()

    def record(name, *args):
        if name == "channels.telegram.app":
            seen.append((server.started, threading.current_thread() is threading.main_thread()))
        return real(name, *args)

    async def bot(config):
        seen.append("bot")

    monkeypatch.setattr(importlib, "import_module", record)
    monkeypatch.setattr(app, "run_telegram", bot)
    monkeypatch.setattr("server.app.build_server", lambda config: server)
    asyncio.run(run._serve({"telegram": {}}, with_channels=True))
    assert seen == [(True, False), "bot"]


# ---------------------------------------------------------------- 9, 10 y 11


def test_descargar_el_modelo_no_bloquea_el_apagado(monkeypatch):
    release = threading.Event()

    class Hung:
        def chat(self, **kwargs):
            release.wait(8)

    monkeypatch.setattr(ollama, "UNLOAD_TIMEOUT", 0.2, raising=False)
    provider = ollama.OllamaProvider({}, client=Hung())
    start = time.monotonic()
    provider.unload()
    elapsed = time.monotonic() - start
    release.set()
    assert elapsed < 4


def test_solo_gana_la_primera_respuesta_a_un_permiso():
    async def scenario():
        bus = EventBus()
        events = bus.subscribe()
        registry = ConfirmationRegistry(bus)
        asking = asyncio.create_task(registry.ask("mover"))
        await asyncio.sleep(0)
        [pending] = registry.pending()
        results = []

        def answer(value):  # Desde otro hilo, como una ruta `def`: el futuro aún no cambió
            results.append(registry.resolve(pending["id"], value))

        for value in (True, False):
            worker = threading.Thread(target=answer, args=(value,))
            worker.start()
            worker.join()
        assert await asking is True
        await asyncio.sleep(0.05)
        confirmed = [m["data"] for m in drain(events) if m["type"] == "agent.confirmed"]
        assert results == [True, False] and [c["approved"] for c in confirmed] == [True]

    asyncio.run(scenario())


def test_el_lanzador_no_arranca_ollama_por_su_cuenta():
    script = (Path(__file__).parent.parent / "scripts" / "iniciar_meka.cmd").read_text("utf-8")
    assert "where ollama" not in script and "ollama serve" not in script
