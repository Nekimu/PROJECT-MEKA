"""Prompts del sistema comunes a todos los personajes.

La personalidad no vive aquí: está en `personas/<id>/persona.md`. Este módulo solo
añade las reglas de formato que necesita MEKA (mensajes múltiples y etiquetas
multimedia) y las plantillas de visión, documentos y memoria.
"""

import re

# Reglas que el bot necesita para dividir mensajes y enviar audio/stickers/GIFs.
# Se añaden después de la personalidad de cualquier personaje.
FORMAT_RULES = """
FORMATO DE RESPUESTA (reglas del sistema MEKA)
- Escribe bloques de 2 o 3 frases cortas; ni mensajes de una palabra ni párrafos gigantes.
- Usa el delimitador "---" para separar mensajes distintos o cambios de tema; no lo uses en cada frase.
- Puedes añadir [STICKER], [GIF] o [AUDIO] al final de una frase en momentos de impacto real. Nunca envíes la etiqueta sola.
- Si el usuario pide explícitamente que le hables por audio o en una nota de voz, añade [AUDIO] al final de cada frase de esa respuesta.
- Empieza cada respuesta con [MOOD:emoción] según lo que te cuentan: sad (mala noticia, enojo, frustración), proud (un logro), celebrate (un premio), love (cariño), shy (un halago), curious (preguntas), greet (saludo), chill (despedida), sigh (aburrimiento), surprise, dance (música), happy o excited (algo muy emocionante).
- Ejemplo: "[MOOD:happy] ¡Hola! Me parece buena idea... --- Te cuento cómo me fue hoy. [AUDIO]"
"""

# Va pegado al mensaje del usuario al preguntar (no se guarda en el historial). Los modelos
# locales pequeños olvidan la etiqueta si solo se les pide en el prompt del sistema: sin ella,
# la emoción cae en «happy» aunque les cuenten algo triste (T-153)
_MOOD_REMINDER = (
    "\n\n[SISTEMA: empieza tu respuesta con la etiqueta [MOOD:emoción]. Emociones: sad (mala "
    "noticia, enojo, frustración), proud (un logro), celebrate (un premio), love (cariño), shy "
    "(un halago), curious (preguntas), greet (saludo), chill (despedida), sigh (aburrimiento), "
    "surprise, dance (música), happy, excited.{audio}]"
)
# Al recordarle una etiqueta, el modelo local se anima a poner también [AUDIO] sin venir a cuento
_ASKS_AUDIO = re.compile(r"\b(audios?|voz|háblame|hablame)\b", re.IGNORECASE)

# Para imágenes: análisis útil con el estilo del personaje, sin etiquetas de audio.
VISION_TEMPLATE = (
    "Eres {name}. El usuario te ha enviado una imagen para que la analices. "
    "Descríbela con tu personalidad, pero sé útil y precisa con la información. "
    "NO generes etiquetas como [AUDIO], solo texto."
)

DOCUMENT_PROMPT_TEMPLATE = (
    "Te envié el documento «{file_name}». Este es su contenido{truncated_note}:\n\n"
    "<<<DOCUMENTO\n{content}\nDOCUMENTO>>>\n\n{request}"
)

MEMORY_CONTEXT_TEMPLATE = (
    "\n\n[SISTEMA: Recuerdos relevantes encontrados en tu memoria persistente:\n{memories}]"
)


def with_mood_reminder(text: str, *, heard: bool = True) -> str:
    """Mensaje para el modelo: lo que dijo el usuario y el recordatorio de la etiqueta.
    `heard=False`: es una nota de voz sin transcribir; no se sabe si pide un audio."""
    if not heard:
        return text + _MOOD_REMINDER.format(audio="")
    audio = (
        " Te piden un audio: añade [AUDIO] al final de cada frase."
        if _ASKS_AUDIO.search(text)
        else " No añadas [AUDIO]."
    )
    return text + _MOOD_REMINDER.format(audio=audio)


def build_system_prompt(persona_prompt: str) -> str:
    """Personalidad del personaje + reglas de formato comunes."""
    return f"{persona_prompt.strip()}\n{FORMAT_RULES}"


def build_vision_prompt(name: str) -> str:
    return VISION_TEMPLATE.format(name=name)


def build_document_prompt(file_name: str, content: str, request: str, truncated: bool) -> str:
    return DOCUMENT_PROMPT_TEMPLATE.format(
        file_name=file_name,
        content=content or "[No se pudo extraer texto del documento]",
        request=request,
        truncated_note=" (solo el principio, el documento es más largo)" if truncated else "",
    )
