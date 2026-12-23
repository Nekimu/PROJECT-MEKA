//go:build windows

package main

import (
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func copyUTF16Fixed(dst []uint16, text string) {
	if len(dst) == 0 {
		return
	}
	for i := range dst {
		dst[i] = 0
	}
	u16, err := syscall.UTF16FromString(text)
	if err != nil {
		return
	}
	limit := len(dst) - 1
	if len(u16) < limit {
		limit = len(u16)
	}
	copy(dst[:limit], u16[:limit])
	dst[limit] = 0
}

func loadTrayIconHandle(webDir string) (uintptr, bool) {
	if iconPath := resolveAppIconPath(webDir); iconPath != "" && procAvailable(procLoadImageW) {
		if ptr, err := syscall.UTF16PtrFromString(iconPath); err == nil {
			h, _, _ := procLoadImageW.Call(0, uintptr(unsafe.Pointer(ptr)), imageIcon, 32, 32, lrLoadFromFile)
			if h != 0 {
				return h, true
			}
		}
	}
	if procAvailable(procGetModuleHandleW) && procAvailable(procLoadIconW) {
		if hMod, _, _ := procGetModuleHandleW.Call(0); hMod != 0 {
			h, _, _ := procLoadIconW.Call(hMod, uintptr(1))
			if h != 0 {
				return h, false
			}
		}
	}
	return 0, false
}

func (t *trayController) addOrUpdateIcon(modify bool) {
	if t == nil || !procAvailable(procShellNotifyIconW) {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed || t.hwnd == 0 {
		return
	}

	var nid notifyIconDataW
	nid.cbSize = uint32(unsafe.Sizeof(nid))
	nid.hWnd = t.hwnd
	nid.uID = 1
	nid.uFlags = nifMessage | nifTip
	nid.uCallbackMessage = wmAppTray
	if t.hIcon != 0 {
		nid.hIcon = t.hIcon
		nid.uFlags |= nifIcon
	}
	tip := "MEKA · En bandeja (clic para mostrar)"
	if t.actions.IsVisible != nil && t.actions.IsVisible() {
		tip = "MEKA · Visible (clic para ocultar en bandeja)"
	}
	copyUTF16Fixed(nid.szTip[:], tip)

	action := uintptr(nimAdd)
	if modify && t.iconAdded {
		action = nimModify
	}
	ret, _, _ := procShellNotifyIconW.Call(action, uintptr(unsafe.Pointer(&nid)))
	if ret == 0 && modify {
		// Si Explorer reinició el área de notificaciones, reintentar con NIM_ADD
		ret, _, _ = procShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&nid)))
	}
	if ret != 0 {
		t.iconAdded = true
	}
}

func (t *trayController) isIconAdded() bool {
	if t == nil {
		return false
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return !t.closed && t.iconAdded
}

func (t *trayController) showBalloon(title, body string) {
	if t == nil || !procAvailable(procShellNotifyIconW) {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed || t.hwnd == 0 {
		return
	}

	var nid notifyIconDataW
	nid.cbSize = uint32(unsafe.Sizeof(nid))
	nid.hWnd = t.hwnd
	nid.uID = 1
	nid.uFlags = nifInfo | nifMessage | nifTip
	nid.uCallbackMessage = wmAppTray
	if t.hIcon != 0 {
		nid.hIcon = t.hIcon
		nid.uFlags |= nifIcon
	}
	nid.dwInfoFlags = niifInfo
	nid.uTimeoutOrVersion = 4500
	copyUTF16Fixed(nid.szTip[:], "MEKA · Compañera de Escritorio")
	copyUTF16Fixed(nid.szInfoTitle[:], title)
	copyUTF16Fixed(nid.szInfo[:], body)

	if !t.iconAdded {
		if ret, _, _ := procShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&nid))); ret != 0 {
			t.iconAdded = true
		}
		return
	}
	_, _, _ = procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&nid)))
}

func (t *trayController) removeIconAndClose() {
	if t == nil {
		return
	}
	t.mu.Lock()
	alreadyClosed := t.closed
	t.closed = true
	hwnd := t.hwnd
	hadIcon := t.iconAdded
	hIcon := t.hIcon
	ownedIcon := t.iconLoadedOwned
	t.iconAdded = false
	t.hIcon = 0
	t.mu.Unlock()

	if alreadyClosed {
		return
	}
	if hadIcon && hwnd != 0 && procAvailable(procShellNotifyIconW) {
		var nid notifyIconDataW
		nid.cbSize = uint32(unsafe.Sizeof(nid))
		nid.hWnd = hwnd
		nid.uID = 1
		_, _, _ = procShellNotifyIconW.Call(nimDelete, uintptr(unsafe.Pointer(&nid)))
	}
	if ownedIcon && hIcon != 0 && procAvailable(procDestroyIcon) {
		_, _, _ = procDestroyIcon.Call(hIcon)
	}
	if hwnd != 0 && procAvailable(procPostMessageW) {
		_, _, _ = procPostMessageW.Call(hwnd, wmClose, 0, 0)
	}
}

func (t *trayController) showContextMenu() {
	if t == nil || t.hwnd == 0 || !procAvailable(procCreatePopupMenu) || !procAvailable(procAppendMenuW) || !procAvailable(procTrackPopupMenu) {
		return
	}
	hMenu, _, _ := procCreatePopupMenu.Call()
	if hMenu == 0 {
		return
	}
	defer func() {
		if procAvailable(procDestroyMenu) {
			_, _, _ = procDestroyMenu.Call(hMenu)
		}
	}()

	addItem := func(flags uintptr, id uintptr, label string) {
		if label == "" {
			_, _, _ = procAppendMenuW.Call(hMenu, flags, id, 0)
			return
		}
		ptr, _ := syscall.UTF16PtrFromString(label)
		_, _, _ = procAppendMenuW.Call(hMenu, flags, id, uintptr(unsafe.Pointer(ptr)))
	}

	toggleLabel := "Mostrar MEKA"
	if t.actions.IsVisible != nil && t.actions.IsVisible() {
		toggleLabel = "Ocultar en la bandeja"
	}

	autoFlags := uintptr(mfString)
	if isAutoStartEnabled() {
		autoFlags |= mfChecked
	}

	addItem(mfString, trayMenuToggleVisibility, toggleLabel)
	addItem(mfString, trayMenuShowCenter, "Centrar MEKA")
	addItem(mfString, trayMenuToggleExpand, "Expandir / Colapsar Dynamic Island")
	addItem(mfSep, 0, "")
	addItem(autoFlags, trayMenuAutoStart, "Iniciar con Windows")
	addItem(mfString, trayMenuRestartCore, "Reiniciar MEKA Core")
	addItem(mfString, trayMenuOpenLogs, "Abrir carpeta de logs")
	addItem(mfSep, 0, "")
	addItem(mfString, trayMenuExit, "Salir de MEKA")

	var pt point
	if procAvailable(procGetCursorPos) {
		_, _, _ = procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	}
	if procAvailable(procSetForegroundWindow) {
		_, _, _ = procSetForegroundWindow.Call(t.hwnd)
	}

	cmdID, _, _ := procTrackPopupMenu.Call(
		hMenu,
		tpmRightButton|tpmBottomAlign|tpmReturnCmd,
		uintptr(pt.X),
		uintptr(pt.Y),
		0,
		t.hwnd,
		0,
	)
	if procAvailable(procPostMessageW) {
		_, _, _ = procPostMessageW.Call(t.hwnd, wmNull, 0, 0)
	}

	switch cmdID {
	case trayMenuToggleVisibility:
		if t.actions.OnToggleVisibility != nil {
			go func() { defer recoverAndLog("tray-toggle-visibility"); t.actions.OnToggleVisibility() }()
		}
	case trayMenuShowCenter:
		if t.actions.OnShowCenter != nil {
			go func() { defer recoverAndLog("tray-show"); t.actions.OnShowCenter() }()
		}
	case trayMenuToggleExpand:
		if t.actions.OnToggleExpand != nil {
			go func() { defer recoverAndLog("tray-expand"); t.actions.OnToggleExpand() }()
		}
	case trayMenuAutoStart:
		if t.actions.OnToggleAuto != nil {
			go func() {
				defer recoverAndLog("tray-autostart")
				t.actions.OnToggleAuto()
			}()
		}
	case trayMenuRestartCore:
		if t.actions.OnRestartCore != nil {
			go func() { defer recoverAndLog("tray-restart-core"); t.actions.OnRestartCore() }()
		}
	case trayMenuOpenLogs:
		if t.actions.OnOpenLogs != nil {
			go func() { defer recoverAndLog("tray-open-logs"); t.actions.OnOpenLogs() }()
		}
	case trayMenuExit:
		if t.actions.OnExit != nil {
			go func() { defer recoverAndLog("tray-exit"); t.actions.OnExit("menu-tray") }()
		}
	}
}

func showTrayBalloon(title, body string) {
	activeTrayMu.RLock()
	ctrl := activeTray
	activeTrayMu.RUnlock()
	if ctrl != nil {
		ctrl.showBalloon(title, body)
	}
}

func ensureTrayIconPresent() {
	activeTrayMu.RLock()
	ctrl := activeTray
	activeTrayMu.RUnlock()
	if ctrl != nil {
		ctrl.addOrUpdateIcon(true)
	}
}

func openMekaLogsDirectory() {
	dir := filepath.Dir(resolveDesktopLogPath())
	cmd := exec.Command("explorer.exe", dir)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000,
	}
	if err := cmd.Start(); err == nil {
		go func() {
			defer recoverAndLog("reap-logs-explorer")
			_ = cmd.Wait()
		}()
	}
}
