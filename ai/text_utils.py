"""Utilidades puras de texto: etiquetas multimedia, limpieza y división de respuestas."""

import re
from bisect import bisect_right
from dataclasses import dataclass

from ai.roleplay import CODE_PATTERN, FENCE_PATTERN, strip_roleplay

MESSAGE_DELIMITER = "---"
# El modelo local a veces añade algo tras dos puntos: [STICKER: 😎]
_TAG_END = r"(?:[ \t]*:[^\[\]\n]{0,40})?\]"
TAG_PATTERN = re.compile(r"\[(STICKER|GIF|AUDIO)" + _TAG_END, re.IGNORECASE)
# Emoción opcional de una respuesta: [MOOD:x]. El modelo solo elige emociones conversacionales;
# los estados del sistema (error, thinking, working, sleeping...) los pone el núcleo
MOOD_EMOTIONS = frozenset({
    "happy", "sad", "celebrate", "greet", "love", "sigh", "surprise", "excited", "shy",
    "chill", "curious", "proud", "dance",
})  # fmt: skip
DEFAULT_EMOTION = "happy"
# Toda forma de la etiqueta: cerrada, sin cerrar ([MOOD:hap), cortada al final ([MO) o, como
# a veces la escribe el modelo local, sin «MOOD» ([excited], [EXCITE], [laugh]). Esta última
# puede ser texto legítimo: solo se quita si cierra la burbuja o la respuesta (detrás, como
# mucho, etiquetas multimedia) y está fuera del código
_BARE_MOODS = "|".join(sorted(MOOD_EMOTIONS | {"excite", "laugh"}))
# El modelo copia el «:x» de la instrucción: [HAPPY:x], [FELIZ:x], [happy:happy]
_COPIED = rf"({_BARE_MOODS})[ \t]*[:=][ \t]*(?:x|{_BARE_MOODS})?[ \t]*|([^\W\d_]{{3,15}})[ \t]*[:=][ \t]*x[ \t]*"
_EXPLICIT = r"\[+[ \t]*MOOD(?![A-Za-z])(?:([^\[\]\n]{0,40})\]+|([ \t]*[:=]?[ \t]*[\w-]*))"
_CLOSES = rf"(?=[ \t]*(?:\[(?:STICKER|GIF|AUDIO){_TAG_END}[ \t]*)*(?:[\r\n]|---|\Z))"
# `(?<!\[)`: una ristra de corchetes se prueba una sola vez (si no, coste cuadrático)
MOOD_PATTERN = re.compile(
    rf"(?<!\[)(?:{_EXPLICIT}|\[+[ \t]*M(?:O(?:O)?)?\s*\Z"
    rf"|(?<![\w\])])\[+[ \t]*(?:{_COPIED}|({_BARE_MOODS})[ \t]*)\]+{_CLOSES})",
    re.IGNORECASE,
)
# En lo que escribe el usuario solo cuentan [MOOD] y [MOOD:emoción] bien cerradas
USER_MOOD_PATTERN = re.compile(
    rf"(?<!\[)\[+[ \t]*MOOD[ \t]*(?::[ \t]*(?:{'|'.join(sorted(MOOD_EMOTIONS))})[ \t]*)?\]+",
    re.IGNORECASE,
)
# Bloque ``` o delimitador: el `---` de dentro de un bloque no parte la burbuja
_FENCE_OR_DELIMITER = re.compile(rf"(```.*?(?:```|\Z))|{MESSAGE_DELIMITER}", re.DOTALL)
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
    """Quita las etiquetas de emoción y devuelve (texto, última emoción válida o None)."""
    code: list[tuple[int, int]] = []
    found: list[str] = []

    def drop(m: re.Match) -> str:
        bare = m[3] or m[4] or m[5]
        if bare:  # Sin «MOOD»: dentro de código es texto
            i = bisect_right(code, (m.start(), len(m.string))) - 1
            if i >= 0 and m.start() < code[i][1]:
                return m[0]
        found.append((m[1] or m[2] or bare or "").strip(" \t:=*_\"'").lower())
        return ""

    # Con etiquetas seguidas («[love] [happy]») cada pasada descubre la anterior. Tope fijo:
    # mirar toda la ristra desde el patrón tendría coste cuadrático
    cleaned, moods = text, []
    for _ in range(4):
        code = [m.span() for m in CODE_PATTERN.finditer(cleaned)]
        found = []
        cleaned = MOOD_PATTERN.sub(drop, cleaned)
        if not found:
            break
        moods = found + moods  # Las de pasadas posteriores estaban antes en el texto
    if not moods:
        return text, None
    # Si la etiqueta iba sola en su burbuja, sobra también el delimitador
    cleaned = cleaned.strip()
    while cleaned.endswith(MESSAGE_DELIMITER):
        cleaned = cleaned.removesuffix(MESSAGE_DELIMITER).rstrip()
    valid = [mood for mood in moods if mood in MOOD_EMOTIONS]
    return cleaned, valid[-1] if valid else None


def without_mood(text: str) -> str:
    """Mensaje del usuario sin [MOOD] ni [MOOD:x]: así el modelo no la copia ni fija su
    emoción. Lo demás que escriba entre corchetes es suyo y no se toca."""
    if not USER_MOOD_PATTERN.search(text):
        return text
    return USER_MOOD_PATTERN.sub("", text).strip() or "..."


def strip_tags(text: str) -> str:
    return TAG_PATTERN.sub("", extract_mood(text)[0])


def _tidy(text: str) -> str:
    """Colapsa espacios repetidos sin perder los saltos de línea ni la sangría del código."""
    lines, inside = [], False
    for line in text.splitlines():
        fences = line.count("```")
        if not inside and not fences:
            line = re.sub(r"[ \t]{2,}", " ", line).strip()
        if line.strip() or inside:
            lines.append(line.rstrip())
        inside ^= bool(fences % 2)
    return "\n".join(lines).strip()


def parse_message(raw: str, *, remove_roleplay: bool = True) -> ParsedMessage:
    """
    Detecta [AUDIO]/[STICKER]/[GIF] y devuelve el texto listo para enviarse al chat.

    `remove_roleplay=False` no busca acotaciones de rol: en el análisis de documentos e
    imágenes todo el texto son datos.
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
    text = FENCE_PATTERN.sub(" ", strip_roleplay(strip_tags(text)))  # El código no se lee en voz
    text = NON_SPEECH_PATTERN.sub("", text)
    return " ".join(text.split())


def _lines(text: str) -> list[str]:
    """Líneas no vacías; un bloque ``` va entero, para no separar el código de sus marcas."""
    units, inside = [], False
    for line in text.splitlines():
        if inside:
            units[-1].append(line)
        elif line.strip():
            units.append([line])
        if line.count("```") % 2:
            inside = not inside
    return ["\n".join(unit).strip() for unit in units]


def _bubbles(text: str) -> list[str]:
    """Parte por `---`, salvo dentro de un bloque ``` (p. ej. YAML)."""
    parts, start = [], 0
    for m in _FENCE_OR_DELIMITER.finditer(text):
        if not m[1]:
            parts.append(text[start : m.start()])
            start = m.end()
    parts.append(text[start:])
    return [part.strip() for part in parts if part.strip()]


def split_into_messages(raw_text: str, long_message: int = 100) -> list[str]:
    """
    Divide la respuesta del modelo en "burbujas" de chat: primero por el delimitador
    `---`; si no lo usó y el texto es largo, por saltos de línea y, como último
    recurso, por oraciones (nunca si hay un bloque de código).
    """
    messages = _bubbles(raw_text)
    if len(messages) == 1 and len(raw_text) > long_message:
        lines = _lines(raw_text)
        if len(lines) > 1:
            return lines
        if "```" in raw_text:
            return messages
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
