"""Quién está llamando: la identidad de la petición en curso, para todo el núcleo.

La fija el servidor (nunca el cliente) con una dependencia `async`: así la ven las rutas
`def` y `async`, las tareas creadas en la petición y `asyncio.to_thread`. Fuera de una
petición es `local` (el propio MEKA). Una tarea de fondo creada DENTRO de una petición
hereda a quien llamó.
"""

from collections.abc import Callable
from contextvars import ContextVar
from dataclasses import dataclass, field

from core.clients_formato import LEGACY_NAME

LOCAL_NAME = "local"  # La isla (token completo) y el propio MEKA


@dataclass(frozen=True)
class Caller:
    name: str = LOCAL_NAME  # «local», «remoto» (heredado) o el nombre del cliente
    scopes: frozenset[str] = frozenset()  # Solo restringen a los clientes (`external`)
    token_id: str | None = None  # "sha256:..." del token concreto con el que entró
    cloud_cap_usd: float | None = None
    requests_per_min: int | None = None
    check: Callable[[], bool] = field(default=lambda: True, compare=False, repr=False)

    @property
    def external(self) -> bool:
        """Un cliente con nombre propio (ni la isla ni el token heredado)."""
        return self.name not in (LOCAL_NAME, LEGACY_NAME)

    def has(self, scope: str) -> bool:
        return not self.external or scope in self.scopes

    def still_valid(self) -> bool:
        """Si ESE token sigue valiendo ahora (revocar y restaurar crea uno nuevo)."""
        return self.check()


LOCAL = Caller()
_current: ContextVar[Caller] = ContextVar("meka_caller", default=LOCAL)


def current() -> Caller:
    return _current.get()


def set_caller(who: Caller):
    _current.set(who)


def still_valid() -> bool:
    return current().still_valid()
