//go:build windows

package main

import (
	"context"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2"
)

func computeClickThroughInterval(pt point, r rectF, scale float64, moved bool) time.Duration {
	if scale <= 0 {
		scale = 1.0
	}
	nearLeft := int32((r.Left - 48) * scale)
	nearRight := int32((r.Right + 48) * scale)
	nearTop := int32((r.Top - 24) * scale)
	nearBottom := int32((r.Bottom + 96) * scale)

	inNearZone := pt.X >= nearLeft && pt.X <= nearRight && pt.Y >= nearTop && pt.Y <= nearBottom
	if inNearZone {
		if moved {
			return 24 * time.Millisecond
		}
		return 64 * time.Millisecond
	}
	if moved {
		return 96 * time.Millisecond
	}
	return 180 * time.Millisecond
}

// startClickThroughMonitor alterna el estilo WS_EX_TRANSPARENT con frecuencia adaptativa
// (~60 Hz cerca de la isla, 20 Hz lejos en movimiento, 12.5 Hz con cursor quieto) y sale al cancelar ctx.
func startClickThroughMonitor(ctx context.Context, hwnd uintptr, dispatch func(func())) {
	applyClickThrough := func(ct bool) {
		if dispatch != nil {
			dispatch(func() {
				defer recoverAndLog("dispatch-click-through")
				if ctx.Err() == nil {
					setWindowClickThrough(hwnd, ct)
				}
			})
			return
		}
		setWindowClickThrough(hwnd, ct)
	}
	go func() {
		defer recoverAndLog("click-through-monitor")

		var isInteractive bool
		var lastPt point
		var hasLastPt bool
		applyClickThrough(true)

		timer := time.NewTimer(16 * time.Millisecond)
		defer timer.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-clickThroughWakeCh:
			case <-timer.C:
			}

			if !islandVisible.Load() {
				if isInteractive {
					isInteractive = false
					applyClickThrough(true)
				}
				timer.Reset(1200 * time.Millisecond)
				continue
			}

			nextInterval := 48 * time.Millisecond
			if interactiveOverlay.Load() {
				if !isInteractive {
					isInteractive = true
					applyClickThrough(false)
				}
				nextInterval = 32 * time.Millisecond
				timer.Reset(nextInterval)
				continue
			}

			val := currentIslandRect.Load()
			if val == nil {
				timer.Reset(nextInterval)
				continue
			}
			r := val.(rectF)

			var pt point
			ret, _, _ := procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
			if ret == 0 {
				timer.Reset(nextInterval)
				continue
			}

			ret, _, _ = procScreenToClient.Call(hwnd, uintptr(unsafe.Pointer(&pt)))
			if ret == 0 {
				timer.Reset(nextInterval)
				continue
			}

			moved := !hasLastPt || pt.X != lastPt.X || pt.Y != lastPt.Y
			lastPt = pt
			hasLastPt = true

			var clientW, clientH int
			if procAvailable(procGetClientRect) {
				var cr winRect
				if ret, _, _ := procGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&cr))); ret != 0 {
					clientW = int(cr.Right - cr.Left)
					clientH = int(cr.Bottom - cr.Top)
				}
			}
			scale := deriveEffectiveDpiScale(clientW, clientH, getDpiScaleForWindow(hwnd))

			// Margen de tolerancia de 8 px para evitar parpadeos en los límites de interacción
			physLeft := int32((r.Left - 8) * scale)
			physRight := int32((r.Right + 8) * scale)
			physTop := int32((r.Top - 6) * scale)
			physBottom := int32((r.Bottom + 8) * scale)

			inside := pt.X >= physLeft && pt.X <= physRight && pt.Y >= physTop && pt.Y <= physBottom

			if inside != isInteractive {
				isInteractive = inside
				applyClickThrough(!inside)
			}

			nextInterval = computeClickThroughInterval(pt, r, scale, moved)
			timer.Reset(nextInterval)
		}
	}()
}

func setWindowClickThrough(hwnd uintptr, clickThrough bool) {
	clickThroughActive.Store(clickThrough)
	exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
	newStyle := exStyle &^ wsExLayered
	if clickThrough {
		newStyle |= wsExTransparent
	} else {
		newStyle &^= wsExTransparent
	}
	if newStyle != exStyle {
		_, _, _ = procSetWindowLongPtrW.Call(hwnd, gwlExStyle, newStyle)
	}
}

var (
	snippingLookupOnce sync.Once
	snippingClassPtrs  []*uint16
	snippingTitlePtrs  []*uint16
)

func initSnippingLookupPtrs() {
	snippingLookupOnce.Do(func() {
		for _, cls := range []string{"Microsoft-Windows-SnipperToolbar", "SnippingToolWindowClass"} {
			if p, err := syscall.UTF16PtrFromString(cls); err == nil {
				snippingClassPtrs = append(snippingClassPtrs, p)
			}
		}
		for _, title := range []string{"Screen Clipping", "Herramienta Recortes", "Snipping Tool"} {
			if p, err := syscall.UTF16PtrFromString(title); err == nil {
				snippingTitlePtrs = append(snippingTitlePtrs, p)
			}
		}
	})
}

// isSnippingToolActive detecta si la herramienta de recortes de Windows (Snipping Tool / Screen Clipping)
// está activa y visible en pantalla, para esquivarla automáticamente y no estorbar en su barra de opciones.
func isSnippingToolActive() bool {
	if !procAvailable(procFindWindowW) || !procAvailable(procIsWindowVisible) {
		return false
	}
	initSnippingLookupPtrs()
	for _, cPtr := range snippingClassPtrs {
		ret, _, _ := procFindWindowW.Call(uintptr(unsafe.Pointer(cPtr)), 0)
		if ret != 0 {
			vis, _, _ := procIsWindowVisible.Call(ret)
			if vis != 0 {
				return true
			}
		}
	}
	for _, tPtr := range snippingTitlePtrs {
		ret, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(tPtr)))
		if ret != 0 {
			vis, _, _ := procIsWindowVisible.Call(ret)
			if vis != 0 {
				return true
			}
		}
	}
	return false
}

func nextSnippingPollInterval(visible, active, dodged bool, steadyIdleTicks int) time.Duration {
	if !visible {
		return 2500 * time.Millisecond
	}
	if active || dodged {
		return 650 * time.Millisecond
	}
	if steadyIdleTicks >= 12 {
		return 2000 * time.Millisecond
	}
	return 650 * time.Millisecond
}

// startSnippingToolMonitor vigila si Snipping Tool se activa para esquivar automáticamente
// la barra superior de Windows con backoff adaptativo cuando la isla está oculta o en reposo.
func startSnippingToolMonitor(ctx context.Context, w webview2.WebView, hwnd uintptr) {
	go func() {
		defer recoverAndLog("snipping-monitor")

		steadyIdleTicks := 0
		timer := time.NewTimer(650 * time.Millisecond)
		defer timer.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
			}

			vis := islandVisible.Load()
			if !vis {
				steadyIdleTicks = 0
				timer.Reset(nextSnippingPollInterval(false, false, false, 0))
				continue
			}

			active := isSnippingToolActive()
			wasActive := snippingToolActive.Swap(active)
			if wasActive && !active {
				markSnippingToolClosed()
			}
			shouldDodge := active || manualDodge.Load()
			if active || shouldDodge {
				steadyIdleTicks = 0
			} else {
				steadyIdleTicks++
			}
			if isDodgedState.Swap(shouldDodge) != shouldDodge {
				w.Dispatch(func() {
					defer recoverAndLog("dispatch-snipping-dodge")
					if ctx.Err() != nil || !islandVisible.Load() {
						return
					}
					scale := getDpiScaleForWindow(hwnd)
					x, y, targetW, targetH := computeFixedWindowPosition(getWorkAreaForWindow(hwnd), isDodgedState.Load(), scale)
					_, _, _ = procSetWindowPos.Call(
						hwnd,
						hwndTopmost,
						uintptr(x),
						uintptr(y),
						uintptr(targetW),
						uintptr(targetH),
						swpFrameChanged|swpNoActivate,
					)
					_, _, _ = procSendMessageW.Call(hwnd, 0x0005, 0, 0) // WM_SIZE
				})
			}
			timer.Reset(nextSnippingPollInterval(vis, active, shouldDodge, steadyIdleTicks))
		}
	}()
}
