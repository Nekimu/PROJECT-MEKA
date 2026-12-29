"""El evento `backup.status` (T-125): cuándo avisar a la isla y con qué palabras.

Un problema se avisa cuando cambia y, si sigue, como mucho una vez al día por objetivo; `ok`
solo al recuperarse. Cuenta como avisado solo si llegó a una isla: si no había ninguna (la
copia corre al arrancar) o estabas concentrado, queda pendiente y se entrega al conectarse.
Lo avisado se anota en `data/backups/avisos.json` para no repetirlo al reiniciar.
"""

import json

from core.backup.manager import DAY, Backups
from core.backup.status import BackupStatus
from core.events import EventBus
from core.logger import setup_logger

logger = setup_logger("Backup")

EVENT = "backup.status"
WHERE = {"local": "en este equipo", "cloud": "en Drive"}


def problem(target: str, data: dict, error: str | None) -> str:
    """El estado de un objetivo, de lo más urgente a lo menos."""
    if target == "cloud" and not data["key_ready"]:
        return "key_missing"
    if target == "cloud" and not data["available"]:
        return "cloud_unavailable"
    if error:
        return "failed"
    return "stale" if data["stale"] else "ok"


def message(target: str, state: str, days: int | None, error: str | None) -> str:
    if state == "key_missing":
        return (
            "Tus copias solo están en este equipo: falta la frase de la copia cifrada en Drive. "
            "Créala con: python scripts/copia.py clave"
        )
    if state == "cloud_unavailable":
        return (
            "No llego a la carpeta de Google Drive para las copias. Comprueba que Drive esté "
            "abierto y con sesión; lo volveré a intentar."
        )
    if state == "failed":
        advice = "el espacio en disco" if target == "local" else "Google Drive y su espacio"
        return f"Falló la copia de seguridad {WHERE[target]} ({error}). Revisa {advice}."
    if state == "stale":
        return f"Llevas {days} días sin una copia de seguridad válida {WHERE[target]}."
    return f"Las copias {WHERE[target]} vuelven a ir bien."


class BackupNotices:
    def __init__(self, backups: Backups, bus: EventBus, focus):
        self.backups = backups
        self.bus = bus
        self.focus = focus
        self.status = BackupStatus(backups)
        self.current: dict[str, dict] = {}  # objetivo → datos del evento por entregar o vigente
        self._path = backups.local_dir / "avisos.json"
        self._sent = self._load()  # objetivo → {state, at}

    def _load(self) -> dict:
        try:
            found = json.loads(self._path.read_text(encoding="utf-8"))
            return {k: v for k, v in found.items() if {"state", "at"} <= set(v)}
        except (OSError, ValueError, AttributeError, TypeError):
            return {}  # Sin anotación solo se avisa una vez de más

    def _mark(self, data: dict):
        self._sent[data["target"]] = {"state": data["state"], "at": self.backups.clock()}
        try:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            self._path.write_text(json.dumps(self._sent), encoding="utf-8")
        except OSError as e:
            logger.warning(f"No se pudo anotar el aviso de las copias ({type(e).__name__})")

    def _due(self, data: dict) -> bool:
        last = self._sent.get(data["target"])
        if last is None or last["state"] != data["state"]:
            return True
        return data["state"] != "ok" and self.backups.clock() - last["at"] >= DAY

    def update(self, snapshot: dict):
        """Con el estado recién leído, decide qué hay que avisar y lo publica si se puede."""
        targets = ["local"] + (["cloud"] if snapshot["cloud"]["configured"] else [])
        for target in targets:
            error = self.backups.errors.get(target)
            state = problem(target, snapshot[target], error)
            last = self._sent.get(target)
            if state == "ok" and (last is None or last["state"] == "ok"):
                self.current.pop(target, None)  # Nunca se avisó de nada: no hay que decir «ok»
                continue
            data = {"state": state, "target": target}
            days = self.status.days_since(target)
            if days is not None and state != "ok":
                data["days_since"] = days
            data["message"] = message(target, state, days, error)
            self.current[target] = data
        # Hay isla (suscriptor local) y no estás concentrado
        if self.bus.hears(phone=False) and not self.focus.active:
            for data in self.current.values():
                if self._due(data) and self.bus.publish(EVENT, **data):
                    self._mark(data)

    def pending(self) -> list[dict]:
        """Lo que hay que entregar a una isla que se acaba de conectar; queda como avisado."""
        if self.focus.active:
            return []
        due = [data for data in self.current.values() if self._due(data)]
        for data in due:
            self._mark(data)
        return due
