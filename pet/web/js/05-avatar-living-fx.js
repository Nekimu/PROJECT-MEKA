/* MEKA · Living Avatar, Particles & Subtle Island Pulses */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function scheduleInactivityTimer() {
    clearTimeout(S.inactivityTimer);
    S.inactivityTimer = setTimeout(() => {
      F.handleInactivityTimeout();
    }, C.INACTIVITY_DELAY_MS);
  }

  function enterAutoSleep() {
    clearTimeout(S.localYawnTimer);
    S.localYawnTimer = null;
    S.isLocalYawning = false;
    if (S.pet.sleeping) return;
    S.isAutoSleeping = true;
    S.pet.sleeping = true;
    clearTimeout(S.transientTimer);
    S.transientTimer = null;
    F.setBase("sleeping", { interrupt: true });
    F.show("sleeping");
    F.say(F.line("sleeping"), { suppressAutoExpand: true, pulseState: "sleeping", pulseText: "" });
    F.updateStageBadges();
    F.save();
  }

  function resetInactivityTimer() {
    clearTimeout(S.inactivityTimer);
    clearTimeout(S.localYawnTimer);
    S.localYawnTimer = null;

    // Any mouse/touch/key interaction wakes up to 'idle' and resets the timer
    if (S.isAutoSleeping || S.pet.sleeping) {
      S.isAutoSleeping = false;
      S.pet.sleeping = false;
      S.isLocalYawning = false;
      F.setBase(S.agentWorking ? "working" : "idle", { interrupt: true });
      F.show("idle");
      F.say(F.line("wake"), { suppressAutoExpand: true, pulseState: "idle", pulseText: "" });
      F.save();
    } else if (S.isLocalYawning || S.current === "yawn") {
      S.isLocalYawning = false;
      F.setBase(S.agentWorking ? "working" : "idle", { interrupt: true });
      F.show(S.base);
    }

    F.scheduleInactivityTimer();
  }

  function handleInactivityTimeout() {
    // Si hay telemetría nativa reciente de Windows, suspender fallback local para evitar falsos AFK
    if (S.pet.winEventsEnabled && S.lastNativeIdleAt > 0 && (Date.now() - S.lastNativeIdleAt) < C.NATIVE_IDLE_FRESH_MS) {
      F.scheduleInactivityTimer();
      return;
    }
    if (S.activeMedia && S.activeMedia.playing) {
      F.scheduleInactivityTimer();
      return;
    }
    if (S.agentWorking || S.pendingConfirmId) {
      F.scheduleInactivityTimer();
      return;
    }

    if (!S.pet.sleeping && !S.isLocalYawning) {
      S.isLocalYawning = true;
      clearTimeout(S.transientTimer);
      S.transientTimer = null;
      F.show("yawn");
      F.say(F.line("yawn"), { suppressAutoExpand: true, pulseState: "yawn", pulseText: "Bostezando…" });
      S.localYawnTimer = setTimeout(() => {
        S.localYawnTimer = null;
        S.isLocalYawning = false;
        if (S.pet.winEventsEnabled && S.lastNativeIdleAt > 0 && (Date.now() - S.lastNativeIdleAt) < C.NATIVE_IDLE_FRESH_MS) {
          F.show(S.base);
          F.scheduleInactivityTimer();
          return;
        }
        if ((S.activeMedia && S.activeMedia.playing) || S.agentWorking || S.pendingConfirmId) {
          F.show(S.base);
          F.scheduleInactivityTimer();
          return;
        }
        F.enterAutoSleep();
      }, C.YAWN_DURATION_MS);
    }
  }

  function registerUserActivity() {
    const now = performance.now();
    if (now - S.lastUserActivityTime < 150) return;
    S.lastUserActivityTime = now;
    F.resetInactivityTimer();
  }

  function syncAmbientStandbyTimer() {
    clearInterval(S.ambientStandbyTimer);
    S.ambientStandbyTimer = null;
    if (!S.hostVisible || (typeof document !== "undefined" && document.hidden)) return;
    S.ambientStandbyTimer = setInterval(() => {
      if (!S.hostVisible || (typeof document !== "undefined" && document.hidden)) {
        clearInterval(S.ambientStandbyTimer);
        S.ambientStandbyTimer = null;
        return;
      }
      if (!S.notchExpanded && !F.isStageHovered?.()) return;
      if ((!S.notchExpanded && S.activeBrief !== "avatar") || (S.notchExpanded && S.stageView !== "hero")) return;
      const inputFocused =
        F.isAnyStageInputActive() ||
        document.activeElement === els.promptInput;
      if (
        S.pet.sleeping ||
        S.isAutoSleeping ||
        S.agentWorking ||
        S.pendingConfirmId ||
        S.transientTimer ||
        S.transientEventAction ||
        inputFocused ||
        (S.current !== "idle" && S.current !== "standby")
      ) {
        return;
      }

      S.ambientProactiveStep = (S.ambientProactiveStep + 1) % 8;
      if (S.ambientProactiveStep % 2 === 1) {
        F.show(S.current === "idle" ? "standby" : "idle");
      } else {
        const gestures = ["chill", "love", "curious", "shy"];
        const gesture = gestures[Math.floor(S.ambientProactiveStep / 2) % gestures.length];
        const gestureDuration = gesture === "love" || gesture === "chill" ? 4400 : 3800;
        F.play(gesture, null, { duration: gestureDuration, keepCurrentBrief: true });
        if (!S.notchExpanded && S.activeBrief === "avatar") {
          F.triggerIslandSubtlePulse(gesture);
        }
      }
    }, 18_000);
  }

  function setupLivingAvatarInteractions() {
    const activityEvents = ["pointerdown", "keydown", "wheel", "touchstart"];
    activityEvents.forEach((evt) => {
      window.addEventListener(evt, F.registerUserActivity, { passive: true, capture: true });
    });
    window.addEventListener("pointermove", (e) => {
      if (e.movementX !== 0 || e.movementY !== 0) {
        F.registerUserActivity();
      }
    }, { passive: true, capture: true });

    syncAmbientStandbyTimer();
    F.resetInactivityTimer();
  }

  function triggerSquashAndStretch() {
    const target = els.pet || els.body;
    if (!target) return;
    try {
      target.animate([
        { transform: "scale(1, 1) translateY(0)" },
        { transform: "scale(1.24, 0.76) translateY(8px)" },
        { transform: "scale(0.82, 1.22) translateY(-12px)" },
        { transform: "scale(1.10, 0.92) translateY(3px)" },
        { transform: "scale(0.96, 1.04) translateY(-2px)" },
        { transform: "scale(1, 1) translateY(0)" }
      ], {
        duration: 750,
        easing: "cubic-bezier(0.28, 1.6, 0.45, 1)",
        fill: "none"
      });
    } catch (_) {}
  }

  // ------------------------------------------------------------------ partículas y bocadillo

  function spawnParticles(kind = "sparkle", count = 4) {
    if (!S.hostVisible || (typeof document !== "undefined" && document.hidden) || !els.particles || !kind) return;
    const total = Math.max(1, Math.min(12, Number(count) || 1));
    const zGlyphs = ["z", "z", "Z"];
    const pSpec = kind === "z" ? null : window.MEKA_ICONS?.resolveParticleSpec?.(kind);
    for (let i = 0; i < total; i++) {
      const el = document.createElement("span");
      const seq = S.particleSeq++;
      if (kind === "z") {
        el.className = "particle particle--z";
        el.textContent = zGlyphs[seq % zGlyphs.length];
        el.dataset.zTier = String((seq % 3) + 1);
      } else if (pSpec && pSpec.svg) {
        el.className = "particle particle--svg";
        el.style.setProperty("--p-color", pSpec.color || "#c084fc");
        el.innerHTML = pSpec.svg;
      } else {
        el.className = "particle";
        el.textContent = kind === "food" ? F.pick(F.skin().food) : kind;
      }
      el.style.insetInlineStart = kind === "z" ? `${48 + Math.random() * 24}%` : `${20 + Math.random() * 60}%`;
      const dx = kind === "z" ? Math.round(12 + Math.random() * 22) : Math.round((Math.random() - 0.5) * 56);
      el.style.setProperty("--dx", `${dx}px`);
      const ttlMs = kind === "z" ? 3400 : 1950;
      const cleanup = () => el.remove();
      el.addEventListener("animationend", cleanup, { once: true });
      setTimeout(cleanup, ttlMs);
      els.particles.append(el);
    }
  }

  function startParticles(kind, every = 450) {
    clearInterval(S.particleTimer);
    S.particleTimer = null;
    S.activeParticleKind = kind || null;
    S.activeParticleEvery = every || 450;
    const docHidden = typeof document !== "undefined" && document.hidden;
    if (!S.hostVisible || docHidden || !kind) return;
    F.spawnParticles(kind, 1);
    if (!S.notchExpanded || S.stageView !== "hero") return;
    let tickCount = 0;
    S.particleTimer = setInterval(() => {
      if (!S.hostVisible || (typeof document !== "undefined" && document.hidden) || !S.notchExpanded || S.stageView !== "hero") {
        clearInterval(S.particleTimer);
        S.particleTimer = null;
        return;
      }
      tickCount += 1;
      const headFx = typeof F.getActiveHeadFx === "function" ? F.getActiveHeadFx() : null;
      const emitKind = headFx?.altParticle && headFx.particle === kind && tickCount % 3 === 0
        ? headFx.altParticle
        : kind;
      F.spawnParticles(emitKind, 1);
    }, S.activeParticleEvery);
  }

  function spawnMiniParticles(kind, count = 1) {
    const container = els.miniParticles || F.$("miniParticles");
    if (!S.hostVisible || (typeof document !== "undefined" && document.hidden) || !container || !kind) return;
    const total = Math.max(1, Math.min(6, Number(count) || 1));
    const zGlyphs = ["z", "z", "Z"];
    const pSpec = kind === "z" ? null : window.MEKA_ICONS?.resolveParticleSpec?.(kind);

    for (let i = 0; i < total; i++) {
      while (container.childElementCount >= 8) {
        container.firstElementChild?.remove();
      }
      const el = document.createElement("span");
      const idx = S.miniParticleSeq++;
      if (kind === "z") {
        el.className = "mini-particle mini-particle--z";
        el.textContent = zGlyphs[idx % zGlyphs.length];
        el.dataset.zTier = String((idx % 3) + 1);
      } else if (pSpec && pSpec.svg) {
        el.className = "mini-particle mini-particle--fx mini-particle--svg";
        el.style.setProperty("--p-color", pSpec.color || "#c084fc");
        el.innerHTML = pSpec.svg;
      } else {
        el.className = "mini-particle mini-particle--fx";
        el.textContent = kind === "food" ? F.pick(F.skin().food) : kind;
      }
      const offsetX = Math.round(Math.random() * 14);
      const driftX = kind === "z"
        ? 8 + Math.round(Math.random() * 10)
        : -3 + Math.round(Math.random() * 13);
      el.style.setProperty("--mini-x", `${50 + offsetX}%`);
      el.style.setProperty("--mini-dx", `${driftX}px`);
      el.style.setProperty("--dx", `${driftX}px`);
      el.style.animationDelay = `${i * (kind === "z" ? 160 : 110)}ms`;
      const ttlMs = kind === "z" ? 3300 + i * 160 : 1950 + i * 110;
      const cleanup = () => el.remove();
      el.addEventListener("animationend", cleanup, { once: true });
      setTimeout(cleanup, ttlMs);
      container.append(el);
    }
  }

  function isStableCollapsedMiniState() {
    return (
      !S.notchExpanded &&
      !S.islandPulseTimer &&
      ["idle", "standby", "focus", "working", "sleeping"].includes(S.current)
    );
  }

  function startMiniParticles(kind, every = 1100) {
    clearInterval(S.miniParticleTimer);
    S.miniParticleTimer = null;
    S.activeMiniParticleKind = kind || null;
    S.activeMiniParticleEvery = Math.max(2600, Number(every) || 2600);
    const docHidden = typeof document !== "undefined" && document.hidden;
    if (!S.hostVisible || docHidden || !kind) {
      return;
    }
    F.spawnMiniParticles(kind, 1);
    if (S.activeBrief !== "avatar" || isStableCollapsedMiniState()) return;
    S.miniParticleTimer = setInterval(() => {
      if (
        !S.hostVisible ||
        (typeof document !== "undefined" && document.hidden) ||
        S.activeBrief !== "avatar" ||
        isStableCollapsedMiniState()
      ) {
        clearInterval(S.miniParticleTimer);
        S.miniParticleTimer = null;
        return;
      }
      F.spawnMiniParticles(kind, 1);
    }, S.activeMiniParticleEvery);
  }

  function syncParticleTimers() {
    const docHidden = typeof document !== "undefined" && document.hidden;
    if (!S.hostVisible || docHidden) {
      clearInterval(S.particleTimer);
      S.particleTimer = null;
      clearInterval(S.miniParticleTimer);
      S.miniParticleTimer = null;
      return;
    }
    if (S.notchExpanded && S.stageView === "hero") {
      if (!S.particleTimer && S.activeParticleKind) {
        startParticles(S.activeParticleKind, S.activeParticleEvery);
      }
    } else if (S.particleTimer) {
      clearInterval(S.particleTimer);
      S.particleTimer = null;
    }
    if (S.activeBrief === "avatar" && !isStableCollapsedMiniState()) {
      if (!S.miniParticleTimer && S.activeMiniParticleKind) {
        startMiniParticles(S.activeMiniParticleKind, S.activeMiniParticleEvery);
      }
    } else if (S.miniParticleTimer) {
      clearInterval(S.miniParticleTimer);
      S.miniParticleTimer = null;
    }
  }

  function syncNotifBrandColorOnStage() {
    if (!els.stage) return;
    if (S.notificationInbox.length > 0) {
      const topSpec = F.getNotificationBrandSpec(
        S.notificationInbox[0].app,
        S.notificationInbox[0].detectTitle || S.notificationInbox[0].title,
        S.notificationInbox[0].detectBody || S.notificationInbox[0].body,
        S.notificationInbox[0].aumid
      );
      els.stage.style.setProperty("--notif-brand-color", topSpec.color);
    } else {
      els.stage.style.removeProperty("--notif-brand-color");
    }
  }

  function clearIslandSubtlePulse({ sync = true } = {}) {
    clearTimeout(S.islandPulseTimer);
    S.islandPulseTimer = null;
    S.islandPulsePreviewText = null;
    S.islandPulsePreviewIconSvg = "";
    S.islandPulsePreviewColor = "";
    if (els.stage) {
      els.stage.classList.remove("is-island-pulsing");
      delete els.stage.dataset.islandPulse;
      F.syncNotifBrandColorOnStage();
    }
    if (sync) {
      F.syncIslandIllumination({ animate: false });
    }
    F.syncMiniThumb?.();
  }

  function clearIslandMediaGlow() {
    clearTimeout(S.mediaGlowTimer);
    S.mediaGlowTimer = null;
    if (els.stage) {
      els.stage.classList.remove("is-media-glow");
      if (els.stage.dataset.islandPulse === "media") {
        delete els.stage.dataset.islandPulse;
      }
    }
  }

  function triggerIslandMediaGlow(previewText = "") {
    if (!els.stage) return;
    clearTimeout(S.mediaGlowTimer);
    if (!S.notchExpanded) {
      els.stage.classList.remove("is-media-glow");
      void els.stage.offsetWidth;
      els.stage.classList.add("is-media-glow");
      els.stage.dataset.islandPulse = "media";
    }
    if (previewText && S.activeBrief === "media" && els.briefMediaTitle) {
      F.checkAndApplyMarquee(els.briefMediaTitle, { marquee360: true, text: previewText });
    }
    S.mediaGlowTimer = setTimeout(() => {
      S.mediaGlowTimer = null;
      if (els.stage) {
        els.stage.classList.remove("is-media-glow");
        if (els.stage.dataset.islandPulse === "media") {
          delete els.stage.dataset.islandPulse;
        }
      }
    }, 3600);
  }

  function triggerIslandSubtlePulse(state = S.current, previewText = "", { pulseKey = null, brandColor = null, brandColor2 = null, iconSvg = "", particleKind = null } = {}) {
    if (S.notchExpanded || !els.stage) return;
    clearTimeout(S.islandPulseTimer);
    const resolvedState = F.validState(state) || S.current || "idle";
    const pulseDataset = pulseKey || resolvedState;
    const fx = C.FX[resolvedState] || C.FX.idle;

    els.stage.classList.remove("is-island-pulsing");
    void els.stage.offsetWidth;
    if (brandColor) {
      els.stage.style.setProperty("--notif-brand-color", brandColor);
      if (pulseKey !== "notif") {
        els.stage.style.setProperty("--island-illum-1", brandColor);
        els.stage.style.setProperty("--island-illum-2", brandColor2 || brandColor);
      }
    } else {
      F.syncNotifBrandColorOnStage();
    }
    els.stage.dataset.islandPulse = pulseDataset;
    els.stage.classList.add("is-island-pulsing");
    F.syncMiniThumb?.();

    const miniKind =
      particleKind ||
      fx.miniParticle ||
      (fx.particle && fx.particle !== "food" ? fx.particle : (previewText ? "sparkle" : null));
    if (miniKind) {
      F.spawnMiniParticles(miniKind, resolvedState === "love" || resolvedState === "celebrate" ? 3 : 2);
    }

    const cleanPreview = String(previewText || "").replace(/\s+/g, " ").trim();
    if (cleanPreview && S.activeBrief === "avatar" && els.stateLabel) {
      const clipped = cleanPreview.length > 48 ? `${cleanPreview.slice(0, 47)}…` : cleanPreview;
      S.islandPulsePreviewText = clipped;
      S.islandPulsePreviewIconSvg = iconSvg || "";
      S.islandPulsePreviewColor = brandColor || "";
      F.setStateLabelContent(els.stateLabel, clipped, S.islandPulsePreviewIconSvg, S.islandPulsePreviewColor);
      if (!S.islandPulsePreviewIconSvg) {
        requestAnimationFrame(() => {
          if (els.stateLabel && !S.notchExpanded && S.islandPulsePreviewText === clipped && !els.stateLabel.classList.contains("has-inline-icon")) {
            F.checkAndApplyMarquee(els.stateLabel, { text: clipped });
          }
        });
      }
    } else {
      S.islandPulsePreviewText = null;
      S.islandPulsePreviewIconSvg = "";
      S.islandPulsePreviewColor = "";
    }

    S.islandPulseTimer = setTimeout(() => {
      S.islandPulseTimer = null;
      S.islandPulsePreviewText = null;
      S.islandPulsePreviewIconSvg = "";
      S.islandPulsePreviewColor = "";
      if (els.stage) {
        els.stage.classList.remove("is-island-pulsing");
        if (!(els.stage.classList.contains("is-media-glow") && els.stage.dataset.islandPulse === "media")) {
          delete els.stage.dataset.islandPulse;
        }
        F.syncNotifBrandColorOnStage();
      }
      F.updateStageBadges();
      F.syncIslandIllumination({ animate: false });
      F.syncMiniThumb?.();
    }, 2600);
  }

  Object.assign(F, { scheduleInactivityTimer, enterAutoSleep, resetInactivityTimer, handleInactivityTimeout, registerUserActivity, syncAmbientStandbyTimer, setupLivingAvatarInteractions, triggerSquashAndStretch, spawnParticles, startParticles, spawnMiniParticles, startMiniParticles, syncParticleTimers, syncNotifBrandColorOnStage, clearIslandSubtlePulse, clearIslandMediaGlow, triggerIslandMediaGlow, triggerIslandSubtlePulse });
})(typeof window !== "undefined" ? window : globalThis);
