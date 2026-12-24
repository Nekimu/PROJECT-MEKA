"""T-042: segunda capa de aislamiento de las manos (integridad baja de Windows)."""

import asyncio
import json
import sys

import pytest

from core.hands import Hands, HandsError, sandbox, sandbox_worker
from core.hands.policy import Folder
from core.hands.writer import Change

windows = pytest.mark.skipif(sys.platform != "win32", reason="La integridad baja es de Windows")


def test_el_trabajador_no_sale_de_la_carpeta(tmp_path):
    root = tmp_path / "ordenar"
    root.mkdir()
    job = {
        "op": "write",
        "root": str(root),
        "targets": [str(tmp_path / "fuera.txt")],
        "content": "x",
    }
    with pytest.raises(PermissionError):
        sandbox_worker.apply(job)
    job["targets"] = [str(root / ".." / "fuera.txt")]
    with pytest.raises(PermissionError):
        sandbox_worker.apply(job)
    job["targets"] = [str(root / "dentro.txt")]
    sandbox_worker.apply(job)
    assert (root / "dentro.txt").read_text(encoding="utf-8") == "x"


def test_el_trabajador_devuelve_el_error_sin_traza(tmp_path):
    job, out = tmp_path / "job.json", tmp_path / "out.json"
    job.write_text(json.dumps({"op": "rm -rf", "root": str(tmp_path), "targets": []}))
    assert sandbox_worker.main(["w", str(job), str(out), str(tmp_path)]) == 1
    assert json.loads(out.read_text()) == {
        "ok": False, "error": "ValueError", "message": "Operación desconocida: rm -rf"
    }  # fmt: skip


def test_modos_de_configuracion():
    assert sandbox.build({}).mode == "low_integrity"  # Seguro por defecto
    assert sandbox.build({"hands": {"sandbox": "off"}}).mode == "off"
    assert sandbox.build({"hands": {"sandbox": "docker"}}).mode == "low_integrity"


def test_sin_aislamiento_no_se_escribe(tmp_path, monkeypatch):
    folder = tmp_path / "ordenar"
    folder.mkdir()
    hands = Hands({"hands": {"folders": {"ordenar": {"path": str(folder), "writable": True}}}})
    hands.confirmations = hands.restore_points = object()  # Llegaría a pedir permiso
    hands.sandbox.available = False  # Linux, macOS o un Windows sin la API
    with pytest.raises(HandsError) as e:
        asyncio.run(hands.write("ordenar", "nota.txt", "hola"))
    assert e.value.status == 503 and not (folder / "nota.txt").exists()


@windows
def test_windows_bloquea_aunque_el_codigo_se_equivoque(tmp_path):
    """Aunque el plan y el trabajador dejaran pasar una ruta mala, el sistema la bloquea."""
    folder = tmp_path / "ordenar"
    folder.mkdir()
    outside = tmp_path / "otra-carpeta"
    outside.mkdir()
    box = sandbox.LowIntegritySandbox()
    authorized = Folder("ordenar", folder)
    box.apply(Change("write", ["a.txt"], "", (folder / "a.txt",), "dentro"), authorized)
    assert (folder / "a.txt").read_text(encoding="utf-8") == "dentro"
    # Simula un fallo: la "carpeta autorizada" pasa a ser el padre (el trabajador lo aceptaría),
    # pero el padre no tiene la etiqueta baja: Windows deniega la escritura
    box._prepared.add(tmp_path.resolve())
    wrong = Folder("ordenar", tmp_path)
    with pytest.raises(HandsError) as e:
        box.apply(Change("write", ["x"], "", (outside / "robo.txt",), "x"), wrong)
    assert e.value.status == 403 and not (outside / "robo.txt").exists()


@windows
def test_mover_y_borrar_con_aislamiento(tmp_path):
    folder = tmp_path / "ordenar"
    folder.mkdir()
    (folder / "a.txt").write_text("a", encoding="utf-8")
    box, authorized = sandbox.LowIntegritySandbox(), Folder("ordenar", folder)
    box.apply(Change("move", [], "", (folder / "a.txt", folder / "sub" / "b.txt")), authorized)
    assert (folder / "sub" / "b.txt").exists() and not (folder / "a.txt").exists()
    box.apply(Change("delete", [], "", (folder / "sub" / "b.txt",)), authorized)
    assert not (folder / "sub" / "b.txt").exists()
