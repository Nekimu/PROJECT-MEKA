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
	"os/exec"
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
	radarMaxRecentAlerts      = 25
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
	Color       string   `json:"color,omitempty"`
	URL         string   `json:"url,omitempty"`
}

// resolveRadarDashboardIndexPath locates <radarDir>\index.html (or <radarDir>\radar-app\index.html)
// if present on disk, returning an absolute path or "" if unavailable.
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
		if fileExists(c) {
			return c
		}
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
	slashed := strings.TrimLeft(filepath.ToSlash(indexPath), "/")
	parts := strings.Split(slashed, "/")
	for i, seg := range parts {
		if i == 0 && len(seg) == 2 && seg[1] == ':' {
			// Preserve Windows drive colon (e.g. "G:")
			continue
		}
		parts[i] = url.PathEscape(seg)
	}
	u := "file:///" + strings.Join(parts, "/")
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

// resolveRadarDir resolves the Radar de Novedades directory in priority order:
// 1) --radar-dir CLI flag
// 2) MEKA_RADAR_DIR env var
// 3) Auto-scan mounted Windows drives (C..Z) for *\Mi unidad\Novedades* or *\My Drive\Novedades*
func resolveRadarDir(explicit string) string {
	return resolveRadarDirFromRoots(explicit, os.Getenv("MEKA_RADAR_DIR"), mountedWindowsDriveRoots())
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

// radarSheetWebURL converts a Google Sheets CSV export URL into a human-friendly HTTPS view URL
// when local index.html is unavailable.
func radarSheetWebURL(sheetCSVURL string) string {
	trimmed := strings.TrimSpace(sheetCSVURL)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") {
		return ""
	}
	if strings.EqualFold(parsed.Hostname(), "docs.google.com") {
		if m := radarSheetPathIDRe.FindStringSubmatch(parsed.Path); len(m) == 2 {
			gid := strings.TrimSpace(parsed.Query().Get("gid"))
			webURL := "https://docs.google.com/spreadsheets/d/" + m[1] + "/edit"
			if gid != "" {
				webURL += "?gid=" + url.QueryEscape(gid)
			}
			return webURL
		}
	}
	return parsed.String()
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

func setActiveRadarExplicitConfig(dir, sheetURL string) {
	activeRadarMu.Lock()
	activeRadarExplicitDir = strings.TrimSpace(dir)
	activeRadarExplicitSheetURL = strings.TrimSpace(sheetURL)
	activeRadarMu.Unlock()
}

func getActiveRadarExplicitConfig() (string, string) {
	activeRadarMu.RLock()
	dir := activeRadarExplicitDir
	sheet := activeRadarExplicitSheetURL
	activeRadarMu.RUnlock()
	return dir, sheet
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
	lastDay         string
	cachedData      *RadarData
	cachedRecent    []RadarAlertPayload
	cachedRecentDay string
}

// NewRadarEngine loads (or migrates) persisted state and initializes the Radar engine.
func NewRadarEngine(radarDir, statePath, legacyStatePath string, emitFn func(string, any)) (*RadarEngine, error) {
	st, migrated, err := LoadRadarStateWithMigration(statePath, legacyStatePath)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	return &RadarEngine{
		radarDir:    radarDir,
		dataPath:    filepath.Join(radarDir, "js", "data.js"),
		gsheetPath:  findRadarGsheetPath(radarDir),
		httpClient:  &http.Client{Timeout: radarHTTPTimeout},
		syncDataJS:  true,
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
				newItems = append(newItems, item)
			}
		}

		if len(newItems) == 1 {
			item := newItems[0]
			alerts = append(alerts, e.buildItemAlert(data, item, "NUEVO", item.Resumen))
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
			alerts = append(alerts, e.buildBatchNuevoAlert(newItems, todayStr))
		}
	}

	// Rule B: HOY (fechaInicio == today, once per item/day — runs even on first launch)
	for _, item := range allItems {
		if item.ID == "" || item.FechaInicio != todayStr {
			continue
		}
		if e.state.SentToday[item.ID] == todayStr {
			continue
		}
		summary := item.Resumen
		if item.Hora != "" {
			summary = fmt.Sprintf("%s · %s", item.Hora, radarTruncateRunes(item.Resumen, 140))
		}
		alerts = append(alerts, e.buildItemAlert(data, item, "HOY", summary))
		e.state.SentToday[item.ID] = todayStr
		dirty = true
	}

	// Rule C: MAÑANA (fechaInicio == tomorrow ONLY when estado == "CONFIRMADO", skipped on silent first-run seeding)
	if wasInitialized {
		for _, item := range allItems {
			if item.ID == "" || item.FechaInicio != tomorrowStr {
				continue
			}
			if !strings.EqualFold(strings.TrimSpace(item.Estado), "CONFIRMADO") {
				continue
			}
			if e.state.SentTomorrow[item.ID] == tomorrowStr {
				continue
			}
			summary := item.Resumen
			if item.Hora != "" {
				summary = fmt.Sprintf("Mañana (%s) · %s", item.Hora, radarTruncateRunes(item.Resumen, 130))
			} else {
				summary = fmt.Sprintf("Mañana · %s", radarTruncateRunes(item.Resumen, 140))
			}
			alerts = append(alerts, e.buildItemAlert(data, item, "MAÑANA", summary))
			e.state.SentTomorrow[item.ID] = tomorrowStr
			dirty = true
		}
	}

	if e.state.PruneOldEntries(now) {
		dirty = true
	}
	e.cachedData = data
	e.cachedRecent = buildRadarRecentAlerts(e.radarDir, data, now, radarMaxRecentAlerts)
	e.cachedRecentDay = todayStr
	return alerts, dirty
}

func buildRadarItemPayload(radarDir string, data *RadarData, item RadarItem, badge, rawSummary string) RadarAlertPayload {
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

	summary := strings.TrimSpace(rawSummary)
	if summary == "" {
		summary = strings.TrimSpace(item.DisponibilidadMX)
	}
	summary = radarTruncateRunes(summary, 180)

	return RadarAlertPayload{
		ID:          item.ID,
		App:         radarAppName,
		Source:      strings.TrimSpace(item.Fuente),
		Franchise:   strings.TrimSpace(item.Franquicia),
		Category:    catLabel,
		CategoryKey: catKey,
		Tags:        radarCleanTags(item.Etiquetas),
		Title:       item.Titulo,
		Summary:     summary,
		Badge:       badge,
		Color:       catColor,
		URL:         RadarDashboardURL(radarDir, item.ID),
	}
}

func (e *RadarEngine) buildItemAlert(data *RadarData, item RadarItem, badge, rawSummary string) RadarAlertPayload {
	return buildRadarItemPayload(e.radarDir, data, item, badge, rawSummary)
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

// buildRadarRecentAlerts selects up to maxItems Radar payloads ordered by priority:
// 1) HOY, 2) MAÑANA, 3) ACTIVO / multi-day ongoing items, 4) upcoming & recent Roadmap items.
func buildRadarRecentAlerts(radarDir string, data *RadarData, now time.Time, maxItems int) []RadarAlertPayload {
	if maxItems <= 0 {
		maxItems = radarMaxRecentAlerts
	}
	if data == nil {
		return []RadarAlertPayload{}
	}
	if now.IsZero() {
		now = time.Now()
	}

	todayStr := now.Format("2006-01-02")
	tomorrowStr := now.AddDate(0, 0, 1).Format("2006-01-02")

	capHint := len(data.Roadmap) + len(data.Activos)
	if capHint > maxItems {
		capHint = maxItems
	}
	out := make([]RadarAlertPayload, 0, capHint)
	seen := make(map[string]bool, len(data.Roadmap)+len(data.Activos))

	add := func(item RadarItem, badge, summary string) {
		if len(out) >= maxItems {
			return
		}
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			return
		}
		seen[key] = true
		out = append(out, buildRadarItemPayload(radarDir, data, item, badge, summary))
	}

	all := make([]RadarItem, 0, len(data.Roadmap)+len(data.Activos))
	all = append(all, data.Roadmap...)
	all = append(all, data.Activos...)

	// 1. Today's items (HOY)
	for _, item := range all {
		fi := strings.TrimSpace(item.FechaInicio)
		if fi == todayStr || strings.EqualFold(strings.TrimSpace(item.Estado), "HOY") {
			summary := item.Resumen
			if h := strings.TrimSpace(item.Hora); h != "" {
				summary = fmt.Sprintf("%s · %s", h, radarTruncateRunes(item.Resumen, 140))
			}
			add(item, "HOY", summary)
		}
	}

	// 2. Tomorrow's items (MAÑANA)
	for _, item := range all {
		if strings.TrimSpace(item.FechaInicio) == tomorrowStr {
			summary := item.Resumen
			if h := strings.TrimSpace(item.Hora); h != "" {
				summary = fmt.Sprintf("Mañana (%s) · %s", h, radarTruncateRunes(item.Resumen, 130))
			} else {
				summary = fmt.Sprintf("Mañana · %s", radarTruncateRunes(item.Resumen, 140))
			}
			add(item, "MAÑANA", summary)
		}
	}

	// 3. Ongoing / Active items (RADAR_ACTIVOS and multi-day active Roadmap items)
	for _, item := range data.Activos {
		badge := strings.ToUpper(strings.TrimSpace(item.Estado))
		if badge == "" {
			badge = "ACTIVO"
		}
		summary := item.Resumen
		if ft := strings.TrimSpace(item.FechaTexto); ft != "" {
			summary = fmt.Sprintf("%s · %s", ft, radarTruncateRunes(item.Resumen, 140))
		}
		add(item, badge, summary)
	}
	for _, item := range data.Roadmap {
		fi := strings.TrimSpace(item.FechaInicio)
		ff := strings.TrimSpace(item.FechaFin)
		isOngoing := (fi != "" && ff != "" && fi < todayStr && ff >= todayStr) ||
			strings.EqualFold(strings.TrimSpace(item.Estado), "ACTIVO")
		if !isOngoing {
			continue
		}
		summary := item.Resumen
		if ft := strings.TrimSpace(item.FechaTexto); ft != "" {
			summary = fmt.Sprintf("%s · %s", ft, radarTruncateRunes(item.Resumen, 140))
		}
		add(item, "ACTIVO", summary)
	}

	// 4. Remaining upcoming (soonest first) and recent past (newest first) Roadmap items
	var upcoming, recentPast, undated []RadarItem
	for _, item := range data.Roadmap {
		key := radarItemDedupKey(item)
		if key == "" || seen[key] {
			continue
		}
		fi := strings.TrimSpace(item.FechaInicio)
		switch {
		case fi == "":
			undated = append(undated, item)
		case fi > tomorrowStr:
			upcoming = append(upcoming, item)
		default:
			recentPast = append(recentPast, item)
		}
	}
	sort.SliceStable(upcoming, func(i, j int) bool {
		return strings.TrimSpace(upcoming[i].FechaInicio) < strings.TrimSpace(upcoming[j].FechaInicio)
	})
	sort.SliceStable(recentPast, func(i, j int) bool {
		return strings.TrimSpace(recentPast[i].FechaInicio) > strings.TrimSpace(recentPast[j].FechaInicio)
	})

	emitRest := func(items []RadarItem) {
		for _, item := range items {
			badge := strings.ToUpper(strings.TrimSpace(item.Estado))
			if badge == "" {
				badge = "RADAR"
			}
			summary := item.Resumen
			if ft := strings.TrimSpace(item.FechaTexto); ft != "" {
				summary = fmt.Sprintf("%s · %s", ft, radarTruncateRunes(item.Resumen, 140))
			} else if fi := strings.TrimSpace(item.FechaInicio); fi != "" {
				summary = fmt.Sprintf("%s · %s", fi, radarTruncateRunes(item.Resumen, 140))
			}
			add(item, badge, summary)
		}
	}
	emitRest(upcoming)
	emitRest(recentPast)
	emitRest(undated)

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
	recent := buildRadarRecentAlerts(e.radarDir, data, now, radarMaxRecentAlerts)

	e.mu.Lock()
	e.cachedData = data
	e.cachedRecent = recent
	e.cachedRecentDay = todayStr
	e.mu.Unlock()
}

// RecentAlerts returns up to maxItems (default 25) recent Radar items (HOY, MAÑANA, ACTIVO,
// upcoming/recent Roadmap), reading js/data.js once on demand if the cache is empty.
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

	recent := buildRadarRecentAlerts(radarDir, cachedData, now, maxItems)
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
		titles = append(titles, it.Titulo)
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
		Summary:     radarTruncateRunes(summary, 180),
		Badge:       "NUEVO",
		Color:       radarDefaultAccentColor,
		URL:         RadarDashboardURL(e.radarDir, ""),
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
	data, err := ParseRadarDataFile(e.dataPath)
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

	if e.syncDataJS && e.dataPath != "" {
		if formatted, fmtErr := FormatRadarDataJS(data); fmtErr == nil {
			if writeErr := writeRadarDataFileAtomic(e.dataPath, formatted); writeErr != nil {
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
	hasSheet := strings.TrimSpace(e.sheetCSVURL) != ""
	if hasSheet {
		if err := e.CheckSheetOnce(ctx); err != nil {
			logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en sincronización inicial desde Sheets (usando respaldo local): %v", err))
			if localErr := e.CheckOnce(ctx); localErr != nil {
				logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en revisión inicial local: %v", localErr))
			}
		}
	} else if err := e.CheckOnce(ctx); err != nil {
		logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en revisión inicial: %v", err))
	}

	lastDataSig := radarFileSignature(e.dataPath)
	lastGsheetSig := radarFileSignature(e.gsheetPath)

	var debounceTimer *time.Timer
	var debounceCh <-chan time.Time
	pendingSheet := false
	pendingData := false

	changeCh := make(chan struct{}, 2)
	if e.dataPath != "" {
		jsDir := filepath.Dir(e.dataPath)
		go func() {
			defer recoverAndLog("radar-watch-js")
			watchRadarDirNotifications(ctx, jsDir, changeCh)
		}()
	}
	if e.gsheetPath != "" && e.radarDir != "" {
		go func() {
			defer recoverAndLog("radar-watch-root")
			watchRadarDirNotifications(ctx, e.radarDir, changeCh)
		}()
	}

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
		if hasSheet && e.gsheetPath != "" {
			gsig := radarFileSignature(e.gsheetPath)
			if gsig.valid && (!lastGsheetSig.valid || gsig.modUnix != lastGsheetSig.modUnix) {
				lastGsheetSig = gsig
				pendingSheet = true
				triggered = true
			}
		}
		if e.dataPath != "" {
			dsig := radarFileSignature(e.dataPath)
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
		if e.dataPath != "" {
			// Prevent redundant re-parse of js/data.js just written by CheckSheetOnce.
			lastDataSig = radarFileSignature(e.dataPath)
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
			today := e.nowFn().Format("2006-01-02")
			if today != e.lastDay {
				e.lastDay = today
				if hasSheet {
					runSheetSync("cambio de día")
				} else if err := e.CheckOnce(ctx); err != nil {
					logDesktopEvent("WARN", "radar", fmt.Sprintf("Error en cambio de día: %v", err))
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

	explicitDir, _ := getActiveRadarExplicitConfig()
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

// resolveActiveRadarDashboardTarget resolves either <radarDir>\index.html (isLocalFile=true)
// or a fallback HTTPS Google Sheet view URL (isLocalFile=false) when no local dashboard exists.
func resolveActiveRadarDashboardTarget() (target string, isLocalFile bool) {
	if engine := getActiveRadarEngine(); engine != nil {
		if indexPath := resolveRadarDashboardIndexPath(engine.RadarDir()); indexPath != "" {
			return indexPath, true
		}
		if webURL := radarSheetWebURL(engine.SheetCSVURL()); webURL != "" {
			return webURL, false
		}
		return "", false
	}

	explicitDir, explicitSheet := getActiveRadarExplicitConfig()
	radarDir := resolveRadarDir(explicitDir)
	if indexPath := resolveRadarDashboardIndexPath(radarDir); indexPath != "" {
		return indexPath, true
	}
	sheetCSVURL := resolveRadarSheetCSVURL(explicitSheet, radarDir)
	if webURL := radarSheetWebURL(sheetCSVURL); webURL != "" {
		return webURL, false
	}
	return "", false
}

// openActiveRadarDashboard opens <radarDir>\index.html (or fallback HTTPS sheet URL)
// safely via explorer.exe and reaps the child process in a background goroutine.
func openActiveRadarDashboard() bool {
	target, isLocalFile := resolveActiveRadarDashboardTarget()
	if target == "" || strings.ContainsAny(target, "\r\n\x00") {
		return false
	}
	if isLocalFile {
		if !strings.EqualFold(filepath.Ext(target), ".html") || !fileExists(target) {
			return false
		}
	} else {
		cleaned, ok := isAllowedExternalURL(target)
		if !ok || !strings.HasPrefix(strings.ToLower(cleaned), "https://") {
			return false
		}
		target = cleaned
	}

	cmd := exec.Command("explorer.exe", target)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	if err := cmd.Start(); err != nil {
		logDesktopEvent("WARN", "radar", fmt.Sprintf("No se pudo abrir panel Radar: %s", sanitizeTextPaths(err.Error())))
		return false
	}
	go func() {
		defer recoverAndLog("reap-radar-dashboard")
		_ = cmd.Wait()
	}()
	return true
}

// startRadarMonitor launches the embedded Radar de Novedades background goroutine
// bound to MEKA's lifecycle ctx.
func startRadarMonitor(ctx context.Context, disp nativeDispatcher, explicitDir, explicitSheetURL string) {
	setActiveRadarExplicitConfig(explicitDir, explicitSheetURL)
	if ctx == nil || isNilDispatcher(disp) {
		return
	}
	go func() {
		defer recoverAndLog("radar")
		radarDir := resolveRadarDir(explicitDir)
		sheetCSVURL := resolveRadarSheetCSVURL(explicitSheetURL, radarDir)
		if radarDir == "" && sheetCSVURL == "" {
			logDesktopEvent("INFO", "radar", "Carpeta y hoja Radar de Novedades no encontradas; monitor desactivado")
			return
		}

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
		if radarDir == "" {
			engine.dataPath = ""
			engine.syncDataJS = false
		}
		setActiveRadarEngine(engine)

		mode := "js/data.js local"
		if sheetCSVURL != "" {
			if engine.gsheetPath != "" {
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
