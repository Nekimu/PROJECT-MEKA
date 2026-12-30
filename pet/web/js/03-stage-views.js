/* MEKA · Stage Views, Drawers & Skins Selector */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function clearHeroMoodAutoHideTimer() {
    if (S.heroMoodAutoHideTimer) {
      clearTimeout(S.heroMoodAutoHideTimer);
      S.heroMoodAutoHideTimer = null;
    }
  }

  function isHeroMoodDrawerEngaged() {
    const drawer = els.heroMoodDrawer || F.$("heroMoodDrawer");
    if (!drawer) return false;
    if (typeof drawer.matches === "function" && drawer.matches(":hover")) return true;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (active && typeof drawer.contains === "function" && drawer.contains(active) && S.heroMoodKeyboardFocus) {
      return true;
    }
    return false;
  }

  function scheduleHeroMoodAutoHide(delayMs = C.HERO_MOOD_AUTO_HIDE_MS) {
    F.clearHeroMoodAutoHideTimer();
    if (!S.heroMoodDrawerOpen) return;
    S.heroMoodAutoHideTimer = setTimeout(() => {
      S.heroMoodAutoHideTimer = null;
      if (!S.heroMoodDrawerOpen) return;
      if (F.isHeroMoodDrawerEngaged()) return;
      F.setHeroMoodDrawerOpen(false);
    }, delayMs);
  }

  function setHeroMoodDrawerOpen(open) {
    const nextOpen = Boolean(open);
    const drawer = els.heroMoodDrawer || F.$("heroMoodDrawer");
    const toggle = els.heroMoodToggle || F.$("heroMoodToggle");
    const panel = els.heroMoodDrawerPanel || F.$("heroMoodDrawerPanel");

    S.heroMoodDrawerOpen = nextOpen;
    F.clearHeroMoodAutoHideTimer();
    if (!nextOpen) {
      S.heroMoodKeyboardFocus = false;
    }

    if (drawer) {
      drawer.classList.toggle("is-open", nextOpen);
    }
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(nextOpen));
    }
    if (panel) {
      panel.setAttribute("aria-hidden", String(!nextOpen));
      if ("inert" in panel) {
        panel.inert = !nextOpen;
      }
    }
    const moodBar = els.heroMoodBar || F.$("heroMoodBar");
    if (moodBar && typeof moodBar.querySelectorAll === "function") {
      moodBar.querySelectorAll("button[data-mood]").forEach((btn) => {
        if (nextOpen) btn.removeAttribute?.("tabindex");
        else btn.setAttribute?.("tabindex", "-1");
      });
    }

    F.requestExpandedHeightUpdate();

    if (nextOpen && !F.isHeroMoodDrawerEngaged()) {
      F.scheduleHeroMoodAutoHide(C.HERO_MOOD_AUTO_HIDE_MS);
    }
  }

  function isInputLikeElement(el) {
    if (!el) return false;
    if (typeof el.matches === "function") {
      try {
        if (el.matches("input, textarea")) return true;
      } catch (_) {}
    }
    const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
    return tag === "INPUT" || tag === "TEXTAREA";
  }

  function isStageInputElement(el) {
    if (!F.isInputLikeElement(el)) return false;
    if (
      el === els.chatInput ||
      el === els.promptInput ||
      el === (els.taskQuickInput || F.$("taskQuickInput"))
    ) {
      return true;
    }
    const stageEl = els.stage || F.$("stage");
    if (stageEl && typeof stageEl.contains === "function") {
      return stageEl.contains(el);
    }
    return false;
  }

  function isTaskQuickInputActive() {
    const quickForm = els.taskQuickForm || F.$("taskQuickForm");
    const quickInput = els.taskQuickInput || F.$("taskQuickInput");
    const quickTime = els.taskQuickTime || F.$("taskQuickTime");
    if (!quickInput && !quickTime) return false;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (active && (active === quickInput || active === quickTime || (quickForm && active.closest?.("#taskQuickForm") === quickForm))) {
      return true;
    }
    if (typeof quickInput?.value === "string" && quickInput.value.trim().length > 0) return true;
    if (typeof quickTime?.value === "string" && quickTime.value.trim().length > 0) return true;
    return S.activeTaskChipMinutes > 0;
  }

  function isAnyStageInputActive() {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (F.isStageInputElement(active)) return true;
    const chatVal = els.chatInput?.value;
    if (typeof chatVal === "string" && chatVal.trim().length > 0) return true;
    return F.isTaskQuickInputActive();
  }

  function isStageHovered() {
    return Boolean(typeof els.stage?.matches === "function" && els.stage.matches(":hover"));
  }

  function briefToStageView(brief) {
    switch (brief) {
      case "media": return "media";
      case "notif": return "notifs";
      case "avatar":
      default:
        return "hero";
    }
  }

  function setStageView(view, opts = {}) {
    if (!["hero", "media", "notifs", "skins", "focus", "settings"].includes(view)) {
      view = "hero";
    }
    if (S.compactNotifActive && !opts?.keepCompactNotif) {
      F.exitCompactNotifState();
    }
    S.stageView = view;
    const viewSeq = (S.stageViewSeq = (S.stageViewSeq || 0) + 1);
    if (view !== "hero" && S.heroMoodDrawerOpen) {
      F.setHeroMoodDrawerOpen(false);
    }
    const applyView = () => {
      if (viewSeq !== S.stageViewSeq) return;
      if (els.stage) els.stage.setAttribute("data-stage-view", view);
      if (els.stageShelf) els.stageShelf.setAttribute("data-stage-view", view);
      S.skinsCardOpen = (view === "skins");
      els.stage?.classList.toggle("has-skins-open", S.skinsCardOpen);
      if (els.stageSkinsCard) els.stageSkinsCard.hidden = (view !== "skins");
      if (els.stageHero) els.stageHero.hidden = (view !== "hero");
      if (els.stageNotifCard) els.stageNotifCard.hidden = (view !== "notifs");
      if (els.mediaWidget) els.mediaWidget.hidden = (view !== "media");
      if (els.stageFocusCard) els.stageFocusCard.hidden = (view !== "focus");
      if (els.stageSettingsCard) els.stageSettingsCard.hidden = (view !== "settings");
    };
    if (
      typeof document !== "undefined" &&
      typeof document.startViewTransition === "function" &&
      S.notchExpanded &&
      S.springAnimId === null &&
      S.hostVisible &&
      !F.prefersReducedMotion?.()
    ) {
      try {
        const vt = document.startViewTransition(applyView);
        vt?.ready?.catch?.(() => {});
        vt?.finished?.catch?.(() => {});
      } catch (_) {
        applyView();
      }
    } else {
      applyView();
    }

    if (view === "skins") {
      els.hudActionSkins?.classList.add("is-active");
      els.hudActionSkins?.setAttribute("aria-expanded", "true");
      els.drawerOpen?.setAttribute("aria-expanded", "true");
      F.renderSkinCards();
      F.renderExprPreviewStrip?.(els.exprPreviewStrip);
    } else {
      els.hudActionSkins?.classList.remove("is-active");
      els.hudActionSkins?.setAttribute("aria-expanded", "false");
      els.drawerOpen?.setAttribute("aria-expanded", "false");
    }

    if (els.menuBtn) {
      els.menuBtn.classList.toggle("is-active", view === "settings");
      els.menuBtn.setAttribute("aria-expanded", String(view === "settings"));
    }

    if (view === "hero") {
      F.syncDaylightAmbience?.();
    }
    if (view === "settings" && S.core.connected) {
      if (typeof F.refreshSettingsDiagnostics === "function") F.refreshSettingsDiagnostics();
      else if (typeof F.fetchCoreDiagnosticsSummary === "function") F.fetchCoreDiagnosticsSummary();
    }

    if (els.chatForm) {
      els.chatForm.hidden = !S.notchExpanded || (S.stageView !== "hero");
    }

    F.syncVisibleStacks();
    if (typeof F.syncMediaTickerState === "function") {
      F.syncMediaTickerState();
    }
    if (typeof F.syncParticleTimers === "function") {
      F.syncParticleTimers();
    }
    F.syncAvatarScene?.();
    if ((view === "media" || view === "notifs") && typeof F.updateAllMarquees === "function") {
      F.updateAllMarquees();
    }
    F.requestExpandedHeightUpdate();
  }

  function setSkinsCardOpen(open) {
    const shouldOpen = Boolean(open);
    if (!els.stage) return;

    if (shouldOpen) {
      if (!S.notchExpanded) {
        F.setNotchExpanded(true);
      }
      F.setStageView("skins");
    } else {
      F.setStageView(F.briefToStageView(S.activeBrief));
    }
  }

  function toggleSkinsCard() {
    F.setSkinsCardOpen(!S.skinsCardOpen);
  }

  function setSettingsCardOpen(open) {
    const shouldOpen = Boolean(open);
    if (!els.stage) return;
    if (shouldOpen) {
      if (!S.notchExpanded) {
        F.setNotchExpanded(true);
      }
      F.setStageView("settings");
    } else {
      F.setStageView("hero");
    }
  }

  function toggleSettingsCard() {
    F.setSettingsCardOpen(S.stageView !== "settings");
  }

  function setupSkinsSelector() {
    els.hudActionSkins?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.toggleSkinsCard();
    });

    els.drawerOpen?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.toggleSkinsCard();
    });

    els.skinsCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.setSkinsCardOpen(false);
    });

    window.MEKA_DRAWER = {
      open: () => F.setSkinsCardOpen(true),
      close: () => F.setSkinsCardOpen(false),
      toggle: F.toggleSkinsCard,
    };
  }

  Object.assign(F, { clearHeroMoodAutoHideTimer, isHeroMoodDrawerEngaged, scheduleHeroMoodAutoHide, setHeroMoodDrawerOpen, isInputLikeElement, isStageInputElement, isTaskQuickInputActive, isAnyStageInputActive, isStageHovered, briefToStageView, setStageView, setSkinsCardOpen, toggleSkinsCard, setSettingsCardOpen, toggleSettingsCard, setupSkinsSelector });
})(typeof window !== "undefined" ? window : globalThis);
