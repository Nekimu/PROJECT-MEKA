"""Qué cerebro local elegiría MEKA en este equipo (`model: "auto"`) y por qué.

    venv\\Scripts\\python.exe scripts/elegir_modelo.py [--herramientas]

Muestra el hardware que ve MEKA, los modelos que caben (de mejor a más ligero), cuáles tienes
descargados en Ollama y el que usará. Con --herramientas añade, si están instaladas, la opinión
de llmfit (winget install AlexsJones.llmfit) y llm-checker (npm i -g llm-checker) para
contrastar: ambas estiman, MEKA eligió su catálogo midiendo (docs/RENDIMIENTO_CORE.md).
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from ai import hardware
from core.config import settings


def installed_models(host: str) -> set[str] | None:
    try:
        from ai.providers.ollama import shared_client

        return {m.model for m in shared_client(host).list().models}
    except Exception:
        return None


def run(cmd: list[str], timeout=120) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout,
                              encoding="utf-8", errors="replace").stdout  # fmt: skip
    except (OSError, subprocess.SubprocessError) as e:
        return f"(no se pudo ejecutar: {e})"


def tools():
    llmfit = hardware.find_tool("llmfit")
    if llmfit:
        print(
            "\n— llmfit (estimación por ancho de banda; su catálogo mezcla embeddings y metadatos rotos):"
        )
        try:
            data = json.loads(
                run([llmfit, "recommend", "--json", "--use-case", "chat", "--limit", "5"])
            )
            for m in data.get("models", []):
                print(
                    f"   {m.get('name')}: {m.get('fit_level')}, ~{m.get('estimated_tps')} tok/s (estimado)"
                )
        except ValueError:
            print("   (respuesta no válida)")
    else:
        print("\n— llmfit no está instalado (winget install --exact --id AlexsJones.llmfit)")
    checker = hardware.find_tool("llm-checker")
    if checker:
        print("\n— llm-checker:")
        lines = run([checker, "recommend", "--category", "general"]).splitlines()
        for line in lines:
            if "BEST OVERALL" in line or "Command: ollama pull" in line:
                print("  ", line.strip(" │"))
                if "Command" in line:
                    break
    else:
        print("\n— llm-checker no está instalado (npm install -g llm-checker)")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--herramientas", action="store_true", help="Contrastar con llmfit/llm-checker")
    args = ap.parse_args()
    ollama = (settings.get("ai", {}).get("providers") or {}).get("ollama") or {}
    hw = hardware.probe()
    print(f"Equipo: {hw.describe()}  (huella {hw.fingerprint})")
    print("Caben, de mejor a más ligero:")
    for entry in hardware.fitting(hw, ollama.get("auto_catalog")):
        print(f"   {entry['label']:<32} ~{entry['ram_gb']} GB   {entry['names'][0]}")
    have = installed_models(ollama.get("base_url", "http://127.0.0.1:11434"))
    if have is None:
        print("Ollama no responde: no sé qué tienes descargado.")
    choice = hardware.choose(hw, have, ollama.get("auto_catalog"))
    print(f"\nElegido: {choice.model} — {choice.entry['label']} ({choice.reason})")
    if choice.suggestion:
        print(f"Mejor aún: {choice.suggestion}")
    configured = ollama.get("model", "auto")
    if str(configured).lower() != "auto":
        print(
            f'Ojo: tu configuración fija `{configured}`; pon model: "auto" para usar esta elección.'
        )
    if args.herramientas:
        tools()
    return 0


if __name__ == "__main__":
    sys.exit(main())
