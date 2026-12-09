"""Eventos: publicación por REST y canal en tiempo real (WebSocket) de la mascota y las apps.

Contrato en docs/VISION.md («Contrato de eventos») y coordinacion/README.md.
"""

import asyncio
import contextlib
import json
import re
from urllib.parse import unquote, urlsplit

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect, status

from core import contract
from core.engine import MekaEngine
from core.events import CORE_ONLY_EVENTS, OUTBOUND_EVENTS, event, for_remote
from core.free_games import CATEGORY as FREE_GAMES_CATEGORY
from core.free_games import safe_store_url
from core.logger import setup_logger
from server.deps import AUTH, get_engine
from server.schemas import EventRequest
from server.security import FULL, websocket_scope

logger = setup_logger("Server")

router = APIRouter(prefix="/v1", tags=["eventos"])


_LOCAL_HTML = re.compile(r"/[A-Za-z]:/[^\\]*\.html?", re.IGNORECASE)
_COLOR = re.compile(r"#[0-9A-Fa-f]{3}(?:[0-9A-Fa-f]{3})?(?:[0-9A-Fa-f]{2})?")
RADAR_LIMITS = {"id": 200, "title": 200, "summary": 1000, "category": 60, "badge": 30, "url": 2048}


def safe_radar_url(url: str) -> bool:
    """La isla abre el enlace al pulsar la alerta: solo https o un HTML en un disco local.

    Fuera: http (sin cifrar), javascript:/data:, y sobre todo las rutas UNC
    (file:////equipo/carpeta, file:///\\\\equipo): abrirlas manda el hash NTLM de Windows
    a ese equipo."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    if "\\" in url or "%5c" in url.lower() or any(ord(c) < 32 for c in url):
        return False
    if parts.scheme == "https":
        return bool(parts.hostname) and not parts.username and not parts.password
    if parts.scheme == "file":
        path = unquote(parts.path)
        return (
            parts.netloc == ""
            and not path.startswith("//")
            and ".." not in path.split("/")
            and "\\" not in path
            and _LOCAL_HTML.fullmatch(path) is not None
        )
    return False


def _radar_errors(data: dict) -> list[str]:
    errors = [
        f"radar.alert.{name}: máximo {limit} caracteres"
        for name, limit in RADAR_LIMITS.items()
        if isinstance(data.get(name), str) and len(data[name]) > limit
    ]
    url = data.get("url")
    if isinstance(url, str) and url and not safe_radar_url(url):
        errors.append("radar.alert.url: solo https:// o file:///X:/....html en un disco local")
    if data.get("category") == FREE_GAMES_CATEGORY and not (
        isinstance(url, str) and safe_store_url(url)
    ):
        errors.append("radar.alert.url: «Juegos gratis» exige un enlace de tienda permitido")
    color = data.get("color")
    if isinstance(color, str) and color and not _COLOR.fullmatch(color):
        errors.append("radar.alert.color: se esperaba #RGB, #RRGGBB o #RRGGBBAA")
    return errors


def validate_event(type_: str, data: dict) -> dict:
    if type_ in CORE_ONLY_EVENTS:
        raise ValueError(
            f"{type_} lo emite el núcleo: para pedir permiso usa POST /v1/confirmations"
        )
    errors = contract.validate(type_, data)
    if not errors and type_ == "radar.alert":
        errors = _radar_errors(data)
    if errors:
        raise ValueError(
            "; ".join(errors)
            + f". Contrato en GET /v1/contract (eventos: {sorted(OUTBOUND_EVENTS)})"
        )
    return data


@router.post("/events", dependencies=AUTH, status_code=status.HTTP_202_ACCEPTED)
def publish(body: EventRequest, request: Request):
    """Un agente externo (MCP, scripts) avisa a la mascota: agent.working, agent.done..."""
    try:
        data = validate_event(body.type, body.data)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    engine = get_engine(request)
    engine.bus.publish(body.type, **data)
    return {"delivered": engine.bus.subscribers}


class ClientSession:
    """Un cliente conectado al WebSocket: recibe los eventos del bus y envía los suyos."""

    def __init__(self, websocket: WebSocket, scope: str = FULL):
        self.websocket = websocket
        self.scope = scope
        self.engine: MekaEngine = websocket.app.state.engine
        self.local_user: str = websocket.app.state.local_user
        self.name = "cliente"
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

    async def handle(self, type_: str, data: dict):
        if self.scope != FULL and type_ != "client.hello":
            # Token remoto (Telegram, MCP): solo escucha; no chatea ni responde permisos
            logger.warning(f"{self.name}: {type_} ignorado (token remoto, solo lectura)")
            return
        if type_ == "client.hello":
            if self.counted:
                self.engine.clients[self.name] -= 1
            self.name = str(data.get("client") or self.name)[:50]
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
                self.send(event("message", text=text, emotion="happy"))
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
        elif type_ == "user.confirm" and data.get("id"):
            approved = data.get("approved")
            if not isinstance(approved, bool):  # "false" o 1 no deciden un permiso
                logger.warning(f"user.confirm con approved no booleano de {self.name}; se ignora")
                return
            if not self.engine.confirmations.resolve(str(data["id"]), approved, by=self.name):
                logger.info(f"user.confirm para un permiso que ya no está pendiente: {data['id']}")
        else:
            logger.debug(f"Mensaje de cliente sin manejar: {type_}")

    async def _emit(self, message: dict):
        """Envía un evento; al token remoto, solo lo que puede salir del equipo (for_remote)."""
        if self.scope != FULL:
            message = for_remote(message)
            if message is None:
                return
        await self.websocket.send_json(message)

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
                    await self._emit(event(type_, **data))

            async def pump():
                while True:
                    await self._emit(await queue.get())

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
    scope = websocket_scope(websocket)
    if scope is None:
        await websocket.close(code=1008)
        return
    await websocket.accept()
    await ClientSession(websocket, scope).run()
