//go:build windows

package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const localTaskMaxRecords = 200

// LocalTaskRecord mirrors a task/reminder persisted in MEKA's local desktop store.
type LocalTaskRecord struct {
	ID         int64    `json:"id"`
	CoreID     int64    `json:"core_id,omitempty"`
	Title      string   `json:"title"`
	DueAt      *float64 `json:"due_at,omitempty"`
	RemindAt   *float64 `json:"remind_at,omitempty"`
	RemindedAt *float64 `json:"reminded_at,omitempty"`
	Status     string   `json:"status"`
	Private    bool     `json:"private"`
	SyncedCore bool     `json:"synced_core"`
	CreatedAt  float64  `json:"created_at"`
}

// LocalTaskStore manages atomic JSON persistence of scheduled tasks/reminders under %LOCALAPPDATA%\MEKA.
type LocalTaskStore struct {
	mu      sync.Mutex
	path    string
	records []LocalTaskRecord
	loaded  bool
	nextID  int64
}

var activeLocalTaskStore = NewLocalTaskStore("")

func defaultLocalTasksPath() (string, error) {
	base, err := resolveLocalAppDataBase()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "MEKA", "local_tasks_db.json"), nil
}

// NewLocalTaskStore builds a LocalTaskStore using the given file path (or default %LOCALAPPDATA%\MEKA\local_tasks_db.json if empty).
func NewLocalTaskStore(path string) *LocalTaskStore {
	return &LocalTaskStore{
		path:   strings.TrimSpace(path),
		nextID: -1000,
	}
}

func (s *LocalTaskStore) ensureLoadedLocked() {
	if s.loaded {
		return
	}
	s.loaded = true
	if s.path == "" {
		if p, err := defaultLocalTasksPath(); err == nil {
			s.path = p
		}
	}
	if s.path == "" {
		return
	}
	raw, err := os.ReadFile(s.path)
	if err != nil || len(raw) == 0 {
		return
	}
	var loaded []LocalTaskRecord
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return
	}
	if len(loaded) > localTaskMaxRecords {
		loaded = loaded[:localTaskMaxRecords]
	}
	for _, r := range loaded {
		if r.ID <= s.nextID {
			s.nextID = r.ID - 1
		}
	}
	s.records = loaded
}

func (s *LocalTaskStore) saveLocked() error {
	if strings.TrimSpace(s.path) == "" {
		return nil
	}
	if len(s.records) > localTaskMaxRecords {
		s.records = s.records[:localTaskMaxRecords]
	}
	data, err := json.MarshalIndent(s.records, "", "  ")
	if err != nil {
		return err
	}
	return writeLocalTasksAtomic(s.path, data)
}

func writeLocalTasksAtomic(path string, payload []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, "local-tasks-*.json.tmp")
	if err != nil {
		return err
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
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func sortLocalTasks(list []LocalTaskRecord) {
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i], list[j]
		aTs := a.DueAt
		if aTs == nil {
			aTs = a.RemindAt
		}
		bTs := b.DueAt
		if bTs == nil {
			bTs = b.RemindAt
		}
		switch {
		case aTs != nil && bTs != nil:
			if *aTs != *bTs {
				return *aTs < *bTs
			}
		case aTs != nil && bTs == nil:
			return true
		case aTs == nil && bTs != nil:
			return false
		}
		return a.ID < b.ID
	})
}

// ListPending returns all pending tasks sorted nearest due date first (undated last).
func (s *LocalTaskStore) ListPending() []LocalTaskRecord {
	if s == nil {
		return []LocalTaskRecord{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()

	out := make([]LocalTaskRecord, 0, len(s.records))
	for _, r := range s.records {
		if r.Status == "" || strings.EqualFold(r.Status, "pending") {
			cp := cloneLocalTaskRecord(r)
			if cp.Status == "" {
				cp.Status = "pending"
			}
			out = append(out, cp)
		}
	}
	sortLocalTasks(out)
	return out
}

// Upsert inserts or updates a task record atomically. Negative IDs are assigned for offline local records when ID == 0.
func (s *LocalTaskStore) Upsert(rec LocalTaskRecord) LocalTaskRecord {
	if s == nil {
		return rec
	}
	cleanTitle := strings.TrimSpace(rec.Title)
	if cleanTitle == "" {
		return rec
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()

	rec.Title = cleanTitle
	if rec.Status == "" {
		rec.Status = "pending"
	}
	if rec.CreatedAt <= 0 {
		rec.CreatedAt = float64(time.Now().UnixNano()) / 1e9
	}
	if rec.CoreID > 0 {
		rec.SyncedCore = true
	}

	idx := -1
	for i, existing := range s.records {
		if rec.ID != 0 && existing.ID == rec.ID {
			idx = i
			break
		}
		if rec.CoreID > 0 && (existing.CoreID == rec.CoreID || existing.ID == rec.CoreID) {
			idx = i
			break
		}
	}

	if idx >= 0 {
		s.records[idx] = cloneLocalTaskRecord(rec)
	} else {
		if rec.ID == 0 {
			if rec.CoreID > 0 {
				rec.ID = rec.CoreID
			} else {
				rec.ID = s.nextID
				s.nextID--
			}
		}
		s.records = append(s.records, cloneLocalTaskRecord(rec))
		if len(s.records) > localTaskMaxRecords {
			s.records = s.records[len(s.records)-localTaskMaxRecords:]
		}
	}
	_ = s.saveLocked()
	return cloneLocalTaskRecord(rec)
}

// MarkSynced promotes an offline local record after it has been uploaded to MEKA Core.
func (s *LocalTaskStore) MarkSynced(localID, coreID int64) bool {
	if s == nil || coreID <= 0 {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()

	for i := range s.records {
		if s.records[i].ID == localID || (s.records[i].CoreID == 0 && s.records[i].ID == coreID) {
			s.records[i].CoreID = coreID
			s.records[i].ID = coreID
			s.records[i].SyncedCore = true
			_ = s.saveLocked()
			return true
		}
	}
	return false
}

// Act updates a local task record for "done", "reopen", "snooze", "reminded", or "delete".
func (s *LocalTaskStore) Act(id int64, action string, minutes int, nowSec float64) bool {
	if s == nil || id == 0 {
		return false
	}
	if nowSec <= 0 {
		nowSec = float64(time.Now().UnixNano()) / 1e9
	}
	act := strings.ToLower(strings.TrimSpace(action))

	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()

	for i := range s.records {
		if s.records[i].ID != id && s.records[i].CoreID != id {
			continue
		}
		switch act {
		case "done":
			s.records[i].Status = "done"
		case "reopen":
			s.records[i].Status = "pending"
		case "delete":
			s.records = append(s.records[:i], s.records[i+1:]...)
		case "reminded":
			ts := nowSec
			s.records[i].RemindedAt = &ts
		case "snooze":
			mins := minutes
			if mins <= 0 {
				mins = 10
			}
			if mins > 7*24*60 {
				mins = 7 * 24 * 60
			}
			next := nowSec + float64(mins*60)
			s.records[i].Status = "pending"
			s.records[i].RemindAt = &next
			s.records[i].RemindedAt = nil
		default:
			return false
		}
		_ = s.saveLocked()
		return true
	}
	return false
}

func cloneFloatPtr(src *float64) *float64 {
	if src == nil {
		return nil
	}
	v := *src
	return &v
}

func cloneLocalTaskRecord(r LocalTaskRecord) LocalTaskRecord {
	r.DueAt = cloneFloatPtr(r.DueAt)
	r.RemindAt = cloneFloatPtr(r.RemindAt)
	r.RemindedAt = cloneFloatPtr(r.RemindedAt)
	return r
}
