/* MEKA · Hanna Message Stack Cards */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function cleanDockBadgeLabel(raw, fallbackName) {
    const cleaned = String(raw || fallbackName || "")
      .replace(/^(?:✨|🎶|🔊|🔇|💡|⚠️|🔔|💬|🔒|🔐|⏰|💸|✅|✕|🔋|🪫)\s*/u, "")
      .trim();
    return cleaned || String(fallbackName || "MEKA");
  }

  function resolveDockBadgeVisual(badgeStr, textStr, toneStr, brandKey = "", badgeSvg = "", badgeColor = "", speaker = "") {
    const helper = window.MEKA_ICONS?.resolveDockBadgeIcon;
    if (typeof helper === "function") {
      return helper({ badge: badgeStr, text: textStr, tone: toneStr, brandKey, badgeSvg, badgeColor, speaker });
    }
    return { svg: badgeSvg || window.MEKA_ICONS?.UI_ICONS?.sparkleMini || "", color: badgeColor || "" };
  }

  function createOrUpdateHannaCard(existingCard, item, pos, idx, len, dir) {
    let card = existingCard;
    let headEl;
    let badgeEl;
    let badgeIconEl;
    let badgeTextEl;
    let metaEl;
    let counterEl;
    let timeEl;
    let copyBtn;
    let dismissBtn;
    let textEl;

    const idStr = String(item.id);
    const toneStr = item.tone || "idle";
    const speakerStr = item.speaker || F.getCleanAvatarName(F.skin());
    const badgeStr = F.cleanDockBadgeLabel(item.badge, speakerStr);
    const timeStr = item.time || "";
    const textStr = item.text || "";
    const showCounter = len > 1 && pos === 0;
    const counterStr = showCounter ? `${idx + 1}/${len}` : "";
    const badgeVisual = F.resolveDockBadgeVisual(
      badgeStr,
      textStr,
      toneStr,
      item.brandKey || "",
      item.badgeSvg || "",
      item.badgeColor || "",
      speakerStr
    );
    const badgeSvg = badgeVisual.svg || "";

    if (!card) {
      card = document.createElement("article");
      card.className = "brief-stack__card";

      headEl = document.createElement("div");
      headEl.className = "brief-stack__card-head";

      badgeEl = document.createElement("span");
      badgeEl.className = "brief-stack__card-badge";

      badgeIconEl = document.createElement("span");
      badgeIconEl.className = "brief-stack__card-badge-icon";
      badgeIconEl.setAttribute("aria-hidden", "true");
      if (badgeSvg) F.setSvgIcon(badgeIconEl, badgeSvg);
      if (badgeVisual.color) {
        badgeIconEl.style.setProperty("--badge-icon-color", badgeVisual.color);
      }

      badgeTextEl = document.createElement("span");
      badgeTextEl.className = "brief-stack__card-badge-text";
      badgeTextEl.textContent = badgeStr;

      badgeEl.appendChild(badgeIconEl);
      badgeEl.appendChild(badgeTextEl);
      headEl.appendChild(badgeEl);

      metaEl = document.createElement("div");
      metaEl.className = "brief-stack__card-meta";

      if (showCounter) {
        counterEl = document.createElement("span");
        counterEl.className = "brief-stack__counter";
        counterEl.textContent = counterStr;
        metaEl.appendChild(counterEl);
      }

      timeEl = document.createElement("span");
      timeEl.className = "brief-stack__card-time";
      timeEl.textContent = timeStr;
      timeEl.hidden = !timeStr;
      metaEl.appendChild(timeEl);

      copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "stack-card__copy-btn";
      F.setAttrIfChanged(copyBtn, "data-action", "copy-hanna");
      F.setAttrIfChanged(copyBtn, "data-msg-id", idStr);
      copyBtn.title = "Copiar mensaje";
      copyBtn.setAttribute("aria-label", "Copiar mensaje");
      const copySvg = window.MEKA_ICONS?.UI_ICONS?.copy;
      if (copySvg) F.setSvgIcon(copyBtn, copySvg);
      else copyBtn.textContent = "⧉";
      copyBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        ev?.preventDefault?.();
        const targetId = F.getAttrOrDataset(copyBtn, "data-msg-id");
        void F.copyHannaMessage(targetId, copyBtn);
      });
      copyBtn.hidden = Boolean(S.pendingConfirmId) || !textStr;
      metaEl.appendChild(copyBtn);

      dismissBtn = document.createElement("button");
      dismissBtn.type = "button";
      dismissBtn.className = "stack-card__dismiss-btn";
      F.setAttrIfChanged(dismissBtn, "data-action", "dismiss-hanna");
      F.setAttrIfChanged(dismissBtn, "data-msg-id", idStr);
      dismissBtn.title = "Eliminar";
      dismissBtn.setAttribute("aria-label", "Eliminar");
      const closeSvg = window.MEKA_ICONS?.UI_ICONS?.close;
      if (closeSvg) {
        F.setSvgIcon(dismissBtn, closeSvg);
      } else {
        dismissBtn.textContent = "✕";
      }
      dismissBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        ev?.preventDefault?.();
        const targetId = F.getAttrOrDataset(dismissBtn, "data-msg-id");
        F.dismissHannaMessage(targetId);
      });
      dismissBtn.hidden = Boolean(S.pendingConfirmId);
      metaEl.appendChild(dismissBtn);

      headEl.appendChild(metaEl);

      textEl = document.createElement("p");
      textEl.className = "brief-stack__card-text";
      textEl.textContent = textStr;

      card.appendChild(headEl);
      card.appendChild(textEl);
    } else {
      headEl = card.querySelector?.(".brief-stack__card-head") || card.children?.[0];
      badgeEl = headEl?.querySelector?.(".brief-stack__card-badge") || headEl?.children?.[0];
      badgeIconEl = badgeEl?.querySelector?.(".brief-stack__card-badge-icon") || null;
      badgeTextEl = badgeEl?.querySelector?.(".brief-stack__card-badge-text") || null;
      metaEl = headEl?.querySelector?.(".brief-stack__card-meta") || headEl?.children?.[1];
      counterEl = metaEl?.querySelector?.(".brief-stack__counter") || null;
      timeEl = metaEl?.querySelector?.(".brief-stack__card-time") || null;
      copyBtn = metaEl?.querySelector?.(".stack-card__copy-btn") || null;
      dismissBtn = metaEl?.querySelector?.(".stack-card__dismiss-btn") || null;
      textEl = card.querySelector?.(".brief-stack__card-text") || card.children?.[1];

      if (badgeIconEl && badgeSvg) {
        F.setSvgIcon(badgeIconEl, badgeSvg);
      }
      if (badgeIconEl) {
        if (badgeVisual.color) {
          badgeIconEl.style.setProperty("--badge-icon-color", badgeVisual.color);
        } else {
          badgeIconEl.style.removeProperty("--badge-icon-color");
        }
      }
      if (badgeTextEl) {
        F.setTextIfChanged(badgeTextEl, badgeStr);
      } else if (badgeEl) {
        F.setTextIfChanged(badgeEl, badgeStr);
      }

      if (metaEl) {
        if (showCounter) {
          if (!counterEl) {
            counterEl = document.createElement("span");
            counterEl.className = "brief-stack__counter";
            counterEl.textContent = counterStr;
            if (typeof metaEl.insertBefore === "function") {
              metaEl.insertBefore(counterEl, timeEl || dismissBtn || null);
            } else {
              metaEl.appendChild(counterEl);
            }
          } else {
            F.setTextIfChanged(counterEl, counterStr);
          }
        } else if (counterEl) {
          F.removeChildNode(metaEl, counterEl);
        }

        if (timeEl) {
          F.setTextIfChanged(timeEl, timeStr);
          timeEl.hidden = !timeStr;
        }
        if (copyBtn) {
          copyBtn.hidden = Boolean(S.pendingConfirmId) || !textStr;
          F.setAttrIfChanged(copyBtn, "data-msg-id", idStr);
        }
        if (dismissBtn) {
          dismissBtn.hidden = Boolean(S.pendingConfirmId);
          F.setAttrIfChanged(dismissBtn, "data-msg-id", idStr);
        }
      }
      if (textEl) F.setTextIfChanged(textEl, textStr);
    }

    F.setAttrIfChanged(card, "data-msg-id", idStr);
    F.setAttrIfChanged(card, "data-tone", toneStr);
    F.applyStackPositionAndGlide(card, pos, idx, len, true, dir);
    return card;
  }

  function reconcileHannaStackContainer(container, items, activeIdx, { dir = null, minHeightPx = 56 } = {}) {
    if (!container) return;
    const len = items.length;
    const existingMap = new Map();
    for (const child of Array.from(container.children || [])) {
      const msgId = F.getAttrOrDataset(child, "data-msg-id");
      if (msgId != null && msgId !== "") {
        existingMap.set(msgId, child);
      }
    }

    const orderedNodes = items.map((item, idx) => {
      const pos = (idx - activeIdx + len) % len;
      const existing = existingMap.get(String(item.id)) || null;
      return F.createOrUpdateHannaCard(existing, item, pos, idx, len, dir);
    });

    F.reconcileStackOrder(container, orderedNodes);
    F.setAttrIfChanged(container, "data-stack-count", String(len));
    F.syncStackContainerHeight(container, minHeightPx);
  }

  function renderHannaMessageStacks({ dir = null } = {}) {
    const dock = els.agentReplyDock || F.$("agentReplyDock");
    const dockText = els.agentDockText || F.$("agentDockText");
    const dockSpeaker = els.agentDockSpeaker || F.$("agentDockSpeaker");
    const dockBadge = els.agentDockBadge || F.$("agentDockBadge");
    const dockMeta = els.agentDockMeta || F.$("agentDockMeta");
    const agentStack = els.agentMessageStack || F.$("agentMessageStack");
    const agentCounter = els.agentStackCounter || F.$("agentStackCounter");

    const len = S.hannaMessageHistory.length;
    if (len === 0) {
      S.hannaActiveIndex = 0;
      dock?.classList.remove("has-stack");
      if (agentCounter) {
        F.setTextIfChanged(agentCounter, "1/1");
        agentCounter.hidden = true;
      }
      F.clearStackContainer(agentStack);
      F.requestExpandedHeightUpdate();
      return;
    }

    S.hannaActiveIndex = S.pendingConfirmId
      ? 0
      : Math.max(0, Math.min(S.hannaActiveIndex, len - 1));

    const activeMsg = S.hannaMessageHistory[S.hannaActiveIndex];
    if (dock) {
      dock.classList.add("has-stack");
      F.setAttrIfChanged(dock, "data-tone", activeMsg.tone || "idle");
    }
    if (dockText) F.setTextIfChanged(dockText, activeMsg.text);
    if (dockSpeaker && activeMsg.speaker) F.setTextIfChanged(dockSpeaker, activeMsg.speaker);
    if (dockBadge && activeMsg.badge) F.setTextIfChanged(dockBadge, F.cleanDockBadgeLabel(activeMsg.badge, activeMsg.speaker));
    if (dockMeta && activeMsg.time) F.setTextIfChanged(dockMeta, activeMsg.time);

    const counterLabel = `${S.hannaActiveIndex + 1}/${len}`;
    if (agentCounter) {
      F.setTextIfChanged(agentCounter, counterLabel);
      agentCounter.hidden = len <= 1;
    }

    F.reconcileHannaStackContainer(agentStack, S.hannaMessageHistory, S.hannaActiveIndex, { dir, minHeightPx: 56 });
    if (!agentStack) {
      F.requestExpandedHeightUpdate();
    }
  }

  function setHannaMessageIndex(nextIdx, dir = null) {
    const len = S.hannaMessageHistory.length;
    if (len === 0) {
      S.hannaActiveIndex = 0;
      return 0;
    }
    if (S.pendingConfirmId) {
      S.hannaActiveIndex = 0;
      F.renderHannaMessageStacks();
      return 0;
    }
    const prev = S.hannaActiveIndex;
    const numeric = Number(nextIdx);
    const target = Number.isFinite(numeric) ? ((Math.trunc(numeric) % len) + len) % len : 0;
    S.hannaActiveIndex = target;
    const resolvedDir = dir || (target !== prev ? (target > prev ? "next" : "prev") : null);
    F.renderHannaMessageStacks({ dir: resolvedDir });
    return S.hannaActiveIndex;
  }

  function dismissHannaMessage(msgId) {
    if (msgId == null || msgId === "") return false;
    const idStr = String(msgId);
    const idx = S.hannaMessageHistory.findIndex((m) => String(m?.id) === idStr);
    if (idx === -1) return false;
    S.hannaMessageHistory.splice(idx, 1);
    if (S.hannaMessageHistory.length === 0) {
      S.hannaActiveIndex = 0;
      S.hasDockMessage = false;
      if (els.agentDockText) els.agentDockText.textContent = "";
      if (els.agentDockMeta) els.agentDockMeta.textContent = "";
    } else if (idx < S.hannaActiveIndex) {
      S.hannaActiveIndex = Math.max(0, S.hannaActiveIndex - 1);
    } else if (S.hannaActiveIndex >= S.hannaMessageHistory.length) {
      S.hannaActiveIndex = S.hannaMessageHistory.length - 1;
    }
    F.renderHannaMessageStacks();
    return true;
  }

  async function copyHannaMessage(msgId, btnEl = null) {
    const idStr = String(msgId ?? "");
    const entry = S.hannaMessageHistory.find((m) => String(m?.id) === idStr);
    const txt = String(entry?.text || "").trim();
    if (!txt) return false;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(txt);
        copied = true;
      }
    } catch (_) {
      copied = false;
    }
    if (copied && btnEl) {
      btnEl.dataset.copied = "true";
      btnEl.title = "Copiado";
      const checkSvg = window.MEKA_ICONS?.UI_ICONS?.check;
      const copySvg = window.MEKA_ICONS?.UI_ICONS?.copy;
      if (checkSvg) F.setSvgIcon(btnEl, checkSvg);
      setTimeout(() => {
        delete btnEl.dataset.copied;
        btnEl.title = "Copiar mensaje";
        if (copySvg) F.setSvgIcon(btnEl, copySvg);
      }, 1400);
    }
    if (copied) F.announceLive?.("Mensaje copiado", "polite");
    return copied;
  }

  Object.assign(F, { cleanDockBadgeLabel, resolveDockBadgeVisual, createOrUpdateHannaCard, reconcileHannaStackContainer, renderHannaMessageStacks, setHannaMessageIndex, dismissHannaMessage, copyHannaMessage });
})(typeof window !== "undefined" ? window : globalThis);
