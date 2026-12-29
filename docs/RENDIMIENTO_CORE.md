# Rendimiento de MEKA Core y elección de modelo local

Complementa [RENDIMIENTO.md](RENDIMIENTO.md) (app de escritorio, por Antigravity) con lo medido en el
núcleo en Python y con pruebas reales de modelos en el equipo de referencia.

**Equipo:** portátil con i5-8265U (4 núcleos / 8 hilos, AVX2, 15 W), 16 GB DDR4, Intel UHD 620 (sin
GPU dedicada), NVMe. En el uso diario quedan **3–4 GB de RAM libres**.

**Cómo se mide:** `venv\Scripts\python.exe scripts/medir_core.py [--sin-ollama]` arranca un Core
aparte (puerto 8799, sin tocar tu configuración), cronometra hasta que `/v1/health` responde y
muestrea el árbol de procesos cada segundo (memoria **privada**, CPU en % de un núcleo).

## 1. Núcleo: antes y después

| Métrica | RENDIMIENTO.md (antes) | Ahora | Causa |
|---|---:|---:|---|
| Arranque hasta `/v1/health` (Ollama apagado) | 15,1 s | **2,3 s** (mediana de 3, 15-12-2026) | diagnóstico en segundo plano |
| Arranque hasta `/v1/health` (Ollama encendido) | ~10 s | **2,3 s** (mediana de 3, 15-12-2026) | `127.0.0.1` + cliente compartido |
| Memoria privada en reposo | 288 MB | **52 MB** | sin numpy/OpenBLAS |
| CPU en reposo (un núcleo) | 1,7 % | **0,3 %** | lecturas espaciadas sin clientes |
| Latencia de conexión nueva a Ollama | ~2050 ms | **~20 ms** | IPv4 directo |

> Re-medido tras los paquetes C y D (`medir_core.py`, 3 repeticiones por modo): con Ollama
> 3,04 / 2,27 / 2,22 s (carga de CPU previa 29 / 10 / 11 %); sin Ollama 4,82 / 2,27 / 2,29 s
> (27 / 11 / 21 %). La primera de cada serie sale más lenta con la CPU al 27-29 %; en reposo (<= 20 %)
> son ~2,3 s en ambos modos. Los 9-13 s anteriores se debían a la CPU al 85 %, no al código.
> Memoria privada en reposo 51,5-51,8 MB y CPU en reposo 0,1-0,4 % de un núcleo (40 s de muestras
> en la serie 1, 14 s en el resto). `import server.app` tarda ~1,2 s (con `-X importtime`), de ellos
> ~0,5 s FastAPI; no se importan torch, numpy, whisper ni telegram al arrancar.
> Ruta caliente (100 peticiones, bucle local, misma conexión): `GET /v1/health` 2,2 ms de mediana
> (p95 4,8 ms), con y sin token; `GET /v1/system` 2,6 ms; `POST /v1/chat` rechazado por validación
> 6 ms (mediana), 413 por `BodyLimit` 1,7 ms. El limitador (240 escrituras/min) no interfiere: las
> lecturas GET no cuentan.

### Paquete F: winrt perezoso, límite remoto y medición (15-12-2026)

**winrt fuera del camino crítico.** `SystemMonitor` ya no construye las fuentes de Windows en el
constructor: `_boot_read` (la tarea de fondo de `start()`) las construye en un hilo con
`asyncio.to_thread`, así que `import server.app` y crear el `MekaEngine` no importan `winrt`
(test en `tests/test_rendimiento_f.py`). Los errores de import siguen registrados (`build_*` deja
una fuente nula con su mensaje; cualquier otro fallo se avisa con `logger.warning`). Linux/macOS
siguen sin fuentes y las inyectadas por tests no cambian. Mientras no termina la construcción,
`monitor.media`/`notifications_source` valen `None` (estado vacío, válido). Con `-X importtime`:
`import server.app` ya no incluye winrt (0 módulos `winrt*`); lo que salió del camino crítico es
construir las dos fuentes de Windows: ~27 ms de import (caliente; más en frío) + ~55 ms de
construcción medidos en este equipo.

**Límite del token remoto: 60 -> 120 escrituras/min** (`server.limits.rate_per_min_remote`). Cada
mensaje de Telegram hace **1** petición de escritura (`/v1/chat`, `/v1/voice` o `/v1/files`; `/reset`
y `/forget` 1 más; descargar el audio de respuesta es un GET y no cuenta; las alertas van por
WebSocket y no hay botones inline). Telegram procesa los mensajes de un chat de uno en uno y el
modelo local tarda segundos, así que 20 mensajes con voz son ~20 escrituras en varios minutos: no
choca. MCP sí puede: cada herramienta de escritura (`chat`, `pet_status`, `pet_emotion`, `remember`,
`add_task`, `complete_task`, `ask_permission`, `write/move/delete/mkdir/undo`) es 1 petición, y un
agente que ordena 50 archivos con `pet_status` alrededor llega a ~100 en un minuto. Con 120 cabe
(sigue siendo la mitad del token completo, 240). `CoreClient` reintenta **una vez** un 429
respetando `Retry-After` (solo si es <= 20 s; el 429 se corta antes de ejecutar nada, es seguro
reintentar) y si sigue limitado lanza `CoreRateLimitedError` (subclase de `CoreRequestError`): MCP
la entrega al agente con su mensaje y Telegram escribe al usuario «demasiadas peticiones seguidas…
prueba de nuevo en unos N s» en lugar de la frase genérica de error.

**Medición en reposo** (`scripts/medir_core.py`, 30 s de muestreo, 3 repeticiones, mediana; carga de
CPU del equipo medida con `Win32_Processor.LoadPercentage` justo antes -> justo después):

| Modo | Arranque hasta `/v1/health` (3 reps) | Mediana | Carga antes -> después | Memoria privada | CPU en reposo (1 núcleo) |
|---|---|---:|---|---:|---:|
| Con Ollama | 3,16 / 2,94 / 2,87 s | **2,94 s** | 35->23 / 15->25 / 18->17 % | 53,2-53,5 MB | 0,15-0,24 % |
| Sin Ollama | 4,22 / 2,95 / 2,95 s | **2,95 s** | 31->27 / 47->23 / 23->20 % | 53,2-53,5 MB | 0,07-0,32 % |

El equipo no llegó a un reposo limpio (el sistema oscilaba entre 15 y 100 % por procesos ajenos,
ver abajo); las medidas son con carga de 15-47 %, no < 10 %. Las series con carga <= 25 % son las
de ~2,9 s; la de 4,22 s tuvo 31-47 % de carga previa. El arranque sigue en ~2,9 s frente a los
2,3 s de la medición del paquete D porque esas se hicieron con la CPU al 10-11 %.

Desglose por fases de la línea «Arranque listo en …» (6 arranques, con carga de 28-69 %, tomados
aparte porque `medir_core.py` descarta el log): `engine` 1,0-1,5 s; `temp`, `system`, `proactiva` y
`juegos` 0,0 s cada una. Es decir, el tiempo de construcción es del engine (memoria, persona, IA,
etc.) y ya nada de `system` (Windows) bloquea el arranque; el resto hasta `/health` es el arranque
del intérprete e `import server.app` (~1,2-1,5 s) más uvicorn.

Procesos que más CPU consumían en segundo plano durante la medición (porcentaje de un núcleo, 3
muestras instantáneas): `blender` ~100-150 %, `System` ~105-127 %, `claude` (la app/escritorio de
Claude, 2 procesos) ~35-80 % cada uno, `WmiPrvSE` ~15-23 % (en parte por las propias consultas de
carga). Por CPU acumulada desde que arrancó la sesión: `explorer`, `GoogleDriveFS`, dos
`msedgewebview2`, `claude`. Solo informativo: no se cerró ninguno.

Arreglos (tests en `tests/test_rendimiento.py`):

1. **`localhost` → `127.0.0.1`.** En Windows, `localhost` prueba IPv6 primero y Ollama solo escucha en
   IPv4: cada conexión nueva perdía unos 2 s, también en el primer mensaje tras una pausa.
2. **Un solo cliente de Ollama** para chat y embeddings, con un tiempo máximo de conexión de 3 s. Antes había
   tres clientes, cada uno con su contexto SSL (~0,4 s cada uno), y sin timeout: un Ollama colgado
   bloqueaba para siempre.
3. **El diagnóstico de salud ya no bloquea el arranque**: corre en un hilo aparte.
4. **sqlite-vec sin `import sqlite_vec`**: se carga la extensión por su ruta. El paquete importaba
   numpy + OpenBLAS (~230 MB y 7 hilos) sin usarlos.
5. **Sin clientes conectados**, música, batería y notificaciones se leen cada 30 s en lugar de cada 2–3 s.
   Al conectarse la isla recibe el estado al momento.
6. **Registro limpio**: las peticiones de sondeo con respuesta 200 no se escriben en el log.

### Paquete C: trabajo evitado en cada mensaje

Tests en `tests/test_rendimiento_c.py`.

1. **Embeddings solo cuando hacen falta.** Con la memoria semántica activa, cada mensaje indexaba y
   embebía la consulta, y con `keep_alive: 0` Ollama cargaba y descargaba embeddinggemma (~600 MB) cada
   vez, dentro de `engine.lock`. Ahora solo se busca por significado si preguntas por recuerdos o si
   hay recuerdos tuyos y el mensaje no es trivial (≥ 4 palabras o ≥ 20 caracteres); sin recuerdos, nunca
   se llama al modelo. `index()` ya solo embebía lo pendiente. `memory.semantic.keep_alive` pasa a `"2m"`
   (el modelo ocupa ~600 MB de RAM hasta 2 min tras el último uso). No se sacó el embed fuera de
   `engine.lock`: la búsqueda vive dentro de `AIService.answer` y moverla exigiría partir el flujo del chat.
2. **Poda de las manos.** `hands.restore_keep` (200) conserva las últimas operaciones por carpeta. Cada
   punto de restauración es ahora un commit sin padre con su referencia en `refs/meka/ops/`, así que al
   podar se borra la referencia y `git gc --prune=now` (en un hilo, tras podar ≥ 50 o una vez al día)
   libera los objetos. Los repositorios en cadena de versiones anteriores se adoptan en la primera poda.
   Deshacer una operación podada da un 410 claro.
3. **Purgas.** Las conversaciones sin actividad en `sessions.max_age_days` (90) se borran al arrancar y,
   como mucho, una vez al día; la poda de `runs` corre cada 50 inserciones en vez de en todas.
4. Las excepciones tragadas (sqlite-vec, `when.py`, `hardware.py`, manos, juegos gratis...) ahora dejan una
   línea de `debug`/`warning` sin contenido ni datos personales.

Medición tras el paquete C (`medir_core.py`, Ollama encendido): memoria privada en reposo **52 MB**
(igual), CPU en reposo ~0,2 %. El arranque salió en 9–10 s (también sin Ollama), muy por encima de los
4,2 s de arriba, pero con la CPU del equipo al 85 % por otros procesos durante la medición: no es
comparable y no se atribuye al paquete (que no añade nada al arranque salvo una purga SQL). **Re-medido en reposo
el 15-12-2026: ~2,3 s** (ver la nota de la tabla de arriba).

## 2. Modelos en este equipo, con el uso cotidiano en marcha

**Escenario:** el equipo trabajando de verdad (Antigravity editando la isla, Oracle XE, el IDE y varias
sesiones de Claude). Línea base sin modelos: **CPU del equipo al 52 %** y **5,9 GB libres**.

**Prueba:** el prompt real de MEKA (personalidad dva + reglas de formato, ~570 tokens) y 7 mensajes
en español con comprobaciones objetivas:
- saludo;
- recordatorio con plan;
- explicación;
- cálculo de horas (18:40);
- resumen;
- dato (Canberra);
- clasificación de una notificación de fraude como «urgente».

Mismos parámetros que usa MEKA (`num_ctx` 4096, 4 hilos, sin razonamiento en Gemma 4).

| Modelo · motor | RAM | 1.er token frío / caliente | Generación | CPU del equipo | Calidad |
|---|---:|---:|---:|---:|---|
| `gemma3:270m` · Ollama | 0,4 GB | 4,0 s / 0,2 s | 46 tok/s | 61 % | ❌ 3/10: copia el ejemplo, no contesta |
| `gemma3:1b` · Ollama | 1,0 GB | 16 s / 1,2 s | 11 tok/s | 90 % | ⚠️ 8/10: «16:60» y clasifica el fraude como «normal» |
| **Gemma 4 E2B Q4_0 · Ollama** | **3,0 GB** | 14 s / **0,6 s** | **8,3 tok/s** | 77 % | ✅ 9/10: acierta la urgencia; una vez se saltó un descanso |
| Gemma 4 E2B Q4_0 · llama.cpp (iGPU Vulkan) | 3,7 GB | 12 s / 1,7 s | 4,5 tok/s | 58 % | ✅ 10/10 |

- **En Ollama, Gemma 4 E2B va casi al doble de rápido que en llama.cpp**, ocupa menos RAM y MEKA ya lo
  arranca. llama.cpp gasta menos CPU porque descarga trabajo en la iGPU, y es el único que pasa a
  Gemma 4 el audio nativo.
- Con E2B cargado, la RAM libre del equipo bajó a 1,3–2,6 GB. Por eso `keep_alive: "2m"`: no se paga
  la carga en frío (~14 s) en cada mensaje, y los 3 GB se liberan poco después de dejar de hablar.
- Sin `think=False` (Ollama) o `enable_thinking: false` (llama.cpp), Gemma 4 escribe su plan interno
  en la respuesta.
- El GGUF de llama.cpp se importó en Ollama sin descargar nada
  (`ollama create gemma4-e2b-local -f Modelfile`, con `FROM <ruta del gguf>`), pero **sin proyector
  de visión**. `ollama pull gemma4:e2b-it-qat` (4,3 GB) trae visión.

### Qué dicen llmfit y llm-checker

| | llmfit 1.1 | llm-checker 3.8 | Medido |
|---|---|---|---|
| Núcleos | 8 | 8 «físicos» | **4 físicos** / 8 hilos |
| Memoria para el modelo | 5 GB disponibles | «hasta 9 GB» | ~4 GB sin ahogar al resto |
| Recomendación | Embeddings y modelos con metadatos rotos («Qwen3-30B» de 4,6 B en 2,6 GB) | `qwen2.5:1.5b` (y modelos de 14–16 B para código) | Gemma 4 E2B |
| Velocidad de E2B | ~34 tok/s (estimado) | — | 4,5–8,3 tok/s |

Las dos detectan bien el tipo de equipo («gama media-baja», sin VRAM dedicada, con Vulkan). Sus
estimaciones de velocidad, en cambio, salen entre 4 y 40 veces por encima de lo medido. Por eso MEKA
**no decide con ellas**: usa un catálogo medido. `scripts/elegir_modelo.py --herramientas` muestra
sus opiniones al lado, para contrastar.

### Discrepancias con RENDIMIENTO.md §7

- **«gemma4:e2b no recomendado (3,4–7,5 GB)»:** medido en Ollama son 3,0 GB, y es el único modelo
  de tamaño razonable que clasifica bien una notificación sensible.
- **«gemma3:1b, mejor candidato general»:** es rápido, pero se equivoca justo donde Hanna no puede
  equivocarse (una notificación de fraude «normal»).

## 3. El modelo se adapta al equipo (`model: "auto"`)

`config.yml` trae `ai.providers.ollama.model: "auto"`. En cada arranque, `ai/hardware.py`:

1. **Mide el equipo:** RAM total, núcleos físicos, GPU NVIDIA y su VRAM (`nvidia-smi`), y memoria
   unificada si es un Mac con Apple Silicon. Tarda milisegundos y no consulta a Ollama, así que no
   frena el arranque.
2. **Calcula un presupuesto:** el 90 % de la VRAM dedicada, el 50 % de la memoria unificada o, sin GPU,
   el 25 % de la RAM, porque el modelo convive con el navegador y el IDE.
3. **Elige del catálogo** el mejor modelo que cabe. Sin GPU descarta los que irían a menos de ~4 tok/s
   aunque quepan.

   | Equipo | Elige |
   |---|---|
   | 8 GB sin GPU | Gemma 3 1B |
   | 16 GB sin GPU (este) | Gemma 4 E2B |
   | Mac de 16 GB | Gemma 4 E4B |
   | GPU de 12 GB | Gemma 4 12B QAT |
   | GPU de 24 GB | Gemma 4 26B |

4. **Comprueba lo descargado:** el diagnóstico, en segundo plano, mira qué hay en Ollama. Si el
   modelo ideal no está, usa el mejor descargado y avisa del `ollama pull` que lo mejoraría.
   **Nunca descarga solo.** Lee de Ollama si el modelo ve imágenes.
5. **Ajusta los parámetros:** Gemma 4 va sin razonamiento previo y, sin GPU, con un hilo por núcleo
   físico. Lo que fijes en `config.yml` manda.
6. **Detecta el cambio de PC:** guarda la huella del equipo en `data/hardware.json`, sin datos
   personales. Si cambias de PC, el registro dice qué modelo había y cuál pasa a usar.

```powershell
venv\Scripts\python.exe scripts/elegir_modelo.py --herramientas
```

## 4. Recomendación para este equipo

1. **Gemma 4 E2B en Ollama**, que es lo que elige `auto`. Para visión: `ollama pull gemma4:e2b-it-qat`.
2. **Audio nativo:** Gemma 4 E2B en llama.cpp con `openai_compat` y `thinking: false`.
3. **No usar `gemma3:270m` ni `gemma3:1b` como cerebro del chat.** Si la RAM aprieta mucho, el 1B
   sirve de respaldo.
4. **Embeddings:** `embeddinggemma` se mantiene.
5. **Ollama:** basta con `ollama serve`. La app de bandeja llegó a retener 4,2 GB tras días encendida.
