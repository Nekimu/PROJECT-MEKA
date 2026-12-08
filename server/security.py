"""Seguridad del servidor: tokens de la API con dos alcances (completo y remoto).

El filtro de webs ajenas (Origin) vive en `server/origins.py`.
"""

import hmac

from fastapi import Depends, HTTPException, Query, Request, WebSocket, status

from core.tokens import TokenError, api_tokens

FULL = "full"  # La isla: ve lo privado y responde a los permisos
REMOTE = "remote"  # MCP, Telegram: nunca ve lo privado ni aprueba permisos


class ConfigError(RuntimeError):
    """Configuración del servidor insegura o inválida."""


def server_tokens(config: dict, directory=None) -> tuple[str, str]:
    """(completo, remoto): de `.env`, o generados en `data/` la primera vez."""
    try:
        return api_tokens(config, directory)
    except TokenError as e:
        raise ConfigError(str(e)) from e


def server_token(config: dict, directory=None) -> str:
    """Token completo de la API. Ya no existe el modo sin token."""
    return server_tokens(config, directory)[0]


def bearer(value: str | None) -> str:
    if value and value.lower().startswith("bearer "):
        return value[7:].strip()
    return ""


def scope_of(app, supplied: str) -> str | None:
    """`full`, `remote` o None según el token entregado (comparación en tiempo constante)."""
    data = supplied.encode()
    if hmac.compare_digest(data, app.state.token.encode()):
        return FULL
    if hmac.compare_digest(data, app.state.remote_token.encode()):
        return REMOTE
    return None


def require_token(request: Request) -> str:
    """Dependencia de las rutas protegidas (Authorization: Bearer). Devuelve el alcance."""
    scope = scope_of(request.app, bearer(request.headers.get("authorization")))
    if scope is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token inválido o ausente")
    request.state.scope = scope
    return scope


def require_full(scope: str = Depends(require_token)) -> str:
    """Solo el token completo (la isla): aprobar o rechazar permisos, listar los pendientes."""
    if scope != FULL:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Este token no tiene permiso para esto")
    return scope


def private_access(
    include_private: bool = Query(
        True, description="false para ocultar lo privado; el token remoto siempre lo oculta"
    ),
    scope: str = Depends(require_token),
) -> bool:
    """`include_private` efectivo: el parámetro solo puede bajar el acceso, nunca subirlo."""
    return include_private and scope == FULL


def websocket_scope(websocket: WebSocket) -> str | None:
    """El WebSocket acepta el token por `?token=` (los navegadores no envían cabeceras)."""
    supplied = websocket.query_params.get("token") or bearer(websocket.headers.get("authorization"))
    return scope_of(websocket.app, supplied)
