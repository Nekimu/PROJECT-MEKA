//go:build windows

package main

import (
	"errors"
	"fmt"
	"math"
	"os"
	"reflect"
	"sync/atomic"
	"syscall"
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
	procCallWindowProcW               = user32.NewProc("CallWindowProcW")
	procSetClassLongPtrW              = user32.NewProc("SetClassLongPtrW")
	procSetWindowPos                  = user32.NewProc("SetWindowPos")
	procGetWindowRect                 = user32.NewProc("GetWindowRect")
	procGetClientRect                 = user32.NewProc("GetClientRect")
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
	gwlWndProc              = ^uintptr(3)  // -4
	gwlStyle                = ^uintptr(15) // -16
	gwlExStyle              = ^uintptr(19) // -20
	gclpHbrBackground       = ^uintptr(9)  // -10
	wmSize                  = 0x0005
	wmDpiChanged            = 0x02E0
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
	clickThroughActive     atomic.Bool    // true cuando el estado actual de click-through está activo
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

// getWorkAreaForWindow devuelve el área de trabajo del monitor que contiene `hwnd`
// (soporta monitores secundarios con coordenadas negativas o resoluciones/DPI distintos).
func getWorkAreaForWindow(hwnd uintptr) winRect {
	if hwnd != 0 && procAvailable(procMonitorFromWindow) && procAvailable(procGetMonitorInfoW) {
		mon, _, _ := procMonitorFromWindow.Call(hwnd, monitorDefaultToNearest)
		if mon != 0 {
			var mi monitorInfo
			mi.cbSize = uint32(unsafe.Sizeof(mi))
			if ret, _, _ := procGetMonitorInfoW.Call(mon, uintptr(unsafe.Pointer(&mi))); ret != 0 {
				if mi.rcWork.Right > mi.rcWork.Left && mi.rcWork.Bottom > mi.rcWork.Top {
					return mi.rcWork
				}
			}
		}
	}
	return getDesktopWorkArea()
}

// deriveEffectiveDpiScale deriva la escala real CSS->física a partir del área cliente
// de WebView2 cuando está disponible, evitando subestimar el DPI cuando el alto o ancho
// de la ventana queda recortado en pantallas bajas con escala alta (175%-200%).
func deriveEffectiveDpiScale(clientW, clientH int, dpiScale float64) float64 {
	scale := dpiScale
	if scale <= 0 {
		scale = 1.0
	}
	if clientW >= 100 && clientH >= 100 && FixedWindowWidth > 0 && FixedWindowHeight > 0 {
		scaleX := float64(clientW) / float64(FixedWindowWidth)
		scaleY := float64(clientH) / float64(FixedWindowHeight)
		derived := math.Max(scaleX, scaleY)
		// Si ambos ejes quedaron recortados de forma asimétrica por debajo del DPI reportado,
		// usar GetDpiForWindow evita desplazar clics y recortar la región.
		if derived < scale-0.02 && math.Abs(scaleX-scaleY) > 0.05 {
			return scale
		}
		if derived >= 0.5 && derived <= 4.0 {
			return derived
		}
	}
	return scale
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
	screenHeight := int(wa.Bottom - wa.Top)
	if screenWidth <= 0 {
		screenWidth = 1920
	}
	w = int(float64(FixedWindowWidth) * scale)
	if w > screenWidth {
		w = screenWidth
	}
	h = int(float64(FixedWindowHeight) * scale)
	if maxH := screenHeight - int(24.0*scale); maxH > 0 && h > maxH {
		h = maxH
	}
	y = int(wa.Top)
	minX := int(wa.Left)
	maxAllowedX := int(wa.Right) - w
	if maxAllowedX < minX {
		maxAllowedX = minX
	}
	centerX := minX + (screenWidth-w)/2
	if centerX < minX {
		centerX = minX
	} else if centerX > maxAllowedX {
		centerX = maxAllowedX
	}

	if dodged {
		dodgeX := minX + (screenWidth / 2) + int(180.0*scale)
		maxX := maxAllowedX - int(16.0*scale)
		if maxX < minX {
			maxX = minX
		}
		if dodgeX > maxX {
			dodgeX = maxX
		}
		if dodgeX < minX {
			dodgeX = minX
		}
		x = dodgeX
	} else {
		x = centerX
	}
	return x, y, w, h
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

func showStartupErrorDialog(title, body string) {
	_ = showMessageBox(title, body, mbOk|mbIconError)
}

func getWebViewChromium(w webview2.WebView) (*edge.Chromium, error) {
	val := reflect.ValueOf(w)
	if val.Kind() != reflect.Ptr || val.IsNil() {
		return nil, errors.New("puntero webview inválido")
	}
	elem := val.Elem()
	fieldSpec, ok := elem.Type().FieldByName("browser")
	if !ok {
		return nil, errors.New("campo browser no encontrado")
	}

	slot := (*[2]unsafe.Pointer)(unsafe.Add(val.UnsafePointer(), fieldSpec.Offset))
	dataPtr := slot[1]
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
	initialTargetX      int
	initialTargetY      int
	initialTargetW      int
	initialTargetH      int
	initialStartVisible bool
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
			cbt := *(*(*cbtCreateWnd))(unsafe.Pointer(&lParam))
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
