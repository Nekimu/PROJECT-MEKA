"""Una sola instancia por equipo: bloqueo del sistema operativo sobre un archivo.

El sistema lo libera solo si el proceso muere, así que no quedan bloqueos huérfanos.
"""

import os
from pathlib import Path


def _folder() -> Path:
    custom = os.environ.get("MEKA_LOCK_DIR")  # La usan los tests
    if custom:
        return Path(custom)
    local = os.environ.get("LOCALAPPDATA")
    return Path(local) / "MEKA" if local else Path.home() / ".cache" / "meka"


class InstanceLock:
    def __init__(self, handle):
        self._handle = handle

    def release(self):
        if self._handle is not None:
            self._handle.close()  # Cerrar el archivo suelta el bloqueo
            self._handle = None


def acquire(name: str) -> InstanceLock | None:
    """El bloqueo `name`, o None si ya lo tiene otro (no espera). `OSError` si no se puede
    crear el archivo."""
    folder = _folder()
    folder.mkdir(parents=True, exist_ok=True)
    handle = (folder / f"{name}.lock").open("a+b")
    try:
        handle.seek(0)
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return InstanceLock(handle)
