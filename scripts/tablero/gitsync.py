"""Integración con git: estados a partir de los commits y control de áreas al commitear.

un commit que menciona `T-003`                 -> nota «Mencionada en <hash>» (sin cambiar estado)
un commit con `cierra T-003` / `closes T-003`  -> hecha, nota «Cerrada por commit <hash>»
(varias a la vez: `cierra T-003, T-004 y T-005`)
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

from . import datos

REF = re.compile(r"\bT-(\d{3,})\b")
_VERBOS = r"(?:cierra|cerrada|completa|resuelve|closed?|closes|fix(?:es|ed)?|done)"
_SEP = r"(?:\s*(?:,|&|/|\by\b|\band\b)\s*)"
CIERRE = re.compile(rf"\b{_VERBOS}\s*:?\s+((?:T-\d{{3,}}\b{_SEP}?)+)", re.IGNORECASE)


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args],
        cwd=datos.RUTAS.root,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    ).stdout


def sync(db: dict, limit: int = 200) -> list[str]:
    """Aplica a las tareas lo que dicen los mensajes de commit (idempotente)."""
    changes = []
    log = git("log", f"-{limit}", "--format=%H%x1f%an%x1f%B%x1e")
    by_id = {t["id"]: t for t in db["tareas"]}
    for record in reversed(log.split("\x1e")):  # Del más antiguo al más reciente
        if not record.strip():
            continue
        sha, author, message = [*record.strip().split("\x1f"), "", ""][:3]
        closed = {f"T-{n}" for bloque in CIERRE.findall(message) for n in REF.findall(bloque)}
        for task_id in {f"T-{n}" for n in REF.findall(message)}:
            task = by_id.get(task_id)
            if not task or sha in task.setdefault("commits", []):
                continue
            task["commits"].append(sha)
            corto, por = sha[:7], f"git ({author})"
            if task_id in closed and task["estado"] not in datos.CERRADOS:
                datos.set_state(task, "hecha", por, f"Cerrada por commit {corto}")
                changes.append(f"{task_id} -> hecha (commit {corto})")
            else:
                datos.set_state(task, task["estado"], por, f"Mencionada en {corto}")
                changes.append(f"{task_id} nota: mencionada en {corto}")
    return changes


def staged_files() -> list[str]:
    """Lo preparado, con borrados y con los dos lados de un renombrado (cada área, el suyo)."""
    salida = git("diff", "--cached", "--name-only", "--no-renames", "-z")
    return [f for f in salida.split("\0") if f]


def check_commit(db: dict, msg_file: str) -> int:
    """Hook commit-msg: un commit no puede mezclar archivos de las dos áreas."""
    message = Path(msg_file).read_text(encoding="utf-8", errors="replace")
    ids = {f"T-{n}" for n in REF.findall(message)}
    by_id = {t["id"]: t for t in db["tareas"]}
    owners = {f: datos.owner(db, f) for f in staged_files()}
    agentes = {o for o in owners.values() if o != "compartido"}

    if not ids:
        print("ℹ️  [tareas] El commit no menciona ninguna tarea (T-XXX); el tablero no cambiará.")
    unknown = [i for i in ids if i not in by_id]
    if unknown:
        print(f"⚠️  [tareas] Tareas inexistentes en el mensaje: {', '.join(sorted(unknown))}")

    responsables = {by_id[i]["responsable"] for i in ids if i in by_id}
    ajenos = [
        f for f, o in owners.items() if o in agentes and responsables and o not in responsables
    ]
    if len(agentes) > 1 or ajenos:
        print("❌ [tareas] Este commit toca archivos de las dos áreas:")
        for f, o in sorted(owners.items()):
            if o != "compartido":
                print(f"     {o:12} {f}")
        print("   Sepáralo en un commit por agente (o usa --no-verify si el usuario lo aprobó).")
        return 1
    return 0
