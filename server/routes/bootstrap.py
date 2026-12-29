"""`GET /v1/bootstrap` (T-127): lo que la isla pide al conectar, en una sola respuesta.

Cada parte es lo que devuelve su ruta (se llama a la misma función), salvo `session`, que es
`{name, private}`. Solo lee. Una parte que falla no aparece y deja su código en `errors`.
"""

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from core.contract import CONTRACT_VERSION
from core.logger import setup_logger
from server.access import require_session
from server.deps import AUTH
from server.errors import code_for
from server.routes.backup import status as backup_status
from server.routes.budget import budget
from server.routes.confirmations import pending
from server.routes.conversation import session_state
from server.routes.focus import status as focus_status
from server.routes.runs import runs
from server.routes.status import health
from server.routes.system import notifications, snapshot
from server.routes.tasks import list_tasks, proactive_status
from server.security import require_full

logger = setup_logger("Server")

router = APIRouter(prefix="/v1", tags=["estado"], dependencies=AUTH)

# Con Drive colgado el estado de las copias tarda hasta 1,5 s: aquí se deja fuera antes
BACKUP_SECONDS = 0.3


def _code(error: Exception) -> str:
    if isinstance(error, TimeoutError):
        return "timeout"
    return code_for(error.status_code) if isinstance(error, HTTPException) else "internal"


@router.get("/bootstrap", dependencies=[Depends(require_full)])
async def bootstrap(request: Request, session: str = Query("ws:pet")):
    """Solo con el token completo. `async`: lee el estado desde el mismo hilo que lo cambia."""
    require_session(request, session)

    def session_part() -> dict:
        state = session_state(session, request)
        return {"name": state["session"], "private": state["private"]}

    parts = {
        "health": lambda: health(request),
        "focus": lambda: focus_status(request),
        "system": lambda: snapshot(request),
        "notifications": lambda: notifications(request),
        "confirmations": lambda: pending(request),
        "budget": lambda: budget(request),
        "session": session_part,
        "tasks": lambda: list_tasks("me", request, status="pending", include_private=True),
        "proactive": lambda: proactive_status(request),
        "runs": lambda: runs(request, limit=5, days=7),
    }
    result, errors = {"contract_version": CONTRACT_VERSION}, {}

    def failed(name: str, error: Exception):
        errors[name] = _code(error)
        logger.warning(f"bootstrap: no se pudo leer «{name}» ({type(error).__name__})")

    for name, read in parts.items():
        try:
            result[name] = read()
        except Exception as e:
            failed(name, e)
    try:
        result["backup"] = await asyncio.wait_for(backup_status(request), BACKUP_SECONDS)
    except Exception as e:
        failed("backup", e)
    return {**result, "errors": errors}
