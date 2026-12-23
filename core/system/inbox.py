"""Bandeja de notificaciones de la isla: qué hay, qué es nuevo y qué desapareció.

`InboxMixin` es parte de `SystemMonitor` (core/system/__init__.py). Publica:
    system.notification          {id, app, title?, body?, time, replaces?, silent?}
                                 (una por cada nueva; si es el reemplazo de otra de la misma app
                                 y contenido, lleva `replaces` = la ID vieja y `silent`)
    system.notification_removed  {id}                            (al descartarla o caducar)
La primera lectura no genera eventos (serían todas las antiguas de golpe): quien se conecta
pide la lista con GET /v1/system/notifications. Los reemplazos (core/system/replacement.py)
conservan la hora original y las acciones sobre la ID vieja siguen valiendo.
"""

import asyncio
import contextlib
import time

from core.logger import setup_logger
from core.system.notifications import NOTIFICATION_ACTIONS, allowed, present
from core.system.replacement import ReplacementTracker

logger = setup_logger("System")


def _trace(change: str, item: dict, created: float, replaces: int | None = None):
    """Traza DEBUG solo con metadatos: el título y el cuerpo nunca se registran."""
    logger.debug(
        f"Notificación {change} id={item['id']} app={item['app']} replaces={replaces} "
        f"silent={replaces is not None} age_s={time.time() - created:.0f}"
    )


class InboxMixin:
    def _setup_inbox(self, cfg, source):
        self.notifications_source = source
        self.notification_apps = list(cfg.get("apps") or ["*"])
        self.notification_blocked = list(cfg.get("blocked") or [])
        self.hide_codes = bool(cfg.get("hide_codes", True))
        self.max_notifications = int(cfg.get("max_items", 20))
        self.intervals["notifications"] = float(cfg.get("interval", 3))
        self._inbox: dict[int, dict] | None = None  # id → notificación (con su aumid)
        self._seen: set[int] = set()  # Todas las visibles en Windows, también las recortadas
        self.replacements = ReplacementTracker(cfg)
        self._aliases: dict[int, int] = {}  # ID vieja → ID que la reemplazó
        self._suppressed: set[int] = set()  # Idénticas a una que descartó el usuario

    def notifications(self) -> list[dict]:
        """Las notificaciones visibles ahora, de la más reciente a la más antigua."""
        items = sorted((self._inbox or {}).values(), key=lambda n: -n["time"])
        return [present(n, hide_codes=self.hide_codes) for n in items]

    async def refresh_notifications(self) -> tuple[list[int], list[int]]:
        """Relee la bandeja y publica lo nuevo y lo que desapareció. Devuelve (nuevas, quitadas)."""
        raw = await self.notifications_source.snapshot()
        visible = [
            n for n in raw
            if allowed(n["app"], n.get("aumid", ""), self.notification_apps, self.notification_blocked)
        ]  # fmt: skip
        first_read = self._inbox is None
        previous, seen = self._inbox or {}, self._seen
        if not first_read:
            for n in visible:  # Idéntica a la que acabas de descartar: no vuelve a la bandeja
                if n["id"] not in seen and self.replacements.suppressed(n):
                    self._suppressed.add(n["id"])
        self._suppressed &= {n["id"] for n in raw}
        visible = [n for n in visible if n["id"] not in self._suppressed]
        visible.sort(key=lambda n: -n["time"])
        everything = {n["id"] for n in visible}
        added = [n["id"] for n in visible if n["id"] not in seen]
        removed = [i for i in previous if i not in everything]
        created = {n["id"]: n["time"] for n in visible}  # creation_time: el reemplazo la cambia
        replaced = {} if first_read else self._match_replacements(visible, added, previous, removed)
        current = {n["id"]: n for n in visible[: self.max_notifications]}
        self._inbox, self._seen = current, everything
        self._aliases = {k: v for k, v in self._aliases.items() if v in everything}
        if first_read:
            return [], []
        # Nueva = no estaba en Windows antes (no una antigua que entra al quitar otra del tope);
        # quitada = ya no está en Windows (no la que sale del tope al llegar una nueva)
        added = [i for i in added if i in current]
        # Si el reemplazo cae fuera del tope no se anuncia, así que la vieja sí se retira
        silently = {replaced[i] for i in added if i in replaced}
        removed = [i for i in removed if i not in silently]
        for notification_id in sorted(added, key=lambda i: current[i]["time"]):
            data = present(current[notification_id], hide_codes=self.hide_codes)
            if notification_id in replaced:
                data.update(replaces=replaced[notification_id], silent=True)
            old = replaced.get(notification_id)
            change = "nueva" if old is None else "reemplazo"
            _trace(change, current[notification_id], created[notification_id], old)
            self.bus.publish(
                "system.notification", **{k: v for k, v in data.items() if v is not None}
            )
        for notification_id in removed:
            _trace("quitada", previous[notification_id], previous[notification_id]["time"])
            self.bus.publish("system.notification_removed", id=notification_id)
        return added, removed

    def _match_replacements(self, visible, added, previous, removed) -> dict[int, int]:
        """Nueva ID → ID vieja, cuando una nueva repite el contenido de una que acaba de irse
        (en esta misma lectura o en una anterior). El reemplazo hereda la hora original."""
        for notification_id in removed:
            if notification_id in previous:
                self.replacements.note_removed(previous[notification_id])
        by_id = {n["id"]: n for n in visible}
        replaced = {}
        for notification_id in sorted(added, key=lambda i: by_id[i]["time"]):
            item = by_id[notification_id]
            old = self.replacements.take_replaced(item)
            if old is None:
                continue
            replaced[notification_id] = old["id"]
            item["time"] = min(item["time"], old["time"])
            for key in [k for k, v in self._aliases.items() if v == old["id"]]:
                self._aliases[key] = notification_id  # Las cadenas A→B→C apuntan a la última
            self._aliases[old["id"]] = notification_id
        visible.sort(key=lambda n: -n["time"])
        return replaced

    async def notification_action(self, notification_id: int, action: str) -> bool:
        """Descartar una notificación o abrir la app que la envió."""
        if action not in NOTIFICATION_ACTIONS:
            raise ValueError(
                f"Acción no válida: {action!r}. Usa: {', '.join(NOTIFICATION_ACTIONS)}"
            )
        notification_id = self._aliases.get(int(notification_id), int(notification_id))
        item = (self._inbox or {}).get(notification_id)
        if item is None or self.notifications_source is None:
            return False  # Solo sobre notificaciones que la isla puede ver
        if action == "open":
            return await self.notifications_source.open(item.get("aumid", ""))
        done = await self.notifications_source.dismiss(item["id"])
        if done:
            self.replacements.note_dismissed(item)
        with contextlib.suppress(Exception):
            await asyncio.sleep(0.2)
            await self.refresh_notifications()
        return done
