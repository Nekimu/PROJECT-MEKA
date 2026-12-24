"""Aviso de juegos gratis de Epic (T-096): solo avisa, nunca reclama.

MEKA no maneja cuentas, cookies ni credenciales: consulta la lista pública de promociones de
Epic y publica un `radar.alert`. La isla abre el enlace en tu navegador solo si haces clic.

Este módulo no abre URLs ni lanza procesos, y no toca el cerebro (ai/), la memoria, el
historial, Telegram ni MCP. La URL del aviso se reconstruye aquí a partir de un slug validado:
nunca se copia la que trae la fuente. Diseño en docs/investigacion/RECLAMO_JUEGOS_GRATIS.md.
"""

import asyncio
import contextlib
import json
import random
import re
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx

from core.config import resolve_path
from core.events import EventBus
from core.logger import setup_logger

logger = setup_logger("JuegosGratis")

USER_AGENT = "MEKA/1.0"
EPIC_URL = "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions"
STORE_HOSTS = frozenset({"store.epicgames.com", "store.steampowered.com"})
CATEGORY = "Juegos gratis"
SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,98}")
# Mismos topes que RADAR_LIMITS (server/routes/events.py); un test comprueba que coinciden
TITLE_MAX, SUMMARY_MAX = 200, 1000
MIN_INTERVAL_HOURS, MAX_BACKOFF_SECONDS = 6, 24 * 3600
# Controles y caracteres bidi/invisibles que permitirían disfrazar el texto
_BAD_CHARS = re.compile("[\x00-\x1f\x7f-\x9f​-‏‪-‮⁦-⁩﻿]")


def safe_store_url(url: str) -> bool:
    """¿Es un enlace de tienda que la isla puede abrir? Lista cerrada de anfitriones."""
    if not isinstance(url, str) or len(url) > 200:
        return False
    if "\\" in url or any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in url):
        return False
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    return (
        parts.scheme == "https"
        and host in STORE_HOSTS
        and "xn--" not in host
        and port in (None, 443)
        and not parts.username
        and not parts.password
        and not parts.query
        and not parts.fragment
    )


def clean_text(text, limit: int) -> str:
    """Quita controles y bidi/invisibles y trunca. El HTML queda como texto plano."""
    return _BAD_CHARS.sub("", str(text or "")).strip()[:limit]


def _slug(element: dict) -> str | None:
    """Primer slug válido: offerMappings, catalogNs.mappings, productSlug (sin /home), urlSlug."""
    candidates = []
    offers = element.get("offerMappings") or []
    candidates += [m.get("pageSlug") for m in offers if isinstance(m, dict)]
    mappings = (element.get("catalogNs") or {}).get("mappings") or []
    candidates += [m.get("pageSlug") for m in mappings if isinstance(m, dict)]
    product = element.get("productSlug")
    if isinstance(product, str):
        candidates.append(product.removesuffix("/home"))
    candidates.append(element.get("urlSlug"))
    for slug in candidates:
        if isinstance(slug, str) and SLUG.fullmatch(slug):
            return slug
    return None  # Si ninguno valida, se descarta el juego


def _parse_date(value) -> datetime | None:
    try:
        date = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        logger.debug("Fecha de oferta con formato no válido; se ignora")
        return None
    return date if date.tzinfo else date.replace(tzinfo=UTC)


@dataclass(frozen=True)
class FreeGame:
    title: str
    slug: str
    end: datetime

    @property
    def key(self) -> str:
        return f"epic:{self.slug}:{self.end.isoformat()}"

    @property
    def url(self) -> str:
        return f"https://store.epicgames.com/es-ES/p/{self.slug}"

    def alert(self) -> dict:
        until = self.end.astimezone().strftime("%d/%m/%Y %H:%M")
        return {
            "id": self.key,
            "title": self.title,
            "summary": f"Gratis en Epic Games hasta el {until}",
            "category": CATEGORY,
            "badge": "GRATIS",
            "source": "epic",
            "url": self.url,
        }


def _free_until(element: dict, now: datetime) -> datetime | None:
    """Fin de la promoción activa si el juego cuesta 0 ahora mismo."""
    price = ((element.get("price") or {}).get("totalPrice") or {}).get("discountPrice")
    if price != 0 or isinstance(price, bool):
        return None
    for group in (element.get("promotions") or {}).get("promotionalOffers") or []:
        for offer in (group or {}).get("promotionalOffers") or []:
            start, end = _parse_date(offer.get("startDate")), _parse_date(offer.get("endDate"))
            if start and end and start <= now < end:
                return end
    return None


def parse_epic(payload: dict, now: datetime, max_items: int = 20) -> list[FreeGame]:
    """Juegos gratis ahora mismo; ignora lo futuro, lo de pago y lo que no valide."""
    try:
        elements = payload["data"]["Catalog"]["searchStore"]["elements"]
    except (KeyError, TypeError):
        logger.warning("La respuesta de Epic no tiene la estructura esperada; sin juegos")
        return []
    games = []
    for element in (elements if isinstance(elements, list) else [])[:max_items]:
        if not isinstance(element, dict):
            continue
        end, slug = _free_until(element, now), _slug(element)
        title = clean_text(element.get("title"), TITLE_MAX)
        if end and slug and title:
            games.append(FreeGame(title, slug, end))
    return games


class FetchError(Exception):
    def __init__(self, message: str, retry_after: float = 0):
        super().__init__(message)
        self.retry_after = retry_after


class FreeGamesRadar:
    """Tarea asyncio que revisa Epic cada pocas horas y avisa de lo nuevo."""

    def __init__(
        self, config: dict, bus: EventBus, *, store_path=None, transport=None, clock=time.time
    ):
        cfg = config.get("radar_free_games") or {}
        self.enabled = bool(cfg.get("enabled", False)) and "epic" in (
            cfg.get("sources") or ["epic"]
        )
        self.country = re.sub(r"[^A-Z]", "", str(cfg.get("country") or "MX").upper())[:2] or "MX"
        hours = max(float(cfg.get("interval_hours", 8)), MIN_INTERVAL_HOURS)
        self.interval = hours * 3600
        self.max_items = max(1, int(cfg.get("max_items", 20)))
        self.timeout = float(cfg.get("timeout_seconds", 10))
        self.max_bytes = int(cfg.get("max_bytes", 524288))
        self.bus, self.clock, self.transport = bus, clock, transport
        self.store_path = store_path or resolve_path("data/radar_free_games.json")
        self.failures = 0
        self._retry_after = 0.0
        self._task: asyncio.Task | None = None

    # ---- red
    async def fetch(self) -> dict:
        url = f"{EPIC_URL}?locale=es-ES&country={self.country}&allowCountries={self.country}"
        timeout = httpx.Timeout(self.timeout, connect=3.0)
        try:
            async with (
                httpx.AsyncClient(
                    timeout=timeout,
                    follow_redirects=False,
                    transport=self.transport,
                    headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
                ) as client,
                client.stream("GET", url) as response,
            ):
                if response.status_code == 429:
                    try:
                        wait = float(response.headers.get("Retry-After", 0))
                    except ValueError:
                        wait = 0
                    raise FetchError("429: demasiadas peticiones", max(wait, 0))
                if response.status_code != 200:  # Incluye redirecciones: no se siguen
                    raise FetchError(f"respuesta {response.status_code}")
                if "json" not in response.headers.get("content-type", "").lower():
                    raise FetchError("Content-Type no es JSON")
                body = b""
                async for chunk in response.aiter_bytes():
                    body += chunk
                    if len(body) > self.max_bytes:
                        raise FetchError(f"respuesta de más de {self.max_bytes} bytes")
        except httpx.HTTPError as e:  # Timeout, TLS, red: nunca se desactiva la verificación
            raise FetchError(f"{type(e).__name__}: {e}") from e
        try:
            payload = json.loads(body)
        except ValueError as e:
            raise FetchError("JSON mal formado") from e
        if not isinstance(payload, dict):
            raise FetchError("JSON inesperado")
        return payload

    # ---- dedupe
    def _load(self) -> dict:
        try:
            data = json.loads(self.store_path.read_text(encoding="utf-8"))
            return {k: float(v) for k, v in data.items()} if isinstance(data, dict) else {}
        except FileNotFoundError:
            return {}  # Primera vez: aún no hay nada guardado
        except (OSError, ValueError, TypeError, AttributeError) as e:
            logger.warning(
                f"No se pudo leer lo ya avisado ({type(e).__name__}); se empieza de cero"
            )
            return {}

    def _save(self, seen: dict):
        try:
            self.store_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.store_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(seen), encoding="utf-8")
            tmp.replace(self.store_path)
        except OSError as e:
            logger.warning(f"No se pudo guardar {self.store_path}: {e}")

    async def check_once(self) -> int:
        """Una revisión. Devuelve cuántos avisos nuevos publicó; lanza FetchError si falla."""
        payload = await self.fetch()
        now_ts = self.clock()
        games = parse_epic(payload, datetime.fromtimestamp(now_ts, UTC), self.max_items)
        seen = {k: v for k, v in self._load().items() if v > now_ts}  # Poda las vencidas
        sent = 0
        for game in games:
            alert = game.alert()
            if game.key in seen or not safe_store_url(alert["url"]):
                continue
            if self.bus.publish("radar.alert", **alert):
                seen[game.key] = game.end.timestamp()
                sent += 1
        self._save(seen)
        return sent

    # ---- ciclo
    def next_delay(self, jitter: bool = True) -> float:
        """Intervalo doble por cada fallo (tope 24 h), con ±10 % de jitter; respeta Retry-After."""
        delay = min(self.interval * 2**self.failures, MAX_BACKOFF_SECONDS)
        delay = min(max(delay, self._retry_after), MAX_BACKOFF_SECONDS)
        return delay * random.uniform(0.9, 1.1) if jitter else delay

    async def run_once(self) -> int:
        """check_once sin que un fallo escape: ajusta el backoff y registra el motivo."""
        try:
            sent = await self.check_once()
        except FetchError as e:
            self.failures, self._retry_after = self.failures + 1, e.retry_after
            logger.warning(f"Juegos gratis: se salta este ciclo ({e})")
            return 0
        except Exception:
            self.failures, self._retry_after = self.failures + 1, 0.0
            logger.exception("Juegos gratis: fallo inesperado; se salta este ciclo")
            return 0
        self.failures, self._retry_after = 0, 0.0
        return sent

    async def _loop(self):
        while True:
            await self.run_once()
            await asyncio.sleep(self.next_delay())

    async def start(self):
        if self.enabled and self._task is None:
            self._task = asyncio.create_task(self._loop())
            logger.info(f"Juegos gratis de Epic: revisión cada {self.interval / 3600:g} h")

    async def stop(self):
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None
