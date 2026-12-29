"""Permisos antes de acciones delicadas (agent.confirm → user.confirm → agent.confirmed)."""

import unicodedata

from fastapi import APIRouter, Depends, HTTPException, Request, status

from core import caller
from server.deps import AUTH, get_engine, pending_limit, require_confirmation_slot
from server.schemas import ConfirmationAnswer, ConfirmationRequest
from server.security import require_full

router = APIRouter(prefix="/v1/confirmations", tags=["permisos"], dependencies=AUTH)


# Solo el token completo (la isla) responde permisos: un agente (token remoto) puede pedirlos
# (POST /v1/confirmations) pero no aprobar los suyos ni ver los pendientes
FULL_ONLY = [Depends(require_full)]


def one_line(text: str) -> str:
    """Sin saltos de línea, controles ni caracteres invisibles o de dirección (bidi, ancho
    cero): lo que se lee en el diálogo es lo que hay."""
    kept = []
    for char in text:
        category = unicodedata.category(char)
        if category != "Cf":
            kept.append(" " if category in ("Cc", "Zl", "Zp") else char)
    return " ".join("".join(kept).split())


@router.get("", dependencies=FULL_ONLY)
def pending(request: Request):
    """Permisos que esperan respuesta (para un cliente que se acaba de conectar)."""
    return {"pending": get_engine(request).confirmations.pending()}


@router.post("")
async def ask(body: ConfirmationRequest, request: Request):
    """Pide permiso al usuario y **espera** su respuesta (la mascota muestra el diálogo).
    Sin respuesta a tiempo, `approved` es false."""
    action, details = body.action, body.details
    if request.state.caller.name != caller.LOCAL_NAME:
        # Un cliente (también el token remoto heredado) solo pone el texto de la acción: `details` (preview, danger) lo pinta
        # la isla como si fuera de MEKA. El de las manos o la memoria lo construye el núcleo
        action, details = one_line(action), {}
        if not action:
            raise HTTPException(422, "La acción no tiene texto visible")
    require_confirmation_slot(request)
    registry = get_engine(request).confirmations
    with pending_limit():
        approved = await registry.ask(action, timeout=body.timeout, details=details)
    return {"approved": approved}


@router.post("/{confirmation_id}", dependencies=FULL_ONLY)
def answer(confirmation_id: str, body: ConfirmationAnswer, request: Request):
    """Responde a un permiso pendiente (Telegram, el móvil o cualquier cliente sin WebSocket)."""
    if not get_engine(request).confirmations.resolve(confirmation_id, body.approved, by="api"):
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "Permiso no encontrado, ya resuelto o caducado"
        )
    return {"resolved": True}
