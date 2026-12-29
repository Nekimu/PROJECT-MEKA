//go:build windows

package main

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// RadarEngine evaluates organic notification rules (NUEVO, HOY, MAÑANA) and emits
// native radar.alert events directly into MEKA WebView2.
type RadarEngine struct {
	mu               sync.Mutex
	radarDir         string
	dataPath         string
	gsheetPath       string
	sheetCSVURL      string
	httpClient       *http.Client
	lastCSVHash      [32]byte
	hasCSVHash       bool
	lastETag         string
	syncDataJS       bool
	statePath        string
	state            *RadarState
	migrated         bool
	emitFn           func(eventType string, data any)
	saveStateFn      func(path string, st *RadarState) error
	nowFn            func() time.Time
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
