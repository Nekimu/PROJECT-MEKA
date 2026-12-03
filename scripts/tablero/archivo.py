"""Archivo del tablero: lo cerrado y antiguo sale de tareas.json para que el tablero siga corto.

Nada se pierde. Cada tarea archivada va completa (con su historial y commits) a
`coordinacion/archivo/tareas-archivadas.jsonl`, y una línea suya a `coordinacion/archivo/INDICE.md`
(id, estado, fecha, responsable, título y última nota). Se ejecuta solo en cada `sync`
(hook Stop de Claude Code) y a mano con `python scripts/tareas.py archivar`.

Se quedan en el tablero: todas las abiertas, las cerradas en los últimos DIAS días, las
CONSERVAR cerradas más recientes y cualquier cerrada de la que dependa una abierta.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta

from . import datos
from .datos import CERRADOS, ICONOS

DIAS = 7
CONSERVAR = 10
MAX_LINEAS = 1000  # Ningún archivo generado del tablero pasa de aquí
NOTA_MAX = 160


def _fecha(task: dict) -> datetime:
    try:
        return datetime.fromisoformat(task.get("actualizada", ""))
    except ValueError:
        return datetime.min.replace(tzinfo=datetime.now().astimezone().tzinfo)


def load() -> list[dict]:
    path = datos.RUTAS.archive_data
    if not path.exists():
        return []
    lines = path.read_text(encoding="utf-8").splitlines()
    return [json.loads(line) for line in lines if line.strip()]


def archived_ids() -> set[str]:
    return {t["id"] for t in load()}


def candidates(db: dict, *, dias: int = DIAS, conservar: int = CONSERVAR, ahora=None) -> list:
    closed = sorted((t for t in db["tareas"] if t["estado"] in CERRADOS), key=_fecha, reverse=True)
    limite = (ahora or datetime.now().astimezone()) - timedelta(days=dias)
    keep = {t["id"] for t in closed[:conservar]} | {t["id"] for t in closed if _fecha(t) >= limite}
    keep |= {
        d for t in db["tareas"] if t["estado"] not in CERRADOS for d in t.get("depende_de", [])
    }
    return [t for t in closed if t["id"] not in keep]


def archivar(db: dict, **kwargs) -> list[str]:
    """Mueve al archivo las cerradas antiguas (modifica db; quien llama guarda). Devuelve ids."""
    out = candidates(db, **kwargs)
    if not out:
        return []
    numeros = [int(t["id"][2:]) for t in db["tareas"]]
    db["ultimo_id"] = max(db.get("ultimo_id", 0), *numeros)  # Los ids nunca se reutilizan
    previos = {t["id"]: t for t in load()}
    previos.update({t["id"]: t for t in out})
    tareas = sorted(previos.values(), key=lambda t: int(t["id"][2:]))
    _write_jsonl(datos.RUTAS.archive_data, tareas)
    _write_index(tareas)
    ids = {t["id"] for t in out}
    db["tareas"] = [t for t in db["tareas"] if t["id"] not in ids]
    return sorted(ids)


def _write_jsonl(path, tareas: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    body = "".join(json.dumps(t, ensure_ascii=False) + "\n" for t in tareas)
    tmp.write_text(body, encoding="utf-8")
    tmp.replace(path)


def _line(t: dict) -> str:
    nota = ((t.get("historial") or [{}])[-1].get("nota") or "").replace("|", "/").replace("\n", " ")
    if len(nota) > NOTA_MAX:
        nota = nota[: NOTA_MAX - 1] + "…"
    fecha = t.get("actualizada", "")[:10]
    return (f"| {t['id']} | {ICONOS[t['estado']]} | {fecha} | {t['responsable']} "
            f"| {t['titulo']} | {nota} |")  # fmt: skip


def _write_index(tareas: list[dict]):
    """INDICE.md (y INDICE-2.md, INDICE-3.md... si hiciera falta) de menos de MAX_LINEAS."""
    cabecera = [
        "# Archivo del tablero — índice",
        "",
        "> Generado por `scripts/tablero/archivo.py`. Tareas cerradas que ya no están en "
        "`tareas.json`. Detalle completo (historial, commits): `tareas-archivadas.jsonl`. "
        "Busca con `python scripts/tareas.py buscar <texto>`.",
        "",
        "| ID | Estado | Fecha | Quién | Tarea | Última nota |",
        "|---|---|---|---|---|---|",
    ]
    filas = [_line(t) for t in sorted(tareas, key=lambda t: int(t["id"][2:]), reverse=True)]
    por_pagina = MAX_LINEAS - len(cabecera) - 5
    carpeta = datos.RUTAS.archive_dir
    for viejo in carpeta.glob("INDICE*.md"):
        viejo.unlink()
    for n, inicio in enumerate(range(0, max(len(filas), 1), por_pagina), start=1):
        nombre = "INDICE.md" if n == 1 else f"INDICE-{n}.md"
        texto = [*cabecera, *filas[inicio : inicio + por_pagina]]
        (carpeta / nombre).write_text("\n".join(texto) + "\n", encoding="utf-8")


def buscar(db: dict, texto: str) -> list[str]:
    """Busca en el tablero y en el archivo (id, título, descripción y notas)."""
    texto = texto.lower()
    out = []
    for origen, tareas in (("tablero", db["tareas"]), ("archivo", load())):
        for t in tareas:
            notas = " ".join(h.get("nota", "") for h in t.get("historial", []))
            blob = f"{t['id']} {t['titulo']} {t.get('descripcion', '')} {notas}".lower()
            if texto in blob:
                out.append(f"{ICONOS[t['estado']]} {t['id']} [{origen}] {t['titulo']}")
    return out
