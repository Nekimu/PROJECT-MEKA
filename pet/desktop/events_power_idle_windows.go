//go:build windows

package main

import (
	"context"
	"time"
	"unsafe"
)

// --- 1. win.idle ---

func evalIdleTransition(prevPhase string, seconds int) (string, *winIdleData) {
	if prevPhase == "" {
		prevPhase = "active"
	}
	if seconds < 0 {
		seconds = 0
	}

	if seconds >= idleSleepSeconds {
		if prevPhase != "sleeping" {
			return "sleeping", &winIdleData{Phase: "sleeping", Idle: true, Seconds: seconds}
		}
		return "sleeping", nil
	}

	if seconds >= idleYawnSeconds {
		if prevPhase == "active" {
			return "yawn", &winIdleData{Phase: "yawn", Idle: false, Seconds: seconds}
		}
		return prevPhase, nil
	}

	if seconds < idleActiveThresholdSeconds && (prevPhase == "yawn" || prevPhase == "sleeping") {
		return "active", &winIdleData{Phase: "active", Idle: false, Seconds: seconds}
	}

	return prevPhase, nil
}

func readSystemIdleSeconds() (int, bool) {
	if !procAvailable(procGetLastInputInfo) || !procAvailable(procGetTickCount) {
		return 0, false
	}
	lii := lastInputInfo{cbSize: uint32(unsafe.Sizeof(lastInputInfo{}))}
	ret, _, _ := procGetLastInputInfo.Call(uintptr(unsafe.Pointer(&lii)))
	if ret == 0 {
		return 0, false
	}
	tick, _, _ := procGetTickCount.Call()
	diff := uint32(tick) - lii.dwTime
	// Si GetTickCount está unos ms por detrás de dwTime sin haber wraparound (~49.7 días), fijar en 0.
	if diff > 0xFFFF0000 {
		diff = 0
	}
	return int(diff / 1000), true
}

func nextIdlePollInterval(visible bool, phase string) time.Duration {
	if !visible {
		return idleHiddenPollInterval
	}
	if phase == "sleeping" {
		return idleSleepingPollInterval
	}
	return idlePollInterval
}

func runIdleMonitor(ctx context.Context, emit func(string, any)) {
	phase := "active"
	var lastHeartbeat time.Time

	check := func() {
		seconds, ok := readSystemIdleSeconds()
		if !ok {
			return
		}
		nextPhase, evt := evalIdleTransition(phase, seconds)
		phase = nextPhase
		if evt != nil {
			emit("win.idle", *evt)
			lastHeartbeat = time.Now()
			return
		}
		// Heartbeat periódico mientras la isla es visible y haya actividad del SO para evitar falsos AFK del timer local web.
		if islandVisible.Load() && phase == "active" && seconds < 15 && (lastHeartbeat.IsZero() || time.Since(lastHeartbeat) >= idleHeartbeatInterval) {
			emit("win.idle", winIdleData{Phase: "active", Idle: false, Seconds: seconds})
			lastHeartbeat = time.Now()
		}
	}

	check()
	timer := time.NewTimer(nextIdlePollInterval(islandVisible.Load(), phase))
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			check()
			timer.Reset(nextIdlePollInterval(islandVisible.Load(), phase))
		}
	}
}

// --- 2. win.power ---

func parseSystemPowerStatus(s systemPowerStatus) winPowerData {
	hasBattery := (s.BatteryFlag&128) == 0 && s.BatteryLifePercent <= 100
	plugged := s.ACLineStatus == 1 || (s.ACLineStatus == 255 && !hasBattery)
	percent := 100
	if s.BatteryLifePercent <= 100 {
		percent = int(s.BatteryLifePercent)
	}
	low := hasBattery && !plugged && percent <= 20
	saver := s.SystemStatusFlag != 0
	return winPowerData{
		Plugged: plugged,
		Percent: percent,
		Low:     low,
		Saver:   saver,
	}
}

func shouldEmitPowerChange(prev, curr winPowerData) bool {
	return prev.Plugged != curr.Plugged ||
		prev.Low != curr.Low ||
		prev.Saver != curr.Saver ||
		prev.Percent != curr.Percent
}

func readSystemPowerStatus() (winPowerData, bool) {
	if !procAvailable(procGetSystemPowerStatus) {
		return winPowerData{}, false
	}
	var s systemPowerStatus
	ret, _, _ := procGetSystemPowerStatus.Call(uintptr(unsafe.Pointer(&s)))
	if ret == 0 {
		return winPowerData{}, false
	}
	return parseSystemPowerStatus(s), true
}

func emitCurrentPowerStatus(emit func(string, any)) bool {
	if emit == nil {
		return false
	}
	curr, ok := readSystemPowerStatus()
	if !ok {
		return false
	}
	emit("win.power", curr)
	return true
}

func nextPowerPollInterval(visible bool) time.Duration {
	if !visible {
		return powerHiddenPollInterval
	}
	return powerPollInterval
}

func runPowerMonitor(ctx context.Context, emit func(string, any), wakeCh <-chan struct{}) {
	var initialized bool
	var prev winPowerData

	check := func() {
		curr, ok := readSystemPowerStatus()
		if !ok {
			return
		}
		if !initialized {
			prev = curr
			initialized = true
			emit("win.power", curr)
			return
		}
		if shouldEmitPowerChange(prev, curr) {
			prev = curr
			emit("win.power", curr)
		}
	}

	check()
	timer := time.NewTimer(nextPowerPollInterval(islandVisible.Load()))
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-wakeCh:
			check()
			if !timer.Stop() {
				select {
				case <-timer.C:
				default:
				}
			}
			timer.Reset(nextPowerPollInterval(islandVisible.Load()))
		case <-timer.C:
			if islandVisible.Load() {
				check()
			}
			timer.Reset(nextPowerPollInterval(islandVisible.Load()))
		}
	}
}
