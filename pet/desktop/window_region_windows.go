//go:build windows

package main

import (
	"math"
	"sync"
	"sync/atomic"
	"unsafe"

	"github.com/jchv/go-webview2"
)

var (
	islandRgnMu   sync.Mutex
	lastIslandRgn [5]int
)

// computeIslandRegionBounds calcula los límites físicos de SetWindowRgn derivando la escala
// real del área cliente de WebView2 y agregando un margen suave para sombras, pulsos y partículas.
func computeIslandRegionBounds(r rectF, clientW, clientH int, dpiScale float64) (left, top, right, bottom, ell int, ok bool) {
	scale := dpiScale
	if scale <= 0 {
		scale = 1.0
	}
	if clientW >= 100 && clientH >= 100 && FixedWindowWidth > 0 && FixedWindowHeight > 0 {
		scaleX := float64(clientW) / float64(FixedWindowWidth)
		scaleY := float64(clientH) / float64(FixedWindowHeight)
		derived := (scaleX + scaleY) * 0.5
		if derived >= 0.5 && derived <= 4.0 {
			scale = derived
		}
	}

	maxW := clientW
	if maxW <= 0 {
		maxW = int(float64(FixedWindowWidth)*scale + 0.5)
	}
	if maxW <= 0 {
		maxW = FixedWindowWidth
	}
	maxH := clientH
	if maxH <= 0 {
		maxH = int(float64(FixedWindowHeight)*scale + 0.5)
	}
	if maxH <= 0 {
		maxH = FixedWindowHeight
	}

	const (
		padX      = 12.0
		padTop    = 8.0
		padBottom = 14.0
	)
	left = int(math.Floor((r.Left - padX) * scale))
	top = int(math.Floor((r.Top - padTop) * scale))
	right = int(math.Ceil((r.Right + padX) * scale))
	bottom = int(math.Ceil((r.Bottom + padBottom) * scale))

	if left < 0 {
		left = 0
	}
	if top < 0 {
		top = 0
	}
	if right > maxW {
		right = maxW
	}
	if bottom > maxH {
		bottom = maxH
	}
	if right-left < 40 || bottom-top < 20 {
		return 0, 0, 0, 0, 0, false
	}

	cornerCSS := 23.0 + 8.0
	if r.Bottom-r.Top > 70 {
		cornerCSS = 28.0 + 8.0
	}
	ell = int(math.Round(cornerCSS * 2 * scale))
	minDim := right - left
	if h := bottom - top; h < minDim {
		minDim = h
	}
	if ell > minDim {
		ell = minDim
	}
	return left, top, right, bottom, ell, true
}

func resetIslandWindowRegionCache() {
	islandRgnMu.Lock()
	lastIslandRgn = [5]int{}
	islandRgnMu.Unlock()
}

// applyIslandWindowRegion recorta físicamente la región Win32 del HWND al área exacta
// de la Dynamic Island (con margen de halo suave) para que ningún píxel transparente bloquee clics ni teclado.
func applyIslandWindowRegion(hwnd uintptr, r rectF) {
	if hwnd == 0 || !procAvailable(procCreateRoundRectRgn) || !procAvailable(procSetWindowRgn) {
		return
	}
	var clientW, clientH int
	if procAvailable(procGetClientRect) {
		var cr winRect
		if ret, _, _ := procGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&cr))); ret != 0 {
			clientW = int(cr.Right - cr.Left)
			clientH = int(cr.Bottom - cr.Top)
		}
	}
	left, top, right, bottom, ell, ok := computeIslandRegionBounds(r, clientW, clientH, getDpiScaleForWindow(hwnd))
	if !ok {
		return
	}

	key := [5]int{left, top, right, bottom, ell}
	islandRgnMu.Lock()
	if key == lastIslandRgn {
		islandRgnMu.Unlock()
		return
	}
	lastIslandRgn = key
	islandRgnMu.Unlock()

	rgn, _, _ := procCreateRoundRectRgn.Call(
		uintptr(left),
		uintptr(top),
		uintptr(right),
		uintptr(bottom),
		uintptr(ell),
		uintptr(ell),
	)
	if rgn == 0 {
		return
	}
	ret, _, _ := procSetWindowRgn.Call(hwnd, rgn, 1)
	if ret == 0 && procAvailable(procDeleteObject) {
		_, _, _ = procDeleteObject.Call(rgn)
	}
}

// sanitizeNoTaskbarExStyle asegura WS_EX_TOOLWINDOW y excluye WS_EX_APPWINDOW y WS_EX_LAYERED.
// Nota: no incluye WS_EX_NOREDIRECTIONBITMAP porque SetWindowLongPtrW rechaza ese bit
// tras crear la ventana (ERROR_INVALID_PARAMETER = 87) e impediría aplicar WS_EX_TOOLWINDOW.
func sanitizeNoTaskbarExStyle(exStyle uintptr) uintptr {
	exStyle &^= (wsExLayered | wsExAppWindow)
	exStyle |= wsExTopmost | wsExToolWindow | wsExNoActivate
	return exStyle
}

// computeKeyboardFocusExStyle conserva la ventana oculta de la barra de tareas y alterna
// WS_EX_NOACTIVATE para permitir foco de teclado solo cuando un input de la isla lo solicita.
func computeKeyboardFocusExStyle(exStyle uintptr, wantsKeyboard bool) uintptr {
	exStyle = sanitizeNoTaskbarExStyle(exStyle)
	if wantsKeyboard {
		exStyle &^= wsExNoActivate
	} else {
		exStyle |= wsExNoActivate
	}
	return exStyle
}

func computeWindowStyleForVisibility(visible bool) uintptr {
	if visible {
		return uintptr(wsPopup | wsVisible)
	}
	return uintptr(wsPopup)
}

// applyFramelessTransparentWindow configura la ventana de Win32 para ser:
// 1. Tamaño fijo no redimensionable (sin WS_THICKFRAME ni WS_MAXIMIZEBOX).
// 2. Flotante siempre visible sobre otras aplicaciones (WS_EX_TOPMOST).
// 3. Oculta de la barra de tareas y Alt+Tab (WS_EX_TOOLWINDOW sin WS_EX_APPWINDOW).
// 4. 100% transparente sin fondo blanco ni caja sólida/tinte opaco:
//   - WS_EX_NOREDIRECTIONBITMAP (DirectComposition puro sin asignar superficie de redirección GDI).
//   - Sin WS_EX_LAYERED en el estilo base (evita fallback de DWM por conflicto con WS_EX_NOREDIRECTIONBITMAP).
//   - DwmExtendFrameIntoClientArea con márgenes -1 (composición nativa de cristal DWM en toda el área cliente).
//   - DWMWA_SYSTEMBACKDROP_TYPE = DWMSBT_NONE, DWMWA_NCRENDERING_POLICY = DISABLED, brocha nula/negra.
//
// 5. Con WS_EX_NOACTIVATE para no robar foco del editor al interactuar con la mascota.
func applyFramelessTransparentWindow(hwnd uintptr, visible bool) {
	if !visible {
		_, _, _ = procShowWindow.Call(hwnd, swHide)
	}

	// Quitar borde, barra de título y decoraciones redimensionables
	_, _, _ = procSetWindowLongPtrW.Call(hwnd, gwlStyle, computeWindowStyleForVisibility(visible))

	// Estilos extendidos: flotante, toolwindow (sin barra de tareas ni Alt+Tab), DirectComposition sin redirección GDI,
	// sin robar foco inicial y excluyendo explícitamente WS_EX_APPWINDOW y WS_EX_LAYERED.
	exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
	exStyle = sanitizeNoTaskbarExStyle(exStyle)
	_, _, _ = procSetWindowLongPtrW.Call(hwnd, gwlExStyle, exStyle)

	// Brocha de fondo negra/nula para que GDI/DWM interprete el área no pintada como 100% transparente
	blackBrush, _, _ := procCreateSolidBrush.Call(0)
	_, _, _ = procSetClassLongPtrW.Call(hwnd, gclpHbrBackground, blackBrush)

	// En Windows 11 (build >= 22000), desactivar explícitamente cualquier fondo/mica del sistema
	var backdropType uint32 = dwmsbtNone
	_, _, _ = procDwmSetWindowAttribute.Call(hwnd, dwmwaSystemBackdropType, uintptr(unsafe.Pointer(&backdropType)), 4)

	// Desactivar política de renderizado non-client de DWM (apaga bordes y sombras rectangulares del sistema)
	var ncPolicy uint32 = dwmncrpDisabled
	_, _, _ = procDwmSetWindowAttribute.Call(hwnd, dwmwaNcRenderingPolicy, uintptr(unsafe.Pointer(&ncPolicy)), 4)

	// Desactivar el borde de ventana perimetral que DWM 11 dibuja por defecto
	var borderColor uint32 = dwmwaColorNone
	_, _, _ = procDwmSetWindowAttribute.Call(hwnd, dwmwaBorderColor, uintptr(unsafe.Pointer(&borderColor)), 4)

	// Desactivar redondeo forzado del sistema DWM (las esquinas squircle las renderiza el CSS)
	var cornerPref uint32 = dwmwcpDoNotRound
	_, _, _ = procDwmSetWindowAttribute.Call(hwnd, dwmwaCornerPreference, uintptr(unsafe.Pointer(&cornerPref)), 4)

	// Extender composición DWM transparente a toda el área cliente
	margins := dwmMargins{-1, -1, -1, -1}
	_, _, _ = procDwmExtendFrameIntoClient.Call(hwnd, uintptr(unsafe.Pointer(&margins)))

	// Posicionar centrado en la parte superior del monitor con tamaño fijo (400x600 escalado por DPI)
	scale := getDpiScaleForWindow(hwnd)
	x, y, w, h := computeFixedWindowPosition(getDesktopWorkArea(), false, scale)
	flags := uintptr(swpFrameChanged | swpNoActivate | swpHideWindow)
	if visible {
		flags = uintptr(swpFrameChanged | swpNoActivate | swpShowWindow)
	}

	_, _, _ = procSetWindowPos.Call(
		hwnd,
		hwndTopmost,
		uintptr(x),
		uintptr(y),
		uintptr(w),
		uintptr(h),
		flags,
	)
}

var (
	isExpandedState atomic.Bool
	isDodgedState   atomic.Bool
	manualDodge     atomic.Bool
)

// computeWindowPositionForWorkArea calcula las coordenadas X, Y, W, H según si el notch está expandido
// y si debe esquivar la barra de recortes de Windows Snipping Tool.
func computeWindowPositionForWorkArea(wa winRect, expanded bool, dodged bool) (x, y, w, h int) {
	screenWidth := int(wa.Right - wa.Left)
	w = NotchWidth
	h = NotchHeight
	if expanded {
		w = ExpandedWidth
		h = ExpandedHeight
	}

	y = int(wa.Top)
	centerX := int(wa.Left) + (screenWidth-w)/2

	if dodged {
		// Esquivar hacia la derecha para despejar la barra de Snipping Tool
		// (barra de Windows centrada en screenWidth/2 de ancho ~270px).
		dodgeX := int(wa.Left) + (screenWidth / 2) + 180
		maxX := int(wa.Right) - w - 16
		if dodgeX > maxX {
			dodgeX = maxX
		}
		x = dodgeX
	} else {
		x = centerX
	}
	return x, y, w, h
}

func computeWindowPosition(expanded bool, dodged bool) (x, y, w, h int) {
	wa := getDesktopWorkArea()
	return computeWindowPositionForWorkArea(wa, expanded, dodged)
}

func ensureNoTaskbarWindowStyle(hwnd uintptr) {
	if hwnd == 0 {
		return
	}
	exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
	cleanEx := sanitizeNoTaskbarExStyle(exStyle)
	if clickThroughActive.Load() {
		cleanEx |= wsExTransparent
	}
	if cleanEx != exStyle {
		_, _, _ = procSetWindowLongPtrW.Call(hwnd, gwlExStyle, cleanEx)
	}
}

func recenterIslandWindow(hwnd uintptr, showWin bool) {
	manualDodge.Store(false)
	dodged := isSnippingToolActive()
	isDodgedState.Store(dodged)
	ensureNoTaskbarWindowStyle(hwnd)
	scale := getDpiScaleForWindow(hwnd)
	x, y, targetW, targetH := computeFixedWindowPosition(getDesktopWorkArea(), dodged, scale)
	flags := uintptr(swpFrameChanged | swpNoActivate)
	if showWin {
		flags |= swpShowWindow
		_, _, _ = procShowWindow.Call(hwnd, swShowNA)
	}
	_, _, _ = procSetWindowPos.Call(
		hwnd,
		hwndTopmost,
		uintptr(x),
		uintptr(y),
		uintptr(targetW),
		uintptr(targetH),
		flags,
	)
	_, _, _ = procSendMessageW.Call(hwnd, 0x0005, 0, 0)
}

func setIslandWindowVisible(w webview2.WebView, hwnd uintptr, visible bool, recenter bool) {
	if hwnd == 0 {
		return
	}
	if !visible {
		islandVisible.Store(false)
		interactiveOverlay.Store(false)
		_, _, _ = procShowWindow.Call(hwnd, swHide)
		if w != nil {
			w.Eval("window.MEKA?.setHostVisible?.(false)")
		}
		ensureTrayIconPresent()
		return
	}

	ensureNoTaskbarWindowStyle(hwnd)
	islandVisible.Store(true)
	setWebViewControllerVisible(w, true)
	resetIslandWindowRegionCache()
	if val := currentIslandRect.Load(); val != nil {
		if r, ok := val.(rectF); ok {
			applyIslandWindowRegion(hwnd, r)
		}
	}
	select {
	case clickThroughWakeCh <- struct{}{}:
	default:
	}
	if w != nil {
		w.Eval("window.MEKA?.setHostVisible?.(true)")
	}
	ensureTrayIconPresent()
	if recenter {
		recenterIslandWindow(hwnd, true)
		return
	}
	_, _, _ = procShowWindow.Call(hwnd, swShowNA)
	_, _, _ = procSetWindowPos.Call(
		hwnd,
		hwndTopmost,
		0, 0, 0, 0,
		swpNoMove|swpNoSize|swpNoActivate|swpShowWindow,
	)
}
