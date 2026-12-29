"""Las series dentro del servicio de la agenda: pararlas hablando.

`SeriesMixin` es parte de `TaskService` (core/tasks/__init__.py): usa `store`, `line`, `act` y
`confirmations`. Parar una serie la borra: si se pide desde fuera (Telegram, MCP, un cliente),
hace falta aprobarlo en la isla. El chat no espera (tiene el motor ocupado): pide el permiso en
segundo plano y, si se aprueba, se borra entonces.
"""

import asyncio

from core import caller
from core.confirmations import TooManyPending
from core.logger import setup_logger
from core.tasks.intents import best_match

logger = setup_logger("Tasks")


class SeriesMixin:
    def _stop_series(
        self, user, said: str, show_private: bool, agenda, notes: list[str], *, remote: bool = False
    ):
        """«Deja de recordarme…»: borra la serie que encaje. Nunca una tarea suelta."""
        pending = self.store.list(user, include_private=show_private)
        task_id = best_match(said, {t.id: t.title for t in pending if t.repeat})
        if task_id is None:
            agenda.replies.append(self.line("task_repeat_unknown"))
            notes.append("No se paró ninguna repetición: no digas que sí.")
            return
        if remote or caller.current().name != caller.LOCAL_NAME:
            task = self.store.get(task_id)
            asked = self._ask_to_stop(task)
            agenda.private |= task.private
            key = "task_repeat_confirm" if asked else "task_repeat_no_confirm"
            agenda.replies.append(self.line(key, title=task.title))
            notes.append("La repetición NO se ha parado todavía: no digas que sí.")
            return
        task = self.act(task_id, "delete")
        agenda.private |= task.private
        agenda.replies.append(self.line("task_repeat_stopped", title=task.title))
        notes.append(f"Se eliminó la tarea repetida «{task.title}».")

    def _ask_to_stop(self, task) -> bool:
        """Pide el permiso en segundo plano (hereda quién llama). False si no se puede pedir."""
        if self.confirmations is None or not self.confirmations.has_room():
            return False
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return False
        waiting = loop.create_task(self._stop_if_approved(task))
        self._waiting.add(waiting)  # asyncio solo guarda referencias débiles
        waiting.add_done_callback(self._waiting.discard)
        return True

    async def _stop_if_approved(self, task):
        try:
            approved = await self.confirmations.ask(
                f"Dejar de repetir y borrar la tarea «{task.title}» (se pide desde fuera)",
                details={"user": task.user_id, "task": task.id},
            )
            if approved:
                self.act(task.id, "delete")
        except TooManyPending:
            logger.info(f"Sin hueco para pedir permiso: la tarea {task.id} no se paró")
        except Exception as e:  # Sin el texto: podría citar el título
            logger.warning(f"No se pudo parar la tarea {task.id}: {type(e).__name__}")
