"""T-106: tope de cuerpo en toda escritura y fechas de tareas acotadas."""

import pytest

from tests.test_server import make_client, make_engine

# ---------------------------------------------------------------------- 9 y 10. límites


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", "/v1/users/u/tasks"),
        ("POST", "/v1/users/u/memories"),
        ("POST", "/v1/confirmations"),
        ("POST", "/v1/speech"),
        ("POST", "/v1/focus"),
        ("DELETE", "/v1/users/u/memories"),
        ("POST", "/v1/hands/notas/move"),
    ],
)
def test_toda_escritura_tiene_tope_de_cuerpo(tmp_path, method, path):
    with make_client(make_engine(tmp_path), limits={"max_json_kb": 1}) as client:
        assert client.request(method, path, content=b"x" * 2000).status_code == 413


def test_los_topes_propios_no_se_recortan(tmp_path):
    with make_client(make_engine(tmp_path), limits={"max_json_kb": 1}) as client:
        # Un archivo escrito por las manos (hasta 1 000 000 de caracteres, escapados en JSON)
        body = {"path": "a.txt", "content": "\U0001f600" * 200_000}
        assert client.post("/v1/hands/nada/write", json=body).status_code != 413
        r = client.post(
            "/v1/files", data={"session": "s", "user": "1"}, files={"file": ("x.exe", b"M" * 5000)}
        )
        assert r.status_code == 415  # Las subidas conservan su tope


@pytest.mark.parametrize("field", ["due_at", "remind_at"])
@pytest.mark.parametrize("value", ["Infinity", "-Infinity", "NaN", "1e400", "1.0", "1e20", "-5"])
def test_las_fechas_absurdas_son_422(tmp_path, field, value):
    engine = make_engine(tmp_path)
    with make_client(engine) as client:
        r = client.post(
            "/v1/users/u/tasks",
            content=f'{{"title":"x","{field}":{value}}}'.encode(),
            headers={"Content-Type": "application/json"},
        )
        assert r.status_code == 422, r.text
        assert engine.tasks.store.list("u") == []


def test_las_fechas_normales_siguen_valiendo(tmp_path):
    with make_client(make_engine(tmp_path)) as client:
        body = {"title": "x", "due_at": 1_900_000_000, "remind_at": 1_899_999_000.5}
        assert client.post("/v1/users/u/tasks", json=body).status_code == 200
