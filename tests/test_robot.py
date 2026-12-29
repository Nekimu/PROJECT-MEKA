"""Lo que MEKA Core ofrece al robot: token remoto sin nada privado, WAV y voz en cada frase."""

import io
import shutil
import subprocess
import wave

import pytest

from core.clients import ClientStore
from tests.test_server import AUTH, REMOTE, make_client, make_engine

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="FFmpeg no instalado")


def test_el_robot_recibe_solo_los_avisos_que_pueden_salir(tmp_path):
    """La lista blanca es server/remote_view.py (tests/test_alcance_remoto.py)."""
    engine = make_engine(tmp_path)
    with (
        make_client(engine, token="secreto") as client,
        client.websocket_connect("/v1/events", headers=REMOTE) as ws,
    ):
        ws.send_json({"type": "client.hello", "data": {"client": "robot"}})
        engine.bus.publish("system.notification", id=1, app="Correo", title="x", time=1.0)
        engine.bus.publish("message", text="Tu clave", emotion="happy")
        engine.bus.publish("reminder.due", id=1, title="Luz", text="Paga la luz", remote=True)
        assert ws.receive_json()["data"]["text"] == "Paga la luz"


def test_el_robot_entra_con_el_token_en_la_cabecera(tmp_path):
    with (
        make_client(make_engine(tmp_path), token="secreto", host="0.0.0.0") as client,
        client.websocket_connect("/v1/events", headers=REMOTE) as ws,
    ):
        client.app.state.engine.bus.publish("reminder.due", id=1, title="x", text="x", remote=True)
        assert ws.receive_json()["type"] == "reminder.due"


def _capture(engine):
    seen = {}

    async def chat(session, user, text, **options):
        seen.update(user=user, **options)
        return []

    engine.chat = chat
    return seen


def test_el_token_remoto_siempre_es_remoto_aunque_diga_que_no(tmp_path):
    engine = make_engine(tmp_path)
    seen = _capture(engine)
    body = {"session": "remote:robot", "user": "me", "text": "hola", "remote": False}
    with make_client(engine, token="secreto") as client:
        assert client.post("/v1/chat", json=body, headers=REMOTE).status_code == 200
        assert seen["remote"] is True and seen["user"] != "me"  # `me` = el dueño
        client.post("/v1/chat", json=body, headers=AUTH)
        assert seen["remote"] is False


def test_el_robot_habla_todas_las_frases(tmp_path):
    engine = make_engine(tmp_path, "Hola --- ¿Qué tal?")
    with make_client(engine, token="secreto") as client:
        replies = client.post(
            "/v1/voice",
            files={"file": ("voz.wav", b"RIFF", "audio/wav")},
            data={"session": "remote:robot", "user": "me", "speak_all": "true"},
            headers=REMOTE,
        ).json()["replies"]
    assert [r["text"] for r in replies] == ["Hola", "¿Qué tal?"]
    assert all(r["audio"] for r in replies)


@needs_ffmpeg
def test_el_audio_se_descarga_como_wav_de_16_khz(tmp_path):
    engine = make_engine(tmp_path)
    source = tmp_path / "voz.ogg"
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "sine=d=0.5:r=48000", str(source)],
        check=True,
    )
    audio_id = engine.audio.store(source)
    with make_client(engine) as client:
        response = client.get(f"/v1/audio/{audio_id}?format=wav")
        assert response.headers["content-type"] == "audio/wav"
        with wave.open(io.BytesIO(response.content)) as wav:
            assert (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) == (1, 2, 16000)
            assert wav.getnframes() == pytest.approx(8000, abs=200)
        assert client.get(f"/v1/audio/{audio_id}?format=wav").status_code == 404
    assert not list(tmp_path.glob("voz*"))  # Ni el original ni el WAV se quedan en el disco


def test_un_audio_que_no_se_puede_convertir_no_deja_restos(tmp_path, monkeypatch):
    engine = make_engine(tmp_path)
    source = tmp_path / "voz.ogg"
    source.write_bytes(b"no es audio")

    def fail(src, dst):
        raise RuntimeError("FFmpeg no está en el PATH")

    monkeypatch.setattr("server.routes.voice.to_wav", fail)
    audio_id = engine.audio.store(source)
    with make_client(engine) as client:
        assert client.get(f"/v1/audio/{audio_id}?format=wav").status_code == 503
    assert not source.exists()


def test_un_token_propio_para_el_robot_basta(tmp_path):
    """README del robot: `clientes.py crear robot --scopes ...` y la misma sesión del firmware."""
    engine = make_engine(tmp_path, "Hola")
    with make_client(engine, token="secreto") as client:
        store = client.app.state.clients = ClientStore(tmp_path / "clientes")
        _, token = store.create("robot", ["chat", "voz", "tareas:leer", "avisos"])
        headers = {"Authorization": f"Bearer {token}"}
        reply = client.post(
            "/v1/voice",
            files={"file": ("voz.wav", b"RIFF", "audio/wav")},
            data={"session": "remote:robot", "user": "me", "speak_all": "true"},
            headers=headers,
        )
        assert reply.status_code == 200 and reply.json()["replies"][0]["audio"]
        assert client.get("/v1/system", headers=headers).status_code == 403
        with client.websocket_connect("/v1/events", headers=headers) as ws:
            engine.bus.publish("reminder.due", id=1, title="x", text="x", remote=True)
            assert ws.receive_json()["type"] == "reminder.due"
