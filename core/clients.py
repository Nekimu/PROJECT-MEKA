"""Clientes externos de la API: un token por cliente, en `data/clients.json`.

Solo se guarda el SHA-256 del token (256 bits aleatorios: no hace falta un hash lento).
Los scopes solo restan a lo que ya puede el token remoto. Sin archivo no hay clientes y el
token remoto heredado sigue; corrupto o ilegible cierra clientes **y** heredado (si no,
revocarlo se desharía solo).

Un nombre revocado no se puede volver a crear: heredaría sus sesiones y su consumo, y un
permiso pendiente valdría para el nuevo. `restaurar` lo reactiva con un token nuevo.
"""

import contextlib
import hashlib
import hmac
import os
import secrets
import threading
import time
from dataclasses import replace
from pathlib import Path

from core import tokens
from core.clients_formato import (
    FILE_NAME,
    LEGACY_NAME,
    PRESETS,
    RESERVED,
    SCOPES,
    Client,
    ClientError,
    State,
    check_known,
    check_name,
    check_scopes,
    file_lock,
    parse,
    positive,
    require,
    retry,
    serialize,
)
from core.logger import setup_logger

__all__ = [
    "KEEP",
    "LEGACY_NAME",
    "PRESETS",
    "RESERVED",
    "SCOPES",
    "TOKEN_PREFIX",
    "Client",
    "ClientError",
    "ClientStore",
]

logger = setup_logger("Clients")

TOKEN_PREFIX = "meka_"
KEEP = object()  # set_limits: dejar el valor como está
_CLOSED = State(legacy=False)


def _digest(token: str) -> str:
    return "sha256:" + hashlib.sha256(token.encode("utf-8")).hexdigest()


def _new_token() -> str:
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


class ClientStore:
    """`find`, `is_active` y `legacy_active` no lanzan (cierran ante la duda) y sirven para
    cada petición. El resto son de administración: leen del disco y lanzan `ClientError`."""

    def __init__(self, directory: Path | str | None = None):
        self.path = Path(directory or tokens.TOKEN_DIR) / FILE_NAME
        self._lock = threading.Lock()
        self._signature = None
        self._state = State()
        self._warned = False

    # --- Lectura ---

    def _read(self, attempts: int = 10) -> State:
        try:
            return parse(retry(self.path.read_bytes, attempts))
        except FileNotFoundError:
            return State()
        except OSError as e:
            raise ClientError(f"No se puede leer {self.path} ({type(e).__name__}).") from e
        except (ValueError, KeyError, TypeError, RecursionError, ClientError) as e:
            raise ClientError(
                f"{self.path} está corrupto o tiene una versión desconocida; no se toca. "
                "Arréglalo a mano o bórralo (borrarlo reactiva el token remoto heredado)."
            ) from e

    def _current(self) -> State:
        """Estado para el servidor; solo relee si cambia el archivo."""
        with self._lock:
            signature = None
            try:
                try:
                    stat = self.path.stat()
                except FileNotFoundError:
                    self._signature, self._state, self._warned = None, State(), False
                    return self._state
                # st_ino: cada reemplazo atómico estrena archivo aunque coincidan hora y tamaño
                signature = (stat.st_mtime_ns, stat.st_size, stat.st_ino)
                if signature == self._signature:
                    return self._state
                # Poca espera: si sigue ocupado, se cierra y la siguiente petición reintenta
                state, warned = self._read(attempts=3), False
            except (OSError, ClientError) as e:
                state, warned = _CLOSED, True
                if not self._warned:
                    logger.error(f"Clientes y token heredado cerrados: {e}")
                if isinstance(e.__cause__, OSError):
                    signature = None  # Ilegible: puede ser pasajero, se reintenta
            self._signature, self._state, self._warned = signature, state, warned
            return state

    def find(self, token: str | None) -> Client | None:
        """Cliente activo dueño del token. No reconoce el heredado."""
        if not isinstance(token, str) or not token:
            return None
        try:
            digest = _digest(token)
        except UnicodeEncodeError:
            return None
        found = None
        for stored, client in self._current().records:  # Sin salir antes: tiempo constante
            if hmac.compare_digest(stored, digest) and client.active:
                found = client
        return found

    def legacy_active(self) -> bool:
        return self._current().legacy

    def is_active(self, name: str) -> bool:
        state = self._current()
        if name == LEGACY_NAME:
            return state.legacy
        return any(c.name == name and c.active for _, c in state.records)

    def list(self) -> list[Client]:
        return [client for _, client in self._read().records]

    def get(self, name: str) -> Client:
        return self._pick(self._read(), name)[1]

    # --- Administración ---

    def _pick(self, state: State, name: str) -> tuple[str, Client]:
        require(name != LEGACY_NAME, "El token heredado «remoto» solo se revoca o se restaura.")
        for record in state.records:
            if record[1].name == name:
                return record
        raise ClientError(f"No existe el cliente «{name}».")

    @contextlib.contextmanager
    def _writing(self):
        """Bloqueo y estado fresco del disco (con uno corrupto no se llega a escribir)."""
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with file_lock(self.path.with_name(FILE_NAME + ".lock")):
                yield self._read()
        except OSError as e:
            raise ClientError(f"No se pudo guardar {self.path} ({type(e).__name__}).") from e

    def _save(self, state: State):
        tmp = self.path.with_name(f"{FILE_NAME}.{os.getpid()}.tmp")
        try:
            tmp.write_text(serialize(state), encoding="utf-8")
            with contextlib.suppress(OSError):
                tmp.chmod(0o600)  # En Windows no restringe; allí manda el perfil del usuario
            retry(lambda: os.replace(tmp, self.path))
        finally:
            with contextlib.suppress(OSError):
                tmp.unlink()
        with self._lock:
            self._signature = None

    def _update(self, name: str, change) -> Client:
        """`change(hash, cliente) -> (hash, cliente)` bajo bloqueo."""
        with self._writing() as state:
            old = self._pick(state, name)
            new = change(*old)
            records = tuple(new if r == old else r for r in state.records)
            self._save(replace(state, records=records))
        return new[1]

    def create(self, name: str, scopes) -> tuple[Client, str]:
        """Devuelve el cliente y su token; el token no se puede recuperar después."""
        check_name(name)
        client = Client(name, check_scopes(scopes), int(time.time()))
        token = _new_token()
        with self._writing() as state:
            for _, other in state.records:
                require(
                    other.name != name,
                    f"El cliente «{name}» ya existe. "
                    + ("Usa «rotar»." if other.active else "Está revocado: usa «restaurar»."),
                )
            self._save(replace(state, records=(*state.records, (_digest(token), client))))
        return client, token

    def set_scopes(self, name: str, add=(), remove=()) -> Client:
        check_known([*add, *remove])
        require("base" not in remove, "El scope «base» no se puede quitar.")

        def change(digest, client):
            scopes = (client.scopes | set(add)) - set(remove)
            return digest, replace(client, scopes=check_scopes(scopes))

        return self._update(name, change)

    def set_limits(self, name: str, cloud_cap_usd=KEEP, requests_per_min=KEEP) -> Client:
        """`None` quita el límite."""
        changes = {}
        if cloud_cap_usd is not KEEP:
            changes["cloud_cap_usd"] = positive(cloud_cap_usd, "El tope en USD")
        if requests_per_min is not KEEP:
            changes["requests_per_min"] = positive(requests_per_min, "Peticiones por minuto", True)
        return self._update(name, lambda digest, c: (digest, replace(c, **changes)))

    def rotate(self, name: str) -> tuple[Client, str]:
        token = _new_token()

        def change(digest, client):
            require(client.active, f"«{name}» está revocado: usa «restaurar».")
            return _digest(token), client

        return self._update(name, change), token

    def revoke(self, name: str):
        if name == LEGACY_NAME:
            return self._set_legacy(False)

        def change(digest, client):
            require(client.active, f"«{name}» ya está revocado.")
            return digest, replace(client, revoked=int(time.time()))

        self._update(name, change)

    def restore(self, name: str) -> tuple[Client | None, str | None]:
        """Reactiva con un token **nuevo**. El heredado solo se vuelve a habilitar."""
        if name == LEGACY_NAME:
            self._set_legacy(True)
            return None, None
        token = _new_token()

        def change(digest, client):
            require(not client.active, f"«{name}» no está revocado.")
            return _digest(token), replace(client, revoked=None)

        return self._update(name, change), token

    def _set_legacy(self, active: bool):
        with self._writing() as state:
            require(
                state.legacy != active,
                f"El token heredado ya está {'activo' if active else 'revocado'}.",
            )
            self._save(replace(state, legacy=active))
