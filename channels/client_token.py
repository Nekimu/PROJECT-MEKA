"""El token propio de un canal (`MEKA_TELEGRAM_TOKEN`, `MEKA_CLIENT_TOKEN`).

Sin la variable, el canal usa el remoto heredado. Con ella y un token que no vale, falla:
caer al heredado desharía la revocación. Los mensajes nunca incluyen el token.
"""

import os


class ClientTokenError(RuntimeError):
    """El token propio del canal no vale."""


def own_token(env: str | None) -> str:
    """El valor de la variable, o "" si no está (o está vacía)."""
    value = os.getenv(env, "").strip() if env else ""
    if value and not (value.isascii() and value.isprintable() and " " not in value):
        raise ClientTokenError(f"El valor de {env} no es un token válido.")
    return value


def rejected(env: str | None, reason: str) -> ClientTokenError:
    return ClientTokenError(f"{reason} Revisa {env} o quítala; no se usa el token heredado.")


def check_identity(me: dict, env: str | None, client_name: str | None):
    """`me` es la respuesta de `/v1/client/me`; `client_name`, el único que admite el canal."""
    name = me["name"]
    if name == "local":
        raise rejected(env, "Es el token completo (el de la isla).")
    if client_name and name not in (client_name, "remoto"):
        raise rejected(env, f"El token es del cliente «{name}».")
