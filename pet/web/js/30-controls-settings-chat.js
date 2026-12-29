/* MEKA · Skin Cards, Settings Controls & Storage Sync */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function renderSkinCards() {
    if (!els.skinCards) return;
    els.skinCards.replaceChildren();
    for (const [id, sk] of Object.entries(C.CATALOG.skins)) {
      const card = document.createElement("button");
      card.type = "button";
      const isBaseActive = id === S.pet.skin && !S.pet.outfit;
      card.className = `skin-card${isBaseActive ? " is-active" : ""}`;
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(isBaseActive));

      const thumb = document.createElement("img");
      thumb.className = "skin-card__thumb";
      thumb.src = sk.sprites.idle;
      thumb.alt = "";

      const info = document.createElement("span");
      info.className = "skin-card__info";

      const name = document.createElement("strong");
      name.className = "skin-card__name";
      name.textContent = `${sk.name} ${isBaseActive ? "✓" : ""}`.trim();

      const meta = document.createElement("small");
      meta.className = "skin-card__meta";
      meta.textContent = sk.description;

      info.append(name, meta);
      card.append(thumb, info);
      card.addEventListener("click", () => {
        S.pet.outfit = "";
        F.setSkin(id);
      });
      els.skinCards.append(card);
    }
    F.renderOutfitCards?.(els.skinCards);
    F.renderHeadSelector?.(els.headSelector);
  }

  function setupControlsSettings() {
    F.hydrateStaticIcons();
    F.applyTheme(S.pet.theme);
    F.setGlassMode(S.pet.glass, { persist: false });
    F.setPrivateMode(S.pet.privateMode, { persist: false });
    F.setAutoExpandMode(S.pet.autoExpandEvents, { persist: false });
    F.setWinEventsEnabled(S.pet.winEventsEnabled, { persist: false });
    F.setHeadsetInMedia?.(S.pet.headsetInMedia !== false, { persist: false });
    F.setHeroMoodDrawerOpen(false);
    F.syncAutoStartUI();
    F.updateStageBadges();

    els.themeToggle?.addEventListener("click", () => {
      F.applyTheme(S.pet.theme === "dark" ? "light" : "dark");
      F.save(S.pet);
    });

    els.settingsCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.setSettingsCardOpen(false);
    });
    els.privateToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.setPrivateMode(!S.pet.privateMode);
    });
    els.autoExpandToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.setAutoExpandMode(!S.pet.autoExpandEvents);
    });
    els.winEventsToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.setWinEventsEnabled(!S.pet.winEventsEnabled);
    });
    (els.headsetMediaToggleBtn || F.$("headsetMediaToggleBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.setHeadsetInMedia?.(!(S.pet.headsetInMedia !== false));
    });
    (els.autoStartToggleBtn || F.$("autoStartToggleBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.toggleAutoStart();
    });
    els.sleepToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      if (S.pet.sleeping || S.isAutoSleeping) F.wake();
      else F.sleep();
    });
    els.settingsProactiveBtn?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.setNotifSection("tasks", { switchToNotifs: true });
    });
    (els.settingsRadarBtn || F.$("settingsRadarBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.setNotifSection("radar", { switchToNotifs: true });
    });
    els.settingsCenterBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.centerNotch();
    });
    els.settingsDodgeBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.toggleDodge();
    });
    els.settingsScreenshotBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.setStageView("hero");
      F.hideTemporarilyForScreenshot(10);
    });
    els.settingsHideTrayBtn?.addEventListener("click", (event) => {
      F.setStageView("hero");
      F.hideToSystemTray(event);
    });
    els.topHideTrayBtn?.addEventListener("click", F.hideToSystemTray);
    els.closeAppBtn?.addEventListener("click", F.closeMekaApplication);
    els.topCloseAppBtn?.addEventListener("click", F.closeMekaApplication);
  }

  function setupControlsMoodDrawer() {
    const moodDrawer = els.heroMoodDrawer || F.$("heroMoodDrawer");
    const moodToggle = els.heroMoodToggle || F.$("heroMoodToggle");
    let lastMoodFocusFromKey = false;
    moodDrawer?.addEventListener("pointerdown", () => {
      lastMoodFocusFromKey = false;
      S.heroMoodKeyboardFocus = false;
    });
    moodDrawer?.addEventListener("keydown", (event) => {
      if (event.key === "Tab" || event.key.startsWith("Arrow")) {
        lastMoodFocusFromKey = true;
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Tab") {
        lastMoodFocusFromKey = true;
      }
    }, true);
    moodToggle?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      F.setHeroMoodDrawerOpen(!S.heroMoodDrawerOpen);
    });
    moodDrawer?.addEventListener("mouseenter", () => {
      F.clearHeroMoodAutoHideTimer();
    });
    moodDrawer?.addEventListener("mouseleave", () => {
      S.heroMoodKeyboardFocus = false;
      if (S.heroMoodDrawerOpen) {
        F.scheduleHeroMoodAutoHide(C.HERO_MOOD_AUTO_HIDE_MS);
      }
    });
    moodDrawer?.addEventListener("focusin", (event) => {
      const target = event?.target;
      const isFocusVisible = typeof target?.matches === "function" && target.matches(":focus-visible");
      if (lastMoodFocusFromKey || isFocusVisible) {
        S.heroMoodKeyboardFocus = true;
        if (S.heroMoodDrawerOpen) {
          F.clearHeroMoodAutoHideTimer();
        }
      }
      lastMoodFocusFromKey = false;
    });
    moodDrawer?.addEventListener("focusout", (event) => {
      const containsRelated = typeof moodDrawer?.contains === "function" && moodDrawer.contains(event?.relatedTarget);
      if (!containsRelated) {
        S.heroMoodKeyboardFocus = false;
        const isHovered = typeof moodDrawer?.matches === "function" && moodDrawer.matches(":hover");
        if (S.heroMoodDrawerOpen && !isHovered) {
          F.scheduleHeroMoodAutoHide(C.HERO_MOOD_AUTO_HIDE_MS);
        }
      }
    });
    (els.heroMoodBar || F.$("heroMoodBar"))?.addEventListener("click", (event) => {
      const btn = event?.target?.closest?.("button[data-mood]") ||
        F.findAncestor(event?.target, (node) => Boolean(node?.dataset?.mood || node?.getAttribute?.("data-mood")));
      if (!btn) return;
      event?.stopPropagation?.();
      const mood = btn.dataset?.mood || btn.getAttribute?.("data-mood");
      if (!mood) return;
      if (mood === "sleeping") {
        if (S.pet.sleeping || S.isAutoSleeping) F.wake();
        else F.sleep();
      } else {
        if (S.pet.sleeping || S.isAutoSleeping) F.wake({ quiet: true });
        const safeMood = F.validState(mood) || "happy";
        F.play(safeMood, F.line(safeMood), { suppressAutoExpand: true });
      }
      F.clearHeroMoodAutoHideTimer();
      if (S.heroMoodDrawerOpen && !F.isHeroMoodDrawerEngaged()) {
        F.scheduleHeroMoodAutoHide(C.HERO_MOOD_AUTO_HIDE_MS);
      }
    });
  }

  function setupControlsTasksAndCore() {
    els.coreResetSessionBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.resetCoreSession();
    });
    const quickForm = els.taskQuickForm || F.$("taskQuickForm");
    const syncTaskTimeChipsUI = () => {
      quickForm?.querySelectorAll?.(".task-time-chip")?.forEach((btn) => {
        const mins = Number(btn.dataset?.offsetMin || btn.getAttribute?.("data-offset-min")) || 0;
        const active = mins > 0 && mins === S.activeTaskChipMinutes;
        btn.classList?.toggle?.("is-active", active);
        btn.setAttribute?.("aria-pressed", String(active));
      });
    };
    const syncTaskRepeatUI = () => {
      const repeatSel = F.$("taskQuickRepeat");
      const extraRow = F.$("taskRepeatExtra");
      const weekdaysBox = F.$("taskRepeatWeekdays");
      const monthlyBox = F.$("taskRepeatMonthly");
      const dayInput = F.$("taskRepeatDay");
      const freq = String(repeatSel?.value || "").trim().toLowerCase();
      if (extraRow) extraRow.hidden = freq !== "weekly" && freq !== "monthly";
      if (weekdaysBox) {
        weekdaysBox.hidden = freq !== "weekly";
        if (freq === "weekly") {
          const btns = weekdaysBox.querySelectorAll?.(".task-weekday-btn") || [];
          const hasAny = Array.from(btns).some(
            (b) => b.getAttribute?.("aria-pressed") === "true" || b.classList?.contains?.("is-active")
          );
          if (!hasAny) {
            const todayWd = (new Date().getDay() + 6) % 7;
            btns.forEach((b) => {
              const isToday = Number(b.dataset?.weekday ?? b.getAttribute?.("data-weekday")) === todayWd;
              b.classList?.toggle?.("is-active", isToday);
              b.setAttribute?.("aria-pressed", String(isToday));
            });
          }
        }
      }
      if (monthlyBox) {
        monthlyBox.hidden = freq !== "monthly";
        if (freq === "monthly" && dayInput) {
          const v = Number(dayInput.value);
          if (!Number.isInteger(v) || v < 1 || v > 31) dayInput.value = String(new Date().getDate());
        }
      }
      F.requestExpandedHeightUpdate?.();
    };
    const resetTaskRepeatUI = () => {
      const repeatSel = F.$("taskQuickRepeat");
      if (repeatSel) repeatSel.value = "";
      F.$("taskRepeatWeekdays")?.querySelectorAll?.(".task-weekday-btn")?.forEach((b) => {
        b.classList?.remove?.("is-active");
        b.setAttribute?.("aria-pressed", "false");
      });
      syncTaskRepeatUI();
    };
    F.$("taskQuickRepeat")?.addEventListener("change", () => {
      const repeatSel = F.$("taskQuickRepeat");
      const quickTime = els.taskQuickTime || F.$("taskQuickTime");
      if (repeatSel?.value) {
        S.activeTaskChipMinutes = 0;
        syncTaskTimeChipsUI();
        if (quickTime && !quickTime.value) quickTime.value = "09:00";
      }
      syncTaskRepeatUI();
    });
    quickForm?.addEventListener("click", (event) => {
      const wdBtn = event?.target?.closest?.(".task-weekday-btn");
      if (wdBtn) {
        event.preventDefault();
        event.stopPropagation();
        const next = wdBtn.getAttribute?.("aria-pressed") !== "true";
        wdBtn.classList?.toggle?.("is-active", next);
        wdBtn.setAttribute?.("aria-pressed", String(next));
        return;
      }
      const chipBtn = event?.target?.closest?.(".task-time-chip");
      if (!chipBtn) return;
      event.preventDefault();
      event.stopPropagation();
      const mins = Number(chipBtn.dataset?.offsetMin || chipBtn.getAttribute?.("data-offset-min")) || 0;
      S.activeTaskChipMinutes = S.activeTaskChipMinutes === mins ? 0 : mins;
      if (S.activeTaskChipMinutes > 0) {
        const quickTime = els.taskQuickTime || F.$("taskQuickTime");
        if (quickTime) quickTime.value = "";
        const repeatSel = F.$("taskQuickRepeat");
        if (repeatSel && repeatSel.value) {
          repeatSel.value = "";
          syncTaskRepeatUI();
        }
      }
      syncTaskTimeChipsUI();
    });
    (els.taskQuickTime || F.$("taskQuickTime"))?.addEventListener("change", () => {
      if ((els.taskQuickTime || F.$("taskQuickTime"))?.value) {
        S.activeTaskChipMinutes = 0;
        syncTaskTimeChipsUI();
      }
    });
    quickForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const quickInput = els.taskQuickInput || F.$("taskQuickInput");
      const quickTime = els.taskQuickTime || F.$("taskQuickTime");
      if (!quickInput) return;
      clearTimeout(S.notchCollapseTimer);
      F.clearMomentaryExpansionTimer();
      S.wasCollapsedBeforeMomentary = false;
      const wasInNotifs = S.stageView === "notifs" || document.activeElement === quickInput;
      const ok = await F.createQuickTask(quickInput.value, {
        explicitTime: quickTime?.value || "",
        chipOffsetMin: S.activeTaskChipMinutes,
      });
      if (ok) {
        quickInput.value = "";
        if (quickTime) quickTime.value = "";
        S.activeTaskChipMinutes = 0;
        syncTaskTimeChipsUI();
        resetTaskRepeatUI();
      }
      if (wasInNotifs && S.notchExpanded && S.stageView !== "notifs") {
        F.setStageView("notifs");
      }
    });

    const buttons = F.$("eventButtons");
    if (buttons) {
      for (const [label, event] of C.SAMPLE_EVENTS) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => F.handleEvent(structuredClone(event)));
        buttons.append(button);
      }
    }

    F.renderSkinCards();
    F.logActivity("ready", `Avatar activo: ${F.skin().name}`);

    F.$("coreForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      if (S.core) {
        S.core.authError = false;
        S.core.authErrorMsg = "";
        S.core.retry = 1000;
      }
      F.connectCore(F.$("coreUrl").value.trim(), els.coreToken?.value.trim() || "");
    });
    els.clearLog?.addEventListener("click", () => {
      els.eventLog?.replaceChildren();
    });
  }

  Object.assign(F, { renderSkinCards, setupControlsSettings, setupControlsMoodDrawer, setupControlsTasksAndCore });

  window.addEventListener("storage", (event) => {
    if (event.key !== C.STORAGE_KEY || !event.newValue) return;
    try {
      const updated = JSON.parse(event.newValue);
      if (updated.skin && updated.skin !== S.pet.skin) {
        S.pet.skin = updated.skin;
        F.preload(F.skin());
        F.syncMiniThumb?.();
        F.renderPixel();
        F.show(S.current);
        F.updateStageBadges();
        F.updateAllMarquees();
        F.renderSkinCards();
      }
      if (updated.glass && updated.glass !== S.pet.glass) {
        F.setGlassMode(updated.glass, { persist: false });
      }
      if (typeof updated.privateMode === "boolean" && updated.privateMode !== S.pet.privateMode) {
        F.setPrivateMode(updated.privateMode, { persist: false });
      }
      if (typeof updated.autoExpandEvents === "boolean" && updated.autoExpandEvents !== S.pet.autoExpandEvents) {
        F.setAutoExpandMode(updated.autoExpandEvents, { persist: false });
      }
      if (typeof updated.winEventsEnabled === "boolean" && updated.winEventsEnabled !== S.pet.winEventsEnabled) {
        F.setWinEventsEnabled(updated.winEventsEnabled, { persist: false });
      }
    } catch {
      /* Ignorar lecturas parciales */
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
