//go:build windows

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/pkg/edge"
)

func buildNavigationGuardEvalScript(allowedOrigin, fallbackURL string) string {
	origin := extractAllowedOrigin(allowedOrigin)
	if origin == "" {
		origin = extractAllowedOrigin(fallbackURL)
	}
	if origin == "" {
		return ""
	}
	target := origin + "/index.html?desktop=1"
	if extractAllowedOrigin(fallbackURL) == origin {
		target = strings.TrimSpace(fallbackURL)
	}
	encodedOrigin, err := json.Marshal(origin)
	if err != nil {
		return ""
	}
	encodedTarget, err := json.Marshal(target)
	if err != nil {
		return ""
	}
	return fmt.Sprintf(
		`(function () { var allowedOrigin = %s, targetUrl = %s; try { if (!window.location || window.location.origin !== allowedOrigin) { try { delete window.__MEKA_API_TOKEN__; } catch (_) {} try { window.stop(); } catch (_) {} if (window.top === window && (!window.location || window.location.protocol !== "chrome-error:")) { window.location.replace(targetUrl); } } } catch (_) {} })();`,
		string(encodedOrigin),
		string(encodedTarget),
	)
}

// configureWebViewNavigationGuard refuerza WebView2 usando la API pública de edge.Chromium:
// desactiva gestos de navegación/barra de estado/host objects y registra NavigationCompletedCallback
// para devolver la vista al origen local de la isla ante navegaciones ajenas.
func configureWebViewNavigationGuard(w webview2.WebView, allowedOrigin, fallbackURL string) error {
	if w == nil {
		return errors.New("webview nulo")
	}
	origin := extractAllowedOrigin(allowedOrigin)
	if origin == "" {
		origin = extractAllowedOrigin(fallbackURL)
	}
	if origin == "" {
		return errors.New("origen permitido de la isla inválido")
	}
	chromium, err := getWebViewChromium(w)
	if err != nil {
		return err
	}
	if settings, sErr := chromium.GetSettings(); sErr == nil && settings != nil {
		_ = settings.PutIsSwipeNavigationEnabled(false)
		_ = settings.PutIsStatusBarEnabled(false)
		_ = settings.PutAreHostObjectsAllowed(false)
	}
	evalGuard := buildNavigationGuardEvalScript(origin, fallbackURL)
	chromium.NavigationCompletedCallback = func(_ *edge.ICoreWebView2, _ *edge.ICoreWebView2NavigationCompletedEventArgs) {
		defer recoverAndLog("webview2-nav-completed")
		if evalGuard != "" {
			w.Eval(evalGuard)
		}
	}
	return nil
}

func runNativeWindow(cfg Config, targetURL string) error {
	return runNativeWindowWithShutdown(cfg, targetURL, nil)
}

func runNativeWindowWithShutdown(cfg Config, targetURL string, stopHTTP func()) error {
	applyProcessAppUserModelID()
	_ = registerBackgroundNotificationApp("", resolveAppIconPath(cfg.WebDir))
	logDesktopEvent("INFO", "startup", fmt.Sprintf("Iniciando MEKA Desktop (startup=%v, show=%v, coreMode=%s)", cfg.Startup, cfg.ShowWindow, cfg.CoreMode))

	if cfg.Startup {
		// Breve pausa de estabilización cuando Windows arranca al iniciar sesión
		time.Sleep(800 * time.Millisecond)
	}

	closeMutex := cfg.ReleaseInstanceLock
	if closeMutex == nil {
		var ok bool
		closeMutex, ok = acquireAppInstanceLock(cfg)
		if !ok {
			logDesktopEvent("INFO", "startup", "Ya existía una instancia activa de MEKA; enfocando ventana previa")
			return nil
		}
	}
	defer closeMutex()

	initDpiAwareness()
	_ = os.Setenv("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "0")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	stopCore, restartCore, closeCoreJob := ensureCoreBackendRunning(ctx, resolveProjectRoot(cfg.WebDir), cfg.CoreURL, cfg.CoreMode)
	uiJob, uiJobErr := createKillOnCloseJob()
	if uiJobErr != nil {
		logDesktopEvent("WARN", "ui-job", fmt.Sprintf("No se pudo crear Job Object UI: %v", uiJobErr))
	}
	closeAllJobs := func() {
		if uiJob != nil {
			uiJob.close()
		}
		if closeCoreJob != nil {
			closeCoreJob()
		}
	}

	localApp := os.Getenv("LOCALAPPDATA")
	if localApp == "" {
		localApp = os.TempDir()
	}
	dataPath := filepath.Join(localApp, "MEKA", "webview2")
	_ = os.MkdirAll(dataPath, 0755)
	syncWebViewCache(dataPath, cfg.WebDir)

	wantVisibleOnStart := resolveInitialWindowVisibility(cfg)
	initScale := getDpiScaleForWindow(0)
	initX, initY, initW, initH := computeFixedWindowPosition(getDesktopWorkArea(), false, initScale)
	// Arrancar siempre oculta en segundo plano/bandeja mientras WebView2 termina de cargar y validar,
	// revelando la Dynamic Island centrada solo cuando la UI esté lista (salvo --hidden).
	hook := installPreCreationHook(initX, initY, initW, initH, false)

	w := webview2.NewWithOptions(webview2.WebViewOptions{
		DataPath:  dataPath,
		Debug:     cfg.Debug,
		AutoFocus: false,
		WindowOptions: webview2.WindowOptions{
			Title:  "MEKA Dynamic Island",
			Width:  uint(initW),
			Height: uint(initH),
			Center: false,
			IconId: 1,
		},
	})
	if hook != 0 {
		_, _, _ = procUnhookWindowsHookEx.Call(hook)
	}
	if w == nil {
		stopCore()
		closeAllJobs()
		if stopHTTP != nil {
			stopHTTP()
		}
		return errors.New("no se pudo inicializar Microsoft Edge WebView2 Runtime")
	}
	defer w.Destroy()

	if uiJob != nil {
		assignChildProcessesToJob(uiJob, uint32(os.Getpid()))
		go func() {
			defer recoverAndLog("ui-job-delayed")
			select {
			case <-ctx.Done():
				return
			case <-time.After(1500 * time.Millisecond):
				assignChildProcessesToJob(uiJob, uint32(os.Getpid()))
			}
		}()
	}

	var tempHideMu sync.Mutex
	var tempHideTimer *time.Timer
	cancelTempHide := func() {
		tempHideMu.Lock()
		if tempHideTimer != nil {
			tempHideTimer.Stop()
			tempHideTimer = nil
		}
		tempHideMu.Unlock()
	}

	var trayBalloonMu sync.Mutex
	var lastTrayBalloonAt time.Time
	notifyTrayHiddenOnce := func() {
		trayBalloonMu.Lock()
		shouldNotify := lastTrayBalloonAt.IsZero() || time.Since(lastTrayBalloonAt) > 60*time.Second
		if shouldNotify {
			lastTrayBalloonAt = time.Now()
		}
		trayBalloonMu.Unlock()
		if shouldNotify {
			showTrayBalloon("MEKA sigue en la bandeja", "Haz clic en el icono de MEKA en el área de notificaciones para mostrarla.")
		}
	}

	hwnd := uintptr(w.Window())
	islandVisible.Store(false)
	manualHidden.Store(!wantVisibleOnStart)
	fullscreenAutoHidden.Store(false)
	fullscreenOverrideHwnd.Store(0)
	applyFramelessTransparentWindow(hwnd, false)
	cleanupDpiSubclass := installDpiChangeSubclass(hwnd)
	defer cleanupDpiSubclass()
	setWebViewControllerVisible(w, false)
	_, _, _ = procShowWindow.Call(hwnd, swHide)
	cleanupWindowIcon := applyWindowIcon(hwnd, cfg.WebDir)
	defer cleanupWindowIcon()

	// Eliminar fondo blanco de WebView2 y desactivar zoom
	if err := configureTransparentWebView(w); err != nil {
		logDesktopEvent("WARN", "webview2", fmt.Sprintf("Aviso de transparencia: %v", err))
		if cfg.Debug {
			fmt.Printf("Aviso de transparencia: %v\n", err)
		}
	}

	defaultPillRect := rectF{
		Left:   float64(FixedWindowWidth-NotchWidth) / 2,
		Top:    8,
		Right:  float64(FixedWindowWidth+NotchWidth) / 2,
		Bottom: 8 + float64(NotchHeight),
	}
	currentIslandRect.Store(defaultPillRect)
	applyIslandWindowRegion(hwnd, defaultPillRect)

	if !wantVisibleOnStart {
		logDesktopEvent("INFO", "startup", "Iniciado oculto en segundo plano en la bandeja de notificaciones (--hidden)")
	} else {
		logDesktopEvent("INFO", "startup", "Iniciado silenciosamente en bandeja verificando arranque y notificaciones")
	}

	// Iniciar monitor adaptativo de click-through para alternar WS_EX_TRANSPARENT según el cursor
	startClickThroughMonitor(ctx, hwnd, w.Dispatch)

	// Notificar tamaño al compositor
	_, _, _ = procSendMessageW.Call(hwnd, 0x0005, 0, 0) // WM_SIZE

	// Iniciar monitor de auto-evasión para Snipping Tool
	startSnippingToolMonitor(ctx, w, hwnd)

	// Iniciar monitores nativos de Windows y auto-ocultado en pantalla completa (excluyendo IDEs)
	startWindowsEventMonitor(ctx, w, hwnd, func(visible bool) {
		if ctx.Err() != nil {
			return
		}
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-fullscreen-vis")
			if ctx.Err() != nil || manualHidden.Load() {
				return
			}
			setIslandWindowVisible(w, hwnd, visible, false)
		})
	})

	// Iniciar monitor integrado de Radar de Novedades (si la carpeta existe o esperando montaje)
	startRadarMonitor(ctx, w, cfg.RadarDir, cfg.RadarHTML, cfg.RadarSheetURL)

	var uiReady atomic.Bool
	bootAt := time.Now()

	var shutdown *shutdownCoordinator
	stopTray := startTrayController(ctx, cfg.WebDir, trayActions{
		IsVisible: func() bool {
			return islandVisible.Load()
		},
		OnToggleVisibility: func() {
			cancelTempHide()
			w.Dispatch(func() {
				defer recoverAndLog("dispatch-tray-toggle-vis")
				next := !islandVisible.Load()
				if next {
					manualHidden.Store(false)
					fullscreenAutoHidden.Store(false)
					if fg := currentForegroundHwnd.Load(); fg != 0 {
						fullscreenOverrideHwnd.Store(fg)
					}
				} else {
					manualHidden.Store(true)
					fullscreenAutoHidden.Store(false)
					fullscreenOverrideHwnd.Store(0)
				}
				setIslandWindowVisible(w, hwnd, next, next)
			})
		},
		OnShowCenter: func() {
			cancelTempHide()
			w.Dispatch(func() {
				defer recoverAndLog("dispatch-tray-show-center")
				manualHidden.Store(false)
				fullscreenAutoHidden.Store(false)
				if fg := currentForegroundHwnd.Load(); fg != 0 {
					fullscreenOverrideHwnd.Store(fg)
				}
				setIslandWindowVisible(w, hwnd, true, true)
			})
		},
		OnToggleExpand: func() {
			cancelTempHide()
			w.Dispatch(func() {
				defer recoverAndLog("dispatch-tray-toggle-expand")
				manualHidden.Store(false)
				fullscreenAutoHidden.Store(false)
				if fg := currentForegroundHwnd.Load(); fg != 0 {
					fullscreenOverrideHwnd.Store(fg)
				}
				if !islandVisible.Load() {
					setIslandWindowVisible(w, hwnd, true, true)
				} else {
					recenterIslandWindow(hwnd, true)
				}
				w.Eval("window.MEKA?.toggleNotch?.()")
			})
		},
		OnToggleAuto: func() {
			next := !isAutoStartEnabled()
			if err := setAutoStartEnabled("", next); err != nil {
				logDesktopEvent("ERROR", "autostart", sanitizeTextPaths(err.Error()))
				showTrayBalloon("MEKA · Arranque", "No se pudo cambiar el inicio automático con Windows.")
				return
			}
			w.Dispatch(func() {
				defer recoverAndLog("dispatch-tray-sync-autostart")
				w.Eval("window.MEKA?.syncAutoStartUI?.(" + strconv.FormatBool(next) + ")")
			})
			if next {
				showTrayBalloon("MEKA · Arranque automático", "MEKA se iniciará automáticamente al encender Windows.")
			} else {
				showTrayBalloon("MEKA · Arranque automático", "Inicio automático con Windows desactivado.")
			}
		},
		OnRestartCore: func() {
			restartCore()
			showTrayBalloon("MEKA Core", "Reiniciando servicio de MEKA Core en segundo plano...")
		},
		OnOpenLogs: openMekaLogsDirectory,
		OnExit: func(reason string) {
			if shutdown != nil {
				shutdown.trigger(reason)
			}
		},
	})

	shutdown = newShutdownCoordinator(&shutdownCoordinator{
		cancel:     cancel,
		stopTray:   stopTray,
		stopHTTP:   stopHTTP,
		stopCore:   stopCore,
		closeJob:   closeAllJobs,
		closeMutex: closeMutex,
		terminateUI: func() {
			w.Dispatch(func() {
				defer recoverAndLog("dispatch-terminate-ui")
				w.Terminate()
			})
		},
	})
	defer func() {
		shutdown.trigger("run-exit")
		shutdown.markFinished()
	}()

	startUIReadinessWatchdog(ctx, w, targetURL, &uiReady, nil)

	var startupRevealOnce sync.Once
	revealStartupIsland := func(trigger string) {
		startupRevealOnce.Do(func() {
			if ctx.Err() != nil {
				return
			}
			// Sincronizar batería real inmediatamente al estar lista la interfaz
			startupEmitter := newNativeEventEmitter(ctx, w)
			emitCurrentPowerStatus(startupEmitter.emit)

			if !wantVisibleOnStart || manualHidden.Load() || fullscreenAutoHidden.Load() {
				return
			}
			w.Dispatch(func() {
				defer recoverAndLog("dispatch-startup-reveal")
				if ctx.Err() != nil || manualHidden.Load() || fullscreenAutoHidden.Load() {
					return
				}
				if val := currentIslandRect.Load(); val != nil {
					if r, ok := val.(rectF); ok {
						applyIslandWindowRegion(hwnd, r)
					}
				}
				setIslandWindowVisible(w, hwnd, true, true)
				logDesktopEvent("INFO", "startup", fmt.Sprintf("Dynamic Island centrada tras arranque silencioso (%s)", trigger))
			})
		})
	}
	if wantVisibleOnStart {
		time.AfterFunc(2500*time.Millisecond, func() {
			defer recoverAndLog("startup-reveal-fallback")
			revealStartupIsland("fallback-timer")
		})
	}

	bindNativeWindowHandlers(
		ctx,
		w,
		hwnd,
		bootAt,
		&uiReady,
		shutdown,
		revealStartupIsland,
		cancelTempHide,
		notifyTrayHiddenOnce,
		&tempHideMu,
		&tempHideTimer,
	)

	islandOrigin := extractAllowedOrigin(targetURL)
	if err := configureWebViewNavigationGuard(w, islandOrigin, targetURL); err != nil {
		logDesktopEvent("WARN", "webview2", fmt.Sprintf("Aviso de guard de navegación: %v", err))
	}
	w.Init(buildWebViewInitScript(cfg.Token, islandOrigin))
	w.Navigate(targetURL)
	w.Run()
	return nil
}
