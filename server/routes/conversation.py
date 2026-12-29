"""Conversación: texto, notas de voz, archivos y reinicio de la sesión."""

from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status

from ai.stt.base import AUDIO_EXTENSIONS
from core.engine import UnsupportedFileError
from server.access import require_session
from server.deps import AUTH, get_engine, resolve_user, save_upload
from server.permissions import client_user
from server.schemas import ChatRequest
from server.security import REMOTE, require_token

router = APIRouter(prefix="/v1", tags=["conversación"], dependencies=AUTH)


@router.post("/chat")
async def chat(body: ChatRequest, request: Request, scope: str = Depends(require_token)):
    require_session(request, body.session)
    user = resolve_user(client_user(request, body.user), request)
    replies = await get_engine(request).chat(
        body.session,
        user,
        body.text,
        audio=body.audio,
        use_memory=body.use_memory,
        private=body.private,
        remote=body.remote or scope == REMOTE,  # Lo decide el servidor
        speak_all=body.speak_all,
    )
    return {"replies": [r.to_dict() for r in replies]}


@router.post("/voice")
async def voice(
    request: Request,
    file: UploadFile = File(...),
    session: str = Form(...),
    user: str = Form(...),
    audio: bool = Form(True),
    private: bool = Form(False),
    remote: bool = Form(False),
    speak_all: bool = Form(False),
    scope: str = Depends(require_token),
):
    """Nota de voz → transcripción (Whisper) → respuesta."""
    require_session(request, session)
    user = resolve_user(client_user(request, user), request)
    remote = remote or scope == REMOTE
    path = await save_upload(file, request, allowed=AUDIO_EXTENSIONS)
    try:
        transcription, replies = await get_engine(request).voice(
            session,
            user,
            path,
            audio=audio,
            private=private,
            remote=remote,
            speak_all=speak_all,
        )
    finally:
        path.unlink(missing_ok=True)
    return {"transcription": transcription, "replies": [r.to_dict() for r in replies]}


@router.post("/files")
async def analyze_file(
    request: Request,
    file: UploadFile = File(...),
    session: str = Form(...),
    user: str = Form(...),
    caption: str | None = Form(None),
    private: bool = Form(False),
    remote: bool = Form(False),
    scope: str = Depends(require_token),
):
    """Imagen (visión) o documento (PDF, DOCX, XLSX, TXT, MD, CSV)."""
    require_session(request, session)
    user = resolve_user(client_user(request, user), request)
    remote = remote or scope == REMOTE
    file_name = Path(file.filename or "archivo").name
    path = await save_upload(file, request)
    try:
        replies = await get_engine(request).analyze_file(
            session, user, path, file_name, caption, private=private, remote=remote
        )
    except UnsupportedFileError as e:
        raise HTTPException(415, f"Tipo de archivo no soportado: {e}") from e
    finally:
        path.unlink(missing_ok=True)
    return {"replies": [r.to_dict() for r in replies]}


@router.post("/sessions/{session}/reset", status_code=status.HTTP_204_NO_CONTENT)
def reset(session: str, request: Request):
    require_session(request, session)
    get_engine(request).reset(session)


@router.get("/sessions/{session}")
def session_state(session: str, request: Request):
    require_session(request, session)
    return {"session": session, "private": get_engine(request).is_private(session)}


@router.post("/sessions/{session}/private")
def mark_private(session: str, request: Request):
    """Pasa la conversación a modo privado (también con el token remoto: solo puede subir la
    privacidad, nunca bajarla; para salir de lo privado hay que reiniciar la sesión)."""
    require_session(request, session)
    return {
        "session": session,
        "private": True,
        "was_private": get_engine(request).mark_private(session),
    }
