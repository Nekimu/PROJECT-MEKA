"""Qué entra en la copia: la base (API de backup de SQLite), `config_local.yml` sin secretos y
`coordinacion/`. Nada más: ni `.env`, ni tokens, ni clientes, ni los puntos de las manos.
"""

import fnmatch
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path

import yaml

from core.hands import names
from core.logger import setup_logger

logger = setup_logger("Backup")

DB_NAME = "data/meka.db"
LOCAL_CONFIG = "config_local.yml"
BOARD = "coordinacion"
REMOVED = "<retirado>"
NEVER = (".env", ".env.*", "api_token*", "clients.json", "backup_key", "*.key", "*.pem", "*.tmp")
SKIP = (*NEVER, "*.lock")
_SECRET_KEY = re.compile(
    r"(?i)token|secret|passw|passphrase|key|credential|contraseña|clave|authorization|cookie"
    r"|x[-_]?auth|(?<![a-z])pin(?![a-z])"
)
_USERINFO = re.compile(r"(://)[^/\s?#]+@")  # Hasta la última `@`: la clave puede llevar otra
_QUERY_SECRET = re.compile(r"(?i)([?&#;][^=&#\s]*(?:token|key|secret|passw)[^=&#\s]*=)[^&#\s]+")


def snapshot_database(source: Path, dest: Path):
    """Copia coherente aunque el Core esté escribiendo (WAL): nunca se copia el archivo."""
    origin = sqlite3.connect(source, timeout=30)
    with closing(origin), closing(sqlite3.connect(dest)) as copy:
        origin.backup(copy)  # De una vez: una sola lectura coherente, sin reiniciar
        copy.execute("PRAGMA journal_mode=DELETE")  # Un solo archivo, sin -wal
        quick_check(copy)


def quick_check(db: sqlite3.Connection):
    result = db.execute("PRAGMA quick_check").fetchone()
    if not result or result[0] != "ok":
        raise sqlite3.DatabaseError("quick_check no pasó")


def _redact(value):
    if isinstance(value, dict):
        return {k: _hide(str(k), v) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact(item) for item in value]
    if not isinstance(value, str):
        return value
    return _QUERY_SECRET.sub(rf"\1{REMOVED}", _USERINFO.sub(r"\1***@", value))


def _hide(key: str, value):
    if not _SECRET_KEY.search(key) or value is None or isinstance(value, bool):
        return _redact(value)
    if isinstance(value, int | float) and "tokens" in key:  # max_tokens y similares
        return value
    return REMOVED


def redacted_config(path: Path) -> bytes | None:
    """Sin valores secretos (y sin comentarios, que podrían llevarlos). None si no se puede leer."""
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        return yaml.safe_dump(_redact(data), allow_unicode=True, sort_keys=False).encode()
    except FileNotFoundError:
        return None
    except (OSError, UnicodeDecodeError, yaml.YAMLError, RecursionError) as e:
        logger.warning(f"config_local.yml queda fuera de la copia ({type(e).__name__})")
        return None


def _board_files(root: Path):
    board = root / BOARD
    if not board.is_dir():
        return
    real = board.resolve()
    for folder, _, found in os.walk(board):
        for name in sorted(found):
            path = Path(folder) / name
            relative = path.relative_to(root).as_posix()
            if any(fnmatch.fnmatch(name.lower(), pattern) for pattern in SKIP):
                continue
            # Sin enlaces ni uniones que saquen de la carpeta, ni nombres que no se restaurarían
            if path.is_symlink() or not path.resolve().is_relative_to(real):
                continue
            if names.problem(relative.split("/")) is None:
                yield relative, path


def collect(root: Path, database: Path, workdir: Path) -> dict[str, bytes]:
    snapshot = workdir / "meka.db"
    snapshot_database(database, snapshot)
    files = {DB_NAME: snapshot.read_bytes()}
    if (config := redacted_config(root / LOCAL_CONFIG)) is not None:
        files[LOCAL_CONFIG] = config
    for name, path in _board_files(root):
        try:
            files[name] = path.read_bytes()
        except FileNotFoundError:
            continue  # El tablero cambió mientras se copiaba
    return files
