"""Síntesis de voz y descarga de los audios generados."""

import subprocess
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ai.stt.base import to_wav
from core.logger import setup_logger
from server.deps import AUTH, get_engine
from server.schemas import SpeechRequest

router = APIRouter(prefix="/v1", tags=["voz"], dependencies=AUTH)

logger = setup_logger("Server")

MEDIA_TYPES = {".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".wav": "audio/wav"}


@router.post("/speech")
async def speech(body: SpeechRequest, request: Request):
    """Sintetiza un texto con la voz del personaje. Devuelve el id para GET /v1/audio."""
    return {"audio": await get_engine(request).speak(body.text)}


@router.get("/audio/{audio_id}")
def audio(audio_id: str, request: Request, format: Literal["original", "wav"] = "original"):
    """Descarga un audio generado (una sola vez: después se borra). `format=wav` lo entrega como
    PCM mono de 16 bits y 16 kHz: un microcontrolador lo reproduce sin decodificar."""
    path = get_engine(request).take_audio(audio_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Audio no encontrado o caducado")
    if format == "wav":
        original, path = path, path.with_name(f"{path.stem}_16k.wav")
        try:
            to_wav(original, path)
        except (RuntimeError, OSError, subprocess.CalledProcessError) as e:
            path.unlink(missing_ok=True)
            logger.error(f"No se pudo convertir el audio a WAV: {e}")
            raise HTTPException(503, "No se pudo convertir el audio (¿FFmpeg instalado?)") from e
        finally:
            original.unlink(missing_ok=True)
    return FileResponse(
        path,
        media_type=MEDIA_TYPES.get(path.suffix, "application/octet-stream"),
        filename=path.name,
        background=BackgroundTask(path.unlink, missing_ok=True),
    )
