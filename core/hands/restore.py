"""Puntos de restauración de las manos: un repositorio git "sombra" por carpeta autorizada.

El repositorio vive en `data/hands/<carpeta>.git`, **no** dentro de la carpeta del usuario,
y solo guarda los archivos que una operación va a tocar. El diario (SQLite) recuerda qué
hizo cada operación para poder deshacerla.
"""

import json
import shutil
import sqlite3
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from core.hands.policy import (
    PROTECTED_MESSAGE,
    Folder,
    Guard,
    HandsError,
    inside,
    is_denied,
)
from core.logger import setup_logger

logger = setup_logger("Restore")

DEFAULT_KEEP = 200  # Operaciones que se conservan por carpeta (hands.restore_keep)
GC_EVERY_PRUNED = 50  # Se recompacta el git sombra al podar al menos tantas operaciones...
GC_EVERY_SECONDS = 24 * 3600  # ...o, si se podó algo, como mucho una vez al día
OPS_REF = "refs/meka/ops"  # Cada punto de restauración cuelga de su propia referencia

SCHEMA = """
CREATE TABLE IF NOT EXISTS hands_ops (
    id         TEXT PRIMARY KEY,
    folder     TEXT NOT NULL,
    op         TEXT NOT NULL,      -- write | move | delete | mkdir
    paths      TEXT NOT NULL,      -- JSON: rutas relativas afectadas
    existed    TEXT NOT NULL,      -- JSON: qué rutas existían antes
    snapshot   TEXT,               -- Commit del punto de restauración
    created_at REAL NOT NULL,
    undone_at  REAL
);
"""


@dataclass
class Operation:
    id: str
    folder: str
    op: str
    paths: list[str]
    existed: dict[str, bool] = field(default_factory=dict)
    snapshot: str | None = None
    created_at: float = 0.0
    undone_at: float | None = None

    def public(self) -> dict:
        return {
            "id": self.id,
            "op": self.op,
            "paths": self.paths,
            "created_at": self.created_at,
            "undone": self.undone_at is not None,
        }


class RestorePoints:
    def __init__(self, data_dir: Path, db_path: Path, *, keep: int = DEFAULT_KEEP):
        self.data_dir = Path(data_dir)
        self.keep = max(1, int(keep))
        self.git = shutil.which("git")
        self._git_lock = threading.Lock()  # Un snapshot nunca coincide con un `git gc`
        self._pruned: dict[str, int] = {}  # Operaciones podadas desde el último gc, por carpeta
        self._db = sqlite3.connect(str(db_path), check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock, self._db:
            self._db.executescript(SCHEMA)

    def close(self):
        self._db.close()

    # ------------------------------------------------------------------ git

    def _run(self, folder: Folder, *args: str, _ok: bool = False) -> str:
        if self.git is None:
            raise HandsError(
                "Hace falta git para los puntos de restauración y no está instalado", 503
            )
        gitdir = self.data_dir / f"{folder.name}.git"
        base = [self.git, "-c", "core.autocrlf=false", "-c", "core.quotepath=off",
                "-c", "user.name=MEKA", "-c", "user.email=meka@localhost"]  # fmt: skip
        location = [f"--git-dir={gitdir}", f"--work-tree={folder.root}"]
        if not gitdir.exists():
            # El repositorio vive en gitdir y trabaja sobre la carpeta (nada de .git dentro)
            gitdir.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run([*base, *location, "init", "-q"], check=True, capture_output=True)
        result = subprocess.run(
            [*base, *location, *args],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )  # fmt: skip
        if result.returncode != 0:
            if _ok:  # Preguntas de sí/no (p. ej. ¿existe HEAD?): un fallo es "no"
                return ""
            raise HandsError(f"git falló: {result.stderr.strip()[:200]}", 500)
        return result.stdout.strip()

    def snapshot(self, folder: Folder, op: str, paths: list[str]) -> Operation:
        """Guarda el estado actual de `paths` antes de cambiarlos."""
        existed = {p: (folder.root / p).exists() for p in paths}
        files = [p for p in paths if (folder.root / p).is_file()]
        operation = Operation(uuid.uuid4().hex[:12], folder.name, op, paths, existed)
        with self._git_lock:
            if files:
                self._run(
                    folder, "add", "--force", "--", *files
                )  # --force: ignora .gitignore ajenos
            # Commit sin padre y con su propia referencia: al podar la operación se borra la
            # referencia y `git gc` libera sus objetos (una cadena de commits no se liberaría)
            tree = self._run(folder, "write-tree")
            operation.snapshot = self._run(
                folder, "commit-tree", tree, "-m", f"antes de {op} ({operation.id})"
            )
            self._run(folder, "update-ref", f"{OPS_REF}/{operation.id}", operation.snapshot)
        operation.created_at = time.time()
        with self._lock, self._db:
            self._db.execute(
                "INSERT INTO hands_ops VALUES (?, ?, ?, ?, ?, ?, ?, NULL)",
                (operation.id, folder.name, op, json.dumps(paths), json.dumps(existed),
                 operation.snapshot, operation.created_at),
            )  # fmt: skip
        try:
            self._prune(folder)
        except Exception as e:  # Podar nunca debe impedir un cambio ya respaldado
            logger.warning(f"No se pudo podar el historial de '{folder.name}': {e}")
        return operation

    # ------------------------------------------------------------------ poda

    def _prune(self, folder: Folder):
        """Conserva las últimas `keep` operaciones de la carpeta; las demás ya no se deshacen."""
        with self._lock:
            old = self._db.execute(
                "SELECT id FROM hands_ops WHERE folder = ? ORDER BY created_at DESC, rowid DESC "
                "LIMIT -1 OFFSET ?",
                (folder.name, self.keep),
            ).fetchall()
        if not old:
            return
        ids = [row[0] for row in old]
        with self._git_lock:
            self._adopt_legacy_history(folder)
            for op_id in ids:
                self._run(folder, "update-ref", "-d", f"{OPS_REF}/{op_id}")
        with self._lock, self._db:
            self._db.executemany("DELETE FROM hands_ops WHERE id = ?", [(i,) for i in ids])
        self._pruned[folder.name] = self._pruned.get(folder.name, 0) + len(ids)
        logger.info(f"Podadas {len(ids)} operación(es) antiguas de '{folder.name}'")
        self._maybe_gc(folder)

    def _adopt_legacy_history(self, folder: Folder):
        """Repositorios de versiones anteriores: los commits colgaban en cadena de HEAD y
        nada se podía liberar. Cada operación vigente pasa a tener su referencia y se suelta HEAD."""
        if not self._run(folder, "rev-parse", "--verify", "-q", "HEAD^{commit}", _ok=True):
            return
        with self._lock:
            rows = self._db.execute(
                "SELECT id, snapshot FROM hands_ops WHERE folder = ? AND snapshot IS NOT NULL",
                (folder.name,),
            ).fetchall()
        for op_id, snapshot in rows:
            self._run(folder, "update-ref", f"{OPS_REF}/{op_id}", snapshot)
        self._run(folder, "update-ref", "-d", "HEAD")

    def _maybe_gc(self, folder: Folder):
        """`git gc --prune=now` en un hilo aparte: al podar ≥ 50 o, tras podar, una vez al día."""
        stamp = self.data_dir / f"{folder.name}.git" / "meka-gc"
        recent = stamp.exists() and time.time() - stamp.stat().st_mtime < GC_EVERY_SECONDS
        if self._pruned.get(folder.name, 0) < GC_EVERY_PRUNED and recent:
            return
        self._pruned[folder.name] = 0
        stamp.touch()
        threading.Thread(target=self._gc, args=(folder,), daemon=True, name="hands-gc").start()

    def _gc(self, folder: Folder):
        try:
            with self._git_lock:
                self._run(folder, "gc", "--prune=now", "--quiet")
        except Exception as e:
            logger.warning(f"git gc de '{folder.name}' falló: {e}")

    def check_protected(self, folder: Folder, operation: Operation, denied=()):
        """Una operación anotada antes de proteger algo no permite tocarlo al deshacer."""
        guard = Guard(folder, denied)
        for path in operation.paths:
            target = (folder.root / path).resolve()
            if is_denied(PurePosixPath(path), denied) or (
                inside(folder, target) and guard.protects(target)
            ):
                raise HandsError(PROTECTED_MESSAGE, 403)

    def restore(self, folder: Folder, operation: Operation):
        """Deja las rutas como estaban antes de la operación."""
        with self._lock:
            known = self._db.execute(
                "SELECT 1 FROM hands_ops WHERE id = ?", (operation.id,)
            ).fetchone()
        if known is None:
            raise HandsError(
                "Esta operación ya no se puede deshacer: es tan antigua que se podó del historial "
                f"(solo se conservan las últimas {self.keep} por carpeta)",
                410,
            )
        # Revalidar TODO antes de tocar nada: si una subcarpeta pasó a ser una junction o un
        # enlace que sale de la carpeta autorizada, se aborta sin deshacer ni una ruta
        for path in operation.paths:
            self._ensure_inside(folder, path)
        self.check_protected(folder, operation)
        for path in operation.paths:
            self._ensure_inside(folder, path)  # Otra vez, justo antes de tocar cada ruta
            target = folder.root / path
            if operation.existed.get(path):
                if target.is_dir() or not self._in_snapshot(folder, operation, path):
                    continue  # Carpetas: existían y siguen ahí
                self._run(folder, "checkout", operation.snapshot, "--", path)
            elif target.is_file():
                target.unlink()  # La creó la operación
            elif target.is_dir() and not any(target.iterdir()):
                target.rmdir()
        with self._lock, self._db:
            self._db.execute(
                "UPDATE hands_ops SET undone_at = ? WHERE id = ?", (time.time(), operation.id)
            )

    @staticmethod
    def _ensure_inside(folder: Folder, path: str):
        parts = path.replace("\\", "/").split("/")
        if path.startswith("/") or ".." in parts or ":" in path:
            raise HandsError("Deshacer cancelado: una ruta sale de la carpeta autorizada", 409)
        # La ruta y cada uno de sus padres deben resolverse dentro de la carpeta
        current = folder.root
        for part in parts:
            current = current / part
            if not inside(folder, current):
                raise HandsError(
                    "Deshacer cancelado: una ruta sale de la carpeta autorizada "
                    "(enlace o junction). No se ha tocado nada",
                    409,
                )

    def _in_snapshot(self, folder: Folder, operation: Operation, path: str) -> bool:
        listed = self._run(folder, "ls-tree", "--name-only", operation.snapshot, "--", path)
        return bool(listed)

    # ------------------------------------------------------------------ diario

    def history(self, folder: str, limit: int = 20) -> list[Operation]:
        with self._lock:
            rows = self._db.execute(
                "SELECT * FROM hands_ops WHERE folder = ? ORDER BY created_at DESC LIMIT ?",
                (folder, limit),
            ).fetchall()
        return [
            Operation(r[0], r[1], r[2], json.loads(r[3]), json.loads(r[4]), r[5], r[6], r[7])
            for r in rows
        ]

    def last_undoable(self, folder: str) -> Operation | None:
        """Se deshace como una pila: la operación más reciente que siga en pie."""
        for operation in self.history(folder, 100):
            if operation.undone_at is None:
                return operation
        return None
