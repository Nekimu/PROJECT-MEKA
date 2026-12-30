/* MEKA · Escenas Compartidas y Motor Paper-Doll v2.1 (Cuerpo + Cabeza) */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const F = M.fn;
  const els = M.els;

  const SCENE_EVICT_DELAY_MS = 120_000;
  const DECODED_URLS_MAX = 48;
  const decodedUrls = new Set();

  function rememberDecodedUrl(url) {
    if (!url) return;
    if (decodedUrls.has(url)) decodedUrls.delete(url);
    decodedUrls.add(url);
    if (decodedUrls.size > DECODED_URLS_MAX) {
      const oldest = decodedUrls.values().next().value;
      if (oldest) decodedUrls.delete(oldest);
    }
  }

  function getScenesCatalog() {
    return root.MEKA_SCENES || null;
  }

  function hasSceneLayersDom() {
    return Boolean(els.body && els.petSceneBg && els.petHead && els.petSceneFg);
  }

  function setImgLayer(el, src, visible) {
    if (!el) return;
    if (visible && src) {
      if (el.getAttribute("src") !== src) el.src = src;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  function scheduleSceneSrcEviction() {
    clearTimeout(S.sceneEvictTimer);
    S.sceneEvictTimer = setTimeout(() => {
      if (S.activeSceneMode !== "classic") return;
      [els.petSceneBg, els.petHairBack, els.petHead, els.petSceneFg].forEach((el) => {
        if (el && el.hidden && el.hasAttribute("src")) {
          el.removeAttribute("src");
        }
      });
    }, SCENE_EVICT_DELAY_MS);
  }

  function clearAvatarScene({ scheduleEvict = true } = {}) {
    S.sceneApplyToken = (S.sceneApplyToken || 0) + 1;
    S.headExprSrcToken = (S.headExprSrcToken || 0) + 1;
    S.activeSceneId = null;
    S.activeSceneFg = null;
    S.activeSceneMode = "classic";
    if (els.body) {
      els.body.classList.remove("has-scene", "is-paperdoll", "has-fg-occlusion");
      delete els.body.dataset.scene;
      delete els.body.dataset.head;
      delete els.body.dataset.pose;
      delete els.body.dataset.headExpr;
      delete els.body.dataset.headMotion;
      S.activeHeadKey = "default";
      els.body.style.removeProperty("--scene-offset-x");
      els.body.style.removeProperty("--scene-offset-y");
      els.body.style.removeProperty("--scene-scale");
    }
    setImgLayer(els.petSceneBg, "", false);
    setImgLayer(els.petHairBack, "", false);
    setImgLayer(els.petHead, "", false);
    setImgLayer(els.petSceneFg, "", false);
    if (els.petSceneFx) els.petSceneFx.hidden = true;
    if (els.petHeadEmote) els.petHeadEmote.hidden = true;
    const baseSprite = typeof F.spriteFor === "function" ? F.spriteFor(S.current || "idle") : "";
    if (els.img && baseSprite && els.img.getAttribute("src") !== baseSprite) {
      els.img.src = baseSprite;
    }
    if (scheduleEvict) scheduleSceneSrcEviction();
  }

  function resolveActiveOutfit(cat, skinId, state) {
    const outfits = cat?.outfits || {};
    const explicitId = S.pet?.outfit;
    if (explicitId && outfits[explicitId]?.inherits === skinId) {
      return { id: explicitId, spec: outfits[explicitId] };
    }
    if (state === "sleeping" || state === "yawn") {
      for (const [id, spec] of Object.entries(outfits)) {
        if (spec?.inherits === skinId && Array.isArray(spec.autoContext) && spec.autoContext.includes(state)) {
          return { id, spec };
        }
      }
    }
    return null;
  }

  function resolveSceneTrigger() {
    if (S.manualSceneOverride?.sceneId) {
      return {
        sceneId: S.manualSceneOverride.sceneId,
        fgKey: S.manualSceneOverride.fgVariant || null,
        headKey: S.manualSceneOverride.headId || null,
      };
    }
    const st = S.current || "idle";
    if (st === "sleeping" || st === "yawn") {
      return { sceneId: "bed_sleep", fgKey: "blanket_sleep", headKey: "sleep_cozy" };
    }
    if (st === "gaming") {
      return { sceneId: "sofa_gaming", fgKey: "gamepad", headKey: "gaming_headset" };
    }
    if (st === "eating") {
      return { sceneId: "sofa_gaming", fgKey: "snack", headKey: "default" };
    }
    if (st === "chill") {
      return { sceneId: "cafe_break", fgKey: "cafe_mug", headKey: "default" };
    }
    if (st === "focus" || st === "working") {
      return { sceneId: "desk_pc", fgKey: "laptop_code", headKey: "focus_glasses" };
    }
    if (S.activeWindowsContext === "gaming") {
      return { sceneId: "sofa_gaming", fgKey: "gamepad", headKey: "gaming_headset" };
    }
    if (S.activeWindowsContext === "coding" || S.activeWindowsContext === "meeting" || S.agentWorking || S.focusActive) {
      return { sceneId: "desk_pc", fgKey: "laptop_code", headKey: "focus_glasses" };
    }
    if (st === "dance" || S.activeMedia?.playing) {
      return {
        sceneId: "music_lounge",
        fgKey: "music_deck",
        headKey: S.pet?.headsetInMedia === false ? "default" : "gaming_headset",
      };
    }
    return null;
  }

  function resolveScenePlan() {
    const cat = getScenesCatalog();
    if (!cat || !hasSceneLayersDom() || S.pet?.scenesEnabled === false) return null;
    if (!S.notchExpanded || S.stageView !== "hero" || !S.hostVisible) return null;

    const skinId = S.pet?.skin || "hana";
    const st = S.current || "idle";
    const outfitEntry = resolveActiveOutfit(cat, skinId, st);
    const outfitSpec = outfitEntry?.spec || null;
    const parts = cat.skinParts?.[skinId] || null;
    const trigger = resolveSceneTrigger();

    const explicitHead = S.manualHeadOverride || S.pet?.headVariant || "";
    const exprKey = typeof F.getExpressionSpec === "function"
      ? (F.getExpressionSpec(st, S.tempHeadExprMotion || S.activeTempBodyMotion)?.expr || "neutral")
      : "neutral";
    const headSrcFor = (k) => (typeof F.resolveHeadAsset === "function"
      ? F.resolveHeadAsset(parts, k, exprKey)
      : (parts?.heads?.[k] || parts?.heads?.default || ""));

    if (trigger && cat.scenes?.[trigger.sceneId]) {
      const scId = trigger.sceneId;
      const sc = cat.scenes[scId];
      const fgKey = trigger.fgKey && sc.fgVariants?.[trigger.fgKey] ? trigger.fgKey : sc.defaultFg;
      const fgSrc = fgKey ? sc.fgVariants?.[fgKey] || "" : "";
      const resolvedHeadKey = typeof F.resolveHeadStyle === "function"
        ? F.resolveHeadStyle(st, {
          skinId,
          triggerHeadKey: trigger.headKey,
          outfitDefaultHead: outfitSpec?.defaultHead,
          sceneRecommendedHead: sc.recommendedHead,
        })
        : ([explicitHead, trigger.headKey, outfitSpec?.defaultHead, sc.recommendedHead, "default"].find((k) => k && parts?.heads?.[k]) || "default");
      const bodySrc =
        outfitSpec?.bodies?.[sc.bodyPose] || parts?.bodies?.[sc.bodyPose] || "";
      const headSrc = headSrcFor(resolvedHeadKey);
      const hairBackSrc = parts?.hairBack || "";

      if (bodySrc && headSrc) {
        return {
          mode: "paperdoll",
          sceneId: scId,
          fgKey,
          headKey: resolvedHeadKey,
          bodyPose: sc.bodyPose || "standing",
          bgSrc: sc.bg,
          hairBackSrc,
          bodySrc,
          headSrc,
          fgSrc,
          neckPivot: parts.neckPivot || { x: 160, y: 178 },
          offset: parts.sceneOffsets?.[scId] || { dx: 0, dy: 0, scale: 1 },
          fxColor: S.activeWindowsContextSpec?.color || sc.fx?.defaultColor || "#38bdf8",
        };
      }
      if (sc.allowLegacyStageFallback) {
        const legacyBody = outfitSpec?.fullBody || F.spriteFor(st);
        const fallbackHeadKey = explicitHead || outfitSpec?.defaultHead || "default";
        return {
          mode: "hybrid",
          sceneId: scId,
          fgKey,
          headKey: fallbackHeadKey,
          bodyPose: "standing",
          bgSrc: sc.bg,
          hairBackSrc: outfitSpec?.fullBody ? hairBackSrc : "",
          bodySrc: legacyBody,
          headSrc: outfitSpec?.fullBody ? headSrcFor(fallbackHeadKey) : "",
          fgSrc,
          neckPivot: parts?.neckPivot || { x: 160, y: 178 },
          offset: sc.legacyStageOffset || { dx: 0, dy: 20, scale: 0.92 },
          fxColor: S.activeWindowsContextSpec?.color || sc.fx?.defaultColor || "#38bdf8",
        };
      }
    }

    // Disfraz de cuerpo completo sin escena (ej. kiriko_pijama en idle de pie)
    if (outfitSpec?.fullBody && parts?.heads) {
      const headKey = typeof F.resolveHeadStyle === "function"
        ? F.resolveHeadStyle(st, { skinId })
        : (explicitHead && parts.heads[explicitHead] ? explicitHead : (st === "sleeping" ? "sleep_cozy" : "default"));
      const headSrc = headSrcFor(headKey);
      if (headSrc) {
        return {
          mode: "outfit_fullbody",
          sceneId: null,
          fgKey: null,
          headKey,
          bodyPose: "standing",
          bgSrc: "",
          hairBackSrc: parts.hairBack || "",
          bodySrc: outfitSpec.fullBody,
          headSrc,
          fgSrc: "",
          neckPivot: parts.neckPivot || { x: 160, y: 178 },
          offset: { dx: 0, dy: 0, scale: 1 },
          fxColor: "",
        };
      }
    }

    // Cabeza intercambiable activa de pie sin escena ni disfraz
    if (explicitHead && parts?.bodies?.standing && parts?.heads?.[explicitHead]) {
      const standingHeadKey = typeof F.resolveHeadStyle === "function"
        ? F.resolveHeadStyle(st, { skinId })
        : explicitHead;
      return {
        mode: "paperdoll_standing",
        sceneId: null,
        fgKey: null,
        headKey: standingHeadKey,
        bodyPose: "standing",
        bgSrc: "",
        hairBackSrc: parts.hairBack || "",
        bodySrc: parts.bodies.standing,
        headSrc: headSrcFor(standingHeadKey),
        fgSrc: "",
        neckPivot: parts.neckPivot || { x: 160, y: 178 },
        offset: { dx: 0, dy: 0, scale: 1 },
        fxColor: "",
      };
    }
    return null;
  }

  function commitScenePlan(plan) {
    clearTimeout(S.sceneEvictTimer);
    S.sceneEvictTimer = null;
    S.headExprSrcToken = (S.headExprSrcToken || 0) + 1;
    S.activeSceneId = plan.sceneId;
    S.activeSceneFg = plan.fgKey;
    S.activeSceneMode = plan.mode;

    const isDoll = Boolean(plan.headSrc);
    const hasScene = Boolean(plan.sceneId);
    const hasFg = Boolean(plan.fgSrc);
    const headKey = plan.headKey || "default";
    S.activeHeadKey = isDoll ? headKey : "default";
    const hfx = M.cfg?.HEAD_FX?.[headKey] || null;

    els.body.classList.toggle("has-scene", hasScene);
    els.body.classList.toggle("is-paperdoll", isDoll);
    els.body.classList.toggle("has-fg-occlusion", hasFg);
    if (hasScene) els.body.dataset.scene = plan.sceneId;
    else delete els.body.dataset.scene;
    if (isDoll) { els.body.dataset.head = headKey; els.body.dataset.pose = plan.bodyPose || "standing"; }
    else { delete els.body.dataset.head; delete els.body.dataset.pose; }

    const off = plan.offset || { dx: 0, dy: 0, scale: 1 };
    els.body.style.setProperty("--scene-offset-x", `${off.dx || 0}px`);
    els.body.style.setProperty("--scene-offset-y", `${off.dy || 0}px`);
    els.body.style.setProperty("--scene-scale", String(off.scale ?? 1));

    const pivot = plan.neckPivot || { x: 160, y: 178 };
    els.body.style.setProperty("--head-origin-x", `${((pivot.x / 320) * 100).toFixed(1)}%`);
    els.body.style.setProperty("--head-origin-y", `${((pivot.y / 320) * 100).toFixed(1)}%`);
    const fxColor = plan.fxColor || hfx?.color || "";
    if (fxColor) els.body.style.setProperty("--scene-brand-color", fxColor);

    setImgLayer(els.petSceneBg, plan.bgSrc, Boolean(plan.bgSrc));
    setImgLayer(els.petHairBack, plan.hairBackSrc, Boolean(plan.hairBackSrc));
    if (els.img && plan.bodySrc && els.img.getAttribute("src") !== plan.bodySrc) {
      els.img.src = plan.bodySrc;
    }
    setImgLayer(els.petHead, plan.headSrc, Boolean(plan.headSrc));
    setImgLayer(els.petSceneFg, plan.fgSrc, Boolean(plan.fgSrc));
    if (els.petSceneFx) els.petSceneFx.hidden = !(hasScene || Boolean(isDoll && hfx?.particle));
    F.syncHeadExpression?.({ state: S.current || "idle", motion: S.activeTempBodyMotion });
  }

  function decodeUrlsBeforeCommit(urls, onReady) {
    const pending = urls.filter((u) => u && !decodedUrls.has(u));
    if (pending.length === 0 || typeof root.Image !== "function") {
      onReady();
      return;
    }
    let canDecodeAsync = false;
    const promises = pending.map((url) => {
      const probe = new root.Image();
      probe.src = url;
      if (typeof probe.decode === "function") {
        canDecodeAsync = true;
        return probe.decode().catch(() => {}).then(() => rememberDecodedUrl(url));
      }
      rememberDecodedUrl(url);
      return Promise.resolve();
    });
    if (!canDecodeAsync) {
      onReady();
      return;
    }
    Promise.all(promises).then(() => {
      if (typeof root.requestAnimationFrame === "function") {
        root.requestAnimationFrame(onReady);
      } else {
        onReady();
      }
    });
  }

  function syncAvatarScene() {
    const plan = resolveScenePlan();
    if (!plan) {
      clearAvatarScene({ scheduleEvict: true });
      return;
    }
    const token = (S.sceneApplyToken = (S.sceneApplyToken || 0) + 1);
    const urls = [plan.bgSrc, plan.hairBackSrc, plan.bodySrc, plan.headSrc, plan.fgSrc];
    decodeUrlsBeforeCommit(urls, () => {
      if (token !== S.sceneApplyToken) return;
      commitScenePlan(plan);
    });
  }

  function setOutfit(outfitId) {
    const cat = getScenesCatalog();
    if (!outfitId) {
      S.pet.outfit = "";
      F.save?.();
      F.show?.(S.current || "idle");
      F.renderSkinCards?.();
      return true;
    }
    const spec = cat?.outfits?.[outfitId];
    if (!spec) return false;
    if (spec.inherits && spec.inherits !== S.pet.skin && typeof F.setSkin === "function") {
      S.pet.outfit = outfitId;
      F.setSkin(spec.inherits, { keepOutfit: true });
      return true;
    }
    S.pet.outfit = outfitId;
    F.save?.();
    F.show?.(S.current || "idle");
    F.renderSkinCards?.();
    return true;
  }

  function setScene(sceneId, opts = {}) {
    if (!sceneId) {
      S.manualSceneOverride = null;
    } else {
      const cat = getScenesCatalog();
      if (!cat?.scenes?.[sceneId]) return false;
      S.manualSceneOverride = {
        sceneId,
        fgVariant: opts.fgVariant || null,
        headId: opts.headId || null,
      };
    }
    syncAvatarScene();
    return true;
  }

  const HEAD_LABELS = {
    "": "Auto",
    default: "Normal",
    gaming_headset: "Audífonos",
    focus_glasses: "Lentes",
    sleep_cozy: "Sueño",
  };
  const HEAD_ORDER = ["default", "gaming_headset", "focus_glasses", "sleep_cozy"];

  function setHeadVariant(headId, opts = {}) {
    const nextId = typeof headId === "string" ? headId.trim() : "";
    const cat = getScenesCatalog();
    const skinId = S.pet?.skin || "hana";
    const availHeads = cat?.skinParts?.[skinId]?.heads || {};
    if (nextId && !availHeads[nextId]) return false;
    if (opts.persist === false) S.manualHeadOverride = nextId || null;
    else { S.manualHeadOverride = null; if (S.pet) S.pet.headVariant = nextId; F.save?.(S.pet); }
    syncAvatarScene();
    renderHeadSelector(els.headSelector);
    const swapTargets = [els.petHead, els.petHairBack, els.petHeadEmote].filter(Boolean);
    if (swapTargets.length) {
      swapTargets.forEach((el) => el.classList.remove("is-head-swapping"));
      F.syncHeadLockstep?.(swapTargets);
      swapTargets.forEach((el) => el.classList.add("is-head-swapping"));
      clearTimeout(S.headSwapTimer);
      S.headSwapTimer = setTimeout(() => {
        swapTargets.forEach((el) => el.classList.remove("is-head-swapping"));
        F.syncHeadLockstep?.(swapTargets);
      }, 420);
    }
    const resolvedKey = nextId || (typeof F.getActiveHeadKey === "function" ? F.getActiveHeadKey() : "default");
    F.syncMiniThumb?.();
    const hfx = M.cfg?.HEAD_FX?.[resolvedKey];
    if (hfx?.particle) { F.spawnParticles?.(hfx.particle, 3); F.spawnMiniParticles?.(hfx.miniParticle || hfx.particle, 2); }
    F.syncAvatarParticlesForState?.(S.current || "idle");
    return true;
  }

  function renderHeadSelector(containerEl) {
    if (!containerEl) return;
    const cat = getScenesCatalog();
    const skinId = S.pet?.skin || "hana";
    const heads = cat?.skinParts?.[skinId]?.heads;
    if (!heads) {
      containerEl.hidden = true;
      containerEl.replaceChildren();
      return;
    }
    containerEl.hidden = false;
    containerEl.replaceChildren();

    const label = document.createElement("span");
    label.className = "head-selector__label";
    label.textContent = "Cabeza:";
    containerEl.append(label);

    const activeId = S.manualHeadOverride || (heads[S.pet?.headVariant] ? S.pet.headVariant : "");
    const keys = ["", ...HEAD_ORDER.filter((k) => Boolean(heads[k]))];
    for (const key of keys) {
      const btn = document.createElement("button");
      btn.type = "button";
      const isActive = activeId === key;
      btn.className = `head-chip${isActive ? " is-active" : ""}`;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(isActive));
      btn.dataset.headVariant = key;
      btn.textContent = HEAD_LABELS[key] || key;
      btn.addEventListener("click", () => setHeadVariant(key));
      containerEl.append(btn);
    }
  }

  function renderOutfitCards(containerEl) {
    const cat = getScenesCatalog();
    if (typeof F.renderCompositeOutfitCards === "function") {
      F.renderCompositeOutfitCards(containerEl, cat, setOutfit);
    }
  }

  function getSceneState() {
    return {
      mode: S.activeSceneMode || "classic",
      sceneId: S.activeSceneId || null,
      fgVariant: S.activeSceneFg || null,
      outfit: S.pet?.outfit || "",
      headVariant: S.pet?.headVariant || "",
      headOverride: S.manualHeadOverride || null,
    };
  }

  Object.assign(F, {
    syncAvatarScene,
    clearAvatarScene,
    decodeUrlsBeforeCommit,
    setOutfit,
    setScene,
    setHeadVariant,
    renderHeadSelector,
    renderOutfitCards,
    getSceneState,
  });
})(typeof window !== "undefined" ? window : globalThis);
