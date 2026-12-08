//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/pkg/edge"
)

var (
	user32                            = syscall.NewLazyDLL("user32.dll")
	dwmapi                            = syscall.NewLazyDLL("dwmapi.dll")
	gdi32                             = syscall.NewLazyDLL("gdi32.dll")
	kernel32                          = syscall.NewLazyDLL("kernel32.dll")
	shlwapi                           = syscall.NewLazyDLL("shlwapi.dll")
	procAssocQueryStringW             = shlwapi.NewProc("AssocQueryStringW")
	procGetCurrentThreadId            = kernel32.NewProc("GetCurrentThreadId")
	procAttachConsole                 = kernel32.NewProc("AttachConsole")
	procGetStdHandle                  = kernel32.NewProc("GetStdHandle")
	procGetFileType                   = kernel32.NewProc("GetFileType")
	procCreateMutexW                  = kernel32.NewProc("CreateMutexW")
	procCloseHandle                   = kernel32.NewProc("CloseHandle")
	procGetModuleHandleW              = kernel32.NewProc("GetModuleHandleW")
	procSetWindowsHookExW             = user32.NewProc("SetWindowsHookExW")
	procUnhookWindowsHookEx           = user32.NewProc("UnhookWindowsHookEx")
	procCallNextHookEx                = user32.NewProc("CallNextHookEx")
	procSetWindowLongPtrW             = user32.NewProc("SetWindowLongPtrW")
	procGetWindowLongPtrW             = user32.NewProc("GetWindowLongPtrW")
	procSetClassLongPtrW              = user32.NewProc("SetClassLongPtrW")
	procSetWindowPos                  = user32.NewProc("SetWindowPos")
	procGetWindowRect                 = user32.NewProc("GetWindowRect")
	procReleaseCapture                = user32.NewProc("ReleaseCapture")
	procSendMessageW                  = user32.NewProc("SendMessageW")
	procSystemParametersInfoW         = user32.NewProc("SystemParametersInfoW")
	procFindWindowW                   = user32.NewProc("FindWindowW")
	procShowWindow                    = user32.NewProc("ShowWindow")
	procIsWindowVisible               = user32.NewProc("IsWindowVisible")
	procGetCursorPos                  = user32.NewProc("GetCursorPos")
	procScreenToClient                = user32.NewProc("ScreenToClient")
	procGetDpiForWindow               = user32.NewProc("GetDpiForWindow")
	procGetDpiForSystem               = user32.NewProc("GetDpiForSystem")
	procSetProcessDpiAwarenessContext = user32.NewProc("SetProcessDpiAwarenessContext")
	procSetForegroundWindow           = user32.NewProc("SetForegroundWindow")
	procLoadIconW                     = user32.NewProc("LoadIconW")
	procLoadImageW                    = user32.NewProc("LoadImageW")
	procFindWindowExW                 = user32.NewProc("FindWindowExW")
	procShowWindowAsync               = user32.NewProc("ShowWindowAsync")
	procGetWindowTextLengthW          = user32.NewProc("GetWindowTextLengthW")
	procIsHungAppWindow               = user32.NewProc("IsHungAppWindow")
	procSendMessageTimeoutW           = user32.NewProc("SendMessageTimeoutW")
	procMessageBoxW                   = user32.NewProc("MessageBoxW")
	procDwmExtendFrameIntoClient      = dwmapi.NewProc("DwmExtendFrameIntoClientArea")
	procDwmSetWindowAttribute         = dwmapi.NewProc("DwmSetWindowAttribute")
	procDwmGetWindowAttribute         = dwmapi.NewProc("DwmGetWindowAttribute")
	procCreateSolidBrush              = gdi32.NewProc("CreateSolidBrush")
	procCreateRoundRectRgn            = gdi32.NewProc("CreateRoundRectRgn")
	procDeleteObject                  = gdi32.NewProc("DeleteObject")
	procSetWindowRgn                  = user32.NewProc("SetWindowRgn")
)

const (
	gwlStyle                = ^uintptr(15) // -16
	gwlExStyle              = ^uintptr(19) // -20
	gclpHbrBackground       = ^uintptr(9)  // -10
	wsPopup                 = 0x80000000
	wsVisible               = 0x10000000
	wsExTopmost             = 0x00000008
	wsExToolWindow          = 0x00000080
	wsExLayered             = 0x00080000
	wsExAppWindow           = 0x00040000
	wsExNoRedirectionBitmap = 0x00200000
	wsExTransparent         = 0x00000020
	wsExNoActivate          = 0x08000000
	hwndTopmost             = ^uintptr(0) // -1 (HWND_TOPMOST)
	swpNoSize               = 0x0001
	swpNoMove               = 0x0002
	swpNoZOrder             = 0x0004
	swpNoActivate           = 0x0010
	swpFrameChanged         = 0x0020
	swpShowWindow           = 0x0040
	swpHideWindow           = 0x0080
	wmNCLButtonDown         = 0x00A1
	wmSetIcon               = 0x0080
	iconSmall               = 0
	iconBig                 = 1
	imageIcon               = 1
	lrLoadFromFile          = 0x0010
	lrDefaultSize           = 0x0040
	htCaption               = 2
	spiGetWorkArea          = 0x0030
	dwmwaSystemBackdropType = 38
	dwmwaBorderColor        = 34
	dwmwaCornerPreference   = 33
	dwmwaNcRenderingPolicy  = 2
	dwmwaColorNone          = 0xFFFFFFFE
	dwmwcpDoNotRound        = 1
	dwmncrpDisabled         = 1
	dwmsbtNone              = 1
	swHide                  = 0
	swShow                  = 5
	swShowNA                = 8
	whCBT                   = 5
	hcbtCreateWnd           = 3
	stdOutputHandle         = ^uintptr(10) // -11
	mbOk                    = 0x00000000
	mbYesNo                 = 0x00000004
	mbIconError             = 0x00000010
	mbIconInfo              = 0x00000040
	idYes                   = 6
	errorAlreadyExists      = syscall.Errno(183)
)

type point struct {
	X int32
	Y int32
}

type rectF struct {
	Left   float64
	Top    float64
	Right  float64
	Bottom float64
}

var (
	currentIslandRect      atomic.Value   // almacena rectF en píxeles CSS
	interactiveOverlay     atomic.Bool    // true si el Drawer o menú contextual están abiertos
	islandVisible          atomic.Bool    // true solo cuando la ventana flotante es visible en pantalla
	manualHidden           atomic.Bool    // true cuando el usuario ocultó explícitamente la isla desde bandeja/--hidden
	fullscreenAutoHidden   atomic.Bool    // true cuando se ocultó automáticamente por pantalla completa
	fullscreenOverrideHwnd atomic.Uintptr // HWND fullscreen actual donde el usuario pidió mostrar la isla manualmente
	currentForegroundHwnd  atomic.Uintptr // último HWND ajeno en primer plano observado
	clickThroughWakeCh     = make(chan struct{}, 1)
)

type cbtCreateWnd struct {
	lpcs            *createStruct
	hwndInsertAfter uintptr
}

type createStruct struct {
	lpCreateParams uintptr
	hInstance      uintptr
	hMenu          uintptr
	hwndParent     uintptr
	cy             int32
	cx             int32
	y              int32
	x              int32
	style          uint32
	lpszName       uintptr
	lpszClass      uintptr
	dwExStyle      uint32
}

type winRect struct {
	Left   int32
	Top    int32
	Right  int32
	Bottom int32
}

type dwmMargins struct {
	CxLeftWidth    int32
	CxRightWidth   int32
	CyTopHeight    int32
	CyBottomHeight int32
}

func getDesktopWorkArea() winRect {
	var rc winRect
	ret, _, _ := procSystemParametersInfoW.Call(
		spiGetWorkArea,
		0,
		uintptr(unsafe.Pointer(&rc)),
		0,
	)
	if ret == 0 || rc.Right <= rc.Left {
		return winRect{Left: 0, Top: 0, Right: 1920, Bottom: 1040}
	}
	return rc
}

func initDpiAwareness() {
	if procSetProcessDpiAwarenessContext.Find() == nil {
		// DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4 (^uintptr(3))
		_, _, _ = procSetProcessDpiAwarenessContext.Call(^uintptr(3))
	}
}

// getDpiScaleForWindow obtiene el factor de escalado DPI (1.0 = 96 DPI / 100%)
// para la ventana específica, o para el sistema principal si la ventana aún no existe.
func getDpiScaleForWindow(hwnd uintptr) float64 {
	if hwnd != 0 && procGetDpiForWindow.Find() == nil {
		dpi, _, _ := procGetDpiForWindow.Call(hwnd)
		if dpi > 0 {
			return float64(dpi) / 96.0
		}
	}
	if procGetDpiForSystem.Find() == nil {
		dpi, _, _ := procGetDpiForSystem.Call()
		if dpi > 0 {
			return float64(dpi) / 96.0
		}
	}
	return 1.0
}

// computeFixedWindowPosition calcula las coordenadas de la ventana física fija (400x600 CSS escalados por DPI),
// centrada horizontalmente arriba en el área de trabajo del escritorio (acotada al monitor), o desplazada si esquiva Snipping Tool.
func computeFixedWindowPosition(wa winRect, dodged bool, scale float64) (x, y, w, h int) {
	if scale <= 0 {
		scale = 1.0
	}
	screenWidth := int(wa.Right - wa.Left)
	w = int(float64(FixedWindowWidth) * scale)
	h = int(float64(FixedWindowHeight) * scale)
	if maxH := int(wa.Bottom-wa.Top) - int(24.0*scale); maxH > 0 && h > maxH {
		h = maxH
	}
	y = int(wa.Top)
	centerX := int(wa.Left) + (screenWidth-w)/2

	if dodged {
		dodgeX := int(wa.Left) + (screenWidth / 2) + int(180.0*scale)
		maxX := int(wa.Right) - w - int(16.0*scale)
		if dodgeX > maxX {
			dodgeX = maxX
		}
		x = dodgeX
	} else {
		x = centerX
	}
	return x, y, w, h
}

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
			return 16 * time.Millisecond
		}
		return 32 * time.Millisecond
	}
	if moved {
		return 48 * time.Millisecond
	}
	return 80 * time.Millisecond
}

// startClickThroughMonitor alterna el estilo WS_EX_TRANSPARENT con frecuencia adaptativa
// (~60 Hz cerca de la isla, 20 Hz lejos en movimiento, 12.5 Hz con cursor quieto) y sale al cancelar ctx.
func startClickThroughMonitor(ctx context.Context, hwnd uintptr) {
	go func() {
		defer recoverAndLog("click-through-monitor")

		var isInteractive bool
		var lastPt point
		var hasLastPt bool
		setWindowClickThrough(hwnd, true)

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
					setWindowClickThrough(hwnd, true)
				}
				timer.Reset(1200 * time.Millisecond)
				continue
			}

			nextInterval := 48 * time.Millisecond
			if interactiveOverlay.Load() {
				if !isInteractive {
					isInteractive = true
					setWindowClickThrough(hwnd, false)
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

			scale := getDpiScaleForWindow(hwnd)

			// Margen de tolerancia de 8 px para evitar parpadeos en los límites de interacción
			physLeft := int32((r.Left - 8) * scale)
			physRight := int32((r.Right + 8) * scale)
			physTop := int32((r.Top - 6) * scale)
			physBottom := int32((r.Bottom + 8) * scale)

			inside := pt.X >= physLeft && pt.X <= physRight && pt.Y >= physTop && pt.Y <= physBottom

			if inside != isInteractive {
				isInteractive = inside
				setWindowClickThrough(hwnd, !inside)
			}

			nextInterval = computeClickThroughInterval(pt, r, scale, moved)
			timer.Reset(nextInterval)
		}
	}()
}

func setWindowClickThrough(hwnd uintptr, clickThrough bool) {
	exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
	newStyle := exStyle
	if clickThrough {
		newStyle |= (wsExTransparent | wsExLayered)
	} else {
		newStyle &^= (wsExTransparent | wsExLayered)
	}
	if newStyle != exStyle {
		_, _, _ = procSetWindowLongPtrW.Call(hwnd, gwlExStyle, newStyle)
		_, _, _ = procSetWindowPos.Call(hwnd, hwndTopmost, 0, 0, 0, 0, swpNoMove|swpNoSize|swpNoZOrder|swpNoActivate|swpFrameChanged)
	}
}

var (
	islandRgnMu   sync.Mutex
	lastIslandRgn [5]int
)

// applyIslandWindowRegion recorta físicamente la región Win32 del HWND al área exacta
// de la Dynamic Island para que ningún píxel transparente bloquee clics ni teclado.
func applyIslandWindowRegion(hwnd uintptr, r rectF) {
	if hwnd == 0 || !procAvailable(procCreateRoundRectRgn) || !procAvailable(procSetWindowRgn) {
		return
	}
	scale := getDpiScaleForWindow(hwnd)
	maxW := int(float64(FixedWindowWidth)*scale + 0.5)
	maxH := int(float64(FixedWindowHeight)*scale + 0.5)
	if maxW <= 0 {
		maxW = FixedWindowWidth
	}
	if maxH <= 0 {
		maxH = FixedWindowHeight
	}

	left := int(math.Floor((r.Left - 2) * scale))
	top := int(math.Floor((r.Top - 2) * scale))
	right := int(math.Ceil((r.Right + 2) * scale))
	bottom := int(math.Ceil((r.Bottom + 2) * scale))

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
		return
	}

	cornerCSS := 23.0
	if r.Bottom-r.Top > 70 {
		cornerCSS = 28.0
	}
	ell := int(math.Round(cornerCSS * 2 * scale))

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

// isSnippingToolActive detecta si la herramienta de recortes de Windows (Snipping Tool / Screen Clipping)
// está activa y visible en pantalla, para esquivarla automáticamente y no estorbar en su barra de opciones.
// Se basa en comprobaciones O(1) de clases y títulos de ventana de User32, evitando la sobrecarga
// de CreateToolhelp32Snapshot en el ticker periódico.
func isSnippingToolActive() bool {
	if !procAvailable(procFindWindowW) || !procAvailable(procIsWindowVisible) {
		return false
	}
	classes := []string{
		"Microsoft-Windows-SnipperToolbar",
		"SnippingToolWindowClass",
	}
	for _, cls := range classes {
		cPtr, err := syscall.UTF16PtrFromString(cls)
		if err != nil {
			continue
		}
		ret, _, _ := procFindWindowW.Call(uintptr(unsafe.Pointer(cPtr)), 0)
		if ret != 0 {
			vis, _, _ := procIsWindowVisible.Call(ret)
			if vis != 0 {
				return true
			}
		}
	}

	titles := []string{
		"Screen Clipping",
		"Herramienta Recortes",
		"Snipping Tool",
	}
	for _, title := range titles {
		tPtr, err := syscall.UTF16PtrFromString(title)
		if err != nil {
			continue
		}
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

// startSnippingToolMonitor vigila si Snipping Tool se activa para esquivar automáticamente
// la barra superior de Windows sin tapar las opciones ni impedir recortes limpios.
func startSnippingToolMonitor(ctx context.Context, w webview2.WebView, hwnd uintptr) {
	go func() {
		defer recoverAndLog("snipping-monitor")

		ticker := time.NewTicker(650 * time.Millisecond)
		defer ticker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}

			if !islandVisible.Load() {
				continue
			}

			active := isSnippingToolActive()
			wasActive := snippingToolActive.Swap(active)
			if wasActive && !active {
				markSnippingToolClosed()
			}
			shouldDodge := active || manualDodge.Load()
			if isDodgedState.Swap(shouldDodge) != shouldDodge {
				w.Dispatch(func() {
					defer recoverAndLog("dispatch-snipping-dodge")
					if ctx.Err() != nil || !islandVisible.Load() {
						return
					}
					scale := getDpiScaleForWindow(hwnd)
					x, y, targetW, targetH := computeFixedWindowPosition(getDesktopWorkArea(), isDodgedState.Load(), scale)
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
		}
	}()
}

func getWebViewChromium(w webview2.WebView) (*edge.Chromium, error) {
	val := reflect.ValueOf(w)
	if val.Kind() != reflect.Ptr || val.IsNil() {
		return nil, errors.New("puntero webview inválido")
	}
	elem := val.Elem()
	browserField := elem.FieldByName("browser")
	if !browserField.IsValid() {
		return nil, errors.New("campo browser no encontrado")
	}

	fieldAddr := browserField.UnsafeAddr()
	dataPtr := *(*unsafe.Pointer)(unsafe.Pointer(fieldAddr + unsafe.Sizeof(uintptr(0))))
	if dataPtr == nil {
		return nil, errors.New("puntero chromium nulo")
	}

	return (*edge.Chromium)(dataPtr), nil
}

func setWebViewControllerVisible(w webview2.WebView, visible bool) {
	if w == nil {
		return
	}
	chromium, err := getWebViewChromium(w)
	if err != nil || chromium == nil || chromium.GetController() == nil {
		return
	}
	if visible {
		_ = chromium.Show()
	} else {
		_ = chromium.Hide()
	}
}

// configureTransparentWebView accede al controlador COM nativo de WebView2 para:
//  1. Asignar el color de fondo por defecto a 100% transparente (Alpha=0, R=0, G=0, B=0),
//     eliminando cualquier fondo blanco o sólido que WebView2 renderiza por defecto.
//  2. Desactivar controles de zoom para que el usuario no pueda alterar la escala visual ni el pixel art.
func configureTransparentWebView(w webview2.WebView) error {
	chromium, err := getWebViewChromium(w)
	if err != nil {
		return err
	}
	ctrl := chromium.GetController()
	if ctrl == nil {
		return errors.New("controlador webview2 nulo")
	}

	ctrl2 := ctrl.GetICoreWebView2Controller2()
	if ctrl2 == nil {
		return errors.New("ICoreWebView2Controller2 no disponible")
	}

	if err := ctrl2.PutDefaultBackgroundColor(edge.COREWEBVIEW2_COLOR{A: 0, R: 0, G: 0, B: 0}); err != nil {
		return fmt.Errorf("error al asignar fondo transparente: %w", err)
	}

	// Desactivar controles de zoom
	if settings, err := chromium.GetSettings(); err == nil && settings != nil {
		_ = settings.PutIsZoomControlEnabled(false)
	}

	return nil
}

var (
	initialTargetX       int
	initialTargetY       int
	initialTargetW       int
	initialTargetH       int
	initialStartVisible  bool
)

// installPreCreationHook intercepta la creación nativa de la ventana en WebView2 mediante un hook CBT.
// Garantiza que CreateWindowExW reciba el estilo WS_POPUP, las coordenadas exactas (o fuera de pantalla
// cuando arranca oculta en bandeja) y WS_EX_TOOLWINDOW aplicado directamente sobre HWND antes del ShowWindow inicial,
// evitando destellos y asegurando que nunca aparezca en la barra de tareas de Windows.
func installPreCreationHook(x, y, w, h int, startVisible bool) uintptr {
	initialTargetX = x
	initialTargetY = y
	initialTargetW = w
	initialTargetH = h
	initialStartVisible = startVisible

	threadID, _, _ := procGetCurrentThreadId.Call()
	cb := syscall.NewCallback(func(nCode int32, wParam uintptr, lParam uintptr) uintptr {
		defer recoverAndLog("cbt-hook")
		if nCode == hcbtCreateWnd {
			cbt := (*cbtCreateWnd)(unsafe.Pointer(lParam))
			if cbt != nil && cbt.lpcs != nil && cbt.lpcs.hwndParent == 0 {
				if initialStartVisible {
					cbt.lpcs.x = int32(initialTargetX)
					cbt.lpcs.y = int32(initialTargetY)
					cbt.lpcs.style = uint32(wsPopup | wsVisible)
				} else {
					// Posicionar fuera de pantalla hasta que applyFramelessTransparentWindow ejecute SW_HIDE
					cbt.lpcs.x = -32000
					cbt.lpcs.y = -32000
					cbt.lpcs.style = uint32(wsPopup)
				}
				cbt.lpcs.cx = int32(initialTargetW)
				cbt.lpcs.cy = int32(initialTargetH)
				cleanEx := sanitizeNoTaskbarExStyle(uintptr(cbt.lpcs.dwExStyle))
				cbt.lpcs.dwExStyle = uint32(cleanEx)
				if wParam != 0 {
					_, _, _ = procSetWindowLongPtrW.Call(wParam, gwlExStyle, cleanEx)
				}
			}
		}
		ret, _, _ := procCallNextHookEx.Call(0, uintptr(nCode), wParam, lParam)
		return ret
	})

	hook, _, _ := procSetWindowsHookExW.Call(
		uintptr(whCBT),
		cb,
		0,
		threadID,
	)
	return hook
}

func isLocalCoreURL(coreWSURL string) (string, bool) {
	raw := strings.TrimSpace(coreWSURL)
	if raw == "" {
		return "127.0.0.1:8765", true
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return "", false
	}
	hostname := strings.ToLower(u.Hostname())
	if hostname != "127.0.0.1" && hostname != "localhost" {
		return "", false
	}
	if u.Port() == "" {
		return net.JoinHostPort(hostname, "8765"), true
	}
	return u.Host, true
}

func isCoreListening(hostPort string) bool {
	if hostPort == "" {
		return false
	}
	conn, err := net.DialTimeout("tcp", hostPort, 350*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

// attachConsoleIfNeeded adjunta la consola del proceso padre cuando la app compilada con
// `-H=windowsgui` se invoca desde terminal con banderas CLI (--self-test, --install, etc.).
func attachConsoleIfNeeded(cfg Config) {
	if !cfg.SelfTest && !cfg.Install && !cfg.Uninstall && !cfg.EnableStartup && !cfg.DisableStartup && cfg.ServeOnly == "" {
		return
	}
	hOut, _, _ := procGetStdHandle.Call(stdOutputHandle)
	if hOut != 0 && hOut != ^uintptr(0) {
		if ft, _, _ := procGetFileType.Call(hOut); ft != 0 {
			return // stdout ya está redirigido (pipe o archivo)
		}
	}
	ret, _, _ := procAttachConsole.Call(^uintptr(0)) // ATTACH_PARENT_PROCESS
	if ret == 0 {
		return
	}
	if f, err := os.OpenFile("CONOUT$", os.O_WRONLY, 0); err == nil {
		os.Stdout = f
		os.Stderr = f
	}
}

func isWindowHung(hwnd uintptr) bool {
	if hwnd == 0 || !procAvailable(procIsHungAppWindow) {
		return false
	}
	res, _, _ := procIsHungAppWindow.Call(hwnd)
	return res != 0
}

func findLiveMekaWindows() (trayHwnd, islandHwnd uintptr, hung bool) {
	if !procAvailable(procFindWindowW) {
		return 0, 0, false
	}
	if trayTitle, err := syscall.UTF16PtrFromString("MEKA Tray Host"); err == nil {
		trayHwnd, _, _ = procFindWindowW.Call(0, uintptr(unsafe.Pointer(trayTitle)))
	}
	if islandTitle, err := syscall.UTF16PtrFromString("MEKA Dynamic Island"); err == nil {
		islandHwnd, _, _ = procFindWindowW.Call(0, uintptr(unsafe.Pointer(islandTitle)))
	}
	hung = isWindowHung(trayHwnd) || isWindowHung(islandHwnd)
	return trayHwnd, islandHwnd, hung
}

func postShowExistingIslandMessage(trayHwnd, islandHwnd uintptr) {
	if trayHwnd != 0 && procAvailable(procRegisterWindowMsgW) {
		if msgPtr, err := syscall.UTF16PtrFromString("MEKA_SHOW_ISLAND"); err == nil {
			if msgID, _, _ := procRegisterWindowMsgW.Call(uintptr(unsafe.Pointer(msgPtr))); msgID != 0 {
				delivered := false
				if procAvailable(procSendMessageTimeoutW) {
					var res uintptr
					ret, _, _ := procSendMessageTimeoutW.Call(
						trayHwnd,
						msgID,
						0,
						0,
						0x0002, // SMTO_ABORTIFHUNG
						800,
						uintptr(unsafe.Pointer(&res)),
					)
					delivered = ret != 0
				}
				if !delivered && procAvailable(procPostMessageW) {
					_, _, _ = procPostMessageW.Call(trayHwnd, msgID, 0, 0)
				}
			}
		}
	}
	time.Sleep(300 * time.Millisecond)
	if islandHwnd != 0 && procAvailable(procIsWindowVisible) {
		vis, _, _ := procIsWindowVisible.Call(islandHwnd)
		if vis == 0 && procAvailable(procShowWindowAsync) {
			_, _, _ = procShowWindowAsync.Call(islandHwnd, swShowNA)
		}
	}
}

func hasLiveNonExitedMekaProcess(selfPID uint32) bool {
	for _, entry := range snapshotProcesses() {
		if entry.th32ProcessID == 0 || entry.th32ProcessID == selfPID {
			continue
		}
		exeName := strings.ToLower(syscall.UTF16ToString(entry.szExeFile[:]))
		if (exeName == "meka.exe" || exeName == "meka-desktop.exe") && isLiveProcessPID(entry.th32ProcessID) {
			return true
		}
	}
	return false
}

// acquireSingleInstanceMutex evita abrir múltiples instancias de MEKA Dynamic Island a la vez
// y autorrecupera arranques cuando una instancia anterior quedó colgada o sin ventanas vivas.
func acquireSingleInstanceMutex(showExisting bool) (uintptr, bool) {
	namePtr, err := syscall.UTF16PtrFromString("Local\\MekaDesktopCompanionMutex")
	if err != nil {
		return 0, true
	}
	handle, _, lastErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(namePtr)))
	if handle == 0 {
		return 0, true
	}
	if lastErr != errorAlreadyExists {
		return handle, true
	}

	trayHwnd, islandHwnd, hung := findLiveMekaWindows()
	if trayHwnd == 0 && islandHwnd == 0 {
		// Evitar carrera cuando otra instancia acaba de empezar y aún crea su ventana
		time.Sleep(900 * time.Millisecond)
		trayHwnd, islandHwnd, hung = findLiveMekaWindows()
	}

	if (trayHwnd != 0 || islandHwnd != 0) && !hung {
		_, _, _ = procCloseHandle.Call(handle)
		if showExisting {
			postShowExistingIslandMessage(trayHwnd, islandHwnd)
		}
		return 0, false
	}

	logDesktopEvent("WARN", "startup", fmt.Sprintf("Instancia previa sin ventanas o colgada detectada (tray=0x%x, island=0x%x, hung=%v); recuperando arranque", trayHwnd, islandHwnd, hung))
	_, _, _ = procCloseHandle.Call(handle)

	selfPID := uint32(os.Getpid())
	cleanupStaleMekaProcesses(selfPID)
	time.Sleep(400 * time.Millisecond)

	retryHandle, _, retryErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(namePtr)))
	if retryHandle != 0 && retryErr != errorAlreadyExists {
		return retryHandle, true
	}

	// Verificar si realmente queda una instancia viva sana o solo un handle zombi en el kernel
	tray2, island2, hung2 := findLiveMekaWindows()
	if (tray2 != 0 || island2 != 0) && !hung2 {
		if retryHandle != 0 {
			_, _, _ = procCloseHandle.Call(retryHandle)
		}
		if showExisting {
			postShowExistingIslandMessage(tray2, island2)
		}
		return 0, false
	}
	if hasLiveNonExitedMekaProcess(selfPID) {
		cleanupStaleMekaProcesses(selfPID)
		time.Sleep(350 * time.Millisecond)
	}
	return retryHandle, true
}

// resolveAppIconPath busca `icon.ico` junto al binario o dentro de `pet/desktop/icons/`.
func resolveAppIconPath(webDir string) string {
	var candidates []string
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(exeDir, "icon.ico"),
			filepath.Join(exeDir, "icons", "icon.ico"),
		)
	}
	if root := resolveProjectRoot(webDir); root != "" {
		candidates = append(candidates, filepath.Join(root, "pet", "desktop", "icons", "icon.ico"))
	}
	if webDir != "" {
		candidates = append(candidates, filepath.Join(webDir, "..", "desktop", "icons", "icon.ico"))
	}
	for _, p := range candidates {
		if abs, err := filepath.Abs(p); err == nil && fileExists(abs) {
			return abs
		}
	}
	return ""
}

// applyWindowIcon asigna el icono oficial de MEKA a la ventana nativa (pequeño y grande)
// y devuelve una función de limpieza para liberar el HICON cargado desde archivo al cerrar.
func applyWindowIcon(hwnd uintptr, webDir string) func() {
	if hwnd == 0 {
		return func() {}
	}
	var hIcon uintptr
	var ownedFileIcon uintptr
	if hMod, _, _ := procGetModuleHandleW.Call(0); hMod != 0 {
		hIcon, _, _ = procLoadIconW.Call(hMod, uintptr(1))
	}
	if iconPath := resolveAppIconPath(webDir); iconPath != "" {
		if ptr, err := syscall.UTF16PtrFromString(iconPath); err == nil {
			if loaded, _, _ := procLoadImageW.Call(
				0,
				uintptr(unsafe.Pointer(ptr)),
				imageIcon,
				0,
				0,
				lrLoadFromFile|lrDefaultSize,
			); loaded != 0 {
				hIcon = loaded
				ownedFileIcon = loaded
			}
		}
	}
	if hIcon != 0 {
		_, _, _ = procSendMessageW.Call(hwnd, wmSetIcon, iconSmall, hIcon)
		_, _, _ = procSendMessageW.Call(hwnd, wmSetIcon, iconBig, hIcon)
	}
	return func() {
		if ownedFileIcon != 0 && procAvailable(procDestroyIcon) {
			_, _, _ = procDestroyIcon.Call(ownedFileIcon)
			ownedFileIcon = 0
		}
	}
}

func showMessageBox(title, body string, flags uint32) uintptr {
	tPtr, err1 := syscall.UTF16PtrFromString(title)
	bPtr, err2 := syscall.UTF16PtrFromString(body)
	if err1 != nil || err2 != nil {
		return 0
	}
	ret, _, _ := procMessageBoxW.Call(
		0,
		uintptr(unsafe.Pointer(bPtr)),
		uintptr(unsafe.Pointer(tPtr)),
		uintptr(flags),
	)
	return ret
}

func resolveAppIconPathIfAny(webDir string) string {
	return resolveAppIconPath(webDir)
}

func showStartupErrorDialog(title, body string) {
	_ = showMessageBox(title, body, mbOk|mbIconError)
}

func computeWebViewCacheStamp(webDir string) string {
	var parts []string
	if exe, err := os.Executable(); err == nil {
		if info, sErr := os.Stat(exe); sErr == nil {
			parts = append(parts, fmt.Sprintf("exe:%d:%d", info.Size(), info.ModTime().UnixNano()))
		}
	}
	for _, rel := range []string{"index.html", "pet.css", "pet.js", filepath.Join("skins", "manifest.js")} {
		p := filepath.Join(webDir, rel)
		if info, err := os.Stat(p); err == nil {
			parts = append(parts, fmt.Sprintf("%s:%d:%d", rel, info.Size(), info.ModTime().UnixNano()))
		}
	}
	return strings.Join(parts, "|")
}

func syncWebViewCache(dataPath, webDir string) {
	if dataPath == "" || webDir == "" {
		return
	}
	stampPath := filepath.Join(filepath.Dir(dataPath), "webview-cache-stamp.txt")
	currentStamp := computeWebViewCacheStamp(webDir)
	if currentStamp == "" {
		return
	}
	prevBytes, err := os.ReadFile(stampPath)
	if err == nil && strings.TrimSpace(string(prevBytes)) == currentStamp {
		return
	}
	// Solo purga Caché/Code Cache cuando cambia el binario o algún asset web principal
	_ = os.RemoveAll(filepath.Join(dataPath, "EBWebView", "Default", "Cache"))
	_ = os.RemoveAll(filepath.Join(dataPath, "EBWebView", "Default", "Code Cache"))
	_ = os.WriteFile(stampPath, []byte(currentStamp+"\n"), 0644)
}

func ensureNoTaskbarWindowStyle(hwnd uintptr) {
	if hwnd == 0 {
		return
	}
	exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
	cleanEx := sanitizeNoTaskbarExStyle(exStyle)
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
		swpNoMove|swpNoSize|swpFrameChanged|swpNoActivate|swpShowWindow,
	)
	_, _, _ = procSendMessageW.Call(hwnd, 0x0005, 0, 0)
}

// ensureCoreBackendRunning inicia MEKA Core (`venv\Scripts\python.exe run.py core` o `all`)
// unificado en segundo plano bajo un Job Object (KILL_ON_JOB_CLOSE), con verificador /v1/health
// y circuit breaker anti-bucle para evitar procesos huérfanos o cuelgues en reinicios.
func ensureCoreBackendRunning(ctx context.Context, projectRoot string, coreWSURL string, coreMode string) (stopFn func(), restartFn func(), closeJobFn func()) {
	noop := func() {}
	hostPort, isLocal := isLocalCoreURL(coreWSURL)
	if !isLocal || projectRoot == "" {
		return noop, noop, noop
	}

	pythonExe := filepath.Join(projectRoot, "venv", "Scripts", "python.exe")
	runPy := filepath.Join(projectRoot, "run.py")
	if !fileExists(runPy) {
		return noop, noop, noop
	}
	if !fileExists(pythonExe) {
		var err error
		pythonExe, err = exec.LookPath("python")
		if err != nil {
			return noop, noop, noop
		}
	}

	coreArgs := []string{"run.py", "core"}
	if strings.EqualFold(strings.TrimSpace(coreMode), "all") {
		coreArgs = []string{"run.py"}
	}

	job, jobErr := createKillOnCloseJob()
	if jobErr != nil {
		logDesktopEvent("WARN", "core-job", fmt.Sprintf("No se pudo crear Job Object: %v", jobErr))
	}

	var mu sync.Mutex
	var childCmd *exec.Cmd
	var lastSpawnAt time.Time
	var nextAllowedAt time.Time
	var stopWatchdog atomic.Bool
	tracker := &coreRestartTracker{}
	restartCh := make(chan struct{}, 1)

	localApp := os.Getenv("LOCALAPPDATA")
	if localApp == "" {
		localApp = os.TempDir()
	}
	logDir := filepath.Join(localApp, "MEKA")
	_ = os.MkdirAll(logDir, 0755)
	logPath := filepath.Join(logDir, "core-desktop.log")

	spawnIfNeeded := func(forceRespawn bool) bool {
		mu.Lock()
		defer mu.Unlock()
		if stopWatchdog.Load() || ctx.Err() != nil {
			return false
		}
		if !forceRespawn && (childCmd != nil || isCoreHealthy(hostPort) || isCoreListening(hostPort)) {
			return false
		}
		if !forceRespawn && !nextAllowedAt.IsZero() && time.Now().Before(nextAllowedAt) {
			return false
		}

		delay, tripped := tracker.recordAttempt(time.Now())
		if tripped {
			nextAllowedAt = time.Now().Add(delay)
			logDesktopEvent("WARN", "core-watchdog", fmt.Sprintf("Circuit breaker activo para MEKA Core; esperando %s antes del siguiente reintento", delay))
			showTrayBalloon("MEKA Core · Recuperación", fmt.Sprintf("Varios reinicios recientes detectados; reintento automático en %s.", delay))
			return false
		}

		rotateLogIfNeeded(logPath, 2*maxDesktopLogBytes)
		cmd := exec.Command(pythonExe, coreArgs...)
		cmd.Dir = projectRoot
		cmd.Env = append(os.Environ(), "PYTHONIOENCODING=utf-8")
		cmd.SysProcAttr = &syscall.SysProcAttr{
			HideWindow:    true,
			CreationFlags: 0x08000000, // CREATE_NO_WINDOW
		}
		var logFile *os.File
		if f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644); err == nil {
			logFile = f
			cmd.Stdout = f
			cmd.Stderr = f
		}
		if err := cmd.Start(); err != nil {
			if logFile != nil {
				_ = logFile.Close()
			}
			logDesktopEvent("ERROR", "core", fmt.Sprintf("Error iniciando Python Core: %s", sanitizeTextPaths(err.Error())))
			return false
		}
		if job != nil && cmd.Process != nil {
			if err := job.assignPID(cmd.Process.Pid); err != nil {
				logDesktopEvent("WARN", "core-job", fmt.Sprintf("No se pudo asignar PID %d al Job Object: %v", cmd.Process.Pid, err))
			}
		}

		childCmd = cmd
		lastSpawnAt = time.Now()
		logDesktopEvent("INFO", "core", fmt.Sprintf("MEKA Core iniciado (pid=%d, args=%v)", cmd.Process.Pid, coreArgs))

		go func(c *exec.Cmd, f *os.File) {
			defer recoverAndLog("core-wait")
			_ = c.Wait()
			if f != nil {
				_ = f.Close()
			}
			mu.Lock()
			if childCmd == c {
				childCmd = nil
			}
			mu.Unlock()
		}(cmd, logFile)
		return true
	}

	if spawnIfNeeded(false) {
		deadline := time.Now().Add(2500 * time.Millisecond)
		for time.Now().Before(deadline) && ctx.Err() == nil {
			if isCoreHealthy(hostPort) {
				break
			}
			time.Sleep(120 * time.Millisecond)
		}
	}

	go func() {
		defer recoverAndLog("core-watchdog")
		ticker := time.NewTicker(20 * time.Second)
		defer ticker.Stop()

		unhealthyStreak := 0
		for {
			select {
			case <-ctx.Done():
				return
			case <-restartCh:
				unhealthyStreak = 0
				mu.Lock()
				cmd := childCmd
				childCmd = nil
				tracker.reset()
				nextAllowedAt = time.Time{}
				mu.Unlock()
				if cmd != nil && cmd.Process != nil {
					logDesktopEvent("INFO", "core-watchdog", fmt.Sprintf("Reinicio manual de MEKA Core solicitado (pid=%d)", cmd.Process.Pid))
					killProcessTreeByPID(cmd.Process.Pid)
					_ = cmd.Process.Kill()
				}
				time.Sleep(350 * time.Millisecond)
				_ = spawnIfNeeded(true)
			case <-ticker.C:
				if stopWatchdog.Load() {
					return
				}
				mu.Lock()
				cmd := childCmd
				spawnAge := time.Since(lastSpawnAt)
				mu.Unlock()

				if cmd == nil {
					unhealthyStreak = 0
					spawnIfNeeded(false)
					continue
				}

				// Dar margen de arranque inicial de 22s antes de exigir /v1/health
				if spawnAge > 22*time.Second {
					if isCoreHealthy(hostPort) {
						unhealthyStreak = 0
						if spawnAge > 65*time.Second {
							tracker.reset()
						}
					} else {
						unhealthyStreak++
						if unhealthyStreak >= 3 {
							pid := 0
							if cmd.Process != nil {
								pid = cmd.Process.Pid
							}
							logDesktopEvent("WARN", "core-watchdog", fmt.Sprintf("MEKA Core pid=%d no responde /v1/health tras %d chequeos; reiniciando", pid, unhealthyStreak))
							unhealthyStreak = 0
							mu.Lock()
							if childCmd == cmd {
								childCmd = nil
							}
							mu.Unlock()
							if pid > 0 {
								killProcessTreeByPID(pid)
								_ = cmd.Process.Kill()
							}
							_ = spawnIfNeeded(false)
						}
					}
				}
			}
		}
	}()

	stopFn = func() {
		stopWatchdog.Store(true)
		mu.Lock()
		cmd := childCmd
		childCmd = nil
		mu.Unlock()
		if cmd != nil && cmd.Process != nil {
			logDesktopEvent("INFO", "core", fmt.Sprintf("Deteniendo MEKA Core (pid=%d)", cmd.Process.Pid))
			killProcessTreeByPID(cmd.Process.Pid)
			_ = cmd.Process.Kill()
		}
		if job != nil {
			job.close()
		}
	}

	restartFn = func() {
		select {
		case restartCh <- struct{}{}:
		default:
		}
	}

	closeJobFn = func() {
		if job != nil {
			job.close()
		}
	}

	return stopFn, restartFn, closeJobFn
}

func runNativeWindow(cfg Config, targetURL string) error {
	return runNativeWindowWithShutdown(cfg, targetURL, nil)
}

func acquireAppInstanceLock(cfg Config) (func(), bool) {
	mtx, ok := acquireSingleInstanceMutex(!cfg.Startup)
	if !ok {
		return func() {}, false
	}
	return func() {
		if mtx != 0 {
			h := mtx
			mtx = 0
			_, _, _ = procCloseHandle.Call(h)
		}
	}, true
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
	startClickThroughMonitor(ctx, hwnd)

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
	var stopTray func()
	stopTray = startTrayController(ctx, cfg.WebDir, trayActions{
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

	// Confirmación de carga de UI para verificador de arranque
	_ = w.Bind("mekaNotifyReady", func() {
		defer recoverAndLog("bind-notify-ready")
		if uiReady.CompareAndSwap(false, true) {
			logDesktopEvent("INFO", "startup", fmt.Sprintf("Interfaz lista en %s", time.Since(bootAt).Round(time.Millisecond)))
		}
		revealStartupIsland("ui-ready")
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
		applyIslandWindowRegion(hwnd, rect)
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
			tempHideTimer = time.AfterFunc(dur, func() {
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
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("audio-toggle-mute")
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			vol, ok := toggleSystemMuteNative()
			if !ok {
				ch <- mediaBridgeResult{
					Ok:      false,
					Message: "No pudimos cambiar el silencio del audio en este momento.",
				}
				return
			}
			ch <- mediaBridgeResult{Ok: true, Muted: vol.Muted, Percent: vol.Percent}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(700 * time.Millisecond):
			return mediaBridgeResult{
				Ok:      false,
				Message: "No pudimos cambiar el silencio del audio en este momento.",
			}
		}
	})

	// Subir o bajar volumen del sistema por pasos en goroutine aislada
	_ = w.Bind("mekaStepVolume", func(delta int) mediaBridgeResult {
		defer recoverAndLog("bind-step-volume")
		if delta > 10 {
			delta = 10
		} else if delta < -10 {
			delta = -10
		}
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("audio-step-volume")
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			vol, ok := stepSystemVolumeNative(delta)
			if !ok {
				ch <- mediaBridgeResult{
					Ok:      false,
					Message: "No pudimos ajustar el volumen en este momento.",
				}
				return
			}
			ch <- mediaBridgeResult{Ok: true, Muted: vol.Muted, Percent: vol.Percent}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(700 * time.Millisecond):
			return mediaBridgeResult{
				Ok:      false,
				Message: "No pudimos ajustar el volumen en este momento.",
			}
		}
	})

	// Respaldo nativo para controlar reproducción si MEKA Core no responde
	_ = w.Bind("mekaMediaControl", func(action string) mediaBridgeResult {
		defer recoverAndLog("bind-media-control")
		trimmed := strings.ToLower(strings.TrimSpace(action))
		if trimmed != "play_pause" && trimmed != "next" && trimmed != "previous" {
			return mediaBridgeResult{
				Ok:      false,
				Message: "Esa acción del reproductor no está disponible.",
			}
		}
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("media-control")
			if sendMediaKeyNative(trimmed) {
				ch <- mediaBridgeResult{Ok: true}
			} else {
				ch <- mediaBridgeResult{
					Ok:      false,
					Message: "No pudimos controlar la reproducción en este momento.",
				}
			}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(700 * time.Millisecond):
			return mediaBridgeResult{
				Ok:      false,
				Message: "No pudimos controlar la reproducción en este momento.",
			}
		}
	})

	// Enfocar o abrir el reproductor multimedia activo fuera del hilo COM/STA de WebView2
	_ = w.Bind("mekaFocusMediaApp", func(appHint string) mediaBridgeResult {
		defer recoverAndLog("bind-focus-media-app")
		trimmed := strings.TrimSpace(appHint)
		low := strings.ToLower(trimmed)
		if trimmed == "" || low == "sin reproducción" || low == "sin titulo" || low == "sin título" || trimmed == "—" {
			return mediaBridgeResult{
				Ok:      false,
				Message: "No hay ningún reproductor activo para abrir.",
			}
		}
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("focus-media-app")
			if focusOrOpenMediaPlayer(hwnd, trimmed) {
				ch <- mediaBridgeResult{Ok: true}
			} else {
				ch <- mediaBridgeResult{
					Ok:      false,
					Message: "No encontramos un reproductor abierto en este momento.",
				}
			}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(900 * time.Millisecond):
			return mediaBridgeResult{
				Ok:      false,
				Message: "No encontramos un reproductor abierto en este momento.",
			}
		}
	})

	// Abrir mezclador de volumen / salida de audio en Configuración de Windows fuera del hilo WebView2
	_ = w.Bind("mekaOpenVolumeMixer", func() mediaBridgeResult {
		defer recoverAndLog("bind-open-volume-mixer")
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("open-volume-mixer")
			if openAllowlistedShellTarget("ms-settings:apps-volume") {
				ch <- mediaBridgeResult{Ok: true}
			} else {
				ch <- mediaBridgeResult{
					Ok:      false,
					Message: "No pudimos abrir las opciones de sonido de Windows.",
				}
			}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(900 * time.Millisecond):
			return mediaBridgeResult{
				Ok:      false,
				Message: "No pudimos abrir las opciones de sonido de Windows.",
			}
		}
	})

	// Buscar pista activa en YouTube fuera del hilo WebView2
	_ = w.Bind("mekaSearchYouTube", func(query string) mediaBridgeResult {
		defer recoverAndLog("bind-search-youtube")
		if strings.TrimSpace(query) == "" {
			return mediaBridgeResult{
				Ok:      false,
				Message: "Reproduce una canción primero para buscarla en YouTube.",
			}
		}
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("search-youtube")
			if openYouTubeTrackSearch(query) {
				ch <- mediaBridgeResult{Ok: true}
			} else {
				ch <- mediaBridgeResult{
					Ok:      false,
					Message: "No pudimos abrir YouTube en tu navegador.",
				}
			}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(900 * time.Millisecond):
			return mediaBridgeResult{
				Ok:      false,
				Message: "No pudimos abrir YouTube en tu navegador.",
			}
		}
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
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("open-radar-dashboard")
			if openActiveRadarDashboard() {
				ch <- mediaBridgeResult{Ok: true}
			} else {
				ch <- mediaBridgeResult{
					Ok:      false,
					Message: "No encontramos el archivo HTML del Roadmap de Radar (verifica que la unidad esté montada o configura MEKA_RADAR_HTML en .env).",
				}
			}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(3500 * time.Millisecond):
			return mediaBridgeResult{
				Ok:      false,
				Message: "No encontramos el archivo HTML del Roadmap de Radar (verifica que la unidad esté montada o configura MEKA_RADAR_HTML en .env).",
			}
		}
	})

	// Obtener las novedades recientes/activas de la sesión (NUEVO, HOY, ÚLTIMO DÍA / SE VA PRONTO, Próximos <= 3d)
	_ = w.Bind("mekaGetRadarRecent", func() []RadarAlertPayload {
		defer recoverAndLog("bind-get-radar")
		ch := make(chan []RadarAlertPayload, 1)
		go func() {
			defer recoverAndLog("get-radar-recent")
			items := getRecentRadarAlerts(radarMaxRecentAlerts)
			if items == nil {
				items = []RadarAlertPayload{}
			}
			ch <- items
		}()
		select {
		case items := <-ch:
			if items == nil {
				return []RadarAlertPayload{}
			}
			return items
		case <-time.After(1500 * time.Millisecond):
			return []RadarAlertPayload{}
		}
	})

	_ = w.Bind("mekaListLocalTasks", func() []LocalTaskRecord {
		defer recoverAndLog("bind-list-local-tasks")
		ch := make(chan []LocalTaskRecord, 1)
		go func() {
			defer recoverAndLog("list-local-tasks")
			items := activeLocalTaskStore.ListPending()
			if items == nil {
				items = []LocalTaskRecord{}
			}
			ch <- items
		}()
		select {
		case items := <-ch:
			if items == nil {
				return []LocalTaskRecord{}
			}
			return items
		case <-time.After(1500 * time.Millisecond):
			return []LocalTaskRecord{}
		}
	})

	_ = w.Bind("mekaSaveLocalTask", func(rec LocalTaskRecord) LocalTaskRecord {
		defer recoverAndLog("bind-save-local-task")
		ch := make(chan LocalTaskRecord, 1)
		go func() {
			defer recoverAndLog("save-local-task")
			ch <- activeLocalTaskStore.Upsert(rec)
		}()
		select {
		case saved := <-ch:
			return saved
		case <-time.After(1500 * time.Millisecond):
			return rec
		}
	})

	_ = w.Bind("mekaActLocalTask", func(id int64, action string, minutes int) mediaBridgeResult {
		defer recoverAndLog("bind-act-local-task")
		ch := make(chan mediaBridgeResult, 1)
		go func() {
			defer recoverAndLog("act-local-task")
			ok := activeLocalTaskStore.Act(id, action, minutes, float64(time.Now().UnixNano())/1e9)
			ch <- mediaBridgeResult{Ok: ok}
		}()
		select {
		case res := <-ch:
			return res
		case <-time.After(1500 * time.Millisecond):
			return mediaBridgeResult{Ok: false}
		}
	})

	w.Init(`window.MEKA_NATIVE = true; document.documentElement.classList.add("desktop");`)
	w.Navigate(targetURL)
	w.Run()
	return nil
}

type mediaBridgeResult struct {
	Ok      bool   `json:"ok"`
	Muted   bool   `json:"muted"`
	Percent int    `json:"percent"`
	Message string `json:"message,omitempty"`
}

func isAllowedExternalTarget(target string) bool {
	trimmed := strings.TrimSpace(target)
	if trimmed == "" || strings.ContainsAny(trimmed, "\r\n\x00") {
		return false
	}
	if trimmed == "ms-settings:apps-volume" || trimmed == "spotify:" || trimmed == "https://music.youtube.com/" {
		return true
	}
	return strings.HasPrefix(trimmed, "https://www.youtube.com/results?search_query=")
}

func openAllowlistedShellTarget(target string) bool {
	trimmed := strings.TrimSpace(target)
	if !isAllowedExternalTarget(trimmed) {
		return false
	}
	cmd := exec.Command("explorer.exe", trimmed)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	if err := cmd.Start(); err != nil {
		logDesktopEvent("WARN", "external-open", fmt.Sprintf("No se pudo abrir destino permitido: %v", err))
		return false
	}
	go func() {
		defer recoverAndLog("reap-shell")
		_ = cmd.Wait()
	}()
	return true
}

func openYouTubeTrackSearch(query string) bool {
	trimmed := strings.TrimSpace(query)
	if trimmed == "" {
		return false
	}
	target := "https://www.youtube.com/results?search_query=" + url.QueryEscape(trimmed)
	return openAllowlistedShellTarget(target)
}

func openExternalURLWithTimeout(cleaned string) mediaBridgeResult {
	ch := make(chan mediaBridgeResult, 1)
	go func() {
		defer recoverAndLog("open-external-url")
		if openExternalURL(cleaned) {
			ch <- mediaBridgeResult{Ok: true}
		} else {
			ch <- mediaBridgeResult{Ok: false, Message: "No pudimos abrir el enlace en tu navegador."}
		}
	}()
	select {
	case res := <-ch:
		return res
	case <-time.After(1200 * time.Millisecond):
		return mediaBridgeResult{Ok: false, Message: "No pudimos abrir el enlace en tu navegador."}
	}
}

func lookupDefaultBrowserCommand() string {
	if !procAvailable(procAssocQueryStringW) {
		return ""
	}
	const assocStrCommand = 1
	verbPtr, err := syscall.UTF16PtrFromString("open")
	if err != nil {
		return ""
	}
	for _, assoc := range []string{"https", ".html"} {
		assocPtr, err := syscall.UTF16PtrFromString(assoc)
		if err != nil {
			continue
		}
		var bufLen uint32
		r0, _, _ := procAssocQueryStringW.Call(
			0,
			assocStrCommand,
			uintptr(unsafe.Pointer(assocPtr)),
			uintptr(unsafe.Pointer(verbPtr)),
			0,
			uintptr(unsafe.Pointer(&bufLen)),
		)
		if bufLen == 0 || bufLen > 4096 {
			// S_FALSE (1) or E_POINTER (0x80004003) populates bufLen on size query
			if r0 == 0 || bufLen == 0 || bufLen > 4096 {
				continue
			}
		}
		buf := make([]uint16, bufLen)
		r1, _, _ := procAssocQueryStringW.Call(
			0,
			assocStrCommand,
			uintptr(unsafe.Pointer(assocPtr)),
			uintptr(unsafe.Pointer(verbPtr)),
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&bufLen)),
		)
		if r1 == 0 {
			cmd := strings.TrimSpace(syscall.UTF16ToString(buf))
			if cmd != "" {
				return cmd
			}
		}
	}
	return ""
}

func splitWindowsCommandTemplate(tmpl string) []string {
	var tokens []string
	var cur strings.Builder
	inQuotes := false
	hasToken := false
	for i := 0; i < len(tmpl); i++ {
		c := tmpl[i]
		if c == '"' {
			inQuotes = !inQuotes
			hasToken = true
			continue
		}
		if !inQuotes && (c == ' ' || c == '\t') {
			if hasToken {
				tokens = append(tokens, cur.String())
				cur.Reset()
				hasToken = false
			}
			continue
		}
		cur.WriteByte(c)
		hasToken = true
	}
	if hasToken {
		tokens = append(tokens, cur.String())
	}
	return tokens
}

func buildBrowserExecArgs(cmdTemplate string, targetURL string) (string, []string, bool) {
	tokens := splitWindowsCommandTemplate(strings.TrimSpace(cmdTemplate))
	if len(tokens) == 0 {
		return "", nil, false
	}
	exe := strings.TrimSpace(tokens[0])
	if !strings.EqualFold(filepath.Ext(exe), ".exe") {
		return "", nil, false
	}
	var args []string
	replaced := false
	for _, tok := range tokens[1:] {
		if tok == "%1" || tok == "%L" || tok == "%l" {
			args = append(args, targetURL)
			replaced = true
		} else if strings.Contains(tok, "%1") {
			args = append(args, strings.ReplaceAll(tok, "%1", targetURL))
			replaced = true
		} else if strings.Contains(tok, "%L") {
			args = append(args, strings.ReplaceAll(tok, "%L", targetURL))
			replaced = true
		} else if strings.Contains(tok, "%l") {
			args = append(args, strings.ReplaceAll(tok, "%l", targetURL))
			replaced = true
		} else {
			args = append(args, tok)
		}
	}
	if !replaced {
		args = append(args, targetURL)
	}
	return exe, args, true
}

func openExternalURL(rawURL string) bool {
	cleaned, ok := isAllowedExternalURL(rawURL)
	if !ok {
		return false
	}
	// Invocar directamente el navegador predeterminado conserva ?query y #hash en URLs file:///
	if tmpl := lookupDefaultBrowserCommand(); tmpl != "" {
		if exe, args, valid := buildBrowserExecArgs(tmpl, cleaned); valid {
			if info, err := os.Stat(exe); err == nil && !info.IsDir() {
				cmd := exec.Command(exe, args...)
				cmd.SysProcAttr = &syscall.SysProcAttr{
					HideWindow:    true,
					CreationFlags: 0x08000000, // CREATE_NO_WINDOW
				}
				if err := cmd.Start(); err == nil {
					go func() {
						defer recoverAndLog("reap-browser")
						_ = cmd.Wait()
					}()
					return true
				}
				logDesktopEvent("WARN", "external-open", fmt.Sprintf("Fallo al lanzar navegador predeterminado: %v", err))
			}
		}
	}
	cmd := exec.Command("explorer.exe", cleaned)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	if err := cmd.Start(); err != nil {
		logDesktopEvent("WARN", "external-open", fmt.Sprintf("No se pudo abrir URL externa: %v", err))
		return false
	}
	go func() {
		defer recoverAndLog("reap-shell")
		_ = cmd.Wait()
	}()
	return true
}

func mediaCandidateProcesses(appHint string) []string {
	low := strings.ToLower(strings.TrimSpace(appHint))
	switch {
	case strings.Contains(low, "spotify"):
		return []string{"spotify.exe"}
	case strings.Contains(low, "brave"):
		return []string{"brave.exe"}
	case strings.Contains(low, "edge") || strings.Contains(low, "msedge"):
		return []string{"msedge.exe"}
	case strings.Contains(low, "firefox"):
		return []string{"firefox.exe"}
	case strings.Contains(low, "opera"):
		return []string{"opera.exe"}
	case strings.Contains(low, "chrome"):
		return []string{"chrome.exe"}
	case strings.Contains(low, "youtube") || strings.Contains(low, "yt"):
		return []string{"chrome.exe", "msedge.exe", "brave.exe", "firefox.exe", "opera.exe"}
	case strings.Contains(low, "vlc"):
		return []string{"vlc.exe"}
	case strings.Contains(low, "apple") || strings.Contains(low, "itunes"):
		return []string{"applemusic.exe", "itunes.exe"}
	case strings.Contains(low, "tidal"):
		return []string{"tidal.exe"}
	case strings.Contains(low, "foobar"):
		return []string{"foobar2000.exe"}
	case strings.Contains(low, "musicbee"):
		return []string{"musicbee.exe"}
	default:
		return []string{"spotify.exe", "chrome.exe", "msedge.exe", "brave.exe", "vlc.exe"}
	}
}

func focusOrOpenMediaPlayer(selfHwnd uintptr, appHint string) bool {
	candidates := mediaCandidateProcesses(appHint)
	var foundHwnd uintptr
	if procAvailable(procFindWindowExW) && procAvailable(procIsWindowVisible) {
		visited := make(map[uintptr]bool, 64)
		var prev uintptr
		for step := 0; step < 512; step++ {
			w, _, _ := procFindWindowExW.Call(0, prev, 0, 0)
			if w == 0 || visited[w] {
				break
			}
			visited[w] = true
			prev = w

			if w == selfHwnd {
				continue
			}
			vis, _, _ := procIsWindowVisible.Call(w)
			if vis == 0 {
				continue
			}
			if procAvailable(procGetWindowTextLengthW) {
				tLen, _, _ := procGetWindowTextLengthW.Call(w)
				if tLen == 0 {
					continue
				}
			}
			if procAvailable(procGetWindowRect) {
				var rc winRect
				ok, _, _ := procGetWindowRect.Call(w, uintptr(unsafe.Pointer(&rc)))
				if ok == 0 || (rc.Right-rc.Left) < 120 || (rc.Bottom-rc.Top) < 80 {
					continue
				}
			}
			procName := strings.ToLower(getWindowProcessBaseName(w))
			matched := false
			for _, cand := range candidates {
				if procName == cand {
					matched = true
					break
				}
			}
			if matched {
				foundHwnd = w
				break
			}
		}
	}
	if foundHwnd != 0 {
		if procAvailable(procIsIconic) && procAvailable(procShowWindowAsync) {
			iconic, _, _ := procIsIconic.Call(foundHwnd)
			if iconic != 0 {
				_, _, _ = procShowWindowAsync.Call(foundHwnd, 9) // SW_RESTORE
			}
		}
		if procAvailable(procSetForegroundWindow) {
			_, _, _ = procSetForegroundWindow.Call(foundHwnd)
		}
		return true
	}
	low := strings.ToLower(strings.TrimSpace(appHint))
	if strings.Contains(low, "spotify") {
		return openAllowlistedShellTarget("spotify:")
	}
	if strings.Contains(low, "youtube") {
		return openAllowlistedShellTarget("https://music.youtube.com/")
	}
	return false
}

func getWindowProcessBaseName(w uintptr) string {
	if !procAvailable(procGetWindowThreadProcessId) || !procAvailable(procOpenProcess) || !procAvailable(procQueryFullProcessImageNameW) {
		return ""
	}
	var pid uint32
	_, _, _ = procGetWindowThreadProcessId.Call(w, uintptr(unsafe.Pointer(&pid)))
	if pid == 0 {
		return ""
	}
	hProc, _, _ := procOpenProcess.Call(processQueryLimitedInformation, 0, uintptr(pid))
	if hProc == 0 {
		return ""
	}
	defer func() {
		_, _, _ = procCloseHandle.Call(hProc)
	}()
	buf := make([]uint16, 1024)
	sz := uint32(len(buf))
	ok, _, _ := procQueryFullProcessImageNameW.Call(hProc, 0, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&sz)))
	if ok == 0 || sz == 0 {
		return ""
	}
	if int(sz) > len(buf) {
		sz = uint32(len(buf))
	}
	return filepath.Base(syscall.UTF16ToString(buf[:sz]))
}
