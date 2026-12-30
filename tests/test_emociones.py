"""La emoción de Hanna ([MOOD:x]): se lee, se propaga y la etiqueta nunca sale (T-124)."""

import asyncio
import time

import pytest
from test_server import make_client, make_engine

from ai.prompts import FORMAT_RULES, with_mood_reminder
from ai.text_utils import (
    MOOD_EMOTIONS,
    clean_for_speech,
    extract_mood,
    parse_message,
    split_into_messages,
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
    assert all(mood in FORMAT_RULES and mood in with_mood_reminder("") for mood in MOOD_EMOTIONS)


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
        ("Hola [HAPPY:x]", "happy"),
        ("Hola\n[EXCITED:x]", "excited"),
        ("Hola [ proud = X ]", "proud"),
        ("Hola [love:love]", "love"),
        ("Hola [sad:]", "sad"),
        ("Hola [FELIZ:x]", None),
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


def test_brackets_that_only_look_like_a_copied_tag_stay():
    for raw in ("`d[happy:x]`", "Ejes [y:x]", "[love: 3 puntos]", "usa a[feliz:x] = 1",
                "la nota [clave:x] va en medio"):  # fmt: skip
        assert extract_mood(raw) == (raw, None)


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


def test_the_model_is_reminded_of_the_tag_but_the_reminder_is_not_stored(tmp_path):
    engine = make_engine(tmp_path, "[MOOD:sad] Lo siento.", "[MOOD:chill] Adiós.")
    replies = run(engine.chat("s", "u", "me despidieron"))
    assert replies[0].text == "Lo siento." and replies[0].emotion == "sad"
    run(engine.chat("s", "u", "me voy"))
    sent = engine.ai.providers["ollama"].client.calls[-1]["messages"]
    assert sent[-1]["content"] == with_mood_reminder("me voy")  # Solo en el mensaje actual
    assert "SISTEMA" not in str(sent[1:-1]) and "SISTEMA" not in str(engine.ai.history.get("s"))


def test_audio_is_only_encouraged_when_asked():
    for asked in ("Mándame un audio", "respóndeme con tu VOZ"):
        assert "añade [AUDIO]" in with_mood_reminder(asked)
    assert "No añadas [AUDIO]" in with_mood_reminder("hola")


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


@pytest.mark.parametrize(
    "raw",
    [
        "pulsa [dance] para empezar",
        "La clave [love] va primero.",
        "Opciones: [happy], [proud] o ninguna",
        "```\nestado = [happy]\n```",
        "```py\nx = 1\n[dance]\n",  # Bloque sin cerrar
        "escribe `[love]`",
        "usa `a = [happy]` y ya",
    ],
)
def test_bare_word_that_does_not_close_or_is_code_stays(raw):
    assert extract_mood(raw) == (raw, None)


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("Hola [love]\n¿Qué tal?", "Hola \n¿Qué tal?"),
        ("Hola [love] --- Adiós", "Hola  --- Adiós"),
        ("Hola [love]---Adiós", "Hola ---Adiós"),
        ("Hola [love] [AUDIO]", "Hola  [AUDIO]"),
        ("Hola [love][GIF: 🎉] [sticker]", "Hola [GIF: 🎉] [sticker]"),
        ("`x` Hola [love]", "`x` Hola"),
    ],
)
def test_bare_word_that_closes_a_bubble_is_removed(raw, clean):
    assert extract_mood(raw) == (clean, "love")


@pytest.mark.parametrize(
    ("raw", "mood"),
    [
        ("[love] [happy]", "happy"),
        ("[excited] [MOOD:love]", "love"),
        ("[happy] [AUDIO] [love]", "love"),
        ("Hola [HAPPY:x] [AUDIO]", "happy"),
    ],
)
def test_consecutive_closing_tags_are_all_removed(raw, mood):
    text, found = extract_mood(raw)
    assert found == mood and "[" not in text.replace("[AUDIO]", "")
    assert extract_mood(text) == (text, None)


def test_delimiter_inside_a_code_block_does_not_split_it():
    code = "```yaml\na: 1\n---\nestado: [happy]\n```"
    for raw in ("Archivo:\n" + code, "Archivo:\n" + code + "\n---\nListo"):
        text, mood = extract_mood(raw)
        bubbles = split_into_messages(text)
        assert mood is None and code in bubbles[0]
        assert "estado: [happy]" in parse_message(bubbles[0]).text
    assert bubbles[-1] == "Listo"


def test_code_block_is_not_split_from_its_fences():
    code = "```\n" + "estado = [happy]\n" * 8 + "```"
    for raw in (code, "Mira este código, es el que te decía antes:\n" + code):
        bubbles = split_into_messages(raw)
        assert bubbles[-1] == code
        assert "[happy]" in parse_message(bubbles[-1]).text


@pytest.mark.parametrize(
    "raw",
    [
        "un [mood board] nuevo",
        "la variable [MOOD_STATE]",
        "plantilla [Mood: ánimo del usuario]",
        "[MOOD:furiosa]",
        "[MOOD:happy",
        "[MO",
    ],
)
def test_user_text_that_only_looks_like_the_tag_stays(raw):
    assert without_mood(raw) == raw


def test_user_closed_tag_is_removed():
    assert without_mood("a [MOOD] b [ mood : Shy ] c [[MOOD:sad]]") == "a  b  c"


@pytest.mark.parametrize(
    "unit",
    [
        "[",
        "[happy] ",
        "[happy]" + " " * 50,
        "[MOOD ",
        "` ",
        "```\n",
        "[happy [AUDIO] ",
        "---",
        "```a```---",
    ],
)
def test_long_texts_are_not_quadratic(unit):
    raw = unit * (200_000 // len(unit)) + "x"
    start = time.perf_counter()
    extract_mood(raw)
    without_mood(raw)
    split_into_messages(raw)
    assert time.perf_counter() - start < 2
