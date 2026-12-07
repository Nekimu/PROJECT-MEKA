"""Trabajador de las manos: aplica UN cambio ya aprobado, dentro del aislamiento (T-042).

Lo lanza core/hands/sandbox.py como proceso de integridad BAJA de Windows: el sistema
operativo solo le deja escribir en carpetas con etiqueta baja (las autorizadas con
`writable: true`) y en LocalLow. Aunque este código o el plan del cambio estuvieran mal,
Windows no le dejaría tocar nada más del usuario.

Solo biblioteca estándar y sin importar MEKA: se ejecuta con `python -I -B`.

    python -I -B sandbox_worker.py <trabajo.json> <resultado.json> <raiz>
"""

import json
import os
import sys
from pathlib import Path


def _inside(root: Path, path: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


_RESERVED = {"con", "prn", "aux", "nul"} | {f"{p}{i}" for p in ("com", "lpt") for i in range(1, 10)}


def _bad_name(root: Path, target: Path) -> bool:
    """Réplica de core/hands/names.py (el trabajador no importa MEKA): ADS, reservados, etc."""
    try:
        parts = target.resolve().relative_to(root.resolve()).parts
    except ValueError:
        return True
    for part in parts:
        if (
            ":" in part
            or part != part.rstrip(" .")
            or part.split(".")[0].strip().lower() in _RESERVED
        ):
            return True
    return False


def apply(job: dict, expected_root: str | None = None) -> None:
    root = Path(job["root"])
    # Defensa en profundidad: la raíz que llegó por línea de comandos debe coincidir con la del JSON
    if expected_root is not None and os.path.normcase(os.path.abspath(expected_root)) != (
        os.path.normcase(os.path.abspath(str(root)))
    ):
        raise PermissionError("La raíz del trabajo no coincide con la indicada por el Core")
    targets = [Path(t) for t in job["targets"]]
    for target in targets:  # Segunda comprobación (la primera la hizo el Core)
        if not _inside(root, target) or target.resolve() == root.resolve():
            raise PermissionError("Ruta fuera de la carpeta autorizada")
        if _bad_name(root, target) or any(":" in part for part in target.parts[1:]):
            raise PermissionError(
                "Nombre de ruta no permitido (ADS, reservado o punto/espacio final)"
            )
    op = job["op"]
    if op == "write":
        (target,) = targets
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(job.get("content") or "", encoding="utf-8")
    elif op == "move":
        source, target = targets
        target.parent.mkdir(parents=True, exist_ok=True)
        os.rename(source, target)  # No sobrescribe en Windows
    elif op == "delete":
        targets[0].unlink()
    elif op == "mkdir":
        targets[0].mkdir(parents=True)
    else:
        raise ValueError(f"Operación desconocida: {op}")


def main(argv: list[str]) -> int:
    job_path, result_path = Path(argv[1]), Path(argv[2])
    try:
        if len(argv) < 4:
            raise PermissionError("Falta la raíz autorizada por línea de comandos")
        apply(json.loads(job_path.read_text(encoding="utf-8")), argv[3])
        result = {"ok": True}
    except Exception as e:  # El Core recibe el tipo y el mensaje, nunca un traceback
        result = {"ok": False, "error": type(e).__name__, "message": str(e)[:300]}
    result_path.write_text(json.dumps(result), encoding="utf-8")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
