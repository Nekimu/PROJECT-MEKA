/* MEKA · Marquee Text & Notification Brand Detection */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function pinUserBrief(name) {
    clearTimeout(S.userPinnedBriefTimer);
    S.userPinnedBriefTimer = null;
    S.userPinnedBrief = name;
    if (name === "avatar") {
      S.userPinnedBriefTimer = setTimeout(() => {
        if (S.userPinnedBrief === "avatar") {
          S.userPinnedBrief = null;
        }
        S.userPinnedBriefTimer = null;
      }, 30_000);
    }
  }

  // Marquee horizontal text scrolling (One UI 9) & 360° continuous carousel — batched DOM reads before writes
  function applyMarqueeBatch(entries = []) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const prepared = [];
    // Pass 1 (Write reset): clear classes/props and set raw text across all elements
    for (const entry of entries) {
      const element = entry?.element;
      if (!element) continue;
      const options = entry.options || {};
      const wrapper = element.closest ? element.closest(".marquee-wrapper") : null;
      const is360 = Boolean(
        options.marquee360 ||
        element.id === "briefMediaTitle" ||
        element.classList.contains("marquee-360") ||
        (wrapper && wrapper.classList.contains("marquee-360")) ||
        element.dataset.marquee360 === "true"
      );

      let rawText = options.text;
      if (rawText !== undefined) {
        element.setAttribute("data-raw-text", rawText);
      } else {
        const firstSpan = element.querySelector(".marquee-item--primary");
        if (firstSpan) {
          rawText = element.getAttribute("data-raw-text") || firstSpan.textContent.trim();
        } else {
          rawText = element.textContent.trim() || element.getAttribute("data-raw-text") || "";
          element.setAttribute("data-raw-text", rawText);
        }
      }

      element.classList.remove("is-marquee", "is-marquee-360");
      if (wrapper) wrapper.classList.remove("is-marquee", "is-marquee-360");
      element.style.removeProperty("--marquee-scroll-x");
      element.style.removeProperty("--marquee-distance");
      element.style.removeProperty("--marquee-duration");
      element.textContent = rawText;

      prepared.push({ element, wrapper, is360, rawText, scrollWidth: 0, clientWidth: 0, span1: null, spanWidth: 0 });
    }
    if (prepared.length === 0) return;

    // Pass 2 (Batched Read): measure scrollWidth & clientWidth for every target in one pass
    for (const item of prepared) {
      item.scrollWidth = item.element.scrollWidth;
      item.clientWidth = item.wrapper ? item.wrapper.clientWidth : item.element.clientWidth;
    }

    // Pass 3 (Write spans/non-360 styles): mutate overflowing elements
    const pending360 = [];
    for (const item of prepared) {
      const { element, wrapper, is360, rawText, scrollWidth, clientWidth } = item;
      if (scrollWidth > clientWidth && clientWidth > 0) {
        if (is360) {
          const separator = "\u00A0\u00A0\u00A0\u00A0·\u00A0\u00A0\u00A0\u00A0";
          element.replaceChildren();
          const span1 = document.createElement("span");
          span1.className = "marquee-item marquee-item--primary";
          span1.textContent = rawText + separator;
          const span2 = document.createElement("span");
          span2.className = "marquee-item marquee-item--duplicate";
          span2.setAttribute("aria-hidden", "true");
          span2.textContent = rawText + separator;
          element.appendChild(span1);
          element.appendChild(span2);
          item.span1 = span1;
          pending360.push(item);
        } else {
          const distance = scrollWidth - clientWidth + 8;
          const duration = Math.max(4.0, Math.min(16.0, (distance / 22) + 3.0));
          element.style.setProperty("--marquee-scroll-x", `-${distance}px`);
          element.style.setProperty("--marquee-duration", `${duration.toFixed(1)}s`);
          element.classList.add("is-marquee");
          if (wrapper) wrapper.classList.add("is-marquee");
        }
      } else {
        element.textContent = rawText;
      }
    }

    // Pass 4 (Batched Read): read span1.offsetWidth for all 360 marquees in one pass
    for (const item of pending360) {
      item.spanWidth = item.span1.offsetWidth || item.scrollWidth;
    }

    // Pass 5 (Final Write): apply CSS vars and active classes for 360 marquees
    for (const item of pending360) {
      const { element, wrapper, spanWidth } = item;
      const duration = Math.max(5.0, Math.min(25.0, (spanWidth / 25) + 3.0));
      element.style.setProperty("--marquee-scroll-x", `-${spanWidth}px`);
      element.style.setProperty("--marquee-distance", `-${spanWidth}px`);
      element.style.setProperty("--marquee-duration", `${duration.toFixed(1)}s`);
      element.classList.add("is-marquee", "is-marquee-360");
      if (wrapper) wrapper.classList.add("is-marquee", "is-marquee-360");
    }
  }

  function checkAndApplyMarquee(element, options = {}) {
    if (!element) return;
    applyMarqueeBatch([{ element, options }]);
  }

  function updateAllMarquees() {
    if (S.springAnimId !== null) {
      S.pendingMarqueeRefresh = true;
      return;
    }
    if (S.marqueeRafId !== null) return;
    S.marqueeRafId = requestAnimationFrame(() => {
      S.marqueeRafId = null;
      if (S.springAnimId !== null) {
        S.pendingMarqueeRefresh = true;
        return;
      }
      const sk = F.skin();
      const cleanName = F.getCleanAvatarName(sk);
      const displayName = S.transientEventAction
        ? `${cleanName} · ${S.transientEventAction}`
        : cleanName;
      if (els.skinNameLabel) {
        els.skinNameLabel.classList.remove("is-marquee", "is-marquee-360");
        els.skinNameLabel.textContent = displayName;
        els.skinNameLabel.setAttribute("data-raw-text", displayName);
      }
      const moodSpec = F.computeMoodSpec();
      if (els.stateLabel) {
        F.setStateLabelContent(els.stateLabel, moodSpec.text, moodSpec.iconSvg, moodSpec.iconColor);
      }
      if (els.briefNotifSubtitle) {
        els.briefNotifSubtitle.hidden = true;
      }
      const batch = [];
      if (els.briefMediaTitle) {
        const singleLine = S.activeMedia && (S.activeMedia.title || S.activeMedia.artist)
          ? (S.activeMedia.artist ? `${S.activeMedia.title} · ${S.activeMedia.artist}` : S.activeMedia.title)
          : "Sin reproducción";
        batch.push({ element: els.briefMediaTitle, options: { marquee360: true, text: singleLine } });
      }
      if (els.briefNotifTitle) {
        const notifTitle = els.briefNotifTitle.getAttribute("data-raw-text") || els.briefNotifTitle.textContent;
        batch.push({ element: els.briefNotifTitle, options: { marquee360: true, text: notifTitle } });
      }
      if (els.mediaTitle) {
        const titleRaw = els.mediaTitle.getAttribute("data-raw-text") || els.mediaTitle.textContent;
        batch.push({ element: els.mediaTitle, options: { marquee360: true, text: titleRaw } });
      }
      if (els.mediaArtist) {
        const artistRaw = els.mediaArtist.getAttribute("data-raw-text") || els.mediaArtist.textContent;
        batch.push({ element: els.mediaArtist, options: { marquee360: true, text: artistRaw } });
      }
      applyMarqueeBatch(batch);
    });
  }

  C.BRAND_ICONS = {
    whatsapp: {
      brand: "whatsapp",
      color: "#25d366",
      emoji: "💬",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 11.5a8.5 8.5 0 0 1-12.56 7.46L4 20l1.08-3.82A8.5 8.5 0 1 1 20.5 11.5z"/><path d="M9.4 9.1c.25-.45.55-.46.82-.45.22.01.44.02.63.48.24.58.78 1.98.85 2.12.07.14.12.31.02.5-.1.19-.15.3-.3.47-.14.17-.3.37-.43.5-.14.14-.3.3-.13.59.17.29.74 1.22 1.6 1.98 1.1.98 2.02 1.29 2.31 1.43.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.64-.14.26.1 1.66.78 1.94.92.28.14.47.21.54.33.07.12.07.69-.17 1.36-.24.67-1.39 1.28-1.92 1.35-.49.07-1.12.1-1.8-.12-.42-.14-.96-.32-1.66-.62-2.92-1.26-4.82-4.21-4.97-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42z" fill="currentColor" stroke="none"/></svg>',
    },
    telegram: {
      brand: "telegram",
      color: "#38bdf8",
      emoji: "💬",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.2 4.4 2.8 11.7l6.1 2.2 2.4 6 3.1-3.6 4.7 3.5z"/><path d="M8.9 13.9 21.2 4.4"/></svg>',
    },
    discord: {
      brand: "discord",
      color: "#818cf8",
      emoji: "🎮",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 6.5a13 13 0 0 1 9 0l2 2.8a11 11 0 0 1 1 6.7l-3 1.5-1.3-1.7a9 9 0 0 1-6.4 0L7.5 17.5l-3-1.5a11 11 0 0 1 1-6.7z"/><circle cx="9.6" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="14.4" cy="12" r="1.1" fill="currentColor" stroke="none"/></svg>',
    },
    slack: {
      brand: "slack",
      color: "#c084fc",
      emoji: "💼",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="10" width="7" height="3" rx="1.5"/><rect x="14" y="11" width="7" height="3" rx="1.5"/><rect x="10" y="3" width="3" height="7" rx="1.5"/><rect x="11" y="14" width="3" height="7" rx="1.5"/></svg>',
    },
    teams: {
      brand: "teams",
      color: "#7b83eb",
      emoji: "👥",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="10.5" height="10.5" rx="2.2"/><path d="M6.4 10.3h3.7"/><path d="M8.25 10.3v4.4"/><circle cx="17.2" cy="8.5" r="2"/><path d="M15.5 13.5h3.5a2 2 0 0 1 2 2v1.6a2.8 2.8 0 0 1-2.8 2.8H16"/></svg>',
    },
    spotify: {
      brand: "spotify",
      color: "#1ed760",
      emoji: "🎵",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M7.8 9.6c2.9-.8 6.1-.5 8.7.7"/><path d="M8.5 12.6c2.3-.6 4.8-.4 6.9.6"/><path d="M9.3 15.5c1.7-.4 3.5-.3 5.1.4"/></svg>',
    },
    mail: {
      brand: "mail",
      color: "#fb7185",
      emoji: "📧",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg>',
    },
    security: {
      brand: "security",
      color: "#fbbf24",
      emoji: "🛡️",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v5.5c0 4.5 2.9 8.2 7 9.5 4.1-1.3 7-5 7-9.5V6z"/><path d="m9.5 12 1.8 1.8 3.4-3.6"/></svg>',
    },
    terminal: {
      brand: "terminal",
      color: "#e2e8f0",
      emoji: "⚙️",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m7.5 9.5 3 2.5-3 2.5"/><path d="M12.5 14.5h4"/></svg>',
    },
    calendar: {
      brand: "calendar",
      color: "#f472b6",
      emoji: "⏰",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6"/><path d="M9.5 3.5h5"/></svg>',
    },
    browser: {
      brand: "browser",
      color: "#60a5fa",
      emoji: "🌐",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M12 3a13 13 0 0 1 0 18 13 13 0 0 1 0-18z"/></svg>',
    },
    files: {
      brand: "files",
      color: "#a78bfa",
      emoji: "📁",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.4H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    },
    system: {
      brand: "system",
      color: "#38bdf8",
      emoji: "🔔",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    },
  };

  function getNotificationBrandSpec(app, title, body, aumid) {
    const detector = window.MEKA_ICONS?.detectNotificationBrand;
    if (typeof detector === "function") {
      const detected = detector(app, title, body, aumid);
      if (detected && detected.brand && detected.svg) {
        return detected;
      }
    }
    const raw = `${app || ""} ${aumid || ""} ${title || ""} ${body || ""}`.toLowerCase();
    if (!raw.trim()) return C.BRAND_ICONS.system;
    if (/(?:microsoft\s*teams|msteams|teams)/.test(raw)) return C.BRAND_ICONS.teams;
    if (/whatsapp/.test(raw)) return C.BRAND_ICONS.whatsapp;
    if (/(?:telegram|signal|mensajer[ií]a|chat|sms|message)/.test(raw)) return C.BRAND_ICONS.telegram;
    if (/discord/.test(raw)) return C.BRAND_ICONS.discord;
    if (/slack/.test(raw)) return C.BRAND_ICONS.slack;
    if (/(?:alerta|seguridad|firewall|defender|antivirus|security|threat|danger|warning)/.test(raw)) {
      return C.BRAND_ICONS.security;
    }
    if (/(?:powershell|terminal|cmd|git|code|vscode|sistema|windows update|windows|configuraci[oó]n|settings|system)/.test(raw)) {
      return C.BRAND_ICONS.terminal;
    }
    if (/(?:spotify|m[uú]sica|youtube music|sonido|audio|music)/.test(raw)) return C.BRAND_ICONS.spotify;
    if (/(?:outlook|gmail|correo|mail)/.test(raw)) return C.BRAND_ICONS.mail;
    if (/(?:calendario|calendar|reloj|alarma|alarm|clock|timer|temporizador)/.test(raw)) {
      return C.BRAND_ICONS.calendar;
    }
    if (/(?:edge|chrome|firefox|navegador|browser|safari|opera|brave)/.test(raw)) return C.BRAND_ICONS.browser;
    if (/(?:descargas?|download|archivos?|explorador|file)/.test(raw)) return C.BRAND_ICONS.files;
    return C.BRAND_ICONS.system;
  }

  // Dynamic notification emojis mapping
  function getNotificationEmoji(app, title, body, aumid) {
    const detected = window.MEKA_ICONS?.detectNotificationBrand?.(app, title, body, aumid);
    if (detected?.emoji) return detected.emoji;
    const raw = `${app || ""} ${aumid || ""} ${title || ""} ${body || ""}`.toLowerCase();
    if (!raw.trim()) return "🔔";

    // 1. WhatsApp, Telegram, Signal, Mensajería -> '💬'
    if (/(?:whatsapp|telegram|signal|mensajer[ií]a|chat|sms|message)/.test(raw)) {
      return "💬";
    }
    // 2. Discord -> '🎮'
    if (/discord/.test(raw)) {
      return "🎮";
    }
    // 2b. Slack, Teams -> '💼'
    if (/(?:slack|teams)/.test(raw)) {
      return "💼";
    }
    // 3. Alertas, Seguridad, Firewall, Defender -> '🛡️' (antes de Windows genérico)
    if (/(?:alerta|seguridad|firewall|defender|antivirus|security|threat|danger|warning)/.test(raw)) {
      return "🛡️";
    }
    // 4. Sistema, Windows, Windows Update, Configuración, PowerShell -> '⚙️'
    if (/(?:sistema|windows update|windows|configuraci[oó]n|powershell|terminal|cmd|settings|system)/.test(raw)) {
      return "⚙️";
    }
    // 5. Spotify, Música, YouTube Music, Sonido -> '🎵'
    if (/(?:spotify|m[uú]sica|youtube music|sonido|audio|music)/.test(raw)) {
      return "🎵";
    }
    // 6. Outlook, Gmail, Correo, Mail -> '📧'
    if (/(?:outlook|gmail|correo|mail)/.test(raw)) {
      return "📧";
    }
    // 7. Calendario -> '📅'
    if (/(?:calendario|calendar)/.test(raw)) {
      return "📅";
    }
    // 7b. Reloj, Alarma -> '⏰'
    if (/(?:reloj|alarma|alarm|clock|timer|temporizador)/.test(raw)) {
      return "⏰";
    }
    // 8. Edge, Chrome, Firefox, Navegador -> '🌐'
    if (/(?:edge|chrome|firefox|navegador|browser|safari|opera|brave)/.test(raw)) {
      return "🌐";
    }
    // 9. Descargas, Archivo, Explorador -> '📁'
    if (/(?:descargas?|download|archivos?|explorador|file)/.test(raw)) {
      return "📁";
    }

    // 10. Fallback -> '🔔'
    return "🔔";
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  Object.assign(F, { pinUserBrief, applyMarqueeBatch, checkAndApplyMarquee, updateAllMarquees, getNotificationBrandSpec, getNotificationEmoji, escapeHtml });
})(typeof window !== "undefined" ? window : globalThis);
