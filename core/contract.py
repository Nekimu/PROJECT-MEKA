"""Contrato entre MEKA Core y sus clientes (mascota en Go/web, app móvil, Telegram, MCP).

Única fuente de verdad: el bus de eventos (core/events.py), la validación de la API y
`GET /v1/contract` salen de aquí. Los clientes pueden leerlo en tiempo de ejecución en vez
de copiar estas listas a mano.

Tipos de los campos: "str", "bool", "int", "float", "dict", "emotion" (una de EMOTIONS);
con "?" al final, el campo es opcional.

Reglas de versión (las comprueba tests/test_contract.py):
- Añadir un evento, un campo opcional o una ruta  → sube el menor (1.4 → 1.5).
- Quitar o renombrar algo, o volver obligatorio un campo → sube el mayor (1.x → 2.0) y
  avisa al frontend en coordinacion/README.md antes de publicarlo.

Historial:
- 1.0  Eventos base de la mascota y API REST (chat, voz, archivos, memoria).
- 1.1  `GET /v1/runs`; `emotion: error/sad` cuando algo falla (T-020, T-021).
- 1.2  `private` en chat, voz, archivos, `user.message` y recuerdos (T-019, T-031).
- 1.3  Permisos: `agent.confirmed`, `user.confirm`, `/v1/confirmations` (T-003).
- 1.4  `GET /v1/contract` y versión del contrato en `/v1/health` (T-007).
- 1.5  Manos de solo lectura: `/v1/hands` (carpetas, listar, leer, buscar) (T-004).
- 1.6  Cambios con permiso y deshacer: `/v1/hands/{carpeta}/write|move|delete|mkdir|undo`
       e historial; las carpetas indican `writable` (T-005).
- 1.7  Datos del sistema para la Dynamic Island: `system.media`, `system.battery`,
       `user.media` y `/v1/system` (T-044).
- 1.8  Notificaciones de Windows: `system.notification`, `system.notification_removed`,
       `user.notification` y `/v1/system/notifications` (T-046).
- 1.9  Modo concentración: `focus.started`, `focus.ended`, `user.focus` y `/v1/focus` (T-050).
- 1.10 Agenda y Hanna proactiva: `task.changed`, `reminder.due`, `nudge`, `user.task`,
       `/v1/users/{user}/tasks` y `/v1/proactive` (T-056).
- 1.11 Avisos también al móvil: `private` y `remote` en `reminder.due`; `remote` y
       `shareable` en `nudge` (T-058).
- 1.12 Carátulas: `album` y `artwork` en `system.media`; `GET /v1/system/media/artwork` (T-060).
- 1.13 Radar de Novedades: `radar.alert` en `OUTBOUND` para avisos en la Dynamic Island.
- 1.14 Reemplazo de notificaciones (T-102): `replaces` y `silent` opcionales en
       `system.notification` (la app cambió su toast por otro con otra ID y el mismo contenido).
- 1.15 Presupuesto de la nube: campos opcionales en `budget.low` y `GET /v1/budget` (T-010);
       modo privado desde canales: `POST /v1/sessions/{session}/private` y
       `GET /v1/sessions/{session}` (T-032).
- 1.16 Alcance del token remoto decidido por el servidor (T-106): campo opcional `remote` en
       `/v1/files`; el remoto recibe 403 en las rutas de la isla y en sesiones locales, y por el
       WebSocket solo `reminder.due` y `nudge` aptos para salir (contadores a 0).
- 1.17 Un token por cliente con scopes (T-110): `GET /v1/client/me`; error `scope_missing`.
- 1.18 Quién pide permiso (T-111): campo opcional `client` en `agent.confirm` y en
       `GET /v1/confirmations`; 429 al superar los pendientes por cliente. Uso por cliente
       (T-112): campo `client` en `GET /v1/runs` y `clients` en `GET /v1/budget`.
- 1.19 Agente de carpetas (Claude Agent SDK): `GET /v1/agent` y `POST /v1/agent/tasks`, solo con
       el token completo. Robot: `speak_all` en `/v1/chat` y `/v1/voice`, y `format=wav` en
       `GET /v1/audio/{audio_id}`. Aditivo.
- 1.20 Tareas recurrentes: campo opcional `repeat` en `POST /v1/users/{user}/tasks`, en las
       tareas que devuelve la API y en `reminder.due`: `{freq, time, weekdays?, day?}` con
       `freq` daily | weekdays | weekly | monthly. En una recurrente, `done` la deja `pending`
       con la siguiente fecha (`task.changed` lleva `status: pending`); `delete` la termina.
       Campo opcional `private` en `message`: solo en respuestas a la isla, el estado de su
       sesión (ausente si se habló por otro canal). Las notas de voz y archivos que sube la isla ya no
       se le repiten por ese evento.
- 1.21 Estado de las copias (T-125): evento `backup.status` (solo lo emite el núcleo y solo
       llega a la isla) y `GET /v1/backup/status`. Diagnóstico (T-128): campo opcional
       `brain_status` en `GET /v1/health` (con el token completo) y `GET /v1/clients`. Las dos
       rutas, solo con el token completo. Aditivo.
- 1.22 Emociones de Hanna (T-124): greet, love, sigh, surprise, excited, shy, chill, curious,
       proud y dance; `message` lleva la de la respuesta, y `/v1/chat`, `/v1/voice` y
       `/v1/files`, el campo `emotion` en cada respuesta. Contexto de escritorio (T-126):
       evento entrante `client.context` (solo la isla) y campos opcionales `context_mode` y
       `locked` en `GET /v1/proactive`. `GET /v1/bootstrap` (T-127), solo con el token
       completo. Aditivo.
"""

CONTRACT_VERSION = "1.22"

EMOTIONS = frozenset({
    "idle", "happy", "working", "thinking", "sleeping", "eating", "error", "celebrate", "sad",
    "greet", "love", "sigh", "surprise", "excited", "shy", "chill", "curious", "proud", "dance",
})  # fmt: skip

CONTEXT_MODES = frozenset({"normal", "coding", "gaming", "meeting", "media_fullscreen"})

# Del núcleo a los clientes: tipo → campos de `data`
OUTBOUND: dict[str, dict[str, str]] = {
    "agent.working": {"task": "str?"},
    "agent.done": {"summary": "str?"},
    "agent.error": {"message": "str?"},
    "agent.confirm": {
        "id": "str",
        "action": "str",
        "timeout": "int",  # Segundos que quedan para responder
        "expires_at": "float",  # Epoch en segundos
        "details": "dict?",
        "client": "str?",  # Cliente de la API que lo pide; ausente si es la isla o MEKA
    },
    "agent.confirmed": {"id": "str", "approved": "bool", "by": "str"},
    # El núcleo siempre envía `emotion`; `private`: la atendió solo un cerebro local
    "message": {"text": "str", "emotion": "emotion?", "private": "bool?"},
    "emotion": {"emotion": "emotion"},
    "budget.low": {  # Presupuesto de la nube al 80 % y al 100 % (core/budget.py); una vez por mes
        "percent": "int?",
        "spent_usd": "float?",
        "limit_usd": "float?",
        "exhausted": "bool?",  # true = la nube se pausa y responde el modelo local
        "month": "str?",
    },
    # Datos del sistema para la Dynamic Island (core/system/); solo cuando cambian
    "system.media": {
        "playing": "bool",
        "title": "str?",
        "artist": "str?",
        "album": "str?",
        "app": "str?",
        "artwork": "str?",  # URL relativa de la carátula (cambia con cada una)
        "position": "float?",  # Segundos
        "duration": "float?",
    },
    "system.battery": {"percent": "int", "charging": "bool"},
    # Notificaciones de Windows (privadas: solo por el WebSocket local; core/system/inbox.py)
    "system.notification": {
        "id": "int",
        "app": "str",
        "title": "str?",
        "body": "str?",  # Códigos de verificación y datos sensibles ya ocultos
        "time": "float",  # Epoch en segundos (en un reemplazo, la hora de la original)
        "replaces": "int?",  # ID de la notificación a la que reemplaza (misma app y contenido)
        "silent": "bool?",  # true en un reemplazo: actualizar la ID sin volver a avisar
    },
    "system.notification_removed": {"id": "int"},
    # Modo concentración (core/focus.py)
    "focus.started": {"until": "float", "minutes": "int"},
    "focus.ended": {
        "reason": "str",
        "held": "int",
        "notifications": "int",
    },  # reason: user | timeout
    # Agenda (core/tasks/): tareas, avisos que pediste y el resumen proactivo
    "task.changed": {"id": "int", "status": "str", "action": "str"},
    # status: pending | done · action: added | done | reopened | snoozed | deleted
    "reminder.due": {
        "id": "int",
        "title": "str",
        "text": "str",
        "due": "float?",
        "private": "bool?",
        "remote": "bool?",  # También al móvil (no estás frente al equipo)
        "repeat": "dict?",  # Regla si es recurrente: «Hecho» no la termina
    },
    "nudge": {
        "text": "str",  # Lo que dice el personaje
        "kind": "str",  # tasks | notifications | welcome (al volver al equipo)
        "tasks": "int",  # Vencidas + las que vencen pronto
        "overdue": "int",
        "notifications": "int",  # Nuevas desde el último resumen (solo cuántas)
        "remote": "bool?",  # También al móvil, con `shareable`
        "shareable": "str?",  # Sin tareas privadas ni notificaciones: apto para salir del equipo
    },
    # Copias de seguridad (core/backup/notices.py): al cambiar y, si sigue mal, una vez al día
    "backup.status": {
        "state": "str",  # ok | stale | cloud_unavailable | key_missing | failed
        "target": "str",  # local | cloud
        "days_since": "int?",  # Días sin una copia válida
        "message": "str?",
    },
    # Radar de Novedades (eventos publicados por scripts/apps externas vía POST /v1/events)
    "radar.alert": {
        "id": "str",
        "title": "str",
        "summary": "str?",
        "category": "str?",
        "color": "str?",
        "badge": "str?",
        "url": "str?",
    },
}

# De los clientes al núcleo (WebSocket /v1/events)
INBOUND: dict[str, dict[str, str]] = {
    "client.hello": {"client": "str", "skin": "str?"},
    "user.message": {"text": "str", "private": "bool?"},
    "user.confirm": {"id": "str", "approved": "bool"},
    "user.media": {"action": "str"},  # play_pause | next | previous
    "user.notification": {"id": "int", "action": "str"},  # dismiss | open
    "user.focus": {"action": "str", "minutes": "int?"},  # start | stop
    "user.task": {"id": "int", "action": "str", "minutes": "int?"},  # done|reopen|snooze|delete
    # Solo la isla (T-126): mode es uno de CONTEXT_MODES. Nada más (ni ventanas ni procesos)
    "client.context": {"mode": "str?", "locked": "bool?"},
}

# Solo los emite el núcleo: llevan un id del registro de confirmaciones (core/confirmations.py).
# Un agente externo pide permiso con POST /v1/confirmations, no publicándolos a mano.
CORE_ONLY_EVENTS = frozenset({
    "agent.confirm", "agent.confirmed", "system.media", "system.battery",
    "system.notification", "system.notification_removed", "focus.started", "focus.ended",
    "task.changed", "reminder.due", "nudge", "backup.status",
})  # fmt: skip


def describe() -> dict:
    """Eventos y emociones en un formato serializable (la parte REST la añade el servidor)."""
    return {
        "version": CONTRACT_VERSION,
        "emotions": sorted(EMOTIONS),
        "events": {
            "outbound": OUTBOUND,
            "inbound": INBOUND,
            "core_only": sorted(CORE_ONLY_EVENTS),
        },
    }


_TYPES = {
    "str": lambda v: isinstance(v, str),
    "bool": lambda v: isinstance(v, bool),
    "int": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "float": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "dict": lambda v: isinstance(v, dict),
    "emotion": lambda v: v in EMOTIONS,
}


def validate(type_: str, data: dict, *, inbound: bool = False) -> list[str]:
    """Errores de un evento frente al contrato (vacío = válido). Los campos extra se
    permiten: así un cliente antiguo no rompe con un núcleo más nuevo."""
    spec = (INBOUND if inbound else OUTBOUND).get(type_)
    if spec is None:
        return [f"Evento desconocido: {type_!r}"]
    errors = []
    for name, kind in spec.items():
        optional = kind.endswith("?")
        kind = kind.rstrip("?")
        if name not in data or data[name] is None:
            if not optional:
                errors.append(f"{type_}: falta el campo obligatorio {name!r}")
        elif not _TYPES[kind](data[name]):
            expected = f"una de {sorted(EMOTIONS)}" if kind == "emotion" else kind
            errors.append(f"{type_}.{name}: se esperaba {expected}")
    return errors
