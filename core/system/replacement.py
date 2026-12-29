"""Reemplazos de notificaciones: una app (WhatsApp) cambia su toast por otro con otra ID.

Windows le da un `id` nuevo a cada toast. Cuando WhatsApp reemplaza el suyo con el mismo texto,
el Core veía «una quitada + una nueva» y la isla volvía a sonar. Aquí se reconoce por la
**huella del contenido** (app + título + cuerpo normalizados, en memoria y solo como hash;
nunca se escribe en disco ni en el log) dentro de una ventana de tiempo:

    mensajería (WhatsApp, Telegram, Teams...)  600 s   (90 s si el cuerpo es muy corto)
    el resto                                     15 s

Fuera de la ventana solo es reemplazo si su hora de creación no es posterior a la de la quitada
(la app repone, tras una ausencia, un aviso que ya sonó): un mensaje nuevo, aunque repita el
texto, se crea después y siempre suena.

Un descarte del usuario suprime la misma huella (mensajería 30 min, 5 min si es corto; resto 15 s).
"""

import hashlib
import re
import time

from core.system.notifications import _package, app_matches

DEFAULTS = {
    "replace_window_s": 600,  # Mensajería
    "replace_window_other_s": 15,
    "short_body_window_s": 90,  # Mensajería con cuerpo muy corto («Hola»): más estricto
    "short_body_chars": 16,
    "dismiss_window_s": 1800,
    "dismiss_short_window_s": 300,
    "messaging_apps": ["WhatsApp", "Telegram", "Teams", "Discord", "Messenger", "Signal", "Slack"],
}
MAX_TRACKED = 200
URL = re.compile(r"(?:https?://|file:///|www\.)\S+", re.IGNORECASE)
INVISIBLE = re.compile("[\u200e\u200f\u202a-\u202e\u2066-\u2069]")


def normalize(text: str | None) -> str:
    text = URL.sub(" ", INVISIBLE.sub("", text or ""))
    return re.sub(r"\s+", " ", text).strip().lower()


class ReplacementTracker:
    def __init__(self, cfg: dict | None = None, clock=time.monotonic):
        self.cfg = {**DEFAULTS, **{k: v for k, v in (cfg or {}).items() if k in DEFAULTS}}
        self.clock = clock
        self._removed: dict[str, dict] = {}
        self._dismissed: dict[str, float] = {}

    @staticmethod
    def fingerprint(item: dict) -> str:
        """Hash estable del contenido ('' si no hay texto: sin huella no hay reemplazo)."""
        title, body = normalize(item.get("title")), normalize(item.get("body"))
        if not title and not body:
            return ""
        app = _package(item.get("aumid", "")) or normalize(item.get("app"))
        return hashlib.sha256(f"{app}\x1f{title}\x1f{body}".encode()).hexdigest()[:20]

    def _messaging(self, item: dict) -> bool:
        return app_matches(self.cfg["messaging_apps"], item.get("app", ""), item.get("aumid", ""))

    def _short(self, item: dict) -> bool:
        return len(normalize(item.get("body"))) <= int(self.cfg["short_body_chars"])

    def replace_window(self, item: dict) -> float:
        if not self._messaging(item):
            return float(self.cfg["replace_window_other_s"])
        window = float(self.cfg["replace_window_s"])
        return min(window, float(self.cfg["short_body_window_s"])) if self._short(item) else window

    def dismiss_window(self, item: dict) -> float:
        if not self._messaging(item):
            return float(self.cfg["replace_window_other_s"])
        key = "dismiss_short_window_s" if self._short(item) else "dismiss_window_s"
        return float(self.cfg[key])

    def note_removed(self, item: dict):
        """Una notificación desapareció de Windows: puede volver a aparecer con otra ID."""
        fp = self.fingerprint(item)
        if fp:
            self._removed[fp] = {"id": item["id"], "time": item["time"], "at": self.clock()}
            self._prune(self._removed, lambda v: v["at"])

    def take_replaced(self, item: dict) -> dict | None:
        """Si `item` es el reemplazo de una quitada, la devuelve (y la consume)."""
        fp = self.fingerprint(item)
        old = self._removed.get(fp) if fp else None
        if old is None:
            return None
        expired = self.clock() - old["at"] > self.replace_window(item)
        if expired and item["time"] > old["time"]:  # Creada después: es un mensaje nuevo
            return None
        del self._removed[fp]
        return old

    def note_dismissed(self, item: dict):
        fp = self.fingerprint(item)
        if fp:
            self._dismissed[fp] = self.clock()
            self._prune(self._dismissed, lambda v: v)

    def suppressed(self, item: dict) -> bool:
        fp = self.fingerprint(item)
        at = self._dismissed.get(fp) if fp else None
        return at is not None and self.clock() - at <= self.dismiss_window(item)

    def _prune(self, table: dict, stamp):
        if len(table) > MAX_TRACKED:  # Las más antiguas fuera
            for key in sorted(table, key=lambda k: stamp(table[k]))[: len(table) - MAX_TRACKED]:
                del table[key]
