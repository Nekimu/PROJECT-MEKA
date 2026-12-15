"""Paquete F: winrt perezoso, límite remoto y reintento ante 429 (docs/RENDIMIENTO_CORE.md)."""

import asyncio
import subprocess
import sys
from pathlib import Path

from core.events import EventBus
from core.system import SystemMonitor

ROOT = Path(__file__).resolve().parent.parent


def test_construir_el_monitor_no_importa_winrt():
    """winrt (~30-300 ms en frío) se importa en la tarea de fondo, no al crear el engine."""
    code = (
        "import sys\n"
        "import server.app\n"
        "from core.events import EventBus\n"
        "from core.system import SystemMonitor\n"
        "m = SystemMonitor({'system': {'enabled': True}}, EventBus())\n"
        "print('winrt' in sys.modules or any(n.startswith('winrt') for n in sys.modules),\n"
        "      m.media is None, m.notifications_source is None)\n"
    )
    run = subprocess.run(
        [sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, check=True
    )
    assert run.stdout.strip().splitlines()[-1] == "False True True"


def test_las_fuentes_se_construyen_en_la_tarea_de_fondo(monkeypatch):
    built = []
    monkeypatch.setattr("core.system.build_media_source", lambda: built.append("m") or Fuente())
    monkeypatch.setattr(
        "core.system.build_notification_source", lambda: built.append("n") or Fuente()
    )

    async def run():
        monitor = SystemMonitor(
            {"system": {"enabled": True, "battery": False}}, EventBus(), media=None
        )
        assert built == []  # El constructor no toca Windows
        monitor._first_read = _noop  # Solo importa la construcción
        monitor._loop = _noop
        await monitor.start()
        await monitor.wait_first_read()
        await monitor.stop()
        return monitor

    monitor = asyncio.run(run())
    assert built == ["m", "n"]
    assert isinstance(monitor.media, Fuente) and isinstance(monitor.notifications_source, Fuente)


def test_un_error_al_construir_se_registra_y_no_rompe(monkeypatch, caplog):
    def boom():
        raise RuntimeError("sin winrt")

    monkeypatch.setattr("core.system.build_media_source", boom)

    async def run():
        monitor = SystemMonitor(
            {"system": {"enabled": True, "battery": False, "notifications": False}}, EventBus()
        )
        monitor._first_read = _noop
        await monitor.start()
        await monitor.wait_first_read()
        await monitor.stop()
        return monitor

    monitor = asyncio.run(run())
    assert monitor.media is None
    assert "sin winrt" in caplog.text


def test_sistema_desactivado_no_construye_nada(monkeypatch):
    monkeypatch.setattr("core.system.build_media_source", lambda: 1 / 0)
    monitor = SystemMonitor({}, EventBus())
    asyncio.run(monitor._build_sources())  # No debe llamar a build_*
    assert monitor.media is None and monitor.notifications_source is None


class Fuente:
    async def snapshot(self):
        return None


async def _noop(*args, **kwargs):
    return None


# ---------------------------------------------------------------- 429 y Retry-After

import httpx  # noqa: E402
import pytest  # noqa: E402

from channels import client as client_module  # noqa: E402
from channels.client import CoreClient, CoreRateLimitedError, CoreRequestError  # noqa: E402
from server.limits import Limits  # noqa: E402


def _client(monkeypatch, responses):
    waits = []

    async def fake_sleep(seconds):
        waits.append(seconds)

    monkeypatch.setattr(client_module.asyncio, "sleep", fake_sleep)
    calls = iter(responses)

    def handler(request):
        return next(calls)

    transport = httpx.MockTransport(handler)
    return CoreClient("http://core", "t", transport=transport), waits


def _limited(wait="3"):
    return httpx.Response(
        429, json={"detail": "Demasiadas peticiones"}, headers={"Retry-After": wait}
    )


def test_el_limite_remoto_es_120_por_minuto():
    assert Limits().rate_remote == 120


def test_un_429_se_reintenta_una_vez_respetando_retry_after(monkeypatch):
    core, waits = _client(monkeypatch, [_limited("3"), httpx.Response(200, json={"replies": []})])
    assert asyncio.run(core.chat("s", "u", "hola")) == []
    assert waits == [3.0]


def test_si_sigue_limitado_avisa_sin_bucles(monkeypatch):
    core, waits = _client(monkeypatch, [_limited("2"), _limited("2"), _limited("2")])
    with pytest.raises(CoreRateLimitedError) as info:
        asyncio.run(core.chat("s", "u", "hola"))
    assert waits == [2.0]  # Un solo reintento
    assert isinstance(info.value, CoreRequestError)  # MCP lo sigue tratando como error esperado
    assert "2 s" in info.value.user_text()


def test_no_se_espera_si_retry_after_es_enorme(monkeypatch):
    core, waits = _client(monkeypatch, [_limited("55")])
    with pytest.raises(CoreRateLimitedError):
        asyncio.run(core.chat("s", "u", "hola"))
    assert waits == []


def test_otros_4xx_no_se_reintentan(monkeypatch):
    core, waits = _client(monkeypatch, [httpx.Response(403, json={"detail": "no"})])
    with pytest.raises(CoreRequestError, match="no") as info:
        asyncio.run(core.chat("s", "u", "hola"))
    assert not isinstance(info.value, CoreRateLimitedError) and waits == []


def test_telegram_explica_el_limite():
    from channels.telegram.handlers import _failure_text

    limited = CoreRateLimitedError("x", 4)
    assert "4 s" in _failure_text(limited, "error genérico")
    assert _failure_text(RuntimeError("boom"), "error genérico") == "error genérico"
