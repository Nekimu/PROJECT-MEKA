"""Turnos por chat: lo que tarda (el modelo) no bloquea comandos ni botones.

Los manejadores lentos se registran con `block=False` y `@in_turn` los pone en fila por chat,
así dos mensajes del mismo chat nunca se contestan desordenados. `/reset` y `/publico`
descartan lo que aún no salió hacia MEKA Core: se escribió para la conversación anterior (quizá
privada) y no debe entrar en la nueva.
"""

import asyncio
import functools
from contextvars import ContextVar
from dataclasses import dataclass, field


@dataclass(eq=False)
class _Turn:
    sent: bool = False  # Ya salió hacia MEKA Core
    dropped: bool = False


@dataclass
class _Chat:
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)  # FIFO: respeta la llegada
    turns: set[_Turn] = field(default_factory=set)


_current: ContextVar[_Turn | None] = ContextVar("meka_turn", default=None)


def _chat(context, chat_id) -> _Chat:
    chats = context.application.bot_data.setdefault("turns", {})
    return chats.setdefault(chat_id, _Chat())


def in_turn(handler):
    @functools.wraps(handler)
    async def wrapped(update, context):
        chat = _chat(context, update.effective_chat.id)
        turn = _Turn()
        chat.turns.add(turn)  # Antes de esperar: el orden es el de llegada
        try:
            async with chat.lock:
                if not turn.dropped:
                    token = _current.set(turn)
                    try:
                        await handler(update, context)
                    finally:
                        _current.reset(token)
        finally:
            chat.turns.discard(turn)

    return wrapped


def claim() -> bool:
    """Justo antes de enviar a MEKA Core. False si se reinició la conversación mientras tanto."""
    turn = _current.get()
    if turn is None:
        return True
    if turn.dropped:
        return False
    turn.sent = True
    return True


def discard(update, context) -> str:
    """Descarta lo que aún no salió. Devuelve el aviso para el usuario («» si no había nada)."""
    waiting = [t for t in _chat(context, update.effective_chat.id).turns if not t.sent]
    for turn in waiting:
        turn.dropped = True
    if not waiting:
        return ""
    return (
        f"Dejé sin contestar {len(waiting)} mensaje(s) anteriores al reinicio: reenvíalos si "
        "quieres."
    )
