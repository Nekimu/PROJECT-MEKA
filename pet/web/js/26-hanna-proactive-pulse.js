/* MEKA · Hanna Proactive Pulse & Check */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function parseRadarHourMinuteMs(eventTimeStr, baseMs = Date.now()) {
    const m = String(eventTimeStr || "").trim().match(/^(\d{1,2})[:.](\d{2})/);
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (!Number.isFinite(hh) || hh < 0 || hh > 23 || !Number.isFinite(mm) || mm < 0 || mm > 59) {
      return null;
    }
    const d = new Date(baseMs);
    d.setHours(hh, mm, 0, 0);
    return d.getTime();
  }

  function evaluateHannaProactivePulse({ source = "heartbeat", nowMs = Date.now() } = {}) {
    if (
      S.focusActive ||
      S.pet.sleeping ||
      S.isAutoSleeping ||
      S.pendingConfirmId ||
      S.agentWorking ||
      S.activeWindowsContext === "meeting" ||
      S.activeWindowsContext === "gaming"
    ) {
      return { triggered: false, reason: "guard" };
    }

    // 1. Check pending tasks/reminders saved in DB Local / SQLite
    let nearestSoon = null;
    let firstOverdue = null;
    for (const task of S.pendingTasks) {
      if (!task || (task.status && task.status !== "pending")) continue;
      const tsSec = task.remind_at ?? task.due_at;
      if (tsSec == null || !Number.isFinite(Number(tsSec))) continue;
      const dueMs = Number(tsSec) * 1000;
      const diffMs = dueMs - nowMs;
      if (diffMs < -60_000 && !firstOverdue) {
        firstOverdue = { task, diffMs };
      } else if (diffMs >= 60_000 && diffMs <= 20 * 60_000) {
        if (!nearestSoon || diffMs < nearestSoon.diffMs) {
          nearestSoon = { task, diffMs };
        }
      }
    }
    if (nearestSoon) {
      const res = F.triggerSituationalProactivity("pending_due_soon", {
        taskId: nearestSoon.task.id,
        title: nearestSoon.task.title,
        minutesUntil: Math.max(1, Math.round(nearestSoon.diffMs / 60_000)),
        overdue: false,
      });
      if (res?.triggered) return res;
    } else if (firstOverdue) {
      const res = F.triggerSituationalProactivity("pending_due_soon", {
        taskId: firstOverdue.task.id,
        title: firstOverdue.task.title,
        overdue: true,
      });
      if (res?.triggered) return res;
    }

    // 2. Check Radar events for today/imminent start times, ending-soon, and session new alerts
    const todayKey = F.getLocalDateKey(nowMs);
    let endingSoonItem = null;
    let todayItem = null;

    for (const item of S.localRadarInbox) {
      if (!item || F.isRadarRecordExpiredForToday(item, todayKey)) continue;
      const kind = String(item.radarKind || "").toLowerCase();
      const badgeUpper = String(item.badge || "").toUpperCase();
      const isToday = kind === "today" || badgeUpper === "HOY" || item.startDate === todayKey;

      if (isToday && item.eventTime) {
        const startMs = F.parseRadarHourMinuteMs(item.eventTime, nowMs);
        if (startMs != null) {
          const deltaMs = startMs - nowMs;
          if (deltaMs > 0 && deltaMs <= 30 * 60_000) {
            const res = F.triggerSituationalProactivity("radar_upcoming_time", {
              title: item.title,
              category: item.app,
              eventTime: item.eventTime,
              minutesUntil: Math.max(1, Math.round(deltaMs / 60_000)),
            });
            if (res?.triggered) return res;
          }
        }
      }

      if (!endingSoonItem && (kind === "ending_soon" || badgeUpper.includes("ÚLTIMO") || badgeUpper.includes("SE VA PRONTO"))) {
        endingSoonItem = item;
      }
      if (!todayItem && isToday) {
        todayItem = item;
      }
    }

    if (endingSoonItem) {
      const res = F.triggerSituationalProactivity("radar_ending_soon", {
        title: endingSoonItem.title,
        category: endingSoonItem.app,
        badge: endingSoonItem.badge,
      });
      if (res?.triggered) return res;
    }

    if ((source === "radar_seed" || source === "session_return" || source === "startup") && todayItem) {
      const res = F.triggerSituationalProactivity("radar_today", {
        title: todayItem.title,
        category: todayItem.app,
        badge: todayItem.badge || "HOY",
      });
      if (res?.triggered) return res;
    }

    return { triggered: false, reason: "nothing_imminent" };
  }

  async function refreshProactiveTasks() {
    return F.fetchPendingTasks();
  }

  async function triggerProactiveCheck(opts = {}) {
    const silentIfEmpty = Boolean(opts && typeof opts === "object" && opts.silentIfEmpty);
    const cfg = F.coreHttpConfig();
    if (!cfg) {
      if (!silentIfEmpty) {
        F.say("Conéctate a MEKA Core para revisar tus pendientes ✨", {
          directToDock: true,
          dockTone: "idle",
          dockBadge: "✨ Pendientes",
          forceExpand: Boolean(S.pet.autoExpandEvents),
          pulseState: "thinking",
        });
      }
      return null;
    }
    try {
      const res = await fetch(`${cfg.baseUrl}/v1/proactive/check`, {
        method: "POST",
        headers: cfg.headers,
      });
      await F.fetchPendingTasks();
      const data = res.ok ? await res.json() : null;
      if (data?.nudge?.text) {
        if (!S.core.connected || silentIfEmpty) {
          F.showProactiveAlert({
            kind: data.nudge.kind || "nudge",
            taskId: null,
            title: data.nudge.text,
            kicker: "💡 Hanna Proactiva",
            icon: "✨",
            showTaskActions: false,
            skipPulse: true,
          });
          F.say(data.nudge.text, {
            duration: 7500,
            directToDock: true,
            dockTone: "nudge",
            dockBadge: "💡 Hanna",
            forceExpand: silentIfEmpty ? false : Boolean(S.pet.autoExpandEvents),
          });
        }
        return data;
      }
      if (silentIfEmpty && S.pendingTasks.length === 0) {
        return data;
      }
      if (!silentIfEmpty && S.notchExpanded && S.stageView !== "hero" && !F.isTaskQuickInputActive()) {
        F.setStageView("hero");
      }
      if (S.pendingTasks.length > 0) {
        const preview = S.pendingTasks.slice(0, 3).map((t) => t.title).join(", ");
        const extra = S.pendingTasks.length > 3 ? ` y ${S.pendingTasks.length - 3} más` : "";
        F.say(`Tienes ${S.pendingTasks.length} pendiente(s): ${preview}${extra}.`, {
          duration: 7000,
          forceExpand: silentIfEmpty ? false : Boolean(S.pet.autoExpandEvents),
          directToDock: true,
          dockTone: "reminder",
          dockBadge: "📌 Pendientes",
        });
      } else {
        F.say("No tienes pendientes ni recordatorios próximos ✅", {
          duration: 5000,
          forceExpand: Boolean(S.pet.autoExpandEvents),
          directToDock: true,
          dockTone: "idle",
          dockBadge: "✅ Al día",
        });
      }
      return data;
    } catch (err) {
      F.reportCoreFetchError("POST /v1/proactive/check", err);
      if (!silentIfEmpty) {
        F.say("No pude consultar tus pendientes ahora mismo.", {
          forceExpand: Boolean(S.pet.autoExpandEvents),
          directToDock: true,
          dockTone: "error",
          dockBadge: "⚠️ Sin conexión",
          pulseState: "error",
        });
      }
      return null;
    }
  }

  Object.assign(F, { parseRadarHourMinuteMs, evaluateHannaProactivePulse, refreshProactiveTasks, triggerProactiveCheck });
})(typeof window !== "undefined" ? window : globalThis);
