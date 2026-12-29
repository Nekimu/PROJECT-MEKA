"""Ollama: modelos locales.

Privacidad: solo cuenta como local (puede recibir lo privado) si `base_url` es de este equipo
(loopback) y el modelo no es de nube (`:cloud` / `-cloud`, que Ollama ejecuta en ollama.com).
Si usas a propósito otra máquina tuya (otro PC de tu red, host.docker.internal), decláralo:

    ai:
      providers:
        ollama:
          base_url: "http://192.168.1.20:11434"
          local: true    # Esa máquina es mía: puede recibir lo privado

`local: true` no convierte en local un modelo de nube.
"""

import asyncio
import functools
import threading

from ai import ollama_boot
from ai.providers.base import (
    ProviderError,
    ProviderReply,
    is_cloud_model,
    is_local_url,
)
from core.config import MODEL_TIMEOUT
from core.logger import setup_logger

logger = setup_logger("Ollama")

UNLOAD_TIMEOUT = 5.0  # Al apagar: tope para pedir a Ollama que suelte el modelo

DEFAULT_OPTIONS = {
    "num_predict": 512,
    "top_k": 40,
    "top_p": 0.9,
    "repeat_penalty": 1.2,  # Penaliza la repetición de palabras/frases
    "repeat_last_n": 64,  # Cuánto atrás mirar para penalizar
}
DEFAULT_VISION_OPTIONS = {"temperature": 0.6, "num_predict": 1024}  # Menor temperatura: precisión


@functools.cache
def shared_client(host: str):
    """Un cliente de Ollama por dirección, compartido por el chat y la memoria semántica.

    Crear cada cliente carga el almacén de certificados de Windows (~0,4 s) aunque la dirección
    sea http:// local; con http no hay TLS que verificar, así que no se carga (con https sí)."""
    from urllib.parse import urlparse

    import httpx
    from ollama import Client

    # Sin timeout, un Ollama colgado (cargando un modelo grande, sin RAM) bloqueaba el arranque
    # y todos los chats detrás del lock del motor. La lectura es larga: en CPU, un prompt
    # grande puede tardar minutos en procesarse.
    timeout = httpx.Timeout(connect=3.0, read=MODEL_TIMEOUT, write=30.0, pool=10.0)
    plain_http = urlparse(host).scheme == "http"
    extra = {"verify": False} if plain_http else {}
    return Client(host=host, timeout=timeout, **extra)


class OllamaProvider:
    name = "ollama"
    # Ollama aún no pasa audio a los modelos de forma fiable (ni siquiera a Gemma 4) ni lee PDF.
    # La visión depende del modelo (gemma3:270m no ve): corrígelo con `capabilities` si hace falta.
    capabilities = frozenset({"text", "vision"})

    def __init__(self, settings: dict, client=None):
        self.model = settings.get("model", "gemma3:12b")
        self.host = settings.get("base_url") or "http://127.0.0.1:11434"
        self._own_host = bool(settings.get("local", is_local_url(self.host)))
        # keep_alive=0 libera la RAM inmediatamente después de responder
        self.keep_alive = settings.get("keep_alive", 0)
        self.options = {
            **DEFAULT_OPTIONS,
            "temperature": settings.get("temperature", 0.8),
            **(settings.get("options") or {}),
        }
        self.vision_options = {**DEFAULT_VISION_OPTIONS, **(settings.get("vision_options") or {})}
        # qwen3 / gemma4 / deepseek razonan antes de responder y en CPU agotan num_predict
        self.thinking = settings.get("thinking")  # None: lo que decida el modelo
        self.client = client if client is not None else shared_client(self.host)
        self._down_warned = False
        self.auto = None  # model: "auto" → el cerebro que mejor va en este equipo (ai/hardware.py)
        if str(self.model).lower() == "auto":
            self._choose_for_hardware(settings)
        logger.info(f"Ollama configurado en {self.host} con el modelo {self.model}")
        if not self.local:
            logger.warning(
                "Ollama no cuenta como local (otra máquina o modelo de nube): no recibirá nada "
                "privado. Si el servidor es tuyo, pon `local: true` en su configuración"
            )

    @property
    def local(self) -> bool:
        return self._own_host and not is_cloud_model(self.model)

    def _choose_for_hardware(self, settings: dict):
        """Elige por hardware sin preguntar a Ollama (arranque rápido aunque esté apagado);
        check_health() comprueba después qué hay descargado."""
        from ai import hardware

        self._auto_settings = settings
        self._settled = False  # Aún no se sabe qué hay descargado
        self._apply(hardware.choose(hardware.probe(), catalog=settings.get("auto_catalog")))

    def _apply(self, choice):
        self.auto = choice
        self.model = choice.model
        # Lo que el usuario fijó en config.yml manda; lo demás se ajusta al equipo
        if "thinking" not in self._auto_settings and choice.entry.get("thinking") is not None:
            self.thinking = choice.entry["thinking"]
        user_options = self._auto_settings.get("options") or {}
        if "num_thread" not in user_options and not choice.hardware.accelerated:
            self.options["num_thread"] = choice.hardware.cpu_physical  # Los hilos HT no ayudan
        if "capabilities" not in self._auto_settings:
            self.capabilities = frozenset(
                {"text", "vision"} if choice.entry.get("vision") else {"text"}
            )
        logger.info(f"Cerebro local automático: {choice.entry['label']} ({choice.reason})")

    def _remember(self, choice):
        """Anota equipo + modelo usado (data/hardware.json) y avisa si cambiaste de PC."""
        from ai import hardware

        state = self._auto_settings.get("auto_state", "data/hardware.json")
        if not state:
            return
        from core.config import resolve_path

        notice = hardware.remember(choice, resolve_path(state))
        if notice:
            logger.warning(notice)

    async def chat(
        self, system: str, messages: list[dict], *, vision: bool = False
    ) -> ProviderReply:
        if self.auto is not None and not self._settled:  # Ollama estaba apagado al arrancar
            await asyncio.to_thread(self._settle_auto)
        payload = [{"role": "system", "content": system}]
        for message in messages:
            item = {"role": message["role"], "content": message["content"]}
            if message.get("images"):
                item["images"] = [str(path) for path in message["images"]]
            payload.append(item)
        extra = {} if self.thinking is None else {"think": bool(self.thinking)}
        try:
            # En un hilo aparte para no bloquear el event loop del servidor
            response = await asyncio.to_thread(
                self.client.chat,
                model=self.model,
                messages=payload,
                options=self.vision_options if vision else self.options,
                keep_alive=self.keep_alive,
                **extra,
            )
        except Exception as e:
            error = ProviderError(f"Ollama: {e}")
            if isinstance(e, ConnectionError) and self._own_host:
                error.user_message = ollama_boot.user_message()  # ai/service.py lo muestra
            raise error from e
        ollama_boot.mark_ok()
        return ProviderReply(
            text=(response.message.content or "").strip(),
            input_tokens=getattr(response, "prompt_eval_count", None),
            output_tokens=getattr(response, "eval_count", None),
        )

    def check_health(self) -> bool:
        """Verifica la conexión con Ollama y que el modelo esté descargado."""
        import ollama

        if self.auto is not None and not self._settle_auto():
            return False
        try:
            info = self.client.show(self.model)
            if self.auto is not None and "capabilities" not in self._auto_settings:
                self._capabilities_from(info)
            ollama_boot.mark_ok()
            return True
        except ollama.ResponseError as e:
            logger.critical(
                f"Ollama no tiene el modelo '{self.model}' ({e}). "
                f"Descárgalo con: ollama pull {self.model}"
            )
        except Exception as e:
            logger.critical(
                f"No se pudo conectar con Ollama en {self.host}: {e}. "
                "¿Está corriendo `ollama serve`?"
            )
        return False

    def _settle_auto(self) -> bool:
        """Con model: "auto", pasa al mejor modelo descargado si el ideal no lo está."""
        from ai import hardware

        try:
            installed = {m.model for m in self.client.list().models}
        except Exception as e:
            log = logger.debug if self._down_warned else logger.critical  # Una vez, no por mensaje
            self._down_warned = True
            log(f"No se pudo conectar con Ollama en {self.host}: {e}. "
                "¿Está corriendo `ollama serve`?")  # fmt: skip
            return False
        self._down_warned = False
        choice = hardware.choose(
            self.auto.hardware, installed, self._auto_settings.get("auto_catalog")
        )
        if choice.model != self.model:
            self._apply(choice)
        if choice.suggestion:
            logger.warning(f"Para este equipo va mejor {choice.candidates[0]['label']}: "
                           f"{choice.suggestion}")  # fmt: skip
        found = choice.reason != "ninguno descargado"
        if found:
            self._settled = True
            self._remember(choice)
        return found

    def _capabilities_from(self, info):
        """Ollama sabe si el modelo ve imágenes (un GGUF importado sin proyector no ve)."""
        caps = getattr(info, "capabilities", None)
        if caps is None and isinstance(info, dict):
            caps = info.get("capabilities")
        if caps:
            self.capabilities = frozenset({"text"} | ({"vision"} & set(caps)))

    def unload(self):
        """Descarga el modelo al apagar, con tope: un Ollama colgado no retiene el cierre."""
        worker = threading.Thread(target=self._unload, name="ollama-unload", daemon=True)
        worker.start()
        worker.join(UNLOAD_TIMEOUT)
        if worker.is_alive():
            logger.warning("Ollama no contesta: se cierra sin esperar a descargar el modelo")

    def _unload(self):
        """Un chat vacío con keep_alive=0 descarga el modelo sin generar nada."""
        try:
            self.client.chat(model=self.model, messages=[], keep_alive=0)
        except Exception as e:
            logger.debug(f"No se pudo descargar el modelo de Ollama: {e}")
