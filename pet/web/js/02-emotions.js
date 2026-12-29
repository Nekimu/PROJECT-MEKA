/* MEKA · Emotion Normalization & Activity Log */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  C.EMOTION_ALIASES = {
    idle: "idle",
    ready: "idle",
    online: "idle",
    standby: "standby",
    "stand-by": "standby",
    stand_by: "standby",
    calm: "standby",
    neutral: "standby",
    greet: "greet",
    greeting: "greet",
    wave: "greet",
    hello: "greet",
    hi: "greet",
    welcome: "greet",
    happy: "happy",
    joy: "happy",
    love: "love",
    amor: "love",
    corazon: "love",
    corazón: "love",
    affection: "love",
    heart: "love",
    adore: "love",
    cariño: "love",
    surprise: "surprise",
    surprised: "surprise",
    shock: "surprise",
    shocked: "surprise",
    alert: "surprise",
    amazed: "surprise",
    wow: "surprise",
    dance: "dance",
    dancing: "dance",
    music: "dance",
    groove: "dance",
    working: "working",
    work: "working",
    busy: "working",
    thinking: "thinking",
    think: "thinking",
    curious: "curious",
    curiosa: "curious",
    duda: "curious",
    wonder: "curious",
    sleeping: "sleeping",
    sleep: "sleeping",
    nap: "sleeping",
    afk: "sleeping",
    yawn: "yawn",
    yawning: "yawn",
    bostezo: "yawn",
    bostezando: "yawn",
    sleepy: "yawn",
    soñolienta: "yawn",
    charging: "charging",
    charge: "charging",
    cargando: "charging",
    plugged: "charging",
    gaming: "gaming",
    game: "gaming",
    gamer: "gaming",
    jugando: "gaming",
    focus: "focus",
    focused: "focus",
    concentracion: "focus",
    concentración: "focus",
    concentrada: "focus",
    coding: "focus",
    dizzy: "dizzy",
    mareo: "dizzy",
    mareada: "dizzy",
    confused: "dizzy",
    offline: "dizzy",
    eating: "eating",
    eat: "eating",
    snack: "eating",
    error: "error",
    fail: "error",
    failed: "error",
    warning: "error",
    celebrate: "celebrate",
    celebration: "celebrate",
    victory: "celebrate",
    proud: "proud",
    orgullosa: "proud",
    orgullo: "proud",
    excited: "excited",
    emocionada: "excited",
    hype: "excited",
    shy: "shy",
    timida: "shy",
    tímida: "shy",
    blush: "shy",
    sonrojada: "shy",
    chill: "chill",
    relajada: "chill",
    relax: "chill",
    serena: "chill",
    sad: "sad",
    unhappy: "sad",
    sigh: "sigh",
    suspiro: "sigh",
    cansada: "sigh",
    exhausted: "sigh",
    tired: "sigh",
    sorry: "sad",
  };

  function inferEmotionFromText() {
    // Contrato 1.22 (T-124): el Core envía la emoción real; no adivinar por regex sobre el texto.
    return null;
  }

  function normalizeEmotion(raw) {
    const key = String(raw || "").trim().toLowerCase();
    if (!key) return null;
    if (Object.hasOwn(C.FX, key)) return key;
    return C.EMOTION_ALIASES[key] || null;
  }

  F.validState = (name) => F.normalizeEmotion(name);

  function logActivity(tag, detail = "") {
    if (!els.eventLog) return;
    const li = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = new Date().toTimeString().slice(0, 8);
    const code = document.createElement("code");
    code.textContent = tag;
    const span = document.createElement("span");
    span.textContent = detail;
    li.append(time, code, span);
    els.eventLog.prepend(li);
    while (els.eventLog.children.length > 25) {
      const prevLen = els.eventLog.children.length;
      const last = els.eventLog.lastElementChild || els.eventLog.children[prevLen - 1];
      if (!last) break;
      if (typeof last.remove === "function") last.remove();
      else if (typeof els.eventLog.removeChild === "function") els.eventLog.removeChild(last);
      if (els.eventLog.children.length >= prevLen) break;
    }
  }

  Object.assign(F, { inferEmotionFromText, normalizeEmotion, logActivity });
})(typeof window !== "undefined" ? window : globalThis);
