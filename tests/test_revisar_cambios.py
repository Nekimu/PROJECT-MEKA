"""Hooks pre-commit y pre-push (scripts/revisar_*.py) en repositorios desechables."""

import io
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import revisar_cambios  # noqa: E402
import revisar_push  # noqa: E402
import revisar_secretos  # noqa: E402

# Falsos y construidos por partes: ni este escáner ni GitHub deben verlos en el archivo
FALSOS = {
    "token de Telegram": "1234567890" + ":" + "A1b2C" * 7,
    "clave de AWS": "AKIA" + "ABCD1234EFGH5678",
    "token de GitHub": "ghp" + "_" + "a1B2" * 9,
    "clave de Google": "AIza" + "a1B2c" * 7,
    "clave de Anthropic": "sk-" + "ant-" + "a1B2c3D4" * 3,
    "clave de OpenAI": "sk-" + "proj-" + "a1B2c3D4" * 3,
    "llave privada": "-----BEGIN " + "RSA PRIVATE KEY-----",
}
CARPETA = "C:" + "\\Users\\" + "pepito\\notas.txt"
CHOQUE = "<" * 7 + " HEAD"


@pytest.fixture(autouse=True)
def _git_aislado(monkeypatch):
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")


def git(repo: Path, *args: str) -> str:
    r = subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True)
    return r.stdout.decode("utf-8", "replace").strip()


def escribir(repo: Path, ruta: str, texto: str, preparar: bool = True) -> None:
    archivo = repo / ruta
    archivo.parent.mkdir(parents=True, exist_ok=True)
    archivo.write_bytes(texto.encode())
    if preparar:
        git(repo, "add", "-f", ruta)


def commit(repo: Path, mensaje: str = "x") -> str:
    git(repo, "commit", "-q", "--allow-empty", "-m", mensaje)
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path):
    git(tmp_path, "init", "-q", "-b", "main")
    git(tmp_path, "config", "user.email", "t@example.invalid")
    git(tmp_path, "config", "user.name", "t")
    return tmp_path


@pytest.fixture
def precommit(monkeypatch, capsys):
    """El hook en este mismo proceso: arrancar otro Python por caso hacía lentos los tests."""

    def correr(repo: Path):
        monkeypatch.chdir(repo)
        capsys.readouterr()
        codigo = revisar_cambios.main()
        return codigo, capsys.readouterr().out

    return correr


@pytest.mark.parametrize("tipo", FALSOS)
def test_detecta_cada_secreto(tipo):
    assert revisar_secretos.revisar_linea(f"x = '{FALSOS[tipo]}'") == [tipo]
    assert revisar_secretos.revisar_linea(f"{FALSOS[tipo]}  # permitido-secreto") == []


@pytest.mark.parametrize(
    "linea",
    [
        CARPETA,
        CARPETA.replace("\\", "\\\\"),
        "/ho" + "me/pepito/x",
        "/c/Us" + "ers/pepito",
        "/mnt/c/Us" + "ers/pepito/x",
        "/Us" + "ers/pepito/x",
    ],
)
def test_detecta_carpetas_de_usuario(linea):
    assert revisar_secretos.revisar_linea(linea) == ["ruta personal"]


@pytest.mark.parametrize(
    "linea",
    [
        r"C:\Users\<usuario>\x",
        r"%USERPROFILE%\x y ~/x",
        "C:/Users/usuario/x y /home/user",
        "https://example.invalid/home/inicio",
        "/users/login y https://example.invalid/Users/inicio",
        ".task-quick-form__controls-ancho-2 {",
        "=" * 7,
    ],
)
def test_admite_marcadores_y_falsos_parecidos(linea):
    assert revisar_secretos.revisar_linea(linea) == []


@pytest.mark.parametrize(
    "ruta",
    [".env", "x/.env.local", "config_local.yml", "data/a.txt", "a/m.sqlite3", "k.pem",
     "MEKA.exe", "assets/a.zip", "coordinacion/t.md"],
)  # fmt: skip
def test_rutas_prohibidas(ruta):
    assert revisar_secretos.ruta_prohibida(ruta)


@pytest.mark.parametrize("ruta", [".env.example", "pet/web/assets/a.js", "database.py"])
def test_rutas_permitidas(ruta):
    assert revisar_secretos.ruta_prohibida(ruta) is None


def test_primer_commit_limpio_con_espacios_acentos_y_copia_de_trabajo_sucia(repo, precommit):
    escribir(repo, "módulo con espacio.py", "X = 1\n")
    escribir(repo, ".env.example", "TOKEN=\n")
    escribir(repo, "a.js", "export const a = 1;\n")
    # Lo no preparado no cuenta: manda el índice
    escribir(repo, "módulo con espacio.py", "import os\nx=(\n", preparar=False)
    codigo, texto = precommit(repo)
    assert codigo == 0, texto
    assert "correcto (3 archivo(s)" in texto


def test_cada_control_bloquea_sin_mostrar_el_valor(repo, precommit):
    secreto = FALSOS["token de GitHub"]
    escribir(repo, "mal año.py", "import os\nx=1\n")
    escribir(repo, "roto.js", "const = ;\n")
    escribir(repo, "notas.md", f"uno\n{secreto}\n{CARPETA}\n{CHOQUE}\n")
    escribir(repo, ".env", "A=1\n")
    escribir(repo, "grande.bin", "x" * (1024 * 1024 + 1))
    escribir(repo, "largo.py", "X = 1\n" * 501)
    if shutil.which("gofmt"):
        escribir(repo, "a.go", "package a\nfunc  F() {}\n")
    escribir(repo, "mal año.py", "X = 1\n", preparar=False)  # arreglado sin preparar: sigue mal
    codigo, texto = precommit(repo)
    assert codigo == 1
    for esperado in (
        "[ruff check]",
        "F401",
        "[ruff format]",
        "-m ruff format 'mal año.py'",
        "notas.md:2: token de GitHub",
        "notas.md:3: ruta personal",
        "notas.md:4: marcador de conflicto",
        ".env: ruta prohibida",
        "grande.bin: archivo nuevo de 1.0 MB",
        "largo.py: 501",
        "usa `git add -p`",
    ):
        assert esperado in texto
    if shutil.which("node"):
        assert "roto.js:1: SyntaxError" in texto
    if shutil.which("gofmt"):
        assert "gofmt -w a.go" in texto
    assert secreto not in texto and "pepito" not in texto


def test_vacio_borrado_y_merge_pasan(repo, precommit):
    escribir(repo, "a.txt", "a\n")
    escribir(repo, "pieza.stl", "x" * (1024 * 1024 + 1))
    commit(repo)
    git(repo, "switch", "-q", "-c", "otra")
    escribir(repo, "viejo.md", CARPETA + "\n")  # ya estaba en la otra rama
    commit(repo)
    git(repo, "switch", "-q", "main")
    git(repo, "merge", "-q", "--no-commit", "--no-ff", "otra")
    codigo, texto = precommit(repo)
    assert codigo == 0, texto
    escribir(repo, "nuevo.md", CARPETA + "\n")  # esto sí lo añade el merge
    assert "nuevo.md:1: ruta personal" in precommit(repo)[1]
    git(repo, "rm", "-q", "-f", "nuevo.md")
    commit(repo)
    git(repo, "rm", "-q", "a.txt")
    assert precommit(repo)[0] == 0  # solo un borrado
    (repo / "robot").mkdir()
    git(repo, "mv", "pieza.stl", "robot/pieza.stl")  # mover lo ya versionado no es «nuevo»
    codigo, texto = precommit(repo)
    assert codigo == 0, texto


def test_sparse_checkout_y_nombre_que_empieza_por_guion(repo, precommit):
    escribir(repo, "fuera/b.py", "X = 1\n")
    escribir(repo, "d/a.py", "X = 1\n")
    commit(repo)
    git(repo, "sparse-checkout", "set", "d")
    escribir(repo, "d/a.py", "X = 2\n")
    codigo, texto = precommit(repo)
    assert codigo == 0, texto
    (repo / "-raro.py").write_bytes(b"import os\n")
    git(repo, "add", "--sparse", "--", "-raro.py")
    codigo, texto = precommit(repo)
    assert codigo == 1
    assert "F401" in texto and "check --fix ./-raro.py" in texto


def test_los_commits_intermedios_tambien_se_revisan(repo, capsys, monkeypatch):
    escribir(repo, "a.txt", "a\n")
    base = commit(repo)
    escribir(repo, "con espacio.md", FALSOS["clave de AWS"] + "\n")
    escribir(repo, ".env", "A=1\n")
    commit(repo)
    git(repo, "rm", "-q", ".env", "con espacio.md")
    commit(repo)
    monkeypatch.chdir(repo)
    assert revisar_secretos.main(["--base", base]) == 1
    texto = capsys.readouterr().out
    assert "con espacio.md:1: clave de AWS" in texto
    assert ".env: ruta prohibida" in texto
    assert FALSOS["clave de AWS"] not in texto


def empujar(monkeypatch, repo: Path, linea: str) -> int:
    monkeypatch.chdir(repo)
    monkeypatch.setattr(sys, "stdin", io.StringIO(linea + "\n"))
    return revisar_push.main(["origin"])


CERO = "0" * 40


def test_prepush_borrado_secreto_y_modo_rapido(repo, capsys, monkeypatch):
    escribir(repo, "a.txt", "a\n")
    base = commit(repo)
    assert empujar(monkeypatch, repo, f"(delete) {CERO} refs/heads/x {base}") == 0

    escribir(repo, "core/x.py", "X = 1\n")
    bueno = commit(repo)
    monkeypatch.setenv("MEKA_PUSH_RAPIDO", "1")
    assert empujar(monkeypatch, repo, f"refs/heads/main {bueno} refs/heads/main {base}") == 0
    assert "SE OMITEN LOS TESTS" in capsys.readouterr().out

    escribir(repo, "mal.py", "import os\n")
    roto = commit(repo)  # el lint no se omite ni en modo rápido
    assert empujar(monkeypatch, repo, f"refs/heads/main {roto} refs/heads/main {bueno}") == 1
    assert "BLOQUEADO por: ruff check" in capsys.readouterr().out

    escribir(repo, "b.txt", FALSOS["llave privada"] + "\n")
    malo = commit(repo)
    # Rama nueva sin origin/main: se revisa todo su historial
    assert empujar(monkeypatch, repo, f"refs/heads/r {malo} refs/heads/r {CERO}") == 1
    assert "b.txt:1: llave privada" in capsys.readouterr().out


def test_prepush_elige_los_tests_relacionados(repo):
    for ruta, texto in {
        "tests/test_modularidad.py": "",
        "tests/test_memory.py": "",
        "tests/test_importa.py": "from core import memory\n",
        "tests/test_ajeno.py": "from core import otra\n",
    }.items():
        escribir(repo, ruta, texto, preparar=False)
    assert revisar_push.tests_relacionados(["core/memory.py"], repo) == [
        "tests/test_importa.py",
        "tests/test_memory.py",
        "tests/test_modularidad.py",
    ]
