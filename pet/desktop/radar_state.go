package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"
)

const maxRadarStateFileBytes = 4 << 20 // 4 MiB safety cap

// RadarState persists notification history outside Google Drive.
type RadarState struct {
	Initialized  bool              `json:"initialized"`
	Paused       bool              `json:"paused"`
	KnownIDs     map[string]bool   `json:"known_ids"`
	SentToday    map[string]string `json:"sent_today"`    // itemID -> YYYY-MM-DD
	SentTomorrow map[string]string `json:"sent_tomorrow"` // itemID -> target YYYY-MM-DD
}

func resolveLocalAppDataBase() (string, error) {
	base := os.Getenv("LOCALAPPDATA")
	if base != "" {
		return base, nil
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("resolve local app data dir: %w", err)
	}
	return base, nil
}

// DefaultRadarStatePath returns %LOCALAPPDATA%\MEKA\radar_state.json.
func DefaultRadarStatePath() (string, error) {
	base, err := resolveLocalAppDataBase()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "MEKA", "radar_state.json"), nil
}

// LegacyRadarStatePath returns %LOCALAPPDATA%\RadarNovedades\state.json.
func LegacyRadarStatePath() (string, error) {
	base, err := resolveLocalAppDataBase()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "RadarNovedades", "state.json"), nil
}

func newEmptyRadarState() *RadarState {
	return &RadarState{
		KnownIDs:     make(map[string]bool),
		SentToday:    make(map[string]string),
		SentTomorrow: make(map[string]string),
	}
}

// LoadRadarState reads state from path, or initializes an empty state if it does not exist.
func LoadRadarState(path string) (*RadarState, error) {
	f, err := os.Open(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return newEmptyRadarState(), nil
		}
		return nil, fmt.Errorf("read radar state: %w", err)
	}
	defer f.Close()

	if info, statErr := f.Stat(); statErr == nil && info.Size() > maxRadarStateFileBytes {
		return nil, fmt.Errorf("radar state file exceeds %d bytes", maxRadarStateFileBytes)
	}
	raw, err := io.ReadAll(io.LimitReader(f, maxRadarStateFileBytes))
	if err != nil {
		return nil, fmt.Errorf("read radar state: %w", err)
	}

	st := newEmptyRadarState()
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, st); err != nil {
			return nil, fmt.Errorf("parse radar state: %w", err)
		}
	}
	if st.KnownIDs == nil {
		st.KnownIDs = make(map[string]bool)
	}
	if st.SentToday == nil {
		st.SentToday = make(map[string]string)
	}
	if st.SentTomorrow == nil {
		st.SentTomorrow = make(map[string]string)
	}
	return st, nil
}

// LoadRadarStateWithMigration loads state from path, falling back to legacyPath on first run
// so already-seen alerts from standalone RadarNovedades.exe are not re-fired.
func LoadRadarStateWithMigration(path, legacyPath string) (*RadarState, bool, error) {
	if _, err := os.Stat(path); err == nil {
		st, loadErr := LoadRadarState(path)
		return st, false, loadErr
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, false, fmt.Errorf("stat radar state: %w", err)
	}

	if legacyPath != "" {
		if _, err := os.Stat(legacyPath); err == nil {
			st, loadErr := LoadRadarState(legacyPath)
			if loadErr != nil {
				return nil, false, loadErr
			}
			return st, true, nil
		}
	}

	return newEmptyRadarState(), false, nil
}

// SaveRadarState writes state atomically via a temporary file in the same directory.
func SaveRadarState(path string, st *RadarState) error {
	if st == nil {
		return errors.New("nil radar state")
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create radar state dir: %w", err)
	}

	payload, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return fmt.Errorf("encode radar state: %w", err)
	}

	tmp, err := os.CreateTemp(dir, "radar-state-*.json.tmp")
	if err != nil {
		return fmt.Errorf("create temp radar state file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(payload); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp radar state file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp radar state file: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("replace radar state file: %w", err)
	}
	cleanup = false
	return nil
}

// PruneOldEntries drops sent_today/sent_tomorrow records older than 7 days.
// Returns true if any entries were removed.
func (s *RadarState) PruneOldEntries(now time.Time) bool {
	cutoff := now.AddDate(0, 0, -7).Format("2006-01-02")
	changed := false
	for id, dateStr := range s.SentToday {
		if dateStr < cutoff {
			delete(s.SentToday, id)
			changed = true
		}
	}
	for id, dateStr := range s.SentTomorrow {
		if dateStr < cutoff {
			delete(s.SentTomorrow, id)
			changed = true
		}
	}
	return changed
}
