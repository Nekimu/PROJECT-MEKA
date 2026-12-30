# Changelog

Todos los cambios relevantes del proyecto. Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).

## [Sin publicar]

### Manos, emociones y hooks (T-140, T-141, T-142)
- **Manos**: preparar una carpeta de escritura ya no cambia permisos de archivos de fuera a través de una junction.
- **Emociones**: ya no se borra texto legítimo entre corchetes (`[love]` en código o INI, `[mood board]`), y un `---` dentro de un bloque de código no parte la respuesta.
- **Calidad**: hooks de `pre-commit` y `pre-push` (lint, sintaxis, secretos, datos personales y tests relacionados) y CI de la isla (JS y Go). Detalle en `CONTRIBUTING.md`.

### Isla: contrato 1.22 y pulido diario (T-134 a T-139)
- **Estado visible**: avisos de las copias, y estado de las copias, del cerebro y de los clientes en Ajustes.
- **Emociones y contexto**: usa la emoción que envía el Core (ya no la adivina por el texto) y manda `client.context` (solo `mode` y `locked`).
- **Reconexión**: una sola petición a `/v1/bootstrap`; las tareas hechas, borradas o creadas sin conexión se sincronizan antes y ya no reaparecen ni desaparecen.
- **Uso diario**: escena de café, tinte según la hora, prueba de expresiones en Skins, copiar el Brief, filtros en Notificaciones y posponer 1 h.
- **Escritorio**: varios monitores y DPI mixto, revisión visual en Chromium headless y sprites de los skins un 35 % más ligeros.

### Emociones, contexto y reconexión (T-124, T-126, T-127; contrato 1.22)
- **Emociones de Hanna**: 10 nuevas (19 en total). El modelo elige una por respuesta con `[MOOD:x]`, que se quita del texto antes de guardarlo, leerlo en voz alta o enviarlo; llega en `message` y en las respuestas de la API. Con el modelo local usa menos stickers y GIF que antes.
- **Contexto de escritorio** (`client.context`, solo la isla): modo y pantalla bloqueada, nada más, y solo en memoria. Jugando, en reunión o con vídeo a pantalla completa no hay resúmenes (los recordatorios sí suenan); bloquear cuenta como ausencia inmediata.
- **`GET /v1/bootstrap`**: todo lo que la isla pide al conectar, en una respuesta. Si una parte falla, va en `errors` y el resto llega.

### Estado visible y carpetas seguras (T-125, T-128, T-130; contrato 1.21)
- **Estado de las copias**: `GET /v1/backup/status` y el evento `backup.status`, que avisa a la isla si falta la frase, Drive no está, una copia falla o es antigua. Como mucho un aviso al día por destino.
- **Diagnóstico**: `brain_status` en `GET /v1/health` (si el cerebro puede responder y, si no, por qué) y `GET /v1/clients` (clientes, permisos y gasto del mes). Los tres, solo con el token completo.
- **Manos**: una carpeta con escritura que sea, contenga o esté dentro del proyecto, sus datos o su Python queda en solo lectura, con aviso al arrancar y en `python run.py config`.

### Agenda, arranque y auditoría de diciembre (T-115, T-116, T-120, T-122; contrato 1.20)
- **Tareas recurrentes**: «cada día a las 9», «cada lunes y jueves», «de lunes a viernes», «el día 1 de cada mes», desde el chat, MCP y la API (`repeat`). «Hecho» cierra solo esa vez; «deja de recordarme…» o borrarla termina la serie. Tras una ausencia, un único aviso. La base se migra al arrancar; la versión anterior no puede leerla después.
- **Ollama se arranca solo** (`ai.ollama_autostart`) si es de este equipo y no responde; si falta o falla, el chat lo explica.
- **Bot junto al Core**: `telegram.with_core` (apagado por defecto), un solo bot por usuario de Windows, y aviso claro si otro programa usa el mismo. El token del bot se borra de cualquier registro.
- **Telegram**: solo atiende chats privados; comandos y botones responden mientras el modelo piensa; menú de comandos y `/hoy`.
- **Borrar tareas desde fuera** (Telegram, MCP, clientes) pide permiso en la isla.
- **Manos**: los datos de MEKA (`data/`, `.env`, tokens, configuración local) son intocables aunque la carpeta autorizada contenga el proyecto, también por enlaces. `block_executables` incluye imágenes de disco, más instaladores y plantillas con macros.
- **Copias**: un `.mekabk` o un archivo de la carpeta de la nube sin cifrar se rechaza. Más claves ocultas en la copia de `config_local.yml`.
- **Diálogo de permiso**: los `details` del token remoto heredado se descartan; de dos respuestas, solo vale la primera.
- **Corregido**: lo dictado por voz en la isla va a tu agenda (antes, a otro usuario); un recordatorio privado espera a que la isla esté abierta; las notas de voz no se repiten en la isla; el cierre no espera sin límite a Drive ni a Ollama.

### Copias de seguridad (T-114)
- **Copia automática** de la base, `config_local.yml` (sin secretos) y `coordinacion/` en `data/backups/`, al arrancar y cada 24 h si la base cambió. Rota 7 diarias y 4 semanales (`backup` en `config.yml`).
- **Copia cifrada opcional** en una carpeta sincronizada (`backup.cloud_dir`): AES-256-GCM con una frase que no se puede recuperar.
- **`scripts/copia.py`**: `clave`, `crear`, `lista`, `verificar [--con-frase]` y `restaurar` en una carpeta vacía.
- Dependencia nueva: `cryptography` (vuelve a instalar `requirements.txt`).

### Registro, configuración y token (T-105, T-009)
- **Registro del Core en disco** (`data/logs/core.log`, 2 MB y 3 copias; `app.log_file`): sin conversaciones, contenido de notificaciones ni tokens. De los errores solo queda el tipo; el detalle sigue en la consola.
- **Configuración validada al arrancar** y con `python run.py config`. Un valor inválido o una clave mal escrita de seguridad o privacidad impide arrancar; en lo demás se avisa y se usa el valor por defecto. Los mensajes nunca muestran valores.
- **`?token=` ya no se acepta** en el WebSocket (`server.allow_query_token: false`).
- **Notificaciones**: un aviso que la app repone tras una ausencia no suena si su contenido es el mismo y no es más reciente que el retirado. Trazas DEBUG solo con metadatos.

### API para otros servicios (paquete H, olas 1 a 3: T-108 a T-112; contrato 1.18)
- **Un token por servicio** con permisos propios: `scripts/clientes.py` lo crea (se muestra una vez), lo limita, lo rota y lo revoca. Los permisos solo restan a lo que ya permite el token remoto; ninguno abre notificaciones ni datos privados.
- **Identidad**: la fija el token, no lo que diga el servicio. Cada uno solo entra en sus conversaciones. `GET /v1/client/me` dice quién es y qué puede hacer.
- **Diálogo de permiso**: campo `client` con el servicio que lo pide. Máximo de permisos pendientes por servicio (2; 5 para el token remoto heredado, también en las manos).
- **Revocar** cierra su WebSocket y anula lo que tuviera esperando permiso.
- **Gasto**: uso de nube por servicio y tope mensual opcional; agotado, solo modelos locales, y sin ninguno capaz, 429 `client_budget_exhausted`.
- **Chat sin permisos de memoria o tareas**: no guarda, no consulta ni apunta nada, y lo dice.
- **Errores con código** (`code` junto a `detail`) y autenticación documentada en OpenAPI.
- **Manos**: no se crean nombres con caracteres invisibles o que invierten el texto; los que ya existen se muestran escapados en el diálogo.

### Seguridad: auditoría del 9 dic 2026
- **`user.confirm`** solo acepta `approved` booleano: `"false"` ya no aprueba un permiso.
- **Imágenes privadas por defecto** (`ai.privacy.images: true`): se analizan con el cerebro local. Con `false` vuelven a ir a `ai.vision_provider`.
- **`ai.local_only`** también vale para la voz: sin motor local, la respuesta llega sin audio.
- `app.log_conversations: false` por defecto; `icacls.exe` y `explorer.exe` con ruta absoluta.

### Seguridad y privacidad (paquete G, T-106 y T-107; contrato 1.16)
- **El servidor decide el alcance del token remoto** (Telegram, MCP), no el cliente: `server/access.py` cierra toda ruta que no esté decidida. Ya no lee notificaciones, sistema, tareas privadas ni conversaciones de la isla, y por el WebSocket solo recibe `reminder.due` y `nudge` aptos para salir.
- **`/olvidar` desde Telegram** pide permiso en la isla. El token remoto no puede publicar `message` ni alertas con enlaces libres.
- **Voz**: lo privado (o las respuestas con datos privados) solo se sintetiza con un motor local; sin él, llega como texto. Antes iba a edge-tts.
- **Agenda**: fechas entre 2000 y 2100; una fecha absurda ya guardada no rompe la lista ni bloquea los demás avisos.
- **Reinicio**: una respuesta en curso al reiniciar la conversación no se guarda en la nueva.
- **Ollama** solo cuenta como local en este equipo y con modelos que no sean de nube; `local: true` para otra máquina tuya.
- **Presupuesto**: suma los tokens de caché de Claude, los rechazos facturados y el razonamiento de Gemini; avisa si un proveedor no tiene precio.
- Tope de cuerpo en todas las escrituras, mejor detección de contraseñas y `github_pat_`, y retirada de notificaciones cuyo reemplazo cae fuera del tope.
- `scripts/tareas.py` reintenta si Windows bloquea un instante el archivo del tablero.

### Seguridad (paquete D, cierra T-092)
- **Orígenes estrictos activados**: solo la isla (`127.0.0.1:8766`/`localhost:8766`, o `MEKA_UI_PORT`) y el propio Core; `server.strict_origins: true`.
- **Token del WebSocket fuera de la URL**: subprotocolo `meka.token.<token>` o cabecera; `?token=` queda obsoleto (`server.allow_query_token`) y los logs lo redactan.
- **ffmpeg** con `-protocol_whitelist file,pipe`, lista de formatos de audio en `/v1/voice` y rechazo de listas de reproducción; el Core genera el nombre de las subidas.
- **Límites** (`server.limits`): cuerpo JSON 256 KB (413), 5 permisos pendientes (429) y peticiones de escritura por minuto (240 completo, 60 remoto).
- El chat ya no se registra antes de detectar datos sensibles; lo privado no se registra.
- **Telegram** sin `ALLOWED_USER_IDS` deniega a todos (`telegram.allow_everyone` para abrirlo explícitamente).
- `/v1/health` sin token solo dice si el Core está vivo y su versión.

### Notificaciones, privacidad y presupuesto (T-102, T-032, T-010; contrato 1.15)
- **Reemplazos de notificaciones**: cuando WhatsApp (u otra app de mensajería) reemplaza su aviso con otra ID y el mismo contenido, el Core publica un solo `system.notification` con `replaces` y `silent`; abrir o descartar funciona con la ID vieja y el modo concentración no lo cuenta.
- **Telegram `/privado` y `/publico`**: la conversación pasa a usar solo el modelo local; volver a público reinicia la conversación.
- **Presupuesto de la nube** (`cloud.budget`, desactivado con `monthly_usd: 0`): gasto estimado por tokens, `budget.low` al 80 % y al 100 %, y caída a modelos locales; `GET /v1/budget`.

### Rendimiento (paquete F, cierra T-101)
- winrt se importa en segundo plano; límite del token remoto a 120 escrituras/min con un reintento ante 429.

### Rendimiento (paquete E, cierra T-100)
- La primera lectura del sistema (música, batería, notificaciones) ya no retrasa el arranque: corre en segundo plano y publica los eventos de siempre al terminar.
- Línea de log con el tiempo de cada fase del arranque; arranque medido en reposo: ~2,3 s.
- Test del monitor en vivo de 30 s a 0,5 s; marcador `slow` para `pytest -m "not slow"` en local (la CI ejecuta todo).

### Tablero
- `cierra T-1, T-2 y T-3` en un commit cierra todas; avisos de tareas hechas con cambios sin commitear y de trabajo sin tarea en curso.
- `tests/test_pet_modulos.py` vigila el frontend modular: módulos referenciados, orden de carga, `node --check` y tope de `innerHTML` con plantillas.

### Documentación
- Docs alineados con el token obligatorio, la poda de las manos y la isla con puerto fijo; `docs/AUDITORIA.md` pasa a `docs/historico/`.
### Robot de escritorio (ESP32-S3)
- **`robot/`: firmware de MEKA Bot** ([guía](robot/README.md)): escucha al tocar la estrella, habla con la voz del personaje, pone 11 caras, hace gestos y dice los avisos. La lógica es C++ sin Arduino y se prueba en el PC, también contra un MEKA Core real (`tests/test_robot_firmware.py`). Ruedas apagadas de fábrica. Sin probar todavía en una placa.
- **Firmware de MEKA Mecha** ([guía](robot/MECHA.md)): segundo cuerpo, con dos placas. La principal lleva cara (320 x 170), voz, cinco servos con corte de corriente por software, batería y sensores; la de la base, tres ruedas omnidireccionales y seis sensores de borde, y se para sola si no recibe órdenes. Comparte cerebro, voz y red con MEKA Bot. Ruedas apagadas de fábrica. Sin probar todavía en una placa.
- **Primera prueba en la mesa**: órdenes `caras` (las 11 seguidas), `cara auto` y `eco` (graba y repite tu voz, sin WiFi ni núcleo); `estado` separa el WiFi del núcleo. `robot/simulador/` la enseña en el navegador con el mismo código de la placa.
- **Pantalla de pruebas** en los dos robots: los sensores en la propia pantalla, sin USB.
- **Sensor de inclinación (MPU-6050)**: las ruedas paran si el robot se levanta, se inclina o vuelca, y no arrancan sin ese sensor. Todo el I2C va en una sola tarea.
- **`robot/piezas/`**: un STL por pieza, ya orientado sobre la cama, y una probeta para probar los encajes antes de imprimir lo grande. Dos bandejas nuevas sujetan la electrónica.
- **`robot/COTIZACION.md`**: coste de imprimirlo y comprarlo todo, comparado con adaptar un kit hexápodo.
- El robot entra con el token remoto o con uno propio (`scripts/clientes.py crear robot`), en la conversación `remote:robot`. Por el WebSocket solo recibe recordatorios y avisos aptos para salir del equipo (`server/remote_view.py`): las caras de «agente trabajando», «permiso pendiente» y concentración están en el firmware, pero el Core ya no le manda esos eventos.
- `speak_all` en `/v1/chat` y `/v1/voice`: sintetiza todas las frases, no solo las marcadas con `[AUDIO]`.
- `GET /v1/audio/{id}?format=wav`: PCM mono de 16 bits y 16 kHz, sin decodificador en el microcontrolador.
- `user: "me"` (el dueño) también vale en `/v1/chat`, `/v1/voice` y `/v1/files`. Contrato 1.19.

### Agente de carpetas (Claude Agent SDK)
- **`core/agent/`, `GET /v1/agent` y `POST /v1/agent/tasks`**: tareas de varios pasos sobre una carpeta autorizada (*«¿qué facturas hay de noviembre en Descargas?»*) con el [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview). Apagado por defecto (`agent.enabled`).
- **Solo puede usar las manos de MEKA**: sin herramientas propias del SDK (ni terminal, ni escritura, ni web), solo `listar`, `leer` y `buscar` con las reglas de `hands`. `dontAsk` + hook `PreToolUse` niegan todo lo demás; no carga la configuración de Claude Code del equipo.
- Privacidad y coste: nunca entra en carpetas `private`, se apaga con `ai.local_only`, rechaza tareas con datos sensibles, presupuesto y pasos máximos por tarea, una tarea a la vez y registro de cada ejecución (sin contenido). La mascota lo sigue con `agent.*`. Solo con el token completo; respeta `cloud.budget` y su gasto cuenta en él. Contrato 1.19.
- `claude-agent-sdk` en `requirements-cloud.txt`; requiere `ANTHROPIC_API_KEY`.

### Calidad del código
- **Límite de 500 líneas por archivo de código** con trinquete: `scripts/limite_lineas.py`, hook `.githooks/pre-commit` y test en CI. Los archivos que ya lo superaban constan en `scripts/limite_lineas.json` con su máximo actual: solo pueden bajar (`ajustar`).

### Rendimiento (paquete C)
- **Embeddings a demanda**: sin pregunta explícita, la memoria semántica solo busca si el usuario tiene recuerdos y el mensaje no es trivial; «hola» ya no carga embeddinggemma. `memory.semantic.keep_alive` por defecto `"2m"` (antes 0).
- **Poda de las manos**: `hands.restore_keep` (200 por carpeta); lo podado ya no se deshace (error 410) y `git gc --prune=now` corre en un hilo como mucho una vez al día. Los puntos de restauración nuevos cuelgan de `refs/meka/ops/` (sin cadena de commits).
- **Purgas**: `sessions.max_age_days` (90) borra conversaciones sin uso; la poda de `runs` corre cada 50 inserciones.
- Las excepciones tragadas dejan una línea de registro (sin contenido personal).

### Seguridad de la API (paquete A)
- **Token siempre obligatorio**: sin `MEKA_API_TOKEN`, el Core genera uno al arrancar y lo guarda en `data/api_token` (S1). Desaparece el modo «sin token» en que cualquier proceso local aprobaba permisos de las manos.
- **Dos alcances**: token completo (isla) y token remoto (`MEKA_REMOTE_TOKEN` o `data/api_token_remote`; lo usan MCP y Telegram). El remoto fuerza `include_private=false` en manos, memoria y tareas, no puede listar ni responder permisos (403) y su WebSocket es de solo lectura (S2). `include_private` solo puede bajar el acceso.
- **Origins más estrictos** (S3): `server.strict_origins` (transitorio en `false` hasta que la isla use un puerto fijo); en `true` solo se admiten el origen del Core, `tauri://localhost` y `server.allowed_origins`.
- `scripts/iniciar_meka.cmd` pasa el token completo a la isla (`MEKA_API_TOKEN`).

### Núcleo: aislamiento, radar y arranque (diciembre 2026)
- **Aviso de juegos gratis de Epic (T-096)**: `core/free_games.py` consulta la lista pública de promociones y publica un `radar.alert` (`category: "Juegos gratis"`, `badge: "GRATIS"`, `source: "epic"`). Solo avisa: MEKA no maneja cuentas, cookies ni credenciales y nunca abre el enlace (lo abre la isla si haces clic). Desactivado por defecto (`radar_free_games.enabled`). Descarga acotada (10 s, 512 KB, sin redirecciones, solo JSON), URL reconstruida desde un slug validado, dedupe en `data/radar_free_games.json`, backoff hasta 24 h. `POST /v1/events` con esa categoría exige una URL de `safe_store_url` (tienda de Epic o Steam). Campo extra `source` en `radar.alert` (el contrato permite campos extra; sin cambio de versión).
- **Manos con aislamiento del sistema (T-042)**: la escritura se activa. Cada cambio aprobado lo ejecuta un proceso de **integridad baja** de Windows que solo puede escribir en las carpetas `writable` (etiquetadas con `icacls`); sin administrador ni RAM extra. Evaluado frente a usuario restringido y Docker/WSL2 en `docs/MANOS_AISLAMIENTO.md`. Nuevo `hands.sandbox`.
- **Cerebro automático (`model: auto`)**: MEKA elige el modelo local según RAM, CPU y GPU, se ajusta a lo descargado y avisa si cambias de equipo (`ai/hardware.py`, `scripts/elegir_modelo.py`). En el portátil de referencia, Gemma 4 E2B.
- **Contrato 1.13 · `radar.alert`**: el Core valida el enlace (solo `https://` o un `.html` en un disco local; nunca rutas de red UNC, que filtrarían el hash NTLM, ni `http`), el color y las longitudes.
- **Arranque con Ollama lento**: el diagnóstico reintenta ~2 min sin errores CRITICAL falsos.
- **Notificaciones de Windows (T-073)**: un toast roto ya no vacía la bandeja, plantillas antiguas, nombre de la app desde el AUMID y alias en filtros y en el modo concentración («Teams» = «Microsoft Teams»).

### Compañera de escritorio (Go + Pixel Art)
- **App de escritorio nativa en Go** (`pet/desktop/`): cliente ultraligero con Microsoft Edge WebView2, ventana fija (`300×390 px`) no redimensionable, siempre visible (`Always on Top`) sobre cualquier ventana, fondo 100 % transparente con DWM/COM y cero dependencias de Rust ni de interfaces en Python.
- **Pixel Art animado y física táctil**: avatares `dva_pixel` y `clawd_pixel` con WebP animados en 64×64 escalados `NEAREST`, sombras dinámicas reactivas que se comprimen/expanden con saltos y respiración, y respuesta elástica interactiva al hacer clic o arrastrar.
- **Barra lateral oculta desplegable**: cajón semitransparente con selector de personajes, interruptores de apariencia (Pixel/HD, claro/oscuro) y conexión con MEKA Core, integrado en la ventana fija sin saltos ni cierres involuntarios.

### Filosofía: compañera de productividad
- El Tamagotchi pasa a ser solo **inspiración para interactuar y conversar** con el asistente. Sin mecánicas de cuidado (alimentar, energía, saciedad, ánimo, afecto, desbloqueos): MEKA ayuda, no distrae. `docs/VISION.md` actualizado.
- **Modo concentración** (`core/focus.py`, `/v1/focus`): durante un bloque de trabajo el núcleo retiene notificaciones, música y avisos de agentes, deja pasar permisos, errores, apps importantes y la batería crítica, y al terminar envía un resumen de lo que esperó (`focus.started` / `focus.ended`, contrato 1.9).

### Seguridad y fiabilidad (revisión del backend)
- Telegram y MCP ya no reciben datos privados en las respuestas aunque el cerebro sea local; sin token, el núcleo rechaza peticiones con un `Host` ajeno (*DNS rebinding*).
- Las acciones hechas por la API (botón «Hecho» de Telegram, permisos) llegan a la isla al instante; el WebSocket de la isla no se cae por un mensaje que falla, y Telegram se recupera solo.
- Fechas (*«a las 12 de la noche»*, *«el 20 hay que…»*, 29 de febrero), notificaciones con la bandeja llena, carátulas que llegan tarde y avisos al arrancar.
- `scripts\iniciar_meka.cmd` y `tests/test_pet_contract.py` (la isla y el núcleo hablan el mismo contrato).

### Agenda y Hanna proactiva
- **Carátulas**: `system.media` trae `album` y `artwork` (URL de la imagen que el reproductor entrega a Windows, p. ej. Spotify); se lee solo al cambiar de canción (~40 ms) y se sirve en `GET /v1/system/media/artwork`. Contrato 1.12.
- **«Mientras no estabas…»**: al volver tras `welcome_minutes` sin tocar el equipo, Hanna te resume los avisos que sonaron, lo vencido y cuántas notificaciones llegaron (`nudge` con `kind: welcome`, solo en la isla).
- El resumen ya no repite lo que se acaba de avisar (te llegaban dos mensajes sobre lo mismo).
- **Avisos en Telegram** cuando no estás frente al equipo (la isla cerrada o `away_minutes` sin tocar teclado ni ratón, `proactive.remote: away`): el aviso llega con botones *✅ Hecho*, *⏰ 10 min* y *⏰ 1 h*, y `/tareas` lista lo pendiente. Nunca salen las tareas privadas ni las notificaciones de Windows (`shareable`). Solo al dueño del bot; los botones también comprueban `ALLOWED_USER_IDS`. Contrato 1.11.
- **Tareas y recordatorios hablando**: *«recuérdame pagar la luz antes del 15»*, *«apunta comprar pan»*, *«¿qué tareas me quedan?»*, *«ya pagué la luz»*. Las fechas en español (*«mañana a las 5 de la tarde»*, *«en media hora»*, *«el viernes»*, números escritos) se entienden **sin el modelo**: funciona con cualquier cerebro, con la transcripción de una nota de voz y aunque el cerebro no responda.
- La confirmación y la lista son exactas (no las redacta el modelo) y el cerebro recibe la agenda real como contexto para no inventar tareas. Lo dicho en privado se guarda como privado y no llega a la nube ni al MCP.
- **Hanna proactiva** (`core/tasks/proactive.py`): avisa a su hora (`reminder.due`) y, de vez en cuando, resume lo vencido, lo de hoy y las notificaciones nuevas (`nudge`). Una consulta a SQLite por minuto, sin IA; respeta horas de silencio, modo concentración, la conversación en curso y un límite diario.
- API `/v1/users/{user}/tasks` (listar, crear con fecha en lenguaje natural, hecha, reabrir, posponer, borrar), `/v1/proactive` y `POST /v1/proactive/check`; WebSocket `user.task`; herramientas MCP `tasks`, `add_task` y `complete_task`. Contrato 1.10.

### Dynamic Island: datos del sistema (backend)
- **Música en reproducción** de cualquier reproductor de Windows (SMTC) y **batería**: eventos `system.media` y `system.battery`, solo cuando cambian; controles con `user.media` (pausa, siguiente, anterior).
- **Notificaciones de Windows**: `system.notification` / `system.notification_removed`, con apps permitidas o bloqueadas, **códigos de verificación ocultos** y textos sensibles ocultos. Privadas: nunca van a la nube, a la memoria ni al MCP. Se pueden descartar o abrir la app.
- `GET /v1/system` y `GET /v1/system/notifications` para los clientes que se conectan tarde.
- **Corregido: la isla no veía Spotify ni las notificaciones al arrancar.** La app de Go sirve la mascota en `127.0.0.1:<puerto>`, otro origen para el navegador, y el Core no enviaba cabeceras CORS: WebView2 bloqueaba las lecturas REST y las acciones con POST, y solo llegaba el WebSocket. Ahora los orígenes permitidos pueden usar la API (las webs ajenas siguen rechazadas).
- El Core lee música, batería y notificaciones **antes** de aceptar clientes, y cada cliente nuevo recibe por WebSocket el estado actual de `system.media` y `system.battery` (salvo en modo concentración).
- La isla muestra el reproductor **que está sonando**, aunque Windows marque como actual otro en pausa (p. ej. un vídeo del navegador).

### Enrutamiento por capacidades
- Cada cerebro declara lo que entiende de forma nativa (`text`, `vision`, `audio`, `pdf`) y `config.yml` lo corrige por modelo. El objetivo del asistente es fijo; la ruta interna se elige según el cerebro:
  - **Notas de voz**: si el cerebro oye (Gemini; Gemma 4 vía llama.cpp, T-054), la nota va tal cual y **se omite la transcripción**; si no, faster-whisper.
  - **PDF**: si el cerebro lo lee (Claude, Gemini), va el documento entero (tablas y maquetación); si no, se extrae el texto.
  - Si la ruta nativa falla, se usa la clásica. `stt.mode: always` fuerza la transcripción.
- El audio sin transcribir no pasa por el detector de datos sensibles: solo va a cerebros locales salvo `ai.privacy.audio_to_cloud: true`.
- Telegram ya no dice "no te entendí" cuando la respuesta llega sin transcripción.

### Servidores compatibles con OpenAI
- Nuevo cerebro `openai_compat`: **llama.cpp** (`llama-server`), LM Studio, vLLM u Ollama por `/v1`. Envía imágenes (`image_url`) y audio (`input_audio`): la vía para usar **Gemma 4 con audio nativo** en local (probado con Gemma 4 E2B en llama.cpp: la nota de voz llega sin transcribir). `thinking: false` evita que los modelos que razonan devuelvan la respuesta vacía; si solo llega razonamiento, cuenta como fallo y se usa la ruta clásica. Cuenta tokens, y solo se considera local si su dirección es de este equipo.

### Voz a texto
- **faster-whisper** pasa a ser el motor por defecto (`ai/stt/`, un módulo por motor como el TTS) y openai-whisper queda de respaldo. Medido con la misma nota de voz: misma transcripción, ~15-20 % más rápido y **~3 veces menos RAM** (179 MB frente a 536 MB). El audio se decodifica con FFmpeg, así que no depende de PyAV.
- **Instalación base sin PyTorch**: openai-whisper pasa a `requirements-whisper.txt` (opcional). La instalación base resuelve 71 paquetes sin PyTorch, frente a 86 con él; el CI ya no instala PyTorch.

### Manos (fase 3)
- **Lectura** de carpetas autorizadas (`hands.folders`): listar, leer (también PDF, DOCX y XLSX) y buscar, por API y MCP. Sin escapes (`..`, enlaces simbólicos), archivos sensibles siempre protegidos y carpetas `private` ocultas al MCP.
- **Escritura** (escribir, mover, borrar, crear carpetas) con permiso por cambio, punto de restauración en un git "sombra" y deshacer. Activa desde T-042 con aislamiento de integridad baja.

### Contrato y pruebas
- Contrato **1.4 → 1.8** (siempre aditivo, con su historial en `core/contract.py`).
- Colección de Postman: 35 peticiones y 44 comprobaciones.

### Modularidad (backend)
- **`server/` dividido por responsabilidades**: `app.py` solo compone la aplicación; las rutas viven en `server/routes/` (estado, conversación, voz, memoria y eventos), la seguridad en `security.py`, los modelos en `schemas.py` y las dependencias en `deps.py`. Mismas rutas y contrato.
- **Voz como paquete `ai/tts/`** con la interfaz `TTSEngine`: un módulo por motor (`edge.py`, `piper.py`, `qwen.py`), conversión a OGG en `audio.py` y respaldo entre motores en `service.py`. `TTSService.unload_qwen()` pasa a `unload()`.
- Del motor y la memoria salen `core/audio_store.py` (audios pendientes de descarga), `core/history.py` (historial por conversación), `core/textsearch.py` (normalización y vectores) y `core/legacy_import.py` (migración de `memory.json`).
- **Guardia de tamaño** (`tests/test_modularidad.py`): ningún módulo del backend supera 300 líneas.
- `config_local.yml` (ignorado por git) se mezcla sobre `config.yml` para ajustes de un solo equipo, como un modelo ligero de pruebas.
- **Coordinación entre agentes** (`coordinacion/`, `scripts/tareas.py`): tablero de tareas compartido con Antigravity, con estados automáticos desde git y protección de áreas.

### Cerebro intercambiable
- **Adaptadores de IA** (`ai/providers/`): Ollama (local), **Claude** (SDK oficial de Anthropic, `claude-opus-5-5` con `effort: low`, reintento automático si un filtro lo rechaza) y **Gemini** (`google-genai`, `gemini-flash-latest`). Los tres reciben el mismo prompt del personaje.
- **Enrutamiento** en `config.yml`: `ai.provider` (conversación), `ai.vision_provider` (imágenes), `ai.fallback_provider` (si el principal falla o se niega) y `ai.local_only` (nada sale del equipo).
- Las opciones de Ollama pasan a `ai.providers.ollama.*`. SDKs de la nube opcionales en `requirements-cloud.txt`; claves `ANTHROPIC_API_KEY` y `GEMINI_API_KEY` en `.env`.
- `/v1/health` indica qué cerebro usa cada tarea.

### Memoria en SQLite
- `memory.json` se sustituye por **SQLite** (`data/meka.db`): escrituras transaccionales, búsqueda **FTS5** que ignora tildes y plurales y ordena por relevancia, e **historial de chat persistente** (`memory.persist_history`). Evaluación frente a JSON y PostgreSQL en [`docs/MEMORIA.md`](docs/MEMORIA.md).
- **Memoria semántica** (`core/semantic.py`): recuerda por significado con embeddings locales (`embeddinggemma` en Ollama) guardados en la misma base y comparados con `sqlite-vec` (o en Python si no está). Búsqueda híbrida: significado + palabras. Recuerda sin que preguntes cuando algo está muy relacionado (`memory.semantic.auto_recall_similarity`). Sin Ollama, sigue buscando por palabras.
- `GET /v1/users/{id}/memories?q=` y la herramienta MCP `memories(query)` buscan por significado; `scripts/semantic_check.py` ayuda a calibrar los umbrales.
- **Migración automática**: el `memory.json` existente se importa al arrancar y se renombra a `memory.json.migrated`.

### MEKA Core: servidor local con canales como clientes
- **MEKA Core** (`server/app.py`, `core/engine.py`): servidor FastAPI en `127.0.0.1:8765` con API REST (chat, voz, archivos, síntesis de voz, memoria, eventos) y WebSocket `/v1/events` con el contrato de la mascota. Documentación interactiva en `/docs`.
- **Seguridad del servidor**: solo escucha en este equipo por defecto; fuera de `127.0.0.1` exige `MEKA_API_TOKEN` (si no, se niega a arrancar). Rechaza peticiones de webs ajenas (`Origin`) para que una página cualquiera no pueda usar MEKA desde el navegador. Límite de subida configurable.
- **Bus de eventos** (`core/events.py`): la mascota piensa (`emotion: thinking`) y dice lo que MEKA responde por cualquier canal (`server.broadcast_messages`). Los agentes externos publican `agent.working`, `agent.done`... con `POST /v1/events`.
- **Canal de Telegram** (`channels/telegram/`, antes `bot/`): ya no carga modelos ni toca la memoria; habla con MEKA Core por HTTP (`channels/client.py`), así que puede ir en otro equipo. Las fotos, documentos y notas de voz se descargan en memoria, sin archivos temporales.
- **Canal MCP** (`channels/mcp/`, `requirements-mcp.txt`): MEKA como herramienta de Claude Desktop, Claude Code, Gemini CLI o Cursor, con `pet_status`, `pet_emotion`, `chat`, `remember` y `memories`.
- `run.py` con modos: `all` (por defecto: núcleo + Telegram), `core`, `telegram` y `mcp`.
- La mascota se conecta a `ws://127.0.0.1:8765/v1/events` (antes `/events`) y acepta `?token=`.

### Todo configurable
- Nuevas secciones en `config.yml`: `server` (host, puerto, URL, orígenes, límite de subida, difusión, caducidad de audios), `paths` (memoria y temporales), `memory` (frase para recordar, disparadores y límite de búsqueda) y `mcp`.
- `telegram.typing_delay` controla las pausas de "escribiendo…" (antes fijas); `0` las desactiva.
- Variables nuevas en `.env`: `MEKA_API_TOKEN` y `MEKA_CORE_URL`.
- Rutas de Piper relativas al proyecto (`models/piper/...`) en lugar de `C:/ProjectMEKA/...`.

### Eliminado (código que ya no encaja con la nueva arquitectura)
- `bot/`: sustituido por `channels/telegram/`.
- Instancias globales creadas al importar (`ai_service`, `stt_service`, `tts_service`, `memory_system`, `persona`): ahora las crea MEKA Core una sola vez.
- `ai.system_prompt_file` y `read_prompt_override`: la personalidad vive en `personas/`.
- Claves antiguas de Piper en la raíz de `tts` y `tts.output_dir`; `media.*` pasa a `telegram.stickers` / `telegram.gifs` (son `file_id` de Telegram).
- Carpetas `temp_audio/` y `temp_media/`: todo lo temporal va a `temp/`.

### Filosofía híbrida
- **Personajes intercambiables** (`personas/`): cada paquete define personalidad (`persona.md`), nombre, voz y frases del bot (`persona.yml`). Se elige con `persona:` en `config.yml` o `MEKA_PERSONA`. Incluye MEKA (inspirado en D.Va, por defecto), Marin y Yotsuba.
- Ya no hay texto de ningún personaje fijo en el código: saludos, acuses de voz, errores, comandos y registros salen del paquete activo.
- Las reglas de formato (`---`, `[AUDIO]`, `[STICKER]`, `[GIF]`) son comunes y se añaden a cualquier personalidad.
- `docs/FILOSOFIA_HIBRIDA.md`: nueva dirección del proyecto, con el estado real del repositorio.
- README, visión y banner actualizados.

### Eliminado
- Audios de referencia de voces de terceros (`audio/`). Qwen3-TTS solo debe clonar tu propia voz o una con permiso, guardada en `voices/` (ignorada por git). El motor por defecto pasa a ser Edge-TTS, con la voz definida por cada personaje.

### Añadido
- **Prototipo de mascota de escritorio** (`pet/`): máquina de estados con 9 estados animados, Tamagotchi no punitivo (energía, saciedad, ánimo, afecto) con progreso offline, menú contextual, chat, personajes desbloqueables, vista previa en pixel art y cliente WebSocket del contrato de eventos de MEKA Core.
- Envoltorio de escritorio con **Tauri 2**: ventana transparente, sin bordes y siempre visible.
- 4 personajes a partir de arte original: MEKA, Nekimu, Espadachina y Kitsune.
- `pet/tools/stickerize.py`: recorta el fondo de stickers y los convierte a WebP con transparencia.
- `docs/VISION.md`: visión, arquitectura, contrato de eventos, guía de arte y mecánicas.
- Test que valida el manifiesto de personajes.
- Tests de los paquetes de personaje y de la selección por configuración.
- Tests del servidor, del cliente, del WebSocket, del canal MCP y de los manejadores de Telegram contra MEKA Core (104 tests en total).

## [1.1.0] — 2026-10-15

Auditoría completa del proyecto. Detalle en [`docs/historico/AUDITORIA.md`](docs/historico/AUDITORIA.md).

### Corregido
- **El bot no arrancaba en una instalación limpia**: `python-telegram-bot==20.*` y `ollama` sin fijar entraban en conflicto por `httpx`; pip resolvía PTB 20.7 (sin `ReactionTypeEmoji`) y `ollama` 0.1.7 → `ImportError` al iniciar.
- **Los documentos nunca se procesaban**: se usaba `filters.Document` (un espacio de nombres) en lugar de `filters.Document.ALL`, lo que lanzaba `AttributeError` con cada documento, sticker o vídeo.
- **El chat dejaba de funcionar tras enviar una foto**: la ruta de la imagen (ya borrada) quedaba en el historial y todas las respuestas siguientes fallaban hasta reiniciar.
- Los mensajes **editados** provocaban `AttributeError` (`update.message` es `None`).
- La reacción ❤️ usaba un emoji con selector de variación que Telegram no acepta.
- La **temperatura** de `config.yml` se ignoraba (estaba fija a 0.8).
- Las llamadas a Ollama, Whisper, Qwen-TTS y la lectura de documentos **bloqueaban el event loop**.
- Whisper se ejecutaba fuera del lock de RAM y podía coincidir en memoria con Ollama/Qwen.
- Audios TTS que quedaban en disco si fallaba el envío; mojibake en `ai/tts.py`.
- Stickers y GIFs con IDs inventados que siempre fallaban en silencio.
- Rutas relativas al directorio de ejecución (fallaba al lanzar el bot desde otra carpeta).
- `.doc` y `.xls` se anunciaban como soportados pero no podían leerse.
- El análisis de documentos e imágenes borraba el texto entre paréntesis ("200 € (IVA incluido)" llegaba como "200 €").
- Los mensajes de más de 4096 caracteres (p. ej. `/recuerdos` con muchos recuerdos) eran rechazados por Telegram; ahora se trocean.

### Seguridad y privacidad
- Lista blanca de usuarios con `ALLOWED_USER_IDS` (antes cualquiera podía usar el bot).
- Historial de conversación **por chat** y memoria persistente **por usuario** (antes era global y compartido entre todos los usuarios). Migración automática del formato antiguo de `memory.json`.
- Los errores internos ya no se muestran al usuario ni se vuelca el contenido de los mensajes en los logs.
- Escritura atómica de `memory.json` y copia de seguridad si está corrupto.

### Añadido
- Comandos `/reset`, `/recuerdos` y `/olvidar`, y menú de comandos en Telegram.
- Conversión de audio a OGG/Opus (nota de voz nativa de Telegram) y motor TTS de respaldo.
- Caché del *voice prompt* de Qwen-TTS: la voz de referencia se procesa una vez por carga.
- Personalidad configurable desde un `.txt`/`.md` (`ai.system_prompt_file`).
- Opciones nuevas en `config.yml`: `keep_alive`, `history_size`, `options`, `stt.*`, `documents.max_chars`, `media.*`...
- README renovado con banner, ejemplo de conversación, inicio rápido por sistema operativo y hoja de ruta.
- Lectura de tablas en DOCX, de `.md` y `.csv`; corte temprano en PDFs largos.
- 56 tests automatizados, ruff, GitHub Actions, Dependabot y plantillas de issues/PR.

### Cambiado
- Dependencias actualizadas: `python-telegram-bot` 22.x, `ollama` 0.6.x. Eliminadas `pandas` y `pydub` (no necesarias). Qwen-TTS pasa a `requirements-qwen.txt`.
- Los scripts manuales (`verify_ollama`, prueba de TTS, listado de voces) pasan de `tests/` a `scripts/`.
- Código común extraído a `ai/text_utils.py` y `core/documents.py`.

## [1.0.0] — 2026-06-25

- Versión inicial: bot de Telegram con Ollama, Whisper, Qwen-TTS/Edge-TTS, análisis de imágenes y documentos y memoria persistente.
