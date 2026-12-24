"""Mide MEKA Core: arranque en frío, memoria y CPU en reposo (reproducible).

    venv\\Scripts\\python.exe scripts/medir_core.py [--modo core|all] [--segundos 30] [--etiqueta X]

Arranca el Core como `run.py <modo>` (en el puerto 8799, para no chocar con el tuyo), cronometra hasta que GET /v1/health responde y
muestrea cada segundo el árbol de procesos (CPU en % de UN núcleo y del equipo entero,
memoria residente y privada). Al acabar lo apaga con Ctrl+Break (cierre ordenado) y deja el
resultado en JSON por la salida estándar. Con `--modo all` arranca también Telegram: no
lo uses si el bot ya corre en otro proceso (Telegram no admite dos a la vez).
"""

import argparse
import contextlib
import json
import os
import signal
import statistics
import subprocess
import sys
import time
from pathlib import Path

import httpx
import psutil

ROOT = Path(__file__).resolve().parent.parent
PORT = 8799  # Puerto propio: no choca con el Core que ya tengas en marcha (8765)
HEALTH = f"http://127.0.0.1:{PORT}/v1/health"
# Mismo arranque que run.py, pero en otro puerto y sin tocar config.yml ni config_local.yml
LAUNCHER = """
import asyncio, contextlib, sys
from core.logger import configure_logging
from core.config import settings
settings.setdefault("server", {})["port"] = int(sys.argv[2])
if sys.argv[3] == "sin-ollama":  # Simula Ollama apagado sin apagar el tuyo
    ollama = settings.setdefault("ai", {}).setdefault("providers", {}).setdefault("ollama", {})
    ollama["base_url"] = "http://127.0.0.1:9"
    settings.setdefault("memory", {}).setdefault("semantic", {})["base_url"] = "http://127.0.0.1:9"
configure_logging(settings.get("app", {}).get("log_level", "INFO"))
import run
with contextlib.suppress(KeyboardInterrupt):
    asyncio.run(run._serve(settings, with_channels=sys.argv[1] == "all"))
"""


_seen: dict[int, psutil.Process] = {}


def tree(proc: psutil.Process) -> list[psutil.Process]:
    """El árbol de procesos, reutilizando los mismos objetos: psutil calcula la CPU entre dos
    llamadas al MISMO objeto (uno nuevo en cada muestra daría siempre 0 %)."""
    try:
        found = [proc, *proc.children(recursive=True)]
    except psutil.NoSuchProcess:
        return []
    return [_seen.setdefault(p.pid, p) for p in found]


def sample(procs: list[psutil.Process]) -> dict:
    rss = priv = cpu = 0.0
    for p in procs:
        try:
            with p.oneshot():
                info = p.memory_full_info()
                rss += info.rss
                priv += getattr(info, "private", info.uss)
                cpu += p.cpu_percent(None)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return {"rss_mb": rss / 2**20, "priv_mb": priv / 2**20, "cpu_1nucleo": cpu}


def port_busy() -> bool:
    return any(
        c.laddr and c.laddr.port == PORT and c.status == psutil.CONN_LISTEN
        for c in psutil.net_connections("tcp")
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--modo", default="core", choices=["core", "all"])
    ap.add_argument("--segundos", type=int, default=30)
    ap.add_argument("--etiqueta", default="")
    ap.add_argument("--sin-ollama", action="store_true", help="Simula Ollama apagado")
    args = ap.parse_args()
    if port_busy():
        print(f"El puerto {PORT} está ocupado", file=sys.stderr)
        return 2

    python = ROOT / "venv" / "Scripts" / "python.exe"
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    t0 = time.perf_counter()
    proc = subprocess.Popen(
        [str(python), "-c", LAUNCHER, args.modo, str(PORT),
         "sin-ollama" if args.sin_ollama else "con-ollama"],
        cwd=ROOT, creationflags=flags,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )  # fmt: skip
    root = psutil.Process(proc.pid)
    ready = None
    peak = {"rss_mb": 0.0, "priv_mb": 0.0}
    while time.perf_counter() - t0 < 120:
        s = sample(tree(root))
        peak = {k: max(peak[k], s[k]) for k in peak}
        try:
            if httpx.get(HEALTH, timeout=1).status_code == 200:
                ready = time.perf_counter() - t0
                break
        except httpx.HTTPError:
            pass
        if proc.poll() is not None:
            break
        time.sleep(0.25)

    procs = tree(root)
    for p in procs:  # Primera llamada de cpu_percent: arranca la medición
        with contextlib.suppress(psutil.NoSuchProcess):
            p.cpu_percent(None)
    samples = []
    for _ in range(args.segundos):
        time.sleep(1)
        samples.append(sample(tree(root)))

    if os.name == "nt":
        proc.send_signal(signal.CTRL_BREAK_EVENT)
    else:
        proc.terminate()
    try:
        proc.wait(15)
    except subprocess.TimeoutExpired:
        for p in tree(root):
            p.kill()

    cores = psutil.cpu_count()
    steady = samples[len(samples) // 3 :] or samples  # Sin el primer tercio (calentamiento)
    result = {
        "etiqueta": args.etiqueta,
        "ollama": "apagado (simulado)" if args.sin_ollama else "encendido",
        "modo": args.modo,
        "arranque_s": round(ready, 2) if ready else None,
        "procesos": len(procs),
        "pico_arranque_priv_mb": round(peak["priv_mb"], 1),
        "reposo_priv_mb": round(statistics.mean(s["priv_mb"] for s in steady), 1),
        "reposo_rss_mb": round(statistics.mean(s["rss_mb"] for s in steady), 1),
        "reposo_cpu_1nucleo_pct": round(statistics.mean(s["cpu_1nucleo"] for s in steady), 2),
        "reposo_cpu_equipo_pct": round(
            statistics.mean(s["cpu_1nucleo"] for s in steady) / cores, 2
        ),
        "reposo_cpu_max_1nucleo_pct": round(max(s["cpu_1nucleo"] for s in steady), 1),
        "muestras": len(steady),
    }
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
