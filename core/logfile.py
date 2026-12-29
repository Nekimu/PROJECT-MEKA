"""Registro rotativo en disco (`data/logs/core.log`): lo activa solo el Core (run.py).

El archivo persiste, así que no puede llevar contenido ni secretos:
  - los mensajes de excepción (pueden repetir texto del usuario) se cambian por su tipo, tanto en
    la traza como dentro del mensaje si se registra desde un `except`;
  - `extra={"file_msg": ...}` da la versión para disco de un aviso con datos del usuario;
  - los tokens y las consultas de las URL se ocultan.
La conversación (`log_conversation`) se imprime en la consola y nunca pasa por aquí.
"""

import contextlib
import copy
import logging
import os
import re
import sys
import time
import traceback
from logging.handlers import RotatingFileHandler
from pathlib import Path

from core.logger import ROOT_LOGGER_NAME, configure_logging
from server.logfilter import redact

LOG_PATH = Path(__file__).resolve().parent.parent / "data" / "logs" / "core.log"
RETRY_SECONDS = 60
_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_SECRETS = re.compile(r"(?i)(\bbearer\s+|\bbot(?=\d+:))[\w.:~+/=-]+")
_QUERY = re.compile(r"(/[^\s?\"']*)\?[^\s\"']*")

_handler: logging.Handler | None = None
_attached: list[logging.Logger] = []


def _chain(error: BaseException | None):
    """La excepción y sus causas, de la última a la primera."""
    seen = set()
    while error is not None and id(error) not in seen:
        seen.add(id(error))
        yield error
        error = error.__cause__ or (None if error.__suppress_context__ else error.__context__)


def _hide_messages(text: str, error: BaseException | None) -> str:
    for item in _chain(error):
        for shown in (repr(item), str(item)):
            if len(shown) >= 3:
                text = text.replace(shown, f"<{type(item).__name__}>")
    return text


def _strip_traceback(text: str) -> str:
    """Traza que llega ya escrita como mensaje (uvicorn al fallar el arranque)."""
    if "Traceback (most recent call last)" not in text:
        return text
    kept = []
    for line in text.splitlines():
        if line.startswith(("Traceback", "  ", "During handling", "The above exception")):
            kept.append(line)
        elif match := re.match(r"[\w.]+(?=:|$)", line):
            kept.append(match[0])
    return "\n".join(kept)


class FileFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        clean = copy.copy(record)  # La consola sigue viendo el mensaje completo
        message = getattr(record, "file_msg", None) or record.getMessage()
        current = record.exc_info[1] if record.exc_info else None
        message = _hide_messages(_hide_messages(message, sys.exc_info()[1]), current)
        message = _strip_traceback(message)
        if record.name.startswith("uvicorn"):
            message = _QUERY.sub(r"\1", message)
        clean.msg, clean.args = message, None
        clean.exc_text = clean.stack_info = None  # La consola puede haber guardado la traza
        return _SECRETS.sub(r"\1***", redact(_ANSI.sub("", super().format(clean))))

    def formatException(self, exc_info) -> str:
        """Dónde falló y con qué tipo, sin el mensaje de la excepción."""
        parts = []
        for error in reversed(list(_chain(exc_info[1]))):
            frames = "".join(traceback.format_tb(error.__traceback__))
            parts.append(f"{frames}{type(error).__name__}")
        return "\n".join(parts)


class SafeRotatingHandler(RotatingFileHandler):
    """Si no puede rotar o escribir (Windows: otro proceso tiene el archivo), avisa una vez."""

    _warned = False
    _retry_at = 0.0

    def shouldRollover(self, record):
        return time.monotonic() >= self._retry_at and super().shouldRollover(record)

    def doRollover(self):
        if self.stream:
            self.stream.close()
            self.stream = None
        base = self.baseFilename
        pending = f"{base}.rotando"
        try:
            os.replace(base, pending)  # Primero el actual: si está bloqueado no se toca nada
            for i in range(self.backupCount - 1, 0, -1):
                if os.path.exists(f"{base}.{i}"):
                    os.replace(f"{base}.{i}", f"{base}.{i + 1}")
            os.replace(pending, f"{base}.1")
        except OSError as e:
            self._retry_at = time.monotonic() + RETRY_SECONDS
            self.stream = self._open()
            self._warn(f"No se pudo rotar el registro ({type(e).__name__}); se sigue escribiendo")
        else:
            self.stream = self._open()

    def handleError(self, record):
        self._warn("No se pudo escribir en el archivo de registro; se sigue sin él")

    def _warn(self, text: str):
        if not self._warned:
            self._warned = True
            logging.getLogger(f"{ROOT_LOGGER_NAME}.Log").warning(text)


def _keep(record: logging.LogRecord) -> bool:
    """De uvicorn, nada por debajo de INFO: en DEBUG vuelca las tramas del WebSocket (el chat)."""
    return not record.name.startswith("uvicorn") or record.levelno >= logging.INFO


def _number(value, default, minimum):
    try:
        return max(type(default)(value), minimum)
    except (TypeError, ValueError):
        return default


def enable(app_config: dict, *, path: Path | None = None) -> logging.Handler | None:
    """Activa el archivo según `app.log_file` (encendido por defecto). None si no se usa."""
    global _handler
    disable()
    cfg = app_config.get("log_file")
    cfg = cfg if isinstance(cfg, dict) else {"enabled": cfg is not False}
    if not cfg.get("enabled", True):
        return None
    root = configure_logging()
    path = Path(path or LOG_PATH)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        handler = SafeRotatingHandler(
            path,
            maxBytes=int(_number(cfg.get("max_mb", 2), 2.0, 0.001) * 1024 * 1024),
            backupCount=_number(cfg.get("backups", 3), 3, 1),
            encoding="utf-8",
            errors="backslashreplace",
        )
    except OSError as e:
        root.warning(f"Sin archivo de registro ({type(e).__name__}): solo consola")
        return None
    handler.setFormatter(FileFormatter("%(asctime)s - %(name)s - %(levelname)s - %(message)s"))
    handler.addFilter(_keep)
    _handler = handler
    attach(ROOT_LOGGER_NAME)
    return handler


def attach(*names: str):
    """Añade el archivo (si está activo) a otros registros. Para uvicorn, DESPUÉS de crear su
    configuración: al crearla quita los manejadores que tuvieran."""
    if _handler is None:
        return
    for name in names:
        target = logging.getLogger(name)
        if _handler not in target.handlers:
            target.addHandler(_handler)
            _attached.append(target)


def disable():
    global _handler
    if _handler is not None:
        while _attached:
            _attached.pop().removeHandler(_handler)
        with contextlib.suppress(OSError):
            _handler.close()
        _handler = None
