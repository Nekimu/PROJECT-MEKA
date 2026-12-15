"""Avisos que acercan el tablero a la realidad (nunca bloquean nada).

- «Hecha» con cambios sin commitear en los archivos declarados de la tarea.
- Un agente cambia archivos de su área sin tener ninguna tarea `en_progreso`.
"""

from __future__ import annotations

import fnmatch
from datetime import datetime, timedelta

from . import datos
from .gitsync import REF, git

DIAS_HECHAS = 3  # Solo vigilamos las hechas recientes: lo antiguo ya no es "recién cerrado"


def sin_commitear() -> list[str]:
    """Rutas (desde la raíz del repo) con cambios sin commitear, incluidas las nuevas."""
    campos = git("status", "--porcelain", "-z", "-uall").split("\0")
    rutas, i = [], 0
    while i < len(campos):
        entrada = campos[i]
        i += 1
        if len(entrada) < 4:
            continue
        rutas.append(entrada[3:])
        if entrada[0] in "RC":  # Renombrado/copiado: la ruta original va en el campo siguiente
            i += 1
    return rutas


def ultimo_commit() -> list[str]:
    return [f for f in git("show", "--name-only", "--format=", "-z", "HEAD").split("\0") if f]


def cubre(patron: str, ruta: str) -> bool:
    """¿Declara `patron` (archivo, carpeta o glob) a `ruta`?"""
    base = patron.rstrip("/").removesuffix("/**")
    return ruta == base or ruta.startswith(base + "/") or fnmatch.fnmatch(ruta, patron)


def archivos_sin_commitear(task: dict, sucios: list[str] | None = None) -> list[str]:
    sucios = sin_commitear() if sucios is None else sucios
    return sorted({r for r in sucios if any(cubre(a, r) for a in task.get("archivos", []))})


def hechas_sin_commit(db: dict) -> list[tuple[dict, list[str]]]:
    desde = (datetime.now().astimezone() - timedelta(days=DIAS_HECHAS)).isoformat()
    candidatas = [
        t
        for t in db["tareas"]
        if t["estado"] == "hecha" and t.get("archivos") and t.get("actualizada", "") >= desde
    ]
    if not candidatas:
        return []
    sucios = sin_commitear()
    pares = [(t, archivos_sin_commitear(t, sucios)) for t in candidatas]
    return [(t, fs) for t, fs in pares if fs]


def lineas_hechas(db: dict) -> list[str]:
    return [
        f"{t['id']} ✅ {t['titulo']}: {', '.join(fs[:3])}{' …' if len(fs) > 3 else ''}"
        for t, fs in hechas_sin_commit(db)
    ]


def trabajo_sin_tarea(db: dict, mensaje: str | None = None) -> list[str]:
    """Avisos de cambios en el área de un agente que no tiene tareas en curso.

    `mensaje`: el del último commit (post-commit). Si se da, también se miran los archivos de
    ese commit, salvo los de agentes cuyas tareas menciona (ya están contabilizados).
    """
    por_agente: dict[str, set[str]] = {}
    cubiertos: set[str] = set()
    del_commit: list[str] = []
    if mensaje is not None:
        by_id = {t["id"]: t for t in db["tareas"]}
        cubiertos = {
            by_id[i]["responsable"] for i in {f"T-{n}" for n in REF.findall(mensaje)} if i in by_id
        }
        del_commit = ultimo_commit()
    for ruta in [*del_commit, *sin_commitear()]:
        dueño = datos.owner(db, ruta)
        if dueño != "compartido":
            por_agente.setdefault(dueño, set()).add(ruta)
    avisos = []
    for agente, rutas in sorted(por_agente.items()):
        if any(t["responsable"] == agente and t["estado"] == "en_progreso" for t in db["tareas"]):
            continue
        rutas = {r for r in rutas if r not in del_commit or agente not in cubiertos}
        if not rutas:
            continue
        zonas = sorted({r.split("/")[0] + ("/" if "/" in r else "") for r in rutas})
        nombre = db["agentes"][agente]["nombre"]
        avisos.append(
            f"⚠️  [tareas] {nombre} está cambiando {', '.join(z + '…' for z in zonas)} "
            f"({len(rutas)} archivos) sin tarea en curso: crea una con "
            f"`python scripts/tareas.py nueva --agente {agente} --titulo ...` "
            "y pásala a en_progreso."
        )
    return avisos
