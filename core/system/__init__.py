"""Datos del sistema para la Dynamic Island: el núcleo los vigila y los publica como eventos.

    system.media   {playing, title?, artist?, app?, position?, duration?}
    system.battery {percent, charging}
    system.notification / system.notification_removed  (core/system/inbox.py)

Solo se publica cuando algo cambia (la posición de la canción no cuenta como cambio, para no
saturar el WebSocket: viaja con el siguiente evento y en GET /v1/system). Los clientes
controlan la música con `user.media {action}` o `POST /v1/system/media`.
"""

import asyncio
import contextlib

from core.events import EventBus
from core.logger import setup_logger
from core.system.inbox import InboxMixin
from core.system.notifications import NOTIFICATION_ACTIONS, build_notification_source
from core.system.sources import MEDIA_ACTIONS, battery_snapshot, build_media_source

__all__ = ["MEDIA_ACTIONS", "NOTIFICATION_ACTIONS", "SystemMonitor"]

logger = setup_logger("System")

IDLE_INTERVAL = 30.0  # Segundos entre lecturas cuando no hay ningún cliente conectado

# Lo que cuenta como "cambio" de la música (la posición avanza sola)
MEDIA_KEYS = ("playing", "title", "artist", "album", "app", "duration", "artwork")


class SystemMonitor(InboxMixin):
    def __init__(
        self, config: dict, bus: EventBus, *, media=None, battery=None, notifications=None
    ):
        cfg = config.get("system") or {}
        # Desactivado si config.yml no lo pide (los tests no vigilan el sistema real)
        self.enabled = bool(cfg.get("enabled", False))
        self.bus = bus
        # Las fuentes de Windows (winrt) se construyen perezosamente en `_boot_read`, fuera del
        # camino crítico del arranque: importar winrt cuesta cientos de ms.
        self._lazy: dict[str, bool] = {
            "media": media is None and self.enabled and bool(cfg.get("media", True)),
        }
        self.media = media
        self.battery = battery if battery is not None else (
            battery_snapshot if self.enabled and cfg.get("battery", True) else None
        )  # fmt: skip
        self.intervals = {
            "media": float(cfg.get("media_interval", 2)),
            "battery": float(cfg.get("battery_interval", 60)),
        }
        self.idle_interval = float(cfg.get("idle_interval", IDLE_INTERVAL))
        self.state: dict[str, dict | None] = {"media": None, "battery": None}
        self._tasks: list[asyncio.Task] = []
        self._boot: asyncio.Task | None = None
        inbox = cfg.get("notifications", True)
        inbox = inbox if isinstance(inbox, dict) else {"enabled": bool(inbox)}
        self._lazy["notifications"] = (
            notifications is None and self.enabled and bool(inbox.get("enabled", True))
        )
        self._setup_inbox(inbox, notifications)

    def snapshot(self) -> dict:
        return {"media": self.state["media"], "battery": self.state["battery"]}

    async def start(self):
        """No espera a Windows: la primera lectura y las vigilancias arrancan en segundo plano.
        Hasta entonces el estado es vacío (válido); al terminar se publican los eventos normales."""
        if self._boot is None:
            self._boot = asyncio.create_task(self._boot_read())

    async def wait_first_read(self):
        """Espera a que acabe la primera lectura (para tests y para quien necesite el estado ya)."""
        if self._boot is not None:
            await asyncio.shield(self._boot)

    async def _build_sources(self):
        """Construye (e importa winrt) en un hilo, sin bloquear el bucle. Los errores de import
        los registra cada `build_*` y dejan una fuente nula; cualquier otro se registra aquí."""
        for kind, build in (
            ("media", build_media_source),
            ("notifications", build_notification_source),
        ):
            if not self._lazy.get(kind):
                continue
            try:
                source = await asyncio.to_thread(build)
            except Exception as e:
                logger.warning(f"No se pudo preparar {kind} del sistema: {type(e).__name__}: {e}")
                continue
            if kind == "media":
                self.media = source
            else:
                self.notifications_source = source

    async def _boot_read(self):
        await self._build_sources()
        try:
            await self._first_read()
        except Exception as e:  # La vigilancia arranca igualmente
            logger.warning(f"Primera lectura del sistema fallida: {e}")
        if self.media is not None:
            self._tasks.append(asyncio.create_task(self._loop("media", self.media.snapshot)))
        if self.battery is not None:
            self._tasks.append(asyncio.create_task(self._loop("battery", self.battery)))
        if self.notifications_source is not None:
            self._tasks.append(asyncio.create_task(self._loop("notifications", None)))

    async def _first_read(self, timeout: float = 3.0):
        """Una lectura antes de abrir el servidor: quien se conecte al arrancar ya encuentra la
        música, la batería y las notificaciones que había (y no un estado vacío)."""
        reads = []
        if self.media is not None:
            reads.append(self.refresh("media", self.media.snapshot))
        if self.battery is not None:
            reads.append(self.refresh("battery", self.battery))
        if self.notifications_source is not None:
            reads.append(self.refresh_notifications())
        if not reads:
            return
        try:
            results = await asyncio.wait_for(
                asyncio.gather(*reads, return_exceptions=True), timeout
            )
        except TimeoutError:
            logger.warning("El sistema tardó en responder; los datos llegarán en unos segundos")
            return
        for error in (r for r in results if isinstance(r, Exception)):
            logger.warning(
                f"Primera lectura del sistema fallida: {error}",
                extra={"file_msg": f"Primera lectura del sistema fallida: {type(error).__name__}"},
            )
        notifications = "—" if self._inbox is None else len(self._inbox)
        logger.info(
            f"Sistema: música={_seen(self.state['media'], 'title')} · "
            f"batería={_seen(self.state['battery'], 'percent')} · notificaciones={notifications}"
        )

    def initial_events(self) -> list[tuple[str, dict]]:
        """El estado actual como eventos, para un cliente que acaba de conectarse por WebSocket.
        Las notificaciones no: llegarían como nuevas; la lista está en GET /v1/system/notifications."""
        return [
            (f"system.{kind}", {k: v for k, v in value.items() if v is not None})
            for kind, value in self.state.items()
            if value is not None
        ]

    async def stop(self):
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task
        self._tasks.clear()

    async def _loop(self, kind: str, fetch):
        warned = False
        while True:
            try:
                if kind == "notifications":
                    await self.refresh_notifications()
                else:
                    await self.refresh(kind, fetch)
                warned = False
            except Exception as e:  # Un fallo puntual de la API no detiene la vigilancia
                if not warned:
                    logger.warning(f"No se pudo leer {kind} del sistema: {e}")
                    warned = True
            await asyncio.sleep(self._interval(kind))

    def _interval(self, kind: str) -> float:
        """Sin nadie conectado (ni la isla ni Telegram) no hace falta leer a Windows cada 2-3 s:
        se espacia, y al conectarse un cliente recibe el estado actual (initial_events)."""
        base = self.intervals[kind]
        return base if self.bus.subscribers else max(base, self.idle_interval)

    async def refresh(self, kind: str, fetch=None) -> bool:
        """Lee el dato y publica el evento si cambió. Devuelve si hubo cambio."""
        fetch = fetch or (self.media.snapshot if kind == "media" else self.battery)
        value = await fetch()
        previous = self.state[kind]
        self.state[kind] = value
        if value is None or not self._changed(kind, previous, value):
            return False
        self.bus.publish(f"system.{kind}", **{k: v for k, v in value.items() if v is not None})
        return True

    @staticmethod
    def _changed(kind: str, previous, value) -> bool:
        if previous is None:
            return True
        if kind == "media":
            return any(previous.get(k) != value.get(k) for k in MEDIA_KEYS)
        return previous != value

    def artwork(self) -> tuple[bytes, str] | None:
        """La carátula de lo que suena (bytes, tipo), o None."""
        cache = getattr(self.media, "artwork", None)
        return cache.get() if cache is not None else None

    async def media_control(self, action: str) -> bool:
        """Reproducir/pausar o cambiar de canción en el reproductor activo."""
        if action not in MEDIA_ACTIONS:
            raise ValueError(f"Acción no válida: {action!r}. Usa: {', '.join(MEDIA_ACTIONS)}")
        if self.media is None or not await self.media.control(action):
            return False
        await asyncio.sleep(0.3)  # Dar tiempo al reproductor y avisar ya a todos
        with contextlib.suppress(Exception):
            await self.refresh("media")
        return True


def _seen(value: dict | None, key: str) -> str:
    if value is None:
        return "—"
    return str(value.get(key) or ("sin reproducción" if key == "title" else "?"))
