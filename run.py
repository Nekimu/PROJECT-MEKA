"""Punto de entrada de Project MEKA.

python run.py            # MEKA Core + los canales activados (por defecto)
python run.py core       # Solo el servidor local (y el bot, con telegram.with_core)
python run.py telegram   # Solo el bot (MEKA Core debe estar en marcha)
python run.py mcp        # Servidor MCP por stdio para Claude, Gemini CLI...
python run.py config     # Revisa config.yml y config_local.yml (sale con 0 o 1)
"""

import argparse
import asyncio
import contextlib
import importlib

from core import logfile
from core.logger import configure_logging, log_to_stderr, setup_logger

logger = setup_logger("Run")


def _quiet_disconnects(loop: asyncio.AbstractEventLoop, context: dict):
    """En Windows, un cliente que cierra de golpe (la isla al recargarse) deja un
    ConnectionResetError (WinError 10054) inofensivo en el registro. Se ignora solo ese."""
    if isinstance(context.get("exception"), ConnectionResetError):
        return
    loop.default_exception_handler(context)


async def _telegram(config: dict, server):
    """El bot dentro del proceso del Core: si falla, se apaga él solo."""
    try:
        # Primero abre el servidor: importar el bot puede tardar segundos con el equipo cargado
        while not getattr(server, "started", True):
            await asyncio.sleep(0.05)
        bot = await asyncio.to_thread(importlib.import_module, "channels.telegram.app")
        await bot.run_telegram(config)
    except Exception as e:  # Sin el texto del error: podría citar el token
        logger.error(
            f"El bot de Telegram falló ({type(e).__name__}) y queda apagado; MEKA Core sigue."
        )


async def _serve(config: dict, *, with_channels: bool):
    from server.app import build_server

    asyncio.get_running_loop().set_exception_handler(_quiet_disconnects)

    server = build_server(config)
    channels = []
    telegram = config.get("telegram", {})
    if telegram.get("enabled", True) and (with_channels or telegram.get("with_core") is True):
        channels.append(asyncio.create_task(_telegram(config, server), name="telegram"))
    try:
        await server.serve()
    finally:
        for task in channels:
            task.cancel()
        if channels:  # Con tope: sin red, despedirse de Telegram no puede retener al Core
            await asyncio.wait(channels, timeout=15)


def main(argv: list[str] | None = None):
    parser = argparse.ArgumentParser(description="Project MEKA")
    parser.add_argument(
        "mode", nargs="?", default="all", choices=["all", "core", "telegram", "mcp", "config"]
    )
    args = parser.parse_args(argv)

    if args.mode == "mcp":
        # stdout es del protocolo MCP: los logs van a stderr ANTES de importar nada que
        # pueda registrar algo al cargarse (core.config lo hace al leer la configuración)
        log_to_stderr()
    if args.mode == "config":
        from core.config_check import run_command

        raise SystemExit(run_command())
    from core.config import settings
    from core.config_check import startup_check

    # Solo el Core escribe en disco: con dos procesos, ambos rotarían el mismo archivo.
    # Va antes de validar para que los errores de configuración también queden en el archivo
    if args.mode in ("all", "core"):
        app = settings.get("app")
        logfile.enable(app if isinstance(app, dict) else {})
    if not startup_check(settings):
        raise SystemExit(1)

    configure_logging(settings.get("app", {}).get("log_level", "INFO"))

    with contextlib.suppress(KeyboardInterrupt):
        if args.mode == "mcp":
            from channels.mcp.server import run_mcp

            run_mcp(settings)
        elif args.mode == "telegram":
            from channels.telegram.app import run_telegram

            asyncio.run(run_telegram(settings))
        else:
            asyncio.run(_serve(settings, with_channels=args.mode == "all"))


if __name__ == "__main__":
    main()
