//go:build windows

package main

import (
	"fmt"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

const (
	jobObjectExtendedLimitInfo   = 9
	jobObjectLimitKillOnJobClose = 0x00002000
	processTerminateAndSetQuota  = 0x0101 // PROCESS_TERMINATE | PROCESS_SET_QUOTA
	th32csSnapProcess            = 0x00000002
	processSynchronize           = 0x00100000
	waitObject0                  = 0x00000000
	waitTimeout                  = 0x00000102
)

var (
	procCreateJobObjectW         = kernel32.NewProc("CreateJobObjectW")
	procSetInformationJobObject  = kernel32.NewProc("SetInformationJobObject")
	procAssignProcessToJobObject = kernel32.NewProc("AssignProcessToJobObject")
	procCreateToolhelp32Snapshot = kernel32.NewProc("CreateToolhelp32Snapshot")
	procProcess32FirstW          = kernel32.NewProc("Process32FirstW")
	procProcess32NextW           = kernel32.NewProc("Process32NextW")
	procWaitForSingleObject      = kernel32.NewProc("WaitForSingleObject")
)

type processEntry32W struct {
	dwSize              uint32
	cntUsage            uint32
	th32ProcessID       uint32
	th32DefaultHeapID   uintptr
	th32ModuleID        uint32
	cntThreads          uint32
	th32ParentProcessID uint32
	pcPriClassBase      int32
	dwFlags             uint32
	szExeFile           [260]uint16
}

type jobObjectBasicLimitInformation struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type ioCounters struct {
	ReadOperationCount  uint64
	WriteOperationCount uint64
	OtherOperationCount uint64
	ReadTransferCount   uint64
	WriteTransferCount  uint64
	OtherTransferCount  uint64
}

type jobObjectExtendedLimitInformation struct {
	BasicLimitInformation jobObjectBasicLimitInformation
	IoInfo                ioCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

type processJob struct {
	mu     sync.Mutex
	handle uintptr
}

func createKillOnCloseJob() (*processJob, error) {
	if !procAvailable(procCreateJobObjectW) || !procAvailable(procSetInformationJobObject) {
		return nil, fmt.Errorf("Job Objects de Win32 no disponibles")
	}

	hJob, _, lastErr := procCreateJobObjectW.Call(0, 0)
	if hJob == 0 {
		return nil, fmt.Errorf("CreateJobObjectW falló: %w", lastErr)
	}

	var info jobObjectExtendedLimitInformation
	info.BasicLimitInformation.LimitFlags = jobObjectLimitKillOnJobClose

	ret, _, setErr := procSetInformationJobObject.Call(
		hJob,
		jobObjectExtendedLimitInfo,
		uintptr(unsafe.Pointer(&info)),
		unsafe.Sizeof(info),
	)
	if ret == 0 {
		_, _, _ = procCloseHandle.Call(hJob)
		return nil, fmt.Errorf("SetInformationJobObject falló: %w", setErr)
	}

	return &processJob{handle: hJob}, nil
}

func (j *processJob) assignPID(pid int) error {
	if j == nil || pid <= 0 {
		return nil
	}
	j.mu.Lock()
	hJob := j.handle
	j.mu.Unlock()
	if hJob == 0 {
		return nil
	}
	if !procAvailable(procOpenProcess) || !procAvailable(procAssignProcessToJobObject) {
		return fmt.Errorf("AssignProcessToJobObject no disponible")
	}

	hProc, _, openErr := procOpenProcess.Call(processTerminateAndSetQuota, 0, uintptr(pid))
	if hProc == 0 {
		return fmt.Errorf("OpenProcess(%d) falló: %w", pid, openErr)
	}
	defer procCloseHandle.Call(hProc)

	ret, _, assignErr := procAssignProcessToJobObject.Call(hJob, hProc)
	if ret == 0 {
		return fmt.Errorf("AssignProcessToJobObject(%d) falló: %w", pid, assignErr)
	}
	return nil
}

func (j *processJob) close() {
	if j == nil {
		return
	}
	j.mu.Lock()
	h := j.handle
	j.handle = 0
	j.mu.Unlock()
	if h != 0 && procAvailable(procCloseHandle) {
		_, _, _ = procCloseHandle.Call(h)
	}
}

func killProcessTreeByPID(pid int) {
	if pid <= 0 {
		return
	}
	cmd := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(pid))
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	_ = cmd.Run()
}

func snapshotProcesses() []processEntry32W {
	if !procAvailable(procCreateToolhelp32Snapshot) || !procAvailable(procProcess32FirstW) || !procAvailable(procProcess32NextW) {
		return nil
	}
	snap, _, _ := procCreateToolhelp32Snapshot.Call(th32csSnapProcess, 0)
	if snap == 0 || snap == ^uintptr(0) {
		return nil
	}
	defer func() {
		if procAvailable(procCloseHandle) {
			_, _, _ = procCloseHandle.Call(snap)
		}
	}()

	var out []processEntry32W
	var entry processEntry32W
	entry.dwSize = uint32(unsafe.Sizeof(entry))
	ok, _, _ := procProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&entry)))
	for ok != 0 {
		out = append(out, entry)
		entry = processEntry32W{dwSize: uint32(unsafe.Sizeof(entry))}
		ok, _, _ = procProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&entry)))
	}
	return out
}

func assignChildProcessesToJob(job *processJob, parentPID uint32) int {
	if job == nil || parentPID == 0 {
		return 0
	}
	entries := snapshotProcesses()
	assigned := 0
	for _, entry := range entries {
		if entry.th32ParentProcessID == parentPID && entry.th32ProcessID != parentPID {
			if err := job.assignPID(int(entry.th32ProcessID)); err == nil {
				assigned++
			}
		}
	}
	return assigned
}

func isLiveProcessPID(pid uint32) bool {
	if pid == 0 || !procAvailable(procOpenProcess) || !procAvailable(procWaitForSingleObject) {
		return false
	}
	hProc, _, _ := procOpenProcess.Call(processSynchronize, 0, uintptr(pid))
	if hProc == 0 {
		return false
	}
	defer func() {
		if procAvailable(procCloseHandle) {
			_, _, _ = procCloseHandle.Call(hProc)
		}
	}()
	res, _, _ := procWaitForSingleObject.Call(hProc, 0)
	return res == waitTimeout
}

func cleanupStaleMekaProcesses(selfPID uint32) int {
	entries := snapshotProcesses()
	if len(entries) == 0 {
		return 0
	}
	staleMekaPIDs := make(map[uint32]bool)
	for _, entry := range entries {
		if entry.th32ProcessID == 0 || entry.th32ProcessID == selfPID {
			continue
		}
		exeName := strings.ToLower(syscall.UTF16ToString(entry.szExeFile[:]))
		if exeName == "meka.exe" || exeName == "meka-desktop.exe" {
			staleMekaPIDs[entry.th32ProcessID] = true
		}
	}
	if len(staleMekaPIDs) == 0 {
		return 0
	}
	killed := 0
	// Matar primero los hijos (msedgewebview2.exe / python.exe) para liberar mutex/pipes heredados aunque el padre esté zombi
	for _, entry := range entries {
		if entry.th32ProcessID == 0 || entry.th32ProcessID == selfPID {
			continue
		}
		if staleMekaPIDs[entry.th32ParentProcessID] {
			killProcessTreeByPID(int(entry.th32ProcessID))
			killed++
		}
	}
	for pid := range staleMekaPIDs {
		killProcessTreeByPID(int(pid))
		killed++
	}
	return killed
}
