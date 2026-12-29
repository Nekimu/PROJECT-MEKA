/* MEKA · Companion Avatar Entrypoint & Core Contract Orchestrator */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  // Static Core REST routes & WebSocket outbound event senders (Core contract)
  C.REST_PATHS = {
    runsSummary: "/v1/runs?days=7&limit=5",
    proactive: "/v1/proactive",
    proactiveCheck: "/v1/proactive/check",
    voice: "/v1/voice",
    audioClip: (audioId) => `/v1/audio/${encodeURIComponent(String(audioId))}`,
    sessionReset: "/v1/sessions/ws%3Apet/reset",
    sessionState: "/v1/sessions/ws%3Apet",
    budget: "/v1/budget",
    mediaArtwork: "/v1/system/media/artwork",
    notifications: "/v1/system/notifications",
    notificationAction: (numId) => `/v1/system/notifications/${encodeURIComponent(numId)}`,
    userTasks: (user) => `/v1/users/${encodeURIComponent(user)}/tasks`,
    userTaskItem: (user, id) => `/v1/users/${encodeURIComponent(user)}/tasks/${encodeURIComponent(id)}`,
    confirmations: "/v1/confirmations",
    health: "/v1/health",
    contract: "/v1/contract",
    system: "/v1/system",
    systemMedia: "/v1/system/media",
    focus: "/v1/focus",
  };

  Object.assign(F, {
    sendClientHello: (skinId) => S.core.send({ type: "client.hello", data: { client: "pet", skin: skinId } }),
    sendUserMessage: (text, isPrivate) => S.core.send({ type: "user.message", data: { text, private: Boolean(isPrivate) } }),
    sendUserConfirm: (id, approved) => S.core.send({ type: "user.confirm", data: { id, approved } }),
    sendUserMedia: (action) => S.core.send({ type: "user.media", data: { action } }),
    sendUserNotification: (id, action) => S.core.send({ type: "user.notification", data: { id, action } }),
    sendUserFocus: (action, minutes) => S.core.send({
      type: "user.focus",
      data: minutes != null ? { action, minutes } : { action },
    }),
    sendUserTask: (payload) => S.core.send({ type: "user.task", data: payload }),
  });

  function setSessionPrivateIndicator(isPrivate) {
    S.sessionPrivate = Boolean(isPrivate);
    if (els.stage) {
      if (S.sessionPrivate) els.stage.setAttribute?.("data-session-private", "true");
      else els.stage.removeAttribute?.("data-session-private");
    }
    F.syncStatusPills?.();
  }

  function formatBudgetLowMessage(d = {}) {
    const p = d && typeof d === "object" ? d : {};
    const exhausted = Boolean(p.exhausted);
    const pct = Number(p.percent), spent = Number(p.spent_usd), limit = Number(p.limit_usd);
    const pctStr = p.percent != null && Number.isFinite(pct) && pct >= 0 ? `${Math.round(pct)}%` : "";
    const usdStr = p.spent_usd != null && p.limit_usd != null && Number.isFinite(spent) && Number.isFinite(limit) && limit > 0
      ? `$${spent.toFixed(2)}/$${limit.toFixed(2)}`
      : "";
    const usage = pctStr && usdStr ? `${pctStr} (${usdStr})` : (pctStr || usdStr);
    if (exhausted) {
      return usage
        ? `Presupuesto nube agotado (${usage}): la API en la nube está pausada y responde el modelo local.`
        : "Presupuesto nube agotado: la API en la nube está pausada y responde el modelo local.";
    }
    return usage ? `Presupuesto nube al ${usage}. Al llegar al 100% pasará al modelo local.` : F.line("broke");
  }

  function handleBudgetLow(d = {}) {
    const p = d && typeof d === "object" ? d : {};
    const exhausted = Boolean(p.exhausted);
    const pct = Number(p.percent);
    const hasPct = p.percent != null && Number.isFinite(pct) && pct >= 0;
    S.cloudBudget = {
      percent: hasPct ? pct : null,
      spent_usd: p.spent_usd != null && Number.isFinite(Number(p.spent_usd)) ? Number(p.spent_usd) : null,
      limit_usd: p.limit_usd != null && Number.isFinite(Number(p.limit_usd)) ? Number(p.limit_usd) : null,
      exhausted,
      month: p.month ? String(p.month) : "",
      updatedAt: Date.now(),
    };
    F.play("sad", formatBudgetLowMessage(p), {
      directToDock: true,
      dockTone: exhausted ? "error" : "nudge",
      dockBadge: exhausted ? "💸 Nube pausada · Local" : "💸 Presupuesto nube",
      forceExpand: Boolean(S.pet.autoExpandEvents),
      pulseState: exhausted ? "error" : "dizzy",
      pulseText: exhausted ? "Nube pausada · Modelo local" : (hasPct ? `Presupuesto nube ${Math.round(pct)}%` : "Presupuesto nube bajo"),
    });
    if (exhausted) F.announceLive?.(formatBudgetLowMessage(p), "assertive");
    F.syncStatusPills?.();
  }

  async function fetchCloudBudget() {
    const cfg = F.coreHttpConfig?.();
    if (!cfg) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}${C.REST_PATHS.budget}`, { headers: cfg.headers });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && typeof data === "object") {
        S.cloudBudget = { ...data, updatedAt: Date.now() };
        F.syncStatusPills?.();
      }
      return data;
    } catch (err) {
      F.reportCoreFetchError?.(C.REST_PATHS.budget, err);
      return null;
    }
  }

  async function syncSessionPrivacy() {
    const cfg = F.coreHttpConfig?.();
    if (!cfg) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}${C.REST_PATHS.sessionState}`, { headers: cfg.headers });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && typeof data.private === "boolean") {
        setSessionPrivateIndicator(data.private);
        if (Boolean(S.pet.privateMode) !== data.private) F.setPrivateMode?.(data.private, { persist: false });
      }
      return data;
    } catch (_) { return null; }
  }

  Object.assign(F, { setSessionPrivateIndicator, formatBudgetLowMessage, handleBudgetLow, fetchCloudBudget, syncSessionPrivacy });

  C.EVENTS = {
    "agent.working": (d) => {
      S.agentWorking = true;
      if (S.pet.sleeping) F.wake({ quiet: true });
      F.setBase("working", { interrupt: true });
      if (!S.focusActive) {
        F.say(d.task ? `Trabajando en: ${d.task} 📂` : F.line("working"), {
          directToDock: true,
          dockTone: "working",
          dockBadge: "⚙️ Trabajando",
        });
      }
    },
    "agent.done": (d) => {
      S.agentWorking = false;
      if (!S.pet.sleeping) S.base = "idle";
      if (!S.focusActive) {
        F.play("celebrate", d.summary || F.line("celebrate"), {
          directToDock: true,
          dockTone: "reply",
          dockBadge: "✅ Completado",
        });
      } else {
        F.show("idle");
      }
    },
    "agent.error": (d) => {
      S.agentWorking = false;
      if (!S.pet.sleeping) S.base = "idle";
      F.play("error");
      F.say(d.message || F.line("error"), {
        forceExpand: Boolean(S.pet.autoExpandEvents),
        directToDock: true,
        dockTone: "error",
        dockBadge: "⚠️ Error",
        pulseState: "error",
      });
    },
    "agent.confirm": (d) => {
      const confirmId = d.id || `confirm-${Date.now()}`;
      // Calcular duración precisa a partir de expires_at o timeout del Core
      let durationMs = 120_000;
      if (d.expires_at) {
        const remainingSeconds = d.expires_at - (Date.now() / 1000);
        durationMs = Math.max(2000, Math.round(remainingSeconds * 1000));
      } else if (d.timeout) {
        durationMs = Math.max(2000, d.timeout * 1000);
      }
      const details = d?.details && typeof d.details === "object" ? d.details : {};
      const confirmDanger = Boolean(details.danger);
      const confirmPreview = typeof details.preview === "string" ? details.preview : "";
      F.play(
        "thinking",
        `¿Autorizas ${d.action || "ejecutar esta acción"}?`,
        {
          confirmId,
          confirmPreview,
          confirmDanger,
          duration: durationMs,
          pulseState: "surprise",
          pulseText: `${confirmDanger ? "⚠️" : "🔐"} Autorizar: ${d.action || "acción"}`,
        }
      );
    },
    "agent.confirmed": (d) => {
      // Cierra el diálogo de confirmación si se resolvió en otro cliente (ej. Telegram), API o timeout
      if (S.pendingConfirmId && (!d.id || S.pendingConfirmId === d.id)) {
        const hadQueued = S.pendingDockQueue.length > 0;
        clearTimeout(S.bubbleTimer);
        S.pendingConfirmId = null;
        if (els.confirmBar) els.confirmBar.hidden = true;
        if (els.bubbleTag) els.bubbleTag.hidden = true;
        F.setConfirmDetailsUI("", false);
        if (els.agentReplyDock) {
          delete els.agentReplyDock.dataset.confirmPending;
        }
        F.ensureBubbleAlwaysHidden();
        if (d.approved) {
          F.play("celebrate", `Autorizado por ${d.by || "usuario"} ✨`, {
            directToDock: true,
            dockTone: "reply",
            dockBadge: "✅ Autorizado",
          });
        } else {
          F.play("idle", d.by === "timeout" ? "Tiempo de espera de autorización agotado." : "Acción cancelada.", {
            directToDock: true,
            dockTone: "idle",
            dockBadge: "✕ Cancelado",
          });
        }
        if (hadQueued) {
          const seqAfterResolve = S.dockUpdateSeq;
          setTimeout(() => {
            if (!S.pendingConfirmId && S.dockUpdateSeq === seqAfterResolve) {
              F.flushPendingDockQueue();
            }
          }, 1600);
        }
      }
    },
    message: (d) => {
      const st = F.normalizeEmotion(d.emotion, d.text) || "happy";
      const avatarName = F.getCleanAvatarName(F.skin());
      if (typeof d.private === "boolean") {
        setSessionPrivateIndicator(d.private);
      }
      if (st === "error") {
        F.play("error");
        F.say(d.text || F.line("error"), {
          forceExpand: Boolean(S.pet.autoExpandEvents),
          directToDock: true,
          dockTone: "error",
          dockBadge: "⚠️ Error",
          pulseState: "error",
        });
      } else {
        F.play(st, d.text, {
          directToDock: true,
          dockTone: "reply",
          dockBadge: d.private ? `🔒 ${avatarName}` : `💬 ${avatarName}`,
          pulseState: st,
        });
      }
    },
    emotion: (d) => {
      const state = F.normalizeEmotion(d.emotion, d.text);
      if (state) F.play(state);
    },
    "budget.low": (d) => handleBudgetLow(d),
    "system.media": (d) => F.applySystemMedia(d),
    "system.battery": (d) => F.updateBattery(d),
    "system.notification": (d) => F.onNotification(d),
    "system.notification_removed": (d) => F.onNotificationRemoved(d),
    "focus.started": (d) => F.handleFocusStarted(d),
    "focus.ended": (d) => F.handleFocusEnded(d),
    "reminder.due": (d) => {
      if (F.wasTaskReminderRecentlyFiredLocally(d.id, d.due)) {
        F.fetchPendingTasks();
        return;
      }
      const nowMs = Date.now();
      if (d.id != null) {
        S.firedTaskReminderKeys.set(`id:${Number(d.id)}`, nowMs);
        if (d.due != null) {
          S.firedTaskReminderKeys.set(F.buildTaskReminderKey(d.id, d.due), nowMs);
        }
        void F.actOnLocalTaskStore(d.id, "reminded");
      }
      const avatarName = F.getCleanAvatarName(F.skin());
      const reminderText = d.text || d.title || "Recordatorio pendiente";
      F.showProactiveAlert({
        kind: "reminder",
        taskId: d.id,
        title: d.title || d.text || "Recordatorio pendiente",
        kicker: `⏰ Recordatorio de ${avatarName}`,
        icon: "⏰",
        showTaskActions: Boolean(d.id),
        mood: "surprise",
        skipPulse: true,
      });
      F.say(reminderText, {
        duration: 7000,
        forceExpand: Boolean(S.pet.autoExpandEvents),
        directToDock: true,
        dockTone: "reminder",
        dockBadge: d.private ? "🔒 Recordatorio" : "⏰ Recordatorio",
        pulseState: "surprise",
        pulseText: d.title || reminderText,
      });
      F.fetchPendingTasks();
    },
    nudge: (d) => {
      if (!S.focusActive) {
        const avatarName = F.getCleanAvatarName(F.skin());
        const isWelcome = d.kind === "welcome";
        const nudgeMood = isWelcome ? "greet" : "happy";
        F.showProactiveAlert({
          kind: d.kind || "nudge",
          taskId: null,
          title: d.text || "Tienes pendientes por revisar",
          kicker: isWelcome ? "👋 Mientras no estabas" : `💡 ${avatarName} Proactiva`,
          icon: isWelcome ? "👋" : "✨",
          showTaskActions: false,
          mood: nudgeMood,
          skipPulse: Boolean(d.text),
        });
        if (d.text) {
          F.say(d.text, {
            duration: 7500,
            forceExpand: Boolean(S.pet.autoExpandEvents),
            directToDock: true,
            dockTone: "nudge",
            dockBadge: isWelcome ? "👋 Mientras no estabas" : `💡 ${avatarName}`,
            pulseState: nudgeMood,
          });
        }
      }
      F.fetchPendingTasks();
    },
    "task.changed": (d) => {
      const isSameAlert =
        S.activeProactiveAlert &&
        S.activeProactiveAlert.taskId != null &&
        Number(S.activeProactiveAlert.taskId) === Number(d.id);
      if (
        isSameAlert &&
        (d.status === "done" ||
          d.action === "delete" ||
          d.action === "deleted" ||
          d.action === "snooze" ||
          d.action === "snoozed")
      ) {
        F.hideProactiveAlert();
      }
      F.fetchPendingTasks();
    },
    "radar.alert": (d) => F.showRadarAlert(d),
  };

  function handleEvent(event) {
    const handler = event && C.EVENTS[event.type];
    if (!handler) {
      console.warn("Evento desconocido de MEKA Core:", event);
      return;
    }
    const detail =
      event.data?.task ||
      event.data?.summary ||
      event.data?.message ||
      event.data?.action ||
      event.data?.text ||
      event.data?.title ||
      event.data?.emotion ||
      (event.data?.app ? `${event.data.app}: ${event.data.title || event.data.body || ""}` : "") ||
      "";
    F.logActivity(event.type, detail);
    handler(event.data || {});
  }

  F.handleEvent = handleEvent;

  function start() {
    document.documentElement.classList.toggle("desktop", F.hasNativeHost() || C.IS_DESKTOP);
    const skinParam = C.params.get("skin");
    if (skinParam && C.CATALOG.skins[skinParam]) {
      S.pet.skin = skinParam;
    }
    F.loadRadarPersistence();
    F.mergeLocalRadarIntoInbox();
    F.setupSkinsSelector();
    F.setupControls();
    F.setupNotch();
    F.setupBriefInteractions();
    F.syncIslandIllumination({ animate: false });
    F.setupMicrophone();
    F.setupLivingAvatarInteractions();

    // Estado inicial sincronizado de vistas contextuales
    F.ensureBubbleAlwaysHidden();
    if (els.menu) els.menu.hidden = true;
    if (els.stageCompactNotif && !S.compactNotifActive) els.stageCompactNotif.hidden = true;
    F.syncNotifSectionUI();
    F.renderPendingTasks();
    if (els.radarBanner && !S.activeRadarAlert) els.radarBanner.hidden = true;
    if (els.proactiveBanner && !S.activeProactiveAlert) els.proactiveBanner.hidden = true;
    if (els.confirmBar && !S.pendingConfirmId) els.confirmBar.hidden = true;
    if (els.bubbleTag && !S.pendingConfirmId) els.bubbleTag.hidden = true;
    F.setStageView(F.briefToStageView(S.activeBrief));
    if (els.miniMusicBar) els.miniMusicBar.hidden = true;
    if (els.hudBatteryChip) els.hudBatteryChip.hidden = true;

    F.preload(F.skin());
    F.renderPixel();
    F.show(S.base);

    // Actualizar marquees una vez renderizado el estado inicial
    F.updateAllMarquees();

    const coreUrl = C.params.get("core") || C.DEFAULT_CORE_URL;
    const token = C.BOOT_TOKEN;
    if (F.$("coreUrl") && C.params.get("core")) F.$("coreUrl").value = coreUrl;
    if (els.coreToken && token) els.coreToken.value = token;
    F.updateFocusUI();
    F.connectCore(coreUrl, token);
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => F.setHostVisible(!document.hidden));
      if (document.hidden !== undefined) {
        F.setHostVisible(!document.hidden);
      }
    }
    if (typeof window !== "undefined" && !window.__mekaGlobalGuardBound && typeof window.addEventListener === "function") {
      window.__mekaGlobalGuardBound = true;
      window.addEventListener("error", (ev) => {
        try {
          F.logActivity("ui.error", String(ev?.message || "unexpected_error"));
        } catch (_) {}
      });
      window.addEventListener("unhandledrejection", (ev) => {
        if (typeof ev?.preventDefault === "function") ev.preventDefault();
        try {
          F.logActivity("ui.error", String(ev?.reason?.message || ev?.reason || "unhandled_promise"));
        } catch (_) {}
      });
    }
    if (typeof window.mekaNotifyReady === "function") {
      try {
        window.mekaNotifyReady();
      } catch (_) {}
    }
    void F.fetchPendingTasks();
    void F.seedRadarRecentFromNative();
    clearInterval(S.taskTickTimer);
    S.taskTickTimer = setInterval(() => {
      F.schedulePendingTaskAlarm();
      if (!S.hostVisible || (typeof document !== "undefined" && document.hidden)) return;
      F.refreshVisibleRelativeTimes?.();
      if (S.notifSection === "tasks" && S.notchExpanded) {
        F.renderPendingTasks();
      }
    }, 15_000);
    clearInterval(S.hannaPulseTimer);
    S.hannaPulseTimer = setInterval(() => {
      F.evaluateHannaProactivePulse({ source: "heartbeat" });
    }, 5 * 60_000);
    setTimeout(() => {
      F.evaluateHannaProactivePulse({ source: "startup" });
    }, 10_000);
  }

  F.start = start;

  window.MEKA = {
    emit: F.handleEvent, emitNativeEvent: F.emitNativeEvent, setHostVisible: F.setHostVisible, isHostVisible: () => S.hostVisible,
    restoreFromNativeTempHide: F.restoreFromNativeTempHide, hideToSystemTray: F.hideToSystemTray,
    state: () => ({
      ...S.pet, current: S.current, base: S.base, activeBrief: S.activeBrief, stageView: S.stageView, notchExpanded: S.notchExpanded, hannaActiveIndex: S.hannaActiveIndex,
      notifStackIndex: S.notifStackIndex, notifStackExpandedAll: S.notifStackExpandedAll, notifSection: S.notifSection, radarFilterOnly: S.notifSection === "radar",
      compactNotifActive: S.compactNotifActive, focusActive: S.focusActive, focusUntil: S.focusUntil, notifications: [...S.notificationInbox],
      localRadarInbox: [...S.localRadarInbox], pendingTasks: [...S.pendingTasks], activeProactiveAlert: S.activeProactiveAlert,
      cloudBudget: S.cloudBudget || null, sessionPrivate: Boolean(S.sessionPrivate),
    }),
    canAutoCollapse: F.canAutoCollapse, isAnyStageInputActive: F.isAnyStageInputActive,
    getHannaMessages: () => [...S.hannaMessageHistory],
    setHannaMessageIndex: F.setHannaMessageIndex, dismissHannaMessage: F.dismissHannaMessage, setNotifStackIndex: F.setNotifStackIndex,
    get notifSection() { return S.notifSection; },
    get radarFilterOnly() { return S.notifSection === "radar"; },
    setNotifSection: F.setNotifSection, setRadarFilterOnly: F.setRadarFilterOnly, refreshProactiveTasks: F.refreshProactiveTasks, getLocalDateKey: F.getLocalDateKey, formatPastDayLabel: F.formatPastDayLabel,
    openRadarDashboard: F.openRadarDashboard, seedRadarRecentFromNative: F.seedRadarRecentFromNative, sanitizeRadarUrl: F.sanitizeRadarUrl, sanitizeStoreUrl: F.sanitizeStoreUrl,
    isAllowedStoreUrl: (u) => Boolean(F.sanitizeStoreUrl(u)), extractAllowedStoreHost: F.extractAllowedStoreHost,
    stripNotificationUrls: F.stripNotificationUrls, dismissCompactNotifPopup: F.dismissCompactNotifPopup, setBrief: F.setActiveBrief, cycleBrief: F.stepBrief,
    toggleNotch: () => F.setNotchExpanded(!S.notchExpanded), syncAutoStartUI: F.syncAutoStartUI, openNotification: F.openNotification,
    dismissNotification: F.dismissNotification, clearAllNotifications: F.clearAllNotifications, getNotificationEmoji: F.getNotificationEmoji, getNotificationBrandSpec: F.getNotificationBrandSpec,
    checkAndApplyMarquee: F.checkAndApplyMarquee, updateAllMarquees: F.updateAllMarquees, setStageView: F.setStageView, setSkinsCardOpen: F.setSkinsCardOpen, setHeroMoodDrawerOpen: F.setHeroMoodDrawerOpen,
    setGlassMode: F.setGlassMode, setAutoExpandMode: F.setAutoExpandMode, setWinEventsEnabled: F.setWinEventsEnabled, setState: F.setState, normalizeEmotion: F.normalizeEmotion,
    setScene: F.setScene, setOutfit: F.setOutfit, setHeadVariant: F.setHeadVariant, getSceneState: F.getSceneState,
    triggerTempBodyMotion: F.triggerTempBodyMotion, spawnParticles: F.spawnParticles, spawnMiniParticles: F.spawnMiniParticles, startMiniParticles: F.startMiniParticles,
    triggerIslandSubtlePulse: F.triggerIslandSubtlePulse, triggerIslandMediaGlow: F.triggerIslandMediaGlow, syncIslandIllumination: F.syncIslandIllumination, applySystemMedia: F.applySystemMedia,
    showProactiveAlert: F.showProactiveAlert, hideProactiveAlert: F.hideProactiveAlert, triggerMomentaryExpansion: F.triggerMomentaryExpansion, fetchPendingTasks: F.fetchPendingTasks, sendTaskAction: F.sendTaskAction,
    triggerProactiveCheck: F.triggerProactiveCheck, triggerSituationalProactivity: F.triggerSituationalProactivity, evaluateHannaProactivePulse: F.evaluateHannaProactivePulse,
    parseQuickTaskSchedule: F.parseQuickTaskSchedule, createQuickTask: F.createQuickTask, schedulePendingTaskAlarm: F.schedulePendingTaskAlarm, HANNA_PROACTIVE_PRESETS: C.HANNA_PROACTIVE_PRESETS,
    toggleSpeechListening: F.toggleSpeechListening, startFocus: F.startFocus, stopFocus: F.stopFocus, computeExpandedHeight: F.computeExpandedHeight,
    fetchCloudBudget: F.fetchCloudBudget, formatBudgetLowMessage: F.formatBudgetLowMessage, syncSessionPrivacy: F.syncSessionPrivacy,
  };

  start();
})(typeof window !== "undefined" ? window : globalThis);
