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
	emptyScript := buildWebViewInitScript("   ")
	if strings.Contains(emptyScript, "__MEKA_API_TOKEN__") {
		t.Fatalf("token vacío no debe inyectar __MEKA_API_TOKEN__: %s", emptyScript)
	}
	if !strings.Contains(emptyScript, "window.MEKA_NATIVE = true") {
		t.Fatalf("debe conservar flag MEKA_NATIVE: %s", emptyScript)
	}

	tok := "tok_abc-123"
	script := buildWebViewInitScript(tok)
	if !strings.Contains(script, `Object.defineProperty(window, "__MEKA_API_TOKEN__", { value: "tok_abc-123"`) {
		t.Fatalf("script init inesperado: %s", script)
	}

	tricky := "a\"b\\c\n</script><script>alert(1)</script>"
	safeScript := buildWebViewInitScript(tricky)
	if strings.Contains(safeScript, "</script>") || strings.Contains(safeScript, "\n") {
		t.Fatalf("caracteres peligrosos no fueron escapados por json.Marshal: %s", safeScript)
	}
	if !strings.Contains(safeScript, `\u003c/script\u003e`) {
		t.Fatalf("esperaba escape HTML-safe de </script>: %s", safeScript)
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

func TestConfigureTransparentNilGuard(t *testing.T) {
	err := configureTransparentWebView(nil)
	if err == nil {
		t.Fatal("se esperaba error al pasar webview nil")
	}
}

func TestComputeFixedWindowPosition(t *testing.T) {
	wa := winRect{Left: 0, Top: 0, Right: 1920, Bottom: 1040}

	// 1. 100% DPI (escala 1.0)
	x, y, w, h := computeFixedWindowPosition(wa, false, 1.0)
	if w != FixedWindowWidth || h != FixedWindowHeight {
		t.Fatalf("Esperado %dx%d a escala 1.0, obtenido %dx%d", FixedWindowWidth, FixedWindowHeight, w, h)
	}
	expectedX := (1920 - FixedWindowWidth) / 2
	if x != expectedX || y != 0 {
		t.Fatalf("Posición incorrecta a 1.0: got (%d,%d), want (%d,0)", x, y, expectedX)
	}

	// 2. 150% DPI (escala 1.5, común en pantallas de portátiles)
	x150, y150, w150, h150 := computeFixedWindowPosition(wa, false, 1.5)
	expectedW150 := int(float64(FixedWindowWidth) * 1.5)
	expectedH150 := int(float64(FixedWindowHeight) * 1.5)
	if w150 != expectedW150 || h150 != expectedH150 {
		t.Fatalf("Dimensiones incorrectas a escala 1.5: got %dx%d, want %dx%d", w150, h150, expectedW150, expectedH150)
	}
	expectedX150 := (1920 - expectedW150) / 2
	if x150 != expectedX150 || y150 != 0 {
		t.Fatalf("Posición incorrecta a 1.5: got (%d,%d), want (%d,0)", x150, y150, expectedX150)
	}

	// 3. Evasión de Snipping Tool con escala
	xDodge, yDodge, wDodge, hDodge := computeFixedWindowPosition(wa, true, 1.5)
	if xDodge <= (1920/2 + int(140.0*1.5)) {
		t.Fatalf("La evasión (%d) debe despejar la barra central", xDodge)
	}
	if xDodge+wDodge > 1920 {
		t.Fatalf("La ventana esquivada (%d + %d) no debe salir de la pantalla (1920)", xDodge, wDodge)
	}
	if yDodge != 0 || wDodge != expectedW150 || hDodge != expectedH150 {
		t.Fatalf("Dimensiones alteradas en evasión escalada: got (%d,%d)", wDodge, hDodge)
	}

	// 4. Monitor compacto o DPI alto: acotar altura al área de trabajo - 24*scale
	compactWA := winRect{Left: 0, Top: 0, Right: 1366, Bottom: 728}
	_, _, wCompact, hCompact := computeFixedWindowPosition(compactWA, false, 1.5)
	expectedMaxH := int(compactWA.Bottom-compactWA.Top) - int(24.0*1.5)
	if wCompact != expectedW150 {
		t.Fatalf("Ancho inesperado en monitor compacto: got %d, want %d", wCompact, expectedW150)
	}
	if hCompact != expectedMaxH {
		t.Fatalf("Altura no acotada en monitor compacto con 150%% DPI: got %d, want %d", hCompact, expectedMaxH)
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

func TestResolveInstallPathsAndAppIcon(t *testing.T) {
	dir, err := resolveWebDir("")
	if err != nil {
		t.Fatalf("resolveWebDir falló: %v", err)
	}
	root := resolveProjectRoot(dir)

	iconPath := resolveAppIconPath(dir)
	if iconPath == "" || !fileExists(iconPath) {
		t.Fatalf("resolveAppIconPath no encontró icon.ico: %q", iconPath)
	}
	for _, asset := range []string{
		filepath.Join(root, "pet", "desktop", "icons", "icon.png"),
		filepath.Join(root, "pet", "desktop", "icons", "icon.ico"),
		filepath.Join(root, "pet", "web", "favicon.ico"),
		filepath.Join(root, "pet", "desktop", "rsrc_windows_amd64.syso"),
	} {
		if !fileExists(asset) {
			t.Fatalf("falta recurso esperado: %s", asset)
		}
	}

	tmp := t.TempDir()
	if err := os.WriteFile(filepath.Join(tmp, "meka-root.txt"), []byte(root+"\r\n"), 0644); err != nil {
		t.Fatalf("no se pudo escribir marcador temporal: %v", err)
	}
	if got := readRootMarker(tmp); got != root {
		t.Fatalf("readRootMarker = %q, want %q", got, root)
	}

	localApp := filepath.Join(tmp, "LocalApp")
	roaming := filepath.Join(tmp, "Roaming")
	profile := filepath.Join(tmp, "Profile")
	paths := resolveInstallPaths(localApp, roaming, profile)
	if !strings.HasSuffix(paths.InstalledExe, filepath.Join("Programs", "MEKA", "MEKA.exe")) {
		t.Fatalf("InstalledExe inesperado: %s", paths.InstalledExe)
	}
	if !strings.HasSuffix(paths.DesktopLnk, filepath.Join("Desktop", "MEKA.lnk")) {
		t.Fatalf("DesktopLnk inesperado: %s", paths.DesktopLnk)
	}
	if !strings.HasSuffix(paths.StartMenuLnk, filepath.Join("Start Menu", "Programs", "MEKA.lnk")) {
		t.Fatalf("StartMenuLnk inesperado: %s", paths.StartMenuLnk)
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

func TestRedactUserPathGDrive(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{`G:\Mi unidad\Novedades\index.html`, `<GDRIVE>\Novedades\index.html`},
		{`d:\My Drive\Trabajo\radar.html`, `<GDRIVE>\Trabajo\radar.html`},
		{`G:\Mi unidad`, `<GDRIVE>`},
		{`G:\Mi unidad2\Otro\index.html`, `G:\Mi unidad2\Otro\index.html`},
	}
	for _, tc := range cases {
		if got := redactUserPath(tc.in); got != tc.want {
			t.Errorf("redactUserPath(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
	msg := `open G:\Mi unidad\Novedades\js\data.js: access denied`
	wantMsg := `open <GDRIVE>\Novedades\js\data.js: access denied`
	if got := sanitizeTextPaths(msg); got != wantMsg {
		t.Fatalf("sanitizeTextPaths(%q) = %q, want %q", msg, got, wantMsg)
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

	req1 := httptest.NewRequest(http.MethodGet, "/app.js", nil)
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("primer GET /app.js = %d, want 200", rec1.Code)
	}
	etag := rec1.Header().Get("ETag")
	if etag == "" {
		t.Fatal("esperaba ETag en respuesta estática")
	}

	req2 := httptest.NewRequest(http.MethodGet, "/app.js", nil)
	req2.Header.Set("If-None-Match", etag)
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusNotModified {
		t.Fatalf("GET con If-None-Match = %d, want 304", rec2.Code)
	}
}
