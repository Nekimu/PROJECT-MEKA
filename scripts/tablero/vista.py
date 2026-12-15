"""Vistas del tablero: TABLERO.md (generado) y el resumen de tareas abiertas."""

from __future__ import annotations

from . import avisos, datos
from .archivo import MAX_LINEAS
from .datos import CERRADOS, ESTADOS, ICONOS, PRIORIDADES


def _resumen(db: dict) -> list[str]:
    lines = [
        "## Resumen",
        "",
        "| Agente | Rol | " + " | ".join(f"{ICONOS[e]} {e}" for e in ESTADOS) + " |",
        "|---|---|" + "---|" * len(ESTADOS),
    ]
    for key, agente in db["agentes"].items():
        mine = [t for t in db["tareas"] if t["responsable"] == key]
        counts = " | ".join(str(sum(t["estado"] == e for t in mine)) for e in ESTADOS)
        lines.append(f"| **{agente['nombre']}** | {agente['rol']} | {counts} |")
    return lines


def _por_agente(db: dict) -> list[str]:
    prio = {p: i for i, p in enumerate(PRIORIDADES)}
    lines = []
    for key, agente in db["agentes"].items():
        lines += ["", f"## {agente['nombre']}", ""]
        mine = [t for t in db["tareas"] if t["responsable"] == key]
        if not mine:
            lines.append("_Sin tareas todavía._")
            continue
        lines += [
            "| ID | Estado | Prioridad | Tarea | Depende de | Actualizada |",
            "|---|---|---|---|---|---|",
        ]
        # Abiertas primero (por prioridad), las hechas al final
        for t in sorted(
            mine, key=lambda t: (t["estado"] in CERRADOS, prio[t["prioridad"]], t["id"])
        ):
            deps = ", ".join(t.get("depende_de", [])) or "—"
            fecha = t.get("actualizada", "")[:16].replace("T", " ")
            lines.append(
                f"| {t['id']} | {ICONOS[t['estado']]} {t['estado']} | {t['prioridad']} "
                f"| {t['titulo']} | {deps} | {fecha} |"
            )
    return lines


def _criticas(db: dict) -> list[str]:
    """Fallos graves y de seguridad: lo primero que ve cualquier agente al abrir el tablero."""
    abiertas = [
        t for t in db["tareas"] if t["prioridad"] == "critica" and t["estado"] not in CERRADOS
    ]
    if not abiertas:
        return ["", "## 🚨 Críticas y seguridad", "", "_Ninguna abierta._"]
    lines = ["", "## 🚨 Críticas y seguridad (antes que cualquier otra tarea)", ""]
    for t in abiertas:
        nombre = db["agentes"][t["responsable"]]["nombre"]
        lines.append(f"- **{t['id']}** {ICONOS[t['estado']]} {t['titulo']} — {nombre}")
    return lines


def _sin_commit(db: dict) -> list[str]:
    lineas = avisos.lineas_hechas(db)
    if not lineas:
        return []
    return ["", "## ⚠️ Hechas con cambios sin commitear", "", *(f"- {ln}" for ln in lineas)]


def _detalle(db: dict, *, cerradas: bool = True) -> list[str]:
    lines = ["", "## Detalle de lo abierto" if not cerradas else "## Detalle", ""]
    for t in db["tareas"]:
        if not cerradas and t["estado"] in CERRADOS:
            continue
        lines += [
            f"### {t['id']} · {t['titulo']}",
            "",
            f"**Responsable:** {db['agentes'][t['responsable']]['nombre']} · "
            f"**Estado:** {ICONOS[t['estado']]} {t['estado']} · **Prioridad:** {t['prioridad']}",
        ]
        if t.get("descripcion"):
            lines += ["", t["descripcion"]]
        if t.get("archivos"):
            lines += ["", "**Archivos:** " + ", ".join(f"`{a}`" for a in t["archivos"])]
        if t.get("depende_de"):
            lines += ["", "**Depende de:** " + ", ".join(t["depende_de"])]
        if t.get("commits"):
            lines += ["", "**Commits:** " + ", ".join(f"`{c[:7]}`" for c in t["commits"])]
        last = (t.get("historial") or [{}])[-1]
        if last.get("nota"):
            lines += ["", f"**Última nota ({last['por']}):** {last['nota']}"]
        lines.append("")
    return lines


def render(db: dict):
    """Regenera coordinacion/TABLERO.md a partir de tareas.json."""
    head = [
        "# Tablero de tareas — Project MEKA",
        "",
        "> ⚠️ **Archivo generado automáticamente.** No lo edites a mano: usa "
        "`python scripts/tareas.py` (ver [README](README.md)). Fuente: `tareas.json`. "
        "Lo cerrado y antiguo está en [archivo/INDICE.md](archivo/INDICE.md).",
        "",
        f"_Última actualización: {datos.now()}_",
        *_criticas(db),
        *_sin_commit(db),
        "",
        *_resumen(db),
        *_por_agente(db),
    ]
    lines = [*head, *_detalle(db)]
    if len(lines) > MAX_LINEAS:  # Por muchas cerradas recientes: su detalle sobra
        lines = [*head, *_detalle(db, cerradas=False)]
    if len(lines) > MAX_LINEAS:
        lines = [*lines[: MAX_LINEAS - 2], "", "_(Recortado: usa `tareas.py lista` o `buscar`.)_"]
    datos.RUTAS.board.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")


def summary(db: dict) -> str:
    out = []
    criticas = [
        t for t in db["tareas"] if t["prioridad"] == "critica" and t["estado"] not in CERRADOS
    ]
    if criticas:
        out.append("🚨 CRÍTICAS Y SEGURIDAD (primero esto):")
        out += [f"  {t['id']} [{t['responsable']}] {t['titulo']}" for t in criticas]
    if lineas := avisos.lineas_hechas(db):
        out.append("⚠️ HECHAS CON CAMBIOS SIN COMMITEAR:")
        out += [f"  {ln}" for ln in lineas]
    for key, agente in db["agentes"].items():
        activas = [
            t for t in db["tareas"] if t["responsable"] == key and t["estado"] not in CERRADOS
        ]
        out.append(f"{agente['nombre']} ({len(activas)} abiertas):")
        for t in activas:
            out.append(f"  {ICONOS[t['estado']]} {t['id']} [{t['prioridad']}] {t['titulo']}")
    return "\n".join(out)


def recientes(db: dict, n: int = 5) -> str:
    """Las últimas cerradas: el contexto de lo que acaba de pasar al empezar una sesión."""
    cerradas = sorted(
        (t for t in db["tareas"] if t["estado"] in CERRADOS),
        key=lambda t: t.get("actualizada", ""),
        reverse=True,
    )[:n]
    if not cerradas:
        return ""
    lines = ["", f"Últimas {len(cerradas)} cerradas:"]
    lines += [
        f"  {ICONOS[t['estado']]} {t['id']} [{t['responsable']}] {t['titulo']}" for t in cerradas
    ]
    return "\n".join(lines)
