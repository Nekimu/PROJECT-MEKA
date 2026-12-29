"""Rendimiento del núcleo: lo que se midió y arregló, para que no vuelva (docs/RENDIMIENTO.md)."""

import asyncio
import logging
import subprocess
import sys
import time
from pathlib import Path

import pytest

from ai.providers.ollama import OllamaProvider, shared_client
from core.events import EventBus
from core.memory import sqlite_vec_path
from core.semantic import OllamaEmbedder
from core.system import IDLE_INTERVAL, SystemMonitor
from server.app import QuietPolling, create_app
from tests.test_server import make_engine

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.slow
def test_arrancar_no_importa_numpy_ni_modelos_pesados():
    """`import sqlite_vec` arrastraba numpy + OpenBLAS (~230 MB y 7 hilos) sin usarlos."""
    code = (
        "import sys, tempfile, os\n"
        "from core.memory import MemoryStore\n"
        "import server.app\n"
        "m = MemoryStore(os.path.join(tempfile.mkdtemp(), 'm.db'))\n"
        "heavy = [n for n in ('numpy', 'torch', 'faster_whisper', 'edge_tts') if n in sys.modules]\n"
        "print(','.join(heavy) or 'ninguno', m.vec)\n"
    )
    run = subprocess.run(
        [sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, check=True
    )
    out = run.stdout.strip().splitlines()[-1].split()  # La última línea: antes van los logs
    assert out[0] == "ninguno"
    if sqlite_vec_path() is not None:
        assert out[1] == "True"  # La búsqueda vectorial sigue funcionando


def test_ollama_por_ipv4_y_un_solo_cliente():
    """`localhost` en Windows prueba IPv6 primero: ~2 s por conexión nueva a Ollama."""
    chat = OllamaProvider({})
    embedder = OllamaEmbedder({})
    assert chat.host == embedder.host == "http://127.0.0.1:11434"
    assert chat.client is embedder.client  # Compartido: un pool de conexiones
    client = shared_client("http://127.0.0.1:11434")
    assert client._client.timeout.connect == 3.0  # Ollama colgado ya no bloquea para siempre


@pytest.mark.slow
def test_el_arranque_no_espera_al_diagnostico(tmp_path):
    from fastapi.testclient import TestClient

    engine = make_engine(tmp_path)
    engine.wait_until_ready = lambda stop: time.sleep(3) or {}  # Ollama apagado: lento
    start = time.perf_counter()
    config = {"server": {"allowed_hosts": ["testserver"]}}  # Tokens generados (tmp, ver conftest)
    with TestClient(create_app(config, engine)) as c:
        assert c.get("/v1/health").status_code == 200
        ready = time.perf_counter() - start
    assert ready < 2.0


def test_sin_clientes_el_sistema_se_lee_menos():
    bus = EventBus()
    monitor = SystemMonitor({"system": {"enabled": True, "media": False, "battery": False,
                                        "notifications": False}}, bus)  # fmt: skip
    assert monitor._interval("media") == IDLE_INTERVAL  # Nadie escucha
    bus.subscribe()
    assert monitor._interval("media") == monitor.intervals["media"]


def test_el_registro_no_se_llena_con_el_sondeo():
    quiet = QuietPolling()

    def record(method, path, status):
        args = ("127.0.0.1:5", method, path, "1.1", status)
        return logging.LogRecord("uvicorn.access", 20, "", 0, '%s "%s %s HTTP/%s" %d', args, None)

    assert not quiet.filter(record("GET", "/v1/health", 200))
    assert not quiet.filter(record("GET", "/v1/system/notifications", 200))
    assert quiet.filter(record("GET", "/v1/health", 503))  # Los fallos sí se ven
    assert quiet.filter(record("POST", "/v1/chat", 200))


def test_ollama_sin_razonamiento_si_se_pide():
    """qwen3 / gemma4 razonan antes de responder: en CPU agotan num_predict (T-074)."""
    import asyncio

    from tests.fakes import FakeClient

    for thinking, expected in ((False, {"think": False}), (None, {})):
        client = FakeClient("Hola")
        provider = OllamaProvider({"thinking": thinking}, client=client)
        asyncio.run(provider.chat("sistema", [{"role": "user", "content": "hola"}]))
        assert {k: v for k, v in client.calls[0].items() if k == "think"} == expected


class SlowMedia:
    """Fuente del sistema simulada: la primera lectura tarda (winrt frío, reproductor colgado)."""

    available = True

    def __init__(self, delay):
        self.delay = delay

    async def snapshot(self):
        await asyncio.sleep(self.delay)
        return {"playing": True, "title": "Idol"}

    async def control(self, action):
        return False


def _monitor(delay, bus=None):
    config = {"system": {"enabled": True, "media": False, "battery": False, "notifications": False}}
    return SystemMonitor(config, bus or EventBus(), media=SlowMedia(delay))


def test_system_start_no_bloquea_aunque_la_primera_lectura_tarde():
    async def scenario():
        monitor = _monitor(5)
        start = time.perf_counter()
        await monitor.start()
        elapsed = time.perf_counter() - start
        snapshot = monitor.snapshot()  # Estado inicial vacío pero válido
        await monitor.stop()  # Cancela la lectura en curso sin esperar los 5 s
        return elapsed, snapshot, time.perf_counter() - start

    elapsed, snapshot, total = asyncio.run(scenario())
    assert elapsed < 0.5 and total < 1.0
    assert snapshot == {"media": None, "battery": None}


def test_la_api_responde_antes_de_la_primera_lectura_y_luego_se_publica_el_estado(tmp_path):
    from fastapi.testclient import TestClient

    engine = make_engine(tmp_path)
    engine.system = _monitor(0.6, engine.bus)
    events = engine.bus.subscribe()
    config = {"server": {"allowed_hosts": ["testserver"]}}
    with TestClient(create_app(config, engine, startup_checks=False)) as client:
        headers = {"Authorization": f"Bearer {client.app.state.token}"}
        first = client.get("/v1/system", headers=headers)
        assert first.status_code == 200
        assert first.json() == {"media": None, "battery": None}  # Aún leyendo
        for _ in range(300):
            state = client.get("/v1/system", headers=headers).json()
            if state["media"]:
                break
            time.sleep(0.02)
        assert state["media"]["title"] == "Idol"
    published = []
    while not events.empty():
        published.append(events.get_nowait())
    assert any(
        getattr(e, "type", e) == "system.media" or "system.media" in str(e) for e in published
    )


@pytest.mark.slow
def test_el_lifespan_arranca_en_menos_de_8_s_con_ollama_y_sistema_lentos(tmp_path, caplog):
    from fastapi.testclient import TestClient

    engine = make_engine(tmp_path)
    engine.wait_until_ready = lambda stop: time.sleep(3) or {}  # Ollama apagado
    engine.system = _monitor(5, engine.bus)  # Primera lectura del sistema lenta
    config = {"server": {"allowed_hosts": ["testserver"]}}
    start = time.perf_counter()
    with caplog.at_level(logging.INFO), TestClient(create_app(config, engine)) as client:
        assert client.get("/v1/health").status_code == 200
        ready = time.perf_counter() - start
    assert ready < 8.0
    assert any("Arranque listo en" in r.getMessage() for r in caplog.records)
