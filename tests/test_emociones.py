"""La emoción de Hanna ([MOOD:x]): se lee, se propaga y la etiqueta nunca sale (T-124)."""

import asyncio

import pytest
from test_server import make_client, make_engine

from ai.prompts import FORMAT_RULES
from ai.text_utils import (
    MOOD_EMOTIONS,
    clean_for_speech,
    extract_mood,
    parse_message,
    without_mood,
)
from core.contract import EMOTIONS

SYSTEM_STATES = {"idle", "working", "thinking", "sleeping", "eating", "error"}
ISLAND_STATES = {"gaming", "focus", "yawn", "charging", "dizzy", "standby"}


def run(coro):
    return asyncio.run(coro)


def events(queue):
    found = []
    while not queue.empty():
        found.append(queue.get_nowait())
    return found


def test_conversational_emotions_are_part_of_the_contract():
    assert len(EMOTIONS) == 19 and not EMOTIONS & ISLAND_STATES
    assert MOOD_EMOTIONS == EMOTIONS - SYSTEM_STATES
    assert all(mood in FORMAT_RULES for mood in MOOD_EMOTIONS)


@pytest.mark.parametrize(
    ("raw", "mood"),
    [
        ("Hola [MOOD:love]", "love"),
        ("Hola [mood: Proud ]", "proud"),
        ("Hola [ MOOD : SHY ]", "shy"),
        ("[MOOD:sad] Hola", "sad"),
        ("Hola [[MOOD:chill]]", "chill"),
        ("Hola [MOOD=dance]", "dance"),
        ("Hola [MOOD:sad] [MOOD:excited]", "excited"),
        ("Hola [MOOD:sigh] [MOOD:furiosa]", "sigh"),
        ("Hola [MOOD:happy", "happy"),
        ("Hola [MOOD:hap", None),
        ("Hola [MOOD:", None),
        ("Hola [MOOD", None),
        ("Hola [MO", None),
        ("Hola [MOOD:furiosa]", None),
        ("Hola [MOOD:error]", None),
        ("Hola [MOOD:thinking]", None),
        ("Hola [MOOD]", None),
        ("Hola [excited]", "excited"),
        ("Hola [EXCITE]", None),
        ("Hola [MOOD:laugh]", None),
    ],
)
def test_tag_is_always_removed(raw, mood):
    text, found = extract_mood(raw)
    assert text.strip() == "Hola" and found == mood
    assert parse_message(raw).text == "Hola"
    assert clean_for_speech(raw) == "Hola"


def test_text_without_tag_is_untouched():
    for raw in ("I'm in the mood [AUDIO]", "Lista: [1] [M] y más", "  Hola  "):
        assert extract_mood(raw) == (raw, None)
    assert without_mood("[MOOD:sad]") == "..."


def test_words_in_brackets_inside_code_or_links_stay():
    for raw in ("usa caras[happy] = 1", "mira [love](https://a.b)", "m[0][dance]", "[shy][1]"):
        assert extract_mood(raw) == (raw, None)
    assert extract_mood("¡Genial![HAPPY]") == ("¡Genial!", "happy")
    assert without_mood("¿qué hace [dance] aquí? [M") == "¿qué hace [dance] aquí? [M"


def test_media_tags_with_a_suffix_are_not_shown():
    parsed = parse_message("Hola [STICKER: 😎] [gif : 🎉]")
    assert parsed.text == "Hola" and parsed.wants_sticker and parsed.wants_gif


def test_mood_reaches_reply_and_island_but_the_tag_goes_nowhere(tmp_path):
    engine = make_engine(tmp_path, "¡Qué bien! [AUDIO] --- Me alegra mucho. --- [MOOD:excited]")
    queue = engine.bus.subscribe()
    replies = run(engine.chat("s", "u", "aprobé"))
    assert [r.text for r in replies] == ["¡Qué bien!", "Me alegra mucho."]
    assert {r.emotion for r in replies} == {"excited"}
    message = events(queue)[-1]
    assert message["data"]["emotion"] == "excited" and "MOOD" not in str(message)
    assert "MOOD" not in str(engine.ai.history.get("s"))
    assert "MOOD" not in str(engine.tts.generated)


def test_without_valid_tag_it_is_happy(tmp_path):
    engine = make_engine(tmp_path, "Vale [MOOD:furiosa]", "Claro")
    assert run(engine.chat("s", "u", "a"))[0].emotion == "happy"
    assert run(engine.chat("s", "u", "b"))[0].emotion == "happy"


def test_failed_answer_is_error_even_if_nothing_else_says_so(tmp_path):
    engine = make_engine(tmp_path, "[MOOD:love]")  # Solo la etiqueta: respuesta vacía
    queue = engine.bus.subscribe()
    replies = run(engine.chat("s", "u", "hola"))
    assert replies[0].emotion == "error" and events(queue)[-1]["data"]["emotion"] == "error"
    assert engine.ai.history.get("s") == []


def test_user_tag_neither_reaches_the_model_nor_sets_the_mood(tmp_path):
    engine = make_engine(tmp_path, "Hola")
    replies = run(engine.chat("s", "u", "recuerda esto: me gusta el té [MOOD:love]"))
    assert replies[-1].emotion == "happy"
    calls = engine.ai.providers["ollama"].client.calls
    assert "[MOOD:love]" not in str(calls)
    assert "MOOD" not in str(engine.ai.history.get("s"))
    assert "MOOD" not in str(engine.memories("u"))


def test_document_analysis_uses_the_mood(tmp_path):
    engine = make_engine(tmp_path, "Trata de té. [MOOD:curious]")
    path = tmp_path / "nota.txt"
    path.write_text("té", encoding="utf-8")
    replies = run(engine.analyze_file("s", "u", path, "nota.txt"))
    assert replies[0].text == "Trata de té." and replies[0].emotion == "curious"


def test_websocket_reply_carries_the_mood_when_not_broadcasting(tmp_path):
    engine = make_engine(tmp_path, "¡Hola! [MOOD:greet]", broadcast=False)
    with (
        make_client(engine, token="secreto") as client,
        client.websocket_connect("/v1/events", subprotocols=["meka.token.secreto"]) as ws,
    ):
        ws.send_json({"type": "user.message", "data": {"text": "hola"}})
        for _ in range(6):
            message = ws.receive_json()
            if message["type"] == "message":
                break
    assert message["data"] == {"text": "¡Hola!", "emotion": "greet", "private": False}
