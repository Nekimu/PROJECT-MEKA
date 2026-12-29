//go:build windows

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRadarDashboardResolutionAndFallbacks(t *testing.T) {
	prevEngine := getActiveRadarEngine()
	prevDir, prevHTML, prevSheet := getActiveRadarExplicitConfig()
	prevDriveRootsFn := radarDriveRootsFn
	radarDriveRootsFn = func() []string { return nil }
	t.Cleanup(func() {
		setActiveRadarEngine(prevEngine)
		setActiveRadarExplicitConfig(prevDir, prevHTML, prevSheet)
		radarDriveRootsFn = prevDriveRootsFn
	})

	// Empty radarDir must not leak CWD into a file:/// URL.
	if got := RadarDashboardURL("", "ev-1"); got != "" {
		t.Fatalf("expected empty URL when radarDir is empty, got %q", got)
	}

	// Unavailable active engine + empty config returns empty target and non-nil empty slice.
	setActiveRadarEngine(nil)
	setActiveRadarExplicitConfig("", "", "")
	t.Setenv("MEKA_RADAR_DIR", "")
	t.Setenv("MEKA_RADAR_HTML", "")
	t.Setenv("MEKA_RADAR_SHEET_URL", "")

	// Direct index.html inside radarDir
	radarDir := t.TempDir()
	indexPath := filepath.Join(radarDir, "index.html")
	if err := os.WriteFile(indexPath, []byte("<!doctype html><title>Radar</title>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := resolveRadarDashboardIndexPath(radarDir); got != indexPath {
		t.Fatalf("expected %q, got %q", indexPath, got)
	}

	statePath := filepath.Join(t.TempDir(), "radar_state.json")
	engine, err := NewRadarEngine(radarDir, statePath, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	setActiveRadarEngine(engine)

	target, isLocal := resolveActiveRadarDashboardTarget()
	wantURL := radarFilePathToURL(indexPath)
	if !isLocal || target != wantURL {
		t.Fatalf("expected local index.html URL %q, got target=%q isLocal=%v", wantURL, target, isLocal)
	}

	// Nested radar-app/index.html layout
	nestedRoot := t.TempDir()
	nestedApp := filepath.Join(nestedRoot, "radar-app")
	if err := os.MkdirAll(nestedApp, 0o755); err != nil {
		t.Fatal(err)
	}
	nestedIndex := filepath.Join(nestedApp, "index.html")
	if err := os.WriteFile(nestedIndex, []byte("<!doctype html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := resolveRadarDashboardIndexPath(nestedRoot); got != nestedIndex {
		t.Fatalf("expected nested index %q, got %q", nestedIndex, got)
	}

	// Unique *.html file in radarDir root when index.html is absent
	uniqueDir := t.TempDir()
	uniqueHTML := filepath.Join(uniqueDir, "roadmap.html")
	if err := os.WriteFile(uniqueHTML, []byte("<!doctype html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := resolveRadarDashboardIndexPath(uniqueDir); got != uniqueHTML {
		t.Fatalf("expected unique html %q, got %q", uniqueHTML, got)
	}
	// Multiple *.html files without index.html must not guess
	if err := os.WriteFile(filepath.Join(uniqueDir, "other.html"), []byte("<!doctype html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := resolveRadarDashboardIndexPath(uniqueDir); got != "" {
		t.Fatalf("expected empty when multiple *.html exist without index.html, got %q", got)
	}

	// Remote-only Google Sheets engine MUST NOT fall back to opening Google Sheets.
	remoteEngine, err := NewRadarEngine("", filepath.Join(t.TempDir(), "remote_state.json"), "", nil)
	if err != nil {
		t.Fatal(err)
	}
	const fakeID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"
	remoteEngine.sheetCSVURL = "https://docs.google.com/spreadsheets/d/" + fakeID + "/export?format=csv&gid=7"
	setActiveRadarEngine(remoteEngine)

	target, isLocal = resolveActiveRadarDashboardTarget()
	if isLocal || target != "" {
		t.Fatalf("expected NO Google Sheets fallback (\"\", false), got target=%q isLocal=%v", target, isLocal)
	}
	if openActiveRadarDashboard() {
		t.Fatalf("openActiveRadarDashboard must return false instead of opening Google Sheets")
	}

	// Empty recent slice on remote engine with no data yet returns non-nil []RadarAlertPayload{}.
	emptyRecent := getRecentRadarAlerts(25)
	if emptyRecent == nil || len(emptyRecent) != 0 {
		t.Fatalf("expected non-nil empty slice, got %#v", emptyRecent)
	}
}

func TestResolveValidRadarHTMLTargetAndDynamicReDiscovery(t *testing.T) {
	prevEngine := getActiveRadarEngine()
	prevDir, prevHTML, prevSheet := getActiveRadarExplicitConfig()
	prevDriveRootsFn := radarDriveRootsFn
	radarDriveRootsFn = func() []string { return nil }
	t.Cleanup(func() {
		setActiveRadarEngine(prevEngine)
		setActiveRadarExplicitConfig(prevDir, prevHTML, prevSheet)
		radarDriveRootsFn = prevDriveRootsFn
	})

	setActiveRadarEngine(nil)
	setActiveRadarExplicitConfig("", "", "")
	t.Setenv("MEKA_RADAR_DIR", "")
	t.Setenv("MEKA_RADAR_HTML", "")

	// Build a valid local HTML file and a radarDir with js/data.js + index.html
	explicitDir := t.TempDir()
	explicitFile := filepath.Join(explicitDir, "roadmap.htm")
	if err := os.WriteFile(explicitFile, []byte("<!doctype html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	radarDir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(radarDir, "js"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(radarDir, "js", "data.js"), []byte(sampleRadarDataJS), 0o644); err != nil {
		t.Fatal(err)
	}
	radarIndex := filepath.Join(radarDir, "index.html")
	if err := os.WriteFile(radarIndex, []byte("<!doctype html>"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Priority 1: explicit Windows path -> file:/// URL
	gotURL, ok := resolveValidRadarHTMLTarget(explicitFile, radarDir)
	wantExplicitURL := radarFilePathToURL(explicitFile)
	if !ok || gotURL != wantExplicitURL {
		t.Fatalf("Priority 1 path failed: got (%q, %v), want (%q, true)", gotURL, ok, wantExplicitURL)
	}

	// Priority 1: explicit file:/// URL verified on disk
	gotURL, ok = resolveValidRadarHTMLTarget(wantExplicitURL, "")
	if !ok || gotURL != wantExplicitURL {
		t.Fatalf("Priority 1 file:/// URL failed: got (%q, %v), want (%q, true)", gotURL, ok, wantExplicitURL)
	}

	// Priority 1: allowed https:// HTML URL (non-spreadsheet)
	httpsRoadmap := "https://example.com/radar/roadmap.html"
	if gotURL, ok = resolveValidRadarHTMLTarget(httpsRoadmap, ""); !ok || gotURL != httpsRoadmap {
		t.Fatalf("Priority 1 https:// failed: got (%q, %v)", gotURL, ok)
	}

	// Reject dangerous or spreadsheet targets when radarDir == ""
	rejected := []string{
		`\\remote-server\share\index.html`,
		explicitDir + `\..\` + filepath.Base(explicitDir) + `\roadmap.htm`,
		explicitDir + `/../` + filepath.Base(explicitDir) + `/roadmap.htm`,
		filepath.Join(explicitDir, "missing.html"),
		filepath.Join(radarDir, "js", "data.js"),
		"https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit",
		"https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/export?format=csv",
		"file:///C:/NoSuchFolder/nope.html",
	}
	for _, bad := range rejected {
		if u, valid := resolveValidRadarHTMLTarget(bad, ""); valid {
			t.Errorf("resolveValidRadarHTMLTarget(%q, \"\") = (%q, true); expected rejected", bad, u)
		}
	}

	// Priority 2: fallback to radarDir when explicitHTML is invalid/spreadsheet
	gotURL, ok = resolveValidRadarHTMLTarget("https://docs.google.com/spreadsheets/d/12345678901234567890/edit", radarDir)
	wantDirURL := radarFilePathToURL(radarIndex)
	if !ok || gotURL != wantDirURL {
		t.Fatalf("Priority 2 fallback failed: got (%q, %v), want (%q, true)", gotURL, ok, wantDirURL)
	}

	// Priority 3: dynamic re-discovery when engine starts with radarDir == "" and drive appears later
	engine, err := NewRadarEngine("", filepath.Join(t.TempDir(), "dyn_state.json"), "", nil)
	if err != nil {
		t.Fatal(err)
	}
	setActiveRadarEngine(engine)
	t.Setenv("MEKA_RADAR_DIR", radarDir)

	gotURL, ok = resolveValidRadarHTMLTarget("", "")
	if !ok || gotURL != wantDirURL {
		t.Fatalf("Priority 3 dynamic re-discovery failed: got (%q, %v), want (%q, true)", gotURL, ok, wantDirURL)
	}
	if engine.RadarDir() != radarDir {
		t.Fatalf("expected AttachRadarDirIfEmpty to set RadarDir=%q, got %q", radarDir, engine.RadarDir())
	}
	if engine.DataPath() != filepath.Join(radarDir, "js", "data.js") {
		t.Fatalf("unexpected DataPath after attach: %q", engine.DataPath())
	}
	// Calling AttachRadarDirIfEmpty again with another dir must be a no-op
	if engine.AttachRadarDirIfEmpty(explicitDir) {
		t.Fatalf("expected AttachRadarDirIfEmpty to return false when already attached")
	}
}

func TestStripRadarTextURLsAndFormatNotificationSummary(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"Reclama en https://store.epicgames.com/p/free antes del viernes", "Reclama en antes del viernes"},
		{"Evento especial: https://example.com/a", "Evento especial"},
		{"Evento (https://example.com/a) hoy", "Evento hoy"},
		{"Disponible · file:///C:/Radar/index.html · 18:00 h", "Disponible · 18:00 h"},
		{"Visita www.fortnite.com/news para detalles", "Visita para detalles"},
		{"Capítulo 7: Hora Zero (13:00 h)", "Capítulo 7: Hora Zero (13:00 h)"},
	}
	for _, tc := range cases {
		if got := stripRadarTextURLs(tc.in); got != tc.want {
			t.Errorf("stripRadarTextURLs(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	item := RadarItem{
		ID:         "ev-url",
		FechaTexto: "5 Dic",
		Hora:       "18:00 h",
		Resumen:    "Evento especial en línea · https://example.com/live · Con recompensas.",
	}
	summary := formatRadarNotificationSummary(item, "Mañana")
	if strings.Contains(summary, "https://") || strings.Contains(summary, "example.com") {
		t.Fatalf("summary must not contain URLs: %q", summary)
	}
	if !strings.Contains(summary, "Mañana") || !strings.Contains(summary, "5 Dic") || !strings.Contains(summary, "18:00 h") || !strings.Contains(summary, "Con recompensas.") {
		t.Fatalf("unexpected formatted summary: %q", summary)
	}

	mediumItem := RadarItem{
		FechaInicio: "2026-12-10",
		FechaFin:    "2026-12-12",
		Hora:        "20:00 h",
		Resumen:     strings.Repeat("a", 400),
	}
	mediumSummary := formatRadarNotificationSummary(mediumItem, "")
	if strings.Contains(mediumSummary, "…") || !strings.Contains(mediumSummary, strings.Repeat("a", 400)) {
		t.Fatalf("expected 400-rune summary without mid-sentence truncation, got %d runes", len([]rune(mediumSummary)))
	}

	longItem := RadarItem{
		FechaInicio: "2026-12-10",
		FechaFin:    "2026-12-12",
		Hora:        "20:00 h",
		Resumen:     strings.Repeat("a", 1350),
	}
	capped := formatRadarNotificationSummary(longItem, "")
	if len([]rune(capped)) > 1200 {
		t.Fatalf("expected summary capped at 1200 runes, got %d", len([]rune(capped)))
	}

	engine, err := NewRadarEngine("", filepath.Join(t.TempDir(), "batch_state.json"), "", nil)
	if err != nil {
		t.Fatal(err)
	}
	batch := engine.buildBatchNuevoAlert([]RadarItem{
		{Titulo: "Evento Uno https://example.com/1"},
		{Titulo: "Evento Dos www.example.com"},
	}, "2026-12-08")
	if batch.URL != "" || strings.Contains(batch.Summary, "https://") || strings.Contains(batch.Summary, "www.") {
		t.Fatalf("batch alert must omit URLs, got URL=%q Summary=%q", batch.URL, batch.Summary)
	}
}
