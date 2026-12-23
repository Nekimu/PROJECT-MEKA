//go:build windows

package main

import (
	"context"
	"fmt"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

func isLocalCoreURL(coreWSURL string) (string, bool) {
	raw := strings.TrimSpace(coreWSURL)
	if raw == "" {
		return "127.0.0.1:8765", true
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return "", false
	}
	hostname := strings.ToLower(u.Hostname())
	if hostname != "127.0.0.1" && hostname != "localhost" {
		return "", false
	}
	if u.Port() == "" {
		return net.JoinHostPort(hostname, "8765"), true
	}
	return u.Host, true
}

func isCoreListening(hostPort string) bool {
	if hostPort == "" {
		return false
	}
	conn, err := net.DialTimeout("tcp", hostPort, 350*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

// ensureCoreBackendRunning inicia MEKA Core (`venv\Scripts\python.exe run.py core` o `all`)
// unificado en segundo plano bajo un Job Object (KILL_ON_JOB_CLOSE), con verificador /v1/health
// y circuit breaker anti-bucle para evitar procesos huérfanos o cuelgues en reinicios.
func ensureCoreBackendRunning(ctx context.Context, projectRoot string, coreWSURL string, coreMode string) (stopFn func(), restartFn func(), closeJobFn func()) {
	noop := func() {}
	hostPort, isLocal := isLocalCoreURL(coreWSURL)
	if !isLocal || projectRoot == "" {
		return noop, noop, noop
	}

	pythonExe := filepath.Join(projectRoot, "venv", "Scripts", "python.exe")
	runPy := filepath.Join(projectRoot, "run.py")
	if !fileExists(runPy) {
		return noop, noop, noop
	}
	if !fileExists(pythonExe) {
		var err error
		pythonExe, err = exec.LookPath("python")
		if err != nil {
			return noop, noop, noop
		}
	}

	coreArgs := []string{"run.py", "core"}
	if strings.EqualFold(strings.TrimSpace(coreMode), "all") {
		coreArgs = []string{"run.py"}
	}

	job, jobErr := createKillOnCloseJob()
	if jobErr != nil {
		logDesktopEvent("WARN", "core-job", fmt.Sprintf("No se pudo crear Job Object: %v", jobErr))
	}

	var mu sync.Mutex
	var childCmd *exec.Cmd
	var lastSpawnAt time.Time
	var nextAllowedAt time.Time
	var stopWatchdog atomic.Bool
	tracker := &coreRestartTracker{}
	restartCh := make(chan struct{}, 1)

	localApp := os.Getenv("LOCALAPPDATA")
	if localApp == "" {
		localApp = os.TempDir()
	}
	logDir := filepath.Join(localApp, "MEKA")
	_ = os.MkdirAll(logDir, 0755)
	logPath := filepath.Join(logDir, "core-desktop.log")

	spawnIfNeeded := func(forceRespawn bool) bool {
		mu.Lock()
		defer mu.Unlock()
		if stopWatchdog.Load() || ctx.Err() != nil {
			return false
		}
		if !forceRespawn && (childCmd != nil || isCoreHealthy(hostPort) || isCoreListening(hostPort)) {
			return false
		}
		if !forceRespawn && !nextAllowedAt.IsZero() && time.Now().Before(nextAllowedAt) {
			return false
		}

		delay, tripped := tracker.recordAttempt(time.Now())
		if tripped {
			nextAllowedAt = time.Now().Add(delay)
			logDesktopEvent("WARN", "core-watchdog", fmt.Sprintf("Circuit breaker activo para MEKA Core; esperando %s antes del siguiente reintento", delay))
			showTrayBalloon("MEKA Core · Recuperación", fmt.Sprintf("Varios reinicios recientes detectados; reintento automático en %s.", delay))
			return false
		}

		rotateLogIfNeeded(logPath, 2*maxDesktopLogBytes)
		cmd := exec.Command(pythonExe, coreArgs...)
		cmd.Dir = projectRoot
		cmd.Env = append(os.Environ(), "PYTHONIOENCODING=utf-8")
		cmd.SysProcAttr = &syscall.SysProcAttr{
			HideWindow:    true,
			CreationFlags: 0x08000000, // CREATE_NO_WINDOW
		}
		var logFile *os.File
		if f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644); err == nil {
			logFile = f
			cmd.Stdout = f
			cmd.Stderr = f
		}
		if err := cmd.Start(); err != nil {
			if logFile != nil {
				_ = logFile.Close()
			}
			logDesktopEvent("ERROR", "core", fmt.Sprintf("Error iniciando Python Core: %s", sanitizeTextPaths(err.Error())))
			return false
		}
		if job != nil && cmd.Process != nil {
			if err := job.assignPID(cmd.Process.Pid); err != nil {
				logDesktopEvent("WARN", "core-job", fmt.Sprintf("No se pudo asignar PID %d al Job Object: %v", cmd.Process.Pid, err))
			}
		}

		childCmd = cmd
		lastSpawnAt = time.Now()
		logDesktopEvent("INFO", "core", fmt.Sprintf("MEKA Core iniciado (pid=%d, args=%v)", cmd.Process.Pid, coreArgs))

		go func(c *exec.Cmd, f *os.File) {
			defer recoverAndLog("core-wait")
			_ = c.Wait()
			if f != nil {
				_ = f.Close()
			}
			mu.Lock()
			if childCmd == c {
				childCmd = nil
			}
			mu.Unlock()
		}(cmd, logFile)
		return true
	}

	if spawnIfNeeded(false) {
		deadline := time.Now().Add(2500 * time.Millisecond)
		for time.Now().Before(deadline) && ctx.Err() == nil {
			if isCoreHealthy(hostPort) {
				break
			}
			time.Sleep(120 * time.Millisecond)
		}
	}

	go func() {
		defer recoverAndLog("core-watchdog")
		ticker := time.NewTicker(20 * time.Second)
		defer ticker.Stop()

		unhealthyStreak := 0
		for {
			select {
			case <-ctx.Done():
				return
			case <-restartCh:
				unhealthyStreak = 0
				mu.Lock()
				cmd := childCmd
				childCmd = nil
				tracker.reset()
				nextAllowedAt = time.Time{}
				mu.Unlock()
				if cmd != nil && cmd.Process != nil {
					logDesktopEvent("INFO", "core-watchdog", fmt.Sprintf("Reinicio manual de MEKA Core solicitado (pid=%d)", cmd.Process.Pid))
					killProcessTreeByPID(cmd.Process.Pid)
					_ = cmd.Process.Kill()
				}
				time.Sleep(350 * time.Millisecond)
				_ = spawnIfNeeded(true)
			case <-ticker.C:
				if stopWatchdog.Load() {
					return
				}
				mu.Lock()
				cmd := childCmd
				spawnAge := time.Since(lastSpawnAt)
				mu.Unlock()

				if cmd == nil {
					unhealthyStreak = 0
					spawnIfNeeded(false)
					continue
				}

				// Dar margen de arranque inicial de 22s antes de exigir /v1/health
				if spawnAge > 22*time.Second {
					if isCoreHealthy(hostPort) {
						unhealthyStreak = 0
						if spawnAge > 65*time.Second {
							tracker.reset()
						}
					} else {
						unhealthyStreak++
						if unhealthyStreak >= 3 {
							pid := 0
							if cmd.Process != nil {
								pid = cmd.Process.Pid
							}
							logDesktopEvent("WARN", "core-watchdog", fmt.Sprintf("MEKA Core pid=%d no responde /v1/health tras %d chequeos; reiniciando", pid, unhealthyStreak))
							unhealthyStreak = 0
							mu.Lock()
							if childCmd == cmd {
								childCmd = nil
							}
							mu.Unlock()
							if pid > 0 {
								killProcessTreeByPID(pid)
								_ = cmd.Process.Kill()
							}
							_ = spawnIfNeeded(false)
						}
					}
				}
			}
		}
	}()

	stopFn = func() {
		stopWatchdog.Store(true)
		mu.Lock()
		cmd := childCmd
		childCmd = nil
		mu.Unlock()
		if cmd != nil && cmd.Process != nil {
			logDesktopEvent("INFO", "core", fmt.Sprintf("Deteniendo MEKA Core (pid=%d)", cmd.Process.Pid))
			killProcessTreeByPID(cmd.Process.Pid)
			_ = cmd.Process.Kill()
		}
		if job != nil {
			job.close()
		}
	}

	restartFn = func() {
		select {
		case restartCh <- struct{}{}:
		default:
		}
	}

	closeJobFn = func() {
		if job != nil {
			job.close()
		}
	}

	return stopFn, restartFn, closeJobFn
}
