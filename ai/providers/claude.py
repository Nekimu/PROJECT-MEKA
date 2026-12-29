"""Claude (Anthropic): cerebro en la nube. Requiere ANTHROPIC_API_KEY en .env."""

import base64
import importlib.util
import os

from ai.providers.base import (
    ProviderError,
    ProviderReply,
    RefusalError,
    file_bytes,
    image_bytes,
)
from core.logger import setup_logger

logger = setup_logger("Claude")

# Si un filtro de seguridad rechaza la petición, la API la repite con otro modelo
FALLBACK_BETA = "server-side-fallback-2026-07-01"

# Precio de la caché respecto al token de entrada base (platform.claude.com, «Pricing»,
# diciembre 2026). Solo se usa la caché de 5 minutos
CACHE_WRITE = 1.25
CACHE_READ = 0.1
CACHE_READ_BY_MODEL = (  # Prefijo del modelo → multiplicador de lectura
    (("claude-fable-5-2", "claude-fable-5-1", "claude-mythos-5-2", "claude-mythos-5-1"), 0.025),
    (("claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6", "claude-sonnet-5-5"), 0.05),
)
# Rechazos sin salida que aun así se cobran («Refusals and fallback pricing»)
BILLED_REFUSALS = ("bio", "frontier_llm", "reasoning_extraction")


def _cache_read(model: str) -> float:
    return next((m for p, m in CACHE_READ_BY_MODEL if model.startswith(p)), CACHE_READ)


def _usage(response, model: str) -> ProviderReply:
    """Tokens facturados. Con respaldo del servidor, `usage` solo cuenta el intento final y
    `usage.iterations` trae todos; se suman (estimación al alza)."""
    usage = getattr(response, "usage", None)
    if usage is None:
        return ProviderReply("")
    total = output = 0
    billable = 0.0
    for part in getattr(usage, "iterations", None) or [usage]:
        base = getattr(part, "input_tokens", None) or 0
        write = getattr(part, "cache_creation_input_tokens", None) or 0
        read = getattr(part, "cache_read_input_tokens", None) or 0
        name = getattr(part, "model", None) or getattr(response, "model", None) or model
        total += base + write + read
        billable += base + CACHE_WRITE * write + _cache_read(str(name)) * read
        output += getattr(part, "output_tokens", None) or 0
    return ProviderReply("", total, output, billable_input_tokens=billable)


class ClaudeProvider:
    name = "claude"
    local = False
    capabilities = frozenset({"text", "vision", "pdf"})  # Sin audio nativo

    def __init__(self, settings: dict, client=None):
        self.model = settings.get("model", "claude-opus-5-5")
        self.max_tokens = int(settings.get("max_tokens", 16000))
        # Para charlar basta "low": respuestas rápidas y baratas. Sube a "medium"/"high" si
        # quieres que piense más (documentos largos, tareas complejas).
        self.effort = settings.get("effort", "low")
        self.fallbacks = settings.get("fallbacks", True)
        self._client = client

    @property
    def client(self):
        if self._client is None:
            try:
                import anthropic
            except ImportError as e:
                raise ProviderError(
                    "Falta el SDK de Claude: pip install -r requirements-cloud.txt"
                ) from e
            self._client = anthropic.AsyncAnthropic()  # Lee ANTHROPIC_API_KEY del entorno
        return self._client

    @staticmethod
    def _content(message: dict):
        if not message.get("images") and not message.get("documents"):
            return message["content"]
        blocks = []
        for path in message.get("documents") or []:
            data, mime = file_bytes(path, "application/pdf")
            blocks.append({
                "type": "document",
                "source": {"type": "base64", "media_type": mime,
                           "data": base64.standard_b64encode(data).decode()},
            })  # fmt: skip
        for path in message.get("images") or []:
            data, mime = image_bytes(path)
            blocks.append({
                "type": "image",
                "source": {"type": "base64", "media_type": mime,
                           "data": base64.standard_b64encode(data).decode()},
            })  # fmt: skip
        blocks.append({"type": "text", "text": message["content"]})
        return blocks

    async def chat(
        self, system: str, messages: list[dict], *, vision: bool = False
    ) -> ProviderReply:
        request = {
            "model": self.model,
            "max_tokens": self.max_tokens,
            "system": system,
            "messages": [{"role": m["role"], "content": self._content(m)} for m in messages],
            "output_config": {"effort": self.effort},
            "cache_control": {"type": "ephemeral"},  # Reutiliza el prompt del personaje
        }
        try:
            if self.fallbacks:
                response = await self.client.beta.messages.create(
                    **request, betas=[FALLBACK_BETA], fallbacks="default"
                )
            else:
                response = await self.client.messages.create(**request)
        except ProviderError:
            raise
        except Exception as e:
            raise ProviderError(f"Claude: {e}") from e

        if response.stop_reason == "refusal":
            category = getattr(response.stop_details, "category", None)
            used = _usage(response, self.model)
            billed = category in BILLED_REFUSALS or bool(used.output_tokens)
            raise RefusalError(
                f"Claude declinó responder (categoría: {category})",
                usage=used if billed else None,
            )
        if response.stop_reason == "max_tokens":
            logger.warning("La respuesta de Claude se cortó por max_tokens")
        reply = _usage(response, self.model)
        reply.text = "".join(b.text for b in response.content if b.type == "text").strip()
        return reply

    def check_health(self) -> bool:
        if importlib.util.find_spec("anthropic") is None:
            logger.critical("Falta el SDK de Claude: pip install -r requirements-cloud.txt")
            return False
        if not (os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN")):
            logger.warning("No hay ANTHROPIC_API_KEY en .env: Claude no podrá responder")
            return False
        return True

    def unload(self):
        pass  # Nada que liberar: el modelo vive en la nube
