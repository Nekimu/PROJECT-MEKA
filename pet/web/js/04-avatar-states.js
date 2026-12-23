/* MEKA · Avatar Sprites & State Machine */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  C.SPRITE_FALLBACKS = {
    love: "happy",
    yawn: "sleeping",
    charging: "happy",
    gaming: "working",
    focus: "thinking",
    dizzy: "error",
  };

  function spriteFor(state) {
    const sk = F.skin();
    const keys =
      sk.states[state] ||
      (C.SPRITE_FALLBACKS[state] ? sk.states[C.SPRITE_FALLBACKS[state]] : null) ||
      sk.states.idle;
    const key = F.pick(keys);
    return sk.sprites[key] || sk.sprites.idle;
  }

  function resolveMiniThumbHeadKey(state) {
    const skinId = S.pet?.skin || "hana";
    const heads = root.MEKA_SCENES?.skinParts?.[skinId]?.heads;
    const st = String(state || S.current || "idle");
    const explicitHead = S.manualHeadOverride || S.pet?.headVariant || "";
    if (!heads) return explicitHead || "default";
    return (
      (explicitHead && heads[explicitHead] && explicitHead) ||
      ((st === "sleeping" || st === "yawn") && heads.sleep_cozy && "sleep_cozy") ||
      (st === "gaming" && heads.gaming_headset && "gaming_headset") ||
      ((st === "focus" || st === "working") && heads.focus_glasses && "focus_glasses") ||
      "default"
    );
  }

  function getActiveHeadKey() {
    if (S.activeHeadKey && S.activeHeadKey !== "default") return S.activeHeadKey;
    return resolveMiniThumbHeadKey(S.current);
  }

  function getActiveHeadFx() {
    return C.HEAD_FX?.[getActiveHeadKey()] || null;
  }

  function miniThumbSrcFor(state, fallbackSrc = "") {
    const skinId = S.pet?.skin || "hana";
    const heads = root.MEKA_SCENES?.skinParts?.[skinId]?.heads;
    if (heads) {
      const key = resolveMiniThumbHeadKey(state);
      const isIdleCollapsed =
        !S.notchExpanded &&
        !S.islandPulseTimer &&
        !F.isStageHovered?.() &&
        key === "default";
      if (isIdleCollapsed) {
        return `skins/${skinId}/heads/mini_static.webp`;
      }
      if (heads[key]) return heads[key];
    }
    return fallbackSrc || F.skin()?.sprites?.idle || "";
  }

  function syncMiniThumb(fallbackSrc = "") {
    const miniEl = els.miniThumb || F.$("miniThumb");
    if (!miniEl) return;
    const skinId = S.pet?.skin || "hana";
    const headKey = resolveMiniThumbHeadKey(S.current);
    const miniSrc = miniThumbSrcFor(S.current, fallbackSrc);
    miniEl.dataset.skin = skinId;
    miniEl.dataset.headVariant = headKey;
    miniEl.dataset.miniFramed = miniSrc.endsWith("/mini_static.webp")
      ? "tight"
      : (miniSrc.includes("/heads/") ? "full" : "legacy");
    if (miniSrc && miniEl.getAttribute("src") !== miniSrc) miniEl.src = miniSrc;
  }

  function setSprite(src) {
    syncMiniThumb(src);
    const imgEl = els.img || F.$("petImg") || F.$("sprite");
    if (imgEl && imgEl.getAttribute("src") !== src) imgEl.src = src;
    else F.renderPixel();
  }

  function preload(sk) {
    const skinId = sk?.id || S.pet?.skin || "hana";
    const parts = root.MEKA_SCENES?.skinParts?.[skinId];
    const run = () => {
      const srcs = parts
        ? [parts.bodies?.standing, parts.heads?.default].filter(Boolean)
        : [sk?.sprites?.idle].filter(Boolean);
      for (const src of srcs) {
        new Image().src = src;
      }
    };
    if (typeof root.requestIdleCallback === "function") {
      root.requestIdleCallback(run, { timeout: 2000 });
    } else {
      setTimeout(run, 1500);
    }
  }

  function renderPixel() {
    const imgEl = els.img || F.$("petImg") || F.$("sprite");
    els.pet?.classList.add("is-smooth");
    els.stage?.classList.add("is-smooth");
    document.documentElement.dataset.style = "anime";
    if (imgEl) imgEl.hidden = false;
    if (els.pixel) els.pixel.hidden = true;
    if (els.styleIndicator) {
      els.styleIndicator.textContent = "Chibi HD";
    }
  }

  Object.assign(F, { spriteFor, miniThumbSrcFor, syncMiniThumb, setSprite, preload, renderPixel, setStateLabelContent, computeMoodSpec, computeMoodLabel, updateStageBadges, triggerTransientAvatarReaction, clearTempBodyMotion, triggerTempBodyMotion, syncAvatarParticlesForState, getActiveHeadKey, getActiveHeadFx, show, play, setBase, setState, sleep, wake });

  els.img?.addEventListener("load", F.renderPixel);

  // ------------------------------------------------------------------ máquina de estados del avatar

  function setStateLabelContent(labelEl, text, iconSvg = "", iconColor = "") {
    if (!labelEl) return;
    const raw = String(text || "");
    labelEl.setAttribute("data-raw-text", raw);
    labelEl.classList.remove("is-marquee", "is-marquee-360");
    if (iconSvg) {
      labelEl.classList.add("has-inline-icon");
      if (iconColor) {
        labelEl.style.setProperty("--state-icon-color", iconColor);
      } else {
        labelEl.style.removeProperty("--state-icon-color");
      }
      if (typeof labelEl.replaceChildren === "function") {
        const iconSpan = document.createElement("span");
        iconSpan.className = "state-inline-icon";
        iconSpan.setAttribute("aria-hidden", "true");
        iconSpan.innerHTML = iconSvg;
        const textSpan = document.createElement("span");
        textSpan.className = "state-inline-text";
        textSpan.textContent = raw;
        labelEl.replaceChildren(iconSpan, textSpan);
      } else {
        labelEl.textContent = "";
        const iconSpan = document.createElement("span");
        iconSpan.className = "state-inline-icon";
        iconSpan.setAttribute("aria-hidden", "true");
        iconSpan.innerHTML = iconSvg;
        const textSpan = document.createElement("span");
        textSpan.className = "state-inline-text";
        textSpan.textContent = raw;
        labelEl.appendChild(iconSpan);
        labelEl.appendChild(textSpan);
      }
    } else {
      labelEl.classList.remove("has-inline-icon");
      labelEl.style.removeProperty("--state-icon-color");
      labelEl.textContent = raw;
    }
  }

  function computeMoodSpec() {
    if (!S.notchExpanded && S.activeBrief === "avatar" && S.islandPulsePreviewText) {
      return {
        text: S.islandPulsePreviewText,
        iconSvg: S.islandPulsePreviewIconSvg || "",
        iconColor: S.islandPulsePreviewColor || "",
        particle: null,
      };
    }
    const fx = C.FX[S.current] || C.FX.idle;
    const isOffline = !S.core.connected && S.core.offline;
    if (isOffline) return { text: "Core desconectado", iconSvg: "", iconColor: "", particle: null };
    if (S.transientEventAction) return { text: "Activo", iconSvg: "", iconColor: "", particle: null };
    if (S.pet.sleeping || S.isAutoSleeping || S.current === "sleeping") {
      return {
        text: S.pet.skin === "hana" ? "AFK · Zzz" : "En reposo · Zzz",
        iconSvg: "",
        iconColor: "",
        particle: null,
      };
    }
    if (S.activeWindowsContextSpec && (S.current === "focus" || S.current === "gaming")) {
      if ((S.activeWindowsContext === "coding" && S.current === "focus") ||
          (S.activeWindowsContext === "gaming" && S.current === "gaming") ||
          (S.activeWindowsContext === "meeting" && S.current === "focus")) {
        return {
          text: S.activeWindowsContextSpec.label,
          iconSvg: S.activeWindowsContextSpec.svg || "",
          iconColor: S.activeWindowsContextSpec.color || "",
          particle: S.activeWindowsContextSpec.particle || null,
        };
      }
    }
    if (S.focusActive) {
      return {
        text: "Concentración",
        iconSvg: window.MEKA_ICONS?.UI_ICONS?.focus || "",
        iconColor: "#38bdf8",
        particle: "focus",
      };
    }
    return { text: fx.label, iconSvg: "", iconColor: "", particle: null };
  }

  function computeMoodLabel() {
    return F.computeMoodSpec().text;
  }

  function updateStageBadges() {
    const sk = F.skin();
    const fx = C.FX[S.current] || C.FX.idle;
    if (els.stage) els.stage.dataset.state = S.current;

    const cleanName = F.getCleanAvatarName(sk);
    const displayName = S.transientEventAction
      ? `${cleanName} · ${S.transientEventAction}`
      : cleanName;

    if (els.skinNameLabel) {
      els.skinNameLabel.textContent = displayName;
      els.skinNameLabel.setAttribute("data-raw-text", displayName);
      els.skinNameLabel.classList.remove("is-marquee", "is-marquee-360");
    }
    if (els.bubbleSpeaker) els.bubbleSpeaker.textContent = cleanName;
    if (els.agentDockSpeaker) els.agentDockSpeaker.textContent = cleanName;
    const chatInputEl = els.chatInput || F.$("chatInput");
    if (chatInputEl) {
      chatInputEl.placeholder = `Habla con ${cleanName}…`;
      chatInputEl.setAttribute("aria-label", `Mensaje para ${cleanName}`);
    }
    (els.agentReplyDock || F.$("agentReplyDock"))?.setAttribute("aria-label", `Última respuesta de ${cleanName}`);
    (els.agentMessageStack || F.$("agentMessageStack"))?.setAttribute("aria-label", `Últimos mensajes de ${cleanName}`);

    const moodSpec = F.computeMoodSpec();
    const moodLabel = moodSpec.text;

    const sleepSwitch = els.sleepToggleBtn || F.$("sleepToggleBtn");
    if (sleepSwitch) {
      const sleepingNow = Boolean(S.pet.sleeping || S.isAutoSleeping);
      sleepSwitch.classList.toggle("is-active", sleepingNow);
      sleepSwitch.setAttribute("aria-checked", String(sleepingNow));
      sleepSwitch.setAttribute("title", `Poner o despertar a ${cleanName}`);
    }

    if (els.stateLabel) {
      F.setStateLabelContent(els.stateLabel, moodLabel, moodSpec.iconSvg, moodSpec.iconColor);
      const neonKey = `${S.current}:${moodSpec.iconColor || ""}`;
      if (S.lastNeonStateKey !== neonKey) {
        S.lastNeonStateKey = neonKey;
        clearTimeout(S.stateNeonIgniteTimer);
        els.stateLabel.classList.remove("is-neon-ignite");
        void els.stateLabel.offsetWidth;
        els.stateLabel.classList.add("is-neon-ignite");
        S.stateNeonIgniteTimer = setTimeout(() => {
          els.stateLabel?.classList.remove("is-neon-ignite");
        }, 480);
      }
    }
    if (els.hudMoodText) els.hudMoodText.textContent = moodLabel;
    if (els.hudMoodIcon) {
      const icons = window.MEKA_ICONS;
      const moodSvg = moodSpec.iconSvg || icons?.MOOD_ICONS?.[S.current] || icons?.UI_ICONS?.sparkleMini;
      if (moodSvg) els.hudMoodIcon.innerHTML = moodSvg;
    }
    if (els.hudSkinText) els.hudSkinText.textContent = cleanName;
    if (els.hudActionSleepLabel) els.hudActionSleepLabel.textContent = S.pet.sleeping ? "Despertar" : "Reposo";
    if (els.hudActionSleepIcon) {
      const sIcons = window.MEKA_ICONS?.SETTINGS_ICONS;
      const svgIcon = S.pet.sleeping ? sIcons?.themeLight : sIcons?.sleep;
      if (svgIcon) els.hudActionSleepIcon.innerHTML = svgIcon;
    }
    if (els.hudActionStyleLabel) els.hudActionStyleLabel.textContent = "Chibi HD";
    const moodBar = els.heroMoodBar || F.$("heroMoodBar");
    if (moodBar) {
      moodBar.querySelectorAll("button[data-mood]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.mood === S.current);
      });
    }
    F.syncIslandIllumination({ animate: S.activeBrief === "avatar" });
  }

  function triggerTransientAvatarReaction({ actionText, mood = "happy", durationMs = 4500 }) {
    clearTimeout(S.transientEventTimer);
    clearTimeout(S.transientTimer);
    S.transientTimer = null;
    S.transientEventAction = actionText;

    if (S.pet.sleeping) {
      S.isAutoSleeping = false;
      S.pet.sleeping = false;
    }

    const resolvedMood = F.normalizeEmotion(mood) || "happy";
    const targetMood = (F.skin().states && F.skin().states[resolvedMood]) ? resolvedMood : "happy";
    F.show(targetMood);
    F.updateStageBadges();
    F.resetInactivityTimer();

    S.transientEventTimer = setTimeout(() => {
      S.transientEventAction = null;
      if (!S.agentWorking && !S.pet.sleeping) {
        F.show("idle");
        F.setBase("idle");
      }
      F.updateStageBadges();
    }, durationMs);
  }

  function clearTempBodyMotion({ restore = true } = {}) {
    clearTimeout(S.tempBodyMotionTimer);
    S.tempBodyMotionTimer = null;
    S.activeTempBodyMotion = null;
    if (restore && els.body) {
      const fx = C.FX[S.current] || C.FX.idle;
      els.body.dataset.motion = fx.motion;
    }
  }

  function triggerTempBodyMotion(motion, ms = 1800) {
    if (!els.body || !motion) return;
    clearTimeout(S.tempBodyMotionTimer);
    S.activeTempBodyMotion = motion;
    els.body.dataset.motion = motion;
    S.tempBodyMotionTimer = setTimeout(() => {
      S.tempBodyMotionTimer = null;
      S.activeTempBodyMotion = null;
      if (els.body) {
        const fx = C.FX[S.current] || C.FX.idle;
        els.body.dataset.motion = fx.motion;
      }
    }, Math.max(300, Number(ms) || 1800));
  }

  function syncAvatarParticlesForState(state = S.current || "idle") {
    const fx = C.FX[state] || C.FX.idle;
    const contextParticle =
      S.activeWindowsContextSpec &&
      ((S.activeWindowsContext === "coding" && state === "focus") ||
       (S.activeWindowsContext === "gaming" && state === "gaming") ||
       (S.activeWindowsContext === "meeting" && state === "focus"))
        ? S.activeWindowsContextSpec.particle
        : null;
    const headFx = typeof F.getActiveHeadFx === "function" ? F.getActiveHeadFx() : null;
    const mainKind = contextParticle || fx.particle || headFx?.particle || null;
    const mainEvery = fx.every || headFx?.every || 1550;
    const miniKind = contextParticle || fx.miniParticle || headFx?.miniParticle || null;
    const miniEvery = fx.miniEvery || headFx?.miniEvery || 2800;
    F.startParticles(mainKind, mainEvery);
    F.startMiniParticles(miniKind, miniEvery);
  }

  function show(state) {
    S.current = state;
    F.clearIslandSubtlePulse({ sync: false });
    F.clearTempBodyMotion({ restore: false });
    if (state === "sleeping") {
      clearTimeout(S.transientEventTimer);
      S.transientEventTimer = null;
      S.transientEventAction = null;
    }
    const fx = C.FX[state] || C.FX.idle;
    els.body.dataset.motion = fx.motion;
    els.pet.classList.toggle("is-dim", Boolean(fx.dim));
    const miniEl = els.miniThumb || F.$("miniThumb");
    if (miniEl) {
      miniEl.dataset.miniState = state;
    }
    F.setSprite(F.spriteFor(state));
    F.syncAvatarParticlesForState(state);
    F.updateStageBadges();
    F.syncAvatarScene?.();
  }

  function play(state, text, opts = {}) {
    const {
      particle,
      duration,
      confirmId,
      confirmPreview,
      confirmDanger,
      directToDock,
      dockTone,
      dockBadge,
      forceExpand,
      pulseState,
      pulseText,
      pulseIconSvg,
      dockBrandKey,
      dockBadgeSvg,
      dockBadgeColor,
      brandColor,
      brandColor2,
      skipPulse,
      suppressAutoExpand,
      keepCurrentBrief = false,
    } = opts || {};
    if (S.pet.sleeping && state !== "sleeping") F.wake({ quiet: true });
    clearTimeout(S.transientTimer);
    S.transientTimer = null;
    F.show(state);
    if (
      !S.notchExpanded &&
      S.activeBrief !== "avatar" &&
      !keepCurrentBrief &&
      S.userPinnedBrief !== "media" &&
      S.userPinnedBrief !== "notif"
    ) {
      clearTimeout(S.briefPreviewTimer);
      F.setActiveBrief("avatar", { syncView: false });
    }
    if (particle) F.startParticles(particle, (C.FX[state] || C.FX.idle).every || 900);
    const ms = duration ?? (C.FX[state] || C.FX.idle).duration;
    if (ms) {
      S.transientTimer = setTimeout(() => {
        S.transientTimer = null;
        F.show(S.base);
      }, ms);
    }
    if (text) {
      F.say(text, {
        duration: confirmId ? (duration ?? 120_000) : undefined,
        confirmId,
        confirmPreview,
        confirmDanger,
        directToDock,
        dockTone,
        dockBadge,
        dockBrandKey,
        dockBadgeSvg,
        dockBadgeColor,
        forceExpand,
        pulseState: pulseState || state,
        pulseText,
        pulseIconSvg,
        brandColor,
        brandColor2,
        skipPulse,
        suppressAutoExpand,
      });
    }
  }

  function setBase(state, { interrupt = false } = {}) {
    S.base = state;
    if (interrupt) {
      clearTimeout(S.transientTimer);
      S.transientTimer = null;
    }
    if (!S.transientTimer) F.show(state);
  }

  function setState(state) {
    F.play(F.validState(state) || "happy");
  }

  function sleep() {
    clearTimeout(S.localYawnTimer);
    S.localYawnTimer = null;
    S.isLocalYawning = false;
    S.isAutoSleeping = false;
    S.pet.sleeping = true;
    clearTimeout(S.transientTimer);
    S.transientTimer = null;
    F.setBase("sleeping");
    F.say(F.line("sleeping"), { suppressAutoExpand: true, pulseState: "sleeping", pulseText: "" });
    F.save();
  }

  function wake({ quiet = false } = {}) {
    clearTimeout(S.localYawnTimer);
    S.localYawnTimer = null;
    S.isLocalYawning = false;
    S.isAutoSleeping = false;
    S.pet.sleeping = false;
    F.setBase(S.agentWorking ? "working" : "idle");
    if (!quiet) F.say(F.line("wake"), { suppressAutoExpand: true, pulseState: "idle", pulseText: "" });
    F.save();
  }
})(typeof window !== "undefined" ? window : globalThis);
