"""Límites de la API: tamaño de los cuerpos, tasa de peticiones y permisos pendientes.

Configurables en `server.limits` (config.yml). Todo en memoria: se reinicia con el servidor.
"""

import re
import time
from collections import deque
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request, status

from server.errors import error_response
from server.security import FULL, require_token

UPLOAD_PATHS = frozenset({"/v1/voice", "/v1/files"})  # Multipart: tope `server.max_upload_mb`
# Las manos escriben archivos: hasta `HandsWrite.content` (1 000 000 caracteres) escapados en
# JSON (12 bytes en el peor caso). El resto de escrituras: `limits.max_json_kb`.
HANDS_WRITE_PATH = re.compile(r"/v1/hands/[^/]+/write")
HANDS_WRITE_BYTES = 12 * 1_000_000 + 64 * 1024
WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
WINDOW = 60.0  # Segundos de la ventana del limitador
MULTIPART_OVERHEAD = 64 * 1024  # Cabeceras y campos de formulario además del archivo


@dataclass(frozen=True)
class Limits:
    max_json_bytes: int = 256 * 1024
    max_pending_confirmations: int = 5
    rate_full: int = 240  # Peticiones de escritura (y chat) por minuto, token completo
    rate_remote: int = 120  # ... token remoto (MCP, Telegram)

    @classmethod
    def from_config(cls, server: dict) -> "Limits":
        data = server.get("limits") or {}
        base = cls()

        def number(key: str, default: int) -> int:
            try:
                return max(1, int(data.get(key, default)))
            except (TypeError, ValueError):
                return default

        return cls(
            max_json_bytes=number("max_json_kb", base.max_json_bytes // 1024) * 1024,
            max_pending_confirmations=number(
                "max_pending_confirmations", base.max_pending_confirmations
            ),
            rate_full=number("rate_per_min_full", base.rate_full),
            rate_remote=number("rate_per_min_remote", base.rate_remote),
        )


class RateLimiter:
    """Ventana deslizante por alcance (completo/remoto) o por cliente. Devuelve los segundos a
    esperar."""

    def __init__(self, limits: Limits, clock=time.monotonic):
        self.limits = limits
        self.clock = clock
        self.hits: dict[str, deque[float]] = {}

    def check(self, scope: str, limit: int | None = None) -> float:
        """0 si la petición cabe; si no, segundos hasta que quepa."""
        now = self.clock()
        hits = self.hits.setdefault(scope, deque())
        while hits and now - hits[0] >= WINDOW:
            hits.popleft()
        limit = limit or (self.limits.rate_full if scope == FULL else self.limits.rate_remote)
        if len(hits) >= limit:
            return max(0.1, WINDOW - (now - hits[0]))
        hits.append(now)
        return 0.0


def rate_limit(request: Request, scope: str = Depends(require_token)) -> str:
    """Dependencia de las rutas protegidas: cuenta solo las peticiones de escritura (el chat
    también lo es). 429 con `Retry-After` al superar el límite del alcance; cada cliente
    externo lleva su propia cuenta y su `requests_per_min` (si no, el del remoto)."""
    if request.method in WRITE_METHODS:
        who, key, limit = request.state.caller, scope, None
        if who.external:
            key, limit = f"client:{who.name}", who.requests_per_min
        wait = request.app.state.limiter.check(key, limit)
        if wait:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Demasiadas peticiones: espera un momento",
                headers={"Retry-After": str(int(wait) + 1)},
            )
    return scope


class BodyTooLarge(HTTPException):
    """HTTPException para que FastAPI no la convierta en un 400 al leer el cuerpo."""

    def __init__(self):
        super().__init__(status.HTTP_413_CONTENT_TOO_LARGE, "Cuerpo demasiado grande")


class BodyLimit:
    """Corta los cuerpos enormes ANTES de leerlos o escribirlos a disco: por `Content-Length` y,
    si el cliente no lo envía (chunked), contando los bytes que llegan."""

    def __init__(self, app, max_upload: int, max_json: int):
        self.app, self.max_upload, self.max_json = app, max_upload, max_json

    def limit_for(self, scope) -> int | None:
        if scope["method"] not in WRITE_METHODS:
            return None
        path = scope["path"].rstrip("/")
        if path in UPLOAD_PATHS:
            return self.max_upload + MULTIPART_OVERHEAD
        if HANDS_WRITE_PATH.fullmatch(path):
            return max(self.max_json, HANDS_WRITE_BYTES)
        return self.max_json  # Toda escritura, también las rutas futuras

    async def __call__(self, scope, receive, send):
        limit = self.limit_for(scope) if scope["type"] == "http" else None
        if limit is None:
            await self.app(scope, receive, send)
            return
        declared = dict(scope.get("headers") or []).get(b"content-length", b"")
        too_big = error_response(413, "Cuerpo demasiado grande")
        if declared.isdigit() and int(declared) > limit:
            await too_big(scope, receive, send)
            return
        received, started = 0, False

        async def counted():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b"") or b"")
            if received > limit:
                raise BodyTooLarge
            return message

        async def watching(message):
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, counted, watching)
        except BodyTooLarge:
            if not started:
                await too_big(scope, receive, send)
