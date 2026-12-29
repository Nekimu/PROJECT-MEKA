"""Qué puede hacer el token remoto (Telegram, MCP). Lo decide el servidor, nunca el cliente.

Toda ruta protegida figura en `REMOTE_ACCESS`; la que no figure queda CERRADA al remoto
(y `tests/test_alcance_remoto.py` falla hasta que se decida). Criterio: mínimo acceso; el
remoto solo tiene lo que Telegram y MCP usan, o lo que no expone nada del equipo.
"""

from fastapi import HTTPException, Request, status

from server.permissions import session_allowed

# Sin token (no pasan por aquí)
PUBLIC_ROUTES = frozenset({("GET", "/v1/health"), ("GET", "/v1/contract")})

_TASKS = "/v1/users/{user}/tasks"
_MEMORIES = "/v1/users/{user}/memories"
_HANDS = "/v1/hands/{folder}"

REMOTE_ACCESS: dict[tuple[str, str], bool] = {
    # Lo que usan los canales
    ("GET", "/v1/persona"): True,
    ("GET", "/v1/client/me"): True,  # Quién soy: nombre, scopes y sesión
    ("POST", "/v1/chat"): True,  # `remote` forzado y solo sesiones remotas
    ("POST", "/v1/voice"): True,
    ("POST", "/v1/files"): True,
    ("GET", "/v1/sessions/{session}"): True,
    ("POST", "/v1/sessions/{session}/private"): True,
    ("POST", "/v1/sessions/{session}/reset"): True,
    ("POST", "/v1/speech"): True,
    ("GET", "/v1/audio/{audio_id}"): True,
    ("GET", _MEMORIES): True,  # Sin las privadas
    ("POST", _MEMORIES): True,
    ("DELETE", _MEMORIES): True,  # Con permiso en la isla
    ("GET", _TASKS): True,  # Sin las privadas
    ("POST", _TASKS): True,
    ("POST", _TASKS + "/{task_id}"): True,  # Las privadas: 404
    ("POST", "/v1/events"): True,  # Tipos y campos limitados (server/event_rules.py)
    ("POST", "/v1/confirmations"): True,  # Pedir permiso; nunca responderlo
    ("GET", "/v1/hands"): True,  # Sin carpetas privadas; los cambios piden permiso
    ("GET", _HANDS + "/list"): True,
    ("GET", _HANDS + "/read"): True,
    ("GET", _HANDS + "/search"): True,
    ("GET", _HANDS + "/history"): True,
    ("POST", _HANDS + "/write"): True,
    ("POST", _HANDS + "/move"): True,
    ("POST", _HANDS + "/delete"): True,
    ("POST", _HANDS + "/mkdir"): True,
    ("POST", _HANDS + "/undo"): True,
    # Solo la isla: datos del equipo o de la presencia, y control de lo que hace MEKA
    ("GET", "/v1/system"): False,  # Qué suena y la batería
    ("GET", "/v1/system/media/artwork"): False,
    ("POST", "/v1/system/media"): False,
    ("GET", "/v1/system/notifications"): False,
    ("POST", "/v1/system/notifications/{notification_id}"): False,
    ("GET", "/v1/runs"): False,  # Actividad del cerebro y de las manos (nombres de carpetas)
    ("GET", "/v1/budget"): False,
    ("GET", "/v1/clients"): False,  # Quién tiene acceso y cuánto gasta
    ("GET", "/v1/backup/status"): False,  # Si tus datos tienen copia: asunto de este equipo
    ("GET", "/v1/agent"): False,  # Agente de carpetas: lee archivos y gasta en la nube
    ("POST", "/v1/agent/tasks"): False,
    ("GET", "/v1/bootstrap"): False,  # Reúne lo de las rutas de la isla
    ("GET", "/v1/focus"): False,
    ("POST", "/v1/focus"): False,  # Podría silenciar avisos
    ("DELETE", "/v1/focus"): False,
    ("GET", "/v1/proactive"): False,  # Si estás en el equipo y cuánto llevas sin tocarlo
    ("POST", "/v1/proactive/check"): False,  # El resumen incluye tareas privadas
    ("GET", "/v1/confirmations"): False,
    ("POST", "/v1/confirmations/{confirmation_id}"): False,
}

REMOTE_SESSION_PREFIXES = ("telegram:", "remote:")  # `remote:` para otras integraciones


def remote_route_allowed(request: Request) -> bool:
    path = getattr(request.scope.get("route"), "path", None)
    return REMOTE_ACCESS.get((request.method, path), False)


def is_remote_session(session: str, mcp_session: str) -> bool:
    """Conversaciones del token remoto: Telegram, la de MCP (`mcp.session`) y `remote:*`.
    Las demás (`ws:*` de la isla, las de tus scripts) son locales y no se tocan."""
    if session.startswith("ws:"):
        return False
    if session == mcp_session:
        return True
    return any(session.startswith(p) and len(session) > len(p) for p in REMOTE_SESSION_PREFIXES)


def require_session(request: Request, session: str):
    """403 si el token remoto pide una conversación local, o un cliente una que no es suya
    (después de `require_token`)."""
    if request.state.scope != "remote":
        return
    who = request.state.caller
    if who.external:
        allowed = session_allowed(who, session)
    else:
        allowed = is_remote_session(session, request.app.state.mcp_session)
    if not allowed:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Este token no tiene acceso a esa conversación"
        )
