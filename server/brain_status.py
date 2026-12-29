"""`brain_status` de `GET /v1/health` (T-128): ¿puede responder el cerebro?

Nada de red ni esperas: solo lo que ya se sabe. `engine.ai.health` guarda el resultado de la
última comprobación (al arrancar) o del último uso de cada proveedor, y `ai/ollama_boot.py`,
cómo fue el arranque de Ollama.

- `ready`: la última vez que se comprobó o usó, al menos un cerebro de los que atenderían el
  próximo chat respondió. Sin comprobar es false, nunca true por suposición. No garantiza que
  el siguiente vaya a ir bien, y si el usuario arregla algo por fuera sigue en false hasta el
  siguiente uso: no debe impedir escribir.
- `local_available`: lo mismo para los cerebros de este equipo (o, sin comprobar el modelo,
  que Ollama responde).
- `cloud_paused`: presupuesto del mes agotado.
- `problem`: arrancando | no_instalado | fallo | sin_comprobar, con `detail`.
"""

from ai import ollama_boot
from ai.routing import PrivacyError
from core.engine import MekaEngine

DETAILS = {
    "arrancando": "Ollama está arrancando",
    "no_instalado": "Ollama no está instalado o no lo encuentro",
    "fallo": "El cerebro no responde o le falta el modelo",
    "sin_comprobar": "Todavía no he comprobado el cerebro",
}


def brain_status(engine: MekaEngine) -> dict:
    ai = engine.ai
    local = [name for name, provider in ai.providers.items() if provider.local]
    boot = ollama_boot.state() if "ollama" in ai.providers else None
    broken = boot if boot in ollama_boot.MESSAGES else None

    def works(name: str) -> bool:
        if name != "ollama":
            return ai.health.get(name) is True
        return not broken and ai.health.get(name) is True

    local_available = any(map(works, local)) or (
        boot in ("activo", "arrancado") and ai.health.get("ollama") is not False
    )
    paused = engine.budget.exhausted()
    try:
        route = ai.router.order("chat")
    except PrivacyError:  # pragma: no cover - solo lo privado lo lanza
        route = []
    if paused:  # Como ai/spend.py: solo locales, y si no hay ninguno se sigue con la ruta
        route = [n for n in [*route, *local] if n in local] or route
    ready = any(map(works, route))

    problem = broken
    if problem is None and not ready:
        problem = "fallo" if any(ai.health.get(n) is False for n in route) else "sin_comprobar"
    result = {"ready": ready, "local_available": local_available, "cloud_paused": paused}
    if problem:
        result.update(problem=problem, detail=DETAILS[problem])
    return result
