/* MEKA · Task Reminders, Rendering & Core Sync */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function buildTaskReminderKey(id, remindSec) {
    return `${Number(id)}:${Math.round(Number(remindSec) || 0)}`;
  }

  function wasTaskReminderRecentlyFiredLocally(taskId, dueSec, nowMs = Date.now()) {
    if (taskId == null) return false;
    const key = dueSec != null ? F.buildTaskReminderKey(taskId, dueSec) : null;
    if (key && S.firedTaskReminderKeys.has(key)) return true;
    const lastIdAt = S.firedTaskReminderKeys.get(`id:${Number(taskId)}`);
    return Boolean(lastIdAt && nowMs - lastIdAt < 120_000);
  }

  function fireDueTaskReminder(task, remindSec) {
    if (!task) return;
    const nowMs = Date.now();
    const exactKey = F.buildTaskReminderKey(task.id, remindSec);
    if (S.firedTaskReminderKeys.has(exactKey)) return;
    S.firedTaskReminderKeys.set(exactKey, nowMs);
    S.firedTaskReminderKeys.set(`id:${Number(task.id)}`, nowMs);
    task.reminded_at = nowMs / 1000;
    void F.actOnLocalTaskStore(task.id, "reminded");

    const avatarName = F.getCleanAvatarName(F.skin());
    const whenText = F.formatTaskDue(task.due_at, task.remind_at, nowMs);
    const repeatLabel = task.repeat ? F.formatRepeatLabel?.(task.repeat) : "";
    const title = String(task.title || "Recordatorio pendiente").trim();
    const reminderText = `⏰ Te recuerdo: ${title}`;

    F.showProactiveAlert({
      kind: "reminder",
      taskId: task.id,
      title: `${title}${whenText !== "Sin fecha" ? ` · ${whenText}` : ""}`,
      kicker: repeatLabel ? `⏰ ${repeatLabel}` : `⏰ Recordatorio de ${avatarName}`,
      icon: "⏰",
      showTaskActions: Boolean(task.id),
      mood: "surprise",
      skipPulse: true,
    });
    F.say(reminderText, {
      duration: 7500,
      forceExpand: Boolean(S.pet.autoExpandEvents),
      directToDock: true,
      dockTone: "reminder",
      dockBadge: task.private
        ? (repeatLabel ? "🔒🔁 Recordatorio" : "🔒 Recordatorio")
        : (repeatLabel ? "🔁 Recordatorio" : "⏰ Recordatorio"),
      pulseState: "surprise",
      pulseText: title,
    });
    F.renderPendingTasks();
    F.schedulePendingTaskAlarm();
  }

  function schedulePendingTaskAlarm() {
    clearTimeout(S.taskAlarmTimer);
    S.taskAlarmTimer = null;
    const nowMs = Date.now();
    let earliestTask = null;
    let earliestMs = Infinity;

    for (const task of S.pendingTasks) {
      if (!task || (task.status && task.status !== "pending")) continue;
      if (task.reminded_at != null && Number.isFinite(Number(task.reminded_at))) continue;
      const rawSec = task.remind_at ?? task.due_at;
      if (rawSec == null || !Number.isFinite(Number(rawSec))) continue;
      const fireMs = Number(rawSec) * 1000;
      const key = F.buildTaskReminderKey(task.id, rawSec);
      if (S.firedTaskReminderKeys.has(key)) continue;
      if (fireMs < earliestMs) {
        earliestMs = fireMs;
        earliestTask = { task, rawSec: Number(rawSec) };
      }
    }

    if (!earliestTask) return;
    const delayMs = Math.max(0, earliestMs - nowMs);
    if (delayMs === 0 && (nowMs - earliestMs) <= 300_000) {
      F.fireDueTaskReminder(earliestTask.task, earliestTask.rawSec);
      return;
    }
    if (delayMs > 0) {
      const clampedDelay = Math.min(delayMs, 2_147_000_000);
      S.taskAlarmTimer = setTimeout(() => {
        S.taskAlarmTimer = null;
        if (clampedDelay < delayMs) {
          F.schedulePendingTaskAlarm();
          return;
        }
        F.fireDueTaskReminder(earliestTask.task, earliestTask.rawSec);
      }, clampedDelay);
    }
  }

  function formatTaskDue(dueAt, remindAt, nowMs = Date.now()) {
    const ts = remindAt ?? dueAt;
    if (!ts || !Number.isFinite(Number(ts))) return "Sin fecha";
    const ms = Number(ts) * 1000;
    const date = new Date(ms);
    if (isNaN(date.getTime())) return "Sin fecha";
    const now = new Date(nowMs);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const taskDayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const dayDiff = Math.round((taskDayStart - todayStart) / 86_400_000);
    const timeStr = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const diffMs = ms - nowMs;

    if (diffMs > 0 && diffMs < 60_000) {
      const secs = Math.max(1, Math.ceil(diffMs / 1000));
      return `⏰ en ${secs}s · ${timeStr}`;
    }
    if (diffMs >= 60_000 && diffMs < 3_600_000) {
      const mins = Math.max(1, Math.round(diffMs / 60_000));
      return `⏰ en ${mins}m · ${timeStr}`;
    }

    let label;
    if (dayDiff === 0) label = `Hoy ${timeStr}`;
    else if (dayDiff === 1) label = `Mañana ${timeStr}`;
    else if (dayDiff === -1) label = `Ayer ${timeStr}`;
    else {
      const dateStr = date.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
      label = `${dateStr} ${timeStr}`;
    }
    return ms < nowMs ? `Vencida · ${label}` : label;
  }

  function renderPendingTasks() {
    const count = S.pendingTasks.length;
    const isTasksSection = S.notifSection === "tasks";
    if (els.taskCountBadge) {
      els.taskCountBadge.textContent = String(count);
    }
    const tasksSec = els.proactiveTasksSection || F.$("proactiveTasksSection");
    if (tasksSec) {
      tasksSec.hidden = !isTasksSection;
    }
    const quickForm = els.taskQuickForm || F.$("taskQuickForm");
    if (quickForm) {
      quickForm.hidden = !isTasksSection;
    }
    if (els.stageNotifEmpty && isTasksSection) {
      els.stageNotifEmpty.hidden = true;
    }
    if (!els.stageTaskList) return;

    if (count === 0) {
      const emptyEl = document.createElement("div");
      emptyEl.className = "task-empty-msg";
      emptyEl.textContent = "Sin pendientes ni recordatorios";
      if (typeof els.stageTaskList.replaceChildren === "function") {
        els.stageTaskList.replaceChildren(emptyEl);
      } else {
        els.stageTaskList.textContent = "";
        els.stageTaskList.appendChild?.(emptyEl);
      }
      F.requestExpandedHeightUpdate();
      return;
    }

    const fragment = document.createDocumentFragment();
    const nowMs = Date.now();
    for (const task of S.pendingTasks) {
      const item = document.createElement("div");
      const dueTs = task.remind_at ?? task.due_at;
      const dueMs = dueTs ? Number(dueTs) * 1000 : null;
      const isOverdue = Boolean(dueMs && dueMs < nowMs);
      const isDueSoon = Boolean(dueMs && !isOverdue && (dueMs - nowMs) <= 20 * 60_000);
      const repeatLabel = task.repeat ? (F.formatRepeatLabel?.(task.repeat) || "") : "";
      const hasRepeat = Boolean(repeatLabel);
      const isRejected = Boolean(task.syncRejected);
      item.className = `task-item${isOverdue ? " is-overdue" : ""}${isDueSoon ? " is-due-soon" : ""}${hasRepeat ? " is-recurring" : ""}${isRejected ? " is-sync-rejected" : ""}`;
      item.setAttribute("role", "listitem");
      item.dataset.taskId = String(task.id);
      if (hasRepeat) item.dataset.recurring = "true";

      const info = document.createElement("div");
      info.className = "task-item__head";

      const titleEl = document.createElement("strong");
      titleEl.className = "task-item__title";
      titleEl.textContent = task.title || "Tarea pendiente";

      const metaEl = document.createElement("span");
      metaEl.className = "task-item__meta";
      const whenText = F.formatTaskDue(task.due_at, task.remind_at, nowMs);
      metaEl.textContent = task.private ? `🔒 ${whenText}` : whenText;

      info.append(titleEl, metaEl);

      let subEl = null;
      if (hasRepeat || isRejected) {
        subEl = document.createElement("div");
        subEl.className = "task-item__sub";
        if (hasRepeat) {
          const repEl = document.createElement("span");
          repEl.className = "task-item__repeat";
          repEl.textContent = repeatLabel;
          subEl.append(repEl);
        }
        if (isRejected) {
          const rejEl = document.createElement("span");
          rejEl.className = "task-item__sync-err";
          rejEl.title = task.syncError || "Rechazada por el servidor (422)";
          rejEl.textContent = "⚠️ No sincronizada";
          subEl.append(rejEl);
        }
      }

      const actions = document.createElement("div");
      actions.className = "task-item__actions";

      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "task-btn task-btn--done";
      doneBtn.dataset.taskAction = "done";
      doneBtn.dataset.taskId = String(task.id);
      doneBtn.title = hasRepeat ? "Completar esta vez (reprograma la siguiente)" : "Marcar como hecha";
      doneBtn.setAttribute("aria-label", hasRepeat ? `Completar esta vez ${task.title || "tarea"}` : `Completar ${task.title || "tarea"}`);
      doneBtn.textContent = "✓";

      const snoozeBtn = document.createElement("button");
      snoozeBtn.type = "button";
      snoozeBtn.className = "task-btn task-btn--snooze";
      snoozeBtn.dataset.taskAction = "snooze";
      snoozeBtn.dataset.taskId = String(task.id);
      snoozeBtn.dataset.minutes = "10";
      snoozeBtn.title = "Posponer 10 minutos";
      snoozeBtn.setAttribute("aria-label", `Posponer ${task.title || "tarea"} 10 minutos`);
      snoozeBtn.textContent = "💤 10m";

      const snoozeHourBtn = document.createElement("button");
      snoozeHourBtn.type = "button";
      snoozeHourBtn.className = "task-btn task-btn--snooze";
      snoozeHourBtn.dataset.taskAction = "snooze";
      snoozeHourBtn.dataset.taskId = String(task.id);
      snoozeHourBtn.dataset.minutes = "60";
      snoozeHourBtn.title = "Posponer 1 hora";
      snoozeHourBtn.setAttribute("aria-label", `Posponer ${task.title || "tarea"} 1 hora`);
      snoozeHourBtn.textContent = "⏰ 1h";

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = hasRepeat ? "task-btn task-btn--delete task-btn--end-series" : "task-btn task-btn--delete";
      deleteBtn.dataset.taskAction = "delete";
      deleteBtn.dataset.taskId = String(task.id);
      deleteBtn.title = hasRepeat ? "Terminar serie recurrente" : "Eliminar tarea";
      deleteBtn.setAttribute("aria-label", hasRepeat ? `Terminar serie recurrente: ${task.title || "tarea"}` : `Eliminar ${task.title || "tarea"}`);
      deleteBtn.textContent = hasRepeat ? "Terminar serie" : "✕";

      actions.append(doneBtn, snoozeBtn, snoozeHourBtn, deleteBtn);
      if (subEl) item.append(info, subEl, actions);
      else item.append(info, actions);
      fragment.append(item);
    }

    els.stageTaskList.replaceChildren(fragment);
    F.requestExpandedHeightUpdate();
  }

  async function syncOfflineLocalTasksToCore(cfg) {
    if (!cfg) return;
    if (S.tasksSyncPromise) return S.tasksSyncPromise;
    const run = (async () => {
      await F.replayPendingTaskTombstones(cfg);
      const localItems = await F.loadPendingTasksFromLocalStore();
      for (const item of localItems) {
        if (!item || item.synced_core || item.syncRejected || Number(item.id) > 0) continue;
        const repeatRule = item.repeat ? F.normalizeRepeatRule?.(item.repeat) : null;
        const body = repeatRule
          ? { title: item.title, repeat: repeatRule, private: Boolean(item.private), source: "pet" }
          : {
              title: item.title,
              ...(item.due_at != null ? { due_at: item.due_at } : {}),
              ...(item.remind_at != null ? { remind_at: item.remind_at } : {}),
              private: Boolean(item.private),
              source: "pet",
            };
        try {
          const res = await fetch(`${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks`, {
            method: "POST",
            headers: { ...cfg.headers, "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          if (res.status === 401) { F.handleCoreUnauthorized?.("Token inválido o ausente (401)"); break; }
          if (res.status === 422) {
            const detail = await F.extractCoreErrorDetail(res);
            await F.saveTaskToLocalStore({ ...item, syncRejected: true, syncError: detail, synced_core: false });
            F.logActivity?.("task.sync.rejected", `${item.title}: ${detail}`);
            F.updateAgentDock?.(`Tarea rechazada al sincronizar «${item.title}»: ${detail}`, { tone: "error", badge: "⚠️ Error (422)", animate: "update" });
            continue;
          }
          if (!res.ok) continue;
          const created = await res.json();
          const coreId = Number(created?.id);
          await F.actOnLocalTaskStore(item.id, "delete");
          if (Number.isFinite(coreId) && coreId > 0) await F.saveTaskToLocalStore({ ...created, core_id: coreId, synced_core: true });
        } catch (_) {}
      }
    })().finally(() => { if (S.tasksSyncPromise === run) S.tasksSyncPromise = null; });
    S.tasksSyncPromise = run;
    return run;
  }

  async function applyTasksSnapshotData(data) {
    const remainingTombstones = F.loadTaskTombstones?.() || {};
    const coreTasks = (Array.isArray(data?.tasks) ? data.tasks : [])
      .filter((ct) => {
        if (!ct || ct.id == null) return false;
        const t = remainingTombstones[String(Number(ct.id))];
        return !(t && (t.action === "delete" || (t.action === "done" && !ct.repeat)));
      })
      .map((ct) => {
        const t = remainingTombstones[String(Number(ct.id))];
        if (t?.action === "snooze" && Number.isFinite(Number(t.remind_at))) {
          return { ...ct, status: "pending", remind_at: Number(t.remind_at), reminded_at: null };
        }
        return ct;
      });
    const serverIds = new Set(coreTasks.map((ct) => Number(ct.id)).filter(Number.isFinite));
    const localBefore = await F.loadPendingTasksFromLocalStore();
    for (const lt of localBefore) {
      const cid = Number(lt?.core_id || lt?.id);
      if (lt && lt.synced_core && Number.isFinite(cid) && cid > 0 && !serverIds.has(cid)) {
        await F.actOnLocalTaskStore(cid, "delete");
      }
    }
    const offlinePending = localBefore.filter((t) => !t.synced_core && Number(t.id) < 0);
    for (const ct of coreTasks) await F.saveTaskToLocalStore({ ...ct, core_id: Number(ct.id), synced_core: true });
    S.pendingTasks = F.sortTasksByDue([...coreTasks, ...offlinePending]);
    F.renderPendingTasks();
    F.schedulePendingTaskAlarm();
    return S.pendingTasks;
  }

  async function fetchPendingTasks(wsUrlOverride, tokenOverride) {
    if (S.tasksFetchPromise) return S.tasksFetchPromise;
    const run = (async () => {
      const cfg = F.coreHttpConfig(wsUrlOverride, tokenOverride);
      const localItems = await F.loadPendingTasksFromLocalStore();
      const applyTasks = (list) => {
        S.pendingTasks = list;
        F.renderPendingTasks();
        F.schedulePendingTaskAlarm();
        return S.pendingTasks;
      };
      if (!cfg) return applyTasks(localItems);
      try {
        await F.syncOfflineLocalTasksToCore(cfg);
        const res = await fetch(`${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks?status=pending`, { headers: cfg.headers });
        if (res.status === 401) {
          F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
          return applyTasks(await F.loadPendingTasksFromLocalStore());
        }
        if (!res.ok) {
          console.warn(`[MEKA] GET /v1/users/${S.proactiveUser}/tasks respondió HTTP ${res.status}`);
          return (localItems.length > 0 && S.pendingTasks.length === 0) ? applyTasks(localItems) : S.pendingTasks;
        }
        return await applyTasksSnapshotData(await res.json());
      } catch (err) {
        F.reportCoreFetchError(`/v1/users/${S.proactiveUser}/tasks`, err);
        return applyTasks(await F.loadPendingTasksFromLocalStore());
      }
    })().finally(() => { if (S.tasksFetchPromise === run) S.tasksFetchPromise = null; });
    S.tasksFetchPromise = run;
    return run;
  }

  async function sendTaskAction(id, action, minutes) {
    if (id == null) return;
    const numId = Number(id);
    const existing = S.pendingTasks.find((t) => Number(t.id) === numId);
    const isRecurring = Boolean(existing?.repeat);
    const payload = { id: numId, action, ...(minutes ? { minutes: Number(minutes) } : {}) };
    F.logActivity("user.task", `${action}:${numId}`);
    await F.actOnLocalTaskStore(numId, action, minutes);

    if (numId < 0) {
      if (action === "delete" || (action === "done" && !isRecurring)) S.pendingTasks = S.pendingTasks.filter((t) => Number(t.id) !== numId);
      else if (action === "snooze" && existing) {
        existing.remind_at = Date.now() / 1000 + Math.max(1, Number(minutes) || 10) * 60;
        existing.reminded_at = null;
      }
      F.renderPendingTasks();
      F.schedulePendingTaskAlarm();
      return;
    }

    let sentViaWs = false;
    if (S.core.connected) {
      try { sentViaWs = Boolean(F.sendUserTask(payload)); } catch { sentViaWs = false; }
    }
    if (sentViaWs) { setTimeout(() => F.fetchPendingTasks(), 180); return; }

    let synced = false;
    let updatedTask = null;
    const cfg = F.coreHttpConfig();
    if (cfg) {
      try {
        const res = await fetch(`${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks/${encodeURIComponent(numId)}`, {
          method: "POST",
          headers: { ...cfg.headers, "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...(minutes ? { minutes: Number(minutes) } : {}) }),
        });
        if (res.status === 401) F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        else if (res.ok) { synced = true; F.clearTaskTombstone?.(numId); try { updatedTask = (await res.json())?.task || null; } catch (_) {} }
        else if (res.status === 404) { synced = true; F.clearTaskTombstone?.(numId); }
        else console.warn(`[MEKA] POST /v1/users/${S.proactiveUser}/tasks/${numId} respondió HTTP ${res.status}`);
      } catch (err) { F.reportCoreFetchError(`/v1/users/${S.proactiveUser}/tasks/${numId}`, err); }
    }

    if (!synced) {
      if (action === "done" || action === "delete") F.setTaskTombstone?.(numId, action);
      if (action === "delete" || (action === "done" && !isRecurring)) S.pendingTasks = S.pendingTasks.filter((t) => Number(t.id) !== numId);
      else if (action === "done" && isRecurring && existing) existing.reminded_at = Date.now() / 1000;
      else if (action === "snooze") {
        const snoozeMins = Math.max(1, Number(minutes) || 10);
        const absRemindAt = Date.now() / 1000 + snoozeMins * 60;
        F.setTaskTombstone?.(numId, "snooze", { remind_at: absRemindAt });
        if (existing) {
          existing.remind_at = absRemindAt;
          existing.reminded_at = null;
          existing.status = "pending";
        }
        S.firedTaskReminderKeys?.delete?.(`id:${numId}`);
        S.pendingTasks = F.sortTasksByDue(S.pendingTasks);
      }
      F.renderPendingTasks();
      F.schedulePendingTaskAlarm();
      return;
    }
    if (updatedTask && updatedTask.status === "pending" && action === "done") {
      S.pendingTasks = F.sortTasksByDue([...S.pendingTasks.filter((t) => Number(t.id) !== numId), updatedTask]);
      await F.saveTaskToLocalStore({ ...updatedTask, core_id: numId, synced_core: true });
      F.renderPendingTasks();
      F.schedulePendingTaskAlarm();
      return;
    }
    await F.fetchPendingTasks();
  }

  function handleTaskChangedEvent(d = {}) {
    const numId = d?.id != null ? Number(d.id) : NaN;
    const action = String(d?.action || "");
    const status = String(d?.status || "");
    const isSameAlert = S.activeProactiveAlert?.taskId != null && Number.isFinite(numId) && Number(S.activeProactiveAlert.taskId) === numId;
    if (isSameAlert && (status === "done" || action === "done" || action === "delete" || action === "deleted" || action === "snooze" || action === "snoozed")) {
      F.hideProactiveAlert();
    }
    if (Number.isFinite(numId)) {
      if (action === "done" && status === "pending") {
        const idx = S.pendingTasks.findIndex((t) => Number(t.id) === numId);
        if (idx !== -1) {
          const next = { ...S.pendingTasks[idx], status: "pending", reminded_at: null };
          if (d.due_at != null && Number.isFinite(Number(d.due_at))) {
            next.due_at = Number(d.due_at);
            next.remind_at = d.remind_at != null && Number.isFinite(Number(d.remind_at)) ? Number(d.remind_at) : next.due_at;
          }
          if (d.repeat) next.repeat = F.normalizeRepeatRule?.(d.repeat) || d.repeat;
          S.pendingTasks[idx] = next;
          S.pendingTasks = F.sortTasksByDue(S.pendingTasks);
          void F.saveTaskToLocalStore({ ...next, core_id: numId, synced_core: true });
          F.renderPendingTasks();
          F.schedulePendingTaskAlarm();
        }
      } else if ((action === "done" && status === "done") || action === "delete" || action === "deleted") {
        S.pendingTasks = S.pendingTasks.filter((t) => Number(t.id) !== numId);
        F.renderPendingTasks();
        F.schedulePendingTaskAlarm();
      }
    }
    F.fetchPendingTasks();
  }

  Object.assign(F, {
    buildTaskReminderKey, wasTaskReminderRecentlyFiredLocally, fireDueTaskReminder, schedulePendingTaskAlarm,
    formatTaskDue, renderPendingTasks, syncOfflineLocalTasksToCore,
    applyTasksSnapshotData, fetchPendingTasks, sendTaskAction, handleTaskChangedEvent,
  });
})(typeof window !== "undefined" ? window : globalThis);
