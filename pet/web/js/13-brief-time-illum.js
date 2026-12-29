/* MEKA · Brief State, Timestamps & Island Illumination */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  C.STATE_ILLUM_PALETTES = {
    idle: ["#38bdf8", "#0284c7"],
    standby: ["#38bdf8", "#0284c7"],
    working: ["#0a84ff", "#38bdf8"],
    thinking: ["#38bdf8", "#64d2ff"],
    curious: ["#38bdf8", "#0ea5e9"],
    sleeping: ["#8b5cf6", "#6366f1"],
    yawn: ["#a78bfa", "#8b5cf6"],
    love: ["#fb7185", "#f43f5e"],
    happy: ["#ff375f", "#fb7185"],
    greet: ["#f472b6", "#ec4899"],
    shy: ["#f9a8d4", "#f472b6"],
    chill: ["#2dd4bf", "#06b6d4"],
    surprise: ["#fbbf24", "#f59e0b"],
    excited: ["#f59e0b", "#fbbf24"],
    celebrate: ["#ffd60a", "#f59e0b"],
    proud: ["#eab308", "#facc15"],
    dance: ["#38bdf8", "#ec4899"],
    eating: ["#ff9f0a", "#f97316"],
    charging: ["#4ade80", "#facc15"],
    gaming: ["#818cf8", "#c084fc"],
    focus: ["#38bdf8", "#0ea5e9"],
    sad: ["#64748b", "#475569"],
    sigh: ["#94a3b8", "#64748b"],
    dizzy: ["#f59e0b", "#94a3b8"],
    error: ["#ff453a", "#ef4444"],
  };
  C.SHORT_MONTHS_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

  function normalizeNotifTimestampMs(raw, fallbackMs = Date.now()) {
    if (raw == null || raw === "") return fallbackMs;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw > 1e11 ? Math.trunc(raw) : Math.trunc(raw * 1000);
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) return fallbackMs;
      const asNum = Number(trimmed);
      if (Number.isFinite(asNum) && asNum > 0) {
        return asNum > 1e11 ? Math.trunc(asNum) : Math.trunc(asNum * 1000);
      }
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.trunc(parsed);
      }
    }
    return fallbackMs;
  }

  function resolveNotifReceivedAtMs(item, fallbackMs = Date.now()) {
    if (!item || typeof item !== "object") return fallbackMs;
    const candidate = item.receivedAt ?? item.created_at ?? item.timestamp ?? item.ts ?? item.time;
    return F.normalizeNotifTimestampMs(candidate, fallbackMs);
  }

  function ensureNotifTimestamps(item, fallbackMs = Date.now()) {
    if (!item || typeof item !== "object") return item;
    const receivedAt = F.resolveNotifReceivedAtMs(item, fallbackMs);
    item.receivedAt = receivedAt;
    if (typeof item.time !== "number" || !Number.isFinite(item.time) || item.time <= 0) {
      item.time = receivedAt / 1000;
    }
    return item;
  }

  function getLocalDateKey(tsMs) {
    const ms = F.normalizeNotifTimestampMs(tsMs, NaN);
    if (!Number.isFinite(ms)) return "";
    const d = new Date(ms);
    if (isNaN(d.getTime())) return "";
    const yyyy = String(d.getFullYear());
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function isPastDayNotif(item, todayDateKey = F.getLocalDateKey(Date.now())) {
    const receivedAt = F.resolveNotifReceivedAtMs(item, NaN);
    const itemDateKey = F.getLocalDateKey(receivedAt);
    return Boolean(itemDateKey && todayDateKey && itemDateKey < todayDateKey);
  }

  function formatPastDayLabel(tsMs) {
    const ms = F.normalizeNotifTimestampMs(tsMs, NaN);
    if (!Number.isFinite(ms)) return "Anterior";
    const d = new Date(ms);
    if (isNaN(d.getTime())) return "Anterior";
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const itemDayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayDiff = Math.round((todayStart - itemDayStart) / 86_400_000);
    if (dayDiff === 1) return "Ayer";
    const dd = String(d.getDate()).padStart(2, "0");
    const mon = C.SHORT_MONTHS_ES[d.getMonth()] || "";
    return `${dd} ${mon}`.trim();
  }

  function sortNotifItemsByRecency(items, todayDateKey = F.getLocalDateKey(Date.now())) {
    const cmp = (a, b) => {
      const aPast = F.isPastDayNotif(a, todayDateKey) ? 1 : 0;
      const bPast = F.isPastDayNotif(b, todayDateKey) ? 1 : 0;
      if (aPast !== bPast) return aPast - bPast;
      return F.resolveNotifReceivedAtMs(b, 0) - F.resolveNotifReceivedAtMs(a, 0);
    };
    return typeof items.toSorted === "function" ? items.toSorted(cmp) : items.slice().sort(cmp);
  }

  function formatNotifTime(time) {
    if (!time) return "Ahora";
    const ts = F.normalizeNotifTimestampMs(time, Date.now());
    const date = new Date(ts);
    if (isNaN(date.getTime())) return "Ahora";
    const now = Date.now();
    const diffSec = Math.floor((now - date.getTime()) / 1000);
    if (diffSec < 45) return "Ahora";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function syncIslandIllumination({ animate = true } = {}) {
    if (!els.stage) return;

    let c1;
    let c2;
    if (S.activeBrief === "media") {
      if (S.activeMedia && (S.activeMedia.title || S.activeMedia.playing)) {
        [c1, c2] = S.activeMediaAccents;
      } else {
        [c1, c2] = ["#38bdf8", "#0284c7"];
      }
    } else if (S.activeBrief === "notif") {
      if (S.notificationInbox.length > 0) {
        const spec = F.getNotificationBrandSpec(
          S.notificationInbox[0].app,
          S.notificationInbox[0].detectTitle || S.notificationInbox[0].title,
          S.notificationInbox[0].detectBody || S.notificationInbox[0].body,
          S.notificationInbox[0].aumid
        );
        c1 = spec.color;
        c2 = spec.color;
        els.stage.style.setProperty("--notif-brand-color", spec.color);
      } else {
        [c1, c2] = ["#38bdf8", "#0284c7"];
        els.stage.style.setProperty("--notif-brand-color", "#38bdf8");
      }
    } else {
      [c1, c2] = C.STATE_ILLUM_PALETTES[S.current] || C.STATE_ILLUM_PALETTES.idle;
    }

    els.stage.setAttribute("data-active-brief", S.activeBrief);
    els.stage.style.setProperty("--island-illum-1", c1);
    els.stage.style.setProperty("--island-illum-2", c2);

    const signature = `${S.activeBrief}:${c1}:${c2}`;
    if (signature !== S.lastIllumSignature) {
      S.lastIllumSignature = signature;
      if (animate) {
        clearTimeout(S.illumTransitionTimer);
        if (els.stage.classList.contains("is-illum-transitioning")) {
          els.stage.classList.remove("is-illum-transitioning");
          void els.stage.offsetWidth;
        }
        els.stage.classList.add("is-illum-transitioning");
        S.illumTransitionTimer = setTimeout(() => {
          S.illumTransitionTimer = null;
          els.stage?.classList.remove("is-illum-transitioning");
        }, 840);
      }
    }
  }

  function setActiveBrief(name, { syncView = true, animate = true } = {}) {
    if (!C.BRIEFS.includes(name)) return;
    S.activeBrief = name;

    if (els.stage) {
      els.stage.setAttribute("data-active-brief", S.activeBrief);
    }
    if (els.skinBadge) {
      els.skinBadge.setAttribute("data-active-brief", S.activeBrief);
    }

    if (els.briefAvatar) {
      els.briefAvatar.classList.toggle("is-active", S.activeBrief === "avatar");
      els.briefAvatar.setAttribute("aria-hidden", String(S.activeBrief !== "avatar"));
    }
    if (els.briefMedia) {
      els.briefMedia.classList.toggle("is-active", S.activeBrief === "media");
      els.briefMedia.setAttribute("aria-hidden", String(S.activeBrief !== "media"));
    }
    if (els.briefNotif) {
      els.briefNotif.classList.toggle("is-active", S.activeBrief === "notif");
      els.briefNotif.setAttribute("aria-hidden", String(S.activeBrief !== "notif"));
    }

    if (els.briefDots) {
      const dots = els.briefDots.querySelectorAll("[data-brief-dot]");
      dots.forEach((dot) => {
        const isSelected = dot.dataset.briefDot === S.activeBrief;
        dot.classList.toggle("is-active", isSelected);
        dot.setAttribute("aria-selected", String(isSelected));
      });
    }

    // Sync expanded view with active brief solo en navegación directa del usuario
    const lockNotifView = S.stageView === "notifs" && F.isTaskQuickInputActive();
    if (syncView && S.notchExpanded && !S.skinsCardOpen && !S.wasCollapsedBeforeMomentary && !lockNotifView) {
      F.setStageView(F.briefToStageView(S.activeBrief));
    }

    F.syncIslandIllumination({ animate });
    F.updateAllMarquees();
    F.syncParticleTimers?.();
  }

  function stepBrief(direction) {
    const curIdx = C.BRIEFS.indexOf(S.activeBrief);
    const nextIdx = (curIdx + direction + C.BRIEFS.length) % C.BRIEFS.length;
    const next = C.BRIEFS[nextIdx];
    F.pinUserBrief(next);
    F.setActiveBrief(next);
  }

  function previewBrief(name, durationMs = 9000) {
    clearTimeout(S.briefPreviewTimer);
    const prevBrief = S.activeBrief;
    const shouldStayOnMedia = Boolean(S.activeMedia && S.activeMedia.playing && S.userPinnedBrief !== "avatar");
    const returnTarget = shouldStayOnMedia
      ? "media"
      : (prevBrief === name ? "avatar" : prevBrief);
    F.setActiveBrief(name, { syncView: false });
    S.briefPreviewTimer = setTimeout(() => {
      if (S.activeBrief === name) {
        const stillPlaying = Boolean(S.activeMedia && S.activeMedia.playing && S.userPinnedBrief !== "avatar");
        const nextTarget = stillPlaying ? "media" : returnTarget;
        F.setActiveBrief(nextTarget, { syncView: false });
      }
    }, durationMs);
  }

  function stripBidiControls(text) {
    return String(text ?? "")
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
      .replace(/[\u202f\u00a0]/g, " ");
  }

  function stripNotificationUrls(text) {
    let s = stripBidiControls(text);
    if (!s) return "";
    s = s
      .replace(/\(\s*(?:https?:\/\/|file:\/\/\/|www\.)[^\s)]+\s*\)/gi, " ")
      .replace(/\[\s*(?:https?:\/\/|file:\/\/\/|www\.)[^\s\]]+\s*\]/gi, " ")
      .replace(/(^|[^A-Za-z0-9_])(?:https?:\/\/|file:\/\/\/|www\.)\S+/gi, "$1")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/(?:[ \t]*[·•][ \t]*){2,}/g, " · ")
      .replace(/(?:[ \t]*[—–][ \t]*){2,}/g, " — ")
      .replace(/^[ \t]*(?:[·•—–|:,]|-(?!\d))+[ \t]*/g, "")
      .replace(/[ \t]*[:|·•—–,-]+[ \t]*$/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s*\n\s*\n+/g, "\n")
      .trim();
    return s;
  }

  function renderNotifBrief() {
    if (!els.briefNotif) return;
    const count = S.notificationInbox.length;
    let singleLine;
    if (count === 0) {
      singleLine = "Notificaciones · Al día";
      if (els.briefNotifTitle) {
        els.briefNotifTitle.textContent = singleLine;
        els.briefNotifTitle.setAttribute("data-raw-text", singleLine);
      }
      if (els.briefNotifSubtitle) {
        els.briefNotifSubtitle.textContent = "";
        els.briefNotifSubtitle.hidden = true;
      }
      if (els.briefNotifDot) {
        els.briefNotifDot.classList.remove("has-unread");
        els.briefNotifDot.removeAttribute("data-count");
      }
      els.briefNotif.removeAttribute("data-unread");
      els.briefNotif.removeAttribute("data-count");
      if (els.briefNotifBrand) {
        els.briefNotifBrand.replaceChildren();
        els.briefNotifBrand.hidden = true;
        els.briefNotifBrand.removeAttribute("data-brand");
        els.briefNotifBrand.style.removeProperty("--brand-color");
      }
      if (els.briefNotifEmoji) {
        els.briefNotifEmoji.textContent = "🔔";
        els.briefNotifEmoji.hidden = true;
      }
      if (els.briefNotifIcon) {
        els.briefNotifIcon.classList.remove("has-emoji", "has-brand");
        els.briefNotifIcon.removeAttribute("data-brand");
        els.briefNotifIcon.style.removeProperty("--brand-color");
      }
      if (els.stage) els.stage.style.removeProperty("--notif-brand-color");
      els.briefNotif.style.removeProperty("--notif-brand-color");
    } else {
      const latest = S.notificationInbox[0];
      const spec = F.getNotificationBrandSpec(
        latest.app,
        latest.detectTitle || latest.title,
        latest.detectBody || latest.body,
        latest.aumid
      );
      const app = String(latest.app || "Notificación").trim();
      const rawTitle = F.stripNotificationUrls(latest.title || "");
      const body = F.stripNotificationUrls(latest.body || "");
      const dedupTitle = rawTitle && rawTitle.toLowerCase() !== app.toLowerCase() ? rawTitle : "";
      singleLine = `${app} · ${dedupTitle || body || "Nueva notificación"}`;
      if (els.briefNotifTitle) {
        els.briefNotifTitle.textContent = singleLine;
        els.briefNotifTitle.setAttribute("data-raw-text", singleLine);
      }
      if (els.briefNotifSubtitle) {
        els.briefNotifSubtitle.textContent = "";
        els.briefNotifSubtitle.hidden = true;
      }
      if (els.briefNotifDot) {
        els.briefNotifDot.classList.add("has-unread");
        els.briefNotifDot.setAttribute("data-count", String(count));
      }
      els.briefNotif.setAttribute("data-unread", "true");
      els.briefNotif.setAttribute("data-count", String(count));
      if (els.briefNotifBrand) {
        F.setSvgIcon(els.briefNotifBrand, spec.svg);
        els.briefNotifBrand.dataset.brand = spec.brand;
        els.briefNotifBrand.style.setProperty("--brand-color", spec.color || "#38bdf8");
        els.briefNotifBrand.hidden = false;
      }
      if (els.briefNotifEmoji) {
        els.briefNotifEmoji.textContent = spec.emoji;
        els.briefNotifEmoji.hidden = true;
      }
      if (els.briefNotifIcon) {
        els.briefNotifIcon.dataset.brand = spec.brand;
        els.briefNotifIcon.style.setProperty("--brand-color", spec.color || "#38bdf8");
        els.briefNotifIcon.classList.remove("has-emoji");
        els.briefNotifIcon.classList.add("has-brand");
      }
      if (els.stage) els.stage.style.setProperty("--notif-brand-color", spec.color);
      els.briefNotif.style.setProperty("--notif-brand-color", spec.color);
    }
    if (els.notifCountBadge) {
      els.notifCountBadge.textContent = String(count);
      els.notifCountBadge.hidden = count === 0;
    }
    if (S.activeBrief === "notif") {
      F.syncIslandIllumination({ animate: true });
    }
    requestAnimationFrame(() => {
      if (els.briefNotifTitle) {
        F.checkAndApplyMarquee(els.briefNotifTitle, { marquee360: true, text: singleLine });
      }
    });
  }

  Object.assign(F, { normalizeNotifTimestampMs, resolveNotifReceivedAtMs, ensureNotifTimestamps, getLocalDateKey, isPastDayNotif, formatPastDayLabel, sortNotifItemsByRecency, formatNotifTime, syncIslandIllumination, setActiveBrief, stepBrief, previewBrief, stripBidiControls, stripNotificationUrls, renderNotifBrief });
})(typeof window !== "undefined" ? window : globalThis);
