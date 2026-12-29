"""Tareas recurrentes: chat sin modelo, series, migración y API (reglas: el otro archivo)."""

import sqlite3
import time
from datetime import datetime
from types import SimpleNamespace

import pytest

from core import contract
from core.events import EventBus
from core.tasks import TaskService, TaskStore
from tests.test_server import make_client, make_engine


def ts(*args) -> float:
    return datetime(*args).astimezone().timestamp()


def local(value: float) -> str:
    return datetime.fromtimestamp(value).strftime("%Y-%m-%d %H:%M")


def make_service(store=None):
    persona = SimpleNamespace(lines={})
    return TaskService({}, store or TaskStore(":memory:"), EventBus(), persona)


def drain(queue) -> list[dict]:
    out = []
    while not queue.empty():
        out.append(queue.get_nowait())
    return out


def series(service, freq="daily", time_="09:00", **extra):
    """Una serie ya creada, con el primer vencimiento el 2030-01-07 (lunes) o después."""
    rule = {"freq": freq, "time": time_, **extra}
    return service.add("u", "tomar la pastilla", repeat=rule, due_at=ts(2030, 1, 7, 9, 0))


# ---------------------------------------------------------------------- chat


def test_crear_listar_completar_y_parar_desde_el_chat():
    service = make_service()

    def say(text):
        return "\n".join(service.handle("u", text, private=False, local=True).replies)

    added = say("recuérdame cada día a las 9 tomar la pastilla")
    assert "cada día a las 09:00" in added and "deja de recordarme" in added
    assert "cada día a las 09:00" in say("¿qué tareas tengo?")
    first = service.store.list("u")[0].due_at
    done = say("ya tomé la pastilla")
    [task] = service.store.list("u")
    assert task.due_at > first and "deja de recordarme" in done
    assert "no se repetirá" in say("deja de recordarme tomar la pastilla").lower()
    assert service.store.list("u", status=None) == []


def test_parar_no_borra_tareas_sueltas():
    service = make_service()
    service.add("u", "comprar pan")
    agenda = service.handle("u", "borra el recordatorio de comprar pan", private=False, local=True)
    assert agenda.replies and len(service.store.list("u")) == 1


def test_parar_desde_fuera_no_ve_las_privadas():
    service = make_service()
    rule = {"freq": "daily"}
    service.add("u", "tomar la pastilla", repeat=rule, private=True)
    service.handle("u", "deja de recordarme la pastilla", private=False, local=False, remote=True)
    assert len(service.store.list("u")) == 1


# ---------------------------------------------------------------------- series


def test_al_vencer_avisa_una_vez_y_programa_la_siguiente():
    service = make_service()
    task = series(service)
    events = service.bus.subscribe()
    later = ts(2030, 1, 11, 12, 0)  # Equipo apagado varios días
    [due] = service.store.due_reminders(later)
    text = service.remind(due, now=later)
    assert "cada día" in text
    assert service.store.due_reminders(later) == []
    after = service.store.get(task.id)
    assert local(after.due_at) == "2030-01-12 09:00" and after.remind_at == after.due_at
    assert after.status == "pending" and after.reminded_at is None
    [event] = drain(events)
    assert event["type"] == "reminder.due" and event["data"]["repeat"]["freq"] == "daily"
    assert contract.validate("reminder.due", event["data"]) == []


def test_reinicio_no_duplica_y_un_fallo_al_publicar_se_reintenta(tmp_path):
    path = tmp_path / "meka.db"
    service = make_service(TaskStore(path))
    task = series(service)
    now = ts(2030, 1, 7, 9, 1)

    def boom(*args, **kwargs):
        raise RuntimeError("bus")

    publish, service.bus.publish = service.bus.publish, boom
    with pytest.raises(RuntimeError):
        service.remind(service.store.get(task.id), now=now)
    service.bus.publish = publish
    assert [t.id for t in service.store.due_reminders(now)] == [task.id]

    seen = []  # Al publicar, la siguiente ya está guardada: un corte aquí no repite el aviso
    service.bus.publish = lambda *a, **k: seen.append(len(TaskStore(path).due_reminders(now)))
    service.remind(service.store.get(task.id), now=now)
    assert seen == [0]
    service.store.close()
    assert TaskStore(path).due_reminders(now) == []


def test_posponer_no_mueve_la_serie():
    service = make_service()
    task = series(service)
    now = ts(2030, 1, 7, 9, 0)
    service.remind(service.store.get(task.id), now=now)
    service.store.snooze(task.id, now + 600)
    [due] = service.store.due_reminders(now + 600)
    service.remind(due, now=now + 600)
    after = service.store.get(task.id)
    assert local(after.remind_at) == "2030-01-08 09:00" and after.remind_at == after.due_at


def test_completar_no_termina_la_serie_y_no_salta_dos_veces():
    service = make_service()
    task = series(service)
    events = service.bus.subscribe()
    first = service.act(task.id, "done")  # Adelantada: salta la del día 7
    assert first.status == "pending" and local(first.due_at) == "2030-01-08 09:00"
    again = service.act(task.id, "done")  # Doble pulsación
    assert again.due_at == first.due_at
    assert [e["data"]["status"] for e in drain(events)] == ["pending", "pending"]


def test_completar_tras_el_aviso_no_se_come_la_siguiente():
    service = make_service()
    now = time.time()
    task = service.add("u", "beber agua", repeat={"freq": "daily"})
    due = task.due_at
    service.remind(task, now=due)
    following = service.store.get(task.id).due_at
    service.store._db.execute("UPDATE tasks SET handled_at = ? WHERE id = ?", (now, task.id))
    assert service.act(task.id, "done").due_at == following


def test_borrar_termina_la_serie():
    service = make_service()
    task = series(service)
    service.act(task.id, "delete")
    assert service.store.due_reminders(ts(2031, 1, 1)) == []


# ---------------------------------------------------------------------- migración

OLD_SCHEMA = """
CREATE TABLE tasks (
    id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, due_at REAL,
    remind_at REAL, reminded_at REAL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
    private INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'chat',
    created_at REAL NOT NULL, done_at REAL
);
"""


def test_una_base_antigua_se_migra_sin_perder_nada(tmp_path):
    path = tmp_path / "meka.db"
    db = sqlite3.connect(path)
    db.executescript(OLD_SCHEMA)
    db.execute(
        "INSERT INTO tasks (user_id, title, due_at, private, created_at)"
        " VALUES ('u', 'vieja', 1900000000, 1, 1)"
    )
    db.commit()
    db.close()
    for _ in range(2):  # Idempotente
        store = TaskStore(path)
        [task] = store.list("u")
        assert (task.title, task.due_at, task.private, task.repeat) == (
            "vieja", 1900000000, True, None,
        )  # fmt: skip
        store.close()


def test_una_regla_corrupta_se_lee_como_tarea_suelta():
    service = make_service()
    task = series(service)
    service.store._db.execute("UPDATE tasks SET repeat = 'x{' WHERE id = ?", (task.id,))
    assert service.store.get(task.id).repeat is None


# ---------------------------------------------------------------------- API


def test_api_crea_lista_y_valida(tmp_path):
    with make_client(make_engine(tmp_path)) as client:
        url = "/v1/users/u/tasks"
        rule = {"freq": "weekly", "weekdays": [3, 0, 3], "time": "18:00"}
        made = client.post(url, json={"title": "gimnasio", "repeat": rule}).json()
        assert made["repeat"] == {"freq": "weekly", "time": "18:00", "weekdays": [0, 3]}
        assert made["due_at"] == made["remind_at"] > time.time()
        assert "handled_at" not in made and "user_id" not in made
        plain = client.post(url, json={"title": "pan"}).json()
        assert plain["repeat"] is None
        listed = client.get(url).json()["tasks"]
        assert [t["repeat"] for t in listed] == [made["repeat"], None]
        said = client.post(url, json={"title": "regar", "when": "cada día a las 20"}).json()
        assert said["repeat"] == {"freq": "daily", "time": "20:00"}
        for body in (
            {"title": "x", "repeat": {"freq": "yearly"}},
            {"title": "x", "repeat": {"freq": "daily", "weekdays": [1]}},
            {"title": "x", "repeat": {"freq": "daily", "sobra": 1}},
            {"title": "x", "repeat": {"freq": "daily"}, "remind_at": 1900000000},
        ):
            assert client.post(url, json=body).status_code == 422, body
        done = client.post(f"{url}/{made['id']}", json={"action": "done"}).json()["task"]
        assert done["status"] == "pending" and done["due_at"] > made["due_at"]
