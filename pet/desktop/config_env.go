package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

const maxProjectDotEnvBytes = 64 << 10

var (
	dotEnvKeyRe    = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	gdrivePrefixRe = regexp.MustCompile(`(?i)[A-Za-z]:[\\/](?:Mi unidad|My Drive)`)
)

func isLocalCoreURL(coreWSURL string) (string, bool) {
	raw := strings.TrimSpace(coreWSURL)
	if raw == "" {
		return "127.0.0.1:8765", true
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return "", false
	}
	hostname := strings.ToLower(u.Hostname())
	if hostname != "127.0.0.1" && hostname != "localhost" {
		return "", false
	}
	if u.Port() == "" {
		return net.JoinHostPort(hostname, "8765"), true
	}
	return u.Host, true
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

func redactGDrivePrefixes(text string) string {
	if text == "" {
		return text
	}
	matches := gdrivePrefixRe.FindAllStringIndex(text, -1)
	if len(matches) == 0 {
		return text
	}
	var b strings.Builder
	last := 0
	for _, m := range matches {
		start, end := m[0], m[1]
		atStart := start == 0 || isPathBoundaryChar(text[start-1])
		atEnd := end == len(text) || isPathBoundaryChar(text[end])
		if !atStart || !atEnd {
			continue
		}
		b.WriteString(text[last:start])
		b.WriteString("<GDRIVE>")
		last = end
	}
	if last == 0 {
		return text
	}
	b.WriteString(text[last:])
	return b.String()
}

// sanitizeTextPaths redacta rutas bajo el perfil del usuario dentro de mensajes CLI o logs.
func sanitizeTextPaths(text string) string {
	out := text
	for _, p := range collectUserPathPrefixes() {
		out = replacePathPrefixInText(out, p.value, p.label)
	}
	return redactGDrivePrefixes(out)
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

// loadProjectDotEnv lee `<projectRoot>/.env` de forma acotada (máx. 64 KiB)
// y carga claves válidas únicamente si la variable aún no está definida en el entorno.
func loadProjectDotEnv(projectRoot string) {
	trimmedRoot := strings.TrimSpace(projectRoot)
	if trimmedRoot == "" {
		return
	}
	envPath := filepath.Join(trimmedRoot, ".env")
	f, err := os.Open(envPath)
	if err != nil {
		return
	}
	defer f.Close()

	raw, err := io.ReadAll(io.LimitReader(f, maxProjectDotEnvBytes))
	if err != nil {
		return
	}
	raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})

	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimSuffix(line, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		if strings.HasPrefix(trimmed, "export ") || strings.HasPrefix(trimmed, "export\t") {
			trimmed = strings.TrimSpace(trimmed[len("export"):])
		}
		eqIdx := strings.IndexByte(trimmed, '=')
		if eqIdx <= 0 {
			continue
		}
		key := strings.TrimSpace(trimmed[:eqIdx])
		if !dotEnvKeyRe.MatchString(key) || !strings.HasPrefix(key, "MEKA_") {
			continue
		}
		val := strings.TrimSpace(trimmed[eqIdx+1:])
		if strings.ContainsAny(val, "\x00\r\n") {
			continue
		}
		if len(val) >= 2 && ((val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'')) {
			val = val[1 : len(val)-1]
		}
		if strings.ContainsAny(val, "\x00\r\n") {
			continue
		}
		if os.Getenv(key) == "" {
			_ = os.Setenv(key, val)
		}
	}
}

func backfillConfigFromEnv(cfg *Config) {
	if cfg == nil {
		return
	}
	if strings.TrimSpace(cfg.RadarDir) == "" {
		cfg.RadarDir = strings.TrimSpace(os.Getenv("MEKA_RADAR_DIR"))
	}
	if strings.TrimSpace(cfg.RadarHTML) == "" {
		cfg.RadarHTML = strings.TrimSpace(os.Getenv("MEKA_RADAR_HTML"))
	}
	if strings.TrimSpace(cfg.RadarSheetURL) == "" {
		cfg.RadarSheetURL = strings.TrimSpace(os.Getenv("MEKA_RADAR_SHEET_URL"))
	}
	if strings.TrimSpace(cfg.Token) == "" {
		cfg.Token = strings.TrimSpace(os.Getenv("MEKA_API_TOKEN"))
	}
}

// ensureProjectAPIToken lee `<projectRoot>/data/api_token` o crea uno atómicamente (32 bytes base64url)
// antes de lanzar MEKA Core y construir la URL autenticada de la isla.
func ensureProjectAPIToken(projectRoot string) (string, error) {
	if strings.TrimSpace(projectRoot) == "" {
		return "", errors.New("raíz del proyecto vacía")
	}
	tokenPath := filepath.Join(projectRoot, "data", "api_token")
	for attempt := 0; attempt < 3; attempt++ {
		if raw, err := os.ReadFile(tokenPath); err == nil {
			if tok := strings.TrimSpace(string(raw)); tok != "" {
				return tok, nil
			}
		}
		if err := os.MkdirAll(filepath.Dir(tokenPath), 0o755); err != nil {
			return "", fmt.Errorf("mkdir data: %w", err)
		}
		buf := make([]byte, 32)
		if _, err := rand.Read(buf); err != nil {
			return "", fmt.Errorf("rand token: %w", err)
		}
		tok := base64.RawURLEncoding.EncodeToString(buf)
		f, err := os.OpenFile(tokenPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err != nil {
			if errors.Is(err, os.ErrExist) {
				continue
			}
			return "", fmt.Errorf("write api_token: %w", err)
		}
		_, writeErr := f.WriteString(tok)
		closeErr := f.Close()
		if writeErr != nil {
			return "", writeErr
		}
		if closeErr != nil {
			return "", closeErr
		}
		return tok, nil
	}
	return "", fmt.Errorf("no se pudo leer ni crear %s", redactUserPath(tokenPath))
}
