"""Auditoría: los datos del propio MEKA nunca se tocan con las manos, y más ejecutables."""

import asyncio
import ctypes
import os
import sys

import pytest

from core.hands import HandsError, policy
from core.hands.names import is_executable
from tests.test_hands_changes import answer
from tests.test_hands_endurecido import make

WIN = sys.platform == "win32"
SECRETO = "SECRETO-DE-MEKA"


@pytest.fixture
def proyecto(tmp_path, monkeypatch):
    """Un MEKA de mentira dentro de una carpeta autorizada y con escritura."""
    hands, root = make(tmp_path)
    proj = root / "meka"
    (proj / "data" / "sub").mkdir(parents=True)
    (proj / "data" / "registro.txt").write_text(SECRETO, encoding="utf-8")
    (proj / "data" / "sub" / "otro.txt").write_text(SECRETO, encoding="utf-8")
    (proj / ".env").write_text(SECRETO, encoding="utf-8")
    (proj / ".git").mkdir()
    (proj / ".git" / "config").write_text(SECRETO, encoding="utf-8")
    (proj / "libre.txt").write_text("hola", encoding="utf-8")
    monkeypatch.setattr(policy, "BASE_DIR", proj)
    return hands, root, proj


def rechazado(coro, status=403):
    with pytest.raises(HandsError, match="protegido") as error:
        asyncio.run(coro)
    assert error.value.status == status


def junction(destino, enlace):
    try:
        if WIN:
            import _winapi

            _winapi.CreateJunction(str(destino), str(enlace))
        else:
            enlace.symlink_to(destino, target_is_directory=True)
    except OSError:
        pytest.skip("Este sistema no permite crear enlaces sin privilegios")


@pytest.mark.parametrize("path", ["meka/data/registro.txt", "meka/data/sub/otro.txt"])
def test_leer_borrar_y_mover_data_se_rechaza(proyecto, path):
    hands, _, _ = proyecto
    rechazado(hands.read("o", path))
    rechazado(hands.delete("o", path))
    rechazado(hands.move("o", path, "robado.txt"))


def test_data_con_otras_mayusculas_tampoco_se_toca(proyecto):
    """En Windows es el mismo archivo (protegido); donde importan las mayúsculas, no existe."""
    hands, _, proj = proyecto
    path = "MEKA/DATA/Registro.TXT"
    mismo = (proj.parent / path).exists()
    for operacion in (hands.read, hands.delete):
        with pytest.raises(HandsError, match="protegido" if mismo else "No existe"):
            asyncio.run(operacion("o", path))
    with pytest.raises(HandsError, match="protegido" if mismo else "que existen"):
        asyncio.run(hands.move("o", path, "robado.txt"))
    assert (proj / "data" / "registro.txt").read_text(encoding="utf-8") == SECRETO


def test_crear_dentro_de_data_se_rechaza(proyecto):
    hands, _, _ = proyecto
    rechazado(hands.write("o", "meka/data/nuevo.txt", "x"))
    rechazado(hands.mkdir("o", "meka/data/nueva"))
    rechazado(hands.move("o", "meka/libre.txt", "meka/data/libre.txt"))
    rechazado(hands.list("o", "meka/data"))


def test_listar_y_buscar_no_ensenan_data(proyecto):
    hands, _, _ = proyecto
    listado = asyncio.run(hands.list("o", "meka"))
    assert [e["name"] for e in listado["entries"]] == ["libre.txt"]
    assert asyncio.run(hands.search("o", SECRETO))["matches"] == []
    assert asyncio.run(hands.search("o", "registro"))["matches"] == []


@pytest.mark.parametrize(
    "path",
    ["meka/data/registro.txt::$DATA", "meka/data./registro.txt", "meka/data /registro.txt",
     "meka/data/registro.txt."],
)  # fmt: skip
def test_ads_y_puntos_finales(proyecto, path):
    hands, _, _ = proyecto
    with pytest.raises(HandsError) as error:
        asyncio.run(hands.read("o", path))
    assert error.value.status == 400


@pytest.mark.skipif(not WIN, reason="Nombres 8.3: solo Windows")
def test_nombre_corto(proyecto):
    hands, _, proj = proyecto
    largo = proj / "data" / "archivo con nombre largo.txt"
    largo.write_text(SECRETO, encoding="utf-8")
    buffer = ctypes.create_unicode_buffer(520)
    ctypes.windll.kernel32.GetShortPathNameW(str(largo), buffer, 520)
    corto = os.path.basename(buffer.value)
    if "~" not in corto:
        pytest.skip("El volumen no genera nombres cortos")
    rechazado(hands.read("o", f"meka/data/{corto}"))


def test_junction_hacia_data(proyecto):
    hands, root, proj = proyecto
    junction(proj / "data", root / "atajo")
    rechazado(hands.read("o", "atajo/registro.txt"))
    rechazado(hands.write("o", "atajo/nuevo.txt", "x"))
    assert "atajo" not in [e["name"] for e in asyncio.run(hands.list("o"))["entries"]]
    assert asyncio.run(hands.search("o", SECRETO))["matches"] == []


def test_junction_hacia_carpeta_protegida_por_nombre(proyecto):
    hands, root, _ = proyecto
    (root / ".ssh").mkdir()
    (root / ".ssh" / "config").write_text(SECRETO, encoding="utf-8")
    junction(root / ".ssh", root / "claves")
    assert asyncio.run(hands.search("o", SECRETO))["matches"] == []
    assert "claves" not in [e["name"] for e in asyncio.run(hands.list("o"))["entries"]]


def test_enlace_duro_a_un_archivo_de_data(proyecto):
    hands, root, proj = proyecto
    try:
        os.link(proj / "data" / "registro.txt", root / "copia.txt")
    except OSError:
        pytest.skip("Sin enlaces duros")
    rechazado(hands.read("o", "copia.txt"))
    assert asyncio.run(hands.search("o", SECRETO))["matches"] == []


@pytest.mark.parametrize("sub", ["data", "data/sub"])
def test_autorizar_data_directamente_no_la_abre(tmp_path, monkeypatch, sub):
    proj = tmp_path / "meka"
    (proj / "data" / "sub").mkdir(parents=True)
    (proj / "data" / "sub" / "a.txt").write_text(SECRETO, encoding="utf-8")
    monkeypatch.setattr(policy, "BASE_DIR", proj)
    hands, _ = make(tmp_path, folders={"d": {"path": str(proj / sub), "writable": True}})
    rechazado(hands.list("d"))
    rechazado(hands.search("d", SECRETO))
    rechazado(hands.write("d", "nuevo.txt", "x"))


def test_deshacer_una_operacion_antigua_sobre_data(proyecto, monkeypatch, tmp_path):
    hands, _, proj = proyecto
    monkeypatch.setattr(policy, "BASE_DIR", tmp_path / "otro")  # Antes del arreglo
    answer(hands, hands.write("o", "meka/data/nuevo.txt", "x"))
    monkeypatch.setattr(policy, "BASE_DIR", proj)
    with pytest.raises(HandsError, match="protegido"):
        answer(hands, hands.undo("o"))
    assert (proj / "data" / "nuevo.txt").read_text(encoding="utf-8") == "x"


@pytest.mark.parametrize("key", ["hands_dir", "memory_db"])
def test_datos_configurados_en_otra_ruta(tmp_path, key):
    otra = tmp_path / "ordenar" / "datos"
    value = otra if key == "hands_dir" else otra / "memoria.bin"
    from core.hands import Hands

    (tmp_path / "ordenar").mkdir()
    otra.mkdir()
    (otra / "memoria.bin").write_text(SECRETO, encoding="utf-8")
    hands = Hands(
        {"hands": {"folders": {"o": str(tmp_path / "ordenar")}}, "paths": {key: str(value)}}
    )
    rechazado(hands.read("o", "datos/memoria.bin"))
    assert asyncio.run(hands.search("o", SECRETO))["matches"] == []


@pytest.mark.parametrize(
    "name",
    ["api_token", "API_TOKEN_REMOTE", "clients.json", "clients.json.tmp", "config_local.yml",
     "Config_Local.YML", "backup_key.tmp", "meka-20260101-000000.mekabk"],
)  # fmt: skip
def test_nombres_siempre_denegados(tmp_path, name):
    hands, folder = make(tmp_path)
    (folder / name).write_text(SECRETO, encoding="utf-8")
    rechazado(hands.read("o", name))
    rechazado(hands.delete("o", name))
    rechazado(hands.move("o", name, "robado.txt"))
    assert asyncio.run(hands.search("o", SECRETO))["matches"] == []


@pytest.mark.parametrize(
    "ext",
    ["msc", "chm", "scf", "library-ms", "settingcontent-ms", "searchconnector-ms", "wsc", "ws",
     "pyz", "pyzw", "pyc", "iso", "img", "vhd", "vhdx", "diagcab", "appref-ms", "appinstaller",
     "appxbundle", "msixbundle", "msu", "ps1xml", "psc1", "website", "dotm", "xltm", "xlam"],
)  # fmt: skip
def test_mas_ejecutables_bloqueados(tmp_path, ext):
    hands, _ = make(tmp_path)
    assert is_executable(f"A.{ext.upper()}")
    with pytest.raises(HandsError, match="ejecutables"):
        asyncio.run(hands.write("o", f"a.{ext}", "x"))


@pytest.mark.parametrize("ext", ["html", "htm", "svg", "txt"])
def test_documentos_web_siguen_permitidos(ext):
    assert not is_executable(f"a.{ext}")
