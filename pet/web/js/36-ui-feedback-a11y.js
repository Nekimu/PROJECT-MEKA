/* MEKA · Status Pills, Live Timestamps, Toast Undo, Composite Outfits & A11y */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const F = M.fn;
  const els = M.els;

  let feedbackTimer = null;
  let undoHandler = null;

  function announceLive(message, priority = "polite") {
    const msg = String(message || "").trim();
    if (!msg) return;
    const id = priority === "assertive" ? "ariaLiveAssertive" : "ariaLivePolite";
    const el = F.$?.(id) || (typeof document !== "undefined" ? document.getElementById(id) : null);
    if (!el) return;
    el.textContent = "";
    const apply = () => { el.textContent = msg; };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(apply);
    else apply();
  }

  function syncStatusPills() {
    const privEl = F.$?.("privateBadge");
    if (privEl) privEl.hidden = !Boolean(S.sessionPrivate || S.pet?.privateMode);

    const budgetEl = F.$?.("budgetBadge");
    const budgetTextEl = F.$?.("budgetBadgeText");
    const b = S.cloudBudget;
    const showBudget = Boolean(b && (b.exhausted || (typeof b.percent === "number" && b.percent >= 80)));
    if (budgetEl) {
      budgetEl.hidden = !showBudget;
      if (showBudget) {
        if (b.exhausted) {
          budgetEl.setAttribute("data-exhausted", "true");
          if (budgetTextEl) budgetTextEl.textContent = "Local";
          budgetEl.title = "Presupuesto nube agotado · Modelo local activo";
        } else {
          budgetEl.removeAttribute("data-exhausted");
          const pct = Math.round(Number(b.percent) || 0);
          if (budgetTextEl) budgetTextEl.textContent = `API ${pct}%`;
          budgetEl.title = `Presupuesto nube al ${pct}%`;
        }
      }
    }

    const offlineEl = F.$?.("coreOfflineBadge");
    if (offlineEl) {
      const isAuthErr = Boolean(S.core?.authError);
      offlineEl.hidden = isAuthErr ? false : Boolean(S.core?.connected || !S.core?.offline);
      const offlineTextEl = offlineEl.querySelector?.(".stage__status-pill-text");
      if (isAuthErr) {
        const authLabel = "Error de token (401) · Revisa el token en Ajustes";
        offlineEl.title = authLabel;
        offlineEl.setAttribute?.("aria-label", authLabel);
        if (offlineEl.dataset) offlineEl.dataset.authError = "true";
        else offlineEl.setAttribute?.("data-auth-error", "true");
        if (offlineTextEl) offlineTextEl.textContent = "Error 401";
      } else {
        offlineEl.title = "Core desconectado (clic para reintentar)";
        offlineEl.setAttribute?.("aria-label", "Core desconectado, reintentar conexión");
        if (offlineEl.dataset) delete offlineEl.dataset.authError;
        offlineEl.removeAttribute?.("data-auth-error");
        if (offlineTextEl) offlineTextEl.textContent = "Sin Core";
      }
    }

    const meterEl = F.$?.("coreBudgetMeter");
    const barEl = F.$?.("coreBudgetBar");
    const labelEl = F.$?.("coreBudgetLabel");
    const pctEl = F.$?.("coreBudgetPct");
    if (meterEl && b && typeof b.percent === "number") {
      const pct = Math.max(0, Math.min(100, Math.round(b.percent)));
      meterEl.hidden = false;
      if (b.exhausted) meterEl.setAttribute("data-exhausted", "true");
      else meterEl.removeAttribute("data-exhausted");
      if (barEl) barEl.value = pct;
      if (pctEl) pctEl.textContent = `${pct}%`;
      if (labelEl) {
        const spent = typeof b.spent_usd === "number" ? `$${b.spent_usd.toFixed(2)}` : "";
        const lim = typeof b.limit_usd === "number" && b.limit_usd > 0 ? `$${b.limit_usd.toFixed(2)}` : "";
        labelEl.textContent = b.exhausted
          ? "API nube pausada · Local"
          : (spent && lim ? `Presupuesto API (${spent}/${lim})` : "Presupuesto API");
      }
    } else if (meterEl) {
      meterEl.hidden = true;
    }
  }

  function refreshVisibleRelativeTimes() {
    if (typeof document === "undefined") return;
    if (S.stageView === "notifs" && els.stageNotifList) {
      const nodes = els.stageNotifList.querySelectorAll?.(".notif-item__time[data-ts-ms]") || [];
      for (const el of nodes) {
        const ms = Number(el.getAttribute?.("data-ts-ms") || el.dataset?.tsMs);
        if (Number.isFinite(ms) && ms > 0 && F.formatNotifTime) {
          F.setTextIfChanged?.(el, F.formatNotifTime(ms / 1000));
        }
      }
    }
    if (S.stageView === "hero") {
      const meta = els.agentDockMeta || F.$?.("agentDockMeta");
      const ms = Number(meta?.getAttribute?.("data-ts-ms") || meta?.dataset?.tsMs);
      if (meta && Number.isFinite(ms) && ms > 0 && F.formatNotifTime) {
        F.setTextIfChanged?.(meta, F.formatNotifTime(ms / 1000));
      }
    }
  }

  function hideStageFeedbackToast() {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
    undoHandler = null;
    const toast = F.$?.("stageFeedbackToast");
    const btn = F.$?.("stageFeedbackUndoBtn");
    if (btn) btn.hidden = true;
    if (toast) toast.hidden = true;
  }

  function showStageFeedbackToast(text, { durationMs = 2600, undoLabel = "Deshacer", onUndo = null } = {}) {
    const toast = F.$?.("stageFeedbackToast");
    const textEl = F.$?.("stageFeedbackText");
    const undoBtn = F.$?.("stageFeedbackUndoBtn");
    if (!toast || !textEl) return;
    clearTimeout(feedbackTimer);
    textEl.textContent = String(text || "");
    undoHandler = typeof onUndo === "function" ? onUndo : null;
    if (undoBtn) {
      undoBtn.textContent = undoLabel;
      undoBtn.hidden = !undoHandler;
    }
    toast.hidden = false;
    F.announceLive?.(text, "polite");
    feedbackTimer = setTimeout(hideStageFeedbackToast, Math.max(1200, Number(durationMs) || 2600));
  }

  function renderCompositeOutfitCards(containerEl, cat, onSelectOutfit) {
    if (!containerEl || !cat?.outfits) return;
    for (const [id, spec] of Object.entries(cat.outfits)) {
      if (!spec || !spec.inherits) continue;
      const baseSkin = (M.cfg?.CATALOG?.skins || root.MEKA_CATALOG?.skins || {})[spec.inherits];
      if (!baseSkin) continue;
      const isActive = S.pet?.skin === spec.inherits && S.pet?.outfit === id;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `skin-card skin-card--outfit${isActive ? " is-active" : ""}`;
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(isActive));

      const wrap = document.createElement("span");
      wrap.className = "skin-card__thumb-wrap";
      const bodyImg = document.createElement("img");
      bodyImg.className = "skin-card__thumb";
      bodyImg.src = spec.fullBody || baseSkin.sprites?.idle || "";
      bodyImg.alt = "";
      bodyImg.loading = "lazy";
      wrap.appendChild(bodyImg);

      const headSrc = cat?.skinParts?.[spec.inherits]?.heads?.sleep_cozy || cat?.skinParts?.[spec.inherits]?.heads?.default;
      if (headSrc && spec.fullBody) {
        const headImg = document.createElement("img");
        headImg.className = "skin-card__thumb skin-card__thumb--head";
        headImg.src = headSrc;
        headImg.alt = "";
        headImg.loading = "lazy";
        wrap.appendChild(headImg);
      }

      const info = document.createElement("span");
      info.className = "skin-card__info";
      const name = document.createElement("strong");
      name.className = "skin-card__name";
      const cleanName = String(spec.name || id).replace(/^Disfraz\s*·\s*/i, "").trim();
      name.textContent = `${baseSkin.name} · ${cleanName}${isActive ? " ✓" : ""}`;
      const meta = document.createElement("small");
      meta.className = "skin-card__meta";
      meta.textContent = spec.description || `Pijama heredado`;
      info.append(name, meta);
      card.append(wrap, info);
      card.addEventListener("click", () => {
        onSelectOutfit?.(id);
        showStageFeedbackToast(`${baseSkin.name} · ${cleanName} ✓`, { durationMs: 1800 });
      });
      containerEl.append(card);
    }
  }

  function setupUiFeedbackAndA11y() {
    if (S.uiFeedbackBound) return;
    S.uiFeedbackBound = true;
    F.$?.("stageFeedbackUndoBtn")?.addEventListener?.("click", (ev) => {
      ev?.stopPropagation?.();
      const fn = undoHandler;
      hideStageFeedbackToast();
      if (typeof fn === "function") fn();
    });
    F.$?.("coreOfflineBadge")?.addEventListener?.("click", (ev) => {
      ev?.stopPropagation?.();
      if (S.core?.authError && typeof F.setSettingsCardOpen === "function") {
        F.setSettingsCardOpen(true);
        return;
      }
      F.connectCore?.(S.core?.url, S.core?.token);
    });
    const bindKeyActivate = (el, handler) => {
      el?.addEventListener?.("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          handler();
        }
      });
    };
    bindKeyActivate(els.skinBadge || F.$?.("skinBadge"), () => F.setNotchExpanded?.(!S.notchExpanded));
    bindKeyActivate(els.compactNotifAvatarTrigger || F.$?.("compactNotifAvatarTrigger"), () => F.openCompactNotifTarget?.());

    const tabOrder = [F.$?.("notifSystemBtn"), F.$?.("notifRadarBtn"), F.$?.("proactiveAskBtn")].filter(Boolean);
    tabOrder.forEach((btn, i) => {
      btn.addEventListener?.("keydown", (ev) => {
        if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
        ev.preventDefault?.();
        const nextIdx = (i + (ev.key === "ArrowRight" ? 1 : -1) + tabOrder.length) % tabOrder.length;
        tabOrder[nextIdx].focus?.();
        tabOrder[nextIdx].click?.();
      });
    });

    if (typeof document !== "undefined") {
      setTimeout(setupUiFeedbackAfterReady, 0);
    }
  }

  function setupUiFeedbackAfterReady() {
    syncStatusPills();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading" && typeof document.addEventListener === "function") {
      document.addEventListener("DOMContentLoaded", setupUiFeedbackAndA11y, { once: true });
    } else {
      setupUiFeedbackAndA11y();
    }
  }

  Object.assign(F, {
    announceLive,
    syncStatusPills,
    refreshVisibleRelativeTimes,
    showStageFeedbackToast,
    hideStageFeedbackToast,
    renderCompositeOutfitCards,
    setupUiFeedbackAndA11y,
  });
})(typeof window !== "undefined" ? window : globalThis);
