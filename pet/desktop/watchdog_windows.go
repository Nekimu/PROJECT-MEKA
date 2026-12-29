//go:build windows

package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jchv/go-webview2"
)

const (
	maxDesktopLogBytes            = 1024 * 1024
	coreCircuitWindow             = 60 * time.Second
	coreCircuitThreshold          = 5
	hardShutdownTimeout           = 4 * time.Second
	uiReadinessFirstTimeout       = 10 * time.Second
	uiReadinessRecoveryWaitWindow = 8 * time.Second
)

var desktopLogMu sync.Mutex

func resolveDesktopLogPath() string {
	localApp := os.Getenv("LOCALAPPDATA")
	if localApp == "" {
		localApp = os.TempDir()
	}
	return filepath.Join(localApp, "MEKA", "desktop.log")
}

func rotateLogIfNeeded(logPath string, maxBytes int64) {
	info, err := os.Stat(logPath)
	if err != nil || info.Size() < maxBytes {
		return
	}
	oldPath := logPath + ".old"
	_ = os.Remove(oldPath)
	_ = os.Rename(logPath, oldPath)
}

func logDesktopEventTo(logPath, level, component, msg string) {
	if logPath == "" {
		return
	}
	desktopLogMu.Lock()
	defer desktopLogMu.Unlock()

	if err := os.MkdirAll(filepath.Dir(logPath), 0755); err != nil {
		return
	}
	rotateLogIfNeeded(logPath, maxDesktopLogBytes)

	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
	if err != nil {
		return
	}
	defer f.Close()

	line := fmt.Sprintf("%s [%s] [%s] %s\n",
		time.Now().Format("2006-01-02T15:04:05.000-07:00"),
		level,
		component,
		msg,
	)
	_, _ = f.WriteString(line)
}

func logDesktopEvent(level, component, msg string) {
	logDesktopEventTo(resolveDesktopLogPath(), level, component, msg)
}

func recoverAndLog(component string) {
	if r := recover(); r != nil {
		stack := string(debug.Stack())
		logDesktopEvent("ERROR", component, fmt.Sprintf("panic recuperado: %v\n%s", r, stack))
	}
}

type coreRestartTracker struct {
	mu       sync.Mutex
	attempts []time.Time
	backoff  time.Duration
}

func (c *coreRestartTracker) recordAttempt(now time.Time) (time.Duration, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	cutoff := now.Add(-coreCircuitWindow)
	pruned := c.attempts[:0]
	for _, ts := range c.attempts {
		if ts.After(cutoff) || ts.Equal(cutoff) {
			pruned = append(pruned, ts)
		}
	}
	pruned = append(pruned, now)
	c.attempts = pruned

	if len(c.attempts) >= coreCircuitThreshold {
		shift := len(c.attempts) - coreCircuitThreshold
		if shift > 4 {
			shift = 4
		}
		delay := (4 * time.Second) << shift
		if delay > 60*time.Second {
			delay = 60 * time.Second
		}
		c.backoff = delay
		return delay, true
	}

	c.backoff = 0
	return 0, false
}

func (c *coreRestartTracker) reset() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.attempts = nil
	c.backoff = 0
}

var (
	coreHealthHTTPClient = &http.Client{
		Timeout: 600 * time.Millisecond,
		Transport: &http.Transport{
			DisableKeepAlives: true,
		},
	}
	localWebCheckHTTPClient = &http.Client{
		Timeout: 500 * time.Millisecond,
		Transport: &http.Transport{
			DisableKeepAlives: true,
		},
	}
)

func isCoreHealthy(hostPort string) bool {
	if hostPort == "" {
		return false
	}
	resp, err := coreHealthHTTPClient.Get("http://" + hostPort + "/v1/health")
	if err != nil {
		return false
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	_ = resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func verifyLocalWebServer(addr string) error {
	if addr == "" {
		return fmt.Errorf("dirección HTTP local vacía")
	}
	url := "http://" + addr + "/healthz"
	var lastErr error
	for attempt := 0; attempt < 5; attempt++ {
		resp, err := localWebCheckHTTPClient.Get(url)
		if err == nil {
			_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return nil
			}
			lastErr = fmt.Errorf("/healthz devolvió HTTP %d", resp.StatusCode)
		} else {
			lastErr = err
		}
		time.Sleep(100 * time.Millisecond)
	}
	return fmt.Errorf("verificador local /healthz falló: %w", lastErr)
}

func startUIReadinessWatchdog(ctx context.Context, w webview2.WebView, targetURL string, uiReady *atomic.Bool, onRecover func()) {
	if ctx == nil || w == nil || uiReady == nil {
		return
	}
	go func() {
		defer recoverAndLog("ui-readiness-watchdog")

		t1 := time.NewTimer(uiReadinessFirstTimeout)
		defer t1.Stop()

		select {
		case <-ctx.Done():
			return
		case <-t1.C:
		}

		if uiReady.Load() {
			return
		}

		logDesktopEvent("WARN", "ui-watchdog", fmt.Sprintf("WebView2 no confirmó carga tras %s; ejecutando recuperación Navigate", uiReadinessFirstTimeout))
		if onRecover != nil {
			onRecover()
		}
		w.Dispatch(func() {
			defer recoverAndLog("dispatch-ui-recover")
			if ctx.Err() == nil {
				w.Navigate(targetURL)
			}
		})

		t2 := time.NewTimer(uiReadinessRecoveryWaitWindow)
		defer t2.Stop()

		select {
		case <-ctx.Done():
			return
		case <-t2.C:
		}

		if !uiReady.Load() {
			logDesktopEvent("ERROR", "ui-watchdog", "La interfaz WebView2 no respondió tras el reintento de arranque")
			showTrayBalloon("MEKA · Aviso de arranque", "La interfaz tardó en responder; revisa desktop.log si persiste.")
		}
	}()
}

type shutdownCoordinator struct {
	once        sync.Once
	cancel      context.CancelFunc
	stopTray    func()
	stopHTTP    func()
	stopCore    func()
	closeJob    func()
	closeMutex  func()
	terminateUI func()
	exitProcess func(code int)
	hardTimeout time.Duration
	onDone      chan struct{}
	reasonMu    sync.Mutex
	lastReason  string
}

func newShutdownCoordinator(cfg *shutdownCoordinator) *shutdownCoordinator {
	if cfg == nil {
		cfg = &shutdownCoordinator{}
	}
	if cfg.hardTimeout <= 0 {
		cfg.hardTimeout = hardShutdownTimeout
	}
	if cfg.exitProcess == nil {
		cfg.exitProcess = os.Exit
	}
	cfg.onDone = make(chan struct{})
	return cfg
}

func (s *shutdownCoordinator) trigger(reason string) {
	if s == nil {
		return
	}
	s.once.Do(func() {
		s.reasonMu.Lock()
		s.lastReason = reason
		s.reasonMu.Unlock()

		logDesktopEvent("INFO", "shutdown", fmt.Sprintf("Iniciando cierre limpio (%s)", reason))

		// Watchdog duro: garantiza que el proceso jamás quede colgado en WebView2/COM/Core
		hardTimer := time.AfterFunc(s.hardTimeout, func() {
			defer recoverAndLog("shutdown-hard-timer")
			logDesktopEvent("WARN", "shutdown", fmt.Sprintf("Watchdog de cierre (%s) agotado; forzando salida limpia", s.hardTimeout))
			if s.stopTray != nil {
				func() { defer recoverAndLog("shutdown-tray-hard"); s.stopTray() }()
			}
			if s.closeJob != nil {
				func() { defer recoverAndLog("shutdown-job-hard"); s.closeJob() }()
			}
			if s.closeMutex != nil {
				func() { defer recoverAndLog("shutdown-mutex-hard"); s.closeMutex() }()
			}
			s.exitProcess(0)
		})

		if s.cancel != nil {
			s.cancel()
		}
		if s.stopTray != nil {
			func() { defer recoverAndLog("shutdown-tray"); s.stopTray() }()
		}
		if s.stopHTTP != nil {
			doneHTTP := make(chan struct{})
			go func() {
				defer close(doneHTTP)
				defer recoverAndLog("shutdown-http")
				s.stopHTTP()
			}()
			select {
			case <-doneHTTP:
			case <-time.After(1100 * time.Millisecond):
				logDesktopEvent("WARN", "shutdown", "Timeout deteniendo servidor HTTP local")
			}
		}
		if s.stopCore != nil {
			doneCore := make(chan struct{})
			go func() {
				defer close(doneCore)
				defer recoverAndLog("shutdown-core")
				s.stopCore()
			}()
			select {
			case <-doneCore:
			case <-time.After(2 * time.Second):
				logDesktopEvent("WARN", "shutdown", "Timeout deteniendo Core; cerrando Job Object")
			}
		}
		if s.terminateUI != nil {
			func() { defer recoverAndLog("shutdown-ui"); s.terminateUI() }()
		}
		if s.closeJob != nil {
			func() { defer recoverAndLog("shutdown-job"); s.closeJob() }()
		}
		if s.closeMutex != nil {
			func() { defer recoverAndLog("shutdown-mutex"); s.closeMutex() }()
		}

		// Si terminateUI vuelve rápido, el main terminará normal; si se bloquea el loop WebView2, hardTimer actúa.
		go func() {
			defer recoverAndLog("shutdown-timer-stop")
			<-s.onDone
			hardTimer.Stop()
		}()
	})
}

func (s *shutdownCoordinator) markFinished() {
	if s == nil || s.onDone == nil {
		return
	}
	select {
	case <-s.onDone:
	default:
		close(s.onDone)
	}
}
