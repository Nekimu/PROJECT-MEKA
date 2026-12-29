"""Canal de Telegram: un cliente más de MEKA Core."""

import asyncio

from telegram import BotCommand, Update
from telegram.error import Conflict, InvalidToken, TelegramError
from telegram.ext import (
    Application,
    ApplicationBuilder,
    CallbackQueryHandler,
    CommandHandler,
    MessageHandler,
    filters,
)

from channels.client import ClientTokenError, CoreClient
from channels.telegram.alerts import forward_alerts, task_button, tasks_command, today_command
from channels.telegram.handlers import (
    TelegramSettings,
    chat_handler,
    document_handler,
    error_handler,
    memories_command,
    photo_handler,
    reset_command,
    start,
    sticker_handler,
    unauthorized_handler,
    voice_handler,
)
from channels.telegram.privacy import (
    forget_command,
    help_command,
    private_command,
    public_command,
)
from core import instance_lock, secret_logs
from core.config import is_valid_token
from core.logger import setup_logger
from core.persona import Persona

logger = setup_logger("Telegram")

TOKEN_ENV = "MEKA_TELEGRAM_TOKEN"  # Token de cliente propio; sin ella, el remoto heredado
LOCK_NAME = "telegram-bot"  # Un solo bot por equipo (core/instance_lock.py)
CONFLICT_DELAY = 30.0  # Primera espera si otro programa usa el bot; se dobla hasta el máximo
CONFLICT_MAX_DELAY = 600.0
ERROR_LOG_EVERY = 300.0  # Los fallos de red del sondeo se anotan como mucho cada tanto
_sleep = asyncio.sleep  # Los tests lo sustituyen


def bot_commands(persona_name: str) -> list[BotCommand]:
    return [
        BotCommand("start", f"Saludar a {persona_name}"),
        BotCommand("reset", "Empezar la conversación de cero"),
        BotCommand("privado", "Modo privado: solo el modelo local, nada a la nube"),
        BotCommand("publico", "Salir del modo privado (reinicia la conversación)"),
        BotCommand("ayuda", "Ver los comandos"),
        BotCommand("recuerdos", f"Ver lo que {persona_name} recuerda de ti"),
        BotCommand("olvidar", "Borrar tus recuerdos guardados"),
        BotCommand("tareas", "Ver tus tareas pendientes"),
        BotCommand("hoy", "Vencidas, de hoy y de los próximos 7 días"),
    ]


def build_access_filter(allowed_user_ids, allow_everyone: bool = False) -> filters.BaseFilter:
    """Restringe el bot a los IDs de ALLOWED_USER_IDS. Sin lista, **nadie** entra (el bot
    responde que no está configurado) salvo `telegram.allow_everyone: true` explícito."""
    if allowed_user_ids:
        return filters.User(user_id=allowed_user_ids)
    if allow_everyone:
        logger.warning(
            "telegram.allow_everyone=true y ALLOWED_USER_IDS vacío: el bot responderá a CUALQUIER "
            "usuario de Telegram. Añade tu ID en .env para hacerlo privado."
        )
        return filters.ALL
    logger.warning(
        "ALLOWED_USER_IDS está vacío: el bot no atenderá a nadie. Añade tu ID en .env "
        "(o pon telegram.allow_everyone: true si de verdad quieres un bot público)."
    )
    return ~filters.ALL


async def _register_commands(application: Application):
    """El menú de comandos. Aquí se arranca a mano: PTB solo llama a `post_init` desde
    `run_polling`. Si falla, el bot atiende igual."""
    try:
        persona: Persona | None = application.bot_data.get("persona")
        if persona is None:
            return
        await application.bot.set_my_commands(bot_commands(persona.name))
    except Exception as e:
        logger.warning(f"No se pudo registrar el menú de comandos: {e}")


def build_application(
    token: str,
    config: dict,
    *,
    core: CoreClient | None = None,
    persona: Persona | None = None,
) -> Application:
    """Crea la aplicación de Telegram con todos los manejadores registrados."""
    telegram_config = config.get("telegram", {})
    timeout = telegram_config.get("request_timeout", 30)

    application = (
        ApplicationBuilder().token(token).read_timeout(timeout).write_timeout(timeout).build()
    )
    application.bot_data.update(
        core=core, persona=persona, settings=TelegramSettings.from_config(telegram_config)
    )

    # Solo mensajes nuevos: los editados llegan con update.message = None
    allowed = build_access_filter(
        telegram_config.get("allowed_user_ids"), bool(telegram_config.get("allow_everyone", False))
    )
    # Solo chats privados: en un grupo lo leería cualquiera (silencio, también a extraños)
    private = filters.UpdateType.MESSAGE & filters.ChatType.PRIVATE
    base = private & allowed

    application.add_handler(CommandHandler("start", start, filters=base))
    application.add_handler(CommandHandler("reset", reset_command, filters=base))
    application.add_handler(CommandHandler(["ayuda", "help"], help_command, filters=base))
    application.add_handler(CommandHandler("privado", private_command, filters=base))
    application.add_handler(CommandHandler("publico", public_command, filters=base))
    application.add_handler(CommandHandler("recuerdos", memories_command, filters=base))
    # block=False: espera el permiso en la isla sin frenar los demás mensajes
    application.add_handler(CommandHandler("olvidar", forget_command, filters=base, block=False))
    application.add_handler(CommandHandler("tareas", tasks_command, filters=base))
    application.add_handler(CommandHandler("hoy", today_command, filters=base))
    # Botones de los avisos («Hecho», «Posponer»). Los filtros no aplican a los botones:
    # task_button comprueba ALLOWED_USER_IDS por su cuenta
    application.bot_data["allowed_ids"] = {
        int(i) for i in telegram_config.get("allowed_user_ids") or []
    }
    application.bot_data["allow_everyone"] = bool(telegram_config.get("allow_everyone", False))
    application.add_handler(CallbackQueryHandler(task_button, pattern=r"^task:"))
    # block=False: el modelo tarda; comandos y botones responden mientras (turns.py ordena)
    for wanted, handler in (
        (filters.TEXT & ~filters.COMMAND, chat_handler),
        (filters.VOICE, voice_handler),
        (filters.PHOTO, photo_handler),
        # filters.Document es un espacio de nombres; el filtro real es filters.Document.ALL
        (filters.Document.ALL, document_handler),
        (filters.Sticker.ALL, sticker_handler),
    ):
        application.add_handler(MessageHandler(base & wanted, handler, block=False))
    application.add_handler(MessageHandler(private & ~allowed, unauthorized_handler))
    application.add_error_handler(error_handler)
    return application


def _start_alerts(application: Application, core: CoreClient, telegram_config: dict):
    """Los avisos de Hanna al dueño del bot (el primer ID de ALLOWED_USER_IDS)."""
    owners = telegram_config.get("allowed_user_ids") or []
    if not owners:
        logger.warning("Sin ALLOWED_USER_IDS no hay dueño: los avisos no llegarán a Telegram")
        return None
    if not telegram_config.get("alerts", True):
        return None
    return asyncio.create_task(forward_alerts(application.bot, core, int(owners[0])))


async def run_telegram(config: dict, *, retry: float = 10.0):
    """Conecta con MEKA Core y atiende Telegram hasta que se cancele la tarea. Si algo falla
    (sin red al arrancar, el núcleo tardó, Telegram caído), se reintenta en vez de morir."""
    telegram_config = config.get("telegram", {})
    token = telegram_config.get("token")
    if not is_valid_token(token):
        logger.critical("Token de Telegram no configurado: añade TELEGRAM_TOKEN en .env")
        return
    secret_logs.protect(token)
    try:
        lock = instance_lock.acquire(LOCK_NAME)
    except OSError as e:
        logger.error(f"Telegram no arranca: no se pudo crear su bloqueo ({type(e).__name__})")
        return
    if lock is None:
        logger.warning(
            "Ya hay un bot de MEKA en marcha en este equipo («run.py core», «all» o «telegram»): "
            "este no se arranca."
        )
        return
    try:
        await _keep_serving(config, token, telegram_config, retry)
    finally:
        lock.release()


async def _keep_serving(config: dict, token: str, telegram_config: dict, retry: float):
    delay, conflicted = retry, False
    while True:
        started = asyncio.get_running_loop().time()
        conflict = None
        try:
            await _serve_telegram(config, token, telegram_config)
        except asyncio.CancelledError:
            raise
        except ClientTokenError as e:  # Reintentar no lo arregla
            logger.critical(f"Telegram no arranca: {e}")
            return
        except InvalidToken:  # Ni se muestra el error: cita el token
            logger.critical("Telegram rechazó el token: revisa TELEGRAM_TOKEN en .env")
            return
        except Conflict as e:
            conflict = e
        except Exception as e:
            logger.error(
                f"Telegram se detuvo ({type(e).__name__}: {e}); reintento en {delay:.0f} s"
            )
        if asyncio.get_running_loop().time() - started > 300:
            delay, conflicted = retry, False  # Funcionó un buen rato: el fallo es nuevo
        if conflict is not None:
            delay = max(delay, CONFLICT_DELAY)
            (logger.debug if conflicted else logger.error)(
                "Otro programa está usando este mismo bot de Telegram (otra instalación, un "
                "plugin o un webhook). Ciérralo o usa otro bot; reintento cada vez más espaciado."
            )
            conflicted = True
        await _sleep(delay)
        delay = min(delay * 2, CONFLICT_MAX_DELAY if conflict is not None else 300)


def _polling_errors(conflict: asyncio.Future):
    """Para `start_polling`: un Conflict detiene el sondeo; lo demás lo reintenta la biblioteca."""
    last = None

    def callback(error: TelegramError):
        nonlocal last
        if isinstance(error, Conflict):
            if not conflict.done():
                conflict.set_result(error)
            return
        now = conflict.get_loop().time()
        if last is None or now - last >= ERROR_LOG_EVERY:
            last = now
            logger.warning(f"Telegram no responde ({type(error).__name__}); se sigue intentando")

    return callback


async def _serve_telegram(config: dict, token: str, telegram_config: dict):
    core = CoreClient.from_config(config, token_env=TOKEN_ENV, client_name="telegram")
    try:
        persona = await core.wait_ready()
        application = build_application(token, config, core=core, persona=persona)
        async with application:
            await application.start()
            conflict = asyncio.get_running_loop().create_future()
            await application.updater.start_polling(
                error_callback=_polling_errors(conflict),
                allowed_updates=[Update.MESSAGE, Update.CALLBACK_QUERY],
                drop_pending_updates=telegram_config.get("drop_pending_updates", False),
            )
            logger.info(f"¡{persona.name} está lista y esperando mensajes en Telegram!")
            alerts = _start_alerts(application, core, telegram_config)
            try:
                await _register_commands(application)
                raise await conflict  # Sin conflicto, hasta que se apague el proceso
            finally:
                if alerts is not None:
                    alerts.cancel()
                await application.updater.stop()
                await application.stop()
    finally:
        await core.close()
