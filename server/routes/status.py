"""Estado del núcleo y del personaje activo."""

from fastapi import APIRouter, Request

from core.contract import CONTRACT_VERSION
from server.brain_status import brain_status
from server.deps import AUTH, get_engine
from server.security import FULL, bearer, scope_of

router = APIRouter(prefix="/v1", tags=["estado"])


@router.get("/health")
def health(request: Request):
    """Pública y mínima: sin token solo estado, versión y contrato; con un token válido,
    además el personaje, los modelos y proveedores, y los clientes conectados. `brain_status`
    (server/brain_status.py), solo con el token completo: el remoto y los clientes no lo usan."""
    data = {"status": "ok", "version": request.app.version, "contract": CONTRACT_VERSION}
    scope = scope_of(request.app, bearer(request.headers.get("authorization")))
    if scope is None:
        return data
    engine = get_engine(request)
    if scope == FULL:
        data["brain_status"] = brain_status(engine)
    return {
        **data,
        "persona": engine.persona.id,
        "brain": engine.ai.describe(),
        "clients": engine.bus.subscribers,
    }


@router.get("/persona", dependencies=AUTH)
def persona(request: Request):
    """Nombre, frases y avatar del personaje activo (sin su prompt)."""
    return get_engine(request).persona.public()
