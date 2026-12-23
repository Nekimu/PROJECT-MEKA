/* MEKA · Notification Card Builder */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  const MESSAGING_BRANDS = new Set(["whatsapp", "telegram", "discord", "teams", "slack", "messenger"]);
  const RE_MESSAGING_APP = /whatsapp|telegram|discord|teams|slack|messenger|signal|mensajes|messages/i;
  const RE_LEAD_MEDIA_EMOJI = /^(📷|📸|🖼️?|🎥|📹|🎬|🎤|🎙️?|🎧|🎵|🔊|📄|📃|📑|📎|💟|👾|📍|🗺️?|👤|📇|📊|📞|☎️?)\s*/u;
  const EMOJI_TO_MEDIA_KIND = {
    "📷": "photo", "📸": "photo", "🖼": "photo",
    "🎥": "video", "📹": "video", "🎬": "video",
    "🎤": "audio", "🎙": "audio", "🎧": "audio", "🎵": "audio", "🔊": "audio",
    "📎": "attachment",
    "📄": "document", "📃": "document", "📑": "document",
    "💟": "sticker", "👾": "sticker",
    "📍": "location", "🗺": "location",
    "👤": "contact", "📇": "contact",
    "📊": "poll",
    "📞": "call", "☎": "call",
  };
  const RE_MEDIA_KEYWORD = /^(?:(\d+)\s+)?(archivo\s+adjunto|archivos\s+adjuntos|adjuntos?|attachments?|attached\s+file|videollamada\s+perdida|llamada\s+de\s+voz\s+perdida|llamada\s+perdida|videollamada\s+entrante|llamada\s+entrante|missed\s+video\s+call|missed\s+voice\s+call|missed\s+call|incoming\s+video\s+call|incoming\s+call|mensaje\s+de\s+voz|nota\s+de\s+voz|voice\s+message|voice\s+note|audio\s+message|audio|ubicaci[óo]n\s+en\s+tiempo\s+real|ubicaci[óo]n\s+actual|ubicaci[óo]n|live\s+location|location|tarjeta\s+de\s+contacto|contacto|contact\s+card|contact|fotos?|im[áa]genes|imagen|photos?|images?|pictures?|v[íi]deos?|documentos?|archivos?|documents?|pdf|stickers?|pegatinas?|calcoman[íi]as?|gif|encuesta|poll)(?=$|[\s(·•—–:\-])/iu;
  const MEDIA_DEFAULT_LABELS = {
    photo: "Imagen", video: "Video", audio: "Audio", attachment: "Archivo adjunto",
    document: "Documento", sticker: "Sticker", gif: "GIF", location: "Ubicación",
    contact: "Contacto", poll: "Encuesta", call: "Llamada",
  };

  function isMessagingNotificationApp(app, aumid = "", brand = "") {
    if (String(aumid || "").toLowerCase() === "meka.radar.novedades") return false;
    if (MESSAGING_BRANDS.has(String(brand || "").toLowerCase())) return true;
    return RE_MESSAGING_APP.test(`${app || ""} ${aumid || ""}`);
  }

  function classifyMediaKeyword(keyword) {
    const k = String(keyword || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (/^(?:archivo\s+adjunto|archivos\s+adjuntos|adjuntos?|attachments?|attached\s+file)$/.test(k)) return "attachment";
    if (/llamada|call/.test(k)) return "call";
    if (/voz|voice|audio/.test(k)) return "audio";
    if (/ubicacion|location/.test(k)) return "location";
    if (/contacto|contact/.test(k)) return "contact";
    if (/foto|imagen|photo|image|picture/.test(k)) return "photo";
    if (/video/.test(k)) return "video";
    if (/documento|archivo|document|pdf/.test(k)) return "document";
    if (/sticker|pegatina|calcomania/.test(k)) return "sticker";
    if (k === "gif") return "gif";
    if (/encuesta|poll/.test(k)) return "poll";
    return null;
  }

  function matchNotifMediaToken(rawSegment, { allowEmojiPrefix = true } = {}) {
    let seg = (F.stripBidiControls ? F.stripBidiControls(rawSegment) : String(rawSegment ?? "")).trim();
    if (!seg) return null;
    let emojiKind = null;
    const emojiMatch = seg.match(RE_LEAD_MEDIA_EMOJI);
    if (emojiMatch) {
      const baseEmoji = emojiMatch[1].replace(/\ufe0f/g, "");
      emojiKind = EMOJI_TO_MEDIA_KIND[baseEmoji] || null;
      seg = seg.slice(emojiMatch[0].length).trim();
    }
    const kwMatch = seg.match(RE_MEDIA_KEYWORD);
    if (kwMatch) {
      const countPrefix = kwMatch[1] ? `${kwMatch[1]}×` : "";
      const rawKw = kwMatch[2];
      const kind = classifyMediaKeyword(rawKw);
      const rest = seg.slice(kwMatch[0].length).trim();
      let detail = "";
      let valid = false;
      if (!rest) {
        valid = true;
      } else if (/^\(([^)]{1,40})\)$/.test(rest)) {
        valid = true;
        detail = rest.slice(1, -1).trim();
      } else if (/^[·•—–:\-]\s*(.+)$/.test(rest)) {
        valid = true;
        detail = rest.replace(/^[·•—–:\-]\s*/, "").trim();
      } else if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(rest)) {
        valid = true;
        detail = rest;
      }
      if (!valid) return null;
      if (kind === "call" && !detail) {
        const low = rawKw.toLowerCase();
        const isVideo = /videollamada|video/.test(low);
        if (/perdida|missed/.test(low)) detail = isVideo ? "Video perdida" : "Perdida";
        else if (/entrante|incoming/.test(low)) detail = isVideo ? "Video entrante" : "Entrante";
      }
      if (countPrefix) detail = detail ? `${countPrefix} · ${detail}` : countPrefix;
      return { kind, label: MEDIA_DEFAULT_LABELS[kind] || "Adjunto", detail };
    }
    if (allowEmojiPrefix && emojiKind) {
      return { kind: emojiKind, label: MEDIA_DEFAULT_LABELS[emojiKind] || "Adjunto", detail: seg };
    }
    return null;
  }

  function parseNotifBodyLines(bodyText, { allowMediaIcons = false } = {}) {
    const clean = F.stripBidiControls ? F.stripBidiControls(bodyText) : String(bodyText ?? "");
    const rawLines = clean.split(/\r?\n/);
    if (!allowMediaIcons) {
      return { hasMedia: false, lines: rawLines.map((text) => ({ type: "text", text })) };
    }
    let hasMedia = false;
    const lines = rawLines.map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return { type: "text", text: "" };
      const direct = matchNotifMediaToken(trimmed);
      if (direct) {
        hasMedia = true;
        return { type: "media", sender: "", ...direct };
      }
      const senderMatch = trimmed.match(/^([^:\n]{1,64}):\s+(.+)$/);
      if (senderMatch && !/^\d+$/.test(senderMatch[1].trim())) {
        const sender = senderMatch[1].trim();
        const nested = matchNotifMediaToken(senderMatch[2]);
        if (nested) {
          hasMedia = true;
          return { type: "media", sender, ...nested };
        }
      }
      return { type: "text", text: line };
    });
    return { hasMedia, lines };
  }

  function renderNotifBodyRich(bodyEl, bodyText, { allowMediaIcons = false } = {}) {
    if (!bodyEl) return;
    const textStr = String(bodyText ?? "");
    const sig = `${allowMediaIcons ? "1" : "0"}:${textStr}`;
    if (F.getAttrOrDataset(bodyEl, "data-body-sig") === sig) return;
    F.setAttrIfChanged(bodyEl, "data-body-sig", sig);
    const parsed = parseNotifBodyLines(textStr, { allowMediaIcons });
    if (!allowMediaIcons || !parsed.hasMedia) {
      if (F.getAttrOrDataset(bodyEl, "data-rich-media") === "true" || (bodyEl.children?.length || 0) > 0) {
        while (bodyEl.children?.length > 0) F.removeChildNode(bodyEl, bodyEl.children[bodyEl.children.length - 1]);
        while (!bodyEl.children && bodyEl.firstChild) bodyEl.removeChild(bodyEl.firstChild);
      }
      F.setAttrIfChanged(bodyEl, "data-rich-media", null);
      F.setTextIfChanged(bodyEl, textStr);
      return;
    }
    while (bodyEl.children?.length > 0) F.removeChildNode(bodyEl, bodyEl.children[bodyEl.children.length - 1]);
    while (!bodyEl.children && bodyEl.firstChild) bodyEl.removeChild(bodyEl.firstChild);
    bodyEl.textContent = "";
    F.setAttrIfChanged(bodyEl, "data-rich-media", "true");
    const mediaIcons = window.MEKA_ICONS?.MEDIA_ATTACHMENT_ICONS || {};
    for (const line of parsed.lines) {
      if (line.type === "media") {
        const row = document.createElement("span");
        row.className = "notif-media-line";
        if (line.sender) {
          const senderEl = document.createElement("span");
          senderEl.className = "notif-media-sender";
          senderEl.textContent = `${line.sender}:`;
          row.appendChild(senderEl);
        }
        const badge = document.createElement("span");
        badge.className = "notif-media-badge";
        const iconSpec = mediaIcons[line.kind] || mediaIcons.attachment;
        const tooltip = line.detail ? `${line.label}: ${line.detail}` : line.label;
        F.setAttrIfChanged(badge, "data-media-kind", line.kind);
        F.setAttrIfChanged(badge, "role", "img");
        F.setAttrIfChanged(badge, "aria-label", tooltip);
        badge.title = tooltip;
        if (iconSpec?.svg) badge.innerHTML = iconSpec.svg;
        else badge.textContent = line.label;
        row.appendChild(badge);
        if (line.detail) {
          const metaEl = document.createElement("span");
          metaEl.className = "notif-media-meta";
          metaEl.textContent = line.detail;
          row.appendChild(metaEl);
        }
        bodyEl.appendChild(row);
      } else if (line.text) {
        const plain = document.createElement("span");
        plain.className = "notif-media-plain";
        plain.textContent = line.text;
        bodyEl.appendChild(plain);
      }
    }
  }

  function createOrUpdateNotifCard(existingCard, notif, pos, idx, visibleCount, isStacked, dir) {
    let card = existingCard;
    const idStr = String(notif.id);
    const spec = F.getNotificationBrandSpec(
      notif.app,
      notif.detectTitle || notif.title,
      notif.detectBody || notif.body,
      notif.aumid
    );
    const isRadar = F.isRadarNotificationItem(notif);
    const appName = F.stripNotificationUrls(notif.app || "Sistema") || "Sistema";
    const titleStr = F.stripNotificationUrls(notif.title || "");
    const effectiveTitle = titleStr && titleStr.toLowerCase() !== appName.toLowerCase() ? titleStr : "";
    const bodyStr = F.stripNotificationUrls(notif.body || "");
    const receivedAtMs = F.resolveNotifReceivedAtMs(notif);
    const todayDateKey = F.getLocalDateKey(Date.now());
    const pastDay = F.isPastDayNotif(notif, todayDateKey);
    const staleBadgeText = pastDay ? `No vista · ${F.formatPastDayLabel(receivedAtMs)}` : "";
    const timeStr = F.formatNotifTime(receivedAtMs);
    const brandStr = String(spec.brand || "system");
    const colorStr = String(spec.color || "#38bdf8");
    const allowMediaIcons = !isRadar && isMessagingNotificationApp(notif.app, notif.aumid, brandStr);

    const freeGameStoreHost = isRadar && F.isFreeGamesCategory(notif?.category) ? F.extractAllowedStoreHost(notif?.url) : "";
    const showFreeGameOpenBtn = Boolean(freeGameStoreHost);
    const freeGameBtnText = showFreeGameOpenBtn ? `Abrir en ${freeGameStoreHost}` : "Abrir";
    let headEl;
    let appMetaEl;
    let brandEl;
    let appEl;
    let staleBadgeEl;
    let timeEl;
    let headDismissBtn;
    let contentEl;
    let titleEl;
    let bodyEl;
    let actionsEl;
    let openBtn;
    let dismissBtn;

    if (!card) {
      card = document.createElement("div");
      card.className = pastDay ? "notif-item is-past-day" : "notif-item";
      F.setAttrIfChanged(card, "data-notif-id", idStr);
      F.setAttrIfChanged(card, "data-is-radar", isRadar ? "true" : null);
      F.setAttrIfChanged(card, "data-free-game", showFreeGameOpenBtn ? "true" : null);
      card.style?.setProperty?.("--brand-color", colorStr);

      headEl = document.createElement("div");
      headEl.className = "notif-item__head";

      appMetaEl = document.createElement("div");
      appMetaEl.className = "notif-item__app-meta";

      brandEl = document.createElement("span");
      brandEl.className = "notif-item__brand notif-brand-icon";
      brandEl.setAttribute("aria-hidden", "true");
      F.setAttrIfChanged(brandEl, "data-brand", brandStr);
      brandEl.style?.setProperty?.("--brand-color", colorStr);
      brandEl.innerHTML = spec.svg;

      appEl = document.createElement("span");
      appEl.className = "notif-item__app";
      appEl.textContent = appName;

      appMetaEl.appendChild(brandEl);
      appMetaEl.appendChild(appEl);
      if (pastDay) {
        staleBadgeEl = document.createElement("span");
        staleBadgeEl.className = "notif-item__stale-badge";
        staleBadgeEl.textContent = staleBadgeText;
        appMetaEl.appendChild(staleBadgeEl);
      }

      timeEl = document.createElement("span");
      timeEl.className = "notif-item__time";
      if (receivedAtMs) F.setAttrIfChanged(timeEl, "data-ts-ms", String(Math.trunc(receivedAtMs)));
      timeEl.textContent = timeStr;

      const closeIconSvg = window.MEKA_ICONS?.UI_ICONS?.close;

      headDismissBtn = document.createElement("button");
      headDismissBtn.type = "button";
      headDismissBtn.className = "notif-card__item-dismiss stack-card__dismiss-btn";
      F.setAttrIfChanged(headDismissBtn, "data-action", "dismiss");
      F.setAttrIfChanged(headDismissBtn, "data-id", idStr);
      headDismissBtn.title = "Eliminar";
      headDismissBtn.setAttribute("aria-label", "Eliminar");
      if (closeIconSvg) {
        headDismissBtn.innerHTML = closeIconSvg;
      } else {
        headDismissBtn.textContent = "✕";
      }
      headDismissBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        ev?.preventDefault?.();
        if (headDismissBtn.disabled || card.classList?.contains?.("is-dismissing")) return;
        const rawId = Number(F.getAttrOrDataset(headDismissBtn, "data-id"));
        if (Number.isFinite(rawId)) F.dismissNotification(rawId, { cardEl: card });
      });

      headEl.appendChild(appMetaEl);
      headEl.appendChild(timeEl);
      headEl.appendChild(headDismissBtn);

      contentEl = document.createElement("div");
      contentEl.className = "notif-item__content";
      if (effectiveTitle) {
        titleEl = document.createElement("strong");
        titleEl.className = "notif-item__title";
        titleEl.textContent = effectiveTitle;
        contentEl.appendChild(titleEl);
      }
      if (bodyStr) {
        bodyEl = document.createElement("p");
        bodyEl.className = "notif-item__body";
        renderNotifBodyRich(bodyEl, bodyStr, { allowMediaIcons });
        contentEl.appendChild(bodyEl);
      }

      actionsEl = document.createElement("div");
      actionsEl.className = "notif-item__actions";
      actionsEl.hidden = isRadar && !showFreeGameOpenBtn;

      openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "notif-btn notif-btn--open";
      F.setAttrIfChanged(openBtn, "data-action", "open");
      F.setAttrIfChanged(openBtn, "data-id", idStr);
      openBtn.title = showFreeGameOpenBtn ? freeGameBtnText : "Abrir aplicación";
      openBtn.textContent = freeGameBtnText;
      openBtn.hidden = isRadar && !showFreeGameOpenBtn;
      openBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        const rawId = Number(F.getAttrOrDataset(openBtn, "data-id"));
        if (Number.isFinite(rawId)) F.openNotification(rawId);
      });

      dismissBtn = document.createElement("button");
      dismissBtn.type = "button";
      dismissBtn.className = "notif-btn notif-btn--dismiss";
      F.setAttrIfChanged(dismissBtn, "data-action", "dismiss");
      F.setAttrIfChanged(dismissBtn, "data-id", idStr);
      dismissBtn.title = "Marcar como vista";
      dismissBtn.hidden = true;
      if (closeIconSvg) {
        dismissBtn.innerHTML = closeIconSvg;
      } else {
        dismissBtn.textContent = "✕";
      }
      dismissBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        if (dismissBtn.disabled || card.classList?.contains?.("is-dismissing")) return;
        const rawId = Number(F.getAttrOrDataset(dismissBtn, "data-id"));
        if (Number.isFinite(rawId)) F.dismissNotification(rawId, { cardEl: card });
      });

      actionsEl.appendChild(openBtn);
      actionsEl.appendChild(dismissBtn);

      card.appendChild(headEl);
      card.appendChild(contentEl);
      card.appendChild(actionsEl);
    } else {
      headEl = card.querySelector?.(".notif-item__head") || card.children?.[0];
      appMetaEl = headEl?.querySelector?.(".notif-item__app-meta") || headEl?.children?.[0];
      brandEl = appMetaEl?.querySelector?.(".notif-item__brand") || appMetaEl?.children?.[0];
      appEl = appMetaEl?.querySelector?.(".notif-item__app") || appMetaEl?.children?.[1];
      staleBadgeEl = appMetaEl?.querySelector?.(".notif-item__stale-badge") ||
        Array.from(appMetaEl?.children || []).find((ch) => ch.classList?.contains?.("notif-item__stale-badge")) ||
        null;
      timeEl = headEl?.querySelector?.(".notif-item__time") || headEl?.children?.[1];
      headDismissBtn = headEl?.querySelector?.(".notif-card__item-dismiss") || headEl?.children?.[2];
      contentEl = card.querySelector?.(".notif-item__content") || card.children?.[1];
      titleEl = contentEl?.querySelector?.(".notif-item__title") ||
        Array.from(contentEl?.children || []).find((ch) => ch.classList?.contains?.("notif-item__title")) || null;
      bodyEl = contentEl?.querySelector?.(".notif-item__body") ||
        Array.from(contentEl?.children || []).find((ch) => ch.classList?.contains?.("notif-item__body")) || null;
      actionsEl = card.querySelector?.(".notif-item__actions") || card.children?.[2];
      openBtn = actionsEl?.querySelector?.(".notif-btn--open") || actionsEl?.children?.[0];
      dismissBtn = actionsEl?.querySelector?.(".notif-btn--dismiss") || actionsEl?.children?.[1];

      card.classList?.toggle?.("is-past-day", pastDay);
      F.setAttrIfChanged(card, "data-notif-id", idStr);
      F.setAttrIfChanged(card, "data-is-radar", isRadar ? "true" : null);
      F.setAttrIfChanged(card, "data-free-game", showFreeGameOpenBtn ? "true" : null);
      if (card.style?.getPropertyValue?.("--brand-color") !== colorStr) {
        card.style?.setProperty?.("--brand-color", colorStr);
      }

      if (brandEl) {
        const prevBrand = F.getAttrOrDataset(brandEl, "data-brand");
        if (prevBrand !== brandStr) {
          F.setAttrIfChanged(brandEl, "data-brand", brandStr);
          if (brandEl.innerHTML !== spec.svg) {
            brandEl.innerHTML = spec.svg;
          }
        }
        if (brandEl.style?.getPropertyValue?.("--brand-color") !== colorStr) {
          brandEl.style?.setProperty?.("--brand-color", colorStr);
        }
      }
      if (appEl) F.setTextIfChanged(appEl, appName);
      if (appMetaEl) {
        if (pastDay) {
          if (!staleBadgeEl) {
            staleBadgeEl = document.createElement("span");
            staleBadgeEl.className = "notif-item__stale-badge";
            staleBadgeEl.textContent = staleBadgeText;
            appMetaEl.appendChild?.(staleBadgeEl);
          } else {
            F.setTextIfChanged(staleBadgeEl, staleBadgeText);
          }
        } else if (staleBadgeEl) {
          F.removeChildNode(appMetaEl, staleBadgeEl);
        }
      }
      if (timeEl) {
        if (receivedAtMs) F.setAttrIfChanged(timeEl, "data-ts-ms", String(Math.trunc(receivedAtMs)));
        F.setTextIfChanged(timeEl, timeStr);
      }
      if (headDismissBtn) {
        F.setAttrIfChanged(headDismissBtn, "data-id", idStr);
        headDismissBtn.disabled = false;
      }

      if (contentEl) {
        if (effectiveTitle) {
          if (!titleEl) {
            titleEl = document.createElement("strong");
            titleEl.className = "notif-item__title";
            titleEl.textContent = effectiveTitle;
            if (typeof contentEl.insertBefore === "function") {
              contentEl.insertBefore(titleEl, bodyEl || null);
            } else {
              contentEl.appendChild?.(titleEl);
            }
          } else {
            F.setTextIfChanged(titleEl, effectiveTitle);
          }
        } else if (titleEl) {
          F.removeChildNode(contentEl, titleEl);
        }

        if (bodyStr) {
          if (!bodyEl) {
            bodyEl = document.createElement("p");
            bodyEl.className = "notif-item__body";
            renderNotifBodyRich(bodyEl, bodyStr, { allowMediaIcons });
            contentEl.appendChild?.(bodyEl);
          } else {
            renderNotifBodyRich(bodyEl, bodyStr, { allowMediaIcons });
          }
        } else if (bodyEl) {
          F.removeChildNode(contentEl, bodyEl);
        }
      }

      if (actionsEl) {
        actionsEl.hidden = isRadar && !showFreeGameOpenBtn;
      }
      if (openBtn) {
        F.setAttrIfChanged(openBtn, "data-id", idStr);
        openBtn.hidden = isRadar && !showFreeGameOpenBtn;
        openBtn.title = showFreeGameOpenBtn ? freeGameBtnText : "Abrir aplicación";
        F.setTextIfChanged(openBtn, freeGameBtnText);
      }
      if (dismissBtn) {
        F.setAttrIfChanged(dismissBtn, "data-id", idStr);
        dismissBtn.hidden = true;
      }
    }

    F.applyStackPositionAndGlide(card, pos, idx, visibleCount, isStacked, dir);
    return card;
  }

  Object.assign(F, {
    isMessagingNotificationApp,
    matchNotifMediaToken,
    parseNotifBodyLines,
    renderNotifBodyRich,
    createOrUpdateNotifCard,
  });
})(typeof window !== "undefined" ? window : globalThis);
