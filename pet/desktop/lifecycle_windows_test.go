//go:build windows

package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"
	"unsafe"
)

func TestWin32ABIStructSizes(t *testing.T) {
	t.Parallel()
	if runtime.GOARCH == "amd64" {
		if got := unsafe.Sizeof(jobObjectExtendedLimitInformation{}); got != 144 {
			t.Fatalf("sizeof(jobObjectExtendedLimitInformation) = %d, se esperaba 144 en amd64", got)
		}
		if got := unsafe.Sizeof(notifyIconDataW{}); got != 976 {
			t.Fatalf("sizeof(notifyIconDataW) = %d, se esperaba 976 en amd64", got)
		}
		if got := unsafe.Sizeof(monitorInfo{}); got != 40 {
			t.Fatalf("sizeof(monitorInfo) = %d, se esperaba 40 en amd64", got)
		}
		if got := unsafe.Sizeof(processEntry32W{}); got != 568 {
			t.Fatalf("sizeof(processEntry32W) = %d, se esperaba 568 en amd64", got)
		}
	}
}

func TestResolveInitialWindowVisibility(t *testing.T) {
	t.Parallel()
	if !resolveInitialWindowVisibility(Config{}) {
		t.Fatal("el arranque normal debe mostrarse visible en pantalla")
	}
	if !resolveInitialWindowVisibility(Config{Startup: true}) {
		t.Fatal("el arranque automático con Windows (--startup) debe mostrarse visible en pantalla")
	}
	if resolveInitialWindowVisibility(Config{Startup: true, StartHidden: true}) {
		t.Fatal("--hidden debe iniciar oculto en bandeja")
	}
	if !resolveInitialWindowVisibility(Config{StartHidden: true, ShowWindow: true}) {
		t.Fatal("--show explícito debe imponerse sobre --hidden")
	}
}

func TestCreateKillOnCloseJob(t *testing.T) {
	job, err := createKillOnCloseJob()
	if err != nil {
		t.Fatalf("createKillOnCloseJob falló: %v", err)
	}
	if job == nil || job.handle == 0 {
		t.Fatal("se esperaba un handle válido de Job Object")
	}
	job.close()
	job.close() // idempotente
}

func TestResolveDesktopDir(t *testing.T) {
	t.Parallel()
	got := resolveDesktopDir(filepath.Join(t.TempDir(), "Profile"))
	if strings.TrimSpace(got) == "" {
		t.Fatal("resolveDesktopDir devolvió cadena vacía")
	}
}

func TestBuildAutoStartCommand(t *testing.T) {
	t.Parallel()
	exePath := filepath.Join(t.TempDir(), "Programs", "MEKA", "MEKA.exe")
	want := `"` + exePath + `" --startup`
	if got := buildAutoStartCommand(exePath); got != want {
		t.Fatalf("buildAutoStartCommand inesperado: %q, want %q", got, want)
	}
	if got := buildAutoStartCommand("   "); got != "" {
		t.Fatalf("entrada vacía debía devolver '', obtuvo %q", got)
	}
	if got := formatProjectRootForDisplay(filepath.Join(t.TempDir(), "PROJECT-MEKA")); got != "PROJECT-MEKA" {
		t.Fatalf("formatProjectRootForDisplay inesperado: %q", got)
	}
	if got := formatProjectRootForDisplay(""); got != "<REPO_ROOT>" {
		t.Fatalf("formatProjectRootForDisplay vacío = %q, want <REPO_ROOT>", got)
	}
}

func TestComputeClickThroughInterval(t *testing.T) {
	t.Parallel()
	r := rectF{Left: 72, Top: 8, Right: 308, Bottom: 54}

	nearMoved := computeClickThroughInterval(point{X: 150, Y: 30}, r, 1.0, true)
	if nearMoved != 24*time.Millisecond {
		t.Fatalf("nearMoved = %s, want 24ms", nearMoved)
	}

	nearIdle := computeClickThroughInterval(point{X: 150, Y: 30}, r, 1.0, false)
	if nearIdle != 64*time.Millisecond {
		t.Fatalf("nearIdle = %s, want 64ms", nearIdle)
	}

	farMoved := computeClickThroughInterval(point{X: 900, Y: 700}, r, 1.0, true)
	if farMoved != 96*time.Millisecond {
		t.Fatalf("farMoved = %s, want 96ms", farMoved)
	}

	farIdle := computeClickThroughInterval(point{X: 900, Y: 700}, r, 1.0, false)
	if farIdle != 180*time.Millisecond {
		t.Fatalf("farIdle = %s, want 180ms", farIdle)
	}
}

func TestCoreRestartTracker(t *testing.T) {
	t.Parallel()
	var tr coreRestartTracker
	t0 := time.Now()

	for i := 0; i < 4; i++ {
		delay, tripped := tr.recordAttempt(t0.Add(time.Duration(i) * time.Second))
		if tripped || delay != 0 {
			t.Fatalf("intento %d no debía disparar circuit breaker: tripped=%v delay=%s", i+1, tripped, delay)
		}
	}

	delay5, tripped5 := tr.recordAttempt(t0.Add(5 * time.Second))
	if !tripped5 || delay5 != 4*time.Second {
		t.Fatalf("intento 5 = (%s, %v), want (4s, true)", delay5, tripped5)
	}

	delay6, tripped6 := tr.recordAttempt(t0.Add(10 * time.Second))
	if !tripped6 || delay6 != 8*time.Second {
		t.Fatalf("intento 6 = (%s, %v), want (8s, true)", delay6, tripped6)
	}

	tr.reset()
	if delayAfter, trippedAfter := tr.recordAttempt(t0.Add(15 * time.Second)); trippedAfter || delayAfter != 0 {
		t.Fatalf("tras reset no debía disparar circuit breaker: (%s, %v)", delayAfter, trippedAfter)
	}
}

func TestShutdownCoordinatorIdempotent(t *testing.T) {
	t.Parallel()
	var calls atomic.Int32
	s := newShutdownCoordinator(&shutdownCoordinator{
		cancel:     func() { calls.Add(1) },
		stopTray:   func() { calls.Add(1) },
		stopHTTP:   func() { calls.Add(1) },
		stopCore:   func() { calls.Add(1) },
		closeJob:   func() { calls.Add(1) },
		closeMutex: func() { calls.Add(1) },
		terminateUI: func() {
			calls.Add(1)
		},
		exitProcess: func(int) {},
		hardTimeout: 2 * time.Second,
	})

	s.trigger("test-1")
	s.trigger("test-2")
	s.markFinished()

	if got := calls.Load(); got != 7 {
		t.Fatalf("callbacks ejecutados = %d, want 7 (idempotente)", got)
	}
}

func TestLogRotation(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	logPath := filepath.Join(dir, "desktop.log")

	if err := os.WriteFile(logPath, []byte(strings.Repeat("x", 256)), 0644); err != nil {
		t.Fatalf("no se pudo crear log de prueba: %v", err)
	}
	rotateLogIfNeeded(logPath, 100)

	if _, err := os.Stat(logPath + ".old"); err != nil {
		t.Fatalf("se esperaba desktop.log.old tras rotación: %v", err)
	}
	logDesktopEventTo(logPath, "INFO", "test", "nueva entrada")
	content, err := os.ReadFile(logPath)
	if err != nil || !strings.Contains(string(content), "[INFO] [test] nueva entrada") {
		t.Fatalf("log tras rotación inesperado: err=%v content=%q", err, string(content))
	}
}

func TestNoTaskbarStyleAndVisibilityHelpers(t *testing.T) {
	t.Parallel()

	raw := uintptr(wsExAppWindow | wsExLayered)
	got := sanitizeNoTaskbarExStyle(raw)
	if got&wsExAppWindow != 0 {
		t.Fatalf("wsExAppWindow debía haberse limpiado: 0x%x", got)
	}
	if got&wsExLayered != 0 {
		t.Fatalf("wsExLayered debía haberse limpiado: 0x%x", got)
	}
	if got&wsExToolWindow == 0 || got&wsExTopmost == 0 || got&wsExNoActivate == 0 {
		t.Fatalf("faltan flags toolwindow/topmost/noactivate: 0x%x", got)
	}

	hiddenStyle := computeWindowStyleForVisibility(false)
	if hiddenStyle&wsVisible != 0 || hiddenStyle&wsPopup == 0 {
		t.Fatalf("estilo oculto inesperado: 0x%x", hiddenStyle)
	}

	visibleStyle := computeWindowStyleForVisibility(true)
	if visibleStyle&wsVisible == 0 || visibleStyle&wsPopup == 0 {
		t.Fatalf("estilo visible inesperado: 0x%x", visibleStyle)
	}
}

func TestComputeKeyboardFocusExStyle(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name          string
		initial       uintptr
		wantsKeyboard bool
	}{
		{
			name:          "wants_keyboard_true_clears_noactivate_and_keeps_toolwindow",
			initial:       uintptr(wsExAppWindow | wsExLayered | wsExNoActivate | wsExNoRedirectionBitmap),
			wantsKeyboard: true,
		},
		{
			name:          "wants_keyboard_false_sets_noactivate_and_keeps_toolwindow",
			initial:       uintptr(wsExAppWindow | wsExLayered | wsExToolWindow | wsExTopmost | wsExNoRedirectionBitmap),
			wantsKeyboard: false,
		},
		{
			name:          "wants_keyboard_true_from_zero",
			initial:       0,
			wantsKeyboard: true,
		},
		{
			name:          "wants_keyboard_false_from_zero",
			initial:       0,
			wantsKeyboard: false,
		},
	}

	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			got := computeKeyboardFocusExStyle(tc.initial, tc.wantsKeyboard)

			if got&wsExToolWindow == 0 {
				t.Fatalf("wsExToolWindow debe permanecer activo: 0x%x", got)
			}
			if got&wsExTopmost == 0 {
				t.Fatalf("wsExTopmost debe permanecer activo: 0x%x", got)
			}
			if got&wsExAppWindow != 0 {
				t.Fatalf("wsExAppWindow debe permanecer en 0: 0x%x", got)
			}
			if got&wsExLayered != 0 {
				t.Fatalf("wsExLayered debe permanecer en 0: 0x%x", got)
			}
			if tc.initial&wsExNoRedirectionBitmap != 0 && got&wsExNoRedirectionBitmap == 0 {
				t.Fatalf("wsExNoRedirectionBitmap debía preservarse: 0x%x", got)
			}
			if tc.wantsKeyboard {
				if got&wsExNoActivate != 0 {
					t.Fatalf("wsExNoActivate debía limpiarse cuando wantsKeyboard=true: 0x%x", got)
				}
			} else {
				if got&wsExNoActivate == 0 {
					t.Fatalf("wsExNoActivate debía activarse cuando wantsKeyboard=false: 0x%x", got)
				}
			}
		})
	}
}

func TestAllowlistedExternalTargetsAndSafeMediaFocus(t *testing.T) {
	t.Parallel()
	allowed := []string{
		"ms-settings:apps-volume",
		"spotify:",
		"https://music.youtube.com/",
		"https://www.youtube.com/results?search_query=Weight+of+the+World",
	}
	for _, target := range allowed {
		if !isAllowedExternalTarget(target) {
			t.Fatalf("destino seguro rechazado: %q", target)
		}
	}

	rejected := []string{
		"",
		"calc.exe",
		"cmd.exe /c dir",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"https://example.com/",
		"ms-settings:apps-volume\ncalc.exe",
	}
	for _, target := range rejected {
		if isAllowedExternalTarget(target) {
			t.Fatalf("destino peligroso aceptado: %q", target)
		}
	}

	if focusOrOpenMediaPlayer(0, "__nonexistent_player_meka_test__") {
		t.Fatal("focusOrOpenMediaPlayer debía devolver false para un reproductor inexistente")
	}
}
