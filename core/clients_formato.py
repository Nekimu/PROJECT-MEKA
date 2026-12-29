"""Formato de `data/clients.json`: scopes, validación y lectura/escritura segura.

Se usa a través de `core.clients`, que reexporta lo público.
"""

import contextlib
import json
import math
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path

FILE_NAME = "clients.json"
LEGACY_NAME = "remoto"  # El token remoto heredado (`data/api_token_remote`)
RESERVED = frozenset({LEGACY_NAME, "full", "local", "isla", "pet", "ws"})
NAME_RE = re.compile(r"[a-z][a-z0-9_-]{1,23}")
HASH_RE = re.compile(r"sha256:[0-9a-f]{64}")

# Lista única de scopes (también la usa server/permissions.py)
SCOPES = (
    "base",
    "chat",
    "voz",
    "archivos",
    "memoria:leer",
    "memoria:escribir",
    "memoria:borrar",
    "tareas:leer",
    "tareas:escribir",
    "manos:leer",
    "manos:cambiar",
    "estado",
    "radar",
    "avisos",
    "permisos:pedir",
)
REQUIRES = {"voz": "chat", "archivos": "chat"}
_AGENT = ("chat", "memoria:leer", "tareas:leer", "tareas:escribir", "estado", "permisos:pedir")
PRESETS = {
    "claude": _AGENT,
    "gemini": _AGENT,
    "telegram": (
        "chat",
        "voz",
        "archivos",
        "memoria:leer",
        "memoria:escribir",
        "memoria:borrar",
        "tareas:leer",
        "tareas:escribir",
        "avisos",
    ),
}

RETRY_SECONDS = 0.1  # Windows: otro proceso puede tener el archivo abierto un instante
LOCK_TIMEOUT = 10.0


class ClientError(RuntimeError):
    """Operación no válida o almacén de clientes inutilizable."""


@dataclass(frozen=True)
class Client:
    name: str
    scopes: frozenset[str]
    created: int
    revoked: int | None = None
    cloud_cap_usd: float | None = None
    requests_per_min: int | None = None

    @property
    def active(self) -> bool:
        return self.revoked is None

    def has(self, scope: str) -> bool:
        return scope in self.scopes


@dataclass(frozen=True)
class State:
    legacy: bool = True
    records: tuple[tuple[str, Client], ...] = ()  # (hash, cliente)


def require(ok: bool, message: str):
    if not ok:
        raise ClientError(message)


def check_name(name: str):
    require(name not in RESERVED, f"«{name}» es un nombre reservado.")
    require(
        isinstance(name, str) and NAME_RE.fullmatch(name) is not None,
        f"Nombre no válido: {name!r}. De 2 a 24 caracteres: minúsculas, números, «_» o «-», "
        "empezando por letra.",
    )


def check_known(scopes):
    unknown = [s for s in scopes if s not in SCOPES]
    require(
        not unknown,
        f"Scope desconocido: {', '.join(map(str, unknown))}. Válidos: {', '.join(SCOPES)}.",
    )


def check_scopes(scopes) -> frozenset[str]:
    check_known(scopes)
    result = frozenset(scopes) | {"base"}
    for scope, needed in REQUIRES.items():
        require(
            scope not in result or needed in result, f"El scope «{scope}» pide también «{needed}»."
        )
    return result


def positive(value, label: str, whole: bool = False):
    if value is None:
        return None
    ok = isinstance(value, int if whole else (int, float)) and not isinstance(value, bool)
    try:
        ok = ok and math.isfinite(value) and value > 0
    except OverflowError:
        ok = False
    kind = "un número entero" if whole else "un número finito"
    require(ok, f"{label} debe ser {kind} mayor que cero.")
    return value if whole else float(value)


def _timestamp(value) -> int:
    require(type(value) is int and value >= 0, "Fecha no válida.")
    return value


def _reject_constant(value: str):
    raise ValueError(f"valor no admitido: {value}")


def parse(raw: bytes) -> State:
    """Valida todo el archivo: cualquier cosa rara lanza y se trata como corrupto."""
    data = json.loads(raw.decode("utf-8"), parse_constant=_reject_constant)
    require(type(data["version"]) is int and data["version"] == 1, "Versión desconocida.")
    require(isinstance(data["heredado_activo"], bool), "heredado_activo no válido.")
    require(isinstance(data["clientes"], list), "clientes no válido.")
    records, names = [], set()
    for item in data["clientes"]:
        name, digest, revoked = item["nombre"], item["hash"], item["revocado"]
        check_name(name)
        require(name not in names, f"Nombre repetido: {name}.")
        require(HASH_RE.fullmatch(digest) is not None, "Hash no válido.")
        require(isinstance(item["scopes"], list), "scopes no válido.")
        names.add(name)
        client = Client(
            name=name,
            scopes=check_scopes(item["scopes"]),
            created=_timestamp(item["creado"]),
            revoked=None if revoked is None else _timestamp(revoked),
            cloud_cap_usd=positive(item.get("tope_nube_usd"), "tope_nube_usd"),
            requests_per_min=positive(item.get("peticiones_por_min"), "peticiones_por_min", True),
        )
        records.append((digest, client))
    return State(data["heredado_activo"], tuple(records))


def serialize(state: State) -> str:
    clients = [
        {
            "nombre": c.name,
            "hash": digest,
            "scopes": sorted(c.scopes, key=SCOPES.index),
            "creado": c.created,
            "revocado": c.revoked,
            "tope_nube_usd": c.cloud_cap_usd,
            "peticiones_por_min": c.requests_per_min,
        }
        for digest, c in state.records
    ]
    data = {"version": 1, "heredado_activo": state.legacy, "clientes": clients}
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def retry(action, attempts: int = 10):
    """Repite ante el PermissionError pasajero de Windows."""
    for attempt in range(attempts):
        try:
            return action()
        except PermissionError:
            if attempt == attempts - 1:
                raise
            time.sleep(RETRY_SECONDS)


@contextlib.contextmanager
def file_lock(path: Path):
    """Bloqueo entre procesos del sistema operativo: se libera solo si el proceso muere."""
    with path.open("a+b") as handle:
        deadline = time.monotonic() + LOCK_TIMEOUT
        while True:
            try:
                handle.seek(0)
                if os.name == "nt":
                    import msvcrt

                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl

                    fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                require(time.monotonic() < deadline, "Otro proceso está cambiando los clientes.")
                time.sleep(0.05)
        try:
            yield
        finally:
            if os.name == "nt":
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
