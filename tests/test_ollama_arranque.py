"""Arranque automático de Ollama: nunca se lanza el real; todo con dobles y puertos libres."""

import asyncio
import json
import logging
import socket
import subprocess
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import pytest

from ai import ollama_boot
from ai.providers.ollama import OllamaProvider
from ai.service import AIService
from core.memory import MemoryStore
from core.persona import load_persona
from core.semantic import OllamaEmbedder, SemanticMemory

PERSONA = load_persona("marin")
REMOTE = ["http://192.168.1.20:11434", "https://127.0.0.1:11434", "http://a.invalid:11434"]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def config(url="http://127.0.0.1:45999", **ai):
    return {"ai": {"providers": {"ollama": {"base_url": url}}, **ai}}


class FakeOllama(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._send({"version": "0.0.0"})

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.path == "/api/embed":
            self._send({"model": "m", "embeddings": [[1.0, 0.0]]})
        else:
            self._send({"model": "m", "message": {"role": "assistant", "content": "ya estoy"}})


@contextmanager
def fake_server(port):
    server = ThreadingHTTPServer(("127.0.0.1", port), FakeOllama)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield
    finally:
        server.shutdown()
        server.server_close()


@pytest.fixture
def activado(monkeypatch):
    monkeypatch.delenv(ollama_boot.ENV_SWITCH, raising=False)


@pytest.fixture
def registro():
    records = []

    class Collect(logging.Handler):
        def emit(self, record):
            records.append(record)

    handler = Collect()
    logger = logging.getLogger("meka")
    logger.addHandler(handler)
    yield records
    logger.removeHandler(handler)


@pytest.fixture
def lanzado(monkeypatch, tmp_path):
    """Sustituye Popen: registra cómo se habría lanzado, sin lanzar nada."""
    calls = []
    exe = tmp_path / "ollama.exe"
    exe.write_bytes(b"")

    def popen(args, **kwargs):
        calls.append((args, kwargs))
        return SimpleNamespace(poll=lambda: None)

    monkeypatch.setattr(ollama_boot.subprocess, "Popen", popen)
    monkeypatch.setattr(ollama_boot, "find_executable", lambda: exe)
    return calls


def responses(monkeypatch, *values):
    queue = list(values)
    monkeypatch.setattr(
        ollama_boot, "responds", lambda url: queue.pop(0) if len(queue) > 1 else queue[0]
    )


def test_disabled_by_default_in_the_suite_and_by_config(monkeypatch, lanzado):
    assert ollama_boot.ensure(config()) == "desactivado"
    monkeypatch.delenv(ollama_boot.ENV_SWITCH)
    responses(monkeypatch, False)
    assert ollama_boot.ensure(config(ollama_autostart=False)) == "desactivado"
    assert lanzado == []


@pytest.mark.parametrize("url", [*REMOTE, "http://127.0.0.1:9"])
def test_only_local_http_addresses(activado, lanzado, monkeypatch, url):
    responses(monkeypatch, False)
    assert ollama_boot.ensure(config(url)) == "no_aplica"
    assert lanzado == []


@pytest.mark.parametrize("url", ["http://127.0.0.1:45999", "localhost:45999", "http://[::1]:45999"])
def test_local_forms_are_started(activado, lanzado, monkeypatch, url):
    responses(monkeypatch, False, True)
    assert ollama_boot.ensure(config(url), poll=0.01) == "arrancado"
    assert len(lanzado) == 1


def test_left_alone_if_unneeded_or_already_running(activado, lanzado, monkeypatch):
    responses(monkeypatch, True)
    only_cloud = {"ai": {"provider": "claude", "privacy": {"provider": "openai_compat"}}}
    assert ollama_boot.ensure(only_cloud) == "no_aplica"
    assert ollama_boot.ensure(config()) == "activo"
    assert lanzado == []


def test_launch_is_safe(activado, lanzado, monkeypatch):
    monkeypatch.setenv("TELEGRAM_TOKEN", "123:secreto")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "secreto")
    monkeypatch.setenv("MEKA_API_TOKEN", "secreto")
    monkeypatch.setenv("OLLAMA_MODELS", "C:/modelos")
    responses(monkeypatch, False, True)
    ollama_boot.ensure(config(), poll=0.01)
    [(args, kwargs)] = lanzado
    assert args[1:] == ["serve"] and args[0].endswith("ollama.exe")
    assert not kwargs.get("shell")
    assert kwargs["stdout"] == kwargs["stderr"] == subprocess.DEVNULL
    assert kwargs["env"]["OLLAMA_HOST"] == "127.0.0.1:45999"
    assert kwargs["env"]["OLLAMA_MODELS"] == "C:/modelos"
    assert not {"TELEGRAM_TOKEN", "ANTHROPIC_API_KEY", "MEKA_API_TOKEN"} & set(kwargs["env"])
    if ollama_boot.os.name == "nt":
        assert kwargs["creationflags"] & subprocess.CREATE_NO_WINDOW


def test_only_once_per_start(activado, lanzado, monkeypatch):
    responses(monkeypatch, False)
    assert ollama_boot.ensure(config(), wait=0.05, poll=0.01) == "fallo"
    assert ollama_boot.ensure(config(), wait=0.05, poll=0.01) == "fallo"
    assert len(lanzado) == 1


def test_someone_else_starts_it_at_the_same_time(activado, lanzado, monkeypatch):
    """Nuestro `serve` muere porque el puerto ya está ocupado, pero Ollama responde."""
    monkeypatch.setattr(
        ollama_boot.subprocess, "Popen", lambda *a, **k: SimpleNamespace(poll=lambda: 1)
    )
    responses(monkeypatch, False, False, True)
    assert ollama_boot.ensure(config(), poll=0.01) == "arrancado"


def test_stop_cuts_the_wait(activado, lanzado, monkeypatch):
    responses(monkeypatch, False)
    stop = threading.Event()
    stop.set()
    assert ollama_boot.ensure(config(), stop, wait=30, poll=0.01) == "arrancando"


@pytest.mark.parametrize(
    "exe,error,state",
    [(None, None, "no_instalado"), ("ollama.exe", OSError("no"), "fallo")],
)
def test_problem_is_visible_and_logged_once(
    activado, monkeypatch, tmp_path, registro, exe, error, state
):
    def popen(*args, **kwargs):
        raise error

    if error:  # Sin ejecutable no se llega a lanzar (y `platform` también usa Popen)
        monkeypatch.setattr(ollama_boot.subprocess, "Popen", popen)
    monkeypatch.setattr(ollama_boot, "find_executable", lambda: exe and tmp_path / exe)
    responses(monkeypatch, False)
    assert ollama_boot.ensure(config()) == state
    ollama_boot.ensure(config())
    assert len([r for r in registro if r.levelno >= logging.ERROR]) == 1
    assert "Ollama" in ollama_boot.user_message()
    service = AIService(
        config(f"http://127.0.0.1:{free_port()}"),
        memory=MemoryStore(tmp_path / "m.db"),
        persona=PERSONA,
    )
    answer = asyncio.run(service.answer(1, 1, "hola", use_memory=False))
    assert not answer.ok and answer.messages == [ollama_boot.user_message()]
    assert ollama_boot.describe_problem() in service.describe()


def test_ai_and_memory_recover_without_restart(activado, monkeypatch, tmp_path):
    port = free_port()
    url = f"http://127.0.0.1:{port}"
    monkeypatch.setattr(ollama_boot, "find_executable", lambda: None)
    assert ollama_boot.ensure(config(url)) == "no_instalado"
    store = MemoryStore(tmp_path / "m.db")
    store.add_fact(1, "mi perro se llama Toby")
    semantic = SemanticMemory(store, OllamaEmbedder({"base_url": url}))
    service = AIService(config(url), memory=store, persona=PERSONA, semantic=semantic)

    async def turn():
        answer = await service.answer(1, 1, "hola", use_memory=False)
        return answer, await semantic.search(1, "mascota")

    answer, found = asyncio.run(turn())
    assert not answer.ok and found == []
    with fake_server(port):
        answer, found = asyncio.run(turn())
    assert answer.ok and answer.messages == ["ya estoy"]
    assert [fact for fact, _ in found] == ["mi perro se llama Toby"]
    assert ollama_boot.user_message() is None and "Ollama:" not in service.describe()


def test_auto_model_warns_only_once_while_down(registro):
    class Down:
        def list(self):
            raise ConnectionError("caído")

    provider = OllamaProvider({"model": "auto", "auto_state": ""}, client=Down())
    provider._settle_auto()
    provider._settle_auto()
    assert len([r for r in registro if r.levelno >= logging.ERROR]) == 1


@pytest.fixture
def sin_instalacion(monkeypatch, tmp_path):
    for name in ("LOCALAPPDATA", "ProgramFiles", "ProgramW6432"):
        monkeypatch.setenv(name, str(tmp_path / name))
    monkeypatch.setattr(ollama_boot, "POSIX_PATHS", ())
    return tmp_path


def touch(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"")
    path.chmod(0o755)
    return path


NAME = "ollama.exe" if ollama_boot.os.name == "nt" else "ollama"


@pytest.mark.skipif(ollama_boot.os.name != "nt", reason="rutas de Windows")
def test_known_install_path_wins(sin_instalacion, monkeypatch):
    known = touch(sin_instalacion / "LOCALAPPDATA" / "Programs" / "Ollama" / NAME)
    other = touch(sin_instalacion / "otro" / NAME)
    monkeypatch.setenv("PATH", str(other.parent))
    assert ollama_boot.find_executable() == known


def test_path_search_rejects_cwd_and_repo(sin_instalacion, monkeypatch):
    here = touch(sin_instalacion / "aqui" / NAME)
    repo = touch(sin_instalacion / "repo" / "venv" / NAME)
    good = touch(sin_instalacion / "bin" / NAME)
    monkeypatch.chdir(here.parent)
    monkeypatch.setattr(ollama_boot, "BASE_DIR", sin_instalacion / "repo")
    bad = [".", "", "relativa", str(here.parent), str(repo.parent), r"\\equipo\recurso"]
    monkeypatch.setenv("PATH", ollama_boot.os.pathsep.join([*bad, str(good.parent)]))
    assert ollama_boot.find_executable() == good
    monkeypatch.setenv("PATH", ollama_boot.os.pathsep.join(bad))
    assert ollama_boot.find_executable() is None


def test_probe_against_a_fake_server():
    port = free_port()
    with fake_server(port):
        assert ollama_boot.responds(f"http://127.0.0.1:{port}")
    assert not ollama_boot.responds(f"http://127.0.0.1:{free_port()}")


def test_engine_boots_it_before_the_checks(monkeypatch):
    from core.engine import MekaEngine

    seen = []
    monkeypatch.setattr(ollama_boot, "ensure", lambda cfg, stop=None: seen.append(cfg))
    fake = SimpleNamespace(config=config(), _health_checks=lambda: {})
    MekaEngine.wait_until_ready(fake)
    assert seen == [fake.config]
