"""Tokens de la API de MEKA Core: dos alcances y generación automática.

- **completo** (`MEKA_API_TOKEN`, o `data/api_token`): la isla/mascota. Ve los datos privados
  y puede responder a los permisos de las manos.
- **remoto** (`MEKA_REMOTE_TOKEN`, o `data/api_token_remote`): clientes que sacan datos del
  equipo (MCP, Telegram). El servidor les oculta lo privado y no les deja aprobar permisos.

Si no están en `.env`, se generan una vez y se guardan en `data/` (fuera de git). Nunca se
registran completos.
"""

import contextlib
import secrets
from pathlib import Path

from core.config import BASE_DIR

TOKEN_DIR = BASE_DIR / "data"
FULL_FILE = "api_token"
REMOTE_FILE = "api_token_remote"


class TokenError(RuntimeError):
    """Configuración de tokens insegura o inválida."""


def hint(token: str) -> str:
    """Rastro seguro para los logs: solo el final."""
    return f"…{token[-4:]}" if len(token) > 8 else "…"


def load_or_create(name: str, directory: Path | None = None) -> str:
    """Lee `data/<name>` o, si no existe, lo crea con un token aleatorio (creación atómica:
    si dos procesos arrancan a la vez, ambos acaban con el mismo)."""
    path = Path(directory or TOKEN_DIR) / name
    for _ in range(3):
        with contextlib.suppress(OSError):
            token = path.read_text(encoding="utf-8").strip()
            if token:
                return token
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with path.open("x", encoding="utf-8") as f:
                f.write(secrets.token_urlsafe(32))
        except FileExistsError:
            continue  # Otro proceso lo acaba de crear (o está vacío): se vuelve a leer
        with contextlib.suppress(OSError):
            path.chmod(0o600)  # En Windows no restringe; allí manda el perfil del usuario
    raise TokenError(f"No se pudo leer ni crear el token en {path}")


def api_tokens(config: dict, directory: Path | None = None) -> tuple[str, str]:
    """(token completo, token remoto). `.env`/config tiene prioridad sobre `data/`."""
    server = config.get("server", {})
    full = str(server.get("token") or "").strip() or load_or_create(FULL_FILE, directory)
    remote = str(server.get("remote_token") or "").strip() or load_or_create(REMOTE_FILE, directory)
    if full == remote:
        raise TokenError(
            "MEKA_API_TOKEN y MEKA_REMOTE_TOKEN son iguales: el token remoto (MCP, Telegram) "
            "debe ser distinto, o perdería su alcance limitado."
        )
    return full, remote


def client_token(config: dict, scope: str = "remote") -> str:
    """Token que usa un cliente interno (MCP, Telegram: remoto; isla y scripts: completo)."""
    full, remote = api_tokens(config)
    return full if scope == "full" else remote


if __name__ == "__main__":  # scripts/iniciar_meka.cmd lo captura para la isla (última línea)
    from core.config import settings

    print(client_token(settings, "full"))
