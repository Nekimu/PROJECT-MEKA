//go:build windows

package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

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

func resolveAppIconPathIfAny(webDir string) string {
	return resolveAppIconPath(webDir)
}

func computeWebViewCacheStamp(webDir string) string {
	h := sha256.New()
	wrote := false
	if exe, err := os.Executable(); err == nil {
		if info, sErr := os.Stat(exe); sErr == nil {
			fmt.Fprintf(h, "exe:%d:%d\n", info.Size(), info.ModTime().UnixNano())
			wrote = true
		}
	}
	if strings.TrimSpace(webDir) != "" {
		_ = filepath.WalkDir(webDir, func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return nil
			}
			ext := strings.ToLower(filepath.Ext(d.Name()))
			if ext != ".html" && ext != ".css" && ext != ".js" && ext != ".webp" {
				return nil
			}
			rel, relErr := filepath.Rel(webDir, path)
			if relErr != nil {
				return nil
			}
			info, infoErr := d.Info()
			if infoErr != nil {
				return nil
			}
			fmt.Fprintf(h, "%s:%d:%d\n", filepath.ToSlash(rel), info.Size(), info.ModTime().UnixNano())
			wrote = true
			return nil
		})
	}
	if !wrote {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))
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
	// Solo purga Caché/Code Cache cuando cambia el binario o algún asset web
	_ = os.RemoveAll(filepath.Join(dataPath, "EBWebView", "Default", "Cache"))
	_ = os.RemoveAll(filepath.Join(dataPath, "EBWebView", "Default", "Code Cache"))
	_ = os.WriteFile(stampPath, []byte(currentStamp+"\n"), 0644)
}
