import contextlib
import logging
import sys
import threading
from typing import ClassVar

from colorama import Fore, Style, init

# Inicializar colorama para Windows
init(autoreset=True)

ROOT_LOGGER_NAME = "meka"


class ColorFormatter(logging.Formatter):
    """Formateador personalizado para logs con colores."""

    COLORS: ClassVar[dict[int, str]] = {
        logging.DEBUG: Fore.CYAN,
        logging.INFO: Fore.GREEN,
        logging.WARNING: Fore.YELLOW,
        logging.ERROR: Fore.RED,
        logging.CRITICAL: Fore.RED + Style.BRIGHT,
    }

    def format(self, record):
        color = self.COLORS.get(record.levelno, Fore.WHITE)
        message = super().format(record)
        return f"{color}{message}{Style.RESET_ALL}"


def _tolerant_console():
    """En Windows, si la salida no es una consola (redirigida a un archivo, un servicio o
    lanzada desde otra app), Python usa cp1252 y un emoji del personaje lanzaba
    UnicodeEncodeError a mitad de una respuesta. Se sustituyen en lugar de fallar."""
    for stream in (sys.stdout, sys.stderr):
        with contextlib.suppress(AttributeError, ValueError, OSError):
            stream.reconfigure(errors="backslashreplace")


def configure_logging(level: str | int | None = None) -> logging.Logger:
    """Configura (una sola vez) el logger raíz del proyecto y, opcionalmente, su nivel."""
    root = logging.getLogger(ROOT_LOGGER_NAME)
    if not root.handlers:
        _tolerant_console()
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(
            ColorFormatter(
                "%(asctime)s - %(name)s - %(levelname)s - %(message)s", datefmt="%H:%M:%S"
            )
        )
        root.addHandler(handler)
        root.propagate = False
    if level is not None:
        try:
            root.setLevel(level.upper() if isinstance(level, str) else level)
        except (ValueError, TypeError):
            root.setLevel(logging.INFO)
            root.warning(f"Nivel de log inválido en app.log_level: {level!r}. Se usa INFO.")
    elif root.level == logging.NOTSET:
        root.setLevel(logging.INFO)
    return root


def log_to_stderr():
    """Para el servidor MCP por stdio: stdout queda reservado al protocolo."""
    # El cliente MCP lee stderr como UTF-8; en Windows, al ir por tubería, sería cp1252
    with contextlib.suppress(AttributeError, ValueError, OSError):
        sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
    for handler in configure_logging().handlers:
        # El archivo también es un StreamHandler: ese no se redirige (core/logfile.py)
        if type(handler) is logging.StreamHandler:
            handler.setStream(sys.stderr)


@contextlib.contextmanager
def quiet_logs():
    """Calla los avisos (WARNING o más) de ESTE hilo mientras dura el bloque; los demás hilos
    siguen avisando. Para reintentos cuyo fallo intermedio es esperado."""
    thread = threading.get_ident()

    def keep(record: logging.LogRecord) -> bool:
        return record.thread != thread or record.levelno < logging.WARNING

    handlers = list(logging.getLogger(ROOT_LOGGER_NAME).handlers)
    for handler in handlers:
        handler.addFilter(keep)
    try:
        yield
    finally:
        for handler in handlers:
            handler.removeFilter(keep)


def setup_logger(name: str = "Core") -> logging.Logger:
    """Devuelve un logger hijo de 'meka'; el nivel se controla con `app.log_level`."""
    configure_logging()
    return logging.getLogger(f"{ROOT_LOGGER_NAME}.{name}")


def log_conversation(role, message):
    """Imprime la conversación en la consola con colores específicos.

    Es solo informativo: un problema de la consola nunca debe romper una respuesta.
    """
    if role.lower().startswith("user"):
        line = f"\n{Fore.BLUE}{Style.BRIGHT}Tú: {Style.RESET_ALL}{message}"
    else:  # El personaje activo (su nombre llega en `role`)
        line = f"{Fore.MAGENTA}{Style.BRIGHT}{role}: {Style.RESET_ALL}{message}\n"
    try:
        print(line)
    except UnicodeEncodeError:
        print(line.encode("ascii", "backslashreplace").decode("ascii"))
    except (OSError, ValueError):
        pass  # Consola cerrada o no disponible
