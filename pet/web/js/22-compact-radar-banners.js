/* MEKA · Compact Notification & Radar Banners */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  let cancelCompactDismissAnim = null;

  function cancelCompactNotifDismiss() {
    if (typeof cancelCompactDismissAnim === "function") {
      const fn = cancelCompactDismissAnim;
      cancelCompactDismissAnim = null;
      fn();
    }
    S.compactNotifDismissing = false;
    const compactEl = els.stageCompactNotif || F.$("stageCompactNotif");
    if (compactEl) {
      compactEl.classList?.remove?.("is-dismissing");
      compactEl.removeAttribute?.("data-dismissing");
    }
    const closeBtn = els.compactNotifCloseBtn || F.$("compactNotifCloseBtn");
    if (closeBtn) closeBtn.disabled = false;
  }

  function clearCompactNotifTimer() {
    if (S.compactNotifTimer) {
      clearTimeout(S.compactNotifTimer);
      S.compactNotifTimer = null;
    }
  }

  function exitCompactNotifState() {
    cancelCompactNotifDismiss();
    F.clearCompactNotifTimer();
    S.compactNotifActive = false;
    S.activeCompactNotif = null;
    S.compactNotifDeadline = 0;
    S.compactNotifRemainingMs = 0;
    S.compactNotifHovered = false;
    els.stage?.classList.remove("is-compact-notif");
    const compactEl = els.stageCompactNotif || F.$("stageCompactNotif");
    if (compactEl) {
      compactEl.hidden = true;
    }
  }

  function canActivateCompactNotif() {
    if (!S.hostVisible || (typeof document !== "undefined" && document.hidden) || S.pet.sleeping || S.isAutoSleeping) return false;
    if (S.focusActive) return false;
    if (els.menu && !els.menu.hidden) return false;
    if (F.isAnyStageInputActive()) return false;
    if (S.pendingConfirmId) return false;
    if (S.skinsCardOpen) return false;
    if (S.heroMoodDrawerOpen) return false;
    if (S.notchExpanded && !S.compactNotifActive && !S.compactNotifDismissing) {
      if (S.stageView !== "hero" || S.agentWorking) return false;
    }
    return Boolean(els.stageCompactNotif || F.$("stageCompactNotif"));
  }

  function scheduleCompactNotifAutoHide(delayMs = C.COMPACT_NOTIF_AUTO_HIDE_MS) {
    F.clearCompactNotifTimer();
    if (!S.compactNotifActive) return;
    const waitMs = Math.max(1200, Number(delayMs) || C.COMPACT_NOTIF_AUTO_HIDE_MS);
    if (S.compactNotifHovered || F.isStageHovered()) {
      S.compactNotifRemainingMs = Math.max(2500, waitMs);
      S.compactNotifDeadline = 0;
      return;
    }
    S.compactNotifRemainingMs = waitMs;
    S.compactNotifDeadline = Date.now() + waitMs;
    S.compactNotifTimer = setTimeout(() => {
      S.compactNotifTimer = null;
      if (!S.compactNotifActive) return;
      if (S.compactNotifHovered || F.isStageHovered()) {
        S.compactNotifRemainingMs = 2500;
        S.compactNotifDeadline = 0;
        return;
      }
      F.dismissCompactNotifPopup({ fromAutoHide: true });
    }, waitMs);
  }

  function pauseCompactNotifAutoHide() {
    S.compactNotifHovered = true;
    if (!S.compactNotifActive) return;
    if (S.compactNotifDeadline > Date.now()) {
      S.compactNotifRemainingMs = Math.max(2500, S.compactNotifDeadline - Date.now());
    } else if (S.compactNotifRemainingMs <= 0) {
      S.compactNotifRemainingMs = 2500;
    }
    S.compactNotifDeadline = 0;
    F.clearCompactNotifTimer();
  }

  function syncCompactNotifOnResume() {
    if (!S.compactNotifActive) return;
    const entry = S.activeCompactNotif;
    const ageMs = entry ? Date.now() - F.resolveNotifReceivedAtMs(entry, Date.now()) : Infinity;
    const expired = (S.compactNotifDeadline > 0 && Date.now() >= S.compactNotifDeadline) || ageMs > (C.STALE_NOTIF_SILENT_AGE_MS || 60_000);
    if (expired) { F.dismissCompactNotifPopup({ fromAutoHide: true, immediate: true }); return; }
    const timeEl = els.compactNotifTime || F.$("compactNotifTime");
    if (timeEl && entry) F.setTextIfChanged(timeEl, F.formatNotifTime(entry.time ?? (Date.now() / 1000)));
    if (!S.compactNotifHovered && !F.isStageHovered()) F.scheduleCompactNotifAutoHide(S.compactNotifRemainingMs > 0 ? S.compactNotifRemainingMs : 2800);
  }
  function resumeCompactNotifAutoHide() {
    S.compactNotifHovered = false;
    if (!S.compactNotifActive) return;
    F.scheduleCompactNotifAutoHide(S.compactNotifRemainingMs > 0 ? S.compactNotifRemainingMs : 2800);
  }

  function dismissCompactNotifPopup({ fromAutoHide = false, immediate = false } = {}) {
    if (S.compactNotifDismissing || !S.compactNotifActive) return;
    const shouldStayExpanded = S.compactNotifWasExpandedBefore;
    const restoreView = S.compactNotifPrevView || "hero";
    F.clearCompactNotifTimer();
    S.compactNotifActive = false;
    S.compactNotifDeadline = 0;
    S.compactNotifRemainingMs = 0;
    S.compactNotifHovered = false;

    const finalize = () => {
      cancelCompactDismissAnim = null;
      S.compactNotifDismissing = false;
      F.exitCompactNotifState();
      if (els.radarBanner && !els.radarBanner.hidden) {
        F.clearRadarAutoHideTimer();
        S.activeRadarAlert = null;
        els.radarBanner.hidden = true;
      }
      if (shouldStayExpanded) {
        F.setStageView(restoreView);
        F.refreshExpandedTargetHeight();
        F.startSpring();
      } else {
        S.wasCollapsedBeforeMomentary = false;
        F.clearMomentaryExpansionTimer();
        F.setNotchExpanded(false, { force: true });
      }
    };

    const compactEl = els.stageCompactNotif || F.$("stageCompactNotif");
    const reduced = Boolean(F.prefersReducedMotion?.());
    const docHidden = typeof document !== "undefined" && Boolean(document.hidden);
    if (immediate || reduced || docHidden || !compactEl || compactEl.hidden) {
      finalize();
      return;
    }

    S.compactNotifDismissing = true;
    compactEl.classList?.add?.("is-dismissing");
    F.setAttrIfChanged?.(compactEl, "data-dismissing", "true");
    const closeBtn = els.compactNotifCloseBtn || F.$("compactNotifCloseBtn");
    if (closeBtn) closeBtn.disabled = true;

    if (typeof F.waitForExitAnimation === "function") {
      cancelCompactDismissAnim = F.waitForExitAnimation(compactEl, 220, finalize);
    } else {
      const tid = setTimeout(finalize, 200);
      cancelCompactDismissAnim = () => clearTimeout(tid);
    }
  }

  function openCompactNotifTarget({ preferPanel = false } = {}) {
    const entry = S.activeCompactNotif;
    F.exitCompactNotifState();
    S.compactNotifWasExpandedBefore = false;
    S.wasCollapsedBeforeMomentary = false;
    F.clearMomentaryExpansionTimer();

    if (entry?.isRadar) {
      F.setNotifSection("radar", { animate: false });
    }
    clearTimeout(S.briefPreviewTimer);
    F.setActiveBrief("notif", { syncView: false });
    if (!S.notchExpanded) {
      F.setNotchExpanded(true, { view: "notifs", silent: true });
    } else {
      F.setStageView("notifs");
      F.refreshExpandedTargetHeight();
      F.startSpring();
    }
  }

  function showCompactNotification(entry = {}) {
    const compactEl = els.stageCompactNotif || F.$("stageCompactNotif");
    if (!compactEl || !els.stage) return false;

    const wasCompactVisible = Boolean(S.compactNotifActive || S.compactNotifDismissing);
    cancelCompactNotifDismiss();
    if (!wasCompactVisible) {
      S.compactNotifWasExpandedBefore = Boolean(S.notchExpanded && !S.wasCollapsedBeforeMomentary);
      S.compactNotifPrevView = S.stageView || "hero";
    }

    F.clearMomentaryExpansionTimer();
    clearTimeout(S.notchCollapseTimer);
    clearTimeout(S.notchAutoExpandTimer);

    const avatarImg = els.compactNotifAvatarImg || F.$("compactNotifAvatarImg");
    const cardEl = els.compactNotifCard || F.$("compactNotifCard");
    const brandEl = els.compactNotifBrand || F.$("compactNotifBrand");
    const appEl = els.compactNotifApp || F.$("compactNotifApp");
    const timeEl = els.compactNotifTime || F.$("compactNotifTime");
    const closeBtn = els.compactNotifCloseBtn || F.$("compactNotifCloseBtn");
    const scrollEl = els.compactNotifScroll || F.$("compactNotifScroll");
    const titleEl = els.compactNotifTitle || F.$("compactNotifTitle");
    const bodyEl = els.compactNotifBody || F.$("compactNotifBody");

    const sk = F.skin();
    const desiredMood = S.pet.sleeping && !S.isAutoSleeping
      ? "sleeping"
      : (entry.mood && sk?.states?.[entry.mood] ? entry.mood : (S.agentWorking ? "working" : "happy"));
    const spriteSrc = F.spriteFor(desiredMood) || sk?.sprites?.idle || "skins/hana/idle.webp";
    if (avatarImg && avatarImg.getAttribute?.("src") !== spriteSrc) {
      avatarImg.src = spriteSrc;
    }

    const accentColor = String(entry.color || "#38bdf8");
    const brandName = String(entry.brand || "system");
    const svgMarkup = String(entry.svg || window.MEKA_ICONS?.UI_ICONS?.bell || "").trim();

    if (cardEl) {
      cardEl.style?.setProperty?.("--brand-color", accentColor);
    }
    if (brandEl) {
      F.setAttrIfChanged(brandEl, "data-brand", brandName);
      brandEl.style?.setProperty?.("--brand-color", accentColor);
      if (brandEl.style) brandEl.style.color = accentColor;
      if (svgMarkup && brandEl.innerHTML !== svgMarkup) {
        brandEl.innerHTML = svgMarkup;
      }
    }
    const cleanAppLabel = F.stripNotificationUrls(entry.appLabel || "Notificación") || "Notificación";
    if (appEl) {
      F.setTextIfChanged(appEl, cleanAppLabel);
    }
    if (timeEl) {
      F.setTextIfChanged(timeEl, F.formatNotifTime(entry.time ?? (Date.now() / 1000)));
    }
    if (closeBtn && !String(closeBtn.innerHTML || "").includes("<svg")) {
      const closeSvg = window.MEKA_ICONS?.UI_ICONS?.close;
      if (closeSvg) closeBtn.innerHTML = closeSvg;
      else closeBtn.textContent = "✕";
    }

    const cleanTitle = F.stripNotificationUrls(entry.title || "");
    const cleanBody = F.stripNotificationUrls(entry.body || "");
    if (titleEl) {
      F.setTextIfChanged(titleEl, cleanTitle || (!cleanBody ? cleanAppLabel : ""));
      titleEl.hidden = !cleanTitle && Boolean(cleanBody);
    }
    if (bodyEl) {
      const allowMediaIcons = Boolean(
        !entry.isRadar && F.isMessagingNotificationApp?.(entry.appLabel, entry.aumid || "", brandName)
      );
      if (F.renderNotifBodyRich) {
        F.renderNotifBodyRich(bodyEl, cleanBody, { allowMediaIcons });
      } else {
        F.setTextIfChanged(bodyEl, cleanBody);
      }
      bodyEl.hidden = !cleanBody;
    }
    if (scrollEl) {
      scrollEl.scrollTop = 0;
    }

    if (!S.notchExpanded) {
      F.setNotchExpanded(true, { view: "hero", silent: true });
    }

    S.activeCompactNotif = { ...entry };
    S.compactNotifActive = true;
    compactEl.hidden = false;
    els.stage.classList.add("is-compact-notif");

    if (S.heightUpdateRafId !== null) {
      cancelAnimationFrame(S.heightUpdateRafId);
      S.heightUpdateRafId = null;
    }
    F.refreshExpandedTargetHeight();
    S.widthSpring.setParams(4.2, 0.88, 0.16);
    S.heightSpring.setParams(4.2, 0.88, 0.16);
    S.radiusSpring.setParams(4.2, 0.88, 0.16);
    F.startSpring();

    S.compactNotifHovered = F.isStageHovered();
    F.scheduleCompactNotifAutoHide(C.COMPACT_NOTIF_AUTO_HIDE_MS);
    return true;
  }

  function showRadarAlert(d = {}) {
    const payload = d && typeof d === "object" ? d : {};
    const app = F.stripNotificationUrls(payload.app || "") || "Radar de Novedades";
    const rawCategory = F.cleanFreeGameText(payload.category || "", 80);
    const isFreeGames = F.isFreeGamesCategory(rawCategory);
    const category = isFreeGames ? "Juegos gratis" : (F.stripNotificationUrls(rawCategory) || "Radar de Novedades");
    const safeStoreUrl = isFreeGames ? F.sanitizeRadarUrl(payload.url, category) : "";
    const storeHost = isFreeGames ? F.extractAllowedStoreHost(safeStoreUrl) : "";
    if (isFreeGames && (!safeStoreUrl || !storeHost)) {
      console.warn("[MEKA] radar.alert de Juegos gratis rechazado por URL inválida:", payload.url);
      return;
    }
    const rawTitle = String(payload.title || "").trim();
    const title = isFreeGames
      ? (F.cleanFreeGameText(rawTitle, 200) || "Juego gratis")
      : (F.stripNotificationUrls(rawTitle) || "Novedad en el Radar");
    const rawSummary = String(payload.summary || "").trim();
    const summary = isFreeGames
      ? F.cleanFreeGameText(rawSummary, 1000)
      : F.stripNotificationUrls(rawSummary);
    const categoryKey = String(payload.category_key || "").trim();
    const source = isFreeGames ? F.cleanFreeGameText(payload.source || "", 60) : F.stripNotificationUrls(payload.source || "");
    const franchise = String(payload.franchise || "").trim();
    const tags = Array.isArray(payload.tags) ? payload.tags.map((t) => String(t || "").trim()).filter(Boolean) : [];
    const badge = isFreeGames
      ? (F.cleanFreeGameText(payload.badge || "GRATIS", 40) || "GRATIS")
      : String(payload.badge || "").trim();
    const radarAumid = "meka.radar.novedades";
    const detectTitle = [isFreeGames ? title : (rawTitle || title), franchise, source].filter(Boolean).join(" · ");
    const detectBody = [category, categoryKey, ...tags, isFreeGames ? summary : (rawSummary || summary)].filter(Boolean).join(" · ");

    let brandSpec = null;
    try { brandSpec = F.getNotificationBrandSpec(app, detectTitle, detectBody, radarAumid); } catch (_) { brandSpec = null; }
    const brandColor = typeof brandSpec?.color === "string" ? brandSpec.color.trim() : "";
    const accentColor = payload.color ? F.sanitizeRadarColor(payload.color) : F.sanitizeRadarColor(brandColor);
    const iconColor = brandColor || accentColor;

    const displayBody = isFreeGames
      ? [badge, summary].filter(Boolean).join(" · ")
      : F.stripNotificationUrls([badge, source || (category !== app ? category : ""), summary].filter(Boolean).join(" · "));
    const radarBadgeUpper = badge.toUpperCase();
    const inferredRadarKind = String(payload.kind || "").trim() ||
      (radarBadgeUpper === "NUEVO" ? "new"
        : (radarBadgeUpper === "ÚLTIMO DÍA" || radarBadgeUpper === "SE VA PRONTO" ? "ending_soon"
          : (radarBadgeUpper === "MAÑANA" || radarBadgeUpper === "PRÓXIMO" ? "upcoming" : "today")));
    const savedRecord = F.pushRadarAlertToInbox({
      radarId: payload.id,
      app,
      title,
      displayBody,
      detectTitle,
      detectBody,
      aumid: radarAumid,
      category,
      url: isFreeGames ? safeStoreUrl : "",
      time: payload.receivedAt ?? payload.created_at ?? payload.timestamp ?? payload.ts ?? payload.time,
      startDate: String(payload.start_date || payload.startDate || "").trim(),
      endDate: String(payload.end_date || payload.endDate || "").trim(),
      eventTime: String(payload.event_time || payload.eventTime || "").trim(),
      radarKind: inferredRadarKind,
      badge,
      sessionLive: true,
    });

    // En modo concentración guardamos la alerta en bandeja sin interrumpir con banners ni popups.
    if (S.focusActive) return;

    S.activeRadarAlert = {
      id: String(payload.id || ""),
      app,
      title,
      summary,
      category,
      categoryKey,
      source,
      franchise,
      tags,
      badge,
      kind: inferredRadarKind,
      eventTime: String(payload.event_time || payload.eventTime || "").trim(),
      brand: String(brandSpec?.brand || "radar_novedades"),
      color: accentColor,
      url: isFreeGames ? safeStoreUrl : "",
    };

    const svgMarkup = typeof brandSpec?.svg === "string" ? brandSpec.svg.trim() : "";
    if (els.radarBannerIcon) {
      if (svgMarkup) {
        els.radarBannerIcon.innerHTML = svgMarkup;
        F.setAttrIfChanged(els.radarBannerIcon, "data-brand", String(brandSpec.brand || "radar_novedades"));
        els.radarBannerIcon.style?.setProperty?.("--brand-color", iconColor);
        if (els.radarBannerIcon.style) els.radarBannerIcon.style.color = iconColor;
      } else {
        els.radarBannerIcon.textContent = brandSpec?.emoji || "📡";
        F.setAttrIfChanged(els.radarBannerIcon, "data-brand", null);
        els.radarBannerIcon.style?.removeProperty?.("--brand-color");
        els.radarBannerIcon.style?.removeProperty?.("color");
      }
    }
    if (els.radarBannerCategory) els.radarBannerCategory.textContent = category;
    if (els.radarBannerBadge) {
      els.radarBannerBadge.textContent = badge;
      els.radarBannerBadge.hidden = !badge;
    }
    if (els.radarBannerTitle) els.radarBannerTitle.textContent = title;
    if (els.radarBannerSummary) {
      els.radarBannerSummary.textContent = summary;
      els.radarBannerSummary.hidden = !summary;
    }
    if (els.radarOpenBtn) {
      if (isFreeGames && storeHost && safeStoreUrl) {
        F.setRadarOpenButtonLabel(els.radarOpenBtn, `Abrir en ${storeHost}`);
        els.radarOpenBtn.hidden = false;
      } else {
        els.radarOpenBtn.hidden = true;
      }
    }

    const badgeUpper = badge.toUpperCase();
    const targetMood = badgeUpper === "HOY" || badgeUpper === "NUEVO" || isFreeGames ? "surprise" : "curious";
    F.setState(targetMood);
    F.spawnParticles("sparkle", 3);

    if (!isFreeGames) {
      if (badgeUpper === "NUEVO" || inferredRadarKind === "new") {
        F.triggerSituationalProactivity("radar_new", { title, category, source, badge });
      } else if (badgeUpper === "ÚLTIMO DÍA" || badgeUpper === "SE VA PRONTO" || inferredRadarKind === "ending_soon") {
        F.triggerSituationalProactivity("radar_ending_soon", { title, category, source, badge });
      } else if (badgeUpper === "HOY" || inferredRadarKind === "today") {
        F.triggerSituationalProactivity("radar_today", { title, category, source, badge, eventTime: S.activeRadarAlert.eventTime || "" });
      }
    }

    if (!isFreeGames && F.canActivateCompactNotif()) {
      if (els.radarBanner) {
        els.radarBanner.style?.setProperty?.("--radar-accent", accentColor);
        els.radarBanner.hidden = true;
      }
      F.clearRadarAutoHideTimer();
      F.showCompactNotification({
        id: savedRecord?.id ?? F.hashRadarNotifId(payload.id || title),
        isRadar: true,
        url: "",
        appLabel: badge ? `${category} · ${badge}` : category,
        title,
        body: summary || source || "",
        time: savedRecord?.time ?? (Date.now() / 1000),
        brand: String(brandSpec?.brand || "radar_novedades"),
        svg: svgMarkup || window.MEKA_ICONS?.UI_ICONS?.radar || "",
        color: iconColor || accentColor || "#38bdf8",
        mood: badgeUpper === "HOY" ? "happy" : "working",
      });
      return;
    }
    if (isFreeGames && S.compactNotifActive) F.exitCompactNotifState();

    if (els.radarBanner) {
      els.radarBanner.style?.setProperty?.("--radar-accent", accentColor);
      els.radarBanner.hidden = false;
    }

    const isUserInteracting =
      (els.menu && !els.menu.hidden) ||
      F.isAnyStageInputActive() ||
      S.skinsCardOpen;

    if (!S.notchExpanded) {
      if (!isUserInteracting) {
        F.triggerMomentaryExpansion("hero", C.RADAR_ALERT_AUTO_HIDE_MS);
      } else {
        F.triggerIslandSubtlePulse(targetMood, badge ? `${badge} · ${title}` : title, {
          pulseKey: "radar",
          brandColor: iconColor,
          brandColor2: accentColor,
          iconSvg: brandSpec?.svg || "",
        });
      }
    } else {
      F.requestExpandedHeightUpdate();
    }

    S.radarBannerHovered = F.isStageHovered();
    F.scheduleRadarAutoHide(C.RADAR_ALERT_AUTO_HIDE_MS);
  }

  function hideRadarAlert({ collapseIfMomentary = false } = {}) {
    F.clearRadarAutoHideTimer();
    S.activeRadarAlert = null;
    S.radarAutoHideDeadline = 0;
    S.radarRemainingMs = 0;
    S.radarBannerHovered = false;
    if (els.radarBanner) {
      els.radarBanner.hidden = true;
    }
    F.requestExpandedHeightUpdate();
    if (collapseIfMomentary && S.wasCollapsedBeforeMomentary && !F.isStageHovered() && F.canAutoCollapse()) {
      S.wasCollapsedBeforeMomentary = false;
      F.clearMomentaryExpansionTimer();
      F.setNotchExpanded(false);
    }
  }

  Object.assign(F, { clearCompactNotifTimer, exitCompactNotifState, canActivateCompactNotif, scheduleCompactNotifAutoHide, pauseCompactNotifAutoHide, resumeCompactNotifAutoHide, syncCompactNotifOnResume, dismissCompactNotifPopup, openCompactNotifTarget, showCompactNotification, showRadarAlert, hideRadarAlert });
})(typeof window !== "undefined" ? window : globalThis);
