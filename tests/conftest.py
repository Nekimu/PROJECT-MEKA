import os

# Valores de prueba para que importar los módulos no dependa del .env local
os.environ.setdefault("TELEGRAM_TOKEN", "123456:TEST-TOKEN")
os.environ.setdefault("ALLOWED_USER_IDS", "")


import pytest


@pytest.fixture(autouse=True)
def _tokens_en_tmp(tmp_path_factory, monkeypatch):
    """Los tokens generados van a una carpeta temporal, nunca al `data/` real."""
    import core.tokens

    monkeypatch.setattr(core.tokens, "TOKEN_DIR", tmp_path_factory.mktemp("tokens"))


@pytest.fixture(autouse=True)
def _sin_procesos_reales(tmp_path_factory, monkeypatch):
    """La suite nunca lanza Ollama ni comparte el bloqueo del bot real de este equipo."""
    from ai import ollama_boot

    monkeypatch.setenv(ollama_boot.ENV_SWITCH, "0")
    monkeypatch.setenv("MEKA_LOCK_DIR", str(tmp_path_factory.mktemp("locks")))
    ollama_boot.reset()


# Variables que git exporta a los hooks: heredadas, harían que los repos de prueba toquen el real
_GIT_DE_HOOK = (
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_PREFIX",
)


@pytest.fixture(autouse=True)
def _sin_git_heredado(monkeypatch):
    """Cada test usa el repositorio de su carpeta, aunque pytest corra dentro de un hook."""
    for nombre in _GIT_DE_HOOK:
        monkeypatch.delenv(nombre, raising=False)
