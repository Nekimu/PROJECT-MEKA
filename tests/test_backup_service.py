"""Copia de seguridad: cuándo se hace, Drive que falla, rotación, configuración y CLI (T-114)."""

import asyncio
import logging
import os
import threading
import time

import pytest

from core.backup import Backups, BackupService, keystore, store
from core.config_check import check_config
from scripts import copia
from tests.backup_helpers import (
    CHEAP,
    DAY,
    PASSPHRASE,
    Clock,
    add_row,
    backups,
    make_project,
    with_key,
)
from tests.test_server import make_client, make_engine


@pytest.fixture
def project(tmp_path):
    return make_project(tmp_path / "meka")


@pytest.fixture
def cloud(tmp_path):
    path = tmp_path / "drive"
    path.mkdir()
    return path


def names(folder):
    return sorted(p.name for p in folder.iterdir()) if folder.exists() else []


def copies(folder):
    return [n for n in names(folder) if n.startswith("meka-")]


def touch_db(project, clock):
    add_row(project / "data" / "meka.db", f"nueva {clock.now}")


def test_solo_si_pasaron_24h_y_cambio_la_base(project):
    clock = Clock()
    b = backups(project, clock=clock)
    assert b.create().local
    touch_db(project, clock)
    clock.now += 3600
    assert b.create().local is None  # Aún no toca
    clock.now += DAY
    assert b.create().local
    clock.now += 2 * DAY
    assert b.create().local is None  # La base no cambió
    assert len(copies(b.local_dir)) == 2


@pytest.mark.parametrize("state", ["ausente", "archivo"])
def test_drive_ausente_no_impide_la_local_y_se_reintenta(project, tmp_path, state):
    cloud = tmp_path / "drive"
    if state == "archivo":
        cloud.write_text("no soy una carpeta")
    b = with_key(backups(project, cloud))
    result = b.create()
    assert result.local and result.cloud is None
    assert not cloud.is_dir()  # No inventa la carpeta de Drive
    if state == "archivo":
        cloud.unlink()
    cloud.mkdir()
    result = b.create()
    assert result.cloud and result.local is None


def test_drive_falla_a_mitad(project, cloud, monkeypatch):
    clock = Clock()
    b = with_key(backups(project, cloud, clock=clock, keep_daily=1, keep_weekly=0))
    first = b.create().cloud
    touch_db(project, clock)
    clock.now += 2 * DAY
    real = os.replace

    def broken(src, dst):
        if "Copias MEKA" in str(dst):
            raise OSError("Drive se desconectó")
        real(src, dst)

    monkeypatch.setattr(os, "replace", broken)
    result = b.create()
    assert result.local and result.cloud is None
    assert names(cloud / "Copias MEKA") == [first.name]  # Ni temporales ni rotación


def test_rotacion_no_toca_archivos_ajenos(project, cloud):
    clock = Clock()
    b = with_key(backups(project, cloud, clock=clock))
    folder = cloud / "Copias MEKA"
    folder.mkdir()
    foreign = ["foto.jpg", "meka-20200101-000000.zip", "meka-20200101-000000.mekabk.bak"]
    for name in foreign:
        (folder / name).write_text("ajeno")
    (folder / "meka-20200101-000001.mekabk").mkdir()  # Carpeta con nombre de copia
    (cloud / "meka-20200101-000000.mekabk").write_text("fuera de la subcarpeta")
    for _ in range(60):
        touch_db(project, clock)
        b.create()
        clock.now += DAY
    assert set(foreign) <= set(names(folder))
    assert (folder / "meka-20200101-000001.mekabk").is_dir()
    assert (cloud / "meka-20200101-000000.mekabk").exists()
    for where, suffix in ((folder, ".mekabk"), (b.local_dir, ".zip")):
        own = [p for p in where.iterdir() if p.is_file() and store.stamp(p.name, suffix)]
        assert len(own) == 11  # 7 diarias + 4 semanales


def test_rotacion_elige_diarias_y_semanales():
    start = 1_800_000_000
    files = [store.filename(start + i * DAY, ".zip") for i in range(100)]
    kept = sorted(store.keep(files, ".zip", 7, 4))
    assert kept[-7:] == files[-7:] and len(kept) == 11
    assert store.keep(files[:1], ".zip", 0, 0) == set(files[:1])  # Nunca la última


def test_copia_fallida_no_rota(project, monkeypatch):
    clock = Clock()
    b = backups(project, clock=clock, keep_daily=1, keep_weekly=0)
    first = b.create().local
    touch_db(project, clock)
    clock.now += 2 * DAY
    (project / "data" / "meka.db").write_bytes(b"ya no es una base" * 100)
    (project / "data" / "meka.db-wal").unlink(missing_ok=True)
    with pytest.raises(Exception):  # noqa: B017
        b.create()
    assert copies(b.local_dir) == [first.name]


def test_avisa_tras_7_dias_sin_copia(project, caplog):
    clock = Clock()
    b = backups(project, clock=clock)
    service = BackupService(b)
    asyncio.run(service.run_once())
    (project / "data" / "meka.db").write_bytes(b"rota" * 100)
    (project / "data" / "meka.db-wal").unlink(missing_ok=True)
    with caplog.at_level(logging.WARNING, logger="meka"):
        clock.now += 2 * DAY
        asyncio.run(service.run_once())
        assert not any("7 días" in r.getMessage() for r in caplog.records)
        clock.now += 6 * DAY
        asyncio.run(service.run_once())
        asyncio.run(service.run_once())
    assert sum("7 días" in r.getMessage() for r in caplog.records) == 1


def test_el_arranque_no_espera_a_la_copia_y_se_cancela(project, monkeypatch):
    release, started = threading.Event(), threading.Event()

    def slow(self, force=False):
        started.set()
        release.wait(5)

    monkeypatch.setattr(Backups, "create", slow)

    async def go():
        service = BackupService(backups(project))
        await service.start()
        assert await asyncio.to_thread(started.wait, 5)
        await service.stop()
        assert service.task is None
        release.set()

    asyncio.run(go())


@pytest.mark.parametrize("config", [{}, {"backup": {"enabled": False}}])
def test_sin_seccion_o_apagada_no_hace_nada(project, config):
    async def go():
        service = BackupService(Backups(config, root=project))
        await service.start()
        assert service.task is None
        await service.stop()

    asyncio.run(go())


def test_el_log_no_lleva_rutas(project, tmp_path, caplog):
    b = with_key(backups(project, tmp_path / "no-existe-ruta-personal"))
    with caplog.at_level(logging.DEBUG, logger="meka"):
        asyncio.run(BackupService(b).run_once())
    assert caplog.records
    assert not any(
        str(tmp_path) in r.getMessage() or "personal" in r.getMessage() for r in caplog.records
    )


def test_configuracion(tmp_path):
    path = tmp_path / "config.yml"
    path.write_text("backup: {enabled: true, every_hours: 24, cloud_dir: x}\n", encoding="utf-8")
    assert check_config(path).errors == []
    path.write_text("backup: {keep_daily: 0}\n", encoding="utf-8")
    assert check_config(path).fatal
    path.write_text("backup: {cloud_dri: x}\n", encoding="utf-8")
    assert check_config(path).fatal


def cli(b, *args, answers=(), capsys=None):
    replies = iter(answers)
    return copia.main(list(args), store=b, ask=lambda prompt: next(replies))


def test_cli_clave(project, capsys):
    b = backups(project)
    assert cli(b, "clave", answers=["corta", "corta"]) == 1
    assert cli(b, "clave", answers=[PASSPHRASE, PASSPHRASE + "x"]) == 1
    assert not b.key_path.exists()
    assert cli(b, "clave", answers=[PASSPHRASE, PASSPHRASE]) == 0
    assert keystore.load(b.key_path).params == CHEAP
    out = capsys.readouterr().out
    assert "no se pueden abrir" in out and "anterior" in out and PASSPHRASE not in out


def test_cli_crear_lista_verificar_restaurar(project, cloud, tmp_path, capsys):
    b = with_key(backups(project, cloud))
    assert cli(b, "crear") == 0
    assert cli(b, "lista") == 0
    assert cli(b, "verificar") == 0
    name = copies(cloud / "Copias MEKA")[0]
    assert cli(b, "verificar", name) == 0
    assert cli(b, "restaurar", name, "--a", str(tmp_path / "r")) == 0
    out = capsys.readouterr().out
    assert name in out and "Core parado" in out
    assert (tmp_path / "r" / "data" / "meka.db").is_file()
    assert cli(b, "restaurar", name, "--a", str(tmp_path / "r")) == 1
    assert cli(b, "verificar", "no-existe.zip") == 1


def test_drive_que_no_se_deja_listar_no_impide_la_local(project, cloud, monkeypatch):
    clock = Clock()
    b = with_key(backups(project, cloud, clock=clock))
    real = store.own_files

    def broken(folder, suffix):
        if suffix == store.CLOUD:
            raise OSError("Drive no responde")
        return real(folder, suffix)

    monkeypatch.setattr(store, "own_files", broken)
    first = b.create()  # Solo falla la rotación: la copia escrita cuenta
    assert first.local and first.cloud and not first.cloud_failed
    touch_db(project, clock)
    clock.now += 2 * DAY
    result = b.create()
    assert result.local and result.cloud is None and result.cloud_failed


def test_frase_nueva_se_reintenta_si_la_nube_falla(project, cloud, monkeypatch):
    clock = Clock()
    b = with_key(backups(project, cloud, clock=clock))
    assert b.create().cloud
    with_key(b, "otra frase bien distinta")
    real = store.write

    def broken(folder, ts, suffix, data):
        if suffix == store.CLOUD:
            raise OSError("Drive lleno")
        return real(folder, ts, suffix, data)

    clock.now += 3600
    with monkeypatch.context() as m:
        m.setattr(store, "write", broken)
        assert b.create().cloud_failed
    clock.now += 3600
    assert b.create().cloud


def test_el_core_arranca_la_tarea_y_la_apaga(project, tmp_path, monkeypatch):
    b = backups(project)
    monkeypatch.setattr("server.app.Backups", lambda config: b)  # Nunca sobre el data/ real
    with make_client(make_engine(tmp_path)):
        deadline = time.monotonic() + 10
        while not copies(b.local_dir) and time.monotonic() < deadline:
            time.sleep(0.05)
    assert len(copies(b.local_dir)) == 1


def test_cli_verificar_con_frase(project, cloud, capsys):
    b = with_key(backups(project, cloud))
    assert cli(b, "crear") == 0
    name = copies(cloud / "Copias MEKA")[0]
    capsys.readouterr()
    assert cli(b, "verificar", "--con-frase", answers=[PASSPHRASE]) == 0  # La última de la nube
    out = capsys.readouterr().out
    assert name in out and "la frase abre la copia" in out and PASSPHRASE not in out
    assert cli(b, "verificar", name, "--con-frase", answers=["otra frase distinta"]) == 1
    local = copies(b.local_dir)[0]
    assert cli(b, "verificar", local, "--con-frase") == 1  # No pide nada
    assert "no está cifrado" in capsys.readouterr().err
    assert keystore.load(b.key_path)  # La clave guardada sigue ahí


def test_cli_verificar_con_frase_sin_copias_en_la_nube(project, capsys):
    b = backups(project)
    assert cli(b, "crear") == 0
    assert cli(b, "verificar", "--con-frase") == 1
    assert "nube" in capsys.readouterr().err


def test_cli_clave_rechaza_espacios_y_recuerda_los_pasos(project, capsys):
    b = backups(project)
    for bad in (f" {PASSPHRASE}", f"{PASSPHRASE} "):
        assert cli(b, "clave", answers=[bad, bad]) == 1
        assert "espacios" in capsys.readouterr().err
    assert not b.key_path.exists()
    assert cli(b, "clave", answers=[PASSPHRASE, PASSPHRASE]) == 0
    out = capsys.readouterr().out
    assert "copia.py crear" in out and "verificar --con-frase" in out
