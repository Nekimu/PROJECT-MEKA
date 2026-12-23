"""Cifrado de las copias: AES-256-GCM con clave derivada de una frase mediante scrypt.

Formato: cabecera (marca, versión, parámetros, sal y nonce) + texto cifrado con su etiqueta. La
cabecera entera son los datos asociados: con la frase basta para restaurar en otro equipo, y
cualquier byte cambiado se detecta.
"""

import os
import struct
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAGIC = b"MEKACOPY"
VERSION = 1
HEADER = struct.Struct(">8sBBII16s12s")  # marca, versión, log2(n), r, p, sal, nonce
MAX_KDF_MEMORY = 512 * 1024 * 1024


class BackupError(Exception):
    """Copia imposible, dañada o no permitida. El mensaje es para el usuario."""


@dataclass(frozen=True)
class KdfParams:
    log2n: int
    r: int
    p: int

    def check(self):
        """Antes de derivar: una cabecera manipulada no puede agotar la memoria ni la CPU."""
        if not (10 <= self.log2n <= 20 and 1 <= self.r <= 16 and 1 <= self.p <= 4):
            raise BackupError("Parámetros de cifrado fuera de rango (¿archivo manipulado?)")
        if 128 * self.r * 2**self.log2n > MAX_KDF_MEMORY:
            raise BackupError("Parámetros de cifrado piden demasiada memoria")


# OWASP para scrypt: N=2^17, r=8, p=1 (128 MiB)
DEFAULT_PARAMS = KdfParams(17, 8, 1)


def derive(passphrase: str, salt: bytes, params: KdfParams) -> bytes:
    params.check()
    kdf = Scrypt(salt=salt, length=32, n=2**params.log2n, r=params.r, p=params.p)
    # NFC: la misma frase con tildes da la misma clave en cualquier sistema
    return kdf.derive(unicodedata.normalize("NFC", passphrase).encode("utf-8"))


def seal(data: bytes, key: bytes, salt: bytes, params: KdfParams) -> bytes:
    nonce = os.urandom(12)
    header = HEADER.pack(MAGIC, VERSION, params.log2n, params.r, params.p, salt, nonce)
    return header + AESGCM(key).encrypt(nonce, data, header)


def open_sealed(blob: bytes, key_for: Callable[[bytes, KdfParams], bytes]) -> bytes:
    """Descifra; `key_for(sal, parámetros)` se llama solo con parámetros ya validados."""
    if len(blob) < HEADER.size + 16:
        raise BackupError("El archivo está incompleto")
    header = blob[: HEADER.size]
    magic, version, log2n, r, p, salt, nonce = HEADER.unpack(header)
    if magic != MAGIC or version != VERSION:
        raise BackupError("No es una copia de MEKA o es de una versión más nueva")
    params = KdfParams(log2n, r, p)
    params.check()
    key = key_for(salt, params)
    try:
        return AESGCM(key).decrypt(nonce, blob[HEADER.size :], header)
    except InvalidTag:
        raise BackupError("La frase no es correcta o el archivo está dañado") from None
