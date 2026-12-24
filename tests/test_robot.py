"""Lo que MEKA Core ofrece al robot: token remoto sin nada privado, WAV y voz en cada frase."""

import io
import shutil
import subprocess
import wave

import pytest

from core.events import OUTBOUND_EVENTS, event
from server.remote_feed import KEEP, SAFE, for_scope
from tests.test_server import AUTH, REMOTE, make_client, make_engine

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="FFmpeg no instalado")


def remote(type_, **data):
    return for_scope(event(type_, **data), "remote")


def test_el_token_completo_lo_ve_todo():
    message = event("system.notification", id=1, app="Correo", title="Secreto", time=1.0)
    assert for_scope(message, "full") is message


@pytest.mark.parametrize(
    "type_,data",
    [
        ("system.notification", {"id": 1, "app": "Correo", "time": 1.0}),
        ("system.notification_removed", {"id": 1}),
        ("reminder.due", {"id": 1, "title": "t", "text": "médico", "private": True}),
        ("nudge", {"text": "2 correos", "kind": "notifications", "tasks": 0}),
        ("evento.futuro", {"text": "lo que sea"}),  # Lista blanca: lo desconocido no pasa
    ],
)
def test_lo_privado_no_llega_al_remoto(type_, data):
    assert remote(type_, **data) is None


def test_el_remoto_sabe_que_pasa_pero_no_el_detalle():
    assert remote("agent.working", task="leer nómina.pdf")["data"] == {}
    assert remote("system.media", playing=True, title="Canción")["data"] == {"playing": True}
    confirm = remote("agent.confirm", id="a", action="Borrar x", timeout=5, details={"p": "x"})
    assert "Borrar" not in str(confirm) and "details" not in confirm["data"]
    nudge = remote("nudge", text="privado", shareable="Tienes una tarea", kind="tasks")
    assert nudge["data"]["text"] == "Tienes una tarea"


def test_una_respuesta_dada_en_el_equipo_solo_deja_el_gesto():
    assert remote("message", text="Tu clave", emotion="happy") == event("emotion", emotion="happy")
    assert remote("message", text="Tu clave") is None
    assert remote("message", text="Hola", emotion="happy", remote=True)["data"]["text"] == "Hola"


def test_las_listas_solo_nombran_eventos_del_contrato():
    assert SAFE | set(KEEP) <= OUTBOUND_EVENTS


def test_el_websocket_remoto_no_recibe_notificaciones(tmp_path):
    engine = make_engine(tmp_path)
    with (
        make_client(engine, token="secreto") as client,
        client.websocket_connect("/v1/events?token=remoto") as ws,
    ):
        ws.send_json({"type": "client.hello", "data": {"client": "robot"}})
        engine.bus.publish("system.notification", id=1, app="Correo", title="x", time=1.0)
        client.post("/v1/events", json={"type": "budget.low"}, headers=AUTH)
        assert ws.receive_json()["type"] == "budget.low"


def test_el_robot_entra_con_el_token_en_la_cabecera(tmp_path):
    with (
        make_client(make_engine(tmp_path), token="secreto", host="0.0.0.0") as client,
        client.websocket_connect("/v1/events", headers=REMOTE) as ws,
    ):
        client.post("/v1/events", json={"type": "budget.low"}, headers=AUTH)
        assert ws.receive_json()["type"] == "budget.low"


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
    body = {"session": "robot:meka", "user": "me", "text": "hola", "remote": False}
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
            data={"session": "robot:meka", "user": "me", "speak_all": "true"},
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
