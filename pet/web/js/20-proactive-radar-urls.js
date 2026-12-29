/* MEKA · Proactive Alerts & Radar URL Sanitization */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function clearMomentaryExpansionTimer() {
    if (S.momentaryExpandTimer) {
      clearTimeout(S.momentaryExpandTimer);
      S.momentaryExpandTimer = null;
    }
  }

  function scheduleMomentaryCollapse(delayMs) {
    F.clearMomentaryExpansionTimer();
    S.momentaryExpandTimer = setTimeout(() => {
      S.momentaryExpandTimer = null;
      if (!S.wasCollapsedBeforeMomentary) return;
      if (F.isStageHovered() || !F.canAutoCollapse()) {
        return;
      }
      F.hideProactiveAlert();
      S.wasCollapsedBeforeMomentary = false;
      F.setNotchExpanded(false);
    }, delayMs);
  }

  function triggerMomentaryExpansion(targetView = "hero", durationMs = 8500) {
    if (F.isAnyStageInputActive()) return;
    F.clearMomentaryExpansionTimer();
    clearTimeout(S.notchCollapseTimer);
    clearTimeout(S.notchAutoExpandTimer);

    if (!S.notchExpanded) {
      S.wasCollapsedBeforeMomentary = true;
      F.setNotchExpanded(true, { view: targetView, silent: true });
    } else if (!S.skinsCardOpen && S.stageView !== targetView) {
      if (!(S.stageView === "notifs" && F.isTaskQuickInputActive())) {
        F.setStageView(targetView);
      }
    }

    if (S.wasCollapsedBeforeMomentary) {
      S.momentaryCollapseAt = Date.now() + durationMs;
      F.scheduleMomentaryCollapse(durationMs);
    }
  }

  function showProactiveAlert({
    kind = "nudge",
    taskId = null,
    title = "",
    kicker = "💡 Hanna Proactiva",
    icon = "✨",
    showTaskActions = false,
    mood = null,
    skipPulse = false,
    skipExpand = false,
  } = {}) {
    S.activeProactiveAlert = {
      kind,
      taskId: taskId != null ? Number(taskId) : null,
      title,
    };
    if (els.proactiveBanner) {
      els.proactiveBanner.dataset.kind = kind;
      els.proactiveBanner.hidden = false;
    }
    if (els.proactiveBannerIcon) {
      const uiIcons = window.MEKA_ICONS?.UI_ICONS;
      const alertSvg = kind === "reminder"
        ? uiIcons?.clock
        : (kind === "error" ? window.MEKA_ICONS?.PARTICLE_ICONS?.alert?.svg : uiIcons?.sparkleMini);
      if (alertSvg) {
        F.setSvgIcon(els.proactiveBannerIcon, alertSvg);
      } else {
        els.proactiveBannerIcon.textContent = icon || "!";
      }
    }
    if (els.proactiveBannerKicker) els.proactiveBannerKicker.textContent = kicker || "Hanna Proactiva";
    if (els.proactiveBannerTitle) els.proactiveBannerTitle.textContent = title || "";
    if (els.proactiveBannerActions) {
      els.proactiveBannerActions.hidden = !(showTaskActions && S.activeProactiveAlert.taskId != null);
    }

    const targetMood = mood || (kind === "reminder" ? "surprise" : (kind === "welcome" ? "greet" : "happy"));
    F.setState(targetMood);
    F.spawnParticles(targetMood === "surprise" ? "alert" : (targetMood === "greet" ? "wave" : "sparkle"), 4);
    if (!skipExpand && S.pet.autoExpandEvents && !S.focusActive && !S.notchExpanded) {
      F.triggerMomentaryExpansion("hero", 9000);
    } else if (!S.notchExpanded && !skipPulse) {
      F.triggerIslandSubtlePulse(targetMood, title);
    }
    F.requestExpandedHeightUpdate();
  }

  function hideProactiveAlert() {
    S.activeProactiveAlert = null;
    if (els.proactiveBanner) {
      els.proactiveBanner.hidden = true;
      delete els.proactiveBanner.dataset.kind;
    }
    F.requestExpandedHeightUpdate();
  }

  function sanitizeRadarColor(raw) {
    const val = String(raw || "").trim();
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(val)) return val;
    if (/^(?:rgb|hsl)a?\(\s*[0-9.,%\s+-]+\)$/i.test(val)) return val;
    if (/^[a-z]{3,20}$/i.test(val)) return val;
    return "#38bdf8";
  }

  function isFreeGamesCategory(category) {
    return String(category || "").trim().toLowerCase() === C.FREE_GAMES_CATEGORY;
  }

  function cleanFreeGameText(value, limit = 200) {
    return String(value ?? "")
      .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
      .trim()
      .slice(0, Math.max(1, Number(limit) || 200));
  }

  function sanitizeStoreUrl(raw) {
    if (typeof raw !== "string" || !raw || raw.length > 200 || /[\\@?#]/.test(raw)) return "";
    for (let i = 0; i < raw.length; i += 1) {
      const code = raw.charCodeAt(i);
      if (code < 0x21 || code > 0x7e) return "";
    }
    const m = /^https:\/\/([^/?#:@%]+)(?:\/|$)/i.exec(raw);
    if (!m) return "";
    try {
      const parsed = new URL(raw);
      if (parsed.protocol.toLowerCase() !== "https:") return "";
      if (parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) return "";
      const host = parsed.hostname.toLowerCase();
      if (!host || host.includes("xn--") || !C.ALLOWED_STORE_HOSTS.has(host) || m[1].toLowerCase() !== host) return "";
      if (parsed.pathname.split("/").some((seg) => seg === "..")) return "";
      return `https://${host}${raw.slice(8 + m[1].length)}`;
    } catch { return ""; }
  }

  function extractAllowedStoreHost(raw) {
    const clean = F.sanitizeStoreUrl(raw);
    if (!clean) return "";
    try { return new URL(clean).hostname.toLowerCase(); } catch { return ""; }
  }

  function sanitizeRadarUrl(raw, categoryOrOpts = "") {
    const category = typeof categoryOrOpts === "object" && categoryOrOpts !== null ? categoryOrOpts.category : categoryOrOpts;
    if (F.isFreeGamesCategory(category)) return F.sanitizeStoreUrl(typeof raw === "string" ? raw : String(raw || ""));
    const val = String(raw || "").trim();
    if (!val || /[\x00-\x1f\x7f]/.test(val) || /docs\.google\.com\/spreadsheets/i.test(val)) return "";
    try {
      const parsed = new URL(val);
      const proto = parsed.protocol.toLowerCase();
      if (parsed.username || parsed.password) return "";
      if (proto === "https:") {
        const host = parsed.hostname.toLowerCase();
        const path = (parsed.pathname || "").toLowerCase();
        if ((host === "docs.google.com" || host.endsWith(".docs.google.com")) && path.includes("/spreadsheets")) return "";
        return host ? val : "";
      }
      if (proto === "file:") {
        if (!/^file:\/\/\//i.test(val) || parsed.host || /\\|%5c|%2f|%2e%2e/i.test(val)) return "";
        const rawPathPart = val.slice("file://".length).split(/[?#]/)[0];
        if (/(?:^|\/)\.\.(?:\/|$)/.test(rawPathPart)) return "";
        let decodedPath = "";
        try { decodedPath = decodeURIComponent(parsed.pathname || ""); } catch { return ""; }
        if (decodedPath.startsWith("//") || decodedPath.includes("\\") || !/^\/[A-Za-z]:\//.test(decodedPath)) return "";
        if (decodedPath.split("/").some((seg) => seg === "..") || !/\.html?$/i.test(decodedPath) || /\/\.html?$/i.test(decodedPath)) return "";
        return val;
      }
    } catch { return ""; }
    return "";
  }

  function setRadarOpenButtonLabel(btn, text) {
    if (!btn) return;
    const labelSpan = btn.querySelector?.("span:last-child");
    if (labelSpan) F.setTextIfChanged(labelSpan, text);
    else F.setTextIfChanged(btn, text);
    btn.title = text;
    if (typeof btn.setAttribute === "function") btn.setAttribute("aria-label", text);
  }

  async function openRadarUrl(rawUrl, opts = {}) {
    const category = typeof opts === "string" ? opts : (opts?.category || "");
    const cleaned = F.sanitizeRadarUrl(rawUrl, category);
    if (!cleaned) return false;
    if (F.isFreeGamesCategory(category) && typeof window.openStoreUrl === "function") {
      try {
        const res = await window.openStoreUrl(cleaned);
        if (res && res.ok === false) { console.warn("[MEKA] openStoreUrl rechazó la URL:", res.message || cleaned); return false; }
        return true;
      } catch (err) { console.warn("[MEKA] Error al invocar openStoreUrl:", err); return false; }
    }
    if (typeof window.openExternalUrl === "function") {
      try {
        const res = await window.openExternalUrl(cleaned);
        if (res && res.ok === false) { console.warn("[MEKA] openExternalUrl rechazó la URL:", res.message || cleaned); return false; }
        return true;
      } catch (err) { console.warn("[MEKA] Error al invocar openExternalUrl:", err); return false; }
    }
    window.open(cleaned, "_blank", "noopener,noreferrer");
    return true;
  }

  function clearRadarAutoHideTimer() {
    if (S.radarAutoHideTimer) {
      clearTimeout(S.radarAutoHideTimer);
      S.radarAutoHideTimer = null;
    }
  }

  function scheduleRadarAutoHide(delayMs = C.RADAR_ALERT_AUTO_HIDE_MS) {
    F.clearRadarAutoHideTimer();
    if (!S.activeRadarAlert) return;
    const waitMs = Math.max(1000, Number(delayMs) || C.RADAR_ALERT_AUTO_HIDE_MS);
    if (S.radarBannerHovered || F.isStageHovered()) {
      S.radarRemainingMs = Math.max(2500, waitMs);
      S.radarAutoHideDeadline = 0;
      return;
    }
    S.radarRemainingMs = waitMs;
    S.radarAutoHideDeadline = Date.now() + waitMs;
    S.radarAutoHideTimer = setTimeout(() => {
      S.radarAutoHideTimer = null;
      if (!S.activeRadarAlert) return;
      if (S.radarBannerHovered || F.isStageHovered()) {
        S.radarRemainingMs = 2500;
        S.radarAutoHideDeadline = 0;
        return;
      }
      F.hideRadarAlert({ collapseIfMomentary: true });
    }, waitMs);
  }

  function pauseRadarAutoHide() {
    S.radarBannerHovered = true;
    if (S.radarAutoHideDeadline > Date.now()) {
      S.radarRemainingMs = Math.max(2500, S.radarAutoHideDeadline - Date.now());
    } else if (S.activeRadarAlert && S.radarRemainingMs <= 0) {
      S.radarRemainingMs = 2500;
    }
    S.radarAutoHideDeadline = 0;
    F.clearRadarAutoHideTimer();
  }

  function resumeRadarAutoHide() {
    S.radarBannerHovered = false;
    if (!S.activeRadarAlert) return;
    F.scheduleRadarAutoHide(S.radarRemainingMs > 0 ? S.radarRemainingMs : C.RADAR_ALERT_AUTO_HIDE_MS);
  }

  function hashRadarNotifId(seed) {
    const str = String(seed || "radar");
    let hash = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const positive = (hash >>> 0) % 2147483000;
    return -(positive + 1);
  }

  function getRadarIdentityKeys(item) {
    const rawId = typeof item?.radarId === "string" && item.radarId.trim()
      ? item.radarId
      : (typeof item?.radarKey === "string" && item.radarKey.trim()
        ? item.radarKey
        : (typeof item?.id === "string" ? item.id : ""));
    const radarId = String(rawId || "").trim();
    const radarKey = radarId.toLowerCase();
    const titleKey = String(item?.title || "").trim().toLowerCase();
    const dismissKey = radarKey || (titleKey ? `title:${titleKey}` : "");
    return { radarId, radarKey, titleKey, dismissKey };
  }

  function isRadarItemDismissed(radarKey, titleKey) {
    if (radarKey && S.dismissedRadarIds.has(radarKey)) return true;
    if (titleKey && S.dismissedRadarIds.has(`title:${titleKey}`)) return true;
    return false;
  }

  function getRadarSessionStorage() {
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage) return sessionStorage;
    } catch (_) {}
    return null;
  }

  function isRadarRecordExpiredForToday(entry, todayKey = F.getLocalDateKey(Date.now())) {
    if (!entry || typeof entry !== "object" || !todayKey) return false;
    const endDate = String(entry.endDate || entry.end_date || "").trim();
    const startDate = String(entry.startDate || entry.start_date || "").trim();
    if (endDate && endDate < todayKey) return true;
    if (!endDate && startDate && startDate < todayKey) return true;
    return false;
  }

  Object.assign(F, { clearMomentaryExpansionTimer, scheduleMomentaryCollapse, triggerMomentaryExpansion, showProactiveAlert, hideProactiveAlert, sanitizeRadarColor, isFreeGamesCategory, cleanFreeGameText, sanitizeStoreUrl, extractAllowedStoreHost, sanitizeRadarUrl, setRadarOpenButtonLabel, openRadarUrl, clearRadarAutoHideTimer, scheduleRadarAutoHide, pauseRadarAutoHide, resumeRadarAutoHide, hashRadarNotifId, getRadarIdentityKeys, isRadarItemDismissed, getRadarSessionStorage, isRadarRecordExpiredForToday });
})(typeof window !== "undefined" ? window : globalThis);
