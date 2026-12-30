import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INDEX_HTML_PATH = path.join(WEB_DIR, "index.html");
const toDataAttr = (p) => `data-${String(p).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
class MockURL extends URL { static createObjectURL() { return "blob:mock"; } static revokeObjectURL() {} }

class FakeClassList {
  constructor(v = "") { this.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
  add(...ns) { ns.forEach((n) => n && this.set.add(n)); }
  remove(...ns) { ns.forEach((n) => this.set.delete(n)); }
  contains(n) { return this.set.has(n); }
  toggle(n, f) { const on = f === undefined ? !this.set.has(n) : Boolean(f); on ? this.set.add(n) : this.set.delete(n); return on; }
  toString() { return [...this.set].join(" "); }
}

class FakeEl {
  constructor(tag = "div", id = "", doc = null) {
    Object.assign(this, {
      tagName: String(tag).toUpperCase(), id, _doc: doc, _attrs: new Map(), _ev: new Map(), _ch: [],
      parentElement: null, classList: new FakeClassList(), disabled: false, value: "", textContent: "",
      title: "", type: "", offsetWidth: 184, offsetHeight: 220, scrollHeight: 120, clientHeight: 120,
      scrollTop: 0, inert: false, _rect: { left: 24, top: 8, right: 376, bottom: 448, width: 352, height: 440 },
    });
    this.style = { _p: new Map(), setProperty(k, v) { this._p.set(k, String(v)); }, removeProperty(k) { this._p.delete(k); }, getPropertyValue(k) { return this._p.get(k) || ""; } };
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
  get className() { return this.classList.toString(); }
  set className(v) { this.classList = new FakeClassList(v); }
  get children() { return this._ch; }
  get childNodes() { return this._ch; }
  get lastElementChild() { return this._ch[this._ch.length - 1] || null; }
  setAttribute(k, v) { k === "class" ? (this.className = String(v)) : this._attrs.set(String(k), String(v)); }
  getAttribute(k) { return k === "class" ? this.className : (this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null); }
  removeAttribute(k) { this._attrs.delete(String(k)); }
  hasAttribute(k) { return this._attrs.has(String(k)); }
  append(...ns) { ns.forEach((n) => this.appendChild(n)); }
  prepend(...ns) { for (let i = ns.length - 1; i >= 0; i--) { const n = ns[i]; if (n && typeof n === "object") { n.parentElement = this; this._ch.unshift(n); } } }
  appendChild(n) {
    if (!n || typeof n !== "object") return n;
    if (n.tagName === "#FRAGMENT") { [...n._ch].forEach((c) => this.appendChild(c)); n._ch = []; return n; }
    n.parentElement = this; this._ch.push(n); return n;
  }
  removeChild(n) { const i = this._ch.indexOf(n); if (i >= 0) this._ch.splice(i, 1); return n; }
  replaceChildren(...ns) { this._ch = []; this.append(...ns); }
  remove() { this.parentElement?.removeChild(this); }
  contains(n) { return n === this || this._ch.some((c) => c === n || c.contains?.(n)); }
  closest() { return null; }
  matches() { return false; }
  focus() {}
  blur() {}
  getBoundingClientRect() { return { ...this._rect }; }
  getAnimations() { return []; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  querySelectorAll(s) {
    const out = [], attrM = s.match(/^\[([^=\]]+)=["']([^"']*)["']\]$/);
    const ok = (c) => (attrM ? c.getAttribute(attrM[1]) === attrM[2] : s.startsWith(".") ? c.classList?.contains(s.slice(1)) : c.tagName === s.toUpperCase());
    const walk = (n) => { for (const c of n._ch || []) { if (ok(c)) out.push(c); walk(c); } };
    walk(this); return out;
  }
  addEventListener(t, fn) { (this._ev.get(t) || this._ev.set(t, []).get(t)).push(fn); }
  removeEventListener(t, fn) { const l = this._ev.get(t); if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
  dispatchEvent(ev) { const e = { target: this, preventDefault() {}, stopPropagation() {}, ...ev }; (this._ev.get(e.type) || []).forEach((fn) => fn(e)); return true; }
  click() { this.dispatchEvent({ type: "click" }); }
}

function bootEnv() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const byId = new Map();
  const doc = {
    hidden: false, activeElement: null, readyState: "complete",
    documentElement: new FakeEl("html"), head: new FakeEl("head"), body: new FakeEl("body"),
    getElementById: (id) => byId.get(id) || null, createElement: (t) => new FakeEl(t, "", doc),
    createElementNS: (_ns, t) => new FakeEl(t, "", doc),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || "") }),
    createDocumentFragment: () => new FakeEl("#fragment", "", doc),
    querySelector: (sel) => (sel.startsWith("#") ? byId.get(sel.slice(1)) || null : null),
    querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
  };
  for (const [, tag, attrStr, id] of html.matchAll(/<([a-z0-9-]+)\b([^>]*\bid=["']([^"']+)["'][^>]*)>/gi)) {
    const el = new FakeEl(tag, id, doc);
    if (/\bhidden\b/i.test(attrStr)) el.hidden = true;
    for (const am of attrStr.matchAll(/([a-z0-9-]+)=["']([^"']*)["']/gi)) if (am[1] !== "id") el.setAttribute(am[1], am[2]);
    byId.set(id, el);
  }
  const timers = new Set(), intervals = new Set(), storage = new Map(), copied = [];
  let disposed = false;
  const noop = () => {};
  const sandbox = {
    console: { log: noop, warn: noop, error: noop, info: noop }, document: doc, history: { replaceState: noop },
    location: { search: "", pathname: "/", hash: "", href: "http://127.0.0.1:8766/", protocol: "http:", host: "127.0.0.1:8766" },
    navigator: { language: "es-ES", userAgent: "MEKA-VM", clipboard: { writeText: async (t) => { copied.push(String(t)); } } },
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    URLSearchParams, URL: MockURL, AbortController, CSS: { supports: () => true },
    WebSocket: class { constructor() { this.readyState = 3; } close() {} send() {} },
    Image: class { constructor() { this.src = ""; } decode() { return Promise.resolve(); } },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} },
    fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }), matchMedia: () => ({ matches: false, addEventListener: noop }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }), performance: { now: () => Date.now() },
    innerWidth: 400, innerHeight: 600, addEventListener: noop, removeEventListener: noop,
    requestAnimationFrame: (fn) => sandbox.setTimeout(fn, 0), cancelAnimationFrame: (id) => sandbox.clearTimeout(id),
    setTimeout(fn, ms) { if (disposed) return 0; const id = globalThis.setTimeout(() => { timers.delete(id); if (!disposed) fn(); }, ms); id.unref?.(); timers.add(id); return id; },
    clearTimeout(id) { timers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms) { if (disposed) return 0; const id = globalThis.setInterval(() => { if (!disposed) fn(); }, ms); id.unref?.(); intervals.add(id); return id; },
    clearInterval(id) { intervals.delete(id); globalThis.clearInterval(id); },
    mekaSetInteractiveOverlay: noop, mekaIslandRect: noop, mekaSetNotchExpanded: noop, mekaWantsKeyboard: noop, mekaNotifyReady: noop, mekaStartDrag: noop,
  };
  sandbox.window = sandbox.self = sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const [, src] of html.matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>/gi)) {
    if (!/^https?:\/\//i.test(src)) vm.runInContext(fs.readFileSync(path.join(WEB_DIR, src), "utf8"), ctx, { filename: src });
  }
  return {
    M: sandbox.MEKA_APP, sandbox, copied,
    cleanup() { disposed = true; timers.forEach((id) => globalThis.clearTimeout(id)); intervals.forEach((id) => globalThis.clearInterval(id)); timers.clear(); intervals.clear(); },
  };
}

test("Oleada 3: cafe_break scene, daylight ambience phases, and Skins live expression preview", async () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F, els } } = env;
    // La escena cambia de forma asíncrona: esperar al resultado, no un tiempo fijo (falla con carga)
    const scene = async (id) => {
      for (let i = 0; i < 200 && S.activeSceneId !== id; i += 1) await new Promise((r) => setTimeout(r, 10));
      assert.equal(S.activeSceneId, id);
    };
    S.notchExpanded = true;
    S.stageView = "hero";
    S.hostVisible = true;
    S.pet.skin = "kiriko";
    S.current = "chill";
    F.syncAvatarScene();
    await scene("cafe_break");
    assert.equal(els.petSceneBg.src, "scenes/cafe_break/bg.webp");
    assert.equal(els.petSceneFg.src, "scenes/cafe_break/fg_cafe_mug.webp");

    S.current = "eating";
    F.syncAvatarScene();
    await scene("sofa_gaming");
    assert.equal(S.activeSceneFg, "snack");

    assert.equal(F.syncDaylightAmbience(new Date(2026, 11, 29, 8, 30)), "morning");
    assert.equal(els.stageHero.dataset.daylight, "morning");
    assert.equal(F.syncDaylightAmbience(new Date(2026, 11, 29, 14, 0)), "afternoon");
    assert.equal(F.syncDaylightAmbience(new Date(2026, 11, 29, 19, 15)), "evening");
    assert.equal(F.syncDaylightAmbience(new Date(2026, 11, 29, 23, 0)), "night");
    assert.equal(els.body.dataset.daylight, "night");

    F.setStageView("skins");
    const chips = els.exprPreviewStrip.querySelectorAll(".expr-preview__chip");
    assert.ok(chips.length >= 6, "Skins panel must render live preview chips");
    const cafeChip = chips.find((c) => c.dataset.previewMood === "chill");
    assert.ok(cafeChip, "Café preview chip must exist");
    cafeChip.click();
    await scene("cafe_break");
    assert.equal(S.stageView, "hero");
  } finally {
    env.cleanup();
  }
});

test("Oleada 3: Hanna Brief copy button, local/cloud thinking badge, notif quick filters & +1h snooze", async () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F, els }, copied } = env;

    // 1) Copy button in Hanna Brief stack
    F.updateAgentDock("Respuesta lista para copiar ✨", { tone: "reply", badge: "💬 Hana" });
    const copyBtn = els.agentMessageStack.querySelector(".stack-card__copy-btn");
    assert.ok(copyBtn, "Hanna Brief card must render a copy button");
    const msgId = copyBtn.getAttribute("data-msg-id");
    assert.equal(await F.copyHannaMessage(msgId, copyBtn), true);
    assert.deepEqual(copied, ["Respuesta lista para copiar ✨"]);

    // 2) Honest live thinking indicator (private / cloud_paused / local ollama / hybrid)
    S.pet.privateMode = true;
    assert.match(F.resolveThinkingLabel().badge, /local/i);
    S.pet.privateMode = false;
    S.coreBrainStatus = { ready: true, local_available: true, cloud_paused: true };
    assert.match(F.resolveThinkingLabel().badge, /local/i);
    S.coreBrainStatus = { ready: true, local_available: true, cloud_paused: false };
    S.coreHealthBrain = "chat=ollama (gemma4)";
    assert.match(F.resolveThinkingLabel().badge, /local/i);
    S.coreHealthBrain = "chat=claude · privado=ollama";
    assert.equal(F.resolveThinkingLabel().badge, "💭 Pensando…");

    // 3) Notification quick filters (all / today / past / app)
    const nowSec = Math.floor(Date.now() / 1000);
    // Justo después de medianoche, «hace 10 s» sería ayer
    const earlierTodaySec = Math.max(nowSec - 10, Math.floor(new Date().setHours(0, 0, 0, 0) / 1000));
    const twoDaysAgoSec = nowSec - 2 * 86400;
    S.notifSection = "system";
    S.notificationInbox.length = 0;
    S.notificationInbox.push(
      F.ensureNotifTimestamps({ id: 1, app: "WhatsApp", title: "Ana", body: "Hola hoy", time: nowSec }),
      F.ensureNotifTimestamps({ id: 2, app: "Telegram", title: "Bot", body: "Ayer", time: twoDaysAgoSec }),
      F.ensureNotifTimestamps({ id: 3, app: "WhatsApp", title: "Luis", body: "Otro hoy", time: earlierTodaySec })
    );
    F.renderNotifInbox();
    assert.equal(els.notifFilterBar.hidden, false);
    assert.equal(F.getDisplayedNotifInbox().length, 3);

    F.setNotifQuickFilter("today");
    assert.equal(F.getDisplayedNotifInbox().length, 2);
    F.setNotifQuickFilter("past");
    assert.equal(F.getDisplayedNotifInbox().length, 1);
    F.setNotifQuickFilter("app:WhatsApp");
    assert.equal(F.getDisplayedNotifInbox().length, 2);
    F.setNotifQuickFilter("all");
    assert.equal(F.getDisplayedNotifInbox().length, 3);

    // 4) Quick snooze +10m and +1h on task items
    S.pendingTasks = [{ id: 55, title: "Tomar café", status: "pending", due_at: nowSec + 600 }];
    F.renderPendingTasks();
    const snoozeBtns = els.stageTaskList.querySelectorAll('[data-task-action="snooze"]');
    assert.deepEqual(snoozeBtns.map((b) => b.dataset.minutes), ["10", "60"]);
  } finally {
    env.cleanup();
  }
});

test("T-145: active notif filter resets when pill disappears or inbox empties (not on tab switch) & Skins Normal preserves focus/sleep", () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F, els } } = env;
    const nowSec = Math.floor(Date.now() / 1000);
    const twoDaysAgoSec = nowSec - 2 * 86400;

    // 1) 'past' active -> past notif dismissed -> pill disappears -> resets to 'all'
    S.notifSection = "system";
    S.notificationInbox.length = 0;
    S.notificationInbox.push(
      F.ensureNotifTimestamps({ id: 10, app: "WhatsApp", title: "Hoy", body: "Msg", time: nowSec }),
      F.ensureNotifTimestamps({ id: 11, app: "Correo", title: "Ayer", body: "Old", time: twoDaysAgoSec })
    );
    F.setNotifQuickFilter("past");
    assert.equal(S.notifQuickFilter, "past");
    assert.equal(F.getDisplayedNotifInbox().length, 1);

    S.notificationInbox.splice(1, 1);
    F.renderNotifInbox();
    assert.equal(S.notifQuickFilter, "all", "past filter without chip must reset to all");
    assert.equal(F.getDisplayedNotifInbox().length, 1);

    // 2) 'app:Discord' pushed outside top 2 -> pill disappears -> resets to 'all'
    S.notificationInbox.length = 0;
    S.notificationInbox.push(
      F.ensureNotifTimestamps({ id: 20, app: "Discord", title: "D1", body: "hi", time: nowSec }),
      F.ensureNotifTimestamps({ id: 21, app: "WhatsApp", title: "W1", body: "hi", time: nowSec })
    );
    F.setNotifQuickFilter("app:Discord");
    assert.equal(S.notifQuickFilter, "app:Discord");
    S.notificationInbox.push(
      F.ensureNotifTimestamps({ id: 22, app: "WhatsApp", title: "W2", body: "hi", time: nowSec }),
      F.ensureNotifTimestamps({ id: 23, app: "Slack", title: "S1", body: "hi", time: nowSec }),
      F.ensureNotifTimestamps({ id: 24, app: "Slack", title: "S2", body: "hi", time: nowSec })
    );
    F.renderNotifInbox();
    assert.equal(S.notifQuickFilter, "all", "app outside top 2 without chip must reset to all");

    // 3) Switching to radar tab preserves filter while system items exist; emptying system inbox resets it
    F.setNotifQuickFilter("today");
    F.setNotifSection("radar", { animate: false, refresh: false });
    assert.equal(S.notifQuickFilter, "today", "switching tab with non-empty inbox preserves filter");
    F.setNotifSection("system", { animate: false, refresh: false });
    assert.equal(S.notifQuickFilter, "today");
    S.notificationInbox.length = 0;
    F.renderNotifInbox();
    assert.equal(S.notifQuickFilter, "all", "empty system inbox must reset active filter to all");

    // 4) Skins Normal preview preserves active focus/sleep base and uses S.current (no stale lastSkinPreviewMood)
    S.focusActive = true;
    F.previewExpressionFromSkins("idle", { closePanel: false });
    assert.equal(S.base, "focus", "Normal preview must preserve focus base");
    assert.equal(S.current, "focus", "Normal preview must not force show('idle') over focus");

    S.focusActive = false;
    S.pet.sleeping = true;
    F.previewExpressionFromSkins("idle", { closePanel: false });
    assert.equal(S.base, "sleeping", "Normal preview must preserve sleeping base");
    assert.equal(S.current, "sleeping");

    S.pet.sleeping = false;
    F.previewExpressionFromSkins("happy", { closePanel: false });
    assert.equal(S.lastSkinPreviewMood, undefined, "lastSkinPreviewMood must not be stored");
    S.current = "curious";
    F.renderExprPreviewStrip(els.exprPreviewStrip);
    const activeChip = els.exprPreviewStrip.querySelector(".is-active");
    assert.equal(activeChip?.dataset?.previewMood, "curious", "active preview chip must reflect S.current");
  } finally {
    env.cleanup();
  }
});

test("T-149: every data-ui-icon and data-settings-icon in index.html exists in MEKA_ICONS", () => {
  const env = bootEnv();
  try {
    const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
    const lib = env.sandbox.MEKA_ICONS;
    assert.ok(lib?.UI_ICONS && lib?.SETTINGS_ICONS, "MEKA_ICONS tables must be loaded");
    assert.ok(lib.UI_ICONS.music, "UI_ICONS.music must exist for Audíf. música toggle");

    for (const [, key] of html.matchAll(/data-ui-icon=["']([^"']+)["']/g)) {
      if (key === "battery") {
        assert.equal(typeof lib.getBatteryIcon, "function");
      } else {
        assert.ok(lib.UI_ICONS[key], `Missing UI_ICONS.${key} referenced in index.html`);
      }
    }
    for (const [, key] of html.matchAll(/data-settings-icon=["']([^"']+)["']/g)) {
      if (key === "theme") {
        assert.ok(lib.SETTINGS_ICONS.themeLight && lib.SETTINGS_ICONS.themeDark);
      } else if (key === "settings") {
        assert.ok(lib.UI_ICONS.settings);
      } else {
        assert.ok(lib.SETTINGS_ICONS[key], `Missing SETTINGS_ICONS.${key} referenced in index.html`);
      }
    }
  } finally {
    env.cleanup();
  }
});
