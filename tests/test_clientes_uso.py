"""T-112 (H-E): quién gasta qué (registro y presupuesto) y el tope de nube de cada cliente."""

import asyncio
import contextvars
import logging
import sqlite3

import pytest
from fastapi.testclient import TestClient

from ai.providers import ProviderError
from ai.service import AIService
from core import caller
from core.budget import Budget, ClientBudgetExhausted
from core.clients import ClientStore
from core.documents import ExtractedText
from core.engine import MekaEngine
from core.memory import MemoryStore
from core.persona import load_persona
from core.runs import Run, RunLog
from server.app import create_app
from tests.fakes import FakeProvider, FakeSTT, FakeTTS
from tests.test_server import AUTH

PERSONA = load_persona("dva")
PRICE = {"input_per_mtok": 1000.0, "output_per_mtok": 1000.0}  # 15 tokens = 0,015 USD
CALL_COST = 0.015
# Sin esto AIService crearía un Ollama de verdad para lo privado (y sería el «local capaz»)
# (`documents`: un documento privado nunca iría a la nube y el tope no pintaría nada)
NO_OLLAMA = {"privacy": {"provider": "claude", "documents": False}}


def as_client(name, cap, function, *args):
    """Ejecuta `function` como ese cliente, sin dejar la identidad puesta para otros tests."""

    def run():
        caller.set_caller(caller.Caller(name, cloud_cap_usd=cap))
        return function(*args)

    return contextvars.copy_context().run(run)


def cloud(*replies, capabilities=("text", "vision", "audio", "pdf"), **kwargs):
    return FakeProvider("claude", *replies, capabilities=capabilities, **kwargs)


def local(*replies, capabilities=("text",), **kwargs):
    return FakeProvider("ollama", *replies, local=True, capabilities=capabilities, **kwargs)


def service(tmp_path, *providers, prices=None, monthly=0, **ai):
    db = tmp_path / "meka.db"
    names = {p.name for p in providers}
    config = {"ai": {"provider": "claude", **({} if "ollama" in names else NO_OLLAMA), **ai}}
    budget = Budget(db, {"monthly_usd": monthly, "prices": prices or {"claude": PRICE}})
    return AIService(
        config,
        memory=MemoryStore(db),
        persona=PERSONA,
        providers={p.name: p for p in providers},
        runs=RunLog(db),
        budget=budget,
    )


def ask(ai, name="gemini", cap=1.0, text="hola", **kwargs):
    return as_client(name, cap, lambda: asyncio.run(ai.answer(f"remote:{name}", 1, text, **kwargs)))


def spend(ai, name, usd):
    ai.budget.record("claude", int(usd * 1000), 0, client=name)


# ---------------------------------------------------------------------- registro y consumo


def test_una_base_antigua_gana_la_columna_client(tmp_path):
    db = tmp_path / "meka.db"
    with sqlite3.connect(db) as old:
        old.execute(
            "CREATE TABLE runs (id INTEGER PRIMARY KEY, created_at REAL NOT NULL, task TEXT NOT NULL,"
            " provider TEXT NOT NULL, model TEXT NOT NULL, ok INTEGER NOT NULL,"
            " latency_ms INTEGER NOT NULL, input_tokens INTEGER, output_tokens INTEGER, error TEXT)"
        )
        old.execute(
            "INSERT INTO runs (created_at, task, provider, model, ok, latency_ms)"
            " VALUES (1, 'chat', 'ollama', 'x', 1, 5)"
        )
    log = RunLog(db)
    as_client("claude", None, log.record, Run("chat", "ollama", "x", True, 7))
    log.record(Run("chat", "ollama", "x", True, 9))
    assert [r["client"] for r in log.recent()] == ["local", "claude", ""]
    log.close()
    assert len(RunLog(db).recent()) == 3  # Abrirla otra vez no falla


def test_cada_llamada_anota_al_cliente_sin_contenido(tmp_path):
    ai = service(tmp_path, cloud("secreto de respuesta", "dos"))
    ask(ai, "gemini", None, "mi texto secreto")
    ask(ai, "claude", None)
    assert [r["client"] for r in ai.runs.recent()] == ["claude", "gemini"]
    dump = str(sqlite3.connect(tmp_path / "meka.db").execute("SELECT * FROM runs").fetchall())
    assert "secreto" not in dump


def test_el_consumo_se_guarda_por_cliente_sin_tope_y_el_total_lo_incluye(tmp_path):
    ai = service(tmp_path, cloud("a", "b", "c"))
    ask(ai, "gemini", None)
    ask(ai, "claude", None)
    asyncio.run(ai.answer(1, 1, "hola"))  # El propio MEKA
    status = ai.budget.status()
    assert status["spent_usd"] == pytest.approx(3 * CALL_COST)
    assert status["clients"] == {
        name: pytest.approx(CALL_COST) for name in ("gemini", "claude", "local")
    }
    assert ai.budget.client_spent("gemini") == pytest.approx(CALL_COST)


# ---------------------------------------------------------------------- tope por cliente


def test_bajo_el_tope_usa_la_nube_y_agotado_solo_el_local(tmp_path):
    claude, ollama = cloud("nube", "nube otra vez"), local("de casa")
    ai = service(tmp_path, claude, ollama)
    assert ask(ai, cap=CALL_COST).provider == "claude"
    assert ask(ai, cap=CALL_COST).provider == "ollama"  # Ya gastado
    assert ask(ai, "claude", CALL_COST).provider == "claude"  # Otro cliente, otro saldo
    assert len(claude.calls) == 2


def test_agotado_y_sin_local_lanza_el_429_y_no_llama_a_la_nube(tmp_path):
    claude = cloud("no")
    ai = service(tmp_path, claude)
    spend(ai, "gemini", 2)
    with pytest.raises(ClientBudgetExhausted):
        ask(ai)
    assert claude.calls == [] and ai.history.get("remote:gemini") == []


def test_el_respaldo_en_la_nube_tampoco_se_salta_el_tope(tmp_path):
    claude = cloud("no")
    ai = service(
        tmp_path, claude, local(error=ProviderError("caído")),
        provider="ollama", fallback_provider="claude",
    )  # fmt: skip
    spend(ai, "gemini", 2)
    answer = ask(ai)
    assert not answer.ok and claude.calls == []


def test_sin_precio_no_se_permite_la_nube_a_quien_tiene_tope(tmp_path, caplog):
    claude, ollama = cloud("sin tope"), local("de casa")
    ai = service(tmp_path, claude, ollama, prices={"otro": PRICE})
    with caplog.at_level(logging.WARNING):
        assert ask(ai, cap=5).provider == "ollama"
    assert "sin precio" in caplog.text and "gemini" in caplog.text
    assert ask(ai, cap=None).provider == "claude"  # Sin tope, como siempre
    del ai.providers["ollama"]
    with pytest.raises(ClientBudgetExhausted, match="precio"):
        ask(ai, cap=5)
    assert len(claude.calls) == 1


def test_el_global_agotado_sin_local_sigue_en_la_nube_como_hoy(tmp_path):
    claude = cloud("uno", "dos")
    ai = service(tmp_path, claude, monthly=1)
    spend(ai, "local", 5)
    assert asyncio.run(ai.answer(1, 1, "hola")).provider == "claude"
    assert ask(ai, cap=1).provider == "claude"  # A su tope aún le queda
    spend(ai, "gemini", 2)
    with pytest.raises(ClientBudgetExhausted):
        ask(ai, cap=1)


@pytest.mark.parametrize("method", ["answer_image", "answer_pdf", "answer_audio"])
def test_imagen_pdf_y_audio_con_local_capaz(tmp_path, method):
    claude = cloud("no")
    ai = service(
        tmp_path, claude, local("de casa", capabilities=("text", "vision", "audio", "pdf")),
        privacy={"audio_to_cloud": True},
    )  # fmt: skip
    spend(ai, "gemini", 2)
    path = tmp_path / "x.png"
    path.write_bytes(b"x")
    args = {
        "answer_image": ("s", "mira", path),
        "answer_pdf": ("s", 1, path, "resume"),
        "answer_audio": ("s", 1, path),
    }[method]
    answer = as_client("gemini", 1, lambda: asyncio.run(getattr(ai, method)(*args)))
    assert answer.provider == "ollama" and claude.calls == []


# ---------------------------------------------------------------------- por HTTP


def build(tmp_path, *providers, prices=None):
    config = {"paths": {"temp_dir": str(tmp_path / "temp")}}
    memory = MemoryStore(tmp_path / "meka.db")
    ai = AIService(
        {**config, "ai": {"provider": "claude", **NO_OLLAMA}},
        memory=memory,
        persona=PERSONA,
        providers={p.name: p for p in providers},
    )
    engine = MekaEngine(
        {**config, "cloud": {"budget": {"prices": prices or {"claude": PRICE}}}},
        persona=PERSONA, memory=memory, ai=ai, stt=FakeSTT(), tts=FakeTTS(tmp_path),
    )  # fmt: skip
    store = ClientStore(tmp_path / "clientes")
    server = {"token": "secreto", "remote_token": "remoto", "allowed_hosts": ["testserver"]}
    app = create_app(
        {"telegram": {"allowed_user_ids": [111]}, "server": server},
        engine,
        startup_checks=False,
        clients=store,
    )
    return app, engine, store


def token(store, name, cap=None, scopes=("chat", "voz", "archivos", "tareas:escribir")):
    value = store.create(name, list(scopes))[1]
    if cap is not None:
        store.set_limits(name, cloud_cap_usd=cap)
    return {"Authorization": f"Bearer {value}"}


def body(name, text="hola"):
    return {"session": f"remote:{name}", "user": "me", "text": text, "audio": False}


def post(client, kind, headers):
    if kind == "chat":
        return client.post("/v1/chat", json=body("gemini", "recuérdame regar"), headers=headers)
    name, mime = {
        "voz": ("a.ogg", "audio/ogg"),
        "imagen": ("a.png", "image/png"),
        "pdf": ("a.pdf", "application/pdf"),
        "texto": ("a.txt", "text/plain"),
    }[kind]
    path = "/v1/voice" if kind == "voz" else "/v1/files"
    data = {"session": "remote:gemini", "user": "me"}
    return client.post(path, data=data, files={"file": (name, b"hola", mime)}, headers=headers)


@pytest.mark.parametrize("kind", ["chat", "voz", "imagen", "texto", "pdf"])
def test_429_llega_al_cliente_y_no_toca_la_nube_ni_la_agenda(tmp_path, kind, monkeypatch):
    monkeypatch.setattr("core.media.to_wav", lambda src, dest: dest.write_bytes(b"w"))
    monkeypatch.setattr("core.media.extract_text", lambda *a: ExtractedText("contenido", False))
    claude = cloud("no")
    app, engine, store = build(tmp_path, claude)
    engine.ai.private_images = False  # Privadas por defecto: ni llegarían a la nube
    headers = token(store, "gemini", cap=0.01)
    engine.budget.record("claude", 1000, 0, client="gemini")
    with TestClient(app) as client:
        response = post(client, kind, headers)
        assert engine.tasks.store.list("111") == []
    assert response.status_code == 429
    assert response.json()["code"] == "client_budget_exhausted"
    assert claude.calls == []


def test_el_tope_se_lee_en_caliente_y_el_desglose_sale_en_budget(tmp_path):
    app, _, store = build(tmp_path, cloud("uno", "dos"))
    headers = token(store, "gemini")
    with TestClient(app) as client:
        assert client.post("/v1/chat", json=body("gemini"), headers=headers).status_code == 200
        store.set_limits("gemini", cloud_cap_usd=0.01)
        assert client.post("/v1/chat", json=body("gemini"), headers=headers).status_code == 429
        data = client.get("/v1/budget", headers=AUTH).json()
    assert data["clients"] == {"gemini": pytest.approx(CALL_COST)}
