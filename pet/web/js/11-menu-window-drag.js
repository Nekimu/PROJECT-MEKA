/* MEKA · Context Menu, Window Controls & Pointer Drag */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function hideTemporarilyForScreenshot(seconds = 10) {
    clearTimeout(S.screenshotHideTimer);
    els.stage?.classList.add("is-screenshot-hidden");
    if (typeof window.mekaHideTemporarily === "function") {
      window.mekaHideTemporarily(seconds);
      return;
    }
    if (typeof window.mekaSetWindowVisible === "function") {
      window.mekaSetWindowVisible(false);
    }
    S.screenshotHideTimer = setTimeout(() => {
      F.restoreScreenshotHidden();
    }, seconds * 1000);
  }

  function restoreFromNativeTempHide() {
    clearTimeout(S.screenshotHideTimer);
    els.stage?.classList.remove("is-screenshot-hidden");
  }

  function restoreScreenshotHidden() {
    clearTimeout(S.screenshotHideTimer);
    els.stage?.classList.remove("is-screenshot-hidden");
    if (typeof window.mekaSetWindowVisible === "function") {
      window.mekaSetWindowVisible(true);
    }
  }

  function hideToSystemTray(event) {
    event?.stopPropagation();
    F.setNotchExpanded(false);
    if (typeof window.mekaHideToTray === "function") {
      window.mekaHideToTray();
      return;
    }
    if (typeof window.mekaSetWindowVisible === "function") {
      window.mekaSetWindowVisible(false);
    }
  }

  function centerNotch() {
    if (typeof window.mekaCenterNotch === "function") {
      window.mekaCenterNotch();
    }
  }

  function toggleDodge() {
    if (typeof window.mekaToggleDodge === "function") {
      window.mekaToggleDodge();
    }
  }

  function closeMekaApplication(event) {
    event?.stopPropagation();
    if (typeof window.mekaCloseWindow === "function") {
      window.mekaCloseWindow();
      return;
    }
    window.close();
  }

  function menuItems() {
    const items = [];
    if (S.notificationInbox.length > 0) {
      const topNotif = S.notificationInbox[0];
      const emoji = F.getNotificationEmoji(topNotif.app, topNotif.title, topNotif.body, topNotif.aumid);
      items.push(
        [`${emoji} Notificación: ${topNotif.app || "App"} (Abrir)`, () => F.openNotification(topNotif.id)],
        [`✕ Marcar como vista (${topNotif.app || "App"})`, () => F.dismissNotification(topNotif.id)]
      );
      if (S.notificationInbox.length > 1) {
        items.push([`🧹 Limpiar todas (${S.notificationInbox.length})`, () => F.clearAllNotifications()]);
      }
      items.push("sep");
    }
    items.push(
      ["⚙️ Ajustes y modos", () => F.setSettingsCardOpen(true)],
      [
        S.focusActive ? "🎯 Modo concentración: ON" : "🎯 Modo concentración: OFF",
        () => (S.focusActive ? F.stopFocus() : F.startFocus()),
      ],
      [
        S.pet.glass === "liquid" ? "💧 Estilo: Liquid Glass" : "🌑 Estilo: Normal Oscuro",
        () => F.setGlassMode(S.pet.glass === "liquid" ? "normal" : "liquid"),
      ],
      [
        S.pet.privateMode ? "🔒 Modo privado: ON" : "🔓 Modo privado: OFF",
        () => F.setPrivateMode(!S.pet.privateMode),
      ],
      ["✨ ¿Qué tengo pendiente?", () => F.triggerProactiveCheck()],
      [S.pet.sleeping ? "☀️ Activar" : "😴 Modo reposo", () => (S.pet.sleeping ? F.wake() : F.sleep())],
      "sep",
      ["📸 Ocultar 10s (para captura)", () => F.hideTemporarilyForScreenshot(10)],
      ["↔ Esquivar centro / Volver", F.toggleDodge],
      ["🎯 Centrar en pantalla", F.centerNotch],
    );
    if (!C.IS_DESKTOP) items.push(["🗗 Ventana flotante", F.launchPopout]);
    if (F.hasNativeHost()) {
      items.push(
        "sep",
        ["📥 Ocultar en la bandeja", () => F.hideToSystemTray()],
        ["✖ Cerrar aplicación", () => window.mekaCloseWindow?.()]
      );
    }
    return items;
  }

  function openMenu(clientX, clientY) {
    els.menu.replaceChildren();
    for (const item of F.menuItems()) {
      const li = document.createElement("li");
      if (item === "sep") {
        li.className = "sep";
      } else if (typeof item === "string") {
        li.className = "title";
        li.textContent = item;
      } else {
        const [label, action] = item;
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.textContent = label;
        button.addEventListener("click", () => {
          F.closeMenu();
          action();
        });
        li.append(button);
      }
      els.menu.append(li);
    }
    F.showElement(els.menu);
    try { els.menu.showPopover?.(); } catch (_) {}
    const stage = els.stage.getBoundingClientRect();
    const isTopLayer = typeof els.menu.matches === "function" && els.menu.matches(":popover-open");
    const menuW = els.menu.offsetWidth || 184;
    const menuH = els.menu.offsetHeight || 220;
    let left;
    let top;
    if (isTopLayer) {
      const minL = Math.max(8, stage.left + 8);
      const maxL = Math.max(minL, Math.min((window.innerWidth || stage.right) - menuW - 8, stage.right - menuW - 8));
      const minT = Math.max(8, stage.top + 8);
      const maxT = Math.max(minT, Math.min((window.innerHeight || stage.bottom) - menuH - 8, stage.bottom - menuH - 8));
      left = Math.min(Math.max(clientX, minL), maxL);
      top = Math.min(Math.max(clientY, minT), maxT);
    } else {
      left = Math.max(8, Math.min(Math.max(clientX - stage.left, 8), stage.width - menuW - 8));
      top = Math.max(8, Math.min(Math.max(clientY - stage.top, 8), stage.height - menuH - 8));
    }
    els.menu.style.insetInlineStart = `${left}px`;
    els.menu.style.insetBlockStart = `${top}px`;
    els.menu.style.insetInlineEnd = "auto";
    els.menu.style.insetBlockEnd = "auto";
    els.menu.querySelector("button")?.focus();
    if (typeof window.mekaSetInteractiveOverlay === "function") {
      window.mekaSetInteractiveOverlay(true);
    }
  }

  function closeMenu() {
    try { els.menu.hidePopover?.(); } catch (_) {}
    F.hideElement(els.menu);
    if (typeof window.mekaSetInteractiveOverlay === "function") {
      window.mekaSetInteractiveOverlay(false);
    }
  }

  Object.assign(F, { hideTemporarilyForScreenshot, restoreFromNativeTempHide, restoreScreenshotHidden, hideToSystemTray, centerNotch, toggleDodge, closeMekaApplication, menuItems, openMenu, closeMenu, startWindowDrag, endPress });

  if (els.menu && !els.menu.dataset?.popoverBound) {
    if (els.menu.dataset) els.menu.dataset.popoverBound = "1";
    els.menu.addEventListener?.("toggle", (event) => {
      if (event?.newState === "closed" && !els.menu.hidden) {
        F.hideElement(els.menu);
        if (typeof window.mekaSetInteractiveOverlay === "function") {
          window.mekaSetInteractiveOverlay(false);
        }
      }
    });
  }

  document.addEventListener("pointerdown", (event) => {
    if (!els.menu.hidden && !els.menu.contains(event.target)) F.closeMenu();
  });

  // ------------------------------------------------------------------ puntero: interactuar, arrastrar, menú

  function startWindowDrag() {
    if (typeof window.mekaStartDrag === "function") {
      window.mekaStartDrag();
    }
  }
  const stageTop = F.$("stageTop") || document.querySelector(".stage__top");
  stageTop?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("button") || event.target.closest("input")) return;
    S.stageTopPress = { x: event.clientX, y: event.clientY, moved: false };
  });

  stageTop?.addEventListener("pointermove", (event) => {
    if (!S.stageTopPress) return;
    const dx = event.clientX - S.stageTopPress.x;
    const dy = event.clientY - S.stageTopPress.y;
    if (!S.stageTopPress.moved && Math.hypot(dx, dy) >= 6) {
      S.stageTopPress.moved = true;
      S.stageWasDragged = true;
      if (F.hasNativeHost()) {
        F.startWindowDrag();
      }
    }
  });

  stageTop?.addEventListener("pointerup", () => {
    S.stageTopPress = null;
  });
  stageTop?.addEventListener("pointercancel", () => {
    S.stageTopPress = null;
  });
  stageTop?.addEventListener("dblclick", (event) => {
    if (event.target.closest("button") || event.target.closest("input")) return;
    F.centerNotch();
  });

  els.pet?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const curOff = (S.offset ||= { x: 0, y: 0 });
    S.press = { x: event.clientX, y: event.clientY, ox: curOff.x, oy: curOff.y, moved: false };
    S.press.long = setTimeout(() => {
      if (S.press && !S.press.moved) {
        F.openMenu(S.press.x, S.press.y);
        S.press = null;
      }
    }, 600);
    els.pet.setPointerCapture?.(event.pointerId);
  });

  els.pet?.addEventListener("pointermove", (event) => {
    if (!S.press) return;
    const dx = event.clientX - S.press.x;
    const dy = event.clientY - S.press.y;
    if (!S.press.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      S.press.moved = true;
      clearTimeout(S.press.long);
      if (F.hasNativeHost()) {
        try {
          els.pet.releasePointerCapture?.(event.pointerId);
        } catch (_) {}
        S.press = null;
        F.startWindowDrag();
        return;
      }
      els.pet.classList.add("is-dragging");
    }
    const curOff = (S.offset ||= { x: 0, y: 0 });
    curOff.x = Math.max(-80, Math.min(80, S.press.ox + dx));
    curOff.y = Math.max(-90, Math.min(30, S.press.oy + dy));
    els.pet.style.translate = `${curOff.x}px ${curOff.y}px`;
  });

  function endPress(event, cancelled) {
    if (!S.press) return;
    clearTimeout(S.press.long);
    const wasDrag = S.press.moved;
    S.press = null;
    els.pet.classList.remove("is-dragging");
    if (!wasDrag && !cancelled) F.onPetClick();
  }

  els.pet?.addEventListener("pointerup", (event) => F.endPress(event, false));
  els.pet?.addEventListener("pointercancel", (event) => F.endPress(event, true));
  els.pet?.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    F.openMenu(event.clientX, event.clientY);
  });
  els.pet?.addEventListener("keydown", (event) => {
    if (F.isInputLikeElement(event.target)) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      F.onPetClick();
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const rect = els.pet.getBoundingClientRect();
      F.openMenu(rect.left + rect.width / 2, rect.top + 20);
    }
  });
  els.pet?.addEventListener("dblclick", (event) => {
    event.stopPropagation();
    if (S.pet.sleeping || S.isAutoSleeping) {
      F.wake({ quiet: true });
    }
    S.petDoubleClickToggle = !S.petDoubleClickToggle;
    const specialMood = S.petDoubleClickToggle ? "love" : "excited";
    const burstParticle = specialMood === "love" ? "💖" : "🌟";
    F.triggerSquashAndStretch();
    F.play(specialMood, F.line(specialMood), { suppressAutoExpand: true });
    F.spawnParticles(burstParticle, 8);
    F.spawnMiniParticles(specialMood === "love" ? "heart" : "🌟", 4);
  });
})(typeof window !== "undefined" ? window : globalThis);
