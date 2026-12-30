# MEKA · Compañera de Escritorio (Go + WebView2 + Pixel Art)

Una compañera animada en **Pixel Art** que flota sobre tu escritorio en una ventana nativa **sin bordes, siempre visible y con fondo 100 % transparente** escrita en **Go** (`pet/desktop/`). Se conecta en tiempo real a **MEKA Core** (`ws://127.0.0.1:8765/v1/events`) y permite cambiar libremente de avatar/personaje desde su barra lateral oculta desplegable, siguiendo la [Filosofía Híbrida](../docs/FILOSOFIA_HIBRIDA.md) e inspirada en [Soul-of-Waifu](https://github.com/jofizcd/Soul-of-Waifu).

| Escritorio nativo en Go (ventana transparente sin bordes) | Navegador / Ventana emergente (`?desktop=1`) |
|---|---|
| `MEKA.exe` en la raíz del proyecto o instalado en `%LOCALAPPDATA%\Programs\MEKA\MEKA.exe` (`go run .` en `pet/desktop/`) | Abre `pet/web/index.html` |

> [!TIP]
> Consulta el manual ilustrado del frontend en [pet/docs/MANUAL_FRONTEND_MEKA.md](docs/MANUAL_FRONTEND_MEKA.md) y el informe de rendimiento en [docs/RENDIMIENTO.md](../docs/RENDIMIENTO.md).

---

## 1. Aplicación de Escritorio Nativa en Go (`pet/desktop/`)

El envoltorio nativo en Go utiliza **Microsoft Edge WebView2** (`github.com/jchv/go-webview2`) y llamadas nativas a Win32/DWM (`WS_POPUP`, `WS_EX_TOPMOST`, `DwmExtendFrameIntoClientArea` y `WEBVIEW2_DEFAULT_BACKGROUND_COLOR=0`) sin requerir CGo ni Rust/Tauri.

### Ejecutar o compilar ejecutable único (`MEKA.exe`)

```powershell
cd pet/desktop

# Ejecutar directamente en segundo plano (directo a la bandeja, sin barra de tareas):
go run .

# Abrir mostrando inmediatamente la Dynamic Island sobre el escritorio:
go run . --show

# Elegir personaje inicial o URL de MEKA Core:
go run . --skin hana
go run . --skin kiriko --core ws://127.0.0.1:8765/v1/events

# Compilar ejecutable único en la raíz del proyecto sin ventana de consola en Windows:
go build -ldflags="-H=windowsgui -s -w" -o ..\..\MEKA.exe .

# Instalar en %LOCALAPPDATA%\Programs\MEKA\MEKA.exe (activa autoarranque + notificaciones):
..\..\MEKA.exe --install

# Verificar assets embebidos/locales y entorno:
..\..\MEKA.exe --self-test
```

### Autoarranque, Notificaciones en Segundo Plano y Bandeja del Sistema

| Función | Cómo configurarla / dónde vive |
|---|---|
| **Iniciar con Windows** | Switch *🚀 Iniciar con Windows* en el cajón de configuración de la píldora, botón en la bandeja del sistema o vía CLI (`MEKA.exe --enable-startup` / `MEKA.exe --disable-startup`). Registra `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\MEKA` con `--startup`. |
| **App de notificaciones en 2.º plano** | Registrada automáticamente como `MEKA.Desktop.Companion` (`AppUserModelID` + `HKCU\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\MEKA.Desktop.Companion` con `Enabled=1`). |
| **Bandeja del sistema (System Tray)** | La aplicación arranca directamente en segundo plano en la bandeja (sin icono en la barra de tareas; usa `--show` para abrir la isla al instante). Un clic izquierdo muestra u oculta la Dynamic Island; clic derecho abre: *Mostrar MEKA / Ocultar en la bandeja*, *Centrar MEKA*, *Expandir / Colapsar Dynamic Island*, *Iniciar con Windows*, *Reiniciar MEKA Core*, *Abrir carpeta de logs* y *Salir de MEKA*. |
| **Watchdogs y logs de diagnóstico** | Registro rotado en `%LOCALAPPDATA%\MEKA\desktop.log` (y `%LOCALAPPDATA%\MEKA\core-desktop.log`). Vigila salud del servidor local (`/healthz`), arranque WebView2 (`15 s`), `/v1/health` de Core (reinicio con backoff y circuit breaker), **Job Object** (`KILL_ON_JOB_CLOSE`) y cierre limpio (`shutdownCoordinator` en `< 4 s`). |

### Controles y Estados de la Dynamic Island (`pet/desktop/`)
| Acción | Cómo |
|---|---|
| **Modo Notch (En reposo)** | Píldora compacta de `230×44 px` en negro profundo (`#000000`) pegada al borde superior central de la pantalla, con retroiluminación tenue morada difusa que emana desde el fondo. Cero estorbo para el resto de aplicaciones. |
| **Desplegar hacia abajo** | Pasa el cursor sobre el notch (`hover`) o haz clic en él. La ventana se expande elásticamente hacia abajo hasta `320×430 px`, revelando el avatar completo, el bocadillo y el chat. |
| **Replegar al notch** | Retira el mouse del notch (cuenta con ~450 ms de gracia) o presiona `Escape`. |
| **Saludar / Reaccionar** | Clic izquierdo sobre el personaje (activa animación elástica *Squash & Stretch*). |
| **Barra lateral oculta desplegable** | Botón `☰` en la píldora superior o clic derecho → *⚙️ Configuración y avatares* (se despliega de forma fluida dentro del escenario sin salirse de la pantalla). |
| **Hablar con el agente (Spotlight)** | Campo inferior de mensaje rápido (`user.message`). Mantiene el notch expandido mientras escribes. |
| **Confirmar herramientas (`agent.confirm`)** | El notch se expande automáticamente y muestra los botones **Permitir** / **Cancelar** en el bocadillo de diálogo. |
| **Cerrar aplicación** | Clic derecho → *✖ Cerrar aplicación*. |

---

## 2. Modo Estudio en Navegador (`pet/web/`)

Para probar todos los estados de MEKA Core con el panel de simulación:

```powershell
cd pet/desktop
go run . --serve 127.0.0.1:8080
# Abre http://127.0.0.1:8080/index.html
```

---

## Estructura de Archivos

```
pet/
├── desktop/
│   ├── main.go               # Servidor loopback efímero (127.0.0.1:0), /healthz, CLI (--startup/--install/--self-test)
│   ├── window_windows.go     # Ventana nativa transparente sin bordes (Win32 + DWM + WebView2 + monitor adaptativo)
│   ├── startup_windows.go    # Autoarranque en Windows (Run\MEKA) y AppUserModelID + Notifications\Settings
│   ├── tray_windows.go       # Bandeja del sistema (Shell_NotifyIconW, TaskbarCreated, WM_ENDSESSION)
│   ├── watchdog_windows.go   # Job Object (KILL_ON_JOB_CLOSE), /v1/health, backoff, cierre <=4 s y desktop.log
│   ├── events_windows.go     # Sensores nativos de Windows (AFK, foco/contexto, energía, sesión, volumen)
│   ├── installer_windows.go  # Instalador/desinstalador único (MEKA.exe) y Known Folders (OneDrive safe)
│   ├── window_other.go       # Stubs multiplataforma
│   ├── *_test.go             # Pruebas unitarias y ABI Win32 en Go (go test -v ./...)
│   ├── go.mod / go.sum       # Módulo Go (sin CGo, cero dependencias de Rust)
│   └── icons/                # Iconos de la aplicación
├── web/
│   ├── index.html          # Escenario, barra lateral desplegable (Drawer popover) y estudio
│   ├── pet.css             # Estética minimalista Apple, materiales translúcidos y animaciones
│   ├── pet.js              # Máquina de estados, puente Go (mekaStartDrag/mekaSetDrawerExpanded) y WebSocket
│   └── skins/
│       ├── manifest.js     # Catálogo de avatares (todos desbloqueados desde el inicio)
│       ├── dva_pixel/      # Pixel Art animado 64×64 (Hana · Pixel)
│       ├── clawd_pixel/    # Pixel Art animado 64×64 (Clawd · Pixel)
│       └── <personaje>/*.webp
└── tools/
    ├── requirements.txt        # Dependencias opcionales (Pillow, numpy) para arte/QA
    ├── optimize_sprites.py     # Optimizador idempotente (caché SHA-256) de sprites WebP
    ├── visual_qa_headless.mjs  # Suite Visual Headless E2E (Chrome/Edge CDP, multi-DPI)
    ├── pixelize.py             # Conversor de stickers/GIFs a Pixel Art 64×64 WebP animado
    └── stickerize.py           # Recorte de fondo para stickers ilustrados
```

## Pruebas Automatizadas

```powershell
# Pruebas del cliente de escritorio en Go (Windows y vet cruzado Linux):
cd pet/desktop
go test -v ./...
$env:GOOS = "linux"; go vet ./...; Remove-Item Env:GOOS

# Pruebas unitarias JS y QA visual headless:
node --test pet/web/tests/*.test.mjs
node pet/tools/visual_qa_headless.mjs

# Pruebas del catálogo de skins y sprites:
.\venv\Scripts\python.exe -m pytest tests/test_pet_skins.py -v
```
