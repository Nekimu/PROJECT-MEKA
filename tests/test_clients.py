"""Almacén de clientes de la API (`core/clients.py`): operaciones.

Todo en directorios temporales: nunca se toca `data/`.
"""

import hashlib
import json
from pathlib import Path

import pytest

from core import clients, tokens
from core.clients import ClientError, ClientStore


@pytest.fixture
def store(tmp_path):
    return ClientStore(tmp_path)


def _raw(store):
    return json.loads(store.path.read_text(encoding="utf-8"))


def test_sin_archivo_no_hay_clientes_y_el_heredado_sigue(store):
    assert store.list() == []
    assert store.find("meka_loquesea") is None
    assert store.legacy_active() and store.is_active("remoto")
    assert not store.is_active("gemini")
    assert not store.path.exists()


def test_directorio_por_defecto_es_el_de_los_tokens():
    assert ClientStore().path == Path(tokens.TOKEN_DIR) / "clients.json"


def test_crear_guarda_solo_el_hash(store):
    client, token = store.create("gemini", ["chat", "estado"])
    assert token.startswith("meka_") and len(token) == len("meka_") + 43
    assert client.name == "gemini" and client.active
    assert client.scopes == {"base", "chat", "estado"}
    text = store.path.read_text(encoding="utf-8")
    assert token not in text
    digest = "sha256:" + hashlib.sha256(token.encode()).hexdigest()
    assert _raw(store)["clientes"][0]["hash"] == digest
    assert _raw(store)["version"] == 1 and _raw(store)["heredado_activo"] is True
    assert digest not in repr(client)


def test_find_reconoce_solo_el_token_exacto(store):
    _, token = store.create("claude", [])
    store.create("gemini", [])
    assert store.find(token).name == "claude"
    for otro in (token + "x", token[:-1], "", None, "meka_ñ", "\ud800"):
        assert store.find(otro) is None


@pytest.mark.parametrize(
    "name", ["a", "Gemini", "1ab", "con espacio", "x" * 25, "ab\n", "remoto", "full", "local"]
)
def test_nombres_no_validos(store, name):
    with pytest.raises(ClientError):
        store.create(name, [])
    assert not store.path.exists()


@pytest.mark.parametrize("name", ["isla", "pet", "ws"])
def test_nombres_reservados(store, name):
    with pytest.raises(ClientError, match="reservado"):
        store.create(name, [])


def test_scopes_desconocidos_y_dependencias(store):
    with pytest.raises(ClientError, match="desconocido"):
        store.create("claude", ["chat", "sistema"])
    for scope in ("voz", "archivos"):
        with pytest.raises(ClientError, match="chat"):
            store.create("claude", [scope])
    client, _ = store.create("claude", ["voz", "chat"])
    with pytest.raises(ClientError, match="chat"):
        store.set_scopes("claude", remove=["chat"])
    assert store.get("claude").scopes == client.scopes


def test_presets_validos_y_sin_escritura_ni_manos():
    assert set(clients.PRESETS) == {"claude", "gemini", "telegram"}
    assert clients.PRESETS["claude"] == clients.PRESETS["gemini"]
    assert set(clients.PRESETS["claude"]) == {
        "chat",
        "memoria:leer",
        "tareas:leer",
        "tareas:escribir",
        "estado",
        "permisos:pedir",
    }
    assert set(clients.PRESETS["telegram"]) == {
        "chat",
        "voz",
        "archivos",
        "memoria:leer",
        "memoria:escribir",
        "memoria:borrar",
        "tareas:leer",
        "tareas:escribir",
        "avisos",
    }
    for preset in clients.PRESETS.values():
        assert set(preset) <= set(clients.SCOPES)


def test_cambiar_permisos(store):
    store.create("claude", ["chat"])
    client = store.set_scopes("claude", add=["manos:leer"], remove=["chat"])
    assert client.scopes == {"base", "manos:leer"}
    for bad in ({"remove": ["base"]}, {"add": ["nada"]}, {"remove": ["nada"]}):
        with pytest.raises(ClientError):
            store.set_scopes("claude", **bad)
    with pytest.raises(ClientError, match="No existe"):
        store.set_scopes("otro", add=["chat"])


def test_limites_poner_conservar_y_quitar(store):
    store.create("claude", [])
    store.set_limits("claude", cloud_cap_usd=2, requests_per_min=60)
    client = store.set_limits("claude", requests_per_min=None)
    assert client.cloud_cap_usd == 2.0 and client.requests_per_min is None
    assert store.set_limits("claude", cloud_cap_usd=None).cloud_cap_usd is None


@pytest.mark.parametrize(
    "limits",
    [
        {"cloud_cap_usd": 0},
        {"cloud_cap_usd": -1},
        {"cloud_cap_usd": float("nan")},
        {"cloud_cap_usd": float("inf")},
        {"cloud_cap_usd": 10**400},
        {"requests_per_min": 0},
        {"requests_per_min": 1.5},
        {"requests_per_min": True},
    ],
)
def test_limites_no_validos(store, limits):
    store.create("claude", [])
    before = store.path.read_bytes()
    with pytest.raises(ClientError):
        store.set_limits("claude", **limits)
    assert store.path.read_bytes() == before


def test_rotar_revocar_y_restaurar(store):
    _, old = store.create("claude", ["chat"])
    new = store.rotate("claude")[1]
    assert store.find(old) is None and store.find(new).name == "claude"

    store.revoke("claude")
    assert store.find(new) is None and not store.is_active("claude")
    assert store.get("claude").revoked
    for action in (store.revoke, store.rotate):
        with pytest.raises(ClientError, match="revocado"):
            action("claude")

    client, fresh = store.restore("claude")
    assert client.active and client.scopes == {"base", "chat"}
    assert store.find(fresh).name == "claude"
    assert store.find(new) is None and store.find(old) is None
    with pytest.raises(ClientError, match="no está revocado"):
        store.restore("claude")


def test_un_nombre_revocado_no_se_puede_volver_a_crear(store):
    _, token = store.create("claude", [])
    store.revoke("claude")
    with pytest.raises(ClientError, match="restaurar"):
        store.create("claude", [])
    assert store.find(token) is None


def test_revocar_y_restaurar_el_heredado(store):
    store.revoke("remoto")
    assert not store.legacy_active() and not store.is_active("remoto")
    assert _raw(store)["heredado_activo"] is False
    with pytest.raises(ClientError):
        store.revoke("remoto")
    assert store.restore("remoto") == (None, None)
    assert store.legacy_active()
    for action in (store.rotate, store.get):
        with pytest.raises(ClientError, match="heredado"):
            action("remoto")
