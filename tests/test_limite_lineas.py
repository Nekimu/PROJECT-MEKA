"""Límite de 500 líneas por archivo de código con trinquete (scripts/limite_lineas.py)."""

import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "limite_lineas.py"


def git(repo: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True)


@pytest.fixture
def repo(tmp_path):
    git(tmp_path, "init", "-q")
    git(tmp_path, "config", "user.email", "t@example.invalid")
    git(tmp_path, "config", "user.name", "t")
    (tmp_path / "scripts").mkdir()
    return tmp_path


def escribir(repo: Path, ruta: str, lineas: int) -> None:
    archivo = repo / ruta
    archivo.parent.mkdir(parents=True, exist_ok=True)
    archivo.write_text("x = 1\n" * lineas, encoding="utf-8")


def config(repo: Path, excepciones: dict[str, int]) -> None:
    datos = {"limite": 500, "excepciones": excepciones}
    (repo / "scripts" / "limite_lineas.json").write_text(json.dumps(datos), encoding="utf-8")


def correr(repo: Path, *args: str):
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        cwd=repo,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )


def staged(repo: Path, ruta: str, lineas: int):
    escribir(repo, ruta, lineas)
    git(repo, "add", ruta)
    return correr(repo, "comprobar", "--staged")


def test_501_lineas_falla(repo):
    r = staged(repo, "scripts/nuevo.py", 501)
    assert r.returncode == 1
    assert "scripts/nuevo.py" in r.stdout
    assert "501" in r.stdout
    assert "500" in r.stdout
    assert "meka-flujo" in r.stdout


def test_500_lineas_pasa(repo):
    assert staged(repo, "scripts/nuevo.py", 500).returncode == 0


def test_se_mide_la_version_del_indice(repo):
    escribir(repo, "scripts/a.py", 10)
    git(repo, "add", "scripts/a.py")
    escribir(repo, "scripts/a.py", 900)  # copia de trabajo sin añadir: no cuenta
    assert correr(repo, "comprobar", "--staged").returncode == 0


def test_excepcion_que_crece_falla(repo):
    config(repo, {"pet/grande.js": 600})
    r = staged(repo, "pet/grande.js", 601)
    assert r.returncode == 1
    assert "pet/grande.js" in r.stdout


def test_excepcion_que_se_mantiene_pasa(repo):
    config(repo, {"pet/grande.js": 600})
    r = staged(repo, "pet/grande.js", 600)
    assert r.returncode == 0
    assert "bajó" not in r.stdout


def test_excepcion_que_baja_pasa_e_informa(repo):
    config(repo, {"pet/grande.js": 600})
    r = staged(repo, "pet/grande.js", 550)
    assert r.returncode == 0
    assert "grande.js bajó de 600 a 550" in r.stdout
    assert "ajustar" in r.stdout


def test_ajustar_baja_el_maximo_y_quita_la_excepcion(repo):
    config(repo, {"a.js": 700, "b.js": 600, "c.js": 800})
    escribir(repo, "a.js", 650)
    escribir(repo, "b.js", 480)
    escribir(repo, "c.js", 900)  # crecer nunca sube el máximo
    git(repo, "add", ".")
    assert correr(repo, "ajustar").returncode == 0
    datos = json.loads((repo / "scripts" / "limite_lineas.json").read_text(encoding="utf-8"))
    assert datos["excepciones"] == {"a.js": 650, "c.js": 800}


@pytest.mark.parametrize(
    "ruta",
    [
        "docs/guia.md",
        "datos.json",
        "pet/imagen.webp",
        "venv/lib/x.py",
        "node_modules/p/index.js",
        "data/export.py",
        "assets/script.js",
        "coordinacion/herramienta.py",
        "dist/app.js",
        "build/app.js",
        "pet/web/lib.min.js",
    ],
)
def test_se_ignoran_extensiones_y_rutas_excluidas(repo, ruta):
    assert staged(repo, ruta, 900).returncode == 0
    assert correr(repo, "comprobar", "--todo").returncode == 0


def test_todo_detecta_archivos_versionados(repo):
    escribir(repo, "run.py", 501)
    git(repo, "add", "run.py")
    assert correr(repo, "comprobar", "--todo").returncode == 1


def test_trabajo_pendiente_de_gemini_no_bloquea_con_el_json_base(repo):
    """Archivos enormes ya registrados: crecer hasta su medida actual de copia de trabajo."""
    escribir(repo, "pet/web/pet.js", 11576)
    escribir(repo, "pet/desktop/local_tasks.go", 322)
    git(repo, "add", ".")
    assert correr(repo, "base").returncode == 0
    assert correr(repo, "comprobar", "--staged").returncode == 0
    assert correr(repo, "comprobar", "--todo").returncode == 0


def test_repo_real_cumple_el_limite():
    r = subprocess.run(
        [sys.executable, str(SCRIPT), "comprobar", "--todo"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert r.returncode == 0, r.stdout


def test_renombrar_no_esquiva_el_limite(repo):
    escribir(repo, "a.py", 501)
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "base")
    git(repo, "mv", "a.py", "módulo nuevo.py")
    r = correr(repo, "comprobar", "--staged")
    assert r.returncode == 1
    assert "módulo nuevo.py" in r.stdout
