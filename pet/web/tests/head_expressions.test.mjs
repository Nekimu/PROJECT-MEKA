import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INDEX_HTML_PATH = path.join(WEB_DIR, "index.html");
const toDataAttr = (p) => `data-${String(p).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

class MiniEl {
  constructor(tag = "div", id = "", doc = null) {
    Object.assign(this, {
      tagName: String(tag).toUpperCase(),
      id,
      _doc: doc,
      _attrs: new Map(),
      _children: [],
      _listeners: new Map(),
      classList: (() => {
        const s = new Set();
        return {
          add: (...xs) => xs.forEach((x) => x && s.add(x)),
          remove: (...xs) => xs.forEach((x) => s.delete(x)),
          contains: (x) => s.has(x),
          toggle: (x, f) => {
            const on = f === undefined ? !s.has(x) : Boolean(f);
            on ? s.add(x) : s.delete(x);
            return on;
          },
          toString: () => [...s].join(" "),
        };
      })(),
      textContent: "",
      style: {
        _p: new Map(),
        setProperty(k, v) { this._p.set(k, String(v)); },
        removeProperty(k) { this._p.delete(k); },
        getPropertyValue(k) { return this._p.get(k) || ""; },
      },
    });
    this.dataset = new Proxy({}, {
      get: (_, p) => (typeof p === "string" ? this._attrs.get(toDataAttr(p)) : undefined),
      set: (_, p, v) => (typeof p === "string" && this._attrs.set(toDataAttr(p), String(v)), true),
      deleteProperty: (_, p) => (typeof p === "string" && this._attrs.delete(toDataAttr(p)), true),
    });
  }
  get hidden() { return this._attrs.has("hidden"); }
  set hidden(v) { v ? this._attrs.set("hidden", "") : this._attrs.delete("hidden"); }
  get src() { return this._attrs.get("src") || ""; }
  set src(v) { this._attrs.set("src", String(v)); }
  get ownerDocument() { return this._doc; }
  setAttribute(k, v) { this._attrs.set(String(k), String(v)); }
  getAttribute(k) { return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null; }
  removeAttribute(k) { this._attrs.delete(String(k)); }
  hasAttribute(k) { return this._attrs.has(String(k)); }
  appendChild(n) { this._children.push(n); return n; }
  append(...ns) { this._children.push(...ns); }
  replaceChildren(...ns) { this._children = [...ns]; }
  addEventListener(t, fn) { (this._listeners.get(t) || this._listeners.set(t, []).get(t)).push(fn); }
  getAnimations() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 352, height: 440, right: 352, bottom: 440 }; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

function bootExpressionsEnv() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const byId = new Map();
  const doc = {
    hidden: false,
    documentElement: new MiniEl("html"),
    head: new MiniEl("head"),
    body: new MiniEl("body"),
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new MiniEl(tag, "", doc),
    createElementNS: (_ns, tag) => new MiniEl(tag, "", doc),
    querySelector: (s) => (s.startsWith("#") ? byId.get(s.slice(1)) || null : null),
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  for (const m of html.matchAll(/<([a-z0-9-]+)\b([^>]*\bid=["']([^"']+)["'][^>]*)>/gi)) {
    const el = new MiniEl(m[1], m[3], doc);
    if (/\bhidden\b/i.test(m[2])) el.hidden = true;
    for (const am of m[2].matchAll(/([a-z0-9-]+)=["']([^"']*)["']/gi)) {
      if (am[1] !== "id") el.setAttribute(am[1], am[2]);
    }
    byId.set(m[3], el);
  }
  const timers = new Set();
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: doc,
    location: { search: "", pathname: "/", hash: "", href: "http://127.0.0.1:8766/" },
    URLSearchParams,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Image: undefined,
    requestAnimationFrame: (fn) => { fn(); return 1; },
    setTimeout: (fn, ms) => { const id = globalThis.setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); globalThis.clearTimeout(id); },
    addEventListener() {},
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const rel of [
    "skins/manifest.js",
    "scenes/manifest.js",
    "js/00-core-state.js",
    "js/01-dom-els.js",
    "js/02b-svg-safe.js",
    "js/04c-avatar-expressions.js",
    "js/04b-avatar-scenes.js",
    "js/10-settings-theme.js",
  ]) {
    vm.runInContext(fs.readFileSync(path.join(WEB_DIR, rel), "utf8"), ctx, { filename: rel });
  }
  return {
    sandbox,
    M: sandbox.MEKA_APP,
    cleanup: () => { timers.forEach((id) => globalThis.clearTimeout(id)); timers.clear(); },
  };
}

test("resolveHeadAsset maps Fase B facial archetypes and falls back cleanly for all 5 skins", () => {
  const env = bootExpressionsEnv();
  try {
    const { sandbox, M } = env;
    const { fn: F } = M;
    for (const skin of ["hana", "kiriko", "2b", "marin", "yotsuba"]) {
      const parts = sandbox.MEKA_SCENES.skinParts[skin];
      assert.equal(F.resolveHeadAsset(parts, "default", "happy"), `skins/${skin}/heads/default_happy.webp`);
      assert.equal(F.resolveHeadAsset(parts, "default", "surprise"), `skins/${skin}/heads/default_surprise.webp`);
      assert.equal(F.resolveHeadAsset(parts, "default", "down"), `skins/${skin}/heads/default_down.webp`);
      assert.equal(F.resolveHeadAsset(parts, "default", "neutral"), `skins/${skin}/heads/default.webp`);
      assert.equal(F.resolveHeadAsset(parts, "gaming_headset", "surprise"), `skins/${skin}/heads/gaming_headset_surprise.webp`);
      assert.equal(F.resolveHeadAsset(parts, "focus_glasses", "happy"), `skins/${skin}/heads/focus_glasses_happy.webp`);
      assert.equal(F.resolveHeadAsset(parts, "focus_glasses", "down"), `skins/${skin}/heads/focus_glasses_down.webp`);
      assert.equal(F.resolveHeadAsset(parts, "focus_glasses", "surprise"), `skins/${skin}/heads/focus_glasses.webp`);
      assert.equal(F.resolveHeadAsset(parts, "sleep_cozy", "happy"), `skins/${skin}/heads/sleep_cozy.webp`);
    }
  } finally {
    env.cleanup();
  }
});

test("Paper-Doll scene swaps #petHead src live on emotion and transient reaction without touching #miniThumb", () => {
  const env = bootExpressionsEnv();
  try {
    const { M } = env;
    const { state: S, fn: F, els } = M;
    S.notchExpanded = true;
    S.stageView = "hero";
    S.hostVisible = true;
    S.pet.skin = "kiriko";
    S.current = "gaming";
    S.activeWindowsContext = "gaming";

    F.syncAvatarScene();
    assert.equal(els.body.classList.contains("is-paperdoll"), true);
    assert.equal(els.petHead.src, "skins/kiriko/heads/gaming_headset.webp");

    S.current = "celebrate";
    F.syncHeadExpression({ state: "celebrate" });
    assert.equal(els.body.dataset.headExpr, "happy");
    assert.equal(els.petHead.src, "skins/kiriko/heads/gaming_headset_happy.webp");

    F.triggerTransientHeadExpression("camera", 1200);
    assert.equal(els.body.dataset.headExpr, "surprise");
    assert.equal(els.petHead.src, "skins/kiriko/heads/gaming_headset_surprise.webp");

    S.current = "error";
    S.tempHeadExprMotion = null;
    F.syncHeadExpression({ state: "error" });
    assert.equal(els.body.dataset.headExpr, "down");
    assert.equal(els.petHead.src, "skins/kiriko/heads/gaming_headset_down.webp");

    assert.equal(els.miniThumb.dataset.miniFramed, "fullbody");
  } finally {
    env.cleanup();
  }
});

test("Full-body standing, scenes (sofa/desk/bed), pijama awake, hair_back, emotes & CSS lockstep", () => {
  const env = bootExpressionsEnv();
  try {
    const { M } = env;
    const { state: S, fn: F, els } = M;
    S.notchExpanded = true;
    S.stageView = "hero";
    S.hostVisible = true;

    // 1. 2B standing full-body with manual gaming_headset across all 4 expressions
    S.pet.skin = "2b";
    S.pet.headVariant = "gaming_headset";
    S.current = "idle";
    F.syncAvatarScene();
    assert.equal(S.activeSceneMode, "paperdoll_standing");
    assert.equal(els.img.src, "skins/2b/bodies/standing.webp");
    assert.equal(els.petHead.src, "skins/2b/heads/gaming_headset.webp");
    assert.equal(els.petHeadEmote.hidden, true);

    S.current = "happy";
    F.syncHeadExpression({ state: "happy" });
    assert.equal(els.petHead.src, "skins/2b/heads/gaming_headset_happy.webp");
    assert.equal(els.body.dataset.headMotion, "bob");
    assert.equal(els.petHeadEmote.hidden, false);
    assert.equal(els.petHeadEmote.dataset.emote, "blush");

    F.triggerTransientHeadExpression("camera", 1200);
    assert.equal(els.petHead.src, "skins/2b/heads/gaming_headset_surprise.webp");
    assert.equal(els.petHeadEmote.dataset.emote, "flash");

    S.tempHeadExprMotion = null;
    S.current = "error";
    F.syncHeadExpression({ state: "error" });
    assert.equal(els.petHead.src, "skins/2b/heads/gaming_headset_down.webp");
    assert.equal(els.petHeadEmote.dataset.emote, "sweat");

    // 2. Marin in desk_pc keeps hair_back visible and swaps focus_glasses expressions
    S.pet.skin = "marin";
    S.pet.headVariant = "";
    S.current = "focus";
    F.syncAvatarScene();
    assert.equal(S.activeSceneId, "desk_pc");
    assert.equal(els.petHairBack.hidden, false);
    assert.equal(els.petHairBack.src, "skins/marin/parts/hair_back.webp");
    assert.equal(els.petHead.src, "skins/marin/heads/focus_glasses.webp");

    S.current = "happy";
    F.syncHeadExpression({ state: "happy" });
    assert.equal(els.petHead.src, "skins/marin/heads/focus_glasses_happy.webp");
    S.current = "sad";
    F.syncHeadExpression({ state: "sad" });
    assert.equal(els.petHead.src, "skins/marin/heads/focus_glasses_down.webp");

    // 3. Kiriko pijama awake uses default/default_happy (NOT sleep_cozy); sleeping uses sleep_cozy
    S.pet.skin = "kiriko";
    S.pet.outfit = "kiriko_pijama";
    S.current = "happy";
    F.syncAvatarScene();
    assert.equal(S.activeSceneMode, "outfit_fullbody");
    assert.equal(els.img.src, "skins/kiriko/outfits/pijama.webp");
    assert.equal(els.petHead.src, "skins/kiriko/heads/default_happy.webp");

    S.current = "sleeping";
    F.syncAvatarScene();
    assert.equal(S.activeSceneId, "bed_sleep");
    assert.equal(els.petHead.src, "skins/kiriko/heads/sleep_cozy.webp");

    // 4. CSS lockstep & anchored furniture invariants in 20c-head-expressions.css
    const css = fs.readFileSync(path.join(WEB_DIR, "css", "20c-head-expressions.css"), "utf8");
    assert.match(css, /\.pet__body\.has-scene\.is-paperdoll\s*\{[^}]*animation:\s*none/s);
    assert.match(css, /data-head-motion="bob"/);
    assert.match(css, /data-head-motion="surprise"/);
    assert.match(css, /data-head-motion="shake"/);
  } finally {
    env.cleanup();
  }
});

test("Oleada 2: zero innerHTML in pet/web JS, safe SVG sanitizer & Cristal ligero (lite) mode", () => {
  const jsFiles = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith(".js") && !ent.name.endsWith("manifest.js")) jsFiles.push(full);
    }
  };
  walk(path.join(WEB_DIR, "js"));
  jsFiles.push(path.join(WEB_DIR, "pet.js"));

  const violations = [];
  for (const file of jsFiles) {
    const clean = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const lines = clean.split(/\r?\n/);
    lines.forEach((line, i) => {
      const code = line.split("//")[0];
      if (/\b(innerHTML|outerHTML|insertAdjacentHTML)\b/.test(code)) {
        violations.push(`${path.relative(WEB_DIR, file)}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(violations, [], `innerHTML regressed in: ${violations.join(", ")}`);

  const env = bootExpressionsEnv();
  try {
    const { sandbox, M } = env;
    const { fn: F, els } = M;
    const host = sandbox.document.createElement("span");
    const dirty = '<svg onload="alert(1)" viewBox="0 0 24 24"><script>evil()</script><path d="M1 1" onclick="x()"/><a href="javascript:alert(2)"></a></svg>';
    assert.equal(F.setSvgIcon(host, dirty), true);
    assert.equal(F.hasSvgIcon(host), true);
    assert.equal(host._children.length, 1);
    const svg = host._children[0];
    assert.equal(svg.tagName, "SVG");
    assert.equal(svg.getAttribute("onload"), null);
    assert.equal(svg._children.length, 1);
    assert.equal(svg._children[0].tagName, "PATH");
    assert.equal(svg._children[0].getAttribute("onclick"), null);

    const textSvgHost = sandbox.document.createElement("span");
    assert.equal(F.setSvgIcon(textSvgHost, '<svg viewBox="0 0 24 24"><text x="4" y="16">VS</text></svg>'), true);
    assert.equal(textSvgHost._children[0]._children[0].tagName, "TEXT");
    assert.equal(textSvgHost._children[0]._children[0].textContent, "VS");

    const logoHost = sandbox.document.createElement("span");
    assert.equal(F.setSvgIcon(logoHost, '<img class="radar-logo-img" src="assets/radar-logos/overwatch.webp" alt="Overwatch" draggable="false" decoding="async">'), true);
    assert.equal(logoHost._children[0].tagName, "IMG");
    assert.equal(logoHost._children[0].getAttribute("src"), "assets/radar-logos/overwatch.webp");

    const remoteImgHost = sandbox.document.createElement("span");
    assert.equal(F.setSvgIcon(remoteImgHost, '<img src="https://evil.example/a.png" onerror="alert(1)">'), false);
    assert.equal(remoteImgHost._children.length, 0);

    F.setGlassMode("lite", { persist: false });
    assert.equal(sandbox.document.documentElement.dataset.glass, "lite");
    assert.equal(els.stage.dataset.glass, "lite");
    assert.equal(els.glassToggleBtn.dataset.glassMode, "lite");
  } finally {
    env.cleanup();
  }
});

test("Oleada 3: music_lounge separates media from gaming and respects headsetInMedia toggle", () => {
  const env = bootExpressionsEnv();
  try {
    const { M } = env;
    const { state: S, fn: F, els } = M;
    S.notchExpanded = true;
    S.stageView = "hero";
    S.hostVisible = true;
    S.pet.skin = "2b";
    S.pet.headVariant = "";
    S.pet.headsetInMedia = true;
    S.current = "idle";
    S.activeMedia = { playing: true };

    F.syncAvatarScene();
    assert.equal(S.activeSceneId, "music_lounge");
    assert.equal(els.petSceneBg.src, "scenes/music_lounge/bg.webp");
    assert.equal(els.petSceneFg.src, "scenes/music_lounge/fg_music_deck.webp");
    assert.equal(els.petHead.src, "skins/2b/heads/gaming_headset.webp");

    F.setHeadsetInMedia(false, { persist: false });
    assert.equal(S.activeSceneId, "music_lounge");
    assert.equal(els.petHead.src, "skins/2b/heads/default.webp");

    S.activeWindowsContext = "gaming";
    F.syncAvatarScene();
    assert.equal(S.activeSceneId, "sofa_gaming");
    assert.equal(els.petHead.src, "skins/2b/heads/gaming_headset.webp");
  } finally {
    env.cleanup();
  }
});
