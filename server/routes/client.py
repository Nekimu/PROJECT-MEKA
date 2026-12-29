"""Quién soy: lo que un cliente necesita saber de su propio token."""

from fastapi import APIRouter, Request

from core.caller import LOCAL_NAME
from core.clients_formato import SCOPES
from server.deps import AUTH
from server.permissions import session_for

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
