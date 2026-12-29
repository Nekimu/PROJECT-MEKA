"""Agente de carpetas (Claude Agent SDK) con el SDK real y la ejecución simulada: no gasta nada."""

import asyncio
import json

import pytest

pytest.importorskip("claude_agent_sdk")

from claude_agent_sdk import AssistantMessage, ResultMessage, TextBlock, ToolUseBlock

from core.agent import ALLOWED_TOOLS, AgentError, FolderAgent
from core.budget import Budget
from core.events import EventBus
from core.hands import Hands
from core.persona import load_persona
from core.runs import RunLog
from tests.test_server import AUTH, REMOTE, make_client, make_engine

PERSONA = load_persona("dva")


def run(coro):
    return asyncio.run(coro)


class FakeQuery:
    """Imita claude_agent_sdk.query: guarda lo que recibe y devuelve mensajes programados."""

    def __init__(self, *messages, error=None):
        self.messages = messages
        self.error = error
        self.calls = []

    def __call__(self, *, prompt, options):
        self.calls.append({"prompt": prompt, "options": options})
        return self._stream()

    async def _stream(self):
        for message in self.messages:
            yield message
        if self.error:
            raise self.error


def result(text="Hay 2 facturas de noviembre.", **overrides):
    data = {
        "subtype": "success",
        "duration_ms": 1200,
        "duration_api_ms": 900,
        "is_error": False,
        "num_turns": 3,
        "session_id": "s1",
        "total_cost_usd": 0.0123,
        "usage": {"input_tokens": 1500, "output_tokens": 200},
        "result": text,
        **overrides,
    }
    return ResultMessage(**data)


def make_agent(tmp_path, query, monkeypatch, **agent):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "clave-de-prueba")
    folder = tmp_path / "descargas"
    folder.mkdir()
    (folder / "factura-nov.txt").write_text("Factura noviembre: 200 €", encoding="utf-8")
    (folder / ".env").write_text("TOKEN=secreto", encoding="utf-8")
    secret = tmp_path / "notas"
    secret.mkdir()
    config = {
        "paths": {"temp_dir": str(tmp_path / "temp")},
        "agent": {"enabled": True, **agent},
        "hands": {
            "folders": {"descargas": str(folder), "notas": {"path": str(secret), "private": True}}
        },
    }
    bus = EventBus()
    runs = RunLog(tmp_path / "meka.db")
    hands = Hands(config, bus, runs)
    events = []
    bus.publish = lambda type_, **data: events.append((type_, data)) or True
    agent = FolderAgent(config, hands, persona=PERSONA, bus=bus, runs=runs, query=query)
    return agent, events, runs


# ---------------------------------------------------------------------- seguridad


def test_options_lock_the_agent_down(tmp_path, monkeypatch):
    query = FakeQuery(result())
    agent, _, _ = make_agent(tmp_path, query, monkeypatch, max_budget_usd=0.2)
    run(agent.run("descargas", "¿qué facturas hay?"))
    options = query.calls[0]["options"]
    assert options.tools == []  # Ninguna herramienta propia del SDK
    assert set(options.allowed_tools) == set(ALLOWED_TOOLS)
    assert options.permission_mode == "dontAsk"
    assert options.setting_sources == []  # Nada de la configuración de Claude Code del equipo
    assert options.strict_mcp_config is True
    assert options.max_budget_usd == 0.2
    assert options.model == "claude-opus-5-5"
    assert str(tmp_path / "descargas") not in str(options.cwd)  # La carpeta solo vía herramientas
    assert "descargas" in options.system_prompt and options.system_prompt.startswith(
        PERSONA.prompt.strip()[:40]
    )


def test_guard_denies_anything_but_meka_tools(tmp_path, monkeypatch):
    agent, events, _ = make_agent(tmp_path, FakeQuery(), monkeypatch)
    for name in ("Bash", "Write", "WebFetch", "mcp__otro__leer"):
        decision = run(agent._guard({"tool_name": name, "hook_event_name": "PreToolUse"}, "t", {}))
        assert decision["hookSpecificOutput"]["permissionDecision"] == "deny"
    assert run(agent._guard({"tool_name": "mcp__meka__leer"}, "t", {})) == {}
    assert events[-1] == ("agent.working", {"task": "Agente: leer"})


def test_tools_respect_hands_rules(tmp_path, monkeypatch):
    agent, _, _ = make_agent(tmp_path, FakeQuery(), monkeypatch)
    folder = agent._folder("descargas")
    tools = {t.name: t for t in agent.tools(folder)}
    assert set(tools) == {"listar", "leer", "buscar"}

    listed = json.loads(run(tools["listar"].handler({"path": "."}))["content"][0]["text"])
    names = json.dumps(listed)
    assert "factura-nov.txt" in names and ".env" not in names

    read = json.loads(run(tools["leer"].handler({"path": "factura-nov.txt"}))["content"][0]["text"])
    assert "200 €" in read["text"]
    for path in (".env", "../notas", "/etc/passwd"):
        denied = run(tools["leer"].handler({"path": path}))
        assert denied["is_error"] is True


def test_el_agente_no_ve_los_datos_de_meka(tmp_path, monkeypatch):
    """Aunque la carpeta autorizada contenga el proyecto (misma guardia que las manos)."""
    agent, _, _ = make_agent(tmp_path, FakeQuery(), monkeypatch)
    data = tmp_path / "descargas" / "meka" / "data"
    data.mkdir(parents=True)
    (data / "registro.txt").write_text("SECRETO", encoding="utf-8")
    monkeypatch.setattr("core.hands.policy.BASE_DIR", data.parent)
    tools = {t.name: t for t in agent.tools(agent._folder("descargas"))}
    assert run(tools["leer"].handler({"path": "meka/data/registro.txt"}))["is_error"] is True
    assert run(tools["listar"].handler({"path": "meka/data"}))["is_error"] is True
    found = run(tools["buscar"].handler({"query": "registro"}))["content"][0]["text"]
    assert json.loads(found)["matches"] == []


def test_private_folders_and_sensitive_tasks_never_reach_the_cloud(tmp_path, monkeypatch):
    query = FakeQuery(result())
    agent, _, _ = make_agent(tmp_path, query, monkeypatch)
    with pytest.raises(AgentError) as private:
        run(agent.run("notas", "resume mis notas"))
    assert private.value.status == 404
    with pytest.raises(AgentError) as sensitive:
        run(agent.run("descargas", "mi contraseña es Gato.2026, busca dónde la usé"))
    assert sensitive.value.status == 422
    assert query.calls == []  # Nada salió hacia Claude
    assert "notas" not in agent.status()["folders"]


@pytest.mark.parametrize(
    ("agent_config", "env", "reason"),
    [
        ({"enabled": False}, "clave", "desactivado"),
        ({}, "", "ANTHROPIC_API_KEY"),
    ],
)
def test_unavailable_reasons(tmp_path, monkeypatch, agent_config, env, reason):
    agent, _, _ = make_agent(tmp_path, FakeQuery(), monkeypatch, **agent_config)
    monkeypatch.setenv("ANTHROPIC_API_KEY", env)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    assert reason in agent.status()["reason"]
    with pytest.raises(AgentError) as e:
        run(agent.run("descargas", "hola"))
    assert e.value.status == 503


def test_local_only_turns_the_agent_off(tmp_path, monkeypatch):
    agent, _, _ = make_agent(tmp_path, FakeQuery(), monkeypatch)
    agent.local_only = True
    assert "local_only" in agent.status()["reason"]


# ---------------------------------------------------------------------- ejecución


def test_successful_task_reports_result_cost_and_events(tmp_path, monkeypatch):
    messages = (
        AssistantMessage(
            content=[ToolUseBlock(id="1", name="mcp__meka__buscar", input={"query": "factura"})],
            model="claude-opus-5-5",
        ),
        AssistantMessage(content=[TextBlock(text="Encontré la factura.")], model="claude-opus-5-5"),
        result(),
    )
    agent, events, runs = make_agent(tmp_path, FakeQuery(*messages), monkeypatch)
    answer = run(agent.run("descargas", "¿qué facturas hay de noviembre?"))
    assert answer["result"] == "Hay 2 facturas de noviembre."
    assert answer["tools_used"] == 1 and answer["turns"] == 3 and answer["cost_usd"] == 0.0123
    assert events[0] == ("agent.working", {"task": "Agente en descargas"})
    assert events[-1][0] == "agent.done"
    [record] = runs.recent()
    assert record["provider"] == "claude-agent" and record["ok"] and record["input_tokens"] == 1500


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        (FakeQuery(result(subtype="error_max_budget_usd", is_error=True)), "presupuesto"),
        (FakeQuery(result(subtype="error_max_turns", is_error=True)), "máximo de pasos"),
        (FakeQuery(error=RuntimeError("se cayó el proceso")), "no pudo terminar"),
        (FakeQuery(), "no pudo terminar"),  # Sin ResultMessage
    ],
)
def test_failures_become_agent_errors(tmp_path, monkeypatch, query, expected):
    agent, events, runs = make_agent(tmp_path, query, monkeypatch)
    with pytest.raises(AgentError) as e:
        run(agent.run("descargas", "haz algo"))
    assert expected in str(e.value)
    assert events[-1][0] == "agent.error"
    assert runs.recent()[0]["ok"] is False


def test_one_task_at_a_time(tmp_path, monkeypatch):
    agent, _, _ = make_agent(tmp_path, FakeQuery(result()), monkeypatch)

    async def scenario():
        async with agent._lock:
            with pytest.raises(AgentError) as e:
                await agent.run("descargas", "otra tarea")
        return e.value.status

    assert run(scenario()) == 409


def test_el_agente_respeta_y_suma_al_presupuesto_de_la_nube(tmp_path, monkeypatch):
    prices = {"claude": {"input_per_mtok": 1000, "output_per_mtok": 1000}}
    budget = Budget(tmp_path / "gasto.db", {"monthly_usd": 1, "prices": prices})
    agent, _, _ = make_agent(tmp_path, FakeQuery(result()), monkeypatch)
    agent.budget = budget
    run(agent.run("descargas", "resume"))  # 1500 + 200 tokens a 1000 USD/M = 1,70 USD
    assert budget.spent() == pytest.approx(1.7)
    with pytest.raises(AgentError) as e:
        run(agent.run("descargas", "otra vez"))
    assert e.value.status == 503 and "Presupuesto" in str(e.value)
    budget.close()


def test_el_token_remoto_no_puede_usar_el_agente(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto") as client:
        body = {"folder": "descargas", "task": "hola"}
        assert client.get("/v1/agent", headers=REMOTE).status_code == 403
        assert client.post("/v1/agent/tasks", json=body, headers=REMOTE).status_code == 403
        assert client.get("/v1/agent", headers=AUTH).status_code == 200
