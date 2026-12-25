"""Las frases de la agenda que cada personaje puede sustituir."""

# Frases por defecto: cada personaje puede dar las suyas en persona.yml (`lines`)
DEFAULT_LINES = {
    "task_added": "Anotado: {title}{when} ⏰",
    "task_list_header": "Esto es lo que tienes pendiente:",
    "task_list_empty": "No tienes nada pendiente. ¡Todo al día! ✅",
    "task_done": "¡Hecho! Taché «{title}» ✅",
    "task_done_unknown": "No encontré esa tarea entre tus pendientes. ¿Cuál era?",
    "reminder_due": "⏰ Te recuerdo: {title}{when}",
    "nudge_tasks": "Oye, {summary}",
    "nudge_notifications": "Tienes {count} notificación(es) nueva(s) de {apps}.",
    "nudge_welcome": "De vuelta 👋 Mientras no estabas: {summary}",
    "task_repeat_hint": "Se repite hasta que digas «deja de recordarme {title}».",
    "task_done_repeat": (
        "¡Hecho por esta vez! «{title}» sigue repitiéndose{when}. Para pararla: «deja de "
        "recordarme {title}»."
    ),
    "task_repeat_stopped": "Listo: «{title}» ya no se repetirá. La quité de la agenda 🗑️",
    "task_repeat_unknown": "No encontré qué tarea repetida quieres parar. ¿Cuál es?",
    "task_repeat_confirm": (
        "Para dejar de repetir «{title}», apruébalo en la isla de tu equipo. Mientras tanto "
        "sigue como estaba."
    ),
    "task_repeat_no_confirm": (
        "Desde aquí no puedo pedir ese permiso ahora: «{title}» sigue repitiéndose. Párala en "
        "la isla."
    ),
    "task_no_write": "No tengo permiso para cambiar tus tareas desde aquí: no apunté ni marqué nada.",
    "task_no_read": "No tengo permiso para ver tus tareas desde aquí.",
    "task_no_read_done": (
        "No tengo permiso para ver tus tareas desde aquí, así que no marqué ninguna como hecha."
    ),
}
