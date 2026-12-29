/* MEKA · Media, Proactive & Notification Controls */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function setupControlsMedia() {
    (els.mediaPrev || F.$("mediaPrev"))?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      void F.sendMediaAction("previous");
    });
    (els.mediaPlayPause || F.$("mediaPlayPause"))?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      void F.sendMediaAction("play_pause");
    });
    (els.mediaNext || F.$("mediaNext"))?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      void F.sendMediaAction("next");
    });

    const mediaBarEl = els.mediaBar || F.$("mediaBar");
    const mediaProgEl = els.mediaProgressNative || F.$("mediaProgressNative");
    let mediaScrubActive = false;
    const applySafeMediaScrub = (targetEl, event) => {
      try {
        const barNode = targetEl || mediaBarEl || mediaProgEl;
        if (!barNode) return;
        const rect = typeof barNode.getBoundingClientRect === "function"
          ? barNode.getBoundingClientRect()
          : null;
        let ratio = 0.5;
        if (rect && Number(rect.width) > 0 && Number.isFinite(Number(event?.clientX))) {
          ratio = Math.max(0, Math.min(1, (Number(event.clientX) - Number(rect.left || 0)) / Number(rect.width)));
        }
        const pctStr = `${(ratio * 100).toFixed(2)}%`;
        if (S.activeMedia && Number(S.activeMedia.duration) > 0) {
          const nextSec = ratio * Number(S.activeMedia.duration);
          S.activeMedia.position = nextSec;
          S.activeMediaSyncedPos = nextSec;
          S.activeMediaSyncedAt = S.activeMedia.playing ? Date.now() : 0;
          F.renderMediaProgress();
          if (typeof window.mekaMediaSeek === "function") {
            Promise.resolve(window.mekaMediaSeek(Math.round(nextSec))).catch(() => {});
          }
        } else {
          if (els.mediaBarFill) els.mediaBarFill.style.inlineSize = pctStr;
          if (els.mediaProgressNative) els.mediaProgressNative.value = ratio * 100;
          mediaBarEl?.style?.setProperty?.("--media-progress", pctStr);
        }
      } catch (_) {}
    };
    mediaBarEl?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      applySafeMediaScrub(mediaBarEl, event);
    });
    mediaBarEl?.addEventListener("pointerdown", (event) => {
      if (event?.button != null && event.button !== 0) return;
      event?.stopPropagation?.();
      mediaScrubActive = true;
      try {
        mediaBarEl.setPointerCapture?.(event.pointerId);
      } catch (_) {}
      applySafeMediaScrub(mediaBarEl, event);
    });
    mediaBarEl?.addEventListener("pointermove", (event) => {
      if (!mediaScrubActive) return;
      event?.stopPropagation?.();
      applySafeMediaScrub(mediaBarEl, event);
    });
    const endMediaScrub = (event) => {
      if (!mediaScrubActive) return;
      mediaScrubActive = false;
      try {
        if (event?.pointerId != null) mediaBarEl?.releasePointerCapture?.(event.pointerId);
      } catch (_) {}
    };
    mediaBarEl?.addEventListener("pointerup", endMediaScrub);
    mediaBarEl?.addEventListener("pointercancel", endMediaScrub);
    mediaProgEl?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      applySafeMediaScrub(mediaProgEl, event);
    });

    const focusActivePlayer = async (event) => {
      event?.stopPropagation?.();
      await F.runSafeUiAction("No pudimos abrir el reproductor en este momento.", async () => {
        const rawHint = String(S.activeMedia?.app || els.mediaSource?.textContent || "").trim();
        const isGeneric = !rawHint || /^(?:sin reproducci[oó]n|m[uú]sica|reproductor|—)$/i.test(rawHint);
        const appHint = isGeneric ? (S.activeMedia?.playing ? "Spotify" : "") : rawHint;
        if (!appHint && !S.activeMedia?.title) {
          F.notifyFriendlyError("No hay ningún reproductor activo para abrir.");
          return;
        }
        if (typeof window.mekaFocusMediaApp !== "function") {
          F.notifyFriendlyError("El acceso directo al reproductor solo está disponible en la app de escritorio.");
          return;
        }
        const res = await window.mekaFocusMediaApp(appHint || "Spotify");
        if (res === false || (res && typeof res === "object" && res.ok === false)) {
          F.notifyFriendlyError(res?.message || "No encontramos ningún reproductor abierto en este momento.");
        }
      });
    };
    (els.mediaDevicePill || F.$("mediaDevicePill"))?.addEventListener("click", focusActivePlayer);
    (els.mediaOpenAppBtn || F.$("mediaOpenAppBtn"))?.addEventListener("click", focusActivePlayer);

    const copyBtn = els.mediaCopyTrackBtn || F.$("mediaCopyTrackBtn");
    copyBtn?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await F.runSafeUiAction("No pudimos copiar el nombre de la canción.", async () => {
        const title = String(S.activeMedia?.title || "").trim();
        const artist = String(S.activeMedia?.artist || "").trim();
        if (!title || /^(?:sin reproducci[oó]n|sin t[ií]tulo)$/i.test(title)) {
          F.notifyFriendlyError("No hay ninguna canción reproduciéndose para copiar.");
          return;
        }
        const trackText = artist ? `${title} - ${artist}` : title;
        let copied = false;
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(trackText);
            copied = true;
          }
        } catch (_) {}
        if (!copied) {
          try {
            const ta = document.createElement("textarea");
            ta.value = trackText;
            ta.setAttribute?.("readonly", "");
            if (ta.style) {
              ta.style.position = "fixed";
              ta.style.opacity = "0";
            }
            document.body?.appendChild?.(ta);
            ta.select?.();
            copied = Boolean(document.execCommand?.("copy"));
            ta.remove?.();
          } catch (_) {}
        }
        if (!copied) {
          F.notifyFriendlyError("No pudimos copiar el título de la canción al portapapeles.");
          return;
        }
        F.showStageFeedbackToast?.("Copiado ✓", { durationMs: 1800 });
        const icons = window.MEKA_ICONS?.UI_ICONS;
        copyBtn.classList?.add?.("is-active");
        if (icons?.check) copyBtn.innerHTML = icons.check;
        clearTimeout(S.lastCopiedTrackTimer);
        S.lastCopiedTrackTimer = setTimeout(() => {
          copyBtn.classList?.remove?.("is-active");
          if (icons?.copy) copyBtn.innerHTML = icons.copy;
        }, 1200);
      });
    });

    (els.mediaSearchYtBtn || F.$("mediaSearchYtBtn"))?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await F.runSafeUiAction("No pudimos buscar esta canción en YouTube.", async () => {
        const title = String(S.activeMedia?.title || "").trim();
        const artist = String(S.activeMedia?.artist || "").trim();
        if (!title || /^(?:sin reproducci[oó]n|sin t[ií]tulo)$/i.test(title)) {
          F.notifyFriendlyError("Reproduce una canción primero para buscarla en YouTube.");
          return;
        }
        const q = artist ? `${title} ${artist}` : title;
        if (typeof window.mekaSearchYouTube === "function") {
          const res = await window.mekaSearchYouTube(q);
          if (res && typeof res === "object" && res.ok === false) {
            F.notifyFriendlyError(res.message || "No pudimos abrir YouTube en tu navegador.");
          }
        } else if (typeof window.open === "function") {
          window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, "_blank", "noopener");
        } else {
          F.notifyFriendlyError("No pudimos abrir YouTube en este entorno.");
        }
      });
    });

    (els.mediaTimeTotal || F.$("mediaTimeTotal"))?.addEventListener("click", (event) => {
      try {
        event?.stopPropagation?.();
        S.mediaShowRemaining = !S.mediaShowRemaining;
        F.renderMediaProgress();
      } catch (_) {}
    });

    const muteBtn = els.mediaMuteBtn || F.$("mediaMuteBtn");
    muteBtn?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await F.runSafeUiAction("No pudimos silenciar o reactivar el audio en este momento.", async () => {
        if (typeof window.mekaToggleMute === "function") {
          const res = await window.mekaToggleMute();
          if (res && res.ok === false) {
            F.notifyFriendlyError(res.message || "No pudimos cambiar el silencio del audio en este momento.");
            return;
          }
          if (res && typeof res.muted === "boolean") {
            S.lastVolumeMuted = res.muted;
            F.syncMediaMuteIcon(res.muted);
            return;
          }
        }
        const next = muteBtn.getAttribute?.("aria-pressed") !== "true";
        S.lastVolumeMuted = next;
        F.syncMediaMuteIcon(next);
      });
    });
    muteBtn?.addEventListener("wheel", async (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      await F.runSafeUiAction("No pudimos ajustar el volumen en este momento.", async () => {
        if (typeof window.mekaStepVolume !== "function") return;
        const delta = Number(event?.deltaY || 0) < 0 ? 2 : -2;
        const res = await window.mekaStepVolume(delta);
        if (res && res.ok === false) {
          F.notifyFriendlyError(res.message || "No pudimos ajustar el volumen en este momento.");
          return;
        }
        if (res && typeof res.muted === "boolean") {
          S.lastVolumeMuted = res.muted;
          F.syncMediaMuteIcon(res.muted);
        }
      });
    }, { passive: false });

    const outBtn = els.mediaOutputBtn || F.$("mediaOutputBtn");
    outBtn?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await F.runSafeUiAction("No pudimos abrir las opciones de sonido de Windows.", async () => {
        if (typeof window.mekaOpenVolumeMixer === "function") {
          const res = await window.mekaOpenVolumeMixer();
          if (res && typeof res === "object" && res.ok === false) {
            F.notifyFriendlyError(res.message || "No pudimos abrir las opciones de sonido de Windows.");
            return;
          }
        } else if (!S.notchExpanded) {
          F.setNotchExpanded(true, { view: "media", silent: true });
        } else {
          F.setStageView("media");
        }
        outBtn.classList?.add?.("is-active");
        setTimeout(() => outBtn?.classList?.remove?.("is-active"), 550);
      });
    });
  }

  function setupControlsNotifsAndRadar() {
    els.proactiveDoneBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const taskId = S.activeProactiveAlert?.taskId;
      if (taskId != null) {
        F.sendTaskAction(taskId, "done");
      }
      F.hideProactiveAlert();
    });
    els.proactiveSnoozeBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const taskId = S.activeProactiveAlert?.taskId;
      if (taskId != null) {
        F.sendTaskAction(taskId, "snooze", 10);
      }
      F.hideProactiveAlert();
    });
    els.proactiveCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.hideProactiveAlert();
    });
    els.radarOpenBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const targetUrl = S.activeRadarAlert?.url;
      const targetCat = S.activeRadarAlert?.category;
      if (targetUrl) {
        void F.openRadarUrl(targetUrl, { category: targetCat });
      }
      F.hideRadarAlert({ collapseIfMomentary: true });
    });
    els.radarCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      F.hideRadarAlert({ collapseIfMomentary: true });
    });
    els.radarBanner?.addEventListener("mouseenter", () => {
      F.pauseRadarAutoHide();
    });
    els.radarBanner?.addEventListener("mouseleave", () => {
      F.resumeRadarAutoHide();
    });
    (els.notifSystemBtn || F.$("notifSystemBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.setNotifSection("system");
    });
    (els.proactiveAskBtn || F.$("proactiveAskBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.setNotifSection(S.notifSection === "tasks" ? "system" : "tasks");
    });
    (els.notifRadarBtn || F.$("notifRadarBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.setNotifSection(S.notifSection === "radar" ? "system" : "radar");
    });
    (els.radarExternalShortcutBtn || F.$("radarExternalShortcutBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      void F.openRadarDashboard();
    });
    (els.radarOpenDashboardBtn || F.$("radarOpenDashboardBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      void F.openRadarDashboard();
    });
    (els.radarShowAllNotifsBtn || F.$("radarShowAllNotifsBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.setNotifSection("all");
    });
    (els.compactNotifCloseBtn || F.$("compactNotifCloseBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.dismissCompactNotifPopup();
    });
    (els.compactNotifAvatarTrigger || F.$("compactNotifAvatarTrigger"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      F.openCompactNotifTarget({ preferPanel: true });
    });
    const compactCardEl = els.compactNotifCard || F.$("compactNotifCard");
    let compactCardDownPos = null;
    compactCardEl?.addEventListener("pointerdown", (event) => {
      compactCardDownPos = { x: Number(event?.clientX) || 0, y: Number(event?.clientY) || 0 };
    });
    compactCardEl?.addEventListener("click", (event) => {
      const target = event?.target;
      const closeBtn = els.compactNotifCloseBtn || F.$("compactNotifCloseBtn");
      if (
        target === closeBtn ||
        target?.closest?.("button") ||
        (closeBtn && typeof closeBtn.contains === "function" && closeBtn.contains(target))
      ) {
        return;
      }
      if (compactCardDownPos && (event?.clientX != null || event?.clientY != null)) {
        const dx = Math.abs((Number(event.clientX) || 0) - compactCardDownPos.x);
        const dy = Math.abs((Number(event.clientY) || 0) - compactCardDownPos.y);
        compactCardDownPos = null;
        if (dx > 6 || dy > 6) return;
      }
      event?.stopPropagation?.();
      F.openCompactNotifTarget({ preferPanel: false });
    });
    (els.compactNotifScroll || F.$("compactNotifScroll"))?.addEventListener("wheel", (event) => {
      event?.stopPropagation?.();
    }, { passive: true });
    els.stageTaskList?.addEventListener("click", (event) => {
      const btn = event.target.closest("button[data-task-action]");
      if (!btn) return;
      event.stopPropagation();
      const action = btn.dataset.taskAction;
      const id = Number(btn.dataset.taskId);
      if (!Number.isFinite(id)) return;
      if (action === "snooze") {
        F.sendTaskAction(id, "snooze", Number(btn.dataset.minutes || 10));
      } else if (action === "done" || action === "delete" || action === "reopen") {
        F.sendTaskAction(id, action);
      }
    });
  }

  function setupControls() {
    F.setupControlsSettings();
    F.setupControlsMoodDrawer();
    F.setupControlsTasksAndCore();
    setupControlsMedia();
    setupControlsNotifsAndRadar();
  }

  Object.assign(F, { setupControlsMedia, setupControlsNotifsAndRadar, setupControls });
})(typeof window !== "undefined" ? window : globalThis);
