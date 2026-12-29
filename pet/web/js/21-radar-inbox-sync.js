/* MEKA · Radar Persistence & Native Sync */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function saveLocalRadarInbox() {
    try {
      if (S.localRadarInbox.length > C.RADAR_SESSION_MAX_ITEMS) {
        S.localRadarInbox.length = C.RADAR_SESSION_MAX_ITEMS;
      }
      const sess = F.getRadarSessionStorage();
      if (sess) {
        sess.setItem(C.RADAR_SESSION_STORAGE_KEY, JSON.stringify(S.localRadarInbox));
      }
    } catch (_) {}
  }

  function saveDismissedRadarIds() {
    try {
      const list = Array.from(S.dismissedRadarIds).slice(-250);
      localStorage.setItem(C.RADAR_DISMISSED_STORAGE_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function loadRadarPersistence() {
    S.dismissedRadarIds = new Set();
    try {
      localStorage.removeItem(C.RADAR_INBOX_STORAGE_KEY);
    } catch (_) {}
    try {
      const rawDismissed = localStorage.getItem(C.RADAR_DISMISSED_STORAGE_KEY);
      if (rawDismissed) {
        const parsed = JSON.parse(rawDismissed);
        if (Array.isArray(parsed)) {
          for (const k of parsed.slice(-250)) {
            const clean = String(k || "").trim().toLowerCase();
            if (clean) S.dismissedRadarIds.add(clean);
          }
        }
      }
    } catch (_) {}

    S.localRadarInbox = [];
    const todayKey = F.getLocalDateKey(Date.now());
    try {
      const sess = F.getRadarSessionStorage();
      const rawInbox = sess ? sess.getItem(C.RADAR_SESSION_STORAGE_KEY) : null;
      if (rawInbox) {
        const parsed = JSON.parse(rawInbox);
        if (Array.isArray(parsed)) {
          const seenKeys = new Set();
          for (const entry of parsed) {
            if (!entry || typeof entry !== "object") continue;
            if (F.isRadarRecordExpiredForToday(entry, todayKey)) continue;
            const { radarId, radarKey, titleKey } = F.getRadarIdentityKeys(entry);
            if (!radarKey && !titleKey) continue;
            if (F.isRadarItemDismissed(radarKey, titleKey)) continue;
            const dedupe = radarKey || `title:${titleKey}`;
            if (seenKeys.has(dedupe)) continue;
            seenKeys.add(dedupe);
            const numericId = typeof entry.id === "number" && Number.isFinite(entry.id) && entry.id < 0
              ? entry.id
              : F.hashRadarNotifId(radarKey || titleKey);
            const receivedAt = F.resolveNotifReceivedAtMs(entry, Date.now());
            S.localRadarInbox.push({
              id: numericId,
              isRadar: true,
              radarId,
              radarKey,
              radarKind: String(entry.radarKind || entry.kind || ""),
              badge: String(entry.badge || ""),
              startDate: String(entry.startDate || entry.start_date || ""),
              endDate: String(entry.endDate || entry.end_date || ""),
              eventTime: String(entry.eventTime || entry.event_time || ""),
              sessionLive: Boolean(entry.sessionLive),
              category: String(entry.category || "Radar de Novedades").trim() || "Radar de Novedades",
              url: F.sanitizeRadarUrl(entry.url, entry.category),
              app: String(entry.app || "Radar de Novedades").trim() || "Radar de Novedades",
              aumid: "meka.radar.novedades",
              title: String(entry.title || "Novedad en el Radar").trim() || "Novedad en el Radar",
              body: String(entry.body || ""),
              detectTitle: String(entry.detectTitle || entry.title || ""),
              detectBody: String(entry.detectBody || entry.body || ""),
              time: receivedAt / 1000,
              receivedAt,
            });
            if (S.localRadarInbox.length >= C.RADAR_SESSION_MAX_ITEMS) break;
          }
        }
      }
    } catch (_) {}
  }

  function markRadarItemDismissed(item) {
    if (!item) return;
    const { radarKey, titleKey, dismissKey } = F.getRadarIdentityKeys(item);
    if (radarKey) S.dismissedRadarIds.add(radarKey);
    if (dismissKey) S.dismissedRadarIds.add(dismissKey);
    F.saveDismissedRadarIds();

    S.localRadarInbox = S.localRadarInbox.filter((entry) => {
      const ek = F.getRadarIdentityKeys(entry);
      if (radarKey && ek.radarKey === radarKey) return false;
      if (titleKey && ek.titleKey === titleKey) return false;
      if (Number(entry?.id) === Number(item?.id)) return false;
      return true;
    });
    F.saveLocalRadarInbox();
  }

  function mergeLocalRadarIntoInbox() {
    const nonRadarItems = S.notificationInbox
      .filter((n) => n && !F.isRadarNotificationItem(n))
      .map((n) => F.ensureNotifTimestamps(n));
    const combinedRadar = [];
    const seenRadarDedupe = new Set();

    const todayKey = F.getLocalDateKey(Date.now());
    const considerRadar = (entry) => {
      if (!entry || typeof entry !== "object") return;
      if (F.isRadarRecordExpiredForToday(entry, todayKey)) return;
      const { radarId, radarKey, titleKey } = F.getRadarIdentityKeys(entry);
      if (!radarKey && !titleKey) return;
      if (F.isRadarItemDismissed(radarKey, titleKey)) return;
      const dedupe = radarKey || `title:${titleKey}`;
      if (seenRadarDedupe.has(dedupe)) return;
      seenRadarDedupe.add(dedupe);
      const numericId = typeof entry.id === "number" && Number.isFinite(entry.id) && entry.id < 0
        ? entry.id
        : F.hashRadarNotifId(radarKey || titleKey);
      const receivedAt = F.resolveNotifReceivedAtMs(entry, Date.now());
      combinedRadar.push({
        ...entry,
        id: numericId,
        isRadar: true,
        radarId: radarId || entry.radarId || "",
        radarKey,
        aumid: entry.aumid || "meka.radar.novedades",
        time: receivedAt / 1000,
        receivedAt,
      });
    };

    for (const item of S.localRadarInbox) {
      considerRadar(item);
      if (combinedRadar.length >= C.RADAR_SESSION_MAX_ITEMS) break;
    }
    for (const item of S.notificationInbox) {
      if (combinedRadar.length >= C.RADAR_SESSION_MAX_ITEMS) break;
      if (F.isRadarNotificationItem(item)) considerRadar(item);
    }

    const merged = F.sortNotifItemsByRecency([...combinedRadar, ...nonRadarItems]);

    S.notificationInbox.length = 0;
    for (const item of merged) {
      S.notificationInbox.push(item);
    }
    const displayedLen = F.getDisplayedNotifInbox().length;
    if (displayedLen <= 1) {
      S.notifStackIndex = 0;
    } else if (S.notifStackIndex >= displayedLen) {
      S.notifStackIndex = displayedLen - 1;
    }
  }

  function pushRadarAlertToInbox({
    radarId,
    app,
    title,
    displayBody,
    detectTitle,
    detectBody,
    aumid,
    url,
    time,
    startDate = "",
    endDate = "",
    eventTime = "",
    radarKind = "",
    badge = "",
    category = "",
    sessionLive = false,
    fromSeed = false,
    skipRender = false,
  }) {
    const cleanRadarId = String(radarId || "").trim();
    const radarKey = cleanRadarId.toLowerCase();
    const titleKey = String(title || "").trim().toLowerCase();
    if (!radarKey && !titleKey) return null;

    if (fromSeed && F.isRadarItemDismissed(radarKey, titleKey)) {
      return null;
    }
    const todayKey = F.getLocalDateKey(Date.now());
    const cleanStart = String(startDate || "").trim();
    const cleanEnd = String(endDate || "").trim();
    if (F.isRadarRecordExpiredForToday({ startDate: cleanStart, endDate: cleanEnd }, todayKey)) {
      return null;
    }
    if (!fromSeed) {
      if (radarKey && S.dismissedRadarIds.has(radarKey)) {
        S.dismissedRadarIds.delete(radarKey);
        F.saveDismissedRadarIds();
      }
      if (titleKey && S.dismissedRadarIds.has(`title:${titleKey}`)) {
        S.dismissedRadarIds.delete(`title:${titleKey}`);
        F.saveDismissedRadarIds();
      }
    }

    const matchEntry = (n) => {
      if (!n) return false;
      const nk = F.getRadarIdentityKeys(n);
      if (radarKey && nk.radarKey && nk.radarKey === radarKey) return true;
      return Boolean(titleKey && nk.titleKey && nk.titleKey === titleKey);
    };

    const localIdx = S.localRadarInbox.findIndex(matchEntry);
    const existingLocal = localIdx !== -1 ? S.localRadarInbox[localIdx] : null;
    let notifId = F.hashRadarNotifId(radarKey || titleKey || `${app}:${Date.now()}`);
    if (typeof existingLocal?.id === "number" && Number.isFinite(existingLocal.id) && existingLocal.id < 0) {
      notifId = existingLocal.id;
    }
    if (localIdx !== -1) {
      S.localRadarInbox.splice(localIdx, 1);
    }

    const resolvedReceivedAt = (time != null && time !== "")
      ? F.normalizeNotifTimestampMs(time, Date.now())
      : (fromSeed && existingLocal ? F.resolveNotifReceivedAtMs(existingLocal, Date.now()) : Date.now());

    const record = {
      id: notifId,
      isRadar: true,
      radarId: cleanRadarId,
      radarKey,
      radarKind: String(radarKind || existingLocal?.radarKind || ""),
      badge: String(badge || existingLocal?.badge || ""),
      startDate: cleanStart || String(existingLocal?.startDate || ""),
      endDate: cleanEnd || String(existingLocal?.endDate || ""),
      eventTime: String(eventTime || existingLocal?.eventTime || "").trim(),
      sessionLive: Boolean(sessionLive || existingLocal?.sessionLive || !fromSeed),
      category: F.cleanFreeGameText(category, 80) || String(existingLocal?.category || "Radar de Novedades"),
      url: F.sanitizeRadarUrl(url, category || existingLocal?.category),
      app: app || "Radar de Novedades",
      aumid: aumid || "meka.radar.novedades",
      title: title || "Novedad en el Radar",
      body: (fromSeed && existingLocal ? (displayBody || existingLocal.body || "") : (displayBody || "")),
      detectTitle: detectTitle || title || "",
      detectBody: detectBody || displayBody || "",
      time: resolvedReceivedAt / 1000,
      receivedAt: resolvedReceivedAt,
    };

    if (fromSeed && existingLocal) {
      S.localRadarInbox.push(record);
      S.localRadarInbox.sort((a, b) => F.resolveNotifReceivedAtMs(b, 0) - F.resolveNotifReceivedAtMs(a, 0));
    } else {
      S.localRadarInbox.unshift(record);
    }
    if (S.localRadarInbox.length > C.RADAR_SESSION_MAX_ITEMS) {
      S.localRadarInbox.length = C.RADAR_SESSION_MAX_ITEMS;
    }
    F.saveLocalRadarInbox();
    F.mergeLocalRadarIntoInbox();

    if (!skipRender) {
      if (!fromSeed) S.notifStackIndex = 0;
      F.renderNotifBrief();
      F.renderNotifInbox();
    }
    return record;
  }

  async function seedRadarRecentFromNative() {
    if (typeof window.mekaGetRadarRecent !== "function") return false;
    try {
      const raw = await Promise.resolve(window.mekaGetRadarRecent());
      const items = Array.isArray(raw)
        ? raw
        : (Array.isArray(raw?.items) ? raw.items : (Array.isArray(raw?.alerts) ? raw.alerts : []));
      const todayKey = F.getLocalDateKey(Date.now());
      S.localRadarInbox = S.localRadarInbox.filter((entry) => entry?.sessionLive && !F.isRadarRecordExpiredForToday(entry, todayKey));
      if (items.length === 0) {
        F.saveLocalRadarInbox();
        F.mergeLocalRadarIntoInbox();
        F.renderNotifBrief();
        F.renderNotifInbox();
        return false;
      }
      const baseNowSec = Date.now() / 1000;
      let addedOrUpdated = false;
      for (let i = 0; i < items.length && i < C.RADAR_INBOX_MAX_ITEMS; i += 1) {
        const p = items[i];
        if (!p || typeof p !== "object") continue;
        const startDate = String(p.start_date || p.startDate || "").trim();
        const endDate = String(p.end_date || p.endDate || "").trim();
        if (F.isRadarRecordExpiredForToday({ startDate, endDate }, todayKey)) continue;
        const rawTitle = String(p.title || "").trim();
        const title = F.stripNotificationUrls(rawTitle);
        const id = String(p.id || "").trim();
        if (!title && !id) continue;
        const app = F.stripNotificationUrls(p.app || "") || "Radar de Novedades";
        const rawSummary = String(p.summary || "").trim();
        const summary = F.stripNotificationUrls(rawSummary);
        const category = F.stripNotificationUrls(p.category || "") || "Radar de Novedades";
        const categoryKey = String(p.category_key || "").trim();
        const source = F.stripNotificationUrls(p.source || "");
        const franchise = String(p.franchise || "").trim();
        const tags = Array.isArray(p.tags)
          ? p.tags.map((t) => String(t || "").trim()).filter(Boolean)
          : [];
        const badge = String(p.badge || "").trim();
        const eventTime = String(p.event_time || p.eventTime || "").trim();
        const radarKind = String(p.kind || "").trim();
        const detectTitle = [rawTitle || title, franchise, source].filter(Boolean).join(" · ");
        const detectBody = [category, categoryKey, ...tags, rawSummary || summary].filter(Boolean).join(" · ");
        const displayBody = F.stripNotificationUrls(
          [badge, source || (category !== app ? category : ""), summary]
            .filter(Boolean)
            .join(" · ")
        );
        const rawSeedTime = p.receivedAt ?? p.created_at ?? p.timestamp ?? p.ts ?? p.time;
        const seeded = F.pushRadarAlertToInbox({
          radarId: id,
          app,
          title: title || "Novedad en el Radar",
          displayBody,
          detectTitle,
          detectBody,
          aumid: "meka.radar.novedades",
          url: "",
          time: rawSeedTime != null && rawSeedTime !== ""
            ? F.normalizeNotifTimestampMs(rawSeedTime, (baseNowSec - i * 0.01) * 1000)
            : (baseNowSec - i * 0.01) * 1000,
          startDate,
          endDate,
          eventTime,
          radarKind,
          badge,
          fromSeed: true,
          skipRender: true,
        });
        if (seeded) addedOrUpdated = true;
      }
      F.saveLocalRadarInbox();
      F.mergeLocalRadarIntoInbox();
      F.renderNotifBrief();
      F.renderNotifInbox();
      if (addedOrUpdated && typeof F.evaluateHannaProactivePulse === "function") {
        F.evaluateHannaProactivePulse({ source: "radar_seed" });
      }
      return addedOrUpdated;
    } catch (_) {
      return false;
    }
  }

  async function openRadarDashboard() {
    return F.runSafeUiAction("No pudimos abrir el Radar de Novedades en este momento.", async () => {
      if (typeof window.mekaOpenRadarDashboard === "function") {
        const res = await Promise.resolve(window.mekaOpenRadarDashboard());
        if (res === true || (res && typeof res === "object" && res.ok !== false)) {
          return { ok: true };
        }
        const safeFallback = F.sanitizeRadarUrl(
          (res && typeof res === "object" && res.url) || S.activeRadarAlert?.url || ""
        );
        if (safeFallback) {
          const opened = await F.openRadarUrl(safeFallback);
          if (opened) return { ok: true };
        }
        F.notifyFriendlyError(res?.message || "No encontramos el tablero HTML del Radar de Novedades en este equipo.");
        return { ok: false };
      }

      const fallbackUrl = F.sanitizeRadarUrl(S.activeRadarAlert?.url || "");
      if (fallbackUrl) {
        const opened = await F.openRadarUrl(fallbackUrl);
        if (opened) return { ok: true };
      }
      F.notifyFriendlyError("El tablero HTML del Radar de Novedades está disponible desde la app de escritorio.");
      return { ok: false };
    });
  }

  Object.assign(F, { saveLocalRadarInbox, saveDismissedRadarIds, loadRadarPersistence, markRadarItemDismissed, mergeLocalRadarIntoInbox, pushRadarAlertToInbox, seedRadarRecentFromNative, openRadarDashboard });
})(typeof window !== "undefined" ? window : globalThis);
