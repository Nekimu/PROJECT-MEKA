"""Tareas y recordatorios en SQLite, en la misma base que la memoria (`data/meka.db`).

Cada tarea tiene un título, cuándo vence (`due_at`) y cuándo avisar (`remind_at`), ambos
opcionales y en epoch. `reminded_at` evita avisar dos veces; posponer vuelve a ponerlo a NULL.
Lo dicho en una conversación privada se guarda como privado: no sale del equipo (MCP, nube).

Una tarea recurrente es **una sola fila** con su regla en `repeat` (core/tasks/recurrence.py):
`due_at` es la próxima vez; al avisar o completar se mueve a la siguiente. Borrarla la termina.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from dataclasses import asdict, dataclass, fields
from datetime import datetime
from pathlib import Path

from core.tasks.recurrence import next_after, normalize
from core.tasks.when import valid_ts

SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    id          INTEGER PRIMARY KEY,
    user_id     TEXT NOT NULL,
    title       TEXT NOT NULL,
    due_at      REAL,                  -- Cuándo vence (epoch); NULL: sin fecha
    remind_at   REAL,                  -- Cuándo avisar; NULL: sin aviso propio
    reminded_at REAL,                  -- Cuándo se avisó (NULL: pendiente de avisar)
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
    private     INTEGER NOT NULL DEFAULT 0,
    source      TEXT NOT NULL DEFAULT 'chat',  -- chat | api | mcp
    created_at  REAL NOT NULL,
    done_at     REAL,
    repeat      TEXT,                  -- Regla de repetición (JSON); NULL: una sola vez
    handled_at  REAL                   -- Recurrentes: último aviso o «hecho»
);
CREATE INDEX IF NOT EXISTS tasks_user ON tasks (user_id, status, due_at);
CREATE INDEX IF NOT EXISTS tasks_remind ON tasks (status, remind_at);
"""

STATUSES = ("pending", "done")


@dataclass
class Task:
    id: int
    user_id: str
    title: str
    due_at: float | None
    remind_at: float | None
    reminded_at: float | None
    status: str
    private: bool
    source: str
    created_at: float
    done_at: float | None
    repeat: dict | None = None
    handled_at: float | None = None

    def public(self) -> dict:
        """Lo que ven los clientes (sin el usuario interno)."""
        data = asdict(self)
        data.pop("user_id")
        data.pop("handled_at")
        return data


class TaskStore:
    def __init__(self, db_path: str | Path):
        if str(db_path) != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(db_path), check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock, self._db:
            self._db.executescript(SCHEMA)
            columns = {row[1] for row in self._db.execute("PRAGMA table_info(tasks)")}
            for name, kind in (("repeat", "TEXT"), ("handled_at", "REAL")):
                if name not in columns:  # Base de una versión anterior
                    self._db.execute(f"ALTER TABLE tasks ADD COLUMN {name} {kind}")

    def close(self):
        with self._lock:
            self._db.close()

    def _rows(self, sql: str, args=()) -> list[Task]:
        with self._lock:
            rows = self._db.execute(sql, args).fetchall()
        return [_task(row) for row in rows]

    # ------------------------------------------------------------------ escribir

    def add(
        self,
        user_id,
        title: str,
        *,
        due_at: float | None = None,
        remind_at: float | None = None,
        private: bool = False,
        source: str = "chat",
        repeat: dict | None = None,
    ) -> Task:
        title = " ".join(title.split())[:300]
        if not title:
            raise ValueError("La tarea necesita un título")
        with self._lock, self._db:
            cursor = self._db.execute(
                "INSERT INTO tasks (user_id, title, due_at, remind_at, private, source, created_at,"
                " repeat) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (str(user_id), title, due_at, remind_at, int(private), source, time.time(),
                 json.dumps(repeat) if repeat else None),
            )  # fmt: skip
        return self.get(cursor.lastrowid)

    def set_status(self, task_id: int, status: str) -> Task | None:
        if status not in STATUSES:
            raise ValueError(f"Estado no válido: {status!r}")
        done_at = time.time() if status == "done" else None
        with self._lock, self._db:
            self._db.execute(
                "UPDATE tasks SET status = ?, done_at = ? WHERE id = ?", (status, done_at, task_id)
            )
        return self.get(task_id)

    def snooze(self, task_id: int, until: float) -> Task | None:
        with self._lock, self._db:
            self._db.execute(
                "UPDATE tasks SET remind_at = ?, reminded_at = NULL WHERE id = ?", (until, task_id)
            )
        return self.get(task_id)

    def mark_reminded(self, task_id: int, when: float | None = None):
        """Da el aviso por hecho. En una recurrente, programa la siguiente en la misma escritura:
        tras varios días apagado salta directa a la próxima futura."""
        task = self.get(task_id)
        if task and task.repeat:
            now = when or time.time()
            due = task.due_at  # Aún por llegar: era un aviso pospuesto de la vez anterior
            if due is None or due <= now:
                due = next_after(task.repeat, now)
            self._schedule(task_id, due, now)
            return
        with self._lock, self._db:
            self._db.execute(
                "UPDATE tasks SET reminded_at = ? WHERE id = ?", (when or time.time(), task_id)
            )

    def skip(self, task_id: int, now: float | None = None) -> Task | None:
        """«Hecho» en una recurrente: la serie sigue. Si ya se atendió hace poco (antes de la
        mitad del camino a la siguiente), es esa misma vez: no se salta otra."""
        task = self.get(task_id)
        if task is None or not task.repeat:
            return task
        now = now or time.time()
        due, handled = task.due_at, task.handled_at
        if due and handled and due > now and now < handled + (due - handled) / 2:
            self._schedule(task_id, due, handled)
        else:
            self._schedule(task_id, next_after(task.repeat, max(due or now, now)), now)
        return self.get(task_id)

    def _schedule(self, task_id: int, due: float, handled: float):
        with self._lock, self._db:
            self._db.execute(
                "UPDATE tasks SET due_at = ?, remind_at = ?, reminded_at = NULL, handled_at = ?"
                " WHERE id = ?",
                (due, due, handled, task_id),
            )

    def restore(self, task: Task):
        """Deja las fechas como estaban (el aviso no llegó a salir)."""
        with self._lock, self._db:
            self._db.execute(
                "UPDATE tasks SET due_at = ?, remind_at = ?, reminded_at = ?, handled_at = ?"
                " WHERE id = ?",
                (task.due_at, task.remind_at, task.reminded_at, task.handled_at, task.id),
            )

    def delete(self, task_id: int) -> bool:
        with self._lock, self._db:
            return self._db.execute("DELETE FROM tasks WHERE id = ?", (task_id,)).rowcount > 0

    # ------------------------------------------------------------------ leer

    def get(self, task_id: int) -> Task | None:
        found = self._rows("SELECT * FROM tasks WHERE id = ?", (task_id,))
        return found[0] if found else None

    def list(
        self, user_id, *, status: str | None = "pending", include_private: bool = True
    ) -> list[Task]:
        """Las de fecha más cercana primero; las que no tienen fecha, al final."""
        sql = "SELECT * FROM tasks WHERE user_id = ?"
        args: list = [str(user_id)]
        if status:
            sql += " AND status = ?"
            args.append(status)
        if not include_private:
            sql += " AND private = 0"
        sql += " ORDER BY due_at IS NULL, due_at, id"
        return self._rows(sql, args)

    def due_reminders(self, now: float | None = None) -> list[Task]:
        """Pendientes cuyo aviso ya llegó y aún no se dio (todas las personas)."""
        return self._rows(
            "SELECT * FROM tasks WHERE status = 'pending' AND remind_at IS NOT NULL"
            " AND remind_at <= ? AND reminded_at IS NULL ORDER BY remind_at",
            (now or time.time(),),
        )

    def next_reminder(self) -> float | None:
        with self._lock:
            row = self._db.execute(
                "SELECT MIN(remind_at) FROM tasks WHERE status = 'pending'"
                " AND remind_at IS NOT NULL AND reminded_at IS NULL"
            ).fetchone()
        return row[0] if row else None


def _task(row: sqlite3.Row) -> Task:
    data = dict(row)
    data["private"] = bool(data["private"])
    # Una fila con una fecha imposible (inf, 1e20, texto) se lee como «sin fecha»: así no rompe
    # la lista, la proactiva ni el JSON de la API
    for column in ("due_at", "remind_at", "reminded_at", "handled_at"):
        if not valid_ts(data[column], low=0):
            data[column] = None
    data["repeat"] = _rule(data["repeat"])
    # Columnas de una versión más nueva: se ignoran
    return Task(**{f.name: data[f.name] for f in fields(Task)})


def _rule(raw: str | None) -> dict | None:
    """La regla guardada; una ilegible se lee como «sin repetición» (no rompe la lista)."""
    if not raw:
        return None
    try:
        rule = json.loads(raw)
        if not isinstance(rule, dict) or not rule.get("time"):
            return None
        return normalize(rule, anchor=None, now=datetime.now(), morning_hour=9)
    except (ValueError, TypeError):
        return None
