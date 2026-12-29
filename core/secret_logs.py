"""Borra un secreto de todos los registros del proceso, también de las bibliotecas y de las
trazas (python-telegram-bot cita el token en algunos errores y las URL de Telegram lo llevan)."""

import logging
import threading

_secrets: set[str] = set()
_lock = threading.Lock()
_installed = False


def redact(text: str) -> str:
    for secret in _secrets:
        text = text.replace(secret, "[token]")
    return text


def protect(secret: str):
    """A partir de ahora `secret` sale como «[token]» en cualquier registro."""
    global _installed
    with _lock:
        _secrets.add(secret)
        if _installed:
            return
        previous = logging.getLogRecordFactory()

        def factory(*args, **kwargs):
            record = previous(*args, **kwargs)
            try:
                message = record.getMessage()
                if any(s in message for s in _secrets):
                    record.msg, record.args = redact(message), ()
                if record.exc_info:
                    trace = logging.Formatter().formatException(record.exc_info)
                    if any(s in trace for s in _secrets):
                        record.exc_text, record.exc_info = redact(trace), None
            except Exception:  # Un mensaje mal formado no puede romper quien registra
                pass
            return record

        logging.setLogRecordFactory(factory)
        _installed = True
