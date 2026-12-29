"""Política de las "manos": qué carpetas puede tocar MEKA y qué nunca, aunque esté dentro.

    hands:
      folders:
        descargas: "~/Downloads"                     # Nombre → ruta
        notas: {path: "~/Documents/Notas", private: true}  # private: el MCP no la ve
        orden: {path: "~/Ordenar", writable: true}         # Admite cambios (con permiso)

Reglas (VISION.md, «Seguridad de las manos»):
- Solo carpetas autorizadas. Cualquier ruta se resuelve (`..`, enlaces simbólicos) y si sale
  de la carpeta, se rechaza.
- Archivos sensibles siempre denegados (`.env`, llaves, `.git`, gestores de contraseñas...).
- Los datos del propio MEKA (`Guard`: su `data/`, `.env`, `.git`...) no se tocan jamás,
  se llegue por donde se llegue.
- Ninguna carpeta que alcance el código, los datos o el Python de MEKA admite cambios
  (`write_block`): queda en solo lectura aunque diga `writable: true`.
"""

import fnmatch
import os
import stat
import sys
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from core import tokens
from core.config import BASE_DIR, resolve_path
from core.hands import names
from core.logger import setup_logger

logger = setup_logger("Hands")

# Nunca se listan ni se leen, en ninguna carpeta (se comparan sin distinguir mayúsculas)
ALWAYS_DENIED = (
    ".git", ".svn", ".hg", ".env", ".env.*", "*.pem", "*.key", "backup_key*", "*.p12", "*.pfx", "*.kdbx",
    "*.keychain*", "id_rsa*", "id_ed25519*", "id_ecdsa*", "*.ovpn", ".ssh", ".gnupg", ".aws",
    "credentials*", "*.sqlite", "*.db", "*.db-wal", "*.db-shm",
    ".git-credentials", ".netrc", "_netrc", ".npmrc", ".pypirc", "*.ppk", "*.gpg", "*.asc",
    "*.tfstate", "*.tfstate.*", "*.tfvars", "*.tfvars.json", "secrets.*", "id_*", ".docker",
    ".azure", ".kube", "api_token*", "clients.json*", "config_local.yml*", "*.mekabk",
)  # fmt: skip
REPARSE = 0x400  # FILE_ATTRIBUTE_REPARSE_POINT (junctions, enlaces)
PROTECTED_MESSAGE = "Ese archivo está protegido y MEKA nunca lo toca"
# Se saltan al recorrer (pesados y sin interés), pero se pueden abrir a propósito
SKIPPED_DIRS = frozenset(
    {"node_modules", "venv", ".venv", "__pycache__", ".pytest_cache", ".ruff_cache"}
)


class HandsError(Exception):
    """Acción no permitida o imposible. `status` sugiere el código HTTP."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class Folder:
    name: str
    root: Path
    private: bool = False
    writable: bool = False  # Solo lectura por defecto
    protected: tuple[Path, ...] = field(default=(), repr=False)  # Datos en rutas configuradas
    blocked: bool = False  # Pedía `writable`, pero alcanza a MEKA (`write_block`)

    def public(self) -> dict:
        return {
            "name": self.name,
            "private": self.private,
            "writable": self.writable,
            "exists": self.root.is_dir(),
        }


def configured_data(config: dict) -> tuple[Path, ...]:
    """Los datos que la configuración puede llevar fuera de `data/` (rutas efectivas)."""
    paths = config.get("paths") or {}
    database = resolve_path(paths.get("memory_db") or "data/meka.db")
    hands_dir = resolve_path(paths.get("hands_dir") or "data/hands")
    sidecars = (database.with_name(database.name + end) for end in ("-wal", "-shm", "-journal"))
    return tuple(p.resolve() for p in (hands_dir, database, *sidecars))


def parse_folders(config: dict) -> dict[str, Folder]:
    folders, protected = {}, configured_data(config)
    for name, entry in ((config.get("hands") or {}).get("folders") or {}).items():
        entry = {"path": entry} if isinstance(entry, str) else dict(entry or {})
        if not entry.get("path"):
            continue
        root = Path(entry["path"]).expanduser().resolve()
        writable = bool(entry.get("writable", False))
        blocked = writable and write_block(root, protected)
        folders[str(name)] = Folder(
            str(name),
            root,
            bool(entry.get("private", False)),
            writable and not blocked,
            protected,
            blocked,
        )
    return folders


def data_roots(protected: tuple[Path, ...] = ()) -> tuple[Path, ...]:
    """Los datos de MEKA que no se tocan: los de siempre y los de rutas configuradas."""
    roots = (BASE_DIR / "data", BASE_DIR / ".env", BASE_DIR / ".git", tokens.TOKEN_DIR)
    return (*(root.resolve() for root in roots), *protected)


def write_block(root: Path, protected: tuple[Path, ...] = ()) -> bool:
    """¿`root` (resuelta) es, contiene o está dentro de algo que ningún proceso aislado debe
    poder escribir? Datos de MEKA, su proyecto (código que el Core ejecuta) y su Python."""
    code = (Path(p).resolve() for p in (BASE_DIR, sys.prefix, sys.base_prefix))
    return any(
        _within(root, other) or _within(other, root) for other in (*data_roots(protected), *code)
    )


def _within(path: Path, root: Path) -> bool:
    """`path` es `root` o está dentro: por ruta o por identidad en disco."""
    chain = (path, *path.parents)
    if root in chain:
        return True
    identity = _stat_identity(root)
    return identity is not None and any(_stat_identity(part) == identity for part in chain)


def blocked_message(folder: Folder) -> str:
    return (
        f"MEKA está protegido: la carpeta {folder.name!r} coincide con su código, sus datos o su "
        "Python (lo es, lo contiene o está dentro) y queda en solo lectura. Autoriza otra carpeta"
    )


def write_warnings(config: dict) -> list[str]:
    """Avisos para `run.py config`: carpetas cuyo `writable` se ignora. Sin rutas."""
    try:
        if not (config.get("hands") or {}).get("enabled", True):
            return []
        return [
            f"hands.folders.{folder.name}.writable se ignora: {blocked_message(folder)}"
            for folder in parse_folders(config).values()
            if folder.blocked
        ]
    except (AttributeError, TypeError, ValueError, OSError):
        return []  # Forma inválida: ya la señala el esquema


def inside(folder: Folder, path: Path) -> bool:
    """¿La ruta, siguiendo enlaces simbólicos, sigue dentro de la carpeta autorizada?"""
    try:
        target = path.resolve()
    except OSError as e:
        logger.debug(f"Ruta no resoluble ({type(e).__name__}): se trata como fuera de la carpeta")
        return False
    return target == folder.root or folder.root in target.parents


def is_denied(relative: PurePosixPath, extra: tuple[str, ...] = ()) -> bool:
    patterns = ALWAYS_DENIED + extra
    return any(
        fnmatch.fnmatch(part.lower(), pattern.lower())
        for part in relative.parts
        for pattern in patterns
    )


def _identity(info: os.stat_result) -> tuple[int, int]:
    return info.st_dev, info.st_ino


def _stat_identity(path: Path) -> tuple[int, int] | None:
    try:
        return _identity(path.stat())
    except OSError:
        return None  # No existe todavía


class Guard:
    """Lo que no se toca en una operación: los datos de MEKA y los nombres protegidos. Se
    calcula una vez por operación (al listar y buscar se consulta miles de veces)."""

    def __init__(self, folder: Folder, extra_denied: tuple[str, ...] = ()):
        self.folder = folder
        self.extra_denied = extra_denied
        self.roots = data_roots(folder.protected)
        self.identities = {_stat_identity(root) for root in self.roots} - {None}
        self._files: set[tuple[int, int]] | None = None

    def protects(self, path: Path) -> bool:
        """¿`path` (ya resuelta) es un dato de MEKA o está dentro de uno? Se compara la ruta
        (sin mayúsculas en Windows) y la identidad en disco (otra forma de nombrarlo)."""
        chain = (path, *path.parents)
        if any(root in chain for root in self.roots):
            return True
        if any(_stat_identity(part) in self.identities for part in chain):
            return True
        try:
            info = path.stat()
        except OSError:
            return False
        return self._hard_linked(info)

    def _hard_linked(self, info: os.stat_result) -> bool:
        """Un archivo con varios nombres: ¿alguno está entre los datos?"""
        if info.st_nlink < 2 or not stat.S_ISREG(info.st_mode):
            return False
        if self._files is None:
            self._files = {
                _stat_identity(found)
                for root in self.roots
                for found in (root.rglob("*") if root.is_dir() else (root,))
            }
        return _identity(info) in self._files

    def allows(self, child: Path) -> bool:
        """Una entrada de una carpeta ya comprobada. Solo los enlaces y junctions se resuelven:
        lo demás está donde dice estar."""
        try:
            info = os.lstat(child)
            if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & REPARSE:
                return self._allows_target(child.resolve())
        except OSError as e:
            logger.debug(f"Ruta no resoluble ({type(e).__name__}): se omite")
            return False
        return _identity(info) not in self.identities and not self._hard_linked(info)

    def _allows_target(self, target: Path) -> bool:
        root = self.folder.root
        if target != root and root not in target.parents:
            return False
        relative = PurePosixPath(target.relative_to(root).as_posix())
        return not (is_denied(relative, self.extra_denied) or self.protects(target))


def _check_names(parts):
    if (reason := names.problem(parts)) is not None:
        raise HandsError(reason, 400)


def resolve(folder: Folder, path: str, extra_denied: tuple[str, ...] = ()) -> tuple[Path, str]:
    """Ruta absoluta segura dentro de `folder` y su forma relativa (para mostrar)."""
    raw = (path or ".").replace("\\", "/")
    if raw.startswith("/") or (len(raw) > 1 and raw[1] == ":"):
        raise HandsError("Usa rutas relativas a la carpeta autorizada", 400)
    _check_names(raw.split("/"))  # ADS, reservados, punto/espacio final (antes de resolver)
    target = (folder.root / raw).resolve()  # resolve() sigue enlaces: un enlace que escape se nota
    if target != folder.root and folder.root not in target.parents:
        raise HandsError("La ruta sale de la carpeta autorizada", 403)
    relative = PurePosixPath(target.relative_to(folder.root).as_posix())
    _check_names(relative.parts)  # También tras resolver (enlaces, nombres cortos)
    if is_denied(relative, extra_denied) or Guard(folder).protects(target):
        raise HandsError(PROTECTED_MESSAGE, 403)
    return target, "." if str(relative) == "." else str(relative)
