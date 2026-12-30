"""Segunda capa de aislamiento de las manos (T-042): integridad baja de Windows.

Antes de escribir, MEKA ya valida la ruta, pide permiso y guarda un punto de restauración.
Esta capa hace que, además, **el sistema operativo** impida escribir fuera de las carpetas
autorizadas aunque el Core tuviera un fallo:

1. Cada carpeta `writable: true` recibe la etiqueta de integridad baja (`icacls
   /setintegritylevel (OI)(CI)L`). No hace falta ser administrador: es tu carpeta.
2. Cada cambio aprobado lo ejecuta un proceso aparte con integridad BAJA
   (core/hands/sandbox_worker.py). Windows no deja a un proceso bajo escribir en nada de
   integridad media: el resto de tus documentos, el escritorio, el proyecto, el registro...

Sin usuario nuevo, sin máquina virtual y sin RAM extra (un proceso corto por cambio).
Evaluado frente a un usuario restringido con NTFS (pide administrador y gestionar otra
cuenta) y Docker + WSL2 (2-4 GB de RAM): docs/MANOS_AISLAMIENTO.md.

Modos (`hands.sandbox` en config.yml): `low_integrity` (por defecto) u `off` (solo pruebas;
fuera de Windows no hay aislamiento y las carpetas `writable` se rechazan).
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import uuid
from pathlib import Path

from core.hands import lowproc
from core.hands.policy import Folder, HandsError, blocked_message, write_block
from core.logger import setup_logger

logger = setup_logger("Hands")

WORKER = Path(__file__).with_name("sandbox_worker.py")
TIMEOUT = 30.0


def local_low() -> Path:
    """%USERPROFILE%\\AppData\\LocalLow: la única carpeta del perfil que un proceso bajo escribe."""
    return Path(os.environ.get("USERPROFILE", Path.home())) / "AppData" / "LocalLow" / "MEKA"


class DirectWriter:
    """Sin aislamiento: solo para pruebas (`hands.sandbox: off`)."""

    mode = "off"
    available = True

    def prepare(self, folder: Folder):
        pass

    def apply(self, change, folder: Folder):
        from core.hands import writer

        writer.apply(change)


def system_tool(name: str) -> str:
    """Ruta absoluta en System32: Windows también busca un nombre suelto en la carpeta actual."""
    return os.path.join(os.environ.get("SYSTEMROOT", r"C:\Windows"), "System32", name)


class LowIntegritySandbox:
    mode = "low_integrity"

    def __init__(self, python: str | None = None):
        self.python = python or sys.executable
        self.available = lowproc.supported()
        self._prepared: set[Path] = set()

    def prepare(self, folder: Folder):
        """Etiqueta la carpeta (y lo que contiene) como de integridad baja. Una vez por carpeta."""
        root = folder.root.resolve()
        # Segunda defensa, justo antes de icacls: la carpeta pudo cambiar (enlace, junction)
        if folder.blocked or write_block(root, folder.protected):
            raise HandsError(blocked_message(folder), 403)
        if root in self._prepared:
            return
        # Sin /T: recorre las junctions y etiqueta archivos de fuera. Windows ya propaga la
        # etiqueta heredable a lo existente sin cruzarlas
        result = subprocess.run(
            [system_tool("icacls.exe"), str(root), "/setintegritylevel", "(OI)(CI)L", "/C", "/Q"],
            capture_output=True, text=True, timeout=120, creationflags=lowproc.NO_WINDOW,
        )  # fmt: skip
        if result.returncode != 0:
            raise HandsError(
                f"No se pudo preparar el aislamiento de {folder.name!r} (icacls {result.returncode})",
                503,
            )
        self._prepared.add(root)
        logger.info(f"Carpeta {folder.name!r} preparada para escribir con aislamiento")

    def apply(self, change, folder: Folder):
        self.prepare(folder)
        base = local_low()
        for sub in ("jobs", "tmp"):
            (base / sub).mkdir(parents=True, exist_ok=True)
        name = uuid.uuid4().hex
        job, result = base / "jobs" / f"{name}.json", base / "jobs" / f"{name}.out.json"
        job.write_text(json.dumps({
            "op": change.op, "root": str(folder.root.resolve()),
            "targets": [str(t) for t in change.targets], "content": change.content,
        }), encoding="utf-8")  # fmt: skip
        env = {**os.environ, "TEMP": str(base / "tmp"), "TMP": str(base / "tmp")}
        env.pop("PYTHONPATH", None)
        try:
            code = lowproc.run_low(
                [self.python, "-I", "-B", str(WORKER), str(job), str(result), str(folder.root.resolve())],
                env=env, cwd=str(base), timeout=TIMEOUT,
            )  # fmt: skip
            outcome = json.loads(result.read_text(encoding="utf-8")) if result.exists() else {}
        finally:
            for path in (job, result):
                path.unlink(missing_ok=True)
        if code != 0 or not outcome.get("ok"):
            denied = outcome.get("error") == "PermissionError"
            detail = outcome.get("message") or f"código {code}"
            raise HandsError(
                ("Windows bloqueó el cambio fuera de la carpeta autorizada: " if denied
                 else "El cambio falló dentro del aislamiento: ") + detail,
                403 if denied else 500,
            )  # fmt: skip


def build(config: dict):
    mode = str((config.get("hands") or {}).get("sandbox", "low_integrity")).lower()
    if mode == "off":
        logger.warning("Manos sin aislamiento (hands.sandbox: off): solo para pruebas")
        return DirectWriter()
    if mode != "low_integrity":
        logger.warning(f"hands.sandbox desconocido ({mode!r}): se usa low_integrity")
    return LowIntegritySandbox()
