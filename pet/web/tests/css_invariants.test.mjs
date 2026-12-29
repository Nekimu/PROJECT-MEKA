import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(TESTS_DIR, "..");
const INDEX_HTML_PATH = path.join(WEB_DIR, "index.html");

// Ratchets (solo pueden bajar, nunca subir — ver auditoria #281 / #285)
const MAX_ID_SELECTORS = 317;
const MAX_IMPORTANT_DECLS = 154;

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function getOrderedStylesheets() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const hrefs = [];
  for (const m of html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi)) {
    hrefs.push(m[1]);
  }
  return hrefs;
}

function checkBalancedBraces(css) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let inComment = false;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i++;
      }
      continue;
    }
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && (inSingle || inDouble)) {
      escaped = true;
      continue;
    }
    if (!inSingle && !inDouble && ch === "/" && next === "*") {
      inComment = true;
      i++;
      continue;
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth < 0) return { ok: false, depth };
    }
  }
  return { ok: depth === 0 && !inComment && !inSingle && !inDouble, depth };
}

function countIdSelectors(cleanCss) {
  let total = 0;
  for (const line of cleanCss.split(/\r?\n/)) {
    if (/(?:^|[\s,>+~])#[a-zA-Z][a-zA-Z0-9_-]*/.test(line) && !/:\s*[^;{]*#[0-9a-fA-F]{3,8}/.test(line)) {
      total++;
    }
  }
  return total;
}

test("all stylesheets linked in index.html exist and have balanced braces", () => {
  const hrefs = getOrderedStylesheets();
  assert.ok(hrefs.length >= 25, `expected >= 25 stylesheets, found ${hrefs.length}`);

  for (const href of hrefs) {
    const fullPath = path.join(WEB_DIR, href);
    assert.ok(fs.existsSync(fullPath), `missing stylesheet: ${href}`);
    const css = fs.readFileSync(fullPath, "utf8");
    const res = checkBalancedBraces(css);
    assert.ok(res.ok, `unbalanced braces in ${href} (depth=${res.depth})`);
  }
});

test("final stylesheet ends with [hidden] { display: none !important; }", () => {
  const hrefs = getOrderedStylesheets();
  const lastHref = hrefs[hrefs.length - 1];
  const lastCss = stripCssComments(fs.readFileSync(path.join(WEB_DIR, lastHref), "utf8")).trim();

  const hiddenMatch = lastCss.match(/\[hidden\]\s*\{\s*display\s*:\s*none\s*!important\s*;?\s*\}\s*$/);
  assert.ok(
    hiddenMatch,
    `expected ${lastHref} to end with '[hidden] { display: none !important; }' so no later display rule overrides [hidden]`,
  );
});

test("no orphan data-mini-framed=\"full\" or \"legacy\" CSS rules; index.html preserves fullbody", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  assert.match(
    html,
    /id="miniThumb"[^>]*data-mini-framed="fullbody"/,
    'index.html #miniThumb must keep data-mini-framed="fullbody"',
  );

  for (const href of getOrderedStylesheets()) {
    const cleanCss = stripCssComments(fs.readFileSync(path.join(WEB_DIR, href), "utf8"));
    assert.doesNotMatch(
      cleanCss,
      /data-mini-framed\s*=\s*["'](?:full|legacy)["']/,
      `orphan data-mini-framed="full"|"legacy" selector found in ${href}`,
    );
  }
});

test("CSS fragility ratchets: #id selectors and !important declarations do not grow", () => {
  let idCount = 0;
  let importantCount = 0;
  for (const href of getOrderedStylesheets()) {
    const cleanCss = stripCssComments(fs.readFileSync(path.join(WEB_DIR, href), "utf8"));
    idCount += countIdSelectors(cleanCss);
    const matches = cleanCss.match(/!important/g);
    importantCount += matches ? matches.length : 0;
  }

  assert.ok(
    idCount <= MAX_ID_SELECTORS,
    `CSS #id selector ratchet exceeded: ${idCount} > ${MAX_ID_SELECTORS}`,
  );
  assert.ok(
    importantCount <= MAX_IMPORTANT_DECLS,
    `CSS !important ratchet exceeded: ${importantCount} > ${MAX_IMPORTANT_DECLS}`,
  );
});
