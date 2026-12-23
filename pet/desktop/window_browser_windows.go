//go:build windows

package main

import (
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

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

func launchValidatedBrowserURL(cleaned string) bool {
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

func openExternalURL(rawURL string) bool {
	cleaned, ok := isAllowedExternalURL(rawURL)
	if !ok {
		return false
	}
	return launchValidatedBrowserURL(cleaned)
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
		var procBuf [512]uint16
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
			procName := strings.ToLower(getWindowProcessBaseNameWithBuf(w, procBuf[:]))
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

func getWindowProcessBaseNameWithBuf(w uintptr, buf []uint16) string {
	if len(buf) == 0 || !procAvailable(procGetWindowThreadProcessId) || !procAvailable(procOpenProcess) || !procAvailable(procQueryFullProcessImageNameW) {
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
