package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode"
)

var radarSpanishMonths = [12]string{
	"enero", "febrero", "marzo", "abril", "mayo", "junio",
	"julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
}

func defaultRadarCategories() map[string]RadarCategory {
	return map[string]RadarCategory{
		"coleccionables": {
			Label:  "Coleccionables",
			Color:  "#FF3B30",
			SoftBg: "rgba(255, 59, 48, 0.12)",
		},
		"hellokitty_musica": {
			Label:  "Hello Kitty & Música",
			Color:  "#FF2D55",
			SoftBg: "rgba(255, 45, 85, 0.12)",
		},
		"videojuegos": {
			Label:  "Videojuegos",
			Color:  "#0071E3",
			SoftBg: "rgba(0, 113, 227, 0.12)",
		},
		"anime": {
			Label:  "Anime & Cine",
			Color:  "#AF52DE",
			SoftBg: "rgba(175, 82, 222, 0.12)",
		},
	}
}

func ensureRadarCategory(cats map[string]RadarCategory, key string) {
	if key == "" {
		return
	}
	if _, ok := cats[key]; ok {
		return
	}
	parts := strings.Fields(strings.NewReplacer("_", " ", "-", " ").Replace(key))
	for i, p := range parts {
		runes := []rune(p)
		if len(runes) > 0 {
			runes[0] = unicode.ToUpper(runes[0])
			parts[i] = string(runes)
		}
	}
	label := strings.Join(parts, " ")
	if label == "" {
		label = key
	}
	cats[key] = RadarCategory{
		Label:  label,
		Color:  "#38BDF8",
		SoftBg: "rgba(56, 189, 248, 0.12)",
	}
}

func formatSpanishLongDate(t time.Time) string {
	m := int(t.Month())
	monthName := ""
	if m >= 1 && m <= 12 {
		monthName = radarSpanishMonths[m-1]
	}
	return fmt.Sprintf("%d de %s de %d", t.Day(), monthName, t.Year())
}

// ParseRadarCSV parses an exported Google Sheets CSV table into a RadarData struct.
func ParseRadarCSV(src []byte, now time.Time) (*RadarData, error) {
	src = bytes.TrimPrefix(src, []byte{0xEF, 0xBB, 0xBF})
	r := csv.NewReader(bytes.NewReader(src))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true

	header, err := r.Read()
	if err != nil {
		return nil, fmt.Errorf("read radar csv header: %w", err)
	}
	colIdx := make(map[string]int, len(header))
	for i, h := range header {
		key := strings.ToLower(strings.TrimSpace(h))
		if key != "" {
			colIdx[key] = i
		}
	}
	if _, ok := colIdx["id"]; !ok {
		return nil, errors.New("radar csv missing 'id' column")
	}
	if _, ok := colIdx["titulo"]; !ok {
		return nil, errors.New("radar csv missing 'titulo' column")
	}

	cell := func(row []string, name string) string {
		idx, ok := colIdx[name]
		if !ok || idx < 0 || idx >= len(row) {
			return ""
		}
		return strings.TrimSpace(row[idx])
	}

	cats := defaultRadarCategories()
	roadmap := make([]RadarItem, 0, 16)
	activos := make([]RadarItem, 0, 8)

	for {
		row, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("read radar csv row: %w", err)
		}
		id := cell(row, "id")
		titulo := cell(row, "titulo")
		if id == "" || titulo == "" {
			continue
		}

		tipo := strings.ToLower(cell(row, "tipo"))
		categoria := cell(row, "categoria")
		if categoria == "" {
			categoria = "videojuegos"
		}
		ensureRadarCategory(cats, categoria)

		var etiquetas []string
		if rawTags := cell(row, "etiquetas"); rawTags != "" {
			for _, part := range strings.Split(rawTags, "|") {
				if trimmed := strings.TrimSpace(part); trimmed != "" {
					etiquetas = append(etiquetas, trimmed)
				}
			}
		}

		estado := cell(row, "estado")
		if estado == "" {
			if tipo == "activo" {
				estado = "ACTIVO"
			} else {
				estado = "CONFIRMADO"
			}
		}

		item := RadarItem{
			ID:               id,
			Estado:           estado,
			Categoria:        categoria,
			Franquicia:       cell(row, "franquicia"),
			Titulo:           titulo,
			Resumen:          cell(row, "resumen"),
			DisponibilidadMX: cell(row, "disponibilidad_mx"),
			Fuente:           cell(row, "fuente"),
			Etiquetas:        etiquetas,
		}

		if tipo == "activo" {
			activos = append(activos, item)
		} else {
			fi := cell(row, "fecha_inicio")
			ff := cell(row, "fecha_fin")
			if ff == "" {
				ff = fi
			}
			item.FechaInicio = fi
			item.FechaFin = ff
			item.FechaTexto = cell(row, "fecha_texto")
			item.Hora = cell(row, "hora")
			roadmap = append(roadmap, item)
		}
	}

	if now.IsZero() {
		now = time.Now()
	}
	return &RadarData{
		Config: RadarConfig{
			Titulo:              "Radar de Novedades",
			Subtitulo:           "Roadmap personalizado · México (Nov – Dic 2026)",
			UltimaActualizacion: formatSpanishLongDate(now),
			HoyISO:              now.Format("2006-01-02"),
		},
		Categories: cats,
		Roadmap:    roadmap,
		Activos:    activos,
	}, nil
}

// FormatRadarDataJS serializes RadarData into valid UTF-8 JS matching window.RADAR_* globals.
func FormatRadarDataJS(data *RadarData) ([]byte, error) {
	return FormatRadarDataJSWithMeta(data, nil)
}

// FormatRadarDataJSWithMeta serializes RadarData preserving optional window.RADAR_FRANCHISE_META JSON.
func FormatRadarDataJSWithMeta(data *RadarData, franchiseMeta json.RawMessage) ([]byte, error) {
	if data == nil {
		return nil, errors.New("nil radar data")
	}
	cfgBytes, err := json.MarshalIndent(data.Config, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal RADAR_CONFIG: %w", err)
	}
	cats := data.Categories
	if cats == nil {
		cats = defaultRadarCategories()
	}
	catsBytes, err := json.MarshalIndent(cats, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal RADAR_CATEGORIES: %w", err)
	}
	roadmap := data.Roadmap
	if roadmap == nil {
		roadmap = []RadarItem{}
	}
	roadmapBytes, err := json.MarshalIndent(roadmap, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal RADAR_ROADMAP: %w", err)
	}
	activos := data.Activos
	if activos == nil {
		activos = []RadarItem{}
	}
	activosBytes, err := json.MarshalIndent(activos, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal RADAR_ACTIVOS: %w", err)
	}

	var buf bytes.Buffer
	buf.WriteString("// Datos del Radar de Novedades · Sincronizado desde Google Sheets\n")
	buf.WriteString("// Generado automáticamente por Project MEKA.\n\n")
	buf.WriteString("window.RADAR_CONFIG = ")
	buf.Write(cfgBytes)
	buf.WriteString(";\n")
	if meta := bytes.TrimSpace(franchiseMeta); len(meta) > 0 && json.Valid(meta) {
		buf.WriteString("\nwindow.RADAR_FRANCHISE_META = ")
		buf.Write(meta)
		buf.WriteString(";\n")
	}
	buf.WriteString("\nwindow.RADAR_CATEGORIES = ")
	buf.Write(catsBytes)
	buf.WriteString(";\n\nwindow.RADAR_ROADMAP = ")
	buf.Write(roadmapBytes)
	buf.WriteString(";\n\nwindow.RADAR_ACTIVOS = ")
	buf.Write(activosBytes)
	buf.WriteString(";\n")
	return buf.Bytes(), nil
}
