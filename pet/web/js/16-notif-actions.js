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

  function isUserAwayForNotifs() {
    return Boolean(!S.hostVisible || (typeof document !== "undefined" && document.hidden) || S.pet.sleeping || S.isAutoSleeping || S.awaySinceAt > 0);
  }

  function onNotification(notif) {
    if (!notif || notif.id == null) return;
    const id = Number(notif.id);
    if (!Number.isFinite(id)) return;
    const nowMs = Date.now();
    const app = notif.app || "Sistema";
    const aumid = notif.aumid || notif.app_id || "";
    const cleanTitle = F.stripNotificationUrls(notif.title || "");
    const cleanBody = F.stripNotificationUrls(notif.body || "");
    const receivedAt = F.resolveNotifReceivedAtMs(notif, nowMs);
    const fp = buildNotifContentFingerprint({ app, title: cleanTitle, body: cleanBody });
    const replacesId = notif.replaces != null && notif.replaces !== "" ? Number(notif.replaces) : null;
    const hasReplaces = replacesId !== null && Number.isFinite(replacesId);
    const isSilent = Boolean(notif.silent) || hasReplaces;

    // Contrato 1.15: reemplazo silencioso de una notificación existente (preserva hora original)
    if (hasReplaces && replacesId !== id) {
      S.seenNotificationIds.add(id);
      S.seenNotificationIds.add(replacesId);
      const target = S.notificationInbox.find((n) => Number(n.id) === replacesId);
      if (S.activeCompactNotif && !S.activeCompactNotif.isRadar && Number(S.activeCompactNotif.id) === replacesId) {
        S.activeCompactNotif.id = id;
        if (aumid) S.activeCompactNotif.aumid = aumid;
        S.activeCompactNotif.title = cleanTitle;
        S.activeCompactNotif.body = cleanBody;
        const cTitleEl = els.compactNotifTitle || F.$("compactNotifTitle");
        const cBodyEl = els.compactNotifBody || F.$("compactNotifBody");
        if (cTitleEl) {
          F.setTextIfChanged(cTitleEl, cleanTitle || (!cleanBody ? S.activeCompactNotif.appLabel || "Notificación" : ""));
          cTitleEl.hidden = !cleanTitle && Boolean(cleanBody);
        }
        if (cBodyEl) {
          const allowMedia = Boolean(F.isMessagingNotificationApp?.(app, aumid, S.activeCompactNotif.brand || ""));
          if (F.renderNotifBodyRich) F.renderNotifBodyRich(cBodyEl, cleanBody, { allowMediaIcons: allowMedia });
          else F.setTextIfChanged(cBodyEl, cleanBody);
          cBodyEl.hidden = !cleanBody;
        }
      }
      if (target) {
        target.id = id;
        target.app = app;
        if (aumid) target.aumid = aumid;
        target.title = cleanTitle;
        target.body = cleanBody;
        target.fp = fp || target.fp || "";
        if (els.stageNotifList) {
          for (const child of Array.from(els.stageNotifList.children || [])) {
            if (
              F.getAttrOrDataset(child, "data-notif-id") === String(replacesId) &&
              !child.classList?.contains?.("is-dismissing")
            ) {
              F.setAttrIfChanged(child, "data-notif-id", String(id));
              break;
            }
          }
        }
        F.renderNotifBrief();
        F.renderNotifInbox();
        return;
      }
      insertNotifSorted({
        id,
        app,
        aumid,
        title: cleanTitle,
        body: cleanBody,
        time: resolveNotifTimeSec(notif, receivedAt),
        receivedAt,
        fp,
      });
      F.renderNotifBrief();
      F.renderNotifInbox();
      return;
    }

    // Path A: misma ID ya presente en bandeja -> actualizar en sitio sin re-alertar
    let isContentUpdate = false;
    const existingIdx = S.notificationInbox.findIndex((n) => n.id === id);
    if (existingIdx !== -1) {
      const existing = S.notificationInbox[existingIdx];
      const existingFp = existing.fp || buildNotifContentFingerprint(existing);
      if (!fp || existingFp === fp || isSilent) {
        existing.app = app;
        if (aumid) existing.aumid = aumid;
        existing.title = cleanTitle;
        existing.body = cleanBody;
        existing.fp = fp || existingFp;
        S.seenNotificationIds.add(id);
        if (existingFp !== fp) {
          F.renderNotifBrief();
          F.renderNotifInbox();
        }
        return;
      }
      isContentUpdate = true;
      S.notificationInbox.splice(existingIdx, 1);
    }

    // Defensa por ID ya vista (evita re-alertar snapshots o eventos duplicados)
    if (!isContentUpdate && S.seenNotificationIds.has(id)) {
      return;
    }

    S.seenNotificationIds.add(id);
    const entry = {
      id,
      app,
      aumid,
      title: cleanTitle,
      body: cleanBody,
      time: resolveNotifTimeSec(notif, receivedAt),
      receivedAt,
      fp,
    };

    const staleAgeMs = C.STALE_NOTIF_SILENT_AGE_MS || 60_000;
    const isStale = (nowMs - receivedAt) > staleAgeMs;
    const awayNow = isUserAwayForNotifs();
    if (awayNow && !F.isRadarNotificationItem(notif) && !hasReplaces) {
      S.awayNotifIds?.add?.(id);
    }

    if (isSilent || isStale || awayNow) {
      insertNotifSorted(entry);
      F.renderNotifBrief();
      F.renderNotifInbox();
      return;
    }

    S.notificationInbox.unshift(entry);
    S.notifStackIndex = 0;
    F.renderNotifBrief();
    F.renderNotifInbox();

    // Living avatar alert reaction with squash & stretch + iluminación de marca en Dynamic Island
    F.triggerSquashAndStretch();
    const spec = F.getNotificationBrandSpec(
      notif.app,
      notif.detectTitle || notif.title,
      notif.detectBody || notif.body,
      notif.aumid || notif.app_id
    );
    const notifApp = window.MEKA_ICONS?.cleanWindowsProcessLabel?.(notif.app) || String(notif.app || "Notificación").trim();
    F.triggerTransientAvatarReaction({ actionText: notifApp, mood: "surprise", durationMs: 4800 });

    if (spec.brand === "battery" || spec.brand === "battery_low") {
      const batParticle = spec.brand === "battery_low" ? "batteryLow" : "battery";
      F.spawnParticles(batParticle, 4);
      F.spawnMiniParticles(batParticle, 2);
    } else if (spec?.svg) {
      F.spawnParticles({ key: spec.brand, svg: spec.svg, color: spec.color }, 3);
      F.spawnMiniParticles({ key: spec.brand, svg: spec.svg, color: spec.color }, 2);
    }

    // Separación estricta de canales: las notificaciones externas NO se copian a #agentMessageStack.
    if (!F.isRadarNotificationItem(notif)) {
      const burstNow = Date.now();
      if (burstNow - receivedAt <= 45_000) {
        S.recentNonRadarNotifTimes.push(Math.min(receivedAt, burstNow));
        while (S.recentNonRadarNotifTimes.length > 0 && burstNow - S.recentNonRadarNotifTimes[0] > 45_000) {
          S.recentNonRadarNotifTimes.shift();
        }
        if (S.recentNonRadarNotifTimes.length >= 3) {
          const nonRadarInboxCount = S.notificationInbox.filter((n) => !F.isRadarNotificationItem(n)).length;
          F.triggerSituationalProactivity("notif_burst", {
            count: Math.max(nonRadarInboxCount, S.recentNonRadarNotifTimes.length),
            burstCount: S.recentNonRadarNotifTimes.length,
          });
        }
      }
    }

    F.previewBrief("notif", 9000);

    const notifTime = typeof notif.time === "number" ? notif.time : Date.now() / 1000;
    if (F.canActivateCompactNotif()) {
      F.showCompactNotification({
        id,
        isRadar: false,
        url: "",
        aumid,
        appLabel: notifApp,
        title: cleanTitle,
        body: cleanBody,
        time: notifTime,
        brand: String(spec.brand || "system"),
        svg: String(spec.svg || ""),
        color: String(spec.color || "#38bdf8"),
        mood: S.agentWorking ? "working" : "happy",
      });
    } else if (!S.notchExpanded) {
      F.triggerIslandSubtlePulse("surprise", notifApp, {
        pulseKey: "notif",
        brandColor: spec.color,
        iconSvg: spec.svg || "",
        particleKind: spec.svg ? { key: spec.brand, svg: spec.svg, color: spec.color } : null,
      });
    }
    F.syncIslandIllumination({ animate: true });
  }

  function onNotificationRemoved(data) {
    if (!data || data.id == null) return;
    const id = Number(data.id);
    S.dismissingNotifIds?.delete?.(id);
    S.awayNotifIds?.delete?.(id);
    const idx = S.notificationInbox.findIndex((n) => n.id === id);
    if (idx !== -1) {
      S.notificationInbox.splice(idx, 1);
    }
    if (S.notificationInbox.length <= 1) {
      S.notifStackIndex = 0;
    } else {
      S.notifStackIndex = Math.min(S.notifStackIndex, S.notificationInbox.length - 1);
    }
    F.renderNotifBrief();
    F.renderNotifInbox();
    if (S.notificationInbox.length === 0 && S.activeBrief === "notif") {
      clearTimeout(S.briefPreviewTimer);
      F.setActiveBrief("avatar", { syncView: !(S.stageView === "notifs" && F.isTaskQuickInputActive()) });
    }
  }

  Object.assign(F, {
    buildNotifContentFingerprint,
    seedNotifInboxLedger,
    prefersReducedMotion,
    waitForExitAnimation,
    sendNotificationAction,
    openNotification,
    dismissNotification,
    clearAllNotifications,
    onNotification,
    onNotificationRemoved,
  });
})(typeof window !== "undefined" ? window : globalThis);
