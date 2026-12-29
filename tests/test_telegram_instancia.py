"""Una sola instancia del bot, conflictos de Telegram y bot junto a `run.py core`."""

import asyncio
import logging
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from telegram.error import Conflict, InvalidToken, NetworkError

import run
from channels.telegram import app
from core import instance_lock

ROOT = Path(__file__).resolve().parent.parent
TOKEN = "123456:" + "A" * 35
CONFIG = {"telegram": {"token": TOKEN, "allowed_user_ids": [1]}}


@pytest.fixture
def registro():
    lines = []

    class Collect(logging.Handler):
        def emit(self, record):
            lines.append((record.levelno, self.format(record)))

    handler = Collect()
    logger = logging.getLogger("meka")
    level = logger.level
    logger.setLevel(logging.INFO)
    logger.addHandler(handler)
    yield lines
    logger.removeHandler(handler)
    logger.setLevel(level)


def text(lines, minimum=logging.WARNING):
    return "\n".join(line for level, line in lines if level >= minimum)


def test_lock_is_exclusive_and_released():
    first = instance_lock.acquire("bot")
    assert first is not None and instance_lock.acquire("bot") is None
    first.release()
    second = instance_lock.acquire("bot")
    assert second is not None
    second.release()


@pytest.mark.slow
def test_lock_is_freed_when_the_process_dies():
    code = (
        "import sys, time; from core import instance_lock; "
        "lock = instance_lock.acquire('bot'); print(lock is not None, flush=True); time.sleep(60)"
    )
    child = subprocess.Popen(
        [sys.executable, "-c", code], cwd=ROOT, stdout=subprocess.PIPE, text=True
    )
    try:
        assert child.stdout.readline().strip() == "True"
        assert instance_lock.acquire("bot") is None
    finally:
        child.kill()
        child.wait()
        child.stdout.close()
    # El python.exe del venv es un lanzador: el proceso real muere un instante después
    deadline = time.monotonic() + 10
    while (lock := instance_lock.acquire("bot")) is None and time.monotonic() < deadline:
        time.sleep(0.05)
    assert lock is not None
    lock.release()


def test_second_bot_does_not_start(monkeypatch, registro):
    async def never(*args):
        raise AssertionError("no debe conectar")

    monkeypatch.setattr(app, "_serve_telegram", never)
    lock = instance_lock.acquire(app.LOCK_NAME)
    try:
        asyncio.run(app.run_telegram(CONFIG))
    finally:
        lock.release()
    assert "Ya hay un bot" in text(registro)


def test_lock_is_released_when_the_bot_stops(monkeypatch):
    async def stop(*args):
        raise asyncio.CancelledError

    monkeypatch.setattr(app, "_serve_telegram", stop)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(app.run_telegram(CONFIG))
    lock = instance_lock.acquire(app.LOCK_NAME)
    assert lock is not None
    lock.release()


def fake_sleep(monkeypatch, times):
    delays = []

    async def sleep(delay):
        delays.append(delay)
        if len(delays) == times:
            raise asyncio.CancelledError

    monkeypatch.setattr(app, "_sleep", sleep)
    return delays


def test_conflict_backs_off_and_logs_once(monkeypatch, registro):
    async def conflict(*args):
        raise Conflict("terminated by other getUpdates request")

    monkeypatch.setattr(app, "_serve_telegram", conflict)
    delays = fake_sleep(monkeypatch, 8)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(app.run_telegram(CONFIG))
    assert delays == [30, 60, 120, 240, 480, 600, 600, 600]
    errors = [line for level, line in registro if level >= logging.WARNING]
    assert len(errors) == 1 and "Otro programa" in errors[0]


def test_polling_conflict_stops_polling(monkeypatch):
    stopped = []

    class Updater:
        async def start_polling(self, *, error_callback, **kwargs):
            error_callback(NetworkError("sin red"))
            asyncio.get_running_loop().call_soon(error_callback, Conflict("otro"))

        async def stop(self):
            stopped.append("updater")

    class Application:
        updater = Updater()

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def start(self):
            pass

        async def stop(self):
            stopped.append("app")

    class Core:
        async def wait_ready(self):
            return SimpleNamespace(name="Hanna")

        async def close(self):
            stopped.append("core")

    monkeypatch.setattr(app.CoreClient, "from_config", lambda *a, **k: Core())
    monkeypatch.setattr(app, "build_application", lambda *a, **k: Application())
    monkeypatch.setattr(app, "_start_alerts", lambda *a: None)
    with pytest.raises(Conflict):
        asyncio.run(asyncio.wait_for(app._serve_telegram(CONFIG, TOKEN, CONFIG["telegram"]), 5))
    assert stopped == ["updater", "app", "core"]


def test_rejected_token_is_not_retried_nor_logged(monkeypatch, registro):
    attempts = []

    async def rejected(*args):
        attempts.append(1)
        raise InvalidToken(f"The token `{TOKEN}` was rejected by the server.")

    monkeypatch.setattr(app, "_serve_telegram", rejected)
    asyncio.run(asyncio.wait_for(app.run_telegram(CONFIG), 5))
    assert attempts == [1] and "token" in text(registro)
    assert TOKEN not in text(registro, 0)


def test_token_is_redacted_from_every_log(monkeypatch, registro):
    async def leak(*args):
        try:
            raise RuntimeError(f"fallo en https://api.telegram.org/bot{TOKEN}/getUpdates")
        except RuntimeError:
            logging.getLogger("meka.otro").exception("URL https://x/bot%s/getMe", TOKEN)
            raise

    monkeypatch.setattr(app, "_serve_telegram", leak)
    fake_sleep(monkeypatch, 1)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(app.run_telegram(CONFIG))
    logged = text(registro, 0)
    assert "getUpdates" in logged and TOKEN not in logged


class Server:
    async def serve(self):
        await asyncio.sleep(0.05)


@pytest.mark.parametrize(
    "telegram,with_channels,expected",
    [
        ({}, False, 0),
        ({"with_core": False}, False, 0),
        ({"with_core": True}, False, 1),
        ({"with_core": True, "enabled": False}, False, 0),
        ({}, True, 1),
    ],
)
def test_when_the_core_starts_the_bot(monkeypatch, telegram, with_channels, expected):
    started = []

    async def bot(config):
        started.append(1)
        await asyncio.Event().wait()

    monkeypatch.setattr("server.app.build_server", lambda config: Server())
    monkeypatch.setattr(app, "run_telegram", bot)
    asyncio.run(run._serve({"telegram": telegram}, with_channels=with_channels))
    assert len(started) == expected


def test_a_broken_bot_never_takes_the_core_down(monkeypatch, registro):
    served = []

    class Slow:
        async def serve(self):
            await asyncio.sleep(0.05)
            served.append(1)

    async def broken(config):
        raise RuntimeError(f"explota bot{TOKEN}")

    monkeypatch.setattr("server.app.build_server", lambda config: Slow())
    monkeypatch.setattr(app, "run_telegram", broken)
    asyncio.run(run._serve({"telegram": {"with_core": True}}, with_channels=False))
    assert served == [1] and "Core sigue" in text(registro) and TOKEN not in text(registro, 0)
