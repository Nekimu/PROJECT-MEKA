/* MEKA · Theme, Settings & Chat Form */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function onPetClick() {
    if (S.pet.sleeping) {
      F.wake();
      return;
    }
    const now = Date.now();
    if (now - S.lastPet < 450) return;
    S.lastPet = now;
    els.pet.classList.add("is-clicked");
    setTimeout(() => els.pet.classList.remove("is-clicked"), 200);
    const clickMoods = ["happy", "love", "excited", "shy", "proud", "curious", "chill"];
    const nextMood = clickMoods[S.petClickMoodIndex % clickMoods.length];
    S.petClickMoodIndex += 1;
    F.play(nextMood, F.line(nextMood));
  }

  function setSkin(id, opts = {}) {
    if (!C.CATALOG.skins[id]) return;
    S.pet.skin = id;
    const scenesCatalog = typeof root !== "undefined" ? root.MEKA_SCENES : window.MEKA_SCENES;
    if (!opts.keepOutfit && S.pet.outfit) {
      const outfitSpec = scenesCatalog?.outfits?.[S.pet.outfit];
      if (!outfitSpec || outfitSpec.inherits !== id) {
        S.pet.outfit = "";
      }
    }
    if (S.pet.headVariant && !scenesCatalog?.skinParts?.[id]?.heads?.[S.pet.headVariant]) {
      S.pet.headVariant = "";
    }
    F.preload(F.skin());
    F.syncMiniThumb?.();
    F.renderPixel();
    F.show(S.current);
    F.updateStageBadges();
    F.updateAllMarquees();
    F.say(F.line("greet"));
    F.renderSkinCards();
    if (S.core.connected) {
      F.sendClientHello(S.pet.skin);
    }
    F.save();
  }

  function toggleStyle() {
    S.pet.style = "anime";
    F.renderPixel();
    F.save();
  }

  function hydrateStaticIcons() {
    const icons = window.MEKA_ICONS;
    if (!icons) return;

    const toggleIcon = els.heroMoodToggleIcon || F.$("heroMoodToggleIcon");
    if (toggleIcon && icons.UI_ICONS?.chevronDown) {
      F.setSvgIcon(toggleIcon, icons.UI_ICONS.chevronDown);
    }

    const moodBar = els.heroMoodBar || F.$("heroMoodBar");
    if (moodBar && icons.MOOD_ICONS) {
      moodBar.querySelectorAll("[data-mood-icon]").forEach((el) => {
        const key = el.dataset.moodIcon;
        if (key && icons.MOOD_ICONS[key]) {
          F.setSvgIcon(el, icons.MOOD_ICONS[key]);
        }
      });
    }

    if (icons.SETTINGS_ICONS) {
      document.querySelectorAll("[data-settings-icon]").forEach((el) => {
        const key = el.dataset.settingsIcon;
        if (!key || key === "theme") return;
        if (key === "settings" && icons.UI_ICONS?.settings) {
          F.setSvgIcon(el, icons.UI_ICONS.settings);
        } else if (icons.SETTINGS_ICONS[key]) {
          F.setSvgIcon(el, icons.SETTINGS_ICONS[key]);
        }
      });
    }

    if (icons.UI_ICONS || icons.BRAND_ICONS) {
      const radarSvg = icons.UI_ICONS?.radar || icons.BRAND_ICONS?.radar_novedades?.svg || "";
      if (typeof document.querySelectorAll === "function") {
        document.querySelectorAll("[data-ui-icon]").forEach((el) => {
          const key = el.dataset?.uiIcon || el.getAttribute?.("data-ui-icon");
          if (!key) return;
          if (key === "battery" && typeof icons.getBatteryIcon === "function") {
            F.setSvgIcon(el, icons.getBatteryIcon(100, false));
          } else if (key === "radar" && radarSvg) {
            F.setSvgIcon(el, radarSvg);
          } else if (icons.UI_ICONS?.[key]) {
            F.setSvgIcon(el, icons.UI_ICONS[key]);
          }
        });
      }

      const ensureRadarButtonHydrated = (btnEl) => {
        if (!btnEl || !radarSvg) return;
        const iconSlot = btnEl.querySelector?.(".ui-inline-icon") ||
          btnEl.querySelector?.(".settings-action-btn__icon") ||
          btnEl.children?.[0] ||
          null;
        if (iconSlot && iconSlot.tagName !== "SVG" && !F.hasSvgIcon?.(iconSlot)) {
          const uiKey = iconSlot.dataset?.uiIcon || iconSlot.getAttribute?.("data-ui-icon");
          if (uiKey === "radar" || !iconSlot.textContent) {
            F.setSvgIcon(iconSlot, radarSvg);
          }
        } else if (!iconSlot && !F.hasSvgIcon?.(btnEl)) {
          const iconWrap = document.createElement("span");
          iconWrap.className = "ui-inline-icon";
          iconWrap.setAttribute("data-ui-icon", "radar");
          iconWrap.setAttribute("aria-hidden", "true");
          F.setSvgIcon(iconWrap, radarSvg);
          const txt = document.createElement("span");
          txt.textContent = "Radar";
          btnEl.replaceChildren(iconWrap, txt);
        }
      };
      ensureRadarButtonHydrated(els.notifRadarBtn || F.$("notifRadarBtn"));
      ensureRadarButtonHydrated(els.settingsRadarBtn || F.$("settingsRadarBtn"));

      const radarShortcutBtn = els.radarExternalShortcutBtn || F.$("radarExternalShortcutBtn");
      if (radarShortcutBtn && icons.UI_ICONS?.externalApp && !F.hasSvgIcon?.(radarShortcutBtn)) {
        F.setSvgIcon(radarShortcutBtn, icons.UI_ICONS.externalApp);
      }

      const compactClose = els.compactNotifCloseBtn || F.$("compactNotifCloseBtn");
      if (compactClose && icons.UI_ICONS?.close && !F.hasSvgIcon?.(compactClose)) {
        F.setSvgIcon(compactClose, icons.UI_ICONS.close);
      }
    }
  }

  function applyTheme(theme) {
    S.pet.theme = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = S.pet.theme;
    const isLight = S.pet.theme === "light";
    if (els.themeToggle) {
      els.themeToggle.classList.toggle("is-active", isLight);
      els.themeToggle.setAttribute("aria-checked", String(isLight));
      const lbl = els.themeToggleLabel || els.themeToggle.querySelector(".win-switch__label");
      if (lbl) {
        lbl.textContent = "Tema claro";
      }
      const iconWrap = els.themeToggle.querySelector("[data-settings-icon]");
      const settingsIcons = window.MEKA_ICONS?.SETTINGS_ICONS;
      if (iconWrap && settingsIcons) {
        const svgMarkup = isLight ? settingsIcons.themeLight : settingsIcons.themeDark;
        if (svgMarkup) F.setSvgIcon(iconWrap, svgMarkup);
      }
    }
  }

  function setPrivateMode(enabled, { persist = true } = {}) {
    S.pet.privateMode = Boolean(enabled);
    const privBtn = els.privateToggleBtn || F.$("privateToggleBtn");
    if (privBtn) {
      privBtn.classList.toggle("is-active", S.pet.privateMode);
      privBtn.setAttribute("aria-checked", String(S.pet.privateMode));
    }
    F.setSessionPrivateIndicator?.(S.pet.privateMode);
    if (persist) {
      F.save(S.pet);
    }
  }

  function setAutoExpandMode(enabled, { persist = true } = {}) {
    S.pet.autoExpandEvents = Boolean(enabled);
    if (persist) {
      S.pet.autoExpandManual = true;
    }
    const autoBtn = els.autoExpandToggleBtn || F.$("autoExpandToggleBtn");
    if (autoBtn) {
      autoBtn.classList.toggle("is-active", S.pet.autoExpandEvents);
      autoBtn.setAttribute("aria-checked", String(S.pet.autoExpandEvents));
    }
    if (persist) {
      F.save(S.pet);
    }
  }

  function setWinEventsEnabled(enabled, { persist = true } = {}) {
    S.pet.winEventsEnabled = Boolean(enabled);
    const winBtn = els.winEventsToggleBtn || F.$("winEventsToggleBtn");
    if (winBtn) {
      winBtn.classList.toggle("is-active", S.pet.winEventsEnabled);
      winBtn.setAttribute("aria-checked", String(S.pet.winEventsEnabled));
    }
    if (persist) {
      F.save(S.pet);
    }
  }

  async function syncAutoStartUI(explicitState) {
    const btn = els.autoStartToggleBtn || F.$("autoStartToggleBtn");
    if (!btn) return;
    if (!F.hasNativeHost() || typeof window.mekaGetAutoStart !== "function") {
      btn.hidden = true;
      return;
    }
    btn.hidden = false;
    try {
      const enabled = typeof explicitState === "boolean"
        ? explicitState
        : Boolean(await Promise.resolve(window.mekaGetAutoStart()));
      btn.classList.toggle("is-active", enabled);
      btn.setAttribute("aria-checked", String(enabled));
    } catch (_) {
      // Silencioso si el host aún inicializa
    }
  }

  async function toggleAutoStart() {
    if (typeof window.mekaSetAutoStart !== "function") return;
    const btn = els.autoStartToggleBtn || F.$("autoStartToggleBtn");
    const next = !(btn && btn.getAttribute("aria-checked") === "true");
    try {
      const resulting = Boolean(await Promise.resolve(window.mekaSetAutoStart(next)));
      await F.syncAutoStartUI(resulting);
    } catch (_) {
      await F.syncAutoStartUI();
    }
  }

  const GLASS_LABELS = {
    liquid: "Liquid Glass",
    normal: "Cristal normal",
    lite: "Cristal ligero",
  };

  function setGlassMode(mode, { persist = true } = {}) {
    const nextGlass = mode === "normal" || mode === "lite" ? mode : "liquid";
    S.pet.glass = nextGlass;
    document.documentElement.dataset.glass = nextGlass;
    if (els.stage) {
      els.stage.dataset.glass = nextGlass;
    }
    const isActive = nextGlass !== "normal";
    const glassBtn = els.glassToggleBtn || F.$("glassToggleBtn");
    if (glassBtn) {
      glassBtn.classList.toggle("is-active", isActive);
      glassBtn.dataset.glassMode = nextGlass;
      glassBtn.setAttribute("aria-checked", String(isActive));
      const lbl = glassBtn.querySelector?.(".win-switch__label");
      if (lbl) lbl.textContent = GLASS_LABELS[nextGlass];
    }
    if (persist) {
      F.save(S.pet);
    }
  }

  function setHeadsetInMedia(enabled, { persist = true } = {}) {
    S.pet.headsetInMedia = Boolean(enabled);
    const btn = els.headsetMediaToggleBtn || F.$("headsetMediaToggleBtn");
    if (btn) {
      btn.classList.toggle("is-active", S.pet.headsetInMedia);
      btn.setAttribute("aria-checked", String(S.pet.headsetInMedia));
    }
    if (persist) {
      F.save(S.pet);
    }
    F.syncAvatarScene?.();
  }

  function launchPopout() {
    const url = new URL(location.href);
    url.searchParams.set("desktop", "1");
    window.open(
      url.toString(),
      "MekaCompanionPopup",
      "width=300,height=380,menubar=no,toolbar=no,location=no,status=no,resizable=no"
    );
  }

  function resolveThinkingLabel() {
    if (S.pet.privateMode) {
      return { badge: "🔒 Pensando en local…", text: "Procesando en privado (cerebro local)…" };
    }
    if (S.coreBrainStatus?.cloud_paused) {
      return { badge: "💭 Pensando en local…", text: "Nube pausada · procesando en local…" };
    }
    if (S.coreBrainStatus?.local_available && !S.coreBrainStatus?.cloud_paused && typeof S.coreHealthBrain === "string" && /ollama/i.test(S.coreHealthBrain) && !/(claude|gemini|openai)/i.test(S.coreHealthBrain)) {
      return { badge: "💭 Pensando en local…", text: "Procesando en local…" };
    }
    return { badge: "💭 Pensando…", text: "Procesando tu mensaje…" };
  }

  Object.assign(F, { onPetClick, setSkin, toggleStyle, hydrateStaticIcons, applyTheme, setPrivateMode, setAutoExpandMode, setWinEventsEnabled, syncAutoStartUI, toggleAutoStart, setGlassMode, setHeadsetInMedia, launchPopout, resolveThinkingLabel });

  els.popoutBtn?.addEventListener("click", F.launchPopout);
  els.styleToggleBtn?.addEventListener("click", F.toggleStyle);

  els.menuBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    F.toggleSettingsCard();
  });

  // ------------------------------------------------------------------ chat con el agente

  els.chatForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text) return;
    const sent = Boolean(S.core?.connected && F.sendUserMessage?.(text, Boolean(S.pet.privateMode)));
    if (!sent) {
      const isAuthErr = Boolean(S.core?.authError);
      const errMsg = isAuthErr
        ? "Error de token (401): revisa el token en Ajustes. Tu mensaje se conservó en el campo."
        : "Sin conexión con MEKA Core: tu mensaje se conservó en el campo para reintentar.";
      F.logActivity?.("user.message.error", isAuthErr ? "auth_401" : "offline");
      F.play?.("error", null, { duration: 3200 });
      F.updateAgentDock?.(errMsg, {
        tone: "error",
        badge: isAuthErr ? "🔑 Error token" : "⚠️ Sin conexión",
        animate: "update",
      });
      F.announceLive?.(errMsg, "assertive");
      return;
    }
    els.chatInput.value = "";
    F.logActivity("user.message", S.pet.privateMode ? `🔒 ${text}` : text);
    F.play("thinking", null, { duration: 15_000 });
    const thinkingInfo = resolveThinkingLabel();
    F.updateAgentDock(thinkingInfo.text, {
      tone: "working",
      badge: thinkingInfo.badge,
      animate: "update",
    });
  });
})(typeof window !== "undefined" ? window : globalThis);
