"""Esquema de `config.yml` (y `config_local.yml`), usado por `core/config_check.py` (T-009).

Aquí: la raíz, el servidor, las manos y los canales. Una clave nueva en `config.yml` hay que
añadirla al esquema (hay un test que lo exige).
"""

from typing import Annotated

from pydantic import AfterValidator, BeforeValidator, Field

from core.config_schema_ai import AI, Cloud, Memory, Sessions
from core.config_schema_modules import (
    STT,
    TTS,
    Agent,
    Backup,
    Documents,
    Focus,
    Proactive,
    RadarFreeGames,
    System,
    Tasks,
)
from core.config_types import (
    Count,
    Number,
    Port,
    Positive,
    Section,
    Texts,
    _log_level,
    _sandbox,
    as_switch,
)

# Claves de seguridad o privacidad: con un valor inválido el Core no arranca. «*» = cualquiera
SECURITY_PATHS = (
    "server",
    "telegram",
    "hands",
    "agent",
    "ai.privacy",
    "ai.local_only",
    "ai.providers.*.local",
    "memory.semantic.local",
    "cloud.budget",
    "system.notifications",
    "backup",
)


class LogFile(Section):
    enabled: bool = None
    max_mb: Annotated[float, Field(gt=0)] = None
    backups: Positive = None


class App(Section):
    name: str = None
    log_level: Annotated[str, AfterValidator(_log_level)] = None
    log_conversations: bool = None
    log_file: Annotated[LogFile, BeforeValidator(as_switch)] | None = None


class Limits(Section):
    max_json_kb: Positive = None
    max_pending_confirmations: Positive = None
    rate_per_min_full: Positive = None
    rate_per_min_remote: Positive = None


class Server(Section):
    host: str = None
    port: Port = None
    url: str | None = None
    token: str | None = None
    remote_token: str | None = None
    allowed_origins: Texts = None
    strict_origins: bool = None
    allow_query_token: bool = None
    allowed_hosts: Texts = None
    max_upload_mb: Positive = None
    limits: Limits | None = None
    broadcast_messages: bool = None
    confirm_timeout_seconds: Number = None
    audio_ttl_seconds: Number = None


class Paths(Section):
    memory_db: str = None
    temp_dir: str = None
    hands_dir: str = None


class Folder(Section):
    path: str | None = None
    private: bool = None
    writable: bool = None


def _as_folder(value):
    """Una carpeta puede ser solo su ruta."""
    if value is None:
        return {}
    return {"path": value} if isinstance(value, str) else value


class Hands(Section):
    enabled: bool = None
    folders: dict[str, Annotated[Folder, BeforeValidator(_as_folder)]] | None = None
    restore_keep: Count = None
    sandbox: Annotated[str, AfterValidator(_sandbox)] = None
    block_executables: bool = None
    deny: Texts = None
    max_read_chars: Count = None
    max_results: Count = None
    max_scanned_files: Count = None
    max_write_chars: Count = None


class Telegram(Section):
    enabled: bool = None
    token: str | None = None
    allowed_user_ids: str | list[int | str] | None = None
    request_timeout: Number = None
    drop_pending_updates: bool = None
    typing_delay: Number = None
    allow_everyone: bool = None
    alerts: bool = None
    with_core: bool = None
    stickers: list[str | None] | None = None
    gifs: list[str | None] | None = None


class MCP(Section):
    session: str | None = None
    user: str | int | None = None


class Config(Section):
    persona: str | None = None
    app: App = None
    server: Server = None
    paths: Paths = None
    memory: Memory = None
    sessions: Sessions = None
    ai: AI = None
    cloud: Cloud | None = None
    system: System | None = None
    focus: Focus | None = None
    tasks: Tasks | None = None
    radar_free_games: RadarFreeGames | None = None
    proactive: Proactive | None = None
    hands: Hands | None = None
    agent: Agent | None = None
    backup: Backup | None = None
    stt: STT = None
    tts: TTS = None
    documents: Documents = None
    telegram: Telegram = None
    mcp: MCP = None
