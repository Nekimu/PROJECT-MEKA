/* MEKA · Radar Alert Banner Presentation & Auto-Hide */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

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
        F.setSvgIcon(els.radarBannerIcon, svgMarkup);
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

  Object.assign(F, { showRadarAlert, hideRadarAlert });
})(typeof window !== "undefined" ? window : globalThis);
