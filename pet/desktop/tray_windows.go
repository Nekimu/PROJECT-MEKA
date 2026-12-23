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

const (
	nimAdd    = 0x00000000
	nimModify = 0x00000001
	nimDelete = 0x00000002

	nifMessage = 0x00000001
	nifIcon    = 0x00000002
	nifTip     = 0x00000004
	nifInfo    = 0x00000010

	niifInfo = 0x00000001

	wmNull            = 0x0000
	wmQueryEndSession = 0x0011
	wmEndSession      = 0x0016
	wmAppTray         = 0x8001

	wmLButtonUp     = 0x0202
	wmLButtonDblClk = 0x0203
	wmRButtonUp     = 0x0205
	wmContextMenu   = 0x007B

	mfString  = 0x00000000
	mfChecked = 0x00000008
	mfSep     = 0x00000800

	tpmRightButton = 0x0002
	tpmBottomAlign = 0x0020
	tpmReturnCmd   = 0x0100

	trayMenuToggleVisibility = 1000
	trayMenuShowCenter       = 1001
	trayMenuToggleExpand     = 1002
	trayMenuAutoStart        = 1003
	trayMenuRestartCore      = 1004
	trayMenuOpenLogs         = 1005
	trayMenuExit             = 1006
)

var (
	procShellNotifyIconW      = shell32.NewProc("Shell_NotifyIconW")
	procRegisterWindowMsgW    = user32.NewProc("RegisterWindowMessageW")
	procCreatePopupMenu       = user32.NewProc("CreatePopupMenu")
	procDestroyMenu           = user32.NewProc("DestroyMenu")
	procAppendMenuW           = user32.NewProc("AppendMenuW")
	procTrackPopupMenu        = user32.NewProc("TrackPopupMenu")
	procDestroyIcon           = user32.NewProc("DestroyIcon")

	trayClassSeq  atomic.Uint64
	trayProcOnce  sync.Once
	trayProcPtr   uintptr
	trayWinMu     sync.RWMutex
	trayWinStates = make(map[uintptr]*trayController)

	activeTrayMu sync.RWMutex
	activeTray   *trayController
)

type notifyIconDataW struct {
	cbSize            uint32
	hWnd              uintptr
	uID               uint32
	uFlags            uint32
	uCallbackMessage  uint32
	hIcon             uintptr
	szTip             [128]uint16
	dwState           uint32
	dwStateMask       uint32
	szInfo            [256]uint16
	uTimeoutOrVersion uint32
	szInfoTitle       [64]uint16
	dwInfoFlags       uint32
	guidItem          guid
	hBalloonIcon      uintptr
}

type trayActions struct {
	IsVisible          func() bool
	OnToggleVisibility func()
	OnShowCenter       func()
	OnToggleExpand     func()
	OnToggleAuto       func()
	OnRestartCore      func()
	OnOpenLogs         func()
	OnExit             func(reason string)
}

type trayController struct {
	webDir            string
	actions           trayActions
	hwnd              uintptr
	hIcon             uintptr
	iconLoadedOwned   bool
	taskbarCreatedMsg uint32
	showIslandMsg     uint32
	iconAdded         bool
	mu                sync.Mutex
	closed            bool
}

func getTrayWindowProc() uintptr {
	trayProcOnce.Do(func() {
		trayProcPtr = syscall.NewCallback(func(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
			defer recoverAndLog("tray-wndproc")
			trayWinMu.RLock()
			ctrl := trayWinStates[hwnd]
			trayWinMu.RUnlock()

			if ctrl != nil {
				if ctrl.taskbarCreatedMsg != 0 && msg == ctrl.taskbarCreatedMsg {
					ctrl.addOrUpdateIcon(false)
					return 0
				}
				if ctrl.showIslandMsg != 0 && msg == ctrl.showIslandMsg {
					if ctrl.actions.OnShowCenter != nil {
						go func() { defer recoverAndLog("tray-show-island"); ctrl.actions.OnShowCenter() }()
					}
					return 0
				}
				switch msg {
				case wmAppTray:
					switch lParam {
					case wmLButtonUp:
						if ctrl.actions.OnToggleVisibility != nil {
							go func() { defer recoverAndLog("tray-click"); ctrl.actions.OnToggleVisibility() }()
						} else if ctrl.actions.OnShowCenter != nil {
							go func() { defer recoverAndLog("tray-click"); ctrl.actions.OnShowCenter() }()
						}
					case wmRButtonUp, wmContextMenu:
						ctrl.showContextMenu()
					}
					return 0
				case wmQueryEndSession:
					logDesktopEvent("INFO", "session-end", "Windows notificó WM_QUERYENDSESSION")
					return 1
				case wmEndSession:
					if wParam != 0 {
						logDesktopEvent("INFO", "session-end", "Windows notificó WM_ENDSESSION; cerrando MEKA limpiamente")
						if ctrl.actions.OnExit != nil {
							ctrl.actions.OnExit("windows-endsession")
						}
					}
					return 0
				case wmClose:
					if procAvailable(procDestroyWindow) {
						_, _, _ = procDestroyWindow.Call(hwnd)
					}
					return 0
				case wmDestroy:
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
	return trayProcPtr
}

func startTrayController(ctx context.Context, webDir string, actions trayActions) func() {
	if ctx == nil || !procAvailable(procRegisterClassExW) || !procAvailable(procCreateWindowExW) || !procAvailable(procGetMessageW) {
		return func() {}
	}

	ctrl := &trayController{
		webDir:  webDir,
		actions: actions,
	}
	readyCh := make(chan struct{})

	go func() {
		defer recoverAndLog("tray-loop")
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()

		var hInst uintptr
		if procAvailable(procGetModuleHandleW) {
			hInst, _, _ = procGetModuleHandleW.Call(0)
		}

		if procAvailable(procRegisterWindowMsgW) {
			if msgPtr, err := syscall.UTF16PtrFromString("TaskbarCreated"); err == nil {
				id, _, _ := procRegisterWindowMsgW.Call(uintptr(unsafe.Pointer(msgPtr)))
				ctrl.taskbarCreatedMsg = uint32(id)
			}
			if msgPtr, err := syscall.UTF16PtrFromString("MEKA_SHOW_ISLAND"); err == nil {
				id, _, _ := procRegisterWindowMsgW.Call(uintptr(unsafe.Pointer(msgPtr)))
				ctrl.showIslandMsg = uint32(id)
			}
		}

		className := fmt.Sprintf("MEKATrayWindow_%d", trayClassSeq.Add(1))
		classPtr, err := syscall.UTF16PtrFromString(className)
		if err != nil {
			close(readyCh)
			return
		}
		titlePtr, _ := syscall.UTF16PtrFromString("MEKA Tray Host")

		wc := wndClassExW{
			cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
			lpfnWndProc:   getTrayWindowProc(),
			hInstance:     hInst,
			lpszClassName: classPtr,
		}
		atom, _, _ := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))
		if atom == 0 {
			close(readyCh)
			return
		}
		defer func() {
			if procAvailable(procUnregisterClassW) {
				_, _, _ = procUnregisterClassW.Call(uintptr(unsafe.Pointer(classPtr)), hInst)
			}
		}()

		// Ventana oculta top-level (no HWND_MESSAGE) para recibir WM_QUERYENDSESSION, WM_ENDSESSION y TaskbarCreated.
		hwnd, _, _ := procCreateWindowExW.Call(
			wsExToolWindow,
			uintptr(unsafe.Pointer(classPtr)),
			uintptr(unsafe.Pointer(titlePtr)),
			wsPopup,
			0, 0, 0, 0,
			0,
			0,
			hInst,
			0,
		)
		if hwnd == 0 {
			close(readyCh)
			return
		}

		hIcon, owned := loadTrayIconHandle(webDir)
		ctrl.hwnd = hwnd
		ctrl.hIcon = hIcon
		ctrl.iconLoadedOwned = owned

		trayWinMu.Lock()
		trayWinStates[hwnd] = ctrl
		trayWinMu.Unlock()

		activeTrayMu.Lock()
		activeTray = ctrl
		activeTrayMu.Unlock()

		ctrl.addOrUpdateIcon(false)
		close(readyCh)

		stopDone := make(chan struct{})
		go func() {
			defer close(stopDone)
			defer recoverAndLog("tray-ensure")
			ensureTicker := time.NewTicker(20 * time.Second)
			defer ensureTicker.Stop()
			for {
				select {
				case <-ctx.Done():
					ctrl.removeIconAndClose()
					return
				case <-ensureTicker.C:
					if !ctrl.isIconAdded() {
						ctrl.addOrUpdateIcon(false)
					}
				}
			}
		}()

		var m winMsg
		for {
			r, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
			if int32(r) <= 0 {
				break
			}
			if procAvailable(procTranslateMessage) {
				_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
			}
			if procAvailable(procDispatchMessageW) {
				_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
			}
		}

		ctrl.removeIconAndClose()

		trayWinMu.Lock()
		delete(trayWinStates, hwnd)
		trayWinMu.Unlock()

		activeTrayMu.Lock()
		if activeTray == ctrl {
			activeTray = nil
		}
		activeTrayMu.Unlock()

		<-stopDone
	}()

	<-readyCh
	return func() {
		ctrl.removeIconAndClose()
	}
}
