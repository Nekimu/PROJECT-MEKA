//go:build windows

package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// --- 4. win.context ---

func stringSet(items ...string) map[string]struct{} {
	m := make(map[string]struct{}, len(items))
	for _, item := range items {
		m[item] = struct{}{}
	}
	return m
}

var (
	codingProcesses = stringSet(
		"code.exe", "code - insiders.exe", "cursor.exe", "windsurf.exe",
		"antigravity.exe", "agy.exe", "claude.exe", "claude-code.exe",
		"zed.exe", "devenv.exe", "rider64.exe", "goland64.exe",
		"pycharm64.exe", "idea64.exe", "webstorm64.exe", "clion64.exe",
		"phpstorm64.exe", "datagrip64.exe", "sublime_text.exe", "nvim.exe",
		"neovide.exe", "gvim.exe", "emacs.exe", "notepad++.exe",
		"windowsterminal.exe", "wt.exe", "powershell.exe", "pwsh.exe",
		"cmd.exe", "alacritty.exe", "wezterm-gui.exe", "mintty.exe",
		"git-bash.exe", "postman.exe", "insomnia.exe", "dbeaver.exe",
		"studio64.exe", "eclipse.exe",
	)

	meetingProcesses = stringSet(
		"zoom.exe", "teams.exe", "ms-teams.exe", "msteams.exe",
		"webex.exe", "ciscowebexstart.exe", "skype.exe",
		"obs64.exe", "obs32.exe", "loom.exe",
	)

	browserProcesses = stringSet(
		"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe",
		"opera.exe", "vivaldi.exe", "arc.exe",
	)

	mediaProcesses = stringSet(
		"vlc.exe", "mpv.exe", "mpc-hc64.exe", "mpc-hc.exe",
		"potplayermini64.exe", "potplayermini.exe", "wmplayer.exe",
		"kodi.exe", "plex.exe", "netflix.exe", "spotify.exe",
	)

	gamingProcesses = stringSet(
		"valorant.exe", "valorant-win64-shipping.exe", "league of legends.exe",
		"leagueclientux.exe", "cs2.exe", "csgo.exe", "dota2.exe", "overwatch.exe",
		"fortniteclient-win64-shipping.exe", "minecraft.exe", "genshinimpact.exe",
		"starrail.exe", "zenlesszonezero.exe", "eldenring.exe", "cyberpunk2077.exe",
		"robloxplayerbeta.exe", "gta5.exe", "r5apex.exe", "rocketleague.exe",
		"retroarch.exe", "dolphin.exe", "yuzu.exe", "ryujinx.exe", "terraria.exe",
		"stardew valley.exe", "hollow_knight.exe", "celeste.exe", "hades.exe",
		"bg3.exe", "bg3_dx11.exe", "palworld-win64-shipping.exe", "helldivers2.exe",
		"warframe.x64.exe", "destiny2.exe", "tslgame.exe", "witcher3.exe",
		"skyrimse.exe", "fallout4.exe", "factorio.exe", "rimworldwin64.exe", "osu!.exe",
	)
)

func cleanAppDisplayName(procName, windowTitle string) string {
	base := strings.TrimSpace(filepath.Base(procName))
	if base != "" && base != "." {
		ext := filepath.Ext(base)
		if strings.EqualFold(ext, ".exe") {
			base = strings.TrimSuffix(base, ext)
		}
		lowBase := strings.ToLower(base)
		if lowBase == "antigravity" || lowBase == "agy" {
			return "Antigravity"
		}
		if base != "" {
			return base
		}
	}
	title := strings.TrimSpace(windowTitle)
	if title != "" {
		return title
	}
	return "Windows"
}

func containsAny(haystack string, needles ...string) bool {
	for _, n := range needles {
		if strings.Contains(haystack, n) {
			return true
		}
	}
	return false
}

func classifyForegroundContext(procName, windowTitle string, quns uint32) (mode string, app string) {
	app = cleanAppDisplayName(procName, windowTitle)
	p := strings.ToLower(strings.TrimSpace(filepath.Base(procName)))
	t := strings.ToLower(strings.TrimSpace(windowTitle))
	isFullscreen := quns == qunsRunningD3DFullScreen || quns == qunsBusy

	// 1. Reuniones / llamadas
	if _, ok := meetingProcesses[p]; ok {
		return "meeting", app
	}
	if strings.HasPrefix(p, "discord") && containsAny(t, "voice", "call", "llamada", "voz", "huddle", "meeting") {
		return "meeting", app
	}
	if strings.HasPrefix(p, "slack") && containsAny(t, "huddle", "call", "llamada", "meeting") {
		return "meeting", app
	}
	if strings.HasPrefix(p, "whatsapp") && containsAny(t, "call", "llamada", "video call", "videollamada") {
		return "meeting", app
	}
	_, isBrowser := browserProcesses[p]
	if isBrowser && (strings.HasPrefix(t, "meet - ") || containsAny(t, "google meet", "meet.google.com", "zoom meeting", "microsoft teams", "teams.microsoft.com", "teams.live.com", "reunión de teams", "jitsi", "webex", "slack huddle")) {
		return "meeting", app
	}

	// 2. Desarrollo / programación
	if _, ok := codingProcesses[p]; ok {
		if (p == "electron.exe" || p == "code.exe" || p == "code - insiders.exe") && strings.Contains(t, "antigravity") {
			return "coding", "Antigravity"
		}
		return "coding", app
	}
	if isBrowser && containsAny(t, "vscode.dev", "github.dev", "codespaces", "idx.google.com", "antigravity", "visual studio code", "stackblitz", "codesandbox") {
		if strings.Contains(t, "antigravity") {
			return "coding", "Antigravity"
		}
		return "coding", app
	}

	// 3. Multimedia a pantalla completa
	_, isMedia := mediaProcesses[p]
	if isFullscreen && (isMedia || isBrowser || (p == "applicationframehost.exe" && containsAny(t, "netflix", "prime video", "disney", "youtube", "crunchyroll", "twitch", "películas", "movies"))) {
		return "media_fullscreen", app
	}

	// 4. Juegos
	if _, ok := gamingProcesses[p]; ok {
		return "gaming", app
	}
	if strings.HasSuffix(p, "-win64-shipping.exe") || (p == "javaw.exe" && strings.Contains(t, "minecraft")) {
		return "gaming", app
	}
	if quns == qunsRunningD3DFullScreen {
		return "gaming", app
	}

	return "normal", app
}

type contextDebounce struct {
	pendingMode  string
	pendingApp   string
	pendingCount int
	emittedMode  string
	emittedApp   string
}

func newContextDebounce() *contextDebounce {
	return &contextDebounce{emittedMode: "normal"}
}

func (c *contextDebounce) update(mode, app string) (winContextData, bool) {
	if mode == c.pendingMode && app == c.pendingApp {
		c.pendingCount++
	} else {
		c.pendingMode = mode
		c.pendingApp = app
		c.pendingCount = 1
	}

	// Requiere 2 lecturas consecutivas (~1.5s-3s) para evitar ruido al hacer Alt+Tab rápido.
	if c.pendingCount < 2 {
		return winContextData{}, false
	}

	if mode == "normal" && c.emittedMode == "normal" {
		return winContextData{}, false
	}
	if mode == c.emittedMode && app == c.emittedApp {
		return winContextData{}, false
	}

	c.emittedMode = mode
	c.emittedApp = app
	return winContextData{Mode: mode, App: app}, true
}

func isIDEOrCodingExemption(procName, windowTitle string) bool {
	p := strings.ToLower(strings.TrimSpace(filepath.Base(procName)))
	if _, ok := codingProcesses[p]; ok {
		return true
	}
	if _, isBrowser := browserProcesses[p]; isBrowser {
		t := strings.ToLower(strings.TrimSpace(windowTitle))
		if containsAny(t, "vscode.dev", "github.dev", "codespaces", "idx.google.com", "antigravity", "claude code", "stackblitz", "codesandbox") {
			return true
		}
	}
	return false
}

func isShellOrDesktopClass(className string) bool {
	switch strings.ToLower(strings.TrimSpace(className)) {
	case "progman", "workerw", "shell_traywnd", "shell_secondarytraywnd", "multitaskingviewframe", "foregroundstaging":
		return true
	default:
		return false
	}
}

func isWindowCoveringFullMonitor(win, mon, work winRect, style uintptr, className string) bool {
	if mon.Right <= mon.Left || mon.Bottom <= mon.Top {
		return false
	}
	if isShellOrDesktopClass(className) {
		return false
	}
	coversMonitor := win.Left <= mon.Left && win.Top <= mon.Top && win.Right >= mon.Right && win.Bottom >= mon.Bottom
	if !coversMonitor {
		return false
	}
	// Con barra de tareas visible, una ventana maximizada con barra de título nunca es fullscreen
	// aunque sus bordes invisibles DWM (-8px) alcancen el borde izquierdo/superior.
	taskbarAutoHidden := (mon.Right-mon.Left)-(work.Right-work.Left) < 16 && (mon.Bottom-mon.Top)-(work.Bottom-work.Top) < 16
	if (style&wsMaximize) != 0 && (style&wsCaption) == wsCaption {
		if taskbarAutoHidden || win.Bottom <= work.Bottom+8 {
			return false
		}
	}
	return true
}

func shouldAutoHideIslandForForeground(procName, windowTitle, className string, win, mon, work winRect, style uintptr, quns uint32, sameMonitor bool) bool {
	if !sameMonitor || isShellOrDesktopClass(className) {
		return false
	}
	if isIDEOrCodingExemption(procName, windowTitle) {
		return false
	}
	if quns == qunsRunningD3DFullScreen {
		return true
	}
	return isWindowCoveringFullMonitor(win, mon, work, style, className)
}

type foregroundSnapshot struct {
	fgHwnd           uintptr
	mode             string
	app              string
	autoHide         bool
	sameProcessOrOwn bool
	ok               bool
}

type foregroundScratch struct {
	procBuf  [260]uint16
	titleBuf [260]uint16
	classBuf [128]uint16
}

func inspectForegroundContext(ownPID uint32, ownHwnd uintptr) foregroundSnapshot {
	var scratch foregroundScratch
	return inspectForegroundContextWithScratch(ownPID, ownHwnd, &scratch)
}

func inspectForegroundContextWithScratch(ownPID uint32, ownHwnd uintptr, scratch *foregroundScratch) foregroundSnapshot {
	if scratch == nil {
		scratch = &foregroundScratch{}
	}
	if !procAvailable(procGetForegroundWindow) || !procAvailable(procGetWindowThreadProcessId) {
		return foregroundSnapshot{}
	}
	fgHwnd, _, _ := procGetForegroundWindow.Call()
	if fgHwnd == 0 || (ownHwnd != 0 && fgHwnd == ownHwnd) {
		return foregroundSnapshot{fgHwnd: fgHwnd, sameProcessOrOwn: true}
	}

	var pid uint32
	_, _, _ = procGetWindowThreadProcessId.Call(fgHwnd, uintptr(unsafe.Pointer(&pid)))
	if pid == 0 || pid == ownPID {
		return foregroundSnapshot{fgHwnd: fgHwnd, sameProcessOrOwn: true}
	}

	var procName string
	if procAvailable(procOpenProcess) && procAvailable(procQueryFullProcessImageNameW) {
		hProc, _, _ := procOpenProcess.Call(processQueryLimitedInformation, 0, uintptr(pid))
		if hProc != 0 {
			size := uint32(len(scratch.procBuf))
			ret, _, _ := procQueryFullProcessImageNameW.Call(
				hProc,
				0,
				uintptr(unsafe.Pointer(&scratch.procBuf[0])),
				uintptr(unsafe.Pointer(&size)),
			)
			_, _, _ = procCloseHandle.Call(hProc)
			if ret != 0 && size > 0 && int(size) <= len(scratch.procBuf) {
				procName = filepath.Base(syscall.UTF16ToString(scratch.procBuf[:size]))
			}
		}
	}

	var title string
	if procAvailable(procGetWindowTextW) {
		n, _, _ := procGetWindowTextW.Call(fgHwnd, uintptr(unsafe.Pointer(&scratch.titleBuf[0])), uintptr(len(scratch.titleBuf)))
		if n > 0 && int(n) < len(scratch.titleBuf) {
			title = syscall.UTF16ToString(scratch.titleBuf[:n])
		}
	}

	var className string
	if procAvailable(procGetClassNameW) {
		n, _, _ := procGetClassNameW.Call(fgHwnd, uintptr(unsafe.Pointer(&scratch.classBuf[0])), uintptr(len(scratch.classBuf)))
		if n > 0 && int(n) < len(scratch.classBuf) {
			className = syscall.UTF16ToString(scratch.classBuf[:n])
		}
	}

	var iconic bool
	if procAvailable(procIsIconic) {
		ret, _, _ := procIsIconic.Call(fgHwnd)
		iconic = ret != 0
	}

	var quns uint32
	if procAvailable(procSHQueryUserNotificationState) {
		hr, _, _ := procSHQueryUserNotificationState.Call(uintptr(unsafe.Pointer(&quns)))
		if int32(hr) < 0 {
			quns = 0
		}
	}

	var autoHide bool
	if !iconic && procAvailable(procGetWindowRect) && procAvailable(procMonitorFromWindow) && procAvailable(procGetMonitorInfoW) {
		var win winRect
		rRect := uintptr(0)
		if procAvailable(procDwmGetWindowAttribute) {
			const dwmwaExtendedFrameBounds = 9
			hr, _, _ := procDwmGetWindowAttribute.Call(fgHwnd, dwmwaExtendedFrameBounds, uintptr(unsafe.Pointer(&win)), unsafe.Sizeof(win))
			if int32(hr) >= 0 && (win.Right-win.Left) > 0 && (win.Bottom-win.Top) > 0 {
				rRect = 1
			}
		}
		if rRect == 0 {
			rRect, _, _ = procGetWindowRect.Call(fgHwnd, uintptr(unsafe.Pointer(&win)))
		}
		fgMon, _, _ := procMonitorFromWindow.Call(fgHwnd, monitorDefaultToNearest)
		if rRect != 0 && fgMon != 0 {
			var mi monitorInfo
			mi.cbSize = uint32(unsafe.Sizeof(mi))
			rMon, _, _ := procGetMonitorInfoW.Call(fgMon, uintptr(unsafe.Pointer(&mi)))
			if rMon != 0 {
				sameMonitor := true
				if ownHwnd != 0 {
					ownerMon, _, _ := procMonitorFromWindow.Call(ownHwnd, monitorDefaultToNearest)
					if ownerMon != 0 {
						sameMonitor = fgMon == ownerMon
					}
				}
				style, _, _ := procGetWindowLongPtrW.Call(fgHwnd, gwlStyle)
				autoHide = shouldAutoHideIslandForForeground(
					procName, title, className, win, mi.rcMonitor, mi.rcWork, style, quns, sameMonitor,
				)
			}
		}
	}

	m, a := classifyForegroundContext(procName, title, quns)
	return foregroundSnapshot{
		fgHwnd:   fgHwnd,
		mode:     m,
		app:      a,
		autoHide: autoHide,
		ok:       true,
	}
}

func readForegroundContext(ownPID uint32, ownHwnd uintptr) (mode string, app string, ok bool) {
	snap := inspectForegroundContext(ownPID, ownHwnd)
	return snap.mode, snap.app, snap.ok
}

func nextContextPollInterval(visible, autoHidden bool, steadyTicks int) time.Duration {
	if !visible && !autoHidden {
		return contextHiddenPollInterval
	}
	if steadyTicks >= 4 {
		return contextSteadyPollInterval
	}
	return contextPollInterval
}

func runContextMonitor(ctx context.Context, emit func(string, any), ownerHwnd uintptr, onFullscreen func(bool), onTopmost ...func()) {
	ownPID := uint32(os.Getpid())
	tracker := newContextDebounce()
	var scratch foregroundScratch
	var prevHwnd uintptr
	steadyTicks := 0
	var topmostFn func()
	if len(onTopmost) > 0 {
		topmostFn = onTopmost[0]
	}

	timer := time.NewTimer(nextContextPollInterval(islandVisible.Load(), fullscreenAutoHidden.Load(), steadyTicks))
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			vis := islandVisible.Load()
			autoHid := fullscreenAutoHidden.Load()
			if !vis && !autoHid {
				steadyTicks = 0
				timer.Reset(nextContextPollInterval(false, false, 0))
				continue
			}
			if !autoHid && steadyTicks >= 2 && steadyTicks%3 != 0 && prevHwnd != 0 && procAvailable(procGetForegroundWindow) {
				fgNow, _, _ := procGetForegroundWindow.Call()
				if fgNow == prevHwnd {
					steadyTicks++
					timer.Reset(nextContextPollInterval(vis, autoHid, steadyTicks))
					continue
				}
			}

			snap := inspectForegroundContextWithScratch(ownPID, ownerHwnd, &scratch)
			if snap.sameProcessOrOwn || !snap.ok {
				steadyTicks++
				timer.Reset(nextContextPollInterval(vis, autoHid, steadyTicks))
				continue
			}

			fgChanged := snap.fgHwnd != prevHwnd
			if !fgChanged {
				steadyTicks++
			} else {
				prevHwnd = snap.fgHwnd
				steadyTicks = 0
			}

			currentForegroundHwnd.Store(snap.fgHwnd)
			if override := fullscreenOverrideHwnd.Load(); override != 0 && snap.fgHwnd != override {
				fullscreenOverrideHwnd.Store(0)
			}

			effectiveAutoHide := snap.autoHide && snap.fgHwnd != fullscreenOverrideHwnd.Load()
			if effectiveAutoHide {
				if !fullscreenAutoHidden.Load() && !manualHidden.Load() {
					fullscreenAutoHidden.Store(true)
					steadyTicks = 0
					if onFullscreen != nil {
						onFullscreen(false)
					}
				}
			} else if fullscreenAutoHidden.Load() {
				fullscreenAutoHidden.Store(false)
				steadyTicks = 0
				if !manualHidden.Load() && onFullscreen != nil {
					onFullscreen(true)
				}
			}

			if islandVisible.Load() {
				if fgChanged {
					if topmostFn != nil {
						topmostFn()
					} else if ownerHwnd != 0 && procAvailable(procSetWindowPos) {
						_, _, _ = procSetWindowPos.Call(ownerHwnd, hwndTopmost, 0, 0, 0, 0, swpNoMove|swpNoSize|swpNoActivate)
					}
				}
				if evt, emitNow := tracker.update(snap.mode, snap.app); emitNow {
					steadyTicks = 0
					emit("win.context", evt)
				}
			}
			timer.Reset(nextContextPollInterval(islandVisible.Load(), fullscreenAutoHidden.Load(), steadyTicks))
		}
	}
}
