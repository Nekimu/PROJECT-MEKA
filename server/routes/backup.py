"""Estado de las copias de seguridad (T-125)."""

from fastapi import APIRouter, Depends, Request

from server.deps import AUTH
from server.security import require_full

router = APIRouter(prefix="/v1/backup", tags=["estado"], dependencies=AUTH)


@router.get("/status", dependencies=[Depends(require_full)])
async def status(request: Request):
    """`{enabled, local: {last_ts?, count, stale}, cloud: {configured, key_ready, available,
    last_ts?, count, stale, last_error?}}`. Solo con el token completo; sin rutas ni nombres de
    archivo, y `last_error` es un código. Si Drive no contesta a tiempo, `available: false`."""
    return await request.app.state.backup.status.snapshot()
