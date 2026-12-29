/* MEKA · Paper-Doll v2.1 Head Expressions, Priority & Micro-Emotes (Fase A) */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  const SVG_NS = "http://www.w3.org/2000/svg";

  // Mapa unificado: 25 emociones del catálogo + 4 reacciones efímeras (Windows/UI)
  C.EMOTION_EXPR_MAP = Object.freeze({
    idle:      { expr: "neutral",  headMotion: "idle",      emote: null,      autoHead: null },
    standby:   { expr: "neutral",  headMotion: "standby",   emote: null,      autoHead: null },
    greet:     { expr: "happy",    headMotion: "greet",     emote: "spark",   autoHead: null },
    happy:     { expr: "happy",    headMotion: "bob",       emote: "blush",   autoHead: null },
    love:      { expr: "happy",    headMotion: "love",      emote: "blush",   autoHead: null },
    sad:       { expr: "down",     headMotion: "droop",     emote: "gloom",   autoHead: null },
    sigh:      { expr: "down",     headMotion: "sigh",      emote: "puff",    autoHead: null },
    surprise:  { expr: "surprise", headMotion: "surprise",  emote: "exclaim", autoHead: null },
    excited:   { expr: "happy",    headMotion: "excited",   emote: "spark",   autoHead: null },
    shy:       { expr: "happy",    headMotion: "shy",       emote: "blush",   autoHead: null },
    chill:     { expr: "neutral",  headMotion: "chill",     emote: "steam",   autoHead: null },
    curious:   { expr: "focus",    headMotion: "curious",   emote: "query",   autoHead: null },
    proud:     { expr: "happy",    headMotion: "proud",     emote: "spark",   autoHead: null },
    dance:     { expr: "happy",    headMotion: "dance",     emote: "beat",    autoHead: "gaming_headset" },
    working:   { expr: "focus",    headMotion: "working",   emote: "glint",   autoHead: "focus_glasses" },
    thinking:  { expr: "focus",    headMotion: "think",     emote: "dots",    autoHead: null },
    sleeping:  { expr: "sleep",    headMotion: "sleep",     emote: null,      autoHead: "sleep_cozy" },
    yawn:      { expr: "surprise", headMotion: "yawn",      emote: "drowsy",  autoHead: "sleep_cozy" },
    charging:  { expr: "happy",    headMotion: "charge",    emote: "charge",  autoHead: null },
    gaming:    { expr: "focus",    headMotion: "gaming",    emote: "beat",    autoHead: "gaming_headset" },
    focus:     { expr: "focus",    headMotion: "focus",     emote: "glint",   autoHead: "focus_glasses" },
    dizzy:     { expr: "down",     headMotion: "dizzy",     emote: "dizzy",   autoHead: null },
    eating:    { expr: "happy",    headMotion: "munch",     emote: "blush",   autoHead: null },
    error:     { expr: "down",     headMotion: "shake",     emote: "sweat",   autoHead: null },
    celebrate: { expr: "happy",    headMotion: "celebrate", emote: "spark",   autoHead: null },
    camera:    { expr: "surprise", headMotion: "camera",    emote: "flash",   autoHead: null },
    peek:      { expr: "happy",    headMotion: "peek",      emote: "spark",   autoHead: null },
    shush:     { expr: "focus",    headMotion: "shush",     emote: "shush",   autoHead: null },
    nod:       { expr: "neutral",  headMotion: "nod",       emote: null,      autoHead: null },
  });

  // Referencia de los 8 eventos nativos de Windows -> arquetipo facial y duración efímera
  C.WIN_EVENT_EXPR_MAP = Object.freeze({
    "win.idle.yawn":          { state: "yawn",     motion: "yawn",    prio: "P1" },
    "win.idle.sleeping":      { state: "sleeping", motion: "sleep",   prio: "P1" },
    "win.power.plugged":      { state: "charging", motion: "charge",  prio: "P2" },
    "win.power.low":          { state: "dizzy",    motion: "dizzy",   prio: "P0" },
    "win.session.locked":     { state: "sleeping", motion: "sleep",   prio: "P1" },
    "win.session.unlocked":   { state: "greet",    motion: "peek",    prio: "P2" },
    "win.context.coding":     { state: "focus",    motion: "focus",   prio: "P5" },
    "win.context.gaming":     { state: "gaming",   motion: "gaming",  prio: "P5" },
    "win.context.meeting":    { state: "focus",    motion: "shush",   prio: "P5" },
    "win.device.connected":   { state: "curious",  motion: "curious", prio: "P2" },
    "win.device.disconnected":{ state: "sigh",     motion: "sigh",    prio: "P2" },
    "win.screenshot":         { state: null,       motion: "camera",  prio: "P2" },
    "win.network.offline":    { state: "dizzy",    motion: "dizzy",   prio: "P0" },
    "win.network.online":     { state: "happy",    motion: "bob",     prio: "P2" },
    "win.volume.muted":       { state: null,       motion: "shush",   prio: "P2" },
    "win.volume.changed":     { state: null,       motion: "nod",     prio: "P2" },
  });

  // Primitivas vectoriales estáticas seguras (creadas con createElementNS, sin innerHTML)
  const EMOTE_SHAPES = Object.freeze({
    blush: [
      ["ellipse", { cx: "7", cy: "12", rx: "3.2", ry: "1.8", fill: "currentColor", opacity: "0.52" }],
      ["ellipse", { cx: "17", cy: "12", rx: "3.2", ry: "1.8", fill: "currentColor", opacity: "0.52" }],
    ],
    spark: [
      ["path", { d: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z", fill: "currentColor" }],
    ],
    exclaim: [
      ["path", { d: "M12 4.5v8.2", stroke: "currentColor", "stroke-width": "2.6", "stroke-linecap": "round" }],
      ["circle", { cx: "12", cy: "17.4", r: "1.5", fill: "currentColor" }],
    ],
    query: [
      ["path", { d: "M9.4 8.8a2.7 2.7 0 1 1 4.6 1.9c-.9.8-2 1.3-2 2.7", fill: "none", stroke: "currentColor", "stroke-width": "2.2", "stroke-linecap": "round" }],
      ["circle", { cx: "12", cy: "17.4", r: "1.35", fill: "currentColor" }],
    ],
    sweat: [
      ["path", { d: "M12 4.2s4.6 5.2 4.6 8.6a4.6 4.6 0 1 1-9.2 0c0-3.4 4.6-8.6 4.6-8.6Z", fill: "currentColor", opacity: "0.86" }],
    ],
    dizzy: [
      ["path", { d: "M12 12c0-1.3 1.2-2.1 2.3-1.7 1.5.5 2 2.2 1.1 3.5-1.1 1.7-3.6 2-5.2.8-2-1.5-2.2-4.6-.4-6.4 1.9-2 5.2-2 7.2-.2", fill: "none", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round" }],
    ],
    gloom: [
      ["path", { d: "M7 5v11M12 4v13M17 6v10", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", opacity: "0.75" }],
    ],
    puff: [
      ["path", { d: "M5 10h8.5a2 2 0 1 0-2-2M6 14.5h11a1.8 1.8 0 1 1-1.8 1.8", fill: "none", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round" }],
    ],
    steam: [
      ["path", { d: "M8.5 16c-1.1-2 .9-3.6 0-5.8M15 16c-1.1-2 .9-3.6 0-5.8", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", opacity: "0.72" }],
    ],
    glint: [
      ["path", { d: "M12 4l1.2 4.2L17.4 9.5l-4.2 1.2L12 15l-1.2-4.3-4.2-1.2 4.2-1.3Z", fill: "currentColor", opacity: "0.88" }],
    ],
    beat: [
      ["path", { d: "M9.5 16.5V7l8-1.5v9.5", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" }],
      ["circle", { cx: "7.5", cy: "17", r: "2.1", fill: "currentColor" }],
      ["circle", { cx: "15.5", cy: "15.2", r: "2.1", fill: "currentColor" }],
    ],
    dots: [
      ["circle", { cx: "6.5", cy: "12", r: "1.6", fill: "currentColor" }],
      ["circle", { cx: "12", cy: "12", r: "1.6", fill: "currentColor" }],
      ["circle", { cx: "17.5", cy: "12", r: "1.6", fill: "currentColor" }],
    ],
    drowsy: [
      ["path", { d: "M6.5 9h5.5l-5.5 6.5H12M14 5.5h4l-4 4.5h4", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }],
    ],
    charge: [
      ["path", { d: "M13 3.5 7 12.8h4.8l-.9 7.7 6.3-9.5h-4.9l.7-7.5Z", fill: "currentColor" }],
    ],
    flash: [
      ["path", { d: "M12 2.8v4.2M12 17v4.2M2.8 12H7M17 12h4.2M5.6 5.6l2.9 2.9M15.5 15.5l2.9 2.9M18.4 5.6l-2.9 2.9M8.5 15.5l-2.9 2.9", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round" }],
    ],
    shush: [
      ["path", { d: "M6 12.5c2-1.8 4-1.8 6 0s4 1.8 6 0", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" }],
      ["path", { d: "M5 5l14 14", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round", opacity: "0.78" }],
    ],
  });

  function computeEffectiveBase() {
    if (S.pet?.sleeping || S.isAutoSleeping) return "sleeping";
    if (S.agentWorking) return "working";
    if (S.focusActive) return "focus";
    if (S.activeWindowsContext === "gaming") return "gaming";
    if (S.activeWindowsContext === "coding" || S.activeWindowsContext === "meeting") return "focus";
    return "idle";
  }

  function resolveHeadStyle(state, opts = {}) {
    const skinId = opts.skinId || S.pet?.skin || "hana";
    const heads = root.MEKA_SCENES?.skinParts?.[skinId]?.heads || null;
    const st = String(state || S.current || "idle");
    const has = (key) => Boolean(key && (!heads || heads[key]));

    // Soft-override de sueño: no muta S.pet.headVariant, restaura la elección al despertar
    if ((st === "sleeping" || S.pet?.sleeping || S.isAutoSleeping) && has("sleep_cozy")) {
      return "sleep_cozy";
    }

    const explicitHead = S.manualHeadOverride || S.pet?.headVariant || "";
    if (explicitHead && has(explicitHead)) {
      return explicitHead;
    }

    if (st === "yawn" && has("sleep_cozy")) return "sleep_cozy";
    if (opts.triggerHeadKey && has(opts.triggerHeadKey)) return opts.triggerHeadKey;
    if (opts.outfitDefaultHead && has(opts.outfitDefaultHead)) return opts.outfitDefaultHead;

    if (
      (S.agentWorking ||
        S.focusActive ||
        st === "focus" ||
        st === "working" ||
        S.activeWindowsContext === "coding" ||
        S.activeWindowsContext === "meeting") &&
      has("focus_glasses")
    ) {
      return "focus_glasses";
    }

    const allowMediaHeadset = S.pet?.headsetInMedia !== false;
    if (
      (st === "gaming" ||
        S.activeWindowsContext === "gaming" ||
        (allowMediaHeadset && (st === "dance" || S.activeMedia?.playing))) &&
      has("gaming_headset")
    ) {
      return "gaming_headset";
    }

    if (opts.sceneRecommendedHead && has(opts.sceneRecommendedHead)) {
      if (opts.sceneRecommendedHead === "gaming_headset" && !allowMediaHeadset && st !== "gaming" && S.activeWindowsContext !== "gaming") {
        return "default";
      }
      return opts.sceneRecommendedHead;
    }

    const exprSpec = C.EMOTION_EXPR_MAP[st];
    if (exprSpec?.autoHead && has(exprSpec.autoHead)) {
      if (exprSpec.autoHead === "gaming_headset" && !allowMediaHeadset && st !== "gaming" && S.activeWindowsContext !== "gaming") {
        return "default";
      }
      return exprSpec.autoHead;
    }
    return "default";
  }

  function resolveHeadAsset(parts, headStyle, exprKey) {
    if (!parts || !parts.heads) return "";
    const style = headStyle && parts.heads[headStyle] ? headStyle : "default";
    const expr = exprKey ? String(exprKey) : "neutral";
    return parts.headExpressions?.[style]?.[expr] || parts.heads[style] || parts.heads.default || "";
  }

  function applyHeadExpressionSrc(exprKey) {
    const bodyEl = els.body;
    const headEl = els.petHead;
    if (!bodyEl || !headEl || headEl.hidden || !bodyEl.classList.contains("is-paperdoll")) return;
    const skinId = S.pet?.skin || "hana";
    const parts = root.MEKA_SCENES?.skinParts?.[skinId] || null;
    const headStyle = bodyEl.dataset.head || S.activeHeadKey || "default";
    const nextSrc = resolveHeadAsset(parts, headStyle, exprKey);
    if (!nextSrc || headEl.getAttribute("src") === nextSrc) return;

    const token = (S.headExprSrcToken = (S.headExprSrcToken || 0) + 1);
    const commit = () => {
      if (token !== S.headExprSrcToken || !bodyEl.classList.contains("is-paperdoll") || headEl.hidden) return;
      if (headEl.getAttribute("src") !== nextSrc) headEl.src = nextSrc;
    };
    if (typeof F.decodeUrlsBeforeCommit === "function") {
      F.decodeUrlsBeforeCommit([nextSrc], commit);
    } else {
      commit();
    }
  }

  function getExpressionSpec(state, motion) {
    const mKey = motion ? String(motion) : "";
    if (mKey && Object.hasOwn(C.EMOTION_EXPR_MAP, mKey)) {
      return C.EMOTION_EXPR_MAP[mKey];
    }
    const sKey = String(state || S.current || "idle");
    return C.EMOTION_EXPR_MAP[sKey] || C.EMOTION_EXPR_MAP.idle;
  }

  function renderHeadEmoteGlyph(emoteEl, emoteKind) {
    if (!emoteEl) return;
    if (!emoteKind || !Object.hasOwn(EMOTE_SHAPES, emoteKind)) {
      delete emoteEl.dataset.emote;
      emoteEl.hidden = true;
      if (typeof emoteEl.replaceChildren === "function") emoteEl.replaceChildren();
      else emoteEl.textContent = "";
      return;
    }
    if (emoteEl.dataset.emote === emoteKind && !emoteEl.hidden) return;
    emoteEl.dataset.emote = emoteKind;
    emoteEl.hidden = false;

    const doc = emoteEl.ownerDocument || root.document;
    if (!doc || typeof doc.createElementNS !== "function") {
      emoteEl.textContent = "";
      return;
    }
    const svgEl = doc.createElementNS(SVG_NS, "svg");
    svgEl.setAttribute("viewBox", "0 0 24 24");
    svgEl.setAttribute("class", "pet__head-emote-svg");
    svgEl.setAttribute("aria-hidden", "true");
    for (const [tag, attrs] of EMOTE_SHAPES[emoteKind]) {
      const node = doc.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, v);
      }
      svgEl.appendChild(node);
    }
    if (typeof emoteEl.replaceChildren === "function") emoteEl.replaceChildren(svgEl);
    else {
      emoteEl.textContent = "";
      emoteEl.appendChild(svgEl);
    }
  }

  function syncHeadLockstep(nodes) {
    const list = (nodes || [els.petHead, els.petHairBack, els.petHeadEmote]).filter(
      (el) => el && !el.hidden
    );
    for (const el of list) {
      if (typeof el.getAnimations !== "function") continue;
      for (const anim of el.getAnimations()) {
        try {
          anim.cancel();
          anim.play();
        } catch (_) {}
      }
    }
  }

  function syncHeadExpression(opts = {}) {
    const bodyEl = els.body;
    const emoteEl = els.petHeadEmote || F.$("petHeadEmote");
    if (!bodyEl) return;

    const isDoll = bodyEl.classList.contains("is-paperdoll");
    if (!isDoll) {
      delete bodyEl.dataset.headExpr;
      delete bodyEl.dataset.headMotion;
      renderHeadEmoteGlyph(emoteEl, null);
      return;
    }

    const activeState = opts.state || S.current || "idle";
    const activeMotion = opts.motion || S.tempHeadExprMotion || S.activeTempBodyMotion || "";
    const spec = getExpressionSpec(activeState, activeMotion);
    const expr = opts.expr || spec.expr || "neutral";
    const headMotion = opts.headMotion || spec.headMotion || "idle";
    const prevMotion = bodyEl.dataset.headMotion || "";

    bodyEl.dataset.headExpr = expr;
    bodyEl.dataset.headMotion = headMotion;
    applyHeadExpressionSrc(expr);

    const showEmote = Boolean(
      spec.emote && S.notchExpanded && S.stageView === "hero" && S.hostVisible
    );
    renderHeadEmoteGlyph(emoteEl, showEmote ? (opts.emote ?? spec.emote) : null);

    if (prevMotion !== headMotion) {
      syncHeadLockstep();
    }
  }

  function triggerTransientHeadExpression(motion, durationMs = 1200) {
    if (!motion) return;
    clearTimeout(S.tempHeadExprTimer);
    S.tempHeadExprMotion = String(motion);
    syncHeadExpression({ motion: S.tempHeadExprMotion });
    S.tempHeadExprTimer = setTimeout(() => {
      S.tempHeadExprTimer = null;
      S.tempHeadExprMotion = null;
      syncHeadExpression({ state: S.current || "idle" });
    }, Math.max(300, Number(durationMs) || 1200));
  }

  Object.assign(F, {
    computeEffectiveBase,
    resolveHeadStyle,
    resolveHeadAsset,
    getExpressionSpec,
    syncHeadExpression,
    triggerTransientHeadExpression,
    syncHeadLockstep,
  });
})(typeof window !== "undefined" ? window : globalThis);
