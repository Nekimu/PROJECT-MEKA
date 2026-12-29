package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestResolveWebDir(t *testing.T) {
	dir, err := resolveWebDir("")
	if err != nil {
		t.Fatalf("resolveWebDir falló: %v", err)
	}
	if err := runSelfTest(dir); err != nil {
		t.Fatalf("runSelfTest falló en %s: %v", dir, err)
	}
}

func TestWebHandlerServesPixelArtAndManifest(t *testing.T) {
	dir, err := resolveWebDir("")
	if err != nil {
		t.Fatalf("resolveWebDir falló: %v", err)
	}

	ts := httptest.NewServer(newWebHandler(dir))
	defer ts.Close()

	cases := []struct {
		path         string
		contentType  string
		cacheControl string
	}{
		{"/healthz", "application/json", ""},
		{"/index.html", "text/html", "no-cache"},
		{"/pet.css", "text/css", "no-cache"},
		{"/favicon.ico", "image/x-icon", "max-age=3600"},
		{"/skins/manifest.js", "application/javascript", "no-cache"},
		{"/skins/hana/idle.webp", "image/webp", "max-age=3600"},
		{"/skins/2b/idle.webp", "image/webp", "max-age=3600"},
	}

	for _, tc := range cases {
		resp, err := http.Get(ts.URL + tc.path)
		if err != nil {
			t.Fatalf("GET %s falló: %v", tc.path, err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			t.Fatalf("GET %s devolvió %d (esperado 200)", tc.path, resp.StatusCode)
		}
		if len(body) == 0 {
			t.Fatalf("GET %s devolvió cuerpo vacío", tc.path)
		}
		ct := resp.Header.Get("Content-Type")
		if !strings.Contains(ct, tc.contentType) {
			t.Errorf("GET %s Content-Type = %q; se esperaba que contuviera %q", tc.path, ct, tc.contentType)
		}
		if tc.cacheControl != "" {
			cc := resp.Header.Get("Cache-Control")
			if !strings.Contains(cc, tc.cacheControl) {
				t.Errorf("GET %s Cache-Control = %q; se esperaba que contuviera %q", tc.path, cc, tc.cacheControl)
			}
		}
	}
}

func TestBuildCompanionURL(t *testing.T) {
	cfg := Config{
		CoreURL: "ws://127.0.0.1:8765/v1/events?token=leaked-core-tok&keep=1",
		Token:   "secret-api-token-123",
		Skin:    "hana",
	}
	got := buildCompanionURL("127.0.0.1:8766", cfg)
	if !strings.Contains(got, "desktop=1") || !strings.Contains(got, "skin=hana") {
		t.Fatalf("URL generada inesperada: %s", got)
	}
	if strings.Contains(got, "token=") || strings.Contains(got, "secret-api-token-123") || strings.Contains(got, "leaked-core-tok") {
		t.Fatalf("la URL companion nunca debe contener token en query: %s", got)
	}
	if !strings.Contains(got, "keep%3D1") {
		t.Fatalf("parámetros no secretos de core deben preservarse: %s", got)
	}
}

func TestBuildWebViewInitScript(t *testing.T) {
	const islandOrigin = "http://127.0.0.1:8766"

	emptyScript := buildWebViewInitScript("   ", islandOrigin)
	if strings.Contains(emptyScript, `Object.defineProperty(window, "__MEKA_API_TOKEN__", { value: "`) {
		t.Fatalf("token vacío no debe inyectar __MEKA_API_TOKEN__: %s", emptyScript)
	}
	if !strings.Contains(emptyScript, "window.MEKA_NATIVE = true") {
		t.Fatalf("debe conservar flag MEKA_NATIVE: %s", emptyScript)
	}
	if !strings.Contains(emptyScript, `var allowedOrigin = "http://127.0.0.1:8766"`) || !strings.Contains(emptyScript, "window.location.origin === allowedOrigin") {
		t.Fatalf("debe incluir guard de origen permitido: %s", emptyScript)
	}

	tok := "tok_abc-123"
	script := buildWebViewInitScript(tok, islandOrigin+"/index.html?desktop=1")
	guardIdx := strings.Index(script, "window.location.origin === allowedOrigin")
	tokIdx := strings.Index(script, `Object.defineProperty(window, "__MEKA_API_TOKEN__", { value: "tok_abc-123"`)
	if guardIdx < 0 || tokIdx < 0 || tokIdx <= guardIdx {
		t.Fatalf("inyección de token debe ocurrir solo tras el guard de origen: %s", script)
	}
	for _, want := range []string{
		`enumerable: false`,
		`delete window.__MEKA_API_TOKEN__`,
		`window.stop()`,
		`window.location.replace(allowedOrigin`,
		`Object.defineProperty(window, "open"`,
		`blockExternalLink`,
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("script init debe incluir %q: %s", want, script)
		}
	}

	for _, badOrigin := range []string{"", "   ", "https://evil.com", "http://127.0.0.1.evil.com:8766", "javascript:alert(1)"} {
		closedScript := buildWebViewInitScript("secret-should-never-leak", badOrigin)
		if strings.Contains(closedScript, "secret-should-never-leak") {
			t.Fatalf("origen inválido %q no debe exponer token en script: %s", badOrigin, closedScript)
		}
		if !strings.Contains(closedScript, `Object.defineProperty(window, "open"`) || !strings.Contains(closedScript, `delete window.__MEKA_API_TOKEN__`) {
			t.Fatalf("script fail-closed para %q debe bloquear window.open y limpiar token: %s", badOrigin, closedScript)
		}
	}

	tricky := "a\"b\\c\n</script><script>alert(1)</script>"
	safeScript := buildWebViewInitScript(tricky, islandOrigin)
	if strings.Contains(safeScript, "</script>") || strings.Contains(safeScript, "\n") {
		t.Fatalf("caracteres peligrosos no fueron escapados por json.Marshal: %s", safeScript)
	}
	if !strings.Contains(safeScript, `\u003c/script\u003e`) {
		t.Fatalf("esperaba escape HTML-safe de </script>: %s", safeScript)
	}
}

func TestNewWebHandlerHostValidation(t *testing.T) {
	t.Parallel()

	tmpDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(tmpDir, "index.html"), []byte("<!doctype html>ok"), 0o644); err != nil {
		t.Fatal(err)
	}
	h := newWebHandler(tmpDir)

	validHosts := []string{
		"127.0.0.1:8766", "localhost:8766", "[::1]:8766",
		"127.0.0.1", "localhost", "LOCALHOST:8766", "[::1]", "::1",
	}
	for _, host := range validHosts {
		for _, path := range []string{"/healthz", "/"} {
			req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8766"+path, nil)
			req.Host = host
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Errorf("GET %s con Host=%q devolvió %d, esperado 200", path, host, rec.Code)
			}
			if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
				t.Errorf("GET %s con Host=%q X-Content-Type-Options=%q, esperado nosniff", path, host, got)
			}
		}
	}

	invalidHosts := []string{
		"", "   ", "evil.com:8766", "127.0.0.1.evil.com:8766", "127.0.0.1.evil.com",
		"localhost.evil.com:8766", "evil.localhost:8766", "127.0.0.1:", "127.0.0.1:99999",
		"127.0.0.1:abc", "[127.0.0.1]:8766", "127.0.0.2:8766", "0.0.0.0:8766", "127.0.0.1:8766 ",
	}
	for _, host := range invalidHosts {
		for _, path := range []string{"/healthz", "/", "/index.html"} {
			req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8766"+path, nil)
			req.Host = host
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Errorf("GET %s con Host=%q devolvió %d, esperado 403", path, host, rec.Code)
			}
			if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
				t.Errorf("GET %s con Host=%q X-Content-Type-Options=%q, esperado nosniff", path, host, got)
			}
		}
	}

	if got := extractAllowedOrigin("http://127.0.0.1:8766/index.html?desktop=1"); got != "http://127.0.0.1:8766" {
		t.Fatalf("extractAllowedOrigin inesperado: %q", got)
	}
	if got := extractAllowedOrigin("http://127.0.0.1:80/index.html"); got != "http://127.0.0.1" {
		t.Fatalf("extractAllowedOrigin puerto 80 inesperado: %q", got)
	}
	if got := extractAllowedOrigin("http://[::1]:8766/index.html"); got != "http://[::1]:8766" {
		t.Fatalf("extractAllowedOrigin ipv6 inesperado: %q", got)
	}
	if got := extractAllowedOrigin("https://evil.com/index.html"); got != "" {
		t.Fatalf("extractAllowedOrigin remoto debe ser vacío: %q", got)
	}
}

func TestFixedWindowConstants(t *testing.T) {
	if FixedWindowWidth <= 0 || FixedWindowHeight <= 0 {
		t.Fatalf("Dimensiones de ventana inválidas: %dx%d", FixedWindowWidth, FixedWindowHeight)
	}
	if FixedWindowWidth > 440 || FixedWindowHeight > 640 {
		t.Fatalf("Dimensiones excesivas para un compañero de escritorio: %dx%d", FixedWindowWidth, FixedWindowHeight)
	}
}

func TestNotchAndExpandedWindowConstants(t *testing.T) {
	if NotchWidth <= 0 || NotchHeight <= 0 {
		t.Fatalf("Dimensiones de notch inválidas: %dx%d", NotchWidth, NotchHeight)
	}
	if ExpandedWidth <= NotchWidth || ExpandedHeight <= NotchHeight {
		t.Fatalf("La ventana expandida debe ser mayor que el notch: (%dx%d) vs (%dx%d)",
			ExpandedWidth, ExpandedHeight, NotchWidth, NotchHeight)
	}
	if NotchHeight > 60 {
		t.Fatalf("El notch no debe exceder 60px para no estorbar en el borde superior: %d", NotchHeight)
	}
}

func TestResolveProjectRootAndLocalCoreURL(t *testing.T) {
	dir, err := resolveWebDir("")
	if err != nil {
		t.Fatalf("resolveWebDir falló: %v", err)
	}
	root := resolveProjectRoot(dir)
	if root == "" || !fileExists(filepath.Join(root, "run.py")) {
		t.Fatalf("resolveProjectRoot(%q) no encontró run.py: %q", dir, root)
	}

	host, local := isLocalCoreURL("ws://127.0.0.1:8765/v1/events")
	if !local || host != "127.0.0.1:8765" {
		t.Fatalf("isLocalCoreURL inesperado: host=%q local=%v", host, local)
	}
	if _, remoteLocal := isLocalCoreURL("wss://example.com/v1/events"); remoteLocal {
		t.Fatal("no debería tratar un host remoto como Core local")
	}
}

func TestInstallerExecutableNameDetection(t *testing.T) {
	tmp := t.TempDir()
	if !isInstallerExecutableName(filepath.Join(tmp, "MEKA-Setup.exe")) {
		t.Fatal("MEKA-Setup.exe debe detectarse como instalador")
	}
	if !isInstallerExecutableName(filepath.Join(tmp, "meka-instalador.exe")) {
		t.Fatal("meka-instalador.exe debe detectarse como instalador")
	}
	if isInstallerExecutableName(filepath.Join(tmp, "MEKA.exe")) {
		t.Fatal("MEKA.exe no debe tratarse como instalador")
	}
	if isInstallerExecutableName(filepath.Join(tmp, "meka-desktop.exe")) {
		t.Fatal("meka-desktop.exe no debe tratarse como instalador")
	}
}

func TestRedactUserPathAndFormatWebDirForDisplay(t *testing.T) {
	tmp := t.TempDir()
	profile := filepath.Join(tmp, "ProfileUser")
	localApp := filepath.Join(profile, "AppData", "Local")
	roaming := filepath.Join(profile, "AppData", "Roaming")

	t.Setenv("USERPROFILE", profile)
	t.Setenv("LOCALAPPDATA", localApp)
	t.Setenv("APPDATA", roaming)

	installedExe := filepath.Join(localApp, "Programs", "MEKA", "MEKA.exe")
	if got := redactUserPath(installedExe); got != filepath.Join("%LOCALAPPDATA%", "Programs", "MEKA", "MEKA.exe") {
		t.Fatalf("redactUserPath(localApp) = %q", got)
	}

	startLnk := filepath.Join(roaming, "Microsoft", "Windows", "Start Menu", "Programs", "MEKA.lnk")
	if got := redactUserPath(startLnk); got != filepath.Join("%APPDATA%", "Microsoft", "Windows", "Start Menu", "Programs", "MEKA.lnk") {
		t.Fatalf("redactUserPath(appData) = %q", got)
	}

	desktopExe := filepath.Join(profile, "Desktop", "MEKA.exe")
	if got := redactUserPath(desktopExe); got != filepath.Join("%USERPROFILE%", "Desktop", "MEKA.exe") {
		t.Fatalf("redactUserPath(profile) = %q", got)
	}

	// Un prefijo parcial distinto (ProfileUser2) no debe redactarse erróneamente.
	sibling := filepath.Join(tmp, "ProfileUser2", "Desktop", "MEKA.exe")
	if got := redactUserPath(sibling); got != sibling {
		t.Fatalf("redactUserPath no debe coincidir con prefijo parcial: got %q, want %q", got, sibling)
	}

	// En mensajes de error con mayúsculas/minúsculas mixtas también debe redactarse.
	errText := "open " + strings.ToLower(desktopExe) + ": access denied"
	wantErr := "open " + strings.ToLower(filepath.Join("%USERPROFILE%", "Desktop", "MEKA.exe")) + ": access denied"
	gotErr := sanitizeTextPaths(errText)
	if !strings.EqualFold(gotErr, wantErr) || strings.Contains(strings.ToLower(gotErr), "profileuser") {
		t.Fatalf("sanitizeTextPaths(%q) = %q, want %q", errText, gotErr, wantErr)
	}

	webDir, err := resolveWebDir("")
	if err != nil {
		t.Fatalf("resolveWebDir falló: %v", err)
	}
	if got := formatWebDirForDisplay(webDir); got != "pet/web" {
		t.Fatalf("formatWebDirForDisplay(%q) = %q, want %q", webDir, got, "pet/web")
	}
}

func TestEnsureProjectAPIToken(t *testing.T) {
	tmpRoot := t.TempDir()
	tok1, err := ensureProjectAPIToken(tmpRoot)
	if err != nil {
		t.Fatalf("ensureProjectAPIToken creacion fallo: %v", err)
	}
	if len(tok1) < 32 {
		t.Fatalf("token demasiado corto: len=%d", len(tok1))
	}

	// Segunda llamada debe devolver exactamente el mismo token persistido en data/api_token
	tok2, err := ensureProjectAPIToken(tmpRoot)
	if err != nil {
		t.Fatalf("ensureProjectAPIToken lectura fallo: %v", err)
	}
	if tok2 != tok1 {
		t.Fatalf("esperaba token estable %q, obtenido %q", tok1, tok2)
	}

	// Token preexistente en disco debe respetarse
	customPath := filepath.Join(tmpRoot, "data", "api_token")
	if err := os.WriteFile(customPath, []byte("custom-token-abc\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	tok3, err := ensureProjectAPIToken(tmpRoot)
	if err != nil || tok3 != "custom-token-abc" {
		t.Fatalf("esperaba custom-token-abc, obtenido (%q, %v)", tok3, err)
	}
}

func TestLoadProjectDotEnvAndBackfillConfig(t *testing.T) {
	tmpRoot := t.TempDir()
	t.Setenv("MEKA_TEST_EXISTING", "keep-env")
	t.Setenv("MEKA_TEST_QUOTED", "")
	t.Setenv("MEKA_TEST_SINGLE", "")
	t.Setenv("MEKA_TEST_EXPORT", "")
	t.Setenv("MEKA_TEST_NUL", "")
	t.Setenv("MEKA_TEST_CR", "")
	t.Setenv("MEKA_TEST_OVERLIMIT", "")
	t.Setenv("MEKA_RADAR_HTML", "")
	t.Setenv("MEKA_RADAR_DIR", "")
	t.Setenv("MEKA_RADAR_SHEET_URL", "")
	t.Setenv("MEKA_API_TOKEN", "")
	t.Setenv("OTHER_SECRET", "")
	t.Setenv("PYTHONPATH", "")
	t.Setenv("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "")
	t.Setenv("meka_lower", "")

	envBody := "\xEF\xBB\xBF" +
		"# comentario\r\n" +
		"\r\n" +
		"OTHER_SECRET=should-not-load\r\n" +
		"PYTHONPATH=/tmp/evil\r\n" +
		"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--evil\r\n" +
		"meka_lower=should-not-load\r\n" +
		"MEKA_TEST_EXISTING=override-attempt\r\n" +
		"MEKA_TEST_QUOTED=\"valor con espacios\"\r\n" +
		"MEKA_TEST_SINGLE='valor simple'\r\n" +
		"export MEKA_TEST_EXPORT=exportado\r\n" +
		"123INVALID=skip\r\n" +
		"BAD-KEY=skip\r\n" +
		"MEKA_TEST_NUL=abc\x00def\r\n" +
		"MEKA_TEST_CR=abc\rdef\r\n" +
		"MEKA_RADAR_HTML=C:/Radar/Novedades/index.html\r\n" +
		"MEKA_RADAR_DIR=C:/Radar/Novedades\r\n" +
		"MEKA_RADAR_SHEET_URL=https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit\r\n" +
		"MEKA_API_TOKEN=tok-from-dotenv\r\n"

	// Append >64 KiB padding so trailing key lies beyond the bounded read limit.
	padLine := "# " + strings.Repeat("x", 1020) + "\n"
	var full strings.Builder
	full.WriteString(envBody)
	for full.Len() < (64<<10)+512 {
		full.WriteString(padLine)
	}
	full.WriteString("MEKA_TEST_OVERLIMIT=should-not-load\n")

	if err := os.WriteFile(filepath.Join(tmpRoot, ".env"), []byte(full.String()), 0o600); err != nil {
		t.Fatal(err)
	}

	loadProjectDotEnv(tmpRoot)

	if got := os.Getenv("MEKA_TEST_EXISTING"); got != "keep-env" {
		t.Fatalf("no debe sobrescribir env existente: got %q", got)
	}
	if got := os.Getenv("MEKA_TEST_QUOTED"); got != "valor con espacios" {
		t.Fatalf("MEKA_TEST_QUOTED = %q", got)
	}
	if got := os.Getenv("MEKA_TEST_SINGLE"); got != "valor simple" {
		t.Fatalf("MEKA_TEST_SINGLE = %q", got)
	}
	if got := os.Getenv("MEKA_TEST_EXPORT"); got != "exportado" {
		t.Fatalf("MEKA_TEST_EXPORT = %q", got)
	}
	if got := os.Getenv("MEKA_TEST_NUL"); got != "" {
		t.Fatalf("valor con NUL debe rechazarse: got %q", got)
	}
	if got := os.Getenv("MEKA_TEST_CR"); got != "" {
		t.Fatalf("valor con CR embebido debe rechazarse: got %q", got)
	}
	if got := os.Getenv("MEKA_TEST_OVERLIMIT"); got != "" {
		t.Fatalf("clave más allá de 64 KiB no debe cargarse: got %q", got)
	}
	for _, nonMeka := range []string{"OTHER_SECRET", "PYTHONPATH", "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "meka_lower"} {
		if got := os.Getenv(nonMeka); got != "" {
			t.Fatalf("clave sin prefijo MEKA_ (%s) no debe cargarse: got %q", nonMeka, got)
		}
	}

	cfg := Config{RadarDir: "C:/Explicit/Radar"}
	backfillConfigFromEnv(&cfg)
	if cfg.RadarDir != "C:/Explicit/Radar" {
		t.Fatalf("flag explícito RadarDir no debe sobrescribirse: got %q", cfg.RadarDir)
	}
	if cfg.RadarHTML != "C:/Radar/Novedades/index.html" {
		t.Fatalf("RadarHTML backfill = %q", cfg.RadarHTML)
	}
	if cfg.Token != "tok-from-dotenv" {
		t.Fatalf("Token backfill = %q", cfg.Token)
	}
	if cfg.RadarSheetURL == "" {
		t.Fatalf("RadarSheetURL backfill vacío")
	}
}

func TestNewWebHandlerETagAndNotModified(t *testing.T) {
	t.Parallel()

	tmpDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(tmpDir, "app.js"), []byte("console.log('ok');"), 0644); err != nil {
		t.Fatal(err)
	}
	h := newWebHandler(tmpDir)

	req1 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8766/app.js", nil)
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("primer GET /app.js = %d, want 200", rec1.Code)
	}
	etag := rec1.Header().Get("ETag")
	if etag == "" {
		t.Fatal("esperaba ETag en respuesta estática")
	}

	req2 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8766/app.js", nil)
	req2.Header.Set("If-None-Match", etag)
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusNotModified {
		t.Fatalf("GET con If-None-Match = %d, want 304", rec2.Code)
	}
}
