"""Qué eventos recibe un cliente con el token remoto (Telegram, el robot) por el WebSocket.

Ese cliente saca los datos del equipo, o los dice en voz alta en una habitación: nunca ve lo
privado. Es una lista blanca: un evento nuevo no llega al remoto hasta que se añada aquí.
"""

from core.events import event
from server.security import FULL

# No llevan nada personal: pasan tal cual
SAFE = frozenset({
    "emotion", "budget.low", "system.battery", "focus.started", "focus.ended", "task.changed",
    "radar.alert",
})  # fmt: skip
# Pasa que ocurre, pero no el detalle (rutas de archivos, títulos de canciones...)
KEEP = {
    "agent.working": (),
    "agent.done": (),
    "agent.error": (),
    "system.media": ("playing",),
}
HIDDEN_ACTION = "Permiso pendiente"  # El remoto no puede aprobar: mira la isla


def for_scope(message: dict, scope: str) -> dict | None:
    """El evento tal como lo puede ver ese cliente, o None si no debe llegarle."""
    if scope == FULL:
        return message
    type_, data = message["type"], message.get("data") or {}
    if type_ in SAFE:
        return message
    if type_ in KEEP:
        return event(type_, **{k: data[k] for k in KEEP[type_] if k in data})
    if type_ == "agent.confirm":
        visible = {k: v for k, v in data.items() if k != "details"}
        return event(type_, **{**visible, "action": HIDDEN_ACTION})
    if type_ == "agent.confirmed":
        return message
    if type_ == "message":
        # Una respuesta dada en este equipo puede citar recuerdos privados: solo el gesto
        if data.get("remote"):
            return message
        return event("emotion", emotion=data["emotion"]) if data.get("emotion") else None
    if type_ == "reminder.due":
        return None if data.get("private") else message
    if type_ == "nudge":
        shareable = data.get("shareable")
        return event(type_, **{**data, "text": shareable}) if shareable else None
    return None
