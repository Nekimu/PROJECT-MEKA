"""Agenda de MEKA: tareas y recordatorios que el usuario pide hablando (fase 4, productividad).

`TaskService` une el almacén (store.py), lo que el usuario pide (intents.py) y las frases del
personaje. El chat lo usa antes de preguntar al cerebro: crear, consultar o completar tareas es
**determinista** (no depende de que el modelo lo entienda) y el cerebro recibe la agenda real
como contexto, para que no invente tareas. Los avisos los da `core/tasks/proactive.py`.

Una tarea puede repetirse (core/tasks/recurrence.py): completarla no la termina, borrarla sí.

Eventos: `task.changed {id, status, action}` y `reminder.due {id, title, text, due?}`.
"""

import time
from dataclasses import dataclass, field
from datetime import datetime

from core import caller
from core.events import EventBus
from core.logger import setup_logger
from core.tasks.intents import best_match, understand
from core.tasks.lines import DEFAULT_LINES
from core.tasks.recurrence import describe_repeat, first_due
from core.tasks.recurrence_text import find_repeat
from core.tasks.series import SeriesMixin
from core.tasks.store import Task, TaskStore
from core.tasks.when import numbers_as_digits, parse_when, valid_ts

__all__ = ["Agenda", "Task", "TaskService", "TaskStore", "describe_when"]

logger = setup_logger("Tasks")

WEEKDAYS = ("lun", "mar", "mié", "jue", "vie", "sáb", "dom")
MONTHS = ("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")
ACTIONS = ("done", "reopen", "snooze", "delete")


def describe_when(ts: float | None, now: datetime | None = None, *, deadline=False) -> str:
    """«hoy a las 17:00», «mañana», «vie 20 nov a las 10:30». Vacío si no hay fecha o es
    absurda (una fila vieja de la base no puede romper la lista ni los avisos)."""
    if not valid_ts(ts):
        return ""
    now = now or datetime.now().astimezone()
    moment = datetime.fromtimestamp(ts).astimezone(now.tzinfo)
    days = (moment.date() - now.date()).days
    if (moment.hour, moment.minute) == (0, 0) and deadline:  # «Antes del 15»
        return "antes de mañana" if days == 1 else f"antes del {_day(moment, now, bare=True)}"
    day = _day(moment, now)
    if (moment.hour, moment.minute) == (23, 59):  # Todo el día
        return day
    return f"{day} a las {moment:%H:%M}" if days else f"hoy a las {moment:%H:%M}"


def _day(moment: datetime, now: datetime, *, bare=False) -> str:
    days = (moment.date() - now.date()).days
    if not bare and days == 0:
        return "hoy"
    if not bare and days == 1:
        return "mañana"
    return f"{WEEKDAYS[moment.weekday()]} {moment.day} {MONTHS[moment.month - 1]}"


@dataclass
class Agenda:
    """Lo que el chat hizo con la agenda: frases para el usuario y contexto para el cerebro."""

    replies: list[str] = field(default_factory=list)
    context: str = ""
    private: bool = False  # Las frases o el contexto llevan alguna tarea privada


class TaskService(SeriesMixin):
    def __init__(self, config: dict, store: TaskStore, bus: EventBus, persona):
        cfg = config.get("tasks") or {}
        self.enabled = bool(cfg.get("enabled", True))
        self.morning_hour = int(cfg.get("morning_hour", 9))
        self.store = store
        self.bus = bus
        self.persona = persona
        self.confirmations = None  # Lo pone el motor: parar una serie desde fuera pide permiso
        self._waiting: set = set()  # Permisos pedidos desde el chat, aún sin respuesta

    def line(self, key: str, **values) -> str:
        if key in self.persona.lines:
            return self.persona.line(key, **values)
        return DEFAULT_LINES[key].format(**values)

    def _changed(self, task: Task, action: str):
        self.bus.publish("task.changed", id=task.id, status=task.status, action=action)

    # ------------------------------------------------------------------ desde el chat

    def handle(
        self, user, text: str, *, private: bool, local: bool, remote: bool = False
    ) -> Agenda:
        """Crea, completa o lista tareas según lo que se dijo. `local`: el cerebro que leerá el
        contexto es local (solo entonces puede ver las tareas privadas)."""
        # Lo privado se muestra si lo lee un cerebro local o la charla es privada, pero nunca si
        # la respuesta sale del equipo (`remote`: Telegram, MCP). Crear sigue respetando `private`.
        show_private = (local or private) and not remote
        agenda = Agenda()
        if not self.enabled:
            return agenda
        now = datetime.now().astimezone()
        request = understand(text, now, morning_hour=self.morning_hour)
        if not request.any:
            return agenda
        notes = []
        who = caller.current()  # A un cliente sin permiso, la agenda no se le toca ni enseña
        may_read, may_write = who.has("tareas:leer"), who.has("tareas:escribir")
        add, done, show, stop = request.add, request.done, request.show, request.stop
        if (add or done or stop is not None) and not may_write:
            add, done, stop = [], None, None
            agenda.replies.append(self.line("task_no_write"))
            notes.append("No se apuntó ni se marcó ninguna tarea (sin permiso): no digas que sí.")
        if done and not may_read:  # Buscar por título ya sería leer la agenda
            done = None
            agenda.replies.append(self.line("task_no_read_done"))
            notes.append("No se marcó ninguna tarea (sin permiso para verlas): no digas que sí.")
        if stop is not None and not may_read:
            stop = None
            agenda.replies.append(self.line("task_no_read"))
            notes.append("No se paró ninguna repetición (sin permiso): no digas que sí.")
        if show and not may_read:
            show = False
            agenda.replies.append(self.line("task_no_read"))
            notes.append("No tienes permiso para ver su agenda: no la inventes.")
        for title, when in add:
            task = self.add(user, title, when=when, private=private)
            agenda.private |= task.private
            agenda.replies.append(self.line("task_added", title=task.title, when=self._when(task)))
            if task.repeat:
                agenda.replies.append(self.line("task_repeat_hint", title=task.title))
            notes.append(f"Se acaba de apuntar «{task.title}»{self._when(task)}.")
        if done:
            pending = self.store.list(user, include_private=show_private)
            task_id = best_match(done, {t.id: t.title for t in pending})
            if task_id is None:
                agenda.replies.append(self.line("task_done_unknown"))
            else:
                task = self.complete(task_id)
                agenda.private |= task.private
                if task.repeat:
                    values = {"title": task.title, "when": self._when(task)}
                    agenda.replies.append(self.line("task_done_repeat", **values))
                    notes.append(f"«{task.title}» está hecha por esta vez y se sigue repitiendo.")
                else:
                    agenda.replies.append(self.line("task_done", title=task.title))
                    notes.append(f"Se marcó como hecha «{task.title}».")
        if stop is not None:
            self._stop_series(user, stop, show_private, agenda, notes, remote=remote)
        if show:
            pending = self.store.list(user, include_private=show_private)
            agenda.private |= any(t.private for t in pending)
            agenda.replies.append(self.summary(pending, now))
            notes.append(
                "Agenda real del usuario (no inventes otras tareas): "
                + ("; ".join(f"{t.title}{self._when(t, now)}" for t in pending) or "vacía")
                + "."
            )
        agenda.context = (
            "\n\n[Agenda] " + " ".join(notes)
            + " Ya se lo mostraste al usuario: no repitas la lista, responde en una frase breve"
            " y sigue con el resto de su mensaje si hay algo más."
        )  # fmt: skip
        return agenda

    def summary(self, tasks: list[Task], now: datetime | None = None) -> str:
        if not tasks:
            return self.line("task_list_empty")
        lines = [self.line("task_list_header")]
        lines += [f"• {t.title}{self._when(t, now)}" for t in tasks[:10]]
        if len(tasks) > 10:
            lines.append(f"…y {len(tasks) - 10} más")
        return "\n".join(lines)

    def _when(self, task: Task, now: datetime | None = None) -> str:
        if task.repeat:
            text = describe_repeat(task.repeat)
            if valid_ts(task.due_at):  # Solo el día: la hora ya la dice la regla
                moment = datetime.fromtimestamp(task.due_at).astimezone()
                text += f", próximo: {_day(moment, now or datetime.now().astimezone())}"
            return f" ({text})"
        text = describe_when(task.due_at, now, deadline=True)
        return f" ({text})" if text else ""

    # ------------------------------------------------------------------ API, MCP y la isla

    def add(self, user, title: str, *, when=None, text_when: str | None = None, due_at=None,
            remind_at=None, private=False, source="chat", repeat=None) -> Task:  # fmt: skip
        """Con `text_when` («mañana a las 5», «cada lunes») se interpreta como en el chat. Con
        `repeat`, la fecha dada solo marca desde cuándo (y la hora, si la regla no la trae)."""
        if text_when:
            said = numbers_as_digits(text_when)
            when = None if repeat else find_repeat(said, morning_hour=self.morning_hour)
            when = when or parse_when(said, datetime.now().astimezone(),
                                      morning_hour=self.morning_hour)  # fmt: skip
            if not when.found and not getattr(when, "repeat", None):
                raise ValueError(f"No entendí la fecha: {text_when!r}")
        repeat = repeat or getattr(when, "repeat", None)
        if repeat and remind_at is not None:
            raise ValueError("Una tarea que se repite avisa a su hora: no admite `remind_at`")
        if when is not None and when.found:
            due_at = when.due.timestamp()
            remind_at = when.remind.timestamp() if when.remind else None
        for name, ts in (("due_at", due_at), ("remind_at", remind_at)):
            if ts is not None and not valid_ts(ts):
                raise ValueError(f"Fecha fuera de rango en {name} (entre 2000 y 2100)")
        if repeat:
            repeat, due_at = first_due(repeat, due_at, morning_hour=self.morning_hour)
            remind_at = due_at
        if due_at is not None and remind_at is None and due_at > time.time():
            remind_at = due_at  # Con fecha y sin aviso propio: se avisa al vencer
        task = self.store.add(user, title, due_at=due_at, remind_at=remind_at, private=private,
                              source=source, repeat=repeat)  # fmt: skip
        logger.info(f"Tarea {task.id} apuntada ({source}){' · privada' if private else ''}")
        self._changed(task, "added")
        return task

    def complete(self, task_id: int) -> Task | None:
        """En una recurrente solo se da por hecha esta vez: sigue pendiente para la siguiente."""
        task = self.store.get(task_id)
        if task and task.repeat:
            task = self.store.skip(task_id)
        else:
            task = self.store.set_status(task_id, "done")
        if task:
            self._changed(task, "done")
        return task

    def act(self, task_id: int, action: str, *, minutes: int | None = None) -> Task | None:
        """done | reopen | snooze (minutos, 10 por defecto) | delete."""
        if action not in ACTIONS:
            raise ValueError(f"Acción no válida: {action!r}. Usa: {', '.join(ACTIONS)}")
        task = self.store.get(task_id)
        if task is None:
            return None
        if action == "done":
            return self.complete(task_id)
        if action == "reopen":
            task = self.store.set_status(task_id, "pending")
        elif action == "snooze":
            minutes = max(1, min(int(minutes or 10), 7 * 24 * 60))
            if task.status == "done":  # Posponer una hecha = «recuérdamela otra vez»
                self.store.set_status(task_id, "pending")
            task = self.store.snooze(task_id, time.time() + minutes * 60)
        else:
            self.store.delete(task_id)
        self._changed(task, {"reopen": "reopened", "snooze": "snoozed"}.get(action, "deleted"))
        return task

    def remind(self, task: Task, *, remote: bool = False, now: float | None = None) -> str:
        """Avisa de una tarea (evento `reminder.due`) y la marca como avisada. `remote`: que
        llegue también al móvil (nunca si la tarea es privada)."""
        when, due = self._when(task), task.due_at
        if task.repeat:  # La vez que toca; en un aviso pospuesto, la siguiente aún no llegó
            due = due if due is not None and due <= (now or time.time()) else None
            label = describe_when(due, deadline=True)
            when = f" ({label + ', ' if label else ''}se repite {describe_repeat(task.repeat)})"
        text = self.line("reminder_due", title=task.title, when=when)
        data = {"id": task.id, "title": task.title, "text": text, "due": due,
                "private": task.private, "remote": remote and not task.private,
                "repeat": task.repeat}  # fmt: skip
        if task.repeat:  # La siguiente se guarda ANTES de avisar: un reinicio no lo repite
            self.store.mark_reminded(task.id, now)
        try:
            self.bus.publish("reminder.due", **{k: v for k, v in data.items() if v is not None})
        except Exception:
            if task.repeat:
                self.store.restore(task)  # Para que la proactiva lo reintente
            raise
        if not task.repeat:
            self.store.mark_reminded(task.id, now)
        logger.info(f"Aviso de la tarea {task.id}{' (también al móvil)' if data['remote'] else ''}")
        return text
