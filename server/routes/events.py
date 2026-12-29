"""Eventos: publicación por REST y canal en tiempo real (WebSocket) de la mascota y las apps.

Contrato en docs/VISION.md («Contrato de eventos») y coordinacion/README.md.
"""

import asyncio
import contextlib
import json

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    WebSocket,
    WebSocketDisconnect,
    status,
)

from core import caller
from core.engine import MekaEngine
from core.events import event
from core.logger import setup_logger
from server.deps import AUTH, get_engine
from server.event_rules import restrict_remote_event, validate_event
from server.permissions import WS_SCOPE, require_event
from server.remote_view import remote_view
from server.schemas import EventRequest
from server.security import FULL, REMOTE, require_token, websocket_identity

logger = setup_logger("Server")

router = APIRouter(prefix="/v1", tags=["eventos"])

# Cada cuánto se revisa que un WebSocket callado siga teniendo acceso (la isla no se revisa)
REVALIDATE_SECONDS = 5.0


@router.post("/events", dependencies=AUTH, status_code=status.HTTP_202_ACCEPTED)
def publish(body: EventRequest, request: Request, scope: str = Depends(require_token)):
    """Un agente externo (MCP, scripts) avisa a la mascota: agent.working, agent.done..."""
    try:
        data = validate_event(body.type, body.data)
        if scope == REMOTE:
            data = restrict_remote_event(body.type, data)
    except PermissionError as e:
        raise HTTPException(403, str(e)) from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    require_event(request.state.caller, body.type)
    engine = get_engine(request)
    engine.bus.publish(body.type, **data)
    return {"delivered": engine.bus.subscribers}


class ClientSession:
    """Un cliente conectado al WebSocket: recibe los eventos del bus y envía los suyos."""

    def __init__(self, websocket: WebSocket, scope: str = FULL, who: caller.Caller = caller.LOCAL):
        self.websocket = websocket
        self.scope = scope
        self.who = who
        self.engine: MekaEngine = websocket.app.state.engine
        self.local_user: str = websocket.app.state.local_user
        self.name = who.name if who.external else "cliente"
        self.counted = False
        self.queue: asyncio.Queue | None = None

    def send(self, message: dict):
        """Mensaje solo para este cliente, por la misma cola que los eventos del bus.

        Así conserva el orden (el "thinking" de la mascota llega antes que la respuesta,
        no después) y un solo emisor escribe en el socket.
        """
        if self.queue.full():
            with contextlib.suppress(asyncio.QueueEmpty):
                self.queue.get_nowait()
        self.queue.put_nowait(message)

    def revoked(self) -> bool:
        """El heredado o un cliente que perdió el token o `avisos` con el socket abierto."""
        if self.who.name == caller.LOCAL_NAME:
            return False
        return not (self.who.still_valid() and self.who.has(WS_SCOPE))

    async def handle(self, type_: str, data: dict):
        if self.scope != FULL and type_ != "client.hello":
            # Token remoto (Telegram, MCP): solo escucha; no chatea ni responde permisos
            logger.warning(f"{self.name}: {type_} ignorado (token remoto, solo lectura)")
            return
        if type_ == "client.hello":
            if self.counted:
                self.engine.clients[self.name] -= 1
                self.counted = False
            if not self.who.external:  # A un cliente lo nombra su token, no él
                self.name = str(data.get("client") or self.name)[:50]
            if self.scope == FULL:  # Un canal remoto no puede pasar por «la isla abierta»
                self.engine.clients[self.name] += 1  # La proactiva sabe si la isla está abierta
                self.counted = True
            logger.info(f"Cliente conectado: {self.name}")
        elif type_ == "user.message" and str(data.get("text") or "").strip():
            replies = await self.engine.chat(
                f"ws:{self.name}",
                self.local_user,
                str(data["text"])[:20_000],
                audio=False,
                private=bool(data.get("private")),
            )
            # Si no se difunde (o el modo concentración retiene la difusión), se le envía a quien habló
            focused = self.engine.focus.active
            if not self.engine.broadcast or focused:
                text = " ".join(r.text for r in replies)
                private = any(r.private for r in replies)
                mood = replies[0].emotion if replies else "happy"
                self.send(event("message", text=text, emotion=mood, private=private))
                if focused and self.engine.broadcast:
                    self.engine.focus.delivered("message")  # La respuesta sí te llegó
        elif type_ == "user.focus":
            try:
                if data.get("action") == "stop":
                    self.engine.focus.stop("user")
                else:
                    await self.engine.focus.start(data.get("minutes"))
            except (ValueError, TypeError) as e:
                logger.info(f"user.focus no válido: {e}")
        elif type_ == "user.notification" and data.get("id") is not None:
            try:
                await self.engine.system.notification_action(
                    int(data["id"]), str(data.get("action"))
                )
            except (ValueError, TypeError) as e:
                logger.info(f"user.notification no válido: {e}")
        elif type_ == "user.media":
            try:
                await self.engine.system.media_control(str(data.get("action")))
            except ValueError as e:
                logger.info(f"user.media no válido: {e}")
        elif type_ == "user.task" and data.get("id") is not None:
            try:
                self.engine.tasks.act(
                    int(data["id"]), str(data.get("action")), minutes=data.get("minutes")
                )
            except (ValueError, TypeError) as e:
                logger.info(f"user.task no válido: {e}")
        elif type_ == "client.context":  # Solo llega aquí el token completo (la isla)
            self.engine.proactive.set_context(self, data)
        elif type_ == "user.confirm" and data.get("id"):
            approved = data.get("approved")
            if not isinstance(approved, bool):  # "false" o 1 no deciden un permiso
                logger.warning(f"user.confirm con approved no booleano de {self.name}; se ignora")
                return
            if not self.engine.confirmations.resolve(str(data["id"]), approved, by=self.name):
                stale = "user.confirm para un permiso que ya no está pendiente"
                logger.info(f"{stale}: {data['id']}", extra={"file_msg": stale})
        else:
            logger.debug(f"Mensaje de cliente sin manejar: {type_}")

    async def _safe(self, type_: str, data: dict):
        """Un mensaje que falla (WinRT, SQLite, datos raros) no debe cerrar la conexión."""
        try:
            await self.handle(type_, data)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception(f"Fallo atendiendo {type_} de {self.name}; la conexión sigue")

    async def run(self):
        queue = self.queue = self.engine.bus.subscribe()
        sender: asyncio.Task | None = None
        chats: set[asyncio.Task] = set()  # Respuestas en curso (pueden tardar minutos)
        try:
            if not self.engine.focus.active:  # En concentración la isla no se llena de golpe
                for type_, data in self.engine.system.initial_events():
                    if self.scope != FULL:
                        break  # Música, batería y notificaciones: solo para la isla
                    await self.websocket.send_json(event(type_, **data))
            if self.scope == FULL:  # Avisos de las copias de antes de que llegaras (T-125)
                for data in self.websocket.app.state.backup.pending_events():
                    await self.websocket.send_json(event("backup.status", **data))

            async def pump():
                idle = None if self.who.name == caller.LOCAL_NAME else REVALIDATE_SECONDS
                while True:
                    try:
                        message = await asyncio.wait_for(queue.get(), idle)
                    except TimeoutError:
                        message = None
                    if self.revoked():  # Antes de cada envío, y cada poco si no hay ninguno
                        logger.warning(f"{self.name}: WebSocket cerrado (acceso retirado)")
                        self.engine.bus.unsubscribe(queue)
                        await self.websocket.close(code=1008)
                        return
                    if self.scope != FULL and message is not None:
                        # Lista blanca (server/remote_view.py), con los permisos de cada envío
                        message = remote_view(message, tasks=self.who.has("tareas:leer"))
                    if message is not None:
                        await self.websocket.send_json(message)

            sender = asyncio.create_task(pump())
            while True:
                try:
                    message = json.loads(await self.websocket.receive_text())
                    type_, data = message["type"], message.get("data") or {}
                    if not isinstance(type_, str) or not isinstance(data, dict):
                        raise TypeError("type debe ser texto y data un objeto")
                except (ValueError, KeyError, TypeError, AttributeError):
                    logger.warning("Mensaje WebSocket no válido; se ignora")
                    continue
                if type_ == "user.message":
                    # En segundo plano: mientras el cerebro piensa, la isla puede seguir
                    # respondiendo permisos (user.confirm) o pausando la música
                    chat = asyncio.create_task(self._safe(type_, data))
                    chats.add(chat)
                    chat.add_done_callback(chats.discard)
                else:
                    await self._safe(type_, data)
        except WebSocketDisconnect:
            logger.debug("Cliente WebSocket desconectado")
        finally:
            self.engine.bus.unsubscribe(queue)
            self.engine.proactive.context.drop(self)  # Que no se quede «jugando» o «bloqueado»
            if self.counted:
                self.engine.clients[self.name] -= 1
            for task in [sender, *chats]:
                if task is not None:
                    task.cancel()
            for task in [sender, *chats]:
                if task is not None:
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await task
            logger.info(f"Cliente desconectado: {self.name}")


@router.websocket("/events")
async def events(websocket: WebSocket):
    """Canal en tiempo real de la mascota y las apps."""
    who, subprotocol = websocket_identity(websocket)
    if who is None or not who.has(WS_SCOPE):
        if who is not None:
            logger.warning(f"Cliente «{who.name}»: WebSocket sin el permiso «{WS_SCOPE}»")
        await websocket.close(code=1008)
        return
    caller.set_caller(who)  # Las tareas de la conexión lo heredan
    await websocket.accept(subprotocol=subprotocol)
    scope = FULL if who.name == caller.LOCAL_NAME else REMOTE
    await ClientSession(websocket, scope, who).run()
