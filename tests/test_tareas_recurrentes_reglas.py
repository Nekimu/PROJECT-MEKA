"""Tareas recurrentes: reglas de fechas y frases en español (sin modelo)."""

from datetime import datetime, timedelta, tzinfo

import pytest

from core.tasks.intents import understand
from core.tasks.recurrence import describe_repeat, next_after, normalize

NOW = datetime(2026, 11, 14, 19, 40).astimezone()  # Sábado por la tarde


def ts(*args) -> float:
    return datetime(*args).astimezone().timestamp()


def local(value: float) -> str:
    return datetime.fromtimestamp(value).strftime("%Y-%m-%d %H:%M")


# ---------------------------------------------------------------------- reglas


def steps(rule, start, count):
    out = [start]
    for _ in range(count):
        out.append(next_after(rule, out[-1]))
    return [local(v) for v in out[1:]]


def test_reglas_basicas():
    daily = {"freq": "daily", "time": "09:00"}
    assert steps(daily, ts(2026, 12, 31, 9, 0), 2) == ["2027-01-01 09:00", "2027-01-02 09:00"]
    work = {"freq": "weekdays", "time": "08:30"}  # El 2027-01-01 es viernes
    assert steps(work, ts(2027, 1, 1, 8, 30), 2) == ["2027-01-04 08:30", "2027-01-05 08:30"]
    weekly = {"freq": "weekly", "weekdays": [0, 3], "time": "18:00"}
    assert steps(weekly, ts(2027, 1, 4, 12, 0), 3) == [
        "2027-01-04 18:00", "2027-01-07 18:00", "2027-01-11 18:00",
    ]  # fmt: skip


def test_mensual_conserva_el_dia_pedido():
    rule = {"freq": "monthly", "day": 31, "time": "09:00"}
    assert steps(rule, ts(2027, 1, 1, 0, 0), 4) == [
        "2027-01-31 09:00", "2027-02-28 09:00", "2027-03-31 09:00", "2027-04-30 09:00",
    ]  # fmt: skip
    assert steps(rule, ts(2028, 2, 1, 0, 0), 1) == ["2028-02-29 09:00"]


class Verano(tzinfo):
    """UTC+1 en invierno y UTC+2 del 28 de marzo al 31 de octubre de 2027."""

    def utcoffset(self, moment):
        return timedelta(hours=1) + self.dst(moment)

    def dst(self, moment):
        summer = datetime(2027, 3, 28, 2) <= moment.replace(tzinfo=None) < datetime(2027, 10, 31, 3)
        return timedelta(hours=1 if summer else 0)

    def tzname(self, moment):
        return "prueba"


def test_el_cambio_de_hora_conserva_la_hora_de_reloj():
    tz, rule = Verano(), {"freq": "daily", "time": "09:00"}
    before = datetime(2027, 3, 27, 9, 0, tzinfo=tz).timestamp()
    after = next_after(rule, before, tz=tz)
    assert after - before == 23 * 3600
    assert datetime.fromtimestamp(after, tz).strftime("%d %H:%M") == "28 09:00"


@pytest.mark.parametrize(
    "rule",
    [
        {"freq": "yearly"},
        {"freq": "daily", "time": "25:00"},
        {"freq": "daily", "weekdays": [1]},
        {"freq": "weekly", "weekdays": [7]},
        {"freq": "weekly", "weekdays": []},
        {"freq": "monthly", "day": 0},
        {"freq": "weekly", "day": 3},
    ],
)
def test_reglas_no_validas(rule):
    with pytest.raises(ValueError):
        normalize(rule, anchor=None, now=NOW, morning_hour=9)


def test_la_regla_se_completa_y_se_describe():
    rule = normalize({"freq": "weekly"}, anchor=None, now=NOW, morning_hour=9)
    assert rule == {"freq": "weekly", "time": "09:00", "weekdays": [5]}
    assert describe_repeat(rule) == "cada sábado a las 09:00"
    two = {"freq": "weekly", "weekdays": [0, 3], "time": "18:00"}
    assert describe_repeat(two) == "cada lunes y jueves a las 18:00"
    assert describe_repeat({"freq": "monthly", "day": 1, "time": "09:00"}) == (
        "el día 1 de cada mes a las 09:00"
    )


# ---------------------------------------------------------------------- chat

DAILY = {"freq": "daily"}


@pytest.mark.parametrize(
    ("text", "title", "rule"),
    [
        ("recuérdame cada día a las 9 tomar la pastilla", "tomar la pastilla", {**DAILY, "time": "09:00"}),
        ("recuérdame tomar la pastilla todos los días", "tomar la pastilla", {**DAILY, "time": "09:00"}),
        ("cada día a las 9 recuérdame tomar la pastilla", "tomar la pastilla", {**DAILY, "time": "09:00"}),
        ("recuérdame cada noche a las 10 cerrar la llave", "cerrar la llave", {**DAILY, "time": "22:00"}),
        ("recuérdame cada mañana a las 7 estirar", "estirar", {**DAILY, "time": "07:00"}),
        ("recuérdame todos los lunes sacar la basura", "sacar la basura", {"freq": "weekly", "weekdays": [0], "time": "09:00"}),
        ("todos los sábados recuérdame regar a las 20", "regar", {"freq": "weekly", "weekdays": [5], "time": "20:00"}),
        ("recuérdame cada lunes y jueves a las 18 ir al gimnasio", "ir al gimnasio", {"freq": "weekly", "weekdays": [0, 3], "time": "18:00"}),
        ("recuérdame de lunes a viernes a las 8 fichar", "fichar", {"freq": "weekdays", "time": "08:00"}),
        ("recuérdame el día 1 de cada mes pagar el alquiler", "pagar el alquiler", {"freq": "monthly", "day": 1, "time": "09:00"}),
        ("recuérdame cada mes el día 5 mirar el banco", "mirar el banco", {"freq": "monthly", "day": 5, "time": "09:00"}),
        ("apunta pagar la cuota el treinta y uno de cada mes", "pagar la cuota", {"freq": "monthly", "day": 31, "time": "09:00"}),
    ],
)  # fmt: skip
def test_repeticiones_desde_el_chat(text, title, rule):
    [(found, when)] = understand(text, NOW).add
    assert found == title
    assert when.repeat == rule


@pytest.mark.parametrize(
    "text",
    [
        "recuérdame cada vez que salga cerrar con llave",
        "recuérdame ordenar todos los archivos",
        "apunta llamar a cada uno de los clientes",
        "apunta revisar el menú de todos los días",
        "apunta revisar el gasto de cada mes",
        "recuérdame que cada día que pasa cuenta",
        "recuérdame pagar la luz el viernes",
        "voy al gimnasio todos los lunes, recuérdame llevar agua mañana",
    ],
)
def test_sin_falsos_positivos(text):
    request = understand(text, NOW)
    assert request.add and all(getattr(w, "repeat", None) is None for _, w in request.add)
    assert request.stop is None
