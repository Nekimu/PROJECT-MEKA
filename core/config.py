"""Carga de configuración: `config.yml` + secretos desde variables de entorno (`.env`)."""

import os
from pathlib import Path

import yaml
from dotenv import load_dotenv

from core.logger import setup_logger

logger = setup_logger("Config")

# Raíz del proyecto: las rutas relativas se resuelven contra ella y no contra el
# directorio desde el que se lance `python run.py`.
BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = BASE_DIR / "config.yml"
PLACEHOLDER_TOKENS = {"tu_token_aqui", "tu_token_aqui_sin_comillas"}
# Cuánto se espera a un modelo local (Ollama); los canales esperan un poco más
MODEL_TIMEOUT = 600.0

load_dotenv(BASE_DIR / ".env")


def resolve_path(path: str | os.PathLike) -> Path:
    """Convierte una ruta relativa de la configuración en absoluta respecto a la raíz."""
    path = Path(path).expanduser()
    return path if path.is_absolute() else BASE_DIR / path


def parse_user_ids(raw) -> list[int]:
    """Convierte "123, 456" (o una lista) en [123, 456] sin duplicados, ignorando inválidos."""
    if raw is None:
        return []
    items = raw.split(",") if isinstance(raw, str) else raw
    ids: list[int] = []
    for item in items:
        item = str(item).strip()
        if not item:
            continue
        try:
            user_id = int(item)
        except ValueError:
            logger.warning(f"ID de usuario inválido en ALLOWED_USER_IDS: {item!r}")
            continue
        if user_id not in ids:
            ids.append(user_id)
    return ids


def is_valid_token(token: str | None) -> bool:
    return bool(token) and token not in PLACEHOLDER_TOKENS


def deep_merge(base: dict, override: dict) -> dict:
    """Mezcla `override` sobre `base` (in situ): los diccionarios se combinan, el resto se reemplaza."""
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(base.get(key), dict):
            deep_merge(base[key], value)
        else:
            base[key] = value
    return base


def describe_yaml_error(error: yaml.YAMLError, filename: str | None = None) -> str:
    """Línea y columna sin traza ni el fragmento del archivo (podría contener un token)."""
    mark = getattr(error, "problem_mark", None)
    name = filename or (Path(mark.name).name if mark else "configuración")
    if mark is None:
        return f"{name}: YAML mal formado"
    problem = getattr(error, "problem", "") or ""
    if any(word in problem for word in ("alias", "anchor", "tag")):
        problem = ""  # Estos citan texto del archivo
    detail = f" ({problem})" if problem else ""
    return (
        f"{name}: YAML mal formado en la línea {mark.line + 1}, columna {mark.column + 1}{detail}"
    )


def load_config(config_path: str | os.PathLike | None = None) -> dict:
    """
    Carga la configuración desde un archivo YAML y superpone variables de entorno.
    """
    path = Path(config_path) if config_path else DEFAULT_CONFIG_PATH
    if not path.is_file():
        raise FileNotFoundError(f"No se encontró el archivo de configuración: {path}")

    with path.open("r", encoding="utf-8") as f:
        config = yaml.safe_load(f) or {}

    # Ajustes de este equipo (no van al repositorio): config_local.yml junto a config.yml
    local_path = path.with_name(f"{path.stem}_local{path.suffix}")
    if local_path.is_file():
        with local_path.open("r", encoding="utf-8") as f:
            deep_merge(config, yaml.safe_load(f) or {})
        logger.info(f"Ajustes locales aplicados desde {local_path.name}")

    # Superponer secretos desde variables de entorno
    telegram = config.setdefault("telegram", {})
    if os.getenv("TELEGRAM_TOKEN"):
        telegram["token"] = os.getenv("TELEGRAM_TOKEN").strip()

    env_ids = os.getenv("ALLOWED_USER_IDS")
    telegram["allowed_user_ids"] = parse_user_ids(
        env_ids if env_ids is not None else telegram.get("allowed_user_ids")
    )

    server = config.setdefault("server", {})
    if os.getenv("MEKA_API_TOKEN"):
        server["token"] = os.getenv("MEKA_API_TOKEN").strip()
    if os.getenv("MEKA_REMOTE_TOKEN"):
        server["remote_token"] = os.getenv("MEKA_REMOTE_TOKEN").strip()
    if os.getenv("MEKA_CORE_URL"):
        server["url"] = os.getenv("MEKA_CORE_URL").strip()

    return config


def is_loopback(host: str) -> bool:
    """True si el servidor solo escucha en este equipo."""
    return host in {"127.0.0.1", "localhost", "::1"}


def core_url(config: dict) -> str:
    """URL HTTP con la que los canales encuentran a MEKA Core."""
    server = config.get("server", {})
    if server.get("url"):
        return str(server["url"]).rstrip("/")
    host = server.get("host", "127.0.0.1")
    # 0.0.0.0 escucha en todas las interfaces, pero no es una dirección a la que conectarse
    host = "127.0.0.1" if host in {"0.0.0.0", "::"} else host
    host = f"[{host}]" if ":" in host else host  # IPv6
    return f"http://{host}:{server.get('port', 8765)}"


def default_user(config: dict) -> str:
    """Usuario de memoria para canales sin usuarios propios (MCP, mascota): el dueño."""
    allowed = config.get("telegram", {}).get("allowed_user_ids") or []
    return str(allowed[0]) if allowed else "local"


# Instancia global de configuración
try:
    settings = load_config()
except yaml.YAMLError as e:
    logger.error(f"Error cargando configuración: {describe_yaml_error(e)}")
    settings = {}
except Exception as e:
    logger.error(f"Error cargando configuración: {e}")
    settings = {}
