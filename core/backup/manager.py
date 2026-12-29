"""Crear, listar, verificar y restaurar copias. Sin asyncio: la tarea de fondo lo llama en un hilo."""

import json
import os
import shutil
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from core.backup import keystore, package, store
from core.backup.crypto import (
    DEFAULT_PARAMS,
    MAGIC,
    BackupError,
    KdfParams,
    derive,
    open_sealed,
    seal,
)
from core.backup.sources import collect
from core.config import BASE_DIR
from core.logger import setup_logger

logger = setup_logger("Backup")

CLOUD_FOLDER = "Copias MEKA"
STALE_DAYS = 7
DAY = 86400


@dataclass
class Result:
    local: Path | None = None
    cloud: Path | None = None
    cloud_failed: bool = False


class Backups:
    def __init__(
        self,
        config: dict,
        *,
        root: Path = BASE_DIR,
        params: KdfParams = DEFAULT_PARAMS,
        clock: Callable[[], float] = time.time,
    ):
        section = config.get("backup")
        # Sin la sección (configuraciones mínimas, tests) no se copia nada por su cuenta
        self.enabled = isinstance(section, dict) and section.get("enabled", True) is not False
        section = section if isinstance(section, dict) else {}
        self.every = float(section.get("every_hours", 24)) * 3600
        self.keep_daily = int(section.get("keep_daily", 7))
        self.keep_weekly = int(section.get("keep_weekly", 4))
        self.root = Path(root)
        cloud = str(section.get("cloud_dir") or "").strip()
        self.cloud_dir = self.root / Path(cloud).expanduser() if cloud else None
        self.cloud_folder = self.cloud_dir / CLOUD_FOLDER if cloud else None
        paths = config.get("paths") or {}
        self.database = self.root / Path(paths.get("memory_db") or "data/meka.db").expanduser()
        self.local_dir = self.root / "data" / "backups"
        self.key_path = self.root / "data" / "backup_key"
        self.state_path = self.local_dir / "estado.json"
        self.params = params
        self.clock = clock
        self._said: set[str] = set()
        self._warned_stale: dict[str, float] = {}
        self.errors: dict[str, str] = {}  # Último fallo por objetivo (solo el tipo)

    # ---- estado
    def _load_state(self) -> dict:
        try:
            state = json.loads(self.state_path.read_text(encoding="utf-8"))
            return state if isinstance(state, dict) else {}
        except (OSError, ValueError):
            return {}  # Sin estado solo se hace una copia de más

    def _save_state(self, state: dict):
        temp = self.state_path.with_suffix(".json.tmp")
        temp.write_text(json.dumps(state), encoding="utf-8")
        os.replace(temp, self.state_path)

    def _signature(self) -> list:
        found = []
        for path in (self.database, self.database.with_name(f"{self.database.name}-wal")):
            try:
                info = path.stat()
            except FileNotFoundError:
                continue
            if info.st_size:
                found.append([info.st_mtime_ns, info.st_size])
        return found

    def _due(self, entry: dict, files: list[Path], suffix: str, signature: list) -> bool:
        now = self.clock()
        if not files:
            return True
        if entry.get("signature") == signature:
            entry["seen"] = now  # Nada cambió: la última copia sigue al día
            return False
        last = entry.get("ts") or store.stamp(files[-1].name, suffix).timestamp()
        if now - last >= self.every:
            return True
        entry["seen"] = now
        return False

    def _once(self, topic: str, message: str):
        if topic not in self._said:
            self._said.add(topic)
            logger.warning(message)

    def _cloud_key(self) -> keystore.Key | None:
        if self.cloud_dir is None:
            return None
        key = keystore.load(self.key_path)
        if key is None:
            self._once(
                "clave",
                "Copia en la nube pendiente: falta la frase (python scripts/copia.py clave). "
                "Mientras tanto solo hay copia local",
            )
            return None
        if not self.cloud_dir.is_dir():  # Sin crearla: Drive puede no estar montado
            self._once("nube", "La carpeta de la nube no está disponible; se reintentará")
            return None
        self._said.discard("nube")
        return key

    # ---- crear
    def create(self, force: bool = False) -> Result:
        """Copia lo que toque (todo con `force`). Un fallo de la nube no impide la local."""
        result = Result()
        if not self.database.is_file():
            return result
        self.local_dir.mkdir(parents=True, exist_ok=True)
        state = self._load_state()
        state.setdefault("since", self.clock())
        signature = self._signature()
        local = state.setdefault("local", {})
        local_due = self._due(
            local, store.own_files(self.local_dir, store.LOCAL), store.LOCAL, signature
        )
        key = self._cloud_key()
        cloud = state.setdefault("cloud", {})
        cloud_due = False
        if key is not None:
            # Otra carpeta u otra frase: copia nueva sin esperar (se anota al conseguirla)
            target = [str(self.cloud_folder), key.salt.hex()]
            try:
                cloud_due = cloud.get("target") != target or self._due(
                    cloud,
                    store.own_files(self.cloud_folder, store.CLOUD),
                    store.CLOUD,
                    signature,
                )
            except OSError as e:
                result.cloud_failed, key = True, None
                self.errors["cloud"] = type(e).__name__
                logger.warning(f"No se pudo leer la nube ({type(e).__name__}); se reintentará")
        if not local_due:
            self.errors.pop("local", None)  # La última copia sigue al día
        if key is not None and not cloud_due:
            self.errors.pop("cloud", None)
        if not (force or local_due or cloud_due):
            self._save_state(state)
            return result
        blob = self._package()
        now = self.clock()
        done = {"ts": now, "seen": now, "signature": signature}
        if force or local_due:
            try:
                result.local = store.write(self.local_dir, now, store.LOCAL, blob)
            except OSError as e:
                self.errors["local"] = type(e).__name__
                logger.warning(f"No se pudo guardar la copia local ({type(e).__name__})")
            else:
                self.errors.pop("local", None)
                local.update(done)
                store.rotate(self.local_dir, store.LOCAL, self.keep_daily, self.keep_weekly)
        if key is not None and (force or cloud_due):
            try:
                self.cloud_folder.mkdir(exist_ok=True)
                sealed = seal(blob, key.key, key.salt, key.params)
                result.cloud = store.write(self.cloud_folder, now, store.CLOUD, sealed)
                store.rotate(self.cloud_folder, store.CLOUD, self.keep_daily, self.keep_weekly)
            except OSError as e:
                result.cloud_failed, self.errors["cloud"] = True, type(e).__name__
                logger.warning(f"No se pudo copiar a la nube ({type(e).__name__}); se reintentará")
            else:
                self.errors.pop("cloud", None)
                cloud.update(done, target=target)
        self._save_state(state)
        if result.local or result.cloud:
            where = " y ".join(
                label for label, path in (("local", result.local), ("nube", result.cloud)) if path
            )
            logger.info(f"Copia de seguridad hecha ({where}, {len(blob) / 1e6:.1f} MB)")
        return result

    def _package(self) -> bytes:
        for leftover in self.local_dir.glob(".tmp-*"):
            if time.time() - leftover.stat().st_mtime > 3600:
                shutil.rmtree(leftover, ignore_errors=True)  # Restos de un apagado a medias
        with tempfile.TemporaryDirectory(dir=self.local_dir, prefix=".tmp-") as temp:
            blob = package.build(collect(self.root, self.database, Path(temp)), self.clock())
        package.check_database(package.read(blob)[1], self.local_dir)
        return blob

    def warn_stale(self):
        """Una línea al día si llevan más de 7 días sin una copia válida."""
        if not self.database.is_file():
            return
        state, now = self._load_state(), self.clock()
        targets = [("local", "local")] + ([("cloud", "en la nube")] if self.cloud_dir else [])
        for target, label in targets:
            last = (state.get(target) or {}).get("seen") or state.get("since")
            if last is None or now - last <= STALE_DAYS * DAY:
                continue
            if now - self._warned_stale.get(target, 0) >= DAY:
                self._warned_stale[target] = now
                logger.warning(
                    f"Más de {STALE_DAYS} días sin una copia de seguridad válida {label}"
                )

    # ---- leer
    def listing(self) -> list[tuple[str, Path]]:
        found = [("local", path) for path in store.own_files(self.local_dir, store.LOCAL)]
        if self.cloud_folder:
            found += [("nube", path) for path in store.own_files(self.cloud_folder, store.CLOUD)]
        return found

    def open(
        self, path: Path, ask: Callable[[], str], *, use_key: bool = True
    ) -> tuple[dict, dict[str, bytes]]:
        """Descifra si hace falta y comprueba hashes y `quick_check`. `ask` da la frase; con
        `use_key=False` se ignora la clave guardada y la copia tiene que estar cifrada."""
        try:
            if path.stat().st_size > package.MAX_TOTAL:
                raise BackupError("El archivo es demasiado grande")
            blob = path.read_bytes()
        except OSError as e:
            raise BackupError(f"No se pudo leer el archivo ({type(e).__name__})") from None

        def key_for(salt: bytes, params: KdfParams) -> bytes:
            stored = keystore.load(self.key_path) if use_key else None
            if stored and (stored.salt, stored.params) == (salt, params):
                return stored.key
            return derive(ask(), salt, params)

        if blob.startswith(MAGIC):
            blob = open_sealed(blob, key_for)
        elif self._must_be_sealed(path):
            raise BackupError(
                "Ese archivo debería estar cifrado (es .mekabk o está en la carpeta de la nube) "
                "y no lo está: no se abre porque no se puede saber quién lo escribió"
            )
        elif not use_key:
            raise BackupError(
                "Ese archivo no está cifrado: la frase solo se comprueba con las copias de la nube"
            )
        manifest, files = package.read(blob)
        package.check_database(files, self.local_dir)
        return manifest, files

    def _must_be_sealed(self, path: Path) -> bool:
        """Lo de la nube y todo `.mekabk` tiene que venir cifrado y autenticado."""
        cloud = self.cloud_dir.resolve() if self.cloud_dir else None
        # Como se escribió y como resuelve: un enlace en cualquiera de los dos sentidos
        for candidate in (Path(os.path.abspath(path)), Path(path).resolve()):
            # Windows ignora puntos y espacios finales y admite `::$DATA`
            name = candidate.name.split(":")[0].rstrip(" .").lower()
            if name.endswith(store.CLOUD) or (cloud and candidate.is_relative_to(cloud)):
                return True
        return False

    def verify(self, path: Path, ask: Callable[[], str], *, use_key: bool = True) -> dict:
        return self.open(path, ask, use_key=use_key)[0]

    def restore(self, path: Path, target: Path, ask: Callable[[], str]) -> dict:
        """Extrae en una carpeta nueva o vacía; nunca sobre los datos en uso ni en la nube."""
        target = Path(target).resolve()
        if target.exists() and (not target.is_dir() or any(target.iterdir())):
            raise BackupError("La carpeta de destino debe ser nueva o estar vacía")
        if self.cloud_dir and target.is_relative_to(self.cloud_dir.resolve()):
            raise BackupError("No restaures en la carpeta de la nube: quedaría sin cifrar")
        manifest, files = self.open(path, ask)
        try:
            target.mkdir(parents=True, exist_ok=True)
            package.extract(files, target)
        except OSError as e:
            raise BackupError(f"No se pudo restaurar ({type(e).__name__})") from None
        return manifest
