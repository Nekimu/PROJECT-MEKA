"""Utilidades puras de texto: etiquetas multimedia, limpieza y división de respuestas."""

import re
from dataclasses import dataclass

MESSAGE_DELIMITER = "---"
# El modelo local a veces añade algo tras dos puntos: [STICKER: 😎]
TAG_PATTERN = re.compile(r"\[(STICKER|GIF|AUDIO)(?:[ \t]*:[^\[\]\n]{0,40})?\]", re.IGNORECASE)
# Emoción opcional de una respuesta: [MOOD:x]. El modelo solo elige emociones conversacionales;
# los estados del sistema (error, thinking, working, sleeping...) los pone el núcleo
MOOD_EMOTIONS = frozenset({
    "happy", "sad", "celebrate", "greet", "love", "sigh", "surprise", "excited", "shy",
    "chill", "curious", "proud", "dance",
})  # fmt: skip
DEFAULT_EMOTION = "happy"
# Toda forma de la etiqueta: cerrada, sin cerrar ([MOOD:hap), cortada al final ([MO) o, como
# a veces la escribe el modelo local, sin «MOOD» ([excited], [EXCITE], [laugh]). Esta última
# no se toca dentro de código o enlaces: caras[happy], [love](https://…)
_BARE_MOODS = "|".join(sorted(MOOD_EMOTIONS | {"excite", "laugh"}))
_EXPLICIT = r"\[+[ \t]*MOOD(?![A-Za-z])(?:([^\[\]\n]{0,40})\]+|([ \t]*[:=]?[ \t]*[\w-]*))"
USER_MOOD_PATTERN = re.compile(_EXPLICIT, re.IGNORECASE)
MOOD_PATTERN = re.compile(
    _EXPLICIT + r"|\[+[ \t]*M(?:O(?:O)?)?\s*\Z"
    rf"|(?<![\w\[\])])\[+[ \t]*({_BARE_MOODS})[ \t]*\]+(?![\[\](\w])",
    re.IGNORECASE,
)
# Descripciones de rol como "(se sonroja)" o "*sonríe*"
ROLEPLAY_PATTERN = re.compile(r"\([^()\n]*\)|\*[^*\n]*\*")
# Emojis y símbolos que el TTS no debe leer (se conserva la puntuación expresiva)
NON_SPEECH_PATTERN = re.compile(r"[^\w\s.,!¡?¿:;\-\"']")
# Telegram rechaza mensajes de más de 4096 caracteres; se deja margen para los emojis,
# que Telegram cuenta como dos unidades UTF-16.
MAX_MESSAGE_CHARS = 4000


@dataclass(frozen=True)
class ParsedMessage:
    """Un mensaje del modelo ya separado en texto limpio y peticiones multimedia."""

    text: str
    wants_audio: bool = False
    wants_sticker: bool = False
    wants_gif: bool = False


def extract_mood(text: str) -> tuple[str, str | None]:
    """Quita toda etiqueta [MOOD] y devuelve (texto, última emoción válida o None)."""
    found = [
        (m[1] or m[2] or m[3] or "").strip(" \t:=*_\"'").lower()
        for m in MOOD_PATTERN.finditer(text)
    ]
    if not found:
        return text, None
    # Si la etiqueta iba sola en su burbuja, sobra también el delimitador
    cleaned = MOOD_PATTERN.sub("", text).strip()
    while cleaned.endswith(MESSAGE_DELIMITER):
        cleaned = cleaned.removesuffix(MESSAGE_DELIMITER).rstrip()
    valid = [mood for mood in found if mood in MOOD_EMOTIONS]
    return cleaned, valid[-1] if valid else None


def without_mood(text: str) -> str:
    """Mensaje del usuario sin [MOOD:x]: así el modelo no la copia ni fija su emoción. Lo
    demás que escriba entre corchetes es suyo y no se toca."""
    if not USER_MOOD_PATTERN.search(text):
        return text
    return USER_MOOD_PATTERN.sub("", text).strip() or "..."


def strip_tags(text: str) -> str:
    return TAG_PATTERN.sub("", extract_mood(text)[0])


def strip_roleplay(text: str) -> str:
    return ROLEPLAY_PATTERN.sub("", text)


def _tidy(text: str) -> str:
    """Colapsa espacios repetidos sin perder los saltos de línea."""
    lines = (re.sub(r"[ \t]{2,}", " ", line).strip() for line in text.splitlines())
    return "\n".join(line for line in lines if line).strip()


def parse_message(raw: str, *, remove_roleplay: bool = True) -> ParsedMessage:
    """
    Detecta [AUDIO]/[STICKER]/[GIF] y devuelve el texto listo para enviarse al chat.

    `remove_roleplay=False` conserva los paréntesis: en el análisis de documentos e
    imágenes suelen contener datos ("200 € (IVA incluido)"), no acotaciones de rol.
    """
    tags = {tag.upper() for tag in TAG_PATTERN.findall(raw)}
    text = strip_tags(raw)
    if remove_roleplay:
        text = strip_roleplay(text)
    return ParsedMessage(
        text=_tidy(text),
        wants_audio="AUDIO" in tags,
        wants_sticker="STICKER" in tags,
        wants_gif="GIF" in tags,
    )


def clean_for_speech(text: str) -> str:
    """Texto apto para TTS: sin etiquetas, acotaciones, emojis ni espacios sobrantes."""
    text = strip_roleplay(strip_tags(text))
    text = NON_SPEECH_PATTERN.sub("", text)
    return " ".join(text.split())


def split_into_messages(raw_text: str, long_message: int = 100) -> list[str]:
    """
    Divide la respuesta del modelo en "burbujas" de chat: primero por el delimitador
    `---`; si no lo usó y el texto es largo, por saltos de línea y, como último
    recurso, por oraciones.
    """
    messages = [part.strip() for part in raw_text.split(MESSAGE_DELIMITER) if part.strip()]
    if len(messages) == 1 and len(raw_text) > long_message:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        if len(lines) > 1:
            return lines
        return [s.strip() for s in re.split(r"(?<=[.!?])\s+", raw_text) if s.strip()]
    return messages


def chunk_text(text: str, limit: int = MAX_MESSAGE_CHARS) -> list[str]:
    """Trocea un texto para que cada parte quepa en un mensaje de Telegram."""
    chunks = []
    while len(text) > limit:
        cut = text.rfind("\n", 0, limit + 1)
        if cut <= 0:
            cut = text.rfind(" ", 0, limit + 1)
        if cut <= 0:
            cut = limit
        piece, text = text[:cut].rstrip(), text[cut:].lstrip()
        if piece:
            chunks.append(piece)
    if text.strip():
        chunks.append(text)
    return chunks


def split_paragraphs(raw_text: str) -> list[str]:
    """Divide en párrafos (doble salto de línea); útil para análisis de imágenes."""
    paragraphs = [p.strip() for p in raw_text.split("\n\n") if p.strip()]
    return paragraphs or ([raw_text.strip()] if raw_text.strip() else [])
