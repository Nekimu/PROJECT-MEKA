# Visión de MEKA

> **Una compañera que vive en tu escritorio y en tu móvil, con el estilo de tus animes y videojuegos favoritos, que te acompaña mientras trabajas y te ayuda a gestionar tus proyectos sin que tus archivos salgan de tu equipo.**

Este documento describe hacia dónde va el proyecto; la estrategia de proveedores (nube, local, agentes externos) está en la [filosofía híbrida](FILOSOFIA_HIBRIDA.md). El análisis técnico, las versiones y las alternativas evaluadas están en la [auditoría de octubre de 2026](historico/AUDITORIA.md) (histórica). El prototipo de escritorio está en [`pet/`](../pet/README.md).

## Por qué MEKA

Ya existen asistentes que trabajan con tus archivos locales, pero son herramientas, no compañeros:

| | Gemini Spark | Claude Code Remote Control | **MEKA** |
|---|---|---|---|
| Archivos locales | Carpetas que enlazas | Carpeta de un proyecto | Carpetas que autorizas |
| Desde el móvil | Anunciado | Sí | Sí (Telegram hoy; app después) |
| Plataforma | Solo macOS (beta, Google AI Ultra, EE. UU.) | Windows, macOS, Linux | Windows, macOS, Linux |
| Interfaz | Asistente genérico | Terminal de programación | **Una compañera animada con personalidad y memoria** |
| Cerebro | Gemini | Claude | **El que elijas**: Claude, Gemini u Ollama local |

Lo que diferencia a MEKA no es solo gestionar archivos, sino **ayudarte a ser productivo con quien te apetece trabajar**: te recuerda lo pendiente, filtra lo que distrae, sus expresiones dicen qué está haciendo y lleva el aspecto de los personajes que te gustan.

## Principios

1. **Local primero.** Tus archivos, tu memoria y tu compañera viven en tu equipo. Solo sale el texto que envías al cerebro que elijas, y con Ollama ni eso.
2. **Ayuda, no distrae.** El Tamagotchi solo inspira la *interacción* (un avatar con expresiones con el que conversas). No hay que alimentarla ni cuidarla, no tiene necesidades ni te pide atención: su trabajo es ayudarte a ser productivo y reducir interrupciones.
3. **Personalidad antes que funciones.** Cada respuesta, animación y frase tiene que sonar al personaje.
4. **Cerebro intercambiable.** La lógica no depende de un proveedor de IA, y el personaje tampoco: es un paquete en [`personas/`](../personas/README.md) que se elige por configuración.
5. **Segura por diseño.** Solo toca lo que autorizas, pide permiso antes de cambiar nada y todo se puede deshacer.
6. **Arte original en el repositorio público.** El *fan art* de personajes con derechos (D.Va, Nino Nakano, Steve, Master Chief, Marin...) es para uso personal y se guarda fuera del repositorio.

## Arquitectura

```mermaid
flowchart TB
    subgraph PC["Tu PC (todo local)"]
        direction TB
        CORE["<b>MEKA Core</b> (FastAPI)<br/>Alma: personalidad, memoria<br/>Cerebro: Ollama · Claude · Gemini<br/>Manos: agente sobre carpetas autorizadas"]
        BUS(("REST + WebSocket<br/>127.0.0.1:8765"))
        CORE <--> BUS
        PET["Compañera de escritorio<br/>(Go + WebView2, ventana transparente)"]
        BUS <--> PET
        TGC["Canal Telegram"] <--> BUS
        MCPC["Canal MCP"] <--> BUS
    end
    BUS <-->|Tailscale + token| APP["App móvil<br/>(compañera + chat + archivos)"]
    TGC <-->|Bot API| TG["Telegram"]
    MCPC <-->|stdio| AG["Claude · Gemini CLI · Cursor"]
```

| Pieza | Responsabilidad | Estado |
|---|---|---|
| **Alma** | Personalidad y memoria por usuario | ✅ Personalidad y memoria en SQLite |
| **Cerebro** | Generar respuestas e interpretar imágenes y documentos | ✅ Ollama, Claude y Gemini (`ai/providers/`) |
| **Manos** | Leer y organizar archivos en carpetas autorizadas | ✅ Lectura (`core/hands/`, `/v1/hands`) · ✅ Agente de carpetas de solo lectura con el Claude Agent SDK (`core/agent/`, `/v1/agent`) · ✅ Escritura con permiso, deshacer y aislamiento de Windows (integridad baja, T-042) |
| **Cuerpo** | Mostrar a la compañera y recoger la interacción | ✅ Telegram · ✅ MCP · ✅ prototipo de escritorio |

## Contrato de eventos

MEKA Core y sus clientes (isla de escritorio, app móvil) se comunican con mensajes JSON `{"type": ..., "data": {...}}` por WebSocket en `ws://127.0.0.1:8765/v1/events`. **MEKA Core ya implementa este contrato** (definido en `core/contract.py` y publicado en `GET /v1/contract`, con su versión) y la isla también (`pet/web/pet.js`). Por defecto solo escucha en este equipo, y el **token es siempre obligatorio**, también en local: `MEKA_API_TOKEN` o, si no lo defines, el que el Core genera en `data/api_token`. Se envía en la cabecera `Authorization: Bearer` (REST) o con el subprotocolo `meka.token.<token>` (WebSocket); `?token=` está obsoleto y desactivado por defecto. Los clientes que sacan datos del equipo (MCP, Telegram) usan un segundo token **remoto** (`MEKA_REMOTE_TOKEN` o `data/api_token_remote`) cuyo alcance decide el servidor (`server/access.py`): no recibe datos privados ni aprueba permisos, no toca las conversaciones locales y por el WebSocket solo recibe `reminder.due` y `nudge` aptos para salir del equipo (con los contadores a 0). Desde fuera (red local o Tailscale) rige el mismo token. La lista completa de eventos y rutas, con la versión del contrato, la publica `GET /v1/contract`; las tablas siguientes son un resumen.

Un agente externo puede publicar estos eventos con `POST /v1/events` o con las herramientas `pet_status` y `pet_emotion` del servidor MCP.

### De MEKA Core a los clientes

| `type` | `data` | La isla... |
|---|---|---|
| `agent.working` | `{"task": "Ordenar Descargas"}` | Se pone a trabajar (animación continua) |
| `agent.done` | `{"summary": "Ordené 42 archivos"}` | Celebra que la tarea terminó |
| `agent.error` | `{"message": "No pude abrir..."}` | Muestra el error |
| `agent.confirm` | `{"id": "a1b2", "action": "borrar 3 duplicados", "timeout": 120, "expires_at": ...}` | Pide permiso (se confirma desde la isla); sin respuesta a tiempo = no |
| `agent.confirmed` | `{"id": "a1b2", "approved": true, "by": "pet"}` | Cierra el diálogo: el permiso ya se resolvió |
| `message` | `{"text": "...", "emotion": "happy"}` | Dice el texto con la emoción indicada |
| `emotion` | `{"emotion": "thinking"}` | Cambia de expresión |
| `budget.low` | `{"percent": 80, ...}` | Avisa de que se agota el presupuesto de la nube |
| `backup.status` | `{"state": "stale", "target": "cloud", "days_since": 3, "message": "..."}` | Avisa si una copia de seguridad va mal (solo llega a la isla) |

Emociones válidas: `idle`, `happy`, `working`, `thinking`, `sleeping`, `eating`, `error`, `celebrate`, `sad`, `greet`, `love`, `sigh`, `surprise`, `excited`, `shy`, `chill`, `curious`, `proud`, `dance`.

### De los clientes a MEKA Core

| `type` | `data` | Uso |
|---|---|---|
| `client.hello` | `{"client": "pet", "skin": "hana"}` | Presentarse al conectar |
| `user.message` | `{"text": "..."}` | Lo que escribes en la isla |
| `user.confirm` | `{"id": "...", "approved": true}` | Responder a `agent.confirm` (también `POST /v1/confirmations/{id}`) |
| `client.context` | `{"mode": "coding", "locked": false}` | Solo la isla (token completo). Únicamente `mode` (`normal`, `coding`, `gaming`, `meeting`, `media_fullscreen`) y `locked`, y solo en memoria |

## Personajes

Son los *skins* de la isla, definidos en [`pet/web/skins/manifest.js`](../pet/web/skins/manifest.js). La personalidad, la voz y las frases del Core van aparte, en [`personas/`](../personas/README.md).

| Skin | Aspecto |
|---|---|
| **Hana** (por defecto) | Piloto estrella de MEKA |
| **2B** | Unidad YoRHa No.2 Tipo B |
| **Kiriko** | Protectora de Kanezaka y espíritu del zorro |
| **Marin** | Reina del *cosplay* |
| **Yotsuba** | Energía y alegría, con su listón verde |

Todos son Chibi HD, con las mismas expresiones y disponibles desde el principio (no se desbloquea nada).

### Guía de arte para los personajes

Cada personaje necesita como mínimo `idle`. Lo ideal es una imagen por estado:

| Estado | Qué expresa | Idea de pose |
|---|---|---|
| `idle` | Reposo | Sonrisa, guiño, mirando al usuario |
| `happy` | Buena noticia o respuesta alegre | Ojos cerrados de felicidad, abrazando algo |
| `working` | El agente trabaja | Concentrada, tecleando o luchando contra un *bug* |
| `thinking` | Pensando o analizando | Mano en la barbilla, holograma, lupa |
| `sleeping` | Duerme | Ojos cerrados, almohada o taza, "Zzz" |
| `eating` | *(Heredada del prototipo; ya no hay que alimentarla)* | Pausa o descanso, si se usa |
| `error` | Algo falló | Pánico, sudor, pantalla roja |
| `celebrate` | Tarea completada | Saltando, confeti, signo de victoria |
| `sad` | Algo salió mal o sin presupuesto | Cabizbaja, lágrima, cartera vacía |

**Para que el set sea coherente al generarlo con Gemini u otra IA:**
- Usa siempre la misma imagen del personaje como referencia y repite su descripción física exacta.
- Mismo estilo: sticker con **contorno blanco grueso** sobre **fondo liso** de un solo color (el recorte automático se basa en eso).
- Mismo encuadre (por ejemplo, medio cuerpo y centrado) y una sola emoción por imagen.
- Después: `python pet/tools/stickerize.py imagen.jpg pet/web/skins/<personaje>/<estado>.webp` y añadir el skin a `manifest.js`.

### Estilos visuales

| Estilo | Estado | Comentario |
|---|---|---|
| **Chibi HD (stickers anime)** | ✅ Prototipo | Expresivos y baratos de producir; se animan con movimientos y partículas |
| **Pixel art** | Idea | Sprites dibujados a mano con varios fotogramas por estado |
| **Rive** | Idea | Animación vectorial con máquina de estados incorporada (parpadeo, respiración) |
| **Live2D** | Idea | Lo más "anime", pero caro de producir y pesado |

## Compañera, no mascota que cuidar

> **Decisión (noviembre de 2026):** la idea del Tamagotchi es solo **inspiración para interactuar y
> conversar** con el asistente. MEKA **no** tiene necesidades: no se alimenta, no tiene energía,
> hambre ni afecto que suba o baje, y nada se desbloquea por dedicarle tiempo. La filosofía es la
> **productividad y la ayuda, no distraer**.

| Sí | No |
|---|---|
| Un avatar con expresiones que **comunican lo que hace** (pensando, trabajando, error, tarea terminada) | Estadísticas de cuidado (energía, saciedad, ánimo, afecto) |
| **Modo compañero**: al desplegar la isla, conversar con MEKA y pedirle cosas | Alimentar, acariciar o jugar para que "esté bien" |
| La isla resume lo importante (música, notificaciones filtradas, tareas de agentes, permisos) | Avisos que piden atención sin aportar nada |
| Reducir interrupciones: notificaciones privadas y filtradas | Rachas, recompensas o castigos por abrir la app |

**Ideas en esta línea:**
- ✅ **Modo concentración** (backend listo): retiene lo que distrae durante un bloque de trabajo y deja pasar permisos, errores y lo que marques como importante.
- **Resumen del día** con lo que hicieron los agentes y lo que quedó pendiente.
- Frases que cambian según el contexto de trabajo (no según "su ánimo").

## Plataformas

| Plataforma | Cómo | Estado |
|---|---|---|
| Escritorio | Go + WebView2: ventana transparente, sin bordes y siempre visible | ✅ Prototipo |
| Telegram | Bot actual | ✅ |
| Android | App con burbuja flotante sobre otras apps | Fase 5 |
| iOS | Widget y Live Activity (iOS no permite superposiciones sobre otras apps) | Fase 5 |

## Seguridad de las "manos"

- **Carpetas autorizadas** por ti y revocables. Fuera de ellas, nada.
- **Solo lectura por defecto.** Antes de escribir crea un **punto de restauración en git** y pide confirmación (`agent.confirm`).
- **Sin terminal**.
- **API local con token siempre obligatorio** (completo para la isla, remoto para MCP y Telegram), accesible desde fuera solo por Tailscale (red privada).
- **Escritura aislada por el sistema operativo**: un proceso de integridad baja de Windows, con ejecutables y scripts bloqueados por defecto ([detalle](MANOS_AISLAMIENTO.md)).
- **Registro** de todo lo que hace.

## Hoja de ruta

| Fase | Entregable | Estado |
|---|---|---|
| 0 | Bot de Telegram estable, seguro y con tests | ✅ v1.1 |
| 1 | **MEKA Core como servicio**: servidor local con este contrato, Telegram y MCP como clientes · adaptador de cerebro (Claude, Gemini, Ollama) | ✅ |
| 2 | **Compañera de escritorio** (Dynamic Island en Go) | ✅ Prototipo (`pet/`) |
| 3 | Manos: carpetas autorizadas, lectura y luego escritura con git y confirmación | ✅ Lectura · ✅ Escritura con permiso, deshacer y aislamiento de Windows ([detalle](MANOS_AISLAMIENTO.md)) |
| 4 | Compañera de productividad: tarjetas tipo Brief, notificaciones filtradas, modo concentración, agenda proactiva | En curso (música, batería, notificaciones, concentración y agenda ✅ en el núcleo) |
| 5 | Móvil: Android con burbuja e iOS con widget, vía Tailscale | Pendiente |

## Decisiones abiertas

- **Nombre definitivo** de la compañera principal ("MEKA" es provisional).
- **Estilo final:** Chibi HD, pixel art dibujado a mano o Rive.
- **Cerebro por defecto:** Claude Haiku (≈ 1 $/mes), Gemini Flash gratis (con sus condiciones de privacidad) u Ollama local.
- **Voz:** sustituir los audios de referencia actuales por una voz original.
