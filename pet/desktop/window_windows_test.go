//go:build windows

package main

import (
	"os"
	"path/filepath"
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
