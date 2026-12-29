"""Arranca el Ollama de este equipo si el Core lo necesita y no responde.

Se intenta una sola vez por proceso. El Core nunca cierra un Ollama, ni el que él arranca: es un
servicio local que comparten más programas. Si al Core lo lanzó MEKA.exe, el Job Object de la app
lo cierra junto con el resto al salir (así no queda un proceso huérfano ocupando RAM).
"""

import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

from ai.providers.base import is_local_url
from ai.routing import Router
from core.config import BASE_DIR
from core.logger import setup_logger

logger = setup_logger("OllamaBoot")

ENV_SWITCH = "MEKA_OLLAMA_AUTOSTART"  # "0" lo desactiva (la suite de tests lo usa)
DEFAULT_URL = "http://127.0.0.1:11434"
POSIX_PATHS = (
    "/usr/local/bin/ollama",
    "/usr/bin/ollama",
    "/Applications/Ollama.app/Contents/Resources/ollama",
)
SECRET_MARKS = ("TOKEN", "KEY", "SECRET", "PASSWORD", "MEKA_")  # No se le pasan a Ollama
EXIT_GRACE = 3.0  # Si `serve` muere (puerto ocupado), margen para que responda el otro

MESSAGES = {
    "arrancando": "Estoy arrancando Ollama (mi cerebro local). Escríbeme de nuevo en unos segundos.",
    "no_instalado": "No puedo responder: Ollama (mi cerebro local) no está instalado en este "
    "equipo o no lo encuentro. Instálalo desde ollama.com y vuelve a escribirme.",
    "fallo": "No puedo responder: Ollama (mi cerebro local) no arrancó. Ábrelo a mano y vuelve "
    "a escribirme.",
}
NOTES = {
    "arrancando": "Ollama: arrancando",
    "no_instalado": "Ollama: no instalado",
    "fallo": "Ollama: no arranca",
}

_lock = threading.Lock()
_state: str | None = None
_attempted = False
_process = None


def reset():
    global _state, _attempted, _process
    _state, _attempted, _process = None, False, None


def mark_ok():
    """Ollama ha respondido: se olvida el problema anterior."""
    global _state
    if _state in MESSAGES:
        _state = "activo"


def state() -> str | None:
    """Cómo fue el arranque: activo, arrancado, arrancando, no_instalado, fallo o None."""
    return _state


def user_message() -> str | None:
    """Qué decirle al usuario en el chat, o None si no hay un problema de arranque."""
    return MESSAGES.get(_state)


def describe_problem() -> str | None:
    """La nota corta para el estado del Core (`brain` en /v1/health)."""
    return NOTES.get(_state)


def local_url(config: dict) -> str | None:
    """La dirección local de Ollama que usa la configuración, o None."""
    ai = config.get("ai") or {}
    ollama = (ai.get("providers") or {}).get("ollama") or {}
    base = ollama.get("base_url") or DEFAULT_URL
    urls = [base] if "ollama" in Router.needed(ai) else []
    semantic = (config.get("memory") or {}).get("semantic") or {}
    if semantic.get("enabled"):
        urls.append(semantic.get("base_url") or base)
    for url in urls:
        host = _host_port(str(url))
        if host:
            return f"http://{host}"
    return None


def _host_port(url: str) -> str | None:
    """«host:puerto» si es http en este equipo. Los puertos reservados (<1024) no se arrancan."""
    try:
        parsed = urlparse(url if "://" in url else f"http://{url}")
        # Como el cliente de Ollama: sin esquema ni puerto es 11434; con http:// es 80
        port = parsed.port or (80 if "://" in url else 11434)
    except ValueError:
        return None
    if parsed.scheme != "http" or port < 1024 or not is_local_url(url):
        return None
    name = parsed.hostname
    if name == "localhost":
        name = "127.0.0.1"
    return f"[{name}]:{port}" if ":" in name else f"{name}:{port}"


def responds(url: str) -> bool:
    import httpx

    try:
        return httpx.get(f"{url}/api/version", timeout=2.0, trust_env=False).is_success
    except httpx.HTTPError:
        return False


def find_executable() -> Path | None:
    """Primero las rutas de instalación conocidas; después el PATH, sin la carpeta actual,
    la del repositorio, rutas relativas ni recursos de red."""
    if os.name == "nt":
        name = "ollama.exe"
        known = [
            Path(os.environ[var], *parts, name)
            for var, parts in (
                ("LOCALAPPDATA", ("Programs", "Ollama")),
                ("ProgramFiles", ("Ollama",)),
                ("ProgramW6432", ("Ollama",)),
            )
            if os.environ.get(var)
        ]
    else:
        name = "ollama"
        known = [Path(p) for p in POSIX_PATHS]
    for path in known:
        if path.is_file():
            return path
    cwd, repo = Path.cwd().resolve(), Path(BASE_DIR).resolve()
    for entry in os.environ.get("PATH", "").split(os.pathsep):
        folder = Path(entry.strip('"'))
        if not folder.is_absolute() or str(folder).startswith(("\\\\", "//")):
            continue
        real = folder.resolve()
        if real in (cwd, repo) or repo in real.parents:
            continue
        found = shutil.which(str(folder / name))  # Con carpeta: no mira en ningún otro sitio
        if found:
            return Path(found)
    return None


def _spawn(executable: Path, url: str):
    env = {
        key: value
        for key, value in os.environ.items()
        if key.upper().startswith("OLLAMA_") or not any(m in key.upper() for m in SECRET_MARKS)
    }
    env["OLLAMA_HOST"] = url.removeprefix("http://")  # Siempre loopback, el de la configuración
    detach = (
        {"creationflags": subprocess.CREATE_NO_WINDOW}
        if os.name == "nt"
        else {"start_new_session": True}
    )
    return subprocess.Popen(
        [str(executable), "serve"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        cwd=str(executable.parent),
        env=env,
        **detach,
    )


def ensure(config: dict, stop=None, *, wait: float = 45.0, poll: float = 0.5) -> str:
    """Bloquea (llamar desde un hilo). Devuelve: desactivado, no_aplica, activo, arrancado,
    arrancando (se apaga el Core), no_instalado o fallo."""
    global _state, _attempted, _process
    with _lock:
        if _attempted:
            return _state
        enabled = (config.get("ai") or {}).get("ollama_autostart", True)
        if os.environ.get(ENV_SWITCH) == "0" or enabled is False:
            return "desactivado"
        url = local_url(config)
        if url is None:
            return "no_aplica"
        _attempted = True
        if responds(url):
            _state = "activo"
            return _state
        executable = find_executable()
        if executable is None:
            _state = "no_instalado"
            logger.error("Ollama no responde y no está instalado (o no lo encuentro).")
            return _state
        _state = "arrancando"
        try:
            _process = _spawn(executable, url)
        except OSError as e:
            _state = "fallo"
            logger.error(f"No se pudo arrancar Ollama ({type(e).__name__}).")
            return _state
        logger.info(f"Ollama no respondía: arrancando en segundo plano ({url}).")
        deadline = time.monotonic() + wait
        exited_at = None
        while True:
            if (stop.wait(poll) if stop is not None else time.sleep(poll)) is True:
                return _state
            if responds(url):
                _state = "arrancado"
                logger.info("Ollama ya responde.")
                return _state
            if _process.poll() is not None:
                exited_at = exited_at or time.monotonic()
            gave_up = exited_at and time.monotonic() - exited_at >= EXIT_GRACE
            if gave_up or time.monotonic() >= deadline:
                _state = "fallo"
                logger.error(f"Ollama no llegó a responder en {url}. Ábrelo a mano.")
                return _state
