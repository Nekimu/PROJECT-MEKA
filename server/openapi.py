"""Lo que `/openapi.json` añade a lo que genera FastAPI: el token Bearer y la forma de los
errores (`server/errors.py`). Solo documenta: no cambia peticiones ni respuestas."""

from fastapi import FastAPI

from server.errors import CODES
from server.routes.contract import rest_routes

_CODE = {"type": "string", "description": "Código estable: " + ", ".join(CODES)}
ERROR_SCHEMA = {
    "title": "Error",
    "type": "object",
    "properties": {
        "detail": {
            "anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "object"}}],
            "description": "Texto del error; en la validación (422), la lista de problemas",
        },
        "code": _CODE,
    },
    "required": ["detail", "code"],
}
_ERROR_RESPONSE = {
    "description": "Error",
    "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Error"}}},
}


def _document(schema: dict) -> dict:
    """Completa el esquema en el sitio (se puede repetir sin duplicar nada)."""
    components = schema.setdefault("components", {})
    components["securitySchemes"] = {"bearer": {"type": "http", "scheme": "bearer"}}
    schemas = components.setdefault("schemas", {})
    schemas["Error"] = ERROR_SCHEMA
    validation = schemas.get("HTTPValidationError")
    if validation:
        validation["properties"]["code"] = _CODE
        validation["required"] = ["detail", "code"]
    with_token = {(r["method"], r["path"]) for r in rest_routes() if r["auth"]}
    for path, operations in schema.get("paths", {}).items():
        for method, operation in operations.items():
            operation["responses"]["default"] = _ERROR_RESPONSE
            if (method.upper(), path) in with_token:
                operation["security"] = [{"bearer": []}]
    return schema


def install_openapi(app: FastAPI):
    generate = app.openapi

    def openapi() -> dict:
        return _document(generate())

    app.openapi = openapi
