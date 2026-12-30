# Manual Completo del Frontend de Project MEKA (v2.3 · Contrato Core `1.22`)

> Guía de referencia completa sobre el funcionamiento de la interfaz de escritorio (**Dynamic Island**), arquitectura frontend, navegación, todos los botones y menús, modos operativos, comportamientos automáticos, atajos de teclado y evidencias visuales capturadas en tiempo real contra **MEKA Core `1.22`**.

![MEKA Dynamic Island ejecutándose en vivo sobre el escritorio de Windows a 150% DPI](images/01_escritorio_isla_en_vivo.png)
*Figura 1 · MEKA Dynamic Island flotando en vivo sobre el escritorio de Windows (150% DPI).*

---

## 1. Arquitectura y Funcionamiento General del Frontend

El frontend de MEKA está formado por dos capas acopladas de forma local en `127.0.0.1`:

| Capa | Ubicación | Función principal |
| :--- | :--- | :--- |
| **Host Nativo Windows (Go + WebView2)** | `pet/desktop/` (`MEKA.exe`) | Ventana transparente sin bordes (`WS_EX_TOOLWINDOW`, sin aparecer en la barra de tareas), región física `SetWindowRgn` + `click-through` adaptativo, bandeja del sistema (`Tray`), soporte multi-monitor con coordenadas negativas y DPI mixto (`100%–200%`), servidor estático local en `127.0.0.1:8766` y sensores nativos de Windows (`win.context`, `win.session`, energía, red, volumen, dispositivos, pantalla completa y Snipping Tool). |
| **Interfaz Web (HTML/CSS/JS modular)** | `pet/web/` (`index.html`, `js/`, `css/`, `skins/`, `scenes/`) | UI inspirada en Dynamic Island / Samsung One UI 9 Brief sin frameworks pesados (`0 innerHTML` en lógica JS), motor de resortes físicos (`widthSpring`, `heightSpring`, `radiusSpring`), motor modular **Paper-Doll v2.3** (cuerpo + cabeza + escenas compartidas), cliente WebSocket/REST para **MEKA Core `1.22`** (`127.0.0.1:8765`) y almacenamiento offline local de tareas/Radar. |

### Flujo de Arranque y Conexión con MEKA Core (`1.22`)
1. **Inicio limpio:** `MEKA.exe` arranca oculta mientras WebView2 carga assets, valida conexión y se revela centrada en la parte superior del monitor activo (salvo que se inicie con `-hidden`).
2. **Autenticación segura:** El token completo (`MEKA_API_TOKEN` o `data/api_token`) se inyecta de forma aislada al origen local (`127.0.0.1:8766`) y se envía al Core mediante subprotocolo WebSocket `meka.token.<token>` y cabecera HTTP `Authorization: Bearer <token>`.
3. **Reconexión atómica (`GET /v1/bootstrap?session=ws:pet`):** Al abrirse el WebSocket, la isla hidrata en **una sola petición** salud/cerebro, modo concentración, batería/multimedia, notificaciones, confirmaciones pendientes, presupuesto API, privacidad de sesión, tareas, estado proactivo, resumen de ejecuciones y copias de seguridad.
   - Si alguna clave viene en `errors` (ej. `backup: "timeout"`), la isla reintenta **únicamente** esa ruta individual.
   - Si existen cambios offline locales en tareas (tombstones de hecha/borrada o tareas nuevas sin sincronizar), primero sincroniza esos cambios y luego descarga la lista fresca del servidor para evitar que reaparezcan tareas cerradas.
   - Si el Core es antiguo y responde `404` en `/v1/bootstrap`, cae automáticamente a las rutas individuales clásicas.

---

## 2. Estados de la Dynamic Island y Navegación Principal

La isla opera en **3 formatos físicos** sobre una ventana fija de `400×600 CSS` (escalada automáticamente según el DPI del monitor):

1. **Modo Píldora Colapsada (`236 px` ancho):** Muestra una de las 3 tarjetas **Samsung Brief** (`Avatar`, `Media` o `Notifs`). En el brief de Avatar, `#miniThumb` muestra siempre el **sprite animado de cuerpo completo** del personaje activo.
2. **Modo Aviso Compacto Split (`#stageCompactNotif`):** Cuando llega una notificación nueva estando la isla colapsada (o una alerta de Radar), muestra únicamente el **avatar a la izquierda** y la **tarjeta de notificación a la derecha** (con scroll oculto si el texto es largo), auto-ocultándose tras unos segundos y pausando el temporizador si pasas el cursor encima.
3. **Modo Expandido (`352 px` ancho, alto dinámico):** Despliega la cabecera superior (`#stageTop`), banners contextuales y **una sola de las 6 vistas mutuamente excluyentes** en `#stageShelf`.

![Estados colapsados de la píldora (Brief Avatar, Brief Media) y Aviso Compacto Split en vivo](images/02_estados_colapsados_y_aviso_compacto.png)
*Figura 2 · Capturas en vivo de los formatos compactos: píldora Brief Avatar (`Stand By`), Brief Media reproduciendo y Aviso Compacto Split de Radar.*

```mermaid
flowchart TD
  Pill["Píldora Colapsada (Brief: Avatar / Media / Notifs)"]
  Pill -->|"Clic en píldora / brief"| Expand["Isla Expandida (352px)"]
  Pill -->|"Rueda del ratón sobre cápsula"| Cycle["Alterna Brief: Avatar ↔ Media ↔ Notifs"]
  Expand -->|"Clic en cabecera (#stageTop) / Esc / Clic fuera"| Pill

  Expand --> VHero["1. Hero (Avatar + Hanna Brief + Chat)"]
  Expand --> VSkins["2. Personajes y Skins (≡)"]
  Expand --> VMedia["3. Reproductor Multimedia (Brief Media)"]
  Expand --> VNotifs["4. Notificaciones / Radar / Pendientes (Brief Notifs)"]
  Expand --> VFocus["5. Modo Concentración"]
  Expand --> VSettings["6. Ajustes y Modos (···)"]

  VNotifs --> TNotifs["Tab Notifs (Filtros: Todas / Hoy / No vistas / App)"]
  VNotifs --> TRadar["Tab Radar (Novedades + Roadmap HTML)"]
  VNotifs --> TTasks["Tab Pendientes (Crear + Recurrencia + Snooze)"]
```

### Reglas de Expansión y Auto-Colapso
- **Expandir:** Clic en la píldora (abre la vista correspondiente al Brief activo: `Avatar → Hero`, `Media → Reproductor`, `Notifs → Notificaciones`). Pasar el cursor encima **nunca** auto-despliega la isla para no interrumpir tu trabajo.
- **Replegar:** Clic en la cabecera (`#stageTop`), clic fuera de la isla, pérdida de foco de la ventana (`blur`), salir el cursor (`mouseleave`, ~350 ms) o tecla `Escape`.
- **Bloqueo inteligente de auto-colapso:** La isla **permanece abierta** si estás escribiendo en el chat o en el campo rápido de tareas, si hay una **autorización pendiente** (`#confirmBar`), si el **panel de Skins** está abierto o si el **menú contextual (`#menu`)** está desplegado.

---

## 3. Guía Completa Botón por Botón

### 3.1 Cabecera Superior (`#stageTop`)

| Elemento / Botón | ID | Acción y comportamiento |
| :--- | :--- | :--- |
| **Selector de personajes (`≡`)** | `#drawer-open` | Abre o cierra la vista de **Personajes y Skins** (`#stageSkinsCard`). |
| **Cápsula Samsung Brief** | `#skinBadge` | En colapsado: clic despliega la vista del Brief activo; rueda del ratón cambia entre `Avatar`, `Media` y `Notifs` (throttle `350 ms`). En expandido: clic en cada brief cambia a su vista (`Hero`, `Media` o `Notifs`) y clic en el fondo de la cabecera repliega a píldora. |
| **Píldora `Privado`** | `#privateBadge` | Indicador visible cuando el modo privado está activo (solo cerebro local, sin historial persistente). |
| **Píldora `API`** | `#budgetBadge` | Muestra alerta de consumo del presupuesto nube (80% / 100%). |
| **Botón `Sin Core`** | `#coreOfflineBadge` | Aparece si MEKA Core está desconectado o con error de token; clic reintenta conexión inmediata. |
| **Píldora `Enfoque`** | `#focusBadge` | Visible mientras el Modo Concentración está activo. |
| **Indicador de Batería** | `#headerBattery` | Muestra porcentaje y estado de carga en vivo del equipo. |
| **Minimizar a bandeja (`—`)** | `#topHideTrayBtn` | Repliega y oculta la ventana en la bandeja del sistema de Windows (el Core sigue funcionando). |
| **Ajustes y modos (`···`)** | `#menuBtn` | Abre o cierra el panel **Ajustes y Modos** (`#stageSettingsCard`). |
| **Cerrar aplicación (`✕`)** | `#topCloseAppBtn` | Cierra limpiamente `MEKA.exe` y sus servicios asociados. |

---

### 3.2 Vista 1 · Hero (`#stageHero`: Avatar, Ánimo, Hanna Brief y Chat)

| Elemento / Botón | ID / Selector | Acción y comportamiento |
| :--- | :--- | :--- |
| **Cajón de estados de ánimo (`⌄` / `⌃`)** | `#heroMoodToggle` | Despliega u oculta la barra rápida de estados de ánimo a la izquierda del avatar (se auto-oculta tras 3 s al retirar el cursor). |
| **8 botones de estado de ánimo** | `.hero-mood-btn` | Disparan de inmediato el estado, expresión facial, partículas y escena correspondiente: **Amor** (`love`), **Emocionada** (`excited`), **Tímida** (`shy`), **Relajada** (`chill` → activa escena `cafe_break`), **Curiosa** (`curious`), **Modo Gaming** (`gaming` → `sofa_gaming`), **Concentración** (`focus` → `desk_pc`) y **Reposo / AFK** (`sleeping` → `bed_sleep`). |
| **Avatar interactivo** | `#pet` | **Clic:** saluda/reacciona con emoción y frase del personaje (despierta si dormía). **Arrastrar:** mueve la ventana por el escritorio (compatible con multi-monitor). **Clic derecho:** abre el menú contextual popover (`#menu`). |
| **Pila de tarjetas Brief de Hanna** | `#agentMessageStack` | Conserva hasta los **10 últimos mensajes** de la sesión. Navegables con **rueda del ratón**, clic en la pila o flechas `↑`/`↓`. |
| **Copiar mensaje** *(en tarjeta Brief)* | `.stack-card__copy-btn` | Copia el texto exacto de la tarjeta al portapapeles, muestra check verde (`✓`) durante 1.4 s y avisa por `aria-live`. |
| **Eliminar tarjeta (`✕`)** *(en tarjeta Brief)* | `.stack-card__dismiss-btn` | Elimina esa tarjeta del stack de la sesión con transición limpia. |
| **Autorización: `Permitir` / `Cancelar`** | `#confirmApprove`, `#confirmReject` | Resuelven permisos de herramientas del agente (cola **FIFO** con contador si llegan varios, muestra el servicio solicitante `client`, rutas afectadas, vista previa e insignia de `Acción sensible`). Incluye **guard anti-clic accidental de `350 ms`** al aparecer cada solicitud. |
| **Campo de chat** | `#chatInput` | Envía mensajes al Core por WebSocket (`user.message`). Mantiene el texto intacto si no hay conexión o falla el token (`401`). Nunca se bloquea aunque `brain_status.ready` sea `false`. Muestra indicador en vivo (`🔒 Pensando en local…`, `💭 Pensando en local…` o `💭 Pensando…`). |
| **Micrófono** | `#promptMic` | Graba nota de voz nativa y la envía a `POST /v1/voice` (reproduce audio TTS de respuesta si el Core lo devuelve y aplica su emoción real). Si el navegador no soporta grabación nativa, usa dictado Web Speech. |
| **Enviar mensaje (`↑`)** | `#promptSend` | Envía el texto de `#chatInput`. |

![Vista Hero en vivo: conexión Core 1.22, cajón de ánimo, estado pensando en local y barra de autorización FIFO](images/03_vista_hero_animo_chat_y_autorizacion.png)
*Figura 3 · Pruebas en vivo de la Vista Hero: estado inicial conectado a Core `1.22`, cajón rápido de 8 ánimos, estado `Pensando en local…` en `desk_pc` y cola de autorización FIFO (`#confirmBar`) con etiqueta `Acción sensible`.*

---

### 3.3 Vista 2 · Personajes y Skins (`#stageSkinsCard`)

| Elemento / Botón | ID / Selector | Acción y comportamiento |
| :--- | :--- | :--- |
| **Cerrar selector (`✕`)** | `#skinsCloseBtn` | Cierra Skins y vuelve a Hero (equivalente a `Esc`). |
| **Selector `Cabeza:`** | `#headSelector` | 5 chips (`Auto`, `Normal`, `Audífonos`, `Lentes`, `Sueño`). `Auto` elige la cabeza según el contexto/escena; las otras fijan la variante elegida con animación pop y partículas de cabeza. |
| **Tira `Probar:` en vivo** | `#exprPreviewStrip` | 7 chips (`Normal`, `Feliz`, `Café`, `Música`, `Gaming`, `Curiosa`, `Sorpresa`). Al hacer clic, vuelve a Hero y reproduce al instante la expresión/escena (`Café` → `cafe_break`, `Música` → `music_lounge`, `Gaming` → `sofa_gaming`). |
| **Cuadrícula de Personajes y Disfraces** | `#skinCards` | **5 personajes base** (`Hana`, `2B`, `Kiriko`, `Marin`, `Yotsuba`) + **5 disfraces heredados de Pijama** (`*_pijama`, visibles de pie con cuerpo completo y con oclusión natural en cama/sofá). |

![Selector de Personajes, cabezas intercambiables, tira Probar y transición inmediata a escena cafe_break](images/04_vista_skins_cabezas_y_probar.png)
*Figura 4 · Selector de Personajes y Skins (`Cabeza:` + tira `Probar:`) y resultado instantáneo en vivo tras pulsar `Café` (`cafe_break`).*

---

### 3.4 Vista 3 · Reproductor Multimedia (`#mediaWidget`)

| Elemento / Botón | ID | Acción y comportamiento |
| :--- | :--- | :--- |
| **Píldora del reproductor** | `#mediaDevicePill` | Enfoca o abre en Windows la app de música activa (Spotify, navegador, etc.). |
| **Copiar canción** | `#mediaCopyTrackBtn` | Copia `"Título - Artista"` al portapapeles y muestra toast `"Copiado ✓"`. |
| **Buscar en YouTube** | `#mediaSearchYtBtn` | Abre búsqueda de la pista actual en YouTube. |
| **Salida / Mezclador de audio** | `#mediaOutputBtn` | Abre la configuración / mezclador de volumen de Windows. |
| **Barra de progreso** | `#mediaBar`, `#mediaProgressNative` | Muestra tiempo transcurrido/total con actualización fluida; soporta clic y arrastre para previsualizar posición. |
| **Abrir reproductor** | `#mediaOpenAppBtn` | Enfoca la ventana del reproductor activo. |
| **Anterior / Play-Pausa / Siguiente** | `#mediaPrev`, `#mediaPlayPause`, `#mediaNext` | Envían comandos reales `user.media` (`previous`, `play_pause`, `next`) al Core para controlar la reproducción de Windows (SMTC). |
| **Silenciar / Volumen** | `#mediaMuteBtn` | Clic alterna silencio del sistema; **rueda del ratón** sobre el botón sube o baja el volumen de Windows. |

![Reproductor multimedia Spotify SMTC y escena music_lounge con Audíf. música ON y OFF](images/05_vista_reproductor_media_y_audifonos.png)
*Figura 5 · Reproductor multimedia en vivo (SMTC Spotify) y efecto en tiempo real del switch `Audíf. música` (`ON` vs `OFF`) en la escena `music_lounge`.*

---

### 3.5 Vista 4 · Notificaciones, Radar y Pendientes (`#stageNotifCard`)

#### Barra superior y pestañas
| Botón | ID | Acción y comportamiento |
| :--- | :--- | :--- |
| **Marcar vista** | `#notifClearAllBtn` | Limpia todas las notificaciones visibles de la sección actual y ofrece toast con **Deshacer**. |
| **Tab `Notifs`** | `#notifSystemBtn` | Muestra notificaciones del sistema (Windows: WhatsApp, Telegram, Correo, etc.), separadas de los mensajes de Hanna y del Radar. |
| **Tab `Radar`** | `#notifRadarBtn` | Filtra y muestra las alertas del **Radar de Novedades** (hoy / recientes, con logos de franquicias como Fortnite, Zenless, Overwatch, etc., sin enlaces en el cuerpo). |
| **Tab `Pendientes`** | `#proactiveAskBtn` | Muestra el formulario rápido de creación y la lista de **recordatorios y tareas** sincronizados con Core y almacén local. |
| **Acceso directo Roadmap HTML** | `#radarExternalShortcutBtn` | Abre directamente la página HTML local/Drive del Roadmap de Radar (validada de forma segura sin abrir hojas de cálculo ni rutas no confiables). |

#### Controles internos de `Notifs` y `Radar`
| Elemento / Botón | ID / Selector | Acción y comportamiento |
| :--- | :--- | :--- |
| **Barra de filtros rápidos** *(solo en `Notifs`)* | `#notifFilterBar` | Fila deslizable en 1 línea: **`Todas (N)`**, **`Hoy (N)`**, **`No vistas (N)`** (si hay días previos) y chips de las **2 apps con más notificaciones** cuando hay ≥ 2 apps distintas. |
| **Alternar `Ver todas` / `Apilar`** | `#notifStackModeBtn` | Alterna entre deck apilado compacto (navegable con rueda/flechas) y lista expandida con separadores `Hoy · Esta sesión` y `Días anteriores · No vistas`. |
| **Acciones en cada tarjeta** | `[data-action="open"]`, `[data-action="dismiss"]` | **`Abrir`** enfoca la app origen; **`✕`** descarta con animación de deslizamiento suave (`user.notification dismiss`). Las notificaciones de WhatsApp/mensajería muestran **iconos visuales** para fotos, videos, audios, documentos, stickers o llamadas en lugar de texto genérico. |
| **CTA `Abrir Roadmap`** *(Radar vacío)* | `.notif-empty__cta` | Abre el HTML del Roadmap cuando no hay novedades nuevas en la sesión. |

#### Controles internos de `Pendientes`
| Elemento / Botón | ID / Selector | Acción y comportamiento |
| :--- | :--- | :--- |
| **Campo rápido de tarea** | `#taskQuickInput` | Acepta texto libre y expresiones naturales (ej. `"Tomar café en 5 min"`, `"Tirar basura a las 18:30"`). |
| **Selector de hora** | `#taskQuickTime` | Hora explícita opcional (`HH:MM`). |
| **Guardar (`+`)** | `#taskQuickSubmit` | Crea la tarea en Core (`POST /v1/users/me/tasks`) o en el almacén offline si no hay conexión (se sincroniza automáticamente al reconectar). |
| **Chips de tiempo rápido** | `.task-time-chip` | **`+5m`**, **`+15m`**, **`+30m`**, **`+1h`**: programan el aviso desde la hora actual. |
| **Selector de repetición** | `#taskQuickRepeat` | **`Una vez`**, **`Diario`**, **`Lun–Vie`**, **`Semanal`** (muestra botones `L M X J V S D`) o **`Mensual`** (muestra campo `Día del mes` `1–31`). |
| **Botones en cada tarea** | `[data-task-action]` | **`✓`** marcar hecha (en recurrentes reprograma automáticamente la siguiente ocurrencia), **`💤 10m`** posponer 10 min, **`⏰ 1h`** posponer 1 hora, y **`✕`** eliminar (en recurrentes aparece como **`Terminar serie`**). |

![Centro de Notificaciones en vivo: apiladas con filtros rápidos, lista Ver todas, Radar con logos y Pendientes con snooze](images/06_vista_notificaciones_radar_pendientes.png)
*Figura 6 · Las 3 secciones del centro de notificaciones en vivo: `Notifs` apiladas con filtros rápidos, modo `Ver todas` con separadores `Hoy` / `Días anteriores · No vistas`, pestaña `Radar` con logos de videojuegos y pestaña `Pendientes` con recordatorio activo y botones `+10m` / `+1h`.*

---

### 3.6 Vista 5 · Modo Concentración (`#stageFocusCard`)

| Botón | ID | Acción y comportamiento |
| :--- | :--- | :--- |
| **Switch Activado / Desactivado** | `#focusCardSwitchBtn` | Inicia o detiene el Modo Concentración en el Core (`user.focus start/stop`, renovación silenciosa automática mientras siga activo). Retiene avisos y resúmenes no urgentes hasta que se desactiva, mostrando luego un resumen de lo retenido. |

![Modo Concentración (Desactivado vs Activo con badge Enfoque) y Banner Proactivo de recordatorio vencido](images/07_vista_focus_y_banners_flotantes.png)
*Figura 7 · Modo Concentración (desactivado y activo con insignia `Enfoque` en cabecera) junto al Banner Proactivo de recordatorio vencido (`Hecho` / `Posponer 10 min`).*

---

### 3.7 Vista 6 · Ajustes y Modos (`#stageSettingsCard`)

#### Modos e Interfaz (9 switches)
| Switch | ID | Qué controla |
| :--- | :--- | :--- |
| **Concentración** | `#focusToggleBtn` | Activa/desactiva Modo Concentración sin temporizador. |
| **Liquid Glass / Cristal normal / Cristal ligero** | `#glassToggleBtn` | Cicla entre los 3 modos de renderizado visual: **Liquid Glass** (blur + brillos), **Cristal normal** (sólido translúcido clásico) y **Cristal ligero** (modo ahorro iGPU sin `backdrop-filter`). |
| **Privado** | `#privateToggleBtn` | Activa modo privado: las consultas se atienden solo con el cerebro local y no se guardan ni comparten fuera del equipo. |
| **Reposo** | `#sleepToggleBtn` | Pone a dormir manualmente a la compañera (`sleeping` + `bed_sleep`) o la despierta. |
| **Tema claro / oscuro** | `#themeToggle` | Alterna entre tema oscuro y tema claro (adaptando contraste en los 3 estilos de cristal). |
| **Avisos auto** | `#autoExpandToggleBtn` | Desactivado por defecto: al llegar eventos la píldora usa pulso sutil y partículas; si se activa, la isla se despliega automáticamente ante avisos relevantes. |
| **Eventos Win** | `#winEventsToggleBtn` | Activa/desactiva reacciones a eventos nativos de Windows (inactividad real, energía, bloqueo de sesión, contexto de app, dispositivos USB/audio, red, capturas y volumen). |
| **Audíf. música** | `#headsetMediaToggleBtn` | Si está activo, el avatar usa la cabeza con audífonos en `music_lounge` / `dance`; si se desactiva, los audífonos quedan exclusivos para modo `gaming`. |
| **Autoarranque** | `#autoStartToggleBtn` | Registra o quita el inicio automático de MEKA al iniciar sesión en Windows. |

#### Acciones Rápidas (8 botones)
| Botón | ID | Acción |
| :--- | :--- | :--- |
| **Pendientes** | `#settingsProactiveBtn` | Abre directamente la pestaña `Pendientes`. |
| **Radar** | `#settingsRadarBtn` | Abre directamente la pestaña `Radar`. |
| **Centrar** | `#settingsCenterBtn` | Centra la isla en la parte superior del **monitor actual**. |
| **Esquivar** | `#settingsDodgeBtn` | Desplaza la isla hacia el costado derecho del monitor actual (o la devuelve al centro). |
| **Ocultar 10s** | `#settingsScreenshotBtn` | Oculta la ventana temporalmente 10 s para hacer capturas limpias de pantalla (se puede cancelar con `Esc`). |
| **Minimizar** | `#settingsHideTrayBtn` | Oculta la isla en la bandeja de Windows. |
| **Ventana flotante** | `#popoutBtn` | Abre una ventana emergente secundaria (modo navegador). |
| **Cerrar aplicación** | `#closeAppBtn` | Cierra completamente la aplicación MEKA. |

#### Desplegable `Cerebro y conexión Core` (Contrato `1.21` / `1.22`)
| Elemento | ID | Función |
| :--- | :--- | :--- |
| **Resumen 7d / Mes / Proactivo** | `#coreRunsSummary` | Llamadas de los últimos 7 días, gasto mensual USD y estado proactivo (`en escritorio`, `context_mode`, `bloqueado`). |
| **Estado del cerebro** | `#coreBrainStatus` | Muestra `health.brain_status` (`Cerebro listo para responder.`, `Ollama está arrancando`, `Nube pausada`, etc.) con borde de color (`ok`/`warn`/`error`), **sin bloquear el chat**. |
| **Medidor de presupuesto API** | `#coreBudgetMeter` | Barra visual del consumo mensual de API en la nube. |
| **Copias de seguridad** *(solo lectura)* | `#coreBackupBox` | Muestra última copia y conteo **Local** y estado **Nube** (`no configurada`, `falta clave de cifrado -> scripts/copia.py clave`, `carpeta no disponible` o última fecha). Nunca pide la frase de cifrado en la isla; se oculta si el Core devuelve `404`. |
| **Clientes conectados** *(solo lectura)* | `#coreClientsBox` | Lista clientes registrados en `GET /v1/clients`: nombre, estado (`Activo`/`Revocado`), gasto USD, tope (`sin tope` si `null`) y permisos (`scopes`). Se oculta ante `404`. |
| **URL WebSocket + Token + `Conectar`** | `#coreUrl`, `#coreToken`, `#coreForm` | Permite cambiar dirección/token del Core y reconectar manualmente. |
| **Reiniciar sesión** | `#coreResetSessionBtn` | Limpia la memoria conversacional de la sesión `ws:pet` (`POST /v1/sessions/ws%3Apet/reset`). |
| **Versión y contrato** | `#coreHealthInfo` | Muestra versión de Core, versión de contrato (`v1.22`), personaje y motores IA configurados. |

![Ajustes y Modos en vivo: Liquid Glass con Modo Privado ON, Tema Claro, Cristal Ligero iGPU y panel Core 1.22](images/08_vista_ajustes_modos_temas_y_core122.png)
*Figura 8 · Vista de Ajustes en los 3 estilos y temas (`Liquid Glass` oscuro con `Modo Privado ON`, `Tema Claro Liquid Glass` y `Cristal ligero` ahorro iGPU) más el desplegable de diagnóstico `Cerebro y conexión Core` (`1.22`).*

---

### 3.8 Banners Flotantes y Aviso Compacto

| Componente | Botones | Comportamiento |
| :--- | :--- | :--- |
| **Aviso Compacto Split (`#stageCompactNotif`)** | Avatar izquierdo (abre panel completo), botón `✕` (`#compactNotifCloseBtn`) | Muestra alertas entrantes con la isla colapsada sin tapar el escritorio. El cuerpo tiene scroll oculto y se pausa el auto-cierre al pasar el ratón. |
| **Banner Proactivo (`#proactiveBanner`)** | `Hecho` (`#proactiveDoneBtn`), `Posponer 10 min` (`#proactiveSnoozeBtn`), `✕` (`#proactiveCloseBtn`) | Muestra recordatorios vencidos (`reminder.due`), resúmenes proactivos (`nudge`) y avisos de copias de seguridad (`backup.status`, estos últimos sin botones de tarea). |
| **Banner Radar (`#radarBanner`)** | `Ver Roadmap` (`#radarOpenBtn`), `Cerrar` (`#radarCloseBtn`) | Muestra novedades en tiempo real de `radar.alert` con icono de categoría/franquicia. |
| **Toast de Feedback (`#stageFeedbackToast`)** | `Deshacer` (`#stageFeedbackUndoBtn`) | Confirmaciones breves (`Copiado ✓`, notificaciones limpiadas con opción de deshacer). |

---

## 4. Menú Contextual (`#menu`) y Menú de Bandeja de Windows (`Tray`)

### Menú Contextual Popover (clic derecho en el avatar o `Shift+F10`)
Se renderiza en capa superior (`popover="auto"`) acotado automáticamente dentro de la isla y el viewport (incluso a `150% DPI`):
1. *(Si hay notificaciones)* **Abrir notificación principal**, **Marcar como vista** y **Limpiar todas (N)**.
2. **Ajustes y modos** · **Modo concentración (ON/OFF)** · **Estilo (Liquid Glass / Normal Oscuro)** · **Modo privado (ON/OFF)**.
3. **¿Qué tengo pendiente?** (fuerza revisión proactiva `POST /v1/proactive/check`) · **Modo reposo / Activar**.
4. **Ocultar 10s (para captura)** · **Esquivar centro / Volver** · **Centrar en pantalla**.
5. *(En escritorio nativo)* **Ocultar en la bandeja** · **Cerrar aplicación**.

![Menú contextual Popover (#menu) desplegado en vivo sobre la Dynamic Island](images/09_menu_contextual_popover.png)
*Figura 9 · Menú contextual `popover="auto"` (`#menu`) desplegado en vivo acotado dentro de la isla.*

### Menú de la Bandeja de Windows (clic derecho en el icono MEKA del área de notificación)
- **Ocultar en la bandeja / Mostrar MEKA** *(también clic izquierdo en el icono)*
- **Centrar MEKA**
- **Expandir / Colapsar Dynamic Island**
- **Iniciar con Windows** *(con marca de verificación)*
- **Reiniciar MEKA Core**
- **Abrir carpeta de logs**
- **Salir de MEKA**

---

## 5. Modos, Comportamientos Automáticos y Sistema Avatar v2.3

### 5.1 Escenas Compartidas Paper-Doll y Reglas Automáticas
Cada personaje hereda los **5 escenarios compartidos** (`320×320` WebP con degradado suave en bordes) combinando cuerpo sentado/acostado + `hair_back` sincronizado en lockstep GPU + cabeza animada con **40 arquetipos faciales**:

| Escena | Disparador automático | Cabeza recomendada | Fondo + Frente |
| :--- | :--- | :--- | :--- |
| **`desk_pc`** | `coding`, `meeting`, `working`, `focus`, `agent.working` o Modo Concentración | `focus_glasses` (lentes) | Silla escritorio + laptop MEKA |
| **`sofa_gaming`** | `gaming` (ventana de juego o ánimo) o `eating` (con prop `snack`) | `gaming_headset` (audífonos) / `default` | Sofá acogedor + mando / snack |
| **`music_lounge`** | Música reproduciéndose (`activeMedia.playing`) o emoción `dance` | `gaming_headset` (o `default` si `Audíf. música` = OFF) | Cabina musical + deck iluminado |
| **`cafe_break`** | Emoción `chill` (pausa activa / descanso) | `default` | Sillón cafetería + taza matcha y croissant |
| **`bed_sleep`** | `sleeping`, `yawn`, inactividad AFK o sesión bloqueada | `sleep_cozy` (ojos cerrados) + pijama automático | Cama nocturna + cobija acolchada |

- **Iluminación ambiental por hora del día (`0` WebP extra):** gradiente radial GPU sutil detrás del avatar según la hora local (`morning` 06–11 h cálido amanecer, `afternoon` 12–17 h cielo limpio, `evening` 18–20 h atardecer ámbar-violeta, `night` 21–05 h luna índigo-cian).
- **19 emociones reales del Contrato `1.22`:** `idle`, `happy`, `working`, `thinking`, `sleeping`, `eating`, `error`, `celebrate`, `sad`, `greet`, `love`, `sigh`, `surprise`, `excited`, `shy`, `chill`, `curious`, `proud`, `dance`. La isla usa directamente el campo `emotion` enviado por el Core sin adivinar por texto.

![Mosaico en vivo Paper-Doll v2.3: 5 personajes por 5 escenas compartidas (25 combinaciones reales)](images/10_escenas_paper_doll_v23.png)
*Figura 10 · Verificación en vivo del motor Paper-Doll v2.3: los 5 personajes (`Hana`, `Kiriko`, `2B`, `Marin`, `Yotsuba`) probados en sus 5 escenarios/disfraces (`Pijama`, `desk_pc`, `sofa_gaming`, `cafe_break`, `bed_sleep`).*

![Ciclos de iluminación ambiental GPU por hora del día: Mañana, Tarde, Atardecer y Noche](images/11_iluminacion_horaria_4_ciclos.png)
*Figura 11 · Iluminación ambiental GPU por franja horaria (`morning`, `afternoon`, `evening`, `night`) aplicada dinámicamente sin assets adicionales.*

![Las 19 emociones reales del Contrato Core 1.22 enviadas en tiempo real vía WebSocket](images/12_19_emociones_contrato_122.png)
*Figura 12 · Las 19 emociones reales del Contrato Core `1.22` recibidas y renderizadas en tiempo real desde MEKA Core (`POST /v1/events` → WebSocket).*

### 5.2 Comportamientos Nativos de Windows y Privacidad (`client.context`)
- **Contexto mínimo privado hacia el Core:** La isla envía por WebSocket `{"type":"client.context","data":{"mode":"normal|coding|gaming|meeting|media_fullscreen","locked":bool}}` completo al reconectar y después solo cuando cambia. **Nunca** se envían ni registran títulos de ventana, nombres de aplicaciones ni procesos.
- **Pantalla completa y juegos:** Cuando una app entra en pantalla completa exclusiva en el mismo monitor, la isla se oculta automáticamente y reaparece al salir; en `gaming`, `meeting` y `media_fullscreen` se suprimen resúmenes proactivos molestos (pero los `reminder.due` programados sí llegan).
- **Snipping Tool / Recortes:** Detecta la barra de recortes de Windows y esquiva automáticamente hacia el lado derecho del monitor activo.
- **Ahorro de recursos:** Cuando la isla está oculta o colapsada, se pausan estrictamente las animaciones CSS, partículas y timers de HUD/voz; en modo **Cristal ligero** se desactiva `backdrop-filter` para GPUs integradas.
- **Modo Sin Conexión (Offline Honesto):** Nunca inventa respuestas si el Core no responde; conserva el borrador en `#chatInput`, encola cambios de tareas localmente con tombstones (`done`/`delete`) y los sincroniza antes de leer al reconectar.

---

## 6. Atajos de Teclado y Gestos

| Atajo / Gesto | Contexto | Acción |
| :--- | :--- | :--- |
| **`Escape`** *(prioridad estricta, 1 paso por pulsación)* | Global | 1) Quita foco de input activo → 2) Cierra menú `#menu` → 3) Cancela confirmación pendiente → 4) Restaura ocultado 10 s → 5) Cierra Cajón de Ánimo → 6) Cierra Skins → 7) Sale de Ajustes/Focus a Hero → 8) Repliega la isla a píldora. |
| **Rueda del ratón sobre la cabecera (`#stageTop`)** | Colapsada o expandida | Alterna entre tarjetas Brief (`Avatar ↔ Media ↔ Notifs`). |
| **Rueda del ratón / `↑` / `↓`** | Pila de Hanna o Notificaciones apiladas | Recorre mensajes o notificaciones apiladas con animación glide. |
| **`←` / `→`** | Pestañas `Notifs` / `Radar` / `Pendientes` | Navega con teclado entre las 3 pestañas del centro de notificaciones. |
| **Rueda del ratón sobre `#mediaMuteBtn`** | Vista Media | Ajusta el volumen del sistema Windows. |
| **`Enter` / `Espacio`** | Avatar (`#pet`) con foco | Interactúa / saluda con el personaje. |
| **`Shift + F10` / tecla `ContextMenu`** | Avatar (`#pet`) con foco | Abre el menú contextual `#menu`. |

---

## 7. Resumen de Verificación en Vivo (QA Tiempo Real)

Todas las capturas de este manual fueron obtenidas ejecutando la aplicación real (`MEKA.exe` en `127.0.0.1:8766` acoplado en vivo a **MEKA Core `1.22`** en `127.0.0.1:8765`, Ollama local y Telegram activos):

| Suite / Prueba ejecutada | Resultado | Cobertura verificada |
| :--- | :--- | :--- |
| **Pruebas interactivas en vivo (Core `1.22` + WebSocket)** | **54 / 54 PASS** (`0` errores JS) | Reproducción Spotify/SMTC, `music_lounge` + toggle `Audíf. música`, 3 modos de cristal × 2 temas, Modo Concentración, Modo Privado, menú contextual `#menu`, CRUD real de tareas con snooze `+1h`, Radar en tiempo real, 5 personajes × 5 escenas y 19 emociones reales. |
| **Suite visual headless multi-DPI (`visual_qa_headless.mjs`)** | **34 / 34 PASS** | 6 vistas × 4 temas/estilos × 5 escenas × escalas DPI `100% / 125% / 150%` y modo colapsado `#miniThumb`. |
| **Pruebas automatizadas del repositorio** | **100% verde** | `80/80 pytest`, `26/26` pruebas Node de contrato `1.22`, `14/14` scripts VM del frontend y `go vet` + `go test` en `pet/desktop/`. |
