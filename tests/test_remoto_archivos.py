"""`remote` en archivos y agenda: nada privado sale del equipo (Telegram, MCP)."""

import asyncio

from tests.fakes import FakeProvider
from tests.test_server import make_engine


def run(coro):
    return asyncio.run(coro)


def local_engine(tmp_path, *replies):
    engine = make_engine(tmp_path)
    brain = FakeProvider("ollama", *replies, local=True, capabilities=("text", "vision"))
    engine.ai.providers["ollama"] = brain
    return engine, brain


def test_analyze_file_passes_remote_to_the_brain(tmp_path):
    engine, _ = local_engine(tmp_path, "resumen")
    seen = {}
    answer = engine.ai.answer

    async def spy(*args, **kwargs):
        seen.update(kwargs)
        return await answer(*args, **kwargs)

    engine.ai.answer = spy
    doc = tmp_path / "nota.txt"
    doc.write_text("contenido", encoding="utf-8")
    run(engine.analyze_file("s", "u", doc, "nota.txt", remote=True, private=True))
    assert seen["remote"] is True and seen["use_memory"] is False


def test_remote_agenda_never_carries_private_tasks(tmp_path):
    engine, brain = local_engine(tmp_path, "vale")
    engine.tasks.add("u", "cita secreta con el doctor", private=True)
    engine.tasks.add("u", "comprar pan")
    replies = run(
        engine.chat("s", "u", "qué tengo pendiente", audio=False, private=True, remote=True)
    )
    everything = brain.calls[0]["system"] + " ".join(r.text for r in replies)
    assert "comprar pan" in everything and "secreta" not in everything
