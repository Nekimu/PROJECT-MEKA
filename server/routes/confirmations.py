"""Permisos antes de acciones delicadas (agent.confirm → user.confirm → agent.confirmed)."""

from fastapi import APIRouter, Depends, HTTPException, Request, status

from server.deps import AUTH, get_engine
from server.schemas import ConfirmationAnswer, ConfirmationRequest
from server.security import require_full

router = APIRouter(prefix="/v1/confirmations", tags=["permisos"], dependencies=AUTH)


# Solo el token completo (la isla) responde permisos: un agente (token remoto) puede pedirlos
# (POST /v1/confirmations) pero no aprobar los suyos ni ver los pendientes
FULL_ONLY = [Depends(require_full)]


@router.get("", dependencies=FULL_ONLY)
def pending(request: Request):
    """Permisos que esperan respuesta (para un cliente que se acaba de conectar)."""
    return {"pending": get_engine(request).confirmations.pending()}


@router.post("")
async def ask(body: ConfirmationRequest, request: Request):
    """Pide permiso al usuario y **espera** su respuesta (la mascota muestra el diálogo).
    Sin respuesta a tiempo, `approved` es false."""
    registry = get_engine(request).confirmations
    if len(registry.pending()) >= request.app.state.limits.max_pending_confirmations:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Demasiados permisos pendientes: espera a que se respondan",
            headers={"Retry-After": "10"},
        )
    approved = await registry.ask(body.action, timeout=body.timeout, details=body.details)
    return {"approved": approved}


@router.post("/{confirmation_id}", dependencies=FULL_ONLY)
def answer(confirmation_id: str, body: ConfirmationAnswer, request: Request):
    """Responde a un permiso pendiente (Telegram, el móvil o cualquier cliente sin WebSocket)."""
    if not get_engine(request).confirmations.resolve(confirmation_id, body.approved, by="api"):
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "Permiso no encontrado, ya resuelto o caducado"
        )
    return {"resolved": True}
