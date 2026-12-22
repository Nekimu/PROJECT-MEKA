"""Alta y baja de clientes de la API (Claude, Gemini, Telegram…). Solo local: no hay ruta HTTP.

python scripts/clientes.py crear claude --preset claude
python scripts/clientes.py lista
python scripts/clientes.py permisos claude --anadir manos:leer --quitar permisos:pedir
python scripts/clientes.py limites gemini --tope-usd 2 --por-minuto 60
python scripts/clientes.py rotar gemini
python scripts/clientes.py revocar gemini        # «remoto» apaga el token heredado
python scripts/clientes.py restaurar gemini      # con token nuevo
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

# Se ejecuta como script: la raíz del proyecto tiene que estar en el camino
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core.clients import KEEP, LEGACY_NAME, PRESETS, SCOPES, ClientError, ClientStore

WARNING = (
    "Aviso: este token limita a quien solo tiene la API. No es un aislamiento: un agente con\n"
    "terminal bajo tu usuario puede leer data/ (incluido el token de acceso completo) y\n"
    "editar data/clients.json."
)


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, f"Error: argumentos no válidos ({message}). Usa --help.\n")


def _number(kind, label):
    def convert(text):
        try:
            return kind(text)
        except ValueError:
            raise argparse.ArgumentTypeError(f"«{text}» no es {label}") from None

    return convert


def _scope_list(text: str) -> list[str]:
    return [s.strip() for s in text.split(",") if s.strip()]


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(
        prog="clientes.py",
        description="Clientes de la API de MEKA.",
        epilog=f"Scopes: {', '.join(SCOPES)}",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    def command(name, help_text):
        sub = commands.add_parser(name, help=help_text)
        if name != "lista":
            sub.add_argument("name", metavar="nombre")
        return sub

    create = command("crear", "crea un cliente y muestra su token una vez")
    create.add_argument("--preset", choices=sorted(PRESETS))
    create.add_argument("--scopes", type=_scope_list, default=[], help="separados por comas")
    command("lista", "clientes, permisos y límites")
    perms = command("permisos", "ver o cambiar scopes")
    perms.add_argument("--anadir", type=_scope_list, default=[])
    perms.add_argument("--quitar", type=_scope_list, default=[])
    limits = command("limites", "tope de nube y peticiones por minuto")
    cap = limits.add_mutually_exclusive_group()
    cap.add_argument("--tope-usd", type=_number(float, "un número"))
    cap.add_argument("--sin-tope", action="store_true")
    rate = limits.add_mutually_exclusive_group()
    rate.add_argument("--por-minuto", type=_number(int, "un número entero"))
    rate.add_argument("--sin-limite-minuto", action="store_true")
    command("rotar", "cambia el token")
    command("revocar", "deja de aceptar el token")
    command("restaurar", "reactiva con un token nuevo")
    return parser


def _scopes(client) -> str:
    return ", ".join(sorted(client.scopes, key=SCOPES.index))


def _limits(client) -> str:
    cap = "sin tope" if client.cloud_cap_usd is None else f"{client.cloud_cap_usd:.2f} USD"
    rate = "sin límite" if client.requests_per_min is None else str(client.requests_per_min)
    return f"tope de nube: {cap} · por minuto: {rate}"


def _show_token(token: str):
    print(f"Token (se muestra solo esta vez): {token}")
    print(WARNING)


def _create(store, args):
    scopes = [*PRESETS.get(args.preset, ()), *args.scopes]
    client, token = store.create(args.name, scopes)
    print(f"Cliente «{client.name}» creado. Scopes: {_scopes(client)}")
    _show_token(token)


def _list(store, args):
    clients = store.list()
    # list() ya falla si el archivo está corrupto, así que este estado es fiable
    legacy = "activo" if store.legacy_active() else "revocado"
    print(f"{LEGACY_NAME} (token heredado): {legacy}")
    for client in clients:
        state = "activo" if client.active else "revocado"
        created = datetime.fromtimestamp(client.created).strftime("%Y-%m-%d")
        print(f"{client.name}: {state} · creado {created} · {_limits(client)}")
        print(f"    {_scopes(client)}")


def _permissions(store, args):
    if args.anadir or args.quitar:
        client = store.set_scopes(args.name, add=args.anadir, remove=args.quitar)
    else:
        client = store.get(args.name)
    print(f"{client.name}: {_scopes(client)}")


def _set_limits(store, args):
    cap = None if args.sin_tope else KEEP if args.tope_usd is None else args.tope_usd
    rate = None if args.sin_limite_minuto else KEEP if args.por_minuto is None else args.por_minuto
    if cap is KEEP and rate is KEEP:
        client = store.get(args.name)
    else:
        client = store.set_limits(args.name, cloud_cap_usd=cap, requests_per_min=rate)
    print(f"{client.name}: {_limits(client)}")


def _rotate(store, args):
    _, token = store.rotate(args.name)
    print(f"Token de «{args.name}» rotado; el anterior ya no vale.")
    _show_token(token)


def _revoke(store, args):
    store.revoke(args.name)
    print(f"«{args.name}» revocado.")


def _restore(store, args):
    _, token = store.restore(args.name)
    if token is None:
        print(
            "Token remoto heredado activo otra vez, con el mismo valor. Si lo revocaste por una\n"
            "filtración, borra data/api_token_remote (o cambia MEKA_REMOTE_TOKEN) y reinicia."
        )
        return
    print(f"«{args.name}» restaurado con un token nuevo; el anterior sigue sin valer.")
    _show_token(token)


COMMANDS = {
    "crear": _create,
    "lista": _list,
    "permisos": _permissions,
    "limites": _set_limits,
    "rotar": _rotate,
    "revocar": _revoke,
    "restaurar": _restore,
}


def main(argv: list[str] | None = None, store: ClientStore | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        COMMANDS[args.command](store or ClientStore(), args)
    except ClientError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
