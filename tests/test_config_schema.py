"""Validación de la configuración al arrancar (T-009)."""

import os
import subprocess
import sys

import pytest
import yaml

from core.config import BASE_DIR
from core.config_check import check_config, startup_check

REPO_CONFIG = BASE_DIR / "config.yml"


def write(tmp_path, base: str, local: str | None = None):
    path = tmp_path / "config.yml"
    path.write_text(base, encoding="utf-8")
    if local is not None:
        (tmp_path / "config_local.yml").write_text(local, encoding="utf-8")
    return path


def test_repository_config_validates_clean(tmp_path):
    """Si falla: añadiste una clave a config.yml sin ponerla en core/config_schema.py."""
    path = write(tmp_path, REPO_CONFIG.read_text(encoding="utf-8"))
    report = check_config(path)
    assert report.errors == []
    assert report.warnings == []


def test_unknown_key_warns_with_suggestion_and_does_not_block(tmp_path):
    report = check_config(write(tmp_path, "tts:\n  enigne: piper\n"))
    assert report.errors == [] and not report.fatal
    assert len(report.warnings) == 1
    assert "tts.enigne no existe" in report.warnings[0]
    assert "¿querías decir tts.engine?" in report.warnings[0]


def test_unknown_key_reports_the_file_that_has_it(tmp_path):
    report = check_config(write(tmp_path, "app: {}\n", "tts:\n  enabeld: true\n"))
    assert "config_local.yml" in report.warnings[0]
    assert "tts.enabled" in report.warnings[0]


@pytest.mark.parametrize(
    "text, path, suggestion",
    [
        ("server:\n  strict_origin: true\n", "server.strict_origin", "server.strict_origins"),
        (
            "server:\n  limits: {max_jsonkb: 1}\n",
            "server.limits.max_jsonkb",
            "server.limits.max_json_kb",
        ),
        (
            "hands:\n  folders:\n    a: {path: x, privat: true}\n",
            "hands.folders.a.privat",
            "hands.folders.a.private",
        ),
        ("hand: {enabled: false}\n", "hand", "hands"),
        ("telegarm: {}\n", "telegarm", "telegram"),
        (
            "telegram:\n  allow_everyon: false\n",
            "telegram.allow_everyon",
            "telegram.allow_everyone",
        ),
        ("ai:\n  privcy: {documents: true}\n", "ai.privcy", "ai.privacy"),
        ("ai:\n  local_onli: true\n", "ai.local_onli", "ai.local_only"),
        ("aii:\n  local_only: true\n", "aii", "ai"),
        (
            "ai:\n  providers:\n    olama: {local: false}\n",
            "ai.providers.olama",
            "ai.providers.ollama",
        ),
        ("memory:\n  semantic: {locl: false}\n", "memory.semantic.locl", "memory.semantic.local"),
        (
            "cloud:\n  budget: {montly_usd: 5}\n",
            "cloud.budget.montly_usd",
            "cloud.budget.monthly_usd",
        ),
        (
            "system:\n  notifications:\n    hide_code: true\n",
            "system.notifications.hide_code",
            "system.notifications.hide_codes",
        ),
        ("sytem:\n  notifications: false\n", "sytem", "system"),
    ],
)
def test_typo_in_security_key_blocks_startup(tmp_path, text, path, suggestion):
    config = write(tmp_path, text)
    report = check_config(config)
    assert report.fatal and report.warnings == []
    assert len(report.errors) == 1, report.errors
    assert f"config.yml: {path} no existe; ¿querías decir {suggestion}?" in report.errors[0]
    assert "seguridad o privacidad" in report.errors[0] and "no arranca" in report.errors[0]
    assert startup_check({}, config) is False


@pytest.mark.parametrize(
    "text",
    [
        "server:\n  zzzz: 1\n",
        "hands:\n  folders:\n    a: {path: x, qqqq: 1}\n",
        "sytem:\n  media: false\n",
        "ai:\n  histroy_size: 3\n",
        "memory:\n  serch_limit: 3\n",
    ],
)
def test_other_unknown_keys_only_warn(tmp_path, text):
    report = check_config(write(tmp_path, text))
    assert report.errors == [] and not report.fatal
    assert len(report.warnings) == 1


def test_mcp_logs_go_to_stderr_in_utf8():
    """stderr en UTF-8 aunque la consola sea cp1252; stdout (protocolo) no se toca."""
    code = (
        "import sys; from core.logger import log_to_stderr, setup_logger; log_to_stderr();"
        "setup_logger('x').warning('¿querías?'); sys.stdout.write('ñ')"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=BASE_DIR,
        capture_output=True,
        timeout=60,
        env={**os.environ, "PYTHONIOENCODING": "cp1252"},
    )
    assert "¿querías?" in result.stderr.decode("utf-8")
    assert result.stdout == "ñ".encode("cp1252")


def test_free_key_sections_do_not_warn(tmp_path):
    text = """
ai:
  providers:
    ollama: {options: {num_ctx: 4096}, vision_options: {seed: 1}, auto_catalog: [{names: [a], ram_gb: 1}]}
    mi_servidor: {lo_que_sea: 1}
cloud:
  budget:
    prices:
      otro: {input_per_mtok: 1, output_per_mtok: 2}
tts:
  qwen: {generation: {top_a: 1}}
hands:
  folders:
    descargas: "~/Downloads"
    cualquiera: {path: "~/x", private: true, writable: false}
    vacia:
"""
    report = check_config(write(tmp_path, text))
    assert (report.errors, report.warnings) == ([], [])


def test_log_file_forms(tmp_path):
    for text in ("app:\n  log_file: false\n", "app:\n  log_file:\n"):
        assert check_config(write(tmp_path, text)).errors == []
    report = check_config(write(tmp_path, "app:\n  log_file: {max_mb: 0, backup: 1}\n"))
    assert "app.log_file.max_mb" in report.errors[0] and not report.fatal
    assert "app.log_file.backups" in report.warnings[0]


def test_provider_name_typo_warns(tmp_path):
    report = check_config(write(tmp_path, "ai:\n  providers:\n    olama: {model: x}\n"))
    assert "ai.providers.ollama" in report.warnings[0]


@pytest.mark.parametrize(
    "text, path",
    [
        ('server:\n  strict_origins: "false"\n', "server.strict_origins"),
        ("server:\n  strict_origins: 0\n", "server.strict_origins"),
        ("server:\n  strict_origins:\n", "server.strict_origins"),
        ('server:\n  port: "8765"\n', "server.port"),
        ("server:\n  port: true\n", "server.port"),
        ("server:\n  port: 70000\n", "server.port"),
        ("server:\n", "server"),
        ("ai:\n  local_only: 'no'\n", "ai.local_only"),
        ("ai:\n  privacy:\n    documents: 1\n", "ai.privacy.documents"),
        ("ai:\n  privacy:\n    provider: olama\n", "ai.privacy.provider"),
        ('ai:\n  providers:\n    ollama:\n      local: "false"\n', "ai.providers.ollama.local"),
        ("ai: nada\n", "ai"),
        ("hands:\n  sandbox: off\n", "hands.sandbox"),
        ("hands:\n  folders:\n    a: {path: x, writable: 'false'}\n", "hands.folders.a.writable"),
        ("telegram:\n  allow_everyone: 'false'\n", "telegram.allow_everyone"),
        ("telegram:\n  allowed_user_ids: 123\n", "telegram.allowed_user_ids"),
        ("cloud:\n  budget:\n    monthly_usd: -1\n", "cloud.budget.monthly_usd"),
        ("cloud:\n  budget:\n    warn_at: 80\n", "cloud.budget.warn_at"),
        ("system:\n  notifications:\n    hide_codes: 'no'\n", "system.notifications.hide_codes"),
    ],
)
def test_invalid_security_value_blocks_startup(tmp_path, text, path):
    config = write(tmp_path, text)
    report = check_config(config)
    assert report.fatal
    assert len(report.errors) == 1, report.errors
    assert f"config.yml: {path}:" in report.errors[0]
    assert startup_check({}, config) is False


def test_unquoted_yes_is_a_yaml_boolean(tmp_path):
    """YAML 1.1: `yes`/`off` sin comillas ya son booleanos al leer; entre comillas, no."""
    text = "server:\n  strict_origins: yes\n  allow_query_token: off\n"
    assert check_config(write(tmp_path, text)).errors == []


def test_secret_values_are_never_printed(tmp_path):
    text = "server:\n  token: [SUPERSECRETO]\ntelegram:\n  token: {k: OTROSECRETO}\n"
    report = check_config(write(tmp_path, text))
    printed = " ".join(report.errors + report.warnings)
    assert report.fatal and "server.token" in printed and "telegram.token" in printed
    assert "SUPERSECRETO" not in printed and "OTROSECRETO" not in printed


def test_invalid_normal_value_falls_back_to_default(tmp_path):
    config = write(tmp_path, "tts:\n  enabled: 'false'\n  engine: piper\n")
    settings = yaml.safe_load(config.read_text(encoding="utf-8"))
    report = check_config(config)
    assert report.errors and not report.fatal
    assert "true o false" in report.errors[0] and "valor por defecto" in report.errors[0]
    assert startup_check(settings, config) is True
    assert settings["tts"] == {"engine": "piper"}  # Sin la clave: manda el valor del código


def test_invalid_local_value_falls_back_to_config_yml(tmp_path):
    config = write(tmp_path, "tasks:\n  morning_hour: 9\n", "tasks:\n  morning_hour: 30\n")
    settings = {"tasks": {"morning_hour": 30}}
    report = check_config(config)
    assert report.errors[0].startswith("config_local.yml: tasks.morning_hour:")
    assert startup_check(settings, config) is True
    assert settings["tasks"] == {"morning_hour": 9}


@pytest.mark.parametrize(
    "text",
    [
        "focus:\n  default_minutes: veinte\n",
        "memory:\n  remember_pattern: '(sin cerrar'\n",
        "memory:\n  remember_pattern: 'sin grupo'\n",
        "proactive:\n  quiet_hours: ['22', '08:00']\n",
        "proactive:\n  remote: a veces\n",
        "documents:\n",
    ],
)
def test_other_invalid_values_only_warn(tmp_path, text):
    report = check_config(write(tmp_path, text))
    assert len(report.errors) == 1 and not report.fatal


@pytest.mark.parametrize("name", ["config.yml", "config_local.yml"])
def test_malformed_yaml_says_line_and_column(tmp_path, name):
    broken = 'server:\n  token: "SECRETO\n'
    if name == "config.yml":
        config = write(tmp_path, broken)
    else:
        config = write(tmp_path, "app: {}\n", broken)
    report = check_config(config)
    assert report.fatal and len(report.errors) == 1
    assert report.errors[0].startswith(f"{name}: YAML mal formado")
    assert "línea" in report.errors[0] and "columna" in report.errors[0]
    assert "SECRETO" not in report.errors[0]


def test_top_level_must_be_a_mapping(tmp_path):
    report = check_config(write(tmp_path, "- a\n"))
    assert report.fatal and "config.yml" in report.errors[0]


def run_python(*args):
    return subprocess.run(
        [sys.executable, *args],
        cwd=BASE_DIR,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env={**os.environ, "PYTHONIOENCODING": "utf-8"},
        timeout=60,
    )


def test_config_command_exit_codes(tmp_path):
    good = write(tmp_path, "tts:\n  enigne: x\n")
    code = (
        "import sys; from core.config_check import run_command; sys.exit(run_command(sys.argv[1]))"
    )
    result = run_python("-c", code, str(good))
    assert result.returncode == 0 and "tts.engine" in result.stdout

    good.write_text("tts:\n  enabled: 'x'\n", encoding="utf-8")
    result = run_python("-c", code, str(good))
    assert result.returncode == 1 and "tts.enabled" in result.stdout


def test_run_py_has_a_config_mode():
    result = run_python("run.py", "config")
    assert result.returncode in (0, 1), result.stderr
    assert "Configuración" in result.stdout and "Traceback" not in result.stderr


def test_importing_config_does_not_validate():
    result = run_python("-c", "import sys, core.config; print('pydantic' in sys.modules)")
    assert result.stdout.strip().splitlines()[-1] == "False"


def test_run_py_does_not_start_with_fatal_config(monkeypatch):
    import core.config_check
    import run

    async def never(*args, **kwargs):
        raise AssertionError("no debe arrancar")

    monkeypatch.setattr(core.config_check, "startup_check", lambda settings: False)
    monkeypatch.setattr(run, "_serve", never)
    monkeypatch.setattr(run.logfile, "enable", lambda app: None)  # Sin tocar data/logs
    with pytest.raises(SystemExit) as exit_info:
        run.main(["core"])
    assert exit_info.value.code == 1
