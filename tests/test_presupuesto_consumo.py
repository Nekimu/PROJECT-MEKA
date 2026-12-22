"""El presupuesto cuenta lo que factura la nube: caché, razonamiento, rechazos y sin precio."""

import asyncio
import logging
from types import SimpleNamespace

import pytest

from ai.providers import RefusalError
from ai.providers.base import ProviderReply
from ai.service import AIService
from core.budget import Budget
from core.memory import MemoryStore
from core.persona import load_persona
from tests.fakes import FakeProvider
from tests.test_providers import claude_with, gemini_with


def run(coro):
    return asyncio.run(coro)


ASK = [{"role": "user", "content": "hola"}]
TEXT = [{"type": "text", "text": "ok"}]


def usage(**extra):
    return {"input_tokens": 100, "output_tokens": 10, **extra}


@pytest.mark.parametrize(
    "model, billable",
    [
        ("claude-opus-5-5", 100 + 1.25 * 1000 + 0.05 * 2000),
        ("claude-sonnet-5-6", 100 + 1.25 * 1000 + 0.05 * 2000),
        ("claude-fable-5-1", 100 + 1.25 * 1000 + 0.025 * 2000),
        ("claude-haiku-4-5", 100 + 1.25 * 1000 + 0.1 * 2000),
    ],
)
def test_claude_counts_cache_writes_and_reads(model, billable):
    provider, _ = claude_with(
        {
            "model": model,
            "content": TEXT,
            "stop_reason": "end_turn",
            "usage": usage(cache_creation_input_tokens=1000, cache_read_input_tokens=2000),
        }
    )
    reply = run(provider.chat("s", ASK))
    assert reply.input_tokens == 3100
    assert reply.billable_input_tokens == pytest.approx(billable)


def test_claude_counts_every_fallback_attempt():
    attempt = {"cache_creation_input_tokens": 0, "cache_read_input_tokens": 0}
    provider, _ = claude_with(
        {
            "content": TEXT,
            "stop_reason": "end_turn",
            "usage": usage(
                iterations=[
                    {"type": "message", "model": "claude-fable-5", "input_tokens": 500,
                     "output_tokens": 7, **attempt},
                    {"type": "fallback_message", "model": "claude-opus-4-8", "input_tokens": 100,
                     "output_tokens": 10, **attempt},
                ]
            ),
        }
    )  # fmt: skip
    reply = run(provider.chat("s", ASK))
    assert (reply.input_tokens, reply.output_tokens) == (600, 17)


@pytest.mark.parametrize(
    "category, output, billed",
    [("bio", 0, True), ("cyber", 0, False), (None, 0, False), ("cyber", 5, True)],
)
def test_claude_refusal_reports_usage_only_if_billed(category, output, billed):
    details = {"type": "refusal", "category": category, "explanation": None}
    provider, _ = claude_with(
        {
            "content": [],
            "stop_reason": "refusal",
            "stop_details": details,
            "usage": {"input_tokens": 100, "output_tokens": output},
        }
    )
    with pytest.raises(RefusalError) as error:
        run(provider.chat("s", ASK))
    assert (error.value.usage is not None) == billed


def test_gemini_counts_thinking_tokens_as_output():
    meta = SimpleNamespace(
        prompt_token_count=50, candidates_token_count=10, thoughts_token_count=90
    )
    provider, _ = gemini_with(SimpleNamespace(text="ok", prompt_feedback=None, usage_metadata=meta))
    assert run(provider.chat("s", ASK)).output_tokens == 100


def service(tmp_path, cloud, prices):
    budget = Budget(tmp_path / "b.db", {"monthly_usd": 100, "prices": prices})
    ai = AIService(
        {"ai": {"provider": cloud.name, "fallback_provider": "ollama"}},
        memory=MemoryStore(tmp_path / "meka.db"),
        persona=load_persona("dva"),
        providers={cloud.name: cloud, "ollama": FakeProvider("ollama", "local", local=True)},
        budget=budget,
    )
    return ai, budget


def test_billed_usage_reaches_the_budget_even_when_refused(tmp_path):
    refusal = RefusalError("no", usage=ProviderReply("", 900, 3, billable_input_tokens=1200.4))
    ai, budget = service(tmp_path, FakeProvider("claude", error=refusal), {})
    run(ai.answer("s", "u", "hola"))
    used = budget.usage()["claude"]
    assert (used["input_tokens"], used["output_tokens"]) == (1200, 3)


def test_cloud_provider_without_price_warns_once(tmp_path, caplog):
    ai, _ = service(tmp_path, FakeProvider("openai_compat", "a", "b"), {})
    with caplog.at_level(logging.WARNING):
        run(ai.answer("s", "u", "hola"))
        run(ai.answer("s", "u", "otra"))
    warnings = [r for r in caplog.records if "sin precio" in r.getMessage()]
    assert len(warnings) == 1 and "openai_compat" in warnings[0].getMessage()
