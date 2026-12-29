"""Presupuesto de la API en la nube: gasto estimado del mes frente al límite."""

from fastapi import APIRouter, Depends, Request

from server.deps import AUTH, get_engine
from server.security import require_full

router = APIRouter(prefix="/v1", tags=["estado"], dependencies=AUTH)


@router.get("/budget", dependencies=[Depends(require_full)])
def budget(request: Request):
    """Gasto estimado del mes por proveedor de nube (tokens por precio de `config.yml`), el
    límite y si está agotado. Solo con el token completo; nunca incluye contenido."""
    return get_engine(request).budget.status()
