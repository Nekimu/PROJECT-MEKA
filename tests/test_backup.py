"""Copia de seguridad: contenido, cifrado, restauración (T-114). Todo en carpetas temporales."""

import io
import json
import shutil
import sqlite3
import struct
import threading
import zipfile

import pytest

from core.backup import BackupError, crypto, keystore, package
from tests.backup_helpers import (
    CHEAP,
    PASSPHRASE,
    SECRET_TEXT,
    backups,
    make_project,
    with_key,
)


def rows(db) -> list[str]:
    con = sqlite3.connect(db)
    found = [r[0] for r in con.execute("SELECT text FROM notes")]
    con.close()
    return found


def ask(value=PASSPHRASE):
    return lambda: value


def never_ask():
    raise AssertionError("no debía pedir la frase")


@pytest.fixture
def project(tmp_path):
    return make_project(tmp_path / "meka")


@pytest.fixture
def cloud(tmp_path):
    path = tmp_path / "drive"
    path.mkdir()
    return path


def test_contenido_sin_secretos(project, tmp_path):
    result = backups(project).create()
    with zipfile.ZipFile(result.local) as z:
        names = set(z.namelist())
        everything = b"".join(z.read(n) for n in names)
        manifest = json.loads(z.read("manifest.json"))
    assert names == {
        "manifest.json",
        "data/meka.db",
        "config_local.yml",
        "coordinacion/tareas.json",
        "coordinacion/archivo/a.md",
    }
    assert b"SECRET" not in everything  # Todos los secretos de prueba llevan esa marca
    assert b"9000" in everything and b"max_tokens: 100" in everything
    assert manifest["format"] == 1 and manifest["contract"] and manifest["created"]
    assert set(manifest["files"]) == names - {"manifest.json"}


def test_config_local_ilegible_no_se_copia(project):
    (project / "config_local.yml").write_text("a: [sin cerrar TOKEN-X", encoding="utf-8")
    result = backups(project).create()
    with zipfile.ZipFile(result.local) as z:
        assert "config_local.yml" not in z.namelist()


def test_copia_con_escrituras_concurrentes_en_wal(project, tmp_path):
    db = project / "data" / "meka.db"
    writer = sqlite3.connect(db, timeout=30, check_same_thread=False)
    stop = threading.Event()

    def write():
        while not stop.is_set():
            with writer:  # Siempre de dos en dos: la copia no puede ver media transacción
                writer.execute("INSERT INTO notes VALUES ('par')")
                writer.execute("INSERT INTO notes VALUES ('par')")

    thread = threading.Thread(target=write)
    thread.start()
    try:
        store = backups(project)
        result = store.create()
    finally:
        stop.set()
        thread.join()
        writer.close()
    out = tmp_path / "out"
    store.restore(result.local, out, never_ask)
    found = rows(out / "data" / "meka.db")
    assert SECRET_TEXT in found and found.count("par") % 2 == 0


def test_nada_en_claro_en_la_nube(project, cloud):
    result = with_key(backups(project, cloud)).create()
    assert result.cloud.parent == cloud / "Copias MEKA"
    files = [p for p in cloud.rglob("*") if p.is_file()]
    assert files == [result.cloud]
    blob = result.cloud.read_bytes()
    for text in (SECRET_TEXT.encode(), b"meka.db", b"coordinacion", b"PK\x03\x04", b"SQLite"):
        assert text not in blob


def test_sin_clave_solo_local_y_avisa_una_vez(project, cloud, caplog):
    store = backups(project, cloud)
    with caplog.at_level("WARNING", logger="meka"):
        first = store.create(force=True)
        store.create(force=True)
    assert first.local and first.cloud is None and not list(cloud.iterdir())
    assert sum("frase" in r.getMessage() for r in caplog.records) == 1


def test_ida_y_vuelta_en_otro_equipo(project, cloud, tmp_path):
    copy = with_key(backups(project, cloud)).create().cloud
    other = backups(tmp_path / "otro")  # Sin backup_key: solo la frase
    moved = tmp_path / "bajada.mekabk"
    shutil.copy(copy, moved)
    assert other.verify(moved, ask())["files"]
    out = tmp_path / "restaurado"
    other.restore(moved, out, ask())
    assert rows(out / "data" / "meka.db") == [SECRET_TEXT]
    assert (out / "coordinacion" / "archivo" / "a.md").read_text() == "nota"
    assert not (tmp_path / "otro" / "data" / "meka.db").exists()


def test_frase_incorrecta(project, cloud, tmp_path):
    copy = with_key(backups(project, cloud)).create().cloud
    with pytest.raises(BackupError):
        backups(tmp_path / "otro").restore(copy, tmp_path / "r", ask("otra frase distinta"))
    assert not (tmp_path / "r").exists()


def test_clave_nueva_abre_las_viejas_con_la_frase_anterior(project, cloud):
    store = with_key(backups(project, cloud))
    old = store.create().cloud
    with_key(store, "frase nueva y distinta")
    assert store.verify(old, ask())["files"]


@pytest.mark.parametrize("damage", ["truncado", "cuerpo", "cabecera", "minusculo"])
def test_archivo_danado(project, cloud, damage):
    store = with_key(backups(project, cloud))
    copy = store.create().cloud
    blob = bytearray(copy.read_bytes())
    if damage == "truncado":
        blob = blob[: len(blob) // 2]
    elif damage == "cuerpo":
        blob[-40] ^= 1
    elif damage == "cabecera":
        blob[crypto.HEADER.size - 1] ^= 1
    else:
        blob = blob[:5]
    copy.write_bytes(bytes(blob))
    with pytest.raises(BackupError):
        store.verify(copy, ask())


@pytest.mark.parametrize(
    "log2n, r, p",
    [(62, 8, 1), (30, 8, 1), (17, 100000, 1), (17, 8, 100000), (20, 16, 4), (0, 8, 1)],
)
def test_parametros_absurdos_no_llegan_a_derivar(monkeypatch, log2n, r, p):
    def boom(*args, **kwargs):
        raise AssertionError("no debía derivar")

    monkeypatch.setattr(crypto, "Scrypt", boom)
    header = crypto.HEADER.pack(crypto.MAGIC, 1, log2n, r, p, b"s" * 16, b"n" * 12)
    with pytest.raises(BackupError):
        crypto.open_sealed(header + b"x" * 64, lambda salt, params: b"k" * 32)
    with pytest.raises(BackupError):
        crypto.derive("frase", b"s" * 16, crypto.KdfParams(log2n, r, p))


def test_parametros_por_defecto():
    assert crypto.KdfParams(17, 8, 1) == crypto.DEFAULT_PARAMS
    assert struct.calcsize(crypto.HEADER.format) == crypto.HEADER.size


def test_la_clave_no_se_guarda_en_claro(project):
    store = with_key(backups(project))
    key = keystore.load(store.key_path)
    blob = store.key_path.read_bytes()
    assert key.params == CHEAP and len(key.key) == 32
    assert PASSPHRASE.encode() not in blob
    if keystore.DPAPI:
        assert key.key not in blob and key.key.hex().encode() not in blob


def test_clave_ilegible(project):
    store = backups(project)
    store.key_path.write_bytes(b"basura")
    assert keystore.load(store.key_path) is None


def test_restaurar_no_pisa_nada(project, tmp_path):
    store = backups(project)
    copy = store.create().local
    busy = tmp_path / "ocupada"
    busy.mkdir()
    (busy / "x").write_text("mío")
    for target in (busy, project, project / "data", busy / "x"):
        with pytest.raises(BackupError):
            store.restore(copy, target, never_ask)
    assert rows(project / "data" / "meka.db") == [SECRET_TEXT]
    assert [p.name for p in busy.iterdir()] == ["x"]


def test_restaurar_no_escribe_en_claro_en_la_nube(project, cloud):
    store = with_key(backups(project, cloud))
    copy = store.create().cloud
    with pytest.raises(BackupError):
        store.restore(copy, cloud / "aqui", ask())
    assert not (cloud / "aqui").exists()


def forge(files: dict[str, bytes], *, symlink: str | None = None, listed=None) -> bytes:
    buffer = io.BytesIO()
    manifest = package.manifest_for(files if listed is None else listed)
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest))
        for name, data in files.items():
            info = zipfile.ZipInfo(name)
            info.filename = name  # Sin que ZipInfo la «arregle»
            if name == symlink:
                info.external_attr = 0o120777 << 16
            z.writestr(info, data)
    return buffer.getvalue()


@pytest.mark.parametrize(
    "name",
    [
        "../fuera",
        "a/../../fuera",
        "/abs",
        "C:/abs",
        "a\\..\\b",
        "a/./b",
        "a/CON",
        "a:flujo",
        "a/b.",
    ],
)
def test_rutas_maliciosas(project, tmp_path, name):
    copy = tmp_path / "mala.zip"
    copy.write_bytes(forge({name: b"x"}))
    with pytest.raises(BackupError):
        backups(project).restore(copy, tmp_path / "destino" / "r", never_ask)
    assert not (tmp_path / "destino").exists() and not (tmp_path / "fuera").exists()


@pytest.mark.parametrize(
    "blob",
    [
        forge({"enlace": b"/etc"}, symlink="enlace"),
        forge({"a": b"x", "b": b"y"}, listed={"a": b"x"}),
        forge({"a": b"xxxx"}, listed={"a": b"x"}),  # Declara menos de lo que hay
        forge({"a": b"x", "A": b"y"}),
        forge({"a": b"x"}, listed={"a": b"y"}),  # Hash distinto
        b"esto no es un zip",
    ],
    ids=["enlace", "extra", "tamano", "duplicado", "hash", "basura"],
)
def test_paquetes_invalidos(project, tmp_path, blob):
    copy = tmp_path / "mala.zip"
    copy.write_bytes(blob)
    with pytest.raises(BackupError):
        backups(project).restore(copy, tmp_path / "r", never_ask)
    assert not (tmp_path / "r").exists()


def test_bomba_de_compresion(project, tmp_path, monkeypatch):
    monkeypatch.setattr(package, "MAX_TOTAL", 1000)
    copy = tmp_path / "bomba.zip"
    copy.write_bytes(forge({"a": bytes(100_000)}))
    with pytest.raises(BackupError):
        backups(project).verify(copy, never_ask)


def test_base_corrupta_no_pasa(project, tmp_path):
    copy = tmp_path / "rota.zip"
    copy.write_bytes(forge({"data/meka.db": b"SQLite format 3\x00" + b"z" * 4096}))
    with pytest.raises(BackupError):
        backups(project).verify(copy, never_ask)
