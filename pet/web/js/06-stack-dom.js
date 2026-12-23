/* MEKA · Stacked Deck DOM Reconciliation */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function findAncestor(target, predicate) {
    let node = target;
    while (node) {
      if (predicate(node)) return node;
      node = node.parentElement || node.parentNode || null;
    }
    return null;
  }

  function isInteractiveStackChild(target) {
    if (!target) return false;
    if (typeof target.closest === "function") {
      try {
        return Boolean(target.closest("button, input, textarea, a, select"));
      } catch (_) {}
    }
    return Boolean(
      F.findAncestor(target, (node) => {
        const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : "";
        return tag === "BUTTON" || tag === "INPUT" || tag === "TEXTAREA" || tag === "A" || tag === "SELECT";
      })
    );
  }

  function findStackAttrTarget(target, attrName) {
    if (!target) return null;
    if (typeof target.closest === "function") {
      try {
        return target.closest(`[${attrName}]`);
      } catch (_) {}
    }
    return F.findAncestor(
      target,
      (node) => typeof node.getAttribute === "function" && node.getAttribute(attrName) != null
    );
  }

  function findStackFrontCard(container) {
    if (!container) return null;
    if (typeof container.querySelector === "function") {
      try {
        const found = container.querySelector('[data-stack-pos="0"]');
        if (found) return found;
      } catch (_) {}
    }
    for (const child of Array.from(container.children || [])) {
      const pos = child?.getAttribute?.("data-stack-pos") ?? child?.dataset?.stackPos;
      if (pos === "0") return child;
    }
    return null;
  }

  function dataAttrToDatasetKey(attr) {
    return attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
  }

  function getAttrOrDataset(el, attr) {
    if (!el) return null;
    const raw = typeof el.getAttribute === "function" ? el.getAttribute(attr) : null;
    if (raw != null) return raw;
    if (attr.startsWith("data-") && el.dataset) {
      const key = F.dataAttrToDatasetKey(attr);
      if (el.dataset[key] != null) return String(el.dataset[key]);
    }
    return null;
  }

  function setAttrIfChanged(el, attr, value) {
    if (!el) return;
    const isData = attr.startsWith("data-");
    const dsKey = isData ? F.dataAttrToDatasetKey(attr) : null;
    if (value == null) {
      const has = typeof el.hasAttribute === "function"
        ? el.hasAttribute(attr)
        : (el.getAttribute?.(attr) != null);
      if (has) el.removeAttribute?.(attr);
      if (dsKey && el.dataset && dsKey in el.dataset) {
        delete el.dataset[dsKey];
      }
      return;
    }
    const str = String(value);
    if (el.getAttribute?.(attr) !== str) {
      el.setAttribute?.(attr, str);
    }
    if (dsKey && el.dataset && el.dataset[dsKey] !== str) {
      el.dataset[dsKey] = str;
    }
  }

  function setTextIfChanged(el, text) {
    if (!el) return;
    const str = String(text ?? "");
    if (el.textContent !== str) {
      el.textContent = str;
    }
  }

  function removeChildNode(container, child) {
    if (!child) return;
    if (typeof child.remove === "function") {
      child.remove();
    } else if (container && typeof container.removeChild === "function") {
      container.removeChild(child);
    }
  }

  function clearStackCardGlide(card) {
    if (!card) return;
    const prevTimer = S.stackGlideTimers.get(card);
    if (prevTimer) {
      clearTimeout(prevTimer);
      S.stackGlideTimers.delete(card);
    }
    card.classList?.remove("is-glide-out-up", "is-glide-in-front");
  }

  function triggerStackCardGlide(card, glideClass, durationMs = C.STACK_GLIDE_MS) {
    if (!card || !glideClass || !card.classList) return;
    const hadGlide = card.classList.contains("is-glide-out-up") || card.classList.contains("is-glide-in-front");
    F.clearStackCardGlide(card);
    if (hadGlide) void card.offsetWidth;
    card.classList.add(glideClass);
    const timer = setTimeout(() => {
      S.stackGlideTimers.delete(card);
      card.classList?.remove(glideClass);
    }, durationMs);
    S.stackGlideTimers.set(card, timer);
  }

  function clearStackContainer(container) {
    if (!container) return;
    for (const child of Array.from(container.children || [])) {
      F.clearStackCardGlide(child);
    }
    if (typeof container.replaceChildren === "function") {
      container.replaceChildren();
    } else {
      for (const child of Array.from(container.children || [])) {
        F.removeChildNode(container, child);
      }
    }
    F.setAttrIfChanged(container, "data-stack-count", null);
    container.style?.removeProperty?.("--stack-card-h");
  }

  function reconcileStackOrder(container, orderedNodes, preserveNodesSet = null) {
    if (!container) return;
    const desiredSet = new Set(orderedNodes);
    for (const existing of Array.from(container.children || [])) {
      if (!desiredSet.has(existing) && !preserveNodesSet?.has(existing)) {
        F.clearStackCardGlide(existing);
        F.removeChildNode(container, existing);
      }
    }
    const currentVisible = () =>
      Array.from(container.children || []).filter((ch) => !preserveNodesSet?.has(ch));

    for (let i = 0; i < orderedNodes.length; i += 1) {
      const target = orderedNodes[i];
      const currentAtSlot = currentVisible()[i] || null;
      if (currentAtSlot === target) continue;
      if (typeof container.insertBefore === "function") {
        container.insertBefore(target, currentAtSlot);
      } else if (typeof container.appendChild === "function") {
        container.appendChild(target);
      }
    }
  }

  function applyStackPositionAndGlide(card, pos, idx, len, isStacked, dir) {
    if (!card) return;
    if (!isStacked) {
      F.clearStackCardGlide(card);
      F.setAttrIfChanged(card, "data-stack-pos", null);
      F.setAttrIfChanged(card, "data-stack-index", null);
      F.setAttrIfChanged(card, "aria-hidden", null);
      return;
    }

    const prevPosRaw = F.getAttrOrDataset(card, "data-stack-pos");
    const prevPos = prevPosRaw != null && prevPosRaw !== "" ? Number(prevPosRaw) : null;

    F.setAttrIfChanged(card, "data-stack-pos", String(pos));
    F.setAttrIfChanged(card, "data-stack-index", String(idx));
    F.setAttrIfChanged(card, "aria-hidden", pos === 0 ? "false" : "true");

    if (len > 1 && prevPos !== null && Number.isFinite(prevPos) && prevPos !== pos) {
      if (dir === "next" && prevPos === 0 && pos === len - 1) {
        F.triggerStackCardGlide(card, "is-glide-out-up", C.STACK_GLIDE_MS);
      } else if (dir === "prev" && prevPos === len - 1 && pos === 0) {
        F.triggerStackCardGlide(card, "is-glide-in-front", C.STACK_GLIDE_MS);
      } else {
        F.clearStackCardGlide(card);
      }
    }
  }

  Object.assign(F, { findAncestor, isInteractiveStackChild, findStackAttrTarget, findStackFrontCard, dataAttrToDatasetKey, getAttrOrDataset, setAttrIfChanged, setTextIfChanged, removeChildNode, clearStackCardGlide, triggerStackCardGlide, clearStackContainer, reconcileStackOrder, applyStackPositionAndGlide });
})(typeof window !== "undefined" ? window : globalThis);
