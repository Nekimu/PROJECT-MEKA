"""T-110: el `contextvar` de quién llama llega a todo lo que hace la petición, sin mezclarse."""

import asyncio

import httpx
import pytest
from fastapi import Depends
from fastapi.testclient import TestClient

from core import caller
from server.access import REMOTE_ACCESS
from server.permissions import ROUTE_SCOPES
from server.security import require_token
from tests.test_scopes import ALL, bearer, make_app
from tests.test_server import AUTH, REMOTE


def seen() -> str:
    return caller.current().name


@pytest.fixture
def probe(tmp_path, monkeypatch):
    app, _, store = make_app(tmp_path)
    waiting, both = [], None

    def open_route(path):
        monkeypatch.setitem(REMOTE_ACCESS, ("GET", path), True)
        monkeypatch.setitem(ROUTE_SCOPES, ("GET", path), ("base",))

    for path in ("/_t/def", "/_t/async", "/_t/gather"):
        open_route(path)

    @app.get("/_t/def", dependencies=[Depends(require_token)])
    def sync_route():
        return {"route": seen()}

    @app.get("/_t/async", dependencies=[Depends(require_token)])
    async def async_route():
        async def child():
            await asyncio.sleep(0)
            return seen()

        return {
            "route": seen(),
            "task": await asyncio.create_task(child()),
            "thread": await asyncio.to_thread(seen),
        }

    @app.get("/_t/gather", dependencies=[Depends(require_token)])
    async def gather_route():
        nonlocal both
        both = both or asyncio.Event()
        before = seen()
        waiting.append(before)
        if len(waiting) == 2:
            both.set()
        await asyncio.wait_for(both.wait(), 5)  # Las dos peticiones están dentro a la vez
        return {"before": before, "after": seen()}

    return app, store


def test_local_por_defecto():
    assert caller.current().name == "local" and caller.still_valid()


def test_llega_a_rutas_def_async_tareas_e_hilos(probe):
    app, store = probe
    claude = bearer(store.create("claude", ALL)[1])
    with TestClient(app) as client:
        for headers, name in ((claude, "claude"), (REMOTE, "remoto"), (AUTH, "local")):
            assert client.get("/_t/def", headers=headers).json() == {"route": name}
            expected = {"route": name, "task": name, "thread": name}
            assert client.get("/_t/async", headers=headers).json() == expected


def test_dos_peticiones_simultaneas_no_se_mezclan(probe):
    app, store = probe
    tokens = [store.create(name, ALL)[1] for name in ("claude", "gemini")]

    async def run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            return await asyncio.gather(
                *(client.get("/_t/gather", headers=bearer(t)) for t in tokens)
            )

    bodies = [r.json() for r in asyncio.run(run())]
    assert bodies == [{"before": n, "after": n} for n in ("claude", "gemini")]


def captured(app, store, monkeypatch, headers):
    """El `Caller` que queda capturado durante una petición (p. ej. un permiso pendiente)."""
    kept = []

    async def ask(action, **kwargs):
        kept.append(caller.current())
        return False

    monkeypatch.setattr(app.state.engine.confirmations, "ask", ask)
    with TestClient(app) as client:
        client.post("/v1/confirmations", json={"action": "x"}, headers=headers)
    return kept[0]


def test_lleva_scopes_topes_y_deja_de_valer_al_revocar(tmp_path, monkeypatch):
    app, _, store = make_app(tmp_path)
    token = store.create("claude", ["permisos:pedir"])[1]
    store.set_limits("claude", cloud_cap_usd=2, requests_per_min=60)
    who = captured(app, store, monkeypatch, bearer(token))
    assert who.name == "claude" and who.external
    assert who.scopes == {"base", "permisos:pedir"}
    assert (who.cloud_cap_usd, who.requests_per_min) == (2.0, 60)
    assert who.token_id.startswith("sha256:") and token not in repr(who)
    assert who.still_valid()
    store.revoke("claude")
    assert not who.still_valid()
    store.restore("claude")  # Token nuevo: lo pendiente del viejo no revive
    assert not who.still_valid()


def test_el_heredado_deja_de_valer_al_revocarlo(tmp_path, monkeypatch):
    app, _, store = make_app(tmp_path)
    who = captured(app, store, monkeypatch, REMOTE)
    assert who.name == "remoto" and not who.external and who.still_valid()
    store.revoke("remoto")
    assert not who.still_valid()
