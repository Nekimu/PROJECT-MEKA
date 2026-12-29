"""Filtro de registro: el token nunca debe aparecer en los logs (p. ej. `GET /v1/events?token=...`)."""

import logging
import re

_TOKEN = re.compile(r"(?i)([?&;]token=)[^\s&\"']+")
_PROTOCOL = re.compile(r"(meka\.token\.)[^\s,\"']+")


def redact(text: str) -> str:
    """`?token=abc` → `?token=***` y `meka.token.abc` → `meka.token.***`."""
    return _PROTOCOL.sub(r"\1***", _TOKEN.sub(r"\1***", text))


class RedactToken(logging.Filter):
    """Oculta el token en el mensaje ya formateado (uvicorn lo pasa como argumentos)."""

    def filter(self, record: logging.LogRecord) -> bool:
        # En sitio (mensaje y argumentos): QuietPolling lee los argumentos de uvicorn.access
        if isinstance(record.msg, str):
            record.msg = redact(record.msg)
        if isinstance(record.args, tuple):
            record.args = tuple(redact(a) if isinstance(a, str) else a for a in record.args)
        return True


def install(*names: str):
    """Añade el filtro (una sola vez) a los registros de uvicorn."""
    for name in names or ("uvicorn", "uvicorn.access", "uvicorn.error"):
        target = logging.getLogger(name)
        if not any(isinstance(f, RedactToken) for f in target.filters):
            target.addFilter(RedactToken())
