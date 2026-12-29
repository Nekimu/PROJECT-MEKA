"""T-106: Telegram y MCP siguen funcionando con el token remoto contra la app ASGI real."""

import asyncio
from types import SimpleNamespace

import httpx

from channels.client import CoreClient
from channels.mcp.server import MekaTools
from channels.telegram.alerts import to_phone
from channels.telegram.privacy import forget_command
from core.persona import load_persona
from server.app import create_app
from server.remote_view import remote_view
from tests.test_server import make_engine


def remote_core(engine):
    app = create_app(
        {"server": {"token": "secreto", "remote_token": "remoto", "allowed_hosts": ["meka"]}},
        engine,
        startup_checks=False,
    )
    return CoreClient("http://meka", "remoto", transport=httpx.ASGITransport(app=app))


def run(engine, scenario):
    async def main():
        core = remote_core(engine)
        try:
            return await scenario(core)
        finally:
            await core.close()

    return asyncio.run(main())


def test_telegram_chat_voz_archivos_tareas_y_privado(tmp_path):
    engine = make_engine(tmp_path, "¡GG! [AUDIO]", "Te escuché", "Leído")

    async def scenario(core):
        session = "telegram:10"
        replies = await core.chat(session, "20", "hola")
        assert (await core.audio(replies[0]["audio"])).startswith(b"OggS")
        transcription, voice = await core.voice(session, "20", b"OggS", audio_reply=False)
        assert transcription and voice[0]["text"] == "Te escuché"
        assert (await core.analyze_file(session, "20", b"datos", "a.txt"))[0]["text"] == "Leído"
        assert await core.is_private(session) is True  # Un documento la vuelve privada
        await core.reset(session)
        assert await core.mark_private(session) is False
        assert await core.is_private(session) is True
        await core.reset(session)
        assert await core.is_private(session) is False
        task = await core.add_task("20", "comprar pan")
        await core.task_action("20", task["id"], "snooze", minutes=10)
        await core.task_action("20", task["id"], "done")
        assert await core.tasks("20", include_private=False) == []
        assert await core.remember("20", "main D.Va") is True
        assert await core.memories("20", include_private=False) == ["main D.Va"]

    run(engine, scenario)


def test_mcp_estado_emocion_permiso_y_manos(tmp_path):
    engine = make_engine(tmp_path, "hola")
    events = engine.bus.subscribe()
    engine.confirmations.default_timeout = 1

    async def scenario(core):
        tools = MekaTools(core, session="mcp", user="42")
        assert await tools.chat("hola") == "hola"
        await tools.pet_status("working", "Ordenar")
        await tools.pet_status("done", "Listo")
        await tools.pet_status("error", "Falló")
        await tools.pet_emotion("celebrate")
        assert await tools.list_folders() == []
        assert await tools.tasks() == []
        assert (await tools.ask_permission("borrar", 5)).startswith("DENEGADO")

    async def with_denial(core):
        original = engine.confirmations.ask

        async def deny(action, **kwargs):
            return await original(action, timeout=0.05)

        engine.confirmations.ask = deny
        await scenario(core)

    run(engine, with_denial)
    types = [events.get_nowait()["type"] for _ in range(events.qsize())]
    assert {"agent.working", "agent.done", "agent.error", "emotion"} <= set(types)


def test_los_avisos_filtrados_siguen_llegando_al_telefono():
    reminder = {"type": "reminder.due", "data": {"id": 1, "title": "x", "text": "⏰ x",
                                                  "remote": True, "private": False}}  # fmt: skip
    nudge = {"type": "nudge", "data": {"text": "todo", "kind": "tasks", "tasks": 2, "overdue": 1,
                                        "notifications": 0, "remote": True,
                                        "shareable": "público"}}  # fmt: skip
    assert to_phone(remote_view(reminder, tasks=True))[0] == "⏰ x"
    assert to_phone(remote_view(nudge, tasks=True))[0] == "público"


def olvidar(engine, approved):
    sent = []

    async def reply_text(text):
        sent.append(text)

    async def ask(action, **kwargs):
        return approved

    engine.confirmations.ask = ask

    async def scenario(core):
        update = SimpleNamespace(
            effective_chat=SimpleNamespace(id=10),
            effective_user=SimpleNamespace(id=20),
            effective_message=SimpleNamespace(reply_text=reply_text),
        )
        context = SimpleNamespace(
            application=SimpleNamespace(bot_data={"core": core, "persona": load_persona("dva")})
        )
        await forget_command(update, context)

    run(engine, scenario)
    return sent


def test_olvidar_en_telegram_explica_el_rechazo(tmp_path):
    engine = make_engine(tmp_path)
    engine.remember("20", "dato")
    sent = olvidar(engine, approved=False)
    assert "isla" in sent[0] and "No borré nada" in sent[-1]
    assert engine.memories("20") == ["dato"]


def test_olvidar_en_telegram_borra_si_se_aprueba(tmp_path):
    engine = make_engine(tmp_path)
    engine.remember("20", "dato")
    assert "1" in olvidar(engine, approved=True)[-1]
    assert engine.memories("20") == []
