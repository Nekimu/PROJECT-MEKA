/* MEKA · Agent Reply Dock, Say & Confirmations */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function updateAgentDock(
    text,
    { tone = "reply", badge = null, brandKey = "", badgeSvg = "", badgeColor = "", animate = "update", speakLabel = null } = {}
  ) {
    const dock = els.agentReplyDock || F.$("agentReplyDock");
    const dockText = els.agentDockText || F.$("agentDockText");
    if (!dock && !dockText) return;
    const cleanText = String(text ?? "").trim();
    if (!cleanText) return;

    S.dockUpdateSeq += 1;
    S.hasDockMessage = true;
    const sk = F.skin();
    const speakerName = speakLabel || F.getCleanAvatarName(sk);
    const resolvedBadge = F.cleanDockBadgeLabel(badge, speakerName);
    const timeText = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    const latest = S.hannaMessageHistory[0];
    const isDuplicateConsecutive = Boolean(
      latest && latest.text === cleanText && latest.tone === tone
    );
    if (!isDuplicateConsecutive) {
      S.hannaMessageHistory.unshift({
        id: ++S.hannaMessageSeq,
        speaker: speakerName,
        badge: resolvedBadge,
        brandKey: brandKey || "",
        badgeSvg: badgeSvg || "",
        badgeColor: badgeColor || "",
        text: cleanText,
        tone,
        time: timeText,
      });
      if (S.hannaMessageHistory.length > C.HANNA_HISTORY_LIMIT) {
        S.hannaMessageHistory.length = C.HANNA_HISTORY_LIMIT;
      }
    } else {
      latest.speaker = speakerName;
      latest.badge = resolvedBadge;
      latest.brandKey = brandKey || latest.brandKey || "";
      latest.badgeSvg = badgeSvg || latest.badgeSvg || "";
      latest.badgeColor = badgeColor || latest.badgeColor || "";
      latest.time = timeText;
    }
    S.hannaActiveIndex = 0;

    if (els.agentDockSpeaker) els.agentDockSpeaker.textContent = speakerName;
    if (els.agentDockBadge) els.agentDockBadge.textContent = resolvedBadge;
    if (els.agentDockMeta) {
      els.agentDockMeta.textContent = timeText;
      els.agentDockMeta.setAttribute?.("data-ts-ms", String(Date.now()));
    }
    if (dock) {
      dock.dataset.tone = tone;
      dock.classList.toggle("has-stack", S.hannaMessageHistory.length > 0);
    }
    if (dockText) dockText.textContent = cleanText;
    if (els.agentDockBody) {
      els.agentDockBody.scrollTop = 0;
    }

    F.renderHannaMessageStacks();

    if (dock && animate !== "none") {
      clearTimeout(S.dockAnimResetTimer);
      dock.classList.remove("is-catching", "is-updating");
      void dock.offsetWidth;
      const cls = animate === "catch" ? "is-catching" : "is-updating";
      dock.classList.add(cls);
      S.dockAnimResetTimer = setTimeout(() => {
        (els.agentReplyDock || F.$("agentReplyDock"))?.classList.remove("is-catching", "is-updating");
      }, 420);
    }
  }

  function ensureBubbleAlwaysHidden() {
    if (els.bubble) {
      els.bubble.classList.remove("is-docking");
      if (!els.bubble.hidden) {
        F.hideElement(els.bubble);
      }
      els.bubble.hidden = true;
    }
  }

  async function flushBubbleToDock() {
    const queued = S.pendingBubbleDock;
    S.pendingBubbleDock = null;
    clearTimeout(S.bubbleDockAnimTimer);
    if (els.bubble) {
      els.bubble.classList.remove("is-docking");
      if (!els.bubble.hidden) {
        await F.hideElement(els.bubble);
      }
      els.bubble.hidden = true;
    }
    if (!S.pendingConfirmId) {
      if (els.confirmBar) els.confirmBar.hidden = true;
      if (els.bubbleTag) els.bubbleTag.hidden = true;
      if (els.agentReplyDock) delete els.agentReplyDock.dataset.confirmPending;
    }
    if (queued?.text) {
      F.updateAgentDock(queued.text, {
        tone: queued.tone || "idle",
        badge: queued.badge || `✨ ${F.getCleanAvatarName(F.skin())}`,
        animate: "catch",
      });
    }
    F.requestExpandedHeightUpdate();
  }

  function flushPendingDockQueue() {
    if (!S.pendingDockQueue.length) return false;
    const next = S.pendingDockQueue[S.pendingDockQueue.length - 1];
    S.pendingDockQueue = [];
    if (!next?.text) return false;
    F.updateAgentDock(next.text, {
      tone: next.tone || "idle",
      badge: next.badge || `✨ ${F.getCleanAvatarName(F.skin())}`,
      animate: "update",
    });
    F.requestExpandedHeightUpdate();
    return true;
  }

  function say(text, options = {}) {
    if (!text) return;
    const opts = typeof options === "object" && options !== null ? options : {};
    const ms = typeof options === "number" ? options : opts.duration;
    const confirmId = opts.confirmId || null;
    const forceExpand = Boolean(opts.forceExpand);
    const suppressAutoExpand = Boolean(opts.suppressAutoExpand);
    const skipPulse = Boolean(opts.skipPulse);
    const avatarName = F.getCleanAvatarName(F.skin());
    const dockTone =
      opts.dockTone || (confirmId ? "reminder" : (opts.directToDock || opts.fromChat ? "reply" : "idle"));
    const dockBadge =
      opts.dockBadge || (confirmId ? "🔐 Autorización" : (opts.directToDock || opts.fromChat ? `💬 ${avatarName}` : `✨ ${avatarName}`));

    if (!confirmId && S.pendingConfirmId) {
      if (S.pendingDockQueue.length >= 10) {
        S.pendingDockQueue.shift();
      }
      S.pendingDockQueue.push({ text: String(text), tone: dockTone, badge: dockBadge });
      if (!S.notchExpanded && !skipPulse) {
        const pulsePreview = opts.pulseText !== undefined ? opts.pulseText : String(text);
        F.triggerIslandSubtlePulse(opts.pulseState || S.current || "idle", pulsePreview, {
          brandColor: opts.brandColor || null,
          brandColor2: opts.brandColor2 || null,
        });
      }
      return;
    }

    clearTimeout(S.bubbleTimer);
    clearInterval(S.typeTimer);
    clearTimeout(S.bubbleDockAnimTimer);
    S.pendingBubbleDock = null;
    F.ensureBubbleAlwaysHidden();

    const charsLen = Array.from(String(text)).length;

    if (confirmId) {
      if (!S.confirmQueue.some((c) => c.id === String(confirmId))) {
        F.enqueueConfirmation?.({
          id: confirmId,
          action: String(text).replace(/^¿Autorizas\s+/i, "").replace(/\?$/, ""),
          client: opts.confirmClient,
          details: { danger: Boolean(opts.confirmDanger), preview: opts.confirmPreview || "", paths: opts.confirmPaths || [] },
          timeout: Math.round((ms || 120_000) / 1000),
        });
      }
      return;
    }

    if (els.confirmBar) els.confirmBar.hidden = true;
    if (els.bubbleTag) els.bubbleTag.hidden = true;
    F.setConfirmDetailsUI?.("", false, { active: false });
    if (els.agentReplyDock) delete els.agentReplyDock.dataset.confirmPending;
    F.updateAgentDock(text, {
      tone: dockTone,
      badge: dockBadge,
      brandKey: opts.dockBrandKey || "",
      badgeSvg: opts.dockBadgeSvg || "",
      badgeColor: opts.dockBadgeColor || "",
      animate: "update",
    });

    const ttl = ms || Math.min(8500, 2600 + charsLen * 45);
    if (!S.notchExpanded) {
      if (S.pet.autoExpandEvents && !suppressAutoExpand && (!S.focusActive || forceExpand)) {
        if (!S.wasCollapsedBeforeMomentary) {
          F.expandNotchTemporarily(ttl + 900);
        }
      } else if (!skipPulse) {
        const pulsePreview = opts.pulseText !== undefined ? opts.pulseText : String(text);
        F.triggerIslandSubtlePulse(opts.pulseState || S.current || "idle", pulsePreview, {
          brandColor: opts.brandColor || null,
          brandColor2: opts.brandColor2 || null,
          iconSvg: opts.pulseIconSvg || "",
        });
      }
    } else {
      F.requestExpandedHeightUpdate();
    }
  }

  Object.assign(F, { updateAgentDock, ensureBubbleAlwaysHidden, flushBubbleToDock, flushPendingDockQueue, say });

  els.bubble?.addEventListener("click", async () => {
    F.ensureBubbleAlwaysHidden();
    F.requestExpandedHeightUpdate();
  });
})(typeof window !== "undefined" ? window : globalThis);
