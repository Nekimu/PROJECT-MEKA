"""Dependencias compartidas por las rutas: el motor, la autenticación y las subidas."""

import contextlib
import re
from pathlib import Path

from fastapi import Depends, HTTPException, Request, UploadFile

from ai.stt.base import looks_like_playlist
from core.confirmations import TooManyPending
from core.engine import MekaEngine
from server.limits import rate_limit
from server.security import require_token

# Para `dependencies=` de las rutas que necesitan token
# (el limitador solo cuenta las peticiones de escritura y el chat)
AUTH = [Depends(require_token), Depends(rate_limit)]


def get_engine(request: Request) -> MekaEngine:
    return request.app.state.engine


OWNER_ALIASES = {"me", "local"}


def require_confirmation_slot(request: Request):
    """429 si ya hay demasiados permisos esperando respuesta."""
    registry = get_engine(request).confirmations
    with pending_limit():
        if len(registry.pending()) >= request.app.state.limits.max_pending_confirmations:
            raise TooManyPending


@contextlib.contextmanager
def pending_limit():
    """El «no cabe otro permiso» del registro, como 429 con `Retry-After`."""
    try:
        yield
    except TooManyPending as e:
        raise HTTPException(429, str(e), headers={"Retry-After": str(e.retry_after)}) from e


def resolve_user(user: str, request: Request) -> str:
    """`me` (o `local`) = el dueño: el primer ID de ALLOWED_USER_IDS, o "local" si no hay.
    La mascota no conoce tu ID de Telegram; así ve las mismas tareas que el bot."""
    return request.app.state.local_user if user in OWNER_ALIASES else user


SAFE_SUFFIX = re.compile(r"\.[a-z0-9]{1,8}")


async def save_upload(
    upload: UploadFile, request: Request, *, allowed: frozenset[str] | None = None
) -> Path:
    """Guarda la subida en temp/uploads con un nombre generado por el Core.

    Del nombre del usuario solo se toma una extensión simple (`.ogg`; nada de `:`, `/` ni flujos
    NTFS), y con `allowed` debe estar en la lista (415). Se corta con 413 al superar
    `server.max_upload_mb` antes de escribir el trozo que lo supera."""
    suffix = Path(upload.filename or "").suffix.lower()
    if allowed is not None and suffix not in allowed:
        raise HTTPException(415, f"Tipo de archivo no permitido: {suffix or 'sin extensión'}")
    if not SAFE_SUFFIX.fullmatch(suffix):
        suffix = ""
    engine = get_engine(request)
    max_upload = request.app.state.max_upload
    path = engine.new_upload_path(suffix)
    size = 0
    try:
        with path.open("wb") as out:
            while chunk := await upload.read(1024 * 1024):
                if size == 0 and allowed is not None and looks_like_playlist(chunk[:256]):
                    raise HTTPException(415, "Lista de reproducción no permitida")
                size += len(chunk)
                if size > max_upload:
                    raise HTTPException(413, "Archivo demasiado grande")
                out.write(chunk)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return path
