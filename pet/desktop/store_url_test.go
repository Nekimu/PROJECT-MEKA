package main

import (
	"net"
	"strings"
	"testing"
)

func TestIsAllowedStoreURLMatchesFreeGamesCases(t *testing.T) {
	accepted := []string{
		"https://store.epicgames.com/es-ES/p/juego-1",
		"https://store.steampowered.com/app/730/",
	}
	for _, raw := range accepted {
		cleaned, ok := isAllowedStoreURL(raw)
		if !ok || cleaned != raw {
			t.Errorf("isAllowedStoreURL(%q) = (%q, %v); esperado aceptado", raw, cleaned, ok)
		}
	}

	// Todos los casos negativos de tests/test_free_games.py + puerto/query/fragment/subdominio
	rejected := []string{
		"https://store.epicgames.com.evil.com/p/x",
		"https://evil.com/store.epicgames.com",
		"https://store.epicgames.com@evil.com/",
		"https://u:p@store.epicgames.com/p/x",
		"https://store.epicgames.com:8443/p/x",
		"https://store.epicgames.com:443/p/x",
		"https://store.epicgames.co/p/x",
		"https://xn--stre-epicgames-xyz.com/",
		"https://st\u043ere.epicgames.com/",
		"http://store.epicgames.com/p/x",
		"javascript:alert(1)",
		"data:text/html,x",
		"file:///C:/x.html",
		"com.epicgames.launcher://apps/x",
		"steam://run/730",
		"https://store.epicgames.com/p/x?redirect=https://evil.com",
		"https://store.epicgames.com/p/x?",
		"https://store.epicgames.com/p/x#a",
		"https://store.epicgames.com/p/x#",
		"https://bit.ly/abc",
		"https://store.epicgames.com/" + strings.Repeat("a", 3000),
		"https://store.epicgames.com/p/x y",
		`https://store.epicgames.com/p\x`,
		"https://sub.store.epicgames.com/p/x",
		"https://epicgames.com/p/x",
		"",
		"   ",
	}
	for _, raw := range rejected {
		if cleaned, ok := isAllowedStoreURL(raw); ok {
			t.Errorf("isAllowedStoreURL(%q) = (%q, true); esperado rechazado", raw, cleaned)
		}
	}

	if _, host, ok := parseAllowedStoreURL("https://store.epicgames.com/es-ES/p/juego-1"); !ok || host != "store.epicgames.com" {
		t.Fatalf("parseAllowedStoreURL no devolvio host exacto: ok=%v host=%q", ok, host)
	}
}

func TestIsFreeGamesRadarCategory(t *testing.T) {
	if !isFreeGamesRadarCategory("Juegos gratis") || !isFreeGamesRadarCategory("  juegos GRATIS ") {
		t.Fatalf("debe reconocer la categoria Juegos gratis sin sensibilidad a mayusculas")
	}
	if isFreeGamesRadarCategory("Videojuegos") || isFreeGamesRadarCategory("") {
		t.Fatalf("no debe marcar otras categorias como Juegos gratis")
	}
}

func TestListenFixedUIServerRejectsOccupiedPort(t *testing.T) {
	busy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("no se pudo abrir listener temporal: %v", err)
	}
	defer busy.Close()

	ln, err := listenFixedUIServer(busy.Addr().String())
	if err == nil {
		if ln != nil {
			_ = ln.Close()
		}
		t.Fatalf("listenFixedUIServer debio fallar cuando el puerto %s esta ocupado", busy.Addr().String())
	}
}
