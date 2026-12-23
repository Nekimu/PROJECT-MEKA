"""Base y tipos comunes del esquema de configuración (T-009).

Modo estricto: "false" o 1 no valen como booleano, ni "8765" como número. Solo se valida: los
valores por defecto siguen siendo los del código que lee cada clave, así que en el esquema todo es
`None` (clave ausente). `| None` solo donde el código admite la clave vacía.
"""

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class Section(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")


def _regex(value: str) -> str:
    try:
        groups = re.compile(value).groups
    except re.error:
        raise ValueError("una expresión regular válida") from None
    if value and not groups:
        raise ValueError("una expresión regular con un grupo (...) para lo que se recuerda")
    return value


def _hour(value: str) -> str:
    if not re.fullmatch(r"([01]?\d|2[0-3]):[0-5]\d", value):
        raise ValueError('una hora "HH:MM"')
    return value


def _log_level(value: str) -> str:
    if value.upper() not in ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"):
        raise ValueError("DEBUG, INFO, WARNING, ERROR o CRITICAL")
    return value


def _sandbox(value: str) -> str:
    if value.lower() not in ("low_integrity", "off"):
        raise ValueError('"low_integrity" o "off" (entre comillas)')
    return value


Count = Annotated[int, Field(ge=0)]
Positive = Annotated[int, Field(ge=1)]
Number = Annotated[float, Field(ge=0)]
Ratio = Annotated[float, Field(ge=0, le=1)]
Port = Annotated[int, Field(ge=1, le=65535)]
Texts = list[str] | None
Free = dict[str, Any] | None
KeepAlive = int | float | str | None
ProviderName = Literal["ollama", "claude", "gemini", "openai_compat"]
MaybeProvider = Literal["", "ollama", "claude", "gemini", "openai_compat"] | None
Capabilities = list[Literal["text", "vision", "audio", "pdf"]] | None


def as_switch(value):
    """`notifications: false` es la forma corta de `{enabled: false}`."""
    return {"enabled": value} if isinstance(value, bool) else value
