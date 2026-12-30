"""Hook pre-push: secretos de lo que se sube y lint y tests según lo que cambió.

Los tests corren sobre la copia de trabajo y solo los relacionados con el cambio: la suite
completa (varios minutos) la ejecuta la CI. `MEKA_PUSH_RAPIDO=1` omite los tests, nunca el
lint ni los secretos. Solo biblioteca estándar.

Uso (lo llama .githooks/pre-push): python scripts/revisar_push.py <remoto> <url>  < refs
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from revisar_cambios import orden_ruff, por_tandas
from revisar_secretos import AYUDA, git, revisar_commits

# Guardias baratas que se ejecutan siempre que hay tests de Python
FIJOS = (
    "tests/test_contract.py",
    "tests/test_modularidad.py",
    "tests/test_limite_lineas.py",
    "tests/test_pet_contract.py",
)
PAQUETES = ("core", "ai", "server", "channels", "scripts")


def existe(sha: str) -> bool:
    r = subprocess.run(
        ["git", "cat-file", "-e", f"{sha}^{{commit}}"], capture_output=True, check=False
    )
    return r.returncode == 0


def base_comun(sha: str, remoto: str) -> str | None:
    """Antecesor común con main, para ramas nuevas o remotos que aún no conocemos."""
    for rama in (f"{remoto}/main", "origin/main"):
        r = subprocess.run(["git", "merge-base", sha, rama], capture_output=True, check=False)
        if r.returncode == 0:
            return r.stdout.decode().strip()
    return None


def rangos(lineas: list[str], remoto: str) -> list[tuple[str, str | None]]:
    """(sha local, base) de cada referencia que se sube; los borrados no cuentan."""
    lista = []
    for linea in lineas:
        partes = linea.split()
        if len(partes) != 4 or not partes[1].strip("0"):
            continue
        _, local, _, remota = partes
        base = remota if remota.strip("0") and existe(remota) else base_comun(local, remoto)
        lista.append((local, base))
    return lista


def cambiados(local: str, base: str | None) -> list[str]:
    if base is None:
        crudo = git("ls-tree", "-r", "-z", "--name-only", local)
    else:
        crudo = git("diff", "-z", "--name-only", "--no-renames", base, local)
    return [r for r in crudo.decode("utf-8", "replace").split("\0") if r]


def tests_relacionados(rutas: list[str], raiz: Path) -> list[str]:
    """Tests cambiados, guardias fijas y los que nombran o importan un módulo cambiado."""
    elegidos = {r for r in rutas if re.fullmatch(r"tests/test_\w+\.py", r)}
    elegidos.update(FIJOS)
    nombres, patrones = [], []
    for ruta in rutas:
        partes = Path(ruta).with_suffix("").parts
        if not ruta.endswith(".py") or partes[0] not in (*PAQUETES, "run"):
            continue
        if partes[-1] == "__init__":
            partes = partes[:-1]
        nombre, paquete = partes[-1], r"\.".join(partes[:-1])
        nombres.append(nombre)
        patrones.append(rf"\b{nombre}\.py\b")
        patrones.append(rf"(?m)^(?:import|from) {nombre}\b")  # scripts sin paquete
        if paquete:
            patrones.append(rf"\b{paquete}\.{nombre}\b")
            patrones.append(rf"from {paquete} import [^\n(]*\b{nombre}\b")
            patrones.append(rf"from {paquete} import \([^)]*\b{nombre}\b")
    for test in sorted(raiz.glob("tests/test_*.py")):
        texto = test.read_text(encoding="utf-8", errors="replace")
        por_nombre = any(test.stem == f"test_{n}" for n in nombres)
        if por_nombre or any(re.search(p, texto) for p in patrones):
            elegidos.add(f"tests/{test.name}")
    return sorted(t for t in elegidos if (raiz / t).is_file())


def correr(titulo: str, cmd: list[str], cwd: Path) -> bool:
    print(f"pre-push: {titulo}", flush=True)
    return subprocess.run(cmd, cwd=cwd, check=False).returncode == 0


def lint_python(raiz: Path) -> list[str]:
    ruff = orden_ruff()
    if not ruff:
        print("pre-push: AVISO: FALTA RUFF: el Python NO se ha revisado (requirements-dev.txt)")
        return []
    versionados = git("ls-files", "-z", "*.py").decode("utf-8", "replace").split("\0")
    versionados = [r for r in versionados if r and (raiz / r).is_file()]
    fallos = []
    for nombre, args in (("ruff check", ["check"]), ("ruff format", ["format", "--check"])):
        for tanda in por_tandas(versionados):
            cmd = [*ruff, *args, "--force-exclude", "--output-format=concise", "--", *tanda]
            if not correr(nombre, cmd, raiz):
                fallos.append(nombre)
                break
    return fallos


def tests(rutas: list[str], raiz: Path) -> list[str]:
    fallos = []
    if any(
        r.endswith(".py") or r.startswith(("requirements", "personas/")) or r == "config.yml"
        for r in rutas
    ):
        elegidos = tests_relacionados(rutas, raiz)
        if elegidos:
            cmd = [sys.executable, "-m", "pytest", "-q", "-m", "not slow", *elegidos]
            titulo = (
                f"pytest de {len(elegidos)} archivo(s) relacionados (la suite entera, en la CI)"
            )
            if not correr(titulo, cmd, raiz):
                fallos.append("pytest")
    if any(r.startswith("pet/web/") for r in rutas):
        node = shutil.which("node")
        web = sorted(p.as_posix() for p in raiz.glob("pet/web/tests/*.test.mjs"))
        if not node:
            print("pre-push: AVISO: falta node: no se ejecutan los tests de la isla web")
        elif web and not correr("node --test (isla web)", [node, "--test", *web], raiz):
            fallos.append("node --test")
    escritorio = raiz / "pet" / "desktop"
    if any(r.startswith("pet/desktop/") for r in rutas) and escritorio.is_dir():
        go = shutil.which("go")
        if not go:
            print("pre-push: AVISO: falta go: no se comprueba la app de escritorio")
        else:
            for args in (["vet", "./..."], ["test", "./..."]):
                if not correr(f"go {args[0]}", [go, *args], escritorio):
                    fallos.append(f"go {args[0]}")
    return fallos


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    argv = sys.argv[1:] if argv is None else argv
    remoto = argv[0] if argv else "origin"
    lineas = sys.stdin.read().splitlines()
    raiz = Path(git("rev-parse", "--show-toplevel").decode("utf-8").strip())
    os.chdir(raiz)
    subidas = rangos(lineas, remoto)
    if not subidas:
        return 0

    secretos, rutas = [], set()
    for local, base in subidas:
        # Solo los commits que el remoto aún no tiene
        revs = [local, "--not", f"--remotes={remoto}", *([base] if base else [])]
        secretos += revisar_commits(revs)
        rutas.update(cambiados(local, base))
    if secretos:
        print("pre-push: BLOQUEADO, hay datos que no deben publicarse:")
        print("\n".join(f"  {f}" for f in sorted(set(secretos))))
        print(AYUDA)
        return 1

    if git("status", "--porcelain").strip():
        print("pre-push: AVISO: hay cambios sin commitear; lint y tests usan la copia de trabajo")
    actual = git("rev-parse", "HEAD").decode().strip()
    if any(
        git("rev-parse", f"{local}^{{commit}}").decode().strip() != actual for local, _ in subidas
    ):
        print("pre-push: AVISO: subes un commit distinto del que está en la copia de trabajo")

    rutas = sorted(rutas)
    fallos = lint_python(raiz) if any(r.endswith((".py", "pyproject.toml")) for r in rutas) else []
    if os.environ.get("MEKA_PUSH_RAPIDO") == "1":
        print("pre-push: AVISO: MEKA_PUSH_RAPIDO=1, SE OMITEN LOS TESTS (quedan para la CI)")
    elif not fallos:
        fallos = tests(rutas, raiz)
    if fallos:
        print(f"pre-push: BLOQUEADO por: {', '.join(fallos)}")
        return 1
    print("pre-push: correcto")
    return 0


if __name__ == "__main__":
    sys.exit(main())
