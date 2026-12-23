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
    const title = String(task.title || "Recordatorio pendiente").trim();
    const reminderText = `⏰ Te recuerdo: ${title}`;

    F.showProactiveAlert({
      kind: "reminder",
      taskId: task.id,
      title: `${title}${whenText !== "Sin fecha" ? ` · ${whenText}` : ""}`,
      kicker: `⏰ Recordatorio de ${avatarName}`,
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
      dockBadge: task.private ? "🔒 Recordatorio" : "⏰ Recordatorio",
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
        els.stageTaskList.innerHTML = "";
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
      item.className = `task-item${isOverdue ? " is-overdue" : ""}${isDueSoon ? " is-due-soon" : ""}`;
      item.setAttribute("role", "listitem");
      item.dataset.taskId = String(task.id);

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

      const actions = document.createElement("div");
      actions.className = "task-item__actions";

      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "task-btn task-btn--done";
      doneBtn.dataset.taskAction = "done";
      doneBtn.dataset.taskId = String(task.id);
      doneBtn.title = "Marcar como hecha";
      doneBtn.setAttribute("aria-label", `Completar ${task.title || "tarea"}`);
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

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "task-btn task-btn--delete";
      deleteBtn.dataset.taskAction = "delete";
      deleteBtn.dataset.taskId = String(task.id);
      deleteBtn.title = "Eliminar tarea";
      deleteBtn.setAttribute("aria-label", `Eliminar ${task.title || "tarea"}`);
      deleteBtn.textContent = "✕";

      actions.append(doneBtn, snoozeBtn, deleteBtn);
      item.append(info, actions);
      fragment.append(item);
    }

    els.stageTaskList.replaceChildren(fragment);
    F.requestExpandedHeightUpdate();
  }

  async function syncOfflineLocalTasksToCore(cfg) {
    if (!cfg) return;
    const localItems = await F.loadPendingTasksFromLocalStore();
    for (const item of localItems) {
      if (!item || item.synced_core || Number(item.id) > 0) continue;
      try {
        const res = await fetch(`${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks`, {
          method: "POST",
          headers: { ...cfg.headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            title: item.title,
            ...(item.due_at != null ? { due_at: item.due_at } : {}),
            ...(item.remind_at != null ? { remind_at: item.remind_at } : {}),
            private: Boolean(item.private),
            source: "pet",
          }),
        });
        if (!res.ok) continue;
        const created = await res.json();
        const coreId = Number(created?.id);
        await F.actOnLocalTaskStore(item.id, "delete");
        if (Number.isFinite(coreId) && coreId > 0) {
          await F.saveTaskToLocalStore({ ...created, core_id: coreId, synced_core: true });
        }
      } catch (_) {}
    }
  }

  async function fetchPendingTasks(wsUrlOverride, tokenOverride) {
    const cfg = F.coreHttpConfig(wsUrlOverride, tokenOverride);
    const localItems = await F.loadPendingTasksFromLocalStore();
    if (!cfg) {
      S.pendingTasks = localItems;
      F.renderPendingTasks();
      F.schedulePendingTaskAlarm();
      return S.pendingTasks;
    }
    try {
      await F.syncOfflineLocalTasksToCore(cfg);
      const res = await fetch(
        `${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks?status=pending`,
        { headers: cfg.headers }
      );
      if (!res.ok) {
        console.warn(`[MEKA] GET /v1/users/${S.proactiveUser}/tasks respondió HTTP ${res.status}`);
        if (localItems.length > 0 && S.pendingTasks.length === 0) {
          S.pendingTasks = localItems;
          F.renderPendingTasks();
          F.schedulePendingTaskAlarm();
        }
        return S.pendingTasks;
      }
      const data = await res.json();
      const coreTasks = Array.isArray(data?.tasks) ? data.tasks : [];
      const offlinePending = (await F.loadPendingTasksFromLocalStore()).filter((t) => !t.synced_core && Number(t.id) < 0);
      for (const ct of coreTasks) {
        if (ct && ct.id != null) {
          await F.saveTaskToLocalStore({ ...ct, core_id: Number(ct.id), synced_core: true });
        }
      }
      S.pendingTasks = [...coreTasks, ...offlinePending].sort((a, b) => {
        const ta = a.remind_at ?? a.due_at ?? Infinity;
        const tb = b.remind_at ?? b.due_at ?? Infinity;
        return ta - tb;
      });
      F.renderPendingTasks();
      F.schedulePendingTaskAlarm();
      return S.pendingTasks;
    } catch (err) {
      F.reportCoreFetchError(`/v1/users/${S.proactiveUser}/tasks`, err);
      S.pendingTasks = localItems;
      F.renderPendingTasks();
      F.schedulePendingTaskAlarm();
      return S.pendingTasks;
    }
  }

  async function sendTaskAction(id, action, minutes) {
    if (id == null) return;
    const numId = Number(id);
    const payload = {
      id: numId,
      action,
      ...(minutes ? { minutes: Number(minutes) } : {}),
    };
    F.logActivity("user.task", `${action}:${numId}`);
    await F.actOnLocalTaskStore(numId, action, minutes);

    if (numId < 0) {
      if (action === "done" || action === "delete") {
        S.pendingTasks = S.pendingTasks.filter((t) => Number(t.id) !== numId);
      } else if (action === "snooze") {
        const idx = S.pendingTasks.findIndex((t) => Number(t.id) === numId);
        if (idx !== -1) {
          const mins = Math.max(1, Number(minutes) || 10);
          S.pendingTasks[idx].remind_at = Date.now() / 1000 + mins * 60;
          S.pendingTasks[idx].reminded_at = null;
        }
      }
      F.renderPendingTasks();
      F.schedulePendingTaskAlarm();
      return;
    }

    let sentViaWs = false;
    if (S.core.connected) {
      try {
        F.sendUserTask(payload);
        sentViaWs = true;
      } catch {
        sentViaWs = false;
      }
    }

    if (!sentViaWs) {
      const cfg = F.coreHttpConfig();
      if (cfg) {
        try {
          const res = await fetch(
            `${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks/${encodeURIComponent(numId)}`,
            {
              method: "POST",
              headers: { ...cfg.headers, "Content-Type": "application/json" },
              body: JSON.stringify({
                action,
                ...(minutes ? { minutes: Number(minutes) } : {}),
              }),
            }
          );
          if (!res.ok) {
            console.warn(`[MEKA] POST /v1/users/${S.proactiveUser}/tasks/${numId} respondió HTTP ${res.status}`);
          }
        } catch (err) {
          F.reportCoreFetchError(`/v1/users/${S.proactiveUser}/tasks/${numId}`, err);
        }
      }
      await F.fetchPendingTasks();
    } else {
      setTimeout(() => {
        F.fetchPendingTasks();
      }, 180);
    }
  }

  Object.assign(F, { buildTaskReminderKey, wasTaskReminderRecentlyFiredLocally, fireDueTaskReminder, schedulePendingTaskAlarm, formatTaskDue, renderPendingTasks, syncOfflineLocalTasksToCore, fetchPendingTasks, sendTaskAction });
})(typeof window !== "undefined" ? window : globalThis);
