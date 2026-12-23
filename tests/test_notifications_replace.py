"""Reemplazo de notificaciones (T-102): WhatsApp cambia su toast por otro con otra ID."""

import asyncio
import logging
import re
import time

from core import contract
from tests.test_notifications import drain, make_inbox, note

# ---------------------------------------------------------------------- reemplazos (T-102)


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def make_replacing(*items, **cfg):
    monitor, source, events = make_inbox(*items, **cfg)
    clock = Clock()
    monitor.replacements.clock = clock
    asyncio.run(monitor.refresh_notifications())  # Primera lectura: silenciosa
    drain(events)
    return monitor, source, events, clock


def swap(source, old_id, new_id, **kw):
    source.items = [i for i in source.items if i["id"] != old_id]
    source.items.append(note(new_id, **kw))


def test_replacement_in_same_read_is_one_silent_notification():
    monitor, source, events, _ = make_replacing(note(1, time=10.0))
    swap(source, 1, 2, time=50.0)
    added, removed = asyncio.run(monitor.refresh_notifications())
    assert (added, removed) == ([2], [])
    (event,) = drain(events)
    assert event["type"] == "system.notification"
    assert event["data"]["replaces"] == 1 and event["data"]["silent"] is True
    assert event["data"]["time"] == 10.0  # Conserva la hora de la original
    assert contract.validate(event["type"], event["data"]) == []


def test_replacement_split_between_two_reads():
    monitor, source, events, clock = make_replacing(note(1, time=10.0))
    source.items = []
    asyncio.run(monitor.refresh_notifications())
    assert drain(events) == [{"type": "system.notification_removed", "data": {"id": 1}}]
    clock.now += 5
    source.items = [note(2, time=60.0)]
    asyncio.run(monitor.refresh_notifications())
    (event,) = drain(events)
    assert event["data"]["replaces"] == 1 and event["data"]["silent"] is True


def test_different_content_or_expired_window_is_a_new_notification():
    monitor, source, events, clock = make_replacing(note(1, time=10.0))
    swap(source, 1, 2, body="Otro mensaje distinto", time=20.0)
    asyncio.run(monitor.refresh_notifications())
    kinds = [(e["type"], "replaces" in e["data"]) for e in drain(events)]
    assert kinds == [("system.notification", False), ("system.notification_removed", False)]

    swap(source, 2, 3, body="Otro mensaje distinto", time=30.0)
    source.items = []
    asyncio.run(monitor.refresh_notifications())
    drain(events)
    clock.now += 601  # Fuera de la ventana de mensajería
    source.items = [note(4, body="Otro mensaje distinto", time=700.0)]
    asyncio.run(monitor.refresh_notifications())
    (event,) = drain(events)
    assert "replaces" not in event["data"] and event["data"]["time"] == 700.0


def test_other_apps_use_the_short_window():
    monitor, source, events, clock = make_replacing(note(1, app="Outlook", time=10.0))
    source.items = []
    asyncio.run(monitor.refresh_notifications())
    drain(events)
    clock.now += 16
    source.items = [note(2, app="Outlook", time=50.0)]
    asyncio.run(monitor.refresh_notifications())
    assert "replaces" not in drain(events)[0]["data"]


def test_actions_on_old_id_reach_the_replacement():
    monitor, source, events, _ = make_replacing(note(1, time=10.0))
    swap(source, 1, 2, time=50.0)
    asyncio.run(monitor.refresh_notifications())
    swap(source, 2, 3, time=90.0)  # Segunda vez: cadena 1 → 2 → 3
    asyncio.run(monitor.refresh_notifications())
    drain(events)
    assert asyncio.run(monitor.notification_action(1, "open")) is True
    assert asyncio.run(monitor.notification_action(1, "dismiss")) is True
    assert source.dismissed == [3]


def test_dismissed_content_is_suppressed_then_allowed_again():
    monitor, source, events, clock = make_replacing(note(1, time=10.0))
    asyncio.run(monitor.notification_action(1, "dismiss"))
    drain(events)
    clock.now += 60
    source.items = [note(2, time=80.0)]  # WhatsApp lo vuelve a poner idéntico
    assert asyncio.run(monitor.refresh_notifications()) == ([], [])
    assert drain(events) == [] and monitor.notifications() == []
    clock.now += 1800
    source.items.append(note(3, body="Otra cosa", time=90.0))
    asyncio.run(monitor.refresh_notifications())
    assert [e["data"]["id"] for e in drain(events)] == [3]


def test_replacement_is_not_counted_by_proactive_welcome_or_focus():
    from core.focus import FocusMode

    monitor, source, _, _ = make_replacing(note(1, time=10.0))
    focus = FocusMode({"focus": {}}, monitor.bus)
    swap(source, 1, 2, time=5000.0)

    async def run():
        await focus.start(5)
        await monitor.refresh_notifications()
        return focus.stop()

    assert asyncio.run(run())["notifications"] == 0  # No cuenta como nueva
    assert [n["time"] for n in monitor.notifications()] == [10.0]  # since=100 no la ve nueva


def test_fingerprint_ignores_urls_spaces_and_case_and_is_a_hash():
    tracker = monitor_tracker()
    a = note(1, body="Mira  https://x.com/a   ESTO")
    b = note(2, body="mira esto")
    assert tracker.fingerprint(a) == tracker.fingerprint(b)
    assert "mira" not in tracker.fingerprint(a)
    assert tracker.fingerprint(note(3, title=None, body=None)) == ""


def monitor_tracker():
    from core.system.replacement import ReplacementTracker

    return ReplacementTracker()


def test_replacement_beyond_the_cap_still_withdraws_the_old_one():
    """El reemplazo hereda la hora antigua: si cae fuera de `max_items`, la vieja no puede
    quedarse como fantasma en los clientes."""
    monitor, source, events, _ = make_replacing(
        note(1, time=10.0), note(2, app="Otra", body="x", time=20.0), max_items=2
    )
    source.items = [i for i in source.items if i["id"] != 1]
    source.items += [note(3, time=50.0), note(4, app="Otra", body="y", time=30.0)]
    added, removed = asyncio.run(monitor.refresh_notifications())
    assert (added, removed) == ([4], [1])
    events = drain(events)
    assert {"type": "system.notification_removed", "data": {"id": 1}} in events
    assert [n["id"] for n in monitor.notifications()] == [4, 2]


# ---------------------------------------------------------------- refrescos tras una ausencia


def test_old_toast_reposted_after_long_absence_is_silent():
    monitor, source, events, clock = make_replacing(note(1, time=10.0))
    source.items = []
    asyncio.run(monitor.refresh_notifications())
    drain(events)
    clock.now += 3600
    source.items = [note(2, time=10.0)]  # Mismo contenido y la misma creation_time: es el de antes
    asyncio.run(monitor.refresh_notifications())
    (event,) = drain(events)
    assert event["data"]["replaces"] == 1 and event["data"]["silent"] is True


def test_identical_but_newer_message_after_absence_still_sounds():
    monitor, source, events, clock = make_replacing(note(1, time=10.0))
    source.items = []
    asyncio.run(monitor.refresh_notifications())
    drain(events)
    clock.now += 3600
    source.items = [note(2, time=10.5)]
    asyncio.run(monitor.refresh_notifications())
    (event,) = drain(events)
    assert event["data"]["id"] == 2 and "silent" not in event["data"]


def test_traces_carry_only_metadata(caplog):
    logger = logging.getLogger("meka.System")
    logger.addHandler(caplog.handler)
    level = logger.level
    logger.setLevel(logging.DEBUG)
    try:
        now = time.time()
        monitor, source, _, _ = make_replacing(note(1, title="Ana", body="secreto", time=now))
        source.items.append(note(2, title="Beto", body="privado", time=now - 120))
        asyncio.run(monitor.refresh_notifications())
        swap(source, 1, 3, title="Ana", body="secreto", time=now)
        asyncio.run(monitor.refresh_notifications())
        source.items = []
        asyncio.run(monitor.refresh_notifications())
    finally:
        logger.removeHandler(caplog.handler)
        logger.setLevel(level)
    lines = [r.getMessage() for r in caplog.records if r.levelno == logging.DEBUG]
    text = "\n".join(lines)
    assert re.search(r"nueva id=2 app=WhatsApp replaces=None silent=False age_s=12\d", text)
    assert re.search(r"reemplazo id=3 app=WhatsApp replaces=1 silent=True age_s=\d", text)
    assert re.search(r"quitada id=3 app=WhatsApp", text)
    for content in ("Ana", "Beto", "secreto", "privado"):
        assert content not in text
