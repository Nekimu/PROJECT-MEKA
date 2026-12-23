/* MEKA · Dynamic Island Height Measurement */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function measureNodeBoxHeight(el) {
    if (!el) return 0;
    return Math.max(el.offsetHeight || 0, el.scrollHeight || 0);
  }

  function getStackPeekPadding(stackEl, count, isNotifStack = false, precomputedCs = null) {
    const cs = precomputedCs || (stackEl && typeof getComputedStyle === "function" ? getComputedStyle(stackEl) : null);
    const cssPadBottom = parseFloat(cs?.paddingBottom);
    if (Number.isFinite(cssPadBottom) && cssPadBottom > 0) {
      return cssPadBottom;
    }
    const n = Number(count) || 0;
    if (n <= 1) return 0;
    const table = isNotifStack ? [0, 9, 14, 19] : [0, 7, 13, 18];
    return table[Math.min(3, n - 1)];
  }

  function measureStackContainerHeight(stackEl, count, isNotifStack = false) {
    if (!stackEl) return 0;
    const inlineH = parseFloat(stackEl.style?.getPropertyValue?.("--stack-card-h"));
    const cs = typeof getComputedStyle === "function" ? getComputedStyle(stackEl) : null;
    const cssVarH = parseFloat(cs?.getPropertyValue?.("--stack-card-h"));
    const cardH = Number.isFinite(inlineH) && inlineH > 0
      ? inlineH
      : (Number.isFinite(cssVarH) && cssVarH > 0 ? cssVarH : 0);

    const peekPad = F.getStackPeekPadding(stackEl, count, isNotifStack, cs);
    if (cardH > 0) {
      return Math.ceil(cardH + peekPad);
    }
    const frontCard = F.findStackFrontCard(stackEl);
    const frontH = F.measureFrontStackCardHeight(frontCard, isNotifStack ? 64 : 56);
    if (frontCard && frontH > 0) {
      return Math.ceil(frontH + peekPad);
    }
    return F.measureNodeBoxHeight(stackEl);
  }

  function computeNotifCardHeight(notifCard, cs) {
    const cardPadY = cs ? ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) : 0;
    const cardBorderY = cs ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) : 0;
    const cardGap = parseFloat(cs?.rowGap || cs?.gap) || 6;
    const minCardH = parseFloat(cs?.minBlockSize) || 0;
    const maxCardH = parseFloat(cs?.maxBlockSize);
    const capCardH = Number.isFinite(maxCardH) && maxCardH > 0 ? maxCardH : Infinity;

    const scrollAreaEl = els.notifScrollArea || F.$("notifScrollArea");
    const notifListEl = els.stageNotifList || F.$("stageNotifList");
    const notifEmptyEl = els.stageNotifEmpty || F.$("stageNotifEmpty");

    let innerH = 0;
    let visibleParts = 0;
    for (const part of Array.from(notifCard.children || [])) {
      if (part.hidden || part.hasAttribute?.("hidden")) continue;
      const pcs = typeof getComputedStyle === "function" ? getComputedStyle(part) : null;
      if (pcs && (pcs.display === "none" || pcs.position === "absolute" || pcs.position === "fixed")) continue;

      let partH = F.measureNodeBoxHeight(part);
      if (part === scrollAreaEl) {
        const scrollMaxH = parseFloat(pcs?.maxBlockSize);
        const scrollCapH = Number.isFinite(scrollMaxH) && scrollMaxH > 0 ? scrollMaxH : Infinity;
        const scrollPadY = pcs
          ? ((parseFloat(pcs.paddingTop) || 0) + (parseFloat(pcs.paddingBottom) || 0))
          : 0;
        const scrollGap = parseFloat(pcs?.rowGap || pcs?.gap) || 0;
        let sectionsH = 0;
        let visibleSections = 0;
        for (const sec of Array.from(part.children || [])) {
          if (sec.hidden || sec.hasAttribute?.("hidden")) continue;
          const scs = typeof getComputedStyle === "function" ? getComputedStyle(sec) : null;
          if (scs && (scs.display === "none" || scs.position === "absolute" || scs.position === "fixed")) continue;

          let secH = 0;
          if (sec === notifListEl) {
            if (sec.classList?.contains?.("is-stacked")) {
              const stackCount = Number(F.getAttrOrDataset(sec, "data-stack-count")) || sec.children?.length || S.notificationInbox.length;
              secH = F.measureStackContainerHeight(sec, stackCount, true);
            } else {
              secH = F.measureNodeBoxHeight(sec);
              if (secH === 0 && (sec.children?.length || 0) > 0) {
                let listInner = 0;
                for (const item of Array.from(sec.children || [])) {
                  listInner += F.measureNodeBoxHeight(item);
                }
                secH = listInner;
              }
            }
          } else {
            secH = F.measureNodeBoxHeight(sec);
          }

          if (secH <= 0) continue;
          const smt = parseFloat(scs?.marginTop) || 0;
          const smb = parseFloat(scs?.marginBottom) || 0;
          sectionsH += secH + smt + smb;
          visibleSections += 1;
        }
        const computedScrollH = scrollPadY + sectionsH + Math.max(0, visibleSections - 1) * scrollGap;
        if (visibleSections > 0 && computedScrollH > 0) {
          partH = Math.min(scrollCapH, computedScrollH);
        } else {
          partH = Math.min(scrollCapH, partH);
        }
      }

      if (partH <= 0) continue;
      const pmt = parseFloat(pcs?.marginTop) || 0;
      const pmb = parseFloat(pcs?.marginBottom) || 0;
      innerH += partH + pmt + pmb;
      visibleParts += 1;
    }

    if (visibleParts > 0 && innerH > 0) {
      const total = cardBorderY + cardPadY + innerH + Math.max(0, visibleParts - 1) * cardGap;
      return Math.min(capCardH, Math.max(minCardH, total));
    }
    return Math.min(capCardH, Math.max(minCardH, F.measureNodeBoxHeight(notifCard)));
  }

  function computeHeroCardHeight(heroCard, cs) {
    const heroPadY = cs ? ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) : 0;
    const heroBorderY = cs ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) : 0;
    const heroGap = parseFloat(cs?.rowGap || cs?.gap) || 6;
    const minHeroH = parseFloat(cs?.minBlockSize) || 0;
    const heroMaxH = parseFloat(cs?.maxBlockSize);
    const capH = Number.isFinite(heroMaxH) && heroMaxH > 0 ? heroMaxH : Infinity;

    let drawerDelta = 0;
    if (els.heroMoodDrawerPanel && els.heroMoodDrawerInner) {
      const drawerOpen = Boolean(els.heroMoodDrawer?.classList.contains("is-open"));
      const currentPanelH = els.heroMoodDrawerPanel.offsetHeight || 0;
      const fullPanelH = els.heroMoodDrawerInner.scrollHeight || 0;
      const targetPanelH = drawerOpen ? fullPanelH : 0;
      drawerDelta = targetPanelH - currentPanelH;
    }

    let innerH = 0;
    let visibleParts = 0;
    const dockEl = els.agentReplyDock || F.$("agentReplyDock");
    const stackWrapEl = els.agentStackWrap || F.$("agentStackWrap");
    const agentStackEl = els.agentMessageStack || F.$("agentMessageStack");
    const dockBodyEl = els.agentDockBody || F.$("agentDockBody");

    for (const part of Array.from(heroCard.children || [])) {
      if (part.hidden || part.hasAttribute?.("hidden")) continue;
      const pcs = typeof getComputedStyle === "function" ? getComputedStyle(part) : null;
      if (pcs && (pcs.display === "none" || pcs.position === "absolute" || pcs.position === "fixed")) continue;
      let partH = F.measureNodeBoxHeight(part);
      if (part === els.heroMoodDrawer && drawerDelta !== 0) {
        partH = Math.max(0, partH + drawerDelta);
      } else if (part === dockEl) {
        const dcs = pcs;
        const dockPadY = dcs ? ((parseFloat(dcs.paddingTop) || 0) + (parseFloat(dcs.paddingBottom) || 0)) : 0;
        const dockBorderY = dcs ? ((parseFloat(dcs.borderTopWidth) || 0) + (parseFloat(dcs.borderBottomWidth) || 0)) : 0;
        const dockGap = parseFloat(dcs?.rowGap || dcs?.gap) || 4;
        const minDockH = parseFloat(dcs?.minBlockSize) || 0;
        const hasStack = Boolean(dockEl.classList?.contains?.("has-stack") && S.hannaMessageHistory.length > 0);
        let dockChildrenH = 0;
        let dockVisible = 0;
        for (const dockPart of Array.from(part.children || [])) {
          if (dockPart.hidden || dockPart.hasAttribute?.("hidden")) continue;
          if (hasStack && dockPart === dockBodyEl) continue;
          if (!hasStack && dockPart === stackWrapEl) continue;
          const dpcs = typeof getComputedStyle === "function" ? getComputedStyle(dockPart) : null;
          if (dpcs && dpcs.display === "none") continue;
          const isStackPart = dockPart === stackWrapEl || dockPart === agentStackEl;
          const dpH = isStackPart
            ? F.measureStackContainerHeight(agentStackEl, S.hannaMessageHistory.length, false)
            : F.measureNodeBoxHeight(dockPart);
          if (dpH <= 0) continue;
          dockChildrenH += dpH + (parseFloat(dpcs?.marginTop) || 0) + (parseFloat(dpcs?.marginBottom) || 0);
          dockVisible += 1;
        }
        if (dockVisible > 0 && dockChildrenH > 0) {
          partH = Math.max(
            minDockH,
            dockBorderY + dockPadY + dockChildrenH + Math.max(0, dockVisible - 1) * dockGap
          );
        }
      }
      if (partH <= 0) continue;
      innerH += partH + (parseFloat(pcs?.marginTop) || 0) + (parseFloat(pcs?.marginBottom) || 0);
      visibleParts += 1;
    }

    if (visibleParts > 0 && innerH > 0) {
      const total = heroBorderY + heroPadY + innerH + Math.max(0, visibleParts - 1) * heroGap;
      return Math.min(capH, Math.max(minHeroH, total));
    }

    const fallbackH = Math.max(heroCard.offsetHeight || 0, heroCard.scrollHeight || 0);
    return Math.min(capH, Math.max(minHeroH, fallbackH + drawerDelta));
  }

  function computeStagePanelCardHeight(cardEl, cs, scrollBodyEl = null) {
    if (!cardEl) return 0;
    const padY = cs ? ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) : 0;
    const borderY = cs ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) : 0;
    const gap = parseFloat(cs?.rowGap || cs?.gap) || 0;
    const minH = parseFloat(cs?.minBlockSize) || 0;
    const maxH = parseFloat(cs?.maxBlockSize);
    const capH = Number.isFinite(maxH) && maxH > 0 ? maxH : Infinity;

    if (scrollBodyEl) {
      let innerH = 0;
      let visible = 0;
      for (const part of Array.from(cardEl.children || [])) {
        if (part.hidden || part.hasAttribute?.("hidden")) continue;
        const pcs = typeof getComputedStyle === "function" ? getComputedStyle(part) : null;
        if (pcs && (pcs.display === "none" || pcs.position === "absolute" || pcs.position === "fixed")) continue;
        const pH = part === scrollBodyEl
          ? Math.max(part.offsetHeight || 0, part.scrollHeight || 0)
          : F.measureNodeBoxHeight(part);
        if (pH <= 0) continue;
        innerH += pH + (parseFloat(pcs?.marginTop) || 0) + (parseFloat(pcs?.marginBottom) || 0);
        visible += 1;
      }
      if (visible > 0 && innerH > 0) {
        return Math.min(capH, Math.max(minH, borderY + padY + innerH + Math.max(0, visible - 1) * gap));
      }
    }

    const rawH = Math.max(cardEl.offsetHeight || 0, cardEl.scrollHeight || 0);
    return Math.min(capH, Math.max(minH, rawH));
  }

  function computeExpandedHeight() {
    if (S.compactNotifActive) {
      const cardEl = els.compactNotifCard || F.$("compactNotifCard");
      const headEl = cardEl?.querySelector?.(".compact-notif__head") || cardEl?.children?.[0] || null;
      const scrollEl = els.compactNotifScroll || F.$("compactNotifScroll");
      const rawHeadH = Number(headEl?.offsetHeight) || Number(headEl?.scrollHeight) || 0;
      const headH = rawHeadH > 0 ? Math.min(34, rawHeadH) : 22;
      let scrollContentH = Number(scrollEl?.scrollHeight) || Number(scrollEl?.offsetHeight) || 0;
      if (scrollContentH <= 0) {
        const tLen = String((els.compactNotifTitle || F.$("compactNotifTitle"))?.textContent || "").length;
        const bLen = String((els.compactNotifBody || F.$("compactNotifBody"))?.textContent || "").length;
        const estLines = Math.max(1, Math.ceil(tLen / 30) + Math.ceil(bLen / 34));
        scrollContentH = estLines * 18;
      }
      const clampedScrollH = Math.min(132, scrollContentH);
      const rawCompactH = Math.max(84, headH + clampedScrollH) + 22;
      return Math.round(Math.max(96, Math.min(184, rawCompactH)));
    }
    const maxViewportH = Math.max(176, Math.min((window.innerHeight || 600) - 16, 560));
    const stageStyle = els.stage && typeof getComputedStyle === "function" ? getComputedStyle(els.stage) : null;
    const borderY = stageStyle
      ? ((parseFloat(stageStyle.borderTopWidth) || 0) + (parseFloat(stageStyle.borderBottomWidth) || 0))
      : 0;
    const topPad = parseFloat(stageStyle?.paddingTop) || 0;
    const bottomPad = Math.max(12, parseFloat(stageStyle?.paddingBottom) || 0);
    const stageGap = parseFloat(stageStyle?.rowGap || stageStyle?.gap) || 0;
    const topH = els.stageTop?.offsetHeight || 46;

    let shelfTotal = 0;
    if (els.stageShelf) {
      const shelfStyle = typeof getComputedStyle === "function" ? getComputedStyle(els.stageShelf) : null;
      if (!els.stageShelf.hidden && (!shelfStyle || shelfStyle.display !== "none")) {
        const gap = parseFloat(shelfStyle?.rowGap || shelfStyle?.gap) || 8;
        const shelfPadY = shelfStyle
          ? ((parseFloat(shelfStyle.paddingTop) || 0) + (parseFloat(shelfStyle.paddingBottom) || 0))
          : 0;
        let visibleChildren = 0;
        let childrenH = 0;
        for (const child of Array.from(els.stageShelf.children || [])) {
          if (child.hidden || child.hasAttribute?.("hidden")) continue;
          const cs = typeof getComputedStyle === "function" ? getComputedStyle(child) : null;
          if (cs && (cs.display === "none" || cs.position === "absolute" || cs.position === "fixed")) continue;
          let childH;
          if (child === (els.stageHero || F.$("stageHero"))) {
            childH = F.computeHeroCardHeight(child, cs);
          } else if (child === (els.stageNotifCard || F.$("stageNotifCard"))) {
            childH = F.computeNotifCardHeight(child, cs);
          } else if (child === (els.stageSkinsCard || F.$("stageSkinsCard"))) {
            childH = F.computeStagePanelCardHeight(child, cs, els.skinCards || F.$("skinCards"));
          } else if (child === (els.stageSettingsCard || F.$("stageSettingsCard"))) {
            childH = F.computeStagePanelCardHeight(child, cs, els.settingsScrollArea || F.$("settingsScrollArea"));
          } else {
            childH = F.computeStagePanelCardHeight(child, cs, null);
          }
          if (childH <= 0) continue;
          const mt = parseFloat(cs?.marginTop) || 0;
          const mb = parseFloat(cs?.marginBottom) || 0;
          childrenH += childH + mt + mb;
          visibleChildren += 1;
        }
        if (visibleChildren > 0) {
          shelfTotal = shelfPadY + childrenH + Math.max(0, visibleChildren - 1) * gap;
        }
      }
    }

    let chatH = 0;
    if (els.chatForm && !els.chatForm.hidden && !els.chatForm.hasAttribute?.("hidden")) {
      const chatStyle = typeof getComputedStyle === "function" ? getComputedStyle(els.chatForm) : null;
      if (!chatStyle || chatStyle.display !== "none") {
        const rawChatH = Math.max(els.chatForm.offsetHeight || 0, els.chatForm.scrollHeight || 0);
        if (rawChatH > 0) {
          const mt = parseFloat(chatStyle?.marginTop) || 0;
          const mb = parseFloat(chatStyle?.marginBottom) || 0;
          chatH = rawChatH + mt + mb;
        }
      }
    }

    const stageRows = 1 + (shelfTotal > 0 ? 1 : 0) + (chatH > 0 ? 1 : 0);
    const total = borderY + topPad + topH + shelfTotal + chatH + Math.max(0, stageRows - 1) * stageGap + bottomPad;
    return Math.round(Math.max(176, Math.min(maxViewportH, total)));
  }

  function refreshExpandedTargetHeight() {
    S.cachedExpandedTargetH = F.computeExpandedHeight();
    return S.cachedExpandedTargetH;
  }

  Object.assign(F, { measureNodeBoxHeight, getStackPeekPadding, measureStackContainerHeight, computeNotifCardHeight, computeHeroCardHeight, computeStagePanelCardHeight, computeExpandedHeight, refreshExpandedTargetHeight });
})(typeof window !== "undefined" ? window : globalThis);
