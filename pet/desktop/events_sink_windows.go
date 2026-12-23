//go:build windows

package main

import (
	"context"
	"fmt"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

// --- 3. win.session, win.device y win.screenshot (Message Window) ---

var (
	msgWindowClassSeq   atomic.Uint64
	msgWindowCallback   uintptr
	msgWindowCallbackMu sync.Once

	eventWindowMu       sync.RWMutex
	eventWindowRegistry = make(map[uintptr]*messageSinkState)
)

func classifySessionMessage(msg uint32, wParam uintptr) (string, bool) {
	switch msg {
	case wmWtsSessionChange:
		switch wParam {
		case wtsSessionLock:
			return "locked", true
		case wtsSessionUnlock:
			return "unlocked", true
		}
	case wmPowerBroadcast:
		switch wParam {
		case pbtApmSuspend:
			return "suspend", true
		case pbtApmResumeSuspend, pbtApmResumeAutomatic:
			return "resume", true
		}
	}
	return "", false
}

func classifyDeviceEvent(wParam uintptr, prevAudioDevs, currAudioDevs uint32) (state string, kind string, ok bool) {
	switch wParam {
	case dbtDeviceArrival:
		state = "connected"
	case dbtDeviceRemoveComplete:
		state = "disconnected"
	default:
		return "", "", false
	}
	kind = "usb"
	if currAudioDevs != prevAudioDevs {
		kind = "audio"
	}
	return state, kind, true
}

func getWaveOutNumDevs() uint32 {
	if !procAvailable(procWaveOutGetNumDevs) {
		return 0
	}
	ret, _, _ := procWaveOutGetNumDevs.Call()
	return uint32(ret)
}

func hasClipboardImage() bool {
	if !procAvailable(procIsClipboardFormatAvailable) {
		return false
	}
	// Solo verifica disponibilidad de CF_DIB (8) o CF_BITMAP (2), sin leer contenido del portapapeles.
	if r, _, _ := procIsClipboardFormatAvailable.Call(cfDIB); r != 0 {
		return true
	}
	if r, _, _ := procIsClipboardFormatAvailable.Call(cfBitmap); r != 0 {
		return true
	}
	return false
}

type messageSinkState struct {
	ctx         context.Context
	emit        func(string, any)
	powerWakeCh chan<- struct{}

	hwnd             uintptr
	hasClipboardHook bool
	hasWtsHook       bool
	hDevNotify       uintptr

	mu                   sync.Mutex
	closed               bool
	lastSessionState     string
	lastSessionAt        time.Time
	lastScreenshotEmitAt time.Time
	screenshotTimer      *time.Timer
	prevAudioDevs        uint32
	pendingDeviceWParam  uintptr
	deviceTimer          *time.Timer
}

func (s *messageSinkState) cleanupHooks() {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	if s.screenshotTimer != nil {
		s.screenshotTimer.Stop()
		s.screenshotTimer = nil
	}
	if s.deviceTimer != nil {
		s.deviceTimer.Stop()
		s.deviceTimer = nil
	}
	hwnd := s.hwnd
	clipHook := s.hasClipboardHook
	wtsHook := s.hasWtsHook
	devNotify := s.hDevNotify
	s.hasClipboardHook = false
	s.hasWtsHook = false
	s.hDevNotify = 0
	s.mu.Unlock()

	if clipHook && hwnd != 0 && procAvailable(procRemoveClipboardFormatListener) {
		_, _, _ = procRemoveClipboardFormatListener.Call(hwnd)
	}
	if wtsHook && hwnd != 0 && procAvailable(procWTSUnRegisterSessionNotification) {
		_, _, _ = procWTSUnRegisterSessionNotification.Call(hwnd)
	}
	if devNotify != 0 && procAvailable(procUnregisterDeviceNotification) {
		_, _, _ = procUnregisterDeviceNotification.Call(devNotify)
	}
}

func (s *messageSinkState) handleSessionOrPower(msg uint32, wParam uintptr) {
	if msg == wmPowerBroadcast && wParam == pbtApmPowerStatusChange && s.powerWakeCh != nil {
		select {
		case s.powerWakeCh <- struct{}{}:
		default:
		}
	}
	state, ok := classifySessionMessage(msg, wParam)
	if !ok {
		return
	}

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	now := time.Now()
	if state == "resume" && s.lastSessionState == "resume" && now.Sub(s.lastSessionAt) < 3*time.Second {
		s.mu.Unlock()
		return
	}
	s.lastSessionState = state
	s.lastSessionAt = now
	s.mu.Unlock()

	s.emit("win.session", winSessionData{State: state})
}

func (s *messageSinkState) handleDeviceChange(wParam uintptr) {
	if wParam != dbtDeviceArrival && wParam != dbtDeviceRemoveComplete {
		return
	}
	if !islandVisible.Load() {
		return
	}
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.pendingDeviceWParam = wParam
	if s.deviceTimer != nil {
		s.deviceTimer.Stop()
	}
	s.deviceTimer = time.AfterFunc(deviceDebounceDelay, func() {
		defer recoverAndLog("device-debounce")
		s.mu.Lock()
		if s.closed || s.ctx.Err() != nil || !islandVisible.Load() {
			s.mu.Unlock()
			return
		}
		wp := s.pendingDeviceWParam
		prevDevs := s.prevAudioDevs
		currDevs := getWaveOutNumDevs()
		s.prevAudioDevs = currDevs
		s.mu.Unlock()

		if state, kind, ok := classifyDeviceEvent(wp, prevDevs, currDevs); ok {
			s.emit("win.device", winDeviceData{State: state, Kind: kind})
		}
	})
	s.mu.Unlock()
}

func (s *messageSinkState) handleClipboardUpdate() {
	if !islandVisible.Load() || !hasClipboardImage() {
		return
	}

	settleDelay := 250 * time.Millisecond
	if snippingToolActive.Load() {
		settleDelay = 450 * time.Millisecond
	} else if closedAt := lastSnippingClosedNano.Load(); closedAt > 0 && time.Since(time.Unix(0, closedAt)) < 600*time.Millisecond {
		settleDelay = 300 * time.Millisecond
	}

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	if time.Since(s.lastScreenshotEmitAt) < screenshotCooldown && s.screenshotTimer == nil {
		s.mu.Unlock()
		return
	}
	if s.screenshotTimer != nil {
		s.screenshotTimer.Stop()
	}
	s.screenshotTimer = time.AfterFunc(settleDelay, func() {
		defer recoverAndLog("screenshot-debounce")
		s.mu.Lock()
		if s.closed || s.ctx.Err() != nil || !islandVisible.Load() {
			s.screenshotTimer = nil
			s.mu.Unlock()
			return
		}
		s.screenshotTimer = nil
		if time.Since(s.lastScreenshotEmitAt) < screenshotCooldown {
			s.mu.Unlock()
			return
		}
		s.lastScreenshotEmitAt = time.Now()
		s.mu.Unlock()

		s.emit("win.screenshot", winScreenshotData{Source: "clipboard"})
	})
	s.mu.Unlock()
}

func getMessageWindowProc() uintptr {
	msgWindowCallbackMu.Do(func() {
		msgWindowCallback = syscall.NewCallback(func(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
			defer recoverAndLog("message-wndproc")
			eventWindowMu.RLock()
			state := eventWindowRegistry[hwnd]
			eventWindowMu.RUnlock()

			if state != nil {
				switch msg {
				case wmWtsSessionChange, wmPowerBroadcast:
					state.handleSessionOrPower(msg, wParam)
					return 0
				case wmDeviceChange:
					state.handleDeviceChange(wParam)
					return 1
				case wmClipboardUpdate:
					state.handleClipboardUpdate()
					return 0
				case wmClose:
					state.cleanupHooks()
					if procAvailable(procDestroyWindow) {
						_, _, _ = procDestroyWindow.Call(hwnd)
					}
					return 0
				case wmDestroy:
					state.cleanupHooks()
					if procAvailable(procPostQuitMessage) {
						_, _, _ = procPostQuitMessage.Call(0)
					}
					return 0
				}
			}

			if procAvailable(procDefWindowProcW) {
				ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
				return ret
			}
			return 0
		})
	})
	return msgWindowCallback
}

func runMessageSinkMonitor(ctx context.Context, emit func(string, any), powerWakeCh chan<- struct{}) {
	if !procAvailable(procRegisterClassExW) || !procAvailable(procCreateWindowExW) || !procAvailable(procGetMessageW) {
		return
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	var hInst uintptr
	if procAvailable(procGetModuleHandleW) {
		hInst, _, _ = procGetModuleHandleW.Call(0)
	}

	classNameStr := fmt.Sprintf("MEKAEventSink_%d", msgWindowClassSeq.Add(1))
	classPtr, err := syscall.UTF16PtrFromString(classNameStr)
	if err != nil {
		return
	}
	titlePtr, _ := syscall.UTF16PtrFromString("MEKA Event Sink")

	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   getMessageWindowProc(),
		hInstance:     hInst,
		lpszClassName: classPtr,
	}
	atom, _, _ := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))
	if atom == 0 {
		return
	}
	defer func() {
		if procAvailable(procUnregisterClassW) {
			_, _, _ = procUnregisterClassW.Call(uintptr(unsafe.Pointer(classPtr)), hInst)
		}
	}()

	// Ventana oculta top-level (sin WS_VISIBLE, con WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE) en lugar de
	// HWND_MESSAGE únicamente porque Windows no entrega broadcasts WM_POWERBROADCAST a ventanas HWND_MESSAGE.
	_ = hwndMessage
	hwnd, _, _ := procCreateWindowExW.Call(
		wsExToolWindow|wsExNoActivate,
		uintptr(unsafe.Pointer(classPtr)),
		uintptr(unsafe.Pointer(titlePtr)),
		0,
		0, 0, 0, 0,
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return
	}

	state := &messageSinkState{
		ctx:           ctx,
		emit:          emit,
		powerWakeCh:   powerWakeCh,
		hwnd:          hwnd,
		prevAudioDevs: getWaveOutNumDevs(),
	}

	eventWindowMu.Lock()
	eventWindowRegistry[hwnd] = state
	eventWindowMu.Unlock()
	defer func() {
		state.cleanupHooks()
		eventWindowMu.Lock()
		delete(eventWindowRegistry, hwnd)
		eventWindowMu.Unlock()
	}()

	if procAvailable(procAddClipboardFormatListener) {
		if ret, _, _ := procAddClipboardFormatListener.Call(hwnd); ret != 0 {
			state.hasClipboardHook = true
		}
	}
	if procAvailable(procWTSRegisterSessionNotification) {
		if ret, _, _ := procWTSRegisterSessionNotification.Call(hwnd, notifyForThisSession); ret != 0 {
			state.hasWtsHook = true
		}
	}
	if procAvailable(procRegisterDeviceNotificationW) {
		filter := devBroadcastDeviceInterface{
			size:       uint32(unsafe.Sizeof(devBroadcastDeviceInterface{})),
			deviceType: dbtDevtypDeviceInterface,
		}
		if hDev, _, _ := procRegisterDeviceNotificationW.Call(
			hwnd,
			uintptr(unsafe.Pointer(&filter)),
			deviceNotifyWindowHandle|deviceNotifyAllInterfaces,
		); hDev != 0 {
			state.hDevNotify = hDev
		}
	}

	loopDone := make(chan struct{})
	defer close(loopDone)
	go func() {
		defer recoverAndLog("message-sink-close")
		select {
		case <-ctx.Done():
			if procAvailable(procPostMessageW) {
				_, _, _ = procPostMessageW.Call(hwnd, wmClose, 0, 0)
			}
		case <-loopDone:
		}
	}()

	var msg winMsg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		if procAvailable(procTranslateMessage) {
			_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&msg)))
		}
		if procAvailable(procDispatchMessageW) {
			_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&msg)))
		}
	}
}
