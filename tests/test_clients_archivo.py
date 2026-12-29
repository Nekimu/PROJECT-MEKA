"""`data/clients.json`: recarga en caliente, archivo corrupto y escritura segura.

Todo en directorios temporales: nunca se toca `data/`.
"""

import json
import os
import subprocess
import sys
import threading
from pathlib import Path

import pytest

from core import clients_formato
from core.clients import ClientError, ClientStore

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def store(tmp_path):
    return ClientStore(tmp_path)


def _write(store, data):
    store.path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")


def _record(**changes):
    record = {
        "nombre": "gemini",
        "hash": "sha256:" + "a" * 64,
        "scopes": ["base", "chat"],
        "creado": 1790000000,
        "revocado": None,
    }
    record.update(changes)
    return record


def _doc(*records, **changes):
    doc = {"version": 1, "heredado_activo": True, "clientes": list(records)}
    doc.update(changes)
    return doc


def test_recarga_en_caliente_entre_instancias(tmp_path):
    server, admin = ClientStore(tmp_path), ClientStore(tmp_path)
    assert server.legacy_active()
    _, token = admin.create("claude", [])
    assert server.find(token).name == "claude"
    new = admin.rotate("claude")[1]  # Mismo tamaño de archivo
    assert server.find(token) is None and server.find(new)
    admin.revoke("claude")
    assert server.find(new) is None
    admin.path.unlink()
    assert server.legacy_active() and not server.is_active("claude")


def test_no_relee_si_el_archivo_no_cambia(store, monkeypatch):
    _, token = store.create("claude", [])
    assert store.find(token)
    monkeypatch.setattr(Path, "read_bytes", lambda self: pytest.fail("releyó"))
    assert store.find(token) and store.legacy_active() and store.is_active("claude")


@pytest.mark.parametrize(
    "content",
    [
        "",
        "{roto",
        "[]",
        "[" * 100_000,
        _doc(version=2),
        _doc(version=True),
        _doc(heredado_activo="si"),
        {"version": 1, "clientes": []},
        _doc("texto"),
        _doc(_record(nombre="remoto")),
        _doc(_record(), _record()),
        _doc(_record(hash="abc")),
        _doc(_record(scopes=["todo"])),
        _doc(_record(scopes="chat")),
        _doc(_record(scopes=[["chat"]])),
        _doc(_record(creado="hoy")),
        _doc(_record(revocado=False)),
        _doc(_record(tope_nube_usd=-1)),
        _doc(_record(peticiones_por_min="60")),
        '{"version": 1, "heredado_activo": true, "clientes": [], "x": NaN}',
    ],
)
def test_corrupto_cierra_todo_y_no_se_sobrescribe(store, content):
    _write(store, content)
    before = store.path.read_bytes()
    assert not store.legacy_active() and not store.is_active("gemini")
    assert store.find("meka_x") is None
    for action in (
        lambda: store.create("claude", []),
        lambda: store.revoke("remoto"),
        lambda: store.restore("remoto"),
        store.list,
    ):
        with pytest.raises(ClientError, match="corrupto"):
            action()
    assert store.path.read_bytes() == before


def test_ilegible_cierra_todo(store):
    store.path.mkdir()  # Existe pero no se puede leer como archivo
    assert not store.legacy_active()
    with pytest.raises(ClientError):
        store.create("claude", [])


def test_el_aviso_de_corrupto_no_se_repite_y_se_recupera(store, caplog):
    _write(store, "{roto")
    for _ in range(5):
        store.legacy_active()
        store.find("meka_x")
    assert len([r for r in caplog.records if "clients.json" in r.getMessage()]) == 1
    _write(store, _doc())
    assert store.legacy_active()
    _write(store, "{roto otra vez")
    assert not store.legacy_active()
    assert len([r for r in caplog.records if "clients.json" in r.getMessage()]) == 2


def test_reintenta_si_windows_bloquea_el_reemplazo(store, monkeypatch):
    real, fails = os.replace, [1, 2]

    def flaky(src, dst):
        if fails:
            fails.pop()
            raise PermissionError("ocupado")
        real(src, dst)

    monkeypatch.setattr(clients_formato.os, "replace", flaky)
    store.create("claude", [])
    assert store.is_active("claude")


def test_si_la_escritura_falla_no_pierde_lo_anterior(store, monkeypatch):
    store.create("claude", [])
    before = store.path.read_bytes()

    def locked(src, dst):
        raise PermissionError("ocupado")

    monkeypatch.setattr(clients_formato.os, "replace", locked)
    monkeypatch.setattr(clients_formato, "RETRY_SECONDS", 0)
    with pytest.raises(ClientError, match="guardar"):
        store.create("gemini", [])
    assert store.path.read_bytes() == before
    assert not list(store.path.parent.glob("*.tmp"))


def test_escrituras_simultaneas_no_pierden_clientes(tmp_path):
    names = [f"cliente{i}" for i in range(12)]
    threads = [threading.Thread(target=ClientStore(tmp_path).create, args=(n, [])) for n in names]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(30)
    assert {c.name for c in ClientStore(tmp_path).list()} == set(names)


@pytest.mark.slow
def test_dos_procesos_a_la_vez_no_pierden_cambios(tmp_path):
    code = (
        "import sys\n"
        "from core.clients import ClientStore\n"
        "store = ClientStore(sys.argv[1])\n"
        "[store.create(f'{sys.argv[2]}{i}', []) for i in range(8)]\n"
    )
    procs = [
        subprocess.Popen([sys.executable, "-c", code, str(tmp_path), prefix], cwd=ROOT)
        for prefix in ("uno", "dos")
    ]
    assert [p.wait(timeout=40) for p in procs] == [0, 0]
    assert len(ClientStore(tmp_path).list()) == 16
