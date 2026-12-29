"""Copias de seguridad de MEKA (T-114).

python scripts/copia.py clave                     # Crear o cambiar la frase de las copias de la nube
python scripts/copia.py crear                     # Copia ahora (local y, si está configurada, nube)
python scripts/copia.py lista
python scripts/copia.py verificar [archivo]       # Descifra y comprueba sin restaurar
python scripts/copia.py verificar --con-frase     # Comprueba la frase que apuntaste (nube)
python scripts/copia.py restaurar archivo --a carpeta
"""

from __future__ import annotations

import argparse
import contextlib
import getpass
import sqlite3
import sys
import warnings
from pathlib import Path

# Se ejecuta como script: la raíz del proyecto tiene que estar en el camino
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core.backup import BackupError, Backups, keystore

MIN_PASSPHRASE = 12
WARNING = (
    "AVISO: apunta la frase en un lugar seguro. Si la pierdes, las copias de la nube\n"
    "no se pueden abrir: ni MEKA ni nadie puede recuperarlas."
)


def _hidden(prompt: str) -> str:
    """getpass, pero sin caer en mostrar la frase si no hay terminal."""
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass(prompt)
        except (getpass.GetPassWarning, EOFError):
            raise BackupError(
                "Hace falta un terminal para escribir la frase sin mostrarla"
            ) from None


def _find(store: Backups, name: str | None, *, cloud: bool = False) -> Path:
    found = [path for _, path in store.listing()]
    if name is None:
        local = [path for where, path in store.listing() if where == "local"]
        if cloud:
            encrypted = [path for where, path in store.listing() if where == "nube"]
            if not encrypted:
                raise BackupError(
                    "Todavía no hay copias en la nube (python scripts/copia.py crear)"
                )
            return encrypted[-1]
        if not found:
            raise BackupError("Todavía no hay copias")
        return (local or found)[-1]
    if Path(name).is_file():
        return Path(name)
    for path in found:
        if path.name == name:
            return path
    raise BackupError("No encuentro esa copia (mira «lista»)")


def _set_key(store: Backups, ask):
    print(WARNING)
    print(
        "Las copias ya hechas siguen abriéndose con la frase anterior; la nueva vale a partir\n"
        "de la próxima copia."
    )
    first = ask(f"Frase nueva (mínimo {MIN_PASSPHRASE} caracteres): ")
    if first != first.strip():
        raise BackupError(
            "La frase no puede empezar ni terminar con espacios: se pierden al apuntarla"
        )
    if len(first) < MIN_PASSPHRASE:
        raise BackupError(f"La frase necesita al menos {MIN_PASSPHRASE} caracteres")
    if ask("Repítela: ") != first:
        raise BackupError("Las dos frases no coinciden")
    keystore.save(store.key_path, keystore.from_passphrase(first, store.params))
    print("Listo: la clave queda guardada en data/backup_key (la frase no se guarda).")
    print(
        "Ahora, dos pasos:\n"
        "  1. python scripts/copia.py crear\n"
        "  2. python scripts/copia.py verificar --con-frase   (con la frase que apuntaste)"
    )


def _create(store: Backups) -> int:
    result = store.create(force=True)
    if not (result.local or result.cloud):
        raise BackupError("No se hizo ninguna copia (¿existe la base de datos?)")
    for label, path in (("Local", result.local), ("Nube", result.cloud)):
        if path:
            print(f"{label}: {path} ({path.stat().st_size / 1e6:.2f} MB)")
    if store.cloud_dir is None:
        print("Sin copia en la nube: configura backup.cloud_dir en config_local.yml.")
    return 1 if result.cloud_failed or (store.cloud_dir and not result.cloud) else 0


def _restore(store: Backups, path: Path, target: str, ask):
    manifest = store.restore(path, Path(target), lambda: ask("Frase de la copia: "))
    print(f"Restaurada en {Path(target).resolve()} (copia del {manifest['created']}).")
    print(
        "\nPara ponerla en uso, con el Core parado:\n"
        "  1. Guarda aparte tus data/meka.db, data/meka.db-wal y data/meka.db-shm actuales.\n"
        "  2. Borra data/meka.db-wal y data/meka.db-shm (si quedan, dañan la base restaurada).\n"
        "  3. Copia data/meka.db de la carpeta restaurada a data/.\n"
        "  4. Copia coordinacion/ y revisa config_local.yml: los secretos van como <retirado>.\n"
        "  5. Los tokens y el .env no están en la copia: se generan o se escriben de nuevo."
    )


def main(argv: list[str] | None = None, *, store: Backups | None = None, ask=_hidden) -> int:
    parser = argparse.ArgumentParser(prog="copia.py", description="Copias de seguridad de MEKA")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("clave", help="crear o cambiar la frase")
    commands.add_parser("crear", help="hacer una copia ahora")
    commands.add_parser("lista", help="ver las copias")
    verify = commands.add_parser("verificar", help="comprobar una copia")
    verify.add_argument("archivo", nargs="?")
    verify.add_argument(
        "--con-frase",
        action="store_true",
        help="ignora la clave guardada y pide la frase (copias de la nube)",
    )
    restore = commands.add_parser("restaurar", help="extraer una copia en una carpeta vacía")
    restore.add_argument("archivo")
    restore.add_argument("--a", dest="target", required=True, metavar="CARPETA")
    args = parser.parse_args(argv)
    if store is None:
        from core.config import settings

        store = Backups(settings)
    try:
        if args.command == "clave":
            _set_key(store, ask)
        elif args.command == "crear":
            return _create(store)
        elif args.command == "lista":
            for where, path in store.listing():
                print(f"{where:5}  {path.name}  {path.stat().st_size / 1e6:8.2f} MB")
            if not store.listing():
                print("Todavía no hay copias.")
        elif args.command == "verificar":
            path = _find(store, args.archivo, cloud=args.con_frase)
            manifest = store.verify(
                path, lambda: ask("Frase de la copia: "), use_key=not args.con_frase
            )
            opened = ", la frase abre la copia" if args.con_frase else ""
            print(
                f"{path.name}: correcta{opened} "
                f"({len(manifest['files'])} archivos, {manifest['created']})"
            )
        else:
            _restore(store, _find(store, args.archivo), args.target, ask)
    except (BackupError, OSError, sqlite3.Error) as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        raise SystemExit(main())
