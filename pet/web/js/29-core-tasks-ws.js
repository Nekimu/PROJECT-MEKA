/* MEKA · Core Quick Tasks, Snapshot & WebSocket */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function sendCoreMessage(message) {
    const ws = S.core?.ws;
    const openState = typeof WebSocket !== "undefined" && typeof WebSocket.OPEN === "number" ? WebSocket.OPEN : 1;
    if (!S.core?.connected || !ws || typeof ws.send !== "function") return false;
    if (typeof ws.readyState === "number" && ws.readyState !== openState) return false;
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch (err) {
      console.warn("[MEKA] Error enviando mensaje por WebSocket:", err);
      return false;
    }
  }
  if (S.core) S.core.send = sendCoreMessage;

  function readQuickTaskRepeatFromDom(explicitTime, nowMs) {
    const repeatSel = F.$("taskQuickRepeat");
    const freq = String(repeatSel?.value || "").trim().toLowerCase();
    if (!freq) return null;
    const raw = { freq, time: explicitTime };
    if (freq === "weekly") {
      const box = F.$("taskRepeatWeekdays");
      const btns = box?.querySelectorAll?.(".task-weekday-btn") || [];
      const selected = [];
      btns.forEach((btn) => {
        const pressed = btn.getAttribute?.("aria-pressed") === "true" || btn.classList?.contains?.("is-active");
        if (pressed) {
          const d = Number(btn.dataset?.weekday ?? btn.getAttribute?.("data-weekday"));
          if (Number.isInteger(d) && d >= 0 && d <= 6) selected.push(d);
        }
      });
      raw.weekdays = selected;
    } else if (freq === "monthly") {
      const dayEl = F.$("taskRepeatDay");
      if (dayEl && dayEl.value !== "") raw.day = Number(dayEl.value);
    }
    return F.normalizeRepeatRule?.(raw, { defaultTime: explicitTime, nowMs }) || null;
  }

  async function createQuickTask(rawTitle, scheduleOpts = {}) {
    const rawStr = String(rawTitle || "").trim();
    if (!rawStr) return false;
    const savedAtMs = Date.now();
    const quickTimeEl = els.taskQuickTime || F.$("taskQuickTime");
    const explicitTime = scheduleOpts?.explicitTime ?? quickTimeEl?.value ?? "";
    const hasExplicitRepeat = Boolean(scheduleOpts && Object.prototype.hasOwnProperty.call(scheduleOpts, "repeat"));
    let repeatRule = hasExplicitRepeat
      ? (scheduleOpts.repeat ? F.normalizeRepeatRule?.(scheduleOpts.repeat, { defaultTime: explicitTime, nowMs: savedAtMs }) : null)
      : readQuickTaskRepeatFromDom(explicitTime, savedAtMs);
    const chipOffsetMin = repeatRule ? 0 : (scheduleOpts?.chipOffsetMin ?? S.activeTaskChipMinutes);
    const parsed = F.parseQuickTaskSchedule(rawStr, {
      explicitTime,
      chipOffsetMin,
      nowMs: savedAtMs,
    });
    const title = parsed.title;
    if (!title) return false;
    if (repeatRule && !repeatRule.time && parsed.dueAtSec != null) {
      const d = new Date(parsed.dueAtSec * 1000);
      const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      repeatRule = F.normalizeRepeatRule?.({ ...repeatRule, time: hhmm }, { nowMs: savedAtMs }) || repeatRule;
    }

    const repeatLabel = repeatRule ? (F.formatRepeatLabel?.(repeatRule) || "") : "";
    const whenSuffix = repeatLabel
      ? ` (${repeatLabel})`
      : (parsed.hasSchedule && parsed.humanWhen ? ` (${parsed.humanWhen})` : "");
    const payloadBody = repeatRule
      ? { title, repeat: repeatRule, private: Boolean(S.pet.privateMode), source: "pet" }
      : {
          title,
          ...(parsed.dueAtSec != null ? { due_at: parsed.dueAtSec, remind_at: parsed.remindAtSec } : {}),
          private: Boolean(S.pet.privateMode),
          source: "pet",
        };
    let coreCreated = null;
    try {
      const cfg = F.coreHttpConfig();
      if (cfg) {
        const res = await fetch(`${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks`, {
          method: "POST",
          headers: {
            ...cfg.headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payloadBody),
        });
        if (res.status === 401) {
          F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        } else if (res.status === 422) {
          const detail = await F.extractCoreErrorDetail(res);
          F.logActivity("task.create.rejected", `${title}: ${detail}`);
          F.updateAgentDock(`No se pudo guardar «${title}»: ${detail}`, {
            tone: "error",
            badge: "⚠️ Error (422)",
            animate: "update",
          });
          F.showStageFeedbackToast?.(`Tarea rechazada: ${detail}`);
          return false;
        } else if (res.ok) {
          coreCreated = await res.json();
        }
      }
    } catch (err) {
      F.reportCoreFetchError(`POST /v1/users/${S.proactiveUser}/tasks`, err);
    }

    if (coreCreated && coreCreated.id != null) {
      await F.saveTaskToLocalStore({
        ...coreCreated,
        core_id: Number(coreCreated.id),
        synced_core: true,
      });
      F.logActivity("task.create", `${title}${whenSuffix}`);
      await F.fetchPendingTasks();
      F.updateAgentDock(`Recordatorio guardado: ${title}${whenSuffix}`, {
        tone: "reminder",
        badge: S.pet.privateMode ? "🔒 Tarea" : (repeatRule ? "🔁 Recurrente" : (parsed.hasSchedule ? "⏰ Programado" : "📌 Tarea")),
        animate: "update",
      });
      return true;
    }

    // Fallback offline/respaldo en BD local de escritorio (%LOCALAPPDATA%\MEKA\local_tasks_db.json)
    const localSaved = await F.saveTaskToLocalStore({
      title,
      due_at: repeatRule ? null : parsed.dueAtSec,
      remind_at: repeatRule ? null : parsed.remindAtSec,
      repeat: repeatRule,
      status: "pending",
      private: Boolean(S.pet.privateMode),
      synced_core: false,
      created_at: savedAtMs / 1000,
    });
    S.pendingTasks = [...S.pendingTasks.filter((t) => Number(t.id) !== Number(localSaved.id)), localSaved].sort((a, b) => {
      const ta = a.remind_at ?? a.due_at ?? Infinity;
      const tb = b.remind_at ?? b.due_at ?? Infinity;
      return ta - tb;
    });
    F.renderPendingTasks();
    F.schedulePendingTaskAlarm();
    F.logActivity("task.create.local", `${title}${whenSuffix}`);
    F.updateAgentDock(`Guardado en BD local: ${title}${whenSuffix}`, {
      tone: "reminder",
      badge: repeatRule ? "🔁 BD Local" : (parsed.hasSchedule ? "⏰ BD Local" : "📌 BD Local"),
      animate: "update",
    });
    return true;
  }

  function applySystemSnapshotData(data, { silent = false } = {}) {
    if (!data || typeof data !== "object") return;
    if (data.media && (data.media.title || data.media.playing)) {
      const nextPlaying = Boolean(data.media.playing);
      const nextTitle = data.media.title || "Sin título";
      const nextArtist = data.media.artist || "";
      const nextArt = data.media.artwork || null;
      const mediaChanged = !S.activeMedia
        ? true
        : (
            nextPlaying !== Boolean(S.activeMedia.playing) ||
            nextTitle !== S.activeMedia.title ||
            nextArtist !== S.activeMedia.artist ||
            (nextArt !== null && nextArt !== S.activeMedia.artwork)
          );
      if (mediaChanged || !silent) {
        F.updateMedia(data.media);
      } else if (typeof data.media.position === "number" && S.activeMedia) {
        S.activeMediaSyncedPos = data.media.position;
        S.activeMediaSyncedAt = S.activeMedia.playing ? Date.now() : 0;
        if (Math.abs((S.activeMedia.position || 0) - data.media.position) > 2.5) {
          S.activeMedia.position = data.media.position;
          if (typeof data.media.duration === "number") S.activeMedia.duration = data.media.duration;
          F.renderMediaProgress();
        }
      }
    } else if (S.activeMedia !== null || !silent) {
      F.updateMedia(null);
    }
    if (data.battery) F.updateBattery(data.battery);
  }

  function applyNotificationsSnapshotData(notifData, { silent = false } = {}) {
    const list = Array.isArray(notifData?.notifications) ? notifData.notifications : [];
    if (!S.initialNotificationsLoaded) {
      S.initialNotificationsLoaded = true;
      S.notificationInbox.length = 0;
      const seenInitialFp = new Set();
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        if (item?.id != null) S.seenNotificationIds.add(Number(item.id));
        const normalized = F.ensureNotifTimestamps({
          ...item,
          title: F.stripNotificationUrls(item.title || ""),
          body: F.stripNotificationUrls(item.body || ""),
        });
        const fp = F.buildNotifContentFingerprint ? F.buildNotifContentFingerprint(normalized) : "";
        if (fp) {
          normalized.fp = fp;
          if (seenInitialFp.has(fp)) continue;
          seenInitialFp.add(fp);
        }
        S.notificationInbox.push(normalized);
      }
      F.seedNotifInboxLedger?.(S.notificationInbox);
      F.mergeLocalRadarIntoInbox();
      F.renderNotifBrief();
      F.renderNotifInbox();
    } else {
      const serverIds = new Set(list.map((it) => Number(it?.id)).filter(Number.isFinite));
      const revList = typeof list.toReversed === "function" ? list.toReversed() : [...list].reverse();
      for (const item of revList) {
        if (!item || item.id == null) continue;
        const nid = Number(item.id);
        if (!S.seenNotificationIds.has(nid)) {
          const itemMs = F.resolveNotifReceivedAtMs ? F.resolveNotifReceivedAtMs(item, Date.now()) : Date.now();
          const forceSilent = Boolean(silent) || (Date.now() - itemMs > (C.STALE_NOTIF_SILENT_AGE_MS || 60_000));
          F.onNotification(forceSilent ? { ...item, silent: true } : item);
        }
      }
      const existingSnapshot = S.notificationInbox.slice();
      for (const existingItem of existingSnapshot) {
        const oldId = Number(existingItem?.id);
        if (F.isRadarNotificationItem(existingItem) || oldId < 0) continue;
        if (!serverIds.has(oldId)) {
          F.onNotificationRemoved({ id: oldId });
        }
      }
      F.mergeLocalRadarIntoInbox();
      F.renderNotifBrief();
      F.renderNotifInbox();
    }
  }

  async function fetchSystemSnapshot(wsUrl, token = "", { silent = false, includeNotifications = true } = {}) {
    S.lastSystemSnapshotAt = Date.now();
    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${httpProto}//${u.host}/v1/system`, { headers, cache: "no-store" });
      if (res.ok) {
        applySystemSnapshotData(await res.json(), { silent });
      } else if (res.status === 401) {
        F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        return;
      } else {
        console.warn(`[MEKA] GET /v1/system respondió HTTP ${res.status}`);
      }
    } catch (err) {
      F.reportCoreFetchError("GET /v1/system", err);
    }

    if (!includeNotifications) return;

    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const notifRes = await fetch(`${httpProto}//${u.host}/v1/system/notifications`, { headers, cache: "no-store" });
      if (notifRes.ok) {
        applyNotificationsSnapshotData(await notifRes.json(), { silent });
      } else if (notifRes.status === 401) {
        F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        return;
      } else {
        console.warn(`[MEKA] GET /v1/system/notifications respondió HTTP ${notifRes.status}`);
      }
    } catch (err) {
      F.reportCoreFetchError("GET /v1/system/notifications", err);
    }
  }

  const WS_TOKEN_SUBPROTOCOL_PREFIX = "meka.token.";

  function sanitizeWsUrl(rawUrl) {
    const fallback = rawUrl || C.DEFAULT_CORE_URL;
    try {
      const u = new URL(fallback);
      if (u.searchParams.has("token")) {
        u.searchParams.delete("token");
      }
      return u.toString();
    } catch {
      return fallback;
    }
  }

  function connectCore(rawUrl, token) {
    clearTimeout(S.core.timer);
    clearInterval(S.systemSyncTimer);
    S.systemSyncTimer = null;
    if (S.core.ws) {
      S.core.ws.onclose = null;
      S.core.ws.close?.();
    }
    const cleanUrl = sanitizeWsUrl(rawUrl || C.DEFAULT_CORE_URL);
    const effectiveToken = (
      token !== undefined
        ? String(token || "")
        : (typeof F.readInjectedApiToken === "function" ? F.readInjectedApiToken() : "") ||
          (typeof C.BOOT_TOKEN === "string" ? C.BOOT_TOKEN : "")
    ).trim();
    const tokenChanged = effectiveToken !== S.core.token;
    S.core.url = cleanUrl;
    S.core.token = effectiveToken;
    if (tokenChanged) {
      S.core.authError = false;
      S.core.authErrorMsg = "";
      S.core.retry = 1000;
    }
    F.setCoreStatus("conectando…", false);
    let ws;
    try {
      ws = effectiveToken
        ? new WebSocket(cleanUrl, [`${WS_TOKEN_SUBPROTOCOL_PREFIX}${effectiveToken}`])
        : new WebSocket(cleanUrl);
    } catch {
      S.core.offline = true;
      F.setCoreStatus("URL no válida", false);
      return;
    }
    S.core.ws = ws;
    ws.onopen = () => {
      S.core.connected = true;
      S.core.offline = false;
      S.core.authError = false;
      S.core.authErrorMsg = "";
      S.core.retry = 1000;
      F.setCoreAuthError?.(false);
      F.setCoreStatus("conectado", true);
      F.logActivity("ws.open", cleanUrl);
      F.sendClientHello(S.pet.skin);
      S.lastSentClientContext = null;
      F.syncClientContextToCore?.({ force: true });
      if (typeof F.bootstrapCoreOnOpen === "function") {
        void F.bootstrapCoreOnOpen(cleanUrl, effectiveToken);
      } else {
        F.inspectCoreHealthAndContract(cleanUrl, effectiveToken);
        F.fetchCoreDiagnosticsSummary(cleanUrl, effectiveToken);
        F.fetchPendingConfirmations(cleanUrl, effectiveToken);
        F.fetchSystemSnapshot(cleanUrl, effectiveToken, { silent: false });
        F.fetchFocusStatus(cleanUrl, effectiveToken);
        F.fetchPendingTasks(cleanUrl, effectiveToken);
        void F.fetchCloudBudget?.();
        void F.syncSessionPrivacy?.();
      }
      clearInterval(S.systemSyncTimer);
      S.systemSyncTimer = null;
    };
    ws.onmessage = (message) => {
      try {
        F.handleEvent(JSON.parse(message.data));
      } catch {
        console.warn("Mensaje no válido de MEKA Core:", message.data);
      }
    };
    ws.onclose = (event) => {
      S.core.connected = false;
      S.core.offline = true;
      S.lastSentClientContext = null;
      clearInterval(S.systemSyncTimer);
      S.systemSyncTimer = null;
      const code = Number(event?.code);
      const isAuthClose = code === 1008 || code === 4401 || code === 4403;
      if (isAuthClose || S.core.authError) {
        clearTimeout(S.core.timer);
        S.core.timer = null;
        F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        return;
      }
      F.setCoreStatus(`desconectado (reintento en ${S.core.retry / 1000} s)`, false);
      S.core.timer = setTimeout(() => F.connectCore(cleanUrl, effectiveToken), S.core.retry);
      S.core.retry = Math.min(S.core.retry * 2, 30_000);
    };
  }

  Object.assign(F, { sendCoreMessage, createQuickTask, applySystemSnapshotData, applyNotificationsSnapshotData, fetchSystemSnapshot, sanitizeWsUrl, buildWsUrl: sanitizeWsUrl, connectCore });
})(typeof window !== "undefined" ? window : globalThis);
