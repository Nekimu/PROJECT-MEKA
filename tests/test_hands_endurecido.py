"""Endurecimiento de las manos (paquete B): ADS, reservados, denylist, ejecutables, deshacer."""

import asyncio
import subprocess
import sys

import pytest

from core.confirmations import ConfirmationRegistry
from core.events import EventBus
from core.hands import Hands, HandsError, sandbox_worker
from core.hands.policy import Folder, parse_folders
from core.hands.restore import RestorePoints
from tests.test_hands_changes import answer

WIN = sys.platform == "win32"


def make(tmp_path, **extra):
    folder = tmp_path / "ordenar"
    folder.mkdir()
    bus = EventBus()
    config = {"hands": {"sandbox": "off", "folders": {"o": {"path": str(folder), "writable": True}},
                        **extra}}  # fmt: skip
    hands = Hands(
        config,
        bus,
        confirmations=ConfirmationRegistry(bus, default_timeout=5),
        restore_points=RestorePoints(tmp_path / "data", tmp_path / "meka.db"),
    )
    return hands, folder


@pytest.mark.parametrize(
    "path",
    [".env:x", ".git:x", "k.pem:x", ".ssh:x", "ok.txt:evil", "sub/a.txt:s", "CON", "nul.txt",
     "aux", "COM1", "lpt9.log", "Con.txt", "a.", "b ", "sub./x.txt", "sub /x.txt"],
)  # fmt: skip
def test_rutas_peligrosas_rechazadas(tmp_path, path):
    hands, _ = make(tmp_path)
    with pytest.raises(HandsError) as e:
        asyncio.run(hands.write("o", path, "x"))
    assert e.value.status == 400
    with pytest.raises(HandsError) as e:
        asyncio.run(hands.read("o", path))
    assert e.value.status == 400
    with pytest.raises(HandsError) as e:
        asyncio.run(hands.move("o", "a.txt", path))
    assert e.value.status == 400


@pytest.mark.parametrize(
    "name",
    [".git-credentials", ".NETRC", "_netrc", ".npmrc", ".pypirc", "k.PPK", "x.gpg", "x.asc",
     "x.kdbx", "a.tfstate", "a.tfvars", "Secrets.json", "credentials.json", "id_rsa", "id_foo",
     ".aws/c", ".azure/c", ".kube/config", ".docker/config.json"],
)  # fmt: skip
def test_denylist_ampliada(tmp_path, name):
    hands, _ = make(tmp_path)
    with pytest.raises(HandsError) as e:
        asyncio.run(hands.write("o", name, "x"))
    assert e.value.status == 403


def test_confirmacion_con_extracto_y_danger(tmp_path):
    hands, folder = make(tmp_path, block_executables=False)
    seen = []
    content = "echo hola\n\n\n\n" + "x" * 500
    original = hands.confirmations.ask

    async def spy(action, **kw):
        seen.append((action, kw["details"]))
        return await original(action, **kw)

    hands.confirmations.ask = spy
    answer(hands, hands.write("o", "a.bat", content))
    action, details = seen[-1]
    assert details["danger"] is True and "ATENCIÓN" in action
    assert details["preview"].startswith("echo hola") and len(details["preview"]) <= 301
    assert "\n\n\n" not in details["preview"]
    answer(hands, hands.write("o", "n.txt", "hola"))
    assert seen[-1][1]["danger"] is False and seen[-1][1]["preview"] == "hola"
    assert (folder / "a.bat").exists()


def test_bloqueo_ejecutables_por_defecto(tmp_path):
    hands, folder = make(tmp_path)
    (folder / "a.txt").write_text("x", encoding="utf-8")
    for name in ("x.bat", "x.PS1", "x.exe", "x.py", "x.lnk"):
        with pytest.raises(HandsError) as e:
            asyncio.run(hands.write("o", name, "x"))
        assert e.value.status == 403
    with pytest.raises(HandsError) as e:
        asyncio.run(hands.move("o", "a.txt", "m.cmd"))
    assert e.value.status == 403
    assert not (folder / "x.bat").exists()


@pytest.mark.skipif(not WIN, reason="junction solo en Windows")
def test_restore_aborta_con_junction(tmp_path):
    hands, folder = make(tmp_path)
    (folder / "sub").mkdir()
    answer(hands, hands.write("o", "sub/nuevo.txt", "hecho"))
    fuera = tmp_path / "fuera"
    fuera.mkdir()
    (fuera / "nuevo.txt").write_text("importante", encoding="utf-8")
    (folder / "sub" / "nuevo.txt").unlink()
    (folder / "sub").rmdir()
    subprocess.run(["cmd", "/c", "mklink", "/J", str(folder / "sub"), str(fuera)], check=True,
                   capture_output=True)  # fmt: skip
    with pytest.raises(HandsError) as e:
        answer(hands, hands.undo("o"))
    assert e.value.status == 409
    assert (fuera / "nuevo.txt").read_text(encoding="utf-8") == "importante"


def test_worker_rechaza_raiz_no_coincidente(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    job = {"op": "write", "root": str(a), "targets": [str(a / "x.txt")], "content": "x"}
    with pytest.raises(PermissionError):
        sandbox_worker.apply(job, str(b))
    sandbox_worker.apply(job, str(a))
    assert (a / "x.txt").exists()


def test_worker_rechaza_nombres_peligrosos(tmp_path):
    for name in ("ok.txt:evil", "NUL", "a."):
        job = {"op": "write", "root": str(tmp_path), "targets": [str(tmp_path / name)]}
        with pytest.raises(PermissionError):
            sandbox_worker.apply(job, str(tmp_path))


def test_parse_folders_sigue_igual(tmp_path):
    assert isinstance(parse_folders({"hands": {"folders": {"x": str(tmp_path)}}})["x"], Folder)
