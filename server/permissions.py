"""Qué scope pide cada cosa a un cliente. Los scopes solo restan a `server/access.py`.

permitido = lo que se le permite al token remoto  ∩  scopes del cliente. La isla y el token
remoto heredado no pasan por aquí. Una ruta abierta al remoto y sin scope queda cerrada
para los clientes (y `tests/test_scopes.py` falla hasta que se le asigne uno).
"""

from fastapi import Request

from core.caller import Caller
from core.logger import setup_logger
from server.errors import ApiError

logger = setup_logger("Server")

_TASKS = "/v1/users/{user}/tasks"
_MEMORIES = "/v1/users/{user}/memories"
_HANDS = "/v1/hands/{folder}"

EVENTS_ROUTE = ("POST", "/v1/events")  # Basta uno de sus scopes: depende del tipo de evento
EVENT_SCOPES = {"radar.alert": "radar"}  # Los demás tipos: `estado`
WS_SCOPE = "avisos"

# (método, ruta) → scopes que se piden (todos, salvo en EVENTS_ROUTE)
ROUTE_SCOPES: dict[tuple[str, str], tuple[str, ...]] = {
    ("GET", "/v1/persona"): ("base",),
    ("GET", "/v1/client/me"): ("base",),
    ("POST", "/v1/chat"): ("chat",),
    ("GET", "/v1/sessions/{session}"): ("chat",),
    ("POST", "/v1/sessions/{session}/private"): ("chat",),
    ("POST", "/v1/sessions/{session}/reset"): ("chat",),
    ("POST", "/v1/voice"): ("chat", "voz"),
    ("POST", "/v1/speech"): ("voz",),
    ("GET", "/v1/audio/{audio_id}"): ("voz",),
    ("POST", "/v1/files"): ("chat", "archivos"),
    ("GET", _MEMORIES): ("memoria:leer",),
    ("POST", _MEMORIES): ("memoria:escribir",),
    ("DELETE", _MEMORIES): ("memoria:borrar",),
    ("GET", _TASKS): ("tareas:leer",),
    ("POST", _TASKS): ("tareas:escribir",),
    ("POST", _TASKS + "/{task_id}"): ("tareas:escribir",),
    ("GET", "/v1/hands"): ("manos:leer",),
    ("GET", _HANDS + "/list"): ("manos:leer",),
    ("GET", _HANDS + "/read"): ("manos:leer",),
    ("GET", _HANDS + "/search"): ("manos:leer",),
    ("GET", _HANDS + "/history"): ("manos:leer",),
    ("POST", _HANDS + "/write"): ("manos:cambiar",),
    ("POST", _HANDS + "/move"): ("manos:cambiar",),
    ("POST", _HANDS + "/delete"): ("manos:cambiar",),
    ("POST", _HANDS + "/mkdir"): ("manos:cambiar",),
    ("POST", _HANDS + "/undo"): ("manos:cambiar",),
    EVENTS_ROUTE: ("estado", "radar"),
    ("POST", "/v1/confirmations"): ("permisos:pedir",),
}


def _deny(who: Caller, what: str, detail: str, code: str = "forbidden") -> ApiError:
    logger.warning(f"Cliente «{who.name}»: 403 en {what}")
    return ApiError(403, detail, code=code)


def _missing(who: Caller, what: str, scopes, joiner: str) -> ApiError:
    names = joiner.join(f"«{s}»" for s in scopes)
    return _deny(who, f"{what} (falta {names})", f"Falta el permiso {names}", "scope_missing")


def require_route(who: Caller, method: str, path: str):
    """403 si al cliente le falta el scope de la ruta."""
    what = f"{method} {path}"
    needed = ROUTE_SCOPES.get((method, path))
    if not needed:
        raise _deny(who, what, "Este token no tiene permiso para esto")
    if (method, path) == EVENTS_ROUTE:
        if not any(who.has(s) for s in needed):
            raise _missing(who, what, needed, " o ")
    else:
        lacking = [s for s in needed if not who.has(s)]
        if lacking:
            raise _missing(who, what, lacking, " y ")


def require_event(who: Caller, type_: str):
    scope = EVENT_SCOPES.get(type_, "estado")
    if not who.has(scope):
        raise _missing(who, "POST /v1/events", [scope], "")


def session_allowed(who: Caller, session: str) -> bool:
    """`telegram` usa `telegram:*`; otro cliente, `remote:<nombre>` y `remote:<nombre>:*`."""
    if who.name == "telegram":
        return session.startswith("telegram:") and len(session) > len("telegram:")
    own = f"remote:{who.name}"
    return session == own or (session.startswith(own + ":") and len(session) > len(own) + 1)


def session_for(who: Caller) -> str:
    """La sesión que se le propone a un cliente en `GET /v1/client/me`."""
    return "telegram:mcp" if who.name == "telegram" else f"remote:{who.name}"


def client_user(request: Request, user: str) -> str:
    """El usuario efectivo. Un cliente solo actúa como el dueño (`me` y `local` se resuelven
    a su ID); `telegram`, también como los IDs de ALLOWED_USER_IDS (o, en un bot público sin
    lista, cualquier ID numérico). La isla y el heredado actúan como el usuario que digan,
    pero `me` y `local` son también el dueño."""
    who: Caller = request.state.caller
    state = request.app.state
    if user in ("me", "local"):
        return state.local_user
    if not who.external:
        return user
    if user == state.local_user:
        return state.local_user
    if who.name == "telegram":
        if user in state.allowed_users:
            return user
        if state.public_bot and user.isascii() and user.isdigit():
            return user
    raise _deny(who, "usuario ajeno", "Este token no tiene acceso a ese usuario")
