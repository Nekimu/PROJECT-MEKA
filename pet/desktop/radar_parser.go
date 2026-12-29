package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"unicode"
)

// RadarConfig mirrors window.RADAR_CONFIG in js/data.js.
type RadarConfig struct {
	Titulo              string `json:"titulo"`
	Subtitulo           string `json:"subtitulo"`
	UltimaActualizacion string `json:"ultimaActualizacion"`
	HoyISO              string `json:"hoyISO"`
}

// RadarCategory mirrors an entry in window.RADAR_CATEGORIES.
type RadarCategory struct {
	Label  string `json:"label"`
	Color  string `json:"color"`
	SoftBg string `json:"softBg"`
}

// RadarItem mirrors an entry in window.RADAR_ROADMAP or window.RADAR_ACTIVOS.
type RadarItem struct {
	ID               string   `json:"id"`
	FechaInicio      string   `json:"fechaInicio"`
	FechaFin         string   `json:"fechaFin"`
	FechaTexto       string   `json:"fechaTexto"`
	Hora             string   `json:"hora"`
	Estado           string   `json:"estado"`
	Categoria        string   `json:"categoria"`
	Franquicia       string   `json:"franquicia"`
	Titulo           string   `json:"titulo"`
	Resumen          string   `json:"resumen"`
	DisponibilidadMX string   `json:"disponibilidadMX"`
	Fuente           string   `json:"fuente"`
	Etiquetas        []string `json:"etiquetas"`
}

// RadarData holds the parsed contents of js/data.js.
type RadarData struct {
	Config     RadarConfig              `json:"config"`
	Categories map[string]RadarCategory `json:"categories"`
	Roadmap    []RadarItem              `json:"roadmap"`
	Activos    []RadarItem              `json:"activos"`
}

const radarMaxDataJSBytes = 8 << 20 // 8 MiB safety cap

// ParseRadarDataFile reads and parses a js/data.js file from disk with bounded memory.
func ParseRadarDataFile(path string) (*RadarData, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("read radar data file: %w", err)
	}
	defer f.Close()

	if info, statErr := f.Stat(); statErr == nil && info.Size() > radarMaxDataJSBytes {
		return nil, fmt.Errorf("radar data file exceeds %d bytes", radarMaxDataJSBytes)
	}
	raw, err := io.ReadAll(io.LimitReader(f, radarMaxDataJSBytes))
	if err != nil {
		return nil, fmt.Errorf("read radar data file: %w", err)
	}
	return ParseRadarDataJS(raw)
}

// ParseRadarDataJS parses the JavaScript content of js/data.js without requiring Node.js.
func ParseRadarDataJS(src []byte) (*RadarData, error) {
	// Strip UTF-8 BOM if present.
	src = bytes.TrimPrefix(src, []byte{0xEF, 0xBB, 0xBF})

	clean := radarStripJSComments(string(src))
	data := &RadarData{
		Categories: make(map[string]RadarCategory),
	}

	if err := radarExtractAndUnmarshal(clean, "RADAR_CONFIG", &data.Config); err != nil {
		return nil, err
	}
	if err := radarExtractAndUnmarshal(clean, "RADAR_CATEGORIES", &data.Categories); err != nil {
		return nil, err
	}
	if err := radarExtractAndUnmarshal(clean, "RADAR_ROADMAP", &data.Roadmap); err != nil {
		return nil, err
	}
	if err := radarExtractAndUnmarshal(clean, "RADAR_ACTIVOS", &data.Activos); err != nil {
		return nil, err
	}

	return data, nil
}

func radarExtractAndUnmarshal(cleanJS, varName string, dst any) error {
	literal, err := radarExtractAssignedLiteral(cleanJS, varName)
	if err != nil {
		return err
	}
	jsonText, err := radarJSLiteralToJSON(literal)
	if err != nil {
		return fmt.Errorf("%s: convert to JSON: %w", varName, err)
	}
	if err := json.Unmarshal([]byte(jsonText), dst); err != nil {
		return fmt.Errorf("%s: unmarshal JSON: %w", varName, err)
	}
	return nil
}

// radarStripJSComments removes // and /* */ comments while preserving string literals.
func radarStripJSComments(src string) string {
	var out strings.Builder
	out.Grow(len(src))

	n := len(src)
	i := 0
	for i < n {
		ch := src[i]

		// String literal (", ', `)
		if ch == '"' || ch == '\'' || ch == '`' {
			quote := ch
			out.WriteByte(ch)
			i++
			for i < n {
				c := src[i]
				out.WriteByte(c)
				if c == '\\' && i+1 < n {
					i++
					out.WriteByte(src[i])
					i++
					continue
				}
				i++
				if c == quote {
					break
				}
			}
			continue
		}

		// Line comment //
		if ch == '/' && i+1 < n && src[i+1] == '/' {
			i += 2
			for i < n && src[i] != '\n' {
				i++
			}
			continue
		}

		// Block comment /* ... */
		if ch == '/' && i+1 < n && src[i+1] == '*' {
			i += 2
			for i+1 < n && !(src[i] == '*' && src[i+1] == '/') {
				if src[i] == '\n' {
					out.WriteByte('\n')
				}
				i++
			}
			if i+1 < n {
				i += 2
			} else {
				i = n
			}
			continue
		}

		out.WriteByte(ch)
		i++
	}
	return out.String()
}

// radarExtractAssignedLiteral locates `<varName> = <{...} or [...]>`.
func radarExtractAssignedLiteral(src, varName string) (string, error) {
	searchFrom := 0
	for {
		idx := strings.Index(src[searchFrom:], varName)
		if idx < 0 {
			return "", fmt.Errorf("missing variable %s", varName)
		}
		pos := searchFrom + idx

		// Ensure whole identifier match (not inside another identifier or string).
		if pos > 0 && radarIsIdentPart(rune(src[pos-1])) {
			searchFrom = pos + len(varName)
			continue
		}
		after := pos + len(varName)
		if after < len(src) && radarIsIdentPart(rune(src[after])) {
			searchFrom = after
			continue
		}

		// Skip whitespace and look for '='.
		j := after
		for j < len(src) && unicode.IsSpace(rune(src[j])) {
			j++
		}
		if j >= len(src) || src[j] != '=' {
			searchFrom = after
			continue
		}
		j++
		for j < len(src) && unicode.IsSpace(rune(src[j])) {
			j++
		}
		if j >= len(src) || (src[j] != '{' && src[j] != '[') {
			return "", fmt.Errorf("%s assignment does not start with object or array", varName)
		}

		end, err := radarFindMatchingBracket(src, j)
		if err != nil {
			return "", fmt.Errorf("%s: %w", varName, err)
		}
		return src[j : end+1], nil
	}
}

func radarFindMatchingBracket(src string, start int) (int, error) {
	openCh := src[start]
	closeCh := byte('}')
	if openCh == '[' {
		closeCh = ']'
	}

	depth := 0
	n := len(src)
	for i := start; i < n; i++ {
		ch := src[i]
		if ch == '"' || ch == '\'' || ch == '`' {
			quote := ch
			i++
			for i < n {
				if src[i] == '\\' && i+1 < n {
					i += 2
					continue
				}
				if src[i] == quote {
					break
				}
				i++
			}
			continue
		}
		if ch == openCh {
			depth++
		} else if ch == closeCh {
			depth--
			if depth == 0 {
				return i, nil
			}
		}
	}
	return -1, errors.New("unterminated object/array literal")
}

// radarJSLiteralToJSON normalizes a JS object/array literal to valid JSON:
// - converts single-quoted strings to double-quoted JSON strings
// - quotes unquoted object keys safely
// - removes trailing commas before '}' or ']'
func radarJSLiteralToJSON(src string) (string, error) {
	var out strings.Builder
	out.Grow(len(src) + 64)

	type ctxKind int
	const (
		ctxObject ctxKind = iota
		ctxArray
	)
	var stack []ctxKind
	expectKey := false

	n := len(src)
	i := 0
	for i < n {
		ch := src[i]

		// Whitespace
		if unicode.IsSpace(rune(ch)) {
			out.WriteByte(ch)
			i++
			continue
		}

		// Double-quoted string
		if ch == '"' {
			strEnd := radarScanQuoted(src, i, '"')
			out.WriteString(src[i:strEnd])
			i = strEnd
			expectKey = false
			continue
		}

		// Single-quoted string -> double-quoted JSON string
		if ch == '\'' {
			converted, nextIdx, err := radarConvertSingleQuoted(src, i)
			if err != nil {
				return "", err
			}
			out.WriteString(converted)
			i = nextIdx
			expectKey = false
			continue
		}

		// Structural characters
		switch ch {
		case '{':
			stack = append(stack, ctxObject)
			expectKey = true
			out.WriteByte(ch)
			i++
			continue
		case '[':
			stack = append(stack, ctxArray)
			expectKey = false
			out.WriteByte(ch)
			i++
			continue
		case '}':
			if len(stack) > 0 {
				stack = stack[:len(stack)-1]
			}
			expectKey = false
			out.WriteByte(ch)
			i++
			continue
		case ']':
			if len(stack) > 0 {
				stack = stack[:len(stack)-1]
			}
			expectKey = false
			out.WriteByte(ch)
			i++
			continue
		case ',':
			// Check for trailing comma before '}' or ']'.
			k := i + 1
			for k < n && unicode.IsSpace(rune(src[k])) {
				k++
			}
			if k < n && (src[k] == '}' || src[k] == ']') {
				i++
				continue
			}
			out.WriteByte(',')
			if len(stack) > 0 && stack[len(stack)-1] == ctxObject {
				expectKey = true
			}
			i++
			continue
		case ':':
			out.WriteByte(':')
			expectKey = false
			i++
			continue
		}

		// Unquoted object key when inside an object and expecting a key
		if expectKey && radarIsIdentStart(rune(ch)) {
			j := i + 1
			for j < n && radarIsIdentPart(rune(src[j])) {
				j++
			}
			k := j
			for k < n && unicode.IsSpace(rune(src[k])) {
				k++
			}
			if k < n && src[k] == ':' {
				key := src[i:j]
				encoded, _ := json.Marshal(key)
				out.Write(encoded)
				i = j
				expectKey = false
				continue
			}
		}

		out.WriteByte(ch)
		i++
	}

	return out.String(), nil
}

func radarScanQuoted(src string, start int, quote byte) int {
	i := start + 1
	n := len(src)
	for i < n {
		if src[i] == '\\' && i+1 < n {
			i += 2
			continue
		}
		if src[i] == quote {
			return i + 1
		}
		i++
	}
	return n
}

func radarConvertSingleQuoted(src string, start int) (string, int, error) {
	var raw strings.Builder
	i := start + 1
	n := len(src)
	for i < n {
		c := src[i]
		if c == '\\' && i+1 < n {
			next := src[i+1]
			switch next {
			case '\'':
				raw.WriteByte('\'')
			case '"':
				raw.WriteByte('"')
			case '\\':
				raw.WriteByte('\\')
			case 'n':
				raw.WriteByte('\n')
			case 'r':
				raw.WriteByte('\r')
			case 't':
				raw.WriteByte('\t')
			default:
				raw.WriteByte(next)
			}
			i += 2
			continue
		}
		if c == '\'' {
			b, err := json.Marshal(raw.String())
			return string(b), i + 1, err
		}
		raw.WriteByte(c)
		i++
	}
	return "", n, errors.New("unterminated single-quoted string")
}

func radarIsIdentStart(r rune) bool {
	return r == '_' || r == '$' || unicode.IsLetter(r)
}

func radarIsIdentPart(r rune) bool {
	return radarIsIdentStart(r) || unicode.IsDigit(r)
}
