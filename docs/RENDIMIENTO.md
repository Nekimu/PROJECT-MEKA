# Evaluación de Rendimiento, Estabilidad y Consumo en Segundo Plano · MEKA Desktop

Este documento resume la evaluación empírica de **MEKA Desktop (`MEKA.exe` + Microsoft Edge WebView2 + MEKA Core en Python)** ejecutándose en segundo plano sobre Windows, las medidas implementadas para arranque con el sistema, notificaciones, protección anti-cuelgues, la comparativa directa **Baseline vs. Post-Optimización** y su contraste frente a arquitecturas de referencia de la industria.


> **Nota (diciembre de 2026):** las cifras del backend Python de este documento (~288 MB, ~15 s de arranque en
> frío, sondeo de Ollama que bloquea `/v1/health`) son de la medición original y ya están superadas: el Core
> corrige esos puntos y se re-midió en [RENDIMIENTO_CORE.md](RENDIMIENTO_CORE.md) (la cifra de arranque está
> pendiente de re-medir en reposo). Las cifras del cliente Go/WebView2 se mantienen como línea base.

---

## 1. Arquitectura en Segundo Plano y Protecciones Implementadas

Para garantizar ejecución continua desde el inicio de sesión sin cuelgues ni procesos huérfanos, el cliente nativo en Go (`pet/desktop/`) integra:

| Componente | Archivo fuente | Comportamiento implementado |
|---|---|---|
| **Autoarranque con Windows** | [startup_windows.go](../pet/desktop/startup_windows.go), [main.go](../pet/desktop/main.go) | Registra/consulta `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (`MEKA` = `"<exe>" --startup`). Al iniciar con Windows se muestra en pantalla (`resolveInitialWindowVisibility`, sin icono en barra de tareas gracias a `WS_EX_TOOLWINDOW`); soporta `--hidden` para iniciar oculta. |
| **Auto-ocultado en Pantalla Completa (Excepción IDEs)** | [events_windows.go](../pet/desktop/events_windows.go), [window_windows.go](../pet/desktop/window_windows.go) | Cada `750 ms` inspecciona la ventana activa en el mismo monitor (`shouldAutoHideIslandForForeground`): oculta la isla automáticamente ante YouTube, web `F11`, reproductores o juegos en pantalla completa (`PutIsVisible(false)` + pausa CSS/JS), y la restaura al salir. **Excepción explícita (`isIDEOrCodingExemption`)**: en IDEs y herramientas de código (`Antigravity`, `Claude` / `Claude Code`, `VS Code`, `Cursor`, `Windsurf`, terminales o `vscode.dev`) permanece visible. |
| **App de Notificaciones en 2.º Plano** | [startup_windows.go](../pet/desktop/startup_windows.go) | Asigna `AppUserModelID` (`MEKA.Desktop.Companion`) al proceso vía `shell32.dll` (`SetCurrentProcessExplicitAppUserModelID`) y registra `HKCU\Software\Classes\AppUserModelId\MEKA.Desktop.Companion` + `HKCU\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\MEKA.Desktop.Companion` (`Enabled=1`, `ShowInActionCenter=1`). |
| **Bandeja del Sistema (System Tray)** | [tray_windows.go](../pet/desktop/tray_windows.go) | Ventana top-level oculta (`WS_POPUP` / `WS_EX_TOOLWINDOW`) con `Shell_NotifyIconW`, recuperación automática ante `TaskbarCreated`, respuesta limpia a `WM_QUERYENDSESSION`/`WM_ENDSESSION` y menú contextual (*Mostrar / Ocultar MEKA*, *Mostrar y Centrar MEKA*, *Expandir / Colapsar Dynamic Island*, *Iniciar con Windows*, *Reiniciar MEKA Core*, *Abrir carpeta de logs*, *Salir de MEKA*). |
| **Watchdogs Anti-Cuelgues (Arranque/Cierre)** | [watchdog_windows.go](../pet/desktop/watchdog_windows.go) | Verificación previa del servidor loopback (`/healthz`), recuperación de pánicos con log rotado (`%LOCALAPPDATA%\MEKA\desktop.log`, máx. 1 MB), **Windows Job Object** (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) para matar automáticamente el árbol de `python.exe` si `MEKA.exe` cae, sonda periódica a `/v1/health` cada `20 s` (3 fallos → reinicio de Core con backoff `4s..60s` y circuit breaker `>=5` en `60s`), watchdog de arranque WebView2 (`mekaNotifyReady`) y `shutdownCoordinator` idempotente con límite duro de 4 s. |
| **Optimizaciones de CPU, Multimedia y Caché (`T-076`)** | [pet.css](../pet/web/pet.css), [pet.js](../pet/web/pet.js), [window_windows.go](../pet/desktop/window_windows.go) | Ecualizador multimedia en compositor GPU (`transform: scaleY` sin reflow de `block-size`), pausa de halos/marquees/ecualizador en reposo e invisibilidad (`visibilitychange` + `html.is-island-hidden`), `mediaTicker` limitado a la vista expandida `media`, eliminación del sondeo HTTP de `3 s` con WebSocket conectado, y pausa de monitores Win32/COM cuando la isla está oculta. |

---

## 2. Metodología de Medición (Entorno Real)

Las mediciones se ejecutaron con un script reproducible en PowerShell (**20 muestras** a intervalos de **1 segundo** tras **2 segundos** de estabilización inicial después del lanzamiento) recorriendo todo el árbol de procesos (`Get-ProcessTreeIds` por `ParentProcessId`):

- **Equipo / SO**: Windows 11 (`Build 26100`), **8 núcleos lógicos**, ejecutable empaquetado único `MEKA.exe`.
- **Escenario activo simulado (ambas pruebas)**: Spotify ejecutándose con pista `"Write This Down (Instrumental)"`, batería al `37%`, `8` notificaciones en cola y **Ollama apagado** en `127.0.0.1:11434` (condición real más exigente para el arranque en frío de MEKA Core).
- **Nota sobre memoria en Windows**: se reporta tanto **Working Set (`WS`)** (páginas activas en RAM física, que pueden incluir memoria compartida con otros Chromium/Edge o bibliotecas del sistema) como **Memoria Privada (`Priv`)** (compromiso exclusivo del proceso, indicador más fiel del impacto real de memoria).

---

## 3. Resultados Comparativos: Baseline vs. Post-Optimización

### 3.1 Arranque, Binario y Cierre Anti-Huérfanos

| Métrica | Baseline (`MEKA.exe` previo) | Post-Optimización (`MEKA.exe` actual) | Cambio | Observación |
|---|---:|---:|---:|---|
| Tamaño ejecutable único (`MEKA.exe`) | `7,762,432 B` (`7.40 MiB`) | `8,391,168 B` (`8.00 MiB`) | `+628 KB` | Incluye Tray Win32, registro Startup/AUMID y watchdogs. |
| Spawn de procesos WebView2 | `4,610 ms` | **`3,620 ms`** | **`-21.5%` (`-990 ms`)** | Conservación de caché GPU/HTTP de WebView2 entre ejecuciones. |
| Carga DOM UI interactiva (`desktop.log`) | *No instrumentado* | **`443 ms`** | Instrumentado | Registrado por `[startup] Interfaz lista en 443ms`. |
| Core `/v1/health` `200 OK` (arranque frío) | `>15,000 ms` *(timeout sonda)* | **`15,076 ms`** | Capturado | Incluye ~8 s de espera por Ollama offline en `:11434`. |
| Método de cierre medido | `Stop-Process -Force` *(sin HWND taskbar)* | **`MainWindow.CloseMainWindow` (`WM_CLOSE`)** | Cierre elegante | Señal Win32 limpia + `shutdownCoordinator`. |
| Duración de cierre completo | `128 ms` *(forzado)* | **`351 ms`** *(elegante)* | Determinista | Limpia tray, WebView2 y árbol Python Core sin colgarse. |
| Procesos huérfanos tras cerrar | `0` | **`0`** | **`0` huérfanos** | Job Object `KILL_ON_JOB_CLOSE` + `taskkill /T /F` de respaldo. |

### 3.2 Consumo en Segundo Plano (Promedio 20 s y Régimen Estable s 10–20)

| Grupo de procesos | Métrica | Baseline | Post-Optimización | Delta |
|---|---|---:|---:|---:|
| **Árbol completo (`10` procs)** | Working Set (`WS`) promedio | `597.11 MB` | `592.64 MB` | `-4.47 MB` |
| **Árbol completo (`10` procs)** | Memoria Privada (`Priv`) promedio | `572.28 MB` | **`556.20 MB`** | **`-16.08 MB` (`-2.8%`)** |
| **Árbol completo (`10` procs)** | Memoria Privada pico (20 s) | `585.22 MB` | **`572.72 MB`** | **`-12.50 MB`** |
| **Árbol completo (`10` procs)** | CPU promedio 20 s *(8 núcleos)* | `6.61%` | `6.93%` *(incluye pico `s=2`)* | `+0.32 pp` |
| **Árbol completo (`10` procs)** | **CPU régimen estable (s 10–20)** *(8 núcleos)* | `7.11%` | **`6.09%`** | **`-1.02 pp` (`-14.3%`)** |
| **Árbol completo (`10` procs)** | Handles / Hilos promedio | `4547.55` / `210.75` | **`4532.55`** / **`209.20`** | `-15` handles / `-1.55` hilos |
| **`MEKA.exe` (Host Go, 1 proc)** | WS / Priv promedio | `46.90 MB` / `57.35 MB` | `48.07 MB` / `58.21 MB` | `+1.17 MB` / `+0.86 MB` |
| **`MEKA.exe` (Host Go, 1 proc)** | **CPU promedio (1 núcleo)** | `2.10%` | **`0.13%`** | **`-93.8%` CPU del host Go** |
| **`msedgewebview2.exe` (6 procs)** | WS / Priv promedio | `430.48 MB` / `212.05 MB` | `440.29 MB` / **`209.29 MB`** | `+9.81 MB` WS / `-2.76 MB` Priv |
| **`msedgewebview2.exe` (6 procs)** | CPU 20 s / **CPU estable s 10–20** *(1 núcleo)* | `48.98%` / `53.77%` | `52.94%` / **`46.51%`** | `-7.26 pp` en régimen estable |
| **`python.exe` Core (2 procs)** | **WS / Priv promedio** | `112.65 MB` / `301.72 MB` | **`96.66 MB` / `287.55 MB`** | **`-15.99 MB` (`-14.2%` WS)** / `-14.17 MB` Priv |
| **`python.exe` Core (2 procs)** | CPU promedio (1 núcleo) | `1.79%` | `2.36%` | `+0.57 pp` |

> [!NOTE]
> El pico puntual de CPU en la ejecución optimizada (`17.81%` total / `142.48%` de 1 núcleo en `s=2`) ocurrió exactamente al completarse la hidratación inicial de WebView2 con la música activa (`GET /v1/system`, `/v1/system/media/artwork` y WebSocket `/v1/events`); en los últimos 10 segundos medidos (**s 10–20**), el consumo bajó a **`6.09%` total** frente a **`7.11%`** en el baseline.

### 3.3 Resultados Fase 2 (`T-074` Core + `T-076` Isla GPU/Idle + Auto-ocultado en Pantalla Completa)

Medición real posterior a las optimizaciones del Core ([RENDIMIENTO_CORE.md](RENDIMIENTO_CORE.md)) y del cliente/WebView2 (`T-076`, con `--startup` visible `20 s` y modo oculto `10 s` tras `5 s` de estabilización, binario `MEKA.exe` de `8,401,920 B`):

| Escenario / Grupo | Métrica | Fase 1 (Sec. 3.2) | Fase 2 Visible (`--startup`) | Fase 2 Oculta / Fullscreen (`--hidden`) | Reducción vs. Fase 1 |
|---|---|---:|---:|---:|---:|
| **Árbol completo (`10` procs)** | Working Set (`WS`) promedio | `592.64 MB` | `530.96 MB` | `451.37 MB` | `-10.4%` / `-23.8%` |
| **Árbol completo (`10` procs)** | **Memoria Privada (`Priv`) promedio** | `556.20 MB` | **`292.23 MB`** | **`242.81 MB`** | **`-47.5%`** / **`-56.3%`** |
| **Árbol completo (`10` procs)** | **CPU régimen estable** *(8 núcleos)* | `6.09%` | **`2.35%`** *(s 11–20)* | **`0.04%`** *(prom. `0.02%`)* | **`-61.4%`** / **`-99.3%`** |
| **`MEKA.exe` (Host Go)** | WS / Priv / CPU1 estable | `48.07 MB` / `58.21 MB` / `0.13%` | `47.12 MB` / `59.41 MB` / `0.41%` | `46.45 MB` / `57.81 MB` / **`0.00%`** | Sin fugas; monitor contexto `750 ms` |
| **`msedgewebview2.exe` (6 procs)** | **WS / Priv promedio** | `440.29 MB` / `209.29 MB` | `393.10 MB` / **`177.41 MB`** | `314.15 MB` / **`129.60 MB`** | `-15.2%` Priv visible / `-38.1%` Priv oculta |
| **`msedgewebview2.exe` (6 procs)** | **CPU régimen estable** *(1 núcleo)* | `46.51%` | **`18.34%`** *(s 11–20)* | **`0.14%`** *(prom.)* | **`-60.6%` visible** / **`-99.7%` oculta** |
| **`python.exe` Core (`2` procs)** | **WS / Priv / CPU1 estable** | `96.66 MB` / `287.55 MB` / `2.36%` | `83.53 MB` / **`54.19 MB`** / **`0.00%`** | `83.57 MB` / **`54.18 MB`** / **`0.00%`** | **`-81.2%` Priv** / **0% CPU en reposo** |

Sonda Win32 en `--startup`: `visible=True`, `WS_EX_TOOLWINDOW=True`, `WS_EX_APPWINDOW=False` (sin icono en barra de tareas), cierre elegante `WM_CLOSE` en **`350 ms`** con **`0` huérfanos**.

---

## 4. Comparativa frente a Estándares y Aplicaciones de Referencia

> [!IMPORTANT]
> Los rangos de esta tabla para terceros son **valores típicos de referencia publicados en la industria/documentación técnica** (no ejecutados localmente en la misma sesión de benchmark). Se comparan contra los datos **medidos directamente** de MEKA.

| Arquitectura / Aplicación | RAM típica en 2.º plano | CPU típica en reposo | Arranque en frío | Notas arquitectónicas |
|---|---:|---:|---:|---|
| **App Win32 / Go nativa pura** *(ej. PowerToys Run / bandejas C++ o Go sin navegador)* | `15 – 45 MB` | `< 0.2%` | `< 0.3 s` | Sin motor web ni runtime de Python. El propio binario Go de MEKA ya cae aquí (`58.2 MB` Priv, **`0.13%` de 1 núcleo**). |
| **Cliente Tauri / Go + WebView2 UI mínima** *(sin backend Python)* | `90 – 180 MB` | `0.2% – 1.5%` | `0.8 – 2.0 s` | Comparte Edge WebView2 del SO; solo paga ~4–6 procesos Chromium cuando hay animaciones GPU activas. |
| **Electron típico en reposo** *(ej. Discord, Slack, Spotify Desktop)* | `250 – 550 MB` *(por instancia)* | `0.5% – 3.0%` | `2.0 – 5.0 s` | Empaqueta Chromium + Node.js completo por cada app (~120+ MB solo en disco). |
| **MEKA Desktop completo medido** *(Go + WebView2 animando 60fps + FastAPI Python Core + embeddings/TTS)* | **`556 MB` Priv** (`209 MB` WebView2 + `288 MB` Python + `58 MB` Go) | **`6.09%`** *(8 núcleos, con Dynamic Island animando música)* | `3.62 s` UI / `15.08 s` Core | Integra **dos motores pesados** en paralelo: compositor transparente Chromium WebView2 con música activa + servidor Python con FastAPI/Uvicorn/TTS/STT/Ollama. |

---

## 5. Hallazgos Principales y Cuellos de Botella Identificados

El perfilado demuestra que **`MEKA.exe` ya NO es el cuello de botella** (`0.13%` CPU de 1 núcleo). Casi el **90% de los recursos** se dividen en tres puntos concretos:

1. **Compositor GPU + Render WebView2 (`~440 MB` WS, `46%–53%` de 1 núcleo)**:
   - Incluso estando replegada en modo pill/Dynamic Island, cuando hay música en reproducción activa (como Spotify en el benchmark), el frontend mantiene activas animaciones continuas CSS/DOM (`backdrop-filter: blur(...)`, halos RGB transicionales, ecualizador de barras y marquee de pista) sobre una ventana transparente `DwmExtendFrameIntoClientArea`, obligando al compositor DWM + GPU de Chromium a repintar a ~60 FPS continuos.
2. **Backend Python Core (`~288 MB` Priv, `~15 s` arranque en frío)**:
   - El servidor FastAPI (`run.py core`) importa stacks pesados al inicio (`uvicorn`, `edge-tts`, dependencias de `faster-whisper`/STT, memoria semántica) y realiza sondeo síncrono contra Ollama (`127.0.0.1:11434`), bloqueando la disponibilidad de `/v1/health` ~8 s cuando Ollama no está ejecutándose.
3. **Tráfico HTTP periódico UI ↔ Core (observado en `core-desktop.log`)**:
   - Durante el muestreo, además del `GET /v1/health` cada 5 s del watchdog de Go, el frontend realizó polling periódico cada ~2–3 s sobre `GET /v1/system` y `GET /v1/system/notifications` además del canal WebSocket `/v1/events`.

---

## 6. Hoja de Ruta Recomendada para Futuras Optimizaciones

Si se busca bajar el consumo de MEKA en segundo plano por debajo de `2%` CPU total y `~300 MB` Privados en reposo:

1. **Modo Reposado / Throttling visual en WebView2 cuando la píldora está colapsada (`>= 10 s` sin interacción)**:
   - Pausar `backdrop-filter` pesado, bajar el ritmo de actualización de barras de audio cuando la ventana no tiene hover ni notificaciones nuevas, o reducir sprites/marquees cuando el usuario entra en modo AFK/pantalla completa. *(Impacto estimado: reduciría el CPU de `msedgewebview2.exe` en reposo de ~46% a <5% de 1 núcleo).*
2. **Polling adaptativo del watchdog y frontend cuando WebSocket está conectado**:
   - Cuando `/v1/events` WebSocket está abierto y sano, espaciar `GET /v1/health` de Go de `5 s` a `15 s` y depender de push WebSocket antes que sondear `/v1/system` cada `2–3 s`.
3. **Diferir probing de Ollama / carga de servicios opcionales en MEKA Core** *(trabajo futuro coordinado en `core/` / `ai/`)*:
   - Levantar Uvicorn + `/v1/health` antes de probar `localhost:11434`, bajando el arranque en frío de Core de ~15 s a `< 3 s` cuando Ollama no se usa.

---

## 7. Evaluación de Modelos Ollama según Hardware, Tareas en 2.º Plano y Rendimiento

### 7.1 Perfil Real de Hardware y Presión de Memoria en Sesión Multitarea

Medición directa sobre el equipo objetivo durante jornada real con procesos en segundo plano activos:

| Recurso | Especificación / Valor medido | Implicación directa para Ollama |
|---|---|---|
| **Equipo y CPU** | Dell Latitude 3400 · `Intel Core i5-8265U` (`1.60–1.80 GHz`, `4` núcleos físicos / `8` hilos lógicos, AVX2) | Sin aceleración dedicada de IA; ancho de banda de memoria DDR4 y 4 núcleos físicos limitan velocidad con modelos >3B. |
| **GPU** | `Intel UHD Graphics 620` (`1 GB` compartida, **sin GPU discreta**) | Confirmado vía `/api/ps`: `size_vram: 0`, runner `llamacpp` ejecutando **100% en CPU + RAM del sistema**. |
| **RAM Física Total / Libre** | `15.88 GiB` totales (`16,650,024 KB` visibles) · **`3.07–3.11 GiB` libres** en carga normal | `Memory Compression` ya consume `~956 MB` WS. Superar `~2.5 GB` para un modelo dispara paginación a disco (swap). |
| **Almacenamiento** | Unidad del sistema con **`33.96 GB` libres** (`201.13 GB` usados) | Permite albergar 1–2 modelos compactos (`1–3 GB`) y embeddings sin comprometer caché del SO ni paginación. |
| **Ollama en reposo (`v0.40.17`)** | `ollama` daemon (`38.8 MB` WS / `58.5 MB` Priv) + `ollama app` GUI (`126.9 MB` WS / `55.2 MB` Priv) | Solo tener Ollama abierto en segundo plano reserva `~114 MB` Priv (`~166 MB` WS) antes de cargar cualquier modelo. |

Desglose de los principales residentes en segundo plano observados simultáneamente:
- **Servicios y desarrollo pesados**: Oracle XE (`~2.06 GB` Priv), servidor de lenguaje/IDE (`~1.12 GB` Priv entre IDE y `language_server`), cliente Claude (`~699 MB` Priv).
- **Navegador e integraciones**: Navegador Brave (`~1.95 GB` Priv entre sus procesos principales), Windows Defender (`~409 MB` Priv).
- **MEKA Desktop + Core**: `~556 MB` Priv promedio (ver Sección 3.2).

### 7.2 Benchmark Empírico Local y Hallazgos Cruzados con MEKA Core ([RENDIMIENTO_CORE.md](RENDIMIENTO_CORE.md))

Ver el detalle completo de backend e inferencia con prompt real (~570 tokens + 5 pruebas en español) en [RENDIMIENTO_CORE.md](RENDIMIENTO_CORE.md):

| Modelo probado | Backend / Aceleración | RAM medida | Carga / Latencia 1.er tok | Velocidad generación | Evaluación con prompt real MEKA (~570 tok) |
|---|---|---:|---:|---:|---|
| **`gemma3:270m`** *(activo en chat Ollama)* | Ollama `llamacpp` CPU (`num_ctx=4096`) | `326.2 MB` en `/api/ps` (`0.12 GB` peso activo reportado) | `1.07 s` (prompt corto) · `0.3 s / 12 s` (570 tok) | `31–66.8 tok/s` | **❌ Descartado para chat principal**: con el prompt real de personalidad copia ejemplos del prompt, ignora instrucciones y falla cálculo de horas. |
| **`Gemma 4 E2B Q4_0`** *(GGUF en disco `3.2 GB`)* | `llama.cpp` + **iGPU Vulkan (`-ngl 99 -t 4`)** | **`3.7 GB`** *(en RAM compartida)* | **`~2 s` caliente / `13 s` frío** | **`~4.0 – 5.5 tok/s`** | **✅ 5/5** (personalidad, formato `---`/`[GIF]`, cálculo `18:40`, resumen, visión/audio); requiere **`thinking: false`** (`enable_thinking: false`). Usar bajo demanda por RAM. |
| **`embeddinggemma:latest`** | Ollama (`keep_alive: 0`) | `621 MB` disco | Baja | Bajo demanda | **✅ Mantenido** para memoria semántica multilingüe. |

> [!IMPORTANT]
> Hallazgos clave incorporados tras las pruebas de Claude (`T-074` y [RENDIMIENTO_CORE.md](RENDIMIENTO_CORE.md)):
> 1. **`gemma4:e2b` ocupa `3.7 GB` reales en `llama.cpp` GGUF Q4_0** (no `7.5 GB` como la etiqueta genérica de Ollama) y la iGPU `Intel UHD 620` vía Vulkan (`-ngl 99`) rinde mejor que CPU puro (`57–62` pp / `5.5 tok/s` tg vs `43 / 4.7 tok/s` en `llama-bench`).
> 2. **Soporte `thinking: false` ya implementado en `ai/providers/ollama.py` (`T-074`)**: igual que `openai_compat`, envía `think=False` para evitar que modelos con razonamiento interno (Gemma 4 / Qwen 3) consuman el triple de tiempo pensando en voz alta.
> 3. **Usar `ollama serve` en segundo plano sin `ollama app`**: se midieron retenciones de hasta `4.2 GB` privados en la app de bandeja `ollama app` tras días abierta sin modelos cargados.

### 7.3 Matriz Comparativa de Candidatos Ollama Disponibles

> [!NOTE]
> `gemma3:270m` está medido directamente en el equipo; los tamaños en disco de candidatos no descargados corresponden a sus cuantizaciones `Q4` por defecto en la biblioteca oficial de Ollama y el consumo de RAM incluye KV cache para `num_ctx: 4096` + runtime en CPU.

| Modelo candidato | Tamaño disco (Q4) | RAM estimada (`4K` ctx) | Velocidad estimada en `i5-8265U` | Fortalezas y limitaciones para MEKA | Veredicto en esta PC |
|---|---:|---:|---:|---|---|
| **`gemma3:1b`** | `~815 MB` | **`~1.1 – 1.3 GB`** | `~18 – 28 tok/s` *(estimado)* | Español natural, mantiene bien la personalidad de MEKA/Hana, sin tokens de razonamiento `<think>` que desperdicien CPU, **cabe dentro de los ~3.1 GB libres** sin swap. Sin visión. | **🥇 Mejor candidato general en 2.º plano** |
| **`qwen2.5:1.5b`** | `~986 MB` | **`~1.4 – 1.6 GB`** | `~14 – 22 tok/s` *(estimado)* | Excelente seguimiento de instrucciones estructuradas, español sólido y tareas/código ligero sin overhead `<think>`. Sin visión. | **🥈 Mejor alternativa para tareas e instrucciones** |
| **`llama3.2:1b`** | `~1.3 GB` | `~1.4 – 1.6 GB` | `~18 – 26 tok/s` *(estimado)* | Muy rápido en CPU y buen inglés; en español coloquial y rol expresivo queda un paso debajo de `gemma3:1b` / `qwen2.5:1.5b`. | **🥉 Alternativa ligera rápida** |
| **`gemma3:270m`** *(instalado)* | `291 MB` | **`326 MB`** *(medido)* | **`31–66.8 tok/s`** *(medido)* | Latencia mínima, **pero probado en [RENDIMIENTO_CORE.md](RENDIMIENTO_CORE.md) con prompt real (~570 tok) no sigue la personalidad ni cálculos**. Solo tareas internas simples. | **❌ No usar en chat principal** |
| **`qwen3:1.7b`** | `~1.4 GB` | `~1.8 – 2.1 GB` | `~12 – 18 tok/s` *(estimado)* | Muy capaz para su tamaño; configurar **`thinking: false`** en `config_local.yml` (ya soportado por `T-074`) para que no desperdicie tokens en `<think>`. *(Pendiente medir con prompt real).* | **🥈 Candidato 1–2B tras medir** |
| **`qwen2.5:3b` / `llama3.2:3b`** | `~1.9 – 2.0 GB` | `~2.4 – 2.8 GB` | `~7 – 12 tok/s` *(estimado)* | Gran salto en coherencia y síntesis, **pero** al borde de los `3.1 GB` libres: si coinciden navegador + IDE + Oracle habrá intercambio a disco. | **🔍 Solo con sesión liviana (`keep_alive: 0`)** |
| **`gemma4:e2b`** *(`llama.cpp` GGUF Q4_0)* | `3.2 GB` *(disco)* | **`3.7 GB`** *(medido)* | **`~4.0 – 5.5 tok/s`** *(medido iGPU Vulkan)* | **Probado 5/5 en [RENDIMIENTO_CORE.md](RENDIMIENTO_CORE.md)**: cumple personalidad, formato, visión y cálculos (~25 s por 100 tok); requiere **`thinking: false`** y uso bajo demanda. | **👁️ Mejor calidad / multimodal bajo demanda** |
| **`phi4-mini` (`3.8B`) / `gemma3:4b`** | `~2.5 – 3.3 GB` | `~3.4 – 4.4 GB` *(est.)* | `< 7 tok/s` *(estimado)* | Superan la holgura de `3.1 GB` en multitarea; frente a ellas, `Gemma 4 E2B` (`3.7 GB` medidos) ya entrega 5/5 con soporte de audio/visión. | **⚠️ Menos conveniente que Gemma 4 E2B** |
| **`gemma3:12b`** *(default `config.yml`)* | `~8.1 GB` | `> 9.5 GB` | `< 2 tok/s` *(swap)* | Diseñado para equipos con ≥16 GB GPU/VRAM o ≥32 GB RAM dedicados; congelaría el sistema si carga junto al entorno diario. | **❌ Inviable en este equipo** |

### 7.4 Recomendaciones Prácticas de Configuración y Operación

1. **Configuración recomendada para `config_local.yml`** *(equilibrio entre fluidez diaria en 2.º plano, calidad en español y cero saturación de los 8 hilos lógicos)*:
   ```yaml
   ai:
     providers:
       ollama:
         model: "gemma3:1b"   # Alternativa orientada a instrucciones: "qwen2.5:1.5b"
         keep_alive: 0        # Descarga la RAM inmediatamente tras responder
         options:
           num_ctx: 4096      # Limita KV cache y evita disparos de memoria
           num_thread: 4      # 4 núcleos físicos del i5-8265U: evita trabar Teams, IDE y UI
           num_predict: 512
   ```
   > [!TIP]
   > Limitar `num_thread: 4` (igual al número de núcleos físicos reales del `i5-8265U`) evita que `llamacpp` compita por los 8 hilos Hyper-Threading mientras usas videollamadas en Teams, el navegador o el IDE. Si además mantienes `keep_alive: 0`, Ollama vuelve a `~58 MB` Priv entre conversaciones (`ollama serve` sin necesidad de mantener abierta la ventana GUI `ollama app` ahorra otros `~55 MB` Priv / `~127 MB` WS). Si necesitas usar un modelo `3B` o `gemma3:4b` en local, detener temporalmente el servicio de Oracle XE libera **`~2.06 GB`** adicionales.

2. **Nota para detección de notificaciones de Microsoft Teams y navegadores**:
   - El frontend de MEKA normaliza identificadores Windows AUMID (`MSTeams_8wekyb3d8bbwe!MSTeams`, `ms-teams`, etc.) y detecta también notificaciones web-push enviadas desde navegadores (`teams.microsoft.com`, `teams.live.com`, `meet.google.com`, `mail.google.com`).
   - En **Microsoft Teams (Nuevo)** asegúrate de tener habilitado **Configuración → Notificaciones y actividad → Estilo de notificación: Windows** (no "Integrada de Teams"), ya que de lo contrario Teams dibuja su propio banner interno y no publica avisos en el `UserNotificationListener` de Windows 11.
