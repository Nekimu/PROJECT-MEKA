//go:build windows

package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	radarViewPrefix       = "/radar-view/"
	maxRadarAssetBytes    = 8 << 20
	maxRadarMetaJSONBytes = 512 << 10
)

var (
	localUIAddrMu sync.RWMutex
	localUIAddr   string
)

func setActiveLocalUIAddr(addr string) {
	trimmed := strings.TrimSpace(addr)
	if trimmed != "" {
		host, portStr, err := net.SplitHostPort(trimmed)
		port, portErr := strconv.Atoi(portStr)
		if err != nil || portErr != nil || host != "127.0.0.1" || port <= 0 || port > 65535 {
			return
		}
		trimmed = net.JoinHostPort(host, strconv.Itoa(port))
	}
	localUIAddrMu.Lock()
	localUIAddr = trimmed
	localUIAddrMu.Unlock()
}

func getActiveLocalUIAddr() string {
	localUIAddrMu.RLock()
	addr := localUIAddr
	localUIAddrMu.RUnlock()
	return addr
}

func parseVersionedAssetName(name, baseStem string, allowedExts []string) (versionNum int, versioned bool, ok bool) {
	ext := filepath.Ext(name)
	extMatch := false
	for _, allowed := range allowedExts {
		if strings.EqualFold(ext, allowed) {
			extMatch = true
			break
		}
	}
	if !extMatch {
		return 0, false, false
	}
	stem := strings.TrimSuffix(name, ext)
	if strings.EqualFold(stem, baseStem) {
		return 0, false, true
	}
	prefix := baseStem + " ("
	if len(stem) <= len(prefix)+1 || !strings.EqualFold(stem[:len(prefix)], prefix) || !strings.HasSuffix(stem, ")") {
		return 0, false, false
	}
	numStr := stem[len(prefix) : len(stem)-1]
	n, err := strconv.Atoi(numStr)
	if err != nil || n <= 0 || strconv.Itoa(n) != numStr {
		return 0, false, false
	}
	return n, true, true
}

// resolveLatestVersionedFile selecciona el archivo regular más reciente que coincida con
// `<baseStem>.<ext>` o `<baseStem> (<N>).<ext>` (copias versionadas de Google Drive).
func resolveLatestVersionedFile(dir, baseStem string, allowedExts []string) (bestPath string, versioned bool) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", false
	}
	var bestMod int64
	bestVer := -1
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		ver, isVer, ok := parseVersionedAssetName(entry.Name(), baseStem, allowedExts)
		if !ok {
			continue
		}
		full := filepath.Join(dir, entry.Name())
		info, err := os.Stat(full)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		mod := info.ModTime().UnixNano()
		if bestPath == "" || mod > bestMod || (mod == bestMod && ver > bestVer) {
			bestPath = full
			bestMod = mod
			bestVer = ver
			versioned = isVer
		}
	}
	return bestPath, versioned
}

func radarDirHasVersionedDashboardAssets(radarDir string) bool {
	trimmed := strings.TrimSpace(radarDir)
	if trimmed == "" {
		return false
	}
	abs := trimmed
	if a, err := filepath.Abs(trimmed); err == nil {
		abs = a
	}
	_, vHTML := resolveLatestVersionedFile(abs, "index", []string{".html", ".htm"})
	_, vAppHTML := resolveLatestVersionedFile(filepath.Join(abs, "radar-app"), "index", []string{".html", ".htm"})
	_, vCSS := resolveLatestVersionedFile(filepath.Join(abs, "css"), "styles", []string{".css"})
	_, vJS := resolveLatestVersionedFile(filepath.Join(abs, "js"), "app", []string{".js"})
	_, vData := resolveLatestVersionedFile(filepath.Join(abs, "js"), "data", []string{".js"})
	return vHTML || vAppHTML || vCSS || vJS || vData
}

func readCappedRegularFile(path string, maxBytes int64) ([]byte, time.Time, bool) {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxBytes {
		return nil, time.Time{}, false
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, time.Time{}, false
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if err != nil || int64(len(data)) > maxBytes {
		return nil, time.Time{}, false
	}
	return data, info.ModTime(), true
}

// findRadarFranchiseMetaSpan devuelve los índices [start, end) del objeto JSON válido de
// `window.RADAR_FRANCHISE_META = {...}` dentro de raw.
func findRadarFranchiseMetaSpan(raw []byte) (start, end int, ok bool) {
	marker := []byte("window.RADAR_FRANCHISE_META")
	idx := bytes.Index(raw, marker)
	if idx < 0 {
		return 0, 0, false
	}
	afterMarker := idx + len(marker)
	eqRel := bytes.IndexByte(raw[afterMarker:], '=')
	if eqRel < 0 {
		return 0, 0, false
	}
	pos := afterMarker + eqRel + 1
	for pos < len(raw) && (raw[pos] == ' ' || raw[pos] == '\t' || raw[pos] == '\r' || raw[pos] == '\n') {
		pos++
	}
	if pos >= len(raw) || raw[pos] != '{' {
		return 0, 0, false
	}

	depth := 0
	inString := false
	escaped := false
	limit := len(raw)
	if limit-pos > maxRadarMetaJSONBytes {
		limit = pos + maxRadarMetaJSONBytes
	}
	for i := pos; i < limit; i++ {
		c := raw[i]
		if inString {
			if escaped {
				escaped = false
				continue
			}
			if c == '\\' {
				escaped = true
			} else if c == '"' {
				inString = false
			}
			continue
		}
		switch c {
		case '"':
			inString = true
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				cand := bytes.TrimSpace(raw[pos : i+1])
				if json.Valid(cand) {
					return pos, i + 1, true
				}
				return 0, 0, false
			}
		}
	}
	return 0, 0, false
}

// extractRadarFranchiseMetaJSON extrae el objeto JSON válido de `window.RADAR_FRANCHISE_META = {...}`.
func extractRadarFranchiseMetaJSON(raw []byte) json.RawMessage {
	start, end, ok := findRadarFranchiseMetaSpan(raw)
	if !ok {
		return nil
	}
	return json.RawMessage(bytes.TrimSpace(raw[start:end]))
}

func replaceOrAppendRadarFranchiseMeta(raw []byte, meta json.RawMessage) []byte {
	trimmedMeta := bytes.TrimSpace(meta)
	if len(trimmedMeta) == 0 || !json.Valid(trimmedMeta) {
		return raw
	}
	if start, end, ok := findRadarFranchiseMetaSpan(raw); ok {
		var buf bytes.Buffer
		buf.Grow(len(raw) - (end - start) + len(trimmedMeta))
		buf.Write(raw[:start])
		buf.Write(trimmedMeta)
		buf.Write(raw[end:])
		return buf.Bytes()
	}
	var buf bytes.Buffer
	buf.Grow(len(raw) + len(trimmedMeta) + 40)
	buf.Write(raw)
	buf.WriteString("\nwindow.RADAR_FRANCHISE_META = ")
	buf.Write(trimmedMeta)
	buf.WriteString(";\n")
	return buf.Bytes()
}

type radarDataFileCandidate struct {
	path      string
	versioned bool
	verNum    int
	modNano   int64
}

func loadRadarFranchiseMetaForDir(radarDir string) json.RawMessage {
	trimmed := strings.TrimSpace(radarDir)
	if trimmed == "" {
		return nil
	}
	jsDir := filepath.Join(trimmed, "js")
	entries, err := os.ReadDir(jsDir)
	if err != nil {
		return nil
	}

	var candidates []radarDataFileCandidate
	livePath := filepath.Join(jsDir, "data.js")
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		verNum, isVer, ok := parseVersionedAssetName(entry.Name(), "data", []string{".js"})
		if !ok {
			continue
		}
		full := filepath.Join(jsDir, entry.Name())
		info, statErr := os.Stat(full)
		if statErr != nil || !info.Mode().IsRegular() {
			continue
		}
		candidates = append(candidates, radarDataFileCandidate{
			path:      full,
			versioned: isVer,
			verNum:    verNum,
			modNano:   info.ModTime().UnixNano(),
		})
	}
	if len(candidates) == 0 {
		return nil
	}

	liveGeneratedByMEKA := false
	if rawLive, _, ok := readCappedRegularFile(livePath, maxRadarAssetBytes); ok {
		liveGeneratedByMEKA = bytes.Contains(rawLive, []byte("Generado automáticamente por Project MEKA."))
	}

	sort.Slice(candidates, func(i, j int) bool {
		if liveGeneratedByMEKA && candidates[i].versioned != candidates[j].versioned {
			return candidates[i].versioned
		}
		if candidates[i].modNano != candidates[j].modNano {
			return candidates[i].modNano > candidates[j].modNano
		}
		return candidates[i].verNum > candidates[j].verNum
	})

	for _, cand := range candidates {
		if raw, _, ok := readCappedRegularFile(cand.path, maxRadarAssetBytes); ok {
			if meta := extractRadarFranchiseMetaJSON(raw); len(meta) > 0 {
				return meta
			}
		}
	}
	return nil
}

func resolveActiveOrDiscoveredRadarDir() string {
	if engine := getActiveRadarEngine(); engine != nil {
		if rd := strings.TrimSpace(engine.RadarDir()); rd != "" {
			return rd
		}
	}
	explicitDir, _, _ := getActiveRadarExplicitConfig()
	discovered := resolveRadarDir(explicitDir)
	if discovered != "" {
		if engine := getActiveRadarEngine(); engine != nil {
			engine.AttachRadarDirIfEmpty(discovered)
		}
	}
	return discovered
}

func allowedRadarAssetContentType(name string) (string, bool) {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".svg":
		return "image/svg+xml", true
	case ".png":
		return "image/png", true
	case ".jpg", ".jpeg":
		return "image/jpeg", true
	case ".webp":
		return "image/webp", true
	case ".ico":
		return "image/x-icon", true
	case ".gif":
		return "image/gif", true
	default:
		return "", false
	}
}

func serveRadarRegularFile(w http.ResponseWriter, r *http.Request, path, serveName, contentType string) {
	data, modTime, ok := readCappedRegularFile(path, maxRadarAssetBytes)
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType)
	http.ServeContent(w, r, serveName, modTime, bytes.NewReader(data))
}

func serveRadarDashboardView(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	if strings.ContainsAny(r.URL.Path, "\\\x00\r\n") {
		http.NotFound(w, r)
		return
	}
	rel := strings.TrimPrefix(r.URL.Path, radarViewPrefix)
	for _, seg := range strings.Split(rel, "/") {
		if seg == ".." {
			http.NotFound(w, r)
			return
		}
	}

	radarDir := resolveActiveOrDiscoveredRadarDir()
	if radarDir == "" {
		http.NotFound(w, r)
		return
	}

	switch {
	case rel == "" || rel == "index.html":
		indexPath := resolveRadarDashboardIndexPath(radarDir)
		serveRadarRegularFile(w, r, indexPath, "radar.html", "text/html; charset=utf-8")
	case rel == "css/styles.css":
		cssPath, _ := resolveLatestVersionedFile(filepath.Join(radarDir, "css"), "styles", []string{".css"})
		serveRadarRegularFile(w, r, cssPath, "styles.css", "text/css; charset=utf-8")
	case rel == "js/app.js":
		appPath, _ := resolveLatestVersionedFile(filepath.Join(radarDir, "js"), "app", []string{".js"})
		serveRadarRegularFile(w, r, appPath, "app.js", "application/javascript; charset=utf-8")
	case rel == "js/data.js":
		dataPath, _ := resolveLatestVersionedFile(filepath.Join(radarDir, "js"), "data", []string{".js"})
		if dataPath == "" {
			dataPath = filepath.Join(radarDir, "js", "data.js")
		}
		raw, modTime, ok := readCappedRegularFile(dataPath, maxRadarAssetBytes)
		if !ok {
			http.NotFound(w, r)
			return
		}
		if meta := loadRadarFranchiseMetaForDir(radarDir); len(meta) > 0 {
			raw = replaceOrAppendRadarFranchiseMeta(raw, meta)
		}
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		http.ServeContent(w, r, "data.js", modTime, bytes.NewReader(raw))
	case strings.HasPrefix(rel, "assets/"):
		assetName := strings.TrimPrefix(rel, "assets/")
		if assetName == "" || strings.ContainsAny(assetName, "/\\") || assetName == "." || assetName == ".." {
			http.NotFound(w, r)
			return
		}
		ct, allowed := allowedRadarAssetContentType(assetName)
		if !allowed {
			http.NotFound(w, r)
			return
		}
		assetsDir := filepath.Join(radarDir, "assets")
		candidate := filepath.Join(assetsDir, assetName)
		relCheck, err := filepath.Rel(assetsDir, candidate)
		if err != nil || relCheck != assetName || strings.HasPrefix(relCheck, "..") {
			http.NotFound(w, r)
			return
		}
		serveRadarRegularFile(w, r, candidate, assetName, ct)
	default:
		http.NotFound(w, r)
	}
}

func openLoopbackRadarViewURL(localAddr string) bool {
	active := getActiveLocalUIAddr()
	if active == "" || strings.TrimSpace(localAddr) != active {
		return false
	}
	target := fmt.Sprintf("http://%s%s", active, radarViewPrefix)
	return launchValidatedBrowserURL(target)
}
