"""Diagnóstico de arranque: al encender el PC el Core arranca antes que Ollama."""

import asyncio
import logging
import threading

import pytest
from fastapi.testclient import TestClient

from ai import ollama_boot
from ai.providers import ProviderError
from core.clients import ClientStore
from core.logger import quiet_logs, setup_logger
from server.app import create_app
from tests.fakes import FakeClient
from tests.test_server import AUTH, REMOTE, make_client, make_engine


class Flaky:
    """Falla `fails` veces (Ollama aún arrancando) y luego responde."""

    def __init__(self, fails: int):
        self.fails, self.calls = fails, 0

    def __call__(self) -> bool:
        self.calls += 1
        if self.calls <= self.fails:
            setup_logger("Ollama").critical("No se pudo conectar con Ollama")
            return False
        return True


def _engine(tmp_path, ai):
    engine = make_engine(tmp_path)
    engine.ai.check_health = ai
    engine.tts.check_health = engine.stt.check_health = lambda: True
    engine.semantic = None
    return engine


def _capture():
    records: list[logging.LogRecord] = []
    handler = logging.Handler()
    handler.emit = records.append
    logging.getLogger("meka").addHandler(handler)
    return records, handler


def test_ollama_tarda_en_arrancar_sin_falsas_alarmas(tmp_path):
    ai = Flaky(fails=2)
    engine = _engine(tmp_path, ai)
    tts_calls = []
    engine.tts.check_health = lambda: tts_calls.append(1) or True
    records, handler = _capture()
    try:
        status = engine.wait_until_ready(delays=(0.01, 0.01, 0.01))
    finally:
        logging.getLogger("meka").removeHandler(handler)
    assert status["ai"] is True and ai.calls == 3
    assert len(tts_calls) == 1  # Solo se repite lo que falló
    assert not [r for r in records if r.levelno >= logging.WARNING]  # Ningún CRITICAL falso


def test_si_nunca_responde_avisa_al_final(tmp_path):
    engine = _engine(tmp_path, Flaky(fails=99))
    records, handler = _capture()
    try:
        status = engine.wait_until_ready(delays=(0.01, 0.01))
    finally:
        logging.getLogger("meka").removeHandler(handler)
    assert status["ai"] is False
    loud = [r.getMessage() for r in records if r.levelno >= logging.WARNING]
    assert len([m for m in loud if "Ollama" in m]) == 1  # Solo el último intento
    assert any("'ai' no está listo" in m for m in loud)


def test_al_apagar_deja_de_esperar(tmp_path):
    engine = _engine(tmp_path, Flaky(fails=99))
    stop = threading.Event()
    stop.set()
    assert engine.wait_until_ready(stop, delays=(60, 60)) == {"ai": False, "tts": True,
                                                               "stt": True}  # fmt: skip


def test_quiet_logs_solo_calla_su_hilo():
    records, handler = _capture()
    log = setup_logger("Prueba")
    try:
        with quiet_logs():
            log.warning("callado")
            other = threading.Thread(target=lambda: log.warning("de otro hilo"))
            other.start()
            other.join()
            log.info("informativo")
        log.warning("después")
    finally:
        logging.getLogger("meka").removeHandler(handler)
    assert [r.getMessage() for r in records] == ["de otro hilo", "informativo", "después"]


# ---------------------------------------------------------------------- T-128: diagnóstico por API


def _health(client, **options):
    return client.get("/v1/health", **options).json()


def test_health_sin_comprobar_no_dice_que_esta_listo(tmp_path):
    engine = make_engine(tmp_path, "hola")

    def sin_red(*_):
        raise AssertionError("/v1/health no debe comprobar nada en la petición")

    engine.ai.check_health = engine.ai.providers["ollama"].check_health = sin_red
    with make_client(engine) as client:
        status = _health(client)["brain_status"]
    assert status["ready"] is False and status["local_available"] is False
    assert status["cloud_paused"] is False and status["problem"] == "sin_comprobar"
    assert status["detail"]


def test_health_refleja_la_ultima_comprobacion_y_el_ultimo_uso(tmp_path):
    engine = make_engine(tmp_path, "hola")
    with make_client(engine) as client:
        client.post("/v1/chat", json={"session": "s", "user": "u", "text": "hola"})
        assert _health(client)["brain_status"] == {
            "ready": True, "local_available": True, "cloud_paused": False,
        }  # fmt: skip
        engine.ai.providers["ollama"].client = FakeClient(fail=True)
        client.post("/v1/chat", json={"session": "s", "user": "u", "text": "otra"})
        status = _health(client)["brain_status"]
        assert status["ready"] is False and status["problem"] == "fallo"
        engine.ai.providers["ollama"].check_health = lambda: True
        engine.ai.check_health()
        assert _health(client)["brain_status"]["ready"] is True


@pytest.mark.parametrize("state", ["arrancando", "no_instalado", "fallo"])
def test_health_dice_el_problema_de_ollama(tmp_path, monkeypatch, state):
    monkeypatch.setattr(ollama_boot, "_state", state)
    with make_client(make_engine(tmp_path)) as client:
        status = _health(client)["brain_status"]
    assert status["problem"] == state and status["detail"]
    assert status["ready"] is False and status["local_available"] is False


def test_health_con_ollama_respondiendo_y_sin_comprobar_el_modelo(tmp_path, monkeypatch):
    """Que el servicio responda no asegura que tenga el modelo: `ready` sigue en false."""
    monkeypatch.setattr(ollama_boot, "_state", "activo")
    with make_client(make_engine(tmp_path)) as client:
        status = _health(client)["brain_status"]
    assert status["local_available"] is True and status["ready"] is False


def test_health_con_el_presupuesto_agotado(tmp_path):
    engine = make_engine(tmp_path)
    engine.budget.exhausted = lambda: True
    with make_client(engine) as client:
        assert _health(client)["brain_status"]["cloud_paused"] is True


def test_health_sin_token_y_con_el_remoto_no_lleva_brain_status(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto") as client:
        assert set(_health(client)) == {"status", "version", "contract"}
        assert "brain_status" not in _health(client, headers=REMOTE)
        assert "brain_status" in _health(client, headers=AUTH)


# ---------------------------------------------------------------------- T-128: GET /v1/clients


def _clients_app(tmp_path):
    engine = make_engine(tmp_path)
    store = ClientStore(tmp_path / "clientes")
    config = {
        "server": {"token": "secreto", "remote_token": "remoto", "allowed_hosts": ["testserver"]}
    }
    app = create_app(config, engine, startup_checks=False, clients=store)
    return TestClient(app), engine, store


def test_clients_cruza_el_gasto_sin_secretos(tmp_path):
    client, engine, store = _clients_app(tmp_path)
    _, token = store.create("movil", ["chat", "base"])
    store.create("viejo", ["base"])
    store.set_limits("movil", cloud_cap_usd=2.5)
    store.revoke("viejo")
    engine.budget.prices = {"claude": {"input_per_mtok": 1.0}}
    with client:
        engine.budget.record("claude", 500_000, 0, client="movil")
        response = client.get("/v1/clients", headers=AUTH)
    assert response.json() == {
        "clients": [
            {"name": "movil", "active": True, "scopes": ["base", "chat"],
             "cloud_cap_usd": 2.5, "spent_usd": 0.5},
            {"name": "viejo", "active": False, "scopes": ["base"],
             "cloud_cap_usd": None, "spent_usd": 0.0},
        ]
    }  # fmt: skip
    assert "sha256" not in response.text and "meka_" not in response.text
    assert token[:10] not in response.text


def test_clients_solo_con_el_token_completo(tmp_path):
    client, _, store = _clients_app(tmp_path)
    _, token = store.create("movil", ["base", "estado"])
    with client:
        assert client.get("/v1/clients").status_code == 401
        assert client.get("/v1/clients", headers=REMOTE).status_code == 403
        bearer = {"Authorization": f"Bearer {token}"}
        assert client.get("/v1/clients", headers=bearer).status_code == 403
        assert client.post("/v1/clients", headers=AUTH).status_code == 405


def test_clients_con_el_registro_corrupto_no_filtra_la_ruta(tmp_path):
    client, _, store = _clients_app(tmp_path)
    store.path.parent.mkdir(parents=True)
    store.path.write_text("{roto", encoding="utf-8")
    with client:
        response = client.get("/v1/clients", headers=AUTH)
    assert response.status_code == 503 and "clientes" in response.json()["detail"]
    assert tmp_path.name not in response.text


def test_fallar_una_imagen_no_marca_el_cerebro_como_caido(tmp_path):
    engine = make_engine(tmp_path)
    engine.ai.health["ollama"] = True
    engine.ai.providers["ollama"].client = FakeClient(fail=True)
    with pytest.raises(ProviderError):
        asyncio.run(engine.ai._chat("s", [{"role": "user", "content": "x"}], task="vision"))
    assert engine.ai.health["ollama"] is True
