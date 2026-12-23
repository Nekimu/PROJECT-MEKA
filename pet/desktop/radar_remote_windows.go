//go:build windows

package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"unsafe"
)

var (
	radarBareSheetIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{20,}$`)
	radarSheetPathIDRe = regexp.MustCompile(`/spreadsheets/d/([A-Za-z0-9_-]+)`)
)

func isLoopbackHTTPHost(host string) bool {
	h := host
	if stripped, _, err := net.SplitHostPort(host); err == nil {
		h = stripped
	}
	h = strings.ToLower(strings.TrimSpace(h))
	return h == "127.0.0.1" || h == "localhost" || h == "::1"
}

// normalizeRadarSheetCSVURL turns a Google Sheets URL, export CSV URL, or bare sheet ID
// into a read-only CSV export URL. Only HTTPS URLs (plus localhost HTTP for tests) are accepted.
func normalizeRadarSheetCSVURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if radarBareSheetIDRe.MatchString(trimmed) {
		return "https://docs.google.com/spreadsheets/d/" + trimmed + "/export?format=csv"
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme == "http" && isLoopbackHTTPHost(parsed.Host) {
		return parsed.String()
	}
	if scheme != "https" {
		return ""
	}
	if strings.EqualFold(parsed.Hostname(), "docs.google.com") {
		if m := radarSheetPathIDRe.FindStringSubmatch(parsed.Path); len(m) == 2 {
			gid := strings.TrimSpace(parsed.Query().Get("gid"))
			csvURL := "https://docs.google.com/spreadsheets/d/" + m[1] + "/export?format=csv"
			if gid != "" {
				csvURL += "&gid=" + url.QueryEscape(gid)
			}
			return csvURL
		}
	}
	return ""
}

func readSheetURLFromFile(path string) string {
	if strings.TrimSpace(path) == "" {
		return ""
	}
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, radarMaxSheetConfigBytes))
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimSpace(strings.TrimPrefix(line, "\xEF\xBB\xBF"))
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if normalized := normalizeRadarSheetCSVURL(line); normalized != "" {
			return normalized
		}
	}
	return ""
}

// resolveRadarSheetCSVURL resolves the Google Sheets CSV export URL in priority order:
// 1) --radar-sheet-url flag
// 2) MEKA_RADAR_SHEET_URL env var
// 3) <radarDir>/radar-sheet.txt
// 4) %LOCALAPPDATA%/MEKA/radar_sheet.txt
func resolveRadarSheetCSVURL(explicit, radarDir string) string {
	if u := normalizeRadarSheetCSVURL(explicit); u != "" {
		return u
	}
	if u := normalizeRadarSheetCSVURL(os.Getenv("MEKA_RADAR_SHEET_URL")); u != "" {
		return u
	}
	if radarDir != "" {
		if u := readSheetURLFromFile(filepath.Join(radarDir, "radar-sheet.txt")); u != "" {
			return u
		}
	}
	if base, err := resolveLocalAppDataBase(); err == nil {
		if u := readSheetURLFromFile(filepath.Join(base, "MEKA", "radar_sheet.txt")); u != "" {
			return u
		}
	}
	return ""
}

func findRadarGsheetPath(radarDir string) string {
	if strings.TrimSpace(radarDir) == "" {
		return ""
	}
	preferred := filepath.Join(radarDir, "Radar_Novedades_DB.gsheet")
	if _, err := os.Stat(preferred); err == nil {
		return preferred
	}
	matches, err := filepath.Glob(filepath.Join(radarDir, "*.gsheet"))
	if err == nil && len(matches) > 0 {
		return matches[0]
	}
	return ""
}

func writeRadarDataFileAtomic(path string, content []byte) error {
	if strings.TrimSpace(path) == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, content, 0o644); err == nil {
		if renameErr := os.Rename(tmp, path); renameErr == nil {
			return nil
		}
		_ = os.Remove(tmp)
	}
	// Google Drive virtual FS fallback if atomic rename is rejected across handles.
	return os.WriteFile(path, content, 0o644)
}

// CheckSheetOnce fetches the shared Google Sheet CSV export (with ETag + SHA-256 deduplication),
// rejects non-CSV/HTML redirects, evaluates rules, emits alerts, and keeps local js/data.js synced.
func (e *RadarEngine) CheckSheetOnce(ctx context.Context) error {
	if ctx != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	if strings.TrimSpace(e.sheetCSVURL) == "" || e.IsPaused() {
		return nil
	}

	reqCtx := ctx
	if reqCtx == nil {
		reqCtx = context.Background()
	}
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, e.sheetCSVURL, nil)
	if err != nil {
		return fmt.Errorf("build sheet request: %w", err)
	}
	req.Header.Set("User-Agent", "MEKA-Radar/1.0")
	req.Header.Set("Accept", "text/csv,text/plain;q=0.9,*/*;q=0.5")

	e.mu.Lock()
	etag := e.lastETag
	e.mu.Unlock()
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}

	client := e.httpClient
	if client == nil {
		client = &http.Client{Timeout: radarHTTPTimeout}
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("fetch radar sheet csv: %w", err)
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode == http.StatusNotModified {
		return nil
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("radar sheet csv unexpected status %d", resp.StatusCode)
	}
	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/html") {
		return errors.New("radar sheet returned HTML instead of CSV (check link sharing)")
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, radarMaxCSVBytes))
	if err != nil {
		return fmt.Errorf("read radar sheet csv: %w", err)
	}

	hash := sha256.Sum256(body)
	newETag := strings.TrimSpace(resp.Header.Get("ETag"))

	e.mu.Lock()
	sameHash := e.hasCSVHash && hash == e.lastCSVHash && e.state.Initialized
	if newETag != "" {
		e.lastETag = newETag
	}
	e.mu.Unlock()
	if sameHash {
		return nil
	}

	now := e.nowFn()
	data, err := ParseRadarCSV(body, now)
	if err != nil {
		return err
	}

	e.mu.Lock()
	e.lastCSVHash = hash
	e.hasCSVHash = true
	e.mu.Unlock()

	e.updateCache(data, now)
	if err := e.evaluateAndEmit(ctx, data); err != nil {
		return err
	}

	e.mu.Lock()
	syncDataJS := e.syncDataJS
	dataPath := e.dataPath
	e.mu.Unlock()

	if syncDataJS && dataPath != "" {
		meta := loadRadarFranchiseMetaForDir(filepath.Dir(filepath.Dir(dataPath)))
		if formatted, fmtErr := FormatRadarDataJSWithMeta(data, meta); fmtErr == nil {
			if writeErr := writeRadarDataFileAtomic(dataPath, formatted); writeErr != nil {
				logDesktopEvent("WARN", "radar", fmt.Sprintf("No se pudo actualizar js/data.js local: %v", writeErr))
			}
		}
	}
	return nil
}

// watchRadarDirNotifications uses Win32 FindFirstChangeNotificationW on a directory
// and signals changeCh whenever a write, size, or filename change occurs.
func watchRadarDirNotifications(ctx context.Context, dir string, changeCh chan<- struct{}) {
	if !procAvailable(procFindFirstChangeNotificationW) ||
		!procAvailable(procFindNextChangeNotification) ||
		!procAvailable(procFindCloseChangeNotification) ||
		!procAvailable(procWaitForSingleObject) {
		return
	}

	dirPtr, err := syscall.UTF16PtrFromString(dir)
	if err != nil {
		return
	}
	const filter = uintptr(fileNotifyChangeLastWrite | fileNotifyChangeSize | fileNotifyChangeFileName)
	handle, _, _ := procFindFirstChangeNotificationW.Call(uintptr(unsafe.Pointer(dirPtr)), 0, filter)
	if handle == 0 || handle == radarInvalidHandleValue {
		return
	}
	defer procFindCloseChangeNotification.Call(handle)

	for {
		if ctx.Err() != nil {
			return
		}
		// 1s wait slice so ctx cancellation exits promptly without leaking the handle.
		res, _, _ := procWaitForSingleObject.Call(handle, 1000)
		if res == radarWaitObject0 {
			select {
			case changeCh <- struct{}{}:
			default:
			}
			ok, _, _ := procFindNextChangeNotification.Call(handle)
			if ok == 0 {
				return
			}
		}
	}
}
