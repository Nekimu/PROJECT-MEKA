#!/usr/bin/env node
/**
 * MEKA · Suite Visual Headless E2E (Oleada 4)
 * Ejecuta Chrome/Edge headless vía CDP nativo (0 dependencias npm) sobre pet/web/
 * verificando las 6 vistas x temas, las 5 escenas Paper-Doll, modo colapsado #miniThumb
 * y escalado DPI 100% / 125% / 150% con motor de layout Blink real.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WEB_DIR = path.join(ROOT, "pet", "web");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowserBin() {
  const candidates = [
    process.env.MEKA_CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const abs = path.resolve(WEB_DIR, rel);
      if (!abs.startsWith(WEB_DIR) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
      fs.createReadStream(abs).pipe(res);
    });
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      resolve({ server: srv, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function cleanupProfileDir(proc, userDataDir) {
  if (proc && proc.exitCode === null && !proc.killed) {
    await new Promise((resolve) => {
      const done = () => resolve();
      proc.once("exit", done);
      try { proc.kill("SIGKILL"); } catch (_) { resolve(); return; }
      setTimeout(done, 2000).unref?.();
    });
  }
  if (userDataDir) {
    try {
      await fs.promises.rm(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 });
    } catch (_) {}
  }
}

function launchHeadlessBrowser(binPath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "meka-vqa-"));
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--mute-audio",
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ];
  const proc = spawn(binPath, args, { stdio: ["ignore", "ignore", "pipe"] });
  return new Promise((resolve, reject) => {
    let stderrBuf = "";
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupProfileDir(proc, userDataDir).finally(() => reject(err));
    };
    const timer = setTimeout(() => fail(new Error(`Timeout esperando DevTools: ${stderrBuf}`)), 15000);
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/i);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        const wsUrl = m[1];
        const port = new URL(wsUrl).port;
        resolve({
          proc,
          port,
          userDataDir,
          cleanup: () => cleanupProfileDir(proc, userDataDir),
        });
      }
    });
    proc.on("exit", (code) => {
      fail(new Error(`Navegador salió anticipadamente (code=${code}): ${stderrBuf}`));
    });
  });
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result || {});
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJson(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`JS exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }
  async screenshot(outFile) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(outFile, Buffer.from(data, "base64"));
  }
  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

async function openPageCdp(port) {
  const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await listRes.json();
  const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!pageTarget) throw new Error("No se encontró target page en DevTools");
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return new CdpClient(ws);
}

const PRELOAD_MOCK_HOST = `
  window.__VQA_ERRORS__ = [];
  window.addEventListener("error", (e) => window.__VQA_ERRORS__.push("error: " + (e.message || e.type)));
  window.addEventListener("unhandledrejection", (e) => window.__VQA_ERRORS__.push("rejection: " + (e.reason?.message || String(e.reason))));
  window.mekaSetInteractiveOverlay = () => {};
  window.mekaIslandRect = () => {};
  window.mekaSetNotchExpanded = () => {};
  window.mekaWantsKeyboard = () => {};
  window.mekaNotifyReady = () => {};
  window.mekaStartDrag = () => {};
  window.mekaGetAutoStart = async () => false;
  window.mekaListLocalTasks = async () => [];
  window.mekaGetRadarRecent = async () => [];
`;

async function runSuite() {
  const outIdx = process.argv.indexOf("--out-dir");
  const outDir = outIdx >= 0 ? process.argv[outIdx + 1] : null;
  if (outDir) fs.mkdirSync(outDir, { recursive: true });

  const binPath = findBrowserBin();
  if (!binPath) {
    console.log("VISUAL_QA_SKIP: no Chromium/Edge binary found");
    return 0;
  }

  const { server, baseUrl } = await startStaticServer();
  const browser = await launchHeadlessBrowser(binPath);
  const failures = [];
  const summary = { browser: path.basename(binPath), checks: 0, screenshots: [], failures };

  try {
    const cdp = await openPageCdp(browser.port);
    try {
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 15, g: 20, b: 36, a: 1 } });
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: PRELOAD_MOCK_HOST });
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 400, height: 600, deviceScaleFactor: 1, mobile: false });
      await cdp.send("Page.navigate", { url: `${baseUrl}/index.html?desktop=1&core=ws://127.0.0.1:1/v1/events` });
      await sleep(900);

      // Seed representative UI data so Media, Notifs, Tasks, Settings & Hanna dock render rich real layouts
      await cdp.evalJson(`(() => {
        const M = window.MEKA_APP;
        const F = M.fn, S = M.state;
        S.core.ws?.close?.();
        clearTimeout(S.core.timer);
        F.updateBattery({ percent: 84, charging: true });
        F.updateMedia({ playing: true, title: "Starboy (Remastered)", artist: "The Weeknd", app: "Spotify", position: 72, duration: 230 });
        F.updateAgentDock("¡Todo verificado en Chromium Headless! El Contrato 1.22 y Paper-Doll v2.3 están activos.", { tone: "reply", badge: "✨ Hana" });
        const now = Math.floor(Date.now() / 1000);
        S.notificationInbox.push(
          F.ensureNotifTimestamps({ id: 101, app: "WhatsApp", title: "Equipo MEKA", body: "Prueba visual headless lista", time: now - 40 }),
          F.ensureNotifTimestamps({ id: 102, app: "Telegram", title: "Core 1.22", body: "Copia local al día", time: now - 90000 })
        );
        F.renderNotifInbox();
        S.pendingTasks = [{ id: 1, title: "Revisar despliegue Oleada 4", status: "pending", due_at: now + 1800, remind_at: now + 1800 }];
        F.renderPendingTasks();
        F.renderBrainStatus?.({ ready: true, local_available: true, cloud_paused: false });
        F.renderBackupStatus?.({ enabled: true, local: { last_ts: now - 1200, count: 4, stale: false }, cloud: { configured: false, key_ready: false, available: false, count: 0, stale: false } });
        F.renderCoreClients?.({ clients: [{ name: "claude", active: true, scopes: ["chat", "tasks"], cloud_cap_usd: null, spent_usd: 0.12 }] });
        return true;
      })()`);

      // 1. Collapsed #miniThumb across 100%, 125%, 150% DPR
      for (const dpr of [1, 1.25, 1.5]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 400, height: 600, deviceScaleFactor: dpr, mobile: false });
        await cdp.evalJson(`window.MEKA_APP.fn.setNotchExpanded(false)`);
        await sleep(160);
        const res = await cdp.evalJson(`(() => {
          const st = document.getElementById("stage");
          const thumb = document.getElementById("miniThumb");
          const sr = st.getBoundingClientRect();
          const tr = thumb.getBoundingClientRect();
          const cs = getComputedStyle(thumb);
          return {
            stageW: Math.round(sr.width), stageRight: Math.round(sr.right),
            overflowX: st.scrollWidth - st.clientWidth,
            thumbVisible: cs.display !== "none" && cs.visibility !== "hidden" && tr.width >= 18 && tr.height >= 18,
            thumbSize: [Math.round(tr.width), Math.round(tr.height)],
            dpr: window.devicePixelRatio,
          };
        })()`);
        summary.checks++;
        if (!res.thumbVisible || res.overflowX > 2 || res.stageRight > 402) {
          failures.push(`collapsed@${dpr * 100}%: ${JSON.stringify(res)}`);
        }
        if (outDir && dpr === 1) {
          const fp = path.join(outDir, "vqa_collapsed_100.png");
          await cdp.screenshot(fp);
          summary.screenshots.push(fp);
        }
      }

      // 2. All 6 expanded views x 4 theme/glass combos at 100% DPR
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 400, height: 600, deviceScaleFactor: 1, mobile: false });
      const views = ["hero", "media", "notifs", "skins", "focus", "settings"];
      const themes = [
        { theme: "dark", glass: "liquid", tag: "dark_liquid" },
        { theme: "light", glass: "liquid", tag: "light_liquid" },
        { theme: "dark", glass: "normal", tag: "dark_normal" },
        { theme: "dark", glass: "lite", tag: "dark_lite" },
      ];
      for (const th of themes) {
        await cdp.evalJson(`(() => {
          const F = window.MEKA_APP.fn;
          F.applyTheme(${JSON.stringify(th.theme)}, { persist: false });
          F.setGlassMode(${JSON.stringify(th.glass)}, { persist: false });
          F.setNotchExpanded(true, { view: "hero", silent: true });
          return true;
        })()`);
        await sleep(450);
        for (const view of views) {
          await cdp.evalJson(`window.MEKA_APP.fn.setStageView(${JSON.stringify(view)})`);
          await sleep(420);
          const check = await cdp.evalJson(`(() => {
            const st = document.getElementById("stage");
            const ids = { hero: "stageHero", media: "mediaWidget", notifs: "stageNotifCard", skins: "stageSkinsCard", focus: "stageFocusCard", settings: "stageSettingsCard" };
            const visibleViews = Object.entries(ids).filter(([, id]) => {
              const el = document.getElementById(id);
              return el && !el.hidden && getComputedStyle(el).display !== "none";
            }).map(([k]) => k);
            const activeEl = document.getElementById(ids[${JSON.stringify(view)}]);
            const ar = activeEl.getBoundingClientRect();
            const sr = st.getBoundingClientRect();
            return {
              visibleViews,
              overflowX: st.scrollWidth - st.clientWidth,
              stageRight: Math.round(sr.right),
              activeSize: [Math.round(ar.width), Math.round(ar.height)],
            };
          })()`);
          summary.checks++;
          if (
            check.visibleViews.length !== 1 ||
            check.visibleViews[0] !== view ||
            check.overflowX > 2 ||
            check.stageRight > 402 ||
            check.activeSize[0] < 200 ||
            check.activeSize[1] < 60
          ) {
            failures.push(`${th.tag}/${view}: ${JSON.stringify(check)}`);
          }
          if (outDir && (th.tag === "dark_liquid" || (th.tag === "light_liquid" && (view === "hero" || view === "notifs" || view === "settings")))) {
            const fp = path.join(outDir, `vqa_${th.tag}_${view}.png`);
            await cdp.screenshot(fp);
            summary.screenshots.push(fp);
          }
        }
      }

      // 3. All 5 Paper-Doll scenes rendered live in Blink (no missing images, head inside body)
      await cdp.evalJson(`(() => {
        const F = window.MEKA_APP.fn, S = window.MEKA_APP.state;
        F.applyTheme("dark", { persist: false });
        F.setGlassMode("liquid", { persist: false });
        F.setStageView("hero");
        S.activeMedia = null;
        S.activeWindowsContext = "normal";
        return true;
      })()`);
      await sleep(420);
      const sceneCases = [
        { mood: "working", want: "desk_pc", skin: "hana" },
        { mood: "gaming", want: "sofa_gaming", skin: "kiriko" },
        { mood: "dance", want: "music_lounge", skin: "2b" },
        { mood: "chill", want: "cafe_break", skin: "marin" },
        { mood: "sleeping", want: "bed_sleep", skin: "yotsuba" },
      ];
      for (const sc of sceneCases) {
        await cdp.evalJson(`(() => {
          const F = window.MEKA_APP.fn, S = window.MEKA_APP.state;
          F.setSkin(${JSON.stringify(sc.skin)});
          S.manualSceneOverride = null;
          S.current = ${JSON.stringify(sc.mood)};
          F.syncAvatarScene();
          return true;
        })()`);
        await sleep(220);
        const sCheck = await cdp.evalJson(`(() => {
          const S = window.MEKA_APP.state;
          const body = document.getElementById("petBody");
          const head = document.getElementById("petHead");
          const bg = document.getElementById("petSceneBg");
          const fg = document.getElementById("petSceneFg");
          const br = body.getBoundingClientRect();
          const hr = head.getBoundingClientRect();
          return {
            sceneId: S.activeSceneId,
            isDoll: body.classList.contains("is-paperdoll"),
            headOk: !head.hidden && head.naturalWidth > 0 && hr.width > 40,
            bgOk: !bg.hidden && bg.naturalWidth > 0,
            fgOk: !fg.hidden && fg.naturalWidth > 0,
            headInsideBody: hr.left >= br.left - 8 && hr.right <= br.right + 8 && hr.top >= br.top - 8 && hr.bottom <= br.bottom + 8,
          };
        })()`);
        summary.checks++;
        if (sCheck.sceneId !== sc.want || !sCheck.isDoll || !sCheck.headOk || !sCheck.bgOk || !sCheck.fgOk || !sCheck.headInsideBody) {
          failures.push(`scene/${sc.want}(${sc.skin}): ${JSON.stringify(sCheck)}`);
        }
        if (outDir) {
          const fp = path.join(outDir, `vqa_scene_${sc.want}_${sc.skin}.png`);
          await cdp.screenshot(fp);
          summary.screenshots.push(fp);
        }
      }

      // 4. Context menu popover clamping at 150% DPR
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 400, height: 600, deviceScaleFactor: 1.5, mobile: false });
      await cdp.evalJson(`window.MEKA_APP.fn.openMenu(390, 580)`);
      await sleep(120);
      const menuCheck = await cdp.evalJson(`(() => {
        const m = document.getElementById("menu");
        const sr = document.getElementById("stage").getBoundingClientRect();
        const mr = m.getBoundingClientRect();
        return { visible: !m.hidden && mr.width > 60, left: Math.round(mr.left), right: Math.round(mr.right), stageRight: Math.round(sr.right), bottom: Math.round(mr.bottom) };
      })()`);
      summary.checks++;
      if (!menuCheck.visible || menuCheck.right > 402 || menuCheck.bottom > 602) {
        failures.push(`menu@150%: ${JSON.stringify(menuCheck)}`);
      }

      // 5. Runtime error check
      const pageErrors = await cdp.evalJson(`window.__VQA_ERRORS__`);
      summary.checks++;
      if (Array.isArray(pageErrors) && pageErrors.length > 0) {
        failures.push(`runtime errors: ${JSON.stringify(pageErrors)}`);
      }
    } finally {
      cdp.close();
    }
  } finally {
    await browser.cleanup();
    await new Promise((r) => server.close(() => r()));
  }

  console.log("VISUAL_QA_SUMMARY", JSON.stringify({ browser: summary.browser, checks: summary.checks, screenshots: summary.screenshots.length, failures: summary.failures.length }));
  if (failures.length > 0) {
    console.error("VISUAL_QA_FAILURES:\n - " + failures.join("\n - "));
    return 1;
  }
  return 0;
}

runSuite().then((code) => process.exit(code)).catch((err) => {
  console.error("VISUAL_QA_ERROR:", err);
  process.exit(1);
});
