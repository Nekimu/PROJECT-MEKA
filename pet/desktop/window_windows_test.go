//go:build windows

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWindowTransparencyStyles(t *testing.T) {
	// 1. Estilos extendidos requeridos para DirectComposition puro y transparencia transparente
	baseExStyle := wsExTopmost | wsExToolWindow | wsExNoRedirectionBitmap | wsExNoActivate

	// Verificar que WS_EX_LAYERED NO esté presente en el estilo base (evita fallback DWM con WS_EX_NOREDIRECTIONBITMAP)
	if (baseExStyle & wsExLayered) != 0 {
		t.Fatalf("WS_EX_LAYERED no debe estar en los estilos base de la ventana")
	}

	// Verificar que WS_EX_NOREDIRECTIONBITMAP esté presente (DirectComposition sin superficie GDI)
	if (baseExStyle & wsExNoRedirectionBitmap) == 0 {
		t.Fatalf("WS_EX_NOREDIRECTIONBITMAP es requerido para WebView2 DirectComposition")
	}

	// 2. Comprobar que en click-through se añaden tanto wsExTransparent como wsExLayered
	clickThroughStyle := baseExStyle | wsExTransparent | wsExLayered
	if (clickThroughStyle & wsExTransparent) == 0 {
		t.Fatalf("wsExTransparent debe estar activo en click-through")
	}
	if (clickThroughStyle & wsExLayered) == 0 {
		t.Fatalf("wsExLayered debe estar activo en click-through para permitir el paso de clics a otras apps")
	}

	// 3. Comprobar que al desactivar click-through se limpian ambos
	restoredStyle := clickThroughStyle &^ (wsExTransparent | wsExLayered)
	if restoredStyle != baseExStyle {
		t.Fatalf("El estilo restaurado (0x%X) debe coincidir exactamente con el base (0x%X)", restoredStyle, baseExStyle)
	}

	// 4. Márgenes DWM deben ser -1 en todos los lados para extender la hoja de cristal en toda el área cliente
	margins := dwmMargins{-1, -1, -1, -1}
	if margins.CxLeftWidth != -1 || margins.CxRightWidth != -1 || margins.CyTopHeight != -1 || margins.CyBottomHeight != -1 {
		t.Fatalf("Los márgenes de DwmExtendFrameIntoClientArea deben ser {-1, -1, -1, -1}")
	}

	// 5. Variable de entorno para color por defecto transparente en WebView2
	_ = os.Setenv("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "0")
	if os.Getenv("WEBVIEW2_DEFAULT_BACKGROUND_COLOR") != "0" {
		t.Fatalf("WEBVIEW2_DEFAULT_BACKGROUND_COLOR debe ser '0'")
	}
}

func TestIsAllowedExternalURL(t *testing.T) {
	allowed := []string{
		"https://example.com/roadmap?event=1",
		"file:///C:/Radar/Novedades/index.html",
		"file:///C:/Radar/Novedades/index.html?event=snoopy-bk-navidad",
		"file:///D:/RadarDemo/roadmap.HTML?foo=bar#section",
		"file:///d:/radar/index.htm#ev",
		"  https://meka.local/page  ",
	}
	for _, raw := range allowed {
		cleaned, ok := isAllowedExternalURL(raw)
		if !ok || cleaned == "" {
			t.Errorf("isAllowedExternalURL(%q) = (%q, %v); esperado permitido", raw, cleaned, ok)
		}
	}

	rejected := []string{
		"",
		"   ",
		"http://example.com/",
		"http://127.0.0.1:8080/index.html#event=2",
		"https://usuario:clave@example.com/",
		"javascript:alert(1)",
		"data:text/html,<script>alert(1)</script>",
		"ms-settings:apps-volume",
		"cmd://whoami",
		"file://remote-host/share/index.html",
		"file:////equipo/compartido/x.html",
		`file:///\equipo\compartido\x.html`,
		`file:///\\equipo\compartido\index.html`,
		"file:///%5C%5Cequipo%5Ccompartido%5Cx.html",
		"file:///%2F%2Fequipo/compartido/x.html",
		"file:///C:/Radar/%2E%2E/x.html",
		"file:///Radar/index.html",
		"file:///D:/Windows/System32/calc.exe",
		"file:///D:/temp/payload.html.exe",
		"file:///D:/temp/../secret/index.html",
		"file:///D:/temp/.html",
		"file:///D:/temp/",
		"https://",
		"https://example.com\r\nmalicious",
		"file:///D:/index.html\x00.exe",
	}
	for _, raw := range rejected {
		if cleaned, ok := isAllowedExternalURL(raw); ok {
			t.Errorf("isAllowedExternalURL(%q) = (%q, true); esperado rechazado", raw, cleaned)
		}
	}
}

func TestBuildBrowserExecArgs(t *testing.T) {
	target := "file:///C:/Radar/Novedades/index.html?event=snoopy-bk-navidad"

	exe, args, ok := buildBrowserExecArgs(`"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" --single-argument %1`, target)
	if !ok {
		t.Fatalf("esperaba buildBrowserExecArgs válido para Brave")
	}
	if exe != `C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe` {
		t.Fatalf("exe inesperado: %q", exe)
	}
	if len(args) != 2 || args[0] != "--single-argument" || args[1] != target {
		t.Fatalf("args inesperados: %#v", args)
	}

	exe2, args2, ok2 := buildBrowserExecArgs(`"C:\Program Files\Mozilla Firefox\firefox.exe" -osint -url "%1"`, target)
	if !ok2 || exe2 != `C:\Program Files\Mozilla Firefox\firefox.exe` {
		t.Fatalf("esperaba buildBrowserExecArgs válido para Firefox, got (%q, %v)", exe2, ok2)
	}
	if len(args2) != 3 || args2[0] != "-osint" || args2[1] != "-url" || args2[2] != target {
		t.Fatalf("args Firefox inesperados: %#v", args2)
	}

	if _, _, ok3 := buildBrowserExecArgs(`"C:\evil\script.bat" %1`, target); ok3 {
		t.Fatalf("no debe permitir binarios que no sean .exe")
	}
}

func TestIsDisallowedRadarSpreadsheetURL(t *testing.T) {
	disallowed := []string{
		"https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit",
		"https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/export?format=csv",
		"https://sheets.google.com/u/0/",
		"https://example.com/radar/data.csv",
		"https://example.com/radar/sheet.gsheet",
	}
	for _, raw := range disallowed {
		if !isDisallowedRadarSpreadsheetURL(raw) {
			t.Errorf("isDisallowedRadarSpreadsheetURL(%q) = false; esperado true", raw)
		}
	}

	allowed := []string{
		"file:///C:/Radar/Novedades/index.html",
		"https://example.com/radar/roadmap.html",
	}
	for _, raw := range allowed {
		if isDisallowedRadarSpreadsheetURL(raw) {
			t.Errorf("isDisallowedRadarSpreadsheetURL(%q) = true; esperado false", raw)
		}
	}
}

func TestComputeWebViewCacheStampRecursive(t *testing.T) {
	webDir := t.TempDir()
	for _, sub := range []string{"css", "js", "skins"} {
		if err := os.MkdirAll(filepath.Join(webDir, sub), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	write := func(rel, content string) {
		p := filepath.Join(webDir, rel)
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("index.html", "<html></html>")
	write("css/01-base.css", "body{}")
	write("js/00-core.js", "console.log(1)")
	write("skins/manifest.js", "window.SKINS=[]")

	stamp1 := computeWebViewCacheStamp(webDir)
	if stamp1 == "" {
		t.Fatal("computeWebViewCacheStamp devolvió cadena vacía")
	}

	// Cambiar un módulo CSS en subcarpeta debe invalidar el stamp automáticamente
	write("css/01-base.css", "body{color:red}")
	stamp2 := computeWebViewCacheStamp(webDir)
	if stamp2 == stamp1 {
		t.Fatalf("el stamp debe cambiar al modificar css/01-base.css (%s == %s)", stamp1, stamp2)
	}

	// Cambiar un módulo JS en subcarpeta también debe invalidar el stamp
	write("js/00-core.js", "console.log(222)")
	stamp3 := computeWebViewCacheStamp(webDir)
	if stamp3 == stamp2 {
		t.Fatalf("el stamp debe cambiar al modificar js/00-core.js (%s == %s)", stamp2, stamp3)
	}
}

func TestAdaptiveSnippingPollInterval(t *testing.T) {
	t.Parallel()
	if got := nextSnippingPollInterval(false, false, false, 0); got != 2500*time.Millisecond {
		t.Fatalf("hidden = %v, want 2500ms", got)
	}
	if got := nextSnippingPollInterval(true, true, false, 20); got != 650*time.Millisecond {
		t.Fatalf("active = %v, want 650ms", got)
	}
	if got := nextSnippingPollInterval(true, false, false, 12); got != 2000*time.Millisecond {
		t.Fatalf("steady idle = %v, want 2000ms", got)
	}
}

func TestComputeIslandRegionBoundsClientScaleAndHalo(t *testing.T) {
	t.Parallel()
	pill := rectF{Left: 82, Top: 8, Right: 318, Bottom: 54}

	// 1. Si el área cliente es 400x600 (escala 1.0 real), debe ignorar un dpiScale=1.5 erróneo
	l, top, r, b, ell, ok := computeIslandRegionBounds(pill, FixedWindowWidth, FixedWindowHeight, 1.5)
	if !ok {
		t.Fatalf("computeIslandRegionBounds devolvió ok=false")
	}
	if l != 70 || top != 0 || r != 330 || b != 68 {
		t.Fatalf("límites 1.0x inesperados: (%d,%d)-(%d,%d), esperado (70,0)-(330,68)", l, top, r, b)
	}
	if ell != 62 {
		t.Fatalf("elipse 1.0x = %d, esperado 62", ell)
	}

	// 2. A 150% real (cliente 600x900), debe escalar a 1.5x dentro de 600x900
	l2, top2, r2, b2, ell2, ok2 := computeIslandRegionBounds(pill, 600, 900, 1.0)
	if !ok2 {
		t.Fatalf("computeIslandRegionBounds 1.5x devolvió ok=false")
	}
	if l2 != 105 || top2 != 0 || r2 != 495 || b2 != 102 {
		t.Fatalf("límites 1.5x inesperados: (%d,%d)-(%d,%d), esperado (105,0)-(495,102)", l2, top2, r2, b2)
	}
	if ell2 != 93 {
		t.Fatalf("elipse 1.5x = %d, esperado 93", ell2)
	}

	// 3. Respaldo a dpiScale cuando clientW == 0
	l3, _, r3, _, _, ok3 := computeIslandRegionBounds(pill, 0, 0, 1.0)
	if !ok3 || l3 != 70 || r3 != 330 {
		t.Fatalf("respaldo dpiScale inesperado: (%d..%d), ok=%v", l3, r3, ok3)
	}
}

func TestConfigureTransparentNilGuard(t *testing.T) {
	err := configureTransparentWebView(nil)
	if err == nil {
		t.Fatal("se esperaba error al pasar webview nil")
	}
}

func TestConfigureWebViewNavigationGuardNilAndEvalScript(t *testing.T) {
	if err := configureWebViewNavigationGuard(nil, "http://127.0.0.1:8766", "http://127.0.0.1:8766/index.html?desktop=1"); err == nil {
		t.Fatal("se esperaba error al pasar webview nil")
	}
	if got := buildNavigationGuardEvalScript("https://evil.com", "https://evil.com/p"); got != "" {
		t.Fatalf("origen ajeno no debe generar eval guard: %q", got)
	}
	script := buildNavigationGuardEvalScript("http://127.0.0.1:8766", "http://127.0.0.1:8766/index.html?desktop=1&skin=hana")
	for _, want := range []string{
		`var allowedOrigin = "http://127.0.0.1:8766"`,
		`window.location.origin !== allowedOrigin`,
		`delete window.__MEKA_API_TOKEN__`,
		`window.stop()`,
		`window.location.replace(targetUrl)`,
		`http://127.0.0.1:8766/index.html?desktop=1\u0026skin=hana`,
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("eval guard debe contener %q: %s", want, script)
		}
	}
	// fallbackURL de otro origen debe descartarse y caer al destino seguro de la isla.
	fallbackSafe := buildNavigationGuardEvalScript("http://127.0.0.1:8766", "https://evil.com/steal")
	if strings.Contains(fallbackSafe, "evil.com") || !strings.Contains(fallbackSafe, `targetUrl = "http://127.0.0.1:8766/index.html?desktop=1"`) {
		t.Fatalf("fallbackURL ajeno no fue saneado: %s", fallbackSafe)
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

func TestMultiMonitorAndMixedDpiPositioning(t *testing.T) {
	cases := []struct {
		name   string
		wa     winRect
		scale  float64
		dodged bool
	}{
		{"primary-100", winRect{Left: 0, Top: 0, Right: 1920, Bottom: 1040}, 1.0, false},
		{"primary-125", winRect{Left: 0, Top: 0, Right: 1920, Bottom: 1040}, 1.25, false},
		{"left-neg-125-center", winRect{Left: -1920, Top: 0, Right: 0, Bottom: 1040}, 1.25, false},
		{"left-neg-125-dodge", winRect{Left: -1920, Top: 0, Right: 0, Bottom: 1040}, 1.25, true},
		{"right-4k-150-center", winRect{Left: 1920, Top: 0, Right: 5760, Bottom: 2100}, 1.5, false},
		{"right-4k-200-dodge", winRect{Left: 1920, Top: 0, Right: 5760, Bottom: 2100}, 2.0, true},
		{"top-taskbar-125", winRect{Left: 0, Top: 48, Right: 1920, Bottom: 1080}, 1.25, false},
		{"narrow-portrait-200-center", winRect{Left: 0, Top: 0, Right: 600, Bottom: 1080}, 2.0, false},
		{"narrow-portrait-200-dodge", winRect{Left: 0, Top: 0, Right: 600, Bottom: 1080}, 2.0, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			x, y, w, h := computeFixedWindowPosition(tc.wa, tc.dodged, tc.scale)
			if y != int(tc.wa.Top) {
				t.Fatalf("y=%d debe coincidir con wa.Top=%d", y, tc.wa.Top)
			}
			if w <= 0 || h <= 0 {
				t.Fatalf("dimensiones inválidas: %dx%d", w, h)
			}
			if x < int(tc.wa.Left) || x+w > int(tc.wa.Right) {
				t.Fatalf("ventana [%d..%d] fuera del monitor [%d..%d]", x, x+w, tc.wa.Left, tc.wa.Right)
			}
			if y+h > int(tc.wa.Bottom) {
				t.Fatalf("alto %d+%d excede wa.Bottom=%d", y, h, tc.wa.Bottom)
			}
		})
	}
}

func TestMixedDpiRegionAndClickThroughScale(t *testing.T) {
	// Transición DPI: GetDpiForWindow=1.5 pero cliente aún a 125% (500x750) -> usa escala real 1.25
	if got := deriveEffectiveDpiScale(500, 750, 1.5); got < 1.24 || got > 1.26 {
		t.Fatalf("deriveEffectiveDpiScale(500,750,1.5) = %.3f, want ~1.25", got)
	}
	if got := deriveEffectiveDpiScale(0, 0, 1.5); got != 1.5 {
		t.Fatalf("deriveEffectiveDpiScale(0,0,1.5) = %.3f, want 1.5", got)
	}
	// T-146: pantallas 1080p con escala alta donde el alto queda recortado (1080p@200% y 1080p@175%)
	if got := deriveEffectiveDpiScale(800, 936, 2.0); got < 1.99 || got > 2.01 {
		t.Fatalf("deriveEffectiveDpiScale(800,936,2.0) = %.3f, want 2.0", got)
	}
	if got := deriveEffectiveDpiScale(700, 954, 1.75); got < 1.74 || got > 1.76 {
		t.Fatalf("deriveEffectiveDpiScale(700,954,1.75) = %.3f, want 1.75", got)
	}
	// T-146: ambos ejes recortados de forma asimétrica (< dpiScale) -> usa GetDpiForWindow
	if got := deriveEffectiveDpiScale(600, 700, 2.0); got != 2.0 {
		t.Fatalf("deriveEffectiveDpiScale(600,700,2.0) = %.3f, want 2.0", got)
	}
	// T-146: transición WM_DPICHANGED a monitor secundario (coordenadas negativas y 200% DPI en 1080p)
	negWA := winRect{Left: -1920, Top: 0, Right: 0, Bottom: 1040}
	dx, dy, dw, dh := computeDpiChangedWindowRect(winRect{Left: -1100, Top: 20, Right: -300, Bottom: 1020}, negWA, 2.0)
	if dw != 800 || dh != 992 || dx < -1920 || dx+dw > 0 || dy < 0 || dy+dh > 1040 {
		t.Fatalf("computeDpiChangedWindowRect(neg-200%%) = (%d,%d,%dx%d) fuera de límites esperados", dx, dy, dw, dh)
	}
	r := rectF{Left: 24, Top: 8, Right: 376, Bottom: 448}
	for _, sc := range []float64{1.0, 1.25, 1.5, 2.0} {
		cw, ch := int(float64(FixedWindowWidth)*sc), int(float64(FixedWindowHeight)*sc)
		l, top, ri, b, ell, ok := computeIslandRegionBounds(r, cw, ch, sc)
		if !ok || l < 0 || top < 0 || ri > cw || b > ch || ell <= 0 {
			t.Fatalf("región inválida a escala %.2f: (%d,%d,%d,%d) ell=%d ok=%v", sc, l, top, ri, b, ell, ok)
		}
		near := computeClickThroughInterval(point{X: int32(200 * sc), Y: int32(100 * sc)}, r, sc, true)
		if near != 24*time.Millisecond {
			t.Fatalf("intervalo click-through cercano a %.2f = %v, want 24ms", sc, near)
		}
	}
}
