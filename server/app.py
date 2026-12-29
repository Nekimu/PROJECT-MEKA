"""Servidor local de MEKA Core: API REST + WebSocket de eventos.

Todos los canales (Telegram, MCP, la mascota, una futura app móvil) son clientes de
este servidor. Por defecto solo escucha en 127.0.0.1; para usarlo desde otro equipo
(red local o Tailscale) cambia `server.host`; la API exige siempre un token (`.env` o `data/api_token`).

Este módulo solo compone la aplicación; las rutas viven en `server/routes/` (una por
dominio) y la seguridad en `server/security.py`.

Documentación interactiva de la API: http://127.0.0.1:8765/docs
"""

import asyncio
import contextlib
import logging
import threading
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI

from core import logfile
from core.backup import Backups, BackupService
from core.clients import ClientStore
from core.config import default_user
from core.engine import MekaEngine
from core.free_games import FreeGamesRadar
from core.logger import setup_logger
from server import logfilter
from server.errors import install_error_handlers
from server.limits import BodyLimit, Limits, RateLimiter
from server.openapi import install_openapi
from server.origins import add_browser_access
from server.routes import ROUTERS
from server.security import ConfigError, server_token, server_tokens

__all__ = ["API_VERSION", "ConfigError", "build_server", "create_app", "server_token"]

logger = setup_logger("Server")

API_VERSION = "1"


def create_app(
    config: dict,
    engine: MekaEngine | None = None,
    *,
    startup_checks: bool = True,
    clients: ClientStore | None = None,
    backups: Backups | None = None,
) -> FastAPI:
    server = config.get("server", {})
    token, remote_token = server_tokens(config)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        t0 = last = time.perf_counter()
        phases: list[str] = []

        def mark(name: str):
            nonlocal last
            now = time.perf_counter()
            phases.append(f"{name} {now - last:.1f}".replace(".", ","))
            last = now

        if app.state.engine is None:
            app.state.engine = MekaEngine(config)
        engine = app.state.engine
        engine.confirmations.max_pending = app.state.limits.max_pending_confirmations
        mark("engine")
        engine.clear_temp()
        mark("temp")
        # El diagnóstico solo avisa en el registro: en segundo plano, para no retrasar el arranque
        # (con Ollama apagado, cada conexión rechazada tarda ~2 s en Windows)
        # Al encender el PC, Ollama tarda en responder: se reintenta ~2 min sin falsas alarmas
        stop_checks = threading.Event()
        checks = (
            asyncio.create_task(asyncio.to_thread(engine.wait_until_ready, stop_checks))
            if startup_checks
            else None
        )
        await engine.system.start()  # La primera lectura corre en segundo plano
        mark("system")
        await engine.proactive.start()
        mark("proactiva")
        free_games = FreeGamesRadar(config, engine.bus)  # Opt-in: no hace nada si está apagado
        await free_games.start()
        mark("juegos")
        # Solo crea la tarea: no retrasa el arranque
        backup = BackupService(backups or Backups(config), engine.bus, engine.focus)
        app.state.backup = backup
        await backup.start()
        total = f"{time.perf_counter() - t0:.1f}".replace(".", ",")
        detail = " · ".join(phases)
        logger.info(f"Arranque listo en {total} s ({detail})")
        logger.info(f"MEKA Core listo con {engine.persona.name} ({engine.persona.id})")
        if not server.get("strict_origins", True):
            logger.warning(
                "server.strict_origins=false: se admite cualquier puerto local (Origin)."
            )
        try:
            yield
        finally:
            stop_checks.set()
            if checks is not None and not checks.done():
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await asyncio.wait_for(checks, 5)
            await backup.stop()
            await free_games.stop()
            await engine.proactive.stop()
            await engine.system.stop()
            engine.close()
            logger.info(f"{engine.persona.name} se ha ido a descansar.")

    app = FastAPI(
        title="MEKA Core",
        version=API_VERSION,
        description="Núcleo local de Project MEKA: personaje, memoria, IA y voz.",
        lifespan=lifespan,
    )
    # Lo que las rutas necesitan de la configuración, sin depender de variables globales
    app.state.engine = engine
    app.state.token = token
    app.state.remote_token = remote_token
    app.state.max_upload = int(server.get("max_upload_mb", 20)) * 1024 * 1024
    app.state.local_user = default_user(config)
    app.state.clients = clients or ClientStore()
    telegram = config.get("telegram") or {}
    app.state.allowed_users = frozenset(str(i) for i in telegram.get("allowed_user_ids") or [])
    app.state.public_bot = bool(telegram.get("allow_everyone")) and not app.state.allowed_users
    app.state.mcp_session = str((config.get("mcp") or {}).get("session") or "mcp")
    app.state.limits = Limits.from_config(server)
    app.state.limiter = RateLimiter(app.state.limits)
    # Obsoleto y apagado: el token por ?token= en la URL del WebSocket (queda en logs)
    app.state.allow_query_token = bool(server.get("allow_query_token", False))

    app.add_middleware(
        BodyLimit, max_upload=app.state.max_upload, max_json=app.state.limits.max_json_bytes
    )
    add_browser_access(app, server)
    install_error_handlers(app)
    for router in ROUTERS:
        app.include_router(router)
    install_openapi(app)
    return app


class QuietPolling(logging.Filter):
    """El registro de accesos sin el sondeo periódico (salud y estado del sistema, ~55 líneas por
    minuto con la isla abierta): solo las respuestas correctas a esas rutas; lo demás se ve."""

    QUIET = ("/v1/health", "/v1/system", "/v1/system/notifications", "/v1/proactive")

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args if isinstance(record.args, tuple) else ()
        if len(args) >= 5:
            method, path, status = args[1], str(args[2]).split("?")[0], args[4]
            return not (method == "GET" and path in self.QUIET and status == 200)
        return True


def build_server(config: dict, engine: MekaEngine | None = None):
    """Servidor uvicorn listo para `await server.serve()`."""
    import uvicorn

    server = config.get("server", {})
    app = create_app(config, engine)
    uvicorn_config = uvicorn.Config(
        app,
        host=server.get("host", "127.0.0.1"),
        port=int(server.get("port", 8765)),
        log_level=str(config.get("app", {}).get("log_level", "INFO")).lower(),
        ws_max_size=1024 * 1024,
    )
    # Tras crear la configuración (uvicorn reconfigura sus logs al crearla)
    access = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, QuietPolling) for f in access.filters):
        access.addFilter(QuietPolling())
    logfilter.install()  # El token (?token=) nunca llega a los registros
    logfile.attach("uvicorn")  # Errores del servidor al archivo (sin el registro de accesos)
    return uvicorn.Server(uvicorn_config)
