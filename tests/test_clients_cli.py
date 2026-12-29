"""CLI de clientes (`scripts/clientes.py`).

Todo en directorios temporales: nunca se toca `data/`.
"""

import hashlib
import subprocess
import sys
from pathlib import Path

import pytest

from core import clients
from core.clients import ClientStore
from scripts import clientes as cli

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def store(tmp_path):
    return ClientStore(tmp_path)


def _run(store, capsys, *args):
    code = cli.main(list(args), store=store)
    out = capsys.readouterr()
    return code, out.out, out.err


def _token_in(text):
    return [word for word in text.split() if word.startswith("meka_")]


def test_cli_crear_muestra_el_token_una_vez_y_avisa(store, capsys, caplog):
    code, out, err = _run(store, capsys, "crear", "claude", "--preset", "claude")
    assert code == 0 and err == ""
    (token,) = _token_in(out)
    assert "solo esta vez" in out and "data/" in out and "terminal" in out
    assert token not in caplog.text
    assert store.find(token).scopes == {"base", *clients.PRESETS["claude"]}


def test_cli_crear_sin_preset_solo_base_y_con_scopes(store, capsys):
    assert _run(store, capsys, "crear", "nada")[0] == 0
    assert store.get("nada").scopes == {"base"}
    assert _run(store, capsys, "crear", "dos", "--scopes", "chat,estado")[0] == 0
    assert store.get("dos").scopes == {"base", "chat", "estado"}


def test_cli_lista_sin_hash_ni_token(store, capsys):
    token = _token_in(_run(store, capsys, "crear", "claude", "--preset", "claude")[1])[0]
    _run(store, capsys, "limites", "claude", "--tope-usd", "2", "--por-minuto", "60")
    code, out, _ = _run(store, capsys, "lista")
    assert code == 0 and "claude" in out and "remoto" in out and "activo" in out
    assert "2.00" in out and "60" in out
    assert token not in out and "sha256" not in out
    assert hashlib.sha256(token.encode()).hexdigest()[:12] not in out


def test_cli_ciclo_completo(store, capsys):
    old = _token_in(_run(store, capsys, "crear", "claude", "--preset", "claude")[1])[0]
    code, out, _ = _run(store, capsys, "permisos", "claude", "--anadir", "manos:leer")
    assert code == 0 and "manos:leer" in out
    assert _run(store, capsys, "permisos", "claude", "--quitar", "permisos:pedir")[0] == 0
    assert _run(store, capsys, "limites", "claude", "--por-minuto", "5")[0] == 0
    assert _run(store, capsys, "limites", "claude", "--sin-limite-minuto", "--sin-tope")[0] == 0
    assert store.get("claude").requests_per_min is None
    new = _token_in(_run(store, capsys, "rotar", "claude")[1])[0]
    assert new != old and store.find(old) is None
    assert _run(store, capsys, "revocar", "claude")[0] == 0 and store.find(new) is None
    fresh = _token_in(_run(store, capsys, "restaurar", "claude")[1])[0]
    assert store.find(fresh) and fresh != new
    assert _run(store, capsys, "revocar", "remoto")[0] == 0 and not store.legacy_active()
    code, out, _ = _run(store, capsys, "restaurar", "remoto")
    assert code == 0 and "api_token_remote" in out and not _token_in(out)
    assert store.legacy_active()


@pytest.mark.parametrize(
    "args",
    [
        ("crear", "remoto"),
        ("crear", "claude", "--scopes", "voz"),
        ("rotar", "nadie"),
        ("rotar", "remoto"),
        ("permisos", "remoto", "--anadir", "chat"),
        ("limites", "nadie", "--tope-usd", "1"),
        ("limites", "nadie"),
    ],
)
def test_cli_errores_de_negocio(store, capsys, args):
    code, _, err = _run(store, capsys, *args)
    assert code == 1 and err.startswith("Error:")


@pytest.mark.parametrize(
    "args",
    [
        ("limites", "claude", "--tope-usd", "mucho"),
        ("limites", "claude", "--por-minuto", "1.5"),
        ("limites", "claude", "--tope-usd", "1", "--sin-tope"),
        ("crear", "claude", "--preset", "hermes"),
        ("borrar", "claude"),
        (),
    ],
)
def test_cli_argumentos_no_validos(store, capsys, args):
    with pytest.raises(SystemExit) as error:
        cli.main(list(args), store=store)
    assert error.value.code != 0
    assert "Error:" in capsys.readouterr().err


def test_cli_con_archivo_corrupto_no_escribe(store, capsys):
    store.path.write_text("{roto", encoding="utf-8")
    for args in (("crear", "claude"), ("lista",), ("revocar", "remoto")):
        code, _, err = _run(store, capsys, *args)
        assert code == 1 and "corrupto" in err
    assert store.path.read_text(encoding="utf-8") == "{roto"


def test_cli_como_script_usa_el_directorio_de_los_tokens():
    """Solo `--help`: ejecutarlo de verdad usaría el `data/` real."""
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "clientes.py"), "--help"],
        capture_output=True,
        timeout=40,
    )
    assert result.returncode == 0 and b"crear" in result.stdout
