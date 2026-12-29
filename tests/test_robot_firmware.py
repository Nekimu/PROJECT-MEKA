"""El cliente del robot (C++, el mismo código que lleva el ESP32) contra MEKA Core de verdad.

Necesita los programas de prueba del firmware compilados (robot/firmware/test/CMakeLists.txt) y
su carpeta en MEKA_ROBOT_BUILD; sin ellos se salta. En CI lo hace el trabajo «Tests».
"""

import os
import shutil
import socket
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn

from server.app import create_app
from tests.test_server import make_engine

BUILD = Path(os.environ.get("MEKA_ROBOT_BUILD") or "no-compilado")
CLIENT = BUILD / "core_client"

pytestmark = pytest.mark.skipif(
    not CLIENT.is_file() or shutil.which("ffmpeg") is None,
    reason="firmware sin compilar (MEKA_ROBOT_BUILD) o sin FFmpeg",
)


class SineTTS:
    """Una «voz» de duración conocida, en OGG/Opus como la de verdad."""

    def __init__(self, folder):
        self.folder = folder
        self.count = 0

    async def generate_audio(self, text, private=False):
        self.count += 1
        path = self.folder / f"voz_{self.count}.ogg"
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "sine=d=1:r=48000", str(path)],
            check=True,
        )
        return path

    def release(self):
        pass

    def unload(self):
        pass

    def check_health(self):
        return True


@pytest.fixture
def core(tmp_path):
    engine = make_engine(tmp_path, "¡Hola! --- ¿Jugamos?")
    engine.tts = SineTTS(tmp_path)
    heard = {}

    def transcribe(path):
        heard["wav"] = Path(path).read_bytes()
        return "hola"

    engine.stt.transcribe = transcribe
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    config = {"server": {"token": "secreto", "remote_token": "remoto", "port": port}}
    app = create_app(config, engine, startup_checks=False)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    limit = time.monotonic() + 30
    while not server.started:
        assert thread.is_alive() and time.monotonic() < limit, "MEKA Core no arrancó"
        time.sleep(0.02)
    yield port, heard
    server.should_exit = True
    thread.join(10)


def robot(port, *args, token="remoto"):
    command = [str(CLIENT), str(port), token, *args]
    return subprocess.run(command, capture_output=True, text=True, timeout=60, check=True).stdout


def samples(line):
    return int(line.split("muestras=")[1].split()[0])


def test_pregunta_por_voz_y_oye_todas_las_frases(core):
    port, heard = core
    lines = robot(port, "pregunta").splitlines()
    assert lines[0] == "respuesta ok=1 estado=200"
    assert [line for line in lines if line.startswith("dice")] == ["dice ¡Hola!", "dice ¿Jugamos?"]
    spoken = [line for line in lines if line.startswith("audio")]
    assert len(spoken) == 2
    for line in spoken:
        assert "ok=1" in line and samples(line) == pytest.approx(16000, abs=400)  # 1 s a 16 kHz
    assert heard["wav"][:4] == b"RIFF" and len(heard["wav"]) == 44 + 32000  # Llegó intacto


def test_dice_un_aviso(core):
    lines = robot(core[0], "di", 'Paga la "luz"').splitlines()
    assert lines[0] == "voz id=1 estado=200"
    assert "ok=1" in lines[1]


def test_con_un_token_malo_no_se_cuelga(core):
    assert robot(core[0], "pregunta", token="malo").strip() == "respuesta ok=0 estado=401"
