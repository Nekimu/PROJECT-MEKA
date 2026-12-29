/* MEKA · Notification Actions & Core Event Handlers */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function buildNotifContentFingerprint(notif) {
    if (!notif || typeof notif !== "object") return "";
    const norm = (v) =>
      String(F.stripNotificationUrls ? F.stripNotificationUrls(v || "") : (v || ""))
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    const app = norm(notif.app || "sistema");
    const title = norm(notif.title || "");
    const body = norm(notif.body || "");
    if (!title && !body) return "";
    return `${app}\u0000${title}\u0000${body}`;
  }

  function seedNotifInboxLedger(items = []) {
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      if (item.id != null) {
        const nid = Number(item.id);
        if (Number.isFinite(nid)) S.seenNotificationIds.add(nid);
      }
      if (!item.fp && !F.isRadarNotificationItem(item)) {
        item.fp = buildNotifContentFingerprint(item);
      }
    }
  }

  function prefersReducedMotion() {
    try {
      return Boolean(
        typeof root.matchMedia === "function" &&
        root.matchMedia("(prefers-reduced-motion: reduce)")?.matches
      );
    } catch (_) {
      return false;
    }
  }

  function waitForExitAnimation(el, fallbackMs, onDone) {
    let settled = false;
    let timerId = null;

    const cleanup = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (el && typeof el.removeEventListener === "function") {
        el.removeEventListener("animationend", onAnimEnd);
        el.removeEventListener("transitionend", onTransEnd);
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (typeof onDone === "function") onDone();
    };

    const onAnimEnd = (ev) => {
      if (ev && ev.target && ev.target !== el) return;
      finish();
    };

    const onTransEnd = (ev) => {
      if (ev && ev.target && ev.target !== el) return;
      const prop = ev?.propertyName;
      if (prop && prop !== "transform" && prop !== "opacity" && prop !== "translate") return;
      finish();
    };

    if (el && typeof el.addEventListener === "function") {
      el.addEventListener("animationend", onAnimEnd);
      el.addEventListener("transitionend", onTransEnd);
    }
    timerId = setTimeout(finish, Math.max(40, Number(fallbackMs) || 240));

    return () => {
      if (settled) return;
      settled = true;
      cleanup();
    };
  }

  function resolveNotifTimeSec(notif, receivedAtMs) {
    if (typeof notif?.time === "number" && Number.isFinite(notif.time) && notif.time > 0) {
      return notif.time;
    }
    return receivedAtMs / 1000;
  }

  function insertNotifSorted(entry) {
    S.notificationInbox.push(entry);
    if (typeof F.sortNotifItemsByRecency === "function") {
      const sorted = F.sortNotifItemsByRecency(S.notificationInbox);
      S.notificationInbox.length = 0;
      for (const x of sorted) S.notificationInbox.push(x);
    }
  }

  function sendNotificationAction(id, action) {
    if (id == null) return;
    const numId = Number(id);
    F.logActivity("notification.action", `${action}:${numId}`);
    if (S.core.connected) {
      F.sendUserNotification(numId, action);
      return;
    }
    const cfg = F.coreHttpConfig();
    if (!cfg) return;
    fetch(`${cfg.baseUrl}/v1/system/notifications/${encodeURIComponent(numId)}`, {
      method: "POST",
      headers: { ...cfg.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch((err) => F.reportCoreFetchError(`/v1/system/notifications/${numId}`, err));
  }

  function openNotification(id) {
    if (id == null) return;
    const numId = Number(id);
    const item = S.notificationInbox.find((n) => n.id === numId);
    if (F.isRadarNotificationItem(item)) {
      if (F.isFreeGamesCategory(item.category) && F.extractAllowedStoreHost(item.url)) {
        void F.openRadarUrl(item.url, { category: item.category });
        return;
      }
      F.setNotifSection("radar", { switchToNotifs: true });
      return;
    }
    F.sendNotificationAction(id, "open");
  }

  function dismissNotification(id, { cardEl = null, immediate = false } = {}) {
    if (id == null) return;
    const numId = Number(id);
    if (!Number.isFinite(numId)) return;

    const dismissingSet = (S.dismissingNotifIds ||= new Set());
    if (dismissingSet.has(numId)) return;
    S.awayNotifIds?.delete?.(numId);

    let itemEl = cardEl || null;
    if (!itemEl && els.stageNotifList) {
      for (const child of Array.from(els.stageNotifList.children || [])) {
        if (F.getAttrOrDataset(child, "data-notif-id") === String(numId)) {
          itemEl = child;
          break;
        }
      }
    }
    if (itemEl?.classList?.contains?.("is-dismissing")) return;

    const item = S.notificationInbox.find((n) => n.id === numId);
    if (F.isRadarNotificationItem(item)) {
      F.markRadarItemDismissed(item);
    } else if (numId >= 0) {
      F.sendNotificationAction(numId, "dismiss");
    }

    const reduced = prefersReducedMotion();
    const docHidden = typeof document !== "undefined" && Boolean(document.hidden);
    const listHidden = !els.stageNotifList || Boolean(els.stageNotifList.hidden);
    if (immediate || reduced || docHidden || !itemEl || listHidden) {
      F.onNotificationRemoved({ id: numId });
      return;
    }

    dismissingSet.add(numId);
    itemEl.classList?.add?.("is-dismissing");
    F.setAttrIfChanged?.(itemEl, "data-dismissing", "true");
    const dismissBtn = itemEl.querySelector?.(".notif-card__item-dismiss");
    if (dismissBtn) dismissBtn.disabled = true;

    if (els.stageNotifList.classList?.contains?.("is-stacked")) {
      F.renderNotifInbox();
    }

    waitForExitAnimation(itemEl, 240, () => {
      dismissingSet.delete(numId);
      const active = typeof document !== "undefined" ? document.activeElement : null;
      const hadFocus = Boolean(active && itemEl.contains?.(active));
      F.onNotificationRemoved({ id: numId });
      if (hadFocus) {
        const nextFocus = els.stageNotifList?.querySelector?.(".notif-item button, .notif-item") || els.notifSystemBtn || els.stageNotifEmpty;
        nextFocus?.focus?.();
      }
    });
  }

  function clearAllNotifications() {
    if (S.clearingAllNotifs || S.notificationInbox.length === 0) return;
    const keepNotifViewAtStart = S.stageView === "notifs" && F.isTaskQuickInputActive();
    const itemsSnapshot = S.notificationInbox.slice();
    const commitBackendDismiss = () => {
      S.pendingClearUndoTimer = null;
      for (const item of itemsSnapshot) {
        if (F.isRadarNotificationItem(item)) F.markRadarItemDismissed(item);
        else if (Number(item?.id) >= 0) F.sendNotificationAction(item.id, "dismiss");
      }
    };

    const finalize = () => {
      S.clearingAllNotifs = false;
      S.dismissingNotifIds?.clear?.();
      S.notificationInbox.length = 0;
      S.notifStackIndex = 0;
      S.notifStackExpandedAll = false;
      F.renderNotifBrief();
      F.renderNotifInbox();
      if (S.activeBrief === "notif") {
        clearTimeout(S.briefPreviewTimer);
        F.setActiveBrief("avatar", { syncView: !(keepNotifViewAtStart || (S.stageView === "notifs" && F.isTaskQuickInputActive())) });
      }
      if (typeof F.showStageFeedbackToast === "function" && S.notchExpanded) {
        clearTimeout(S.pendingClearUndoTimer);
        S.pendingClearUndoTimer = setTimeout(commitBackendDismiss, 3500);
        F.showStageFeedbackToast(`Bandeja limpia (${itemsSnapshot.length})`, {
          durationMs: 3500, undoLabel: "Deshacer",
          onUndo: () => {
            clearTimeout(S.pendingClearUndoTimer); S.pendingClearUndoTimer = null;
            S.notificationInbox.push(...itemsSnapshot); F.renderNotifBrief(); F.renderNotifInbox();
          },
        });
      } else { commitBackendDismiss(); }
    };

    const visibleItems = els.stageNotifList
      ? Array.from(els.stageNotifList.children || []).filter((ch) => ch.classList?.contains?.("notif-item"))
      : [];
    const docHidden = typeof document !== "undefined" && Boolean(document.hidden);
    if (prefersReducedMotion() || docHidden || visibleItems.length === 0) {
      finalize();
      return;
    }

    S.clearingAllNotifs = true;
    for (const itemEl of visibleItems) {
      itemEl.classList?.add?.("is-dismissing");
      F.setAttrIfChanged?.(itemEl, "data-dismissing", "true");
    }
    waitForExitAnimation(visibleItems[0], 240, finalize);
  }

  Object.assign(F, {
    buildNotifContentFingerprint,
    seedNotifInboxLedger,
    prefersReducedMotion,
    waitForExitAnimation,
    resolveNotifTimeSec,
    insertNotifSorted,
    sendNotificationAction,
    openNotification,
    dismissNotification,
    clearAllNotifications,
  });
})(typeof window !== "undefined" ? window : globalThis);
