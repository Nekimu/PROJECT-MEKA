"""Estado de las copias para la API y los avisos (T-125). Sin rutas, nombres ni mensajes de error.

La nube solo se mira en un hilo daemon propio, con tope y de uno en uno: un Drive que no
contesta no bloquea el bucle, no impide cerrar y no acumula hilos con cada consulta.
"""

import asyncio
import threading
import time
from concurrent.futures import Future
from pathlib import Path

from core.backup import keystore, store
from core.backup.manager import DAY, STALE_DAYS, Backups

PROBE_SECONDS = 1.5


class BackupStatus:
    def __init__(self, backups: Backups):
        self.backups = backups
        self._probe: Future | None = None
        self._started = 0.0

    async def snapshot(self) -> dict:
        """Lo que devuelve `GET /v1/backup/status`."""
        b = self.backups
        empty = {"count": 0, "stale": False}
        cloud = {"configured": False, "key_ready": False, "available": False, **empty}
        if not b.enabled:
            return {"enabled": False, "local": empty, "cloud": cloud}
        state = b._load_state()
        try:
            files = store.own_files(b.local_dir, store.LOCAL)
        except OSError:
            files = []
        local = self._target(state, "local", files, store.LOCAL)
        if b.cloud_dir is not None:
            available, files, error = await self._cloud_files()
            cloud = {
                "configured": True,
                "key_ready": keystore.load(b.key_path) is not None,
                "available": available,
                **self._target(state, "cloud", files, store.CLOUD),
            }
            if error := error or b.errors.get("cloud"):
                cloud["last_error"] = error
        return {"enabled": True, "local": local, "cloud": cloud}

    def days_since(self, target: str) -> int | None:
        """Días desde la última copia válida (o desde que se empezó a copiar, si no hay)."""
        last = self._last_valid(self.backups._load_state(), target)
        return None if last is None else max(0, int((self.backups.clock() - last) // DAY))

    @staticmethod
    def _last_valid(state: dict, target: str) -> float | None:
        return (state.get(target) or {}).get("seen") or state.get("since")

    def _target(self, state: dict, target: str, files: list[Path] | None, suffix: str) -> dict:
        """`files` es None si no se pudo mirar: entonces vale lo último anotado."""
        last = self._last_valid(state, target)
        stale = last is not None and self.backups.clock() - last > STALE_DAYS * DAY
        if files:
            ts = store.stamp(files[-1].name, suffix).timestamp()
        else:
            ts = (state.get(target) or {}).get("ts") if files is None else None
        found = {"count": len(files or []), "stale": stale}
        return {"last_ts": int(ts), **found} if ts else found

    # ---- nube
    async def _cloud_files(self) -> tuple[bool, list[Path] | None, str | None]:
        """(disponible, copias, código de error). Como mucho espera PROBE_SECONDS."""
        if self._probe is None or self._probe.done():
            self._probe, self._started = self._launch(), time.monotonic()
        probe = self._probe
        # Si ya lleva colgada más del tope, ni se espera
        remaining = max(0.0, self._started + PROBE_SECONDS - time.monotonic())
        if not probe.done() and remaining:
            await asyncio.wait({asyncio.wrap_future(probe)}, timeout=remaining)
        return probe.result() if probe.done() else (False, None, "timeout")

    def _launch(self) -> Future:
        future: Future = Future()
        future.set_running_or_notify_cancel()  # Nadie la cancela: el hilo siempre la completa
        folder, root = self.backups.cloud_folder, self.backups.cloud_dir

        def work():
            try:
                if not root.is_dir():
                    result = (False, None, "no_disponible")
                else:
                    result = (True, store.own_files(folder, store.CLOUD), None)
            except Exception as e:
                result = (False, None, type(e).__name__)
            future.set_result(result)

        threading.Thread(target=work, daemon=True, name="backup-probe").start()
        return future
