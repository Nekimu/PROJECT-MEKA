"""Bus de eventos de MEKA Core: lo que pasa en el núcleo llega a la mascota y a otros clientes.

Contrato: core/contract.py (también en GET /v1/contract) y docs/VISION.md. Cada evento es un JSON
`{"type": ..., "data": {...}}`.
"""

import asyncio
import contextlib
from collections.abc import Callable

from core.contract import CORE_ONLY_EVENTS, EMOTIONS, OUTBOUND
from core.logger import setup_logger

__all__ = [
    "CORE_ONLY_EVENTS", "EMOTIONS", "OUTBOUND_EVENTS", "REMOTE_EVENTS", "EventBus", "event",
    "for_remote",
]  # fmt: skip

logger = setup_logger("Events")

# El contrato (eventos, campos y emociones) vive en core/contract.py
OUTBOUND_EVENTS = frozenset(OUTBOUND)


def event(type_: str, **data) -> dict:
    return {"type": type_, "data": data}


# Lo único que recibe un cliente con token remoto (Telegram, MCP). Lista de permitidos: un
# evento nuevo nace local hasta que se decida que puede salir del equipo.
REMOTE_EVENTS = frozenset({
    "agent.working", "agent.done", "agent.error", "emotion", "budget.low",
    "focus.started", "focus.ended", "task.changed", "radar.alert",
})  # fmt: skip


def for_remote(message: dict) -> dict | None:
    """El evento tal como puede verlo un cliente remoto, o None si no debe llegarle.

    Fuera: notificaciones y música de Windows, respuestas (`message`), permisos y todo lo
    privado. Los avisos solo si van al móvil y no son privados; el resumen, solo su versión
    `shareable` (sin tareas privadas ni notificaciones)."""
    type_, data = message.get("type"), message.get("data") or {}
    if type_ in REMOTE_EVENTS:
        return message
    if type_ == "reminder.due" and data.get("remote") and not data.get("private"):
        return message
    if type_ == "nudge" and data.get("remote") and data.get("shareable"):
        return event("nudge", **{**data, "text": data["shareable"]})
    return None


def in_loop(loop: asyncio.AbstractEventLoop | None) -> bool:
    """¿Estamos en el hilo de ese bucle? (las rutas `def` de FastAPI corren en otro hilo)."""
    try:
        return loop is None or asyncio.get_running_loop() is loop
    except RuntimeError:  # Ningún bucle en este hilo: es el threadpool
        return False


class EventBus:
    """Reparte cada evento a todos los suscriptores (una cola por cliente WebSocket)."""

    def __init__(self, queue_size: int = 100):
        self.queue_size = queue_size
        self._subscribers: set[asyncio.Queue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None  # El de los suscriptores
        # Filtro opcional (modo concentración, core/focus.py): si devuelve False, el evento
        # se retiene en lugar de enviarse
        self.gate: Callable[[str, dict], bool] | None = None

    @property
    def subscribers(self) -> int:
        return len(self._subscribers)

    def subscribe(self) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(self.queue_size)
        with contextlib.suppress(RuntimeError):
            self._loop = asyncio.get_running_loop()
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue):
        self._subscribers.discard(queue)

    def publish(self, type_: str, **data) -> bool:
        """Envía el evento a todos los clientes. False si el filtro lo retuvo."""
        if self.gate is not None and not self.gate(type_, data):
            logger.debug(f"Evento {type_} retenido por el modo concentración")
            return False
        message = event(type_, **data)
        loop = self._loop
        if not in_loop(loop) and loop.is_running():
            # Desde un hilo (rutas `def`): las colas de asyncio no son seguras entre hilos y
            # el bucle no se despertaría; se entrega desde su propio hilo
            loop.call_soon_threadsafe(self._deliver, message)
        else:
            self._deliver(message)
        logger.debug(f"Evento {type_} enviado a {len(self._subscribers)} cliente(s)")
        return True

    def _deliver(self, message: dict):
        for queue in list(self._subscribers):
            if queue.full():
                # Un cliente lento no frena a los demás: se descarta su evento más antiguo
                with contextlib.suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            queue.put_nowait(message)
