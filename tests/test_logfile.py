"""Log rotativo en disco del Core (T-105): solo metadatos y errores, nunca contenido ni tokens."""

import asyncio
import logging
import os

import pytest

import run
from core import logfile
from core.logger import log_conversation, log_to_stderr, setup_logger
from server.app import build_server
from tests.test_server import make_engine

log = setup_logger("PruebaArchivo")


@pytest.fixture(autouse=True)
def _sin_archivo():
    yield
    logfile.disable()


def enable(tmp_path, **cfg):
    path = tmp_path / "logs" / "core.log"
    assert logfile.enable({"log_file": cfg}, path=path) is not None
    return path


def test_escribe_sin_colores_con_fecha_y_en_utf8(tmp_path):
    path = enable(tmp_path)
    log.warning("\x1b[31mcanción\x1b[0m lista")
    text = path.read_text(encoding="utf-8")
    assert "canción lista" in text and "\x1b" not in text
    assert text[:4].isdigit() and text[4] == "-" and text[10] == " "


def test_desactivado_y_valores_por_defecto(tmp_path):
    assert logfile.enable({"log_file": {"enabled": False}}, path=tmp_path / "a.log") is None
    assert not (tmp_path / "a.log").exists()
    handler = logfile.enable({}, path=tmp_path / "b.log")
    assert (handler.maxBytes, handler.backupCount) == (2 * 1024 * 1024, 3)


def test_rota_y_respeta_las_copias(tmp_path):
    path = enable(tmp_path, max_mb=0.001, backups=2)
    for i in range(100):
        log.info("línea %03d %s", i, "x" * 100)
    names = sorted(p.name for p in path.parent.iterdir())
    assert names == ["core.log", "core.log.1", "core.log.2"]


def test_no_se_puede_abrir_avisa_y_sigue(tmp_path, capsys, caplog):
    (tmp_path / "logs").write_text("soy un archivo, no una carpeta")
    logging.getLogger("meka").addHandler(caplog.handler)
    try:
        assert logfile.enable({}, path=tmp_path / "logs" / "core.log") is None
    finally:
        logging.getLogger("meka").removeHandler(caplog.handler)
    assert [r.levelno for r in caplog.records] == [logging.WARNING]


def test_rotacion_bloqueada_avisa_una_vez_y_no_pierde_copias(tmp_path, monkeypatch, caplog):
    path = enable(tmp_path, max_mb=0.001, backups=2)
    for i in range(30):
        log.info("antes %s %s", i, "x" * 100)
    copias = [(path.parent / f"core.log.{i}").read_bytes() for i in (1, 2)]
    real = os.replace

    def locked(src, dst):
        if str(src) == str(path):
            raise PermissionError("en uso por otro proceso")
        real(src, dst)

    monkeypatch.setattr(os, "replace", locked)
    logging.getLogger("meka").addHandler(caplog.handler)
    try:
        for i in range(30):
            log.info("después %s %s", i, "x" * 100)
    finally:
        logging.getLogger("meka").removeHandler(caplog.handler)
    assert len([r for r in caplog.records if r.levelno == logging.WARNING]) == 1
    assert "después 29" in path.read_text(encoding="utf-8")
    assert [(path.parent / f"core.log.{i}").read_bytes() for i in (1, 2)] == copias


def test_ni_tokens_ni_mensajes_de_excepcion(tmp_path):
    path = enable(tmp_path)
    log.info("GET /v1/events?token=abc123 meka.token.def456 Bearer ghi789 bot12:AAjkl")
    chat, titulo = " ".join(["texto", "privado"]), " ".join(["título", "ajeno"])
    try:
        try:
            int(chat)
        except ValueError as inner:
            raise RuntimeError(titulo) from inner
    except RuntimeError as e:
        log.exception("Fallo atendiendo")
        log.warning(f"No se pudo: {e}")
        log.warning("Otra vez: %r", e)
    text = path.read_text(encoding="utf-8")
    for secret in ("abc123", "def456", "ghi789", "AAjkl", chat, titulo):
        assert secret not in text
    assert "RuntimeError" in text and "ValueError" in text and "test_logfile.py" in text


def test_la_consola_conserva_el_detalle_y_el_archivo_no(tmp_path):
    path = enable(tmp_path)
    log.info("Pidiendo permiso: borrar diario.txt", extra={"file_msg": "Pidiendo permiso"})
    assert "diario" not in path.read_text(encoding="utf-8")


def test_la_conversacion_no_va_al_archivo(tmp_path):
    path = enable(tmp_path)
    log_conversation("User", "mi secreto")
    assert "mi secreto" not in path.read_text(encoding="utf-8")


def test_permiso_sin_la_accion(tmp_path):
    from core.confirmations import ConfirmationRegistry
    from core.events import EventBus

    path = enable(tmp_path)
    center = ConfirmationRegistry(EventBus())
    asyncio.run(center.ask("borrar diario-intimo.txt", timeout=0.01))
    text = path.read_text(encoding="utf-8")
    assert "Pidiendo permiso" in text and "diario" not in text


def test_uvicorn_va_al_archivo_redactado_sin_accesos_ni_debug(tmp_path):
    path = enable(tmp_path)
    build_server({"app": {"log_level": "DEBUG"}, "server": {}}, make_engine(tmp_path))
    errors = logging.getLogger("uvicorn.error")
    errors.info('"WebSocket /v1/events?token=abc123&q=busqueda-zzz" [accepted]')
    errors.debug("> TEXT 'mensaje del chat'")
    errors.error('Traceback (most recent call last):\n  File "a.py"\nValueError: detalle-zzz\n')
    logging.getLogger("uvicorn.access").info(
        '%s - "%s %s HTTP/%s" %d', "h", "GET", "/v1/users/777/memories", "1.1", 200
    )
    text = path.read_text(encoding="utf-8")
    assert "/v1/events" in text and "ValueError" in text
    for secret in ("abc123", "zzz", "mensaje del chat", "777"):
        assert secret not in text


def test_log_to_stderr_no_redirige_el_archivo(tmp_path):
    path = enable(tmp_path)
    root = logging.getLogger("meka")
    console = next(h for h in root.handlers if type(h) is logging.StreamHandler)
    previous = console.stream
    try:
        log_to_stderr()
        log.warning("sigue en el archivo")
        assert "sigue en el archivo" in path.read_text(encoding="utf-8")
    finally:
        console.setStream(previous)


@pytest.mark.parametrize(("mode", "veces"), [("all", 1), ("core", 1), ("telegram", 0), ("mcp", 0)])
def test_solo_el_core_lo_activa(monkeypatch, mode, veces):
    import channels.mcp.server
    import channels.telegram.app

    calls = []
    monkeypatch.setattr(logfile, "enable", lambda cfg, **kw: calls.append(cfg))
    monkeypatch.setattr(run.asyncio, "run", lambda coro: coro.close())
    monkeypatch.setattr(channels.mcp.server, "run_mcp", lambda s: None)
    monkeypatch.setattr(run, "log_to_stderr", lambda: None)

    async def nada(config):
        return None

    monkeypatch.setattr(channels.telegram.app, "run_telegram", nada)
    run.main([mode])
    assert len(calls) == veces
