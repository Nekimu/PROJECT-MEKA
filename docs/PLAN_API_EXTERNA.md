# Paquete H: abrir la API de MEKA a otros servicios del mismo equipo

Estado: **olas 1 a 3 implementadas** (T-108 a T-112, contrato 1.18); olas 4 y 5 sin aprobar. Se apoya en G1 (acceso remoto decidido por el
servidor: `server/access.py`, `event_rules.py`, `remote_view.py`, `security.py`, `limits.py`).
G1 estaba sin cerrar al redactarlo: antes de empezar, revisar que sus conceptos sigan igual.

## 1. Objetivo y qué no cubre

Que Claude, Gemini, Telegram y otros programas **de este equipo** usen MEKA con identidad
propia, permisos mínimos y revocación, por REST, MCP stdio o MCP Streamable HTTP.

Sigue igual: nada se ejecuta sin permiso en la isla; lo privado no sale a la nube, MCP ni
Telegram; la API solo en loopback; todo cambio de contrato es aditivo.

**Límite real.** Un proceso que corre con tu usuario de Windows puede leer `data/api_token`
(acceso completo), `data/api_token_remote`, `.env`, la base de datos, y editar
`data/clients.json` para darse permisos. Un agente con terminal (Claude Code, Gemini CLI)
entra en este caso. Los tokens por cliente protegen frente a clientes que solo tienen la API,
frente a errores y frente a instrucciones inyectadas en un agente sin terminal; **no** frente a
malware ni frente a un agente al que dejes ejecutar comandos. No es un aislamiento.

Fuera de H (posteriores): endpoint compatible con OpenAI, webhooks salientes, MEKA como cliente
MCP, acceso desde otro equipo (TLS, emparejamiento), integración con Hermes, carpetas de las
manos distintas por cliente.

## 2. Diseño

### 2.1 H1: un token por cliente

**Regla central: un cliente externo es un token remoto con menos cosas.** Internamente su
alcance sigue siendo `remote`, así que hereda todo G1 (privado oculto, sin aprobar permisos,
eventos recortados, vista filtrada del WebSocket). Sus scopes **solo restan**:

    permitido = lo que G1 permite al remoto  ∩  scopes del cliente

No existe ningún scope para notificaciones, datos privados, `/v1/system`, concentración,
proactiva, presupuesto, registro de ejecuciones ni para responder permisos. Un test falla si
un scope abre una ruta que `REMOTE_ACCESS` marca como cerrada.

**Almacenamiento:** `data/clients.json` (ya fuera de git), escrito de forma atómica
(temporal + `os.replace`, con reintento en Windows) y releído cuando cambia `mtime`/tamaño,
de modo que revocar surte efecto sin reiniciar.

```json
{
  "version": 1,
  "heredado_activo": true,
  "clientes": [
    {
      "nombre": "gemini",
      "hash": "sha256:<64 hex>",
      "scopes": ["chat", "memoria:leer", "estado"],
      "creado": 1790000000,
      "revocado": null,
      "tope_nube_usd": null,
      "peticiones_por_min": null
    }
  ]
}
```

- Token: `meka_` + `secrets.token_urlsafe(32)`. Se imprime **una sola vez**. Con 256 bits
  aleatorios basta SHA-256 (no hace falta un hash lento). Comparación con `hmac.compare_digest`.
- Nombre: `^[a-z][a-z0-9_-]{1,23}$`; reservados `remoto`, `full`, `local`, `isla`, `pet`, `ws`.
- Archivo ausente: solo valen los dos tokens actuales. Archivo **corrupto o ilegible**: se
  cierran los clientes y también el heredado (si no, revocarlo se desharía solo); el completo
  sigue funcionando y se registra el error.
- Los logs muestran el nombre del cliente, nunca el token.

**Identidad en el servidor:** `core/caller.py` guarda en un `contextvar` quién llama (`local` por
defecto). Lo fija una dependencia **`async`**: una dependencia `def` corre en otro hilo y el
valor no llegaría a la ruta. El motor, el registro, el presupuesto y los permisos lo leen de
ahí. El cliente nunca envía su nombre.

**Sesiones y usuario:**

| Cliente | Sesiones permitidas | `{user}` / `user` |
|---|---|---|
| heredado `remoto` | como hoy (`telegram:`, `remote:`, `mcp.session`) | como hoy |
| `telegram` | `telegram:*` | solo el dueño |
| otro `<nombre>` | `remote:<nombre>` y `remote:<nombre>:*` | solo el dueño (`me`, `local` o su ID) |

`GET /v1/client/me` (nuevo, scope `base`) devuelve `{"name","scopes","session"}`; el canal MCP lo
usa para elegir su sesión.

**Scopes** (`base` va siempre incluido):

| Scope | Rutas | Eventos | Herramientas MCP |
|---|---|---|---|
| `base` | `GET /v1/persona`, `GET /v1/client/me`, datos ampliados de `/v1/health` | | |
| `chat` | `POST /v1/chat`, `GET /v1/sessions/{s}`, `POST .../private`, `.../reset` | | `chat` |
| `voz` | `POST /v1/voice` (pide también `chat`), `POST /v1/speech`, `GET /v1/audio/{id}` | | |
| `archivos` | `POST /v1/files` (pide también `chat`) | | |
| `memoria:leer` | `GET /v1/users/{u}/memories` | | `memories` |
| `memoria:escribir` | `POST .../memories` | | `remember` |
| `memoria:borrar` | `DELETE .../memories` (además, permiso en la isla) | | |
| `tareas:leer` | `GET /v1/users/{u}/tasks` | | `tasks` |
| `tareas:escribir` | `POST .../tasks`, `POST .../tasks/{id}` | | `add_task`, `complete_task` |
| `manos:leer` | `GET /v1/hands`, `.../list`, `read`, `search`, `history` | | `list_folders`, `list_files`, `read_file`, `search_files` |
| `manos:cambiar` | `POST .../write`, `move`, `delete`, `mkdir`, `undo` (con permiso) | | `write_file`, `move_file`, `delete_file`, `make_folder`, `undo_last_change` |
| `estado` | `POST /v1/events` | `agent.working/done/error`, `emotion` | `pet_status`, `pet_emotion` |
| `radar` | `POST /v1/events` | `radar.alert` | |
| `avisos` | `WS /v1/events` (solo escucha) | `reminder.due`, `nudge` (vista filtrada) | |
| `permisos:pedir` | `POST /v1/confirmations` | | `ask_permission` |

`server/permissions.py` asigna un scope a cada ruta abierta al remoto; ruta sin scope = 403 y
test en rojo. **Ojo con el chat:** la agenda crea y completa tareas a partir de frases
(`core/tasks/mixin.py`). Sin `tareas:escribir` no se ejecutan esas intenciones; sin
`tareas:leer` no entra la agenda en el contexto.

**Scopes por defecto** (`--preset`):

| Preset | Scopes |
|---|---|
| `claude` | `chat`, `memoria:leer`, `tareas:leer`, `tareas:escribir`, `estado`, `permisos:pedir` |
| `gemini` | igual que `claude` |
| `telegram` | `chat`, `voz`, `archivos`, `memoria:*`, `tareas:*`, `avisos` |

`memoria:escribir` y `manos:*` se añaden a mano: un recuerdo escrito por un agente vuelve a
entrar en conversaciones posteriores, y las manos sacan contenido de archivos a su nube.
Sin `--preset` ni `--scopes`, solo `base`. No hay preset para Hermes.

**CLI local** (no hay ruta de la API que gestione clientes):

```text
python scripts/clientes.py crear claude --preset claude
  Token (se muestra solo esta vez): meka_EJEMPLO_no_valido_0000
python scripts/clientes.py lista
python scripts/clientes.py permisos claude --anadir manos:leer --quitar permisos:pedir
python scripts/clientes.py limites gemini --tope-usd 2 --por-minuto 60
python scripts/clientes.py rotar gemini
python scripts/clientes.py revocar gemini
python scripts/clientes.py revocar remoto        # apaga el token heredado
```

**Permisos (diálogo de la isla).** `agent.confirm` gana el campo opcional `client` (cadena),
puesto por el registro de confirmaciones a partir del `contextvar`; ausente si lo pide el propio
MEKA. Además, para clientes externos y el token heredado: se descarta su `details` (hoy puede
rellenar `preview` y `danger`, que la isla muestra) y se quitan saltos de línea y caracteres de
control de `action`. Máximo 2 permisos pendientes por cliente, dentro del global de 5,
comprobado **en el registro** para cubrir también las manos y el borrado de memoria (hoy las
rutas de las manos no pasan por `require_confirmation_slot`; reconfirmar tras G1).

**Revocación en caliente:** las peticiones nuevas dan 401; el WebSocket comprueba el cliente
antes de cada envío; un permiso aprobado cuyo cliente ya está revocado cuenta como **no**.

**Límites, uso y presupuesto:** el limitador usa el nombre como clave (heredado: `remote`).
`runs` gana la columna `client` (`ALTER TABLE` si falta) y el presupuesto una tabla nueva
`cloud_usage_client(month, client, cost_usd)`; las tablas actuales no cambian. Con
`tope_nube_usd` agotado, ese cliente solo usa modelos locales; si no hay ninguno capaz, 429 con
`code: client_budget_exhausted` (cierra, no sigue en la nube). El tope es estimado y se
comprueba antes de llamar, así que puede pasarse en una llamada.

**Telegram y MCP propios:** Telegram lee `MEKA_TELEGRAM_TOKEN` de `.env`; MCP stdio lee
`MEKA_CLIENT_TOKEN`. Sin la variable usan el heredado. Con la variable **inválida o revocada
fallan**: nunca se cae al heredado.

```json
{"mcpServers": {"meka": {"command": "python", "args": ["<repo>/run.py", "mcp"],
  "env": {"MEKA_CLIENT_TOKEN": "meka_EJEMPLO_no_valido_0000"}}}}
```

### 2.2 H2: MCP por Streamable HTTP

**Decisión: montado en el Core, en `http://127.0.0.1:8765/mcp`, apagado por defecto**
(`mcp.http.enabled: false`). Un proceso aparte pediría otro puerto, otro arranque y duplicar la
validación de token, Host y Origin; montado, la revocación es inmediata. Coste: comparte
proceso con el Core y obliga a tener `requirements-mcp.txt` (se importa solo si se activa; si
falta, aviso y el Core arranca igual).

Comprobado en `mcp` 2.3.0 del venv:

- `MCPServer.streamable_http_app()` crea `session_manager`; montado, el `lifespan` del Core debe
  entrar en `session_manager.run()` (una vez por instancia: crear el servidor en `create_app`).
- `add_tool(..., annotations=ToolAnnotations(read_only_hint=..., destructive_hint=...))` existe.
- `TransportSecuritySettings` valida Host y Origin, pero su valor por defecto admite
  **cualquier puerto y origen local**: hay que pasarlo explícito.
- Su autenticación (`token_verifier`) exige `AuthSettings` con un emisor OAuth. No tenemos:
  **no se usa**; un envoltorio ASGI propio valida el Bearer contra `clients.json`.

Diseño:

- `server/mcp_http.py`: envoltorio → 404 si está apagado; 401 sin token válido; 403 con
  **cualquier** cabecera `Origin`; `Host` exacto (`127.0.0.1:<puerto>`, `localhost:<puerto>`);
  no se monta si `server.host` no es loopback. Solo tokens de cliente y el heredado; el
  completo se rechaza.
- `stateless_http=True`: sin sesiones que secuestrar y cada petición se autentica.
- Las herramientas reutilizan `MekaTools` con un `CoreClient` en proceso
  (`httpx.ASGITransport`) y **el mismo token del llamante**. Así la REST es el único punto que
  decide permisos, límites y privacidad; MCP no tiene reglas propias.
- `BodyLimit`: `/mcp` necesita el tope de `hands/write` (con 256 KB se cortaría `write_file`).
- Anotaciones: solo lectura en `memories`, `tasks`, `list_folders`, `list_files`, `read_file`,
  `search_files`; destructiva en `write_file`, `move_file`, `delete_file`,
  `undo_last_change`; el resto, no destructivas. Son pistas para el cliente, **no** seguridad.
- `list_tools` muestra todas; la no permitida falla con el 403 explicado. Filtrarla, después.

```json
{"mcpServers": {"meka": {"type": "http", "url": "http://127.0.0.1:8765/mcp",
  "headers": {"Authorization": "Bearer meka_EJEMPLO_no_valido_0000"}}}}
```

El nombre exacto de estas claves cambia según el cliente: comprobarlo en cada uno al probar.

### 2.3 H3: API más uniforme (aditivo)

**Errores:** `{"detail": <como hoy>, "code": "..."}` en `HTTPException`, 422, `BodyLimit` (413) y
`OriginGuard` (403). Códigos: `unauthorized`, `forbidden`, `scope_missing`, `not_found`,
`conflict`, `body_too_large`, `unsupported_type`, `invalid_request`, `rate_limited`,
`permission_denied`, `client_budget_exhausted`, `idempotency_in_progress`,
`idempotency_mismatch`, `internal`.

**OpenAPI:** `securitySchemes.bearer` (`http`/`bearer`) y `security` en las rutas con token,
desde `server/openapi.py`. Los modelos de respuesta se declaran en `responses=` (solo
documentan): `response_model` recortaría campos no declarados. Un test valida respuestas reales
contra los modelos.

**Paginación:** `limit` (1–200) y `offset` opcionales en tareas, recuerdos e historial de las
manos. Sin ellos, respuesta idéntica a la de hoy; con ellos, además `total` y `next_offset`.

**`Idempotency-Key`** (opcional, 1–100 caracteres ASCII) en `chat`, `voice`, `files`, `events`,
`confirmations`, alta y acción de tareas, y cambios de las manos (repetir `undo` deshace dos
cosas). Clave: (cliente, método, ruta, key) + hash del cuerpo. En memoria, 10 min, máximo 500.
Repetición: misma respuesta (también un «denegado», para no volver a preguntar) y cabecera
`Idempotent-Replay: true`. En curso: 409. Mismo key con otro cuerpo: 422. No se guardan 429 ni
5xx. La autenticación se comprueba **antes** de mirar la caché. Se pierde al reiniciar.

## 3. Amenazas, mitigación y test

| Amenaza | Mitigación | Test que la comprueba |
|---|---|---|
| Token de cliente filtrado | Scopes mínimos, revocación, solo hash en disco | el archivo no contiene el token; revocado = 401 en REST, WS y MCP |
| Cliente pide más de lo suyo | ruta → scope; sin entrada = 403 | matriz cliente × ruta sobre todas las rutas |
| Un scope abre algo privado | Intersección con G1 | cliente con todos los scopes no ve privados ni notificaciones |
| Se hace pasar por otro en el diálogo | `client` lo pone el servidor; se descarta `details` | enviar `client` y `details.danger` falsos no tiene efecto |
| Fatiga de permisos | 2 pendientes por cliente, 5 globales, límite por minuto | el tercero da 429, también por las manos |
| Revocado con permiso pendiente | Se revalida al aprobar | revocar, aprobar y comprobar que no se ejecutó |
| Web en el navegador o DNS rebinding | Host exacto, sin Origin, token obligatorio | `/mcp` con Origin = 403; Host ajeno = rechazo |
| Volver al heredado para esquivar revocación | Variable inválida = fallo; corrupto = cerrado | canal con token revocado no arranca; JSON roto = 401 |
| Leer sesiones ajenas | Prefijo por cliente | `gemini` recibe 403 en `remote:claude`, `telegram:`, `ws:` |
| Chat como atajo para tareas | Agenda condicionada a scopes | sin `tareas:escribir`, «recuérdame X» no crea nada |
| Recuerdo envenenado | `memoria:escribir` fuera de los presets MCP | el preset `claude` recibe 403 en `remember` |
| Gasto de nube desbocado | Límite y tope por cliente | tope agotado: solo local o 429 |
| Acción duplicada | `Idempotency-Key` | dos POST iguales = una tarea y un diálogo |
| Proceso local lee `data/` | **No mitigada** (ver §1) | |

## 4. Tareas para agentes Sonnet

Todas con TDD, sin dependencias nuevas, `.py` de 300 líneas como máximo, suite completa y
`ruff` en verde. El coordinador crea antes las `T-XXX`. Requisito común: **G1 cerrado**.
`core/engine.py` está cerca del límite: no añadirle lógica.

| Ola | Tarea | Depende | Esf. |
|---|---|---|---|
| 1 | A: almacén y CLI ∥ B: errores y OpenAPI | G1 | M, M |
| 2 | C: identidad y scopes | A, B | L |
| 3 | D: permisos, límites y revocación ∥ E: uso, tope y agenda | C | M, M |
| 4 | F: MCP HTTP ∥ G: modelos de respuesta | D, E | L, S |
| 5 | H: paginación e idempotencia | F, G | M |
| 6 | I: documentación y verificación | todas | S |

Las tareas de una misma ola (∥) no comparten archivos.

- **A. Almacén y CLI.** `core/clients.py`, `scripts/clientes.py`, `tests/test_clients.py`.
  Aceptación: crear, listar, rotar, revocar y cambiar permisos; el token sale una vez y no queda
  en disco; escritura atómica; recarga en caliente; archivo corrupto cierra.
- **B. Errores y OpenAPI.** `server/errors.py`, `server/openapi.py`, `server/app.py`,
  `server/limits.py`, `server/origins.py`, `tests/test_api_errores.py`. Aceptación: todo error
  lleva `code` y el mismo `detail`; `/openapi.json` declara Bearer.
- **C. Identidad y scopes.** `core/caller.py`, `server/security.py`, `server/permissions.py`,
  `server/access.py`, `server/routes/client.py` y `__init__.py`, `server/app.py`,
  `channels/client.py`, `channels/telegram/app.py`, `tests/test_scopes.py`. Aceptación: matriz
  completa; sesiones y dueño por cliente; el heredado pasa sin cambios los tests de G1; el
  `contextvar` llega a rutas `def` y `async`.
- **D. Permisos, límites y revocación.** `core/confirmations.py`, `core/contract.py`,
  `server/limits.py`, `server/deps.py`, `server/routes/events.py`, `confirmations.py`,
  `tests/test_clientes_permisos.py`, `tests/test_contract.py`. Aceptación: `client` en el
  evento y en `GET /v1/confirmations`; `details` descartado; topes; revocación en WS y
  pendientes; versión menor del contrato con historial.
- **E. Uso, tope y agenda.** `core/runs.py`, `core/budget.py`, `ai/service.py`,
  `core/tasks/mixin.py`, `server/errors.py`, `tests/test_clientes_uso.py`. Aceptación: cada llamada anota su
  cliente; bases antiguas se abren; tope cerrado; agenda según scopes.
- **F. MCP HTTP.** `server/mcp_http.py`, `channels/mcp/server.py`, `server/app.py`,
  `server/limits.py`, `config.yml`, `tests/test_mcp_http.py`. Aceptación: apagado = 404;
  401/403 según §2.2; dos clientes simultáneos no se mezclan (probar el `contextvar` dentro de
  la herramienta, sin darlo por hecho); anotaciones en stdio y HTTP; `ask_permission` de 2 min
  termina; `write_file` de 500 KB pasa; prueba manual con un cliente real.
- **G. Modelos de respuesta.** `server/responses.py`, `server/routes/*.py` (decoradores),
  `tests/test_api_modelos.py`. Aceptación: respuestas byte a byte iguales.
- **H. Paginación e idempotencia.** `server/idempotency.py`, `server/pagination.py`, rutas
  `conversation`, `tasks`, `memory`, `hands`, `events`, `confirmations`, `server/app.py`,
  `server/origins.py` (CORS), `tests/test_idempotencia.py`, `tests/test_paginacion.py`.
  Aceptación: §2.3 y peticiones simultáneas con el mismo key ejecutan una vez.
- **I. Cierre.** `README.md`, `CHANGELOG.md`, `tests/postman/**`, `docs/`. Aceptación: guía de
  alta de cada cliente con valores ficticios; colección al día; revisión de seguridad del diff.

## 5. Tarea para Gemini (después de D)

**Título:** la isla muestra qué cliente pide permiso. **Archivos:** `pet/web/pet.js` (y
`pet.css` si hace falta).

Contrato del evento (WebSocket y `GET /v1/confirmations`):

```json
{"type": "agent.confirm",
 "data": {"id": "a1b2c3d4e5f6", "action": "Borrar notas/ejemplo.txt",
          "timeout": 120, "expires_at": 1790000120.0,
          "client": "gemini",
          "details": {"danger": true, "preview": "texto"}}}
```

- `client`: cadena **opcional**, `^[a-z][a-z0-9_-]{1,23}$` (`remoto` = token heredado). La pone
  el servidor. No leer nunca un nombre desde `details` ni desde `action`.
- Si está: mostrarlo aparte del texto de la acción, p. ej. «gemini pide permiso», en el diálogo
  y en el aviso compacto. Si no está: como hoy.
- Insertarlo como texto (`textContent`), nunca como HTML; `action` igual.
- `details` puede faltar siempre. No cambian `user.confirm` ni `agent.confirmed`.

Aceptación: con y sin `client`; un `action` que empiece por «claude pide» no se confunde con la
etiqueta; tests de la mascota en verde.

## 6. Migración y vuelta atrás

1. Al actualizar no cambia nada: sin `clients.json`, los dos tokens actuales se comportan igual
   y `/mcp` está apagado.
2. Crear un cliente por servicio, pegar su token en la configuración de ese servicio y probarlo.
3. Cuando ninguno use el heredado: `revocar remoto`. Reversible con
   `python scripts/clientes.py restaurar remoto`.
4. Activar `mcp.http.enabled` solo si algún cliente lo necesita.

**Vuelta atrás:** apagar `mcp.http.enabled`; o borrar `data/clients.json` (vuelven los dos tokens
y se pierden los clientes); o revertir el código. La columna y la tabla nuevas de la base no
estorban al código anterior. Ojo: al revertir, los tokens de cliente dejan de valer y esas
configuraciones deben volver al remoto; y el heredado revocado vuelve a estar activo, así que si
se revocó por una filtración hay que **borrar `data/api_token_remote`** (o cambiar
`MEKA_REMOTE_TOKEN`) antes de arrancar.

## 7. Decisiones abiertas

1. **¿Claude y Gemini con manos o escritura de memoria de serie?** Recomendación: no; se añaden
   por cliente cuando haga falta (empezando por `manos:leer`).
2. **¿Cuándo apagar el token heredado?** Recomendación: a mano, tras comprobar que Telegram y
   MCP usan el suyo; sin caducidad automática.
3. **Tope de nube agotado sin modelo local capaz: ¿error o seguir en la nube?** Recomendación:
   error 429. Sin tope por defecto en ningún cliente.
4. **¿Activar `/mcp` por HTTP al entregar H2?** Recomendación: apagado; stdio cubre hoy los
   clientes previstos y así no hay superficie nueva hasta que la necesites.
