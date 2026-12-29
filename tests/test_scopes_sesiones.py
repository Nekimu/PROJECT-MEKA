"""T-110: sesiones y usuario de cada cliente, `/v1/client/me`, revocación y registros."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from tests.test_scopes import ALL, OWNER, SECOND, bearer, make_app, record, token_for
from tests.test_server import AUTH, REMOTE

# ---------------------------------------------------------------------- sesiones y usuario


def chat(client, headers, session, user="me"):
    body = {"session": session, "user": user, "text": "hola"}
    return client.post("/v1/chat", json=body, headers=headers)


@pytest.mark.parametrize(
    ("name", "allowed", "denied"),
    [
        (
            "gemini",
            ["remote:gemini", "remote:gemini:2"],
            ["remote:claude", "remote:gemini2", "remote:gemini:", "telegram:1", "ws:pet", "mcp"],
        ),
        ("telegram", ["telegram:1", "telegram:-100"], ["telegram:", "remote:telegram", "mcp"]),
    ],
)
def test_cada_cliente_solo_entra_en_sus_sesiones(tmp_path, name, allowed, denied):
    app, engine, store = make_app(tmp_path)
    calls = record(engine, "chat", [])
    record(engine, "voice", ("x", []))
    record(engine, "analyze_file", [])
    with TestClient(app) as client:
        headers = token_for(store, name)
        for session in allowed:
            assert chat(client, headers, session).status_code == 200, session
            assert client.get(f"/v1/sessions/{session}", headers=headers).status_code == 200
        for session in denied:
            data = {"session": session, "user": "me"}
            codes = [
                chat(client, headers, session),
                client.post("/v1/voice", data=data, files={"file": ("v.ogg", b"O")},
                            headers=headers),
                client.post("/v1/files", data=data, files={"file": ("a.txt", b"x")},
                            headers=headers),
                client.get(f"/v1/sessions/{session}", headers=headers),
                client.post(f"/v1/sessions/{session}/private", headers=headers),
                client.post(f"/v1/sessions/{session}/reset", headers=headers),
            ]  # fmt: skip
            assert [r.status_code for r in codes] == [403] * 6, session
    assert [c[0] for c in calls] == allowed


@pytest.mark.parametrize(
    ("name", "users", "denied"),
    [
        ("claude", ["me", "local", OWNER], [SECOND, "999"]),
        ("telegram", ["me", OWNER, SECOND], ["999"]),
    ],
)
def test_usuario_solo_el_dueno_salvo_telegram(tmp_path, name, users, denied):
    app, engine, store = make_app(tmp_path)
    session = "telegram:1" if name == "telegram" else f"remote:{name}"
    calls = record(engine, "chat", [])
    voice = record(engine, "voice", ("x", []))
    files = record(engine, "analyze_file", [])
    with TestClient(app) as client:
        headers = token_for(store, name)
        for user in users + denied:
            status = 403 if user in denied else 200
            data = {"session": session, "user": user}
            codes = [
                chat(client, headers, session, user),
                client.post("/v1/voice", data=data, files={"file": ("v.ogg", b"O")},
                            headers=headers),
                client.post("/v1/files", data=data, files={"file": ("a.txt", b"x")},
                            headers=headers),
                client.get(f"/v1/users/{user}/memories", headers=headers),
                client.post(f"/v1/users/{user}/memories", json={"fact": f"f{user}"},
                            headers=headers),
                client.get(f"/v1/users/{user}/tasks", headers=headers),
                client.post(f"/v1/users/{user}/tasks", json={"title": "t"}, headers=headers),
            ]  # fmt: skip
            assert [r.status_code for r in codes] == [status] * 7, user
        # «me» y «local» llegan al núcleo como el dueño, también en la memoria
        seen = [c[1] for c in calls] + [c[1] for c in voice] + [c[1] for c in files]
        assert not {"me", "local"} & set(seen)
        assert "fme" in engine.memories(OWNER) and not engine.memories("me")


def test_bot_publico_sin_lista_admite_sus_ids_numericos(tmp_path):
    app, _, store = make_app(tmp_path, telegram={"allow_everyone": True, "allowed_user_ids": []})
    with TestClient(app) as client:
        headers = token_for(store, "telegram")
        assert client.get("/v1/users/555/tasks", headers=headers).status_code == 200
        assert client.get("/v1/users/otro/tasks", headers=headers).status_code == 403


def test_borrar_memoria_pide_permiso_en_la_isla(tmp_path):
    app, engine, store = make_app(tmp_path)
    preguntas = record(engine.confirmations, "ask", False)
    with TestClient(app) as client:
        r = client.delete("/v1/users/me/memories", headers=token_for(store, "claude"))
        assert r.status_code == 403 and preguntas


# ---------------------------------------------------------------------- /v1/client/me y tokens


def test_client_me_segun_el_token(tmp_path):
    app, _, store = make_app(tmp_path)
    with TestClient(app) as client:
        me = lambda h: client.get("/v1/client/me", headers=h).json()  # noqa: E731
        assert me(token_for(store, "claude", ["chat", "estado"])) == {
            "name": "claude",
            "scopes": ["base", "chat", "estado"],
            "session": "remote:claude",
        }
        assert me(token_for(store, "telegram"))["session"] == "telegram:mcp"
        assert me(REMOTE) == {"name": "remoto", "scopes": ALL, "session": "mcp"}
        assert me(AUTH) == {"name": "local", "scopes": ALL, "session": None}


def test_revocar_da_401_en_rest_y_ws(tmp_path):
    app, _, store = make_app(tmp_path)
    token = store.create("claude", ALL)[1]
    with TestClient(app) as client:
        assert client.get("/v1/persona", headers=bearer(token)).status_code == 200
        store.revoke("claude")
        store.revoke("remoto")
        for headers in (bearer(token), REMOTE):
            r = client.get("/v1/persona", headers=headers)
            assert (r.status_code, r.json()["code"]) == (401, "unauthorized")
            assert token not in r.text
            assert "persona" not in client.get("/v1/health", headers=headers).json()
            with (
                pytest.raises(WebSocketDisconnect),
                client.websocket_connect("/v1/events", headers=headers) as ws,
            ):
                ws.receive_json()
        assert client.get("/v1/persona", headers=AUTH).status_code == 200
        store.restore("remoto")
        assert client.get("/v1/persona", headers=REMOTE).status_code == 200


def test_clients_json_corrupto_cierra_clientes_y_heredado(tmp_path):
    app, _, store = make_app(tmp_path)
    headers = token_for(store, "claude")
    store.path.write_text("{roto", encoding="utf-8")
    with TestClient(app) as client:
        assert client.get("/v1/persona", headers=headers).status_code == 401
        assert client.get("/v1/persona", headers=REMOTE).status_code == 401
        assert client.get("/v1/persona", headers=AUTH).status_code == 200


def test_los_logs_nombran_al_cliente_sin_el_token(tmp_path, caplog):
    app, _, store = make_app(tmp_path)
    token = store.create("claude", ["chat"])[1]
    with TestClient(app) as client:
        client.get("/v1/users/me/tasks", headers=bearer(token))
        client.get("/v1/sessions/telegram:1", headers=bearer(token))
    assert "claude" in caplog.text and token not in caplog.text


def test_el_limite_de_ritmo_del_cliente_no_gasta_el_del_heredado(tmp_path):
    app, _, store = make_app(tmp_path, limits={"rate_per_min_remote": 1})
    with TestClient(app) as client:
        path = "/v1/sessions/remote:claude/private"
        assert client.post(path, headers=token_for(store, "claude")).status_code == 200
        assert client.post("/v1/sessions/mcp/private", headers=REMOTE).status_code == 200
