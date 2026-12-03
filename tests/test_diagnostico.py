"""Diagnóstico de arranque: al encender el PC el Core arranca antes que Ollama."""

import logging
import threading

from core.logger import quiet_logs, setup_logger
from tests.test_server import make_engine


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
