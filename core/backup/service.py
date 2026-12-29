"""Tarea de fondo del Core: revisa al arrancar y cada hora si toca copiar."""

import asyncio
import contextlib
import threading

from core.backup.manager import Backups
from core.backup.notices import BackupNotices
from core.backup.status import BackupStatus
from core.events import EventBus
from core.logger import setup_logger

logger = setup_logger("Backup")

CHECK_SECONDS = 3600
STOP_SECONDS = 5  # Lo que se espera al apagar a una copia en curso
PATIENCE_SECONDS = 600  # Una copia que tarda más (Drive colgado) no deja sin aviso


class BackupService:
    def __init__(self, backups: Backups, bus: EventBus | None = None, focus=None):
        self.backups = backups
        self.notices = BackupNotices(backups, bus, focus) if bus is not None else None
        # Uno solo para la API y los avisos: así nunca hay dos hilos mirando la nube
        self.status = self.notices.status if self.notices else BackupStatus(backups)
        self.task: asyncio.Task | None = None
        self._running: asyncio.Future | None = None

    async def _in_thread(self, step):
        """En un hilo daemon propio, no en el ejecutor por defecto: si Drive se cuelga,
        `asyncio.run` no lo espera y el proceso puede salir. Las copias se escriben en un
        temporal y se renombran, así que cortarlas nunca deja una a medias con nombre bueno."""
        loop = asyncio.get_running_loop()
        done = loop.create_future()

        def work():
            error = None
            try:
                step()
            except Exception as e:
                error = e
            with contextlib.suppress(RuntimeError):  # El bucle ya se cerró
                loop.call_soon_threadsafe(_finish, done, error)

        self._running = done
        threading.Thread(target=work, daemon=True, name="backup").start()
        # shield: al cancelar la tarea, `done` sigue vivo para que `stop` lo pueda esperar
        await asyncio.shield(done)

    async def run_once(self):
        """En un hilo (Drive puede tardar o no estar) y sin que un fallo escape."""
        copy = asyncio.ensure_future(self._step(self.backups.create))
        try:
            done, _ = await asyncio.wait({copy}, timeout=PATIENCE_SECONDS)
            if not done:
                await self.report()  # Que se sepa ya, sin lanzar otra copia encima
            await copy
        finally:
            copy.cancel()  # Solo hace algo si se cancela esta tarea; el hilo sigue solo
        await self._step(self.backups.warn_stale)
        await self.report()

    async def _step(self, step):
        try:
            await self._in_thread(step)
        except Exception as e:
            if step == self.backups.create:
                self.backups.errors["local"] = type(e).__name__
            logger.warning(f"La copia de seguridad falló ({type(e).__name__}); se reintentará")

    async def report(self):
        """Mira cómo están las copias y avisa a la isla si toca."""
        if self.notices is None or not self.backups.database.is_file():
            return
        try:
            self.notices.update(await self.status.snapshot())
        except Exception as e:
            logger.warning(f"No se pudo revisar el estado de las copias ({type(e).__name__})")

    def pending_events(self) -> list[dict]:
        """Avisos que una isla recién conectada todavía no ha recibido."""
        return self.notices.pending() if self.notices else []

    async def _loop(self):
        while True:
            await self.run_once()
            await asyncio.sleep(CHECK_SECONDS)

    async def start(self):
        if self.backups.enabled and self.task is None:
            self.task = asyncio.create_task(self._loop())

    async def stop(self):
        if self.task is not None:
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.task
            self.task = None
            if self._running is not None and not self._running.done():
                await asyncio.wait({self._running}, timeout=STOP_SECONDS)
                if not self._running.done():
                    logger.warning("Se apaga sin esperar a la copia en curso; se reintentará")


def _finish(future: asyncio.Future, error: Exception | None):
    if future.done():
        return
    if error is None:
        future.set_result(None)
    else:
        future.set_exception(error)
