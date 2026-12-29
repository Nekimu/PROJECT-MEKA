"""T-130: ninguna carpeta `writable` puede alcanzar el código, los datos o el Python de MEKA.

`icacls` se sustituye siempre por un espía: estas pruebas no etiquetan nada en disco.
"""

import asyncio
import logging
import sys
from types import SimpleNamespace

import pytest

from core import config_check, tokens
from core.hands import Hands, HandsError, policy, sandbox

WIN = sys.platform == "win32"


@pytest.fixture
def icacls(monkeypatch):
    """Las llamadas a icacls que se habrían hecho."""
    calls = []

    def run(args, **_):
        calls.append(args)
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(sandbox, "subprocess", SimpleNamespace(run=run))
    return calls


@pytest.fixture
def meka(tmp_path, monkeypatch):
    """Un MEKA de mentira: casa/proyecto (código, data/) y datos, tokens y Python fuera."""
    home = tmp_path / "casa"
    project = home / "proyecto"
    for folder in (project / "core", project / "data" / "sub"):
        folder.mkdir(parents=True)
    (project / "core" / "leeme.txt").write_text("código", encoding="utf-8")
    for name in ("bd/dentro", "puntos/sub", "claves/tokens", "entorno/venv/Lib", "py/base"):
        (tmp_path / name).mkdir(parents=True)
    (tmp_path / "ordenar").mkdir()
    monkeypatch.setattr(policy, "BASE_DIR", project)
    monkeypatch.setattr(tokens, "TOKEN_DIR", tmp_path / "claves" / "tokens")
    monkeypatch.setattr(sys, "prefix", str(tmp_path / "entorno" / "venv"))
    monkeypatch.setattr(sys, "base_prefix", str(tmp_path / "py" / "base"))
    return tmp_path


def config(tmp_path, path, **entry):
    return {
        "hands": {"folders": {"o": {"path": str(path), "writable": True, **entry}}},
        "paths": {
            "memory_db": str(tmp_path / "bd" / "meka.db"),
            "hands_dir": str(tmp_path / "puntos"),
        },
    }


def make(cfg):
    hands = Hands(cfg)
    hands.confirmations = hands.restore_points = object()  # Llegaría a pedir permiso
    hands.sandbox.available = True
    return hands


PELIGROSAS = [
    "casa/proyecto",  # La raíz del proyecto
    "casa",  # La contiene
    "casa/proyecto/core",  # Código, dentro de la raíz
    "casa/proyecto/data",
    "casa/proyecto/data/sub",
    "claves",  # Contiene la carpeta de tokens
    "claves/tokens",
    "bd",  # Contiene la base de datos configurada
    "puntos",  # Es hands_dir
    "puntos/sub",
    "entorno",  # Contiene el venv
    "entorno/venv/Lib",
    "py",  # Contiene el intérprete base
    ".",  # Lo contiene todo
]


def comprobar_bloqueada(hands, icacls):
    folder = hands.folders["o"]
    assert folder.writable is False and folder.blocked
    assert folder.public()["writable"] is False
    with pytest.raises(HandsError, match="MEKA") as error:
        asyncio.run(hands.write("o", "nuevo.txt", "x"))
    assert error.value.status == 403
    assert not (folder.root / "nuevo.txt").exists()
    with pytest.raises(HandsError, match="MEKA"):
        hands.sandbox.prepare(folder)
    assert icacls == []


@pytest.mark.parametrize("relative", PELIGROSAS)
def test_carpeta_peligrosa_queda_en_solo_lectura(meka, icacls, relative):
    comprobar_bloqueada(make(config(meka, meka / relative)), icacls)


def test_la_lectura_se_conserva_con_sus_protecciones(meka, icacls):
    hands = make(config(meka, meka / "casa"))
    result = asyncio.run(hands.read("o", "proyecto/core/leeme.txt"))
    assert "código" in result["text"]
    with pytest.raises(HandsError, match="protegido"):
        asyncio.run(hands.list("o", "proyecto/data"))


@pytest.mark.skipif(not WIN, reason="Mayúsculas y junctions de Windows")
def test_otra_forma_de_nombrar_el_proyecto(meka, icacls):
    import _winapi

    comprobar_bloqueada(make(config(meka, str(meka / "casa" / "proyecto").upper())), icacls)
    _winapi.CreateJunction(str(meka / "casa" / "proyecto"), str(meka / "atajo"))
    comprobar_bloqueada(make(config(meka, meka / "atajo")), icacls)


def test_carpeta_cambiada_por_un_enlace_antes_de_icacls(meka, icacls):
    """Segura al cargar y apuntando al proyecto después: se vuelve a mirar antes de icacls."""
    hands = make(config(meka, meka / "ordenar"))
    folder = hands.folders["o"]
    assert folder.writable
    (meka / "ordenar").rmdir()
    if WIN:
        import _winapi

        _winapi.CreateJunction(str(meka / "casa"), str(meka / "ordenar"))
    else:
        (meka / "ordenar").symlink_to(meka / "casa", target_is_directory=True)
    with pytest.raises(HandsError, match="MEKA"):
        sandbox.LowIntegritySandbox().prepare(folder)
    assert icacls == []


def test_folder_construido_a_mano_tampoco_se_etiqueta(meka, icacls):
    with pytest.raises(HandsError, match="MEKA"):
        sandbox.LowIntegritySandbox().prepare(policy.Folder("o", meka / "casa", writable=True))
    assert icacls == []


def test_una_carpeta_normal_sigue_siendo_escribible(meka, icacls):
    hands = make(config(meka, meka / "ordenar"))
    folder = hands.folders["o"]
    assert folder.writable and not folder.blocked
    sandbox.LowIntegritySandbox().prepare(folder)
    assert len(icacls) == 1 and icacls[0][1] == str((meka / "ordenar").resolve())


def test_solo_lectura_no_se_marca_como_bloqueada(meka, icacls):
    folder = make(config(meka, meka / "casa", writable=False)).folders["o"]
    assert not folder.writable and not folder.blocked


def test_no_se_deshace_en_una_carpeta_bloqueada(meka, icacls):
    hands = make(config(meka, meka / "casa"))
    with pytest.raises(HandsError, match="MEKA") as error:
        asyncio.run(hands.undo("o"))
    assert error.value.status == 403


def test_aviso_una_vez_al_arrancar_y_sin_rutas(meka, icacls, caplog):
    with caplog.at_level(logging.INFO, logger="Hands"):
        hands = make(config(meka, meka / "casa"))
        for _ in range(2):
            with pytest.raises(HandsError):
                asyncio.run(hands.write("o", "nuevo.txt", "x"))
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1 and "writable" in warnings[0].getMessage()
    assert all(str(meka) not in getattr(r, "file_msg", r.getMessage()) for r in caplog.records)


def test_run_config_avisa_sin_error(meka, tmp_path, capsys):
    path = tmp_path / "prueba.yml"
    path.write_text(
        f"hands:\n  folders:\n    o: {{path: '{(meka / 'casa').as_posix()}', writable: true}}\n",
        encoding="utf-8",
    )
    assert config_check.run_command(path) == 0
    out = capsys.readouterr().out
    assert "AVISO" in out and "hands.folders.o.writable" in out
    assert str(meka) not in out and meka.as_posix() not in out
    assert config_check.check_config(path).errors == []


def test_una_carpeta_que_no_existe_no_deja_su_ruta_en_el_archivo(tmp_path, caplog):
    missing = tmp_path / "no_esta"
    Hands({"hands": {"folders": {"docs": str(missing)}, "sandbox": "off"}})
    [record] = [r for r in caplog.records if "no existe" in r.getMessage()]
    assert "docs" in record.file_msg and str(missing) not in record.file_msg
