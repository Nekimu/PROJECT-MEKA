"""Esquema de `memory`, `sessions`, `ai` y `cloud` (T-009)."""

from typing import Annotated, Any, ClassVar, Literal

from pydantic import AfterValidator

from core.config_types import (
    Capabilities,
    Count,
    Free,
    KeepAlive,
    MaybeProvider,
    Number,
    Positive,
    ProviderName,
    Ratio,
    Section,
    _regex,
)


class Semantic(Section):
    enabled: bool = None
    model: str = None
    keep_alive: KeepAlive = None
    local: bool = None
    base_url: str = None
    min_similarity: Ratio = None
    auto_recall_similarity: Ratio = None
    query_prefix: str = None
    document_prefix: str = None


class Memory(Section):
    remember_pattern: Annotated[str, AfterValidator(_regex)] | None = None
    recall_triggers: list[str] = None
    search_limit: Count = None
    persist_history: bool = None
    semantic: Semantic | None = None


class Sessions(Section):
    max_age_days: Count = None


class Routing(Section):
    chat: MaybeProvider = None
    vision: MaybeProvider = None
    document: MaybeProvider = None


class Privacy(Section):
    provider: MaybeProvider = None
    documents: bool = None
    images: bool = None
    detect_sensitive: bool = None
    audio_to_cloud: bool = None


class Ollama(Section):
    model: str = None
    auto_catalog: list[dict[str, Any]] | None = None
    auto_state: str | None = None
    base_url: str | None = None
    local: bool = None
    temperature: Number = None
    keep_alive: KeepAlive = None
    thinking: bool | Literal["low", "medium", "high"] | None = None
    options: Free = None
    vision_options: Free = None
    capabilities: Capabilities = None


class Claude(Section):
    model: str = None
    effort: Literal["low", "medium", "high", "xhigh", "max"] = None
    max_tokens: Positive = None
    fallbacks: bool = None
    capabilities: Capabilities = None


class Gemini(Section):
    model: str = None
    temperature: Number = None
    max_output_tokens: Positive = None
    capabilities: Capabilities = None


class OpenAICompat(Section):
    base_url: str = None
    model: str = None
    local: bool = None
    temperature: Number = None
    max_tokens: Positive = None
    thinking: bool | None = None
    api_key_env: str | None = None
    timeout: Number = None
    capabilities: Capabilities = None


class Providers(Section):
    free_names: ClassVar[bool] = (
        True  # Otros nombres no avisan, salvo que parezcan una errata de estos
    )

    ollama: Ollama | None = None
    claude: Claude | None = None
    gemini: Gemini | None = None
    openai_compat: OpenAICompat | None = None


class AI(Section):
    provider: ProviderName = None
    vision_provider: MaybeProvider = None
    fallback_provider: MaybeProvider = None
    local_only: bool = None
    ollama_autostart: bool = None
    history_size: Count = None
    routing: Routing | None = None
    privacy: Privacy | None = None
    providers: Providers | None = None


class Price(Section):
    input_per_mtok: Number | None = None
    output_per_mtok: Number | None = None


class Budget(Section):
    monthly_usd: Number | None = None
    warn_at: Ratio | None = None
    prices: dict[str, Price] | None = None


class Cloud(Section):
    budget: Budget | None = None
