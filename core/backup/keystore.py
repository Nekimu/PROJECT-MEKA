"""La clave derivada (nunca la frase) en `data/backup_key`, para copiar sin preguntar.

En Windows va protegida con DPAPI: solo tu usuario en este equipo puede leerla. En otros
sistemas, archivo 0600.
"""

import ctypes
import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path

from core.backup.crypto import DEFAULT_PARAMS, BackupError, KdfParams, derive
from core.logger import setup_logger

logger = setup_logger("Backup")

DPAPI = sys.platform == "win32"
_MARK = b"MEKAKEY1"
_NO_UI = 0x1  # CRYPTPROTECT_UI_FORBIDDEN


@dataclass(frozen=True)
class Key:
    key: bytes
    salt: bytes
    params: KdfParams


def from_passphrase(passphrase: str, params: KdfParams = DEFAULT_PARAMS) -> Key:
    salt = os.urandom(16)
    return Key(derive(passphrase, salt, params), salt, params)


class _Blob(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("data", ctypes.c_void_p)]


def _dpapi(function: str, data: bytes) -> bytes:
    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    buffer = ctypes.create_string_buffer(data, len(data))
    source = _Blob(len(data), ctypes.cast(buffer, ctypes.c_void_p))
    result = _Blob()
    call = getattr(crypt32, function)
    if not call(ctypes.byref(source), None, None, None, None, _NO_UI, ctypes.byref(result)):
        raise OSError(ctypes.get_last_error(), f"{function} falló")
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        kernel32.LocalFree(result.data)


def save(path: Path, key: Key):
    data = json.dumps(
        {
            "key": key.key.hex(),
            "salt": key.salt.hex(),
            "params": [key.params.log2n, key.params.r, key.params.p],
        }
    ).encode()
    if DPAPI:
        data = _dpapi("CryptProtectData", data)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f"{path.name}.tmp")
    temp.unlink(missing_ok=True)
    with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
        f.write(_MARK + data)
    os.replace(temp, path)


def load(path: Path) -> Key | None:
    """None si no hay clave o no se puede abrir (otro usuario u otro equipo)."""
    try:
        raw = path.read_bytes()
    except FileNotFoundError:
        return None
    except OSError as e:
        logger.warning(f"No se pudo leer la clave de las copias ({type(e).__name__})")
        return None
    try:
        if not raw.startswith(_MARK):
            raise BackupError("marca desconocida")
        data = raw[len(_MARK) :]
        if DPAPI:
            data = _dpapi("CryptUnprotectData", data)
        found = json.loads(data)
        params = KdfParams(*found["params"])
        params.check()
        return Key(bytes.fromhex(found["key"]), bytes.fromhex(found["salt"]), params)
    except (BackupError, OSError, ValueError, KeyError, TypeError) as e:
        logger.warning(
            f"La clave de las copias no se puede usar ({type(e).__name__}): "
            "vuelve a crearla con scripts/copia.py clave"
        )
        return None
