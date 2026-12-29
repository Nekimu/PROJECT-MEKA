"""Qué eventos se pueden publicar por `POST /v1/events`, y qué recorta el token remoto."""

import re
from urllib.parse import unquote, urlsplit

from core import contract
from core.events import CORE_ONLY_EVENTS, OUTBOUND_EVENTS
from core.free_games import CATEGORY as FREE_GAMES_CATEGORY
from core.free_games import safe_store_url

# Lo que puede publicar Telegram/MCP: estado y emoción del agente, y alertas sin enlaces libres.
# `message` queda fuera (se haría pasar por el personaje), igual que `budget.low`.
REMOTE_EVENTS = frozenset({"agent.working", "agent.done", "agent.error", "emotion", "radar.alert"})

_LOCAL_HTML = re.compile(r"/[A-Za-z]:/[^\\]*\.html?", re.IGNORECASE)
_COLOR = re.compile(r"#[0-9A-Fa-f]{3}(?:[0-9A-Fa-f]{3})?(?:[0-9A-Fa-f]{2})?")
RADAR_LIMITS = {"id": 200, "title": 200, "summary": 1000, "category": 60, "badge": 30, "url": 2048}


def safe_radar_url(url: str) -> bool:
    """La isla abre el enlace al pulsar la alerta: solo https o un HTML en un disco local.

    Fuera: http (sin cifrar), javascript:/data:, y sobre todo las rutas UNC
    (file:////equipo/carpeta, file:///\\\\equipo): abrirlas manda el hash NTLM de Windows
    a ese equipo."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    if "\\" in url or "%5c" in url.lower() or any(ord(c) < 32 for c in url):
        return False
    if parts.scheme == "https":
        return bool(parts.hostname) and not parts.username and not parts.password
    if parts.scheme == "file":
        path = unquote(parts.path)
        return (
            parts.netloc == ""
            and not path.startswith("//")
            and ".." not in path.split("/")
            and "\\" not in path
            and _LOCAL_HTML.fullmatch(path) is not None
        )
    return False


def _radar_errors(data: dict) -> list[str]:
    errors = [
        f"radar.alert.{name}: máximo {limit} caracteres"
        for name, limit in RADAR_LIMITS.items()
        if isinstance(data.get(name), str) and len(data[name]) > limit
    ]
    url = data.get("url")
    if isinstance(url, str) and url and not safe_radar_url(url):
        errors.append("radar.alert.url: solo https:// o file:///X:/....html en un disco local")
    if data.get("category") == FREE_GAMES_CATEGORY and not (
        isinstance(url, str) and safe_store_url(url)
    ):
        errors.append("radar.alert.url: «Juegos gratis» exige un enlace de tienda permitido")
    color = data.get("color")
    if isinstance(color, str) and color and not _COLOR.fullmatch(color):
        errors.append("radar.alert.color: se esperaba #RGB, #RRGGBB o #RRGGBBAA")
    return errors


def validate_event(type_: str, data: dict) -> dict:
    if type_ in CORE_ONLY_EVENTS:
        raise ValueError(
            f"{type_} lo emite el núcleo: para pedir permiso usa POST /v1/confirmations"
        )
    errors = contract.validate(type_, data)
    if not errors and type_ == "radar.alert":
        errors = _radar_errors(data)
    if errors:
        raise ValueError(
            "; ".join(errors)
            + f". Contrato en GET /v1/contract (eventos: {sorted(OUTBOUND_EVENTS)})"
        )
    return data


def restrict_remote_event(type_: str, data: dict) -> dict:
    """Para el token remoto, sobre un evento ya válido: solo sus tipos y los campos del
    contrato (la isla podría interpretar un campo de más); en `radar.alert`, sin enlace o
    con uno de tienda permitido."""
    if type_ not in REMOTE_EVENTS:
        raise PermissionError(f"Este token no puede publicar {type_}")
    data = {k: v for k, v in data.items() if k in contract.OUTBOUND[type_]}
    url = data.get("url")
    if url and not (isinstance(url, str) and safe_store_url(url)):
        raise ValueError("radar.alert.url: este token solo admite enlaces de tienda permitidos")
    return data
