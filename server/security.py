"""Seguridad del servidor: tokens de la API con dos alcances (completo y remoto).

El filtro de webs ajenas (Origin) vive en `server/origins.py`.
"""

import hashlib
import hmac

from fastapi import Depends, HTTPException, Query, Request, WebSocket, status

from core import caller
from core.clients_formato import LEGACY_NAME
from core.logger import setup_logger
from core.tokens import TokenError, api_tokens
from server.access import remote_route_allowed
from server.permissions import require_route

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


def identify(app, supplied: str) -> caller.Caller | None:
    """Quién es el dueño del token: la isla, el heredado, un cliente o nadie."""
    data = supplied.encode()
    if hmac.compare_digest(data, app.state.token.encode()):
        return caller.LOCAL
    store = app.state.clients
    if hmac.compare_digest(data, app.state.remote_token.encode()):
        if not store.legacy_active():
            return None
        return caller.Caller(LEGACY_NAME, token_id=_token_id(data), check=store.legacy_active)
    client = store.find(supplied)
    if client is None:
        return None

    def still_valid() -> bool:
        found = store.find(supplied)
        # Perder cualquier scope anula lo que estaba en marcha (ante la duda, no)
        return found is not None and found.name == client.name and client.scopes <= found.scopes

    return caller.Caller(
        client.name,
        client.scopes,
        _token_id(data),
        client.cloud_cap_usd,
        client.requests_per_min,
        still_valid,
    )


def _token_id(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def _scope(who: caller.Caller | None) -> str | None:
    if who is None:
        return None
    return FULL if who.name == caller.LOCAL_NAME else REMOTE


def scope_of(app, supplied: str) -> str | None:
    """`full`, `remote` (heredado y clientes) o None según el token entregado."""
    return _scope(identify(app, supplied))


async def require_token(request: Request) -> str:
    """Dependencia de las rutas protegidas (Authorization: Bearer). Devuelve el alcance y deja
    quién llama en `core.caller` (`async`: en otro hilo el valor no llegaría a la ruta).
    Al token remoto solo se le abren las rutas de `server/access.py` (403 en las demás), y a
    un cliente, además, solo las de sus scopes (`server/permissions.py`)."""
    who = identify(request.app, bearer(request.headers.get("authorization")))
    if who is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token inválido o ausente")
    scope = _scope(who)
    request.state.scope, request.state.caller = scope, who
    caller.set_caller(who)
    if scope == REMOTE and not remote_route_allowed(request):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Este token no tiene permiso para esto")
    if who.external:
        require_route(who, request.method, request.scope["route"].path)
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


def websocket_identity(websocket: WebSocket) -> tuple[caller.Caller | None, str | None]:
    """(quién, subprotocolo a devolver) del WebSocket.

    El token llega, por orden, en `Authorization: Bearer` (clientes Python), en el subprotocolo
    `meka.token.<token>` (navegadores: no pueden enviar cabeceras) o, obsoleto y solo con
    `server.allow_query_token`, en `?token=` (queda en logs y en el historial)."""
    app = websocket.app
    who = identify(app, bearer(websocket.headers.get("authorization")))
    if who:
        return who, None
    for protocol in websocket.scope.get("subprotocols") or []:
        if protocol.startswith(TOKEN_SUBPROTOCOL):
            who = identify(app, protocol[len(TOKEN_SUBPROTOCOL) :])
            if who:
                return who, protocol  # El navegador exige que se devuelva el mismo
    if getattr(app.state, "allow_query_token", False):
        supplied = websocket.query_params.get("token")
        if supplied:
            who = identify(app, supplied)
            if who:
                _warn_query_token_once()
            return who, None
    return None, None


def websocket_auth(websocket: WebSocket) -> tuple[str | None, str | None]:
    """(alcance, subprotocolo): `websocket_identity` sin la identidad."""
    who, protocol = websocket_identity(websocket)
    return _scope(who), protocol


def websocket_scope(websocket: WebSocket) -> str | None:
    """Solo el alcance de `websocket_auth` (compatibilidad)."""
    return websocket_auth(websocket)[0]
