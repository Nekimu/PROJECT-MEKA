"""Nombres de ruta peligrosos en Windows y archivos ejecutables (paquete B de seguridad).

- `:` en cualquier componente: flujos de datos alternativos (ADS). `.env:x` esquivaría la
  denylist y `ok.txt:evil` escribiría en un flujo oculto.
- Nombres reservados (`CON`, `NUL`, `COM1`...), con o sin extensión: abren dispositivos.
- Componentes terminados en punto o espacio: Windows los recorta y apunta a otro nombre.
- Extensiones ejecutables o de script: avisar (`danger`) o rechazar (`block_executables`).
- Caracteres de dirección (bidi), de ancho cero y separadores de línea: disfrazan el nombre
  en el diálogo de permiso. No se crean; los que ya existen se muestran escapados.
"""

import re
from pathlib import PurePosixPath

# U+200D y los selectores de variación NO: forman emojis legítimos
HIDDEN = re.compile("[\u061c\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]")

RESERVED = frozenset(
    {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}
)  # fmt: skip

EXECUTABLE_EXTENSIONS = frozenset(
    {
        ".bat", ".cmd", ".ps1", ".psm1", ".psd1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh",
        ".hta", ".lnk", ".url", ".scr", ".exe", ".com", ".msi", ".msp", ".dll", ".reg", ".pif",
        ".cpl", ".jar", ".py", ".pyw", ".sh", ".gadget", ".inf", ".sct", ".ocx", ".sys", ".appx",
        ".msix", ".application", ".xll", ".docm", ".xlsm", ".pptm",
        # Instaladores, consolas y accesos que ejecutan o abren otra cosa; imágenes de disco;
        # Python empaquetado y plantillas con macros
        ".msc", ".chm", ".scf", ".library-ms", ".searchconnector-ms", ".settingcontent-ms",
        ".wsc", ".ws", ".ps1xml", ".psc1", ".diagcab", ".appref-ms", ".website", ".appinstaller",
        ".appxbundle", ".msixbundle", ".msu", ".iso", ".img", ".vhd", ".vhdx", ".pyz", ".pyzw",
        ".pyc", ".dotm", ".xltm", ".potm", ".ppsm", ".xlam", ".ppam",
    }
)  # fmt: skip


def problem(parts) -> str | None:
    """Motivo (400) por el que algún componente es peligroso, o None si todos son válidos."""
    for part in parts:
        if part in ("", ".", ".."):
            continue
        if ":" in part:
            return "Rutas con ':' no permitidas (flujos de datos alternativos)"
        if part != part.rstrip(" ."):
            return "Nombres que terminan en punto o espacio no permitidos"
        if part.split(".")[0].strip().lower() in RESERVED:
            return "Nombre reservado de Windows no permitido"
    return None


def is_executable(relative: str | PurePosixPath) -> bool:
    return PurePosixPath(str(relative)).suffix.lower() in EXECUTABLE_EXTENSIONS


def visible(text: str) -> str:
    """El texto con esos caracteres a la vista («\\u202e»), sin aplicarlos."""
    return HIDDEN.sub(lambda m: f"\\u{ord(m[0]):04x}", text)
