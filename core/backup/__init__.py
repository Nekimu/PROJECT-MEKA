"""Copia de seguridad de la base y del tablero, con copia cifrada en una carpeta de Drive (T-114).

- `crypto` / `keystore`: cifrado con la frase del usuario y clave guardada en este equipo.
- `sources` / `package`: qué entra en la copia y cómo se comprueba.
- `store`: nombres, escritura atómica y rotación.
- `manager`: crear, listar, verificar y restaurar. `service`: la tarea de fondo del Core.
- `status` / `notices`: el estado para la API y el aviso `backup.status` a la isla (T-125).
"""

from core.backup.crypto import BackupError, KdfParams
from core.backup.manager import Backups
from core.backup.service import BackupService

__all__ = ["BackupError", "BackupService", "Backups", "KdfParams"]
