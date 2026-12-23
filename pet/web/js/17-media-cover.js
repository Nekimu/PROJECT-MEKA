/* MEKA · Media Cover Artwork & Accent Palette */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  C.ONE_UI_MEDIA_PALETTES = [
    ["#38bdf8", "#0ea5e9"],
    ["#f43f5e", "#fb923c"],
    ["#34d399", "#06b6d4"],
    ["#818cf8", "#ec4899"],
    ["#f59e0b", "#ef4444"],
    ["#22d3ee", "#3b82f6"],
  ];

  function hashTrackKey(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function clearMediaCoverRetry() {
    if (S.mediaCoverRetryTimer) {
      clearTimeout(S.mediaCoverRetryTimer);
      S.mediaCoverRetryTimer = null;
    }
    S.activeCoverRetrySourceKey = "";
  }

  function revokeActiveCoverObjectUrl() {
    if (S.activeCoverObjectUrl) {
      try {
        URL.revokeObjectURL(S.activeCoverObjectUrl);
      } catch (_) {}
      S.activeCoverObjectUrl = null;
    }
  }

  function mediaTrackKey(title = "", artist = "") {
    return `${String(title || "").trim()}|${String(artist || "").trim()}`;
  }

  function applyCoverAccentFromImage(imgEl, fallbackTitle, fallbackArtist) {
    try {
      if (!imgEl || !imgEl.naturalWidth) return;
      const canvas = document.createElement("canvas");
      canvas.width = 10;
      canvas.height = 10;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(imgEl, 0, 0, 10, 10);
      const { data } = ctx.getImageData(0, 0, 10, 10);
      let r1 = 0;
      let g1 = 0;
      let b1 = 0;
      let count = 0;
      let bestSat = -1;
      let r2 = 56;
      let g2 = 189;
      let b2 = 248;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 40) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        r1 += r;
        g1 += g;
        b1 += b;
        count++;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC - minC + (maxC > 65 ? 24 : 0);
        if (sat > bestSat) {
          bestSat = sat;
          r2 = Math.min(255, Math.round(r * 1.15 + 24));
          g2 = Math.min(255, Math.round(g * 1.15 + 24));
          b2 = Math.min(255, Math.round(b * 1.15 + 24));
        }
      }
      if (!count) return;
      const avgR = Math.min(255, Math.round((r1 / count) * 1.12 + 28));
      const avgG = Math.min(255, Math.round((g1 / count) * 1.12 + 28));
      const avgB = Math.min(255, Math.round((b1 / count) * 1.12 + 28));
      const c1 = `rgb(${r2}, ${g2}, ${b2})`;
      const c2 = `rgb(${avgR}, ${avgG}, ${avgB})`;
      S.activeMediaAccents = [c1, c2];
      for (const target of [els.stage, els.mediaWidget, els.briefMedia]) {
        if (!target) continue;
        target.style.setProperty("--media-accent", c1);
        target.style.setProperty("--media-accent-2", c2);
      }
      F.syncIslandIllumination({ animate: S.activeBrief === "media" });
    } catch {
      applyMediaPalette(fallbackTitle, fallbackArtist);
    }
  }

  function applyMediaCoverVisuals(coverUrl, { title = "", artist = "", playing = false } = {}) {
    const coverImgs = [els.mediaCoverImg, els.mediaCoverBackdropImg, els.briefMediaCover].filter(Boolean);
    const briefIcon = els.briefMediaIcon || F.$("briefMediaIcon");
    const discIcon = els.mediaDiscIcon || F.$("mediaDiscIcon");
    const showGlassBlur = Boolean(coverUrl && playing);

    if (!coverUrl) {
      for (const img of coverImgs) {
        img.hidden = true;
        img.removeAttribute("src");
        img.removeAttribute("crossorigin");
      }
      if (els.stageGlassCoverBlur) {
        els.stageGlassCoverBlur.hidden = true;
        els.stageGlassCoverBlur.removeAttribute("src");
        els.stageGlassCoverBlur.removeAttribute("crossorigin");
      }
      if (discIcon) discIcon.hidden = false;
      if (briefIcon) briefIcon.hidden = false;
      els.mediaArtworkWrap?.classList.remove("has-cover");
      els.briefMedia?.classList.remove("has-cover");
      return;
    }

    const isLocalUrl = coverUrl.startsWith("blob:") || coverUrl.startsWith("data:");
    const coreBase = (() => {
      try { return F.coreHttpEndpoint("").base; } catch { return ""; }
    })();
    const useAnonymousCors = !isLocalUrl && Boolean(coreBase && coverUrl.startsWith(coreBase));

    for (const img of coverImgs) {
      if (useAnonymousCors) {
        img.crossOrigin = "anonymous";
      } else {
        img.removeAttribute("crossorigin");
      }
      img.onload = () => {
        img.hidden = false;
        if (img === els.briefMediaCover) {
          if (briefIcon) briefIcon.hidden = true;
          els.briefMedia?.classList.add("has-cover");
        }
        if (img === els.mediaCoverImg) {
          if (discIcon) discIcon.hidden = true;
          els.mediaArtworkWrap?.classList.add("has-cover");
          F.applyCoverAccentFromImage(img, title, artist);
        }
      };
      img.onerror = () => {
        img.hidden = true;
        img.removeAttribute("src");
        if (img === els.mediaCoverImg) {
          els.mediaArtworkWrap?.classList.remove("has-cover");
          if (discIcon) discIcon.hidden = false;
          F.applyMediaPalette(title, artist);
        }
        if (img === els.briefMediaCover) {
          els.briefMedia?.classList.remove("has-cover");
          if (briefIcon) briefIcon.hidden = false;
        }
      };
      if (img.getAttribute("src") !== coverUrl) {
        img.src = coverUrl;
        img.hidden = false;
        if (img === els.briefMediaCover) {
          if (briefIcon) briefIcon.hidden = true;
          els.briefMedia?.classList.add("has-cover");
        }
        if (img === els.mediaCoverImg) {
          if (discIcon) discIcon.hidden = true;
          els.mediaArtworkWrap?.classList.add("has-cover");
        }
      } else {
        img.hidden = false;
        if (img.complete && img.naturalWidth > 0) {
          if (img === els.briefMediaCover) {
            if (briefIcon) briefIcon.hidden = true;
            els.briefMedia?.classList.add("has-cover");
          }
          if (img === els.mediaCoverImg) {
            if (discIcon) discIcon.hidden = true;
            els.mediaArtworkWrap?.classList.add("has-cover");
            F.applyCoverAccentFromImage(img, title, artist);
          }
        }
      }
    }

    if (els.stageGlassCoverBlur) {
      if (useAnonymousCors) {
        els.stageGlassCoverBlur.crossOrigin = "anonymous";
      } else {
        els.stageGlassCoverBlur.removeAttribute("crossorigin");
      }
      if (els.stageGlassCoverBlur.getAttribute("src") !== coverUrl) {
        els.stageGlassCoverBlur.src = coverUrl;
      }
      els.stageGlassCoverBlur.hidden = !showGlassBlur;
    }
  }

  function resolveMediaCoverCandidate(d) {
    if (!d || typeof d !== "object") return null;
    const raw =
      d.cover ??
      d.artwork ??
      d.thumbnail ??
      d.album_art ??
      d.cover_url ??
      d.image ??
      d.art ??
      d.cover_path;

    const coreBase = (() => {
      try { return F.coreHttpEndpoint("").base; } catch { return ""; }
    })();

    if (typeof raw === "string" && raw.trim()) {
      const s = raw.trim();
      if (s.startsWith("data:") || s.startsWith("http://") || s.startsWith("https://") || s.startsWith("blob:")) {
        const isCoreArtwork = Boolean(coreBase && s.startsWith(`${coreBase}/v1/`));
        return { url: s, needsAuth: false, isCoreArtwork };
      }
      if (s.startsWith("/")) {
        try {
          const ep = F.coreHttpEndpoint(s);
          return { url: ep.url, needsAuth: Boolean(ep.token), isCoreArtwork: true };
        } catch {
          return null;
        }
      }
      return { url: `data:image/jpeg;base64,${s}`, needsAuth: false, isCoreArtwork: false };
    }

    if (raw && typeof raw === "object") {
      const urlVal = raw.url || raw.src || raw.href;
      if (typeof urlVal === "string" && urlVal.trim()) {
        return F.resolveMediaCoverCandidate({ cover: urlVal });
      }
      const b64 = raw.data || raw.base64;
      if (typeof b64 === "string" && b64.trim()) {
        const mime = raw.mime || raw.content_type || "image/jpeg";
        const val = b64.startsWith("data:") ? b64 : `data:${mime};base64,${b64}`;
        return { url: val, needsAuth: false, isCoreArtwork: false };
      }
    }

    if (d.has_cover === true || (d.title && d.title !== "Sin título")) {
      try {
        const ep = F.coreHttpEndpoint("/v1/system/media/artwork");
        return { url: ep.url, needsAuth: Boolean(ep.token), isCoreArtwork: true };
      } catch {
        return null;
      }
    }
    return null;
  }

  async function syncMediaCover(d, { title = "", artist = "", playing = false } = {}, attempt = 0) {
    if (!d || (!title && !playing && !d.artwork && !d.cover)) {
      F.clearMediaCoverRetry();
      S.activeCoverResolveToken++;
      S.activeCoverTrackKey = "";
      S.activeCoverSourceKey = "";
      S.activeCoverDisplayUrl = null;
      F.applyMediaCoverVisuals(null, { title, artist, playing });
      F.revokeActiveCoverObjectUrl();
      return;
    }

    const trackKey = F.mediaTrackKey(title, artist);
    if (trackKey !== S.activeCoverTrackKey) {
      F.clearMediaCoverRetry();
      S.activeCoverTrackKey = trackKey;
      S.activeCoverSourceKey = "";
      S.activeCoverDisplayUrl = null;
      F.applyMediaCoverVisuals(null, { title, artist, playing });
      F.revokeActiveCoverObjectUrl();
    }

    const candidate = F.resolveMediaCoverCandidate(d);
    if (!candidate) {
      F.clearMediaCoverRetry();
      S.activeCoverResolveToken++;
      S.activeCoverSourceKey = "";
      S.activeCoverDisplayUrl = null;
      F.applyMediaCoverVisuals(null, { title, artist, playing });
      F.revokeActiveCoverObjectUrl();
      return;
    }

    const sourceKey = `${trackKey}::${candidate.url}`;
    if (attempt === 0) {
      if (S.activeCoverSourceKey === sourceKey && S.activeCoverDisplayUrl) {
        F.applyMediaCoverVisuals(S.activeCoverDisplayUrl, { title, artist, playing });
        return;
      }
      if (S.activeCoverRetrySourceKey === sourceKey && S.mediaCoverRetryTimer) {
        return;
      }
      F.clearMediaCoverRetry();
    }

    const resolveId = ++S.activeCoverResolveToken;
    const coreBase = (() => {
      try { return F.coreHttpEndpoint("").base; } catch { return ""; }
    })();
    const isCoreUrl = Boolean(
      candidate.isCoreArtwork ||
      (coreBase && candidate.url.startsWith(`${coreBase}/v1/`))
    );

    if (!isCoreUrl && !candidate.needsAuth) {
      S.activeCoverSourceKey = sourceKey;
      S.activeCoverDisplayUrl = candidate.url;
      F.applyMediaCoverVisuals(candidate.url, { title, artist, playing });
      F.revokeActiveCoverObjectUrl();
      return;
    }

    const isSameActiveTrack = () =>
      Boolean(S.activeMedia) && F.mediaTrackKey(S.activeMedia.title, S.activeMedia.artist) === trackKey;
    const RETRY_DELAYS_MS = [900, 2200];

    const handleCoreMiss = async (networkFailure = false) => {
      if (resolveId !== S.activeCoverResolveToken || !isSameActiveTrack()) return;

      if (attempt < RETRY_DELAYS_MS.length) {
        S.activeCoverRetrySourceKey = sourceKey;
        S.mediaCoverRetryTimer = setTimeout(() => {
          S.mediaCoverRetryTimer = null;
          S.activeCoverRetrySourceKey = "";
          if (!isSameActiveTrack()) return;
          F.syncMediaCover(
            d,
            {
              title: S.activeMedia?.title ?? title,
              artist: S.activeMedia?.artist ?? artist,
              playing: Boolean(S.activeMedia?.playing),
            },
            attempt + 1
          );
        }, RETRY_DELAYS_MS[attempt]);
      }

      if (!S.activeCoverDisplayUrl && (attempt >= RETRY_DELAYS_MS.length || (networkFailure && !S.core.connected))) {
        F.applyMediaCoverVisuals(null, { title, artist, playing });
      }
    };

    try {
      const ep = F.coreHttpEndpoint("");
      let fetchUrl = candidate.url;
      if (isCoreUrl && !fetchUrl.includes("?")) {
        fetchUrl = `${fetchUrl}?t=${encodeURIComponent(trackKey)}_${attempt}`;
      }
      const res = await fetch(fetchUrl, { headers: ep.headers, mode: "cors", cache: "no-store" });
      if (resolveId !== S.activeCoverResolveToken) return;
      if (!res.ok) {
        await handleCoreMiss(false);
        return;
      }
      const blob = await res.blob();
      if (resolveId !== S.activeCoverResolveToken) return;
      if (!blob || blob.size === 0) {
        await handleCoreMiss(false);
        return;
      }
      F.clearMediaCoverRetry();
      const nextObjectUrl = URL.createObjectURL(blob);
      const prevObjectUrl = S.activeCoverObjectUrl;
      S.activeCoverObjectUrl = nextObjectUrl;
      S.activeCoverSourceKey = sourceKey;
      S.activeCoverDisplayUrl = nextObjectUrl;
      F.applyMediaCoverVisuals(nextObjectUrl, {
        title,
        artist,
        playing: Boolean(S.activeMedia?.playing ?? playing),
      });
      if (prevObjectUrl && prevObjectUrl !== nextObjectUrl) {
        try {
          URL.revokeObjectURL(prevObjectUrl);
        } catch (_) {}
      }
    } catch (err) {
      console.warn("[MEKA] No se pudo cargar la carátula multimedia:", err);
      if (resolveId === S.activeCoverResolveToken) {
        await handleCoreMiss(true);
      }
    }
  }

  function applyMediaPalette(title = "", artist = "") {
    const hasTrack = Boolean(title || artist);
    const key = `${title || ""}|${artist || ""}`;
    const palette = hasTrack
      ? C.ONE_UI_MEDIA_PALETTES[F.hashTrackKey(key) % C.ONE_UI_MEDIA_PALETTES.length]
      : C.ONE_UI_MEDIA_PALETTES[0];
    const [accent1, accent2] = palette;
    S.activeMediaAccents = [accent1, accent2];
    for (const target of [els.stage, els.mediaWidget, els.briefMedia]) {
      if (!target) continue;
      target.style.setProperty("--media-accent", accent1);
      target.style.setProperty("--media-accent-2", accent2);
    }
    F.syncIslandIllumination({ animate: S.activeBrief === "media" });
  }

  Object.assign(F, { hashTrackKey, clearMediaCoverRetry, revokeActiveCoverObjectUrl, mediaTrackKey, applyCoverAccentFromImage, applyMediaCoverVisuals, resolveMediaCoverCandidate, syncMediaCover, applyMediaPalette });
})(typeof window !== "undefined" ? window : globalThis);
