/* MEKA · Dark-Mode Minimalist SVG Icon Library & Brand/Event Detector (Assembler).
 * Combines `pet/web/js/icons/*.js` parts and attaches frozen `window.MEKA_ICONS`.
 */
(function (root) {
  "use strict";

  const parts = root.__MEKA_ICONS_PARTS__ || {};
  const BRAND_ICONS = Object.freeze(parts.BRAND_ICONS || {});
  const SETTINGS_ICONS = parts.SETTINGS_ICONS || Object.freeze({});
  const MOOD_ICONS = parts.MOOD_ICONS || Object.freeze({});
  const UI_ICONS = parts.UI_ICONS || Object.freeze({});
  const PARTICLE_ICONS = parts.PARTICLE_ICONS || Object.freeze({});
  const PARTICLE_EMOJI_ALIASES = parts.PARTICLE_EMOJI_ALIASES || Object.freeze({});
  const MEDIA_ATTACHMENT_ICONS = parts.MEDIA_ATTACHMENT_ICONS || Object.freeze({});
  const {
    getBatteryIcon,
    cleanWindowsProcessLabel,
    buildCustomAppMonogramSpec,
    detectNotificationBrand,
  } = parts;

  const RE_DOCK_BATTERY_LOW =
    /(?:ahorro\s*de\s*(?:energ[ií]a|bater[ií]a)|bater[ií]a\s*baja|battery\s*(?:low|saver)|power\s*saver)/i;
  const RE_DOCK_BATTERY = /(?:energ[ií]a\s*y\s*bater[ií]a|\bbater[ií]a\b|\bbattery\b|cargador)/i;
  const RE_DOCK_MUTED = /(?:silenciado|\bmute\b)/i;
  const RE_DOCK_AUDIO = /(?:\baudio\b|\bvolumen\b|dispositivo\s+de\s+audio)/i;
  const RE_DOCK_USB = /\busb\b/i;
  const RE_DOCK_CAPTURE = /captura/i;
  const RE_DOCK_NET_OFF = /sin\s*conexi[oó]n/i;
  const RE_DOCK_NET_ON = /conexi[oó]n/i;
  const RE_DOCK_REMINDER = /recordatorio/i;
  const RE_DOCK_GENERIC_BADGE =
    /^(?:meka|aviso|alerta|autorizado|cancelado|expirado|sistema|notificaci[oó]n)$/i;

  function resolveParticleSpec(kind) {
    if (kind && typeof kind === "object" && kind.svg) {
      return {
        key: String(kind.brand || kind.key || "custom"),
        color: kind.color || "#c084fc",
        svg: kind.svg,
      };
    }
    const raw = String(kind || "").trim();
    if (!raw || raw === "z") return null;
    const key = PARTICLE_EMOJI_ALIASES[raw] || (PARTICLE_ICONS[raw] ? raw : null);
    if (key && PARTICLE_ICONS[key]) {
      return { key, ...PARTICLE_ICONS[key] };
    }
    if (BRAND_ICONS[raw]) {
      return {
        key: BRAND_ICONS[raw].brand || raw,
        color: BRAND_ICONS[raw].color || "#c084fc",
        svg: BRAND_ICONS[raw].svg,
      };
    }
    const detected = detectNotificationBrand(raw, "", "", "");
    if (detected && detected.brand && detected.brand !== "system" && detected.svg) {
      return {
        key: detected.brand,
        color: detected.color || "#c084fc",
        svg: detected.svg,
      };
    }
    return null;
  }

  function resolveDockBadgeIcon({
    badge = "",
    text = "",
    tone = "",
    brandKey = "",
    badgeSvg = "",
    badgeColor = "",
    speaker = "",
  } = {}) {
    if (badgeSvg) {
      return { svg: badgeSvg, color: badgeColor || (brandKey && BRAND_ICONS[brandKey]?.color) || "" };
    }
    if (brandKey && BRAND_ICONS[brandKey]) {
      return { svg: BRAND_ICONS[brandKey].svg, color: BRAND_ICONS[brandKey].color || "" };
    }
    const combined = `${String(badge || "")} ${String(text || "")}`.trim();
    if (RE_DOCK_BATTERY_LOW.test(combined)) {
      return { svg: BRAND_ICONS.battery_low.svg, color: BRAND_ICONS.battery_low.color };
    }
    if (RE_DOCK_BATTERY.test(combined)) {
      return { svg: BRAND_ICONS.battery.svg, color: BRAND_ICONS.battery.color };
    }
    if (RE_DOCK_MUTED.test(badge)) {
      return { svg: UI_ICONS.volumeMuted, color: "#94a3b8" };
    }
    if (RE_DOCK_AUDIO.test(badge)) {
      return { svg: BRAND_ICONS.audio_device.svg, color: BRAND_ICONS.audio_device.color };
    }
    if (RE_DOCK_USB.test(badge)) {
      return { svg: BRAND_ICONS.usb_device.svg, color: BRAND_ICONS.usb_device.color };
    }
    if (RE_DOCK_CAPTURE.test(badge)) {
      return { svg: BRAND_ICONS.snipping.svg, color: BRAND_ICONS.snipping.color };
    }
    if (RE_DOCK_NET_OFF.test(badge)) {
      return { svg: BRAND_ICONS.network_off.svg, color: BRAND_ICONS.network_off.color };
    }
    if (RE_DOCK_NET_ON.test(badge)) {
      return { svg: BRAND_ICONS.network.svg, color: BRAND_ICONS.network.color };
    }
    if (tone === "reminder" && RE_DOCK_REMINDER.test(badge)) {
      return { svg: UI_ICONS.clock, color: "#f472b6" };
    }
    if (tone === "working") {
      return { svg: UI_ICONS.cpu, color: "#38bdf8" };
    }
    if (tone === "error") {
      return { svg: PARTICLE_ICONS.alert.svg, color: "#f87171" };
    }
    const cleanBadge = String(badge || "").trim();
    const cleanSpeaker = String(speaker || "").trim();
    const isAvatarOrGenericBadge =
      !cleanBadge ||
      (cleanSpeaker && cleanBadge.toLowerCase() === cleanSpeaker.toLowerCase()) ||
      RE_DOCK_GENERIC_BADGE.test(cleanBadge);
    if (!isAvatarOrGenericBadge) {
      const detected = detectNotificationBrand(cleanBadge, text, "", "");
      if (detected && detected.brand !== "system" && detected.svg) {
        return { svg: detected.svg, color: detected.color || "" };
      }
    }
    return { svg: UI_ICONS.sparkleMini, color: "" };
  }

  function resolveContextAppIcon(mode, appName = "", title = "") {
    const m = String(mode || "").toLowerCase().trim();
    const appStr = String(appName || "").trim();
    const titleStr = String(title || "").trim();
    if (!m || m === "normal") {
      return null;
    }

    const cleanLabel = cleanWindowsProcessLabel(appStr);
    const detected = detectNotificationBrand(appStr, titleStr, "", "");
    if (detected && detected.brand && detected.brand !== "system" && detected.svg) {
      return {
        key: detected.brand,
        label: cleanLabel || detected.label || appStr || "Activo",
        svg: detected.svg,
        color: detected.color || "#38bdf8",
        secondary: detected.secondary || detected.color || "#0ea5e9",
        particle: PARTICLE_ICONS[detected.brand]
          ? detected.brand
          : { key: detected.brand, svg: detected.svg, color: detected.color || "#38bdf8" },
      };
    }

    if (m === "coding") {
      return {
        key: "focus",
        label: cleanLabel || appStr || "Enfoque activo",
        svg: UI_ICONS.focus,
        color: "#38bdf8",
        secondary: "#0ea5e9",
        particle: "focus",
      };
    }

    if (m === "gaming") {
      return {
        key: "gaming",
        label: cleanLabel || appStr || "Modo Gaming",
        svg: PARTICLE_ICONS.gamepad.svg,
        color: "#a855f7",
        secondary: "#ec4899",
        particle: "gamepad",
      };
    }

    if (m === "meeting") {
      return {
        key: "meeting",
        label: cleanLabel || appStr || "En reunión",
        svg: PARTICLE_ICONS.meeting.svg,
        color: "#38bdf8",
        secondary: "#818cf8",
        particle: "meeting",
      };
    }

    return null;
  }

  const API = Object.freeze({
    BRAND_ICONS,
    SETTINGS_ICONS,
    MOOD_ICONS,
    UI_ICONS,
    PARTICLE_ICONS,
    MEDIA_ATTACHMENT_ICONS,
    getBatteryIcon,
    cleanWindowsProcessLabel,
    buildCustomAppMonogramSpec,
    detectNotificationBrand,
    resolveParticleSpec,
    resolveDockBadgeIcon,
    resolveContextAppIcon,
  });

  root.MEKA_ICONS = API;
})(typeof window !== "undefined" ? window : globalThis);
