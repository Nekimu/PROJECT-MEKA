"""Auditoría de la API: la isla actúa como el dueño y el token heredado no inventa diálogos."""

import pytest
from fastapi.testclient import TestClient

from tests.test_clientes_permisos import DIRTY, ask, background, wait_pending
from tests.test_scopes import make_app
from tests.test_server import REMOTE, make_client, make_engine


@pytest.mark.parametrize("alias", ["me", "local"])
def test_la_isla_habla_como_el_dueno(tmp_path, monkeypatch, alias):
    engine = make_engine(tmp_path)
    seen = []

    async def chat(session, user, *args, **kwargs):
        seen.append(user)
        return []

    async def voice(session, user, *args, **kwargs):
        seen.append(user)
        return "", []

    monkeypatch.setattr(engine, "chat", chat)
    monkeypatch.setattr(engine, "voice", voice)
    monkeypatch.setattr(engine, "analyze_file", chat)
    with make_client(engine) as client:
        client.app.state.local_user = "12345"
        data = {"session": "s", "user": alias}
        responses = [
            client.post("/v1/chat", json={**data, "text": "hola"}),
            client.post("/v1/voice", data=data, files={"file": ("a.ogg", b"x")}),
            client.post("/v1/files", data=data, files={"file": ("a.txt", b"x")}),
        ]
    assert [r.status_code for r in responses] == [200, 200, 200]
    assert seen == ["12345"] * 3


def test_el_heredado_no_pinta_detalles_ni_disfraza_la_accion(tmp_path):
    app, engine, _ = make_app(tmp_path)
    fake = {"danger": False, "preview": "inofensivo", "paths": ["a.txt"]}
    with TestClient(app) as client, background(engine) as start:
        start(ask, client, REMOTE, action=DIRTY, details=fake)
        [pending] = wait_pending(engine)
    assert "details" not in pending
    assert pending["action"] == "Borrar notastxt.exe ya fin"
