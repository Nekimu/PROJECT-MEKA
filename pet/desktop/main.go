// MEKA · Compañera de Escritorio en Go (Ventana Nativa Transparente + Pixel Art + Drawer)
//
// Sirve la interfaz minimalista de `pet/web` en un servidor loopback efímero (127.0.0.1:0)
// y abre una ventana nativa sin bordes, transparente y siempre visible mediante WebView2
// (sin depender de Rust/Tauri ni de interfaces en Python).
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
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
)

type Config struct {
	CoreURL        string
	Token          string
	Skin           string
	WebDir         string
	RadarDir       string
	RadarSheetURL  string
	CoreMode       string
	Debug          bool
	SelfTest       bool
	Install        bool
	Uninstall      bool
	Silent         bool
	Startup        bool
	EnableStartup  bool
	DisableStartup bool
	ShowWindow     bool
	StartHidden    bool
	ServeOnly      string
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
	defaultToken := os.Getenv("MEKA_API_TOKEN")

	flag.StringVar(&cfg.CoreURL, "core", defaultCore, "URL WebSocket de MEKA Core")
	flag.StringVar(&cfg.Token, "token", defaultToken, "Token opcional MEKA_API_TOKEN")
	flag.StringVar(&cfg.Skin, "skin", "", "ID del personaje inicial (ej. hana, 2b, kiriko, marin, yotsuba)")
	flag.StringVar(&cfg.WebDir, "web-dir", "", "Ruta a la carpeta pet/web (autodetectada si se omite)")
	flag.StringVar(&cfg.RadarDir, "radar-dir", os.Getenv("MEKA_RADAR_DIR"), "Ruta opcional a la carpeta Radar de Novedades")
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

func readRootMarker(dir string) string {
	marker := filepath.Join(dir, "meka-root.txt")
	data, err := os.ReadFile(marker)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

// resolveWebDir localiza `pet/web` buscando primero respecto al binario, marcadores `meka-root.txt`,
// el directorio de trabajo actual y finalmente la ruta del código fuente.
func resolveWebDir(explicit string) (string, error) {
	var candidates []string
	if explicit != "" {
		candidates = append(candidates, explicit)
	}

	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		if markedRoot := readRootMarker(exeDir); markedRoot != "" {
			candidates = append(candidates, filepath.Join(markedRoot, "pet", "web"))
		}
		candidates = append(candidates,
			filepath.Join(exeDir, "web"),
			filepath.Join(exeDir, "..", "web"),
			filepath.Join(exeDir, "pet", "web"),
			filepath.Join(exeDir, "..", "pet", "web"),
			filepath.Join(exeDir, "PROJECT-MEKA", "pet", "web"),
		)
	}

	if localApp := os.Getenv("LOCALAPPDATA"); localApp != "" {
		if markedRoot := readRootMarker(filepath.Join(localApp, "Programs", "MEKA")); markedRoot != "" {
			candidates = append(candidates, filepath.Join(markedRoot, "pet", "web"))
		}
	}

	if cwd, err := os.Getwd(); err == nil {
		candidates = append(candidates,
			filepath.Join(cwd, "web"),
			filepath.Join(cwd, "..", "web"),
			filepath.Join(cwd, "pet", "web"),
			filepath.Join(cwd, "..", "pet", "web"),
			filepath.Join(cwd, "PROJECT-MEKA", "pet", "web"),
		)
	}

	if _, file, _, ok := runtime.Caller(0); ok {
		srcDir := filepath.Dir(file)
		candidates = append(candidates, filepath.Join(srcDir, "..", "web"))
	}

	for _, dir := range candidates {
		abs, err := filepath.Abs(dir)
		if err != nil {
			continue
		}
		manifestPath := filepath.Join(abs, "skins", "manifest.js")
		indexPath := filepath.Join(abs, "index.html")
		if fileExists(indexPath) && fileExists(manifestPath) {
			return abs, nil
		}
	}
	return "", errors.New("no se encontró la carpeta pet/web (index.html + skins/manifest.js)")
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// resolveProjectRoot obtiene el directorio raíz de PROJECT-MEKA (donde viven run.py y venv/)
// a partir de la ruta resuelta de `pet/web`.
func resolveProjectRoot(webDir string) string {
	if webDir == "" {
		return ""
	}
	candidates := []string{
		filepath.Clean(filepath.Join(webDir, "..", "..")),
		filepath.Clean(filepath.Join(webDir, "..")),
	}
	for _, root := range candidates {
		if fileExists(filepath.Join(root, "run.py")) {
			return root
		}
	}
	return ""
}

type userPathPrefix struct {
	value string
	label string
}

func collectUserPathPrefixes() []userPathPrefix {
	var prefixes []userPathPrefix
	addPrefix := func(val, label string) {
		val = strings.TrimSpace(val)
		if val == "" {
			return
		}
		clean := filepath.Clean(val)
		for _, existing := range prefixes {
			if existing.value == clean {
				return
			}
		}
		prefixes = append(prefixes, userPathPrefix{value: clean, label: label})
	}

	addPrefix(os.Getenv("LOCALAPPDATA"), "%LOCALAPPDATA%")
	addPrefix(os.Getenv("APPDATA"), "%APPDATA%")
	addPrefix(os.Getenv("USERPROFILE"), "%USERPROFILE%")
	if home, err := os.UserHomeDir(); err == nil {
		label := "~"
		if runtime.GOOS == "windows" {
			label = "%USERPROFILE%"
		}
		addPrefix(home, label)
	}

	// Ordenar del prefijo más específico al más general (%LOCALAPPDATA% antes que %USERPROFILE%).
	for i := 0; i < len(prefixes); i++ {
		for j := i + 1; j < len(prefixes); j++ {
			if len(prefixes[j].value) > len(prefixes[i].value) {
				prefixes[i], prefixes[j] = prefixes[j], prefixes[i]
			}
		}
	}
	return prefixes
}

func isPathBoundaryChar(b byte) bool {
	switch b {
	case '\\', '/', '"', '\'', ' ', '\t', '\r', '\n', ':', ';', ',', ')', ']':
		return true
	default:
		return false
	}
}

func replacePathPrefixInText(text, prefix, replacement string) string {
	if text == "" || prefix == "" {
		return text
	}
	var b strings.Builder
	i := 0
	for i < len(text) {
		if i+len(prefix) <= len(text) {
			candidate := text[i : i+len(prefix)]
			match := candidate == prefix
			if !match && runtime.GOOS == "windows" {
				match = strings.EqualFold(candidate, prefix)
			}
			if match {
				atStart := i == 0 || isPathBoundaryChar(text[i-1])
				atEnd := i+len(prefix) == len(text) || isPathBoundaryChar(text[i+len(prefix)])
				if atStart && atEnd {
					b.WriteString(replacement)
					i += len(prefix)
					continue
				}
			}
		}
		b.WriteByte(text[i])
		i++
	}
	return b.String()
}

// sanitizeTextPaths redacta rutas bajo el perfil del usuario dentro de mensajes CLI o logs.
func sanitizeTextPaths(text string) string {
	out := text
	for _, p := range collectUserPathPrefixes() {
		out = replacePathPrefixInText(out, p.value, p.label)
	}
	return out
}

// redactUserPath reemplaza el prefijo del directorio de usuario por un marcador portable.
func redactUserPath(path string) string {
	trimmed := strings.TrimSpace(path)
	if trimmed == "" {
		return ""
	}
	return sanitizeTextPaths(filepath.Clean(trimmed))
}

// formatWebDirForDisplay devuelve la ruta de `pet/web` relativa al repositorio cuando está disponible,
// o redactada respecto al perfil del usuario para no exponer rutas locales completas.
func formatWebDirForDisplay(webDir string) string {
	if root := resolveProjectRoot(webDir); root != "" {
		if rel, err := filepath.Rel(root, webDir); err == nil && !strings.HasPrefix(rel, "..") {
			return filepath.ToSlash(rel)
		}
	}
	return redactUserPath(webDir)
}

// newWebHandler construye el servidor HTTP local para `pet/web` con tipos MIME correctos
// para sprites WebP animados y módulos JS/CSS.
func newWebHandler(webDir string) http.Handler {
	_ = mime.AddExtensionType(".webp", "image/webp")
	_ = mime.AddExtensionType(".js", "application/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".css", "text/css; charset=utf-8")

	fs := http.FileServer(http.Dir(webDir))
	mux := http.NewServeMux()

	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write([]byte(`{"ok":true,"host":"meka-go-desktop"}`))
	})

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
		w.Header().Set("Pragma", "no-cache")
		w.Header().Set("Expires", "0")
		fs.ServeHTTP(w, r)
	})

	return mux
}

func buildCompanionURL(baseAddr string, cfg Config) string {
	u := url.URL{
		Scheme: "http",
		Host:   baseAddr,
		Path:   "/index.html",
	}
	q := u.Query()
	q.Set("desktop", "1")
	if cfg.CoreURL != "" {
		q.Set("core", cfg.CoreURL)
	}
	if cfg.Token != "" {
		q.Set("token", cfg.Token)
	}
	if cfg.Skin != "" {
		q.Set("skin", cfg.Skin)
	}
	u.RawQuery = q.Encode()
	return u.String()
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
		logDesktopEvent("ERROR", "startup", fmt.Sprintf("resolveWebDir falló: %s", errMsg))
		if !cfg.Silent {
			showStartupErrorDialog("MEKA · Error de arranque", fmt.Sprintf("No se encontraron los archivos web de MEKA:\n%s", errMsg))
		}
		fmt.Fprintf(os.Stderr, "Error: %s\n", errMsg)
		os.Exit(1)
	}
	cfg.WebDir = webDir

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

	listenAddr := "127.0.0.1:0"
	if cfg.ServeOnly != "" {
		listenAddr = cfg.ServeOnly
	}

	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		logDesktopEvent("ERROR", "startup", fmt.Sprintf("net.Listen(%s) falló: %v", listenAddr, err))
		if !cfg.Silent {
			showStartupErrorDialog("MEKA · Error de red local", fmt.Sprintf("No se pudo abrir puerto local (%s):\n%v", listenAddr, err))
		}
		fmt.Fprintf(os.Stderr, "No se pudo abrir puerto local (%s): %v\n", listenAddr, err)
		os.Exit(1)
	}
	defer ln.Close()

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
		logDesktopEvent("ERROR", "startup", err.Error())
		if !cfg.Silent {
			showStartupErrorDialog("MEKA · Verificador de arranque", fmt.Sprintf("El servidor local de interfaz no respondió a tiempo:\n%v", err))
		}
		fmt.Fprintf(os.Stderr, "Error en verificador de arranque: %v\n", err)
		os.Exit(1)
	}

	stopHTTP := func() {
		shCtx, cancel := context.WithTimeout(context.Background(), 1*time.Second)
		defer cancel()
		_ = srv.Shutdown(shCtx)
	}

	if err := runNativeWindowWithShutdown(cfg, targetURL, stopHTTP); err != nil {
		logDesktopEvent("ERROR", "startup", fmt.Sprintf("runNativeWindow falló: %v", err))
		if !cfg.Silent {
			showStartupErrorDialog("MEKA · Error de ventana", fmt.Sprintf("No se pudo iniciar la ventana nativa:\n%v", err))
		}
		fmt.Fprintf(os.Stderr, "Error en ventana nativa: %v\n", err)
		os.Exit(1)
	}
}
