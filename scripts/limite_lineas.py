"""Límite de líneas por archivo de código, con trinquete (ratchet).

Ningún archivo de código puede superar LIMITE líneas. Los que ya lo superaban al introducir la
regla constan en scripts/limite_lineas.json con su máximo actual: pueden bajar, nunca subir.

Uso:
  python scripts/limite_lineas.py comprobar --staged   # hook pre-commit: versión del índice
  python scripts/limite_lineas.py comprobar --todo     # CI/tests: copia de trabajo de lo versionado
  python scripts/limite_lineas.py ajustar              # baja los máximos del JSON (nunca los sube)
  python scripts/limite_lineas.py base                 # regenera el JSON desde cero (solo con permiso)

`--todo` mide la copia de trabajo (igual que `base` y `ajustar`); en CI coincide con HEAD.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

LIMITE = 500
EXTENSIONES = {
    ".py", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".go", ".css", ".scss", ".html",
    ".ps1", ".psm1", ".sh", ".cmd", ".bat",
}  # fmt: skip
DIRS_RAIZ_IGNORADOS = {"data", "assets", "coordinacion", "dist", "build"}
DIRS_IGNORADOS = {"venv", ".venv", "node_modules"}
JSON_REL = "scripts/limite_lineas.json"
SUGERENCIA = "divídelo en módulos por funcionalidad (ver skill meka-flujo)"


def git(*args: str, cwd: Path | None = None, texto: bool = True) -> subprocess.CompletedProcess:
    codificacion = "utf-8" if texto else None  # sin esto, los acentos fallan en Windows
    return subprocess.run(
        ["git", *args],
        cwd=cwd,
        capture_output=True,
        text=texto,
        encoding=codificacion,
        check=False,
    )


def raiz() -> Path:
    r = git("rev-parse", "--show-toplevel")
    if r.returncode != 0:
        sys.exit("limite_lineas: no estás dentro de un repositorio git")
    return Path(r.stdout.strip())


def es_codigo(ruta: str) -> bool:
    p = Path(ruta)
    partes = p.parts
    if p.suffix.lower() not in EXTENSIONES or ".min." in p.name.lower():
        return False
    return not (partes[0] in DIRS_RAIZ_IGNORADOS or DIRS_IGNORADOS.intersection(partes))


def contar(datos: bytes) -> int:
    if not datos:
        return 0
    return datos.count(b"\n") + (0 if datos.endswith(b"\n") else 1)


def lista(cwd: Path, args: list[str]) -> list[str]:
    salida = git(*args, "-z", cwd=cwd).stdout
    return [r for r in salida.split("\0") if r and es_codigo(r)]


def leer_config(base: Path, limite: int | None) -> tuple[int, dict[str, int]]:
    ruta = base / JSON_REL
    cfg = json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else {}
    return limite or int(cfg.get("limite", LIMITE)), dict(cfg.get("excepciones", {}))


def guardar_config(base: Path, limite: int, excepciones: dict[str, int]) -> None:
    datos = {"limite": limite, "excepciones": dict(sorted(excepciones.items()))}
    texto = json.dumps(datos, indent=2, ensure_ascii=False) + "\n"
    (base / JSON_REL).write_text(texto, encoding="utf-8", newline="\n")


def medir_trabajo(base: Path) -> dict[str, int]:
    medidas = {}
    for ruta in lista(base, ["ls-files"]):
        archivo = base / ruta
        if archivo.is_file():
            medidas[ruta] = contar(archivo.read_bytes())
    return medidas


def medir_indice(base: Path) -> dict[str, int]:
    # Sin renombrados: un archivo movido cuenta como nuevo y no esquiva el límite
    rutas = lista(base, ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=ACMT"])
    # Un solo proceso para todos: con un `git show` por archivo, un commit grande tardaba mucho
    r = subprocess.run(
        ["git", "cat-file", "--batch"],
        cwd=base,
        input="".join(f":{ruta}\n" for ruta in rutas).encode(),
        capture_output=True,
        check=True,
    )
    medidas, resto = {}, r.stdout
    for ruta in rutas:
        cabecera, resto = resto.split(b"\n", 1)
        partes = cabecera.split()
        if len(partes) == 3 and partes[2].isdigit():  # si no, «missing»
            talla = int(partes[2])
            medidas[ruta] = contar(resto[:talla])
            resto = resto[talla + 1 :]
    return medidas


def evaluar(medidas: dict[str, int], limite: int, excepciones: dict[str, int]):
    """Devuelve (fallos, bajadas) como listas de textos y de (ruta, antes, ahora)."""
    fallos, bajadas = [], []
    for ruta, n in sorted(medidas.items()):
        tope = excepciones.get(ruta)
        if tope is None and n > limite:
            fallos.append(f"  {ruta}: {n} líneas (límite {limite})")
        elif tope is not None and n > tope:
            fallos.append(f"  {ruta}: {n} líneas (máximo registrado {tope}; solo puede bajar)")
        elif tope is not None and n < tope:
            bajadas.append((ruta, tope, n))
    return fallos, bajadas


def informar_bajadas(bajadas: list[tuple[str, int, int]]) -> None:
    for ruta, antes, ahora in bajadas:
        nombre = Path(ruta).name
        print(
            f"limite_lineas: {nombre} bajó de {antes} a {ahora}; ejecuta `python scripts/limite_lineas.py ajustar`"
        )


def cmd_comprobar(args) -> int:
    base = raiz()
    limite, excepciones = leer_config(base, args.limite)
    medidas = medir_indice(base) if args.staged else medir_trabajo(base)
    fallos, bajadas = evaluar(medidas, limite, excepciones)
    informar_bajadas(bajadas)
    if fallos:
        print(f"limite_lineas: archivos de código por encima del límite de {limite} líneas:")
        print("\n".join(fallos))
        print(f"Solución: {SUGERENCIA}. No subas el máximo del JSON.")
        return 1
    return 0


def cmd_ajustar(args) -> int:
    base = raiz()
    limite, excepciones = leer_config(base, args.limite)
    medidas = medir_trabajo(base)
    nuevas = {}
    for ruta, tope in excepciones.items():
        n = medidas.get(ruta)
        if n is None:  # archivo borrado o ya no versionado
            print(f"limite_lineas: {ruta} ya no existe; excepción eliminada")
        elif n <= limite:
            print(f"limite_lineas: {ruta} ya cumple ({n} <= {limite}); excepción eliminada")
        else:
            nuevas[ruta] = min(tope, n)
            if n < tope:
                print(f"limite_lineas: {ruta}: máximo {tope} -> {n}")
    guardar_config(base, limite, nuevas)
    return 0


def cmd_base(args) -> int:
    base = raiz()
    limite, _ = leer_config(base, args.limite)
    excepciones = {r: n for r, n in medir_trabajo(base).items() if n > limite}
    guardar_config(base, limite, excepciones)
    for ruta, n in sorted(excepciones.items()):
        print(f"{n:6d}  {ruta}")
    return 0


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--limite", type=int, help=f"líneas máximas (por defecto {LIMITE} o el JSON)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    comp = sub.add_parser("comprobar", help="falla si algún archivo supera su límite")
    grupo = comp.add_mutually_exclusive_group(required=True)
    grupo.add_argument("--staged", action="store_true", help="versión del índice (hook)")
    grupo.add_argument("--todo", action="store_true", help="copia de trabajo de lo versionado")
    comp.set_defaults(fn=cmd_comprobar)
    sub.add_parser("ajustar", help="baja los máximos del JSON").set_defaults(fn=cmd_ajustar)
    sub.add_parser("base", help="regenera el JSON (solo con permiso)").set_defaults(fn=cmd_base)
    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
