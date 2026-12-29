"""`GET /v1/bootstrap` (T-127): mismas formas que las rutas sueltas, sin efectos y solo isla."""

import asyncio
import time

from tests.test_server import AUTH, REMOTE, make_client, make_engine

SAME = {
    "health": "/v1/health",
    "focus": "/v1/focus",
    "system": "/v1/system",
    "notifications": "/v1/system/notifications",
    "confirmations": "/v1/confirmations",
    "budget": "/v1/budget",
    "tasks": "/v1/users/me/tasks",
    "runs": "/v1/runs?limit=5&days=7",
    "backup": "/v1/backup/status",
}


def test_cada_parte_es_igual_que_su_ruta(tmp_path):
    engine = make_engine(tmp_path)
    engine.tasks.add("local", "regar", private=True)
    with make_client(engine) as client:
        body = client.get("/v1/bootstrap").json()
        for key, path in SAME.items():
            assert body[key] == client.get(path).json(), key
        proactive = client.get("/v1/proactive").json()
    assert set(body) == {*SAME, "proactive", "session", "contract_version", "errors"}
    assert set(body["proactive"]) == set(proactive)
    assert body["errors"] == {} and body["contract_version"] == body["health"]["contract"]
    assert body["session"] == {"name": "ws:pet", "private": False}


def test_sesion_elegida_y_privada(tmp_path):
    with make_client(make_engine(tmp_path)) as client:
        client.post("/v1/sessions/ws:otra/private")
        body = client.get("/v1/bootstrap", params={"session": "ws:otra"}).json()
    assert body["session"] == {"name": "ws:otra", "private": True}


def test_solo_el_token_completo(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto") as client:
        assert client.get("/v1/bootstrap").status_code == 401
        assert client.get("/v1/bootstrap", headers=REMOTE).status_code == 403
        assert client.get("/v1/bootstrap", headers=AUTH).status_code == 200


def test_no_tiene_efectos(tmp_path):
    engine = make_engine(tmp_path)
    engine.tasks.add("local", "llamar", remind_at=time.time() - 60)
    events = engine.bus.subscribe()
    with make_client(engine) as client:
        client.get("/v1/bootstrap")
        client.get("/v1/bootstrap")
        assert events.empty()
        assert engine.tasks.store.list("local")[0].reminded_at is None


def test_una_parte_que_falla_no_tumba_el_resto(tmp_path, monkeypatch):
    engine = make_engine(tmp_path)

    def broken():
        raise RuntimeError("secreto del usuario")

    monkeypatch.setattr(engine.budget, "status", broken)
    with make_client(engine) as client:
        response = client.get("/v1/bootstrap")
    body = response.json()
    assert response.status_code == 200 and "secreto del usuario" not in response.text
    assert body["errors"] == {"budget": "internal"} and "budget" not in body
    assert body["focus"]["active"] is False


def test_unas_copias_lentas_no_retrasan_el_resto(tmp_path):
    async def hung():
        await asyncio.sleep(30)

    with make_client(make_engine(tmp_path)) as client:
        client.app.state.backup.status.snapshot = hung
        start = time.monotonic()
        body = client.get("/v1/bootstrap").json()
    assert time.monotonic() - start < 3
    assert body["errors"] == {"backup": "timeout"} and "backup" not in body
    assert "health" in body
