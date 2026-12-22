"""Errores HTTP uniformes: `{"detail": <como siempre>, "code": "..."}`.

`code` es estable y para programas; `detail` es el texto de siempre. Sale del estado HTTP
(`code_for`) y donde haga falta uno concreto se lanza `ApiError(..., code="...")`.
"""

import math

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.utils import is_body_allowed_for_status_code
from starlette.exceptions import HTTPException as StarletteHTTPException

from core.budget import ClientBudgetExhausted
from core.logger import setup_logger

logger = setup_logger("Server")

CODES = (
    "unauthorized",
    "forbidden",
    "scope_missing",
    "not_found",
    "conflict",
    "body_too_large",
    "unsupported_type",
    "invalid_request",
    "rate_limited",
    "permission_denied",
    "client_budget_exhausted",
    "idempotency_in_progress",
    "idempotency_mismatch",
    "internal",
)

_BY_STATUS = {
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    409: "conflict",
    413: "body_too_large",
    415: "unsupported_type",
    429: "rate_limited",
}


def code_for(status_code: int) -> str:
    """El código por defecto de un estado: el de la tabla; si no, `internal` (5xx) o
    `invalid_request` (los demás)."""
    return _BY_STATUS.get(status_code, "internal" if status_code >= 500 else "invalid_request")


class ApiError(HTTPException):
    """HTTPException con un `code` concreto (sin él, el del estado)."""

    def __init__(
        self,
        status_code: int,
        detail=None,
        *,
        code: str | None = None,
        headers: dict[str, str] | None = None,
    ):
        super().__init__(status_code, detail, headers)
        self.code = code or code_for(status_code)


def error_response(
    status_code: int, detail, code: str | None = None, headers: dict[str, str] | None = None
) -> JSONResponse:
    """La respuesta de error, también para los middlewares ASGI."""
    body = {"detail": detail, "code": code or code_for(status_code)}
    return JSONResponse(body, status_code=status_code, headers=headers)


async def http_error(request: Request, exc: StarletteHTTPException) -> Response:
    """También el 404 de ruta inexistente y el 405 de Starlette."""
    if not is_body_allowed_for_status_code(exc.status_code):
        return Response(status_code=exc.status_code, headers=exc.headers)
    code = exc.code if isinstance(exc, ApiError) else None
    return error_response(exc.status_code, exc.detail, code, exc.headers)


async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """El 422 de siempre, sin Infinity/NaN en el `input` devuelto (JSON no los admite y la
    respuesta acababa en un 500)."""
    finite = {float: lambda v: v if math.isfinite(v) else str(v)}
    return error_response(422, jsonable_encoder(exc.errors(), custom_encoder=finite))


async def client_budget_error(request: Request, exc: ClientBudgetExhausted) -> JSONResponse:
    """Tope de nube del cliente agotado y sin cerebro local capaz (core/budget.py)."""
    return error_response(429, str(exc), "client_budget_exhausted")


async def internal_error(request: Request, exc: Exception) -> JSONResponse:
    """500 sin detalles. Starlette vuelve a lanzar la excepción después de responder, así que
    la traza la registra uvicorn; aquí solo queda qué petición falló, sin el mensaje."""
    logger.error(f"Error interno en {request.method} {request.url.path} ({type(exc).__name__})")
    return error_response(500, "Internal Server Error")


def install_error_handlers(app: FastAPI):
    app.add_exception_handler(StarletteHTTPException, http_error)
    app.add_exception_handler(RequestValidationError, validation_error)
    app.add_exception_handler(ClientBudgetExhausted, client_budget_error)
    app.add_exception_handler(Exception, internal_error)
