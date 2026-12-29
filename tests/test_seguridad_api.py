"""Seguridad de la API: token siempre exigido, dos alcances (completo y remoto) y origins."""

import pytest
from starlette.websockets import WebSocketDisconnect

from core import tokens
from tests.test_server import AUTH, REMOTE, make_client, make_engine


def test_sin_token_o_con_uno_ajeno_es_401(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto") as client:
        assert client.get("/v1/health").status_code == 200  # Solo la salud es pública
        assert client.get("/v1/confirmations").status_code == 401
        assert client.get("/v1/persona").status_code == 401
        assert client.get("/v1/persona", headers={"Authorization": "Bearer x"}).status_code == 401
        assert client.get("/v1/persona", headers=REMOTE).status_code == 200


def test_token_remoto_no_ve_privados_aunque_los_pida(tmp_path):
    engine = make_engine(tmp_path)
    engine.remember("u", "dato publico")
    engine.remember("u", "dato secreto", private=True)
    engine.tasks.add("u", "tarea publica")
    engine.tasks.add("u", "tarea secreta", private=True)
    with make_client(engine, token="secreto") as client:
        for params in ({}, {"include_private": "true"}):
            facts = client.get("/v1/users/u/memories", params=params, headers=REMOTE).json()
            assert [m for m in facts["memories"] if "secreto" in str(m)] == []
            tasks = client.get("/v1/users/u/tasks", params=params, headers=REMOTE).json()
            assert [t["title"] for t in tasks["tasks"]] == ["tarea publica"]
        # El token completo sí los ve, y puede bajar su propio acceso
        full = client.get("/v1/users/u/tasks", headers=AUTH).json()["tasks"]
        assert len(full) == 2
        low = client.get("/v1/users/u/tasks?include_private=false", headers=AUTH).json()["tasks"]
        assert len(low) == 1
        assert "secreto" in str(client.get("/v1/users/u/memories", headers=AUTH).json())


def test_token_remoto_fuerza_include_private_false_en_las_manos(tmp_path):
    engine = make_engine(tmp_path)
    vistos = []
    engine.hands.list_folders = lambda include_private=True: vistos.append(include_private) or []
    with make_client(engine, token="secreto") as client:
        client.get("/v1/hands?include_private=true", headers=REMOTE)
        client.get("/v1/hands", headers=AUTH)
        client.get("/v1/hands?include_private=false", headers=AUTH)
    assert vistos == [False, True, False]


def test_token_remoto_no_aprueba_ni_lista_permisos(tmp_path):
    engine = make_engine(tmp_path)
    with make_client(engine, token="secreto") as client:
        assert client.get("/v1/confirmations", headers=REMOTE).status_code == 403
        answer = client.post("/v1/confirmations/abc", json={"approved": True}, headers=REMOTE)
        assert answer.status_code == 403
        # El completo sí: llega al 404 de «permiso no encontrado», no al 403
        assert client.get("/v1/confirmations", headers=AUTH).status_code == 200
        answer = client.post("/v1/confirmations/abc", json={"approved": True}, headers=AUTH)
        assert answer.status_code == 404
        # Pedir permiso (lo que hace el agente) sigue permitido al remoto
        ask = client.post("/v1/confirmations", json={"action": "x", "timeout": 1}, headers=REMOTE)
        assert ask.status_code == 200 and ask.json() == {"approved": False}


def test_websocket_remoto_es_de_solo_lectura(tmp_path):
    engine = make_engine(tmp_path)
    resueltos = []
    engine.confirmations.resolve = lambda *a, **k: resueltos.append(a) or True
    with make_client(engine, token="secreto") as client:
        with client.websocket_connect("/v1/events", subprotocols=["meka.token.remoto"]) as ws:
            ws.send_json({"type": "user.confirm", "data": {"id": "x", "approved": True}})
            engine.bus.publish("reminder.due", id=1, title="x", text="x", remote=True)
            assert ws.receive_json()["type"] == "reminder.due"
        with client.websocket_connect("/v1/events", headers=AUTH) as ws:
            ws.send_json({"type": "user.confirm", "data": {"id": "y", "approved": True}})
            client.post("/v1/events", json={"type": "budget.low"}, headers=AUTH)
            assert ws.receive_json()["type"] == "budget.low"
        with pytest.raises(WebSocketDisconnect), client.websocket_connect("/v1/events") as ws:
            ws.receive_json()
    assert [a[0] for a in resueltos] == ["y"]


def test_origenes_estrictos(tmp_path):
    server = {
        "strict_origins": True,
        "port": 8765,
        "allowed_origins": ["https://app.example.invalid"],
    }
    with make_client(make_engine(tmp_path), **server) as client:

        def status(origin):
            return client.get("/v1/health", headers={"Origin": origin}).status_code

        assert status("http://127.0.0.1:5555") == 403
        assert status("http://localhost:3000") == 403
        assert status("http://127.0.0.1:8765") == 200  # El propio Core
        assert status("http://localhost:8765") == 200
        assert status("tauri://localhost") == 200
        assert status("http://tauri.localhost") == 200
        assert status("https://app.example.invalid") == 200
        assert status("https://malicioso.example.invalid") == 403


def test_origenes_transitorios_aceptan_cualquier_puerto_local(tmp_path):
    with make_client(make_engine(tmp_path), strict_origins=False) as client:
        assert (
            client.get("/v1/health", headers={"Origin": "http://127.0.0.1:5555"}).status_code == 200
        )


def test_el_token_se_genera_y_se_persiste(tmp_path):
    config = {"server": {}}
    full, remote = tokens.api_tokens(config, tmp_path)
    assert len(full) >= 40 and len(remote) >= 40 and full != remote
    assert (tmp_path / "api_token").read_text(encoding="utf-8") == full
    assert (tmp_path / "api_token_remote").read_text(encoding="utf-8") == remote
    assert tokens.api_tokens(config, tmp_path) == (full, remote)  # Se reutiliza


def test_env_tiene_prioridad_y_no_se_crean_archivos(tmp_path):
    config = {"server": {"token": "uno", "remote_token": "dos"}}
    assert tokens.api_tokens(config, tmp_path) == ("uno", "dos")
    assert list(tmp_path.iterdir()) == []
    with pytest.raises(tokens.TokenError):
        tokens.api_tokens({"server": {"token": "a", "remote_token": "a"}}, tmp_path)


def test_el_cliente_interno_usa_el_token_remoto(tmp_path):
    from channels.client import CoreClient

    config = {"server": {"token": "completo", "remote_token": "remoto"}}
    assert CoreClient.from_config(config).token == "remoto"
    assert CoreClient.from_config(config, scope="full").token == "completo"
    assert tokens.hint("abcdefghijkl") == "…ijkl"
