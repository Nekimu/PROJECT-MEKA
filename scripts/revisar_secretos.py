"""Secretos, datos personales, marcadores de conflicto y rutas prohibidas (hooks y CI).

Solo se miran líneas AÑADIDAS. Nunca se imprime el valor detectado: solo archivo:línea y tipo.
Una línea con el marcador `permitido-secreto` queda exceptuada. Solo biblioteca estándar.

Uso en CI: python scripts/revisar_secretos.py --base <sha> --head <sha>
"""

from __future__ import annotations

import argparse
import codecs
import re
import subprocess
import sys
from pathlib import PurePosixPath

MARCA = "permitido-secreto"
_INI = r"(?<![A-Za-z0-9_-])"
SECRETOS = [
    ("token de Telegram", r"(?<!\d)\d{8,10}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])"),
    ("clave de AWS", r"(?<![A-Z0-9])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Z0-9])"),
    ("token de GitHub", _INI + r"(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})"),
    ("clave de Google", _INI + r"(?:AIza[0-9A-Za-z_-]{35}|GOCSPX-[0-9A-Za-z_-]{28})"),
    ("clave de Anthropic", _INI + r"sk-ant-[A-Za-z0-9_-]{20,}"),
    # Con algún dígito, para no confundir clases CSS del estilo `sk-spinner-...`
    ("clave de OpenAI", _INI + r"sk-(?!ant-)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}"),
    ("llave privada", r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----"),
]
SECRETOS = [(tipo, re.compile(patron)) for tipo, patron in SECRETOS]
# Carpeta de usuario real. Marcadores como <usuario>, %USERPROFILE%, $HOME o ~ no casan
CARPETA = re.compile(
    r"(?:(?<![A-Za-z])[A-Za-z]:[\\/]+Users[\\/]+"
    r"|(?<![A-Za-z0-9_.])/[a-z]/Users/"
    r"|/mnt/[a-z]/Users/"
    # macOS, solo con mayúscula: `/users/...` suele ser una ruta web
    r"|(?<![A-Za-z0-9_.-])(?-i:/Users/)"
    r"|(?<![A-Za-z0-9_.-])/home/)"
    r"([^\\/\s\"'`<>|:*?%$(){}\[\]~,;]+)",
    re.IGNORECASE,
)
GENERICOS = {
    "usuario", "user", "username", "nombre", "tu_usuario", "tu-usuario", "tunombre",
    "public", "default", "runner", "ejemplo", "example", "...", "…",
}  # fmt: skip
CONFLICTO = re.compile(r"^(?:<{7}|>{7}|\|{7})(?: |$)")
HUNK = re.compile(r"^@@ [^+]*\+(\d+)")
OPCIONES_DIFF = [
    "-U0", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv",
    "--src-prefix=a/", "--dst-prefix=b/",
]  # fmt: skip


def git(*args: str, entrada: bytes | None = None) -> bytes:
    """Salida de git en bytes; si git falla, se detiene la revisión (nunca pasa en silencio)."""
    r = subprocess.run(
        ["git", "-c", "core.quotepath=false", *args],
        input=entrada,
        capture_output=True,
        check=False,
    )
    if r.returncode != 0:
        sys.exit(f"revisión: falló `git {args[0]}`: {r.stderr.decode(errors='replace').strip()}")
    return r.stdout


def revisar_linea(texto: str) -> list[str]:
    if MARCA in texto:
        return []
    tipos = [tipo for tipo, patron in SECRETOS if patron.search(texto)]
    if any(m.group(1).rstrip(".").lower() not in GENERICOS | {""} for m in CARPETA.finditer(texto)):
        tipos.append("ruta personal")
    if CONFLICTO.match(texto):
        tipos.append("marcador de conflicto")
    return tipos


def _ruta_de_cabecera(texto: str) -> str | None:
    texto = texto.rstrip("\t")
    if texto.startswith('"'):  # git entrecomilla nombres con comillas, barras o controles
        texto = codecs.escape_decode(texto[1:-1].encode())[0].decode("utf-8", "replace")
    return texto[2:] if texto.startswith("b/") else None


def analizar_diff(diff: bytes) -> list[tuple[str, str, int, str]]:
    """Hallazgos (commit, ruta, línea, tipo) de un diff -U0; commit vacío si no es de `log`."""
    hallazgos, commit, ruta, n, en_hunk = [], "", None, 0, False
    for linea in diff.decode("utf-8", "replace").split("\n"):
        linea = linea.removesuffix("\r")
        if linea.startswith(("diff ", "\x01")):
            en_hunk = False
            if linea.startswith("\x01"):
                commit = linea[1:]
        elif m := HUNK.match(linea):
            n, en_hunk = int(m.group(1)), True
        elif not en_hunk and linea.startswith("+++ "):
            ruta = _ruta_de_cabecera(linea[4:])
        elif en_hunk and linea.startswith("+") and ruta:
            hallazgos += [(commit, ruta, n, tipo) for tipo in revisar_linea(linea[1:])]
            n += 1
    return hallazgos


def ruta_prohibida(ruta: str) -> str | None:
    p = PurePosixPath(ruta)
    nombre = p.name.lower()
    if nombre == ".env" or (nombre.startswith(".env.") and nombre != ".env.example"):
        return "archivo de entorno"
    if nombre == "config_local.yml":
        return "configuración local"
    if "data" in p.parts[:-1]:
        return "carpeta data/"
    if p.parts[0] in ("assets", "coordinacion") and len(p.parts) > 1:
        return f"carpeta local {p.parts[0]}/"
    if re.search(r"\.(?:db(?:-wal|-shm|-journal)?|sqlite3?)$", nombre):
        return "base de datos"
    if p.suffix.lower() in (".pem", ".key"):
        return "llave o certificado"
    if p.suffix.lower() == ".exe":
        return "ejecutable"
    return None


def revisar_commits(revs: list[str]) -> list[str]:
    """Revisa cada commit que se sube (no solo el resultado: el historial también se publica)."""
    # remerge: de los merges solo se mira lo que añadió la resolución de conflictos
    diff = git("log", "-p", "--diff-merges=remerge", "--format=%x01%h", *OPCIONES_DIFF, *revs)
    fallos = [f"{ruta}:{n}: {tipo} (commit {c})" for c, ruta, n, tipo in analizar_diff(diff)]
    nuevas = git(
        "log", "--format=", "--name-only", "-z", "--no-renames", "--diff-filter=A", *revs
    ).decode("utf-8", "replace")
    for ruta in sorted({r.strip("\n") for r in nuevas.split("\0") if r.strip("\n")}):
        if motivo := ruta_prohibida(ruta):
            fallos.append(f"{ruta}: ruta prohibida ({motivo})")
    return fallos


AYUDA = (
    "Quita el dato y rehaz el commit que lo introdujo (si ya se publicó, revoca la clave).\n"
    f"Si es un falso positivo, añade `{MARCA}` en esa misma línea."
)


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--base", required=True, help="commit desde el que se revisa (excluido)")
    ap.add_argument("--head", default="HEAD", help="último commit a revisar")
    args = ap.parse_args(argv)
    fallos = revisar_commits([f"{args.base}..{args.head}"])
    if fallos:
        print("Secretos o datos que no deben publicarse:")
        print("\n".join(f"  {f}" for f in fallos))
        print(AYUDA)
        return 1
    print("Sin secretos ni rutas prohibidas en los commits revisados.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
