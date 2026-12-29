//go:build windows

package main

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"time"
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
				meta := loadRadarFranchiseMetaForDir(filepath.Dir(filepath.Dir(dp)))
				if formatted, fmtErr := FormatRadarDataJSWithMeta(data, meta); fmtErr == nil {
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
