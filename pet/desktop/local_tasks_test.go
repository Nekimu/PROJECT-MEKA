//go:build windows

package main

import (
	"path/filepath"
	"testing"
)

func TestLocalTaskStorePersistenceAndLifecycle(t *testing.T) {
	storePath := filepath.Join(t.TempDir(), "local_tasks_db.json")
	store := NewLocalTaskStore(storePath)

	due1 := 1796750000.0
	due2 := 1796745000.0

	saved1 := store.Upsert(LocalTaskRecord{
		Title:    "Tirar la basura",
		DueAt:    &due1,
		RemindAt: &due1,
	})
	if saved1.ID >= 0 {
		t.Fatalf("expected negative local ID for offline task, got %d", saved1.ID)
	}

	saved2 := store.Upsert(LocalTaskRecord{
		Title:    "Tomar cafe",
		DueAt:    &due2,
		RemindAt: &due2,
	})

	// Reload from disk and verify sorting (nearest due first).
	reloaded := NewLocalTaskStore(storePath)
	pending := reloaded.ListPending()
	if len(pending) != 2 {
		t.Fatalf("expected 2 pending tasks, got %d", len(pending))
	}
	if pending[0].Title != "Tomar cafe" || pending[1].Title != "Tirar la basura" {
		t.Fatalf("expected nearest due task first, got %+v", pending)
	}

	// Mark reminded, snooze, sync to Core ID, complete, and delete.
	if !reloaded.Act(saved2.ID, "reminded", 0, 1796745001.0) {
		t.Fatalf("expected Act(reminded) to succeed")
	}
	if !reloaded.Act(saved2.ID, "snooze", 5, 1796745010.0) {
		t.Fatalf("expected Act(snooze) to succeed")
	}
	pending = reloaded.ListPending()
	if pending[0].RemindedAt != nil || pending[0].RemindAt == nil || *pending[0].RemindAt != 1796745310.0 {
		t.Fatalf("expected snooze to clear reminded_at and push remind_at +5m, got %+v", pending[0])
	}

	if !reloaded.MarkSynced(saved1.ID, 42) {
		t.Fatalf("expected MarkSynced to succeed")
	}
	if !reloaded.Act(42, "done", 0, 1796745020.0) {
		t.Fatalf("expected Act(done) by CoreID to succeed")
	}
	if len(reloaded.ListPending()) != 1 {
		t.Fatalf("expected 1 pending task after completing CoreID 42")
	}

	if !reloaded.Act(saved2.ID, "delete", 0, 1796745030.0) {
		t.Fatalf("expected Act(delete) to succeed")
	}
	if len(reloaded.ListPending()) != 0 {
		t.Fatalf("expected 0 pending tasks after delete")
	}
}
