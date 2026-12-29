"""Paquete D de seguridad: orígenes, token del WebSocket, ffmpeg, límites, logs y salud."""

import logging
import subprocess

import pytest
from starlette.websockets import WebSocketDisconnect

from ai.stt import base
from channels.client import CoreClient
from server import logfilter
from server.limits import Limits, RateLimiter
from tests.test_server import AUTH, REMOTE, make_client, make_engine

ISLA = "http://127.0.0.1:8766"


def estado(client, origin):
    return client.get("/v1/health", headers={"Origin": origin}).status_code


# ---------------------------------------------------------------------- orígenes


def test_origenes_estrictos_por_defecto_admiten_la_isla(tmp_path, monkeypatch):
    monkeypatch.delenv("MEKA_UI_PORT", raising=False)
    with make_client(make_engine(tmp_path)) as client:
        assert estado(client, ISLA) == 200
        assert estado(client, "http://localhost:8766") == 200
        assert estado(client, "http://127.0.0.1:5555") == 403
        r = client.get("/v1/system", headers={"Origin": ISLA})
        assert r.headers["access-control-allow-origin"] == ISLA
        assert (
            "access-control-allow-origin"
            not in client.options("/v1/system", headers={"Origin": "http://127.0.0.1:5555"}).headers
        )
        # Un WebSocket desde otro puerto local se corta; desde la isla entra
        with (
            pytest.raises(WebSocketDisconnect),
            client.websocket_connect("/v1/events", headers={"Origin": "http://127.0.0.1:5555"}),
        ):
            pass
        with client.websocket_connect("/v1/events", headers={"Origin": ISLA}) as ws:
            assert ws.accepted_subprotocol is None


def test_el_puerto_de_la_isla_sale_de_meka_ui_port(tmp_path, monkeypatch):
    monkeypatch.setenv("MEKA_UI_PORT", "9123")
    with make_client(make_engine(tmp_path)) as client:
        assert estado(client, "http://127.0.0.1:9123") == 200
        assert estado(client, ISLA) == 403


def test_origenes_transitorios_siguen_permitiendo_cualquier_puerto(tmp_path):
    with make_client(make_engine(tmp_path), strict_origins=False) as client:
        assert estado(client, "http://127.0.0.1:5555") == 200
        assert estado(client, "https://ajena.example.invalid") == 403


# ---------------------------------------------------------------------- token del WebSocket


def test_token_por_subprotocolo_y_cabecera(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto") as client:
        with client.websocket_connect("/v1/events", subprotocols=["meka.token.secreto"]) as ws:
            assert ws.accepted_subprotocol == "meka.token.secreto"
        with client.websocket_connect("/v1/events", headers=AUTH) as ws:
            assert ws.accepted_subprotocol is None
        for malo in (["meka.token.otro"], ["meka.v1"]):
            with (
                pytest.raises(WebSocketDisconnect),
                client.websocket_connect("/v1/events", subprotocols=malo),
            ):
                pass


def test_el_token_remoto_por_subprotocolo_es_solo_lectura(tmp_path):
    engine = make_engine(tmp_path, "no debe responder")
    with (
        make_client(engine, token="secreto") as client,
        client.websocket_connect("/v1/events", subprotocols=["meka.token.remoto"]) as ws,
    ):
        ws.send_json({"type": "user.message", "data": {"text": "hola"}})
    llamadas = engine.ai.providers["ollama"].client.calls
    assert not [c for c in llamadas if c["messages"]]  # (el único aviso es la descarga al cerrar)


def test_query_token_desactivado_por_defecto(tmp_path):
    with (
        make_client(make_engine(tmp_path), token="secreto") as client,
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect("/v1/events?token=secreto"),
    ):
        pass


def test_query_token_activado_sigue_funcionando(tmp_path):
    engine = make_engine(tmp_path)
    with (
        make_client(engine, token="secreto", allow_query_token=True) as client,
        client.websocket_connect("/v1/events?token=secreto") as ws,
    ):
        assert ws.accepted_subprotocol is None


def test_query_token_se_puede_desactivar(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto", allow_query_token=False) as client:
        with (
            pytest.raises(WebSocketDisconnect),
            client.websocket_connect("/v1/events?token=secreto"),
        ):
            pass
        with client.websocket_connect("/v1/events", subprotocols=["meka.token.secreto"]):
            pass


def test_el_filtro_de_logs_oculta_el_token():
    record = logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 0,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", "/v1/events?token=abc123&x=1", "1.1", 200), None,
    )  # fmt: skip
    assert logfilter.RedactToken().filter(record)
    texto = record.getMessage()
    assert "abc123" not in texto and "token=***&x=1" in texto
    assert logfilter.redact("Sec-WebSocket-Protocol: meka.token.zzz") == (
        "Sec-WebSocket-Protocol: meka.token.***"
    )


def test_el_cliente_python_no_pone_el_token_en_la_url():
    core = CoreClient("https://mi-pc.tail.ts.net", "a-b_c")
    assert core.events_url() == "wss://mi-pc.tail.ts.net/v1/events"
    assert core.events_subprotocols() == ["meka.token.a-b_c"]
    assert CoreClient("http://127.0.0.1:8765").events_subprotocols() == []


# ---------------------------------------------------------------------- ffmpeg y subidas


def test_ffmpeg_se_llama_con_lista_blanca_de_protocolos(monkeypatch, tmp_path):
    llamadas = []
    monkeypatch.setattr(base.shutil, "which", lambda name: "ffmpeg")

    def falso(cmd, **kwargs):
        llamadas.append(cmd)
        return subprocess.CompletedProcess(cmd, 0, stdout=b"")

    monkeypatch.setattr(base.subprocess, "run", falso)
    base.to_wav(tmp_path / "a.ogg", tmp_path / "a.wav")
    base.decode_audio(tmp_path / "a.ogg")
    for cmd in llamadas:
        assert cmd[cmd.index("-protocol_whitelist") + 1] == "file,pipe"
        assert cmd.index("-protocol_whitelist") < cmd.index("-i")
    assert len(llamadas) == 2


@pytest.mark.parametrize(
    ("nombre", "contenido"),
    [
        ("lista.m3u8", b"#EXTM3U\n#EXTINF:1,\nfile:///c:/secreto.txt\n"),
        ("concat.txt", b"ffconcat version 1.0\nfile 'x'\n"),
        ("disfrazada.wav", b"#EXTM3U\n#EXT-X-VERSION:3\nhttp://evil/x.ts\n"),
        ("disfrazada2.ogg", b"ffconcat version 1.0\nfile '/etc/passwd'\n"),
        ("voz.wav:flujo", b"RIFF"),
        ("voz.exe", b"MZ"),
        ("sin_extension", b"OggS"),
    ],
)
def test_voz_rechaza_playlists_y_tipos_no_permitidos(tmp_path, nombre, contenido):
    engine = make_engine(tmp_path, "no")
    with make_client(engine) as client:
        r = client.post(
            "/v1/voice",
            data={"session": "s", "user": "1", "audio": "false"},
            files={"file": (nombre, contenido)},
        )
        assert r.status_code == 415
    assert not engine.uploads_dir.exists() or not any(engine.uploads_dir.iterdir())


def test_voz_valida_usa_un_nombre_generado_por_el_core(tmp_path):
    engine = make_engine(tmp_path, "Hola")
    vistos = []
    transcribir = engine.stt.transcribe
    engine.stt.transcribe = lambda path: vistos.append(path.name) or transcribir(path)
    with make_client(engine) as client:
        r = client.post(
            "/v1/voice",
            data={"session": "s", "user": "1", "audio": "false"},
            files={"file": ("../../mi voz.OGA", b"OggS...")},
        )
        assert r.status_code == 200
    assert len(vistos) == 1
    nombre = vistos[0]
    assert nombre.endswith(".oga") and ":" not in nombre and "mi" not in nombre


# ---------------------------------------------------------------------- límites


def test_la_subida_enorme_se_rechaza_antes_de_leerla(tmp_path):
    engine = make_engine(tmp_path)
    with make_client(engine, max_upload_mb=1) as client:
        r = client.post(
            "/v1/files",
            data={"session": "s", "user": "1"},
            files={"file": ("a.txt", b"x" * (2 * 1024 * 1024))},
        )
        assert r.status_code == 413
    assert not engine.uploads_dir.exists() or not any(engine.uploads_dir.iterdir())


def test_cuerpo_json_grande_es_413_sin_content_length(tmp_path):
    engine = make_engine(tmp_path, "ok")
    with make_client(engine, limits={"max_json_kb": 1}) as client:
        grande = {"session": "s", "user": "1", "text": "x" * 2000}
        assert client.post("/v1/chat", json=grande).status_code == 413
        assert (
            client.post("/v1/events", json={"type": "agent.working", "data": grande}).status_code
            == 413
        )

        def trozos():  # Sin Content-Length (chunked)
            yield b'{"session":"s","user":"1","text":"'
            yield b"x" * 3000
            yield b'"}'

        r = client.post("/v1/chat", content=trozos(), headers={"Content-Type": "application/json"})
        assert r.status_code == 413
        pequeno = {"session": "s", "user": "1", "text": "hola", "audio": False}
        assert client.post("/v1/chat", json=pequeno).status_code == 200


def test_maximo_de_confirmaciones_pendientes(tmp_path, monkeypatch):
    engine = make_engine(tmp_path)
    monkeypatch.setattr(engine.confirmations, "pending", lambda: [{}, {}])  # Ya hay dos
    with make_client(engine, limits={"max_pending_confirmations": 2}) as client:
        body = {"action": "borrar", "timeout": 1}
        r = client.post("/v1/confirmations", json=body, headers=REMOTE)
        assert r.status_code == 429 and "retry-after" in r.headers


def test_confirmaciones_bajo_el_maximo_se_piden_con_normalidad(tmp_path):
    with make_client(make_engine(tmp_path), limits={"max_pending_confirmations": 2}) as client:
        r = client.post(
            "/v1/confirmations", json={"action": "borrar", "timeout": 1}, headers=REMOTE
        )
        assert r.status_code == 200 and r.json() == {"approved": False}  # Caduca sin respuesta


def test_limitador_de_tasa_por_alcance(tmp_path):
    engine = make_engine(tmp_path)
    limits = {"rate_per_min_remote": 3, "rate_per_min_full": 5}
    with make_client(engine, limits=limits) as client:
        evento = {"type": "agent.working", "data": {}}
        codigos = [
            client.post("/v1/events", json=evento, headers=REMOTE).status_code for _ in range(4)
        ]
        assert codigos[:3] == [202, 202, 202] and codigos[3] == 429
        r = client.post("/v1/events", json=evento, headers=REMOTE)
        assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1
        # Las lecturas no cuentan y el alcance completo tiene su propio cupo
        assert client.get("/v1/persona", headers=REMOTE).status_code == 200
        assert [client.post("/v1/events", json=evento).status_code for _ in range(6)] == [
            *[202] * 5,
            429,
        ]


def test_ventana_del_limitador_se_libera_con_el_tiempo():
    reloj = [0.0]
    limiter = RateLimiter(Limits(rate_remote=2), clock=lambda: reloj[0])
    assert limiter.check("remote") == 0 and limiter.check("remote") == 0
    assert limiter.check("remote") > 0
    reloj[0] = 61
    assert limiter.check("remote") == 0


# ---------------------------------------------------------------------- salud y registros


def test_health_sin_token_es_minimo(tmp_path):
    with make_client(make_engine(tmp_path), token="secreto") as client:
        assert set(client.get("/v1/health").json()) == {"status", "version", "contract"}
        assert set(client.get("/v1/health", headers={"Authorization": "Bearer x"}).json()) == {
            "status", "version", "contract",
        }  # fmt: skip
        completo = client.get("/v1/health", headers=REMOTE).json()
        assert {"persona", "brain", "clients"} <= set(completo)
        assert client.get("/v1/health", headers=AUTH).json()["persona"] == "dva"
