"""Trabajador de las manos: aplica UN cambio ya aprobado, dentro del aislamiento (T-042).

Lo lanza core/hands/sandbox.py como proceso de integridad BAJA de Windows: el sistema
operativo solo le deja escribir en carpetas con etiqueta baja (las autorizadas con
`writable: true`) y en LocalLow. Aunque este código o el plan del cambio estuvieran mal,
Windows no le dejaría tocar nada más del usuario.

Solo biblioteca estándar y sin importar MEKA: se ejecuta con `python -I -B`.

    python -I -B sandbox_worker.py <trabajo.json> <resultado.json>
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


def apply(job: dict) -> None:
    root = Path(job["root"])
    targets = [Path(t) for t in job["targets"]]
    for target in targets:  # Segunda comprobación (la primera la hizo el Core)
        if not _inside(root, target) or target.resolve() == root.resolve():
            raise PermissionError("Ruta fuera de la carpeta autorizada")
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
        apply(json.loads(job_path.read_text(encoding="utf-8")))
        result = {"ok": True}
    except Exception as e:  # El Core recibe el tipo y el mensaje, nunca un traceback
        result = {"ok": False, "error": type(e).__name__, "message": str(e)[:300]}
    result_path.write_text(json.dumps(result), encoding="utf-8")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
