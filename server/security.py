"""Seguridad del servidor: tokens de la API con dos alcances (completo y remoto).

El filtro de webs ajenas (Origin) vive en `server/origins.py`.
"""

import hmac

from fastapi import Depends, HTTPException, Query, Request, WebSocket, status

from core.logger import setup_logger
from core.tokens import TokenError, api_tokens
from server.access import remote_route_allowed

logger = setup_logger("Server")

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
    """Dependencia de las rutas protegidas (Authorization: Bearer). Devuelve el alcance.
    Al token remoto solo se le abren las rutas de `server/access.py` (403 en las demás)."""
    scope = scope_of(request.app, bearer(request.headers.get("authorization")))
    if scope is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token inválido o ausente")
    request.state.scope = scope
    if scope == REMOTE and not remote_route_allowed(request):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Este token no tiene permiso para esto")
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


TOKEN_SUBPROTOCOL = "meka.token."  # Sec-WebSocket-Protocol: meka.token.<token>


def _warn_query_token_once():
    global _query_warned
    if not _query_warned:
        _query_warned = True
        logger.warning(
            "WebSocket con ?token= en la URL (obsoleto: queda en logs e historial). Usa el "
            "subprotocolo «meka.token.<token>» o la cabecera Authorization."
        )


_query_warned = False


def websocket_auth(websocket: WebSocket) -> tuple[str | None, str | None]:
    """(alcance, subprotocolo a devolver) del WebSocket.

    El token llega, por orden, en `Authorization: Bearer` (clientes Python), en el subprotocolo
    `meka.token.<token>` (navegadores: no pueden enviar cabeceras) o, obsoleto y solo con
    `server.allow_query_token`, en `?token=` (queda en logs y en el historial)."""
    app = websocket.app
    scope = scope_of(app, bearer(websocket.headers.get("authorization")))
    if scope:
        return scope, None
    for protocol in websocket.scope.get("subprotocols") or []:
        if protocol.startswith(TOKEN_SUBPROTOCOL):
            scope = scope_of(app, protocol[len(TOKEN_SUBPROTOCOL) :])
            if scope:
                return scope, protocol  # El navegador exige que se devuelva el mismo
    if getattr(app.state, "allow_query_token", True):
        supplied = websocket.query_params.get("token")
        if supplied:
            scope = scope_of(app, supplied)
            if scope:
                _warn_query_token_once()
            return scope, None
    return None, None


def websocket_scope(websocket: WebSocket) -> str | None:
    """Solo el alcance de `websocket_auth` (compatibilidad)."""
    return websocket_auth(websocket)[0]
