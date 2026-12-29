/* MEKA · FIFO Confirmation Queue, Client Anti-Spoofing & Guard */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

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
    setConfirmDetailsUI, resolveConfirmation, normalizeConfirmClient, formatConfirmClientLabel,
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

})(typeof window !== "undefined" ? window : globalThis);
