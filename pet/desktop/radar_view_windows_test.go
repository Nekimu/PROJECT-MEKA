//go:build windows

package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeTimedTestFile(t *testing.T, path, content string, mod time.Time) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, mod, mod); err != nil {
		t.Fatal(err)
	}
}

func TestVersionedDriveAssetResolutionAndSecurity(t *testing.T) {
	dir := t.TempDir()
	baseTime := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)

	oldHTML := filepath.Join(dir, "index.html")
	v1HTML := filepath.Join(dir, "index (1).html")
	v2HTML := filepath.Join(dir, "index (2).html")
	writeTimedTestFile(t, oldHTML, "<html>old</html>", baseTime)
	writeTimedTestFile(t, v1HTML, "<html>v1</html>", baseTime.Add(2*time.Hour))

	if got := resolveRadarDashboardIndexPath(dir); got != v1HTML {
		t.Fatalf("expected newer versioned html %q, got %q", v1HTML, got)
	}

	writeTimedTestFile(t, v2HTML, "<html>v2</html>", baseTime.Add(4*time.Hour))
	if got := resolveRadarDashboardIndexPath(dir); got != v2HTML {
		t.Fatalf("expected newest versioned html %q, got %q", v2HTML, got)
	}

	// Unrelated multiple *.html files without index*.html must still be rejected.
	multiDir := t.TempDir()
	writeTimedTestFile(t, filepath.Join(multiDir, "alpha.html"), "<html>a</html>", baseTime)
	writeTimedTestFile(t, filepath.Join(multiDir, "beta.html"), "<html>b</html>", baseTime.Add(time.Hour))
	if got := resolveRadarDashboardIndexPath(multiDir); got != "" {
		t.Fatalf("expected empty resolution when multiple unrelated html exist, got %q", got)
	}

	// Loopback HTTP URLs must stay rejected by isAllowedExternalURL for external callers.
	if _, ok := isAllowedExternalURL("http://127.0.0.1:8766/radar-view/"); ok {
		t.Fatalf("isAllowedExternalURL must continue rejecting external http:// URLs")
	}

	cssDir := filepath.Join(dir, "css")
	writeTimedTestFile(t, filepath.Join(cssDir, "styles.css"), "/*old*/", baseTime)
	v4CSS := filepath.Join(cssDir, "styles (4).css")
	writeTimedTestFile(t, v4CSS, "/*new4*/", baseTime.Add(3*time.Hour))
	if gotCSS, verCSS := resolveLatestVersionedFile(cssDir, "styles", []string{".css"}); !verCSS || gotCSS != v4CSS {
		t.Fatalf("expected (%q, true), got (%q, %v)", v4CSS, gotCSS, verCSS)
	}

	jsDir := filepath.Join(dir, "js")
	writeTimedTestFile(t, filepath.Join(jsDir, "app.js"), "//old", baseTime)
	v3JS := filepath.Join(jsDir, "app (3).js")
	writeTimedTestFile(t, v3JS, "//new3", baseTime.Add(3*time.Hour))
	if gotJS, verJS := resolveLatestVersionedFile(jsDir, "app", []string{".js"}); !verJS || gotJS != v3JS {
		t.Fatalf("expected (%q, true), got (%q, %v)", v3JS, gotJS, verJS)
	}
}

func TestFormatRadarDataJSWithMetaPreservation(t *testing.T) {
	data := &RadarData{
		Config:  RadarConfig{Titulo: "Radar", HoyISO: "2026-12-15"},
		Roadmap: []RadarItem{{ID: "e1", Titulo: "Evento"}},
		Activos: []RadarItem{},
	}
	validMeta := json.RawMessage(`{"Fortnite":{"emoji":"🎮"}}`)
	out, err := FormatRadarDataJSWithMeta(data, validMeta)
	if err != nil {
		t.Fatal(err)
	}
	text := string(out)
	if !strings.Contains(text, `window.RADAR_FRANCHISE_META = {"Fortnite":{"emoji":"🎮"}};`) {
		t.Fatalf("expected RADAR_FRANCHISE_META preserved in output:\n%s", text)
	}

	badOut, err := FormatRadarDataJSWithMeta(data, json.RawMessage(`{broken`))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(badOut), "RADAR_FRANCHISE_META") {
		t.Fatalf("invalid JSON metadata must be ignored")
	}
}

func TestServeRadarDashboardViewEndpointsAndSecurity(t *testing.T) {
	prevEngine := getActiveRadarEngine()
	prevDir, prevHTML, prevSheet := getActiveRadarExplicitConfig()
	prevDriveRootsFn := radarDriveRootsFn
	radarDriveRootsFn = func() []string { return nil }
	t.Cleanup(func() {
		setActiveRadarEngine(prevEngine)
		setActiveRadarExplicitConfig(prevDir, prevHTML, prevSheet)
		radarDriveRootsFn = prevDriveRootsFn
	})

	radarDir := t.TempDir()
	t0 := time.Date(2026, 11, 30, 9, 0, 0, 0, time.UTC)
	tNew := time.Date(2026, 12, 15, 10, 40, 0, 0, time.UTC)

	writeTimedTestFile(t, filepath.Join(radarDir, "index.html"), "<html>old</html>", t0)
	writeTimedTestFile(t, filepath.Join(radarDir, "index (1).html"), "<html>Colección Cristal Tintado</html>", tNew)
	writeTimedTestFile(t, filepath.Join(radarDir, "css", "styles.css"), "body{color:red}", t0)
	writeTimedTestFile(t, filepath.Join(radarDir, "css", "styles (4).css"), "body{color:blue}", tNew)
	writeTimedTestFile(t, filepath.Join(radarDir, "js", "app.js"), "console.log('old');", t0)
	writeTimedTestFile(t, filepath.Join(radarDir, "js", "app (3).js"), "console.log('new3');", tNew)
	writeTimedTestFile(
		t,
		filepath.Join(radarDir, "js", "data.js"),
		"// Generado automáticamente por Project MEKA.\nwindow.RADAR_FRANCHISE_META = {\"Fortnite\":{\"emoji\":\"🎮\"}};\nwindow.RADAR_ROADMAP = [{\"id\":\"live-1\"}];\n",
		tNew.Add(time.Minute),
	)
	writeTimedTestFile(
		t,
		filepath.Join(radarDir, "js", "data (3).js"),
		"window.RADAR_FRANCHISE_META = {\n  \"Fortnite\": {\"logo\": \"assets/Fornite.jpg\"},\n  \"Google Antigravity\": {\"logo\": \"assets/Antigravity.png\"}\n};\n",
		tNew,
	)
	writeTimedTestFile(t, filepath.Join(radarDir, "assets", "favicon.svg"), "<svg></svg>", t0)
	writeTimedTestFile(t, filepath.Join(radarDir, "assets", "Genshin Impact.png"), "PNGDATA", t0)
	writeTimedTestFile(t, filepath.Join(radarDir, "assets", "evil.exe"), "MZ", t0)
	writeTimedTestFile(t, filepath.Join(radarDir, "Radar_Novedades_DB.gsheet"), "{}", t0)

	engine, err := NewRadarEngine(radarDir, filepath.Join(t.TempDir(), "state.json"), "", nil)
	if err != nil {
		t.Fatal(err)
	}
	setActiveRadarEngine(engine)

	getReq := func(target string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, target, nil)
		rec := httptest.NewRecorder()
		serveRadarDashboardView(rec, req)
		return rec
	}

	if rec := getReq("/radar-view/"); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "Cristal Tintado") {
		t.Fatalf("GET /radar-view/ failed: code=%d body=%q", rec.Code, rec.Body.String())
	} else if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}

	if rec := getReq("/radar-view/css/styles.css"); rec.Code != http.StatusOK || rec.Body.String() != "body{color:blue}" {
		t.Fatalf("GET styles.css failed: code=%d body=%q", rec.Code, rec.Body.String())
	}
	if rec := getReq("/radar-view/js/app.js"); rec.Code != http.StatusOK || rec.Body.String() != "console.log('new3');" {
		t.Fatalf("GET app.js failed: code=%d body=%q", rec.Code, rec.Body.String())
	}
	if rec := getReq("/radar-view/js/data.js"); rec.Code != http.StatusOK ||
		!strings.Contains(rec.Body.String(), "live-1") ||
		!strings.Contains(rec.Body.String(), "assets/Fornite.jpg") ||
		!strings.Contains(rec.Body.String(), "Google Antigravity") {
		t.Fatalf("GET data.js did not combine live roadmap with newest meta: code=%d body=%q", rec.Code, rec.Body.String())
	}
	if rec := getReq("/radar-view/assets/favicon.svg"); rec.Code != http.StatusOK || !strings.Contains(rec.Header().Get("Content-Type"), "image/svg+xml") {
		t.Fatalf("GET asset favicon failed: code=%d ct=%q", rec.Code, rec.Header().Get("Content-Type"))
	}
	if rec := getReq("/radar-view/assets/Genshin%20Impact.png"); rec.Code != http.StatusOK || !strings.Contains(rec.Header().Get("Content-Type"), "image/png") {
		t.Fatalf("GET asset with space failed: code=%d ct=%q", rec.Code, rec.Header().Get("Content-Type"))
	}

	blocked := []string{
		"/radar-view/Radar_Novedades_DB.gsheet",
		"/radar-view/radar-app/RadarNovedades.exe",
		"/radar-view/assets/../index.html",
		"/radar-view/assets/..%2Findex.html",
		"/radar-view/assets/evil.exe",
		"/radar-view/sub/secret.html",
	}
	for _, b := range blocked {
		if rec := getReq(b); rec.Code != http.StatusNotFound {
			t.Errorf("expected 404 for blocked path %q, got %d", b, rec.Code)
		}
	}

	postReq := httptest.NewRequest(http.MethodPost, "/radar-view/", nil)
	postRec := httptest.NewRecorder()
	serveRadarDashboardView(postRec, postReq)
	if postRec.Code != http.StatusMethodNotAllowed {
		t.Errorf("expected 405 for POST, got %d", postRec.Code)
	}
}
