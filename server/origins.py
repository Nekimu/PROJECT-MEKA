"""Webs y nombres de host admitidos por MEKA Core (CORS, filtro de Origin y anti DNS rebinding)."""

import os
import re

from fastapi.responses import JSONResponse

from core.config import is_loopback
from core.logger import setup_logger

logger = setup_logger("Server")

# Sin puerto "cualquiera": una web en otro puerto local no es la mascota ni el Core
FIXED_ORIGINS = re.compile(r"^(tauri://localhost|https?://tauri\.localhost)$")
# Transitorio (`server.strict_origins: false`): cualquier puerto en este equipo
LEGACY_ORIGINS = re.compile(
    r"^(tauri://localhost|https?://tauri\.localhost|https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?)$"
)


DEFAULT_UI_PORT = 8766  # La isla (Go) sirve su interfaz aquí (pet/desktop/main.go: DefaultUIPort)


def island_origins(server: dict | None = None) -> set[str]:
    """Los orígenes de la interfaz de la isla: `127.0.0.1` y `localhost` en su puerto fijo.

    El puerto es `MEKA_UI_PORT` (el mismo que usa la isla), luego `server.ui_port` y, si no, 8766."""
    raw = os.environ.get("MEKA_UI_PORT", "").strip() or str((server or {}).get("ui_port") or "")
    port = int(raw) if raw.isdigit() and 0 < int(raw) < 65536 else DEFAULT_UI_PORT
    return {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}


LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def host_name(value: str) -> str:
    """'127.0.0.1:8765' → '127.0.0.1'; '[::1]:8765' → '::1'."""
    value = value.strip().lower()
    if value.startswith("["):
        return value[1 : value.find("]")] if "]" in value else value
    return value.rsplit(":", 1)[0] if value.count(":") == 1 else value


def core_origins(host: str, port: int) -> set[str]:
    """El propio origen del Core (su documentación `/docs` y páginas servidas por él)."""
    names = {"127.0.0.1", "localhost", "[::1]"} | (
        {host} if host not in {"0.0.0.0", "::"} else set()
    )
    return {f"http://{name}:{port}" for name in names}


def add_browser_access(app, server: dict):
    """Deja que las páginas permitidas lean la API REST (CORS) y rechaza las demás.

    Admitidos: `tauri://localhost`, `http(s)://tauri.localhost`, el origen del Core, el de la
    isla (puerto fijo 8766 o `MEKA_UI_PORT`), `server.allowed_origins` y, solo si
    `server.strict_origins` es false (transitorio), cualquier puerto de este equipo. El token
    sigue siendo obligatorio en todas las rutas salvo `/v1/health` (que sin token es mínimo).
    """
    from fastapi.middleware.cors import CORSMiddleware

    own = core_origins(server.get("host", "127.0.0.1"), int(server.get("port", 8765)))
    extra = [o.rstrip("/") for o in (server.get("allowed_origins") or [])]
    explicit = {*own, *island_origins(server), *extra}
    strict = bool(server.get("strict_origins", True))
    pattern = (FIXED_ORIGINS if strict else LEGACY_ORIGINS).pattern
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=pattern,
        allow_origins=sorted(explicit),
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        max_age=600,
    )
    # Por fuera de CORS: lo ajeno ni llega. Con el servidor solo en este equipo, además, solo
    # Host locales (una web externa puede apuntar su dominio a 127.0.0.1: «DNS rebinding»)
    hosts = None
    if is_loopback(server.get("host", "127.0.0.1")):
        hosts = LOCAL_HOSTS | {h.lower() for h in (server.get("allowed_hosts") or [])}
    app.add_middleware(
        OriginGuard,
        extra_origins=sorted(explicit),
        hosts=hosts,
        pattern=re.compile(pattern),
    )


class OriginGuard:
    """Rechaza peticiones de webs ajenas (un navegador puede llamar a localhost desde cualquier
    página). Las herramientas sin navegador (Telegram, MCP, curl) no envían Origin."""

    def __init__(
        self,
        app,
        extra_origins: list[str],
        hosts: frozenset | set | None = None,
        pattern: re.Pattern = FIXED_ORIGINS,
    ):
        self.app = app
        self.pattern = pattern
        self.extra = {origin.rstrip("/") for origin in extra_origins}
        self.hosts = hosts  # None: no se comprueba (escucha fuera de este equipo)

    def allowed(self, origin: str | None) -> bool:
        return not origin or bool(self.pattern.match(origin)) or origin in self.extra

    async def __call__(self, scope, receive, send):
        if scope["type"] in {"http", "websocket"}:
            headers = dict(scope.get("headers") or [])
            origin = headers.get(b"origin", b"").decode("latin-1") or None
            host = host_name(headers.get(b"host", b"").decode("latin-1"))
            problem = None
            if not self.allowed(origin):
                problem = f"origen no permitido: {origin}"
            elif self.hosts is not None and host and host not in self.hosts:
                problem = f"Host ajeno: {host}"
            if problem:
                logger.warning(f"Conexión rechazada ({problem})")
                if scope["type"] == "websocket":
                    await send({"type": "websocket.close", "code": 1008})
                    return
                response = JSONResponse({"detail": "Origen no permitido"}, status_code=403)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)
