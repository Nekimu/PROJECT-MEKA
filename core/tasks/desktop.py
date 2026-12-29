"""Contexto mínimo del escritorio que envía la isla (`client.context`, T-126).

Solo dos datos: `mode` (qué tipo de actividad hay) y `locked` (pantalla bloqueada). Privacidad:
cualquier otro campo se descarta sin guardarlo ni registrarlo, y el contexto vive solo en
memoria (ni base de datos, ni registros, ni copias, ni prompts). `DesktopMixin` es parte de
`Proactive` (core/tasks/proactive.py).
"""

import time

from core.contract import CONTEXT_MODES
from core.logger import setup_logger

logger = setup_logger("Proactive")

BUSY_MODES = frozenset({"gaming", "meeting", "media_fullscreen"})  # Sin resúmenes

_VALID = {
    "mode": lambda v: isinstance(v, str) and v in CONTEXT_MODES,
    "locked": lambda v: isinstance(v, bool),
}


class DesktopContext:
    """Lo que dice cada conexión de la isla. De cada campo vale lo último recibido entre las
    conexiones que siguen abiertas: al cerrarse una se olvida lo suyo, y una reconexión que se
    solapa con la anterior no pierde lo que ya contó."""

    def __init__(self):
        # campo → {conexión: valor}, ordenado de la más antigua a la más reciente
        self._fields: dict[str, dict] = {name: {} for name in _VALID}

    def update(self, source, data: dict) -> bool:
        """Cambia solo los campos que trae. False si alguno no era válido (se ignora)."""
        valid = True
        for name, check in _VALID.items():
            value = data.get(name)
            if value is None:
                continue
            if not check(value):
                valid = False
                continue
            self._fields[name].pop(source, None)
            self._fields[name][source] = value
        return valid

    def drop(self, source):
        for values in self._fields.values():
            values.pop(source, None)

    def _get(self, name: str):
        values = list(self._fields[name].values())  # Copia: GET /v1/proactive va en otro hilo
        return values[-1] if values else None

    @property
    def mode(self) -> str | None:
        return self._get("mode")

    @property
    def locked(self) -> bool:
        return self._get("locked") is True

    def public(self) -> dict:
        """Para `GET /v1/proactive` (solo token completo): los campos que se conocen."""
        found = {"context_mode": self._get("mode"), "locked": self._get("locked")}
        return {key: value for key, value in found.items() if value is not None}


class DesktopMixin:
    def set_context(self, source, data: dict, now: float | None = None):
        if not self.context.update(source, data):
            logger.warning("client.context con un valor no válido; se ignora")  # Sin el valor
        if self.context.locked:  # Sin esperar a la próxima revisión: ya no estás
            self.mark_leaving(now or time.time())

    def busy_mode(self) -> bool:
        """Con la pantalla bloqueada no estás: un juego abierto no retiene lo del móvil."""
        return self.context.mode in BUSY_MODES and not self.context.locked

    def remote(self) -> bool:
        """¿Avisar también al móvil? Con `away`, solo si no estás frente al equipo."""
        if self.remote_mode != "away":
            return self.remote_mode == "always"
        if not self.at_desk() or self.context.locked:
            return True  # La isla no está conectada o la pantalla está bloqueada
        idle = self.idle()
        return idle is not None and idle >= self.away_seconds
