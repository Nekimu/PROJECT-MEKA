"""H-B: todo error HTTP lleva `code` junto al `detail` de siempre, y OpenAPI declara Bearer."""

import logging

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from server.errors import ApiError, code_for
from server.routes.contract import rest_routes
from tests.test_server import AUTH, REMOTE, make_client, make_engine


@pytest.fixture
def client(tmp_path):
    with make_client(make_engine(tmp_path), limits={"max_json_kb": 1}) as c:
        yield c


def add_route(client, path, error):
    def boom():
        raise error

    client.app.add_api_route(path, boom)


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (400, "invalid_request"),
        (401, "unauthorized"),
        (403, "forbidden"),
        (404, "not_found"),
        (405, "invalid_request"),
        (409, "conflict"),
        (413, "body_too_large"),
        (415, "unsupported_type"),
        (422, "invalid_request"),
        (429, "rate_limited"),
        (500, "internal"),
        (503, "internal"),
    ],
)
def test_codigo_por_estado(status, code):
    assert code_for(status) == code


def test_http_exception_conserva_detail_y_cabeceras(client):
    add_route(client, "/x", HTTPException(429, "Espera", headers={"Retry-After": "7"}))
    response = client.get("/x")
    assert response.status_code == 429 and response.headers["Retry-After"] == "7"
    assert response.json() == {"detail": "Espera", "code": "rate_limited"}


def test_codigo_concreto_con_api_error(client):
    add_route(client, "/x", ApiError(403, "Falta un permiso", code="scope_missing"))
    response = client.get("/x")
    assert response.status_code == 403
    assert response.json() == {"detail": "Falta un permiso", "code": "scope_missing"}


def test_api_error_sin_codigo_usa_el_del_estado(client):
    add_route(client, "/x", ApiError(429, "Tope", headers={"Retry-After": "3"}))
    response = client.get("/x")
    assert response.headers["Retry-After"] == "3"
    assert response.json() == {"detail": "Tope", "code": "rate_limited"}


def test_estado_sin_cuerpo_sigue_vacio(client):
    add_route(client, "/x", HTTPException(304))
    response = client.get("/x")
    assert response.status_code == 304 and response.content == b""


def test_sin_token(client):
    response = client.get("/v1/persona", headers={"Authorization": "Bearer otro"})
    assert response.json() == {"detail": "Token inválido o ausente", "code": "unauthorized"}


def test_remoto_sin_permiso(client):
    response = client.get("/v1/budget", headers=REMOTE)
    assert response.json() == {
        "detail": "Este token no tiene permiso para esto",
        "code": "forbidden",
    }


def test_ruta_inexistente_y_metodo_no_admitido(client):
    missing = client.get("/no-existe")
    assert missing.status_code == 404
    assert missing.json() == {"detail": "Not Found", "code": "not_found"}
    method = client.delete("/v1/health")
    # FastAPI 0.170 responde también a HEAD en las rutas GET
    allowed = set(method.headers["Allow"].split(", "))
    assert method.status_code == 405 and {"GET"} <= allowed <= {"GET", "HEAD"}
    assert method.json() == {"detail": "Method Not Allowed", "code": "invalid_request"}


def test_head_no_se_salta_los_permisos(client):
    """403 con el FastAPI que atiende HEAD; 405 con los anteriores. Nunca 200."""
    for path in ("/v1/system", "/v1/agent", "/v1/confirmations"):
        assert client.head(path, headers=REMOTE).status_code in (403, 405), path


def test_validacion_sin_infinitos(client):
    response = client.post(
        "/v1/confirmations",
        content=b'{"action": "a", "timeout": Infinity}',
        headers={**AUTH, "Content-Type": "application/json"},
    )
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "invalid_request"
    assert body["detail"][0]["input"] == "inf"


@pytest.mark.parametrize("chunked", [False, True])
def test_cuerpo_demasiado_grande(client, chunked):
    data = b"x" * 4096
    response = client.post(
        "/v1/chat",
        content=iter([data]) if chunked else data,
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json() == {"detail": "Cuerpo demasiado grande", "code": "body_too_large"}


@pytest.mark.parametrize(
    "headers", [{"Origin": "https://malicioso.example.invalid"}, {"Host": "ajeno.invalid"}]
)
def test_origen_o_host_ajeno(client, headers):
    response = client.get("/v1/health", headers=headers)
    assert response.status_code == 403
    assert response.json() == {"detail": "Origen no permitido", "code": "forbidden"}


def test_500_no_filtra_nada_y_queda_registrado(client, caplog, monkeypatch):
    add_route(client, "/x", RuntimeError("clave-secreta-en-el-mensaje"))
    monkeypatch.setattr(logging.getLogger("meka"), "propagate", True)
    silent = TestClient(client.app, raise_server_exceptions=False)
    with caplog.at_level(logging.ERROR, logger="meka.Server"):
        response = silent.get("/x")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal Server Error", "code": "internal"}
    assert "GET /x" in caplog.text and "RuntimeError" in caplog.text
    assert "clave-secreta" not in caplog.text


def test_500_sigue_propagando_la_excepcion(client):
    add_route(client, "/x", RuntimeError("fallo"))
    with pytest.raises(RuntimeError, match="fallo"):
        client.get("/x")


def test_openapi_declara_bearer_solo_donde_hay_token(client):
    schema = client.get("/openapi.json").json()
    assert schema["components"]["securitySchemes"]["bearer"]["type"] == "http"
    assert schema["components"]["securitySchemes"]["bearer"]["scheme"] == "bearer"
    assert "security" not in schema
    declared = {
        (method.upper(), path): operation.get("security")
        for path, operations in schema["paths"].items()
        for method, operation in operations.items()
    }
    expected = {
        (r["method"], r["path"]): [{"bearer": []}] if r["auth"] else None
        for r in rest_routes()
        if r["method"] != "WEBSOCKET"
    }
    assert declared == expected
    assert declared["GET", "/v1/health"] is None and declared["GET", "/v1/contract"] is None


def test_openapi_documenta_el_esquema_de_error(client):
    schema = client.get("/openapi.json").json()
    schemas = schema["components"]["schemas"]
    assert set(schemas["Error"]["required"]) == {"detail", "code"}
    assert "code" in schemas["HTTPValidationError"]["properties"]
    ref = {"$ref": "#/components/schemas/Error"}
    for operations in schema["paths"].values():
        for operation in operations.values():
            assert operation["responses"]["default"]["content"]["application/json"]["schema"] == ref
    assert client.get("/openapi.json").json() == schema  # Estable entre llamadas
