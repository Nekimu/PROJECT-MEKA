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
import re
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI

from core.config import default_user
from core.engine import MekaEngine
from core.free_games import FreeGamesRadar
from core.logger import setup_logger
from server.origins import add_browser_access
from server.routes import ROUTERS
from server.security import ConfigError, server_token, server_tokens

__all__ = ["API_VERSION", "ConfigError", "build_server", "create_app", "server_token"]

logger = setup_logger("Server")

API_VERSION = "1"


def create_app(
    config: dict, engine: MekaEngine | None = None, *, startup_checks: bool = True
) -> FastAPI:
    server = config.get("server", {})
    token, remote_token = server_tokens(config)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if app.state.engine is None:
            app.state.engine = MekaEngine(config)
        engine = app.state.engine
        engine.clear_temp()
        # El diagnóstico solo avisa en el registro: en segundo plano, para no retrasar el arranque
        # (con Ollama apagado, cada conexión rechazada tarda ~2 s en Windows)
        # Al encender el PC, Ollama tarda en responder: se reintenta ~2 min sin falsas alarmas
        stop_checks = threading.Event()
        checks = (
            asyncio.create_task(asyncio.to_thread(engine.wait_until_ready, stop_checks))
            if startup_checks
            else None
        )
        await engine.system.start()
        await engine.proactive.start()
        free_games = FreeGamesRadar(config, engine.bus)  # Opt-in: no hace nada si está apagado
        await free_games.start()
        logger.info(f"MEKA Core listo con {engine.persona.name} ({engine.persona.id})")
        if not server.get("strict_origins", False):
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

    add_browser_access(app, server)
    for router in ROUTERS:
        app.include_router(router)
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


class RedactToken(logging.Filter):
    """Tacha `token=…` en el registro: el WebSocket de la isla lo lleva en la URL y uvicorn
    escribe la ruta completa («WebSocket /v1/events?token=…» [accepted])."""

    PATTERN = re.compile(r"(token=)[^&\s\"']+")

    def redact(self, value):
        return self.PATTERN.sub(r"\1***", value) if isinstance(value, str) else value

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(self.redact(a) for a in record.args)
        record.msg = self.redact(record.msg)
        return True


def build_server(config: dict, engine: MekaEngine | None = None):
    """Servidor uvicorn listo para `await server.serve()`."""
    import uvicorn

    server = config.get("server", {})
    app = create_app(config, engine)
    access = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, QuietPolling) for f in access.filters):
        access.addFilter(QuietPolling())
    for name in ("uvicorn.error", "uvicorn.access"):
        target = logging.getLogger(name)
        if not any(isinstance(f, RedactToken) for f in target.filters):
            target.addFilter(RedactToken())
    return uvicorn.Server(
        uvicorn.Config(
            app,
            host=server.get("host", "127.0.0.1"),
            port=int(server.get("port", 8765)),
            log_level=str(config.get("app", {}).get("log_level", "INFO")).lower(),
            ws_max_size=1024 * 1024,
        )
    )
