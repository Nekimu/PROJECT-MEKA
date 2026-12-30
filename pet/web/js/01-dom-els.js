/* MEKA · DOM Element Map & Core HTTP Helpers */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function readInjectedApiToken() {
    try {
      return typeof root.__MEKA_API_TOKEN__ === "string" ? root.__MEKA_API_TOKEN__.trim() : "";
    } catch {
      return "";
    }
  }

  function resolveApiToken(tokenOverride) {
    if (tokenOverride !== undefined) {
      return String(tokenOverride || "").trim();
    }
    return (
      (S.core && typeof S.core.token === "string" ? S.core.token.trim() : "") ||
      readInjectedApiToken() ||
      (typeof C.BOOT_TOKEN === "string" ? C.BOOT_TOKEN.trim() : "") ||
      (els.coreToken && typeof els.coreToken.value === "string" ? els.coreToken.value.trim() : "")
    );
  }

  const injectedBootToken = readInjectedApiToken();
  if (injectedBootToken) {
    C.BOOT_TOKEN = injectedBootToken;
  }

  function canTransitionDisplay() {
    if (S.supportsDisplayTransition !== undefined) return S.supportsDisplayTransition;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    S.supportsDisplayTransition = getComputedStyle(probe).display === "block";
    probe.remove();
    return S.supportsDisplayTransition;
  }

  function showElement(el) {
    if (!el) return;
    el.removeAttribute("data-closing");
    el.hidden = false;
  }

  async function hideElement(el) {
    if (!el || el.hidden) return;
    if (F.canTransitionDisplay()) {
      el.hidden = true;
    } else {
      el.setAttribute("data-closing", "");
    }
    const animations = el.getAnimations ? el.getAnimations() : [];
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 350)),
      ]);
    }
    if (el.hasAttribute("data-closing")) {
      el.removeAttribute("data-closing");
      el.hidden = true;
    }
  }

  Object.assign(els, {
    mainDesk: F.$("mainDesk"),
    stage: F.$("stage"),
    stageTop: F.$("stageTop"),
    headerBattery: F.$("headerBattery"),
    focusBadge: F.$("focusBadge"),
    focusTimerText: F.$("focusTimerText"),
    focusToggleBtn: F.$("focusToggleBtn"),
    focusCardSwitchBtn: F.$("focusCardSwitchBtn"),
    focusCardSwitchLabel: F.$("focusCardSwitchLabel"),
    glassToggleBtn: F.$("glassToggleBtn"),
    headsetMediaToggleBtn: F.$("headsetMediaToggleBtn"),
    focusSummaryText: F.$("focusSummaryText"),
    stageFocusCard: F.$("stageFocusCard"),
    stageHero: F.$("stageHero"),
    stageShelf: F.$("stageShelf"),
    stageSkinsCard: F.$("stageSkinsCard"),
    skinsCloseBtn: F.$("skinsCloseBtn"),
    proactiveBanner: F.$("proactiveBanner"),
    proactiveBannerIcon: F.$("proactiveBannerIcon"),
    proactiveBannerKicker: F.$("proactiveBannerKicker"),
    proactiveBannerTitle: F.$("proactiveBannerTitle"),
    proactiveBannerActions: F.$("proactiveBannerActions"),
    proactiveDoneBtn: F.$("proactiveDoneBtn"),
    proactiveSnoozeBtn: F.$("proactiveSnoozeBtn"),
    proactiveCloseBtn: F.$("proactiveCloseBtn"),
    proactiveAskBtn: F.$("proactiveAskBtn"),
    notifSystemBtn: F.$("notifSystemBtn"),
    proactiveTasksSection: F.$("proactiveTasksSection"),
    radarBanner: F.$("radarBanner"),
    radarBannerIcon: F.$("radarBannerIcon"),
    radarBannerCategory: F.$("radarBannerCategory"),
    radarBannerBadge: F.$("radarBannerBadge"),
    radarBannerTitle: F.$("radarBannerTitle"),
    radarBannerSummary: F.$("radarBannerSummary"),
    radarOpenBtn: F.$("radarOpenBtn"),
    radarCloseBtn: F.$("radarCloseBtn"),
    notifRadarBtn: F.$("notifRadarBtn"),
    radarExternalShortcutBtn: F.$("radarExternalShortcutBtn"),
    radarInboxBar: F.$("radarInboxBar"),
    radarOpenDashboardBtn: F.$("radarOpenDashboardBtn"),
    radarShowAllNotifsBtn: F.$("radarShowAllNotifsBtn"),
    stageCompactNotif: F.$("stageCompactNotif"),
    compactNotifAvatarTrigger: F.$("compactNotifAvatarTrigger"),
    compactNotifAvatarImg: F.$("compactNotifAvatarImg"),
    compactNotifCard: F.$("compactNotifCard"),
    compactNotifBrand: F.$("compactNotifBrand"),
    compactNotifApp: F.$("compactNotifApp"),
    compactNotifTime: F.$("compactNotifTime"),
    compactNotifCloseBtn: F.$("compactNotifCloseBtn"),
    compactNotifScroll: F.$("compactNotifScroll"),
    compactNotifTitle: F.$("compactNotifTitle"),
    compactNotifBody: F.$("compactNotifBody"),
    taskCountBadge: F.$("taskCountBadge"),
    stageTaskList: F.$("stageTaskList"),
    notifScrollArea: F.$("notifScrollArea"),
    drawer: F.$("drawer"),
    drawerOpen: F.$("drawer-open"),
    drawerClose: F.$("drawer-close"),
    skinBadge: F.$("skinBadge"),
    miniThumb: F.$("miniThumb"),
    miniParticles: F.$("miniParticles"),
    expandHint: F.$("expandHint"),
    // Samsung Brief & One UI 9
    briefDots: F.$("briefDots"),
    briefViewport: F.$("briefViewport"),
    briefTrack: F.$("briefTrack"),
    briefAvatar: F.$("briefAvatar"),
    briefMedia: F.$("briefMedia"),
    briefNotif: F.$("briefNotif"),
    briefNotifIcon: F.$("briefNotifIcon"),
    briefNotifBrand: F.$("briefNotifBrand"),
    briefNotifEmoji: F.$("briefNotifEmoji"),
    briefNotifSvg: F.$("briefNotifSvg"),
    briefMediaTitle: F.$("briefMediaTitle"),
    briefMediaArtist: F.$("briefMediaArtist"),
    briefWaveform: F.$("briefWaveform"),
    briefNotifTitle: F.$("briefNotifTitle"),
    briefNotifSubtitle: F.$("briefNotifSubtitle"),
    briefNotifDot: F.$("briefNotifDot"),
    stageNotifCard: F.$("stageNotifCard"),
    stageNotifList: F.$("stageNotifList"),
    stageNotifEmpty: F.$("stageNotifEmpty"),
    notifCountBadge: F.$("notifCountBadge"),
    notifClearAllBtn: F.$("notifClearAllBtn"),
    notifFilterBar: F.$("notifFilterBar"),
    heroMoodDrawer: F.$("heroMoodDrawer"),
    heroMoodToggle: F.$("heroMoodToggle"),
    heroMoodToggleIcon: F.$("heroMoodToggleIcon"),
    heroMoodDrawerPanel: F.$("heroMoodDrawerPanel"),
    heroMoodDrawerInner: F.$("heroMoodDrawerInner"),
    heroMoodBar: F.$("heroMoodBar"),
    pet: F.$("pet"),
    body: F.$("petBody"),
    petSceneBg: F.$("petSceneBg"),
    petHairBack: F.$("petHairBack"),
    img: F.$("petImg") || F.$("sprite"),
    pixel: F.$("pixelSprite"),
    petHead: F.$("petHead"),
    petHeadEmote: F.$("petHeadEmote"),
    petSceneFg: F.$("petSceneFg"),
    petSceneFx: F.$("petSceneFx"),
    particles: F.$("particles"),
    bubble: F.$("bubble"),
    bubbleSpeaker: F.$("bubbleSpeaker"),
    bubbleTag: F.$("bubbleTag"),
    bubbleText: F.$("bubbleText"),
    confirmMetaRow: F.$("confirmMetaRow"),
    confirmClientBadge: F.$("confirmClientBadge"),
    confirmQueueBadge: F.$("confirmQueueBadge"),
    confirmPaths: F.$("confirmPaths"),
    confirmPreview: F.$("confirmPreview"),
    confirmDangerBadge: F.$("confirmDangerBadge"),
    confirmBar: F.$("confirmBar"),
    confirmApprove: F.$("confirmApprove"),
    confirmReject: F.$("confirmReject"),
    skinNameLabel: F.$("skinNameLabel"),
    stateLabel: F.$("stateLabel"),
    menuBtn: F.$("menuBtn"),
    menu: F.$("menu"),
    coreBrainStatus: F.$("coreBrainStatus"),
    coreBackupBox: F.$("coreBackupBox"),
    coreBackupLocal: F.$("coreBackupLocal"),
    coreBackupCloud: F.$("coreBackupCloud"),
    coreClientsBox: F.$("coreClientsBox"),
    coreClientsList: F.$("coreClientsList"),
    chatForm: F.$("chatForm") || F.$("promptForm"),
    chatInput: F.$("chatInput") || F.$("promptInput"),
    promptForm: F.$("promptForm") || F.$("chatForm"),
    promptInput: F.$("promptInput") || F.$("chatInput"),
    promptMic: F.$("promptMic"),
    promptSend: F.$("promptSend"),
    styleToggleBtn: F.$("styleToggleBtn"),
    popoutBtn: F.$("popoutBtn"),
    themeToggle: F.$("themeToggle"),
    themeToggleLabel: F.$("themeToggleLabel"),
    styleIndicator: F.$("styleIndicator"),
    headSelector: F.$("headSelector"),
    exprPreviewStrip: F.$("exprPreviewStrip"),
    skinCards: F.$("skinCards"),
    coreBadge: F.$("coreBadge"),
    coreToken: F.$("coreToken"),
    coreHealthInfo: F.$("coreHealthInfo"),
    eventLog: F.$("eventLog"),
    clearLog: F.$("clearLog"),
    hudCoreDot: F.$("hudCoreDot"),
    hudCoreText: F.$("hudCoreText"),
    hudMoodIcon: F.$("hudMoodIcon"),
    hudMoodText: F.$("hudMoodText"),
    hudSkinText: F.$("hudSkinText"),
    miniMusicBar: F.$("miniMusicBar"),
    hudBatteryChip: F.$("hudBatteryChip"),
    hudBatteryIcon: F.$("hudBatteryIcon"),
    hudBatteryText: F.$("hudBatteryText"),
    mediaWidget: F.$("mediaWidget"),
    mediaDevicePill: F.$("mediaDevicePill"),
    mediaDeviceIcon: F.$("mediaDeviceIcon"),
    mediaSource: F.$("mediaSource") || F.$("mediaApp"),
    mediaApp: F.$("mediaApp") || F.$("mediaSource"),
    mediaCopyTrackBtn: F.$("mediaCopyTrackBtn"),
    mediaSearchYtBtn: F.$("mediaSearchYtBtn"),
    mediaOutputBtn: F.$("mediaOutputBtn"),
    mediaTitle: F.$("mediaTitle"),
    mediaDot: F.$("mediaDot"),
    mediaArtist: F.$("mediaArtist"),
    mediaBar: F.$("mediaBar"),
    mediaBarFill: F.$("mediaBarFill"),
    mediaBarOrb: F.$("mediaBarOrb"),
    mediaTime: F.$("mediaTime"),
    mediaTimeCurrent: F.$("mediaTimeCurrent"),
    mediaTimeTotal: F.$("mediaTimeTotal"),
    mediaOpenAppBtn: F.$("mediaOpenAppBtn"),
    mediaPrev: F.$("mediaPrev"),
    mediaPlayPause: F.$("mediaPlayPause"),
    mediaNext: F.$("mediaNext"),
    mediaMuteBtn: F.$("mediaMuteBtn"),
    hudActionGreet: F.$("hudActionGreet"),
    hudActionSleep: F.$("hudActionSleep"),
    hudActionSleepIcon: F.$("hudActionSleepIcon"),
    hudActionSleepLabel: F.$("hudActionSleepLabel"),
    hudActionStyle: F.$("hudActionStyle"),
    hudActionStyleLabel: F.$("hudActionStyleLabel"),
    hudActionSkins: F.$("hudActionSkins"),
    stageGlassCoverBlur: F.$("stageGlassCoverBlur"),
    stageSettingsCard: F.$("stageSettingsCard"),
    settingsCloseBtn: F.$("settingsCloseBtn"),
    settingsScrollArea: F.$("settingsScrollArea"),
    privateToggleBtn: F.$("privateToggleBtn"),
    sleepToggleBtn: F.$("sleepToggleBtn"),
    settingsProactiveBtn: F.$("settingsProactiveBtn"),
    settingsRadarBtn: F.$("settingsRadarBtn"),
    settingsCenterBtn: F.$("settingsCenterBtn"),
    settingsDodgeBtn: F.$("settingsDodgeBtn"),
    settingsScreenshotBtn: F.$("settingsScreenshotBtn"),
    settingsHideTrayBtn: F.$("settingsHideTrayBtn"),
    closeAppBtn: F.$("closeAppBtn"),
    topHideTrayBtn: F.$("topHideTrayBtn"),
    topCloseAppBtn: F.$("topCloseAppBtn"),
    autoExpandToggleBtn: F.$("autoExpandToggleBtn"),
    winEventsToggleBtn: F.$("winEventsToggleBtn"),
    autoStartToggleBtn: F.$("autoStartToggleBtn"),
    coreRunsSummary: F.$("coreRunsSummary"),
    coreResetSessionBtn: F.$("coreResetSessionBtn"),
    taskQuickForm: F.$("taskQuickForm"),
    taskQuickInput: F.$("taskQuickInput"),
    taskQuickTime: F.$("taskQuickTime"),
    taskQuickSubmit: F.$("taskQuickSubmit"),
    notifBriefHeader: F.$("notifBriefHeader"),
    notifStackCounter: F.$("notifStackCounter"),
    notifStackModeBtn: F.$("notifStackModeBtn"),
    agentReplyDock: F.$("agentReplyDock"),
    agentDockSpeaker: F.$("agentDockSpeaker"),
    agentDockBadge: F.$("agentDockBadge"),
    agentStackCounter: F.$("agentStackCounter"),
    agentDockMeta: F.$("agentDockMeta"),
    agentStackWrap: F.$("agentStackWrap"),
    agentMessageStack: F.$("agentMessageStack"),
    agentDockBody: F.$("agentDockBody"),
    agentDockText: F.$("agentDockText"),
    chatInput: F.$("chatInput"),
    briefMediaCover: F.$("briefMediaCover"),
    briefMediaIcon: F.$("briefMediaIcon"),
    mediaCoverBackdropImg: F.$("mediaCoverBackdropImg"),
    mediaArtworkWrap: F.$("mediaArtworkWrap"),
    mediaCoverImg: F.$("mediaCoverImg"),
    mediaDiscIcon: F.$("mediaDiscIcon"),
    mediaProgressNative: F.$("mediaProgressNative"),
    mediaAlbum: F.$("mediaAlbum"),
  });

  function setCoreAuthError(isAuthErr, msg = "") {
    const active = Boolean(isAuthErr);
    S.core.authError = active;
    S.core.authErrorMsg = active ? String(msg || "Token inválido (401)").trim() : "";
    if (active) {
      S.core.offline = true;
      const statusLabel = "Token inválido (401)";
      if (typeof F.setCoreStatus === "function") {
        F.setCoreStatus(statusLabel, false);
      } else {
        const el = F.$("coreStatus");
        if (el) el.textContent = statusLabel;
        if (els.coreBadge) els.coreBadge.dataset.connected = "false";
        if (els.hudCoreDot) {
          els.hudCoreDot.style.background = "#ff453a";
          els.hudCoreDot.style.boxShadow = "0 0 6px #ff453a";
        }
      }
      if (els.hudCoreText) els.hudCoreText.textContent = statusLabel;
    } else if (S.core.connected && typeof F.setCoreStatus === "function") {
      F.setCoreStatus("conectado", true);
    }
    F.syncStatusPills?.();
  }

  function reportCoreFetchError(endpoint, err) {
    console.warn(`[MEKA] Error al consultar ${endpoint}:`, err);
    if (!S.core.connected) {
      S.core.offline = true;
      const el = F.$("coreStatus");
      if (el) el.textContent = S.core.authError ? "Token inválido (401)" : "desconectado";
      if (els.coreBadge) els.coreBadge.dataset.connected = "false";
      if (els.hudCoreText) els.hudCoreText.textContent = S.core.authError ? "Token inválido (401)" : "Core desconectado";
      if (els.hudCoreDot) {
        els.hudCoreDot.style.background = "#ff453a";
        els.hudCoreDot.style.boxShadow = "0 0 6px #ff453a";
      }
      if (typeof F.updateStageBadges === "function") {
        F.updateStageBadges();
      }
      F.syncStatusPills?.();
    }
  }

  function coreHttpConfig(wsUrlOverride, tokenOverride) {
    try {
      const rawUrl =
        wsUrlOverride ||
        S.core?.url ||
        C.params?.get?.("core") ||
        (F.$("coreUrl") ? F.$("coreUrl").value.trim() : "") ||
        C.DEFAULT_CORE_URL;
      const u = new URL(rawUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const token = resolveApiToken(tokenOverride);
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      return { baseUrl: `${httpProto}//${u.host}`, headers, token };
    } catch {
      return null;
    }
  }

  F.skin = () =>
    C.CATALOG?.skins?.[S.pet.skin] ||
    C.CATALOG?.skins?.[C.CATALOG?.default] ||
    C.CATALOG?.skins?.hana ||
    Object.values(C.CATALOG?.skins || {})[0];
  F.getCleanAvatarName = (sk = F.skin()) => {
    const raw = sk?.name || "";
    return raw.split(" · ")[0].trim() || raw;
  };
  C.LINE_FALLBACKS = {
    love: "happy",
    yawn: "sleeping",
    charging: "happy",
    gaming: "working",
    focus: "thinking",
    dizzy: "error",
  };
  F.line = (kind) =>
    F.pick(
      F.skin().lines[kind] ||
      (C.LINE_FALLBACKS[kind] ? F.skin().lines[C.LINE_FALLBACKS[kind]] : null) ||
      F.skin().lines.idle
    );


  function coreHttpEndpoint(path, wsUrlOverride, tokenOverride) {
    const cfg = F.coreHttpConfig(wsUrlOverride, tokenOverride);
    if (!cfg) {
      throw new Error("Invalid Core URL");
    }
    return { base: cfg.baseUrl, url: `${cfg.baseUrl}${path}`, headers: cfg.headers, token: cfg.token };
  }

  Object.assign(F, {
    canTransitionDisplay,
    showElement,
    hideElement,
    setCoreAuthError,
    reportCoreFetchError,
    readInjectedApiToken,
    resolveApiToken,
    coreHttpConfig,
    coreHttpEndpoint,
  });
})(typeof window !== "undefined" ? window : globalThis);
