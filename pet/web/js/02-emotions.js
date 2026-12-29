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

  function inferEmotionFromText(text = "") {
    const t = String(text || "").trim();
    if (!t) return null;
    if (/\b(?:te quiero|te amo|amor|cariñ[oa]|adoro)\b|❤️|💖|💕|💗/i.test(t)) {
      return "love";
    }
    if (/\b(?:qué emoción|increíble|genial|hype|épico|wow)\b|🤩|🌟/i.test(t)) {
      return "excited";
    }
    if (/\b(?:orgullos[oa]|logrado|impecable|medalla)\b|🏆/i.test(t)) {
      return "proud";
    }
    if (/\b(?:me da pena|da pena|penita|t[ií]mid[oa]|avergonzad[oa]|sonrojad[oa])\b|😳|🌸/i.test(t)) {
      return "shy";
    }
    if (/\b(?:curios[oa]|hmm+|qué ser[aá]|interesante)\b|🔍/i.test(t)) {
      return "curious";
    }
    if (/\b(?:relajad[oa]|chill|tranquil[oa]|caf[eé]|t[eé] verde|taza de t[eé]|infusi[oó]n)\b|☕/i.test(t)) {
      return "chill";
    }
    if (/\b(?:bostez[oa]|bostezando|sueñ[oa]|soñolient[oa])\b|🥱/i.test(t)) {
      return "yawn";
    }
    if (/\b(?:cargando|cargador|enchufad[oa]|recargando bater[ií]a)\b|🔌|🔋⚡/i.test(t)) {
      return "charging";
    }
    if (/\b(?:modo gaming|gaming|gamer|jugando|videojuego)\b|🎮|🕹️/i.test(t)) {
      return "gaming";
    }
    if (/\b(?:concentrad[oa]|concentraci[oó]n|enfoque|modo focus|programando|estudiando)\b|🎯/i.test(t)) {
      return "focus";
    }
    if (/\b(?:maread[oa]|mareo|aturdid[oa]|sin conexi[oó]n|desconectad[oa])\b|💫|😵‍💫/i.test(t)) {
      return "dizzy";
    }
    if (/\b(?:suspir[oa]|cansad[oa]|fiu+|exhaust[oa])\b|😮‍💨/i.test(t)) {
      return "sigh";
    }
    if (/¡¿|¿!|¡\?|!\?|\bsorpres(?:a|ivo|iva)\b|\binesperad[oa]s?\b/i.test(t)) {
      return "surprise";
    }
    if (/\btriste(?:za)?\b|\blamento\b|\blo siento\b/i.test(t)) {
      return "sad";
    }
    return null;
  }

  function normalizeEmotion(raw, text = "") {
    const key = String(raw || "").trim().toLowerCase();
    const mapped = key ? (Object.hasOwn(C.FX, key) ? key : (C.EMOTION_ALIASES[key] || null)) : null;
    const inferred = F.inferEmotionFromText(text);
    if (inferred && (!mapped || mapped === "idle" || mapped === "happy")) {
      return inferred;
    }
    if (mapped) return mapped;
    return null;
  }

  F.validState = (name, text = "") => F.normalizeEmotion(name, text);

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
      els.eventLog.lastElementChild.remove();
    }
  }

  Object.assign(F, { inferEmotionFromText, normalizeEmotion, logActivity });
})(typeof window !== "undefined" ? window : globalThis);
