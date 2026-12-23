"""Tarea de fondo del Core: revisa al arrancar y cada hora si toca copiar."""

import asyncio
import contextlib

from core.backup.manager import Backups
from core.logger import setup_logger

logger = setup_logger("Backup")

CHECK_SECONDS = 3600


class BackupService:
    def __init__(self, backups: Backups):
        self.backups = backups
        self.task: asyncio.Task | None = None

    async def run_once(self):
        """En un hilo (Drive puede tardar o no estar) y sin que un fallo escape."""
        for step in (self.backups.create, self.backups.warn_stale):
            try:
                await asyncio.to_thread(step)
            except Exception as e:
                logger.warning(f"La copia de seguridad falló ({type(e).__name__}); se reintentará")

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
