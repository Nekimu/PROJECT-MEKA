"""T-112 (H-E): la identidad de cada petición aguanta el candado del motor y los hilos."""

import asyncio

import httpx

from core import caller
from tests.fakes import FakeProvider
from tests.test_clientes_uso import body, build, token


class Slow(FakeProvider):
    async def chat(self, system, messages, *, vision=False):
        await asyncio.sleep(0.02)
        return await super().chat(system, messages, vision=vision)


def test_peticiones_simultaneas_tras_el_candado_no_se_mezclan(tmp_path, monkeypatch):
    monkeypatch.setattr("core.media.to_wav", lambda src, dest: dest.write_bytes(b"w"))
    claude = Slow("claude", "a", "b", "c", capabilities=("text",))
    app, engine, store = build(tmp_path, claude)
    headers = {name: token(store, name) for name in ("claude", "gemini", "otro")}
    seen = []
    engine.stt.transcribe = lambda path: seen.append(caller.current().name) or "hola"

    async def run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            return await asyncio.gather(
                client.post("/v1/chat", json=body("claude"), headers=headers["claude"]),
                client.post("/v1/chat", json=body("gemini"), headers=headers["gemini"]),
                client.post(
                    "/v1/voice",
                    data={"session": "remote:otro", "user": "me", "audio": "false"},
                    files={"file": ("a.ogg", b"x", "audio/ogg")},
                    headers=headers["otro"],
                ),
            )

    assert [r.status_code for r in asyncio.run(run())] == [200, 200, 200]
    assert seen == ["otro"]  # En el hilo de la transcripción
    assert sorted(r["client"] for r in engine.runs.recent()) == ["claude", "gemini", "otro"]
    assert set(engine.budget.status()["clients"]) == {"claude", "gemini", "otro"}
