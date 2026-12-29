/* MEKA · Media Playback, Ticker & Host Visibility */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }
  F.fmtSec = formatTime;

  function syncMediaButtonIcon(playing) {
    if (!els.mediaPlayPause) return;
    els.mediaPlayPause.classList.toggle("is-playing", Boolean(playing));
    els.mediaPlayPause.dataset.playing = String(Boolean(playing));
    els.mediaPlayPause.setAttribute("aria-label", playing ? "Pausar" : "Reproducir");
    const icons = window.MEKA_ICONS?.UI_ICONS;
    const svg = playing ? icons?.pause : icons?.play;
    if (svg) {
      F.setSvgIcon(els.mediaPlayPause, svg);
    } else {
      els.mediaPlayPause.textContent = playing ? "⏸" : "▶";
    }
  }

  function syncMediaMuteIcon(muted) {
    const muteBtn = els.mediaMuteBtn || F.$("mediaMuteBtn");
    if (!muteBtn) return;
    const isMuted = Boolean(muted);
    muteBtn.setAttribute("aria-pressed", String(isMuted));
    muteBtn.classList.toggle("is-active", isMuted);
    muteBtn.setAttribute("title", isMuted ? "Reactivar audio (rueda ajusta volumen)" : "Silenciar audio (rueda ajusta volumen)");
    const icons = window.MEKA_ICONS?.UI_ICONS;
    const svg = isMuted ? icons?.volumeMuted : icons?.volumeOn;
    if (svg) {
      F.setSvgIcon(muteBtn, svg);
    }
  }

  function syncMediaSourceBadge(appName, title) {
    const iconWrap = els.mediaDeviceIcon || F.$("mediaDeviceIcon");
    const briefIcon = els.briefMediaIcon || F.$("briefMediaIcon");
    const defaultNoteSvg =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>' +
      "</svg>";
    const defaultHeadphonesSvg =
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/>' +
      '<path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>' +
      "</svg>";

    if (!appName) {
      if (iconWrap) {
        iconWrap.style?.removeProperty?.("--brand-color");
        iconWrap.style?.removeProperty?.("color");
        F.setSvgIcon(iconWrap, defaultHeadphonesSvg);
      }
      if (briefIcon) {
        briefIcon.style?.removeProperty?.("--brand-color");
        briefIcon.style?.removeProperty?.("color");
        F.setSvgIcon(briefIcon, defaultNoteSvg);
      }
      return null;
    }

    const spec = F.getNotificationBrandSpec(appName, title || "", "", "");
    if (spec?.svg) {
      if (iconWrap) {
        F.setSvgIcon(iconWrap, spec.svg);
        if (spec.color) {
          iconWrap.style?.setProperty?.("--brand-color", spec.color);
          iconWrap.style?.setProperty?.("color", spec.color);
        }
      }
      if (briefIcon) {
        F.setSvgIcon(briefIcon, spec.svg);
        if (spec.color) {
          briefIcon.style?.setProperty?.("--brand-color", spec.color);
          briefIcon.style?.setProperty?.("color", spec.color);
        }
      }
    }
    return spec;
  }

  function renderMediaProgress() {
    if (!S.activeMedia || !els.mediaWidget) return;
    const pos = S.activeMedia.position || 0;
    const dur = S.activeMedia.duration || 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
    const pctStr = `${pct.toFixed(2)}%`;
    const posStr = F.fmtSec(pos);
    const durStr = F.fmtSec(dur);
    const remStr = dur > 0 ? `-${F.fmtSec(Math.max(0, dur - pos))}` : durStr;
    if (els.mediaBarFill) els.mediaBarFill.style.inlineSize = pctStr;
    if (els.mediaProgressNative) els.mediaProgressNative.value = pct;
    els.mediaBar?.style.setProperty("--media-progress", pctStr);
    if (els.mediaTimeCurrent) els.mediaTimeCurrent.textContent = posStr;
    if (els.mediaTimeTotal) {
      els.mediaTimeTotal.textContent = (S.mediaShowRemaining && dur > 0) ? remStr : durStr;
      els.mediaTimeTotal.setAttribute("aria-pressed", String(S.mediaShowRemaining));
    }
    if (els.mediaTime) els.mediaTime.textContent = `${posStr} / ${durStr}`;
  }

  function syncMediaProgressFromAnchor() {
    if (S.activeMedia && S.activeMedia.playing && S.activeMediaSyncedAt > 0) {
      const elapsedSec = Math.max(0, (Date.now() - S.activeMediaSyncedAt) / 1000);
      let nextPos = S.activeMediaSyncedPos + elapsedSec;
      if (S.activeMedia.duration && nextPos > S.activeMedia.duration) {
        nextPos = S.activeMedia.duration;
      }
      S.activeMedia.position = nextPos;
    }
  }

  function syncMediaTickerState() {
    F.stopMediaTicker();
    if (!S.hostVisible || (typeof document !== "undefined" && document.hidden) || !S.activeMedia || !S.activeMedia.playing || !S.notchExpanded || S.stageView !== "media") {
      return;
    }
    F.syncMediaProgressFromAnchor();
    F.renderMediaProgress();
    S.mediaTicker = setInterval(() => {
      if (!S.hostVisible || (typeof document !== "undefined" && document.hidden) || !S.activeMedia || !S.activeMedia.playing || !S.notchExpanded || S.stageView !== "media") {
        F.stopMediaTicker();
        return;
      }
      F.syncMediaProgressFromAnchor();
      F.renderMediaProgress();
    }, 1000);
  }

  function startMediaTicker() {
    F.syncMediaTickerState();
  }

  function stopMediaTicker() {
    if (S.mediaTicker) {
      clearInterval(S.mediaTicker);
      S.mediaTicker = null;
    }
  }

  function setHostVisible(visible) {
    const next = Boolean(visible);
    if (S.hostVisible === next) {
      document.documentElement?.classList?.toggle("is-island-hidden", !next);
      return;
    }
    S.hostVisible = next;
    document.documentElement?.classList?.toggle("is-island-hidden", !S.hostVisible);
    if (!S.hostVisible) {
      S.hostHiddenAt = Date.now();
      if (!S.awaySinceAt) S.awaySinceAt = S.hostHiddenAt;
      if (S.compactNotifActive) {
        F.dismissCompactNotifPopup?.({ fromAutoHide: true, immediate: true });
      }
      F.stopMediaTicker();
      clearInterval(S.ambientStandbyTimer);
      S.ambientStandbyTimer = null;
      clearInterval(S.particleTimer);
      S.particleTimer = null;
      clearInterval(S.miniParticleTimer);
      S.miniParticleTimer = null;
      F.syncAvatarScene?.();
      return;
    }
    const hiddenMs = S.hostHiddenAt > 0 ? Math.max(0, Date.now() - S.hostHiddenAt) : 0;
    S.hostHiddenAt = 0;
    F.syncMediaTickerState();
    F.syncAmbientStandbyTimer?.();
    F.syncParticleTimers?.();
    F.syncAvatarScene?.();
    F.syncCompactNotifOnResume?.();
    F.renderNotifBrief?.();
    F.renderNotifInbox?.();
    if (hiddenMs >= (C.AWAY_RETURN_MIN_MS || 300_000)) {
      void F.handleUserReturnFromAbsence?.("host_visible", hiddenMs);
    } else {
      if (!S.pet.sleeping && !S.isAutoSleeping) {
        S.awaySinceAt = 0;
        S.awayNotifIds?.clear?.();
      }
      if (S.core.connected && (Date.now() - S.lastSystemSnapshotAt > 30_000)) {
        F.fetchSystemSnapshot(S.core.url, S.core.token, { silent: true });
      }
    }
  }

  function applySystemMedia(d) {
    const wasPlaying = Boolean(S.activeMedia?.playing);
    const nowPlaying = Boolean(d?.playing);

    if (!d || (!d.title && !d.playing)) {
      S.activeMedia = null;
      S.activeMediaSyncedAt = 0;
      S.activeMediaSyncedPos = 0;
      F.clearMediaCoverRetry();
      if (S.userPinnedBrief === "media") {
        clearTimeout(S.userPinnedBriefTimer);
        S.userPinnedBriefTimer = null;
        S.userPinnedBrief = null;
      }
      if (S.activeBrief === "media") {
        clearTimeout(S.briefPreviewTimer);
        F.setActiveBrief("avatar", { syncView: false });
      }
      F.stopMediaTicker();
      if (S.isMusicReactivity) {
        S.isMusicReactivity = false;
        S.musicActiveLabel = null;
        if (!S.agentWorking && !S.pet.sleeping) {
          F.setBase("idle", { interrupt: true });
          F.show("idle");
          F.updateStageBadges();
        }
      }
      // ITEM 3: Equalizer bars never display in the avatar brief (#briefAvatar)
      if (els.miniMusicBar) els.miniMusicBar.hidden = true;
      if (els.mediaWidget) {
        els.mediaWidget.hidden = (S.stageView !== "media");
        els.mediaWidget.dataset.playing = "false";
        els.mediaWidget.setAttribute("data-media-playing", "false");
        els.mediaWidget.classList.remove("is-playing");
      }
      if (els.stage) {
        els.stage.setAttribute("data-media-playing", "false");
        els.stage.classList.remove("is-playing-media");
        F.clearIslandMediaGlow();
      }
      F.applyMediaPalette("", "");
      F.syncMediaCover(null);
      if (els.mediaTitle) F.checkAndApplyMarquee(els.mediaTitle, { marquee360: true, text: "Sin reproducción" });
      if (els.mediaArtist) F.checkAndApplyMarquee(els.mediaArtist, { marquee360: true, text: "—" });
      if (els.mediaAlbum) {
        els.mediaAlbum.textContent = "";
        els.mediaAlbum.hidden = true;
      }
      if (els.mediaDot) els.mediaDot.hidden = true;
      if (els.mediaBarFill) els.mediaBarFill.style.inlineSize = "0%";
      if (els.mediaProgressNative) els.mediaProgressNative.value = 0;
      els.mediaBar?.style.setProperty("--media-progress", "0%");
      if (els.mediaTimeCurrent) els.mediaTimeCurrent.textContent = "0:00";
      if (els.mediaTimeTotal) els.mediaTimeTotal.textContent = "0:00";
      if (els.mediaTime) els.mediaTime.textContent = "0:00 / 0:00";
      F.syncMediaSourceBadge("", "");
      F.syncMediaButtonIcon(false);
      if (els.briefMediaTitle) {
        els.briefMediaTitle.textContent = "Sin reproducción";
        F.checkAndApplyMarquee(els.briefMediaTitle, { marquee360: true, text: "Sin reproducción" });
      }
      if (els.briefMediaArtist) {
        els.briefMediaArtist.textContent = "";
        els.briefMediaArtist.hidden = true;
      }
      if (els.briefWaveform) {
        els.briefWaveform.setAttribute("data-playing", "false");
        els.briefWaveform.classList.remove("is-playing");
      }
      if (els.briefMedia) {
        els.briefMedia.removeAttribute("data-media-playing");
      }
      F.syncIslandIllumination({ animate: true });
      return;
    }

    const prevTitle = S.activeMedia?.title;
    const prevArtist = S.activeMedia?.artist;
    const hadMediaBefore = Boolean(S.activeMedia && S.activeMedia.title && S.activeMedia.title !== "Sin título");
    const isNewTrack = !hadMediaBefore || (d.title && d.title !== prevTitle) || (d.artist && d.artist !== prevArtist);
    const justStartedPlaying = nowPlaying && !wasPlaying;
    const justDetectedPlayer = !hadMediaBefore && Boolean(d.title && d.title !== "Sin título");

    S.activeMedia = {
      playing: Boolean(d.playing),
      title: d.title || "Sin título",
      artist: d.artist || "",
      album: d.album || "",
      app: d.app || "Música",
      artwork: d.artwork !== undefined ? d.artwork : (!isNewTrack ? S.activeMedia?.artwork : null),
      cover: d.cover !== undefined ? d.cover : (!isNewTrack ? S.activeMedia?.cover : null),
      position: typeof d.position === "number" ? d.position : (S.activeMedia?.position || 0),
      duration: typeof d.duration === "number" ? d.duration : (S.activeMedia?.duration || 0),
    };
    S.activeMediaSyncedPos = Number(S.activeMedia.position) || 0;
    S.activeMediaSyncedAt = S.activeMedia.playing ? Date.now() : 0;

    F.applyMediaPalette(S.activeMedia.title, S.activeMedia.artist);
    F.syncMediaCover(
      {
        ...d,
        title: S.activeMedia.title,
        artist: S.activeMedia.artist,
        artwork: S.activeMedia.artwork,
        cover: S.activeMedia.cover,
      },
      {
        title: S.activeMedia.title,
        artist: S.activeMedia.artist,
        playing: S.activeMedia.playing,
      }
    );

    // Living avatar music reactivity:
    // Animación y etiqueta breve al iniciar reproducción o cambiar de canción; vuelve a estado normal tras 4.5s
    if (nowPlaying && (!wasPlaying || isNewTrack)) {
      const musicLabel = F.pick(["Escuchando música 🎶", "Bailando 🎵"]);
      const danceState = (F.skin().states && F.skin().states.dance) ? "dance" : "happy";
      F.triggerTransientAvatarReaction({ actionText: musicLabel, mood: danceState, durationMs: 4500 });
    } else if (!nowPlaying && wasPlaying) {
      F.clearIslandMediaGlow();
      if (S.transientEventAction) {
        clearTimeout(S.transientEventTimer);
        S.transientEventAction = null;
        if (!S.agentWorking && !S.pet.sleeping) {
          F.setBase("idle", { interrupt: true });
          F.show("idle");
        }
        F.updateStageBadges();
      }
    }

    // ITEM 3: Audio equalizer bars never display in the avatar brief (#briefAvatar)
    if (els.miniMusicBar) {
      els.miniMusicBar.hidden = true;
    }

    // ITEM 1: Format title + artist as a single line (e.g. Di Que Sí · Grupo Marca Registrada)
    const singleLine = S.activeMedia.artist
      ? `${S.activeMedia.title} · ${S.activeMedia.artist}`
      : S.activeMedia.title;

    if (els.briefMediaTitle) {
      requestAnimationFrame(() => {
        F.checkAndApplyMarquee(els.briefMediaTitle, { marquee360: true, text: singleLine });
      });
    }
    if (els.briefMediaArtist) {
      els.briefMediaArtist.textContent = "";
      els.briefMediaArtist.hidden = true;
    }

    if (els.briefWaveform) {
      els.briefWaveform.setAttribute("data-playing", String(S.activeMedia.playing));
      els.briefWaveform.classList.toggle("is-playing", S.activeMedia.playing);
    }
    if (els.briefMedia) {
      els.briefMedia.setAttribute("data-media-playing", String(S.activeMedia.playing));
    }

    if (isNewTrack && hadMediaBefore && S.userPinnedBrief === "avatar") {
      clearTimeout(S.userPinnedBriefTimer);
      S.userPinnedBriefTimer = null;
      S.userPinnedBrief = null;
    }

    // ITEM 2 + T-061: Preview en píldora y expansión momentánea al detectar reproductor, reproducir o cambiar de canción
    if ((isNewTrack || justStartedPlaying || justDetectedPlayer) && S.activeMedia.title && S.activeMedia.title !== "Sin título") {
      F.previewBrief("media", 9000);
      const mediaSpec = F.getNotificationBrandSpec(S.activeMedia.app || "Música", S.activeMedia.title || "", "", "");
      const cleanMediaApp = window.MEKA_ICONS?.cleanWindowsProcessLabel?.(S.activeMedia.app) || S.activeMedia.app || "Música";
      if (!S.agentWorking && !S.pendingConfirmId) {
        F.updateAgentDock(singleLine, {
          tone: "idle",
          badge: cleanMediaApp,
          brandKey: mediaSpec?.brand || "",
          badgeSvg: mediaSpec?.svg || "",
          badgeColor: mediaSpec?.color || "",
          animate: "update",
        });
      }
      const shouldMomentaryExpand = S.activeMedia.playing || (isNewTrack && hadMediaBefore);
      const isUserInteracting =
        (els.menu && !els.menu.hidden) ||
        F.isAnyStageInputActive() ||
        F.isStageHovered() ||
        Boolean(S.pendingConfirmId) ||
        S.skinsCardOpen;
      if (S.pet.autoExpandEvents && shouldMomentaryExpand && !S.focusActive && !S.notchExpanded && !isUserInteracting) {
        F.triggerMomentaryExpansion("hero", 5000);
      } else if (!S.notchExpanded && shouldMomentaryExpand) {
        const danceMood = (F.skin().states && F.skin().states.dance) ? "dance" : "happy";
        F.triggerIslandSubtlePulse(danceMood, S.activeBrief === "avatar" ? singleLine : "", { pulseKey: "media" });
        F.triggerIslandMediaGlow(singleLine);
      }
    }

    if (els.stage) {
      els.stage.setAttribute("data-media-playing", String(S.activeMedia.playing));
      els.stage.classList.toggle("is-playing-media", S.activeMedia.playing);
    }
    if (els.mediaWidget) {
      els.mediaWidget.hidden = (S.stageView !== "media");
      els.mediaWidget.dataset.playing = String(S.activeMedia.playing);
      els.mediaWidget.setAttribute("data-media-playing", String(S.activeMedia.playing));
      els.mediaWidget.classList.toggle("is-playing", S.activeMedia.playing);
      const sourceText = String(S.activeMedia.app || "Música").replace(/^🎵\s*/, "").trim() || "Música";
      const clippedSource = sourceText.length > 14 ? sourceText.slice(0, 12) + "…" : sourceText;
      if (els.mediaSource) els.mediaSource.textContent = clippedSource;
      if (els.mediaApp && els.mediaApp !== els.mediaSource) els.mediaApp.textContent = clippedSource;
      F.syncMediaSourceBadge(S.activeMedia.app || sourceText, S.activeMedia.title || "");
      if (els.mediaTitle) els.mediaTitle.textContent = S.activeMedia.title;
      if (els.mediaArtist) els.mediaArtist.textContent = S.activeMedia.artist || "Reproductor";
      if (els.mediaAlbum) {
        const albumTxt = String(S.activeMedia.album || "").trim();
        els.mediaAlbum.textContent = albumTxt;
        els.mediaAlbum.hidden = !albumTxt;
      }
      if (els.mediaDot) els.mediaDot.hidden = !S.activeMedia.artist;
      F.syncMediaButtonIcon(S.activeMedia.playing);
      F.renderMediaProgress();
      requestAnimationFrame(() => {
        if (els.mediaTitle) F.checkAndApplyMarquee(els.mediaTitle, { marquee360: true, text: S.activeMedia.title });
        if (els.mediaArtist) F.checkAndApplyMarquee(els.mediaArtist, { marquee360: true, text: S.activeMedia.artist || "Reproductor" });
      });
    }

    if (S.activeMedia.playing) {
      F.startMediaTicker();
    } else {
      F.stopMediaTicker();
    }
    F.syncIslandIllumination({ animate: true });
  }
  F.updateMedia = applySystemMedia;

  Object.assign(F, { formatTime, fmtSec: formatTime, syncMediaButtonIcon, syncMediaMuteIcon, syncMediaSourceBadge, renderMediaProgress, syncMediaProgressFromAnchor, syncMediaTickerState, startMediaTicker, stopMediaTicker, setHostVisible, applySystemMedia, updateMedia: applySystemMedia });
})(typeof window !== "undefined" ? window : globalThis);
