/* MEKA · Stacked Deck Geometry & Navigation */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function ensureStackResizeObserver() {
    if (S.stackResizeObserver || typeof ResizeObserver !== "function") return S.stackResizeObserver;
    S.stackResizeObserver = new ResizeObserver((entries) => {
      if (!S.notchExpanded) return;
      const seen = new Set();
      const jobs = [];
      for (const entry of entries || []) {
        const target = entry?.target;
        if (!target) continue;
        const container = S.stackCardToContainer.get(target) || target;
        if (!container || seen.has(container)) continue;
        seen.add(container);
        jobs.push({ container, minHeightPx: S.stackCardMinHeights.get(container) || 56 });
      }
      if (jobs.length > 0) {
        batchApplyStackContainerHeights(jobs);
      }
    });
    return S.stackResizeObserver;
  }

  function observeStackGeometry(container, frontCard, minH) {
    if (!container) return;
    S.stackCardMinHeights.set(container, minH);
    const ro = F.ensureStackResizeObserver();
    if (!ro) return;
    if (!S.observedStackContainers.has(container)) {
      S.observedStackContainers.add(container);
      try { ro.observe(container); } catch (_) {}
    }
    const prevFront = S.observedStackFrontCards.get(container) || null;
    if (prevFront && prevFront !== frontCard) {
      try { ro.unobserve?.(prevFront); } catch (_) {}
      S.stackCardToContainer.delete(prevFront);
      S.observedStackFrontCards.delete(container);
    }
    if (frontCard && prevFront !== frontCard) {
      S.stackCardToContainer.set(frontCard, container);
      S.observedStackFrontCards.set(container, frontCard);
      try { ro.observe(frontCard); } catch (_) {}
    }
  }

  function measureFrontStackCardHeight(frontCard, minH) {
    if (!frontCard) return minH;
    const oh = Number(frontCard.offsetHeight) || 0;
    const measured = oh > 0 ? oh : (Number(frontCard.scrollHeight) || 0);
    return Math.ceil(Math.min(220, Math.max(minH, measured)));
  }

  // Batched DOM read-then-write stack measurement to avoid interleaved layout thrashing
  function batchApplyStackContainerHeights(jobs = []) {
    if (!Array.isArray(jobs) || jobs.length === 0) return [];
    // Phase 1: batch all DOM reads before mutating styles
    const plans = [];
    for (const job of jobs) {
      const container = job?.container;
      if (!container) continue;
      const rawMin = Number(job.minHeightPx);
      const minH = Number.isFinite(rawMin) && rawMin > 0 ? rawMin : 56;
      const frontCard = F.findStackFrontCard(container);
      const h = frontCard ? F.measureFrontStackCardHeight(frontCard, minH) : 0;
      const prevVal = frontCard ? container.style?.getPropertyValue?.("--stack-card-h") : "";
      plans.push({ container, minH, frontCard, h, prevVal });
    }
    // Phase 2: apply all style writes & observer registrations
    const results = [];
    for (const plan of plans) {
      const { container, minH, frontCard, h, prevVal } = plan;
      F.observeStackGeometry(container, frontCard, minH);
      if (!frontCard) {
        container.style?.removeProperty?.("--stack-card-h");
        results.push(0);
        continue;
      }
      const val = `${h}px`;
      if (prevVal !== val) {
        container.style?.setProperty?.("--stack-card-h", val);
      }
      results.push(h);
    }
    if (plans.length > 0) {
      F.requestExpandedHeightUpdate();
    }
    return results;
  }

  function applyStackContainerHeight(container, minHeightPx = 56) {
    if (!container) return 0;
    const res = batchApplyStackContainerHeights([{ container, minHeightPx }]);
    return res[0] || 0;
  }

  function syncStackContainerHeight(container, minHeightPx = 56) {
    const h = F.applyStackContainerHeight(container, minHeightPx);
    if (container && S.notchExpanded && typeof requestAnimationFrame === "function") {
      const prevId = S.stackPostLayoutRafs.get(container);
      if (prevId != null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(prevId);
      }
      const rafId = requestAnimationFrame(() => {
        S.stackPostLayoutRafs.delete(container);
        if (S.notchExpanded) {
          F.applyStackContainerHeight(container, minHeightPx);
        }
      });
      S.stackPostLayoutRafs.set(container, rafId);
    }
    return h;
  }

  function syncVisibleStacks() {
    const jobs = [];
    if (S.stageView === "hero" && S.hannaMessageHistory.length > 0) {
      const stackEl = els.agentMessageStack || F.$("agentMessageStack");
      if (stackEl) jobs.push({ container: stackEl, minHeightPx: 56 });
    }
    if (S.stageView === "notifs") {
      const listEl = els.stageNotifList || F.$("stageNotifList");
      if (listEl?.classList?.contains?.("is-stacked")) {
        jobs.push({ container: listEl, minHeightPx: 64 });
      }
    }
    if (jobs.length === 0) return;
    batchApplyStackContainerHeights(jobs);
    if (S.notchExpanded && typeof requestAnimationFrame === "function") {
      for (const { container, minHeightPx } of jobs) {
        const prevId = S.stackPostLayoutRafs.get(container);
        if (prevId != null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(prevId);
        }
        const rafId = requestAnimationFrame(() => {
          S.stackPostLayoutRafs.delete(container);
          if (S.notchExpanded) {
            F.applyStackContainerHeight(container, minHeightPx);
          }
        });
        S.stackPostLayoutRafs.set(container, rafId);
      }
    }
  }

  function bindStackedDeckNavigation(el, { getCount, getIndex, setIndex } = {}) {
    if (!el || typeof getCount !== "function" || typeof getIndex !== "function" || typeof setIndex !== "function") {
      return;
    }
    if (S.boundStackDecks.has(el)) return;
    S.boundStackDecks.add(el);

    let wheelAccum = 0;
    let lastWheelEventAt = 0;
    let lastWheelTriggerAt = 0;
    el.addEventListener("wheel", (event) => {
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) {
        wheelAccum = 0;
        return;
      }

      const rawDy = Number(event.deltaY) || 0;
      const rawDx = Number(event.deltaX) || 0;
      if (rawDy === 0 && rawDx !== 0) return;

      const scale = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? 400 : 1);
      const dy = rawDy * scale;
      if (dy === 0) return;

      // Dejar que el scroll interno nativo (sin barra visible) funcione antes de voltear la tarjeta
      const scrollTarget = event.target?.closest?.(".notif-item__body, .brief-stack__card-text");
      if (scrollTarget) {
        const sh = Number(scrollTarget.scrollHeight) || 0;
        const ch = Number(scrollTarget.clientHeight) || 0;
        if (sh > ch + 1) {
          const st = Number(scrollTarget.scrollTop) || 0;
          const canScrollDown = dy > 0 && st + ch < sh - 1;
          const canScrollUp = dy < 0 && st > 1;
          if (canScrollDown || canScrollUp) {
            wheelAccum = 0;
            if (typeof event.stopPropagation === "function") event.stopPropagation();
            return;
          }
        }
      }

      if (typeof event.preventDefault === "function") event.preventDefault();
      if (typeof event.stopPropagation === "function") event.stopPropagation();

      const now = Date.now();
      if (now - lastWheelTriggerAt < C.STACK_WHEEL_COOLDOWN_MS) {
        wheelAccum = 0;
        return;
      }

      if (now - lastWheelEventAt > 260 || (wheelAccum !== 0 && Math.sign(dy) !== Math.sign(wheelAccum))) {
        wheelAccum = 0;
      }
      lastWheelEventAt = now;
      wheelAccum += dy;

      if (Math.abs(wheelAccum) < C.STACK_WHEEL_THRESHOLD) {
        return;
      }

      const dir = wheelAccum > 0 ? "next" : "prev";
      wheelAccum = 0;
      lastWheelTriggerAt = now;

      const idx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      if (dir === "next") {
        setIndex((idx + 1) % len, "next");
      } else {
        setIndex((idx - 1 + len) % len, "prev");
      }
    }, { passive: false });

    let dragStart = null;
    el.addEventListener("pointerdown", (event) => {
      if (event.button != null && event.button !== 0) return;
      if (F.isInteractiveStackChild(event.target)) return;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      dragStart = { x: Number(event.clientX) || 0, y: Number(event.clientY) || 0 };
    });

    el.addEventListener("pointerup", (event) => {
      if (!dragStart) return;
      const start = dragStart;
      dragStart = null;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      const dx = (Number(event.clientX) || 0) - start.x;
      const dy = (Number(event.clientY) || 0) - start.y;
      if (Math.abs(dy) < 24 || Math.abs(dy) < Math.abs(dx)) return;
      const idx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      if (dy < 0) {
        setIndex((idx + 1) % len, "next");
      } else {
        setIndex((idx - 1 + len) % len, "prev");
      }
    });

    el.addEventListener("pointercancel", () => {
      dragStart = null;
    });

    el.addEventListener("keydown", (event) => {
      if (F.isInputLikeElement(event.target)) return;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      const idx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      if (event.key === "ArrowDown") {
        event.preventDefault?.();
        event.stopPropagation?.();
        setIndex((idx + 1) % len, "next");
      } else if (event.key === "ArrowUp") {
        event.preventDefault?.();
        event.stopPropagation?.();
        setIndex((idx - 1 + len) % len, "prev");
      }
    });

    el.addEventListener("click", (event) => {
      if (F.isInteractiveStackChild(event.target)) return;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      const card = F.findStackAttrTarget(event.target, "data-stack-pos");
      if (!card) return;
      const pos = Number(card.getAttribute("data-stack-pos"));
      if (!Number.isFinite(pos) || pos === 0) return;
      event.stopPropagation?.();
      const idxAttr = card.getAttribute("data-stack-index");
      const currentIdx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      const targetIdx = idxAttr != null ? Number(idxAttr) : (currentIdx + pos) % len;
      if (Number.isFinite(targetIdx) && targetIdx !== currentIdx) {
        setIndex(((targetIdx % len) + len) % len, "next");
      }
    });
  }

  Object.assign(F, { ensureStackResizeObserver, observeStackGeometry, measureFrontStackCardHeight, batchApplyStackContainerHeights, applyStackContainerHeight, syncStackContainerHeight, syncVisibleStacks, bindStackedDeckNavigation });
})(typeof window !== "undefined" ? window : globalThis);
