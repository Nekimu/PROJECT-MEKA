"""Esquema de los módulos: sistema, avisos, agenda, radar, voz y documentos (T-009)."""

from typing import Annotated, Literal

from pydantic import AfterValidator, BeforeValidator, Field

from core.config_types import Count, Free, Number, Positive, Section, Texts, _hour, as_switch


class Notifications(Section):
    enabled: bool = None
    apps: Texts = None
    blocked: Texts = None
    hide_codes: bool = None
    max_items: Count = None
    interval: Number = None
    replace_window_s: Number = None
    replace_window_other_s: Number = None
    short_body_window_s: Number = None
    short_body_chars: Count = None
    dismiss_window_s: Number = None
    dismiss_short_window_s: Number = None
    messaging_apps: list[str] = None


class System(Section):
    enabled: bool = None
    media: bool = None
    battery: bool = None
    media_interval: Number = None
    battery_interval: Number = None
    idle_interval: Number = None
    notifications: Annotated[Notifications, BeforeValidator(as_switch)] = None


class Focus(Section):
    default_minutes: Positive = None
    max_minutes: Positive = None
    allow_apps: Texts = None
    battery_alert: Annotated[int, Field(ge=0, le=100)] = None


class Tasks(Section):
    enabled: bool = None
    morning_hour: Annotated[int, Field(ge=0, le=23)] = None


class RadarFreeGames(Section):
    enabled: bool = None
    sources: Texts = None
    country: str | None = None
    interval_hours: Number = None
    max_items: Positive = None
    timeout_seconds: Number = None
    max_bytes: Positive = None


class Backup(Section):
    enabled: bool = None
    every_hours: Annotated[float, Field(gt=0)] = None
    keep_daily: Positive = None
    keep_weekly: Count = None
    cloud_dir: str | None = None


class Proactive(Section):
    enabled: bool = None
    check_seconds: Annotated[float, Field(gt=0)] = None
    digest_minutes: Number = None
    startup_minutes: Number = None
    idle_minutes: Number = None
    quiet_hours: (
        Annotated[list[Annotated[str, AfterValidator(_hour)]], Field(min_length=2, max_length=2)]
        | Annotated[list[str], Field(max_length=0)]
        | None
    ) = None
    max_per_day: Count = None
    repeat_hours: Number = None
    notifications: bool = None
    remote: Literal["away", "always", "never"] = None
    away_minutes: Number = None
    desk_clients: Texts = None
    welcome_minutes: Number = None


class STT(Section):
    mode: Literal["auto", "always"] = None
    engine: str = None
    fallback_engine: str | None = None
    model_size: str = None
    device: str = None
    compute_type: str = None
    beam_size: Positive = None
    vad: bool = None
    language: str = None
    unload_after_use: bool = None


class Qwen(Section):
    model_id: str = None
    device: str = None
    ref_audio: str = None
    ref_text: str = None
    language: str = None
    unload_after_use: bool = None
    generation: Free = None


class Piper(Section):
    path: str = None
    model_path: str | None = None
    length_scale: Number = None
    noise_scale: Number = None
    noise_w: Number = None


class TTS(Section):
    enabled: bool = None
    engine: str = None
    fallback_engine: str | None = None
    convert_to_ogg: bool = None
    voice: str = None
    rate: str = None
    pitch: str = None
    qwen: Qwen | None = None
    piper: Piper | None = None


class Agent(Section):
    enabled: bool = None
    model: str = None
    effort: Literal["low", "medium", "high", "xhigh", "max"] = None
    max_turns: Positive = None
    max_budget_usd: Annotated[float, Field(gt=0)] = None
    timeout_seconds: Annotated[float, Field(gt=0)] = None


class Documents(Section):
    max_chars: Count = None
