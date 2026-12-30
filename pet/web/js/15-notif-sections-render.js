/* MEKA · Notification Sections & Inbox Renderer */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function isRadarNotificationItem(item) {
    return Boolean(item && (item.isRadar || item.aumid === "meka.radar.novedades"));
  }

  function normalizeNotifSection(section) {
    const v = String(section || "").trim().toLowerCase();
    if (v === "tasks" || v === "pendientes") return "tasks";
    if (v === "radar") return "radar";
    return "system";
  }

  function normalizeNotifQuickFilter(raw) {
    const val = String(raw || "all").trim();
    if (val === "today" || val === "past") return val;
    if (val.startsWith("app:") && val.length > 4) return val;
    return "all";
  }

  function setNotifQuickFilter(nextFilter) {
    S.notifQuickFilter = normalizeNotifQuickFilter(nextFilter);
    S.notifStackIndex = 0;
    F.renderNotifInbox();
    F.requestExpandedHeightUpdate?.();
    return S.notifQuickFilter;
  }

  function renderNotifFilterBar(systemItems) {
    const bar = els.notifFilterBar || F.$("notifFilterBar");
    const hasItems = Array.isArray(systemItems) && systemItems.length > 0;
    if (!hasItems) {
      S.notifQuickFilter = "all";
    }
    if (!bar) return;
    const isSystem = S.notifSection === "system";
    if (!isSystem || !hasItems) {
      bar.hidden = true;
      bar.replaceChildren();
      return;
    }
    const todayKey = F.getLocalDateKey(Date.now());
    const todayCount = systemItems.filter((n) => !F.isPastDayNotif(n, todayKey)).length;
    const pastCount = systemItems.length - todayCount;
    const appCounts = new Map();
    for (const n of systemItems) {
      const app = String(n?.app || "").trim();
      if (app) appCounts.set(app, (appCounts.get(app) || 0) + 1);
    }
    const topApps = [...appCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([a]) => a);

    const pills = [
      { id: "all", label: `Todas (${systemItems.length})` },
      { id: "today", label: `Hoy (${todayCount})` },
    ];
    if (pastCount > 0) pills.push({ id: "past", label: `No vistas (${pastCount})` });
    if (appCounts.size >= 2) {
      for (const app of topApps) pills.push({ id: `app:${app}`, label: app });
    }

    let active = normalizeNotifQuickFilter(S.notifQuickFilter);
    if (!pills.some((p) => p.id === active)) {
      active = "all";
      S.notifQuickFilter = "all";
    }

    bar.replaceChildren();
    for (const p of pills) {
      const btn = document.createElement("button");
      btn.type = "button";
      const isAct = active === p.id;
      btn.className = `notif-filter-chip${isAct ? " is-active" : ""}`;
      btn.dataset.notifFilter = p.id;
      btn.setAttribute("aria-pressed", String(isAct));
      btn.textContent = p.label;
      btn.addEventListener("click", () => setNotifQuickFilter(p.id));
      bar.appendChild(btn);
    }
    bar.hidden = false;
  }

  function getDisplayedNotifInbox() {
    if (S.notifSection === "tasks") return [];
    let baseList = S.notifSection === "radar"
      ? S.notificationInbox.filter((n) => F.isRadarNotificationItem(n))
      : S.notificationInbox.filter((n) => !F.isRadarNotificationItem(n));
    if (S.notifSection === "system") {
      const filter = normalizeNotifQuickFilter(S.notifQuickFilter);
      const todayKey = F.getLocalDateKey(Date.now());
      if (filter === "today") {
        baseList = baseList.filter((n) => !F.isPastDayNotif(n, todayKey));
      } else if (filter === "past") {
        baseList = baseList.filter((n) => F.isPastDayNotif(n, todayKey));
      } else if (filter.startsWith("app:")) {
        const targetApp = filter.slice(4);
        baseList = baseList.filter((n) => String(n?.app || "").trim() === targetApp);
      }
    }
    return F.sortNotifItemsByRecency(baseList);
  }

  function triggerNotifSectionTransition() {
    const scrollEl = els.notifScrollArea || F.$("notifScrollArea");
    if (!scrollEl || !scrollEl.classList) return;
    if (S.notifSectionSwitchTimer) {
      clearTimeout(S.notifSectionSwitchTimer);
      S.notifSectionSwitchTimer = null;
    }
    const hadClass = Boolean(scrollEl.classList.contains?.("is-switching"));
    const applyClass = () => {
      scrollEl.classList?.add?.("is-switching");
      S.notifSectionSwitchTimer = setTimeout(() => {
        S.notifSectionSwitchTimer = null;
        scrollEl.classList?.remove?.("is-switching");
        if (S.notchExpanded) F.syncVisibleStacks();
      }, 220);
    };
    if (hadClass) {
      scrollEl.classList.remove("is-switching");
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => applyClass());
      } else {
        applyClass();
      }
    } else {
      applyClass();
    }
  }

  function syncNotifSectionUI() {
    const isRadar = S.notifSection === "radar";
    const isTasks = S.notifSection === "tasks";
    const isSystem = S.notifSection === "system";
    const card = els.stageNotifCard || F.$("stageNotifCard");
    if (card) {
      if (card.dataset) card.dataset.notifSection = S.notifSection;
      F.setAttrIfChanged(card, "data-notif-section", S.notifSection);
    }
    const sysBtn = els.notifSystemBtn || F.$("notifSystemBtn");
    if (sysBtn) {
      sysBtn.classList?.toggle?.("is-active", isSystem);
      F.setAttrIfChanged(sysBtn, "aria-pressed", String(isSystem));
      F.setAttrIfChanged(sysBtn, "aria-selected", String(isSystem));
    }
    const radarBtn = els.notifRadarBtn || F.$("notifRadarBtn");
    if (radarBtn) {
      radarBtn.classList?.toggle?.("is-active", isRadar);
      F.setAttrIfChanged(radarBtn, "aria-pressed", String(isRadar));
      F.setAttrIfChanged(radarBtn, "aria-selected", String(isRadar));
    }
    const tasksBtn = els.proactiveAskBtn || F.$("proactiveAskBtn");
    if (tasksBtn) {
      tasksBtn.classList?.toggle?.("is-active", isTasks);
      F.setAttrIfChanged(tasksBtn, "aria-pressed", String(isTasks));
      F.setAttrIfChanged(tasksBtn, "aria-selected", String(isTasks));
    }
    const radarBar = els.radarInboxBar || F.$("radarInboxBar");
    if (radarBar) {
      radarBar.hidden = !isRadar;
    }
    const quickForm = els.taskQuickForm || F.$("taskQuickForm");
    if (quickForm) {
      quickForm.hidden = !isTasks;
    }
    const tasksSec = els.proactiveTasksSection || F.$("proactiveTasksSection");
    if (tasksSec) {
      tasksSec.hidden = !isTasks;
    }
    const listEl = els.stageNotifList || F.$("stageNotifList");
    if (listEl) {
      listEl.hidden = isTasks;
    }
    const briefHeader = els.notifBriefHeader || F.$("notifBriefHeader");
    if (briefHeader && isTasks) {
      briefHeader.hidden = true;
    }
  }

  function setNotifSection(nextSection, { animate = true, switchToNotifs = false, refresh = true } = {}) {
    const normalized = F.normalizeNotifSection(nextSection);
    const changed = normalized !== S.notifSection;
    S.notifSection = normalized;
    S.notifStackIndex = 0;

    if (switchToNotifs) {
      F.exitCompactNotifState();
      if (!S.notchExpanded) {
        F.setNotchExpanded(true, { view: "notifs", silent: true });
      } else {
        F.setStageView("notifs");
      }
    }

    F.syncNotifSectionUI();
    F.renderPendingTasks();
    F.renderNotifInbox();
    F.syncVisibleStacks();

    if (animate && changed) {
      F.triggerNotifSectionTransition();
    }

    if (refresh && S.notifSection === "tasks") {
      void F.refreshProactiveTasks();
    }

    F.requestExpandedHeightUpdate();
    return S.notifSection;
  }

  function setRadarFilterOnly(enabled, { switchToNotifs = false } = {}) {
    return F.setNotifSection(enabled ? "radar" : "system", { animate: true, switchToNotifs });
  }

  function createOrUpdateNotifDivider(existingEl, kind, labelText, isHidden) {
    const divider = existingEl || document.createElement("div");
    divider.className = "notif-day-divider";
    F.setAttrIfChanged(divider, "role", "separator");
    F.setAttrIfChanged(divider, "data-notif-divider", kind);
    F.setTextIfChanged(divider, labelText);
    divider.hidden = Boolean(isHidden);
    return divider;
  }

  function renderNotifInbox({ dir = null } = {}) {
    F.syncNotifSectionUI();
    const isTasks = S.notifSection === "tasks";
    const isRadar = S.notifSection === "radar";
    const totalCount = S.notificationInbox.length;
    const systemItems = S.notificationInbox.filter((n) => !F.isRadarNotificationItem(n));
    renderNotifFilterBar(systemItems);
    const displayedInbox = F.getDisplayedNotifInbox();
    const count = displayedInbox.length;

    if (els.notifCountBadge) {
      const badgeCount = isRadar ? count : totalCount;
      F.setTextIfChanged(els.notifCountBadge, String(badgeCount));
      els.notifCountBadge.hidden = badgeCount === 0 || isTasks;
    }
    if (els.notifClearAllBtn) {
      els.notifClearAllBtn.hidden = count === 0 || isTasks;
    }

    const notifBriefHeader = els.notifBriefHeader || F.$("notifBriefHeader");
    const notifStackCounter = els.notifStackCounter || F.$("notifStackCounter");
    const notifStackModeBtn = els.notifStackModeBtn || F.$("notifStackModeBtn");
    const listEl = els.stageNotifList || F.$("stageNotifList");

    if (isTasks) {
      if (els.stageNotifEmpty) els.stageNotifEmpty.hidden = true;
      if (notifBriefHeader) notifBriefHeader.hidden = true;
      if (listEl) listEl.hidden = true;
      F.requestExpandedHeightUpdate();
      return;
    }

    if (els.stageNotifEmpty) {
      const emptyTextEl = els.stageNotifEmpty.querySelector?.(".notif-empty__text") ||
        els.stageNotifEmpty.children?.[1] ||
        null;
      if (emptyTextEl) {
        const activeFilter = normalizeNotifQuickFilter(S.notifQuickFilter);
        const sysEmptyMsg = activeFilter === "today"
          ? "Sin notificaciones de hoy"
          : (activeFilter === "past"
            ? "Sin notificaciones de días anteriores"
            : (activeFilter.startsWith("app:") ? `Sin notificaciones de ${activeFilter.slice(4)}` : "Sin notificaciones pendientes"));
        F.setTextIfChanged(
          emptyTextEl,
          isRadar
            ? "Sin novedades recientes en el Radar · Usa el acceso directo para abrir el Roadmap"
            : sysEmptyMsg
        );
      }
      let ctaWrap = els.stageNotifEmpty.querySelector?.(".notif-empty__actions");
      if (isRadar && count === 0 && typeof document !== "undefined") {
        if (!ctaWrap) {
          ctaWrap = document.createElement("div");
          ctaWrap.className = "notif-empty__actions";
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "notif-empty__cta";
          btn.textContent = "Abrir Roadmap";
          btn.addEventListener("click", () => F.$("radarExternalShortcutBtn")?.click?.());
          ctaWrap.appendChild(btn);
          els.stageNotifEmpty.appendChild(ctaWrap);
        }
        ctaWrap.hidden = false;
      } else if (ctaWrap) {
        ctaWrap.hidden = true;
      }
      els.stageNotifEmpty.hidden = count > 0;
    }

    if (!listEl) return;
    listEl.hidden = false;

    const inboxIdSet = new Set(displayedInbox.map((n) => String(n.id)));
    const existingMap = new Map();
    const existingDividerMap = new Map();
    const dismissingIds = new Set();
    const dismissingPreserveSet = new Set();

    for (const child of Array.from(listEl.children || [])) {
      const dividerKind = F.getAttrOrDataset(child, "data-notif-divider");
      if (dividerKind) {
        existingDividerMap.set(dividerKind, child);
        continue;
      }
      const nid = F.getAttrOrDataset(child, "data-notif-id");
      if (!nid) continue;
      if (child.classList?.contains?.("is-dismissing")) {
        if (inboxIdSet.has(nid)) {
          dismissingIds.add(Number(nid));
          dismissingPreserveSet.add(child);
        }
      } else {
        existingMap.set(nid, child);
      }
    }

    if (count === 0 && dismissingPreserveSet.size === 0) {
      S.notifStackIndex = 0;
      S.notifStackExpandedAll = false;
      listEl.classList.remove("is-stacked");
      listEl.removeAttribute("tabindex");
      F.clearStackContainer(listEl);
      if (notifBriefHeader) notifBriefHeader.hidden = true;
      if (notifStackCounter) F.setTextIfChanged(notifStackCounter, "1/1");
      if (notifStackModeBtn) {
        F.setTextIfChanged(notifStackModeBtn, "Ver todas");
        F.setAttrIfChanged(notifStackModeBtn, "aria-pressed", "false");
      }
      F.requestExpandedHeightUpdate();
      return;
    }

    const visibleNotifs = displayedInbox.filter((n) => !dismissingIds.has(Number(n.id)));
    const visibleCount = visibleNotifs.length;
    if (visibleCount <= 1) {
      S.notifStackIndex = 0;
      S.notifStackExpandedAll = false;
    } else {
      S.notifStackIndex = Math.max(0, Math.min(S.notifStackIndex, visibleCount - 1));
    }

    const wasStacked = Boolean(listEl.classList?.contains?.("is-stacked"));
    const isStacked =
      !S.notifStackExpandedAll &&
      (visibleCount > 1 || (wasStacked && visibleCount === 1 && dismissingPreserveSet.size > 0));
    listEl.classList.toggle("is-stacked", isStacked);
    if (isStacked) {
      F.setAttrIfChanged(listEl, "tabindex", "0");
    } else {
      F.setAttrIfChanged(listEl, "tabindex", null);
    }

    if (notifBriefHeader) {
      notifBriefHeader.hidden = visibleCount <= 1;
    }
    if (notifStackCounter) {
      const counterStr = visibleCount > 0
        ? (isStacked ? `${S.notifStackIndex + 1}/${visibleCount}` : `${visibleCount}/${visibleCount}`)
        : "0/0";
      F.setTextIfChanged(notifStackCounter, counterStr);
    }
    if (notifStackModeBtn) {
      F.setTextIfChanged(notifStackModeBtn, S.notifStackExpandedAll ? "Apilar" : "Ver todas");
      F.setAttrIfChanged(notifStackModeBtn, "aria-pressed", String(S.notifStackExpandedAll));
    }

    const todayDateKey = F.getLocalDateKey(Date.now());
    const hasTodayItems = visibleNotifs.some((n) => !F.isPastDayNotif(n, todayDateKey));
    const hasPastDayItems = visibleNotifs.some((n) => F.isPastDayNotif(n, todayDateKey));
    const orderedNodes = [];
    let insertedTodayDivider = false;
    let insertedPastDivider = false;

    visibleNotifs.forEach((notif, idx) => {
      const past = F.isPastDayNotif(notif, todayDateKey);
      if (!past && hasTodayItems && hasPastDayItems && !insertedTodayDivider) {
        insertedTodayDivider = true;
        orderedNodes.push(
          F.createOrUpdateNotifDivider(
            existingDividerMap.get("today") || null,
            "today",
            "Hoy · Esta sesión",
            isStacked
          )
        );
      }
      if (past && hasPastDayItems && !insertedPastDivider) {
        insertedPastDivider = true;
        orderedNodes.push(
          F.createOrUpdateNotifDivider(
            existingDividerMap.get("past") || null,
            "past",
            "Días anteriores · No vistas",
            isStacked
          )
        );
      }
      const pos = isStacked ? ((idx - S.notifStackIndex + visibleCount) % visibleCount) : 0;
      const existing = existingMap.get(String(notif.id)) || null;
      orderedNodes.push(F.createOrUpdateNotifCard(existing, notif, pos, idx, visibleCount, isStacked, dir));
    });

    F.reconcileStackOrder(listEl, orderedNodes, dismissingPreserveSet);

    if (isStacked) {
      F.setAttrIfChanged(listEl, "data-stack-count", String(visibleCount));
      F.syncStackContainerHeight(listEl, 64);
    } else {
      F.setAttrIfChanged(listEl, "data-stack-count", null);
      listEl.style?.removeProperty?.("--stack-card-h");
      F.requestExpandedHeightUpdate();
    }
  }

  function setNotifStackIndex(nextIdx, dir = null) {
    const len = F.getDisplayedNotifInbox().length;
    if (len === 0) {
      S.notifStackIndex = 0;
      return 0;
    }
    const prev = S.notifStackIndex;
    const numeric = Number(nextIdx);
    const target = Number.isFinite(numeric) ? ((Math.trunc(numeric) % len) + len) % len : 0;
    S.notifStackIndex = target;
    const resolvedDir = dir || (target !== prev ? (target > prev ? "next" : "prev") : null);
    F.renderNotifInbox({ dir: resolvedDir });
    return S.notifStackIndex;
  }

  Object.assign(F, { isRadarNotificationItem, normalizeNotifSection, normalizeNotifQuickFilter, setNotifQuickFilter, renderNotifFilterBar, getDisplayedNotifInbox, triggerNotifSectionTransition, syncNotifSectionUI, setNotifSection, setRadarFilterOnly, createOrUpdateNotifDivider, renderNotifInbox, setNotifStackIndex });
})(typeof window !== "undefined" ? window : globalThis);
