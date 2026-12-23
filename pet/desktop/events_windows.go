//go:build windows

package main

import (
	"context"
	"encoding/json"
	"reflect"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/jchv/go-webview2"
)

var (
	wtsapi32 = syscall.NewLazyDLL("wtsapi32.dll")
	winmm    = syscall.NewLazyDLL("winmm.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	wininet  = syscall.NewLazyDLL("wininet.dll")
	ole32    = syscall.NewLazyDLL("ole32.dll")

	procGetLastInputInfo              = user32.NewProc("GetLastInputInfo")
	procRegisterClassExW              = user32.NewProc("RegisterClassExW")
	procUnregisterClassW              = user32.NewProc("UnregisterClassW")
	procCreateWindowExW               = user32.NewProc("CreateWindowExW")
	procDestroyWindow                 = user32.NewProc("DestroyWindow")
	procDefWindowProcW                = user32.NewProc("DefWindowProcW")
	procGetMessageW                   = user32.NewProc("GetMessageW")
	procTranslateMessage              = user32.NewProc("TranslateMessage")
	procDispatchMessageW              = user32.NewProc("DispatchMessageW")
	procPostMessageW                  = user32.NewProc("PostMessageW")
	procPostQuitMessage               = user32.NewProc("PostQuitMessage")
	procAddClipboardFormatListener    = user32.NewProc("AddClipboardFormatListener")
	procRemoveClipboardFormatListener = user32.NewProc("RemoveClipboardFormatListener")
	procIsClipboardFormatAvailable    = user32.NewProc("IsClipboardFormatAvailable")
	procRegisterDeviceNotificationW   = user32.NewProc("RegisterDeviceNotificationW")
	procUnregisterDeviceNotification  = user32.NewProc("UnregisterDeviceNotification")
	procGetForegroundWindow           = user32.NewProc("GetForegroundWindow")
	procGetWindowThreadProcessId      = user32.NewProc("GetWindowThreadProcessId")
	procGetWindowTextW                = user32.NewProc("GetWindowTextW")
	procGetClassNameW                 = user32.NewProc("GetClassNameW")
	procIsIconic                      = user32.NewProc("IsIconic")
	procMonitorFromWindow             = user32.NewProc("MonitorFromWindow")
	procGetMonitorInfoW               = user32.NewProc("GetMonitorInfoW")
	procKeybdEvent                    = user32.NewProc("keybd_event")

	procGetTickCount               = kernel32.NewProc("GetTickCount")
	procGetSystemPowerStatus       = kernel32.NewProc("GetSystemPowerStatus")
	procOpenProcess                = kernel32.NewProc("OpenProcess")
	procQueryFullProcessImageNameW = kernel32.NewProc("QueryFullProcessImageNameW")

	procWTSRegisterSessionNotification   = wtsapi32.NewProc("WTSRegisterSessionNotification")
	procWTSUnRegisterSessionNotification = wtsapi32.NewProc("WTSUnRegisterSessionNotification")

	procWaveOutGetNumDevs = winmm.NewProc("waveOutGetNumDevs")

	procSHQueryUserNotificationState = shell32.NewProc("SHQueryUserNotificationState")
	procInternetGetConnectedState    = wininet.NewProc("InternetGetConnectedState")

	procCoInitializeEx   = ole32.NewProc("CoInitializeEx")
	procCoUninitialize   = ole32.NewProc("CoUninitialize")
	procCoCreateInstance = ole32.NewProc("CoCreateInstance")
)

const (
	hwndMessage = ^uintptr(2) // HWND_MESSAGE (-3), referencia Win32

	wmDestroy          = 0x0002
	wmClose            = 0x0010
	wmPowerBroadcast   = 0x0218
	wmDeviceChange     = 0x0219
	wmWtsSessionChange = 0x02B1
	wmClipboardUpdate  = 0x031D

	wtsSessionLock       = 0x7
	wtsSessionUnlock     = 0x8
	notifyForThisSession = 0

	pbtApmSuspend           = 0x0004
	pbtApmResumeSuspend     = 0x0007
	pbtApmPowerStatusChange = 0x000A
	pbtApmResumeAutomatic   = 0x0012

	dbtDeviceArrival          = 0x8000
	dbtDeviceRemoveComplete   = 0x8004
	dbtDevtypDeviceInterface  = 0x00000005
	deviceNotifyWindowHandle  = 0x00000000
	deviceNotifyAllInterfaces = 0x00000004

	cfBitmap = 2
	cfDIB    = 8

	processQueryLimitedInformation = 0x1000

	qunsBusy                 = 2
	qunsRunningD3DFullScreen = 3
	qunsPresentationMode     = 4

	wsMaximize              = 0x01000000
	wsCaption               = 0x00C00000
	monitorDefaultToNearest = 2

	coinitMultithreaded = 0x0
	clsctxAll           = 0x17
	eRender             = 0
	eConsole            = 0
	rpcEChangedMode     = 0x80010106

	idleYawnSeconds            = 56
	idleSleepSeconds           = 60
	idleActiveThresholdSeconds = 2
	idlePollInterval           = 1 * time.Second
	idleHiddenPollInterval     = 10 * time.Second
	idleSleepingPollInterval   = 2 * time.Second
	idleHeartbeatInterval      = 15 * time.Second
	powerPollInterval          = 5 * time.Second
	powerHiddenPollInterval    = 15 * time.Second
	contextPollInterval        = 750 * time.Millisecond
	contextSteadyPollInterval  = 2 * time.Second
	contextHiddenPollInterval  = 2500 * time.Millisecond
	networkPollInterval        = 3 * time.Second
	networkHiddenPollInterval  = 10 * time.Second
	volumePollInterval         = 1200 * time.Millisecond
	volumeHiddenPollInterval   = 3 * time.Second
	screenshotCooldown         = 1200 * time.Millisecond
	deviceDebounceDelay        = 350 * time.Millisecond
)

type monitorInfo struct {
	cbSize    uint32
	rcMonitor winRect
	rcWork    winRect
	dwFlags   uint32
}

type nativeEventEnvelope struct {
	Type string `json:"type"`
	Data any    `json:"data"`
}

type winIdleData struct {
	Phase   string `json:"phase"`
	Idle    bool   `json:"idle"`
	Seconds int    `json:"seconds"`
}

type winPowerData struct {
	Plugged bool `json:"plugged"`
	Percent int  `json:"percent"`
	Low     bool `json:"low"`
	Saver   bool `json:"saver"`
}

type winSessionData struct {
	State string `json:"state"`
}

type winDeviceData struct {
	State string `json:"state"`
	Kind  string `json:"kind"`
}

type winScreenshotData struct {
	Source string `json:"source"`
}

type winContextData struct {
	Mode string `json:"mode"`
	App  string `json:"app"`
}

type winNetworkData struct {
	Online bool `json:"online"`
}

type winVolumeData struct {
	Percent int  `json:"percent"`
	Muted   bool `json:"muted"`
}

type lastInputInfo struct {
	cbSize uint32
	dwTime uint32
}

type systemPowerStatus struct {
	ACLineStatus        byte
	BatteryFlag         byte
	BatteryLifePercent  byte
	SystemStatusFlag    byte
	BatteryLifeTime     uint32
	BatteryFullLifeTime uint32
}

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type winMsg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

type guid struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

type devBroadcastDeviceInterface struct {
	size       uint32
	deviceType uint32
	reserved   uint32
	classGUID  guid
	name       [1]uint16
}

var (
	snippingToolActive     atomic.Bool
	lastSnippingClosedNano atomic.Int64
)

func markSnippingToolClosed() {
	lastSnippingClosedNano.Store(time.Now().UnixNano())
}

func procAvailable(p *syscall.LazyProc) bool {
	return p != nil && p.Find() == nil
}

type nativeDispatcher interface {
	Dispatch(f func())
	Eval(js string)
}

func isNilDispatcher(d nativeDispatcher) bool {
	if d == nil {
		return true
	}
	rv := reflect.ValueOf(d)
	switch rv.Kind() {
	case reflect.Ptr, reflect.Interface, reflect.Func, reflect.Map, reflect.Slice, reflect.Chan:
		return rv.IsNil()
	default:
		return false
	}
}

type nativeEventEmitter struct {
	ctx  context.Context
	disp nativeDispatcher
	mu   sync.Mutex
}

func newNativeEventEmitter(ctx context.Context, disp nativeDispatcher) *nativeEventEmitter {
	return &nativeEventEmitter{
		ctx:  ctx,
		disp: disp,
	}
}

func marshalNativeEvent(eventType string, data any) (string, error) {
	raw, err := json.Marshal(nativeEventEnvelope{
		Type: eventType,
		Data: data,
	})
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func (e *nativeEventEmitter) emit(eventType string, data any) {
	if e == nil || isNilDispatcher(e.disp) || e.ctx == nil || e.ctx.Err() != nil {
		return
	}
	raw, err := marshalNativeEvent(eventType, data)
	if err != nil {
		return
	}
	script := "window.MEKA?.emitNativeEvent(" + raw + ")"

	e.mu.Lock()
	defer e.mu.Unlock()
	if e.ctx.Err() != nil {
		return
	}
	e.disp.Dispatch(func() {
		defer recoverAndLog("emit-dispatch")
		if e.ctx.Err() != nil {
			return
		}
		e.disp.Eval(script)
	})
}

// startWindowsEventMonitor lanza en segundo plano los monitores nativos de los 8 eventos
// de Windows (`win.idle`, `win.power`, `win.session`, `win.device`, `win.screenshot`,
// `win.context`, `win.network`, `win.volume`) y el detector de pantalla completa.
func startWindowsEventMonitor(ctx context.Context, w webview2.WebView, hwnd uintptr, onFullscreen func(bool)) {
	if ctx == nil || w == nil {
		return
	}
	_ = runWindowsEventMonitorsWithFullscreen(ctx, w, hwnd, onFullscreen)
}

func runWindowsEventMonitors(ctx context.Context, disp nativeDispatcher, ownerHwnd uintptr) *sync.WaitGroup {
	return runWindowsEventMonitorsWithFullscreen(ctx, disp, ownerHwnd, nil)
}

func runWindowsEventMonitorsWithFullscreen(ctx context.Context, disp nativeDispatcher, ownerHwnd uintptr, onFullscreen func(bool)) *sync.WaitGroup {
	var wg sync.WaitGroup
	if ctx == nil || isNilDispatcher(disp) {
		return &wg
	}

	emitter := newNativeEventEmitter(ctx, disp)
	powerWakeCh := make(chan struct{}, 1)

	launch := func(fn func()) {
		wg.Add(1)
		go func() {
			defer recoverAndLog("win-events")
			defer wg.Done()
			fn()
		}()
	}

	launch(func() {
		runIdleMonitor(ctx, emitter.emit)
	})
	launch(func() {
		runPowerMonitor(ctx, emitter.emit, powerWakeCh)
	})
	launch(func() {
		runMessageSinkMonitor(ctx, emitter.emit, powerWakeCh)
	})
	var onTopmost func()
	if ownerHwnd != 0 && procAvailable(procSetWindowPos) {
		onTopmost = func() {
			disp.Dispatch(func() {
				defer recoverAndLog("dispatch-context-topmost")
				if ctx.Err() != nil || !islandVisible.Load() {
					return
				}
				_, _, _ = procSetWindowPos.Call(ownerHwnd, hwndTopmost, 0, 0, 0, 0, swpNoMove|swpNoSize|swpNoActivate)
			})
		}
	}
	launch(func() {
		runContextMonitor(ctx, emitter.emit, ownerHwnd, onFullscreen, onTopmost)
	})
	launch(func() {
		runNetworkMonitor(ctx, emitter.emit)
	})
	launch(func() {
		runVolumeMonitor(ctx, emitter.emit)
	})

	return &wg
}
