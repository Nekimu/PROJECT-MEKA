"""Lanza un proceso con integridad BAJA en Windows (ctypes, sin dependencias ni administrador).

Es el mismo mecanismo que usan los navegadores para sus pestañas: se duplica el token del
proceso actual, se le baja la etiqueta de integridad a Low (S-1-16-4096) y se crea el hijo
con ese token. Windows aplica «no escribir hacia arriba»: el hijo lee, pero solo escribe en
objetos de integridad baja.
"""

from __future__ import annotations

import ctypes
import subprocess
import sys
from ctypes import wintypes

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
LOW_INTEGRITY_SID = "S-1-16-4096"

_TOKEN_ACCESS = 0x0002 | 0x0008 | 0x0080 | 0x0001  # DUPLICATE | QUERY | ADJUST_DEFAULT | ASSIGN
_SECURITY_IMPERSONATION, _TOKEN_PRIMARY, _TOKEN_INTEGRITY_LEVEL = 2, 1, 25
_SE_GROUP_INTEGRITY = 0x20
_CREATE_UNICODE_ENVIRONMENT, _CREATE_NO_WINDOW = 0x400, 0x08000000
_WAIT_TIMEOUT = 0x102


def supported() -> bool:
    return sys.platform == "win32"


class _SidAndAttributes(ctypes.Structure):
    _fields_ = [("Sid", ctypes.c_void_p), ("Attributes", wintypes.DWORD)]


class _TokenMandatoryLabel(ctypes.Structure):
    _fields_ = [("Label", _SidAndAttributes)]


class _StartupInfo(ctypes.Structure):
    _fields_ = [
        ("cb", wintypes.DWORD), ("lpReserved", wintypes.LPWSTR), ("lpDesktop", wintypes.LPWSTR),
        ("lpTitle", wintypes.LPWSTR), ("dwX", wintypes.DWORD), ("dwY", wintypes.DWORD),
        ("dwXSize", wintypes.DWORD), ("dwYSize", wintypes.DWORD),
        ("dwXCountChars", wintypes.DWORD), ("dwYCountChars", wintypes.DWORD),
        ("dwFillAttribute", wintypes.DWORD), ("dwFlags", wintypes.DWORD),
        ("wShowWindow", wintypes.WORD), ("cbReserved2", wintypes.WORD),
        ("lpReserved2", ctypes.c_void_p), ("hStdInput", wintypes.HANDLE),
        ("hStdOutput", wintypes.HANDLE), ("hStdError", wintypes.HANDLE),
    ]  # fmt: skip


class _ProcessInformation(ctypes.Structure):
    _fields_ = [
        ("hProcess", wintypes.HANDLE), ("hThread", wintypes.HANDLE),
        ("dwProcessId", wintypes.DWORD), ("dwThreadId", wintypes.DWORD),
    ]  # fmt: skip


def _check(ok, what: str):
    if not ok:
        raise OSError(ctypes.get_last_error(), f"{what} falló")


def _env_block(env: dict[str, str]) -> ctypes.Array:
    text = "".join(f"{k}={v}\0" for k, v in sorted(env.items(), key=lambda kv: kv[0].upper()))
    return ctypes.create_unicode_buffer(text + "\0")


def _api():
    """Firmas explícitas: sin ellas, ctypes trunca los HANDLE de 64 bits."""
    advapi = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    H, D, B, P = wintypes.HANDLE, wintypes.DWORD, wintypes.BOOL, ctypes.c_void_p
    sigs = {
        (kernel, "GetCurrentProcess"): (H, []),
        (kernel, "WaitForSingleObject"): (D, [H, D]),
        (kernel, "TerminateProcess"): (B, [H, wintypes.UINT]),
        (kernel, "GetExitCodeProcess"): (B, [H, ctypes.POINTER(D)]),
        (kernel, "CloseHandle"): (B, [H]),
        (kernel, "LocalFree"): (P, [P]),
        (advapi, "OpenProcessToken"): (B, [H, D, ctypes.POINTER(H)]),
        (advapi, "DuplicateTokenEx"): (B, [H, D, P, ctypes.c_int, ctypes.c_int, ctypes.POINTER(H)]),
        (advapi, "ConvertStringSidToSidW"): (B, [wintypes.LPCWSTR, ctypes.POINTER(P)]),
        (advapi, "GetLengthSid"): (D, [P]),
        (advapi, "SetTokenInformation"): (B, [H, ctypes.c_int, P, D]),
        (advapi, "CreateProcessAsUserW"): (B, [
            H, wintypes.LPCWSTR, wintypes.LPWSTR, P, P, B, D, P, wintypes.LPCWSTR,
            ctypes.POINTER(_StartupInfo), ctypes.POINTER(_ProcessInformation),
        ]),
    }  # fmt: skip
    for (dll, name), (restype, argtypes) in sigs.items():
        func = getattr(dll, name)
        func.restype, func.argtypes = restype, argtypes
    return advapi, kernel


def run_low(args: list[str], *, env: dict[str, str], cwd: str, timeout: float) -> int:
    """Ejecuta `args` con integridad baja, espera y devuelve el código de salida."""
    if not supported():
        raise OSError("La integridad baja solo existe en Windows")
    advapi, kernel = _api()
    token, low_token, sid = wintypes.HANDLE(), wintypes.HANDLE(), ctypes.c_void_p()
    info = _ProcessInformation()
    try:
        _check(advapi.OpenProcessToken(kernel.GetCurrentProcess(), _TOKEN_ACCESS,
                                       ctypes.byref(token)), "OpenProcessToken")  # fmt: skip
        _check(advapi.DuplicateTokenEx(token, 0, None, _SECURITY_IMPERSONATION, _TOKEN_PRIMARY,
                                       ctypes.byref(low_token)), "DuplicateTokenEx")  # fmt: skip
        _check(advapi.ConvertStringSidToSidW(LOW_INTEGRITY_SID, ctypes.byref(sid)),
               "ConvertStringSidToSidW")  # fmt: skip
        label = _TokenMandatoryLabel(_SidAndAttributes(sid, _SE_GROUP_INTEGRITY))
        size = ctypes.sizeof(label) + advapi.GetLengthSid(sid)
        _check(advapi.SetTokenInformation(low_token, _TOKEN_INTEGRITY_LEVEL, ctypes.byref(label),
                                          size), "SetTokenInformation")  # fmt: skip
        startup = _StartupInfo()
        startup.cb = ctypes.sizeof(startup)
        command = ctypes.create_unicode_buffer(subprocess.list2cmdline(args))
        _check(advapi.CreateProcessAsUserW(
            low_token, None, command, None, None, False,
            _CREATE_UNICODE_ENVIRONMENT | _CREATE_NO_WINDOW, _env_block(env), cwd,
            ctypes.byref(startup), ctypes.byref(info),
        ), "CreateProcessAsUserW")  # fmt: skip
        if kernel.WaitForSingleObject(info.hProcess, int(timeout * 1000)) == _WAIT_TIMEOUT:
            kernel.TerminateProcess(info.hProcess, 1)
            raise TimeoutError("El cambio aislado tardó demasiado")
        code = wintypes.DWORD()
        _check(kernel.GetExitCodeProcess(info.hProcess, ctypes.byref(code)), "GetExitCodeProcess")
        return int(code.value)
    finally:
        for handle in (info.hProcess, info.hThread, token, low_token):
            if handle:
                kernel.CloseHandle(handle)
        if sid:
            kernel.LocalFree(sid)
