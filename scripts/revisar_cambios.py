"""Hook pre-commit: revisa el ÍNDICE (lo que se va a commitear), no la copia de trabajo.

No corrige ni hace `git add`: dice la orden para arreglar cada cosa. Solo biblioteca estándar.

Uso: python scripts/revisar_cambios.py
"""

from __future__ import annotations

import importlib.util
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from revisar_secretos import MARCA, OPCIONES_DIFF, analizar_diff, git, ruta_prohibida

SCRIPTS = Path(__file__).resolve().parent
MAX_BYTES = 1024 * 1024
MAX_LINEAS = 30
# Líneas de resumen de ruff que no aportan nada al informe
RESUMEN = re.compile(r"Found |\[\*\]|\d+ files? (?:would|already)")
# No hacen falta para lint ni formato y son lo que más pesa al volcar el índice
BINARIOS = {
    ".stl", ".3mf", ".webp", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".syso", ".wav",
    ".mp3", ".mp4", ".ogg", ".ttf", ".otf", ".woff", ".woff2", ".zip", ".pdf",
}  # fmt: skip


def salida(cmd: list[str], cwd: Path) -> tuple[int, str]:
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, check=False)
    return r.returncode, (r.stdout + r.stderr).decode("utf-8", "replace")


def orden_ruff() -> list[str] | None:
    if importlib.util.find_spec("ruff"):
        return [sys.executable, "-m", "ruff"]
    ruff = shutil.which("ruff")
    return [ruff] if ruff else None


def texto_python() -> str:
    """El intérprete tal como conviene escribirlo en las órdenes de arreglo."""
    try:
        return Path(sys.executable).relative_to(Path.cwd()).as_posix()
    except ValueError:
        return "python"


def entradas(*extra: str) -> list[tuple[str, str, str, str]]:
    """(estado, modo, blob, ruta) de lo preparado; sin renombrados, para revisar el destino."""
    crudo = git(
        "diff", "--cached", "--raw", "-z", "--no-renames", "--no-abbrev", "--diff-filter=ACMT", *extra
    ).decode("utf-8", "replace")  # fmt: skip
    partes = crudo.split("\0")
    lista = []
    for cabecera, ruta in zip(partes[::2], partes[1::2], strict=False):
        _, modo, _, blob, estado = cabecera.split()
        lista.append((estado, modo, blob, ruta))
    return lista


def en_fusion() -> bool:
    return Path(git("rev-parse", "--git-path", "MERGE_HEAD").decode().strip()).exists()


def hallazgos_de_contenido() -> list[str]:
    def analizar(*extra: str) -> set[tuple[str, str, int, str]]:
        return set(analizar_diff(git("diff", "--cached", *OPCIONES_DIFF, *extra)))

    encontrados = analizar("--diff-filter=ACMT")
    if en_fusion():
        # En un merge solo cuenta lo que no venía ya en la otra rama
        encontrados &= analizar("--diff-filter=ACMT", "MERGE_HEAD")
    return [f"{ruta}:{n}: {tipo}" for _, ruta, n, tipo in sorted(encontrados)]


def hallazgos_de_archivos(cambios: list[tuple[str, str, str, str]]) -> list[str]:
    if en_fusion():
        ajenos = {(blob, ruta) for _, _, blob, ruta in entradas("MERGE_HEAD")}
        cambios = [c for c in cambios if (c[2], c[3]) in ajenos]
    fallos = [f"{r}: ruta prohibida ({m})" for _, _, _, r in cambios if (m := ruta_prohibida(r))]
    # Para el tamaño, mover o renombrar sin cambios un archivo ya versionado no es «nuevo»
    anadidos = git(
        "diff", "--cached", "--name-only", "-z", "--find-renames=100%", "--diff-filter=A"
    ).decode("utf-8", "replace").split("\0")  # fmt: skip
    nuevos = [(b, r) for e, _, b, r in cambios if e == "A" and r in anadidos and b.strip("0")]
    if nuevos:
        pedido = "".join(f"{blob}\n" for blob, _ in nuevos).encode()
        tallas = git("cat-file", "--batch-check=%(objectsize)", entrada=pedido).decode().split("\n")
        fallos += [
            f"{ruta}: archivo nuevo de {int(t) / MAX_BYTES:.1f} MB (máximo 1 MB)"
            for (_, ruta), t in zip(nuevos, tallas, strict=False)
            if t.isdigit() and int(t) > MAX_BYTES
        ]
    return fallos


def volcar_indice(destino: str) -> None:
    """Índice completo (sin binarios): con solo lo preparado, isort daría falsos I001."""
    rutas = [r for r in git("ls-files", "-z").split(b"\0") if r]
    rutas = [r for r in rutas if Path(r.decode("utf-8", "replace")).suffix.lower() not in BINARIOS]
    git(
        "-c", "core.autocrlf=false", "checkout-index", "--ignore-skip-worktree-bits", "-z", "--stdin",
        f"--prefix={Path(destino).as_posix()}/",
        entrada=b"".join(r + b"\0" for r in rutas),
    )  # fmt: skip


def por_tandas(rutas: list[str], tope: int = 20000):
    """Trocea para no pasar del largo máximo de la línea de órdenes de Windows."""
    tanda, largo = [], 0
    for ruta in rutas:
        if tanda and largo + len(ruta) > tope:
            yield tanda
            tanda, largo = [], 0
        tanda.append(ruta)
        largo += len(ruta) + 3
    if tanda:
        yield tanda


def con_ruff(ruff: list[str], args: list[str], rutas: list[str], cwd: Path) -> list[str]:
    fallos = []
    for tanda in por_tandas(rutas):
        cmd = [
            *ruff,
            *args,
            "--no-cache",
            "--force-exclude",
            "--output-format=concise",
            "--",
            *tanda,
        ]
        codigo, texto = salida(cmd, cwd)
        if codigo:
            lineas = texto.replace("\\", "/").splitlines()
            fallos += [x for x in lineas if x and not RESUMEN.match(x)]
    return fallos


def culpables(fallos: list[str], candidatas: list[str]) -> str:
    """Solo los archivos que fallan, citados para pegarlos en la orden de arreglo."""
    malas = [r for r in candidatas if any(f == r or f.startswith(f"{r}:") for f in fallos)]
    # Con `./` delante, un nombre que empieza por guion no se toma por una opción
    return " ".join(shlex.quote(f"./{r}" if r.startswith("-") else r) for r in malas or candidatas)


def con_node(node: str, ruta: str, cwd: Path) -> list[str]:
    codigo, texto = salida([node, "--check", "--", ruta], cwd)
    if not codigo:
        return []
    # Sin el fragmento de código que imprime node: podría llevar datos privados
    lineas = texto.splitlines()
    linea = lineas[0].rsplit(":", 1)[-1] if lineas else "?"
    error = next((x for x in lineas if "Error" in x), "no compila")
    return [f"{ruta}:{linea}: {error.strip()}"]


def con_gofmt(gofmt: str, rutas: list[str], cwd: Path) -> list[str]:
    fallos = []
    for tanda in por_tandas(rutas):
        codigo, texto = salida([gofmt, "-l", "--", *tanda], cwd)
        lineas = [x.replace("\\", "/") for x in texto.splitlines() if x]
        if codigo or lineas:
            fallos += lineas or ["gofmt falló"]
    return fallos


def lint(rutas: list[str], avisos: list[str]) -> list[tuple[str, list[str], list[str]]]:
    """(control, fallos, órdenes para arreglar) de ruff, node, gofmt y el límite de líneas."""
    python = [r for r in rutas if r.endswith((".py", ".pyi"))]
    js = [r for r in rutas if r.endswith((".js", ".mjs"))]
    go = [r for r in rutas if r.endswith(".go")]
    ruff, node, gofmt = orden_ruff(), shutil.which("node"), shutil.which("gofmt")
    if python and not ruff:
        avisos.append(
            "FALTA RUFF: el Python NO se ha revisado. Instálalo: pip install -r requirements-dev.txt"
        )
    if js and not node:
        avisos.append("falta node: no se comprueba la sintaxis de .js/.mjs")
    if go and not gofmt:
        avisos.append("falta gofmt: no se comprueba el formato de .go")

    py = texto_python()
    with tempfile.TemporaryDirectory(prefix="meka-indice-") as tmp, ThreadPoolExecutor(8) as hilos:
        cwd = Path(tmp)
        limite = hilos.submit(
            salida,
            [sys.executable, str(SCRIPTS / "limite_lineas.py"), "comprobar", "--staged"],
            Path.cwd(),
        )
        # (control, trabajos, orden para arreglar, archivos que mira)
        tareas = []
        if (python and ruff) or (js and node) or (go and gofmt):
            volcar_indice(tmp)
        if python and ruff:
            for nombre, args, arreglo in (
                ("ruff check", ["check"], "check --fix"),
                ("ruff format", ["format", "--check"], "format"),
            ):
                trabajo = hilos.submit(con_ruff, ruff, args, python, cwd)
                tareas.append((nombre, [trabajo], f"{py} -m ruff {arreglo}", python))
        if js and node:
            trabajos = [hilos.submit(con_node, node, r, cwd) for r in js]
            tareas.append(("node --check", trabajos, "", js))
        if go and gofmt:
            tareas.append(("gofmt", [hilos.submit(con_gofmt, gofmt, go, cwd)], "gofmt -w", go))
        resultados = []
        for nombre, trabajos, arreglo, candidatas in tareas:
            fallos = [x for t in trabajos for x in t.result()]
            orden = [f"{arreglo} {culpables(fallos, candidatas)}"] if arreglo and fallos else []
            resultados.append((nombre, fallos, orden))
        codigo, texto = limite.result()
    resultados.append(("límite de líneas", texto.splitlines() if codigo else [], []))
    if not codigo and texto.strip():
        avisos.append(texto.strip())
    return resultados


def informar(problemas: list[tuple[str, list[str], list[str]]], rutas: list[str]) -> None:
    print(f"pre-commit: BLOQUEADO ({len(problemas)} control(es) con fallos)")
    for nombre, fallos, ordenes in problemas:
        print(f"[{nombre}]")
        print("\n".join(f"  {f}" for f in fallos[:MAX_LINEAS]))
        if len(fallos) > MAX_LINEAS:
            print(f"  ... y {len(fallos) - MAX_LINEAS} más")
        for orden in ordenes:
            print(f"  Arreglar: {orden}")
    if any(ordenes for _, _, ordenes in problemas):
        print("Después, vuelve a preparar lo corregido: git add <archivos>")
        parciales = git("diff", "--name-only", "-z").decode("utf-8", "replace").split("\0")
        parciales = sorted(set(parciales) & set(rutas))
        if parciales:
            print(f"Ojo: con cambios sin preparar (usa `git add -p`): {', '.join(parciales)}")


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    inicio = time.perf_counter()
    os.chdir(git("rev-parse", "--show-toplevel").decode("utf-8").strip())
    cambios = entradas()
    if not cambios:
        return 0
    # Enlaces simbólicos y submódulos no se pasan por los analizadores
    rutas = [ruta for _, modo, _, ruta in cambios if modo.startswith("100")]
    avisos: list[str] = []
    secretos = hallazgos_de_contenido()
    archivos = hallazgos_de_archivos(cambios)
    problemas = [
        ("secretos, datos personales o conflictos", secretos, []),
        ("archivos que no van al repositorio", archivos, ["git restore --staged <archivo>"]),
        *lint(rutas, avisos),
    ]
    problemas = [p for p in problemas if p[1]]
    for aviso in avisos:
        print(f"pre-commit: AVISO: {aviso}")
    if problemas:
        informar(problemas, rutas)
        if secretos:
            print(f"Falso positivo: añade `{MARCA}` en esa misma línea.")
        return 1
    print(f"pre-commit: correcto ({len(cambios)} archivo(s), {time.perf_counter() - inicio:.1f} s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
