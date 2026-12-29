//go:build windows

package main

import (
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

func regularFileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func radarFilePathToURL(localPath string) string {
	trimmed := strings.TrimSpace(localPath)
	if trimmed == "" {
		return ""
	}
	abs := trimmed
	if a, err := filepath.Abs(trimmed); err == nil {
		abs = a
	}
	if strings.HasPrefix(abs, `\\`) {
		return ""
	}
	slashed := strings.TrimLeft(filepath.ToSlash(abs), "/")
	parts := strings.Split(slashed, "/")
	for i, seg := range parts {
		if i == 0 && len(seg) == 2 && seg[1] == ':' {
			// Preserve Windows drive colon (e.g. "G:")
			continue
		}
		parts[i] = url.PathEscape(seg)
	}
	return "file:///" + strings.Join(parts, "/")
}

// resolveRadarDashboardIndexPath locates <radarDir>\index.html, <radarDir>\radar-app\index.html,
// or a unique regular *.html file in <radarDir>, returning an absolute path or "" if unavailable.
func resolveRadarDashboardIndexPath(radarDir string) string {
	trimmed := strings.TrimSpace(radarDir)
	if trimmed == "" {
		return ""
	}
	abs := trimmed
	if a, err := filepath.Abs(trimmed); err == nil {
		abs = a
	}
	dirs := []string{
		abs,
		filepath.Join(abs, "radar-app"),
	}
	if strings.EqualFold(filepath.Base(abs), "radar-app") {
		dirs = append(dirs, filepath.Dir(abs))
	}
	for _, dir := range dirs {
		if latest, _ := resolveLatestVersionedFile(dir, "index", []string{".html", ".htm"}); latest != "" {
			return latest
		}
	}

	entries, err := os.ReadDir(abs)
	if err != nil {
		return ""
	}
	var htmlFiles []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		if !strings.EqualFold(filepath.Ext(entry.Name()), ".html") {
			continue
		}
		full := filepath.Join(abs, entry.Name())
		if regularFileExists(full) {
			htmlFiles = append(htmlFiles, full)
		}
	}
	if len(htmlFiles) == 1 {
		return htmlFiles[0]
	}
	return ""
}

// RadarDashboardURL builds the file:///.../index.html(?event=<id>) URL with proper URL encoding.
func RadarDashboardURL(radarDir, eventID string) string {
	trimmed := strings.TrimSpace(radarDir)
	if trimmed == "" {
		return ""
	}
	indexPath := resolveRadarDashboardIndexPath(trimmed)
	if indexPath == "" {
		abs := trimmed
		if a, err := filepath.Abs(trimmed); err == nil {
			abs = a
		}
		indexPath = filepath.Join(abs, "index.html")
	}
	u := radarFilePathToURL(indexPath)
	if u == "" {
		return ""
	}
	if eventID != "" {
		u += "?event=" + url.QueryEscape(eventID)
	}
	return u
}

type radarFileSig struct {
	valid   bool
	modUnix int64
	size    int64
}

func radarFileSignature(path string) radarFileSig {
	info, err := os.Stat(path)
	if err != nil {
		return radarFileSig{}
	}
	return radarFileSig{
		valid:   true,
		modUnix: info.ModTime().UnixNano(),
		size:    info.Size(),
	}
}

func radarTruncateRunes(s string, max int) string {
	s = strings.TrimSpace(s)
	if max <= 0 || utf8.RuneCountInString(s) <= max {
		return s
	}
	runes := []rune(s)
	return strings.TrimSpace(string(runes[:max-1])) + "…"
}

func radarCleanTags(tags []string) []string {
	if len(tags) == 0 {
		return nil
	}
	out := make([]string, 0, len(tags))
	for _, t := range tags {
		trimmed := strings.TrimSpace(t)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func normalizeRadarDir(candidate string) string {
	trimmed := strings.TrimSpace(candidate)
	if trimmed == "" {
		return ""
	}
	check := func(dir string) string {
		if fileExists(filepath.Join(dir, "js", "data.js")) {
			if abs, err := filepath.Abs(dir); err == nil {
				return abs
			}
			return dir
		}
		return ""
	}
	if found := check(trimmed); found != "" {
		return found
	}
	parent := filepath.Dir(trimmed)
	if parent != "" && parent != trimmed {
		if found := check(parent); found != "" {
			return found
		}
	}
	return ""
}

func mountedWindowsDriveRoots() []string {
	if !procAvailable(procGetLogicalDrives) {
		return nil
	}
	mask, _, _ := procGetLogicalDrives.Call()
	if mask == 0 {
		return nil
	}
	roots := make([]string, 0, 8)
	// Scan C..Z (bit 2 through bit 25)
	for i := 2; i < 26; i++ {
		if mask&(1<<uint(i)) != 0 {
			drive := string(rune('A'+i)) + `:\`
			roots = append(roots, drive)
		}
	}
	return roots
}

func resolveRadarDirFromRoots(explicit, envDir string, driveRoots []string) string {
	if dir := normalizeRadarDir(explicit); dir != "" {
		return dir
	}
	if dir := normalizeRadarDir(envDir); dir != "" {
		return dir
	}

	driveFolders := []string{"Mi unidad", "My Drive"}
	for _, root := range driveRoots {
		for _, folder := range driveFolders {
			pattern := filepath.Join(root, folder, "Novedades*")
			matches, err := filepath.Glob(pattern)
			if err != nil {
				continue
			}
			for _, m := range matches {
				if dir := normalizeRadarDir(filepath.Join(m, "radar-app")); dir != "" {
					return dir
				}
				if dir := normalizeRadarDir(m); dir != "" {
					return dir
				}
			}
		}
	}
	return ""
}

var radarDriveRootsFn = mountedWindowsDriveRoots

// resolveRadarDir resolves the Radar de Novedades directory in priority order:
// 1) --radar-dir CLI flag
// 2) MEKA_RADAR_DIR env var
// 3) Auto-scan mounted Windows drives (C..Z) for *\Mi unidad\Novedades* or *\My Drive\Novedades*
func resolveRadarDir(explicit string) string {
	return resolveRadarDirFromRoots(explicit, os.Getenv("MEKA_RADAR_DIR"), radarDriveRootsFn())
}

func isWindowsDrivePath(s string) bool {
	if len(s) < 3 {
		return false
	}
	c := s[0]
	isLetter := (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
	return isLetter && s[1] == ':' && (s[2] == '\\' || s[2] == '/')
}

func isDisallowedRadarSpreadsheetURL(raw string) bool {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return false
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return true
	}
	host := strings.ToLower(u.Hostname())
	pathLow := strings.ToLower(u.Path)
	rawLow := strings.ToLower(trimmed)
	if strings.Contains(host, "docs.google.com") && strings.Contains(pathLow, "/spreadsheets") {
		return true
	}
	if strings.Contains(host, "sheets.google.com") || strings.Contains(pathLow, "/spreadsheets/d/") {
		return true
	}
	if strings.Contains(rawLow, "export?format=csv") ||
		strings.Contains(rawLow, "format=csv") ||
		strings.Contains(rawLow, "format=xlsx") ||
		strings.Contains(rawLow, "format=ods") ||
		strings.Contains(rawLow, "tqx=out:csv") {
		return true
	}
	return strings.HasSuffix(pathLow, ".csv") ||
		strings.HasSuffix(pathLow, ".xlsx") ||
		strings.HasSuffix(pathLow, ".xls") ||
		strings.HasSuffix(pathLow, ".gsheet")
}

func radarFileURLToLocalPath(fileURL string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(fileURL))
	if err != nil || !strings.EqualFold(u.Scheme, "file") || u.Host != "" {
		return "", false
	}
	decoded, err := url.PathUnescape(u.Path)
	if err != nil || len(decoded) < 4 || decoded[0] != '/' {
		return "", false
	}
	drive := decoded[1:]
	if !isWindowsDrivePath(drive) {
		return "", false
	}
	return filepath.FromSlash(drive), true
}

func validateLocalRadarHTMLFilePath(candidate string) (string, bool) {
	trimmed := strings.TrimSpace(candidate)
	if trimmed == "" || strings.ContainsAny(trimmed, "\r\n\x00") {
		return "", false
	}
	if strings.HasPrefix(trimmed, `\\`) || strings.HasPrefix(trimmed, "//") {
		return "", false
	}
	if !isWindowsDrivePath(trimmed) {
		return "", false
	}
	for _, seg := range strings.FieldsFunc(trimmed, func(r rune) bool { return r == '\\' || r == '/' }) {
		if seg == ".." {
			return "", false
		}
	}
	abs, err := filepath.Abs(trimmed)
	if err != nil || strings.HasPrefix(abs, `\\`) {
		return "", false
	}
	ext := strings.ToLower(filepath.Ext(abs))
	if ext != ".html" && ext != ".htm" {
		return "", false
	}
	base := filepath.Base(abs)
	if strings.EqualFold(base, ".html") || strings.EqualFold(base, ".htm") {
		return "", false
	}
	if !regularFileExists(abs) {
		return "", false
	}
	fileURL := radarFilePathToURL(abs)
	if fileURL == "" {
		return "", false
	}
	return isAllowedExternalURL(fileURL)
}

// resolveValidRadarHTMLTarget resolves a validated file:/// or https:// URL for the Radar Roadmap HTML page.
// Google Sheets and spreadsheet/CSV export URLs are strictly rejected.
func resolveValidRadarHTMLTarget(explicitHTML, radarDir string) (targetURL string, ok bool) {
	tryDir := func(dir string) (string, bool) {
		indexPath := resolveRadarDashboardIndexPath(dir)
		if indexPath == "" {
			return "", false
		}
		return validateLocalRadarHTMLFilePath(indexPath)
	}

	// Priority 1: explicitHTML or MEKA_RADAR_HTML
	htmlCandidate := strings.TrimSpace(explicitHTML)
	if htmlCandidate == "" {
		htmlCandidate = strings.TrimSpace(os.Getenv("MEKA_RADAR_HTML"))
	}
	if htmlCandidate != "" && !strings.ContainsAny(htmlCandidate, "\r\n\x00") {
		if isWindowsDrivePath(htmlCandidate) {
			if u, valid := validateLocalRadarHTMLFilePath(htmlCandidate); valid {
				return u, true
			}
		} else if cleaned, allowed := isAllowedExternalURL(htmlCandidate); allowed && !isDisallowedRadarSpreadsheetURL(cleaned) {
			if strings.HasPrefix(strings.ToLower(cleaned), "file:///") {
				if localPath, okPath := radarFileURLToLocalPath(cleaned); okPath && regularFileExists(localPath) {
					return cleaned, true
				}
			} else {
				return cleaned, true
			}
		}
	}

	// Priority 2: HTML file inside radarDir
	if strings.TrimSpace(radarDir) != "" {
		if u, valid := tryDir(radarDir); valid {
			return u, true
		}
	}

	// Priority 3: dynamic re-discovery when radarDir == "" (e.g., Google Drive mounted after boot)
	if strings.TrimSpace(radarDir) == "" {
		explicitDir, _, _ := getActiveRadarExplicitConfig()
		if discovered := resolveRadarDir(explicitDir); discovered != "" {
			if engine := getActiveRadarEngine(); engine != nil {
				engine.AttachRadarDirIfEmpty(discovered)
			}
			if u, valid := tryDir(discovered); valid {
				return u, true
			}
		}
	}

	return "", false
}

// resolveActiveRadarDashboardTarget resolves ONLY a validated HTML Roadmap target (file:/// or https://).
func resolveActiveRadarDashboardTarget() (target string, isLocalFile bool) {
	_, explicitHTML, _ := getActiveRadarExplicitConfig()
	radarDir := ""
	if engine := getActiveRadarEngine(); engine != nil {
		radarDir = engine.RadarDir()
	}
	targetURL, ok := resolveValidRadarHTMLTarget(explicitHTML, radarDir)
	if !ok {
		return "", false
	}
	return targetURL, strings.HasPrefix(strings.ToLower(targetURL), "file:///")
}

// openActiveRadarDashboard opens ONLY the validated Radar HTML Roadmap target via openExternalURL,
// or via MEKA's loopback read-only view when Drive created versioned "(N)" dashboard files.
func openActiveRadarDashboard() bool {
	targetURL, isLocal := resolveActiveRadarDashboardTarget()
	if targetURL == "" || isDisallowedRadarSpreadsheetURL(targetURL) {
		return false
	}
	if isLocal {
		_, explicitHTML, _ := getActiveRadarExplicitConfig()
		if strings.TrimSpace(explicitHTML) == "" && strings.TrimSpace(os.Getenv("MEKA_RADAR_HTML")) == "" {
			if radarDir := resolveActiveOrDiscoveredRadarDir(); radarDir != "" && radarDirHasVersionedDashboardAssets(radarDir) {
				if addr := getActiveLocalUIAddr(); addr != "" {
					return openLoopbackRadarViewURL(addr)
				}
			}
		}
	}
	return openExternalURL(targetURL)
}
