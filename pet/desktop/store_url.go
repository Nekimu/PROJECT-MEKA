package main

import (
	"fmt"
	"net"
	"net/url"
	"path"
	"strings"
)

const (
	freeGamesRadarCategory = "Juegos gratis"
	maxAllowedStoreURLLen  = 200
)

var allowedStoreHosts = map[string]struct{}{
	"store.epicgames.com":    {},
	"store.steampowered.com": {},
}

func isFreeGamesRadarCategory(category string) bool {
	return strings.EqualFold(strings.TrimSpace(category), freeGamesRadarCategory)
}

// isAllowedStoreURL valida enlaces de tiendas permitidas para avisos de juegos gratis
// (lista cerrada exacta, sin subdominios, sin puerto, sin @, sin xn--, sin query/fragment).
func isAllowedStoreURL(raw string) (string, bool) {
	cleaned, _, ok := parseAllowedStoreURL(raw)
	return cleaned, ok
}

func parseAllowedStoreURL(raw string) (string, string, bool) {
	if raw == "" || len(raw) > maxAllowedStoreURLLen {
		return "", "", false
	}
	for i := 0; i < len(raw); i++ {
		b := raw[i]
		if b < 0x21 || b > 0x7e {
			return "", "", false
		}
	}
	if strings.ContainsAny(raw, "\\@?#") {
		return "", "", false
	}
	if !strings.HasPrefix(strings.ToLower(raw), "https://") {
		return "", "", false
	}
	rest := raw[len("https://"):]
	authority := rest
	if slashIdx := strings.IndexByte(rest, '/'); slashIdx >= 0 {
		authority = rest[:slashIdx]
	}
	if authority == "" || strings.Contains(authority, ":") || strings.Contains(authority, "%") {
		return "", "", false
	}
	u, err := url.Parse(raw)
	if err != nil || strings.ToLower(u.Scheme) != "https" {
		return "", "", false
	}
	if u.User != nil || u.Port() != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return "", "", false
	}
	host := strings.ToLower(u.Hostname())
	if host == "" || strings.Contains(host, "xn--") || !strings.EqualFold(u.Host, host) {
		return "", "", false
	}
	if _, ok := allowedStoreHosts[host]; !ok {
		return "", "", false
	}
	for _, seg := range strings.Split(u.Path, "/") {
		if seg == ".." {
			return "", "", false
		}
	}
	return "https://" + host + rest[len(authority):], host, true
}

// isAllowedExternalURL valida URLs https:// seguras o archivos HTML locales file:///X:/...html
// bloqueando esquemas peligrosos, rutas UNC (para no filtrar hashes NTLM) y Google Sheets.
func isAllowedExternalURL(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", false
	}
	for i := 0; i < len(trimmed); i++ {
		b := trimmed[i]
		if b < 0x20 || b == 0x7f {
			return "", false
		}
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.User != nil {
		return "", false
	}
	switch strings.ToLower(u.Scheme) {
	case "https":
		host := strings.ToLower(strings.TrimSpace(u.Hostname()))
		if host == "" {
			return "", false
		}
		if (host == "docs.google.com" || strings.HasSuffix(host, ".docs.google.com")) &&
			strings.Contains(strings.ToLower(u.Path), "/spreadsheets") {
			return "", false
		}
		return trimmed, true
	case "file":
		lowerRaw := strings.ToLower(trimmed)
		if !strings.HasPrefix(lowerRaw, "file:///") || u.Host != "" {
			return "", false
		}
		if strings.Contains(trimmed, "\\") ||
			strings.Contains(lowerRaw, "%5c") ||
			strings.Contains(lowerRaw, "%2f") ||
			strings.Contains(lowerRaw, "%2e%2e") {
			return "", false
		}
		decodedPath, err := url.PathUnescape(u.Path)
		if err != nil {
			return "", false
		}
		if strings.HasPrefix(decodedPath, "//") || strings.Contains(decodedPath, "\\") {
			return "", false
		}
		if len(decodedPath) < 4 || decodedPath[0] != '/' ||
			!((decodedPath[1] >= 'A' && decodedPath[1] <= 'Z') || (decodedPath[1] >= 'a' && decodedPath[1] <= 'z')) ||
			decodedPath[2] != ':' || decodedPath[3] != '/' {
			return "", false
		}
		for _, seg := range strings.Split(decodedPath, "/") {
			if seg == ".." {
				return "", false
			}
		}
		lowerPath := strings.ToLower(decodedPath)
		if !strings.HasSuffix(lowerPath, ".html") && !strings.HasSuffix(lowerPath, ".htm") {
			return "", false
		}
		base := path.Base(decodedPath)
		if base == "" || strings.EqualFold(base, ".html") || strings.EqualFold(base, ".htm") {
			return "", false
		}
		return trimmed, true
	default:
		return "", false
	}
}

// listenFixedUIServer abre exactamente la dirección UI configurada sin caer en :0 al estar ocupada.
func listenFixedUIServer(listenAddr string) (net.Listener, error) {
	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		return nil, fmt.Errorf("el puerto UI fijo %s está ocupado o no disponible (%w)", listenAddr, err)
	}
	return ln, nil
}
