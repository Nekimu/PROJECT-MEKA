import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INDEX_HTML_PATH = path.join(WEB_DIR, "index.html");
const toDataAttr = (p) => `data-${String(p).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  focus() { if (this._doc) this._doc.activeElement = this; }
  blur() { if (this._doc?.activeElement === this) this._doc.activeElement = null; }
  getBoundingClientRect() { return { ...this._rect }; }
  getAnimations() { return []; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  querySelectorAll(s) {
    const out = [];
    const ok = (c) => (s.startsWith(".") ? c.classList?.contains(s.slice(1)) : c.tagName === s.toUpperCase());
    const walk = (n) => { for (const c of n._ch || []) { if (ok(c)) out.push(c); walk(c); } };
    walk(this); return out;
  }
  addEventListener(t, fn) { (this._ev.get(t) || this._ev.set(t, []).get(t)).push(fn); }
  removeEventListener(t, fn) { const l = this._ev.get(t); if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
  dispatchEvent(ev) { const e = { target: this, preventDefault() {}, stopPropagation() {}, ...ev }; (this._ev.get(e.type) || []).forEach((fn) => fn(e)); return true; }
  click() { this.dispatchEvent({ type: "click" }); }
}

const collectText = (el) => [el.textContent || "", ...(el._ch || []).map(collectText)].join(" ").trim();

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
  doc.documentElement._doc = doc.body._doc = doc;
  for (const [, tag, attrStr, id] of html.matchAll(/<([a-z0-9-]+)\b([^>]*\bid=["']([^"']+)["'][^>]*)>/gi)) {
    const el = new FakeEl(tag, id, doc);
    if (/\bhidden\b/i.test(attrStr)) el.hidden = true;
    for (const am of attrStr.matchAll(/([a-z0-9-]+)=["']([^"']*)["']/gi)) if (am[1] !== "id") el.setAttribute(am[1], am[2]);
    byId.set(id, el);
  }
  const timers = new Set(), intervals = new Set(), storage = new Map(), wsInstances = [];
  let disposed = false;
  let fetchHandler = async () => ({ ok: false, status: 503, json: async () => ({}) });
  class MockWS {
    constructor(url, protocols) { this.url = url; this.protocols = protocols; this.readyState = 1; this.sent = []; wsInstances.push(this); }
    send(d) { this.sent.push(JSON.parse(d)); }
    close() { this.readyState = 3; }
  }
  const noop = () => {};
  const sandbox = {
    console: { log: noop, warn: noop, error: noop, info: noop }, document: doc, history: { replaceState: noop },
    location: { search: "", pathname: "/", hash: "", href: "http://127.0.0.1:8766/", protocol: "http:", host: "127.0.0.1:8766" },
    navigator: { language: "es-ES", userAgent: "MEKA-VM", clipboard: { writeText: async () => {} } },
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    URLSearchParams, URL: MockURL, AbortController, CSS: { supports: () => true }, WebSocket: MockWS,
    Image: class { constructor() { this.src = ""; } decode() { return Promise.resolve(); } },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} },
    fetch: (u, o) => fetchHandler(String(u), o || {}), matchMedia: () => ({ matches: false, addEventListener: noop }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }), performance: { now: () => Date.now() },
    innerWidth: 400, innerHeight: 600, addEventListener: noop, removeEventListener: noop,
    requestAnimationFrame: () => 1, cancelAnimationFrame: noop,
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
  const M = sandbox.MEKA_APP;
  M.state.core.url = "ws://127.0.0.1:8765/v1/events";
  M.state.core.token = "tok-full";
  return {
    sandbox, doc, M, wsInstances,
    setFetch(fn) { fetchHandler = fn; },
    cleanup() { disposed = true; timers.forEach((id) => globalThis.clearTimeout(id)); intervals.forEach((id) => globalThis.clearInterval(id)); timers.clear(); intervals.clear(); },
  };
}

test("T-136 p.1: all 19 Contract 1.22 emotions resolve directly without text-regex guessing", () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F } } = env;
    const expected19 = [
      "idle", "happy", "working", "thinking", "sleeping", "eating", "error", "celebrate", "sad",
      "greet", "love", "sigh", "surprise", "excited", "shy", "chill", "curious", "proud", "dance",
    ];
    for (const emo of expected19) {
      assert.equal(F.normalizeEmotion(emo), emo, `emotion ${emo} must normalize to itself`);
    }
    assert.equal(F.inferEmotionFromText("te quiero mucho, qué triste, jaja, ¡felicidades!"), null);

    F.handleEvent({ type: "message", data: { text: "Qué triste y te quiero ❤️", emotion: "greet", private: false } });
    assert.equal(S.current, "greet", "must use explicit emotion from Core, never override from text");

    F.handleEvent({ type: "message", data: { text: "Qué triste noticia", emotion: "proud", private: true } });
    assert.equal(S.current, "proud");

    F.handleEvent({ type: "message", data: { text: "Te quiero mucho ❤️", emotion: "" } });
    assert.equal(S.current, "happy", "empty emotion falls back to happy without regex guessing");
  } finally {
    env.cleanup();
  }
});

test("T-136 p.2: client.context sends strictly {mode, locked} on open, dedupes, preserves privacy, and resends on reconnect", () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F, els }, wsInstances } = env;
    env.setFetch(async () => ({ ok: true, status: 200, json: async () => ({ contract_version: "1.22", errors: {} }) }));

    F.connectCore("ws://127.0.0.1:8765/v1/events", "tok-full");
    const ws1 = wsInstances.at(-1);
    ws1.onopen();

    const ctxMsgs1 = () => ws1.sent.filter((m) => m.type === "client.context");
    assert.equal(ctxMsgs1().length, 1);
    assert.deepEqual(ctxMsgs1()[0].data, { mode: "normal", locked: false });

    // Duplicate mode does not resend
    F.emitNativeEvent({ type: "win.context", data: { mode: "normal", app: "explorer.exe", title: "Private Doc.docx" } });
    assert.equal(ctxMsgs1().length, 1);

    // Changing to coding sends ONLY {mode, locked} and never leaks app/title to WS or eventLog
    F.emitNativeEvent({ type: "win.context", data: { mode: "coding", app: "cursor.exe", title: "secret_passwords.txt" } });
    assert.equal(ctxMsgs1().length, 2);
    assert.deepEqual(Object.keys(ctxMsgs1()[1].data).sort(), ["locked", "mode"]);
    assert.deepEqual(ctxMsgs1()[1].data, { mode: "coding", locked: false });
    const logTxt = collectText(els.eventLog);
    assert.ok(!logTxt.includes("secret_passwords.txt"), "eventLog must never contain window title");
    assert.ok(!logTxt.includes("cursor.exe"), "eventLog must never contain process name");

    // media_fullscreen sends quietly and sets quietMode
    F.emitNativeEvent({ type: "win.context", data: { mode: "media_fullscreen", app: "vlc.exe", title: "Film" } });
    assert.equal(ctxMsgs1().length, 3);
    assert.deepEqual(ctxMsgs1()[2].data, { mode: "media_fullscreen", locked: false });
    assert.equal(els.stage.dataset.quietMode, "media_fullscreen");

    // Lock/unlock toggles locked boolean only
    F.emitNativeEvent({ type: "win.session", data: { state: "locked" } });
    assert.deepEqual(ctxMsgs1().at(-1).data, { mode: "media_fullscreen", locked: true });
    F.emitNativeEvent({ type: "win.session", data: { state: "unlocked" } });
    assert.deepEqual(ctxMsgs1().at(-1).data, { mode: "media_fullscreen", locked: false });

    // Disconnect + reconnect sends full state again
    ws1.onclose({ code: 1006 });
    assert.equal(S.lastSentClientContext, null);
    F.connectCore("ws://127.0.0.1:8765/v1/events", "tok-full");
    const ws2 = wsInstances.at(-1);
    ws2.onopen();
    const ctxMsgs2 = ws2.sent.filter((m) => m.type === "client.context");
    assert.equal(ctxMsgs2.length, 1);
    assert.deepEqual(ctxMsgs2[0].data, { mode: "media_fullscreen", locked: false });
  } finally {
    env.cleanup();
  }
});

test("T-136 p.3: /v1/bootstrap hydrates in 1 request, refetches ONLY failed parts, and falls back on 404", async () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F, els }, wsInstances } = env;
    const called = [];
    const fullPayload = {
      contract_version: "1.22",
      health: { version: "0.9.5", contract: "1.22", persona: "hana", brain: "gemma4", brain_status: { ready: true, local_available: true, cloud_paused: false } },
      focus: { active: false },
      system: { battery: { percent: 87, charging: true }, media: null },
      notifications: { notifications: [] },
      confirmations: { pending: [] },
      budget: { spent_usd: 0.42, limit_usd: 5.0 },
      session: { name: "ws:pet", private: true },
      tasks: { tasks: [{ id: 10, title: "Beber agua", status: "pending" }] },
      proactive: { enabled: true, at_desk: true, context_mode: "coding", locked: false },
      runs: { summary: { chat: { calls: 7 } } },
      backup: { enabled: true, local: { last_ts: Math.floor(Date.now() / 1000) - 60, count: 2, stale: false }, cloud: { configured: false, key_ready: false, available: false, count: 0, stale: false } },
      errors: {},
    };
    env.setFetch(async (url, opts) => {
      called.push({ url, auth: opts?.headers?.Authorization || "" });
      if (url.includes("/v1/bootstrap")) return { ok: true, status: 200, json: async () => fullPayload };
      return { ok: false, status: 500, json: async () => ({}) };
    });

    F.connectCore("ws://127.0.0.1:8765/v1/events", "tok-full");
    wsInstances.at(-1).onopen();
    await sleep(30);

    assert.equal(called.length, 1, `healthy bootstrap must issue only 1 HTTP request, got: ${JSON.stringify(called.map((c) => c.url))}`);
    assert.ok(called[0].url.endsWith("/v1/bootstrap?session=ws%3Apet"));
    assert.equal(called[0].auth, "Bearer tok-full");
    assert.equal(S.pet.privateMode, true);
    assert.ok(els.coreHealthInfo.textContent.includes("1.22"));
    assert.ok(els.coreRunsSummary.textContent.includes("7 llamadas"));
    assert.ok(els.coreRunsSummary.textContent.includes("(coding)"));
    assert.equal(els.coreBackupBox.hidden, false);

    // Partial failure: backup timeout + runs internal -> fetch ONLY those two routes
    called.length = 0;
    const partialPayload = { ...fullPayload, errors: { backup: "timeout", runs: "internal" } };
    delete partialPayload.backup;
    delete partialPayload.runs;
    env.setFetch(async (url) => {
      called.push(url);
      if (url.includes("/v1/bootstrap")) return { ok: true, status: 200, json: async () => partialPayload };
      if (url.includes("/v1/backup/status")) return { ok: true, status: 200, json: async () => fullPayload.backup };
      if (url.includes("/v1/runs")) return { ok: true, status: 200, json: async () => ({ summary: { chat: { calls: 11 } } }) };
      return { ok: false, status: 500, json: async () => ({}) };
    });
    await F.bootstrapCoreOnOpen("ws://127.0.0.1:8765/v1/events", "tok-full");
    await sleep(30);

    const extraPaths = called.slice(1).map((u) => new URL(u).pathname).sort();
    assert.deepEqual(extraPaths, ["/v1/backup/status", "/v1/runs"]);
    assert.ok(els.coreRunsSummary.textContent.includes("11 llamadas"), "partial runs retry updates summary");
    assert.ok(els.coreRunsSummary.textContent.includes("Mes: $0.42/$5.00"), "partial runs retry keeps budget from bootstrap");

    // 404 legacy fallback (older Core without /v1/bootstrap)
    called.length = 0;
    env.setFetch(async (url) => {
      called.push(new URL(url).pathname);
      if (url.includes("/v1/bootstrap")) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ tasks: [], pending: [], notifications: [] }) };
    });
    const res404 = await F.bootstrapCoreOnOpen("ws://127.0.0.1:8765/v1/events", "tok-full");
    await sleep(30);
    assert.equal(res404.fallback, true);
    assert.ok(called.includes("/v1/health"));
    assert.ok(called.includes("/v1/system"));
    assert.ok(called.includes("/v1/focus"));
  } finally {
    env.cleanup();
  }
});

test("T-134: backup.status WS alerts visibly without polling; Settings shows backup, brain_status (writable chat), clients & hides on 404", async () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F, els } } = env;
    S.core.connected = true;
    const fetched = [];
    env.setFetch(async (url) => {
      fetched.push(new URL(url).pathname);
      if (url.includes("/v1/backup/status")) {
        return {
          ok: true, status: 200,
          json: async () => ({
            enabled: true,
            local: { last_ts: Math.floor(Date.now() / 1000) - 3600, count: 3, stale: false },
            cloud: { configured: true, key_ready: false, available: true, count: 0, stale: true },
          }),
        };
      }
      if (url.includes("/v1/clients")) {
        return {
          ok: true, status: 200,
          json: async () => ({
            clients: [
              { name: "claude", active: true, scopes: ["chat", "tasks"], cloud_cap_usd: null, spent_usd: 0.15 },
              { name: "<img src=x onerror=alert(1)>", active: false, scopes: [], cloud_cap_usd: 2.5, spent_usd: 0 },
            ],
          }),
        };
      }
      if (url.includes("/v1/health")) {
        return {
          ok: true, status: 200,
          json: async () => ({
            version: "0.9.5", contract: "1.22", persona: "hana", brain: "ollama",
            brain_status: { ready: false, local_available: false, cloud_paused: false, problem: "arrancando", detail: "Ollama está arrancando" },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ version: "1.22", summary: {} }) };
    });

    // 1) WS backup.status -> visible notice without polling /v1/backup/status
    F.handleEvent({
      type: "backup.status",
      data: { state: "key_missing", target: "cloud", days_since: 4, message: "Falta la clave de cifrado para copiar en Drive." },
    });
    assert.equal(fetched.length, 0, "backup.status event must never trigger HTTP polling");
    assert.equal(els.proactiveBanner.hidden, false);
    assert.ok(els.proactiveBannerTitle.textContent.includes("Falta la clave de cifrado"));
    assert.ok(els.agentDockText.textContent.includes("Falta la clave de cifrado"));

    // 2) Opening Settings fetches health (brain_status), backup/status & clients
    F.setStageView("settings");
    await sleep(40);
    assert.ok(fetched.includes("/v1/backup/status"));
    assert.ok(fetched.includes("/v1/clients"));

    // Brain status shows detail and NEVER disables chat input
    assert.equal(els.coreBrainStatus.hidden, false);
    assert.equal(els.coreBrainStatus.dataset.tone, "warn");
    assert.ok(els.coreBrainStatus.textContent.includes("Ollama está arrancando"));
    assert.equal(els.chatInput.disabled, false, "ready:false must never prevent writing in chatInput");

    // Backup status shows local + cloud key_missing hint without passphrase input
    assert.equal(els.coreBackupBox.hidden, false);
    assert.ok(els.coreBackupLocal.textContent.includes("3 copias"));
    assert.ok(els.coreBackupCloud.textContent.includes("scripts/copia.py clave"));
    assert.equal(els.coreBackupBox.querySelectorAll("input").length, 0, "never prompt for passphrase in island");

    // Clients list formats null cap as 'sin tope' and uses textContent (no injected <img>)
    assert.equal(els.coreClientsBox.hidden, false);
    const cliText = collectText(els.coreClientsList);
    assert.ok(cliText.includes("claude") && cliText.includes("sin tope") && cliText.includes("$0.15"));
    assert.ok(cliText.includes("<img src=x onerror=alert(1)>") && cliText.includes("Revocado"));
    assert.equal(els.coreClientsList.querySelectorAll("img").length, 0, "XSS payload must stay plain text");

    // 3) 404 hides backup and clients sections cleanly
    env.setFetch(async () => ({ ok: false, status: 404, json: async () => ({}) }));
    await Promise.all([F.fetchBackupStatus(), F.fetchCoreClients()]);
    assert.equal(els.coreBackupBox.hidden, true);
    assert.equal(els.coreClientsBox.hidden, true);
  } finally {
    env.cleanup();
  }
});

test("T-137: reconnect bootstrap with offline done/delete/create syncs first and keeps S.pendingTasks & local store aligned with Core", async () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F } } = env;
    const serverTasks = new Map([
      [42, { id: 42, title: "Hecha offline", status: "pending" }],
      [43, { id: 43, title: "Borrada offline", status: "pending" }],
      [99, { id: 99, title: "Sigue pendiente", status: "pending" }],
    ]);
    for (const t of serverTasks.values()) await F.saveTaskToLocalStore({ ...t, core_id: t.id, synced_core: true });
    S.pendingTasks = [...serverTasks.values()];

    // Offline mutations: done 42, delete 43, create offline task
    S.core.connected = false;
    env.setFetch(async () => { throw new Error("offline"); });
    await F.sendTaskAction(42, "done");
    await F.sendTaskAction(43, "delete");
    await F.createQuickTask("Creada sin conexión");
    assert.equal(F.loadTaskTombstones()["42"]?.action, "done");
    assert.equal(F.loadTaskTombstones()["43"]?.action, "delete");

    // Reconnect: /v1/bootstrap returns the STALE list [42, 43, 99] read BEFORE offline sync
    const ops = [];
    let nextId = 100;
    const staleBootstrapTasks = [...serverTasks.values()];
    env.setFetch(async (url, opts) => {
      const p = new URL(url).pathname;
      const m = opts?.method || "GET";
      ops.push(`${m} ${p}`);
      if (p === "/v1/bootstrap") {
        return { ok: true, status: 200, json: async () => ({ contract_version: "1.22", tasks: { tasks: staleBootstrapTasks }, errors: {} }) };
      }
      if (m === "POST" && p === "/v1/users/me/tasks/42") {
        serverTasks.delete(42);
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (m === "POST" && p === "/v1/users/me/tasks/43") {
        serverTasks.delete(43);
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (m === "POST" && p === "/v1/users/me/tasks") {
        const body = JSON.parse(opts.body);
        const created = { id: nextId++, title: body.title, status: "pending" };
        serverTasks.set(created.id, created);
        return { ok: true, status: 200, json: async () => created };
      }
      if (m === "GET" && p === "/v1/users/me/tasks") {
        return { ok: true, status: 200, json: async () => ({ tasks: [...serverTasks.values()] }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    await F.bootstrapCoreOnOpen("ws://127.0.0.1:8765/v1/events", "tok-full");
    await sleep(30);

    const getTasksIdx = ops.indexOf("GET /v1/users/me/tasks");
    assert.ok(getTasksIdx > ops.indexOf("POST /v1/users/me/tasks/42"));
    assert.ok(getTasksIdx > ops.indexOf("POST /v1/users/me/tasks/43"));
    assert.ok(getTasksIdx > ops.indexOf("POST /v1/users/me/tasks"));
    assert.equal(Object.keys(F.loadTaskTombstones()).length, 0);

    const memIds = Array.from(S.pendingTasks, (t) => Number(t.id)).sort((a, b) => a - b);
    const localIds = Array.from(await F.loadPendingTasksFromLocalStore(), (t) => Number(t.id)).sort((a, b) => a - b);
    assert.deepEqual(memIds, [99, 100], "S.pendingTasks must match post-sync Core state");
    assert.deepEqual(localIds, [99, 100], "local store must not retain done/deleted tasks 42 or 43");

    // Clean reconnect (even with a 422 syncRejected local task) keeps single-shot bootstrap
    await F.saveTaskToLocalStore({ id: -77, title: "Rechazada 422", synced_core: false, syncRejected: true, status: "pending" });
    ops.length = 0;
    env.setFetch(async (url, opts) => {
      ops.push(`${opts?.method || "GET"} ${new URL(url).pathname}`);
      if (url.includes("/v1/bootstrap")) {
        return {
          ok: true, status: 200,
          json: async () => ({
            contract_version: "1.22", health: { version: "1", contract: "1.22" }, focus: { active: false },
            system: {}, notifications: { notifications: [] }, confirmations: { pending: [] },
            budget: {}, session: { name: "ws:pet", private: false }, tasks: { tasks: [...serverTasks.values()] },
            proactive: { enabled: true }, runs: { summary: {} }, backup: { enabled: false }, errors: {},
          }),
        };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });
    await F.bootstrapCoreOnOpen("ws://127.0.0.1:8765/v1/events", "tok-full");
    await sleep(20);
    assert.deepEqual(ops, ["GET /v1/bootstrap"], "clean reconnect must preserve single-request bootstrap");
  } finally {
    env.cleanup();
  }
});
