"""Reiniciar la conversación mientras se genera una respuesta: lo que estaba en curso no se
guarda en la sesión nueva (podría ser privado y acabar en la nube)."""

import asyncio

import pytest

from tests.fakes import FakeProvider
from tests.test_server import make_engine

CAPS = ("text", "vision", "audio", "pdf")


class ResetMidway(FakeProvider):
    """Ejecuta `during` mientras «genera»."""

    during = None

    async def chat(self, system, messages, *, vision=False):
        reply = await super().chat(system, messages, vision=vision)
        if self.during:
            self.during()
        return reply


def build(tmp_path):
    engine = make_engine(tmp_path)
    local = ResetMidway("ollama", "respuesta", "otra", local=True, capabilities=CAPS)
    engine.ai.providers["ollama"] = local
    return engine, local


def run(coro):
    return asyncio.run(coro)


def call(engine, kind, tmp_path):
    ai = engine.ai
    file = tmp_path / "x.bin"
    file.write_bytes(b"x")
    if kind == "texto":
        return ai.answer("s", "u", "secreto", private=True)
    if kind == "imagen":
        return ai.answer_image("s", "secreto", file, private=True)
    if kind == "pdf":
        return ai.answer_pdf("s", "u", file, "secreto", private=True)
    return ai.answer_audio("s", "u", file, private=True)


@pytest.mark.parametrize("kind", ["texto", "imagen", "pdf", "audio"])
def test_reset_while_answering_saves_nothing(tmp_path, kind):
    engine, local = build(tmp_path)
    local.during = lambda: engine.reset("s")
    assert run(call(engine, kind, tmp_path)).ok
    assert engine.ai.history.get("s") == []
    assert not engine.is_private("s")


def test_queued_private_message_stays_local_and_out_of_the_new_session(tmp_path):
    """Un mensaje que esperaba turno al hacer reset conserva la privacidad con la que llegó."""
    engine, _local = build(tmp_path)
    engine.mark_private("s")

    async def scenario():
        async with engine.lock:
            queued = asyncio.create_task(engine.chat("s", "u", "lo de antes", audio=False))
            await asyncio.sleep(0)
            engine.reset("s")
        return await queued

    replies = run(scenario())
    assert replies[0].private
    assert engine.ai.history.get("s") == [] and not engine.is_private("s")


def test_reset_while_extracting_a_document(tmp_path, monkeypatch):
    import core.media

    engine, _local = build(tmp_path)
    engine.ai.private_documents = False
    engine.mark_private("s")

    def extract(path, limit):
        engine.reset("s")
        return type("E", (), {"text": "secreto", "truncated": False})()

    monkeypatch.setattr(core.media, "extract_text", extract)
    doc = tmp_path / "a.txt"
    doc.write_text("x", encoding="utf-8")
    assert run(engine.analyze_file("s", "u", doc, "a.txt"))[0].private
    assert engine.ai.history.get("s") == [] and not engine.is_private("s")


def test_marking_private_while_the_cloud_answers_keeps_the_exchange_private(tmp_path):
    engine, _ = build(tmp_path)
    cloud = ResetMidway("claude", "desde la nube", local=False)
    cloud.during = lambda: engine.mark_private("s")
    engine.ai.providers["claude"] = cloud
    engine.ai.router.routes["chat"] = "claude"
    run(engine.ai.answer("s", "u", "hola"))
    assert [m["content"] for m in engine.ai.history.get("s")] == ["hola", "desde la nube"]
    assert engine.is_private("s")
    assert run(engine.ai.answer("s", "u", "sigue")).private and len(cloud.calls) == 1
