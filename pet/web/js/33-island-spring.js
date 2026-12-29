/* MEKA · Dynamic Island Spring Physics & Layout */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function createSpring(initialValue, f = 2.5, z = 0.65, r = 0.1) {
    let k1 = z / (Math.PI * f);
    let k2 = 1 / ((2 * Math.PI * f) ** 2);
    let k3 = (r * z) / (2 * Math.PI * f);
    let y = initialValue;
    let yd = 0;
    let xp = initialValue;
    let tgt = initialValue;

    return {
      setParams(newF, newZ, newR = 0.1) {
        f = newF; z = newZ; r = newR;
        k1 = z / (Math.PI * f);
        k2 = 1 / ((2 * Math.PI * f) ** 2);
        k3 = (r * z) / (2 * Math.PI * f);
      },
      update(target, dt) {
        if (target !== undefined) tgt = target;
        if (dt <= 0) return y;
        const xd = (tgt - xp) / dt;
        xp = tgt;
        const substeps = dt > 0.01 ? 3 : 2;
        const stepDt = dt / substeps;
        const k2s = Math.max(k2, (stepDt * stepDt) / 2 + (stepDt * k1) / 2, stepDt * k1);
        for (let s = 0; s < substeps; s++) {
          y += stepDt * yd;
          yd += (stepDt * (tgt + (s === 0 ? k3 * xd : 0) - y - k1 * yd)) / k2s;
        }
        return y;
      },
      get value() { return y; },
      get velocity() { return yd; },
      get target() { return tgt; },
      set target(v) { tgt = v; },
      set value(v) { y = v; xp = v; tgt = v; yd = 0; }
    };
  }


  S.widthSpring = createSpring(C.COLLAPSED_ISLAND_WIDTH, 4.0, 0.86, 0.2);
  S.heightSpring = createSpring(46, 4.0, 0.86, 0.2);
  S.radiusSpring = createSpring(23, 4.0, 0.86, 0.2);
  function requestExpandedHeightUpdate() {
    if (!S.notchExpanded || S.heightUpdateRafId !== null) return;
    S.heightUpdateRafId = requestAnimationFrame(() => {
      S.heightUpdateRafId = null;
      if (!S.notchExpanded) return;
      const newTargetH = F.refreshExpandedTargetHeight();
      if (Math.abs((S.heightSpring.target || 0) - newTargetH) >= 1) {
        S.heightSpring.setParams(4.2, 0.88, 0.15);
        S.heightSpring.target = newTargetH;
        F.reportIslandRectFast(C.EXPANDED_ISLAND_WIDTH, newTargetH);
        S.lastSpringIpcMs = performance.now();
        if (!S.springAnimId) {
          F.startSpring();
        }
      } else if (!S.springAnimId && els.stage) {
        const trackedH = S.lastAppliedH !== null ? S.lastAppliedH : S.heightSpring.value;
        if (Math.abs((trackedH || 0) - newTargetH) >= 1) {
          S.heightSpring.setParams(4.2, 0.88, 0.15);
          S.heightSpring.target = newTargetH;
          F.startSpring();
        }
      }
    });
  }

  function reportIslandRect() {
    if (!els.stage || S.springAnimId !== null || typeof window.mekaIslandRect !== "function") return;
    if (!S.notchExpanded && !S.compactNotifActive && (els.stage.offsetWidth || 0) > 0 && (els.stage.offsetHeight || 0) > 0) {
      const w = els.stage.offsetWidth;
      const h = els.stage.offsetHeight;
      const winW = window.innerWidth || 400;
      const left = Math.round((winW - w) / 2);
      const top = Number.isFinite(els.stage.offsetTop) && els.stage.offsetTop >= 0 ? els.stage.offsetTop : 8;
      window.mekaIslandRect(left, top, left + w, top + h);
      return;
    }
    const r = els.stage.getBoundingClientRect();
    window.mekaIslandRect(r.left, r.top, r.right, r.bottom);
  }

  function reportIslandRectFast(w, h) {
    if (typeof window.mekaIslandRect !== "function") return;
    const winW = window.innerWidth || 400;
    const left = Math.round((winW - w) / 2);
    const top = 8;
    const right = left + Math.round(w);
    const bottom = top + Math.round(h);
    window.mekaIslandRect(left, top, right, bottom);
  }

  function tickSpring(now) {
    if (!S.lastSpringTime) S.lastSpringTime = now;
    const dt = Math.min((now - S.lastSpringTime) / 1000, 0.035);
    S.lastSpringTime = now;

    const targetW = S.notchExpanded ? C.EXPANDED_ISLAND_WIDTH : C.COLLAPSED_ISLAND_WIDTH;
    const targetH = S.notchExpanded ? S.cachedExpandedTargetH : 46;
    const targetR = S.notchExpanded ? 28 : 23;
    S.widthSpring.target = targetW;
    S.heightSpring.target = targetH;
    S.radiusSpring.target = targetR;

    const currentW = S.widthSpring.update(targetW, dt);
    const currentH = S.heightSpring.update(targetH, dt);
    const currentR = S.radiusSpring.update(targetR, dt);

    const prevAppliedW = S.lastAppliedW;
    const prevAppliedH = S.lastAppliedH;
    const diffW = Math.abs(currentW - targetW);
    const diffH = Math.abs(currentH - targetH);
    const diffR = Math.abs(currentR - targetR);
    const isSettled =
      diffW < 0.8 &&
      diffH < 0.8 &&
      diffR < 0.4 &&
      Math.abs(S.widthSpring.velocity) < 12 &&
      Math.abs(S.heightSpring.velocity) < 12;

    const needsWidthCrossSync =
      S.notchExpanded &&
      Math.abs(currentW - targetW) < 2 &&
      (prevAppliedW == null || Math.abs(prevAppliedW - targetW) >= 2);

    // Measure rect BEFORE DOM style writes if settled with unchanged dims to avoid forced reflow
    let preMeasuredRect = null;
    if (isSettled && els.stage && prevAppliedW === targetW && prevAppliedH === targetH) {
      preMeasuredRect = els.stage.getBoundingClientRect();
    }

    // Batch all DOM style writes together
    let wroteLayoutStyle = false;
    if (els.stage) {
      if (!isSettled) {
        const nextW = Math.round(currentW * 10) / 10;
        const nextH = Math.round(currentH * 10) / 10;
        const nextR = Math.round(currentR * 10) / 10;
        if (nextW !== S.lastAppliedW) {
          els.stage.style.inlineSize = `${nextW}px`;
          S.lastAppliedW = nextW;
          wroteLayoutStyle = true;
        }
        if (nextH !== S.lastAppliedH) {
          els.stage.style.blockSize = `${nextH}px`;
          S.lastAppliedH = nextH;
          wroteLayoutStyle = true;
        }
        if (nextR !== S.lastAppliedR) {
          els.stage.style.borderRadius = `${nextR}px`;
          S.lastAppliedR = nextR;
        }
      } else {
        S.widthSpring.value = targetW;
        S.heightSpring.value = targetH;
        S.radiusSpring.value = targetR;
        if (S.lastAppliedW !== targetW) {
          els.stage.style.inlineSize = `${targetW}px`;
          S.lastAppliedW = targetW;
          wroteLayoutStyle = true;
        }
        if (S.lastAppliedH !== targetH) {
          els.stage.style.blockSize = `${targetH}px`;
          S.lastAppliedH = targetH;
          wroteLayoutStyle = true;
        }
        if (S.lastAppliedR !== targetR) {
          els.stage.style.borderRadius = `${targetR}px`;
          S.lastAppliedR = targetR;
        }
        els.stage.classList.remove("is-spring-active");
      }
    }

    if (!isSettled) {
      if (needsWidthCrossSync) {
        if (wroteLayoutStyle && typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => { if (S.notchExpanded) F.syncVisibleStacks(); });
        } else {
          F.syncVisibleStacks();
        }
      }
      if (now - S.lastSpringIpcMs >= 90) {
        S.lastSpringIpcMs = now;
        F.reportIslandRectFast(Math.max(currentW, targetW), Math.max(currentH, targetH));
      }
      S.springAnimId = requestAnimationFrame(F.tickSpring);
    } else {
      S.springAnimId = null;
      S.lastSpringTime = 0;
      const runPostSettleReads = () => {
        if (S.notchExpanded) {
          F.syncVisibleStacks();
        }
        if (preMeasuredRect && typeof window.mekaIslandRect === "function") {
          window.mekaIslandRect(preMeasuredRect.left, preMeasuredRect.top, preMeasuredRect.right, preMeasuredRect.bottom);
        } else {
          F.reportIslandRect();
        }
        if (S.pendingMarqueeRefresh) {
          S.pendingMarqueeRefresh = false;
          F.updateAllMarquees();
        }
      };
      if (wroteLayoutStyle && typeof requestAnimationFrame === "function") {
        requestAnimationFrame(runPostSettleReads);
      } else {
        runPostSettleReads();
      }
    }
  }

  function startSpring() {
    if (S.springAnimId) {
      cancelAnimationFrame(S.springAnimId);
      S.springAnimId = null;
    }
    const targetW = S.notchExpanded ? C.EXPANDED_ISLAND_WIDTH : C.COLLAPSED_ISLAND_WIDTH;
    const targetH = S.notchExpanded ? S.cachedExpandedTargetH : 46;
    const targetR = S.notchExpanded ? 28 : 23;
    if (F.prefersReducedMotion?.()) {
      S.widthSpring.value = targetW;
      S.heightSpring.value = targetH;
      S.radiusSpring.value = targetR;
      if (els.stage) {
        els.stage.style.inlineSize = `${targetW}px`;
        els.stage.style.blockSize = `${targetH}px`;
        els.stage.style.borderRadius = `${targetR}px`;
        els.stage.classList.remove("is-spring-active");
      }
      S.lastAppliedW = targetW;
      S.lastAppliedH = targetH;
      S.lastAppliedR = targetR;
      S.lastSpringTime = 0;
      if (S.notchExpanded) F.syncVisibleStacks?.();
      F.reportIslandRect();
      return;
    }
    els.stage?.classList.add("is-spring-active");
    S.lastSpringTime = 0;
    S.lastSpringIpcMs = performance.now();
    F.reportIslandRectFast(targetW, targetH);
    S.springAnimId = requestAnimationFrame(F.tickSpring);
  }

  Object.assign(F, { createSpring, requestExpandedHeightUpdate, reportIslandRect, reportIslandRectFast, tickSpring, startSpring });
})(typeof window !== "undefined" ? window : globalThis);
