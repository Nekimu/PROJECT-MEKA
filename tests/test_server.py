"""MEKA Core de extremo a extremo: motor real con modelos simulados, servidor y cliente."""

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from ai.providers.ollama import OllamaProvider
from ai.service import AIService
from channels.client import CoreClient
from core.config import core_url, default_user
from core.engine import MekaEngine
from core.memory import MemoryStore
from core.persona import load_persona
from server.app import ConfigError, create_app, server_token
from tests.fakes import FakeClient, FakeSTT, FakeTTS

PERSONA = load_persona("dva")


def make_engine(tmp_path, *replies, broadcast=True):
    config = {
        "paths": {"temp_dir": str(tmp_path / "temp")},
        "server": {"broadcast_messages": broadcast},
    }
    memory = MemoryStore(tmp_path / "meka.db")
    ai = AIService(
        config,
        memory=memory,
        persona=PERSONA,
        providers={"ollama": OllamaProvider({}, client=FakeClient(*replies))},
    )
    return MekaEngine(
        config,
        persona=PERSONA,
        memory=memory,
        ai=ai,
        stt=FakeSTT(),
        tts=FakeTTS(tmp_path),
    )


AUTH = {"Authorization": "Bearer secreto"}
REMOTE = {"Authorization": "Bearer remoto"}


def make_client(engine, token=None, **server):
    """Sin `token`, el cliente ya lleva el token completo (la isla); con `token`, va sin cabecera
    para probar la autenticación."""
    config = {
        "server": {
            "token": token or "secreto",
            "remote_token": "remoto",
            "allowed_hosts": ["testserver"],
            **server,
        }
    }
    client = TestClient(create_app(config, engine, startup_checks=False))
    if token is None:
        client.headers.update(AUTH)
    return client


# ---------------------------------------------------------------------- seguridad


def test_el_token_siempre_existe_y_env_tiene_prioridad():
    generado = server_token({"server": {"host": "0.0.0.0"}})
    assert len(generado) >= 40
    assert server_token({"server": {"host": "0.0.0.0", "token": "x"}}) == "x"
    with pytest.raises(ConfigError):
        server_token({"server": {"token": "igual", "remote_token": "igual"}})


def test_health_is_public_but_the_rest_needs_token(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto") as client:
        assert client.get("/v1/health", headers=AUTH).json()["persona"] == "dva"
        assert client.get("/v1/persona").status_code == 401
        assert (
            client.get("/v1/persona", headers={"Authorization": "Bearer otro"}).status_code == 401
        )
        persona = client.get("/v1/persona", headers=AUTH).json()
        assert persona["name"] == PERSONA.name
        assert "prompt" not in persona  # La personalidad no sale del núcleo


def test_foreign_websites_are_rejected(tmp_path):
    with make_client(make_engine(tmp_path), allowed_origins=["https://mi-app.example"]) as client:
        assert (
            client.get("/v1/health", headers={"Origin": "https://malicioso.example"}).status_code
            == 403
        )
        assert (  # Estrictos por defecto: otro puerto local no es la isla
            client.get("/v1/health", headers={"Origin": "http://localhost:5173"}).status_code == 403
        )
        assert (
            client.get("/v1/health", headers={"Origin": "http://localhost:8766"}).status_code == 200
        )
        assert client.get("/v1/health", headers={"Origin": "tauri://localhost"}).status_code == 200
        assert (
            client.get("/v1/health", headers={"Origin": "https://mi-app.example"}).status_code
            == 200
        )


def test_the_pet_can_read_the_api_from_its_own_port(tmp_path):
    """La app de Go sirve la mascota en 127.0.0.1:<puerto>: otro origen para el navegador."""
    pet = "http://127.0.0.1:8766"
    with make_client(make_engine(tmp_path)) as client:
        response = client.get("/v1/system", headers={"Origin": pet})
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == pet
        preflight = client.options(
            "/v1/system/media",
            headers={
                "Origin": pet,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization, content-type",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers["access-control-allow-origin"] == pet
        # Una web ajena no recibe permiso de lectura, ni siquiera en la consulta previa
        foreign = client.options(
            "/v1/system/media",
            headers={
                "Origin": "https://malicioso.example",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert foreign.status_code == 403
        assert "access-control-allow-origin" not in foreign.headers


# ---------------------------------------------------------------------- conversación


def test_chat_returns_replies_and_audio(tmp_path):
    engine = make_engine(tmp_path, "¡Hola! [AUDIO] --- ¿Jugamos? [STICKER]")
    with make_client(engine) as client:
        replies = client.post(
            "/v1/chat", json={"session": "telegram:1", "user": "1", "text": "hola"}
        ).json()["replies"]
        assert [r["text"] for r in replies] == ["¡Hola!", "¿Jugamos?"]
        assert replies[1]["sticker"] and not replies[1]["audio"]
        assert engine.tts.released == 1  # Se libera una sola vez por tanda

        audio = client.get(f"/v1/audio/{replies[0]['audio']}")
        assert audio.status_code == 200 and audio.content.startswith(b"OggS")
        # Un audio se entrega una sola vez
        assert client.get(f"/v1/audio/{replies[0]['audio']}").status_code == 404


def test_chat_without_audio_does_not_touch_tts(tmp_path):
    engine = make_engine(tmp_path, "Hola [AUDIO]")
    with make_client(engine) as client:
        body = {"session": "s", "user": "1", "text": "hola", "audio": False}
        replies = client.post("/v1/chat", json=body).json()["replies"]
    assert replies[0]["audio"] is None and engine.tts.generated == []


def test_voice_is_transcribed_and_answered(tmp_path):
    engine = make_engine(tmp_path, "Te escuché")
    with make_client(engine) as client:
        response = client.post(
            "/v1/voice",
            data={"session": "s", "user": "1", "audio": "false"},
            files={"file": ("voz.ogg", b"OggS...")},
        ).json()
    assert response["transcription"] == "hola desde la voz"
    assert response["replies"][0]["text"] == "Te escuché"
    assert engine.stt.released == 1
    assert not any(engine.uploads_dir.iterdir())  # La subida se borra


def test_documents_are_analyzed_and_unknown_types_rejected(tmp_path):
    engine = make_engine(tmp_path, "Es una lista de la compra (con IVA)")
    with make_client(engine, max_upload_mb=1) as client:
        response = client.post(
            "/v1/files",
            data={"session": "s", "user": "1"},
            files={"file": ("lista.txt", b"leche, pan")},
        )
        assert response.json()["replies"][0]["text"] == "Es una lista de la compra (con IVA)"
        prompt = engine.ai.providers["ollama"].client.calls[0]["messages"][-1]["content"]
        assert "leche, pan" in prompt and "lista.txt" in prompt

        assert (
            client.post(
                "/v1/files", data={"session": "s", "user": "1"}, files={"file": ("x.exe", b"MZ")}
            ).status_code
            == 415
        )
        big = b"x" * (1024 * 1024 + 1)
        assert (
            client.post(
                "/v1/files", data={"session": "s", "user": "1"}, files={"file": ("a.txt", big)}
            ).status_code
            == 413
        )


def test_memories_and_reset(tmp_path):
    engine = make_engine(tmp_path, "Anotado", "Hola de nuevo")
    with make_client(engine) as client:
        client.post(
            "/v1/chat",
            json={"session": "s", "user": "7", "text": "Recuerda esto: me gusta el ramen"},
        )
        assert client.get("/v1/users/7/memories").json() == {"memories": ["me gusta el ramen"]}
        assert client.post("/v1/users/7/memories", json={"fact": "juego Overwatch"}).json() == {
            "added": True
        }
        assert client.get("/v1/users/8/memories").json() == {"memories": []}  # Aislada por usuario
        found = client.get("/v1/users/7/memories", params={"q": "¿recuerdas el ramen?"}).json()
        assert found == {"memories": ["me gusta el ramen"]}

        assert client.post("/v1/sessions/s/reset").status_code == 204
        assert engine.ai.history.get("s") == []
        assert client.delete("/v1/users/7/memories").json() == {"removed": 2}


def test_remote_token_can_raise_privacy_but_not_lower_it(tmp_path):
    """T-032: Telegram (token remoto) puede pasar a privado; salir exige reiniciar la sesión."""
    engine = make_engine(tmp_path, "uno", "dos")
    with make_client(engine) as client:
        assert client.get("/v1/sessions/telegram:1", headers=REMOTE).json()["private"] is False
        first = client.post("/v1/sessions/telegram:1/private", headers=REMOTE).json()
        assert first == {"session": "telegram:1", "private": True, "was_private": False}
        assert client.post("/v1/sessions/telegram:1/private", headers=REMOTE).json()["was_private"]
        assert engine.ai.history.is_private("telegram:1")
        assert client.get("/v1/sessions/telegram:2", headers=REMOTE).json()["private"] is False
        assert client.post("/v1/sessions/telegram:1/reset", headers=REMOTE).status_code == 204
        assert not engine.ai.history.is_private("telegram:1")
        assert (
            client.post(
                "/v1/sessions/x/private", headers={"Authorization": "Bearer mal"}
            ).status_code
            == 401
        )


# ---------------------------------------------------------------------- eventos


def test_websocket_receives_events_and_chats(tmp_path):
    engine = make_engine(tmp_path, "¡Hola, mascota!")
    with make_client(engine) as client, client.websocket_connect("/v1/events") as ws:
        ws.send_json({"type": "client.hello", "data": {"client": "pet", "skin": "meka"}})

        accepted = client.post(
            "/v1/events", json={"type": "agent.working", "data": {"task": "Ordenar"}}
        )
        assert accepted.status_code == 202 and accepted.json()["delivered"] == 1
        assert ws.receive_json() == {"type": "agent.working", "data": {"task": "Ordenar"}}

        ws.send_json({"type": "user.message", "data": {"text": "hola"}})
        assert ws.receive_json() == {"type": "emotion", "data": {"emotion": "thinking"}}
        assert ws.receive_json() == {
            "type": "message",
            "data": {"text": "¡Hola, mascota!", "emotion": "happy", "private": False},
        }


def test_invalid_events_are_rejected(tmp_path):
    with make_client(make_engine(tmp_path)) as client:
        assert client.post("/v1/events", json={"type": "borrar.todo"}).status_code == 422
        bad = {"type": "emotion", "data": {"emotion": "furiosa"}}
        assert client.post("/v1/events", json=bad).status_code == 422


def test_websocket_requires_token(tmp_path):
    from starlette.websockets import WebSocketDisconnect

    with make_client(make_engine(tmp_path), token="secreto") as client:
        with pytest.raises(WebSocketDisconnect), client.websocket_connect("/v1/events") as ws:
            ws.receive_json()
        with client.websocket_connect("/v1/events", subprotocols=["meka.token.secreto"]) as ws:
            client.post("/v1/events", json={"type": "budget.low"}, headers=AUTH)
            assert ws.receive_json()["type"] == "budget.low"


# ---------------------------------------------------------------------- cliente


def test_core_client_talks_to_the_server(tmp_path):
    """El mismo CoreClient que usan Telegram y MCP, contra la app ASGI real."""
    engine = make_engine(tmp_path, "¡GG! [AUDIO]")
    app = create_app(
        {"server": {"token": "secreto", "remote_token": "remoto", "allowed_hosts": ["meka"]}},
        engine,
        startup_checks=False,
    )

    async def scenario():
        core = CoreClient("http://meka", "secreto", transport=httpx.ASGITransport(app=app))
        try:
            persona = await core.wait_ready(attempts=1)
            replies = await core.chat("telegram:1", "1", "hola")
            audio = await core.audio(replies[0]["audio"])
            added = await core.remember("1", "main D.Va")
            facts = await core.memories("1")
            removed = await core.forget("1")
            await core.reset("telegram:1")
            return persona, replies, audio, added, facts, removed
        finally:
            await core.close()

    persona, replies, audio, added, facts, removed = asyncio.run(scenario())
    assert persona.name == PERSONA.name and persona.line("reset")
    assert replies[0]["text"] == "¡GG!" and audio.startswith(b"OggS")
    assert (added, facts, removed) == (True, ["main D.Va"], 1)


def test_core_url_and_default_user():
    assert core_url({}) == "http://127.0.0.1:8765"
    assert core_url({"server": {"host": "0.0.0.0", "port": 9000}}) == "http://127.0.0.1:9000"
    assert core_url({"server": {"url": "http://pc.tailnet:8765/"}}) == "http://pc.tailnet:8765"
    assert default_user({"telegram": {"allowed_user_ids": [42, 7]}}) == "42"
    assert default_user({}) == "local"


def test_events_from_sync_routes_reach_the_websocket_at_once(tmp_path):
    """Las rutas `def` corren en otro hilo: sus eventos deben despertar al bucle (no a los 5 s)."""
    import threading
    import time

    from core.events import EventBus

    async def scenario():
        bus = EventBus()
        queue = bus.subscribe()
        threading.Timer(0.1, lambda: bus.publish("emotion", emotion="happy")).start()
        start = time.perf_counter()
        message = await asyncio.wait_for(queue.get(), 5)
        return message, time.perf_counter() - start

    message, elapsed = asyncio.run(scenario())
    assert message["type"] == "emotion" and elapsed < 1.0


def test_confirmation_answered_from_another_thread(tmp_path):
    import threading

    from core.confirmations import ConfirmationRegistry
    from core.events import EventBus

    async def scenario():
        registry = ConfirmationRegistry(EventBus(), 5)
        ask = asyncio.create_task(registry.ask("borrar algo"))
        await asyncio.sleep(0.05)
        (pending,) = registry.pending()
        threading.Thread(target=registry.resolve, args=(pending["id"], True)).start()
        return await asyncio.wait_for(ask, 2)

    assert asyncio.run(scenario()) is True


def test_a_failing_message_does_not_close_the_island(tmp_path):
    engine = make_engine(tmp_path)

    async def broken(action):
        raise OSError("la sesión de música desapareció")

    engine.system.media_control = broken
    with make_client(engine) as client, client.websocket_connect("/v1/events") as ws:
        ws.send_json({"type": "user.focus", "data": "no es un objeto"})
        ws.send_json({"type": "user.media", "data": {"action": "play_pause"}})
        ws.send_json({"type": "user.focus", "data": {"action": "start", "minutes": 5}})
        # La conexión sigue viva: el evento de concentración llega
        assert any(ws.receive_json()["type"] == "focus.started" for _ in range(5))
        ws.send_json({"type": "user.focus", "data": {"action": "stop"}})


def test_chat_does_not_block_permission_answers(tmp_path):
    """Mientras el cerebro piensa, la isla puede aprobar un permiso por el mismo WebSocket."""
    engine = make_engine(tmp_path)
    started = []

    async def slow_chat(*args, **kwargs):
        started.append(True)
        await asyncio.sleep(30)
        return []

    engine.chat = slow_chat
    resolved = []
    engine.confirmations.resolve = lambda cid, approved, by: (
        resolved.append((cid, approved)) or True
    )
    with make_client(engine) as client, client.websocket_connect("/v1/events") as ws:
        ws.send_json({"type": "user.message", "data": {"text": "piensa mucho"}})
        ws.send_json({"type": "user.confirm", "data": {"id": "abc", "approved": True}})
        ws.send_json({"type": "user.focus", "data": {"action": "start", "minutes": 5}})
        assert any(ws.receive_json()["type"] == "focus.started" for _ in range(5))
        ws.send_json({"type": "user.focus", "data": {"action": "stop"}})
    assert started and resolved == [("abc", True)]


def test_dns_rebinding_is_blocked_on_a_local_server(tmp_path):
    """Una web externa que apunta su dominio a 127.0.0.1 no puede leer la API."""
    with make_client(make_engine(tmp_path)) as client:
        assert client.get("/v1/health", headers={"Host": "127.0.0.1:8765"}).status_code == 200
        assert client.get("/v1/health", headers={"Host": "localhost"}).status_code == 200
        assert client.get("/v1/health", headers={"Host": "[::1]:8765"}).status_code == 200
        evil = client.get("/v1/system", headers={"Host": "atacante.example:8765"})
        assert evil.status_code == 403
    # Escuchando fuera de este equipo, el Host no importa (p. ej. Tailscale): manda el token
    with make_client(make_engine(tmp_path / "b"), host="0.0.0.0") as client:
        assert client.get("/v1/health", headers={"Host": "mi-pc.tail.ts.net"}).status_code == 200
