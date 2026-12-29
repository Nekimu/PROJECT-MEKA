/* MEKA · Native Windows Events Bridge */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  async function handleUserReturnFromAbsence(source = "win_session", absenceMs = 0) {
    if (S.core.connected && (Date.now() - S.lastSystemSnapshotAt > 15_000)) {
      await F.fetchSystemSnapshot(S.core.url, S.core.token, { silent: true });
    }
    const awayCount = S.awayNotifIds ? S.awayNotifIds.size : 0;
    const unseenCount = S.notificationInbox.filter((n) => !F.isRadarNotificationItem?.(n)).length;
    S.awaySinceAt = 0;
    S.awayNotifIds?.clear?.();
    F.syncCompactNotifOnResume?.();
    F.renderNotifBrief?.();
    F.renderNotifInbox?.();
    const proRes = F.triggerSituationalProactivity("session_return", {
      unseenCount,
      awayCount,
      absenceMs,
    });
    if (!proRes?.triggered) {
      F.evaluateHannaProactivePulse({ source: "session_return" });
      if (source === "win_session") {
        F.play("greet", "¡Hola de nuevo! ✨", {
          suppressAutoExpand: true,
          pulseState: "greet",
          pulseText: "¡Hola de nuevo! ✨",
          duration: 4200,
        });
      }
    } else if (source === "win_session") {
      F.play("greet", null, { suppressAutoExpand: true });
    }
  }

  C.NATIVE_WINDOWS_EVENTS = {
    "win.idle": (d = {}) => {
      S.lastNativeIdleAt = Date.now();
      clearTimeout(S.localYawnTimer);
      S.localYawnTimer = null;
      S.isLocalYawning = false;

      const phase = String(d.phase || "").toLowerCase();
      if (phase === "yawn") {
        if (!S.pet.sleeping && !S.agentWorking && !S.pendingConfirmId && !S.activeMedia?.playing) {
          clearTimeout(S.transientTimer);
          S.transientTimer = null;
          F.show("yawn");
          F.say(F.line("yawn"), {
            suppressAutoExpand: true,
            pulseState: "yawn",
            pulseText: "Bostezando… 🥱",
          });
        }
        return;
      }

      if (phase === "sleeping" || (d.idle === true && phase !== "active")) {
        if (!S.awaySinceAt) S.awaySinceAt = Date.now();
        if (!S.hostVisible && S.compactNotifActive) {
          F.dismissCompactNotifPopup?.({ fromAutoHide: true, immediate: true });
        }
        if (!S.agentWorking && !S.pendingConfirmId && !S.activeMedia?.playing) {
          F.enterAutoSleep();
        }
        return;
      }

      if (phase === "active" || d.idle === false) {
        const absenceMs = S.awaySinceAt > 0 ? Math.max(0, Date.now() - S.awaySinceAt) : 0;
        F.scheduleInactivityTimer();
        if (S.isAutoSleeping || S.current === "yawn") {
          if (S.pet.sleeping) {
            F.wake();
          } else {
            const restoredBase = typeof F.computeEffectiveBase === "function"
              ? F.computeEffectiveBase()
              : (S.agentWorking ? "working" : "idle");
            F.setBase(restoredBase, { interrupt: true });
            F.show(S.base);
          }
        }
        if (absenceMs >= (C.AWAY_RETURN_MIN_MS || 300_000)) {
          void handleUserReturnFromAbsence("win_idle", absenceMs);
        } else {
          S.awaySinceAt = 0;
          S.awayNotifIds?.clear?.();
        }
      }
    },

    "win.power": (d = {}) => {
      const hasPlugged = typeof d.plugged === "boolean" || typeof d.charging === "boolean";
      const plugged = hasPlugged ? Boolean(d.plugged ?? d.charging) : S.lastPowerPlugged;
      // Si lastPowerPlugged === null (primer estado recibido), guardar sin disparar animación engañosa
      const becamePlugged = hasPlugged && S.lastPowerPlugged === false && plugged === true;
      const hasPercent = typeof d.percent === "number" && Number.isFinite(d.percent);
      const isLow20 = !plugged && hasPercent && d.percent <= 20;
      const isLowOrSaver = Boolean(d.low || d.saver);
      const becameLowOrSaver = S.lastPowerPlugged !== null && !plugged && isLowOrSaver && !S.lastPowerLowOrSaver;
      const becameLow20 = S.lastPowerPlugged !== null && isLow20 && !S.lastPowerLow20;

      if (hasPercent) {
        F.updateBattery({ percent: d.percent, charging: Boolean(plugged) });
      }

      S.lastPowerPlugged = plugged;
      S.lastPowerLowOrSaver = isLowOrSaver;
      S.lastPowerLow20 = isLow20;

      if (becamePlugged) {
        F.spawnParticles("battery", 5);
        F.spawnMiniParticles("battery", 2);
        F.play("charging", "Cargador conectado", {
          suppressAutoExpand: true,
          pulseState: "charging",
          pulseText: "Cargador conectado",
          duration: 4200,
        });
        F.triggerSituationalProactivity("power_care", {
          event: "plugged",
          percent: hasPercent ? d.percent : null,
          plugged: true,
        });
        return;
      }

      if (becameLowOrSaver || becameLow20) {
        const msg = d.saver ? "Ahorro de batería activo" : "Batería baja";
        F.spawnParticles("batteryLow", 4);
        F.spawnMiniParticles("batteryLow", 2);
        if (!S.pet.sleeping) {
          F.play("dizzy", msg, {
            suppressAutoExpand: true,
            pulseState: "dizzy",
            pulseText: msg,
            brandColor: "#f59e0b",
            brandColor2: "#fbbf24",
            duration: 4200,
          });
        } else {
          F.triggerIslandSubtlePulse("dizzy", msg, {
            brandColor: "#f59e0b",
            brandColor2: "#fbbf24",
          });
        }
        if (becameLow20 || (becameLowOrSaver && (!hasPercent || d.percent <= 20))) {
          F.triggerSituationalProactivity("power_care", {
            event: "low",
            percent: hasPercent ? d.percent : null,
            saver: Boolean(d.saver),
            plugged: false,
          });
        }
      }
    },

    "win.session": (d = {}) => {
      const st = String(d.state || d.action || "").toLowerCase();
      if (st === "locked" || st === "suspend") {
        S.desktopSessionLocked = true;
        F.syncClientContextToCore?.();
        S.lastNativeIdleAt = Date.now();
        if (!S.awaySinceAt) S.awaySinceAt = S.lastNativeIdleAt;
        if (S.compactNotifActive) {
          F.dismissCompactNotifPopup?.({ fromAutoHide: true, immediate: true });
        }
        F.enterAutoSleep();
        return;
      }
      if (st === "unlocked" || st === "resume") {
        S.desktopSessionLocked = false;
        F.syncClientContextToCore?.();
        S.lastNativeIdleAt = Date.now();
        const absenceMs = S.awaySinceAt > 0 ? Math.max(0, S.lastNativeIdleAt - S.awaySinceAt) : 0;
        F.scheduleInactivityTimer();
        // Respetar el reposo manual si el usuario lo activó explícitamente antes del bloqueo
        if (S.pet.sleeping && !S.isAutoSleeping) {
          return;
        }
        S.isAutoSleeping = false;
        S.pet.sleeping = false;
        const nextBase = typeof F.computeEffectiveBase === "function"
          ? F.computeEffectiveBase()
          : (S.agentWorking ? "working" : "idle");
        F.setBase(nextBase, { interrupt: true });
        F.triggerTempBodyMotion("peek", 1800);
        F.save();
        void handleUserReturnFromAbsence("win_session", absenceMs);
      }
    },

    "win.context": (d = {}) => {
      const prevMode = S.activeWindowsContext;
      const mode = String(d.mode || "normal").toLowerCase();
      S.activeWindowsContext = mode;
      S.activeWindowsApp = String(d.app || "").trim();
      S.activeWindowsContextSpec =
        window.MEKA_ICONS?.resolveContextAppIcon?.(mode, S.activeWindowsApp, d.title || "") || null;
      F.syncClientContextToCore?.();
      if (els.stage) {
        if (S.focusActive) els.stage.dataset.quietMode = "focus";
        else if (mode === "gaming" || mode === "media_fullscreen") els.stage.dataset.quietMode = mode;
        else delete els.stage.dataset.quietMode;
      }
      if (mode === "media_fullscreen") {
        S.contextFocusStartedAt = 0;
        return;
      }

      if (mode === "coding" || mode === "gaming") {
        if (prevMode !== mode || !S.contextFocusStartedAt) {
          S.contextFocusStartedAt = Date.now();
        }
      } else {
        S.contextFocusStartedAt = 0;
      }

      if (S.pet.sleeping || S.isAutoSleeping || S.agentWorking || S.pendingConfirmId) {
        return;
      }

      if (mode === "gaming") {
        clearTimeout(S.transientTimer);
        S.transientTimer = null;
        F.setBase("gaming", { interrupt: true });
        F.show("gaming");
        if (!S.notchExpanded) {
          F.triggerIslandSubtlePulse("gaming", S.activeWindowsContextSpec?.label || S.activeWindowsApp || "Modo Gaming", {
            brandColor: S.activeWindowsContextSpec?.color,
            brandColor2: S.activeWindowsContextSpec?.secondary,
            iconSvg: S.activeWindowsContextSpec?.svg || "",
            particleKind: S.activeWindowsContextSpec?.particle || "gamepad",
          });
        }
        F.triggerSituationalProactivity("context_focus", {
          mode,
          prevMode,
          app: S.activeWindowsContextSpec?.label || S.activeWindowsApp || "",
          durationMs: S.contextFocusStartedAt ? Math.max(0, Date.now() - S.contextFocusStartedAt) : 0,
        });
        return;
      }

      if (mode === "coding") {
        clearTimeout(S.transientTimer);
        S.transientTimer = null;
        F.setBase("focus", { interrupt: true });
        F.show("focus");
        if (!S.notchExpanded) {
          F.triggerIslandSubtlePulse("focus", S.activeWindowsContextSpec?.label || S.activeWindowsApp || "Enfoque activo", {
            brandColor: S.activeWindowsContextSpec?.color,
            brandColor2: S.activeWindowsContextSpec?.secondary,
            iconSvg: S.activeWindowsContextSpec?.svg || "",
            particleKind: S.activeWindowsContextSpec?.particle || "focus",
          });
        }
        F.triggerSituationalProactivity("context_focus", {
          mode,
          prevMode,
          app: S.activeWindowsContextSpec?.label || S.activeWindowsApp || "",
          durationMs: S.contextFocusStartedAt ? Math.max(0, Date.now() - S.contextFocusStartedAt) : 0,
        });
        return;
      }

      if (mode === "meeting") {
        clearTimeout(S.transientTimer);
        S.transientTimer = null;
        F.setBase("focus", { interrupt: true });
        F.show("focus");
        F.triggerTempBodyMotion("shush", 2400);
        if (!S.notchExpanded) {
          F.triggerIslandSubtlePulse("focus", S.activeWindowsContextSpec?.label || S.activeWindowsApp || "En reunión", {
            brandColor: S.activeWindowsContextSpec?.color,
            brandColor2: S.activeWindowsContextSpec?.secondary,
            iconSvg: S.activeWindowsContextSpec?.svg || "",
            particleKind: S.activeWindowsContextSpec?.particle || "meeting",
          });
        }
        return;
      }

      S.activeWindowsApp = "";
      S.activeWindowsContextSpec = null;
      if (S.base === "gaming" || S.base === "focus" || S.current === "gaming" || S.current === "focus") {
        const nextBase = typeof F.computeEffectiveBase === "function"
          ? F.computeEffectiveBase()
          : (S.agentWorking ? "working" : "idle");
        F.setBase(nextBase, { interrupt: true });
        F.show(S.base);
      }
    },

    "win.device": (d = {}) => {
      const st = String(d.state || d.action || "").toLowerCase();
      const kind = String(d.kind || d.type || "usb").toLowerCase();
      const devBrand = kind === "audio"
        ? window.MEKA_ICONS?.BRAND_ICONS?.audio_device
        : window.MEKA_ICONS?.BRAND_ICONS?.usb_device;
      if (st === "connected") {
        const label = kind === "audio" ? "Dispositivo de audio conectado" : "USB conectado";
        F.play("curious", label, {
          suppressAutoExpand: true,
          pulseState: "curious",
          pulseText: label,
          pulseIconSvg: devBrand?.svg || "",
          brandColor: devBrand?.color || "#38bdf8",
          dockBrandKey: devBrand?.brand || "",
          dockBadgeSvg: devBrand?.svg || "",
          dockBadgeColor: devBrand?.color || "",
          particle: devBrand ? { key: devBrand.brand, svg: devBrand.svg, color: devBrand.color } : undefined,
          duration: 4200,
        });
        return;
      }
      if (st === "disconnected") {
        const label = kind === "audio" ? "Dispositivo de audio desconectado" : "USB desconectado";
        F.play("sigh", label, {
          suppressAutoExpand: true,
          pulseState: "sigh",
          pulseText: label,
          pulseIconSvg: devBrand?.svg || "",
          brandColor: devBrand?.color || "#94a3b8",
          dockBrandKey: devBrand?.brand || "",
          dockBadgeSvg: devBrand?.svg || "",
          dockBadgeColor: devBrand?.color || "",
          particle: devBrand ? { key: devBrand.brand, svg: devBrand.svg, color: devBrand.color } : undefined,
          duration: 3600,
        });
      }
    },

    "win.screenshot": () => {
      F.triggerTempBodyMotion("camera", 1800);
      const snipBrand = window.MEKA_ICONS?.BRAND_ICONS?.snipping;
      F.spawnParticles("camera", 3);
      F.spawnMiniParticles("camera", 2);
      try {
        els.stage?.animate(
          [{ filter: "brightness(1)" }, { filter: "brightness(1.25)" }, { filter: "brightness(1)" }],
          { duration: 460, easing: "ease-out" }
        );
      } catch (_) {}
      F.say("Captura detectada", {
        suppressAutoExpand: true,
        pulseState: "surprise",
        pulseText: "Captura detectada",
        pulseIconSvg: snipBrand?.svg || "",
        brandColor: snipBrand?.color || "#e879f9",
        dockBrandKey: snipBrand?.brand || "snipping",
        dockBadgeSvg: snipBrand?.svg || "",
        dockBadgeColor: snipBrand?.color || "#e879f9",
      });
    },

    "win.network": (d = {}) => {
      if (typeof d.online !== "boolean") return;
      const isOnline = d.online;
      const prevOnline = S.lastNetworkOnline;
      S.lastNetworkOnline = isOnline;

      if (!isOnline) {
        const netOffBrand = window.MEKA_ICONS?.BRAND_ICONS?.network_off;
        F.play("dizzy", "Sin conexión", {
          suppressAutoExpand: true,
          pulseState: "dizzy",
          pulseText: "Sin conexión",
          pulseIconSvg: netOffBrand?.svg || "",
          brandColor: "#f59e0b",
          dockBrandKey: netOffBrand?.brand || "network_off",
          dockBadgeSvg: netOffBrand?.svg || "",
          dockBadgeColor: "#f59e0b",
          duration: 4500,
        });
        return;
      }

      if (prevOnline !== true) {
        const netOnBrand = window.MEKA_ICONS?.BRAND_ICONS?.network;
        F.play("happy", "Conexión restaurada", {
          suppressAutoExpand: true,
          pulseState: "happy",
          pulseText: "Conexión restaurada",
          pulseIconSvg: netOnBrand?.svg || "",
          brandColor: "#30d158",
          brandColor2: "#4ade80",
          dockBrandKey: netOnBrand?.brand || "network",
          dockBadgeSvg: netOnBrand?.svg || "",
          dockBadgeColor: "#30d158",
          duration: 4200,
        });
      }
    },

    "win.volume": (d = {}) => {
      const hasPercent = typeof d.percent === "number" && Number.isFinite(d.percent);
      const pct = hasPercent ? Math.max(0, Math.min(100, Math.round(d.percent))) : S.lastVolumePercent;
      const hasMuted = typeof d.muted === "boolean";
      const muted = hasMuted ? d.muted : Boolean(S.lastVolumeMuted);

      const prevPercent = S.lastVolumePercent;
      const prevMuted = S.lastVolumeMuted;
      S.lastVolumePercent = pct;
      S.lastVolumeMuted = muted;
      F.syncMediaMuteIcon(muted);

      if (muted === true) {
        F.triggerTempBodyMotion("shush", 1800);
        if (!S.notchExpanded) {
          F.triggerIslandSubtlePulse(S.current || "idle", "Audio silenciado", {
            brandColor: "#94a3b8",
            brandColor2: "#64748b",
          });
        } else if (!S.activeMedia?.playing && !S.agentWorking && !S.pendingConfirmId) {
          F.updateAgentDock("Audio silenciado", {
            tone: "idle",
            badge: "Audio",
            animate: "update",
          });
        }
        return;
      }

      if (hasPercent && (pct !== prevPercent || prevMuted === true)) {
        const volText = `Volumen ${pct}%`;
        F.triggerTransientHeadExpression?.("nod", 900);
        if (!S.notchExpanded) {
          F.triggerIslandSubtlePulse(S.current || "idle", volText);
        } else if (!S.activeMedia?.playing && !S.agentWorking && !S.pendingConfirmId) {
          F.updateAgentDock(volText, {
            tone: "idle",
            badge: "Audio",
            animate: "update",
          });
        }
      }
    },

    "radar.alert": (d = {}) => F.showRadarAlert(d),
  };

  function emitNativeEvent(event) {
    if (!event || typeof event !== "object") return false;
    if (!S.pet.winEventsEnabled) return false;
    const type = String(event.type || "").trim();
    const handler = type && Object.hasOwn(C.NATIVE_WINDOWS_EVENTS, type)
      ? C.NATIVE_WINDOWS_EVENTS[type]
      : null;
    if (!handler) {
      console.warn("[MEKA] Evento nativo de Windows desconocido:", event);
      return false;
    }
    const data = event.data && typeof event.data === "object" ? event.data : event;
    const detail = type === "win.context"
      ? String(data.mode || "normal")
      : (
        data.phase ||
        data.mode ||
        data.state ||
        data.source ||
        data.title ||
        (typeof data.online === "boolean" ? (data.online ? "online" : "offline") : "") ||
        (typeof data.percent === "number" ? `${Math.round(data.percent)}%` : "")
      );
    F.logActivity(type, String(detail || ""));
    handler(data);
    return true;
  }

  Object.assign(F, { emitNativeEvent, handleUserReturnFromAbsence });
})(typeof window !== "undefined" ? window : globalThis);
