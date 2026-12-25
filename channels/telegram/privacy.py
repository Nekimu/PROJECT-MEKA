"""Comandos de Telegram sobre el modo privado y la ayuda.

Modo privado = la conversación solo la atiende un cerebro local (Ollama...): lo que escribes
no llega a Claude ni a Gemini ni a la memoria compartida con la nube. La marca vive en MEKA
Core (persiste y se aplica a cada mensaje, aunque el bot se reinicie). Telegram usa el token
remoto, que solo puede **subir** la privacidad: salir de ella es reiniciar la conversación.

Ojo: tus mensajes siguen pasando por los servidores de Telegram (es el canal que elegiste).
Para lo realmente delicado, usa la isla o la app local.
"""

from telegram import Update
from telegram.ext import ContextTypes

from channels.client import CoreRateLimitedError, CoreRequestError, CoreUnavailableError
from channels.telegram.handlers import _core, _ids, _persona
from channels.telegram.turns import discard

HELP_COMMANDS = [
    ("start", "saludar"),
    ("reset", "empezar la conversación de cero (y salir del modo privado)"),
    ("privado", "modo privado: solo el modelo local, nada a la nube"),
    ("publico", "salir del modo privado (reinicia la conversación)"),
    ("recuerdos", "ver lo que recuerdo de ti"),
    ("olvidar", "borrar tus recuerdos guardados"),
    ("tareas", "ver tus tareas pendientes"),
    ("hoy", "vencidas, de hoy y de los próximos 7 días"),
    ("ayuda", "mostrar esta ayuda"),
]


def help_text(persona_name: str) -> str:
    lines = [f"Esto puedo hacer por ti, soy {persona_name}:", ""]
    lines += [f"/{name} — {text}" for name, text in HELP_COMMANDS]
    return "\n".join(lines)


async def help_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """/ayuda y /help"""
    await update.effective_message.reply_text(help_text(_persona(context).name))


async def private_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """/privado: la conversación pasa a modo privado (solo cerebros locales)."""
    session, _ = _ids(update)
    was = await _core(context).mark_private(session)
    text = (
        "Modo privado: tus mensajes se procesan solo con el modelo local y no se guardan en "
        "la memoria compartida con la nube. Sigue activo hasta que uses /publico o /reset. "
        "Recuerda que Telegram sí ve esta conversación; para algo muy delicado, usa la isla."
    )
    if was:
        text = "Ya estábamos en modo privado. " + text
    await update.effective_message.reply_text(text)


async def public_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """/publico: sale del modo privado. Reinicia la conversación para que el historial
    privado no viaje a la nube en el siguiente mensaje."""
    session, _ = _ids(update)
    core = _core(context)
    dropped = discard(update, context)  # Antes de cualquier espera: nada privado sale después
    was = await core.is_private(session)
    await core.reset(session)
    await update.effective_message.reply_text(
        "Salí del modo privado y empecé la conversación de cero: lo anterior no se arrastra."
        if was
        else "Esta conversación no era privada. La reinicié de todas formas."
    )
    if dropped:
        await update.effective_message.reply_text(dropped)


async def forget_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """/olvidar: borra los recuerdos persistentes del usuario."""
    persona = _persona(context)
    message = update.effective_message
    await message.reply_text("Para borrar tus recuerdos, apruébalo en la isla de tu equipo.")
    try:
        removed = await _core(context).forget(_ids(update)[1])
    except CoreRateLimitedError as e:
        await message.reply_text(e.user_text())
        return
    except CoreRequestError:
        await message.reply_text(
            "No borré nada: hay que aprobarlo en la isla, y se rechazó o caducó."
        )
        return
    except CoreUnavailableError:
        await message.reply_text(persona.line("error"))
        return
    text = persona.line("forget_done", count=removed) if removed else persona.line("forget_none")
    await message.reply_text(text)
