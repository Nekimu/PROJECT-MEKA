"""Lo privado nunca se sintetiza con un TTS en la nube (edge-tts): solo voces locales."""

import asyncio

import pytest

from ai.tts import TTSService
from tests.fakes import FakeProvider
from tests.test_server import make_engine


def run(coro):
    return asyncio.run(coro)


def tts_with_spies(tmp_path, **config):
    """TTSService real con motores sustituidos: anota qué motor recibió cada texto."""
    tts = TTSService(
        {
            "paths": {"temp_dir": str(tmp_path)},
            "tts": {"enabled": True, "convert_to_ogg": False, **config},
        }
    )
    used = []
    for name, engine in tts.engines.items():

        async def synthesize(text, output_dir, name=name):
            used.append((name, text))
            path = output_dir / f"{len(used)}.wav"
            path.write_bytes(b"x")
            return path

        engine.synthesize = synthesize
    return tts, used


def test_engines_declare_if_they_are_local(tmp_path):
    local = {
        name: TTSService({"tts": {"engine": name}}).engines[name].local
        for name in ("edge-tts", "piper", "qwen-tts")
    }
    assert local == {"edge-tts": False, "piper": True, "qwen-tts": True}


@pytest.mark.parametrize(
    "config, expected",
    [
        ({"engine": "edge-tts"}, []),
        ({"engine": "edge-tts", "fallback_engine": "piper"}, ["piper"]),
        ({"engine": "piper", "fallback_engine": "edge-tts"}, ["piper"]),
    ],
)
def test_private_text_only_reaches_local_engines(tmp_path, config, expected):
    tts, used = tts_with_spies(tmp_path, **config)
    result = run(tts.generate_audio("mi secreto", private=True))
    assert [name for name, _ in used] == expected
    assert (result is None) == (not expected)


def test_private_never_falls_back_to_the_cloud(tmp_path):
    tts, used = tts_with_spies(tmp_path, engine="piper", fallback_engine="edge-tts")

    async def broken(text, output_dir):
        return None

    tts.engines["piper"].synthesize = broken
    assert run(tts.generate_audio("secreto", private=True)) is None
    assert used == []


def engine_with_edge(tmp_path, *replies):
    engine = make_engine(tmp_path)
    engine.ai.providers["ollama"] = FakeProvider("ollama", *replies, local=True)
    engine.tts, used = tts_with_spies(tmp_path, engine="edge-tts")
    return engine, used


def chat(engine, text, **kwargs):
    return run(engine.chat("s", "u", text, **kwargs))


def test_private_chat_answers_with_text_only(tmp_path):
    engine, used = engine_with_edge(tmp_path, "tu secreto [AUDIO]")
    replies = chat(engine, "hola", private=True)
    assert replies[0].text == "tu secreto" and replies[0].audio is None and used == []


def test_public_chat_still_speaks(tmp_path):
    engine, used = engine_with_edge(tmp_path, "buenos días [AUDIO]")
    assert chat(engine, "hola")[0].audio and used


def test_private_task_titles_are_not_spoken_in_the_cloud(tmp_path):
    engine, used = engine_with_edge(tmp_path, "vale [AUDIO]")
    engine.tasks.add("u", "cita con el psiquiatra", private=True)
    replies = chat(engine, "qué tengo pendiente")
    assert any("psiquiatra" in r.text for r in replies)
    assert used == [] and all(r.audio is None for r in replies)


def test_private_memories_in_context_keep_the_voice_local(tmp_path):
    engine, used = engine_with_edge(tmp_path, "tomas litio [AUDIO]")
    engine.memory.add_fact("u", "tomo litio cada noche", private=True)
    replies = chat(engine, "te acuerdas de mi medicina? tomo litio")
    assert "litio" in engine.ai.providers["ollama"].calls[0]["system"]
    assert replies[0].audio is None and used == []


def test_public_memories_do_not_silence_the_voice(tmp_path):
    engine, _used = engine_with_edge(tmp_path, "te gusta el azul [AUDIO]")
    engine.memory.add_fact("u", "me gusta el color azul")
    assert chat(engine, "te acuerdas de mi color?")[0].audio


def test_sensitive_reply_or_speech_stays_local(tmp_path):
    engine, used = engine_with_edge(tmp_path, "tu clave es Abc12345 [AUDIO]")
    assert chat(engine, "hola")[0].audio is None
    assert run(engine.speak("mi contraseña es Abc12345")) is None
    assert run(engine.speak("buenos días"))
    assert [text for _, text in used] == ["buenos días"]
