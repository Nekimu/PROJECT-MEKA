// MEKA · Compañera de Escritorio en Go (Ventana Nativa Transparente + Pixel Art + Drawer)
//
// Sirve la interfaz minimalista de `pet/web` en un servidor loopback efímero (127.0.0.1:0)
// y abre una ventana nativa sin bordes, transparente y siempre visible mediante WebView2
// (sin depender de Rust/Tauri ni de interfaces en Python).
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	NotchWidth        = 236
	NotchHeight       = 46
	ExpandedWidth     = 352
	ExpandedHeight    = 434
	FixedWindowWidth  = 400
	FixedWindowHeight = 600
	DefaultUIPort     = 8766
)

type Config struct {
	CoreURL             string
	Token               string
	UIPort              int
	Skin                string
	WebDir              string
	RadarDir            string
	RadarHTML           string
	RadarSheetURL       string
	CoreMode            string
	Debug               bool
	SelfTest            bool
	Install             bool
	Uninstall           bool
	Silent              bool
	Startup             bool
	EnableStartup       bool
	DisableStartup      bool
	ShowWindow          bool
	StartHidden         bool
	ServeOnly           string
	ReleaseInstanceLock func()
}

func fatalStartupError(cfg Config, area, title, msg string) {
	logDesktopEvent("ERROR", area, msg)
	if !cfg.Silent {
		showStartupErrorDialog(title, msg)
	}
	fmt.Fprintf(os.Stderr, "%s\n", msg)
	os.Exit(1)
}

func resolveInitialWindowVisibility(cfg Config) bool {
	if cfg.ShowWindow {
		return true
	}
	return !cfg.StartHidden
}

func isInstallerExecutableName(exePath string) bool {
	base := strings.ToLower(filepath.Base(exePath))
	return strings.Contains(base, "setup") || strings.Contains(base, "instalador")
}

func parseFlags() Config {
	var cfg Config
	defaultCore := os.Getenv("MEKA_CORE_URL")
	if defaultCore == "" {
		defaultCore = "ws://127.0.0.1:8765/v1/events"
	}
	defaultToken := strings.TrimSpace(os.Getenv("MEKA_API_TOKEN"))
	defaultUIPort := DefaultUIPort
	if rawPort := strings.TrimSpace(os.Getenv("MEKA_UI_PORT")); rawPort != "" {
		if parsed, err := strconv.Atoi(rawPort); err == nil && parsed > 0 && parsed <= 65535 {
			defaultUIPort = parsed
		}
	}

	flag.StringVar(&cfg.CoreURL, "core", defaultCore, "URL WebSocket de MEKA Core")
	flag.StringVar(&cfg.Token, "token", defaultToken, "Token opcional MEKA_API_TOKEN")
	flag.IntVar(&cfg.UIPort, "ui-port", defaultUIPort, "Puerto local fijo de la interfaz UI (127.0.0.1)")
	flag.StringVar(&cfg.Skin, "skin", "", "ID del personaje inicial (ej. hana, 2b, kiriko, marin, yotsuba)")
	flag.StringVar(&cfg.WebDir, "web-dir", "", "Ruta a la carpeta pet/web (autodetectada si se omite)")
	flag.StringVar(&cfg.RadarDir, "radar-dir", os.Getenv("MEKA_RADAR_DIR"), "Ruta opcional a la carpeta Radar de Novedades")
	flag.StringVar(&cfg.RadarHTML, "radar-html", os.Getenv("MEKA_RADAR_HTML"), "Ruta o URL opcional al archivo HTML del Roadmap de Radar de Novedades")
	flag.StringVar(&cfg.RadarSheetURL, "radar-sheet-url", os.Getenv("MEKA_RADAR_SHEET_URL"), "URL opcional del Google Sheet compartido para Radar de Novedades")
	flag.StringVar(&cfg.CoreMode, "core-mode", "core", "Modo de arranque unificado en segundo plano (core o all)")
	flag.BoolVar(&cfg.Debug, "debug", false, "Habilitar herramientas de desarrollo (DevTools)")
	flag.BoolVar(&cfg.SelfTest, "self-test", false, "Verificar servidor de assets Chibi y salir")
	flag.BoolVar(&cfg.Install, "install", false, "Instalar MEKA Companion, accesos directos e icono")
	flag.BoolVar(&cfg.Uninstall, "uninstall", false, "Desinstalar accesos directos e instalación local de MEKA")
	flag.BoolVar(&cfg.Silent, "silent", false, "Ejecutar instalador o desinstalador sin cuadros de diálogo")
	flag.BoolVar(&cfg.Startup, "startup", false, "Arranque automático al iniciar sesión en Windows")
	flag.BoolVar(&cfg.EnableStartup, "enable-startup", false, "Activar inicio automático con Windows y salir")
	flag.BoolVar(&cfg.DisableStartup, "disable-startup", false, "Desactivar inicio automático con Windows y salir")
	flag.BoolVar(&cfg.ShowWindow, "show", false, "Mostrar la Dynamic Island al iniciar (valor por defecto)")
	flag.BoolVar(&cfg.StartHidden, "hidden", false, "Iniciar oculta en la bandeja del sistema en lugar de mostrarse en pantalla")
	flag.StringVar(&cfg.ServeOnly, "serve", "", "Solo servir en la dirección indicada (ej. 127.0.0.1:8080)")
	flag.Parse()

	if !cfg.Install && !cfg.Uninstall && !cfg.SelfTest && !cfg.EnableStartup && !cfg.DisableStartup && cfg.ServeOnly == "" {
		if exe, err := os.Executable(); err == nil && isInstallerExecutableName(exe) {
			cfg.Install = true
		}
	}
	return cfg
}

func isValidPort(port string) bool {
	if port == "" || len(port) > 5 {
		return false
	}
	for i := 0; i < len(port); i++ {
		if port[i] < '0' || port[i] > '9' {
			return false
		}
	}
	n, err := strconv.Atoi(port)
	return err == nil && n >= 1 && n <= 65535
}

// isAllowedLoopbackHost valida la cabecera Host contra DNS rebinding (solo 127.0.0.1, localhost o ::1).
func isAllowedLoopbackHost(rawHost string) bool {
	if rawHost == "" || rawHost != strings.TrimSpace(rawHost) {
		return false
	}
	for i := 0; i < len(rawHost); i++ {
		if rawHost[i] <= 0x20 || rawHost[i] >= 0x7f {
			return false
		}
	}
	var host string
	switch {
	case strings.HasPrefix(rawHost, "["):
		if strings.HasSuffix(rawHost, "]") {
			host = rawHost[1 : len(rawHost)-1]
		} else if h, port, err := net.SplitHostPort(rawHost); err == nil && isValidPort(port) {
			host = h
		} else {
			return false
		}
		return host == "::1"
	case strings.Count(rawHost, ":") == 1:
		h, port, err := net.SplitHostPort(rawHost)
		if err != nil || !isValidPort(port) {
			return false
		}
		host = h
	case strings.Count(rawHost, ":") > 1:
		return rawHost == "::1"
	default:
		host = rawHost
	}
	hLower := strings.ToLower(host)
	return hLower == "127.0.0.1" || hLower == "localhost"
}

// extractAllowedOrigin normaliza una URL u origen loopback (http/https) al valor exacto de window.location.origin.
func extractAllowedOrigin(rawURL string) string {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || parsed.Host == "" || parsed.User != nil {
		return ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	if (scheme != "http" && scheme != "https") || !isAllowedLoopbackHost(parsed.Host) {
		return ""
	}
	host := strings.ToLower(parsed.Host)
	if scheme == "http" {
		host = strings.TrimSuffix(host, ":80")
	} else {
		host = strings.TrimSuffix(host, ":443")
	}
	return scheme + "://" + host
}

// newWebHandler construye el servidor HTTP local para `pet/web` con tipos MIME correctos
// para sprites WebP animados y módulos JS/CSS.
func newWebHandler(webDir string) http.Handler {
	_ = mime.AddExtensionType(".webp", "image/webp")
	_ = mime.AddExtensionType(".js", "application/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".css", "text/css; charset=utf-8")

	absWebDir, _ := filepath.Abs(webDir)
	fs := http.FileServer(http.Dir(webDir))
	mux := http.NewServeMux()

	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write([]byte(`{"ok":true,"host":"meka-go-desktop"}`))
	})
	mux.HandleFunc("/radar-view/", serveRadarDashboardView)

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		cleanRel := strings.TrimPrefix(filepath.Clean("/"+r.URL.Path), string(filepath.Separator))
		if cleanRel == "" || r.URL.Path == "/" {
			cleanRel = "index.html"
		}
		fullPath := filepath.Join(absWebDir, cleanRel)
		ext := strings.ToLower(filepath.Ext(fullPath))
		rel, relErr := filepath.Rel(absWebDir, fullPath)
		safePath := relErr == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
		if safePath {
			if info, err := os.Stat(fullPath); err == nil && !info.IsDir() {
				etag := fmt.Sprintf("\"%x-%x\"", info.Size(), info.ModTime().UnixNano())
				w.Header().Set("ETag", etag)
				if ext == ".webp" || ext == ".ico" {
					w.Header().Set("Cache-Control", "public, max-age=3600")
				} else {
					w.Header().Set("Cache-Control", "no-cache")
				}
				if inm := r.Header.Get("If-None-Match"); inm != "" && inm == etag {
					w.WriteHeader(http.StatusNotModified)
					return
				}
				fs.ServeHTTP(w, r)
				return
			}
		}
		if ext == ".webp" || ext == ".ico" {
			w.Header().Set("Cache-Control", "public, max-age=3600")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		fs.ServeHTTP(w, r)
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if !isAllowedLoopbackHost(r.Host) {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func sanitizeCoreWSURL(rawURL string) string {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return trimmed
	}
	q := parsed.Query()
	if q.Has("token") {
		q.Del("token")
		parsed.RawQuery = q.Encode()
	}
	return parsed.String()
}

func buildCompanionURL(baseAddr string, cfg Config) string {
	u := url.URL{
		Scheme: "http",
		Host:   baseAddr,
		Path:   "/index.html",
	}
	q := u.Query()
	q.Set("desktop", "1")
	if coreURL := sanitizeCoreWSURL(cfg.CoreURL); coreURL != "" {
		q.Set("core", coreURL)
	}
	if cfg.Skin != "" {
		q.Set("skin", cfg.Skin)
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func buildWebViewInitScript(apiToken, allowedOrigin string) string {
	origin := extractAllowedOrigin(allowedOrigin)
	const lockWindowOpen = `var blockOpen = function () { return null; }; try { Object.defineProperty(window, "open", { value: blockOpen, writable: false, configurable: false, enumerable: false }); } catch (_) { try { window.open = blockOpen; } catch (_2) {} }`
	const clearToken = `try { delete window.__MEKA_API_TOKEN__; } catch (_) {} try { if ("__MEKA_API_TOKEN__" in window) { Object.defineProperty(window, "__MEKA_API_TOKEN__", { value: undefined, writable: false, configurable: true, enumerable: false }); } } catch (_) {}`

	if origin == "" {
		return `(function () { ` + lockWindowOpen + ` ` + clearToken + ` })();`
	}

	encodedOrigin, err := json.Marshal(origin)
	if err != nil {
		return `(function () { ` + lockWindowOpen + ` ` + clearToken + ` })();`
	}

	tokenBlock := ""
	if tok := strings.TrimSpace(apiToken); tok != "" {
		if encodedTok, tokErr := json.Marshal(tok); tokErr == nil {
			tokenBlock = fmt.Sprintf(
				`if (window.top === window) { Object.defineProperty(window, "__MEKA_API_TOKEN__", { value: %s, writable: false, configurable: true, enumerable: false }); } `,
				string(encodedTok),
			)
		}
	}

	const nativeInit = `window.MEKA_NATIVE = true; if (document.documentElement) { document.documentElement.classList.add("desktop"); } else { document.addEventListener("DOMContentLoaded", function () { if (document.documentElement) { document.documentElement.classList.add("desktop"); } }, { once: true }); }`
	const navGuards = `var isAllowedUrl = function (raw) { try { return new URL(raw, window.location.href).origin === allowedOrigin; } catch (_) { return false; } }; var blockExternalLink = function (ev) { var el = ev && ev.target && ev.target.closest ? ev.target.closest("a[href], area[href]") : null; if (!el) { return; } var href = el.getAttribute("href"); if (!href || href.charAt(0) === "#") { return; } var tgt = String(el.getAttribute("target") || "").toLowerCase(); if (!isAllowedUrl(href) || (tgt && tgt !== "_self")) { ev.preventDefault(); ev.stopImmediatePropagation(); } }; document.addEventListener("click", blockExternalLink, true); document.addEventListener("auxclick", blockExternalLink, true); document.addEventListener("submit", function (ev) { var form = ev && ev.target; if (!form || typeof form.getAttribute !== "function") { return; } var act = form.getAttribute("action"); if (act && !isAllowedUrl(act)) { ev.preventDefault(); ev.stopImmediatePropagation(); } }, true); var blockDrop = function (ev) { ev.preventDefault(); }; window.addEventListener("dragover", blockDrop, true); window.addEventListener("drop", blockDrop, true);`
	const foreignBlock = clearToken + ` try { window.stop(); } catch (_) {} try { if (window.top === window && (!window.location || window.location.protocol !== "chrome-error:")) { window.location.replace(allowedOrigin + "/index.html?desktop=1"); } } catch (_) {}`

	return fmt.Sprintf(
		`(function () { var allowedOrigin = %s; %s if (window.location && window.location.origin === allowedOrigin) { %s%s %s } else { %s } })();`,
		string(encodedOrigin),
		lockWindowOpen,
		tokenBlock,
		nativeInit,
		navGuards,
		foreignBlock,
	)
}

func runSelfTest(webDir string) error {
	required := []string{
		"index.html",
		"favicon.ico",
		"pet.css",
		"pet.js",
		filepath.Join("skins", "manifest.js"),
		filepath.Join("skins", "hana", "idle.webp"),
		filepath.Join("skins", "2b", "idle.webp"),
	}
	for _, rel := range required {
		full := filepath.Join(webDir, rel)
		info, err := os.Stat(full)
		if err != nil || info.Size() == 0 {
			return fmt.Errorf("asset requerido ausente o vacío: %s", rel)
		}
		fmt.Printf("OK %-32s (%d bytes)\n", rel, info.Size())
	}
	return nil
}

func main() {
	defer recoverAndLog("main")

	cfg := parseFlags()
	attachConsoleIfNeeded(cfg)

	if cfg.EnableStartup || cfg.DisableStartup {
		enable := cfg.EnableStartup
		if err := setAutoStartEnabled("", enable); err != nil {
			fmt.Fprintf(os.Stderr, "Error configurando arranque automático: %s\n", sanitizeTextPaths(err.Error()))
			os.Exit(1)
		}
		if enable {
			if wDir, err := resolveWebDir(cfg.WebDir); err == nil {
				_ = registerBackgroundNotificationApp("", resolveAppIconPathIfAny(wDir))
			} else {
				_ = registerBackgroundNotificationApp("", "")
			}
			fmt.Printf("OK Arranque con Windows activado\n")
		} else {
			fmt.Printf("OK Arranque con Windows desactivado\n")
		}
		return
	}

	webDir, err := resolveWebDir(cfg.WebDir)
	if err != nil {
		errMsg := sanitizeTextPaths(err.Error())
		fatalStartupError(cfg, "startup", "MEKA · Error de arranque", fmt.Sprintf("No se encontraron los archivos web de MEKA:\n%s", errMsg))
	}
	cfg.WebDir = webDir
	projectRoot := filepath.Dir(filepath.Dir(webDir))

	if cfg.Uninstall {
		if err := runUninstaller(cfg, webDir); err != nil {
			fmt.Fprintf(os.Stderr, "Error al desinstalar MEKA: %s\n", sanitizeTextPaths(err.Error()))
			os.Exit(1)
		}
		return
	}

	if cfg.Install {
		if err := runInstaller(cfg, webDir); err != nil {
			fmt.Fprintf(os.Stderr, "Error al instalar MEKA: %s\n", sanitizeTextPaths(err.Error()))
			os.Exit(1)
		}
		return
	}

	if cfg.SelfTest {
		if err := runSelfTest(webDir); err != nil {
			fmt.Fprintf(os.Stderr, "Fallo en self-test: %s\n", sanitizeTextPaths(err.Error()))
			os.Exit(1)
		}
		fmt.Printf("OK MEKA Go Desktop listo (webDir=%s)\n", formatWebDirForDisplay(webDir))
		return
	}

	loadProjectDotEnv(projectRoot)
	backfillConfigFromEnv(&cfg)

	if strings.TrimSpace(cfg.Token) == "" {
		tokenRoot := resolveProjectRoot(webDir)
		if tokenRoot == "" {
			tokenRoot = projectRoot
		}
		if tok, tokErr := ensureProjectAPIToken(tokenRoot); tokErr == nil && tok != "" {
			cfg.Token = tok
			_ = os.Setenv("MEKA_API_TOKEN", tok)
		} else if tokErr != nil {
			logDesktopEvent("WARN", "auth", fmt.Sprintf("No se pudo leer/generar data/api_token: %v", tokErr))
		}
	} else {
		_ = os.Setenv("MEKA_API_TOKEN", strings.TrimSpace(cfg.Token))
	}

	if cfg.ServeOnly == "" {
		releaseLock, ok := acquireAppInstanceLock(cfg)
		if !ok {
			logDesktopEvent("INFO", "startup", "Ya existía una instancia activa de MEKA; enfocando ventana previa")
			return
		}
		defer releaseLock()
		cfg.ReleaseInstanceLock = releaseLock
	}

	uiPort := cfg.UIPort
	if uiPort <= 0 || uiPort > 65535 {
		uiPort = DefaultUIPort
	}
	listenAddr := fmt.Sprintf("127.0.0.1:%d", uiPort)
	if cfg.ServeOnly != "" {
		listenAddr = cfg.ServeOnly
	}

	ln, err := listenFixedUIServer(listenAddr)
	if err != nil {
		fatalStartupError(cfg, "startup", "MEKA · Puerto local ocupado", fmt.Sprintf("El puerto UI fijo %s está ocupado o no disponible:\n%v", listenAddr, err))
	}
	defer ln.Close()
	setActiveLocalUIAddr(ln.Addr().String())
	defer setActiveLocalUIAddr("")

	srv := &http.Server{Handler: newWebHandler(webDir)}
	targetURL := buildCompanionURL(ln.Addr().String(), cfg)

	if cfg.ServeOnly != "" {
		fmt.Printf("MEKA Companion sirviendo en %s\n", targetURL)
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fmt.Fprintf(os.Stderr, "Error HTTP: %v\n", err)
			os.Exit(1)
		}
		return
	}

	go func() {
		defer recoverAndLog("local-http")
		_ = srv.Serve(ln)
	}()

	if err := verifyLocalWebServer(ln.Addr().String()); err != nil {
		fatalStartupError(cfg, "startup", "MEKA · Verificador de arranque", fmt.Sprintf("El servidor local de interfaz no respondió a tiempo:\n%v", err))
	}

	stopHTTP := func() {
		shCtx, cancel := context.WithTimeout(context.Background(), 1*time.Second)
		defer cancel()
		_ = srv.Shutdown(shCtx)
	}

	if err := runNativeWindowWithShutdown(cfg, targetURL, stopHTTP); err != nil {
		fatalStartupError(cfg, "startup", "MEKA · Error de ventana", fmt.Sprintf("No se pudo iniciar la ventana nativa:\n%v", err))
	}
}
