//go:build windows

package main

import (
	"context"
	"math"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// --- 5. win.network ---

type networkDebounce struct {
	initialized   bool
	emittedOnline bool
	pendingOnline bool
	pendingCount  int
}

func (n *networkDebounce) update(online bool) (winNetworkData, bool) {
	if !n.initialized {
		n.initialized = true
		n.emittedOnline = online
		n.pendingOnline = online
		n.pendingCount = 0
		return winNetworkData{}, false
	}

	if online == n.emittedOnline {
		n.pendingOnline = online
		n.pendingCount = 0
		return winNetworkData{}, false
	}

	if online == n.pendingOnline {
		n.pendingCount++
	} else {
		n.pendingOnline = online
		n.pendingCount = 1
	}

	if n.pendingCount < 2 {
		return winNetworkData{}, false
	}

	n.emittedOnline = online
	n.pendingCount = 0
	return winNetworkData{Online: online}, true
}

func readInternetConnectedState() (bool, bool) {
	if !procAvailable(procInternetGetConnectedState) {
		return false, false
	}
	var flags uint32
	ret, _, _ := procInternetGetConnectedState.Call(uintptr(unsafe.Pointer(&flags)), 0)
	return ret != 0, true
}

func nextNetworkPollInterval(visible bool) time.Duration {
	if !visible {
		return networkHiddenPollInterval
	}
	return networkPollInterval
}

func runNetworkMonitor(ctx context.Context, emit func(string, any)) {
	var tracker networkDebounce
	if online, ok := readInternetConnectedState(); ok {
		tracker.update(online)
	}

	timer := time.NewTimer(nextNetworkPollInterval(islandVisible.Load()))
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			if islandVisible.Load() {
				if online, ok := readInternetConnectedState(); ok {
					if evt, emitNow := tracker.update(online); emitNow {
						emit("win.network", evt)
					}
				}
			}
			timer.Reset(nextNetworkPollInterval(islandVisible.Load()))
		}
	}
}

// --- 6. win.volume (Core Audio COM) ---

var (
	clsidMMDeviceEnumerator = guid{
		Data1: 0xBCDE0395,
		Data2: 0xE52F,
		Data3: 0x467C,
		Data4: [8]byte{0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E},
	}
	iidIMMDeviceEnumerator = guid{
		Data1: 0xA95664D2,
		Data2: 0x9614,
		Data3: 0x4F35,
		Data4: [8]byte{0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6},
	}
	iidIAudioEndpointVolume = guid{
		Data1: 0x5CDF2C82,
		Data2: 0x841E,
		Data3: 0x4546,
		Data4: [8]byte{0x97, 0x22, 0x0C, 0xF7, 0x40, 0x78, 0x22, 0x9A},
	}
)

func shouldEmitVolumeChange(prev, curr winVolumeData) bool {
	if prev.Muted != curr.Muted {
		return true
	}
	delta := curr.Percent - prev.Percent
	if delta < 0 {
		delta = -delta
	}
	return delta >= 2
}

func comVtblCall(obj unsafe.Pointer, slot int, args ...uintptr) uintptr {
	if obj == nil || slot < 0 || slot >= 32 {
		return 0x80004003 // E_POINTER / E_INVALIDARG
	}
	vtblPtr := *(*unsafe.Pointer)(obj)
	if vtblPtr == nil {
		return 0x80004003
	}
	vtbl := (*[32]uintptr)(vtblPtr)
	if vtbl[slot] == 0 {
		return 0x80004003
	}
	var stackArgs [8]uintptr
	var callArgs []uintptr
	if 1+len(args) <= len(stackArgs) {
		stackArgs[0] = uintptr(obj)
		copy(stackArgs[1:], args)
		callArgs = stackArgs[:1+len(args)]
	} else {
		callArgs = make([]uintptr, 0, 1+len(args))
		callArgs = append(callArgs, uintptr(obj))
		callArgs = append(callArgs, args...)
	}
	ret, _, _ := syscall.SyscallN(vtbl[slot], callArgs...)
	return ret
}

func comRelease(obj unsafe.Pointer) {
	if obj != nil {
		_ = comVtblCall(obj, 2) // IUnknown::Release
	}
}

func acquireEndpointVolume(enumerator unsafe.Pointer) unsafe.Pointer {
	if enumerator == nil {
		return nil
	}
	var device unsafe.Pointer
	hr := comVtblCall(enumerator, 4, eRender, eConsole, uintptr(unsafe.Pointer(&device)))
	if int32(hr) < 0 || device == nil {
		return nil
	}
	defer comRelease(device)
	var endpointVol unsafe.Pointer
	hr = comVtblCall(device, 3, uintptr(unsafe.Pointer(&iidIAudioEndpointVolume)), clsctxAll, 0, uintptr(unsafe.Pointer(&endpointVol)))
	if int32(hr) < 0 || endpointVol == nil {
		return nil
	}
	return endpointVol
}

func readSystemVolumeFromEndpoint(endpointVol unsafe.Pointer) (winVolumeData, bool) {
	if endpointVol == nil {
		return winVolumeData{}, false
	}
	var scalar float32
	hr := comVtblCall(endpointVol, 9, uintptr(unsafe.Pointer(&scalar)))
	if int32(hr) < 0 {
		return winVolumeData{}, false
	}
	var muteFlag int32
	hr = comVtblCall(endpointVol, 15, uintptr(unsafe.Pointer(&muteFlag)))
	if int32(hr) < 0 {
		return winVolumeData{}, false
	}
	pct := int(math.Round(float64(scalar) * 100.0))
	if pct < 0 {
		pct = 0
	} else if pct > 100 {
		pct = 100
	}
	return winVolumeData{Percent: pct, Muted: muteFlag != 0}, true
}

func readSystemVolumeFromEnumerator(enumerator unsafe.Pointer) (winVolumeData, bool) {
	endpointVol := acquireEndpointVolume(enumerator)
	if endpointVol == nil {
		return winVolumeData{}, false
	}
	defer comRelease(endpointVol)
	return readSystemVolumeFromEndpoint(endpointVol)
}

func initCoreAudioEnumerator() (enumerator unsafe.Pointer, uninit func(), ok bool) {
	if !procAvailable(procCoInitializeEx) || !procAvailable(procCoCreateInstance) {
		return nil, func() {}, false
	}
	hrInit, _, _ := procCoInitializeEx.Call(0, coinitMultithreaded)
	shouldUninit := int32(hrInit) >= 0 // S_OK o S_FALSE
	if int32(hrInit) < 0 && uint32(hrInit) != rpcEChangedMode {
		return nil, func() {}, false
	}

	var enumPtr unsafe.Pointer
	hr := func() uintptr {
		r, _, _ := procCoCreateInstance.Call(
			uintptr(unsafe.Pointer(&clsidMMDeviceEnumerator)),
			0,
			clsctxAll,
			uintptr(unsafe.Pointer(&iidIMMDeviceEnumerator)),
			uintptr(unsafe.Pointer(&enumPtr)),
		)
		return r
	}()
	if int32(hr) < 0 || enumPtr == nil {
		if shouldUninit && procAvailable(procCoUninitialize) {
			_, _, _ = procCoUninitialize.Call()
		}
		return nil, func() {}, false
	}

	cleanup := func() {
		comRelease(enumPtr)
		if shouldUninit && procAvailable(procCoUninitialize) {
			_, _, _ = procCoUninitialize.Call()
		}
	}
	return enumPtr, cleanup, true
}

func nextVolumePollInterval(visible bool) time.Duration {
	if !visible {
		return volumeHiddenPollInterval
	}
	return volumePollInterval
}

func runVolumeMonitor(ctx context.Context, emit func(string, any)) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	enumerator, cleanupCOM, ok := initCoreAudioEnumerator()
	if !ok {
		return
	}
	defer cleanupCOM()

	var initialized bool
	var prev winVolumeData
	cachedEndpoint := acquireEndpointVolume(enumerator)
	defer func() {
		if cachedEndpoint != nil {
			comRelease(cachedEndpoint)
		}
	}()

	check := func() {
		if cachedEndpoint == nil {
			cachedEndpoint = acquireEndpointVolume(enumerator)
		}
		curr, readOK := readSystemVolumeFromEndpoint(cachedEndpoint)
		if !readOK && cachedEndpoint != nil {
			comRelease(cachedEndpoint)
			cachedEndpoint = acquireEndpointVolume(enumerator)
			curr, readOK = readSystemVolumeFromEndpoint(cachedEndpoint)
		}
		if !readOK {
			return
		}
		if !initialized {
			prev = curr
			initialized = true
			return
		}
		if shouldEmitVolumeChange(prev, curr) {
			prev = curr
			emit("win.volume", curr)
		}
	}

	check()
	timer := time.NewTimer(nextVolumePollInterval(islandVisible.Load()))
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			if islandVisible.Load() {
				check()
			}
			timer.Reset(nextVolumePollInterval(islandVisible.Load()))
		}
	}
}

const (
	vkVolumeMute     = 0xAD
	vkVolumeDown     = 0xAE
	vkVolumeUp       = 0xAF
	vkMediaNextTrack = 0xB0
	vkMediaPrevTrack = 0xB1
	vkMediaPlayPause = 0xB3
	keyeventfKeyUp   = 0x0002
)

func readSystemVolumeOnce() (winVolumeData, bool) {
	enumerator, uninit, ok := initCoreAudioEnumerator()
	if !ok {
		return winVolumeData{}, false
	}
	defer uninit()
	return readSystemVolumeFromEnumerator(enumerator)
}

func toggleSystemMuteNative() (winVolumeData, bool) {
	enumerator, uninit, ok := initCoreAudioEnumerator()
	if ok {
		defer uninit()

		var device unsafe.Pointer
		hr := comVtblCall(enumerator, 4, eRender, eConsole, uintptr(unsafe.Pointer(&device)))
		if int32(hr) >= 0 && device != nil {
			defer comRelease(device)

			var endpointVol unsafe.Pointer
			hr = comVtblCall(
				device,
				3,
				uintptr(unsafe.Pointer(&iidIAudioEndpointVolume)),
				clsctxAll,
				0,
				uintptr(unsafe.Pointer(&endpointVol)),
			)
			if int32(hr) >= 0 && endpointVol != nil {
				defer comRelease(endpointVol)

				var curMute int32
				hr = comVtblCall(endpointVol, 15, uintptr(unsafe.Pointer(&curMute)))
				if int32(hr) >= 0 {
					var nextMute int32
					if curMute == 0 {
						nextMute = 1
					}
					hr = comVtblCall(endpointVol, 14, uintptr(nextMute), 0)
					if int32(hr) >= 0 {
						return readSystemVolumeFromEnumerator(enumerator)
					}
				}
			}
		}
	}

	if procAvailable(procKeybdEvent) {
		_, _, _ = procKeybdEvent.Call(uintptr(vkVolumeMute), 0, 0, 0)
		_, _, _ = procKeybdEvent.Call(uintptr(vkVolumeMute), 0, keyeventfKeyUp, 0)
		return readSystemVolumeOnce()
	}
	return winVolumeData{}, false
}

func sendMediaKeyNative(action string) bool {
	if !procAvailable(procKeybdEvent) {
		return false
	}
	var vk byte
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "play_pause":
		vk = vkMediaPlayPause
	case "next":
		vk = vkMediaNextTrack
	case "previous":
		vk = vkMediaPrevTrack
	default:
		return false
	}
	_, _, _ = procKeybdEvent.Call(uintptr(vk), 0, 0, 0)
	_, _, _ = procKeybdEvent.Call(uintptr(vk), 0, keyeventfKeyUp, 0)
	return true
}

func stepSystemVolumeNative(deltaPercent int) (winVolumeData, bool) {
	if !procAvailable(procKeybdEvent) {
		return readSystemVolumeOnce()
	}
	if deltaPercent == 0 {
		return readSystemVolumeOnce()
	}
	vk := byte(vkVolumeUp)
	absDelta := deltaPercent
	if absDelta < 0 {
		vk = byte(vkVolumeDown)
		absDelta = -absDelta
	}
	steps := absDelta / 2
	if steps < 1 {
		steps = 1
	} else if steps > 5 {
		steps = 5
	}
	for i := 0; i < steps; i++ {
		_, _, _ = procKeybdEvent.Call(uintptr(vk), 0, 0, 0)
		_, _, _ = procKeybdEvent.Call(uintptr(vk), 0, keyeventfKeyUp, 0)
	}
	return readSystemVolumeOnce()
}
