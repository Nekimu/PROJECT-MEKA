//go:build windows

package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

const sampleRadarDataJS = "\xEF\xBB\xBF" + `// Comentario de prueba
/* Bloque de comentario */
window.RADAR_CONFIG = {
  titulo: "Radar de Novedades",
  subtitulo: 'Roadmap de prueba',
  ultimaActualizacion: "30 de noviembre de 2026",
  hoyISO: "2026-11-30",
};

window.RADAR_CATEGORIES = {
  videojuegos: {
    label: "Videojuegos",
    color: "#0071E3",
    softBg: "rgba(0, 113, 227, 0.12)",
  },
  coleccionables: {
    label: "Coleccionables",
    color: "#FF3B30",
    softBg: "rgba(255, 59, 48, 0.12)",
  },
};

window.RADAR_ROADMAP = [
  {
    id: "fortnite-cap7",
    fechaInicio: "2026-11-30",
    fechaFin: "2026-11-30",
    fechaTexto: "30 Nov 2026",
    hora: "13:00 h",
    estado: "HOY",
    categoria: "videojuegos",
    franquicia: "Fortnite",
    titulo: "Evento Final Capítulo 7 + Mochila de Hope gratis",
    resumen: "Evento en vivo con recompensa gratuita.",
    disponibilidadMX: "Global",
    fuente: "Epic Games / Fortnite",
    etiquetas: ["Fortnite", "Hope", "Evento en vivo"],
  },
  {
    id: "zzz-v34",
    fechaInicio: "2026-12-01",
    fechaFin: "2026-12-01",
    fechaTexto: "1 Dic 2026",
    hora: "18:00 h",
    estado: "CONFIRMADO",
    categoria: "videojuegos",
    franquicia: "Zenless Zone Zero",
    titulo: "Actualización v3.4",
    resumen: "Nueva versión confirmada.",
    disponibilidadMX: "Global",
    fuente: "HoYoverse",
    etiquetas: ["ZZZ", "v3.4"],
  },
];

window.RADAR_ACTIVOS = [
  {
    id: "snoopy-bk",
    fechaInicio: "2026-12-01",
    fechaFin: "2026-12-10",
    fechaTexto: "1 Dic 2026",
    hora: "",
    estado: "RUMOR",
    categoria: "coleccionables",
    franquicia: "Snoopy",
    titulo: "Colección Snoopy",
    resumen: "Rumor sin confirmar.",
    disponibilidadMX: "MX",
    fuente: "Filtración",
    etiquetas: ["Snoopy"],
  },
];
`

func TestParseRadarDataJS(t *testing.T) {
	data, err := ParseRadarDataJS([]byte(sampleRadarDataJS))
	if err != nil {
		t.Fatalf("ParseRadarDataJS failed: %v", err)
	}
	if data.Config.Titulo != "Radar de Novedades" {
		t.Fatalf("unexpected title: %q", data.Config.Titulo)
	}
	if data.Config.Subtitulo != "Roadmap de prueba" {
		t.Fatalf("unexpected subtitle: %q", data.Config.Subtitulo)
	}
	if cat, ok := data.Categories["videojuegos"]; !ok || cat.Label != "Videojuegos" || cat.Color != "#0071E3" {
		t.Fatalf("unexpected videojuegos category: %+v (ok=%v)", cat, ok)
	}
	if len(data.Roadmap) != 2 {
		t.Fatalf("expected 2 roadmap items, got %d", len(data.Roadmap))
	}
	if len(data.Activos) != 1 {
		t.Fatalf("expected 1 activo item, got %d", len(data.Activos))
	}
	if !reflect.DeepEqual(data.Roadmap[0].Etiquetas, []string{"Fortnite", "Hope", "Evento en vivo"}) {
		t.Fatalf("unexpected tags: %+v", data.Roadmap[0].Etiquetas)
	}
}

func TestRadarEvaluateEnrichedPayloadAndRules(t *testing.T) {
	radarDir := t.TempDir()
	statePath := filepath.Join(t.TempDir(), "radar_state.json")

	engine, err := NewRadarEngine(radarDir, statePath, "", nil)
	if err != nil {
		t.Fatalf("NewRadarEngine failed: %v", err)
	}

	data, err := ParseRadarDataJS([]byte(sampleRadarDataJS))
	if err != nil {
		t.Fatalf("ParseRadarDataJS failed: %v", err)
	}

	now := time.Date(2026, 11, 30, 10, 0, 0, 0, time.Local)

	// 1. First run (!Initialized): seeds KnownIDs silently, emits ONLY HOY (not NUEVO or MAÑANA).
	alerts, dirty := engine.Evaluate(data, now)
	if !dirty {
		t.Fatalf("expected dirty=true on initial evaluation")
	}
	if len(alerts) != 1 {
		t.Fatalf("expected 1 HOY alert on initial run, got %d: %+v", len(alerts), alerts)
	}
	hoy := alerts[0]
	if hoy.ID != "fortnite-cap7" || hoy.Badge != "HOY" {
		t.Fatalf("unexpected HOY alert: %+v", hoy)
	}
	if hoy.App != "Radar de Novedades" {
		t.Fatalf("expected App='Radar de Novedades', got %q", hoy.App)
	}
	if hoy.Source != "Epic Games / Fortnite" || hoy.Franchise != "Fortnite" {
		t.Fatalf("expected enriched source/franchise, got source=%q franchise=%q", hoy.Source, hoy.Franchise)
	}
	if hoy.Category != "Videojuegos" || hoy.CategoryKey != "videojuegos" || hoy.Color != "#0071E3" {
		t.Fatalf("unexpected category fields: %+v", hoy)
	}
	if !reflect.DeepEqual(hoy.Tags, []string{"Fortnite", "Hope", "Evento en vivo"}) {
		t.Fatalf("unexpected tags: %+v", hoy.Tags)
	}
	if hoy.URL != "" {
		t.Fatalf("expected empty URL in notification payload, got %q", hoy.URL)
	}
	if !strings.Contains(hoy.Summary, "30 Nov") || !strings.Contains(hoy.Summary, "13:00 h") {
		t.Fatalf("expected date and time in HOY summary, got %q", hoy.Summary)
	}

	// 2. Second run (now initialized, same day): emits MAÑANA ONLY for CONFIRMADO (zzz-v34), NOT for RUMOR (snoopy-bk).
	alerts, dirty = engine.Evaluate(data, now)
	if !dirty {
		t.Fatalf("expected dirty=true when MAÑANA alert fires")
	}
	if len(alerts) != 1 || alerts[0].ID != "zzz-v34" || alerts[0].Badge != "MAÑANA" {
		t.Fatalf("expected 1 MAÑANA alert for zzz-v34, got %+v", alerts)
	}
	if alerts[0].URL != "" {
		t.Fatalf("expected empty URL in MAÑANA alert, got %q", alerts[0].URL)
	}
	if alerts[0].Source != "HoYoverse" || alerts[0].Franchise != "Zenless Zone Zero" || alerts[0].CategoryKey != "videojuegos" {
		t.Fatalf("unexpected MAÑANA enriched fields: %+v", alerts[0])
	}

	// 3. Third run (no changes, same day): 0 alerts and dirty=false.
	alerts, dirty = engine.Evaluate(data, now)
	if dirty {
		t.Fatalf("expected dirty=false when nothing changed")
	}
	if len(alerts) != 0 {
		t.Fatalf("expected 0 alerts on repeat evaluation, got %+v", alerts)
	}

	// 4. Add 1 brand-new item -> NUEVO alert with enriched fields and zero URLs.
	data.Roadmap = append(data.Roadmap, RadarItem{
		ID:          "steam-sale",
		FechaInicio: "2026-12-05",
		Estado:      "CONFIRMADO",
		Categoria:   "videojuegos",
		Franquicia:  "Steam",
		Titulo:      "Rebajas de Invierno Steam",
		Resumen:     "Descuentos en miles de juegos https://store.steampowered.com/sale.",
		Fuente:      "Valve / Steam",
		Etiquetas:   []string{"Steam", "Oferta"},
	})
	alerts, dirty = engine.Evaluate(data, now)
	if !dirty {
		t.Fatalf("expected dirty=true for new item")
	}
	if len(alerts) != 1 || alerts[0].ID != "steam-sale" || alerts[0].Badge != "NUEVO" {
		t.Fatalf("expected 1 NUEVO alert for steam-sale, got %+v", alerts)
	}
	if alerts[0].URL != "" || strings.Contains(alerts[0].Summary, "https://") {
		t.Fatalf("expected zero URLs in NUEVO payload, got URL=%q Summary=%q", alerts[0].URL, alerts[0].Summary)
	}
	if alerts[0].Source != "Valve / Steam" || alerts[0].Franchise != "Steam" || !reflect.DeepEqual(alerts[0].Tags, []string{"Steam", "Oferta"}) {
		t.Fatalf("unexpected NUEVO enriched fields: %+v", alerts[0])
	}
}

func TestRadarCheckOnceDirtyFlagSkipsSaveState(t *testing.T) {
	radarDir := t.TempDir()
	jsDir := filepath.Join(radarDir, "js")
	if err := os.MkdirAll(jsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	dataPath := filepath.Join(jsDir, "data.js")
	if err := os.WriteFile(dataPath, []byte(sampleRadarDataJS), 0o644); err != nil {
		t.Fatal(err)
	}

	statePath := filepath.Join(t.TempDir(), "radar_state.json")
	var emitted []RadarAlertPayload
	engine, err := NewRadarEngine(radarDir, statePath, "", func(eventType string, data any) {
		if eventType != "radar.alert" {
			t.Errorf("unexpected event type: %s", eventType)
		}
		if payload, ok := data.(RadarAlertPayload); ok {
			emitted = append(emitted, payload)
		}
	})
	if err != nil {
		t.Fatalf("NewRadarEngine failed: %v", err)
	}

	fixedNow := time.Date(2026, 11, 30, 10, 0, 0, 0, time.Local)
	engine.nowFn = func() time.Time { return fixedNow }

	saveCount := 0
	engine.saveStateFn = func(path string, st *RadarState) error {
		saveCount++
		return SaveRadarState(path, st)
	}

	// First CheckOnce: seeds + HOY -> dirty=true -> saveCount=1
	if err := engine.CheckOnce(context.Background()); err != nil {
		t.Fatalf("CheckOnce #1 failed: %v", err)
	}
	if saveCount != 1 {
		t.Fatalf("expected saveCount=1 after first check, got %d", saveCount)
	}

	// Second CheckOnce: MAÑANA fires -> dirty=true -> saveCount=2
	if err := engine.CheckOnce(context.Background()); err != nil {
		t.Fatalf("CheckOnce #2 failed: %v", err)
	}
	if saveCount != 2 {
		t.Fatalf("expected saveCount=2 after MAÑANA check, got %d", saveCount)
	}

	// Third CheckOnce: unchanged -> dirty=false -> saveCount MUST stay 2!
	if err := engine.CheckOnce(context.Background()); err != nil {
		t.Fatalf("CheckOnce #3 failed: %v", err)
	}
	if saveCount != 2 {
		t.Fatalf("expected saveCount to remain 2 when state is clean, got %d", saveCount)
	}
	if len(emitted) != 2 {
		t.Fatalf("expected 2 total emitted alerts (HOY + MAÑANA), got %d", len(emitted))
	}
}

func TestRadarStateMigrationFromLegacy(t *testing.T) {
	radarDir := t.TempDir()
	jsDir := filepath.Join(radarDir, "js")
	if err := os.MkdirAll(jsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(jsDir, "data.js"), []byte(sampleRadarDataJS), 0o644); err != nil {
		t.Fatal(err)
	}

	tmpBase := t.TempDir()
	legacyPath := filepath.Join(tmpBase, "RadarNovedades", "state.json")
	newPath := filepath.Join(tmpBase, "MEKA", "radar_state.json")

	legacyState := &RadarState{
		Initialized: true,
		KnownIDs: map[string]bool{
			"fortnite-cap7": true,
			"zzz-v34":       true,
			"snoopy-bk":     true,
		},
		SentToday: map[string]string{
			"fortnite-cap7": "2026-11-30",
		},
		SentTomorrow: map[string]string{
			"zzz-v34": "2026-12-01",
		},
	}
	if err := SaveRadarState(legacyPath, legacyState); err != nil {
		t.Fatalf("SaveRadarState legacy failed: %v", err)
	}

	var emitted []RadarAlertPayload
	engine, err := NewRadarEngine(radarDir, newPath, legacyPath, func(_ string, data any) {
		if payload, ok := data.(RadarAlertPayload); ok {
			emitted = append(emitted, payload)
		}
	})
	if err != nil {
		t.Fatalf("NewRadarEngine failed: %v", err)
	}
	engine.nowFn = func() time.Time { return time.Date(2026, 11, 30, 10, 0, 0, 0, time.Local) }

	if err := engine.CheckOnce(context.Background()); err != nil {
		t.Fatalf("CheckOnce failed: %v", err)
	}
	if len(emitted) != 0 {
		t.Fatalf("expected 0 duplicate alerts after migrating legacy state, got %+v", emitted)
	}
	if _, err := os.Stat(newPath); err != nil {
		t.Fatalf("expected migrated state to be saved at %s: %v", newPath, err)
	}
}

func TestRadarFileSignatureChangeDetection(t *testing.T) {
	tmpFile := filepath.Join(t.TempDir(), "data.js")
	if sig := radarFileSignature(tmpFile); sig.valid {
		t.Fatalf("expected invalid signature for missing file")
	}

	if err := os.WriteFile(tmpFile, []byte("window.RADAR_CONFIG = {};"), 0o644); err != nil {
		t.Fatal(err)
	}
	sig1 := radarFileSignature(tmpFile)
	if !sig1.valid {
		t.Fatalf("expected valid signature for existing file")
	}
	sig2 := radarFileSignature(tmpFile)
	if sig1 != sig2 {
		t.Fatalf("expected identical signatures for unchanged file: %+v vs %+v", sig1, sig2)
	}

	// Change content (size) and mtime.
	if err := os.WriteFile(tmpFile, []byte("window.RADAR_CONFIG = { titulo: 'updated' };"), 0o644); err != nil {
		t.Fatal(err)
	}
	future := time.Now().Add(2 * time.Second)
	_ = os.Chtimes(tmpFile, future, future)

	sig3 := radarFileSignature(tmpFile)
	if !sig3.valid || sig3 == sig1 {
		t.Fatalf("expected changed signature after update: %+v vs %+v", sig1, sig3)
	}
}

func TestResolveRadarDirFromRoots(t *testing.T) {
	fakeDrive := t.TempDir()
	novedadesDir := filepath.Join(fakeDrive, "Mi unidad", "Novedades Demo")
	radarAppDir := filepath.Join(novedadesDir, "radar-app")
	if err := os.MkdirAll(filepath.Join(novedadesDir, "js"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(radarAppDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(novedadesDir, "js", "data.js"), []byte(sampleRadarDataJS), 0o644); err != nil {
		t.Fatal(err)
	}

	// Auto-scan resolves parent folder containing js/data.js
	got := resolveRadarDirFromRoots("", "", []string{fakeDrive})
	if got != novedadesDir {
		t.Fatalf("expected auto-scan to resolve %q, got %q", novedadesDir, got)
	}

	// Explicit pointing at radar-app resolves parent folder containing js/data.js
	got = resolveRadarDirFromRoots(radarAppDir, "", nil)
	if got != novedadesDir {
		t.Fatalf("expected explicit radar-app to resolve %q, got %q", novedadesDir, got)
	}

	// Missing everywhere returns empty string
	got = resolveRadarDirFromRoots("", "", []string{t.TempDir()})
	if got != "" {
		t.Fatalf("expected empty string when not found, got %q", got)
	}
}

func TestNormalizeRadarSheetCSVURL(t *testing.T) {
	const fakeID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"
	wantBase := "https://docs.google.com/spreadsheets/d/" + fakeID + "/export?format=csv"

	cases := []struct {
		name string
		in   string
		want string
	}{
		{"edit_link", "https://docs.google.com/spreadsheets/d/" + fakeID + "/edit?usp=drivesdk", wantBase},
		{"edit_with_gid", "https://docs.google.com/spreadsheets/d/" + fakeID + "/edit?gid=42#gid=42", wantBase + "&gid=42"},
		{"export_csv", wantBase, wantBase},
		{"bare_id", fakeID, wantBase},
		{"loopback_http", "http://127.0.0.1:8080/sheet.csv", "http://127.0.0.1:8080/sheet.csv"},
		{"reject_http_remote", "http://example.com/sheet.csv", ""},
		{"reject_https_third_party", "https://evil.example/sheet.csv", ""},
		{"empty", "   ", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := normalizeRadarSheetCSVURL(tc.in); got != tc.want {
				t.Fatalf("normalizeRadarSheetCSVURL(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestParseRadarCSVAndFormatDataJS(t *testing.T) {
	const sampleCSV = "\xEF\xBB\xBF" + `id,tipo,fecha_inicio,fecha_fin,fecha_texto,hora,estado,categoria,franquicia,titulo,resumen,disponibilidad_mx,fuente,etiquetas
epic-free-test,roadmap,2026-11-30,2026-12-03,Hasta 3 dic,10:00 h,CONFIRMADO,videojuegos,Epic Games Store,Juego gratis Epic: Bread & Fred,"Gratis por tiempo limitado.",Global,Epic Games Store,Epic Games|Juegos Gratis
activo-demo,activo,,,,,ACTIVO,tech_ia,OpenAI,Novedad tech en Radar,"Resumen corto.",Global,Blog Oficial,Tech|IA
`
	fixedNow := time.Date(2026, 11, 30, 12, 0, 0, 0, time.Local)
	data, err := ParseRadarCSV([]byte(sampleCSV), fixedNow)
	if err != nil {
		t.Fatalf("ParseRadarCSV failed: %v", err)
	}
	if len(data.Roadmap) != 1 || len(data.Activos) != 1 {
		t.Fatalf("expected 1 roadmap and 1 activo, got %d and %d", len(data.Roadmap), len(data.Activos))
	}
	if data.Roadmap[0].Fuente != "Epic Games Store" || !reflect.DeepEqual(data.Roadmap[0].Etiquetas, []string{"Epic Games", "Juegos Gratis"}) {
		t.Fatalf("unexpected roadmap item: %+v", data.Roadmap[0])
	}
	if _, ok := data.Categories["tech_ia"]; !ok {
		t.Fatalf("expected custom category tech_ia to be auto-created")
	}

	jsBytes, err := FormatRadarDataJS(data)
	if err != nil {
		t.Fatalf("FormatRadarDataJS failed: %v", err)
	}
	roundTrip, err := ParseRadarDataJS(jsBytes)
	if err != nil {
		t.Fatalf("ParseRadarDataJS round-trip failed: %v", err)
	}
	if len(roundTrip.Roadmap) != 1 || roundTrip.Roadmap[0].ID != "epic-free-test" {
		t.Fatalf("unexpected round-trip roadmap: %+v", roundTrip.Roadmap)
	}
	if len(roundTrip.Activos) != 1 || roundTrip.Activos[0].ID != "activo-demo" {
		t.Fatalf("unexpected round-trip activos: %+v", roundTrip.Activos)
	}
}

func TestRadarCheckSheetOnceWithMockHTTP(t *testing.T) {
	mode := "initial"
	const etagV1 = `"v1"`
	const csvV1 = `id,tipo,fecha_inicio,fecha_fin,fecha_texto,hora,estado,categoria,franquicia,titulo,resumen,disponibilidad_mx,fuente,etiquetas
epic-free-game,roadmap,2026-11-30,2026-12-03,Hasta 3 dic,10:00 h,HOY,videojuegos,Epic Games Store,Juegos gratis Epic Games: Bread & Fred,"Gratis en Epic.",Global,Epic Games Store,Epic Games|Juegos Gratis
`
	const csvV2 = csvV1 + `steam-free-game,roadmap,2026-12-01,2026-12-15,Hasta 15 dic,Por confirmar,CONFIRMADO,videojuegos,Steam,Juego gratis Steam: Ruins To Fortress,"Gratis antes de v1.0.",Global,Steam Oficial,Steam|Juegos Gratis
`

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch mode {
		case "initial":
			if r.Header.Get("If-None-Match") == etagV1 {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("Content-Type", "text/csv; charset=utf-8")
			w.Header().Set("ETag", etagV1)
			_, _ = w.Write([]byte(csvV1))
		case "updated":
			w.Header().Set("Content-Type", "text/csv; charset=utf-8")
			w.Header().Set("ETag", `"v2"`)
			_, _ = w.Write([]byte(csvV2))
		case "html_login":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html><body>Sign in</body></html>"))
		}
	}))
	defer srv.Close()

	radarDir := t.TempDir()
	statePath := filepath.Join(t.TempDir(), "radar_state.json")
	var emitted []RadarAlertPayload
	engine, err := NewRadarEngine(radarDir, statePath, "", func(eventType string, data any) {
		if eventType == "radar.alert" {
			if payload, ok := data.(RadarAlertPayload); ok {
				emitted = append(emitted, payload)
			}
		}
	})
	if err != nil {
		t.Fatalf("NewRadarEngine failed: %v", err)
	}
	engine.sheetCSVURL = srv.URL + "/export?format=csv"
	engine.nowFn = func() time.Time { return time.Date(2026, 11, 30, 12, 0, 0, 0, time.Local) }

	saveCount := 0
	engine.saveStateFn = func(path string, st *RadarState) error {
		saveCount++
		return SaveRadarState(path, st)
	}

	// 1. Initial fetch: emits HOY alert and writes js/data.js
	if err := engine.CheckSheetOnce(context.Background()); err != nil {
		t.Fatalf("CheckSheetOnce initial failed: %v", err)
	}
	if len(emitted) != 1 || emitted[0].ID != "epic-free-game" || emitted[0].Badge != "HOY" {
		t.Fatalf("expected HOY alert for epic-free-game, got %+v", emitted)
	}
	if saveCount != 1 {
		t.Fatalf("expected saveCount=1, got %d", saveCount)
	}
	if _, err := os.Stat(filepath.Join(radarDir, "js", "data.js")); err != nil {
		t.Fatalf("expected js/data.js to be synced locally: %v", err)
	}

	// 2. Second fetch returns 304 Not Modified -> 0 new alerts, 0 disk writes
	if err := engine.CheckSheetOnce(context.Background()); err != nil {
		t.Fatalf("CheckSheetOnce 304 failed: %v", err)
	}
	if len(emitted) != 1 || saveCount != 1 {
		t.Fatalf("expected no extra alerts or saves on 304, got emitted=%d saveCount=%d", len(emitted), saveCount)
	}

	// 3. Updated sheet with new Steam row -> emits NUEVO alert for Steam
	mode = "updated"
	if err := engine.CheckSheetOnce(context.Background()); err != nil {
		t.Fatalf("CheckSheetOnce updated failed: %v", err)
	}
	if len(emitted) != 2 || emitted[1].ID != "steam-free-game" || emitted[1].Badge != "NUEVO" {
		t.Fatalf("expected NUEVO alert for steam-free-game, got %+v", emitted)
	}
	if saveCount != 2 {
		t.Fatalf("expected saveCount=2 after Steam row, got %d", saveCount)
	}

	// 4. HTML redirect is cleanly rejected without mutating state
	mode = "html_login"
	if err := engine.CheckSheetOnce(context.Background()); err == nil {
		t.Fatalf("expected error on text/html response")
	}
	if len(emitted) != 2 || saveCount != 2 {
		t.Fatalf("expected HTML failure not to emit alerts or write state")
	}
}

func TestRadarRecentAlertsOrderingCacheAndCap(t *testing.T) {
	prevEngine := getActiveRadarEngine()
	prevDir, prevHTML, prevSheet := getActiveRadarExplicitConfig()
	t.Cleanup(func() {
		setActiveRadarEngine(prevEngine)
		setActiveRadarExplicitConfig(prevDir, prevHTML, prevSheet)
	})

	radarDir := t.TempDir()
	jsDir := filepath.Join(radarDir, "js")
	if err := os.MkdirAll(jsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	now := time.Date(2026, 12, 2, 14, 0, 0, 0, time.Local)
	data := &RadarData{
		Config: RadarConfig{
			Titulo: "Radar de Novedades",
			HoyISO: "2026-12-02",
		},
		Categories: defaultRadarCategories(),
		Roadmap: []RadarItem{
			{
				ID:          "past-old",
				FechaInicio: "2026-11-20",
				FechaFin:    "2026-11-20",
				FechaTexto:  "20 Nov",
				Estado:      "PASADO",
				Categoria:   "videojuegos",
				Titulo:      "Evento pasado antiguo",
				Resumen:     "Ya terminó.",
			},
			{
				ID:          "fc-mobile-ending-soon",
				FechaInicio: "2026-11-28",
				FechaFin:    "2026-12-03",
				FechaTexto:  "28 Nov – 3 Dic",
				Estado:      "ACTIVO",
				Categoria:   "videojuegos",
				Franquicia:  "EA Sports FC Mobile",
				Titulo:      "FC Mobile UCL Termina Pronto",
				Resumen:     "Evento en curso que termina mañana.",
				Fuente:      "EA Sports",
				Etiquetas:   []string{"FC Mobile", "UCL"},
			},
			{
				ID:          "future-later-far",
				FechaInicio: "2026-12-10",
				FechaFin:    "2026-12-12",
				FechaTexto:  "10 Dic",
				Estado:      "CONFIRMADO",
				Categoria:   "videojuegos",
				Titulo:      "The Game Awards 2026",
				Resumen:     "Anuncios globales.",
			},
			{
				ID:          "upcoming-soon-3d",
				FechaInicio: "2026-12-04",
				FechaFin:    "2026-12-06",
				FechaTexto:  "4 Dic",
				Hora:        "18:00 h",
				Estado:      "CONFIRMADO",
				Categoria:   "coleccionables",
				Titulo:      "Lanzamiento próximo en 2 días",
				Resumen:     "Disponible en tienda.",
			},
			{
				ID:          "steam-winter",
				FechaInicio: "2026-12-03",
				FechaFin:    "2026-12-17",
				FechaTexto:  "3 Dic",
				Hora:        "12:00 h",
				Estado:      "CONFIRMADO",
				Categoria:   "videojuegos",
				Franquicia:  "Steam",
				Titulo:      "Rebajas de Steam",
				Resumen:     "Descuentos de temporada.",
				Fuente:      "Steam",
			},
			{
				ID:          "epic-free-hoy",
				FechaInicio: "2026-12-02",
				FechaFin:    "2026-12-09",
				FechaTexto:  "Hoy",
				Hora:        "10:00 h",
				Estado:      "HOY",
				Categoria:   "videojuegos",
				Franquicia:  "Epic Games Store",
				Titulo:      "Juego gratis semanal en Epic Games",
				Resumen:     "Reclámalo hoy sin costo.",
				Fuente:      "Epic Games",
			},
		},
		Activos: []RadarItem{
			{
				ID:         "activo-permanente-sin-cierre",
				Estado:     "ACTIVO",
				Categoria:  "coleccionables",
				Franquicia: "Snoopy",
				Titulo:     "Colección Snoopy vigente",
				Resumen:    "Disponible en tiendas todo el mes.",
			},
		},
	}

	// Add extra upcoming items within +2 days so total session items exceed 8 and verify the 8-item cap.
	for i := 0; i < 12; i++ {
		data.Roadmap = append(data.Roadmap, RadarItem{
			ID:          "extra-soon-" + string(rune('a'+i)),
			FechaInicio: "2026-12-04",
			FechaFin:    "2026-12-05",
			Estado:      "CONFIRMADO",
			Categoria:   "videojuegos",
			Titulo:      "Extra Próximo " + string(rune('A'+i)),
			Resumen:     "Ítem próximo para probar límite.",
		})
	}

	jsBytes, err := FormatRadarDataJS(data)
	if err != nil {
		t.Fatalf("FormatRadarDataJS failed: %v", err)
	}
	dataPath := filepath.Join(jsDir, "data.js")
	if err := os.WriteFile(dataPath, jsBytes, 0o644); err != nil {
		t.Fatal(err)
	}

	statePath := filepath.Join(t.TempDir(), "radar_state.json")
	engine, err := NewRadarEngine(radarDir, statePath, "", nil)
	if err != nil {
		t.Fatalf("NewRadarEngine failed: %v", err)
	}
	engine.nowFn = func() time.Time { return now }
	setActiveRadarEngine(engine)

	// 1. Session load caps at 8 and orders HOY -> SE VA PRONTO -> MAÑANA -> PRÓXIMO, omitting past/distant/undated.
	recent := getRecentRadarAlerts(radarMaxRecentAlerts)
	if len(recent) != radarMaxRecentAlerts {
		t.Fatalf("expected %d capped items, got %d", radarMaxRecentAlerts, len(recent))
	}
	for _, r := range recent {
		if r.ID == "past-old" || r.ID == "future-later-far" || r.ID == "activo-permanente-sin-cierre" {
			t.Fatalf("unexpected non-imminent/past item in session alerts: %+v", r)
		}
	}
	if recent[0].ID != "epic-free-hoy" || recent[0].Badge != "HOY" || recent[0].Kind != "today" {
		t.Fatalf("expected #0 to be HOY epic-free-hoy, got %+v", recent[0])
	}
	if recent[1].ID != "fc-mobile-ending-soon" || recent[1].Badge != "SE VA PRONTO" || recent[1].Kind != "ending_soon" {
		t.Fatalf("expected #1 to be SE VA PRONTO fc-mobile-ending-soon, got %+v", recent[1])
	}
	if recent[2].ID != "steam-winter" || recent[2].Badge != "MAÑANA" || recent[2].Kind != "upcoming" {
		t.Fatalf("expected #2 to be MAÑANA steam-winter, got %+v", recent[2])
	}
	if recent[3].ID != "upcoming-soon-3d" || recent[3].Badge != "PRÓXIMO" {
		t.Fatalf("expected #3 to be PRÓXIMO upcoming-soon-3d, got %+v", recent[3])
	}

	// 2. Subsequent call serves from memory cache even if js/data.js is temporarily removed.
	if err := os.Remove(dataPath); err != nil {
		t.Fatal(err)
	}
	cached := getRecentRadarAlerts(4)
	if len(cached) != 4 || cached[0].ID != "epic-free-hoy" || cached[1].ID != "fc-mobile-ending-soon" {
		t.Fatalf("expected cached slice to persist without re-reading removed file, got %+v", cached)
	}

	// 3. Adding a new valid item during live session surfaces it as NUEVO at the front, while expired new items are ignored.
	_, _ = engine.Evaluate(data, now) // initial seed
	_, _ = engine.Evaluate(data, now) // drain initial MAÑANA alerts before adding live item
	data.Roadmap = append(data.Roadmap,
		RadarItem{
			ID:          "brand-new-session",
			FechaInicio: "2026-12-18",
			Estado:      "CONFIRMADO",
			Categoria:   "coleccionables",
			Titulo:      "Nueva figura anunciada",
			Resumen:     "Preventa confirmada hoy.",
		},
		RadarItem{
			ID:          "expired-new-item",
			FechaInicio: "2026-11-10",
			FechaFin:    "2026-11-12",
			Estado:      "PASADO",
			Categoria:   "coleccionables",
			Titulo:      "Evento viejo ya expirado",
			Resumen:     "No debe notificar.",
		},
	)
	emitted, _ := engine.Evaluate(data, now)
	if len(emitted) != 1 || emitted[0].ID != "brand-new-session" || emitted[0].Badge != "NUEVO" {
		t.Fatalf("expected only non-expired NUEVO alert to emit, got %+v", emitted)
	}
	withSession := engine.RecentAlerts(radarMaxRecentAlerts)
	if len(withSession) == 0 || withSession[0].ID != "brand-new-session" || withSession[0].Badge != "NUEVO" {
		t.Fatalf("expected live session NUEVO item at index 0, got %+v", withSession)
	}

	// 4. Day rollover recomputes HOY and ÚLTIMO DÍA badges automatically.
	now = time.Date(2026, 12, 3, 9, 0, 0, 0, time.Local)
	rolled := engine.RecentAlerts(radarMaxRecentAlerts)
	foundTodaySteam := false
	foundLastDayFC := false
	for _, r := range rolled {
		if r.ID == "steam-winter" && r.Badge == "HOY" {
			foundTodaySteam = true
		}
		if r.ID == "fc-mobile-ending-soon" && r.Badge == "ÚLTIMO DÍA" {
			foundLastDayFC = true
		}
	}
	if !foundTodaySteam || !foundLastDayFC {
		t.Fatalf("expected steam-winter=HOY and fc-mobile-ending-soon=ÚLTIMO DÍA after rollover, got %+v", rolled)
	}
}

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
