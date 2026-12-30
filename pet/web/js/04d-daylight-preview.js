/* MEKA · Iluminación ambiental por hora del día y previsualización en vivo de Skins (Oleada 3) */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const F = M.fn;
  const els = M.els;

  const PREVIEW_PRESETS = [
    { mood: "idle", label: "Normal" },
    { mood: "happy", label: "Feliz" },
    { mood: "chill", label: "Café" },
    { mood: "dance", label: "Música" },
    { mood: "gaming", label: "Gaming" },
    { mood: "curious", label: "Curiosa" },
    { mood: "surprise", label: "Sorpresa" },
  ];

  function computeDaylightPhase(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    const hour = Number.isFinite(d.getHours()) ? d.getHours() : 12;
    if (hour >= 6 && hour < 12) return "morning";
    if (hour >= 12 && hour < 18) return "afternoon";
    if (hour >= 18 && hour < 21) return "evening";
    return "night";
  }

  function syncDaylightAmbience(dateInput = new Date()) {
    const phase = computeDaylightPhase(dateInput);
    S.daylightPhase = phase;
    const hero = els.stageHero || F.$("stageHero");
    const body = els.body || F.$("petBody");
    if (hero) hero.dataset.daylight = phase;
    if (body) body.dataset.daylight = phase;
    return phase;
  }

  function previewExpressionFromSkins(mood, { closePanel = true } = {}) {
    const cleanMood = F.normalizeEmotion?.(mood) || "idle";
    S.lastSkinPreviewMood = cleanMood;
    if (closePanel) {
      F.setStageView?.("hero");
    }
    if (cleanMood === "idle") {
      S.manualSceneOverride = null;
      F.setBase?.("idle", { interrupt: true });
      F.show?.("idle");
    } else {
      F.play?.(cleanMood, null, { duration: 5200, suppressAutoExpand: true });
    }
    F.syncAvatarScene?.();
    renderExprPreviewStrip(els.exprPreviewStrip || F.$("exprPreviewStrip"));
    return cleanMood;
  }

  function renderExprPreviewStrip(containerEl) {
    const el = containerEl || els.exprPreviewStrip || F.$("exprPreviewStrip");
    if (!el) return;
    el.replaceChildren();

    const label = document.createElement("span");
    label.className = "head-selector__label";
    label.textContent = "Probar:";
    el.append(label);

    const activeMood = S.lastSkinPreviewMood || S.current || "idle";
    for (const preset of PREVIEW_PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      const isActive = activeMood === preset.mood;
      btn.className = `head-chip expr-preview__chip${isActive ? " is-active" : ""}`;
      btn.dataset.previewMood = preset.mood;
      btn.setAttribute("aria-pressed", String(isActive));
      btn.textContent = preset.label;
      btn.addEventListener("click", () => previewExpressionFromSkins(preset.mood));
      el.append(btn);
    }
  }

  Object.assign(F, {
    computeDaylightPhase,
    syncDaylightAmbience,
    previewExpressionFromSkins,
    renderExprPreviewStrip,
  });
})(typeof window !== "undefined" ? window : globalThis);
