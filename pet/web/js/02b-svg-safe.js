/* MEKA · Safe SVG & Local Logo Icon Mounting (Strict Allowlist + Node Cache) */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const F = M.fn;

  const SVG_NS = "http://www.w3.org/2000/svg";
  const SVG_CACHE_MAX = 160;
  const parsedCache = new Map();
  const mountedSig = typeof WeakMap === "function" ? new WeakMap() : null;

  const ALLOWED_TAGS = new Set([
    "svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon",
    "text", "tspan", "defs", "lineargradient", "radialgradient", "stop", "clippath", "mask", "title",
  ]);
  const TEXT_CONTAINER_TAGS = new Set(["text", "tspan", "title"]);
  const BLOCKED_ATTR_RE = /^(on[a-z]+|xmlns:xlink)$/i;
  const UNSAFE_URI_RE = /^\s*(javascript|data|vbscript):/i;
  const SAFE_LOCAL_IMG_RE = /^assets\/radar-logos\/[a-z0-9_-]+\.webp$/i;

  function appendChildSafe(parent, child) {
    if (!parent || !child) return;
    if (typeof parent.appendChild === "function") parent.appendChild(child);
    else if (typeof parent.append === "function") parent.append(child);
  }

  function sanitizeSvgNode(srcNode, doc) {
    if (!srcNode || srcNode.nodeType !== 1) return null;
    const rawTag = String(srcNode.localName || srcNode.tagName || "");
    const tagLower = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tagLower)) return null;
    const clean = typeof doc.createElementNS === "function"
      ? doc.createElementNS(SVG_NS, rawTag)
      : doc.createElement(rawTag);
    const attrs = srcNode.attributes || [];
    for (let i = 0; i < attrs.length; i += 1) {
      const attr = attrs[i];
      if (!attr || !attr.name) continue;
      const name = String(attr.name);
      const val = String(attr.value || "");
      if (BLOCKED_ATTR_RE.test(name)) continue;
      if ((name === "href" || name === "xlink:href") && UNSAFE_URI_RE.test(val)) continue;
      clean.setAttribute(name, val);
    }
    const children = srcNode.childNodes || [];
    for (let i = 0; i < children.length; i += 1) {
      const ch = children[i];
      if (ch && ch.nodeType === 3 && TEXT_CONTAINER_TAGS.has(tagLower)) {
        const t = String(ch.nodeValue || "");
        if (t) {
          if (typeof doc.createTextNode === "function") appendChildSafe(clean, doc.createTextNode(t));
          else clean.textContent = (clean.textContent || "") + t;
        }
        continue;
      }
      const child = sanitizeSvgNode(ch, doc);
      if (child) appendChildSafe(clean, child);
    }
    return clean;
  }

  function parseAttrs(attrStr) {
    const out = {};
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      out[am[1]] = am[2] !== undefined ? am[2] : (am[3] || "");
    }
    return out;
  }

  function buildSafeLocalImg(markup, doc) {
    const m = /^<img\b([^>]*?)\/?>$/i.exec(markup);
    if (!m) return null;
    const attrs = parseAttrs(m[1]);
    const src = String(attrs.src || "").trim();
    if (!SAFE_LOCAL_IMG_RE.test(src)) return null;
    const img = doc.createElement("img");
    if (attrs.class) img.setAttribute("class", attrs.class);
    img.setAttribute("src", src);
    img.setAttribute("alt", attrs.alt || "");
    img.setAttribute("draggable", "false");
    img.setAttribute("decoding", "async");
    return img;
  }

  function buildSvgFallback(markup, doc) {
    const stack = [];
    let rootSvg = null;
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(markup)) !== null) {
      if (m[5] !== undefined) {
        const top = stack[stack.length - 1];
        if (top && TEXT_CONTAINER_TAGS.has(top.tag)) {
          const textVal = m[5];
          if (typeof doc.createTextNode === "function") appendChildSafe(top.node, doc.createTextNode(textVal));
          else top.node.textContent = (top.node.textContent || "") + textVal;
        }
        continue;
      }
      const [, isClose, rawTag, attrStr, selfClose] = m;
      const tagLower = rawTag.toLowerCase();
      if (isClose) {
        if (stack.length && stack[stack.length - 1].tag === tagLower) stack.pop();
        continue;
      }
      if (!ALLOWED_TAGS.has(tagLower)) continue;
      const node = typeof doc.createElementNS === "function"
        ? doc.createElementNS(SVG_NS, rawTag)
        : doc.createElement(rawTag);
      const attrs = parseAttrs(attrStr);
      for (const [name, val] of Object.entries(attrs)) {
        if (BLOCKED_ATTR_RE.test(name)) continue;
        if ((name === "href" || name === "xlink:href") && UNSAFE_URI_RE.test(val)) continue;
        node.setAttribute(name, val);
      }
      if (stack.length) appendChildSafe(stack[stack.length - 1].node, node);
      else if (!rootSvg) rootSvg = node;
      if (!selfClose) stack.push({ tag: tagLower, node });
    }
    return rootSvg;
  }

  function parseSafeIcon(markup, doc) {
    const str = String(markup || "").trim();
    if (!str) return null;
    const cached = parsedCache.get(str);
    if (cached && typeof cached.cloneNode === "function") {
      return cached.cloneNode(true);
    }
    let iconEl = null;
    if (/^<img\b/i.test(str)) {
      iconEl = buildSafeLocalImg(str, doc);
    } else if (str.includes("<svg")) {
      if (typeof root.DOMParser === "function") {
        try {
          const parsed = new root.DOMParser().parseFromString(str, "image/svg+xml");
          const candidate = parsed?.documentElement;
          if (candidate && String(candidate.localName || candidate.tagName || "").toLowerCase() === "svg") {
            iconEl = sanitizeSvgNode(candidate, doc);
          }
        } catch (_) {
          iconEl = null;
        }
      }
      if (!iconEl) iconEl = buildSvgFallback(str, doc);
    }
    if (iconEl && typeof iconEl.cloneNode === "function") {
      if (parsedCache.size >= SVG_CACHE_MAX) {
        const firstKey = parsedCache.keys().next().value;
        if (firstKey !== undefined) parsedCache.delete(firstKey);
      }
      parsedCache.set(str, iconEl);
      return iconEl.cloneNode(true);
    }
    return iconEl;
  }

  function hasSvgIcon(el) {
    if (!el) return false;
    if (mountedSig?.has(el)) return true;
    const children = el.children || el.childNodes || [];
    for (let i = 0; i < children.length; i += 1) {
      const tag = String(children[i]?.tagName || "").toUpperCase();
      if (tag === "SVG" || tag === "IMG") return true;
    }
    return typeof el.querySelector === "function" && Boolean(el.querySelector("svg, img"));
  }

  function setSvgIcon(el, svgMarkup) {
    if (!el) return false;
    const str = typeof svgMarkup === "string" ? svgMarkup.trim() : "";
    if (!str) {
      if (mountedSig) mountedSig.delete(el);
      if (typeof el.replaceChildren === "function") el.replaceChildren();
      else el.textContent = "";
      return false;
    }
    if (mountedSig && mountedSig.get(el) === str && hasSvgIcon(el)) {
      return true;
    }
    const doc = el.ownerDocument || root.document;
    if (!doc) return false;
    const node = parseSafeIcon(str, doc);
    if (!node) return false;
    if (typeof el.replaceChildren === "function") {
      el.replaceChildren(node);
    } else {
      el.textContent = "";
      appendChildSafe(el, node);
    }
    if (mountedSig) mountedSig.set(el, str);
    return true;
  }

  Object.assign(F, { setSvgIcon, hasSvgIcon });
})(typeof window !== "undefined" ? window : globalThis);
