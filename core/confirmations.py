"""Confirmación de acciones (filosofía híbrida §8: separar "preparar" de "ejecutar").

Antes de algo delicado (borrar, mover, enviar...) el núcleo o un agente externo pide
permiso: la mascota y las apps reciben `agent.confirm`, el usuario responde con
`user.confirm` (WebSocket) o `POST /v1/confirmations/{id}`, y todos reciben
`agent.confirmed` para cerrar el diálogo. Si nadie responde a tiempo, la respuesta es **no**.

Quién lo pide (`client`) sale de `core.caller`, nunca de la petición, y si al aprobar ese
token ya no vale (revocado, rotado o con menos scopes) también es **no**.
"""

import asyncio
import threading
import time
import uuid
from dataclasses import dataclass, field

from core import caller
from core.events import EventBus, in_loop
from core.logger import setup_logger

logger = setup_logger("Confirm")

MAX_TIMEOUT = 600  # Ninguna espera puede bloquear más de 10 minutos
MAX_PENDING_PER_CLIENT = 2  # Por cliente externo, dentro del global


class TooManyPending(Exception):
    """No cabe otro permiso pendiente (el servidor responde 429)."""

    retry_after = 10

    def __init__(self):
        super().__init__("Demasiados permisos pendientes: espera a que se respondan")


@dataclass
class Confirmation:
    id: str
    action: str
    expires_at: float
    details: dict = field(default_factory=dict)
    future: asyncio.Future = field(repr=False, default=None)
    who: caller.Caller = field(default=caller.LOCAL, repr=False)  # Quién lo pidió
    answer: bool | None = None  # La primera respuesta gana (también la caducidad)

    def public(self) -> dict:
        data = {
            "id": self.id,
            "action": self.action,
            "expires_at": self.expires_at,
            "timeout": max(0, round(self.expires_at - time.time())),  # Segundos que quedan
        }
        if self.details:
            data["details"] = self.details  # Anidado: nunca pisa id ni action
        if self.who.name != caller.LOCAL_NAME:
            data["client"] = self.who.name  # Ausente: la isla o el propio MEKA
        return data


class ConfirmationRegistry:
    def __init__(self, bus: EventBus, default_timeout: float = 120):
        self.bus = bus
        self.default_timeout = default_timeout
        self.max_pending = 5  # El servidor pone `limits.max_pending_confirmations`
        self._pending: dict[str, Confirmation] = {}
        self._lock = threading.Lock()  # Las respuestas pueden llegar de otros hilos

    def has_room(self) -> bool:
        """¿Cabe otro permiso de quien llama ahora?"""
        try:
            self._check_room(caller.current())
        except TooManyPending:
            return False
        return True

    def _claim(self, confirmation: Confirmation, approved: bool) -> bool:
        with self._lock:
            if confirmation.answer is not None or confirmation.future.done():
                return False
            confirmation.answer = approved
            return True

    def pending(self) -> list[dict]:
        """Las que esperan respuesta (para un cliente que se conecta tarde)."""
        return [c.public() for c in self._pending.values()]

    async def ask(
        self, action: str, *, timeout: float | None = None, details: dict | None = None
    ) -> bool:
        """Pide permiso y espera la respuesta. False si se rechaza o caduca.
        `TooManyPending` si quien lo pide ya no tiene hueco."""
        who = caller.current()
        self._check_room(who)  # Sin `await` hasta guardarlo: no se cuela otro
        timeout = min(float(timeout or self.default_timeout), MAX_TIMEOUT)
        confirmation = Confirmation(
            id=uuid.uuid4().hex[:12],
            action=action[:300],
            expires_at=time.time() + timeout,
            details=dict(details or {}),
            future=asyncio.get_running_loop().create_future(),
            who=who,
        )
        self._pending[confirmation.id] = confirmation
        self.bus.publish("agent.confirm", **confirmation.public())
        asked = f"Pidiendo permiso ({confirmation.id})"
        # La acción puede nombrar archivos o contenido: solo a la consola, nunca al archivo
        logger.info(f"{asked}: {confirmation.action}", extra={"file_msg": asked})
        try:
            approved = await asyncio.wait_for(asyncio.shield(confirmation.future), timeout)
        except TimeoutError:
            if self._claim(confirmation, False):
                approved = False
                self._finish(confirmation.id, False, "timeout")
            else:  # Se respondió justo al caducar: vale esa respuesta
                approved = bool(confirmation.answer)
        finally:
            self._pending.pop(confirmation.id, None)
        return approved and who.still_valid()

    def _check_room(self, who: caller.Caller):
        """La isla y MEKA no se frenan aquí; el resto, por el global y los externos además
        por el suyo."""
        if who.name == caller.LOCAL_NAME:
            return
        own = sum(c.who.name == who.name for c in self._pending.values())
        if len(self._pending) >= self.max_pending or (
            who.external and own >= MAX_PENDING_PER_CLIENT
        ):
            raise TooManyPending

    def resolve(self, confirmation_id: str, approved: bool, by: str = "usuario") -> bool:
        """Respuesta del usuario. False si el id no existe o ya se resolvió/caducó."""
        confirmation = self._pending.get(str(confirmation_id))
        if confirmation is None:
            return False
        # Un «sí» para un token que ya no vale es un «no»: nada se ejecuta
        approved = bool(approved) and confirmation.who.still_valid()
        if not self._claim(confirmation, approved):
            return False
        loop = confirmation.future.get_loop()
        if in_loop(loop):
            confirmation.future.set_result(approved)
        else:  # Desde una ruta `def` (otro hilo): el futuro se resuelve en su bucle
            loop.call_soon_threadsafe(_settle, confirmation.future, approved)
        self._finish(confirmation.id, approved, by)
        return True

    def _finish(self, confirmation_id: str, approved: bool, by: str):
        self.bus.publish("agent.confirmed", id=confirmation_id, approved=approved, by=by)
        logger.info(f"Permiso {confirmation_id}: {'concedido' if approved else 'denegado'} ({by})")

    def cancel_all(self):
        """Al apagar: todo lo pendiente se rechaza."""
        for confirmation_id in list(self._pending):
            self.resolve(confirmation_id, False, "apagado")


def _settle(future: asyncio.Future, approved: bool):
    if not future.done():  # Pudo caducar mientras tanto
        future.set_result(approved)
