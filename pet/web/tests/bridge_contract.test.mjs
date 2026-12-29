import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(TESTS_DIR, "..");
const PET_DIR = path.resolve(WEB_DIR, "..");
const DESKTOP_DIR = path.join(PET_DIR, "desktop");

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
}

function collectGoBindings() {
  const bindingsPath = path.join(DESKTOP_DIR, "window_bindings_windows.go");
  const src = stripComments(fs.readFileSync(bindingsPath, "utf8"));
  const names = new Set();
  for (const m of src.matchAll(/\bBind\(\s*"(meka[A-Za-z0-9_]+)"/g)) {
    names.add(m[1]);
  }
  return names;
}

function collectJsBridgeCalls() {
  const jsDir = path.join(WEB_DIR, "js");
  const files = fs
    .readdirSync(jsDir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => path.join(jsDir, f));
  files.push(path.join(WEB_DIR, "pet.js"));

  const calls = new Set();
  for (const filePath of files) {
    const src = stripComments(fs.readFileSync(filePath, "utf8"));
    for (const m of src.matchAll(/\bwindow\.(meka[A-Za-z0-9_]+)\b/g)) {
      calls.add(m[1]);
    }
  }
  return calls;
}

function collectGoToWindowMekaCalls() {
  const calls = new Set();
  for (const entry of fs.readdirSync(DESKTOP_DIR)) {
    if (!entry.endsWith(".go") || entry.endsWith("_test.go")) continue;
    const src = stripComments(fs.readFileSync(path.join(DESKTOP_DIR, entry), "utf8"));
    for (const m of src.matchAll(/window\.MEKA(?:\?)?\.([A-Za-z0-9_]+)/g)) {
      calls.add(m[1]);
    }
  }
  return calls;
}

function collectWindowMekaExports() {
  const petJs = stripComments(fs.readFileSync(path.join(WEB_DIR, "pet.js"), "utf8"));
  const match = petJs.match(/window\.MEKA\s*=\s*\{([\s\S]*?)\n\s*\};/);
  assert.ok(match, "window.MEKA export block not found in pet/web/pet.js");
  const body = match[1];
  const exports = new Set();
  for (const m of body.matchAll(/(?:^|[,{\s])(?:get\s+)?([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?::|\()/g)) {
    exports.add(m[1]);
  }
  return exports;
}

test("Go w.Bind(\"meka...\") and JS window.meka* have strict 1:1 parity", () => {
  const goBinds = collectGoBindings();
  const jsCalls = collectJsBridgeCalls();

  assert.ok(goBinds.size >= 20, `expected >= 20 Go bindings, got ${goBinds.size}`);

  const inGoNotJs = [...goBinds].filter((name) => !jsCalls.has(name)).sort();
  const inJsNotGo = [...jsCalls].filter((name) => !goBinds.has(name)).sort();

  assert.deepEqual(
    inGoNotJs,
    [],
    `dead Go bindings not called in JS: ${inGoNotJs.join(", ")}`,
  );
  assert.deepEqual(
    inJsNotGo,
    [],
    `missing Go bindings called in JS: ${inJsNotGo.join(", ")}`,
  );
});

test("every window.MEKA.<method> called by Go Eval() is exported in pet/web/pet.js", () => {
  const goCalls = collectGoToWindowMekaCalls();
  const jsExports = collectWindowMekaExports();

  assert.ok(goCalls.size >= 4, `expected >= 4 Go->JS window.MEKA calls, got ${goCalls.size}`);

  const missingInJs = [...goCalls].filter((name) => !jsExports.has(name)).sort();
  assert.deepEqual(
    missingInJs,
    [],
    `Go calls missing window.MEKA exports: ${missingInJs.join(", ")}`,
  );
});
