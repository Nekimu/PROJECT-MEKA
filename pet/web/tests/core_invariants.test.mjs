import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INDEX_HTML_PATH = path.join(WEB_DIR, "index.html");
const toDataAttr = (p) => `data-${String(p).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

class FakeClassList {
  constructor(initial = "") { this.set = new Set(String(initial).split(/\s+/).filter(Boolean)); }
  add(...ns) { ns.forEach((n) => n && this.set.add(n)); }
  remove(...ns) { ns.forEach((n) => this.set.delete(n)); }
  contains(n) { return this.set.has(n); }
  toggle(n, force) {
    const on = force === undefined ? !this.set.has(n) : Boolean(force);
    on ? this.set.add(n) : this.set.delete(n);
    return on;
  }
  toString() { return [...this.set].join(" "); }
}

class FakeElement {
  constructor(tag = "div", id = "", doc = null) {
    Object.assign(this, {
      tagName: String(tag).toUpperCase(), id, _doc: doc, _attrs: new Map(), _listeners: new Map(),
      _children: [], parentElement: null, classList: new FakeClassList(), disabled: false,
      value: "", textContent: "", innerHTML: "", offsetWidth: 184, offsetHeight: 220, offsetTop: 8,
      scrollHeight: 120, clientHeight: 120, scrollTop: 0, inert: false, _popoverOpen: false,
      _rect: { left: 24, top: 8, right: 376, bottom: 448, width: 352, height: 440 },
    });
    this.style = {
      _p: new Map(),
      setProperty(k, v) { this._p.set(k, String(v)); },
      removeProperty(k) { this._p.delete(k); },
      getPropertyValue(k) { return this._p.get(k) || ""; },
    };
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
  get children() { return this._children; }
  get childNodes() { return this._children; }
  get firstElementChild() { return this._children[0] || null; }
  get lastElementChild() { return this._children.at(-1) || null; }
  setAttribute(k, v) { k === "class" ? (this.className = String(v)) : this._attrs.set(String(k), String(v)); }
  getAttribute(k) { return k === "class" ? this.className : (this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null); }
  removeAttribute(k) { this._attrs.delete(String(k)); }
  hasAttribute(k) { return this._attrs.has(String(k)); }
  append(...ns) { ns.forEach((n) => this.appendChild(n)); }
  prepend(...ns) {
    for (let i = ns.length - 1; i >= 0; i--) {
      const n = ns[i];
      if (n && typeof n === "object") { n.parentElement = this; this._children.unshift(n); }
    }
  }
  appendChild(n) { if (n && typeof n === "object") { n.parentElement = this; this._children.push(n); } return n; }
  removeChild(n) { const i = this._children.indexOf(n); if (i >= 0) this._children.splice(i, 1); return n; }
  replaceChildren(...ns) { this._children = []; this.append(...ns); }
  remove() { this.parentElement?.removeChild(this); }
  contains(n) { return n === this || this._children.some((c) => c === n || c.contains?.(n)); }
  closest() { return null; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  querySelectorAll(s) {
    const out = [];
    const walk = (n) => {
      for (const c of n._children || []) {
        if ((s === "button" && c.tagName === "BUTTON") || (s.startsWith(".") && c.classList?.contains(s.slice(1)))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  addEventListener(t, fn) { (this._listeners.get(t) || this._listeners.set(t, []).get(t)).push(fn); }
  removeEventListener(t, fn) { const l = this._listeners.get(t); if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
  dispatchEvent(ev) { (this._listeners.get(ev?.type) || []).forEach((fn) => fn(ev)); return true; }
  getBoundingClientRect() { return { ...this._rect }; }
  getAnimations() { return []; }
  focus() { if (this._doc) this._doc.activeElement = this; }
  blur() { if (this._doc?.activeElement === this) this._doc.activeElement = null; }
  showPopover() { this._popoverOpen = true; }
  hidePopover() { this._popoverOpen = false; }
  matches(s) { return s === ":popover-open" ? this._popoverOpen : false; }
}

function bootPetBundle() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const byId = new Map();
  const doc = {
    hidden: false, activeElement: null,
    documentElement: new FakeElement("html"), head: new FakeElement("head"), body: new FakeElement("body"),
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag, "", doc),
    querySelector: (sel) => (sel.startsWith("#") ? byId.get(sel.slice(1)) || null : null),
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
  };
  doc.documentElement._doc = doc;
  doc.body._doc = doc;

  for (const m of html.matchAll(/<([a-z0-9-]+)\b([^>]*\bid=["']([^"']+)["'][^>]*)>/gi)) {
    const [, tag, attrStr, id] = m;
    const el = new FakeElement(tag, id, doc);
    if (/\bhidden\b/i.test(attrStr)) el.hidden = true;
    for (const am of attrStr.matchAll(/([a-z0-9-]+)=["']([^"']*)["']/gi)) {
      if (am[1] !== "id") el.setAttribute(am[1], am[2]);
    }
    byId.set(id, el);
  }

  const timers = new Set();
  const intervals = new Set();
  const overlayCalls = [];
  const storage = new Map();
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: doc,
    location: { search: "", pathname: "/", hash: "", href: "http://127.0.0.1:8766/" },
    history: { replaceState() {} },
    navigator: { language: "es-ES", userAgent: "MEKA-VM", clipboard: { writeText: async () => {} } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    URLSearchParams,
    URL: { createObjectURL: () => "blob:mock", revokeObjectURL() {} },
    CSS: { supports: () => true },
    Image: class { constructor() { this.src = ""; } decode() { return Promise.resolve(); } },
    WebSocket: class { constructor() { this.readyState = 3; } send() {} close() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    performance: { now: () => Date.now() },
    innerWidth: 400, innerHeight: 600,
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    setTimeout(fn, ms) { const id = globalThis.setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; },
    clearTimeout(id) { timers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms) { const id = globalThis.setInterval(fn, ms); intervals.add(id); return id; },
    clearInterval(id) { intervals.delete(id); globalThis.clearInterval(id); },
    mekaSetInteractiveOverlay: (open) => overlayCalls.push(Boolean(open)),
    mekaIslandRect() {}, mekaSetNotchExpanded() {}, mekaWantsKeyboard() {}, mekaNotifyReady() {}, mekaStartDrag() {},
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  for (const m of html.matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>/gi)) {
    if (/^https?:\/\//i.test(m[1])) continue;
    vm.runInContext(fs.readFileSync(path.join(WEB_DIR, m[1]), "utf8"), ctx, { filename: m[1] });
  }
  const M = sandbox.MEKA_APP;
  M.state.core.connected = true;
  M.state.core.ws = { send() {} };

  return {
    sandbox, M, overlayCalls,
    cleanup() {
      timers.forEach((id) => globalThis.clearTimeout(id));
      intervals.forEach((id) => globalThis.clearInterval(id));
      timers.clear();
      intervals.clear();
    },
  };
}

test("FIFO confirmation queue handles 2 concurrent requests + client anti-spoofing", () => {
  const env = bootPetBundle();
  try {
    const { sandbox, M } = env;
    const { state: S, els } = M;

    sandbox.MEKA.emit({
      type: "agent.confirm",
      data: { id: "c-1", action: "borrar temporal", client: "remoto", timeout: 60, details: { paths: ["tmp.txt"] } },
    });
    sandbox.MEKA.emit({
      type: "agent.confirm",
      data: { id: "c-2", action: "mover archivo", client: "gemini", timeout: 60, details: { danger: true, paths: ["a.md"] } },
    });

    assert.equal(S.pendingConfirmId, "c-1");
    assert.equal(S.confirmQueue.length, 2);
    assert.equal(els.confirmBar.hidden, false);
    assert.equal(els.confirmClientBadge.textContent, "Solicita: Servicio externo");
    assert.equal(els.confirmClientBadge.dataset.external, "true");
    assert.equal(els.confirmQueueBadge.textContent, "2 pendientes");

    sandbox.MEKA.emit({ type: "agent.confirmed", data: { id: "c-1", approved: true, by: "telegram" } });
    assert.equal(S.pendingConfirmId, "c-2");
    assert.equal(S.confirmQueue.length, 1);
    assert.equal(els.confirmClientBadge.textContent, "Solicita: gemini");
    assert.equal(els.confirmDangerBadge.hidden, false);
    assert.equal(els.confirmApprove.disabled, true, "350ms double-click guard must lock buttons on queue advance");

    sandbox.MEKA.emit({ type: "agent.confirmed", data: { id: "c-2", approved: false, by: "user" } });
    assert.equal(S.pendingConfirmId, null);
    assert.equal(S.confirmQueue.length, 0);
    assert.equal(els.confirmBar.hidden, true);

    sandbox.MEKA.emit({ type: "agent.confirm", data: { id: "c-3", action: "crear nota", timeout: 60 } });
    assert.equal(els.confirmClientBadge.textContent, "Solicita: MEKA");
    assert.equal(els.confirmClientBadge.dataset.external, "false");
  } finally {
    env.cleanup();
  }
});

test('openMenu with popover="auto" clamps coordinates inside stage and toggles native overlay', () => {
  const env = bootPetBundle();
  try {
    const { M, overlayCalls } = env;
    const { fn: F, els } = M;
    els.stage._rect = { left: 24, top: 8, right: 376, bottom: 448, width: 352, height: 440 };
    els.menu.offsetWidth = 184;
    els.menu.offsetHeight = 220;

    F.openMenu(395, 520);
    assert.equal(els.menu.hidden, false);
    assert.equal(els.menu.matches(":popover-open"), true);
    const left = parseFloat(els.menu.style.insetInlineStart);
    const top = parseFloat(els.menu.style.insetBlockStart);
    assert.ok(left >= 32 && left <= 376 - 184 - 8, `menu left ${left} out of stage bounds`);
    assert.ok(top >= 16 && top <= 448 - 220 - 8, `menu top ${top} out of stage bounds`);
    assert.equal(overlayCalls.at(-1), true);

    F.closeMenu();
    assert.equal(els.menu.hidden, true);
    assert.equal(els.menu.matches(":popover-open"), false);
    assert.equal(overlayCalls.at(-1), false);
  } finally {
    env.cleanup();
  }
});

test("setStageView enforces strict mutual exclusivity across all 6 views", () => {
  const env = bootPetBundle();
  try {
    const { sandbox, M } = env;
    const { els } = M;
    const views = [
      ["hero", els.stageHero],
      ["media", els.mediaWidget],
      ["notifs", els.stageNotifCard],
      ["skins", els.stageSkinsCard],
      ["focus", els.stageFocusCard],
      ["settings", els.stageSettingsCard],
    ];
    for (const [viewName, expectedEl] of views) {
      sandbox.MEKA.setStageView(viewName);
      assert.equal(els.stage.getAttribute("data-stage-view"), viewName);
      assert.equal(els.stageShelf.getAttribute("data-stage-view"), viewName);
      const visible = views.filter(([, el]) => !el.hidden).map(([name]) => name);
      assert.deepEqual(visible, [viewName], `view ${viewName} leaked other views: ${visible.join(",")}`);
      assert.equal(expectedEl.hidden, false);
    }
  } finally {
    env.cleanup();
  }
});

test("syncMiniThumb keeps fullbody animated sprite mode across state and skin changes", () => {
  const env = bootPetBundle();
  try {
    const { M } = env;
    const { fn: F, els } = M;

    F.show("happy");
    assert.equal(els.miniThumb.dataset.miniFramed, "fullbody");
    assert.equal(els.miniThumb.dataset.skin, "hana");
    assert.ok(els.miniThumb.src.includes("skins/hana/"), `unexpected miniThumb src: ${els.miniThumb.src}`);
    assert.ok(!els.miniThumb.src.includes("/heads/"), `miniThumb regressed to head crop: ${els.miniThumb.src}`);
    assert.ok(!els.miniThumb.src.endsWith("mini_static.webp"), "miniThumb regressed to mini_static.webp");

    F.setSkin("kiriko");
    assert.equal(els.miniThumb.dataset.miniFramed, "fullbody");
    assert.equal(els.miniThumb.dataset.skin, "kiriko");
    assert.ok(els.miniThumb.src.includes("skins/kiriko/"), `unexpected kiriko miniThumb src: ${els.miniThumb.src}`);
    assert.ok(!els.miniThumb.src.includes("/heads/"));
  } finally {
    env.cleanup();
  }
});
