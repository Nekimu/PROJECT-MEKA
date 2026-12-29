"""T-010: presupuesto de la nube, evento budget.low y caída al modelo local."""

import asyncio
import time

from ai.providers.base import ProviderReply
from ai.service import AIService
from core.budget import Budget
from core.engine import MekaEngine
from core.memory import MemoryStore
from core.persona import load_persona
from tests.fakes import FakeSTT, FakeTTS
from tests.test_server import make_client

PERSONA = load_persona("dva")
PRICES = {"cloud": {"input_per_mtok": 1_000_000, "output_per_mtok": 2_000_000}}  # 1 USD / token


class FakeProvider:
    def __init__(self, name, *, local, text="ok", tokens=(1, 0), capabilities=("text",)):
        self.name, self.model, self.local = name, f"{name}-m", local
        self.capabilities = frozenset(capabilities)
        self.text, self.tokens, self.calls = text, tokens, 0

    async def chat(self, system, messages, *, vision=False):
        self.calls += 1
        return ProviderReply(self.text, *self.tokens)

    def check_health(self):
        return True

    def unload(self):
        pass


def budget_config(limit=10, **extra):
    return {"monthly_usd": limit, "prices": PRICES, **extra}


def test_cost_and_status(tmp_path):
    budget = Budget(tmp_path / "b.db", budget_config(10))
    budget.record("cloud", 3, 1)  # 3 + 2 = 5 USD
    status = budget.status()
    assert status["spent_usd"] == 5 and status["percent"] == 50.0
    assert status["providers"]["cloud"]["calls"] == 1 and not status["exhausted"]


def test_without_limit_it_counts_but_never_blocks(tmp_path):
    budget = Budget(tmp_path / "b.db", {"prices": PRICES})
    budget.record("cloud", 100, 100)
    assert not budget.enabled and not budget.exhausted()
    assert budget.status()["percent"] == 0.0 and budget.spent() == 300


def test_budget_low_fires_once_per_threshold_and_month(tmp_path):
    events = []
    now = [time.mktime((2026, 12, 15, 12, 0, 0, 0, 0, -1))]
    budget = Budget(
        tmp_path / "b.db",
        budget_config(10),
        publish=lambda **d: events.append(d),
        clock=lambda: now[0],
    )
    budget.record("cloud", 7, 0)  # 70 %: nada
    assert events == []
    budget.record("cloud", 1, 0)  # 80 %
    budget.record("cloud", 0, 0)  # Mismo nivel: no repite
    assert [e["percent"] for e in events] == [80] and not events[0]["exhausted"]
    budget.record("cloud", 2, 0)  # 100 %
    assert [e["percent"] for e in events] == [80, 100] and events[1]["exhausted"]
    now[0] = time.mktime(
        (2027, 1, 2, 12, 0, 0, 0, 0, -1)
    )  # Mes nuevo: gasto a cero y avisa de nuevo
    assert budget.spent() == 0
    budget.record("cloud", 9, 0)
    assert len(events) == 3 and events[2]["month"] == "2027-01"


def test_publish_failure_does_not_break_recording(tmp_path):
    def boom(**_):
        raise RuntimeError("x")

    budget = Budget(tmp_path / "b.db", budget_config(1), publish=boom)
    budget.record("cloud", 5, 0)
    assert budget.exhausted()


def make_ai(tmp_path, cloud, local, limit=10):
    memory = MemoryStore(tmp_path / "meka.db")
    budget = Budget(memory.db_path, budget_config(limit))
    ai = AIService(
        {"ai": {"provider": "cloud", "privacy": {"provider": "local"}}},
        memory=memory,
        persona=PERSONA,
        providers={"cloud": cloud, "local": local},
        budget=budget,
    )
    return ai, budget


def ask(ai, text="hola"):
    return asyncio.run(ai.answer("s", "u", text))


def test_cloud_usage_is_recorded_and_local_is_not(tmp_path):
    cloud, local = FakeProvider("cloud", local=False), FakeProvider("local", local=True)
    ai, budget = make_ai(tmp_path, cloud, local)
    assert ask(ai).ok and cloud.calls == 1
    assert budget.status()["providers"]["cloud"]["input_tokens"] == 1
    ai.router.routes["chat"] = "local"
    ask(ai, "otra")
    assert "local" not in budget.usage()


def test_exhausted_budget_falls_back_to_local_and_never_fails(tmp_path):
    cloud = FakeProvider("cloud", local=False, tokens=(10, 0))
    local = FakeProvider("local", local=True, text="desde local")
    ai, budget = make_ai(tmp_path, cloud, local)
    assert ask(ai).messages == ["ok"]  # 10 USD = 100 %
    assert budget.exhausted()
    answer = ask(ai, "sigues ahí")
    assert answer.ok and answer.messages == ["desde local"] and cloud.calls == 1


def test_exhausted_without_any_local_provider_still_answers(tmp_path):
    cloud = FakeProvider("cloud", local=False, tokens=(10, 0))
    ai, _ = make_ai(tmp_path, cloud, FakeProvider("local", local=True))
    del ai.providers["local"]
    ai.router.private = "cloud"
    ask(ai)
    assert ask(ai, "otra vez").ok and cloud.calls == 2


def test_exhausted_with_native_need_raises_capability_error(tmp_path):
    from ai.routing import CapabilityError

    cloud = FakeProvider("cloud", local=False, tokens=(10, 0), capabilities=("text", "pdf"))
    ai, _ = make_ai(tmp_path, cloud, FakeProvider("local", local=True))
    ask(ai)
    try:
        asyncio.run(ai._chat("s", [{"role": "user", "content": "x"}], task="document", need="pdf"))
    except CapabilityError:
        pass
    else:
        raise AssertionError("debía rechazar la ruta nativa para que use la clásica")


def make_engine(tmp_path, limit=10):
    cloud = FakeProvider("cloud", local=False, tokens=(8, 0))
    local = FakeProvider("local", local=True)
    config = {
        "paths": {"temp_dir": str(tmp_path / "temp")},
        "cloud": {"budget": budget_config(limit)},
    }
    memory = MemoryStore(tmp_path / "meka.db")
    ai = AIService(
        {"ai": {"provider": "cloud", "privacy": {"provider": "local"}}},
        memory=memory,
        persona=PERSONA,
        providers={"cloud": cloud, "local": local},
    )
    return MekaEngine(
        config, persona=PERSONA, memory=memory, ai=ai, stt=FakeSTT(), tts=FakeTTS(tmp_path)
    )


def test_engine_publishes_budget_low_and_endpoint_is_full_scope_only(tmp_path):
    engine = make_engine(tmp_path)
    events = engine.bus.subscribe()
    with make_client(engine) as client:
        client.post("/v1/chat", json={"session": "s", "user": "u", "text": "hola"})
        data = client.get("/v1/budget").json()
        assert data["spent_usd"] == 8 and data["limit_usd"] == 10 and data["percent"] == 80.0
        assert (
            client.get("/v1/budget", headers={"Authorization": "Bearer remoto"}).status_code == 403
        )
        assert client.get("/v1/budget", headers={"Authorization": "Bearer mal"}).status_code == 401
    low = [e for e in _drain(events) if e["type"] == "budget.low"]
    assert len(low) == 1 and low[0]["data"]["percent"] == 80
    assert "hola" not in str(data)  # Sin contenido


def _drain(queue):
    out = []
    while not queue.empty():
        out.append(queue.get_nowait())
    return out
