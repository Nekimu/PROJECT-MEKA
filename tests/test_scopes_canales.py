"""T-110: Telegram y MCP entran con su propio token y nunca caen al heredado."""

import asyncio

import httpx
import pytest

from channels.client import ClientTokenError, CoreClient
from channels.mcp import server as mcp_server
from channels.telegram import app as telegram_app
from tests.test_scopes import ALL, make_app

CONFIG = {"server": {"token": "secreto", "remote_token": "remoto"}}
TELEGRAM, MCP = "MEKA_TELEGRAM_TOKEN", "MEKA_CLIENT_TOKEN"


@pytest.fixture(autouse=True)
def _sin_variables(monkeypatch):
    monkeypatch.delenv(TELEGRAM, raising=False)
    monkeypatch.delenv(MCP, raising=False)


def channel(app, env, **kwargs):
    transport = httpx.ASGITransport(app=app)
    return CoreClient.from_config(CONFIG, token_env=env, transport=transport, **kwargs)


@pytest.mark.parametrize("value", [None, "", "   "])
def test_sin_variable_usa_el_heredado(monkeypatch, value):
    if value is not None:
        monkeypatch.setenv(MCP, value)
    core = CoreClient.from_config(CONFIG, token_env=MCP)
    assert core.token == "remoto" and core.token_env is None


def test_con_variable_usa_su_token_y_su_sesion(tmp_path, monkeypatch):
    app, engine, store = make_app(tmp_path)
    token = store.create("claude", ALL)[1]
    monkeypatch.setenv(MCP, token)
    sessions = []

    async def chat(session, *args, **kwargs):
        sessions.append(session)
        return []

    engine.chat = chat

    async def run():
        core = channel(app, MCP)
        await core.wait_ready(attempts=1)
        await mcp_server.MekaTools(core, session="mcp", user="111").chat("hola")
        await core.close()
        return core.token

    assert asyncio.run(run()) == token and sessions == ["remote:claude"]


@pytest.mark.parametrize("kind", ["inventado", "revocado", "completo"])
def test_variable_invalida_falla_claro_sin_caer_al_heredado(tmp_path, monkeypatch, kind):
    app, _, store = make_app(tmp_path)
    token = store.create("claude", ALL)[1]
    store.revoke("claude")
    token = {"inventado": "meka_no_valido", "revocado": token, "completo": "secreto"}[kind]
    monkeypatch.setenv(MCP, token)

    async def run():
        core = channel(app, MCP)
        try:
            await core.wait_ready(attempts=1)
        finally:
            assert core.token == token
            await core.close()

    with pytest.raises(ClientTokenError) as error:
        asyncio.run(run())
    assert MCP in str(error.value) and token not in str(error.value)


def test_variable_con_caracteres_imposibles_no_revela_el_valor(monkeypatch):
    monkeypatch.setenv(MCP, "meka_con espacio")
    with pytest.raises(ClientTokenError) as error:
        CoreClient.from_config(CONFIG, token_env=MCP)
    assert "espacio" not in str(error.value)


def test_telegram_solo_admite_su_propio_cliente(tmp_path, monkeypatch):
    app, _, store = make_app(tmp_path)
    monkeypatch.setenv(TELEGRAM, store.create("claude", ALL)[1])

    async def run():
        core = channel(app, TELEGRAM, client_name="telegram")
        await core.identify()

    with pytest.raises(ClientTokenError, match="claude"):
        asyncio.run(run())


def test_telegram_con_token_revocado_no_arranca(monkeypatch):
    monkeypatch.setenv(TELEGRAM, "meka_no_valido")
    intentos = []

    async def refuse(config, token, telegram_config):
        intentos.append(1)
        raise ClientTokenError(f"El token de {TELEGRAM} no vale")

    monkeypatch.setattr(telegram_app, "_serve_telegram", refuse)
    config = {"telegram": {"token": "123456:" + "A" * 35}}
    asyncio.run(asyncio.wait_for(telegram_app.run_telegram(config, retry=0.01), 5))
    assert intentos == [1]


def test_telegram_lee_su_variable(monkeypatch):
    monkeypatch.setenv(TELEGRAM, "meka_de_prueba")
    built = []

    def from_config(config, **kwargs):
        built.append(kwargs)
        raise ClientTokenError("x")

    monkeypatch.setattr(telegram_app.CoreClient, "from_config", from_config)
    with pytest.raises(ClientTokenError):
        asyncio.run(telegram_app._serve_telegram(CONFIG, "t", {}))
    assert built == [{"token_env": TELEGRAM, "client_name": "telegram"}]


def test_mcp_con_token_invalido_no_arranca(monkeypatch, capsys):
    monkeypatch.setenv(MCP, "meka_no_valido")

    async def identify(self):
        raise ClientTokenError(f"El token de {MCP} no vale")

    monkeypatch.setattr(CoreClient, "identify", identify)
    monkeypatch.setattr(mcp_server, "build_mcp", lambda *a, **k: pytest.fail("arrancó"))
    with pytest.raises(SystemExit, match=MCP):
        mcp_server.run_mcp(CONFIG)
    assert capsys.readouterr().out == ""


def test_mcp_arranca_aunque_el_core_este_apagado(monkeypatch):
    monkeypatch.setenv(MCP, "meka_de_prueba")
    ran = []

    class Fake:
        def run(self, transport):
            ran.append(transport)

    monkeypatch.setattr(mcp_server, "build_mcp", lambda *a, **k: Fake())
    mcp_server.run_mcp({"server": {**CONFIG["server"], "url": "http://127.0.0.1:1"}})
    assert ran == ["stdio"]
