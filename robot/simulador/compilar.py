"""Compila el simulador de la primera prueba: robot/simulador/index.html, un solo archivo.

    pip install ziglang
    python robot/simulador/compilar.py CARPETA_DE_ARDUINOJSON/src

ArduinoJson es el que descargan las pruebas del firmware (_deps/arduinojson-src/src).
"""

import base64
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIRMWARE = HERE.parent / "firmware"


def compile_wasm(arduinojson: str) -> bytes:
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder) / "sim.wasm"
        includes = [FIRMWARE / "lib/meka/src", FIRMWARE / "include", Path(arduinojson).resolve()]
        subprocess.run(
            [
                sys.executable,
                "-m",
                "ziglang",
                "c++",
                "-target",
                "wasm32-wasi",
                "-mexec-model=reactor",
            ]
            + ["-std=c++17", "-Oz", "-fno-exceptions", "-fno-rtti", "-fvisibility=hidden", "-s"]
            + ["-DMEKA_MECHA", "-Wl,--export-dynamic", str(HERE / "sim.cpp"), "-o", str(out)]
            + [f"-I{path}" for path in includes],
            check=True,
        )
        return out.read_bytes()


def main():
    wasm = compile_wasm(sys.argv[1])
    page = (HERE / "pagina.html").read_text(encoding="utf-8")
    out = HERE / "index.html"
    out.write_text(page.replace("@WASM@", base64.b64encode(wasm).decode()), encoding="utf-8")
    print(f"{out}: programa de {len(wasm) // 1024} KB")


if __name__ == "__main__":
    main()
