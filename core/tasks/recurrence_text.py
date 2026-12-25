"""Repeticiones dichas en español, sin modelo: «cada día a las 9», «todos los lunes», «de lunes
a viernes», «el día 1 de cada mes». Y cómo se pide pararlas: «deja de recordarme…».

Solo actúa dentro de las órdenes de la agenda (core/tasks/intents.py). Las frases son cerradas
a propósito: «cada vez que», «todos los archivos» o «cada día que pasa» no son repeticiones.
"""

import re
from dataclasses import dataclass
from datetime import datetime

from core.tasks.when import WEEKDAYS, When, _find_time, fold


@dataclass
class Repeating(When):
    """Un `When` sin fecha suelta: trae la regla (core/tasks/recurrence.py)."""

    repeat: dict | None = None


_DAY = r"(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)"
_NOT_OF = r"(?<!\bde )"  # «El menú de todos los días» no es una repetición
_MONTH_DAY = r"(?P<day>\d{1,2}|primero|ultimo\s+dia)"
_MONTHLY = re.compile(
    rf"\b(?:(?:el|cada|todos\s+los)\s+)?(?:dias?\s+)?{_MONTH_DAY}\s+de\s+(?:cada\s+mes|"
    r"todos\s+los\s+meses)\b|"
    rf"{_NOT_OF}\b(?:cada\s+mes|todos\s+los\s+meses)(?:\s+el\s+(?:dia\s+)?(?P<day2>\d{{1,2}})\b)?"
)
_WEEKDAYS = re.compile(
    r"\b(?:(?:cada\s+dia|todos\s+los\s+dias)\s+)?(?:(?:de|desde\s+el)\s+)?lunes\s+a\s+viernes\b|"
    r"\b(?:cada\s+dia|todos\s+los\s+dias)\s+(?:laborables?|habil(?:es)?|entre\s+semana)\b"
)
_WEEKLY = re.compile(
    rf"{_NOT_OF}\b(?:(?:cada\s+semana|todas\s+las\s+semanas)(?:\s+(?:el|los))?|cada|todos\s+los)"
    rf"\s+(?P<days>{_DAY}(?:(?:\s*,\s*|\s+[ye]\s+)(?:(?:el|los|cada)\s+)?{_DAY})*)\b"
)
_EVERY_WEEK = re.compile(rf"{_NOT_OF}\b(?:cada\s+semana|todas\s+las\s+semanas)\b")
_DAILY = re.compile(
    rf"{_NOT_OF}\b(?:cada\s+dia|todos\s+los\s+dias|diariamente|a\s+diario|"
    r"(?:cada|todas\s+las)\s+(?P<part>mananas?|tardes?|noches?))\b"
    r"(?!\s+(?:que|mas|menos)\b)"
)
_PART = re.compile(r"\b(?:por|en)\s+la\s+(manana|tarde|noche)\b")
_PART_HOUR = {"tarde": 17, "noche": 21}
_FILLER = re.compile(
    r"(?:\b(?:hola|oye|meka|hanna|y|por\s+favor|porfa|tambien|ademas)\b|[\s,:¡¿])*"
)
_STOP = re.compile(
    r"\b(?:(?:deja|para)\s+de\s+(?:recordarme|avisarme)|"
    r"no\s+me\s+(?:recuerdes|avises)\s+mas|"
    r"(?:borra|elimina|quita|cancela|deten)\s+(?:el\s+recordatorio|la\s+(?:serie|repeticion)|"
    r"(?:la\s+)?tarea\s+(?:recurrente|repetida)))\b"
    r"(?:\s+(?:de|del|para|que|lo\s+de))?[ \t:]*(?P<what>[^.;?!\n]*)"
)


def _match(folded: str) -> tuple[re.Match, dict] | None:
    """La primera forma que encaje y su regla (aún sin hora)."""
    if match := _MONTHLY.search(folded):
        day = match.group("day") or match.group("day2")
        rule = {"freq": "monthly"}
        if day:
            rule["day"] = 1 if day == "primero" else 31 if day.startswith("ultimo") else int(day)
        return (match, rule) if 1 <= rule.get("day", 1) <= 31 else None
    if match := _WEEKDAYS.search(folded):
        return match, {"freq": "weekdays"}
    if match := _WEEKLY.search(folded):
        names = re.findall(_DAY, match.group("days"))
        days = {
            WEEKDAYS.index(n if n in WEEKDAYS else n.removesuffix("s")) for n in names
        }  # «sábados» → sábado; «lunes» ya está
        return match, {"freq": "weekly", "weekdays": sorted(days)}
    if match := _EVERY_WEEK.search(folded):
        return match, {"freq": "weekly"}
    if match := _DAILY.search(folded):
        return match, {"freq": "daily"}
    return None


def _clock(folded: str, part: str | None):
    """(hora, minuto) o None, con su posición. «Cada noche a las 10» son las 22:00."""
    found, span = _find_time(folded)
    if found is None:
        return None, None
    hour, minute = found
    if part in _PART_HOUR and hour < 12:
        hour += 12
    elif part == "manana" and hour >= 13:
        hour -= 12
    return (hour, minute), span


def find_repeat(text: str, *, morning_hour: int = 9, lead: str = "") -> Repeating | None:
    """La repetición de `text` (con números en cifras), o None. `lead`: lo dicho antes de la
    orden («todos los lunes recuérdame…»), que solo vale si no dice nada más."""
    folded = fold(text)
    spans, part, clock = [], None, None
    found = _match(folded)
    if found:
        match, rule = found
        spans.append(match.span())
        part = (match.groupdict().get("part") or "").removesuffix("s") or None
    else:
        before = fold(lead)
        found = _match(before)
        if not found:
            return None
        match, rule = found
        rest = before[: match.start()] + " " + before[match.end() :]
        part = (match.groupdict().get("part") or "").removesuffix("s") or None
        clock, span = _clock(rest, part)
        if span:
            rest = rest[: span[0]] + rest[span[1] :]
        if not _FILLER.fullmatch(rest):
            return None
    for start, end in spans:  # Lo ya entendido no puede leerse también como hora
        folded = folded[:start] + " " * (end - start) + folded[end:]
    if said := _PART.search(folded):
        part = said.group(1)
        spans.append(said.span())
    here, span = _clock(folded, part)
    if span:
        spans.append(span)
    hour, minute = here or clock or (_PART_HOUR.get(part, morning_hour), 0)
    rule["time"] = f"{hour:02d}:{minute:02d}"
    return Repeating(spans=spans, repeat=rule)


def complete_rule(when: Repeating, now: datetime) -> Repeating:
    """«Cada semana» y «cada mes» sin día: el de hoy."""
    if when.repeat["freq"] == "weekly":
        when.repeat.setdefault("weekdays", [now.weekday()])
    elif when.repeat["freq"] == "monthly":
        when.repeat.setdefault("day", now.day)
    return when


def find_stop(folded: str) -> tuple[tuple[int, int], tuple[int, int]] | None:
    """(posición de la orden, posición de lo que hay que parar), o None."""
    for match in _STOP.finditer(folded):
        start = max(folded.rfind(mark, 0, match.start()) for mark in ".;?!\n") + 1
        if _FILLER.fullmatch(folded[start : match.start()]):
            return match.span(), match.span("what")
    return None
