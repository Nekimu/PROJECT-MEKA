"""El paquete de la copia: un zip con manifiesto (formato, fecha, contrato y sha256 de cada
archivo). Al leerlo no se confía en nada: rutas, enlaces, tamaños y hashes.
"""

import hashlib
import io
import json
import sqlite3
import stat
import tempfile
import zipfile
import zlib
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from core.backup.crypto import BackupError
from core.backup.sources import DB_NAME, quick_check
from core.contract import CONTRACT_VERSION
from core.hands import names

FORMAT = 1
MANIFEST = "manifest.json"
MAX_TOTAL = 2 * 1024**3  # Descomprimido: freno a las bombas de compresión
MAX_FILES = 10_000


def manifest_for(files: dict[str, bytes], now: float | None = None) -> dict:
    created = datetime.fromtimestamp(now, UTC) if now is not None else datetime.now(UTC)
    return {
        "format": FORMAT,
        "created": created.isoformat(timespec="seconds"),
        "contract": CONTRACT_VERSION,
        "files": {
            name: {"sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}
            for name, data in files.items()
        },
    }


def build(files: dict[str, bytes], now: float) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(MANIFEST, json.dumps(manifest_for(files, now), indent=1))
        for name, data in files.items():
            z.writestr(name, data)
    return buffer.getvalue()


def _check_entries(infos: list[zipfile.ZipInfo]):
    if len(infos) > MAX_FILES or sum(i.file_size for i in infos) > MAX_TOTAL:
        raise BackupError("La copia es demasiado grande al descomprimir")
    seen = set()
    for info in infos:
        name = info.filename
        parts = name.split("/")
        unsafe = (
            "\\" in name
            or any(part in ("", ".", "..") for part in parts)
            or names.problem(parts) is not None
            or stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG)
        )
        if unsafe or name.casefold() in seen:
            raise BackupError("La copia contiene una ruta no permitida")
        seen.add(name.casefold())


def read(blob: bytes) -> tuple[dict, dict[str, bytes]]:
    """(manifiesto, archivos) solo si todo cuadra; si no, BackupError."""
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            infos = z.infolist()
            _check_entries(infos)
            contents = {}
            for info in infos:
                with z.open(info) as f:
                    contents[info.filename] = f.read(info.file_size + 1)
        manifest = json.loads(contents.pop(MANIFEST))
        listed = manifest["files"]
        if manifest["format"] != FORMAT or set(listed) != set(contents):
            raise BackupError("El contenido no coincide con el manifiesto")
        for name, data in contents.items():
            expected = listed[name]
            if (
                len(data) != expected["size"]
                or hashlib.sha256(data).hexdigest() != expected["sha256"]
            ):
                raise BackupError("Un archivo de la copia no coincide con su huella")
    except BackupError:
        raise
    except (zipfile.BadZipFile, zlib.error, OSError, ValueError, KeyError, TypeError,
            NotImplementedError, RuntimeError) as e:  # fmt: skip
        raise BackupError(f"La copia está dañada ({type(e).__name__})") from None
    return manifest, contents


def check_database(files: dict[str, bytes], workdir: Path):
    """`quick_check` de la base de la copia, en una carpeta temporal local."""
    if DB_NAME not in files:
        return
    workdir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=workdir, prefix=".tmp-") as temp:
        path = Path(temp) / "meka.db"
        path.write_bytes(files[DB_NAME])
        try:
            with closing(sqlite3.connect(path)) as db:
                quick_check(db)
        except sqlite3.Error as e:
            raise BackupError(
                f"La base de la copia no pasa la revisión ({type(e).__name__})"
            ) from None


def extract(files: dict[str, bytes], target: Path):
    """En una carpeta nueva o vacía (lo comprueba quien llama): nunca sobrescribe."""
    for name, data in files.items():
        path = target.joinpath(*name.split("/"))
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as f:
            f.write(data)
