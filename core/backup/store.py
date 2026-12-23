"""Archivos de copia: nombres propios, escritura atómica y rotación.

Solo se toca lo que encaja EXACTAMENTE con el patrón propio y está directamente en la carpeta:
el resto de la carpeta de Drive es del usuario.
"""

import contextlib
import os
import re
import time
from datetime import UTC, datetime
from pathlib import Path

LOCAL = ".zip"
CLOUD = ".mekabk"
_STAMP = "%Y%m%d-%H%M%S"
_STALE_SECONDS = 3600


def filename(ts: float, suffix: str) -> str:
    return f"meka-{datetime.fromtimestamp(ts, UTC).strftime(_STAMP)}{suffix}"


def stamp(name: str, suffix: str) -> datetime | None:
    match = re.fullmatch(rf"meka-(\d{{8}}-\d{{6}}){re.escape(suffix)}", name)
    if not match:
        return None
    try:
        return datetime.strptime(match[1], _STAMP).replace(tzinfo=UTC)
    except ValueError:
        return None


def own_files(folder: Path, suffix: str) -> list[Path]:
    """Las copias de la carpeta, de la más antigua a la más nueva."""
    try:
        found = [
            path
            for path in folder.iterdir()
            if stamp(path.name, suffix) and path.is_file() and not path.is_symlink()
        ]
    except (FileNotFoundError, NotADirectoryError):
        return []
    return sorted(found, key=lambda path: path.name)


def keep(names: list[str], suffix: str, daily: int, weekly: int) -> set[str]:
    """La última de cada uno de los últimos `daily` días con copia y, aparte, la última de otras
    `weekly` semanas. La más nueva se queda siempre."""
    newest = sorted(names, reverse=True)
    kept = set(newest[:1])
    days: set = set()
    for name in newest:
        day = stamp(name, suffix).date()
        if day not in days and len(days) < daily:
            days.add(day)
            kept.add(name)
    weeks: set = set()
    extra = 0
    for name in newest:
        week = stamp(name, suffix).isocalendar()[:2]
        if week in weeks:
            continue
        weeks.add(week)  # Solo la última de cada semana es candidata: así no cambia con los días
        if name not in kept and extra < weekly:
            kept.add(name)
            extra += 1
    return kept


def rotate(folder: Path, suffix: str, daily: int, weekly: int):
    try:
        files = own_files(folder, suffix)
    except OSError:
        return  # La copia nueva ya está escrita: se rotará en la siguiente
    kept = keep([path.name for path in files], suffix, daily, weekly)
    for path in files:
        if path.name not in kept:
            with contextlib.suppress(OSError):
                path.unlink()


def _clean_temps(folder: Path, suffix: str):
    """Restos de una escritura interrumpida (solo los propios y ya viejos)."""
    for path in folder.glob(f"meka-*{suffix}.tmp"):
        if stamp(path.name.removesuffix(".tmp"), suffix):
            with contextlib.suppress(OSError):
                if time.time() - path.stat().st_mtime > _STALE_SECONDS:
                    path.unlink()


def write(folder: Path, ts: float, suffix: str, data: bytes) -> Path:
    """Temporal + comprobación de lo escrito + `os.replace`."""
    _clean_temps(folder, suffix)
    while (path := folder / filename(ts, suffix)).exists():
        ts += 1
    temp = path.with_name(f"{path.name}.tmp")
    try:
        with os.fdopen(
            os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600),
            "wb",
        ) as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        if temp.read_bytes() != data:
            raise OSError("lo escrito no coincide")
        os.replace(temp, path)
    finally:
        with contextlib.suppress(OSError):
            temp.unlink(missing_ok=True)
    return path
