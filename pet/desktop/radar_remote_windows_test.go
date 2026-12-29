//go:build windows

package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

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
