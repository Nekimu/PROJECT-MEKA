//go:build windows

package main

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestPowerParsingAndComparison(t *testing.T) {
	t.Parallel()

	laptopLow := parseSystemPowerStatus(systemPowerStatus{
		ACLineStatus:       0,
		BatteryFlag:        2,
		BatteryLifePercent: 18,
		SystemStatusFlag:   1,
	})
	if laptopLow.Plugged || laptopLow.Percent != 18 || !laptopLow.Low || !laptopLow.Saver {
		t.Fatalf("parseSystemPowerStatus(laptopLow) inesperado: %+v", laptopLow)
	}

	laptopChargingLow := parseSystemPowerStatus(systemPowerStatus{
		ACLineStatus:       1,
		BatteryFlag:        8,
		BatteryLifePercent: 18,
		SystemStatusFlag:   0,
	})
	if !laptopChargingLow.Plugged || laptopChargingLow.Low || laptopChargingLow.Saver {
		t.Fatalf("cargando al 18%% no debe marcar low/saver: %+v", laptopChargingLow)
	}

	desktopNoBattery := parseSystemPowerStatus(systemPowerStatus{
		ACLineStatus:       1,
		BatteryFlag:        128,
		BatteryLifePercent: 255,
		SystemStatusFlag:   0,
	})
	if !desktopNoBattery.Plugged || desktopNoBattery.Percent != 100 || desktopNoBattery.Low {
		t.Fatalf("PC de escritorio sin batería inesperado: %+v", desktopNoBattery)
	}

	if shouldEmitPowerChange(laptopLow, laptopLow) {
		t.Fatal("sin cambios no debe emitir win.power")
	}
	laptopDrop := laptopLow
	laptopDrop.Percent = 17
	if !shouldEmitPowerChange(laptopLow, laptopDrop) {
		t.Fatal("cambio de porcentaje debe emitir win.power")
	}
	if !shouldEmitPowerChange(laptopLow, laptopChargingLow) {
		t.Fatal("cambio de cargador debe emitir win.power")
	}
}

func TestVolumeComparison(t *testing.T) {
	t.Parallel()

	base := winVolumeData{Percent: 50, Muted: false}
	if shouldEmitVolumeChange(base, winVolumeData{Percent: 51, Muted: false}) {
		t.Fatal("delta de 1% sin cambio de mute no debe emitir")
	}
	if !shouldEmitVolumeChange(base, winVolumeData{Percent: 52, Muted: false}) {
		t.Fatal("delta >= 2% debe emitir")
	}
	if !shouldEmitVolumeChange(base, winVolumeData{Percent: 48, Muted: false}) {
		t.Fatal("delta -2% debe emitir")
	}
	if !shouldEmitVolumeChange(base, winVolumeData{Percent: 50, Muted: true}) {
		t.Fatal("cambio de mute debe emitir aunque delta sea 0%")
	}
}

func TestSessionDeviceAndNetworkHelpers(t *testing.T) {
	t.Parallel()

	if st, ok := classifySessionMessage(wmWtsSessionChange, wtsSessionLock); !ok || st != "locked" {
		t.Fatalf("lock = (%q, %v), want (locked, true)", st, ok)
	}
	if st, ok := classifySessionMessage(wmWtsSessionChange, wtsSessionUnlock); !ok || st != "unlocked" {
		t.Fatalf("unlock = (%q, %v), want (unlocked, true)", st, ok)
	}
	if st, ok := classifySessionMessage(wmPowerBroadcast, pbtApmSuspend); !ok || st != "suspend" {
		t.Fatalf("suspend = (%q, %v), want (suspend, true)", st, ok)
	}
	if st, ok := classifySessionMessage(wmPowerBroadcast, pbtApmResumeAutomatic); !ok || st != "resume" {
		t.Fatalf("resume = (%q, %v), want (resume, true)", st, ok)
	}

	if st, kind, ok := classifyDeviceEvent(dbtDeviceArrival, 1, 2); !ok || st != "connected" || kind != "audio" {
		t.Fatalf("audio connect = (%q, %q, %v)", st, kind, ok)
	}
	if st, kind, ok := classifyDeviceEvent(dbtDeviceRemoveComplete, 2, 2); !ok || st != "disconnected" || kind != "usb" {
		t.Fatalf("usb disconnect = (%q, %q, %v)", st, kind, ok)
	}

	var netDeb networkDebounce
	if _, emit := netDeb.update(true); emit {
		t.Fatal("baseline inicial de red no debe emitir")
	}
	if _, emit := netDeb.update(false); emit {
		t.Fatal("primera caída de red debe esperar debounce")
	}
	evt, emit := netDeb.update(false)
	if !emit || evt.Online {
		t.Fatalf("segunda caída de red debe emitir offline=false; got (%+v, %v)", evt, emit)
	}

	// Deduplicación de PBT_APMRESUMEAUTOMATIC + PBT_APMRESUMESUSPEND cercanos en win.session
	var emitted []string
	sink := &messageSinkState{
		ctx: context.Background(),
		emit: func(evType string, data any) {
			if evType == "win.session" {
				if sd, ok := data.(winSessionData); ok {
					emitted = append(emitted, sd.State)
				}
			}
		},
	}
	sink.handleSessionOrPower(wmPowerBroadcast, pbtApmResumeAutomatic)
	sink.handleSessionOrPower(wmPowerBroadcast, pbtApmResumeSuspend)
	sink.handleSessionOrPower(wmWtsSessionChange, wtsSessionLock)
	if len(emitted) != 2 || emitted[0] != "resume" || emitted[1] != "locked" {
		t.Fatalf("secuencia win.session inesperada: %v", emitted)
	}
}

func TestNativeEventJSONSerializationAndEmitterCancel(t *testing.T) {
	t.Parallel()

	cases := []struct {
		eventType string
		data      any
		wantKeys  []string
	}{
		{"win.idle", winIdleData{Phase: "yawn", Idle: false, Seconds: 56}, []string{`"type":"win.idle"`, `"phase":"yawn"`, `"idle":false`, `"seconds":56`}},
		{"win.power", winPowerData{Plugged: true, Percent: 85, Low: false, Saver: false}, []string{`"type":"win.power"`, `"plugged":true`, `"percent":85`}},
		{"win.session", winSessionData{State: "locked"}, []string{`"type":"win.session"`, `"state":"locked"`}},
		{"win.device", winDeviceData{State: "connected", Kind: "audio"}, []string{`"type":"win.device"`, `"state":"connected"`, `"kind":"audio"`}},
		{"win.screenshot", winScreenshotData{Source: "clipboard"}, []string{`"type":"win.screenshot"`, `"source":"clipboard"`}},
		{"win.context", winContextData{Mode: "coding", App: "Code"}, []string{`"type":"win.context"`, `"mode":"coding"`, `"app":"Code"`}},
		{"win.network", winNetworkData{Online: false}, []string{`"type":"win.network"`, `"online":false`}},
		{"win.volume", winVolumeData{Percent: 42, Muted: true}, []string{`"type":"win.volume"`, `"percent":42`, `"muted":true`}},
	}

	for _, tc := range cases {
		raw, err := marshalNativeEvent(tc.eventType, tc.data)
		if err != nil {
			t.Fatalf("marshalNativeEvent(%s) falló: %v", tc.eventType, err)
		}
		var parsed map[string]any
		if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
			t.Fatalf("JSON inválido para %s: %v", tc.eventType, err)
		}
		for _, sub := range tc.wantKeys {
			if !strings.Contains(raw, sub) {
				t.Errorf("%s JSON %s no contiene %s", tc.eventType, raw, sub)
			}
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	disp := &mockNativeDispatcher{}
	emitter := newNativeEventEmitter(ctx, disp)

	emitter.emit("win.screenshot", winScreenshotData{Source: "clipboard"})
	if len(disp.Scripts()) != 1 {
		t.Fatalf("se esperaba 1 script despachado, obtenido %d", len(disp.Scripts()))
	}
	if !strings.HasPrefix(disp.Scripts()[0], "window.MEKA?.emitNativeEvent(") {
		t.Fatalf("script inesperado: %s", disp.Scripts()[0])
	}

	cancel()
	emitter.emit("win.network", winNetworkData{Online: true})
	if len(disp.Scripts()) != 1 {
		t.Fatalf("no debe despachar eventos tras cancelar ctx; scripts=%d", len(disp.Scripts()))
	}
}

func TestNativeEventEmitterConcurrentCancel(t *testing.T) {
	t.Parallel()

	ctx, cancel := context.WithCancel(context.Background())
	disp := &mockNativeDispatcher{}
	emitter := newNativeEventEmitter(ctx, disp)

	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for j := 0; j < 25; j++ {
				emitter.emit("win.volume", winVolumeData{Percent: (id + j) % 100, Muted: false})
			}
		}(i)
	}
	time.Sleep(2 * time.Millisecond)
	cancel()
	wg.Wait()
}

func TestWindowsNativeSensorsNoPanic(t *testing.T) {
	// Verifica que todas las llamadas Win32 y Core Audio COM operen de forma segura sin pánicos.
	_, _ = readSystemIdleSeconds()
	_, _ = readSystemPowerStatus()
	_, _, _ = readForegroundContext(uint32(os.Getpid()), 0)
	_, _ = readInternetConnectedState()
	_ = getWaveOutNumDevs()
	_ = hasClipboardImage()

	if _, ok := readSystemVolumeFromEnumerator(nil); ok {
		t.Fatal("readSystemVolumeFromEnumerator(nil) no debe reportar éxito")
	}

	enumPtr, cleanup, ok := initCoreAudioEnumerator()
	if ok {
		defer cleanup()
		if vol, readOK := readSystemVolumeFromEnumerator(enumPtr); readOK {
			if vol.Percent < 0 || vol.Percent > 100 {
				t.Fatalf("volumen fuera de rango [0,100]: %d", vol.Percent)
			}
		}
	}
}

func TestWindowsEventMonitorContextLifecycle(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	disp := &mockNativeDispatcher{}

	wg := runWindowsEventMonitors(ctx, disp, 0)
	time.Sleep(150 * time.Millisecond)
	cancel()

	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("timeout esperando cierre limpio de los monitores Win32 al cancelar context")
	}
}

func TestRepeatedVolumeCallsDoNotDoubleFree(t *testing.T) {
	// Regresión contra doble comRelease(enumerator) en readSystemVolumeOnce / toggleSystemMuteNative.
	for i := 0; i < 15; i++ {
		vol, ok := readSystemVolumeOnce()
		if ok && (vol.Percent < 0 || vol.Percent > 100) {
			t.Fatalf("porcentaje de volumen fuera de rango [0,100]: %d", vol.Percent)
		}
	}
	if sendMediaKeyNative("invalid") {
		t.Fatal("sendMediaKeyNative debe rechazar acciones desconocidas")
	}
}

func TestAdaptiveEventPollerIntervals(t *testing.T) {
	t.Parallel()

	if got := nextIdlePollInterval(false, "active"); got != idleHiddenPollInterval {
		t.Fatalf("idle hidden = %v, want %v", got, idleHiddenPollInterval)
	}
	if got := nextIdlePollInterval(true, "sleeping"); got != idleSleepingPollInterval {
		t.Fatalf("idle sleeping = %v, want %v", got, idleSleepingPollInterval)
	}
	if got := nextPowerPollInterval(false); got != powerHiddenPollInterval {
		t.Fatalf("power hidden = %v, want %v", got, powerHiddenPollInterval)
	}
	if got := nextContextPollInterval(false, false, 0); got != contextHiddenPollInterval {
		t.Fatalf("context hidden = %v, want %v", got, contextHiddenPollInterval)
	}
	if got := nextContextPollInterval(true, false, 4); got != contextSteadyPollInterval {
		t.Fatalf("context steady = %v, want %v", got, contextSteadyPollInterval)
	}
	if got := nextNetworkPollInterval(false); got != networkHiddenPollInterval {
		t.Fatalf("network hidden = %v, want %v", got, networkHiddenPollInterval)
	}
	if got := nextVolumePollInterval(false); got != volumeHiddenPollInterval {
		t.Fatalf("volume hidden = %v, want %v", got, volumeHiddenPollInterval)
	}
}

func TestIdlePollIntervalAndAwayTransitions(t *testing.T) {
	t.Parallel()

	if idleHiddenPollInterval != 10*time.Second {
		t.Fatalf("idleHiddenPollInterval = %v, want 10s", idleHiddenPollInterval)
	}
	if got := nextIdlePollInterval(false, "active"); got != 10*time.Second {
		t.Fatalf("nextIdlePollInterval(false, active) = %v, want 10s", got)
	}
	phase, evt := evalIdleTransition("active", idleYawnSeconds)
	if phase != "yawn" || evt == nil || evt.Phase != "yawn" {
		t.Fatalf("active->yawn inesperado: phase=%q evt=%+v", phase, evt)
	}
	phase, evt = evalIdleTransition(phase, idleSleepSeconds)
	if phase != "sleeping" || evt == nil || !evt.Idle || evt.Phase != "sleeping" {
		t.Fatalf("yawn->sleeping inesperado: phase=%q evt=%+v", phase, evt)
	}
	phase, evt = evalIdleTransition(phase, 0)
	if phase != "active" || evt == nil || evt.Idle || evt.Phase != "active" {
		t.Fatalf("sleeping->active inesperado: phase=%q evt=%+v", phase, evt)
	}
}
