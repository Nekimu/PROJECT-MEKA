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

  function normalizeConfirmClient(rawClient) {
    if (typeof rawClient !== "string") return null;
    const trimmed = rawClient.trim();
    return trimmed ? trimmed.slice(0, 64) : null;
  }

  function formatConfirmClientLabel(client) {
    if (!client) return { label: "Solicita: MEKA", external: false };
    if (client.toLowerCase() === "remoto") return { label: "Solicita: Servicio externo", external: true };
    return { label: `Solicita: ${client}`, external: true };
  }

  function setConfirmDetailsUI(previewRaw, isDanger, opts = {}) {
    const active = opts.active !== undefined ? Boolean(opts.active) : Boolean(S.pendingConfirmId);
    const metaRowEl = els.confirmMetaRow || F.$("confirmMetaRow");
    const clientEl = els.confirmClientBadge || F.$("confirmClientBadge");
    const queueEl = els.confirmQueueBadge || F.$("confirmQueueBadge");
    const pathsEl = els.confirmPaths || F.$("confirmPaths");
    const previewEl = els.confirmPreview || F.$("confirmPreview");
    const dangerBadgeEl = els.confirmDangerBadge || F.$("confirmDangerBadge");
    const { label: clientLabel, external } = formatConfirmClientLabel(opts.client || null);
    const queueLen = Number(opts.queueLength) || 0;
    const paths = Array.isArray(opts.paths) ? opts.paths.filter((p) => p != null && String(p).trim()) : [];
    const previewText = String(previewRaw || "").trim().slice(0, 600);

    if (metaRowEl) metaRowEl.hidden = !active;
    if (clientEl) {
      clientEl.textContent = active ? clientLabel : "";
      clientEl.hidden = !active;
      if (active) clientEl.dataset.external = external ? "true" : "false";
      else delete clientEl.dataset.external;
    }
    if (queueEl) { queueEl.textContent = active && queueLen > 1 ? `${queueLen} pendientes` : ""; queueEl.hidden = !(active && queueLen > 1); }
    if (pathsEl) { pathsEl.textContent = active && paths.length > 0 ? `Archivos: ${paths.map((p) => String(p)).join(", ")}` : ""; pathsEl.hidden = !(active && paths.length > 0); }
    if (previewEl) { previewEl.textContent = active ? previewText : ""; previewEl.hidden = !(active && previewText); }
    if (dangerBadgeEl) dangerBadgeEl.hidden = !(active && isDanger);
    if (els.agentReplyDock) {
      if (active && isDanger) els.agentReplyDock.dataset.danger = "true";
      else delete els.agentReplyDock.dataset.danger;
    }
  }

  function setConfirmButtonsGuard(locked) {
    clearTimeout(S.confirmGuardTimer);
    S.confirmGuardTimer = null;
    const isLocked = Boolean(locked);
    if (els.confirmApprove) els.confirmApprove.disabled = isLocked;
    if (els.confirmReject) els.confirmReject.disabled = isLocked;
    if (isLocked) {
      S.confirmGuardTimer = setTimeout(() => {
        S.confirmGuardTimer = null;
        if (els.confirmApprove) els.confirmApprove.disabled = false;
        if (els.confirmReject) els.confirmReject.disabled = false;
      }, 350);
    }
  }

  function updateConfirmQueueBadge() {
    const queueEl = els.confirmQueueBadge || F.$("confirmQueueBadge");
    const len = S.confirmQueue.length;
    if (queueEl) { queueEl.textContent = len > 1 ? `${len} pendientes` : ""; queueEl.hidden = len <= 1; }
  }

  function renderActiveConfirmation({ silentPulse = false } = {}) {
    const active = S.confirmQueue[0] || null;
    if (!active) {
      S.pendingConfirmId = null;
      setConfirmButtonsGuard(false);
      if (els.confirmBar) { delete els.confirmBar.dataset.confirmId; els.confirmBar.hidden = true; }
      if (els.confirmApprove) delete els.confirmApprove.dataset.confirmId;
      if (els.confirmReject) delete els.confirmReject.dataset.confirmId;
      if (els.bubbleTag) els.bubbleTag.hidden = true;
      setConfirmDetailsUI("", false, { active: false });
      if (els.agentReplyDock) delete els.agentReplyDock.dataset.confirmPending;
      return false;
    }
    S.pendingConfirmId = active.id;
    if (els.confirmBar) { els.confirmBar.dataset.confirmId = active.id; els.confirmBar.hidden = false; }
    if (els.confirmApprove) els.confirmApprove.dataset.confirmId = active.id;
    if (els.confirmReject) els.confirmReject.dataset.confirmId = active.id;
    if (els.bubbleTag) els.bubbleTag.hidden = false;
    if (els.agentReplyDock) els.agentReplyDock.dataset.confirmPending = "true";
    setConfirmDetailsUI(active.preview, active.danger, {
      active: true, client: active.client, paths: active.paths, queueLength: S.confirmQueue.length,
    });
    const promptText = `¿Autorizas ${active.action || "ejecutar esta acción"}?`;
    F.updateAgentDock(promptText, { tone: "reminder", badge: "🔐 Autorización", animate: "catch" });
    setConfirmButtonsGuard(true);

    const ttl = Math.max(2000, active.expiresAtMs - Date.now());
    if (!silentPulse && !S.notchExpanded) {
      if (S.pet.autoExpandEvents) {
        if (!S.wasCollapsedBeforeMomentary) F.expandNotchTemporarily(ttl + 1000);
      } else {
        if (S.activeBrief !== "avatar" && S.userPinnedBrief !== "media" && S.userPinnedBrief !== "notif") F.setActiveBrief("avatar", { syncView: false });
        F.triggerIslandSubtlePulse("surprise", `${active.danger ? "⚠️" : "🔐"} ${promptText}`);
      }
    } else {
      F.requestExpandedHeightUpdate();
    }
    return true;
  }

  function enqueueConfirmation(rawData) {
    if (!rawData || typeof rawData !== "object") return false;
    const id = String(rawData.id || `confirm-${Date.now()}`);
    if (S.confirmQueue.some((c) => c.id === id)) return false;

    const client = normalizeConfirmClient(rawData.client);
    const details = rawData.details && typeof rawData.details === "object" ? rawData.details : {};
    const paths = Array.isArray(details.paths) ? details.paths.filter((p) => p != null && String(p).trim()).map((p) => String(p)) : [];
    const expSec = Number(rawData.expires_at);
    const timeoutSec = Number(rawData.timeout);
    const expiresAtMs = (Number.isFinite(expSec) && expSec > 0)
      ? Math.round(expSec * 1000)
      : Date.now() + ((Number.isFinite(timeoutSec) && timeoutSec > 0) ? Math.round(timeoutSec * 1000) : 120_000);
    const entry = {
      id, action: String(rawData.action || "ejecutar esta acción"), client,
      danger: Boolean(details.danger), preview: typeof details.preview === "string" ? details.preview : "",
      paths, expiresAtMs,
      timerId: setTimeout(() => F.expireConfirmationById?.(id), Math.max(1500, expiresAtMs - Date.now())),
    };
    const wasEmpty = S.confirmQueue.length === 0;
    S.confirmQueue.push(entry);
    if (wasEmpty) {
      clearTimeout(S.transientTimer);
      S.transientTimer = null;
      F.show?.("thinking");
      renderActiveConfirmation({ fromQueueAdvance: false });
    } else {
      updateConfirmQueueBadge();
      F.announceLive?.(`Nueva solicitud en cola (${S.confirmQueue.length} pendientes)`, "polite");
    }
    return true;
  }

  function expireConfirmationById(id) {
    const idx = S.confirmQueue.findIndex((c) => c.id === String(id));
    if (idx === -1) return false;
    const [removed] = S.confirmQueue.splice(idx, 1);
    clearTimeout(removed.timerId);
    if (idx > 0) { updateConfirmQueueBadge(); return true; }
    if (S.confirmQueue.length > 0) {
      renderActiveConfirmation({ fromQueueAdvance: true });
      F.showStageFeedbackToast?.("Una autorización caducó · siguiente pendiente", { durationMs: 2200 });
      return true;
    }
    renderActiveConfirmation();
    if (!F.flushPendingDockQueue()) {
      F.updateAgentDock("Tiempo de espera de autorización agotado.", { tone: "idle", badge: "⏱️ Expirado", animate: "update" });
      F.requestExpandedHeightUpdate();
    }
    return true;
  }

  function handleConfirmationResolved(d = {}) {
    const targetId = d?.id != null && String(d.id) !== "" ? String(d.id) : null;
    const idx = targetId ? S.confirmQueue.findIndex((c) => c.id === targetId) : (S.confirmQueue.length ? 0 : -1);
    if (idx === -1) return false;
    const [removed] = S.confirmQueue.splice(idx, 1);
    clearTimeout(removed.timerId);
    if (idx > 0) { updateConfirmQueueBadge(); return true; }
    if (S.confirmQueue.length > 0) {
      renderActiveConfirmation({ fromQueueAdvance: true });
      F.showStageFeedbackToast?.(d?.approved ? "Autorizado externamente · siguiente pendiente" : "Solicitud cerrada · siguiente pendiente", { durationMs: 2200 });
      return true;
    }
    const hadQueued = S.pendingDockQueue.length > 0;
    renderActiveConfirmation();
    F.ensureBubbleAlwaysHidden();
    if (d.approved) {
      F.play("celebrate", `Autorizado por ${d.by || "usuario"} ✨`, { directToDock: true, dockTone: "reply", dockBadge: "✅ Autorizado" });
    } else {
      F.play("idle", d.by === "timeout" ? "Tiempo de espera de autorización agotado." : "Acción cancelada.", { directToDock: true, dockTone: "idle", dockBadge: "✕ Cancelado" });
    }
    if (hadQueued) {
      const seqAfterResolve = S.dockUpdateSeq;
      setTimeout(() => { if (!S.pendingConfirmId && S.dockUpdateSeq === seqAfterResolve) F.flushPendingDockQueue(); }, 1600);
    }
    return true;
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
        enqueueConfirmation({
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
    setConfirmDetailsUI("", false, { active: false });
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

  function resolveConfirmation(approved, expectedId = null) {
    if ((els.confirmApprove?.disabled || els.confirmReject?.disabled) && expectedId !== "__force__") return false;
    const active = S.confirmQueue[0] || null;
    if (active && expectedId && expectedId !== "__force__" && String(expectedId) !== active.id) return false;
    const id = active ? active.id : (S.pendingConfirmId || "manual");
    const sent = Boolean(S.core?.send?.({ type: "user.confirm", data: { id, approved: Boolean(approved) } }));
    if (!sent) {
      setConfirmButtonsGuard(false);
      const errMsg = S.core?.authError
        ? "Error de token (401): no se pudo enviar la confirmación"
        : "Sin conexión con MEKA Core: no se pudo enviar tu respuesta";
      F.logActivity?.("user.confirm.error", `${id} → ${errMsg}`);
      F.showStageFeedbackToast?.(errMsg, { durationMs: 3200 });
      F.announceLive?.(errMsg, "assertive");
      return false;
    }
    const hadQueued = S.pendingDockQueue.length > 0;
    if (active) {
      S.confirmQueue.shift();
      clearTimeout(active.timerId);
    }
    clearTimeout(S.bubbleTimer);
    F.logActivity("user.confirm", `${id} → ${approved ? "permitido" : "cancelado"}`);

    if (S.confirmQueue.length > 0) {
      renderActiveConfirmation({ fromQueueAdvance: true });
      F.showStageFeedbackToast?.(
        approved ? "Autorizado ✓ · siguiente pendiente" : "Cancelado · siguiente pendiente",
        { durationMs: 2200 }
      );
      return true;
    }

    S.pendingBubbleDock = null;
    renderActiveConfirmation();
    F.ensureBubbleAlwaysHidden();

    if (approved) {
      F.play("celebrate", "Autorizado. Ejecutando operación ✨", {
        directToDock: true,
        dockTone: "reply",
        dockBadge: "✅ Autorizado",
      });
    } else {
      F.play("idle", "Operación cancelada.", {
        directToDock: true,
        dockTone: "idle",
        dockBadge: "✕ Cancelado",
      });
    }

    if (hadQueued) {
      const seqAfterResolve = S.dockUpdateSeq;
      setTimeout(() => {
        if (!S.pendingConfirmId && S.dockUpdateSeq === seqAfterResolve) {
          F.flushPendingDockQueue();
        }
      }, 1600);
    }
    return true;
  }

  Object.assign(F, {
    updateAgentDock, ensureBubbleAlwaysHidden, setConfirmDetailsUI, flushBubbleToDock, flushPendingDockQueue,
    say, resolveConfirmation, normalizeConfirmClient, formatConfirmClientLabel,
    enqueueConfirmation, expireConfirmationById, handleConfirmationResolved, updateConfirmQueueBadge,
  });

  els.confirmApprove?.addEventListener("click", (event) => {
    event?.stopPropagation?.();
    const expectedId = els.confirmBar?.dataset?.confirmId || S.pendingConfirmId || null;
    F.resolveConfirmation(true, expectedId);
  });
  els.confirmReject?.addEventListener("click", (event) => {
    event?.stopPropagation?.();
    const expectedId = els.confirmBar?.dataset?.confirmId || S.pendingConfirmId || null;
    F.resolveConfirmation(false, expectedId);
  });

  els.bubble?.addEventListener("click", async () => {
    F.ensureBubbleAlwaysHidden();
    F.requestExpandedHeightUpdate();
  });
})(typeof window !== "undefined" ? window : globalThis);
