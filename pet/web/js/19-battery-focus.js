/* MEKA · Battery, Friendly Errors, Media Actions & Focus Mode */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function updateBattery(d) {
    if (!d || typeof d.percent !== "number") return;
    const isCharging = Boolean(d.charging);
    const pct = Math.round(d.percent);

    // ITEM 4: Discreet battery update: never render bulky center chips
    if (els.hudBatteryChip) {
      els.hudBatteryChip.hidden = true;
    }

    // Update #headerBattery in top header (minimalist custom SVG battery)
    const batterySvg = window.MEKA_ICONS?.getBatteryIcon?.(pct, isCharging);
    if (els.hudBatteryIcon && batterySvg) {
      F.setSvgIcon(els.hudBatteryIcon, batterySvg);
    }
    const headerBat = F.$("headerBattery") || els.headerBattery;
    const headerBatIcon = F.$("headerBatteryIcon");
    const headerBatText = F.$("headerBatteryText");
    if (headerBat) {
      headerBat.hidden = false;
      const fallbackTxt = isCharging ? "[+]" : "";
      if (headerBatIcon && headerBatText) {
        if (batterySvg) {
          F.setSvgIcon(headerBatIcon, batterySvg);
        } else {
          headerBatIcon.textContent = fallbackTxt;
        }
        headerBatText.textContent = `${pct}%`;
      } else {
        headerBat.textContent = `${pct}%`;
      }
      headerBat.title = `Batería: ${pct}%${isCharging ? " (Cargando)" : ""}`;
      if (isCharging) {
        headerBat.style.color = "#30d158";
      } else if (pct <= 20) {
        headerBat.style.color = "#ff453a";
      } else {
        headerBat.style.removeProperty("color");
      }
    }
  }

  function sanitizeFriendlyUserMessage(rawMsg) {
    const clean = String(rawMsg || "").replace(/\s+/g, " ").trim();
    if (!clean) return "Algo no salió como esperábamos. Intenta de nuevo en unos segundos.";
    if (/(?:TypeError|ReferenceError|SyntaxError|0x[0-9a-f]+|traceback|exception|ECONNREFUSED|stack)/i.test(clean)) {
      return "No pudimos completar esta acción ahora mismo. Inténtalo de nuevo en un momento.";
    }
    return clean;
  }

  function notifyFriendlyError(userMessage, { kicker = "Aviso", autoHideMs = 4200 } = {}) {
    const cleanMsg = F.sanitizeFriendlyUserMessage(userMessage);
    const now = Date.now();
    if (cleanMsg === S.lastFriendlyErrorMsg && now - S.lastFriendlyErrorAt < 2500) {
      return cleanMsg;
    }
    S.lastFriendlyErrorMsg = cleanMsg;
    S.lastFriendlyErrorAt = now;

    F.showProactiveAlert({
      kind: "error",
      taskId: null,
      title: cleanMsg,
      kicker,
      icon: "!",
      showTaskActions: false,
      mood: "surprise",
      skipPulse: false,
      skipExpand: true,
    });
    F.updateAgentDock(cleanMsg, {
      tone: "error",
      badge: "Aviso",
      animate: "update",
    });

    clearTimeout(S.friendlyErrorTimer);
    if (autoHideMs > 0) {
      S.friendlyErrorTimer = setTimeout(() => {
        if (S.activeProactiveAlert?.kind === "error") {
          F.hideProactiveAlert();
        }
      }, autoHideMs);
    }
    return cleanMsg;
  }

  async function runSafeUiAction(fallbackUserMessage, fn) {
    try {
      return await fn();
    } catch (err) {
      try {
        F.logActivity("ui.error", err?.message ? String(err.message) : "error_ui");
      } catch (_) {}
      F.notifyFriendlyError(fallbackUserMessage);
      return { ok: false, message: fallbackUserMessage };
    }
  }

  async function sendMediaAction(action) {
    const valid = action === "previous" || action === "play_pause" || action === "next";
    if (!valid) {
      F.notifyFriendlyError("Esta acción del reproductor no está disponible.");
      return { ok: false };
    }
    F.logActivity("media.action", action);

    return F.runSafeUiAction("No pudimos controlar tu música en este momento.", async () => {
      if (S.core.connected) {
        try {
          F.sendUserMedia(action);
          return { ok: true };
        } catch (_) {}
      }

      const cfg = F.coreHttpConfig();
      if (cfg) {
        try {
          const resp = await fetch(`${cfg.baseUrl}/v1/system/media`, {
            method: "POST",
            headers: { ...cfg.headers, "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
          });
          if (resp && resp.ok) {
            return { ok: true };
          }
        } catch (_) {}
      }

      if (typeof window.mekaMediaControl === "function") {
        const nativeRes = await window.mekaMediaControl(action);
        if (nativeRes && nativeRes.ok === false) {
          F.notifyFriendlyError(nativeRes.message || "No pudimos controlar tu música en este momento.");
          return nativeRes;
        }
        return nativeRes || { ok: true };
      }

      F.notifyFriendlyError("Ahora mismo no hay conexión con tu reproductor de música.");
      return { ok: false };
    });
  }

  // ------------------------------------------------------------------ Modo Concentración (T-051 · Contrato 1.9 · Interruptor sin temporizador)

  function stopFocusRenewal() {
    if (S.focusRenewTimer) {
      clearInterval(S.focusRenewTimer);
      S.focusRenewTimer = null;
    }
    if (S.focusInterval) {
      clearInterval(S.focusInterval);
      S.focusInterval = null;
    }
  }

  function renewFocusSilently() {
    if (!S.focusActive) return;
    if (S.core.connected) {
      F.sendUserFocus("start", 240);
      return;
    }
    const cfg = F.coreHttpConfig();
    if (cfg) {
      fetch(`${cfg.baseUrl}/v1/focus`, {
        method: "POST",
        headers: { ...cfg.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ minutes: 240 }),
      }).catch((err) => F.reportCoreFetchError("POST /v1/focus (renovación)", err));
    }
  }

  function scheduleFocusRenewal() {
    F.stopFocusRenewal();
    if (!S.focusActive) return;
    S.focusRenewTimer = setInterval(() => {
      if (!S.focusActive) {
        F.stopFocusRenewal();
        return;
      }
      F.renewFocusSilently();
    }, C.FOCUS_RENEW_MS);
  }

  function updateFocusUI() {
    const badge = F.$("focusBadge") || els.focusBadge;
    const timerText = F.$("focusTimerText") || els.focusTimerText;
    const toggleBtn = F.$("focusToggleBtn") || els.focusToggleBtn;
    const cardSwitchBtn = F.$("focusCardSwitchBtn") || els.focusCardSwitchBtn;
    const cardSwitchLabel = F.$("focusCardSwitchLabel") || els.focusCardSwitchLabel;

    if (els.stage) {
      els.stage.classList.toggle("is-focus-active", S.focusActive);
      els.stage.dataset.focus = String(S.focusActive);
      if (S.focusActive) {
        els.stage.dataset.quietMode = "focus";
      } else if (S.activeWindowsContext === "gaming") {
        els.stage.dataset.quietMode = "gaming";
      } else {
        delete els.stage.dataset.quietMode;
      }
    }

    if (badge) badge.hidden = !S.focusActive;
    if (timerText) {
      timerText.textContent = "Enfoque";
    } else if (badge && S.focusActive) {
      badge.textContent = "🎯 Enfoque";
    }

    if (toggleBtn) {
      toggleBtn.classList.toggle("is-active", S.focusActive);
      toggleBtn.setAttribute("aria-checked", String(S.focusActive));
      toggleBtn.removeAttribute("aria-pressed");
    }
    if (cardSwitchBtn) {
      cardSwitchBtn.classList.toggle("is-active", S.focusActive);
      cardSwitchBtn.setAttribute("aria-checked", String(S.focusActive));
    }
    if (cardSwitchLabel) {
      cardSwitchLabel.textContent = S.focusActive ? "Activado" : "Desactivado";
    }
    F.updateStageBadges();
  }

  function handleFocusStarted(d = {}) {
    S.focusActive = true;
    const mins = Number(d.minutes) > 0 ? Number(d.minutes) : 240;
    S.focusUntil = typeof d.until === "number" && d.until > 0
      ? d.until
      : (Date.now() / 1000) + mins * 60;
    const summaryEl = els.focusSummaryText || F.$("focusSummaryText");
    if (summaryEl) summaryEl.hidden = true;

    F.updateFocusUI();
    if (!S.pet?.sleeping && !S.isAutoSleeping && !S.agentWorking) {
      const nextBase = typeof F.computeEffectiveBase === "function" ? F.computeEffectiveBase() : "focus";
      F.setBase?.(nextBase);
    }
    F.syncAvatarScene?.();
    F.scheduleFocusRenewal();
    F.requestExpandedHeightUpdate();
  }

  async function refreshNotificationsFromCore() {
    try {
      const cfg = F.coreHttpConfig();
      if (!cfg) return;
      const notifRes = await fetch(`${cfg.baseUrl}/v1/system/notifications`, { headers: cfg.headers });
      if (notifRes.ok) {
        const notifData = await notifRes.json();
        const list = Array.isArray(notifData.notifications) ? notifData.notifications : [];
        S.notificationInbox.length = 0;
        const seenFocusFp = new Set();
        for (const item of list) {
          if (!item || typeof item !== "object") continue;
          if (item.id != null) S.seenNotificationIds.add(Number(item.id));
          const normalized = F.ensureNotifTimestamps({
            ...item,
            title: F.stripNotificationUrls(item.title || ""),
            body: F.stripNotificationUrls(item.body || ""),
          });
          const fp = F.buildNotifContentFingerprint ? F.buildNotifContentFingerprint(normalized) : "";
          if (fp) {
            normalized.fp = fp;
            if (seenFocusFp.has(fp)) continue;
            seenFocusFp.add(fp);
          }
          S.notificationInbox.push(normalized);
        }
        F.seedNotifInboxLedger?.(S.notificationInbox);
        F.mergeLocalRadarIntoInbox();
        F.renderNotifBrief();
        F.renderNotifInbox();
      } else {
        console.warn(`[MEKA] /v1/system/notifications respondió HTTP ${notifRes.status}`);
      }
    } catch (err) {
      F.reportCoreFetchError("/v1/system/notifications", err);
    }
  }

  function handleFocusEnded(d = {}) {
    S.focusActive = false;
    S.focusUntil = null;
    F.stopFocusRenewal();
    F.updateFocusUI();
    if (!S.pet?.sleeping && !S.isAutoSleeping) {
      const nextBase = typeof F.computeEffectiveBase === "function" ? F.computeEffectiveBase() : "idle";
      F.setBase?.(nextBase);
    }
    F.syncAvatarScene?.();
    const summaryMsg = `Mientras te concentrabas: ${d.notifications || 0} notificaciones ✨`;
    const summaryEl = els.focusSummaryText || F.$("focusSummaryText");
    if (summaryEl) {
      summaryEl.textContent = summaryMsg;
      summaryEl.hidden = false;
    }
    F.say(summaryMsg, {
      directToDock: true,
      dockTone: "idle",
      dockBadge: "🎯 Concentración",
      forceExpand: Boolean(S.pet.autoExpandEvents),
      pulseState: "celebrate",
      pulseText: summaryMsg,
    });
    F.refreshNotificationsFromCore();
    F.requestExpandedHeightUpdate();
  }

  function startFocus() {
    const now = Date.now();
    if (now - S.lastFocusToggleAt < 350) return;
    S.lastFocusToggleAt = now;

    const mins = 240;
    F.logActivity("user.focus", `start:${mins}m`);
    if (S.core.connected) {
      F.sendUserFocus("start", mins);
      return;
    }

    F.handleFocusStarted({ until: (Date.now() / 1000) + mins * 60, minutes: mins });
    const cfg = F.coreHttpConfig();
    if (cfg) {
      fetch(`${cfg.baseUrl}/v1/focus`, {
        method: "POST",
        headers: { ...cfg.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ minutes: mins }),
      })
        .then((res) => {
          if (!res.ok) {
            console.warn(`[MEKA] POST /v1/focus respondió HTTP ${res.status}`);
            return null;
          }
          return res.json();
        })
        .then((data) => {
          if (data && data.active && !S.focusActive) {
            F.handleFocusStarted({ until: data.until, minutes: mins });
          }
        })
        .catch((err) => F.reportCoreFetchError("POST /v1/focus", err));
    }
  }

  function stopFocus() {
    const now = Date.now();
    if (now - S.lastFocusToggleAt < 350) return;
    S.lastFocusToggleAt = now;

    F.logActivity("user.focus", "stop");
    F.stopFocusRenewal();
    if (S.core.connected) {
      F.sendUserFocus("stop");
      return;
    }

    if (S.focusActive) {
      F.handleFocusEnded({ reason: "user", held: 0, notifications: 0 });
    }
    const cfg = F.coreHttpConfig();
    if (cfg) {
      fetch(`${cfg.baseUrl}/v1/focus`, {
        method: "DELETE",
        headers: cfg.headers,
      })
        .then((res) => {
          if (!res.ok) {
            console.warn(`[MEKA] DELETE /v1/focus respondió HTTP ${res.status}`);
            return null;
          }
          return res.json();
        })
        .then((data) => {
          if (data && S.focusActive) {
            F.handleFocusEnded(data);
          }
        })
        .catch((err) => F.reportCoreFetchError("DELETE /v1/focus", err));
    }
  }

  function applyFocusSnapshot(data) {
    if (data && data.active && data.until) {
      F.handleFocusStarted({ until: data.until, minutes: 240 });
    } else if (data && data.active === false && S.focusActive) {
      S.focusActive = false;
      S.focusUntil = null;
      F.stopFocusRenewal();
      F.updateFocusUI();
      F.syncAvatarScene?.();
    }
  }

  async function fetchFocusStatus(wsUrl, token = "") {
    try {
      const cfg = F.coreHttpConfig(wsUrl, token);
      if (!cfg) return;
      const res = await fetch(`${cfg.baseUrl}/v1/focus`, { headers: cfg.headers });
      if (res.ok) {
        applyFocusSnapshot(await res.json());
      } else {
        console.warn(`[MEKA] GET /v1/focus respondió HTTP ${res.status}`);
      }
    } catch (err) {
      F.reportCoreFetchError("GET /v1/focus", err);
    }
  }

  Object.assign(F, { updateBattery, sanitizeFriendlyUserMessage, notifyFriendlyError, runSafeUiAction, sendMediaAction, stopFocusRenewal, renewFocusSilently, scheduleFocusRenewal, updateFocusUI, handleFocusStarted, refreshNotificationsFromCore, handleFocusEnded, startFocus, stopFocus, applyFocusSnapshot, fetchFocusStatus });
})(typeof window !== "undefined" ? window : globalThis);
