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
      innerHTML: "", title: "", type: "", offsetWidth: 184, offsetHeight: 220, scrollHeight: 120,
      clientHeight: 120, scrollTop: 0, inert: false, _rect: { left: 24, top: 8, right: 376, bottom: 448, width: 352, height: 440 },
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
  let fetchHandler = async () => ({ ok: false, status: 503, json: async () => ({}) });
  class MockWS {
    constructor(url, protocols) { this.url = url; this.protocols = protocols; this.readyState = 0; this.sent = []; wsInstances.push(this); }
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
    setTimeout(fn, ms) { const id = globalThis.setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; },
    clearTimeout(id) { timers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms) { const id = globalThis.setInterval(fn, ms); intervals.add(id); return id; },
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
  M.state.core.token = "tok-ok";
  return {
    sandbox, doc, M, wsInstances,
    setFetch(fn) { fetchHandler = fn; },
    cleanup() { timers.forEach((id) => globalThis.clearTimeout(id)); intervals.forEach((id) => globalThis.clearInterval(id)); timers.clear(); intervals.clear(); },
  };
}

test("T-121 p.3: 350ms guard blocks accidental click on the FIRST confirmation dialog", async () => {
  const env = bootEnv();
  try {
    const { sandbox, M: { state: S, els } } = env;
    const sent = [];
    S.core.connected = true;
    S.core.ws = { readyState: 1, send: (raw) => sent.push(JSON.parse(raw)) };
    sandbox.MEKA.emit({ type: "agent.confirm", data: { id: "first-1", action: "borrar temporal.txt", timeout: 30 } });
    assert.equal(S.pendingConfirmId, "first-1");
    assert.equal(els.confirmApprove.disabled, true);
    assert.equal(els.confirmReject.disabled, true);
    els.confirmApprove.click();
    assert.equal(sent.length, 0, "immediate click on first dialog must be ignored");
    assert.equal(S.pendingConfirmId, "first-1");
    await sleep(390);
    assert.equal(els.confirmApprove.disabled, false);
    els.confirmApprove.click();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], { type: "user.confirm", data: { id: "first-1", approved: true } });
    assert.equal(S.pendingConfirmId, null);
  } finally { env.cleanup(); }
});

test("T-118: offline chat preserves input, offline confirm keeps queue, HTTP 401 & WS 1008/4401 set authError", async () => {
  const env = bootEnv();
  try {
    const { sandbox, doc, M: { state: S, fn: F, els }, wsInstances } = env;
    S.core.connected = false; S.core.ws = null;
    els.chatInput.value = "revisar informe pendiente";
    els.chatForm.dispatchEvent({ type: "submit" });
    assert.equal(els.chatInput.value, "revisar informe pendiente");
    assert.match(els.agentDockText.textContent, /Sin conexión/i);

    sandbox.MEKA.emit({ type: "agent.confirm", data: { id: "off-1", action: "enviar correo", timeout: 30 } });
    await sleep(390);
    assert.equal(F.resolveConfirmation(true, "off-1"), false);
    assert.equal(S.confirmQueue.length, 1);
    assert.equal(S.pendingConfirmId, "off-1");
    assert.equal(els.confirmBar.hidden, false);
    assert.ok(!/Autorizado/i.test(els.agentDockText.textContent));

    env.setFetch(async () => ({ ok: false, status: 401, json: async () => ({ detail: "unauthorized" }) }));
    await F.fetchPendingTasks("ws://127.0.0.1:8765/v1/events", "bad-tok");
    assert.equal(S.core.authError, true);
    assert.equal(doc.getElementById("coreStatus").textContent, "Token inválido (401)");
    assert.equal(els.hudCoreText.textContent, "Token inválido (401)");

    for (const code of [1008, 4401]) {
      S.core.authError = false;
      F.connectCore("ws://127.0.0.1:8765/v1/events", "bad-tok");
      wsInstances.at(-1).onclose({ code });
      assert.equal(S.core.authError, true, `WS close ${code} must set authError`);
      assert.equal(S.core.timer, null, `WS close ${code} must not schedule reconnect`);
      assert.equal(doc.getElementById("coreStatus").textContent, "Token inválido (401)");
    }
  } finally { env.cleanup(); }
});

test("T-119: concurrent fetchPendingTasks, offline tombstones replay before GET, 422 no-loop, runs+budget summary", async () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F, els } } = env;
    let getCount = 0, releaseGet;
    env.setFetch(async (url) => {
      if (url.includes("/tasks?status=pending")) {
        getCount += 1;
        await new Promise((r) => { releaseGet = r; });
        return { ok: true, status: 200, json: async () => ({ tasks: [{ id: 10, title: "Única", status: "pending" }] }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });
    const p1 = F.fetchPendingTasks("ws://127.0.0.1:8765/v1/events", "tok");
    const p2 = F.fetchPendingTasks("ws://127.0.0.1:8765/v1/events", "tok");
    await sleep(10); releaseGet();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(getCount, 1); assert.equal(r1.length, 1); assert.equal(r2.length, 1); assert.equal(S.pendingTasks.length, 1);

    S.core.connected = false;
    S.pendingTasks = [{ id: 42, title: "Hecha offline", status: "pending" }, { id: 43, title: "Borrada offline", status: "pending" }];
    env.setFetch(async () => { throw new Error("network down"); });
    await F.sendTaskAction(42, "done"); await F.sendTaskAction(43, "delete");
    assert.equal(F.loadTaskTombstones()["42"]?.action, "done");
    assert.equal(F.loadTaskTombstones()["43"]?.action, "delete");

    const order = [];
    env.setFetch(async (url, opts) => {
      order.push(`${opts.method || "GET"} ${new URL(url).pathname}`);
      return { ok: true, status: 200, json: async () => (opts.method === "POST" ? { ok: true } : { tasks: [] }) };
    });
    await F.fetchPendingTasks("ws://127.0.0.1:8765/v1/events", "tok");
    const getIdx = order.indexOf("GET /v1/users/me/tasks");
    assert.ok(order.indexOf("POST /v1/users/me/tasks/42") > -1 && order.indexOf("POST /v1/users/me/tasks/42") < getIdx);
    assert.ok(order.indexOf("POST /v1/users/me/tasks/43") > -1 && order.indexOf("POST /v1/users/me/tasks/43") < getIdx);
    assert.equal(Object.keys(F.loadTaskTombstones()).length, 0);

    await F.saveTaskToLocalStore({ id: -77, title: "Inválida", synced_core: false, status: "pending" });
    let post422Calls = 0;
    env.setFetch(async (url, opts) => {
      if (opts.method === "POST" && url.endsWith("/tasks")) { post422Calls += 1; return { ok: false, status: 422, json: async () => ({ detail: "repeat malformado" }) }; }
      return { ok: true, status: 200, json: async () => ({ tasks: [] }) };
    });
    await F.fetchPendingTasks("ws://127.0.0.1:8765/v1/events", "tok");
    await F.fetchPendingTasks("ws://127.0.0.1:8765/v1/events", "tok");
    assert.equal(post422Calls, 1, "422 rejected local task must not loop");
    assert.equal((await F.loadPendingTasksFromLocalStore()).find((t) => t.id === -77)?.syncRejected, true);

    env.setFetch(async (url) => {
      if (url.includes("/v1/runs")) return { ok: true, status: 200, json: async () => ({ summary: { gemini: { calls: 7 }, openai: { calls: 5 } } }) };
      if (url.includes("/v1/budget")) return { ok: true, status: 200, json: async () => ({ spent_usd: 1.25, limit_usd: 10 }) };
      if (url.includes("/v1/proactive")) return { ok: true, status: 200, json: async () => ({ enabled: true, at_desk: true }) };
      return { ok: false, status: 404, json: async () => ({}) };
    });
    await F.fetchCoreDiagnosticsSummary("ws://127.0.0.1:8765/v1/events", "tok");
    assert.equal(els.coreRunsSummary.hidden, false);
    assert.match(els.coreRunsSummary.textContent, /12 llamadas/);
    assert.match(els.coreRunsSummary.textContent, /Mes: \$1\.25\/\$10\.00/);
  } finally { env.cleanup(); }
});

test("T-123: recurring task creation (strict repeat keys, no due/remind), task.changed done+pending, Terminar serie", async () => {
  const env = bootEnv();
  try {
    const { sandbox, M: { state: S, fn: F, els } } = env;
    const postedBodies = [];
    let nextId = 100;
    env.setFetch(async (url, opts) => {
      if (opts.method === "POST" && url.endsWith("/tasks")) {
        const body = JSON.parse(opts.body);
        postedBodies.push(body);
        return { ok: true, status: 200, json: async () => ({ id: ++nextId, status: "pending", due_at: 1700000000, ...body }) };
      }
      return { ok: true, status: 200, json: async () => ({ tasks: [] }) };
    });
    await F.createQuickTask("Standup", { explicitTime: "09:30", repeat: { freq: "weekly", weekdays: [0, 2, 4], day: 15, extra: "x" } });
    await F.createQuickTask("Alquiler", { explicitTime: "10:00", repeat: { freq: "monthly", day: 5, weekdays: [1], bogus: 1 } });

    assert.equal(postedBodies.length, 2);
    assert.equal("due_at" in postedBodies[0], false); assert.equal("remind_at" in postedBodies[0], false);
    assert.deepEqual(Object.keys(postedBodies[0].repeat).sort(), ["freq", "time", "weekdays"]);
    assert.deepEqual(postedBodies[0].repeat, { freq: "weekly", time: "09:30", weekdays: [0, 2, 4] });
    assert.equal("due_at" in postedBodies[1], false); assert.equal("remind_at" in postedBodies[1], false);
    assert.deepEqual(Object.keys(postedBodies[1].repeat).sort(), ["day", "freq", "time"]);
    assert.deepEqual(postedBodies[1].repeat, { freq: "monthly", time: "10:00", day: 5 });

    const recurTask = { id: 201, title: "Vitaminas", status: "pending", due_at: 1700000000, repeat: { freq: "daily", time: "08:00" } };
    S.pendingTasks = [recurTask];
    F.showProactiveAlert({ kind: "reminder", title: "Vitaminas", taskId: 201, showTaskActions: true });
    assert.equal(els.proactiveBanner.hidden, false);

    env.setFetch(async () => ({ ok: true, status: 200, json: async () => ({ tasks: [{ ...recurTask, due_at: 1700086400 }] }) }));
    sandbox.MEKA.emit({ type: "task.changed", data: { id: 201, action: "done", status: "pending", due_at: 1700086400, repeat: recurTask.repeat } });
    assert.equal(els.proactiveBanner.hidden, true);
    const kept = S.pendingTasks.find((t) => Number(t.id) === 201);
    assert.ok(kept && kept.due_at === 1700086400);

    F.renderPendingTasks();
    const endBtn = els.stageTaskList.querySelector('[data-task-action="delete"]');
    assert.ok(endBtn);
    assert.equal(endBtn.textContent, "Terminar serie");
    assert.equal(endBtn.title, "Terminar serie recurrente");
  } finally { env.cleanup(); }
});

test("T-144: offline snooze updates remind_at & alarm immediately, resists stale snapshots, and replays on reconnect", async () => {
  const env = bootEnv();
  try {
    const { M: { state: S, fn: F } } = env;
    const oldDue = Math.floor(Date.now() / 1000) + 120;
    const task5 = { id: 5, core_id: 5, title: "Tomar agua", status: "pending", due_at: oldDue, remind_at: oldDue, reminded_at: oldDue - 10, synced_core: true };
    S.core.connected = false;
    S.pendingTasks = [task5];
    await F.saveTaskToLocalStore(task5);
    env.setFetch(async () => { throw new Error("offline"); });

    const beforeSec = Date.now() / 1000;
    await F.sendTaskAction(5, "snooze", 60);

    // 1) In-memory task updated immediately + reminded_at cleared + absolute tombstone stored
    assert.equal(task5.reminded_at, null, "offline snooze must clear reminded_at");
    assert.ok(task5.remind_at >= beforeSec + 3590 && task5.remind_at <= beforeSec + 3620, `remind_at expected ~+60m, got ${task5.remind_at - beforeSec}s`);
    assert.ok(S.taskAlarmTimer, "local alarm must be rescheduled for new snoozed remind_at");

    const tombs = F.loadTaskTombstones();
    assert.equal(tombs["5"]?.action, "snooze");
    assert.ok(Math.abs(tombs["5"].remind_at - task5.remind_at) < 2, "tombstone must store absolute remind_at");
    assert.equal(await F.hasPendingLocalTaskChanges(), true, "bootstrap must detect pending offline snooze");

    // 2) Stale snapshot arriving while snooze is still pending must NOT overwrite remind_at
    await F.applyTasksSnapshotData({ tasks: [{ id: 5, title: "Tomar agua", status: "pending", due_at: oldDue, remind_at: oldDue, reminded_at: oldDue - 10 }] });
    const afterStale = S.pendingTasks.find((t) => Number(t.id) === 5);
    assert.ok(afterStale, "snoozed task must remain visible in snapshot");
    assert.ok(Math.abs(afterStale.remind_at - tombs["5"].remind_at) < 1, "stale snapshot must not clobber pending snooze remind_at");
    assert.equal(afterStale.reminded_at, null);

    // 3) On reconnect, snooze replays BEFORE fetching fresh server list and clears tombstone
    const calls = [];
    env.setFetch(async (url, opts) => {
      const m = opts.method || "GET";
      const body = opts.body ? JSON.parse(opts.body) : null;
      calls.push({ m, url, body });
      if (m === "POST" && url.endsWith("/tasks/5")) {
        return { ok: true, status: 200, json: async () => ({ done: true, task: { id: 5, title: "Tomar agua", status: "pending", remind_at: tombs["5"].remind_at } }) };
      }
      return { ok: true, status: 200, json: async () => ({ tasks: [{ id: 5, title: "Tomar agua", status: "pending", remind_at: tombs["5"].remind_at }] }) };
    });

    await F.fetchPendingTasks("ws://127.0.0.1:8765/v1/events", "tok");
    const postIdx = calls.findIndex((c) => c.m === "POST" && c.url.endsWith("/tasks/5"));
    const getIdx = calls.findIndex((c) => c.m === "GET" && c.url.includes("/tasks?status=pending"));
    assert.ok(postIdx !== -1 && getIdx !== -1 && postIdx < getIdx, "snooze POST must replay before GET /tasks");
    assert.equal(calls[postIdx].body?.action, "snooze");
    assert.ok(calls[postIdx].body?.minutes >= 59 && calls[postIdx].body?.minutes <= 61, `expected ~60 min, got ${calls[postIdx].body?.minutes}`);
    assert.equal(Object.keys(F.loadTaskTombstones()).length, 0, "snooze tombstone cleared after replay");
  } finally { env.cleanup(); }
});
