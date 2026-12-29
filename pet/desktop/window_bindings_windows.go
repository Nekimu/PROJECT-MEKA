//go:build windows

package main

import (
	"context"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jchv/go-webview2"
)

func runWithBridgeTimeout[T any](timeout time.Duration, component string, fallback T, fn func() T) T {
	ch := make(chan T, 1)
	go func() {
		defer recoverAndLog(component)
		ch <- fn()
	}()
	select {
	case res := <-ch:
		return res
	case <-time.After(timeout):
		return fallback
	}
}

func bindNativeWindowHandlers(
	ctx context.Context,
	w webview2.WebView,
	hwnd uintptr,
	bootAt time.Time,
	uiReady *atomic.Bool,
	shutdown *shutdownCoordinator,
	revealStartupIsland func(string),
	cancelTempHide func(),
	notifyTrayHiddenOnce func(),
	tempHideMu *sync.Mutex,
	tempHideTimer **time.Timer,
) {
	// Confirmación de carga de UI para verificador de arranque
	_ = w.Bind("mekaNotifyReady", func() {
		defer recoverAndLog("bind-notify-ready")
		if uiReady.CompareAndSwap(false, true) {
			logDesktopEvent("INFO", "startup", fmt.Sprintf("Interfaz lista en %s", time.Since(bootAt).Round(time.Millisecond)))
		}
		if revealStartupIsland != nil {
			revealStartupIsland("ui-ready")
		}
	})

	_ = w.Bind("mekaGetAutoStart", func() bool {
		defer recoverAndLog("bind-get-autostart")
		return isAutoStartEnabled()
	})

	_ = w.Bind("mekaSetAutoStart", func(enabled bool) bool {
		defer recoverAndLog("bind-set-autostart")
		if err := setAutoStartEnabled("", enabled); err != nil {
			logDesktopEvent("ERROR", "autostart", sanitizeTextPaths(err.Error()))
		}
		return isAutoStartEnabled()
	})

	// Informar al backend en Go de las coordenadas actuales de la isla (en píxeles CSS)
	_ = w.Bind("mekaIslandRect", func(left, top, right, bottom float64) {
		defer recoverAndLog("bind-island-rect")
		uiReady.Store(true)
		rect := rectF{Left: left, Top: top, Right: right, Bottom: bottom}
		currentIslandRect.Store(rect)
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-island-rect")
			applyIslandWindowRegion(hwnd, rect)
		})
	})

	// Informar si el Drawer lateral o un menú contextual está desplegado (para deshabilitar click-through)
	_ = w.Bind("mekaSetInteractiveOverlay", func(open bool) {
		defer recoverAndLog("bind-interactive-overlay")
		interactiveOverlay.Store(open)
	})

	// Gestión de foco de teclado (WS_EX_NOACTIVATE): activa la ventana solo cuando un input tiene foco
	_ = w.Bind("mekaWantsKeyboard", func(wants bool) {
		defer recoverAndLog("bind-wants-keyboard")
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-wants-keyboard")
			if hwnd == 0 || (!islandVisible.Load() && wants) {
				return
			}
			exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
			exStyle = computeKeyboardFocusExStyle(exStyle, wants)
			_, _, _ = procSetWindowLongPtrW.Call(hwnd, gwlExStyle, exStyle)
			if wants {
				_, _, _ = procSetWindowPos.Call(
					hwnd,
					hwndTopmost,
					0, 0, 0, 0,
					swpNoMove|swpNoSize|swpFrameChanged,
				)
				_, _, _ = procSetForegroundWindow.Call(hwnd)
			} else {
				_, _, _ = procSetWindowPos.Call(
					hwnd,
					hwndTopmost,
					0, 0, 0, 0,
					swpNoMove|swpNoSize|swpNoZOrder|swpFrameChanged|swpNoActivate,
				)
			}
		})
	})

	// Modo desplegado: con la ventana fija (400x600), la isla se expande internamente con un resorte JS
	// sin redimensionar la ventana nativa, erradicando saltos, parpadeos y cortes rectangulares.
	_ = w.Bind("mekaSetNotchExpanded", func(expanded bool) {
		defer recoverAndLog("bind-notch-expanded")
		isExpandedState.Store(expanded)
	})

	// Centrar notch en la parte superior central de la pantalla
	_ = w.Bind("mekaCenterNotch", func() {
		defer recoverAndLog("bind-center-notch")
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-center-notch")
			setIslandWindowVisible(w, hwnd, true, true)
		})
	})

	// Conmutar evasión manual hacia la derecha / volver al centro
	_ = w.Bind("mekaToggleDodge", func() {
		defer recoverAndLog("bind-toggle-dodge")
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-toggle-dodge")
			nextDodge := !isDodgedState.Load()
			manualDodge.Store(nextDodge)
			isDodgedState.Store(nextDodge)
			if !islandVisible.Load() {
				return
			}
			scale := getDpiScaleForWindow(hwnd)
			x, y, targetW, targetH := computeFixedWindowPosition(getDesktopWorkArea(), nextDodge, scale)
			_, _, _ = procSetWindowPos.Call(
				hwnd,
				hwndTopmost,
				uintptr(x),
				uintptr(y),
				uintptr(targetW),
				uintptr(targetH),
				swpFrameChanged|swpNoActivate,
			)
			_, _, _ = procSendMessageW.Call(hwnd, 0x0005, 0, 0)
		})
	})

	// Mostrar u ocultar la ventana nativa (bandeja / modo captura limpia de pantalla)
	_ = w.Bind("mekaSetWindowVisible", func(visible bool) {
		defer recoverAndLog("bind-set-window-visible")
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-set-window-visible")
			if visible {
				cancelTempHide()
				manualHidden.Store(false)
				fullscreenAutoHidden.Store(false)
			} else {
				manualHidden.Store(true)
				fullscreenAutoHidden.Store(false)
			}
			setIslandWindowVisible(w, hwnd, visible, false)
		})
	})

	// Ocultar en bandeja del sistema de forma explícita y asegurar icono persistente
	_ = w.Bind("mekaHideToTray", func() {
		defer recoverAndLog("bind-hide-to-tray")
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-hide-to-tray")
			cancelTempHide()
			manualHidden.Store(true)
			fullscreenAutoHidden.Store(false)
			fullscreenOverrideHwnd.Store(0)
			setIslandWindowVisible(w, hwnd, false, false)
			notifyTrayHiddenOnce()
		})
	})

	// Ocultar temporalmente (p. ej. 10s para captura) restaurando desde temporizador nativo en Go
	_ = w.Bind("mekaHideTemporarily", func(seconds int) {
		defer recoverAndLog("bind-hide-temporarily")
		if seconds < 1 {
			seconds = 1
		} else if seconds > 60 {
			seconds = 60
		}
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-hide-temporarily")
			cancelTempHide()
			manualHidden.Store(true)
			fullscreenAutoHidden.Store(false)
			setIslandWindowVisible(w, hwnd, false, false)
			dur := time.Duration(seconds) * time.Second
			tempHideMu.Lock()
			*tempHideTimer = time.AfterFunc(dur, func() {
				defer recoverAndLog("temp-hide-restore")
				if ctx.Err() != nil {
					return
				}
				w.Dispatch(func() {
					defer recoverAndLog("dispatch-temp-hide-restore")
					if ctx.Err() != nil {
						return
					}
					manualHidden.Store(false)
					setIslandWindowVisible(w, hwnd, true, false)
					w.Eval("window.MEKA?.restoreFromNativeTempHide?.()")
				})
			})
			tempHideMu.Unlock()
		})
	})

	// Arrastrar ventana flotante y reafirmar HWND_TOPMOST al soltar
	_ = w.Bind("mekaStartDrag", func() {
		defer recoverAndLog("bind-start-drag")
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-start-drag")
			_, _, _ = procReleaseCapture.Call()
			_, _, _ = procSendMessageW.Call(hwnd, wmNCLButtonDown, htCaption, 0)
			_, _, _ = procSetWindowPos.Call(
				hwnd,
				hwndTopmost,
				0, 0, 0, 0,
				swpNoMove|swpNoSize|swpShowWindow,
			)
		})
	})

	// El cajón lateral ahora se despliega dentro de la ventana fija sin alterar sus dimensiones
	_ = w.Bind("mekaSetDrawerExpanded", func(expanded bool) {
		defer recoverAndLog("bind-drawer-expanded")
	})

	// Cerrar la aplicación (con coordinador idempotente anti-cuelgue)
	_ = w.Bind("mekaCloseWindow", func() {
		defer recoverAndLog("bind-close-window")
		go func() {
			defer recoverAndLog("js-close-shutdown")
			shutdown.trigger("js-close")
		}()
	})

	// Alternar silencio de audio del sistema en goroutine aislada con MTA propio
	_ = w.Bind("mekaToggleMute", func() mediaBridgeResult {
		defer recoverAndLog("bind-toggle-mute")
		fail := mediaBridgeResult{Ok: false, Message: "No pudimos cambiar el silencio del audio en este momento."}
		return runWithBridgeTimeout(700*time.Millisecond, "audio-toggle-mute", fail, func() mediaBridgeResult {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			vol, ok := toggleSystemMuteNative()
			if !ok {
				return fail
			}
			return mediaBridgeResult{Ok: true, Muted: vol.Muted, Percent: vol.Percent}
		})
	})

	// Subir o bajar volumen del sistema por pasos en goroutine aislada
	_ = w.Bind("mekaStepVolume", func(delta int) mediaBridgeResult {
		defer recoverAndLog("bind-step-volume")
		if delta > 10 {
			delta = 10
		} else if delta < -10 {
			delta = -10
		}
		fail := mediaBridgeResult{Ok: false, Message: "No pudimos ajustar el volumen en este momento."}
		return runWithBridgeTimeout(700*time.Millisecond, "audio-step-volume", fail, func() mediaBridgeResult {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			vol, ok := stepSystemVolumeNative(delta)
			if !ok {
				return fail
			}
			return mediaBridgeResult{Ok: true, Muted: vol.Muted, Percent: vol.Percent}
		})
	})

	// Respaldo nativo para controlar reproducción si MEKA Core no responde
	_ = w.Bind("mekaMediaControl", func(action string) mediaBridgeResult {
		defer recoverAndLog("bind-media-control")
		trimmed := strings.ToLower(strings.TrimSpace(action))
		if trimmed != "play_pause" && trimmed != "next" && trimmed != "previous" {
			return mediaBridgeResult{Ok: false, Message: "Esa acción del reproductor no está disponible."}
		}
		fail := mediaBridgeResult{Ok: false, Message: "No pudimos controlar la reproducción en este momento."}
		return runWithBridgeTimeout(700*time.Millisecond, "media-control", fail, func() mediaBridgeResult {
			if sendMediaKeyNative(trimmed) {
				return mediaBridgeResult{Ok: true}
			}
			return fail
		})
	})

	// Enfocar o abrir el reproductor multimedia activo fuera del hilo COM/STA de WebView2
	_ = w.Bind("mekaFocusMediaApp", func(appHint string) mediaBridgeResult {
		defer recoverAndLog("bind-focus-media-app")
		trimmed := strings.TrimSpace(appHint)
		low := strings.ToLower(trimmed)
		if trimmed == "" || low == "sin reproducción" || low == "sin titulo" || low == "sin título" || trimmed == "—" {
			return mediaBridgeResult{Ok: false, Message: "No hay ningún reproductor activo para abrir."}
		}
		fail := mediaBridgeResult{Ok: false, Message: "No encontramos un reproductor abierto en este momento."}
		return runWithBridgeTimeout(900*time.Millisecond, "focus-media-app", fail, func() mediaBridgeResult {
			if focusOrOpenMediaPlayer(hwnd, trimmed) {
				return mediaBridgeResult{Ok: true}
			}
			return fail
		})
	})

	// Abrir mezclador de volumen / salida de audio en Configuración de Windows fuera del hilo WebView2
	_ = w.Bind("mekaOpenVolumeMixer", func() mediaBridgeResult {
		defer recoverAndLog("bind-open-volume-mixer")
		fail := mediaBridgeResult{Ok: false, Message: "No pudimos abrir las opciones de sonido de Windows."}
		return runWithBridgeTimeout(900*time.Millisecond, "open-volume-mixer", fail, func() mediaBridgeResult {
			if openAllowlistedShellTarget("ms-settings:apps-volume") {
				return mediaBridgeResult{Ok: true}
			}
			return fail
		})
	})

	// Buscar pista activa en YouTube fuera del hilo WebView2
	_ = w.Bind("mekaSearchYouTube", func(query string) mediaBridgeResult {
		defer recoverAndLog("bind-search-youtube")
		if strings.TrimSpace(query) == "" {
			return mediaBridgeResult{Ok: false, Message: "Reproduce una canción primero para buscarla en YouTube."}
		}
		fail := mediaBridgeResult{Ok: false, Message: "No pudimos abrir YouTube en tu navegador."}
		return runWithBridgeTimeout(900*time.Millisecond, "search-youtube", fail, func() mediaBridgeResult {
			if openYouTubeTrackSearch(query) {
				return mediaBridgeResult{Ok: true}
			}
			return fail
		})
	})

	// Abrir URL externa segura (https o file:///.../*.html) en el navegador predeterminado de Windows
	_ = w.Bind("openExternalUrl", func(rawURL string) mediaBridgeResult {
		defer recoverAndLog("bind-open-external-url")
		cleaned, ok := isAllowedExternalURL(rawURL)
		if !ok {
			return mediaBridgeResult{Ok: false, Message: "URL no permitida."}
		}
		return openExternalURLWithTimeout(cleaned)
	})

	// Abrir enlace de tienda permitido (host exacto para juegos gratis, solo por clic humano)
	_ = w.Bind("openStoreUrl", func(rawURL string) mediaBridgeResult {
		defer recoverAndLog("bind-open-store-url")
		cleaned, ok := isAllowedStoreURL(rawURL)
		if !ok {
			return mediaBridgeResult{Ok: false, Message: "URL de tienda no permitida."}
		}
		return openExternalURLWithTimeout(cleaned)
	})

	// Abrir el panel completo (archivo HTML del Roadmap) de Radar de Novedades fuera del hilo WebView2
	_ = w.Bind("mekaOpenRadarDashboard", func() mediaBridgeResult {
		defer recoverAndLog("bind-open-radar")
		fail := mediaBridgeResult{
			Ok:      false,
			Message: "No encontramos el archivo HTML del Roadmap de Radar (verifica que la unidad esté montada o configura MEKA_RADAR_HTML en .env).",
		}
		return runWithBridgeTimeout(3500*time.Millisecond, "open-radar-dashboard", fail, func() mediaBridgeResult {
			if openActiveRadarDashboard() {
				return mediaBridgeResult{Ok: true}
			}
			return fail
		})
	})

	// Obtener las novedades recientes/activas de la sesión (NUEVO, HOY, ÚLTIMO DÍA / SE VA PRONTO, Próximos <= 3d)
	_ = w.Bind("mekaGetRadarRecent", func() []RadarAlertPayload {
		defer recoverAndLog("bind-get-radar")
		return runWithBridgeTimeout(1500*time.Millisecond, "get-radar-recent", []RadarAlertPayload{}, func() []RadarAlertPayload {
			items := getRecentRadarAlerts(radarMaxRecentAlerts)
			if items == nil {
				return []RadarAlertPayload{}
			}
			return items
		})
	})

	_ = w.Bind("mekaListLocalTasks", func() []LocalTaskRecord {
		defer recoverAndLog("bind-list-local-tasks")
		return runWithBridgeTimeout(1500*time.Millisecond, "list-local-tasks", []LocalTaskRecord{}, func() []LocalTaskRecord {
			items := activeLocalTaskStore.ListPending()
			if items == nil {
				return []LocalTaskRecord{}
			}
			return items
		})
	})

	_ = w.Bind("mekaSaveLocalTask", func(rec LocalTaskRecord) LocalTaskRecord {
		defer recoverAndLog("bind-save-local-task")
		return runWithBridgeTimeout(1500*time.Millisecond, "save-local-task", rec, func() LocalTaskRecord {
			return activeLocalTaskStore.Upsert(rec)
		})
	})

	_ = w.Bind("mekaActLocalTask", func(id int64, action string, minutes int) mediaBridgeResult {
		defer recoverAndLog("bind-act-local-task")
		return runWithBridgeTimeout(1500*time.Millisecond, "act-local-task", mediaBridgeResult{Ok: false}, func() mediaBridgeResult {
			ok := activeLocalTaskStore.Act(id, action, minutes, float64(time.Now().UnixNano())/1e9)
			return mediaBridgeResult{Ok: ok}
		})
	})
}
