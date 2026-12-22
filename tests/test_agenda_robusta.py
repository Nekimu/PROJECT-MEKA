"""Fechas absurdas (API o filas ya guardadas) no rompen la agenda ni los demás avisos."""

import logging
import time
from datetime import datetime

import pytest

from core.events import EventBus
from core.tasks import TaskService, TaskStore, describe_when
from core.tasks.proactive import Proactive
from core.tasks.when import parse_when
from tests.test_server import PERSONA

ABSURD = (1.0, -5.0, 1e20, float("inf"), float("-inf"), "mañana")


def agenda(tmp_path):
    bus = EventBus()
    service = TaskService({}, TaskStore(tmp_path / "meka.db"), bus, PERSONA)
    return service, bus


@pytest.mark.parametrize("ts", [*ABSURD, float("nan")])
def test_describe_when_never_raises(ts):
    assert describe_when(ts) == ""


@pytest.mark.parametrize("field", ["due_at", "remind_at"])
@pytest.mark.parametrize("ts", [1.0, 1e20, float("inf"), float("nan")])
def test_service_rejects_absurd_dates(tmp_path, field, ts):
    service, _ = agenda(tmp_path)
    with pytest.raises(ValueError):
        service.add("u", "x", **{field: ts})
    assert service.store.list("u") == []


def test_bad_rows_in_the_database_can_be_listed(tmp_path):
    service, _ = agenda(tmp_path)
    for i, ts in enumerate(ABSURD):
        service.store.add("u", f"mala {i}", due_at=ts, remind_at=ts)
    tasks = service.store.list("u")
    assert "mala 0" in service.summary(tasks)
    assert all(t.due_at is None or t.due_at < 4e9 for t in tasks)


def test_a_broken_reminder_does_not_block_the_others_nor_retry_forever(tmp_path, caplog):
    service, bus = agenda(tmp_path)
    now = time.time()
    service.store.add("u", "rota", remind_at=now - 20)
    service.store.add("u", "buena", remind_at=now - 10)
    events = bus.subscribe()
    remind = service.remind

    def flaky(task, **kwargs):
        if task.title == "rota":
            raise OSError("boom")
        return remind(task, **kwargs)

    service.remind = flaky
    proactive = Proactive({}, service, bus, user="u")
    with caplog.at_level(logging.WARNING):
        for _ in range(10):
            proactive.tick(now)
    titles = []
    while not events.empty():
        event = events.get_nowait()
        if event["type"] == "reminder.due":
            titles.append(event["data"]["title"])
    assert titles == ["buena"]
    assert service.store.due_reminders(now) == []
    assert len([r for r in caplog.records if "aviso" in r.getMessage().lower()
                and r.levelno >= logging.WARNING]) <= 3  # fmt: skip


@pytest.mark.parametrize(
    "text",
    [
        "en 999999999999 dias",
        "en 90000000 horas",
        "el 3 de mayo de 1890",
        "el 3 de mayo de 9999",
    ],
)
def test_absurd_spoken_dates_are_ignored(tmp_path, text):
    assert not parse_when(text, datetime.now().astimezone()).found
    service, _ = agenda(tmp_path)
    reply = service.handle("u", f"recuérdame pagar {text}", private=False, local=True)
    assert reply.replies and service.store.list("u")[0].due_at is None
