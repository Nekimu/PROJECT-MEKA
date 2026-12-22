"""Memoria a largo plazo de cada usuario."""

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request, status

from server.deps import AUTH, get_engine, pending_limit, require_confirmation_slot
from server.permissions import client_user
from server.schemas import FactRequest
from server.security import REMOTE, private_access, require_token

router = APIRouter(prefix="/v1/users/{user}/memories", tags=["memoria"], dependencies=AUTH)


@router.get("")
async def memories(
    user: str,
    request: Request,
    q: str | None = None,
    include_private: bool = Depends(private_access),
):
    """Todos los recuerdos, o con `q` los relacionados (por significado y por palabras)."""
    user = client_user(request, user)
    engine = get_engine(request)
    if q:
        found = await engine.search_memories(user, q[:2_000], include_private=include_private)
        return {"memories": found}
    return {"memories": engine.memories(user, include_private=include_private)}


@router.post("")
def remember(user: str, body: FactRequest, request: Request):
    user = client_user(request, user)
    return {"added": get_engine(request).remember(user, body.fact, private=body.private)}


@router.delete("")
async def forget(user: str, request: Request, scope: str = Depends(require_token)):
    """Borra todos los recuerdos. Con el token remoto, solo si lo apruebas en la isla."""
    user = client_user(request, user)
    engine = get_engine(request)
    if scope == REMOTE:
        require_confirmation_slot(request)
        with pending_limit():
            approved = await engine.confirmations.ask(
                "Borrar TODOS los recuerdos guardados (lo pide Telegram o MCP)",
                details={"user": user},
            )
        if not approved:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "No se aprobó en la isla (rechazado o caducado)"
            )
    return {"removed": await asyncio.to_thread(engine.forget, user)}
