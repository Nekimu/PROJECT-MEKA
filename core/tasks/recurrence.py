"""Reglas de repetición de las tareas: validarlas, calcular la siguiente y decirlas.

Una regla es un dict guardado como JSON (y así sale por la API):

- `freq`: daily | weekdays (lunes a viernes) | weekly | monthly
- `time`: "HH:MM", hora de reloj local (el cambio de hora no la mueve)
- `weekdays`: solo en weekly, de 0 (lunes) a 6 (domingo)
- `day`: solo en monthly, de 1 a 31; si el mes no llega, el último (sin perder el número)
"""

import calendar
import re
from datetime import date, datetime, timedelta, tzinfo

FREQUENCIES = ("daily", "weekdays", "weekly", "monthly")
DAY_NAMES = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
_HHMM = re.compile(r"([01]?\d|2[0-3]):([0-5]\d)")


def normalize(rule: dict, *, anchor: datetime | None, now: datetime, morning_hour: int) -> dict:
    """La regla completa y ordenada, o ValueError. `anchor`: la fecha que se dio al crearla, de
    la que salen la hora, el día de la semana o el del mes si la regla no los trae."""
    freq = rule.get("freq")
    if freq not in FREQUENCIES:
        raise ValueError(f"Repetición no válida: {freq!r}. Usa: {', '.join(FREQUENCIES)}")
    for name, only in (("weekdays", "weekly"), ("day", "monthly")):
        if rule.get(name) is not None and freq != only:
            raise ValueError(f"`{name}` solo vale con freq={only}")
    clock = rule.get("time")
    if clock is None:  # 00:00 y 23:59 son «todo el día»: se avisa por la mañana
        timed = anchor is not None and (anchor.hour, anchor.minute) not in ((0, 0), (23, 59))
        clock = f"{anchor:%H:%M}" if timed else f"{morning_hour:02d}:00"
    match = _HHMM.fullmatch(str(clock))
    if not match:
        raise ValueError(f"Hora no válida: {clock!r} (usa HH:MM)")
    clean = {"freq": freq, "time": f"{int(match.group(1)):02d}:{match.group(2)}"}
    start = anchor or now
    if freq == "weekly":
        days = rule.get("weekdays")
        days = [start.weekday()] if days is None else days
        if not days or any(type(d) is not int or not 0 <= d <= 6 for d in days):
            raise ValueError("`weekdays` son números de 0 (lunes) a 6 (domingo)")
        clean["weekdays"] = sorted(set(days))
    if freq == "monthly":
        day = rule.get("day")
        day = start.day if day is None else day
        if type(day) is not int or not 1 <= day <= 31:
            raise ValueError("`day` va de 1 a 31")
        clean["day"] = day
    return clean


def _falls_on(rule: dict, day: date) -> bool:
    freq = rule["freq"]
    if freq == "weekdays":
        return day.weekday() < 5
    if freq == "weekly":
        return day.weekday() in rule["weekdays"]
    if freq == "monthly":
        return day.day == min(rule["day"], calendar.monthrange(day.year, day.month)[1])
    return True


def next_after(rule: dict, after: float, *, tz: tzinfo | None = None) -> float:
    """La primera ocurrencia estrictamente posterior a `after` (epoch). `tz`: la del equipo."""
    start = datetime.fromtimestamp(after, tz).date()
    hour, minute = (int(part) for part in rule["time"].split(":"))
    for ahead in range(70):  # La mensual tarda como mucho dos meses
        day = start + timedelta(days=ahead)
        if not _falls_on(rule, day):
            continue
        moment = datetime(day.year, day.month, day.day, hour, minute, tzinfo=tz)
        ts = moment.timestamp()  # Sin tz: hora local con el desfase de ESE día
        if ts > after:
            return ts
    raise ValueError("La repetición no tiene siguiente fecha")


def describe_repeat(rule: dict) -> str:
    """«cada lunes y jueves a las 18:00»."""
    freq = rule["freq"]
    if freq == "daily":
        text = "cada día"
    elif freq == "weekdays":
        text = "de lunes a viernes"
    elif freq == "monthly":
        text = f"el día {rule['day']} de cada mes"
    else:
        names = [DAY_NAMES[d] for d in rule["weekdays"]]
        joined = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " y " + names[-1]
        text = f"cada {joined}"
    return f"{text} a las {rule['time']}"


def first_due(
    rule: dict, due_at: float | None, *, morning_hour: int, now: datetime | None = None
) -> tuple[dict, float]:
    """(regla completa, primer vencimiento) de una serie nueva. `due_at`: desde cuándo."""
    now = now or datetime.now().astimezone()
    anchor = None if due_at is None else datetime.fromtimestamp(due_at).astimezone()
    rule = normalize(rule, anchor=anchor, now=now, morning_hour=morning_hour)
    start = now.timestamp()
    if anchor is not None:  # Desde ese día, si aún no llegó
        start = max(start, datetime(anchor.year, anchor.month, anchor.day).timestamp() - 1)
    return rule, next_after(rule, start)
