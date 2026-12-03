"""Tests del tablero compartido de tareas (scripts/tareas.py y scripts/tablero/)."""

import io
import json
import subprocess
from pathlib import Path

import pytest

from scripts import tareas

datos, gitsync, hooks = tareas.datos, tareas.gitsync, tareas.hooks

REAL_DATA = Path(__file__).resolve().parent.parent / "coordinacion" / "tareas.json"
# El tablero es local (coordinacion/ está en .gitignore): en un clon o en CI no existe
pytestmark = pytest.mark.skipif(not REAL_DATA.exists(), reason="sin tablero local (coordinacion/)")


@pytest.fixture
def board(tmp_path, monkeypatch):
    """Copia el tablero real a un repositorio git temporal."""
    (tmp_path / "coordinacion").mkdir()
    db = json.loads(REAL_DATA.read_text(encoding="utf-8"))
    archived = REAL_DATA.parent / "archivo" / "tareas-archivadas.jsonl"
    if archived.exists():  # Las tareas de los tests (T-003...) pueden estar archivadas
        lines = archived.read_text(encoding="utf-8").splitlines()
        db["tareas"] = [json.loads(line) for line in lines if line.strip()] + db["tareas"]
    (tmp_path / "coordinacion" / "tareas.json").write_text(json.dumps(db), encoding="utf-8")
    monkeypatch.setattr(datos, "RUTAS", datos.Rutas(tmp_path))
    for args in (["init", "-q"], ["config", "user.name", "t"], ["config", "user.email", "t@t"]):
        subprocess.run(["git", *args], cwd=tmp_path, check=True)
    return tmp_path


def commit(repo: Path, path: str, message: str):
    file = repo / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(message, encoding="utf-8")
    subprocess.run(["git", "add", path], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", message], cwd=repo, check=True)


def test_el_tablero_real_es_valido():
    db = json.loads(REAL_DATA.read_text(encoding="utf-8"))
    ids = [t["id"] for t in db["tareas"]]
    assert len(ids) == len(set(ids))
    for t in db["tareas"]:
        assert t["responsable"] in db["agentes"]
        assert t["estado"] in datos.ESTADOS
        assert t["prioridad"] in datos.PRIORIDADES
        assert set(t["depende_de"]) <= set(ids) | tareas.archivo.archived_ids()


@pytest.mark.parametrize(
    ("ruta", "dueño"),
    [
        ("pet/web/pet.js", "antigravity"),
        ("pet/src-tauri/tauri.conf.json", "antigravity"),
        ("tests/test_pet_skins.py", "antigravity"),  # Excepción dentro de tests/**
        ("tests/test_server.py", "claude"),
        ("server/app.py", "claude"),
        ("config.yml", "claude"),
        ("README.md", "compartido"),
        ("coordinacion/tareas.json", "compartido"),
    ],
)
def test_propietario(ruta, dueño):
    db = json.loads(REAL_DATA.read_text(encoding="utf-8"))
    assert datos.owner(db, ruta) == dueño


def test_hook_bloquea_archivos_del_otro_agente(board, monkeypatch, capsys):
    db = datos.load()
    monkeypatch.setattr(
        "sys.stdin", io.StringIO(json.dumps({"tool_input": {"file_path": "pet/web/pet.js"}}))
    )
    hooks.pretooluse(db, "claude")
    out = json.loads(capsys.readouterr().out)
    assert out["hookSpecificOutput"]["permissionDecision"] == "deny"

    monkeypatch.setattr(
        "sys.stdin", io.StringIO(json.dumps({"tool_input": {"file_path": "core/engine.py"}}))
    )
    hooks.pretooluse(db, "claude")
    assert capsys.readouterr().out == ""


def test_sync_actualiza_estados_desde_los_commits(board):
    # Estado inicial fijo: el test no puede depender del tablero real
    db = datos.load()
    for task_id in ("T-003", "T-004"):
        datos.find(db, task_id).update(estado="pendiente", commits=[])
    datos.save(db)
    commit(board, "core/a.py", "feat: empiezo la confirmación (T-003)")
    commit(board, "core/b.py", "feat: manos de solo lectura, cierra T-004")
    db = datos.load()
    cambios = gitsync.sync(db)
    assert sorted(cambios) == ["T-003 -> en_progreso", "T-004 -> hecha"]
    assert len(datos.find(db, "T-003")["commits"]) == 1
    assert gitsync.sync(db) == []  # Idempotente


def test_commit_que_mezcla_areas_se_rechaza(board, capsys):
    db = datos.load()
    for path in ("pet/web/pet.js", "server/app.py"):
        (board / path).parent.mkdir(parents=True, exist_ok=True)
        (board / path).write_text("x", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=board, check=True)
    msg = board / "MSG"
    msg.write_text("cambios (T-003)", encoding="utf-8")
    assert gitsync.check_commit(db, str(msg)) == 1

    subprocess.run(["git", "reset", "-q", "pet/web/pet.js"], cwd=board, check=True)
    assert gitsync.check_commit(db, str(msg)) == 0


def test_cli_nueva_y_estado(board, capsys):
    assert (
        tareas.main(
            [
                "nueva",
                "--agente",
                "antigravity",
                "--titulo",
                "Menú",
                "--archivos",
                "pet/web/pet.css",
            ]
        )
        == 0
    )
    db = datos.load()
    nueva = db["tareas"][-1]
    assert nueva["responsable"] == "antigravity" and nueva["estado"] == "pendiente"
    tareas.main(
        ["estado", nueva["id"], "en_revision", "--agente", "antigravity", "--nota", "listo"]
    )
    assert datos.find(datos.load(), nueva["id"])["estado"] == "en_revision"
    assert "Menú" in (board / "coordinacion" / "TABLERO.md").read_text(encoding="utf-8")

    with pytest.raises(SystemExit):  # Archivos de otra área
        tareas.main(
            ["nueva", "--agente", "claude", "--titulo", "x", "--archivos", "pet/web/pet.js"]
        )


# --- Archivo: el tablero no crece sin límite y no se pierde nada ---


def _vieja(db, n, estado="hecha", fecha="2026-01-01T10:00:00-06:00"):
    task = datos.new_task(db, "claude", f"tarea {n}")
    task["estado"], task["actualizada"] = estado, fecha
    task["historial"].append(
        {"fecha": fecha, "estado": estado, "por": "claude", "nota": f"nota {n}"}
    )
    return task


def test_archivar_conserva_abiertas_recientes_y_dependencias(board):
    db = {**datos.load(), "tareas": []}
    viejas = [_vieja(db, n) for n in range(15)]
    abierta = datos.new_task(db, "claude", "abierta", depende_de=[viejas[0]["id"]])
    reciente = _vieja(db, 99, fecha=datos.now())
    ids = tareas.archivo.archivar(db, dias=7, conservar=3)
    quedan = {t["id"] for t in db["tareas"]}
    assert {abierta["id"], reciente["id"], viejas[0]["id"]} <= quedan  # La dependencia se queda
    assert len(quedan) == 4  # abierta + las 3 cerradas más recientes (incluye su dependencia)
    assert set(ids).isdisjoint(quedan) and len(ids) + len(quedan) == 17
    nueva = datos.new_task(db, "claude", "otra")
    assert int(nueva["id"][2:]) > max(int(i[2:]) for i in ids)  # Los números no se reutilizan
    archivadas = tareas.archivo.load()
    assert {t["id"] for t in archivadas} == set(ids)
    assert archivadas[0]["historial"][-1]["nota"].startswith("nota")  # Completas, con historial
    indice = (board / "coordinacion" / "archivo" / "INDICE.md").read_text(encoding="utf-8")
    assert all(i in indice for i in ids)
    assert tareas.archivo.buscar(db, "nota 5")  # Se encuentra aunque esté archivada


def test_ningun_archivo_generado_pasa_de_1000_lineas(board, monkeypatch):
    db = {**datos.load(), "tareas": []}
    for n in range(1300):
        _vieja(db, n)
    tareas.archivo.archivar(db, dias=0, conservar=0)
    carpeta = board / "coordinacion" / "archivo"
    for path in carpeta.glob("INDICE*.md"):
        assert len(path.read_text(encoding="utf-8").splitlines()) <= tareas.archivo.MAX_LINEAS
    assert len(list(carpeta.glob("INDICE*.md"))) == 2
    for n in range(400):  # Muchas cerradas recientes: el tablero recorta el detalle
        _vieja(db, 2000 + n, fecha=datos.now())
    tareas.vista.render(db)
    board_md = (board / "coordinacion" / "TABLERO.md").read_text(encoding="utf-8")
    assert len(board_md.splitlines()) <= tareas.archivo.MAX_LINEAS


def test_critica_va_primero(board):
    db = datos.load()
    datos.new_task(db, "claude", "fuga de datos", prioridad="critica")
    assert "CRÍTICAS" in tareas.vista.summary(db).splitlines()[0]
    tareas.vista.render(db)
    assert "fuga de datos" in (board / "coordinacion" / "TABLERO.md").read_text(encoding="utf-8")
