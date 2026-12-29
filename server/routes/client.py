"""Quién soy: lo que un cliente necesita saber de su propio token."""

from fastapi import APIRouter, Depends, HTTPException, Request

from core.caller import LOCAL_NAME
from core.clients_formato import SCOPES, ClientError
from server.deps import AUTH, get_engine
from server.permissions import session_for
from server.security import require_full

router = APIRouter(prefix="/v1/client", tags=["clientes"], dependencies=AUTH)


@router.get("/me")
def me(request: Request):
    """`{name, scopes, session}`. La isla (`local`) y el heredado (`remoto`) no están
    limitados por scopes: se listan todos. `session` es la que debe usar ese cliente: la
    isla no tiene (null) y el heredado usa `mcp.session`."""
    who = request.state.caller
    if who.external:
        session, granted = session_for(who), [s for s in SCOPES if s in who.scopes]
    else:
        session = None if who.name == LOCAL_NAME else request.app.state.mcp_session
        granted = list(SCOPES)
    return {"name": who.name, "scopes": granted, "session": session}


admin_router = APIRouter(prefix="/v1", tags=["clientes"], dependencies=AUTH)


@admin_router.get("/clients", dependencies=[Depends(require_full)])
def clients(request: Request):
    """Los clientes de la API y su gasto del mes en la nube, en solo lectura y con el token
    completo (se administran con `scripts/clientes.py`). Nunca hashes, tokens ni prefijos."""
    try:
        found = request.app.state.clients.list()
    except ClientError as e:  # Su mensaje lleva la ruta del archivo
        raise HTTPException(503, "No se puede leer el registro de clientes") from e
    spent = get_engine(request).budget.clients()
    return {
        "clients": [
            {
                "name": c.name,
                "active": c.active,
                "scopes": [s for s in SCOPES if c.has(s)],
                "cloud_cap_usd": c.cloud_cap_usd,
                "spent_usd": spent.get(c.name, 0.0),
            }
            for c in found
        ]
    }
