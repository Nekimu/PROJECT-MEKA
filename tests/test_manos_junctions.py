"""Etiquetar una carpeta `writable` no cruza las junctions (icacls real, sin administrador)."""

import ctypes
import subprocess
import sys

import pytest

from core.hands import policy, sandbox

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="Integridad baja de Windows")


def etiqueta(path) -> str:
    """SDDL de la etiqueta de integridad (LW = baja); vacío si no tiene. No depende del idioma."""
    from ctypes import wintypes

    advapi = ctypes.WinDLL("advapi32")
    kernel = ctypes.WinDLL("kernel32")
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    descriptor, text = ctypes.c_void_p(), wintypes.LPWSTR()
    label = 0x10  # LABEL_SECURITY_INFORMATION
    assert not advapi.GetNamedSecurityInfoW(
        str(path), 1, label, None, None, None, None, ctypes.byref(descriptor)
    )
    try:
        assert advapi.ConvertSecurityDescriptorToStringSecurityDescriptorW(
            descriptor, 1, label, ctypes.byref(text), None
        )
        value = text.value
        kernel.LocalFree(ctypes.cast(text, ctypes.c_void_p))
    finally:
        kernel.LocalFree(descriptor)
    return value if "ML;" in value else ""


def test_etiquetar_no_sale_de_la_carpeta(tmp_path):
    root, fuera = tmp_path / "ordenar", tmp_path / "fuera"
    (root / "a" / "b").mkdir(parents=True)
    (fuera / "sub").mkdir(parents=True)
    dentro = [root / "f.txt", root / "a" / "b" / "g.txt"]
    ajenos = [fuera / "o.txt", fuera / "sub" / "p.txt"]
    for path in (*dentro, *ajenos):
        path.write_text("x", encoding="utf-8")
    enlace = root / "a" / "enlace"
    subprocess.run(
        [sandbox.system_tool("cmd.exe"), "/c", "mklink", "/J", str(enlace), str(fuera)],
        check=True, capture_output=True,
    )  # fmt: skip
    try:
        sandbox.LowIntegritySandbox().prepare(policy.Folder("o", root, writable=True))
        (root / "a" / "nuevo.txt").write_text("x", encoding="utf-8")
        for path in (root, root / "a" / "b", *dentro, root / "a" / "nuevo.txt"):
            assert ";LW)" in etiqueta(path), path.name
        for path in (fuera, fuera / "sub", *ajenos):
            assert etiqueta(path) == "", path.name
    finally:
        enlace.rmdir()  # Quita solo la junction
