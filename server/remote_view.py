"""Lo que un WebSocket con token remoto recibe del bus: lista blanca, nunca el bus entero.

Solo los avisos pensados para salir del equipo (los que reenvía channels/telegram/alerts.py),
reconstruidos campo a campo: un campo nuevo en un evento no sale sin decidirlo aquí.
"""

_REMINDER_FIELDS = ("id", "title", "text", "due", "private", "remote")


def remote_view(message: dict) -> dict | None:
    """El mensaje que puede salir del equipo, o None."""
    type_, data = message.get("type"), message.get("data") or {}
    if data.get("remote") is not True:  # También respeta `proactive.remote: never`
        return None
    if type_ == "reminder.due" and not data.get("private"):
        return {"type": type_, "data": {k: data[k] for k in _REMINDER_FIELDS if k in data}}
    shareable = data.get("shareable")
    if type_ == "nudge" and shareable:
        # Los contadores incluyen tareas privadas y notificaciones: van a 0 (son del contrato)
        return {
            "type": type_,
            "data": {
                "text": shareable,
                "shareable": shareable,
                "remote": True,
                "kind": "tasks",
                "tasks": 0,
                "overdue": 0,
                "notifications": 0,
            },
        }
    return None
