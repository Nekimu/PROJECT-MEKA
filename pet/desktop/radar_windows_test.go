//go:build windows

package main

import (
	"context"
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
