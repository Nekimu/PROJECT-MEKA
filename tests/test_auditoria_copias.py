"""Auditoría de las copias: cifrado obligatorio, cierre sin cuelgues y limpieza de secretos."""

import asyncio
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
import yaml

from core.backup import Backups, BackupService, service
from core.backup.crypto import BackupError
from core.backup.sources import redacted_config
from tests.backup_helpers import PASSPHRASE, backups, make_project, with_key

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def project(tmp_path):
    return make_project(tmp_path / "meka")


@pytest.fixture
def cloud(tmp_path):
    path = tmp_path / "drive"
    path.mkdir()
    return path


def ask():
    return PASSPHRASE


@pytest.mark.parametrize(
    "where",
    ["fuera/x.mekabk", "fuera/x.MEKABK", "drive/x.zip", "drive/Copias MEKA/x.zip",
     "drive/sub/x"],
)  # fmt: skip
def test_sin_cabecera_cifrada_no_se_acepta(project, cloud, tmp_path, where):
    b = with_key(backups(project, cloud))
    plain = b.create().local.read_bytes()
    copy = tmp_path / where
    copy.parent.mkdir(parents=True, exist_ok=True)
    copy.write_bytes(plain)
    with pytest.raises(BackupError, match="cifrad"):
        b.verify(copy, ask)
    with pytest.raises(BackupError, match="cifrad"):
        b.restore(copy, tmp_path / "destino", ask)
    assert not (tmp_path / "destino").exists()


@pytest.mark.skipif(sys.platform != "win32", reason="Windows ignora el punto final")
def test_el_punto_final_no_esquiva_la_cabecera(project, tmp_path):
    b = backups(project)
    copy = tmp_path / "x.mekabk"
    copy.write_bytes(b.create().local.read_bytes())
    with pytest.raises(BackupError, match="cifrad"):
        b.verify(Path(f"{copy}."), ask)


def test_las_locales_y_las_cifradas_siguen_funcionando(project, cloud, tmp_path):
    b = with_key(backups(project, cloud))
    result = b.create()
    for copy, target in ((result.local, "a"), (result.cloud, "b")):
        assert b.verify(copy, ask)["files"]
        b.restore(copy, tmp_path / target, ask)


HUNG = """
import asyncio, sys, threading, time
from core.backup import Backups, BackupService, service
started = threading.Event()
def hung(self, force=False):
    started.set()
    time.sleep(120)
Backups.create = hung
service.STOP_SECONDS = 1
async def go():
    s = BackupService(Backups({"backup": {}}, root=sys.argv[1]))
    await s.start()
    while not started.is_set():
        await asyncio.sleep(0.01)
    await s.stop()
asyncio.run(go())
print("fin")
"""


def test_una_copia_colgada_no_impide_salir(tmp_path):
    done = subprocess.run(
        [sys.executable, "-c", HUNG, str(tmp_path)],
        cwd=ROOT, capture_output=True, text=True, timeout=60,
    )  # fmt: skip
    assert done.returncode == 0 and "fin" in done.stdout, done.stderr


def test_al_parar_se_espera_un_poco_a_la_copia_en_curso(project, monkeypatch):
    started, finished = threading.Event(), threading.Event()

    def slowish(self, force=False):
        started.set()
        time.sleep(0.5)
        finished.set()

    monkeypatch.setattr(Backups, "create", slowish)

    async def go():
        svc = BackupService(backups(project))
        await svc.start()
        while not started.is_set():
            await asyncio.sleep(0.01)
        await svc.stop()
        assert finished.is_set()

    asyncio.run(go())
    assert 1 <= service.STOP_SECONDS <= 10


def test_config_local_sin_credenciales(tmp_path):
    path = tmp_path / "config_local.yml"
    secretos = {f"S{i}-SECRETO" for i in range(10)}
    path.write_text(
        "headers: {Authorization: Bearer S0-SECRETO, Cookie: sid=S1-SECRETO, "
        "X-Auth: S2-SECRETO, x_auth_user: S3-SECRETO}\n"
        "pin: S4-SECRETO\n"
        "a: 'rtsp://ana:S5-SECRETO@casa/v'\n"
        "b: 'http://ana:p@S6-SECRETO@casa/v'\n"
        "c: 'https://x.y/v?lang=es&token=S7-SECRETO&n=1'\n"
        "d: ['https://x.y/v?api_key=S8-SECRETO', 'https://x.y/?client_secret=S9-SECRETO#f']\n"
        "ping_seconds: 5\nmax_tokens: 100\nweb: 'https://x.y/v?lang=es'\n",
        encoding="utf-8",
    )
    text = redacted_config(path).decode()
    assert not [s for s in secretos if s in text]
    data = yaml.safe_load(text)
    assert data["ping_seconds"] == 5 and data["max_tokens"] == 100
    assert data["web"] == "https://x.y/v?lang=es"
    assert "lang=es" in data["c"] and "n=1" in data["c"]
