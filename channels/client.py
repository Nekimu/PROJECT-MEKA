"""Cliente HTTP de MEKA Core: lo usan todos los canales (Telegram, MCP...)."""

import asyncio
from urllib.parse import quote

import httpx

from channels.client_token import ClientTokenError as ClientTokenError  # Reexportado
from channels.client_token import check_identity, own_token, rejected
from core.config import MODEL_TIMEOUT, core_url
from core.confirmations import MAX_TIMEOUT
from core.logger import setup_logger
from core.persona import Persona
from core.tokens import client_token

logger = setup_logger("CoreClient")


class CoreUnavailableError(RuntimeError):
    """MEKA Core no responde."""


def _detail(response: httpx.Response) -> str:
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError):
        detail = None
    return str(detail or f"HTTP {response.status_code}")


class CoreRequestError(ValueError):
    """MEKA Core rechazó la petición (4xx). El mensaje es el `detail` del servidor."""


class CoreRateLimitedError(CoreRequestError):
    """MEKA Core respondió 429 y el reintento acotado no bastó (límite de peticiones por minuto)."""

    def __init__(self, message: str, retry_after: float | None = None):
        super().__init__(message)
        self.retry_after = retry_after

    def user_text(self) -> str:
        """Mensaje claro para quien escribe (Telegram): qué pasó y cuánto esperar."""
        wait = (
            f" Prueba de nuevo en unos {max(1, round(self.retry_after))} s."
            if self.retry_after
            else ""
        )
        return f"Estoy recibiendo demasiadas peticiones seguidas y me pongo al día.{wait}"


MAX_RATE_RETRIES = 1  # Reintentos tras un 429 (con Retry-After); nunca un bucle
MAX_RETRY_WAIT = 20.0  # Segundos: si Core pide esperar más, se avisa en vez de bloquear


def retry_after_seconds(response: httpx.Response) -> float | None:
    try:
        return max(0.0, float(response.headers.get("Retry-After", "")))
    except ValueError:
        return None


class CoreClient:
    def __init__(
        self,
        base_url: str,
        token: str = "",
        *,
        timeout: float = MODEL_TIMEOUT + 30,  # Más que Ollama: no dar error antes
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self.token = token
        self.token_env: str | None = None  # Variable de la que salió un token propio
        self.client_name: str | None = None  # El único cliente que ese canal admite
        self.identity: dict | None = None
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        # Los modelos locales pueden tardar minutos en responder (sobre todo con keep_alive=0)
        self.http = httpx.AsyncClient(
            base_url=base_url.rstrip("/"), headers=headers, timeout=timeout, transport=transport
        )

    @classmethod
    def from_config(
        cls,
        config: dict,
        *,
        scope: str = "remote",
        token_env: str | None = None,
        client_name: str | None = None,
        **kwargs,
    ) -> "CoreClient":
        """Token remoto (sin lo privado ni aprobar permisos), o el propio si hay `token_env`."""
        own = own_token(token_env)
        core = cls(core_url(config), own or client_token(config, scope), **kwargs)
        if own:
            core.token_env, core.client_name = token_env, client_name
        return core

    async def identify(self) -> dict:
        """`GET /v1/client/me` del token propio (se recuerda). `ClientTokenError` si no vale."""
        if self.identity is None:
            try:
                me = await self._json("GET", "/v1/client/me")
            except CoreRateLimitedError:
                raise
            except CoreRequestError as e:
                raise rejected(self.token_env, f"MEKA Core rechazó el token ({e}).") from e
            check_identity(me, self.token_env, self.client_name)
            self.identity = me
        return self.identity

    async def close(self):
        await self.http.aclose()

    def events_url(self) -> str:
        """WebSocket de eventos. El token NO va en la URL (quedaría en logs): se envía con
        `events_subprotocols()` o con la cabecera Authorization."""
        base = str(self.http.base_url).rstrip("/")
        return base.replace("https://", "wss://", 1).replace("http://", "ws://", 1) + "/v1/events"

    def events_subprotocols(self) -> list[str]:
        """Subprotocolo `meka.token.<token>` para `websockets.connect(..., subprotocols=...)`."""
        return [f"meka.token.{self.token}"] if self.token else []

    async def _request(self, method: str, path: str, **kwargs) -> httpx.Response:
        for attempt in range(MAX_RATE_RETRIES + 1):
            try:
                response = await self.http.request(method, path, **kwargs)
            except httpx.TransportError as e:
                raise CoreUnavailableError(
                    f"MEKA Core no responde en {self.http.base_url}: {e}"
                ) from e
            if response.status_code != 429:
                break
            # El 429 se corta antes de ejecutar nada: reintentar es seguro. Un solo reintento
            # (o dos si se sube MAX_RATE_RETRIES) y solo si la espera es razonable.
            wait = retry_after_seconds(response)
            if attempt >= MAX_RATE_RETRIES or wait is None or wait > MAX_RETRY_WAIT:
                raise CoreRateLimitedError(_detail(response), wait)
            logger.info(f"Core pide esperar {wait:.0f} s ({path}): reintento {attempt + 1}")
            await asyncio.sleep(wait)
        if 400 <= response.status_code < 500:
            raise CoreRequestError(_detail(response))
        response.raise_for_status()
        return response

    async def _json(self, method: str, path: str, **kwargs) -> dict:
        return (await self._request(method, path, **kwargs)).json()

    # ------------------------------------------------------------------ estado

    async def health(self) -> dict:
        return await self._json("GET", "/v1/health")

    async def persona(self) -> Persona:
        return Persona.from_dict(await self._json("GET", "/v1/persona"))

    async def wait_ready(self, attempts: int = 30, delay: float = 1.0) -> Persona:
        """Espera a que el núcleo arranque (p. ej. con `python run.py all`) y trae el personaje."""
        for attempt in range(1, attempts + 1):
            try:
                await self.health()
                if self.token_env:
                    await self.identify()
                return await self.persona()
            except CoreUnavailableError:
                if attempt == attempts:
                    raise
                if attempt == 1:
                    logger.info(f"Esperando a MEKA Core en {self.http.base_url}...")
                await asyncio.sleep(delay)
        raise CoreUnavailableError("MEKA Core no arrancó")  # pragma: no cover

    # ------------------------------------------------------------------ conversación

    async def chat(self, session: str, user: str, text: str, **options) -> list[dict]:
        # Los canales llevan la respuesta fuera del equipo: nada privado en el prompt
        body = {"session": session, "user": user, "text": text, "remote": True, **options}
        return (await self._json("POST", "/v1/chat", json=body))["replies"]

    async def voice(
        self, session: str, user: str, audio: bytes, filename: str = "voz.ogg", audio_reply=True
    ) -> tuple[str | None, list[dict]]:
        data = await self._json(
            "POST",
            "/v1/voice",
            data={
                "session": session,
                "user": user,
                "audio": str(audio_reply).lower(),
                "remote": "true",
            },
            files={"file": (filename, audio)},
        )
        return data["transcription"], data["replies"]

    async def analyze_file(
        self, session: str, user: str, content: bytes, filename: str, caption: str | None = None
    ) -> list[dict]:
        data = {"session": session, "user": user}
        if caption:
            data["caption"] = caption
        result = await self._json(
            "POST", "/v1/files", data=data, files={"file": (filename, content)}
        )
        return result["replies"]

    async def reset(self, session: str):
        await self._request("POST", f"/v1/sessions/{quote(session, safe='')}/reset")

    async def mark_private(self, session: str) -> bool:
        """Conversación privada ya (solo cerebros locales). Devuelve si ya lo era."""
        path = f"/v1/sessions/{quote(session, safe='')}/private"
        return (await self._json("POST", path))["was_private"]

    async def is_private(self, session: str) -> bool:
        return (await self._json("GET", f"/v1/sessions/{quote(session, safe='')}"))["private"]

    # ------------------------------------------------------------------ voz

    async def speech(self, text: str) -> str | None:
        return (await self._json("POST", "/v1/speech", json={"text": text}))["audio"]

    async def audio(self, audio_id: str) -> bytes:
        return (await self._request("GET", f"/v1/audio/{quote(audio_id, safe='')}")).content

    # ------------------------------------------------------------------ memoria

    async def memories(
        self, user: str, query: str | None = None, *, include_private: bool = True
    ) -> list[str]:
        params = {"q": query} if query else {}
        if not include_private:
            params["include_private"] = "false"
        return (
            await self._json("GET", f"/v1/users/{quote(user, safe='')}/memories", params=params)
        )["memories"]

    async def remember(self, user: str, fact: str) -> bool:
        return (
            await self._json(
                "POST", f"/v1/users/{quote(user, safe='')}/memories", json={"fact": fact}
            )
        )["added"]

    # ------------------------------------------------------------------ agenda

    async def tasks(self, user: str, *, include_private: bool = True) -> list[dict]:
        params = {} if include_private else {"include_private": "false"}
        path = f"/v1/users/{quote(user, safe='')}/tasks"
        return (await self._json("GET", path, params=params))["tasks"]

    async def add_task(self, user: str, title: str, when: str | None = None, **extra) -> dict:
        body = {"title": title, "when": when or None, **extra}
        return await self._json("POST", f"/v1/users/{quote(user, safe='')}/tasks", json=body)

    async def task_action(self, user: str, task_id: int, action: str, **extra) -> dict:
        path = f"/v1/users/{quote(user, safe='')}/tasks/{int(task_id)}"
        return await self._json("POST", path, json={"action": action, **extra})

    async def ask_permission(
        self, action: str, *, timeout: float = 120, details: dict | None = None
    ) -> bool:
        """Pide permiso al usuario (la mascota muestra el diálogo) y espera su respuesta."""
        body = {"action": action, "timeout": timeout, "details": details or {}}
        response = await self._json("POST", "/v1/confirmations", json=body, timeout=timeout + 15)
        return response["approved"]

    # ------------------------------------------------------------------ manos (solo lectura)

    async def hands(self, action: str, folder: str | None = None, **params) -> dict:
        """`action`: "folders", "list", "read" o "search" (ver server/routes/hands.py)."""
        params = {k: ("true" if v is True else "false" if v is False else v)
                  for k, v in params.items() if v is not None}  # fmt: skip
        path = (
            "/v1/hands" if action == "folders" else f"/v1/hands/{quote(folder, safe='')}/{action}"
        )
        return await self._json("GET", path, params=params)

    async def hands_change(
        self, action: str, folder: str, body: dict | None = None, *, include_private: bool = True
    ) -> dict:
        """`action`: "write", "move", "delete", "mkdir" o "undo". Espera al permiso del
        usuario (la mascota muestra el diálogo); si lo niega, lanza CoreRequestError."""
        params = None if include_private else {"include_private": "false"}
        path = f"/v1/hands/{quote(folder, safe='')}/{action}"
        return await self._json("POST", path, json=body or {}, params=params)

    async def forget(self, user: str) -> int:
        """Con el token remoto espera a que se apruebe en la isla; si no, CoreRequestError."""
        path = f"/v1/users/{quote(user, safe='')}/memories"
        return (await self._json("DELETE", path, timeout=MAX_TIMEOUT + 15))["removed"]

    # ------------------------------------------------------------------ eventos

    async def publish(self, type_: str, **data) -> int:
        """Envía un evento a la mascota (agent.working, agent.done, emotion...)."""
        return (await self._json("POST", "/v1/events", json={"type": type_, "data": data}))[
            "delivered"
        ]
