"""El cerebro local adecuado para ESTE equipo (`ai.providers.ollama.model: "auto"`).

Se decide en cada arranque con lo que hay: RAM total, VRAM dedicada (NVIDIA), memoria unificada
(Apple Silicon) y núcleos físicos. Si cambias de PC, MEKA cambia de modelo sola y lo anota en el
registro; nunca descarga nada: si el modelo ideal no está, usa el mejor de los que tengas y dice
qué `ollama pull` lo mejoraría.

Por qué estos márgenes (medidos en un portátil i5-8265U / 16 GB / UHD 620, docs/RENDIMIENTO_CORE.md):
en un equipo sin GPU el modelo compite con las apps de cada día, así que solo puede usar ~1/4 de
la RAM; y la velocidad la marca el ancho de banda de memoria, no la RAM: Gemma 4 E2B da ~4 tok/s
en CPU, así que un modelo mayor sin GPU sería inusable aunque quepa.
"""

import contextlib
import hashlib
import json
import os
import platform
import shutil
import subprocess
from dataclasses import asdict, dataclass, field
from pathlib import Path

from core.logger import setup_logger

logger = setup_logger("Hardware")

# De mejor a más ligero. `ram_gb`: lo que ocupa cargado con num_ctx 4096 (pesos + caché KV;
# E2B medido: 3,0 GB en Ollama). Con 16 GB sin GPU el presupuesto es 4 GB → E2B; con 8 GB, 1B.
# `names`: nombres equivalentes en Ollama (el primero es el oficial que se sugiere descargar).
# `cpu_ok`: si va con fluidez (≥ ~4 tok/s) sin GPU dedicada en un portátil de 4 núcleos.
CATALOG = [
    {"names": ["gemma4:26b"], "ram_gb": 20.0, "cpu_ok": False, "thinking": False,
     "vision": True, "label": "Gemma 4 26B (MoE A4B)"},
    {"names": ["gemma4:12b-it-qat", "gemma4:12b"], "ram_gb": 9.0, "cpu_ok": False,
     "thinking": False, "vision": True, "label": "Gemma 4 12B QAT"},
    {"names": ["gemma4:e4b-it-qat", "gemma4:e4b"], "ram_gb": 6.5, "cpu_ok": False,
     "thinking": False, "vision": True, "label": "Gemma 4 E4B QAT"},
    {"names": ["gemma4:e2b-it-qat", "gemma4:e2b", "gemma4-e2b-local"], "ram_gb": 3.5,
     "cpu_ok": True, "thinking": False, "vision": True, "label": "Gemma 4 E2B QAT"},
    {"names": ["gemma3:1b"], "ram_gb": 1.3, "cpu_ok": True, "thinking": None,
     "vision": False, "label": "Gemma 3 1B"},
    {"names": ["gemma3:270m"], "ram_gb": 0.5, "cpu_ok": True, "thinking": None,
     "vision": False, "label": "Gemma 3 270M (último recurso)"},
]  # fmt: skip

CPU_SHARE = 0.25  # Sin GPU: el modelo comparte la RAM con el navegador, el IDE...
UNIFIED_SHARE = 0.5  # Apple Silicon: la GPU usa la RAM, pero el sistema y las apps también
VRAM_SHARE = 0.9  # GPU dedicada: casi toda la VRAM es para el modelo
FAST_CPU_CORES = 8  # Con ≥8 núcleos físicos y ≥32 GB, un modelo "no cpu_ok" ya es usable
FAST_CPU_RAM_GB = 30  # "32 GB" nominales: Windows ve ~31,8 (firmware e iGPU se quedan su parte)
MIN_VRAM_GB = 4  # Menos VRAM no acelera nada útil


@dataclass(frozen=True)
class Hardware:
    ram_gb: float
    cpu_physical: int
    cpu_logical: int
    gpu: str | None = None  # GPU dedicada que acelera a Ollama (NVIDIA), si la hay
    vram_gb: float = 0.0
    unified: bool = False  # Apple Silicon: GPU y CPU comparten la RAM
    gpu_unknown: bool = False  # nvidia-smi existe pero no respondió: no fiarse de la huella

    @property
    def fingerprint(self) -> str:
        """Identifica el equipo para saber si cambió (no incluye nada personal)."""
        key = f"{round(self.ram_gb)}|{self.cpu_physical}|{self.gpu}|{round(self.vram_gb)}|{self.unified}"
        return hashlib.sha256(key.encode()).hexdigest()[:12]

    @property
    def gpu_budget_gb(self) -> float:
        """Memoria rápida para el modelo: VRAM dedicada o parte de la memoria unificada."""
        if self.vram_gb >= MIN_VRAM_GB:
            return self.vram_gb * VRAM_SHARE
        return self.ram_gb * UNIFIED_SHARE if self.unified else 0.0

    @property
    def ram_budget_gb(self) -> float:
        """RAM que el modelo puede ocupar en CPU sin ahogar al resto del equipo."""
        return 0.0 if self.unified else self.ram_gb * CPU_SHARE

    @property
    def budget_gb(self) -> float:
        # Tener una GPU pequeña nunca debe dar un modelo peor que no tenerla
        return max(self.gpu_budget_gb, self.ram_budget_gb)

    @property
    def accelerated(self) -> bool:
        return self.vram_gb >= MIN_VRAM_GB or self.unified

    @property
    def fast_cpu(self) -> bool:
        return self.cpu_physical >= FAST_CPU_CORES and self.ram_gb >= FAST_CPU_RAM_GB

    def describe(self) -> str:
        accel = (f"{self.gpu} {self.vram_gb:.0f} GB" if self.vram_gb >= MIN_VRAM_GB
                 else "memoria unificada" if self.unified else "sin GPU dedicada")  # fmt: skip
        return (f"{self.ram_gb:.0f} GB RAM · {self.cpu_physical} núcleos físicos · {accel} · "
                f"presupuesto {self.budget_gb:.1f} GB")  # fmt: skip


@dataclass
class Choice:
    model: str
    entry: dict
    hardware: Hardware
    reason: str
    suggestion: str | None = None  # `ollama pull X` si lo instalado no es lo ideal
    candidates: list[dict] = field(default_factory=list)  # Todo lo que cabe, de mejor a peor


def probe() -> Hardware:
    import psutil

    ram = psutil.virtual_memory().total / 2**30
    physical = psutil.cpu_count(logical=False) or psutil.cpu_count() or 1
    logical = psutil.cpu_count() or physical
    gpu, vram, unknown = _nvidia()
    unified = platform.system() == "Darwin" and platform.machine() == "arm64"
    return Hardware(round(ram, 1), physical, logical, gpu, vram, unified, unknown)


def find_tool(name: str) -> str | None:
    """Un ejecutable del PATH sin mirar la carpeta actual (en Windows `shutil.which` la mira
    primero: un nvidia-smi.exe plantado en el proyecto se ejecutaría)."""
    return shutil.which(name, path=os.environ.get("PATH", ""))


def _nvidia_exe() -> str | None:
    if os.name == "nt":
        roots = (
            os.path.join(os.environ.get("SYSTEMROOT", "C:\\Windows"), "System32"),
            os.path.join(os.environ.get("PROGRAMFILES", "C:\\Program Files"), "NVIDIA Corporation", "NVSMI"),
        )  # fmt: skip
        for root in roots:
            exe = os.path.join(root, "nvidia-smi.exe")
            if os.path.isfile(exe):
                return exe
    return find_tool("nvidia-smi")


def _nvidia(timeout: float = 3.0) -> tuple[str | None, float, bool]:
    """(nombre, VRAM, fallo) de la GPU NVIDIA más grande. Las integradas (Intel UHD, Radeon de
    APU) no cuentan: Ollama las usa poco o nada y su "VRAM" es RAM del sistema."""
    exe = _nvidia_exe()
    if exe is None:
        return None, 0.0, False
    try:
        out = subprocess.run(
            [exe, "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=timeout,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).stdout  # fmt: skip
    except (OSError, subprocess.SubprocessError):
        return None, 0.0, True
    best = (None, 0.0)
    for line in out.strip().splitlines():
        name, _, mib = line.rpartition(",")
        try:
            gb = float(mib) / 1024
        except ValueError:
            logger.debug("nvidia-smi: línea de memoria no numérica, se ignora")
            continue
        if gb > best[1]:
            best = (name.strip(), round(gb, 1))
    return best[0], best[1], best[0] is None  # Instalado pero sin datos: fallo, no "sin GPU"


def catalog_from(custom) -> list[dict]:
    """El catálogo propio de config.yml (auto_catalog), validado; si no sirve, el de serie."""
    if not custom:
        return CATALOG
    valid = []
    for entry in custom if isinstance(custom, list) else []:
        names = entry.get("names") if isinstance(entry, dict) else None
        names = [names] if isinstance(names, str) else names
        try:
            ram = float(entry["ram_gb"])
        except (KeyError, TypeError, ValueError):
            ram = None
        if not names or not isinstance(names, list) or ram is None:
            logger.warning(f"auto_catalog: entrada ignorada (necesita names y ram_gb): {entry!r}")
            continue
        valid.append({
            "cpu_ok": True, "thinking": None, "vision": True, **entry,
            "names": [str(n) for n in names], "ram_gb": ram, "label": entry.get("label") or str(names[0]),
        })  # fmt: skip
    if not valid:
        logger.warning("auto_catalog no tiene entradas válidas: se usa el catálogo de serie")
        return CATALOG
    return sorted(valid, key=lambda e: e["ram_gb"], reverse=True)  # De mejor a más ligero


def fitting(hw: Hardware, catalog: list[dict] | None = None) -> list[dict]:
    """Los modelos del catálogo que este equipo mueve con soltura, de mejor a más ligero."""
    catalog = catalog_from(catalog)

    def runs(e) -> bool:
        if e["ram_gb"] <= hw.gpu_budget_gb:  # En la GPU (o la memoria unificada): rápido
            return True
        return e["ram_gb"] <= hw.ram_budget_gb and (e.get("cpu_ok", True) or hw.fast_cpu)

    return [e for e in catalog if runs(e)] or catalog[-1:]


def choose(hw: Hardware, installed: set[str] | None = None, catalog=None) -> Choice:
    """El mejor modelo para `hw`. Con `installed` (nombres en Ollama), el mejor de los que
    estén descargados; sin él (al arrancar, sin preguntar a Ollama), el ideal."""
    candidates = fitting(hw, catalog)
    ideal = candidates[0]
    if installed is None:
        return Choice(ideal["names"][0], ideal, hw, f"ideal para {hw.describe()}",
                      candidates=candidates)  # fmt: skip
    have = {_norm(n) for n in installed}
    for entry in candidates:
        for name in entry["names"]:
            if _norm(name) in have:
                suggestion = None if entry is ideal else f"ollama pull {ideal['names'][0]}"
                reason = (
                    "ideal" if entry is ideal else f"el mejor descargado (ideal: {ideal['label']})"
                )
                return Choice(name, entry, hw, reason, suggestion, candidates)
    return Choice(ideal["names"][0], ideal, hw, "ninguno descargado",
                  f"ollama pull {ideal['names'][0]}", candidates)  # fmt: skip


def _norm(name: str) -> str:
    return name if ":" in name else f"{name}:latest"


def remember(choice: Choice, path: Path) -> str | None:
    """Guarda qué equipo y qué modelo hubo. Devuelve el aviso si el equipo cambió."""
    previous = {}
    with contextlib.suppress(OSError, ValueError):
        previous = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(previous, dict):
        previous = {}
    hw = choice.hardware
    if hw.gpu_unknown:  # Un nvidia-smi que no respondió no es un cambio de equipo
        return None
    state = {"fingerprint": hw.fingerprint, "hardware": asdict(hw), "model": choice.model}
    if previous == state:
        return None
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, path)
    except OSError as e:
        logger.debug(f"No se pudo guardar {path.name}: {e}")
    if previous.get("fingerprint") and previous["fingerprint"] != hw.fingerprint:
        return (f"Equipo distinto al anterior: cerebro local {previous.get('model')} → "
                f"{choice.model} ({hw.describe()})")  # fmt: skip
    return None
