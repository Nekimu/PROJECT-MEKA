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
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"
	"unsafe"
)

const (
	radarAppName              = "Radar de Novedades"
	radarEventName            = "radar.alert"
	radarDefaultAccentColor   = "#0071E3"
	radarMaxRecentAlerts      = 8
	radarWatchDebounceDelay   = 1500 * time.Millisecond
	radarFallbackPollInterval = 20 * time.Second
	radarRemoteSafetyInterval = 5 * time.Minute
	radarRolloverPollInterval = 1 * time.Minute
	radarHTTPTimeout          = 8 * time.Second
	radarMaxCSVBytes          = 4 << 20 // 4 MiB safety cap
	radarMaxSheetConfigBytes  = 64 << 10

	fileNotifyChangeFileName  = 0x00000001
	fileNotifyChangeSize      = 0x00000008
	fileNotifyChangeLastWrite = 0x00000010
	radarWaitObject0          = 0x00000000
	radarInvalidHandleValue   = ^uintptr(0)
)

var (
	procFindFirstChangeNotificationW = kernel32.NewProc("FindFirstChangeNotificationW")
	procFindNextChangeNotification   = kernel32.NewProc("FindNextChangeNotification")
	procFindCloseChangeNotification  = kernel32.NewProc("FindCloseChangeNotification")
	procGetLogicalDrives             = kernel32.NewProc("GetLogicalDrives")
)

// RadarAlertPayload matches the enriched MEKA radar.alert event contract.
type RadarAlertPayload struct {
	ID          string   `json:"id"`
	App         string   `json:"app"`
	Source      string   `json:"source,omitempty"`
	Franchise   string   `json:"franchise,omitempty"`
	Category    string   `json:"category,omitempty"`
	CategoryKey string   `json:"category_key,omitempty"`
	Tags        []string `json:"tags,omitempty"`
	Title       string   `json:"title"`
	Summary     string   `json:"summary,omitempty"`
	Badge       string   `json:"badge,omitempty"`
	Kind        string   `json:"kind,omitempty"`
	StartDate   string   `json:"start_date,omitempty"`
	EndDate     string   `json:"end_date,omitempty"`
	EventTime   string   `json:"event_time,omitempty"`
	Color       string   `json:"color,omitempty"`
	URL         string   `json:"url,omitempty"`
}

func regularFileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func radarFilePathToURL(localPath string) string {
	trimmed := strings.TrimSpace(localPath)
	if trimmed == "" {
		return ""
	}
	abs := trimmed
	if a, err := filepath.Abs(trimmed); err == nil {
		abs = a
	}
	if strings.HasPrefix(abs, `\\`) {
		return ""
	}
	slashed := strings.TrimLeft(filepath.ToSlash(abs), "/")
	parts := strings.Split(slashed, "/")
	for i, seg := range parts {
		if i == 0 && len(seg) == 2 && seg[1] == ':' {
			// Preserve Windows drive colon (e.g. "G:")
			continue
		}
		parts[i] = url.PathEscape(seg)
	}
	return "file:///" + strings.Join(parts, "/")
}

// resolveRadarDashboardIndexPath locates <radarDir>\index.html, <radarDir>\radar-app\index.html,
// or a unique regular *.html file in <radarDir>, returning an absolute path or "" if unavailable.
func resolveRadarDashboardIndexPath(radarDir string) string {
	trimmed := strings.TrimSpace(radarDir)
	if trimmed == "" {
		return ""
	}
	abs := trimmed
	if a, err := filepath.Abs(trimmed); err == nil {
		abs = a
	}
	candidates := []string{
		filepath.Join(abs, "index.html"),
		filepath.Join(abs, "radar-app", "index.html"),
	}
	if strings.EqualFold(filepath.Base(abs), "radar-app") {
		candidates = append(candidates, filepath.Join(filepath.Dir(abs), "index.html"))
	}
	for _, c := range candidates {
		if regularFileExists(c) {
			return c
		}
	}

	entries, err := os.ReadDir(abs)
	if err != nil {
		return ""
	}
	var htmlFiles []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		if !strings.EqualFold(filepath.Ext(entry.Name()), ".html") {
			continue
		}
		full := filepath.Join(abs, entry.Name())
		if regularFileExists(full) {
			htmlFiles = append(htmlFiles, full)
		}
	}
	if len(htmlFiles) == 1 {
		return htmlFiles[0]
	}
	return ""
}

// RadarDashboardURL builds the file:///.../index.html(?event=<id>) URL with proper URL encoding.
func RadarDashboardURL(radarDir, eventID string) string {
	trimmed := strings.TrimSpace(radarDir)
	if trimmed == "" {
		return ""
	}
	indexPath := resolveRadarDashboardIndexPath(trimmed)
	if indexPath == "" {
		abs := trimmed
		if a, err := filepath.Abs(trimmed); err == nil {
			abs = a
		}
		indexPath = filepath.Join(abs, "index.html")
	}
	u := radarFilePathToURL(indexPath)
	if u == "" {
		return ""
	}
	if eventID != "" {
		u += "?event=" + url.QueryEscape(eventID)
	}
	return u
}

type radarFileSig struct {
	valid   bool
	modUnix int64
	size    int64
}

func radarFileSignature(path string) radarFileSig {
	info, err := os.Stat(path)
	if err != nil {
		return radarFileSig{}
	}
	return radarFileSig{
		valid:   true,
		modUnix: info.ModTime().UnixNano(),
		size:    info.Size(),
	}
}

func radarTruncateRunes(s string, max int) string {
	s = strings.TrimSpace(s)
	if max <= 0 || utf8.RuneCountInString(s) <= max {
		return s
	}
	runes := []rune(s)
	return strings.TrimSpace(string(runes[:max-1])) + "…"
}

func radarCleanTags(tags []string) []string {
	if len(tags) == 0 {
		return nil
	}
	out := make([]string, 0, len(tags))
	for _, t := range tags {
		trimmed := strings.TrimSpace(t)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func normalizeRadarDir(candidate string) string {
	trimmed := strings.TrimSpace(candidate)
	if trimmed == "" {
		return ""
	}
	check := func(dir string) string {
		if fileExists(filepath.Join(dir, "js", "data.js")) {
			if abs, err := filepath.Abs(dir); err == nil {
				return abs
			}
			return dir
		}
		return ""
	}
	if found := check(trimmed); found != "" {
		return found
	}
	parent := filepath.Dir(trimmed)
	if parent != "" && parent != trimmed {
		if found := check(parent); found != "" {
			return found
		}
	}
	return ""
}

func mountedWindowsDriveRoots() []string {
	if !procAvailable(procGetLogicalDrives) {
		return nil
	}
	mask, _, _ := procGetLogicalDrives.Call()
	if mask == 0 {
		return nil
	}
	roots := make([]string, 0, 8)
	// Scan C..Z (bit 2 through bit 25)
	for i := 2; i < 26; i++ {
		if mask&(1<<uint(i)) != 0 {
			drive := string(rune('A'+i)) + `:\`
			roots = append(roots, drive)
		}
	}
	return roots
}

func resolveRadarDirFromRoots(explicit, envDir string, driveRoots []string) string {
	if dir := normalizeRadarDir(explicit); dir != "" {
		return dir
	}
	if dir := normalizeRadarDir(envDir); dir != "" {
		return dir
	}

	driveFolders := []string{"Mi unidad", "My Drive"}
	for _, root := range driveRoots {
		for _, folder := range driveFolders {
			pattern := filepath.Join(root, folder, "Novedades*")
			matches, err := filepath.Glob(pattern)
			if err != nil {
				continue
			}
			for _, m := range matches {
				if dir := normalizeRadarDir(filepath.Join(m, "radar-app")); dir != "" {
					return dir
				}
				if dir := normalizeRadarDir(m); dir != "" {
					return dir
				}
			}
		}
	}
	return ""
}

var radarDriveRootsFn = mountedWindowsDriveRoots

// resolveRadarDir resolves the Radar de Novedades directory in priority order:
// 1) --radar-dir CLI flag
// 2) MEKA_RADAR_DIR env var
// 3) Auto-scan mounted Windows drives (C..Z) for *\Mi unidad\Novedades* or *\My Drive\Novedades*
func resolveRadarDir(explicit string) string {
	return resolveRadarDirFromRoots(explicit, os.Getenv("MEKA_RADAR_DIR"), radarDriveRootsFn())
}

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

var (
	activeRadarMu               sync.RWMutex
	activeRadarEngine           *RadarEngine
	activeRadarExplicitDir      string
	activeRadarExplicitHTML     string
	activeRadarExplicitSheetURL string
)

func setActiveRadarEngine(e *RadarEngine) {
	activeRadarMu.Lock()
	activeRadarEngine = e
	activeRadarMu.Unlock()
}

func getActiveRadarEngine() *RadarEngine {
	activeRadarMu.RLock()
	e := activeRadarEngine
	activeRadarMu.RUnlock()
	return e
}

func setActiveRadarExplicitConfig(dir, htmlPathOrURL, sheetURL string) {
	activeRadarMu.Lock()
	activeRadarExplicitDir = strings.TrimSpace(dir)
	activeRadarExplicitHTML = strings.TrimSpace(htmlPathOrURL)
	activeRadarExplicitSheetURL = strings.TrimSpace(sheetURL)
	activeRadarMu.Unlock()
}

func getActiveRadarExplicitConfig() (string, string, string) {
	activeRadarMu.RLock()
	dir := activeRadarExplicitDir
	htmlPathOrURL := activeRadarExplicitHTML
	sheet := activeRadarExplicitSheetURL
	activeRadarMu.RUnlock()
	return dir, htmlPathOrURL, sheet
}

// RadarEngine evaluates organic notification rules (NUEVO, HOY, MAÑANA) and emits
// native radar.alert events directly into MEKA WebView2.
type RadarEngine struct {
	mu              sync.Mutex
	radarDir        string
	dataPath        string
	gsheetPath      string
	sheetCSVURL     string
	httpClient      *http.Client
	lastCSVHash     [32]byte
	hasCSVHash      bool
	lastETag        string
	syncDataJS      bool
	statePath       string
	state           *RadarState
	migrated        bool
	emitFn          func(eventType string, data any)
	saveStateFn     func(path string, st *RadarState) error
	nowFn           func() time.Time
	lastDay          string
	cachedData       *RadarData
	cachedRecent     []RadarAlertPayload
	cachedRecentDay  string
	sessionNewAlerts []RadarAlertPayload
}

// NewRadarEngine loads (or migrates) persisted state and initializes the Radar engine.
func NewRadarEngine(radarDir, statePath, legacyStatePath string, emitFn func(string, any)) (*RadarEngine, error) {
	st, migrated, err := LoadRadarStateWithMigration(statePath, legacyStatePath)
	if err != nil {
		return nil, err
	}
	trimmedDir := strings.TrimSpace(radarDir)
	dataPath := ""
	gsheetPath := ""
	syncDataJS := false
	if trimmedDir != "" {
		dataPath = filepath.Join(trimmedDir, "js", "data.js")
		gsheetPath = findRadarGsheetPath(trimmedDir)
		syncDataJS = true
	}
	now := time.Now()
	return &RadarEngine{
		radarDir:    trimmedDir,
		dataPath:    dataPath,
		gsheetPath:  gsheetPath,
		httpClient:  &http.Client{Timeout: radarHTTPTimeout},
		syncDataJS:  syncDataJS,
		statePath:   statePath,
		state:       st,
		migrated:    migrated,
		emitFn:      emitFn,
		saveStateFn: SaveRadarState,
		nowFn:       time.Now,
		lastDay:     now.Format("2006-01-02"),
	}, nil
}

// IsPaused returns whether Radar notifications are currently paused.
func (e *RadarEngine) IsPaused() bool {
	if e == nil {
		return false
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.state == nil {
		return false
	}
	return e.state.Paused
}

// RadarDir returns the resolved Radar directory for this engine.
func (e *RadarEngine) RadarDir() string {
	if e == nil {
		return ""
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.radarDir
}

// DataPath returns the resolved js/data.js path for this engine.
func (e *RadarEngine) DataPath() string {
	if e == nil {
		return ""
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.dataPath
}

// GsheetPath returns the resolved *.gsheet path for this engine.
func (e *RadarEngine) GsheetPath() string {
	if e == nil {
		return ""
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.gsheetPath
}

// AttachRadarDirIfEmpty attaches a newly discovered Radar directory if none is currently set.
func (e *RadarEngine) AttachRadarDirIfEmpty(dir string) bool {
	if e == nil {
		return false
	}
	trimmed := strings.TrimSpace(dir)
	if trimmed == "" {
		return false
	}
	if abs, err := filepath.Abs(trimmed); err == nil {
		trimmed = abs
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if strings.TrimSpace(e.radarDir) != "" {
		return false
	}
	e.radarDir = trimmed
	e.dataPath = filepath.Join(trimmed, "js", "data.js")
	e.gsheetPath = findRadarGsheetPath(trimmed)
	e.syncDataJS = true
	return true
}

// SheetCSVURL returns the configured Google Sheets CSV export URL for this engine.
func (e *RadarEngine) SheetCSVURL() string {
	if e == nil {
		return ""
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.sheetCSVURL
}

// CachedData returns the latest parsed RadarData cached in memory, if any.
func (e *RadarEngine) CachedData() *RadarData {
	if e == nil {
		return nil
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.cachedData
}

// Evaluate applies NUEVO, HOY, and MAÑANA rules against data and returns emitted alerts
// along with a dirty flag indicating whether persistent state actually changed.
func (e *RadarEngine) Evaluate(data *RadarData, now time.Time) ([]RadarAlertPayload, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()

	if data == nil {
		return nil, false
	}

	todayStr := now.Format("2006-01-02")
	tomorrowStr := now.AddDate(0, 0, 1).Format("2006-01-02")

	allItems := make([]RadarItem, 0, len(data.Roadmap)+len(data.Activos))
	allItems = append(allItems, data.Roadmap...)
	allItems = append(allItems, data.Activos...)

	var alerts []RadarAlertPayload
	dirty := false
	wasInitialized := e.state.Initialized

	if !wasInitialized {
		for _, item := range allItems {
			if item.ID != "" {
				e.state.KnownIDs[item.ID] = true
			}
		}
		e.state.Initialized = true
		dirty = true
	} else {
		// Rule A: NUEVO (items not seen in KnownIDs)
		var newItems []RadarItem
		for _, item := range allItems {
			if item.ID == "" {
				continue
			}
			if !e.state.KnownIDs[item.ID] {
				e.state.KnownIDs[item.ID] = true
				dirty = true
				if isRadarItemExpired(item, todayStr) {
					continue
				}
				newItems = append(newItems, item)
			}
		}

		if len(newItems) == 1 {
			item := newItems[0]
			alert := e.buildItemAlertWithKind(data, item, "NUEVO", "new", formatRadarNotificationSummary(item, ""))
			alerts = append(alerts, alert)
			e.recordSessionNewAlertLocked(alert)
			if item.FechaInicio == todayStr && e.state.SentToday[item.ID] != todayStr {
				// Avoid emitting both NUEVO and HOY for the exact same brand-new item on the same sync.
				e.state.SentToday[item.ID] = todayStr
				dirty = true
			}
			if item.FechaInicio == tomorrowStr && e.state.SentTomorrow[item.ID] != tomorrowStr {
				// Avoid emitting both NUEVO and MAÑANA for the exact same brand-new item on the same sync.
				e.state.SentTomorrow[item.ID] = tomorrowStr
				dirty = true
			}
		} else if len(newItems) > 1 {
			if len(newItems) <= 3 {
				for _, item := range newItems {
					alert := e.buildItemAlertWithKind(data, item, "NUEVO", "new", formatRadarNotificationSummary(item, ""))
					alerts = append(alerts, alert)
					e.recordSessionNewAlertLocked(alert)
					if item.FechaInicio == todayStr && e.state.SentToday[item.ID] != todayStr {
						e.state.SentToday[item.ID] = todayStr
						dirty = true
					}
					if item.FechaInicio == tomorrowStr && e.state.SentTomorrow[item.ID] != tomorrowStr {
						e.state.SentTomorrow[item.ID] = tomorrowStr
						dirty = true
					}
				}
			} else {
				batch := e.buildBatchNuevoAlert(newItems, todayStr)
				alerts = append(alerts, batch)
				e.recordSessionNewAlertLocked(batch)
			}
		}
	}

	// Rule B: HOY (fechaInicio == today, once per item/day — runs even on first launch)
	for _, item := range allItems {
		if item.ID == "" || item.FechaInicio != todayStr || isRadarItemExpired(item, todayStr) {
			continue
		}
		if e.state.SentToday[item.ID] == todayStr {
			continue
		}
		alerts = append(alerts, e.buildItemAlertWithKind(data, item, "HOY", "today", formatRadarNotificationSummary(item, "")))
		e.state.SentToday[item.ID] = todayStr
		dirty = true
	}

	// Rule C: MAÑANA (fechaInicio == tomorrow ONLY when estado == "CONFIRMADO", skipped on silent first-run seeding)
	if wasInitialized {
		for _, item := range allItems {
			if item.ID == "" || item.FechaInicio != tomorrowStr || isRadarItemExpired(item, todayStr) {
				continue
			}
			if !strings.EqualFold(strings.TrimSpace(item.Estado), "CONFIRMADO") {
				continue
			}
			if e.state.SentTomorrow[item.ID] == tomorrowStr {
				continue
			}
			alerts = append(alerts, e.buildItemAlertWithKind(data, item, "MAÑANA", "upcoming", formatRadarNotificationSummary(item, "Mañana")))
			e.state.SentTomorrow[item.ID] = tomorrowStr
			dirty = true
		}
	}

	if e.state.PruneOldEntries(now) {
		dirty = true
	}
	e.cachedData = data
	e.cachedRecent = buildRadarRecentAlertsWithSession(e.radarDir, data, now, radarMaxRecentAlerts, e.sessionNewAlerts)
	e.cachedRecentDay = todayStr
	return alerts, dirty
}

var (
	radarWrappedURLRe  = regexp.MustCompile(`(?i)\(\s*(?:https?://|file:///|www\.)\S+|\[\s*(?:https?://|file:///|www\.)\S+`)
	radarTextURLRe     = regexp.MustCompile(`(?i)(?:https?://|file:///|www\.)\S+`)
	radarMultiSpaceRe  = regexp.MustCompile(`\s+`)
	radarEmptyParensRe = regexp.MustCompile(`\(\s*\)|\[\s*\]`)
	radarDupSepRe      = regexp.MustCompile(`\s*[·|]\s*(?:[·|]\s*)+`)
	radarColonSepRe    = regexp.MustCompile(`\s*[:\-–—]\s*([·|])`)
	radarLeadingSepRe  = regexp.MustCompile(`^[\s·|\-–—:,;()\[\]]+`)
	radarTrailingSepRe = regexp.MustCompile(`[\s·|\-–—:,;(\[]+$`)
)

// stripRadarTextURLs removes all URLs (http/https/file/www) and cleans dangling separators.
func stripRadarTextURLs(s string) string {
	out := strings.TrimSpace(s)
	if out == "" {
		return ""
	}
	out = radarWrappedURLRe.ReplaceAllString(out, " ")
	out = radarTextURLRe.ReplaceAllString(out, " ")
	out = radarEmptyParensRe.ReplaceAllString(out, " ")
	out = radarMultiSpaceRe.ReplaceAllString(out, " ")
	out = radarColonSepRe.ReplaceAllString(out, " $1")
	out = radarDupSepRe.ReplaceAllString(out, " · ")
	out = radarLeadingSepRe.ReplaceAllString(out, "")
	out = radarTrailingSepRe.ReplaceAllString(out, "")
	return strings.TrimSpace(out)
}

// formatRadarNotificationSummary formats a link-free notification summary containing Date + Time + Summary (capped at 1200 runes).
const radarNotificationSummaryMaxRunes = 1200

func formatRadarNotificationSummary(item RadarItem, prefix string) string {
	cleanPrefix := stripRadarTextURLs(prefix)
	datePart := stripRadarTextURLs(item.FechaTexto)
	if datePart == "" {
		fi := strings.TrimSpace(item.FechaInicio)
		ff := strings.TrimSpace(item.FechaFin)
		if fi != "" && ff != "" && ff != fi {
			datePart = fi + " – " + ff
		} else if fi != "" {
			datePart = fi
		}
	}
	timePart := stripRadarTextURLs(item.Hora)
	resumen := stripRadarTextURLs(item.Resumen)
	if resumen == "" {
		resumen = stripRadarTextURLs(item.DisponibilidadMX)
	}

	var parts []string
	if cleanPrefix != "" {
		parts = append(parts, cleanPrefix)
	}
	if datePart != "" && !strings.EqualFold(datePart, cleanPrefix) {
		parts = append(parts, datePart)
	}
	if timePart != "" {
		parts = append(parts, timePart)
	}
	if resumen != "" {
		parts = append(parts, resumen)
	}
	return radarTruncateRunes(strings.Join(parts, " · "), radarNotificationSummaryMaxRunes)
}

func inferRadarPayloadKind(badge string) string {
	switch strings.ToUpper(strings.TrimSpace(badge)) {
	case "NUEVO":
		return "new"
	case "HOY":
		return "today"
	case "ÚLTIMO DÍA", "ULTIMO DIA", "SE VA PRONTO":
		return "ending_soon"
	case "MAÑANA", "PRÓXIMO", "PROXIMO":
		return "upcoming"
	default:
		return ""
	}
}

func isRadarItemExpired(item RadarItem, todayStr string) bool {
	if todayStr == "" {
		todayStr = time.Now().Format("2006-01-02")
	}
	switch strings.ToUpper(strings.TrimSpace(item.Estado)) {
	case "FINALIZADO", "TERMINADO", "PASADO", "CANCELADO", "EXPIRADO", "ARCHIVADO":
		return true
	}
	fi := strings.TrimSpace(item.FechaInicio)
	ff := strings.TrimSpace(item.FechaFin)
	if ff != "" {
		return ff < todayStr
	}
	if fi != "" && fi < todayStr {
		return true
	}
	return false
}

func isRadarAlertExpired(alert RadarAlertPayload, todayStr string) bool {
	if todayStr == "" {
		todayStr = time.Now().Format("2006-01-02")
	}
	endDate := strings.TrimSpace(alert.EndDate)
	startDate := strings.TrimSpace(alert.StartDate)
	if endDate != "" {
		return endDate < todayStr
	}
	if startDate != "" && startDate < todayStr {
		return true
	}
	return false
}

func (e *RadarEngine) recordSessionNewAlertLocked(alert RadarAlertPayload) {
	if e == nil || strings.TrimSpace(alert.ID) == "" && strings.TrimSpace(alert.Title) == "" {
		return
	}
	filtered := make([]RadarAlertPayload, 0, len(e.sessionNewAlerts)+1)
	filtered = append(filtered, alert)
	for _, existing := range e.sessionNewAlerts {
		if alert.ID != "" && strings.EqualFold(existing.ID, alert.ID) {
			continue
		}
		if alert.ID == "" && strings.EqualFold(existing.Title, alert.Title) {
			continue
		}
		filtered = append(filtered, existing)
		if len(filtered) >= 10 {
			break
		}
	}
	e.sessionNewAlerts = filtered
}

func buildRadarItemPayload(radarDir string, data *RadarData, item RadarItem, badge, rawSummary string) RadarAlertPayload {
	return buildRadarItemPayloadWithKind(radarDir, data, item, badge, inferRadarPayloadKind(badge), rawSummary)
}

func buildRadarItemPayloadWithKind(radarDir string, data *RadarData, item RadarItem, badge, kind, rawSummary string) RadarAlertPayload {
	catKey := strings.TrimSpace(item.Categoria)
	catLabel := catKey
	catColor := radarDefaultAccentColor
	if data != nil && data.Categories != nil {
		if cat, ok := data.Categories[item.Categoria]; ok {
			if cat.Label != "" {
				catLabel = cat.Label
			}
			if cat.Color != "" {
				catColor = cat.Color
			}
		}
	}

	summary := stripRadarTextURLs(rawSummary)
	if summary == "" {
		summary = stripRadarTextURLs(item.DisponibilidadMX)
	}
	summary = radarTruncateRunes(summary, radarNotificationSummaryMaxRunes)

	return RadarAlertPayload{
		ID:          item.ID,
		App:         radarAppName,
		Source:      strings.TrimSpace(item.Fuente),
		Franchise:   strings.TrimSpace(item.Franquicia),
		Category:    catLabel,
		CategoryKey: catKey,
		Tags:        radarCleanTags(item.Etiquetas),
		Title:       stripRadarTextURLs(item.Titulo),
		Summary:     summary,
		Badge:       badge,
		Kind:        kind,
		StartDate:   strings.TrimSpace(item.FechaInicio),
		EndDate:     strings.TrimSpace(item.FechaFin),
		EventTime:   strings.TrimSpace(item.Hora),
		Color:       catColor,
		URL:         "",
	}
}

func (e *RadarEngine) buildItemAlert(data *RadarData, item RadarItem, badge, rawSummary string) RadarAlertPayload {
	return buildRadarItemPayload(e.radarDir, data, item, badge, rawSummary)
}

func (e *RadarEngine) buildItemAlertWithKind(data *RadarData, item RadarItem, badge, kind, rawSummary string) RadarAlertPayload {
	return buildRadarItemPayloadWithKind(e.radarDir, data, item, badge, kind, rawSummary)
}

func radarItemDedupKey(item RadarItem) string {
	if id := strings.ToLower(strings.TrimSpace(item.ID)); id != "" {
		return "id:" + id
	}
	if title := strings.ToLower(strings.TrimSpace(item.Titulo)); title != "" {
		return "t:" + title
	}
	return ""
}

func radarPayloadDedupKey(p RadarAlertPayload) string {
	if id := strings.ToLower(strings.TrimSpace(p.ID)); id != "" {
		return "id:" + id
	}
	if title := strings.ToLower(strings.TrimSpace(p.Title)); title != "" {
		return "t:" + title
	}
	return ""
}

// buildRadarRecentAlerts selects up to maxItems Radar payloads for session startup without
// flooding or reviving expired items: HOY -> Se van pronto (<= +2d) -> Próximos (<= +3d).
func buildRadarRecentAlerts(radarDir string, data *RadarData, now time.Time, maxItems int) []RadarAlertPayload {
	return buildRadarRecentAlertsWithSession(radarDir, data, now, maxItems, nil)
}

// buildRadarRecentAlertsWithSession prioritizes live session NUEVO alerts alongside HOY,
// ending-soon (<= 2d), and imminent upcoming (<= 3d) non-expired Radar items.
func buildRadarRecentAlertsWithSession(radarDir string, data *RadarData, now time.Time, maxItems int, sessionNew []RadarAlertPayload) []RadarAlertPayload {
	if maxItems <= 0 {
		maxItems = radarMaxRecentAlerts
	}
	if now.IsZero() {
		now = time.Now()
	}

	todayStr := now.Format("2006-01-02")
	tomorrowStr := now.AddDate(0, 0, 1).Format("2006-01-02")
	endingSoonLimit := now.AddDate(0, 0, 2).Format("2006-01-02")
	upcomingLimit := now.AddDate(0, 0, 3).Format("2006-01-02")

	out := make([]RadarAlertPayload, 0, maxItems)
	seen := make(map[string]bool, maxItems*2)

	addPayload := func(p RadarAlertPayload) {
		if len(out) >= maxItems {
			return
		}
		key := radarPayloadDedupKey(p)
		if key == "" || seen[key] {
			return
		}
		seen[key] = true
		out = append(out, p)
	}

	// 1. Live session NUEVO alerts added during the current session (still valid/unexpired)
	for _, s := range sessionNew {
		if len(out) >= maxItems {
			break
		}
		if isRadarAlertExpired(s, todayStr) {
			continue
		}
		if strings.HasPrefix(s.ID, "radar-batch-") && s.ID != "radar-batch-"+todayStr {
			continue
		}
		addPayload(s)
	}

	if data == nil {
		return out
	}

	addItem := func(item RadarItem, badge, kind, summary string) {
		if len(out) >= maxItems {
			return
		}
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			return
		}
		seen[key] = true
		out = append(out, buildRadarItemPayloadWithKind(radarDir, data, item, badge, kind, summary))
	}

	all := make([]RadarItem, 0, len(data.Roadmap)+len(data.Activos))
	all = append(all, data.Roadmap...)
	all = append(all, data.Activos...)

	// 2. Today's items (HOY)
	for _, item := range all {
		if isRadarItemExpired(item, todayStr) {
			continue
		}
		fi := strings.TrimSpace(item.FechaInicio)
		if fi == todayStr || strings.EqualFold(strings.TrimSpace(item.Estado), "HOY") {
			addItem(item, "HOY", "today", formatRadarNotificationSummary(item, ""))
		}
	}

	// 3. Ending soon (currently active with FechaFin in [today, today+2d])
	var endingSoon []RadarItem
	for _, item := range all {
		if isRadarItemExpired(item, todayStr) {
			continue
		}
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			continue
		}
		fi := strings.TrimSpace(item.FechaInicio)
		ff := strings.TrimSpace(item.FechaFin)
		if ff != "" && ff >= todayStr && ff <= endingSoonLimit && (fi == "" || fi <= todayStr) {
			endingSoon = append(endingSoon, item)
		}
	}
	sort.SliceStable(endingSoon, func(i, j int) bool {
		return strings.TrimSpace(endingSoon[i].FechaFin) < strings.TrimSpace(endingSoon[j].FechaFin)
	})
	for _, item := range endingSoon {
		ff := strings.TrimSpace(item.FechaFin)
		badge := "SE VA PRONTO"
		prefix := "Termina pronto"
		if ff == todayStr {
			badge = "ÚLTIMO DÍA"
			prefix = "Último día hoy"
		}
		addItem(item, badge, "ending_soon", formatRadarNotificationSummary(item, prefix))
	}

	// 4. Imminent upcoming items (tomorrow through +3 days, soonest first)
	var upcoming []RadarItem
	for _, item := range all {
		if isRadarItemExpired(item, todayStr) {
			continue
		}
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			continue
		}
		fi := strings.TrimSpace(item.FechaInicio)
		if fi > todayStr && fi <= upcomingLimit {
			upcoming = append(upcoming, item)
		}
	}
	sort.SliceStable(upcoming, func(i, j int) bool {
		return strings.TrimSpace(upcoming[i].FechaInicio) < strings.TrimSpace(upcoming[j].FechaInicio)
	})
	for _, item := range upcoming {
		fi := strings.TrimSpace(item.FechaInicio)
		if fi == tomorrowStr {
			addItem(item, "MAÑANA", "upcoming", formatRadarNotificationSummary(item, "Mañana"))
		} else {
			addItem(item, "PRÓXIMO", "upcoming", formatRadarNotificationSummary(item, ""))
		}
	}

	return out
}

func (e *RadarEngine) updateCache(data *RadarData, now time.Time) {
	if e == nil || data == nil {
		return
	}
	if now.IsZero() {
		now = time.Now()
	}
	todayStr := now.Format("2006-01-02")
	e.mu.Lock()
	radarDir := e.radarDir
	sessionNew := make([]RadarAlertPayload, len(e.sessionNewAlerts))
	copy(sessionNew, e.sessionNewAlerts)
	e.mu.Unlock()

	recent := buildRadarRecentAlertsWithSession(radarDir, data, now, radarMaxRecentAlerts, sessionNew)

	e.mu.Lock()
	e.cachedData = data
	e.cachedRecent = recent
	e.cachedRecentDay = todayStr
	e.mu.Unlock()
}

// RecentAlerts returns up to maxItems (default 8) session Radar items (NUEVO, HOY,
// ÚLTIMO DÍA / SE VA PRONTO, MAÑANA / PRÓXIMO), reading js/data.js once on demand if empty.
func (e *RadarEngine) RecentAlerts(maxItems int) []RadarAlertPayload {
	if e == nil {
		return []RadarAlertPayload{}
	}
	if maxItems <= 0 {
		maxItems = radarMaxRecentAlerts
	}

	e.mu.Lock()
	nowFn := e.nowFn
	if nowFn == nil {
		nowFn = time.Now
	}
	now := nowFn()
	todayStr := now.Format("2006-01-02")
	radarDir := e.radarDir
	dataPath := e.dataPath
	cachedData := e.cachedData
	sessionNew := make([]RadarAlertPayload, len(e.sessionNewAlerts))
	copy(sessionNew, e.sessionNewAlerts)
	if cachedData != nil && e.cachedRecentDay == todayStr && maxItems <= len(e.cachedRecent) {
		out := make([]RadarAlertPayload, maxItems)
		copy(out, e.cachedRecent[:maxItems])
		e.mu.Unlock()
		return out
	}
	if cachedData != nil && e.cachedRecentDay == todayStr && maxItems <= radarMaxRecentAlerts && e.cachedRecent != nil {
		out := make([]RadarAlertPayload, len(e.cachedRecent))
		copy(out, e.cachedRecent)
		e.mu.Unlock()
		return out
	}
	e.mu.Unlock()

	if cachedData == nil && strings.TrimSpace(dataPath) != "" {
		parsed, err := ParseRadarDataFile(dataPath)
		if err != nil {
			return []RadarAlertPayload{}
		}
		e.updateCache(parsed, now)
		cachedData = parsed
	}
	if cachedData == nil {
		return []RadarAlertPayload{}
	}

	recent := buildRadarRecentAlertsWithSession(radarDir, cachedData, now, maxItems, sessionNew)
	if maxItems >= radarMaxRecentAlerts {
		cachedSlice := recent
		if len(cachedSlice) > radarMaxRecentAlerts {
			cachedSlice = cachedSlice[:radarMaxRecentAlerts]
		}
		copied := make([]RadarAlertPayload, len(cachedSlice))
		copy(copied, cachedSlice)
		e.mu.Lock()
		if e.cachedData == cachedData {
			e.cachedRecent = copied
			e.cachedRecentDay = todayStr
		}
		e.mu.Unlock()
	}
	return recent
}

func (e *RadarEngine) buildBatchNuevoAlert(items []RadarItem, todayStr string) RadarAlertPayload {
	titles := make([]string, 0, 3)
	for i, it := range items {
		if i >= 3 {
			break
		}
		if cleanTitle := stripRadarTextURLs(it.Titulo); cleanTitle != "" {
			titles = append(titles, cleanTitle)
		}
	}
	summary := strings.Join(titles, " · ")
	if len(items) > 3 {
		summary = fmt.Sprintf("%s · y %d más", summary, len(items)-3)
	}
	return RadarAlertPayload{
		ID:          "radar-batch-" + todayStr,
		App:         radarAppName,
		Category:    radarAppName,
		CategoryKey: "radar_novedades",
		Title:       fmt.Sprintf("%d nuevas novedades en tu Radar", len(items)),
		Summary:     radarTruncateRunes(stripRadarTextURLs(summary), radarNotificationSummaryMaxRunes),
		Badge:       "NUEVO",
		Kind:        "new",
		Color:       radarDefaultAccentColor,
		URL:         "",
	}
}

// CheckOnce parses js/data.js, evaluates rules, saves state ONLY if dirty (or freshly migrated),
func (e *RadarEngine) evaluateAndEmit(ctx context.Context, data *RadarData) error {
	if ctx != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	if e.IsPaused() {
		return nil
	}

	now := e.nowFn()
	alerts, dirty := e.Evaluate(data, now)

	e.mu.Lock()
	shouldSave := dirty || e.migrated
	var saveErr error
	if shouldSave && e.saveStateFn != nil {
		saveErr = e.saveStateFn(e.statePath, e.state)
		if saveErr == nil {
			e.migrated = false
		}
	}
	e.mu.Unlock()
	if saveErr != nil {
		return saveErr
	}

	if e.emitFn == nil {
		return nil
	}
	for _, alert := range alerts {
		if ctx != nil && ctx.Err() != nil {
			return ctx.Err()
		}
		e.emitFn(radarEventName, alert)
	}
	return nil
}

// CheckOnce parses js/data.js, evaluates rules, saves state ONLY if dirty (or freshly migrated),
// and emits radar.alert events directly via nativeEventEmitter.
func (e *RadarEngine) CheckOnce(ctx context.Context) error {
	if ctx != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	dataPath := e.DataPath()
	if strings.TrimSpace(dataPath) == "" {
		return nil
	}
	data, err := ParseRadarDataFile(dataPath)
	if err != nil {
		return err
	}
	e.updateCache(data, e.nowFn())
	return e.evaluateAndEmit(ctx, data)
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
		if formatted, fmtErr := FormatRadarDataJS(data); fmtErr == nil {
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

func resetDebounceTimer(timer **time.Timer, ch *<-chan time.Time, delay time.Duration) {
	if *timer == nil {
		*timer = time.NewTimer(delay)
		*ch = (*timer).C
		return
	}
	if !(*timer).Stop() {
		select {
		case <-(*timer).C:
		default:
		}
	}
	(*timer).Reset(delay)
}

// Run watches <radarDir>\js and <radarDir>\*.gsheet via Win32 FindFirstChangeNotificationW
// + 20s local stat fallback + 5m ETag safety net when Google Sheet CSV sync is enabled.
func (e *RadarEngine) Run(ctx context.Context) {
	hasSheet := strings.TrimSpace(e.SheetCSVURL()) != ""
	if hasSheet {
		if err := e.CheckSheetOnce(ctx); err != nil {
			logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en sincronización inicial desde Sheets (usando respaldo local): %v", err))
			if e.DataPath() != "" {
				if localErr := e.CheckOnce(ctx); localErr != nil {
					logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en revisión inicial local: %v", localErr))
				}
			}
		}
	} else if e.DataPath() != "" {
		if err := e.CheckOnce(ctx); err != nil {
			logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en revisión inicial: %v", err))
		}
	}

	lastDataSig := radarFileSignature(e.DataPath())
	lastGsheetSig := radarFileSignature(e.GsheetPath())

	var debounceTimer *time.Timer
	var debounceCh <-chan time.Time
	pendingSheet := false
	pendingData := false

	changeCh := make(chan struct{}, 2)
	watchingJS := false
	watchingRoot := false
	startWatchersIfReady := func() {
		dp := e.DataPath()
		gp := e.GsheetPath()
		rd := e.RadarDir()
		if !watchingJS && dp != "" {
			watchingJS = true
			jsDir := filepath.Dir(dp)
			go func() {
				defer recoverAndLog("radar-watch-js")
				watchRadarDirNotifications(ctx, jsDir, changeCh)
			}()
		}
		if !watchingRoot && gp != "" && rd != "" {
			watchingRoot = true
			go func() {
				defer recoverAndLog("radar-watch-root")
				watchRadarDirNotifications(ctx, rd, changeCh)
			}()
		}
	}
	startWatchersIfReady()

	fallbackTicker := time.NewTicker(radarFallbackPollInterval)
	defer fallbackTicker.Stop()

	rolloverTicker := time.NewTicker(radarRolloverPollInterval)
	defer rolloverTicker.Stop()

	var remoteTicker *time.Ticker
	var remoteCh <-chan time.Time
	if hasSheet {
		remoteTicker = time.NewTicker(radarRemoteSafetyInterval)
		defer remoteTicker.Stop()
		remoteCh = remoteTicker.C
	}

	checkSignatures := func() {
		triggered := false
		gp := e.GsheetPath()
		dp := e.DataPath()
		if hasSheet && gp != "" {
			gsig := radarFileSignature(gp)
			if gsig.valid && (!lastGsheetSig.valid || gsig.modUnix != lastGsheetSig.modUnix) {
				lastGsheetSig = gsig
				pendingSheet = true
				triggered = true
			}
		}
		if dp != "" {
			dsig := radarFileSignature(dp)
			if dsig.valid && dsig != lastDataSig {
				lastDataSig = dsig
				pendingData = true
				triggered = true
			}
		}
		if triggered {
			resetDebounceTimer(&debounceTimer, &debounceCh, radarWatchDebounceDelay)
		}
	}

	runSheetSync := func(reason string) {
		if err := e.CheckSheetOnce(ctx); err != nil {
			logDesktopEvent("WARN", "radar", fmt.Sprintf("Error al sincronizar Sheets (%s): %v", reason, err))
			return
		}
		if dp := e.DataPath(); dp != "" {
			// Prevent redundant re-parse of js/data.js just written by CheckSheetOnce.
			lastDataSig = radarFileSignature(dp)
		}
	}

	tryAttachRadarDir := func() {
		if e.RadarDir() != "" {
			return
		}
		explicitDir, _, _ := getActiveRadarExplicitConfig()
		discovered := resolveRadarDir(explicitDir)
		if discovered == "" || !e.AttachRadarDirIfEmpty(discovered) {
			return
		}
		logDesktopEvent("INFO", "radar", fmt.Sprintf("Carpeta Radar de Novedades detectada dinámicamente (%s)", redactUserPath(discovered)))
		startWatchersIfReady()
		dp := e.DataPath()
		gp := e.GsheetPath()
		if hasSheet {
			if data := e.CachedData(); data != nil && dp != "" {
				if formatted, fmtErr := FormatRadarDataJS(data); fmtErr == nil {
					if writeErr := writeRadarDataFileAtomic(dp, formatted); writeErr != nil {
						logDesktopEvent("WARN", "radar", fmt.Sprintf("No se pudo sincronizar js/data.js tras montaje: %v", writeErr))
					}
				}
			}
			lastDataSig = radarFileSignature(dp)
			lastGsheetSig = radarFileSignature(gp)
		} else if dp != "" {
			if err := e.CheckOnce(ctx); err != nil {
				logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en revisión local tras montaje Radar: %v", err))
			}
			lastDataSig = radarFileSignature(dp)
			lastGsheetSig = radarFileSignature(gp)
		}
	}

	for {
		select {
		case <-ctx.Done():
			if debounceTimer != nil {
				debounceTimer.Stop()
			}
			return

		case <-changeCh:
			checkSignatures()

		case <-fallbackTicker.C:
			tryAttachRadarDir()
			checkSignatures()

		case <-debounceCh:
			debounceTimer = nil
			debounceCh = nil
			doSheet := pendingSheet
			doData := pendingData
			pendingSheet = false
			pendingData = false
			if doSheet && hasSheet {
				runSheetSync("cambio .gsheet")
			} else if doData {
				if err := e.CheckOnce(ctx); err != nil {
					logDesktopEvent("WARN", "radar", fmt.Sprintf("Error tras cambio en data.js: %v", err))
				}
			}

		case <-remoteCh:
			runSheetSync("verificación periódica")

		case <-rolloverTicker.C:
			tryAttachRadarDir()
			today := e.nowFn().Format("2006-01-02")
			if today != e.lastDay {
				e.lastDay = today
				if hasSheet {
					runSheetSync("cambio de día")
				} else if e.DataPath() != "" {
					if err := e.CheckOnce(ctx); err != nil {
						logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en cambio de día: %v", err))
					}
				}
			}
		}
	}
}

// getRecentRadarAlerts returns up to maxItems recent Radar items from the active RadarEngine,
// falling back to an on-demand parse of the resolved Radar directory if the monitor hasn't
// finished booting yet.
func getRecentRadarAlerts(maxItems int) []RadarAlertPayload {
	if maxItems <= 0 {
		maxItems = radarMaxRecentAlerts
	}
	if engine := getActiveRadarEngine(); engine != nil {
		items := engine.RecentAlerts(maxItems)
		if items == nil {
			return []RadarAlertPayload{}
		}
		return items
	}

	explicitDir, _, _ := getActiveRadarExplicitConfig()
	radarDir := resolveRadarDir(explicitDir)
	if radarDir == "" {
		return []RadarAlertPayload{}
	}
	data, err := ParseRadarDataFile(filepath.Join(radarDir, "js", "data.js"))
	if err != nil {
		return []RadarAlertPayload{}
	}
	return buildRadarRecentAlerts(radarDir, data, time.Now(), maxItems)
}

func isWindowsDrivePath(s string) bool {
	if len(s) < 3 {
		return false
	}
	c := s[0]
	isLetter := (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
	return isLetter && s[1] == ':' && (s[2] == '\\' || s[2] == '/')
}

func isDisallowedRadarSpreadsheetURL(raw string) bool {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return false
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return true
	}
	host := strings.ToLower(u.Hostname())
	pathLow := strings.ToLower(u.Path)
	rawLow := strings.ToLower(trimmed)
	if strings.Contains(host, "docs.google.com") && strings.Contains(pathLow, "/spreadsheets") {
		return true
	}
	if strings.Contains(host, "sheets.google.com") || strings.Contains(pathLow, "/spreadsheets/d/") {
		return true
	}
	if strings.Contains(rawLow, "export?format=csv") ||
		strings.Contains(rawLow, "format=csv") ||
		strings.Contains(rawLow, "format=xlsx") ||
		strings.Contains(rawLow, "format=ods") ||
		strings.Contains(rawLow, "tqx=out:csv") {
		return true
	}
	return strings.HasSuffix(pathLow, ".csv") ||
		strings.HasSuffix(pathLow, ".xlsx") ||
		strings.HasSuffix(pathLow, ".xls") ||
		strings.HasSuffix(pathLow, ".gsheet")
}

func radarFileURLToLocalPath(fileURL string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(fileURL))
	if err != nil || !strings.EqualFold(u.Scheme, "file") || u.Host != "" {
		return "", false
	}
	decoded, err := url.PathUnescape(u.Path)
	if err != nil || len(decoded) < 4 || decoded[0] != '/' {
		return "", false
	}
	drive := decoded[1:]
	if !isWindowsDrivePath(drive) {
		return "", false
	}
	return filepath.FromSlash(drive), true
}

func validateLocalRadarHTMLFilePath(candidate string) (string, bool) {
	trimmed := strings.TrimSpace(candidate)
	if trimmed == "" || strings.ContainsAny(trimmed, "\r\n\x00") {
		return "", false
	}
	if strings.HasPrefix(trimmed, `\\`) || strings.HasPrefix(trimmed, "//") {
		return "", false
	}
	if !isWindowsDrivePath(trimmed) {
		return "", false
	}
	for _, seg := range strings.FieldsFunc(trimmed, func(r rune) bool { return r == '\\' || r == '/' }) {
		if seg == ".." {
			return "", false
		}
	}
	abs, err := filepath.Abs(trimmed)
	if err != nil || strings.HasPrefix(abs, `\\`) {
		return "", false
	}
	ext := strings.ToLower(filepath.Ext(abs))
	if ext != ".html" && ext != ".htm" {
		return "", false
	}
	base := filepath.Base(abs)
	if strings.EqualFold(base, ".html") || strings.EqualFold(base, ".htm") {
		return "", false
	}
	if !regularFileExists(abs) {
		return "", false
	}
	fileURL := radarFilePathToURL(abs)
	if fileURL == "" {
		return "", false
	}
	return isAllowedExternalURL(fileURL)
}

// resolveValidRadarHTMLTarget resolves a validated file:/// or https:// URL for the Radar Roadmap HTML page.
// Google Sheets and spreadsheet/CSV export URLs are strictly rejected.
func resolveValidRadarHTMLTarget(explicitHTML, radarDir string) (targetURL string, ok bool) {
	tryDir := func(dir string) (string, bool) {
		indexPath := resolveRadarDashboardIndexPath(dir)
		if indexPath == "" {
			return "", false
		}
		return validateLocalRadarHTMLFilePath(indexPath)
	}

	// Priority 1: explicitHTML or MEKA_RADAR_HTML
	htmlCandidate := strings.TrimSpace(explicitHTML)
	if htmlCandidate == "" {
		htmlCandidate = strings.TrimSpace(os.Getenv("MEKA_RADAR_HTML"))
	}
	if htmlCandidate != "" && !strings.ContainsAny(htmlCandidate, "\r\n\x00") {
		if isWindowsDrivePath(htmlCandidate) {
			if u, valid := validateLocalRadarHTMLFilePath(htmlCandidate); valid {
				return u, true
			}
		} else if cleaned, allowed := isAllowedExternalURL(htmlCandidate); allowed && !isDisallowedRadarSpreadsheetURL(cleaned) {
			if strings.HasPrefix(strings.ToLower(cleaned), "file:///") {
				if localPath, okPath := radarFileURLToLocalPath(cleaned); okPath && regularFileExists(localPath) {
					return cleaned, true
				}
			} else {
				return cleaned, true
			}
		}
	}

	// Priority 2: HTML file inside radarDir
	if strings.TrimSpace(radarDir) != "" {
		if u, valid := tryDir(radarDir); valid {
			return u, true
		}
	}

	// Priority 3: dynamic re-discovery when radarDir == "" (e.g., Google Drive mounted after boot)
	if strings.TrimSpace(radarDir) == "" {
		explicitDir, _, _ := getActiveRadarExplicitConfig()
		if discovered := resolveRadarDir(explicitDir); discovered != "" {
			if engine := getActiveRadarEngine(); engine != nil {
				engine.AttachRadarDirIfEmpty(discovered)
			}
			if u, valid := tryDir(discovered); valid {
				return u, true
			}
		}
	}

	return "", false
}

// resolveActiveRadarDashboardTarget resolves ONLY a validated HTML Roadmap target (file:/// or https://).
func resolveActiveRadarDashboardTarget() (target string, isLocalFile bool) {
	_, explicitHTML, _ := getActiveRadarExplicitConfig()
	radarDir := ""
	if engine := getActiveRadarEngine(); engine != nil {
		radarDir = engine.RadarDir()
	}
	targetURL, ok := resolveValidRadarHTMLTarget(explicitHTML, radarDir)
	if !ok {
		return "", false
	}
	return targetURL, strings.HasPrefix(strings.ToLower(targetURL), "file:///")
}

// openActiveRadarDashboard opens ONLY the validated Radar HTML Roadmap target via openExternalURL.
func openActiveRadarDashboard() bool {
	targetURL, _ := resolveActiveRadarDashboardTarget()
	if targetURL == "" || isDisallowedRadarSpreadsheetURL(targetURL) {
		return false
	}
	return openExternalURL(targetURL)
}

// startRadarMonitor launches the embedded Radar de Novedades background goroutine
// bound to MEKA's lifecycle ctx.
func startRadarMonitor(ctx context.Context, disp nativeDispatcher, explicitDir, explicitHTML, explicitSheetURL string) {
	setActiveRadarExplicitConfig(explicitDir, explicitHTML, explicitSheetURL)
	if ctx == nil || isNilDispatcher(disp) {
		return
	}
	go func() {
		defer recoverAndLog("radar")
		radarDir := resolveRadarDir(explicitDir)
		sheetCSVURL := resolveRadarSheetCSVURL(explicitSheetURL, radarDir)

		statePath, err := DefaultRadarStatePath()
		if err != nil {
			logDesktopEvent("WARN", "radar", fmt.Sprintf("No se pudo resolver ruta de estado: %v", err))
			return
		}
		legacyPath, _ := LegacyRadarStatePath()

		emitter := newNativeEventEmitter(ctx, disp)
		engine, err := NewRadarEngine(radarDir, statePath, legacyPath, emitter.emit)
		if err != nil {
			logDesktopEvent("WARN", "radar", fmt.Sprintf("No se pudo inicializar motor Radar: %v", err))
			return
		}
		engine.sheetCSVURL = sheetCSVURL
		setActiveRadarEngine(engine)

		if radarDir == "" && sheetCSVURL == "" {
			logDesktopEvent("INFO", "radar", "Carpeta Radar de Novedades no disponible al iniciar; esperando montaje dinámico")
			engine.Run(ctx)
			return
		}

		mode := "js/data.js local"
		if sheetCSVURL != "" {
			if engine.GsheetPath() != "" {
				mode = "Google Sheets CSV + .gsheet en tiempo real"
			} else {
				mode = "Google Sheets CSV"
			}
		}
		sourceDesc := "remoto"
		if radarDir != "" {
			sourceDesc = redactUserPath(radarDir)
		}
		logDesktopEvent("INFO", "radar", fmt.Sprintf("Monitor Radar de Novedades activo (%s · %s)", sourceDesc, mode))
		engine.Run(ctx)
	}()
}
