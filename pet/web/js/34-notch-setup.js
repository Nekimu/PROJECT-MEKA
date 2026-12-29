/* MEKA · Dynamic Island Notch Interactions & Observers */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function canAutoCollapse() {
    if (!S.notchExpanded) return false;
    if (S.pendingConfirmId) return false;
    if (S.skinsCardOpen) return false;
    if (F.isAnyStageInputActive()) return false;
    if (els.menu && !els.menu.hidden) return false;
    return true;
  }

  function setNotchExpanded(expanded, { force = false, view = null, silent = false } = {}) {
    if (S.notchExpanded === expanded && !force) return;
    clearTimeout(S.notchCollapseTimer);

    if (expanded) {
      S.notchExpanded = true;
      F.clearIslandSubtlePulse();
      S.widthSpring.setParams(4.0, 0.86, 0.2);
      S.heightSpring.setParams(4.0, 0.86, 0.2);
      S.radiusSpring.setParams(4.0, 0.86, 0.2);

      if (typeof window.mekaSetNotchExpanded === "function") {
        window.mekaSetNotchExpanded(true);
      }
      els.stage?.classList.add("is-expanded");
      document.body?.classList.add("notch-is-expanded");

      // Expand into the card of the requested view, pending confirm, or current active brief
      if (view) {
        F.setStageView(view);
      } else if (S.stageView === "notifs" && F.isTaskQuickInputActive()) {
        F.setStageView("notifs");
      } else if (S.pendingConfirmId) {
        F.setStageView("hero");
      } else if (!S.skinsCardOpen) {
        F.setStageView(F.briefToStageView(S.activeBrief));
      }

      if (els.chatForm) {
        els.chatForm.hidden = !S.notchExpanded || (S.stageView !== "hero");
      }

      F.updateStageBadges();
      F.syncVisibleStacks();
      F.syncMediaTickerState();
      F.syncParticleTimers?.();
      F.syncAvatarScene?.();
      if (S.heightUpdateRafId !== null) {
        cancelAnimationFrame(S.heightUpdateRafId);
        S.heightUpdateRafId = null;
      }
      F.refreshExpandedTargetHeight();
      F.startSpring();

      if (!silent && S.stageView === "hero" && !S.hasDockMessage && !S.pendingConfirmId) {
        F.say(S.pet.sleeping ? F.line("sleeping") : F.line("greet"));
      }
    } else {
      if (!force && !F.canAutoCollapse()) return;

      F.clearMomentaryExpansionTimer();
      S.wasCollapsedBeforeMomentary = false;
      if (S.compactNotifActive) {
        F.exitCompactNotifState();
      }
      if (els.proactiveBanner && !els.proactiveBanner.hidden) {
        S.activeProactiveAlert = null;
        els.proactiveBanner.hidden = true;
        delete els.proactiveBanner.dataset.kind;
      }
      if (els.radarBanner && !els.radarBanner.hidden) {
        F.clearRadarAutoHideTimer();
        S.activeRadarAlert = null;
        S.radarAutoHideDeadline = 0;
        S.radarRemainingMs = 0;
        S.radarBannerHovered = false;
        els.radarBanner.hidden = true;
      }

      if (S.skinsCardOpen) {
        F.setSkinsCardOpen(false);
      }
      if (S.heroMoodDrawerOpen) {
        F.setHeroMoodDrawerOpen(false);
      }

      S.notchExpanded = false;
      if (S.heightUpdateRafId !== null) {
        cancelAnimationFrame(S.heightUpdateRafId);
        S.heightUpdateRafId = null;
      }
      S.widthSpring.setParams(4.6, 0.92, 0.0);
      S.heightSpring.setParams(4.6, 0.92, 0.0);
      S.radiusSpring.setParams(4.6, 0.92, 0.0);

      if (els.chatForm) {
        els.chatForm.hidden = !S.notchExpanded || (S.stageView !== "hero");
      }

      els.stage?.classList.remove("is-expanded");
      document.body?.classList.remove("notch-is-expanded");
      F.syncMediaTickerState();
      F.syncParticleTimers?.();
      F.syncAvatarScene?.();
      F.syncMiniThumb?.();
      F.startSpring();

      if (typeof window.mekaSetNotchExpanded === "function") {
        window.mekaSetNotchExpanded(false);
      }
    }
  }

  function scheduleNotchCollapse(delay = 450) {
    clearTimeout(S.notchCollapseTimer);
    S.notchCollapseTimer = setTimeout(() => {
      F.setNotchExpanded(false);
    }, delay);
  }

  function expandNotchTemporarily(ttl = 6000) {
    F.setNotchExpanded(true);
    clearTimeout(S.notchAutoExpandTimer);
    S.notchAutoExpandTimer = setTimeout(() => {
      if (!F.isStageHovered() && F.canAutoCollapse()) {
        F.setNotchExpanded(false);
      }
    }, ttl);
  }

  function engageStageInput({ keepNotifsView = false } = {}) {
    clearTimeout(S.stageInputFocusOutTimer);
    S.stageInputFocusOutTimer = null;
    clearTimeout(S.notchCollapseTimer);
    F.clearMomentaryExpansionTimer();
    S.wasCollapsedBeforeMomentary = false;
    if (!S.notchExpanded) {
      F.setNotchExpanded(true, keepNotifsView ? { view: "notifs", silent: true } : { silent: true });
    } else if (keepNotifsView && S.stageView !== "notifs") {
      F.setStageView("notifs");
    }
    if (typeof window.mekaWantsKeyboard === "function") {
      window.mekaWantsKeyboard(true);
    }
  }

  function scheduleStageInputFocusOutCheck() {
    clearTimeout(S.stageInputFocusOutTimer);
    S.stageInputFocusOutTimer = setTimeout(() => {
      S.stageInputFocusOutTimer = null;
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (F.isStageInputElement(active)) {
        return;
      }
      if (typeof window.mekaWantsKeyboard === "function") {
        window.mekaWantsKeyboard(false);
      }
      if (!F.isStageHovered() && F.canAutoCollapse()) {
        F.scheduleNotchCollapse(350);
      }
    }, 40);
  }

  function setupNotch() {
    if (!els.stage || S.notchSetupBound) return;
    S.notchSetupBound = true;

    // Reportar el rectángulo inicial de la Dynamic Island a Go para click-through exacto
    setTimeout(F.reportIslandRect, 80);
    window.addEventListener("resize", F.reportIslandRect);

    // Alternar entre píldora y modo desplegado al hacer clic explícito en el notch
    els.stage.addEventListener("click", (event) => {
      if (S.stageWasDragged) {
        S.stageWasDragged = false;
        return;
      }
      if (S.compactNotifActive) {
        return;
      }
      // Ignorar clics en botones de acción (drawer, menú, chips), inputs, formularios o dots de paginación
      if (
        event.target?.closest?.("button") ||
        event.target?.closest?.("input") ||
        event.target?.closest?.("textarea") ||
        event.target?.closest?.("form") ||
        event.target?.closest?.(".brief-dots")
      ) {
        return;
      }
      // Si está expandido y el clic es en el cuerpo inferior (mascota, dock), mantener desplegado para interactuar
      if (S.notchExpanded && !event.target?.closest?.("#stageTop")) return;
      // En modo colapsado: cualquier clic despliega.
      // En modo desplegado: un clic en la cabecera (#stageTop) repliega a píldora.
      F.setNotchExpanded(!S.notchExpanded);
    });

    // Auto-colapso suave al salir el cursor o trackpad del área extendida
    els.stage.addEventListener("mouseleave", () => {
      if (!S.notchExpanded) F.syncMiniThumb?.();
      if (S.compactNotifActive) {
        F.resumeCompactNotifAutoHide();
        return;
      }
      if (S.activeRadarAlert) {
        F.resumeRadarAutoHide();
      }
      if (F.isAnyStageInputActive()) {
        clearTimeout(S.notchCollapseTimer);
        F.clearMomentaryExpansionTimer();
        S.wasCollapsedBeforeMomentary = false;
        return;
      }
      if (S.wasCollapsedBeforeMomentary) {
        const remaining = Math.max(450, S.momentaryCollapseAt - Date.now(), S.activeRadarAlert ? S.radarRemainingMs : 0);
        F.scheduleMomentaryCollapse(remaining);
      } else if (F.canAutoCollapse()) {
        F.scheduleNotchCollapse(350);
      }
    });

    // Al pasar el cursor solo mantiene la isla abierta si ya estaba desplegada; nunca auto-despliega
    els.stage.addEventListener("mouseenter", () => {
      clearTimeout(S.notchCollapseTimer);
      if (!S.notchExpanded) F.syncMiniThumb?.();
      if (S.compactNotifActive) {
        F.pauseCompactNotifAutoHide();
      }
      if (S.activeRadarAlert) {
        F.pauseRadarAutoHide();
      }
    });

    // Si la ventana pierde foco (ej. clic en otra app), replegar automáticamente a píldora
    window.addEventListener("blur", () => {
      if (S.compactNotifActive) {
        F.resumeCompactNotifAutoHide();
        return;
      }
      if (!F.isAnyStageInputActive() && F.canAutoCollapse()) {
        F.scheduleNotchCollapse(200);
      }
    });

    // Clic fuera del contenido (light-dismiss moderno estilo Samsung Brief / dialog)
    document.addEventListener("click", (event) => {
      if (!S.notchExpanded) return;
      if (!els.stage.contains(event.target) && !F.isAnyStageInputActive() && F.canAutoCollapse()) {
        F.setNotchExpanded(false);
      }
    });

    // Tecla Escape: 1 acción por pulsación con prioridad estricta (input -> menú -> confirm -> overlay -> vista -> colapsar)
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const active = typeof document !== "undefined" ? document.activeElement : null;
      const activeInput = F.isInputLikeElement(event.target)
        ? event.target
        : (F.isInputLikeElement(active) ? active : null);
      if (activeInput) {
        event.preventDefault?.();
        event.stopPropagation?.();
        if (typeof activeInput.blur === "function") activeInput.blur();
        return;
      }
      if (els.menu && !els.menu.hidden) {
        event.preventDefault?.();
        event.stopPropagation?.();
        F.closeMenu();
        return;
      }
      if (S.pendingConfirmId) {
        event.preventDefault?.();
        event.stopPropagation?.();
        F.resolveConfirmation(false);
        return;
      }
      if (els.stage?.classList.contains("is-screenshot-hidden")) {
        F.restoreScreenshotHidden();
      } else if (S.heroMoodDrawerOpen) {
        F.setHeroMoodDrawerOpen(false);
      } else if (S.skinsCardOpen) {
        F.setSkinsCardOpen(false);
      } else if (S.stageView === "settings" || S.stageView === "focus") {
        F.setStageView("hero");
      } else if (S.notchExpanded) {
        F.setNotchExpanded(false, { force: true });
      }
    });

    // Mantener expandido y gestionar foco nativo (WS_EX_NOACTIVATE) mientras cualquier input de stage tenga foco
    const bindStageInputGuards = (inputEl, { keepNotifsView = false } = {}) => {
      if (!inputEl) return;
      const activate = () => F.engageStageInput({ keepNotifsView });
      inputEl.addEventListener("focus", activate);
      inputEl.addEventListener("pointerdown", activate);
      inputEl.addEventListener("input", activate);
      inputEl.addEventListener("blur", F.scheduleStageInputFocusOutCheck);
    };

    bindStageInputGuards(els.chatInput, { keepNotifsView: false });
    const pInput = F.$("promptInput");
    if (pInput && pInput !== els.chatInput) {
      bindStageInputGuards(pInput, { keepNotifsView: false });
    }
    bindStageInputGuards(els.taskQuickInput || F.$("taskQuickInput"), { keepNotifsView: true });

    els.stage.addEventListener("pointerdown", (event) => {
      const target = event.target;
      const inQuickForm = Boolean(target?.closest?.("#taskQuickForm"));
      if (inQuickForm || F.isInputLikeElement(target)) {
        clearTimeout(S.stageInputFocusOutTimer);
        S.stageInputFocusOutTimer = null;
        clearTimeout(S.notchCollapseTimer);
        F.clearMomentaryExpansionTimer();
        S.wasCollapsedBeforeMomentary = false;
        if (inQuickForm && S.notchExpanded && S.stageView !== "notifs") {
          F.setStageView("notifs");
        }
        if (typeof window.mekaWantsKeyboard === "function" && F.isInputLikeElement(target)) {
          window.mekaWantsKeyboard(true);
        }
      }
    });

    els.stage.addEventListener("input", (event) => {
      if (!F.isInputLikeElement(event.target)) return;
      const quickInput = els.taskQuickInput || F.$("taskQuickInput");
      F.engageStageInput({ keepNotifsView: event.target === quickInput });
    });

    els.stage.addEventListener("focusin", (event) => {
      if (!F.isInputLikeElement(event.target)) return;
      const quickInput = els.taskQuickInput || F.$("taskQuickInput");
      F.engageStageInput({ keepNotifsView: event.target === quickInput });
    });

    els.stage.addEventListener("focusout", (event) => {
      if (!F.isInputLikeElement(event.target)) return;
      F.scheduleStageInputFocusOutCheck();
    });

    // Delegación global para inputs dentro/fuera del stage
    document.addEventListener("focusin", (event) => {
      if (!F.isInputLikeElement(event.target)) return;
      if (F.isStageInputElement(event.target)) {
        const quickInput = els.taskQuickInput || F.$("taskQuickInput");
        F.engageStageInput({ keepNotifsView: event.target === quickInput });
      } else if (typeof window.mekaWantsKeyboard === "function") {
        window.mekaWantsKeyboard(true);
      }
    });
    document.addEventListener("focusout", (event) => {
      if (!F.isInputLikeElement(event.target)) return;
      if (F.isStageInputElement(event.target)) {
        F.scheduleStageInputFocusOutCheck();
      } else {
        setTimeout(() => {
          const active = typeof document !== "undefined" ? document.activeElement : null;
          if (!F.isInputLikeElement(active) && typeof window.mekaWantsKeyboard === "function") {
            window.mekaWantsKeyboard(false);
          }
        }, 40);
      }
    });

    // Accesos directos rápidos del HUD (estilo DynamicWin Shortcuts)
    els.hudActionGreet?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.play("greet", F.line("greet"));
    });
    els.hudActionSleep?.addEventListener("click", (event) => {
      event.stopPropagation();
      if (S.pet.sleeping) F.wake();
      else F.sleep();
    });
    els.hudActionStyle?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.toggleStyle();
    });

    // Botones switch de Modo Concentración y Liquid Glass (#focusToggleBtn, #focusCardSwitchBtn, #glassToggleBtn, #focusBadge)
    document.addEventListener("click", (event) => {
      const glassBtn = event.target.closest("#glassToggleBtn");
      if (glassBtn) {
        event.stopPropagation();
        const nextGlass = S.pet.glass === "liquid" ? "normal" : (S.pet.glass === "normal" ? "lite" : "liquid");
        F.setGlassMode(nextGlass);
        return;
      }
      const focusBtn = event.target.closest("#focusToggleBtn, #focusCardSwitchBtn");
      if (focusBtn) {
        event.stopPropagation();
        if (S.focusActive) F.stopFocus();
        else F.startFocus();
        return;
      }
      const focusPill = event.target.closest("#focusBadge");
      if (focusPill && S.focusActive) {
        event.stopPropagation();
        F.stopFocus();
      }
    });

    // ResizeObserver sobre los hijos de contenido (nunca els.stage directo para evitar bucles durante el resorte)
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => {
        if (!S.notchExpanded || S.springAnimId !== null) return;
        F.requestExpandedHeightUpdate();
      });
      const observedTargets = [
        els.stageShelf,
        els.stageHero,
        els.heroMoodDrawer,
        els.heroMoodDrawerPanel,
        els.stageNotifCard,
        els.notifScrollArea,
        els.stageNotifList,
        els.stageSkinsCard,
        els.stageFocusCard,
        els.stageSettingsCard,
        els.mediaWidget,
        els.agentReplyDock,
        els.agentMessageStack || F.$("agentMessageStack"),
        els.proactiveBanner,
        els.radarBanner,
        els.chatForm,
      ];
      for (const target of observedTargets) {
        if (target) ro.observe(target);
      }
    }

    // MutationObserver en #stageShelf para cambios de hidden, open o hijos dinámicos (ignora partículas y resorte activo)
    if (typeof MutationObserver === "function" && els.stageShelf) {
      let shelfMutationRafId = null;
      const mo = new MutationObserver((records) => {
        if (!S.notchExpanded || S.springAnimId !== null || shelfMutationRafId !== null) return;
        if (
          Array.isArray(records) &&
          records.length > 0 &&
          records.every((r) => r.target?.closest?.("#particles, #petSceneFx, #miniParticles"))
        ) {
          return;
        }
        if (typeof requestAnimationFrame === "function") {
          shelfMutationRafId = requestAnimationFrame(() => {
            shelfMutationRafId = null;
            if (S.notchExpanded && S.springAnimId === null) {
              F.requestExpandedHeightUpdate();
            }
          });
        } else {
          F.requestExpandedHeightUpdate();
        }
      });
      mo.observe(els.stageShelf, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "open", "data-stage-view"],
      });
    }
  }

  Object.assign(F, { canAutoCollapse, setNotchExpanded, scheduleNotchCollapse, expandNotchTemporarily, engageStageInput, scheduleStageInputFocusOutCheck, setupNotch });
})(typeof window !== "undefined" ? window : globalThis);
