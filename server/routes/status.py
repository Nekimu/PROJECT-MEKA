"""Estado del núcleo y del personaje activo."""

from fastapi import APIRouter, Request

from core.contract import CONTRACT_VERSION
from server.deps import AUTH, get_engine
from server.security import bearer, scope_of

router = APIRouter(prefix="/v1", tags=["estado"])


@router.get("/health")
def health(request: Request):
    """Público (sondeo del vigilante): sin token, solo estado y versiones. Con un token
    válido, también el personaje, el cerebro y cuántos clientes hay conectados."""
    public = {"status": "ok", "version": request.app.version, "contract": CONTRACT_VERSION}
    if scope_of(request.app, bearer(request.headers.get("authorization"))) is None:
        return public
    engine = get_engine(request)
    return {
        **public,
        "persona": engine.persona.id,
        "brain": engine.ai.describe(),
        "clients": engine.bus.subscribers,
    }


@router.get("/persona", dependencies=AUTH)
def persona(request: Request):
    """Nombre, frases y avatar del personaje activo (sin su prompt)."""
    return get_engine(request).persona.public()
