/* MEKA · Companion Avatar & comunicación híbrida con el agente. Sin dependencias.
 *
 * - Inspirado en Soul-of-Waifu y docs/FILOSOFIA_HIBRIDA.md: identidad independiente del modelo
 *   con avatares intercambiables (Pixel Art animado ultraligero o stickers HD).
 * - Sin barras de estado vital punitivas: enfoque limpio en conversación, reacciones y presencia.
 * - Barra lateral oculta desplegable (Navigation Drawer con popover="manual" y scroll-snap).
 * - Comunicación en tiempo real con MEKA Core (WebSocket /v1/events + REST /v1/health).
 */
(() => {
  "use strict";

  const CATALOG = window.MEKA_SKINS;
  const STORAGE_KEY = "meka.companion.v2";
  const hasNativeHost = () =>
    typeof window.mekaStartDrag === "function" || Boolean(window.MEKA_NATIVE);
  const params = new URLSearchParams(location.search);
  const BOOT_TOKEN = params.get("token") || "";
  if (params.has("token")) {
    params.delete("token");
    try {
      if (typeof window.history?.replaceState === "function") {
        const cleanQuery = params.toString();
        window.history.replaceState(null, "", `${location.pathname || "/"}${cleanQuery ? `?${cleanQuery}` : ""}${location.hash || ""}`);
      }
    } catch (_) {}
  }
  const IS_DESKTOP = hasNativeHost() || params.has("desktop");
  const DEFAULT_CORE_URL = "ws://127.0.0.1:8765/v1/events";

  const FX = {
    idle:      { motion: "breathe",  label: "Stand By" },
    standby:   { motion: "breathe",  label: "Stand By" },
    greet:     { motion: "sway",     label: "Saludando",    particle: "wave",     miniParticle: "wave",     miniEvery: 1200, every: 1100, duration: 4500 },
    happy:     { motion: "bounce",   label: "Feliz",        particle: "heart",    miniParticle: "heart",    miniEvery: 1050, every: 1000, duration: 4200 },
    love:      { motion: "love",     label: "Amorosa",      particle: "heart",    miniParticle: "heart",    miniEvery: 950,  every: 950,  duration: 5500 },
    sigh:      { motion: "sigh",     label: "Suspirando",   particle: "sigh",     miniParticle: "sigh",     miniEvery: 1400, every: 1400, duration: 4600 },
    surprise:  { motion: "surprise", label: "Sorpresa",     particle: "alert",    miniParticle: "alert",    miniEvery: 1050, every: 1000, duration: 4200 },
    excited:   { motion: "excited",  label: "Emocionada",   particle: "star",     miniParticle: "star",     miniEvery: 850,  every: 850,  duration: 4800 },
    shy:       { motion: "shy",      label: "Tímida",       particle: "flower",   miniParticle: "flower",   miniEvery: 1100, every: 1100, duration: 4800 },
    chill:     { motion: "chill",    label: "Relajada",     particle: "coffee",   miniParticle: "coffee",   miniEvery: 1350, every: 1350, duration: 5200 },
    curious:   { motion: "curious",  label: "Curiosa",      particle: "question", miniParticle: "question", miniEvery: 1150, every: 1150, duration: 4600 },
    proud:     { motion: "proud",    label: "Orgullosa",    particle: "trophy",   miniParticle: "sparkle",  miniEvery: 950,  every: 950,  duration: 4800 },
    dance:     { motion: "dance",    label: "Bailando",     particle: "music",    miniParticle: "music",    miniEvery: 1000, every: 1100, duration: 5000 },
    working:   { motion: "sway",     label: "Trabajando",   particle: "bolt",     miniParticle: "bolt",     miniEvery: 1300, every: 1500 },
    thinking:  { motion: "tilt",     label: "Pensando",     particle: "thought",  miniParticle: "thought",  miniEvery: 1500, every: 1800, duration: 6500 },
    sleeping:  { motion: "sleep",    label: "En reposo",    particle: "z",        miniParticle: "z",        miniEvery: 1050, every: 1150, dim: true },
    yawn:      { motion: "yawn",     label: "Bostezando",   particle: "sleepZ",   miniParticle: "z",        miniEvery: 1300, every: 1500, duration: 3800 },
    charging:  { motion: "charging", label: "Cargando",     particle: "battery",  miniParticle: "battery",  miniEvery: 950,  every: 900,  duration: 4200 },
    gaming:    { motion: "gaming",   label: "Modo Gaming",  particle: "gamepad",  miniParticle: "gamepad",  miniEvery: 1300, every: 1400, duration: 6000 },
    focus:     { motion: "focus",    label: "Concentrada",  particle: "focus",    miniParticle: "focus",    miniEvery: 1400, every: 1500, duration: 6000 },
    dizzy:     { motion: "dizzy",    label: "Mareada",      particle: "dizzy",    miniParticle: "dizzy",    miniEvery: 1100, every: 1100, duration: 4500 },
    eating:    { motion: "munch",    label: "Recargando",   particle: "snack",    miniParticle: "sparkle",  miniEvery: 1100, every: 900,  duration: 3800 },
    error:     { motion: "shake",    label: "Alerta",       particle: "sweat",    miniParticle: "sweat",    miniEvery: 1000, every: 950,  duration: 3800 },
    celebrate: { motion: "jump",     label: "Completado",   particle: "sparkle",  miniParticle: "sparkle",  miniEvery: 950,  every: 850,  duration: 4200 },
    sad:       { motion: "droop",    label: "Triste",       particle: "droplet",  miniParticle: "droplet",  miniEvery: 1300, every: 1300, duration: 4500 },
  };

  const SAMPLE_EVENTS = [
    ["📂 Trabajando", { type: "agent.working", data: { task: "Organizando repositorio" } }],
    ["✅ Completado", { type: "agent.done", data: { summary: "Tarea finalizada con éxito ✨" } }],
    ["🤔 Pensando", { type: "emotion", data: { emotion: "thinking" } }],
    ["🔐 Autorizar", { type: "agent.confirm", data: { id: "demo-1", action: "aplicar cambios en archivos" } }],
    ["💬 Mensaje", { type: "message", data: { text: "¡Sistemas sincronizados con MEKA Core!", emotion: "happy" } }],
    ["❌ Error", { type: "agent.error", data: { message: "El proveedor tardó en responder" } }],
    ["💸 Límite API", { type: "budget.low", data: {} }],
    ["🔔 Notificación", { type: "system.notification", data: { id: 1, app: "Telegram", title: "Meka Dev", body: "Reunión técnica One UI 9" } }],
    ["📡 Radar de Novedades", { type: "radar.alert", data: { id: "snoopy-bk-navidad", title: "Snoopy × Burger King Navidad 2026 (México)", summary: "Arranca hoy en sucursales de México con caja coleccionable y figuras navideñas.", category: "Coleccionables", color: "#FF3B30", badge: "HOY", url: "file:///C:/Radar/Novedades/index.html?event=snoopy-bk-navidad" } }],
    ["🎵 Multimedia", { type: "system.media", data: { playing: true, title: "Starboy", artist: "The Weeknd", app: "Spotify", position: 32, duration: 230 } }],
    ["🎯 Concentración", { type: "focus.started", data: { until: Math.floor(Date.now() / 1000) + 14400, minutes: 240 } }],
    ["⏹ Fin Focus", { type: "focus.ended", data: { reason: "user", held: 3, notifications: 2 } }],
    ["⏰ Recordatorio", { type: "reminder.due", data: { id: 1, title: "Revisar despliegue", text: "⏰ Te recuerdo: Revisar despliegue" } }],
    ["💡 Proactiva", { type: "nudge", data: { text: "Tienes 2 tareas pendientes para hoy ✨", kind: "tasks", tasks: 2, overdue: 0, notifications: 0 } }],
  ];

  // ------------------------------------------------------------------ utilidades y transiciones

  const $ = (id) => document.getElementById(id);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  }

  function showElement(el) {
    if (!el) return;
    el.removeAttribute("data-closing");
    el.hidden = false;
  }

  async function hideElement(el) {
    if (!el || el.hidden) return;
    if (canTransitionDisplay()) {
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

  const els = {
    mainDesk: $("mainDesk"),
    stage: $("stage"),
    stageTop: $("stageTop"),
    headerBattery: $("headerBattery"),
    focusBadge: $("focusBadge"),
    focusTimerText: $("focusTimerText"),
    focusToggleBtn: $("focusToggleBtn"),
    focusCardSwitchBtn: $("focusCardSwitchBtn"),
    focusCardSwitchLabel: $("focusCardSwitchLabel"),
    glassToggleBtn: $("glassToggleBtn"),
    focusSummaryText: $("focusSummaryText"),
    stageFocusCard: $("stageFocusCard"),
    stageHero: $("stageHero"),
    stageShelf: $("stageShelf"),
    stageSkinsCard: $("stageSkinsCard"),
    skinsCloseBtn: $("skinsCloseBtn"),
    proactiveBanner: $("proactiveBanner"),
    proactiveBannerIcon: $("proactiveBannerIcon"),
    proactiveBannerKicker: $("proactiveBannerKicker"),
    proactiveBannerTitle: $("proactiveBannerTitle"),
    proactiveBannerActions: $("proactiveBannerActions"),
    proactiveDoneBtn: $("proactiveDoneBtn"),
    proactiveSnoozeBtn: $("proactiveSnoozeBtn"),
    proactiveCloseBtn: $("proactiveCloseBtn"),
    proactiveAskBtn: $("proactiveAskBtn"),
    notifSystemBtn: $("notifSystemBtn"),
    proactiveTasksSection: $("proactiveTasksSection"),
    radarBanner: $("radarBanner"),
    radarBannerIcon: $("radarBannerIcon"),
    radarBannerCategory: $("radarBannerCategory"),
    radarBannerBadge: $("radarBannerBadge"),
    radarBannerTitle: $("radarBannerTitle"),
    radarBannerSummary: $("radarBannerSummary"),
    radarOpenBtn: $("radarOpenBtn"),
    radarCloseBtn: $("radarCloseBtn"),
    notifRadarBtn: $("notifRadarBtn"),
    radarExternalShortcutBtn: $("radarExternalShortcutBtn"),
    radarInboxBar: $("radarInboxBar"),
    radarOpenDashboardBtn: $("radarOpenDashboardBtn"),
    radarShowAllNotifsBtn: $("radarShowAllNotifsBtn"),
    stageCompactNotif: $("stageCompactNotif"),
    compactNotifAvatarTrigger: $("compactNotifAvatarTrigger"),
    compactNotifAvatarImg: $("compactNotifAvatarImg"),
    compactNotifCard: $("compactNotifCard"),
    compactNotifBrand: $("compactNotifBrand"),
    compactNotifApp: $("compactNotifApp"),
    compactNotifTime: $("compactNotifTime"),
    compactNotifCloseBtn: $("compactNotifCloseBtn"),
    compactNotifScroll: $("compactNotifScroll"),
    compactNotifTitle: $("compactNotifTitle"),
    compactNotifBody: $("compactNotifBody"),
    taskCountBadge: $("taskCountBadge"),
    stageTaskList: $("stageTaskList"),
    notifScrollArea: $("notifScrollArea"),
    drawer: $("drawer"),
    drawerOpen: $("drawer-open"),
    drawerClose: $("drawer-close"),
    skinBadge: $("skinBadge"),
    miniThumb: $("miniThumb"),
    miniParticles: $("miniParticles"),
    expandHint: $("expandHint"),
    // Samsung Brief & One UI 9
    briefDots: $("briefDots"),
    briefViewport: $("briefViewport"),
    briefTrack: $("briefTrack"),
    briefAvatar: $("briefAvatar"),
    briefMedia: $("briefMedia"),
    briefNotif: $("briefNotif"),
    briefNotifIcon: $("briefNotifIcon"),
    briefNotifBrand: $("briefNotifBrand"),
    briefNotifEmoji: $("briefNotifEmoji"),
    briefNotifSvg: $("briefNotifSvg"),
    briefMediaTitle: $("briefMediaTitle"),
    briefMediaArtist: $("briefMediaArtist"),
    briefWaveform: $("briefWaveform"),
    briefNotifTitle: $("briefNotifTitle"),
    briefNotifSubtitle: $("briefNotifSubtitle"),
    briefNotifDot: $("briefNotifDot"),
    stageNotifCard: $("stageNotifCard"),
    stageNotifList: $("stageNotifList"),
    stageNotifEmpty: $("stageNotifEmpty"),
    notifCountBadge: $("notifCountBadge"),
    notifClearAllBtn: $("notifClearAllBtn"),
    heroMoodDrawer: $("heroMoodDrawer"),
    heroMoodToggle: $("heroMoodToggle"),
    heroMoodToggleIcon: $("heroMoodToggleIcon"),
    heroMoodDrawerPanel: $("heroMoodDrawerPanel"),
    heroMoodDrawerInner: $("heroMoodDrawerInner"),
    heroMoodBar: $("heroMoodBar"),
    pet: $("pet"),
    body: $("petBody"),
    img: $("petImg") || $("sprite"),
    pixel: $("pixelSprite"),
    particles: $("particles"),
    bubble: $("bubble"),
    bubbleSpeaker: $("bubbleSpeaker"),
    bubbleTag: $("bubbleTag"),
    bubbleText: $("bubbleText"),
    confirmPreview: $("confirmPreview"),
    confirmDangerBadge: $("confirmDangerBadge"),
    confirmBar: $("confirmBar"),
    confirmApprove: $("confirmApprove"),
    confirmReject: $("confirmReject"),
    skinNameLabel: $("skinNameLabel"),
    stateLabel: $("stateLabel"),
    menuBtn: $("menuBtn"),
    menu: $("menu"),
    chatForm: $("chatForm") || $("promptForm"),
    chatInput: $("chatInput") || $("promptInput"),
    promptForm: $("promptForm") || $("chatForm"),
    promptInput: $("promptInput") || $("chatInput"),
    promptMic: $("promptMic"),
    promptSend: $("promptSend"),
    styleToggleBtn: $("styleToggleBtn"),
    popoutBtn: $("popoutBtn"),
    themeToggle: $("themeToggle"),
    themeToggleLabel: $("themeToggleLabel"),
    styleIndicator: $("styleIndicator"),
    skinCards: $("skinCards"),
    coreBadge: $("coreBadge"),
    coreToken: $("coreToken"),
    coreHealthInfo: $("coreHealthInfo"),
    eventLog: $("eventLog"),
    clearLog: $("clearLog"),
    hudCoreDot: $("hudCoreDot"),
    hudCoreText: $("hudCoreText"),
    hudMoodIcon: $("hudMoodIcon"),
    hudMoodText: $("hudMoodText"),
    hudSkinText: $("hudSkinText"),
    miniMusicBar: $("miniMusicBar"),
    hudBatteryChip: $("hudBatteryChip"),
    hudBatteryIcon: $("hudBatteryIcon"),
    hudBatteryText: $("hudBatteryText"),
    mediaWidget: $("mediaWidget"),
    mediaDevicePill: $("mediaDevicePill"),
    mediaDeviceIcon: $("mediaDeviceIcon"),
    mediaSource: $("mediaSource") || $("mediaApp"),
    mediaApp: $("mediaApp") || $("mediaSource"),
    mediaCopyTrackBtn: $("mediaCopyTrackBtn"),
    mediaSearchYtBtn: $("mediaSearchYtBtn"),
    mediaOutputBtn: $("mediaOutputBtn"),
    mediaTitle: $("mediaTitle"),
    mediaDot: $("mediaDot"),
    mediaArtist: $("mediaArtist"),
    mediaBar: $("mediaBar"),
    mediaBarFill: $("mediaBarFill"),
    mediaBarOrb: $("mediaBarOrb"),
    mediaTime: $("mediaTime"),
    mediaTimeCurrent: $("mediaTimeCurrent"),
    mediaTimeTotal: $("mediaTimeTotal"),
    mediaOpenAppBtn: $("mediaOpenAppBtn"),
    mediaPrev: $("mediaPrev"),
    mediaPlayPause: $("mediaPlayPause"),
    mediaNext: $("mediaNext"),
    mediaMuteBtn: $("mediaMuteBtn"),
    hudActionGreet: $("hudActionGreet"),
    hudActionSleep: $("hudActionSleep"),
    hudActionSleepIcon: $("hudActionSleepIcon"),
    hudActionSleepLabel: $("hudActionSleepLabel"),
    hudActionStyle: $("hudActionStyle"),
    hudActionStyleLabel: $("hudActionStyleLabel"),
    hudActionSkins: $("hudActionSkins"),
    stageGlassCoverBlur: $("stageGlassCoverBlur"),
    stageSettingsCard: $("stageSettingsCard"),
    settingsCloseBtn: $("settingsCloseBtn"),
    settingsScrollArea: $("settingsScrollArea"),
    privateToggleBtn: $("privateToggleBtn"),
    sleepToggleBtn: $("sleepToggleBtn"),
    settingsProactiveBtn: $("settingsProactiveBtn"),
    settingsRadarBtn: $("settingsRadarBtn"),
    settingsCenterBtn: $("settingsCenterBtn"),
    settingsDodgeBtn: $("settingsDodgeBtn"),
    settingsScreenshotBtn: $("settingsScreenshotBtn"),
    settingsHideTrayBtn: $("settingsHideTrayBtn"),
    closeAppBtn: $("closeAppBtn"),
    topHideTrayBtn: $("topHideTrayBtn"),
    topCloseAppBtn: $("topCloseAppBtn"),
    autoExpandToggleBtn: $("autoExpandToggleBtn"),
    winEventsToggleBtn: $("winEventsToggleBtn"),
    autoStartToggleBtn: $("autoStartToggleBtn"),
    coreRunsSummary: $("coreRunsSummary"),
    coreResetSessionBtn: $("coreResetSessionBtn"),
    taskQuickForm: $("taskQuickForm"),
    taskQuickInput: $("taskQuickInput"),
    taskQuickTime: $("taskQuickTime"),
    taskQuickSubmit: $("taskQuickSubmit"),
    notifBriefHeader: $("notifBriefHeader"),
    notifStackCounter: $("notifStackCounter"),
    notifStackModeBtn: $("notifStackModeBtn"),
    agentReplyDock: $("agentReplyDock"),
    agentDockSpeaker: $("agentDockSpeaker"),
    agentDockBadge: $("agentDockBadge"),
    agentStackCounter: $("agentStackCounter"),
    agentDockMeta: $("agentDockMeta"),
    agentStackWrap: $("agentStackWrap"),
    agentMessageStack: $("agentMessageStack"),
    agentDockBody: $("agentDockBody"),
    agentDockText: $("agentDockText"),
    chatInput: $("chatInput"),
    briefMediaCover: $("briefMediaCover"),
    briefMediaIcon: $("briefMediaIcon"),
    mediaCoverBackdropImg: $("mediaCoverBackdropImg"),
    mediaArtworkWrap: $("mediaArtworkWrap"),
    mediaCoverImg: $("mediaCoverImg"),
    mediaDiscIcon: $("mediaDiscIcon"),
    mediaProgressNative: $("mediaProgressNative"),
    mediaAlbum: $("mediaAlbum"),
  };

  // ------------------------------------------------------------------ estado persistente

  function defaults() {
    return {
      skin: "hana",
      style: "anime",
      theme: "dark",
      glass: "liquid",
      sleeping: false,
      privateMode: false,
      autoExpandEvents: false,
      winEventsEnabled: true,
    };
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && typeof saved === "object") {
        const glass = saved.glass === "normal" ? "normal" : "liquid";
        // Ignora autoExpandEvents de sesiones antiguas salvo toggle manual explícito
        const autoExpandEvents = saved.autoExpandManual === true
          ? Boolean(saved.autoExpandEvents)
          : false;
        const winEventsEnabled = typeof saved.winEventsEnabled === "boolean"
          ? saved.winEventsEnabled
          : true;
        return { ...defaults(), ...saved, glass, autoExpandEvents, winEventsEnabled, style: "anime" };
      }
    } catch {
      /* Almacenamiento no disponible */
    }
    return defaults();
  }

  function save(nextState) {
    if (nextState && typeof nextState === "object") {
      Object.assign(pet, nextState);
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pet));
    } catch {
      /* Modo privado */
    }
  }

  const pet = load();
  if (!CATALOG?.skins?.[pet.skin]) {
    pet.skin = CATALOG?.skins?.[CATALOG?.default] ? CATALOG.default : "hana";
    save();
  }
  pet.style = "anime";

  // ------------------------------------------------------------------ estado en ejecución

  let base = pet.sleeping ? "sleeping" : "idle";
  let current = base;
  let agentWorking = false;
  let pendingConfirmId = null;
  let pendingDockQueue = [];
  let dockUpdateSeq = 0;
  let transientTimer = null;
  let particleTimer = null;
  let particleSeq = 0;
  let miniParticleTimer = null;
  let miniParticleSeq = 0;
  let bubbleTimer = null;
  let typeTimer = null;
  let lastPet = 0;
  let inactivityTimer = null;
  let isAutoSleeping = false;
  let isMusicReactivity = false;
  let musicActiveLabel = null;
  let transientEventTimer = null;
  let transientEventAction = null;
  let islandPulseTimer = null;
  let mediaGlowTimer = null;
  let islandPulsePreviewText = null;
  let petClickMoodIndex = 0;
  let hasDockMessage = false;
  let focusActive = false;
  let focusUntil = null;
  let focusInterval = null;
  let focusRenewTimer = null;
  let lastFocusToggleAt = 0;
  const FOCUS_RENEW_MS = 180 * 60 * 1000;
  const proactiveUser = new URLSearchParams(window.location.search).get("user") || "me";
  let pendingTasks = [];
  let activeProactiveAlert = null;
  const RADAR_ALERT_AUTO_HIDE_MS = 12_000;
  const RADAR_INBOX_STORAGE_KEY = "meka.radar.inbox.v1";
  const RADAR_SESSION_STORAGE_KEY = "meka.radar.session.v2";
  const RADAR_DISMISSED_STORAGE_KEY = "meka.radar.dismissed.v1";
  const RADAR_INBOX_MAX_ITEMS = 8;
  const RADAR_SESSION_MAX_ITEMS = 20;
  const LOCAL_TASKS_STORAGE_KEY = "meka.local.tasks.v1";
  let localRadarInbox = [];
  let dismissedRadarIds = new Set();
  let taskAlarmTimer = null;
  let taskTickTimer = null;
  let hannaPulseTimer = null;
  let activeTaskChipMinutes = 0;
  let offlineLocalTaskSeq = -5000;
  const firedTaskReminderKeys = new Map();
  let notifSection = "system"; // "system" | "tasks" | "radar"
  let notifSectionSwitchTimer = null;
  let activeRadarAlert = null;
  let radarAutoHideTimer = null;
  let radarAutoHideDeadline = 0;
  let radarRemainingMs = 0;
  let radarBannerHovered = false;
  const COMPACT_NOTIF_AUTO_HIDE_MS = 7000;
  let compactNotifActive = false;
  let activeCompactNotif = null;
  let compactNotifTimer = null;
  let compactNotifDeadline = 0;
  let compactNotifRemainingMs = 0;
  let compactNotifHovered = false;
  let compactNotifWasExpandedBefore = false;
  let compactNotifPrevView = "hero";
  let momentaryExpandTimer = null;
  let momentaryCollapseAt = 0;
  let wasCollapsedBeforeMomentary = false;
  const INACTIVITY_DELAY_MS = 60_000;
  const NATIVE_IDLE_FRESH_MS = 75_000;
  const YAWN_DURATION_MS = 3500;
  let lastNativeIdleAt = 0;
  let localYawnTimer = null;
  let isLocalYawning = false;
  let tempBodyMotionTimer = null;
  let activeTempBodyMotion = null;
  let lastPowerPlugged = null;
  let lastPowerLowOrSaver = false;
  let activeWindowsContext = "normal";
  let activeWindowsApp = "";
  let activeWindowsContextSpec = null;
  let islandPulsePreviewIconSvg = "";
  let islandPulsePreviewColor = "";
  let lastNetworkOnline = null;
  let lastVolumePercent = null;
  let lastVolumeMuted = null;
  let petDoubleClickToggle = false;
  let heightUpdateRafId = null;
  const HANNA_HISTORY_LIMIT = 10;
  let hannaMessageHistory = [];
  let hannaActiveIndex = 0;
  let hannaMessageSeq = 0;
  let notifStackIndex = 0;
  let notifStackExpandedAll = false;
  let mediaShowRemaining = false;
  let lastCopiedTrackTimer = null;
  let stageInputFocusOutTimer = null;
  const STACK_GLIDE_MS = 280;
  const STACK_WHEEL_THRESHOLD = 22;
  const STACK_WHEEL_COOLDOWN_MS = 240;
  const boundStackDecks = new WeakSet();
  const stackGlideTimers = new WeakMap();
  const stackPostLayoutRafs = new WeakMap();
  const proactiveCooldowns = new Map();
  const recentNonRadarNotifTimes = [];
  let contextFocusStartedAt = 0;
  let lastPowerLow20 = false;

  const core = {
    ws: null,
    connected: false,
    offline: false,
    retry: 1000,
    timer: null,
    url: DEFAULT_CORE_URL,
    token: "",
  };
  core.send = (message) => {
    if (core.connected && core.ws) core.ws.send(JSON.stringify(message));
  };

  function reportCoreFetchError(endpoint, err) {
    console.warn(`[MEKA] Error al consultar ${endpoint}:`, err);
    if (!core.connected) {
      core.offline = true;
      const el = $("coreStatus");
      if (el) el.textContent = "desconectado";
      if (els.coreBadge) els.coreBadge.dataset.connected = "false";
      if (els.hudCoreText) els.hudCoreText.textContent = "Core desconectado";
      if (els.hudCoreDot) {
        els.hudCoreDot.style.background = "#ff453a";
        els.hudCoreDot.style.boxShadow = "0 0 6px #ff453a";
      }
      if (typeof updateStageBadges === "function") {
        updateStageBadges();
      }
    }
  }

  function coreHttpConfig(wsUrlOverride, tokenOverride) {
    try {
      const rawUrl =
        wsUrlOverride ||
        core.url ||
        params.get("core") ||
        ($("coreUrl") ? $("coreUrl").value.trim() : "") ||
        DEFAULT_CORE_URL;
      const u = new URL(rawUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const token =
        tokenOverride !== undefined
          ? tokenOverride
          : core.token || BOOT_TOKEN || (els.coreToken ? els.coreToken.value.trim() : "");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      return { baseUrl: `${httpProto}//${u.host}`, headers, token };
    } catch {
      return null;
    }
  }

  const skin = () =>
    CATALOG?.skins?.[pet.skin] ||
    CATALOG?.skins?.[CATALOG?.default] ||
    CATALOG?.skins?.hana ||
    Object.values(CATALOG?.skins || {})[0];
  const getCleanAvatarName = (sk = skin()) => {
    const raw = sk?.name || "";
    return raw.split(" · ")[0].trim() || raw;
  };
  const LINE_FALLBACKS = {
    love: "happy",
    yawn: "sleeping",
    charging: "happy",
    gaming: "working",
    focus: "thinking",
    dizzy: "error",
  };
  const line = (kind) =>
    pick(
      skin().lines[kind] ||
      (LINE_FALLBACKS[kind] ? skin().lines[LINE_FALLBACKS[kind]] : null) ||
      skin().lines.idle
    );

  const EMOTION_ALIASES = {
    idle: "idle",
    ready: "idle",
    online: "idle",
    standby: "standby",
    "stand-by": "standby",
    stand_by: "standby",
    calm: "standby",
    neutral: "standby",
    greet: "greet",
    greeting: "greet",
    wave: "greet",
    hello: "greet",
    hi: "greet",
    welcome: "greet",
    happy: "happy",
    joy: "happy",
    love: "love",
    amor: "love",
    corazon: "love",
    corazón: "love",
    affection: "love",
    heart: "love",
    adore: "love",
    cariño: "love",
    surprise: "surprise",
    surprised: "surprise",
    shock: "surprise",
    shocked: "surprise",
    alert: "surprise",
    amazed: "surprise",
    wow: "surprise",
    dance: "dance",
    dancing: "dance",
    music: "dance",
    groove: "dance",
    working: "working",
    work: "working",
    busy: "working",
    thinking: "thinking",
    think: "thinking",
    curious: "curious",
    curiosa: "curious",
    duda: "curious",
    wonder: "curious",
    sleeping: "sleeping",
    sleep: "sleeping",
    nap: "sleeping",
    afk: "sleeping",
    yawn: "yawn",
    yawning: "yawn",
    bostezo: "yawn",
    bostezando: "yawn",
    sleepy: "yawn",
    soñolienta: "yawn",
    charging: "charging",
    charge: "charging",
    cargando: "charging",
    plugged: "charging",
    gaming: "gaming",
    game: "gaming",
    gamer: "gaming",
    jugando: "gaming",
    focus: "focus",
    focused: "focus",
    concentracion: "focus",
    concentración: "focus",
    concentrada: "focus",
    coding: "focus",
    dizzy: "dizzy",
    mareo: "dizzy",
    mareada: "dizzy",
    confused: "dizzy",
    offline: "dizzy",
    eating: "eating",
    eat: "eating",
    snack: "eating",
    error: "error",
    fail: "error",
    failed: "error",
    warning: "error",
    celebrate: "celebrate",
    celebration: "celebrate",
    victory: "celebrate",
    proud: "proud",
    orgullosa: "proud",
    orgullo: "proud",
    excited: "excited",
    emocionada: "excited",
    hype: "excited",
    shy: "shy",
    timida: "shy",
    tímida: "shy",
    blush: "shy",
    sonrojada: "shy",
    chill: "chill",
    relajada: "chill",
    relax: "chill",
    serena: "chill",
    sad: "sad",
    unhappy: "sad",
    sigh: "sigh",
    suspiro: "sigh",
    cansada: "sigh",
    exhausted: "sigh",
    tired: "sigh",
    sorry: "sad",
  };

  function inferEmotionFromText(text = "") {
    const t = String(text || "").trim();
    if (!t) return null;
    if (/\b(?:te quiero|te amo|amor|cariñ[oa]|adoro)\b|❤️|💖|💕|💗/i.test(t)) {
      return "love";
    }
    if (/\b(?:qué emoción|increíble|genial|hype|épico|wow)\b|🤩|🌟/i.test(t)) {
      return "excited";
    }
    if (/\b(?:orgullos[oa]|logrado|impecable|medalla)\b|🏆/i.test(t)) {
      return "proud";
    }
    if (/\b(?:me da pena|da pena|penita|t[ií]mid[oa]|avergonzad[oa]|sonrojad[oa])\b|😳|🌸/i.test(t)) {
      return "shy";
    }
    if (/\b(?:curios[oa]|hmm+|qué ser[aá]|interesante)\b|🔍/i.test(t)) {
      return "curious";
    }
    if (/\b(?:relajad[oa]|chill|tranquil[oa]|caf[eé]|t[eé] verde|taza de t[eé]|infusi[oó]n)\b|☕/i.test(t)) {
      return "chill";
    }
    if (/\b(?:bostez[oa]|bostezando|sueñ[oa]|soñolient[oa])\b|🥱/i.test(t)) {
      return "yawn";
    }
    if (/\b(?:cargando|cargador|enchufad[oa]|recargando bater[ií]a)\b|🔌|🔋⚡/i.test(t)) {
      return "charging";
    }
    if (/\b(?:modo gaming|gaming|gamer|jugando|videojuego)\b|🎮|🕹️/i.test(t)) {
      return "gaming";
    }
    if (/\b(?:concentrad[oa]|concentraci[oó]n|enfoque|modo focus|programando|estudiando)\b|🎯/i.test(t)) {
      return "focus";
    }
    if (/\b(?:maread[oa]|mareo|aturdid[oa]|sin conexi[oó]n|desconectad[oa])\b|💫|😵‍💫/i.test(t)) {
      return "dizzy";
    }
    if (/\b(?:suspir[oa]|cansad[oa]|fiu+|exhaust[oa])\b|😮‍💨/i.test(t)) {
      return "sigh";
    }
    if (/¡¿|¿!|¡\?|!\?|\bsorpres(?:a|ivo|iva)\b|\binesperad[oa]s?\b/i.test(t)) {
      return "surprise";
    }
    if (/\btriste(?:za)?\b|\blamento\b|\blo siento\b/i.test(t)) {
      return "sad";
    }
    return null;
  }

  function normalizeEmotion(raw, text = "") {
    const key = String(raw || "").trim().toLowerCase();
    const mapped = key ? (Object.hasOwn(FX, key) ? key : (EMOTION_ALIASES[key] || null)) : null;
    const inferred = inferEmotionFromText(text);
    if (inferred && (!mapped || mapped === "idle" || mapped === "happy")) {
      return inferred;
    }
    if (mapped) return mapped;
    return null;
  }

  const validState = (name, text = "") => normalizeEmotion(name, text);

  function logActivity(tag, detail = "") {
    if (!els.eventLog) return;
    const li = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = new Date().toTimeString().slice(0, 8);
    const code = document.createElement("code");
    code.textContent = tag;
    const span = document.createElement("span");
    span.textContent = detail;
    li.append(time, code, span);
    els.eventLog.prepend(li);
    while (els.eventLog.children.length > 25) {
      els.eventLog.lastElementChild.remove();
    }
  }

  // ------------------------------------------------------------------ Selector de Personajes y Gestión de Vistas Exclusivas

  let skinsCardOpen = false;
  let stageView = "hero"; // 'hero' | 'skins' | 'notifs' | 'media'

  const HERO_MOOD_AUTO_HIDE_MS = 3000;
  let heroMoodDrawerOpen = false;
  let heroMoodAutoHideTimer = null;
  let heroMoodKeyboardFocus = false;

  function clearHeroMoodAutoHideTimer() {
    if (heroMoodAutoHideTimer) {
      clearTimeout(heroMoodAutoHideTimer);
      heroMoodAutoHideTimer = null;
    }
  }

  function isHeroMoodDrawerEngaged() {
    const drawer = els.heroMoodDrawer || $("heroMoodDrawer");
    if (!drawer) return false;
    if (typeof drawer.matches === "function" && drawer.matches(":hover")) return true;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (active && typeof drawer.contains === "function" && drawer.contains(active) && heroMoodKeyboardFocus) {
      return true;
    }
    return false;
  }

  function scheduleHeroMoodAutoHide(delayMs = HERO_MOOD_AUTO_HIDE_MS) {
    clearHeroMoodAutoHideTimer();
    if (!heroMoodDrawerOpen) return;
    heroMoodAutoHideTimer = setTimeout(() => {
      heroMoodAutoHideTimer = null;
      if (!heroMoodDrawerOpen) return;
      if (isHeroMoodDrawerEngaged()) return;
      setHeroMoodDrawerOpen(false);
    }, delayMs);
  }

  function setHeroMoodDrawerOpen(open) {
    const nextOpen = Boolean(open);
    const drawer = els.heroMoodDrawer || $("heroMoodDrawer");
    const toggle = els.heroMoodToggle || $("heroMoodToggle");
    const panel = els.heroMoodDrawerPanel || $("heroMoodDrawerPanel");

    heroMoodDrawerOpen = nextOpen;
    clearHeroMoodAutoHideTimer();
    if (!nextOpen) {
      heroMoodKeyboardFocus = false;
    }

    if (drawer) {
      drawer.classList.toggle("is-open", nextOpen);
    }
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(nextOpen));
    }
    if (panel) {
      panel.setAttribute("aria-hidden", String(!nextOpen));
      if ("inert" in panel) {
        panel.inert = !nextOpen;
      }
    }
    const moodBar = els.heroMoodBar || $("heroMoodBar");
    if (moodBar && typeof moodBar.querySelectorAll === "function") {
      moodBar.querySelectorAll("button[data-mood]").forEach((btn) => {
        if (nextOpen) btn.removeAttribute?.("tabindex");
        else btn.setAttribute?.("tabindex", "-1");
      });
    }

    requestExpandedHeightUpdate();

    if (nextOpen && !isHeroMoodDrawerEngaged()) {
      scheduleHeroMoodAutoHide(HERO_MOOD_AUTO_HIDE_MS);
    }
  }

  function isInputLikeElement(el) {
    if (!el) return false;
    if (typeof el.matches === "function") {
      try {
        if (el.matches("input, textarea")) return true;
      } catch (_) {}
    }
    const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
    return tag === "INPUT" || tag === "TEXTAREA";
  }

  function isStageInputElement(el) {
    if (!isInputLikeElement(el)) return false;
    if (
      el === els.chatInput ||
      el === els.promptInput ||
      el === (els.taskQuickInput || $("taskQuickInput"))
    ) {
      return true;
    }
    const stageEl = els.stage || $("stage");
    if (stageEl && typeof stageEl.contains === "function") {
      return stageEl.contains(el);
    }
    return false;
  }

  function isTaskQuickInputActive() {
    const quickForm = els.taskQuickForm || $("taskQuickForm");
    const quickInput = els.taskQuickInput || $("taskQuickInput");
    const quickTime = els.taskQuickTime || $("taskQuickTime");
    if (!quickInput && !quickTime) return false;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (active && (active === quickInput || active === quickTime || (quickForm && active.closest?.("#taskQuickForm") === quickForm))) {
      return true;
    }
    if (typeof quickInput?.value === "string" && quickInput.value.trim().length > 0) return true;
    if (typeof quickTime?.value === "string" && quickTime.value.trim().length > 0) return true;
    return activeTaskChipMinutes > 0;
  }

  function isAnyStageInputActive() {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (isStageInputElement(active)) return true;
    const chatVal = els.chatInput?.value;
    if (typeof chatVal === "string" && chatVal.trim().length > 0) return true;
    return isTaskQuickInputActive();
  }

  function isStageHovered() {
    return Boolean(typeof els.stage?.matches === "function" && els.stage.matches(":hover"));
  }

  function briefToStageView(brief) {
    switch (brief) {
      case "media": return "media";
      case "notif": return "notifs";
      case "avatar":
      default:
        return "hero";
    }
  }

  function setStageView(view, opts = {}) {
    if (!["hero", "media", "notifs", "skins", "focus", "settings"].includes(view)) {
      view = "hero";
    }
    if (compactNotifActive && !opts?.keepCompactNotif) {
      exitCompactNotifState();
    }
    stageView = view;
    if (view !== "hero" && heroMoodDrawerOpen) {
      setHeroMoodDrawerOpen(false);
    }
    if (els.stage) {
      els.stage.setAttribute("data-stage-view", view);
    }
    if (els.stageShelf) {
      els.stageShelf.setAttribute("data-stage-view", view);
    }

    skinsCardOpen = (view === "skins");
    els.stage?.classList.toggle("has-skins-open", skinsCardOpen);

    // Mutua exclusión gobernada por la vista activa
    if (els.stageSkinsCard) els.stageSkinsCard.hidden = (view !== "skins");
    if (els.stageHero) els.stageHero.hidden = (view !== "hero");
    if (els.stageNotifCard) els.stageNotifCard.hidden = (view !== "notifs");
    if (els.mediaWidget) els.mediaWidget.hidden = (view !== "media");
    if (els.stageFocusCard) els.stageFocusCard.hidden = (view !== "focus");
    if (els.stageSettingsCard) els.stageSettingsCard.hidden = (view !== "settings");

    if (view === "skins") {
      els.hudActionSkins?.classList.add("is-active");
      els.hudActionSkins?.setAttribute("aria-expanded", "true");
      els.drawerOpen?.setAttribute("aria-expanded", "true");
      renderSkinCards();
    } else {
      els.hudActionSkins?.classList.remove("is-active");
      els.hudActionSkins?.setAttribute("aria-expanded", "false");
      els.drawerOpen?.setAttribute("aria-expanded", "false");
    }

    if (els.menuBtn) {
      els.menuBtn.classList.toggle("is-active", view === "settings");
      els.menuBtn.setAttribute("aria-expanded", String(view === "settings"));
    }

    if (view === "settings" && core.connected && typeof fetchCoreDiagnosticsSummary === "function") {
      fetchCoreDiagnosticsSummary();
    }

    if (els.chatForm) {
      els.chatForm.hidden = !notchExpanded || (stageView !== "hero");
    }

    syncVisibleStacks();
    if (typeof syncMediaTickerState === "function") {
      syncMediaTickerState();
    }
    if ((view === "media" || view === "notifs") && typeof updateAllMarquees === "function") {
      updateAllMarquees();
    }
    requestExpandedHeightUpdate();
  }

  function setSkinsCardOpen(open) {
    const shouldOpen = Boolean(open);
    if (!els.stage) return;

    if (shouldOpen) {
      if (!notchExpanded) {
        setNotchExpanded(true);
      }
      setStageView("skins");
    } else {
      setStageView(briefToStageView(activeBrief));
    }
  }

  function toggleSkinsCard() {
    setSkinsCardOpen(!skinsCardOpen);
  }

  function setSettingsCardOpen(open) {
    const shouldOpen = Boolean(open);
    if (!els.stage) return;
    if (shouldOpen) {
      if (!notchExpanded) {
        setNotchExpanded(true);
      }
      setStageView("settings");
    } else {
      setStageView("hero");
    }
  }

  function toggleSettingsCard() {
    setSettingsCardOpen(stageView !== "settings");
  }

  function setupSkinsSelector() {
    els.hudActionSkins?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleSkinsCard();
    });

    els.drawerOpen?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleSkinsCard();
    });

    els.skinsCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      setSkinsCardOpen(false);
    });

    window.MEKA_DRAWER = {
      open: () => setSkinsCardOpen(true),
      close: () => setSkinsCardOpen(false),
      toggle: toggleSkinsCard,
    };
  }

  // ------------------------------------------------------------------ sprites y animación Chibi HD

  const SPRITE_FALLBACKS = {
    love: "happy",
    yawn: "sleeping",
    charging: "happy",
    gaming: "working",
    focus: "thinking",
    dizzy: "error",
  };

  function spriteFor(state) {
    const sk = skin();
    const keys =
      sk.states[state] ||
      (SPRITE_FALLBACKS[state] ? sk.states[SPRITE_FALLBACKS[state]] : null) ||
      sk.states.idle;
    const key = pick(keys);
    return sk.sprites[key] || sk.sprites.idle;
  }

  function setSprite(src) {
    const miniEl = els.miniThumb || $("miniThumb");
    if (miniEl && miniEl.getAttribute("src") !== src) miniEl.src = src;
    const imgEl = els.img || $("petImg") || $("sprite");
    if (imgEl && imgEl.getAttribute("src") !== src) imgEl.src = src;
    else renderPixel();
  }

  function preload(sk) {
    if (!sk || !sk.sprites) return;
    for (const src of Object.values(sk.sprites)) new Image().src = src;
  }

  function renderPixel() {
    const imgEl = els.img || $("petImg") || $("sprite");
    els.pet?.classList.add("is-smooth");
    els.stage?.classList.add("is-smooth");
    document.documentElement.dataset.style = "anime";
    if (imgEl) imgEl.hidden = false;
    if (els.pixel) els.pixel.hidden = true;
    if (els.styleIndicator) {
      els.styleIndicator.textContent = "Chibi HD";
    }
  }

  els.img?.addEventListener("load", renderPixel);

  // ------------------------------------------------------------------ máquina de estados del avatar

  function setStateLabelContent(labelEl, text, iconSvg = "", iconColor = "") {
    if (!labelEl) return;
    const raw = String(text || "");
    labelEl.setAttribute("data-raw-text", raw);
    labelEl.classList.remove("is-marquee", "is-marquee-360");
    if (iconSvg) {
      labelEl.classList.add("has-inline-icon");
      if (iconColor) {
        labelEl.style.setProperty("--state-icon-color", iconColor);
      } else {
        labelEl.style.removeProperty("--state-icon-color");
      }
      if (typeof labelEl.replaceChildren === "function") {
        const iconSpan = document.createElement("span");
        iconSpan.className = "state-inline-icon";
        iconSpan.setAttribute("aria-hidden", "true");
        iconSpan.innerHTML = iconSvg;
        const textSpan = document.createElement("span");
        textSpan.className = "state-inline-text";
        textSpan.textContent = raw;
        labelEl.replaceChildren(iconSpan, textSpan);
      } else {
        labelEl.innerHTML = `<span class="state-inline-icon" aria-hidden="true">${iconSvg}</span><span class="state-inline-text">${raw}</span>`;
      }
    } else {
      labelEl.classList.remove("has-inline-icon");
      labelEl.style.removeProperty("--state-icon-color");
      labelEl.textContent = raw;
    }
  }

  function computeMoodSpec() {
    if (!notchExpanded && activeBrief === "avatar" && islandPulsePreviewText) {
      return {
        text: islandPulsePreviewText,
        iconSvg: islandPulsePreviewIconSvg || "",
        iconColor: islandPulsePreviewColor || "",
        particle: null,
      };
    }
    const fx = FX[current] || FX.idle;
    const isOffline = !core.connected && core.offline;
    if (isOffline) return { text: "Core desconectado", iconSvg: "", iconColor: "", particle: null };
    if (transientEventAction) return { text: "Activo", iconSvg: "", iconColor: "", particle: null };
    if (pet.sleeping || isAutoSleeping || current === "sleeping") {
      return {
        text: pet.skin === "hana" ? "AFK · Zzz" : "En reposo · Zzz",
        iconSvg: "",
        iconColor: "",
        particle: null,
      };
    }
    if (activeWindowsContextSpec && (current === "focus" || current === "gaming")) {
      if ((activeWindowsContext === "coding" && current === "focus") ||
          (activeWindowsContext === "gaming" && current === "gaming") ||
          (activeWindowsContext === "meeting" && current === "focus")) {
        return {
          text: activeWindowsContextSpec.label,
          iconSvg: activeWindowsContextSpec.svg || "",
          iconColor: activeWindowsContextSpec.color || "",
          particle: activeWindowsContextSpec.particle || null,
        };
      }
    }
    if (focusActive) {
      return {
        text: "Concentración",
        iconSvg: window.MEKA_ICONS?.UI_ICONS?.focus || "",
        iconColor: "#38bdf8",
        particle: "focus",
      };
    }
    return { text: fx.label, iconSvg: "", iconColor: "", particle: null };
  }

  function computeMoodLabel() {
    return computeMoodSpec().text;
  }

  let lastNeonStateKey = "";
  let stateNeonIgniteTimer = null;

  function updateStageBadges() {
    const sk = skin();
    const fx = FX[current] || FX.idle;
    if (els.stage) els.stage.dataset.state = current;

    const cleanName = getCleanAvatarName(sk);
    const displayName = transientEventAction
      ? `${cleanName} · ${transientEventAction}`
      : cleanName;

    if (els.skinNameLabel) {
      els.skinNameLabel.textContent = displayName;
      els.skinNameLabel.setAttribute("data-raw-text", displayName);
      els.skinNameLabel.classList.remove("is-marquee", "is-marquee-360");
    }
    if (els.bubbleSpeaker) els.bubbleSpeaker.textContent = cleanName;
    if (els.agentDockSpeaker) els.agentDockSpeaker.textContent = cleanName;
    const chatInputEl = els.chatInput || $("chatInput");
    if (chatInputEl) {
      chatInputEl.placeholder = `Habla con ${cleanName}…`;
      chatInputEl.setAttribute("aria-label", `Mensaje para ${cleanName}`);
    }
    (els.agentReplyDock || $("agentReplyDock"))?.setAttribute("aria-label", `Última respuesta de ${cleanName}`);
    (els.agentMessageStack || $("agentMessageStack"))?.setAttribute("aria-label", `Últimos mensajes de ${cleanName}`);

    const moodSpec = computeMoodSpec();
    const moodLabel = moodSpec.text;

    const sleepSwitch = els.sleepToggleBtn || $("sleepToggleBtn");
    if (sleepSwitch) {
      const sleepingNow = Boolean(pet.sleeping || isAutoSleeping);
      sleepSwitch.classList.toggle("is-active", sleepingNow);
      sleepSwitch.setAttribute("aria-checked", String(sleepingNow));
      sleepSwitch.setAttribute("title", `Poner o despertar a ${cleanName}`);
    }

    if (els.stateLabel) {
      setStateLabelContent(els.stateLabel, moodLabel, moodSpec.iconSvg, moodSpec.iconColor);
      const neonKey = `${current}:${moodSpec.iconColor || ""}`;
      if (lastNeonStateKey !== neonKey) {
        lastNeonStateKey = neonKey;
        clearTimeout(stateNeonIgniteTimer);
        els.stateLabel.classList.remove("is-neon-ignite");
        void els.stateLabel.offsetWidth;
        els.stateLabel.classList.add("is-neon-ignite");
        stateNeonIgniteTimer = setTimeout(() => {
          els.stateLabel?.classList.remove("is-neon-ignite");
        }, 480);
      }
    }
    if (els.hudMoodText) els.hudMoodText.textContent = moodLabel;
    if (els.hudMoodIcon) {
      const icons = window.MEKA_ICONS;
      const moodSvg = moodSpec.iconSvg || icons?.MOOD_ICONS?.[current] || icons?.UI_ICONS?.sparkleMini;
      if (moodSvg) els.hudMoodIcon.innerHTML = moodSvg;
    }
    if (els.hudSkinText) els.hudSkinText.textContent = cleanName;
    if (els.hudActionSleepLabel) els.hudActionSleepLabel.textContent = pet.sleeping ? "Despertar" : "Reposo";
    if (els.hudActionSleepIcon) {
      const sIcons = window.MEKA_ICONS?.SETTINGS_ICONS;
      const svgIcon = pet.sleeping ? sIcons?.themeLight : sIcons?.sleep;
      if (svgIcon) els.hudActionSleepIcon.innerHTML = svgIcon;
    }
    if (els.hudActionStyleLabel) els.hudActionStyleLabel.textContent = "Chibi HD";
    const moodBar = els.heroMoodBar || $("heroMoodBar");
    if (moodBar) {
      moodBar.querySelectorAll("button[data-mood]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.mood === current);
      });
    }
    syncIslandIllumination({ animate: activeBrief === "avatar" });
  }

  function triggerTransientAvatarReaction({ actionText, mood = "happy", durationMs = 4500 }) {
    clearTimeout(transientEventTimer);
    clearTimeout(transientTimer);
    transientTimer = null;
    transientEventAction = actionText;

    if (pet.sleeping) {
      isAutoSleeping = false;
      pet.sleeping = false;
    }

    const resolvedMood = normalizeEmotion(mood) || "happy";
    const targetMood = (skin().states && skin().states[resolvedMood]) ? resolvedMood : "happy";
    show(targetMood);
    updateStageBadges();
    resetInactivityTimer();

    transientEventTimer = setTimeout(() => {
      transientEventAction = null;
      if (!agentWorking && !pet.sleeping) {
        show("idle");
        setBase("idle");
      }
      updateStageBadges();
    }, durationMs);
  }

  function clearTempBodyMotion({ restore = true } = {}) {
    clearTimeout(tempBodyMotionTimer);
    tempBodyMotionTimer = null;
    activeTempBodyMotion = null;
    if (restore && els.body) {
      const fx = FX[current] || FX.idle;
      els.body.dataset.motion = fx.motion;
    }
  }

  function triggerTempBodyMotion(motion, ms = 1800) {
    if (!els.body || !motion) return;
    clearTimeout(tempBodyMotionTimer);
    activeTempBodyMotion = motion;
    els.body.dataset.motion = motion;
    tempBodyMotionTimer = setTimeout(() => {
      tempBodyMotionTimer = null;
      activeTempBodyMotion = null;
      if (els.body) {
        const fx = FX[current] || FX.idle;
        els.body.dataset.motion = fx.motion;
      }
    }, Math.max(300, Number(ms) || 1800));
  }

  function show(state) {
    current = state;
    clearIslandSubtlePulse({ sync: false });
    clearTempBodyMotion({ restore: false });
    if (state === "sleeping") {
      clearTimeout(transientEventTimer);
      transientEventTimer = null;
      transientEventAction = null;
    }
    const fx = FX[state] || FX.idle;
    els.body.dataset.motion = fx.motion;
    els.pet.classList.toggle("is-dim", Boolean(fx.dim));
    const miniEl = els.miniThumb || $("miniThumb");
    if (miniEl) {
      miniEl.dataset.miniState = state;
    }
    setSprite(spriteFor(state));
    const contextParticle =
      activeWindowsContextSpec &&
      ((activeWindowsContext === "coding" && state === "focus") ||
       (activeWindowsContext === "gaming" && state === "gaming") ||
       (activeWindowsContext === "meeting" && state === "focus"))
        ? activeWindowsContextSpec.particle
        : null;
    startParticles(contextParticle || fx.particle, fx.every);
    startMiniParticles(contextParticle || fx.miniParticle, fx.miniEvery);
    updateStageBadges();
  }

  function play(state, text, opts = {}) {
    const {
      particle,
      duration,
      confirmId,
      confirmPreview,
      confirmDanger,
      directToDock,
      dockTone,
      dockBadge,
      forceExpand,
      pulseState,
      pulseText,
      pulseIconSvg,
      dockBrandKey,
      dockBadgeSvg,
      dockBadgeColor,
      brandColor,
      brandColor2,
      skipPulse,
      suppressAutoExpand,
      keepCurrentBrief = false,
    } = opts || {};
    if (pet.sleeping && state !== "sleeping") wake({ quiet: true });
    clearTimeout(transientTimer);
    transientTimer = null;
    show(state);
    if (
      !notchExpanded &&
      activeBrief !== "avatar" &&
      !keepCurrentBrief &&
      userPinnedBrief !== "media" &&
      userPinnedBrief !== "notif"
    ) {
      clearTimeout(briefPreviewTimer);
      setActiveBrief("avatar", { syncView: false });
    }
    if (particle) startParticles(particle, (FX[state] || FX.idle).every || 900);
    const ms = duration ?? (FX[state] || FX.idle).duration;
    if (ms) {
      transientTimer = setTimeout(() => {
        transientTimer = null;
        show(base);
      }, ms);
    }
    if (text) {
      say(text, {
        duration: confirmId ? (duration ?? 120_000) : undefined,
        confirmId,
        confirmPreview,
        confirmDanger,
        directToDock,
        dockTone,
        dockBadge,
        dockBrandKey,
        dockBadgeSvg,
        dockBadgeColor,
        forceExpand,
        pulseState: pulseState || state,
        pulseText,
        pulseIconSvg,
        brandColor,
        brandColor2,
        skipPulse,
        suppressAutoExpand,
      });
    }
  }

  function setBase(state, { interrupt = false } = {}) {
    base = state;
    if (interrupt) {
      clearTimeout(transientTimer);
      transientTimer = null;
    }
    if (!transientTimer) show(state);
  }

  function setState(state) {
    play(validState(state) || "happy");
  }

  function sleep() {
    clearTimeout(localYawnTimer);
    localYawnTimer = null;
    isLocalYawning = false;
    isAutoSleeping = false;
    pet.sleeping = true;
    clearTimeout(transientTimer);
    transientTimer = null;
    setBase("sleeping");
    say(line("sleeping"), { suppressAutoExpand: true, pulseState: "sleeping", pulseText: "" });
    save();
  }

  function wake({ quiet = false } = {}) {
    clearTimeout(localYawnTimer);
    localYawnTimer = null;
    isLocalYawning = false;
    isAutoSleeping = false;
    pet.sleeping = false;
    setBase(agentWorking ? "working" : "idle");
    if (!quiet) say(line("wake"), { suppressAutoExpand: true, pulseState: "idle", pulseText: "" });
    save();
  }

  // ------------------------------------------------------------------ Living avatar: auto-sleep, interactividad y squash & stretch

  function scheduleInactivityTimer() {
    clearTimeout(inactivityTimer);
    inactivityTimer = setTimeout(() => {
      handleInactivityTimeout();
    }, INACTIVITY_DELAY_MS);
  }

  function enterAutoSleep() {
    clearTimeout(localYawnTimer);
    localYawnTimer = null;
    isLocalYawning = false;
    if (pet.sleeping) return;
    isAutoSleeping = true;
    pet.sleeping = true;
    clearTimeout(transientTimer);
    transientTimer = null;
    setBase("sleeping", { interrupt: true });
    show("sleeping");
    say(line("sleeping"), { suppressAutoExpand: true, pulseState: "sleeping", pulseText: "" });
    updateStageBadges();
    save();
  }

  function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    clearTimeout(localYawnTimer);
    localYawnTimer = null;

    // Any mouse/touch/key interaction wakes up to 'idle' and resets the timer
    if (isAutoSleeping || pet.sleeping) {
      isAutoSleeping = false;
      pet.sleeping = false;
      isLocalYawning = false;
      setBase(agentWorking ? "working" : "idle", { interrupt: true });
      show("idle");
      say(line("wake"), { suppressAutoExpand: true, pulseState: "idle", pulseText: "" });
      save();
    } else if (isLocalYawning || current === "yawn") {
      isLocalYawning = false;
      setBase(agentWorking ? "working" : "idle", { interrupt: true });
      show(base);
    }

    scheduleInactivityTimer();
  }

  function handleInactivityTimeout() {
    // Si hay telemetría nativa reciente de Windows, suspender fallback local para evitar falsos AFK
    if (pet.winEventsEnabled && lastNativeIdleAt > 0 && (Date.now() - lastNativeIdleAt) < NATIVE_IDLE_FRESH_MS) {
      scheduleInactivityTimer();
      return;
    }
    if (activeMedia && activeMedia.playing) {
      scheduleInactivityTimer();
      return;
    }
    if (agentWorking || pendingConfirmId) {
      scheduleInactivityTimer();
      return;
    }

    if (!pet.sleeping && !isLocalYawning) {
      isLocalYawning = true;
      clearTimeout(transientTimer);
      transientTimer = null;
      show("yawn");
      say(line("yawn"), { suppressAutoExpand: true, pulseState: "yawn", pulseText: "Bostezando…" });
      localYawnTimer = setTimeout(() => {
        localYawnTimer = null;
        isLocalYawning = false;
        if (pet.winEventsEnabled && lastNativeIdleAt > 0 && (Date.now() - lastNativeIdleAt) < NATIVE_IDLE_FRESH_MS) {
          show(base);
          scheduleInactivityTimer();
          return;
        }
        if ((activeMedia && activeMedia.playing) || agentWorking || pendingConfirmId) {
          show(base);
          scheduleInactivityTimer();
          return;
        }
        enterAutoSleep();
      }, YAWN_DURATION_MS);
    }
  }

  let lastUserActivityTime = 0;
  let ambientStandbyTimer = null;
  let ambientProactiveStep = 0;
  function registerUserActivity() {
    const now = performance.now();
    if (now - lastUserActivityTime < 150) return;
    lastUserActivityTime = now;
    resetInactivityTimer();
  }

  function setupLivingAvatarInteractions() {
    const activityEvents = ["pointerdown", "keydown", "wheel", "touchstart"];
    activityEvents.forEach((evt) => {
      window.addEventListener(evt, registerUserActivity, { passive: true, capture: true });
    });
    window.addEventListener("pointermove", (e) => {
      if (e.movementX !== 0 || e.movementY !== 0) {
        registerUserActivity();
      }
    }, { passive: true, capture: true });

    clearInterval(ambientStandbyTimer);
    ambientStandbyTimer = setInterval(() => {
      if (!hostVisible || (typeof document !== "undefined" && document.hidden)) return;
      if (notchExpanded && stageView !== "hero") return;
      const inputFocused =
        isAnyStageInputActive() ||
        document.activeElement === els.promptInput;
      if (
        pet.sleeping ||
        isAutoSleeping ||
        agentWorking ||
        pendingConfirmId ||
        transientTimer ||
        transientEventAction ||
        inputFocused ||
        (current !== "idle" && current !== "standby")
      ) {
        return;
      }

      ambientProactiveStep = (ambientProactiveStep + 1) % 8;
      if (ambientProactiveStep % 2 === 1) {
        show(current === "idle" ? "standby" : "idle");
      } else {
        const gestures = ["chill", "love", "curious", "shy"];
        const gesture = gestures[Math.floor(ambientProactiveStep / 2) % gestures.length];
        const gestureDuration = gesture === "love" || gesture === "chill" ? 4400 : 3800;
        play(gesture, null, { duration: gestureDuration, keepCurrentBrief: true });
        if (!notchExpanded && activeBrief === "avatar") {
          triggerIslandSubtlePulse(gesture);
        }
      }
    }, 18_000);

    resetInactivityTimer();
  }

  function triggerSquashAndStretch() {
    const target = els.pet || els.body;
    if (!target) return;
    try {
      target.animate([
        { transform: "scale(1, 1) translateY(0)" },
        { transform: "scale(1.24, 0.76) translateY(8px)" },
        { transform: "scale(0.82, 1.22) translateY(-12px)" },
        { transform: "scale(1.10, 0.92) translateY(3px)" },
        { transform: "scale(0.96, 1.04) translateY(-2px)" },
        { transform: "scale(1, 1) translateY(0)" }
      ], {
        duration: 750,
        easing: "cubic-bezier(0.28, 1.6, 0.45, 1)",
        fill: "none"
      });
    } catch (_) {}
  }

  // ------------------------------------------------------------------ partículas y bocadillo

  function spawnParticles(kind = "sparkle", count = 4) {
    if (!hostVisible || (typeof document !== "undefined" && document.hidden) || !els.particles || !kind) return;
    const total = Math.max(1, Math.min(12, Number(count) || 1));
    const zGlyphs = ["z", "z", "Z"];
    const pSpec = kind === "z" ? null : window.MEKA_ICONS?.resolveParticleSpec?.(kind);
    for (let i = 0; i < total; i++) {
      const el = document.createElement("span");
      const seq = particleSeq++;
      if (kind === "z") {
        el.className = "particle particle--z";
        el.textContent = zGlyphs[seq % zGlyphs.length];
        el.dataset.zTier = String((seq % 3) + 1);
      } else if (pSpec && pSpec.svg) {
        el.className = "particle particle--svg";
        el.style.setProperty("--p-color", pSpec.color || "#c084fc");
        el.innerHTML = pSpec.svg;
      } else {
        el.className = "particle";
        el.textContent = kind === "food" ? pick(skin().food) : kind;
      }
      el.style.insetInlineStart = kind === "z" ? `${48 + Math.random() * 24}%` : `${20 + Math.random() * 60}%`;
      const dx = kind === "z" ? Math.round(12 + Math.random() * 22) : Math.round((Math.random() - 0.5) * 56);
      el.style.setProperty("--dx", `${dx}px`);
      const ttlMs = kind === "z" ? 3400 : 1950;
      const cleanup = () => el.remove();
      el.addEventListener("animationend", cleanup, { once: true });
      setTimeout(cleanup, ttlMs);
      els.particles.append(el);
    }
  }

  function startParticles(kind, every = 450) {
    clearInterval(particleTimer);
    particleTimer = null;
    if (!hostVisible || (typeof document !== "undefined" && document.hidden) || !kind) return;
    spawnParticles(kind, 1);
    particleTimer = setInterval(() => {
      if (!hostVisible || (typeof document !== "undefined" && document.hidden)) return;
      if (!notchExpanded || stageView !== "hero") return;
      spawnParticles(kind, 1);
    }, every);
  }

  function spawnMiniParticles(kind, count = 1) {
    const container = els.miniParticles || $("miniParticles");
    if (!hostVisible || (typeof document !== "undefined" && document.hidden) || !container || !kind) return;
    const total = Math.max(1, Math.min(6, Number(count) || 1));
    const zGlyphs = ["z", "z", "Z"];
    const pSpec = kind === "z" ? null : window.MEKA_ICONS?.resolveParticleSpec?.(kind);

    for (let i = 0; i < total; i++) {
      while (container.childElementCount >= 8) {
        container.firstElementChild?.remove();
      }
      const el = document.createElement("span");
      const idx = miniParticleSeq++;
      if (kind === "z") {
        el.className = "mini-particle mini-particle--z";
        el.textContent = zGlyphs[idx % zGlyphs.length];
        el.dataset.zTier = String((idx % 3) + 1);
      } else if (pSpec && pSpec.svg) {
        el.className = "mini-particle mini-particle--fx mini-particle--svg";
        el.style.setProperty("--p-color", pSpec.color || "#c084fc");
        el.innerHTML = pSpec.svg;
      } else {
        el.className = "mini-particle mini-particle--fx";
        el.textContent = kind === "food" ? pick(skin().food) : kind;
      }
      const offsetX = Math.round(Math.random() * 14);
      const driftX = kind === "z"
        ? 8 + Math.round(Math.random() * 10)
        : -3 + Math.round(Math.random() * 13);
      el.style.setProperty("--mini-x", `${50 + offsetX}%`);
      el.style.setProperty("--mini-dx", `${driftX}px`);
      el.style.setProperty("--dx", `${driftX}px`);
      el.style.animationDelay = `${i * (kind === "z" ? 160 : 110)}ms`;
      const ttlMs = kind === "z" ? 3300 + i * 160 : 1950 + i * 110;
      const cleanup = () => el.remove();
      el.addEventListener("animationend", cleanup, { once: true });
      setTimeout(cleanup, ttlMs);
      container.append(el);
    }
  }

  function startMiniParticles(kind, every = 1100) {
    clearInterval(miniParticleTimer);
    miniParticleTimer = null;
    if (!hostVisible || (typeof document !== "undefined" && document.hidden) || !kind) {
      return;
    }
    spawnMiniParticles(kind, 1);
    miniParticleTimer = setInterval(() => {
      if (!hostVisible || (typeof document !== "undefined" && document.hidden)) return;
      if (activeBrief !== "avatar") return;
      spawnMiniParticles(kind, 1);
    }, every || 1100);
  }

  function syncNotifBrandColorOnStage() {
    if (!els.stage) return;
    if (notificationInbox.length > 0) {
      const topSpec = getNotificationBrandSpec(
        notificationInbox[0].app,
        notificationInbox[0].title,
        notificationInbox[0].body,
        notificationInbox[0].aumid
      );
      els.stage.style.setProperty("--notif-brand-color", topSpec.color);
    } else {
      els.stage.style.removeProperty("--notif-brand-color");
    }
  }

  function clearIslandSubtlePulse({ sync = true } = {}) {
    clearTimeout(islandPulseTimer);
    islandPulseTimer = null;
    islandPulsePreviewText = null;
    islandPulsePreviewIconSvg = "";
    islandPulsePreviewColor = "";
    if (els.stage) {
      els.stage.classList.remove("is-island-pulsing");
      delete els.stage.dataset.islandPulse;
      syncNotifBrandColorOnStage();
    }
    if (sync) {
      syncIslandIllumination({ animate: false });
    }
  }

  function clearIslandMediaGlow() {
    clearTimeout(mediaGlowTimer);
    mediaGlowTimer = null;
    if (els.stage) {
      els.stage.classList.remove("is-media-glow");
      if (els.stage.dataset.islandPulse === "media") {
        delete els.stage.dataset.islandPulse;
      }
    }
  }

  function triggerIslandMediaGlow(previewText = "") {
    if (!els.stage) return;
    clearTimeout(mediaGlowTimer);
    if (!notchExpanded) {
      els.stage.classList.remove("is-media-glow");
      void els.stage.offsetWidth;
      els.stage.classList.add("is-media-glow");
      els.stage.dataset.islandPulse = "media";
    }
    if (previewText && activeBrief === "media" && els.briefMediaTitle) {
      checkAndApplyMarquee(els.briefMediaTitle, { marquee360: true, text: previewText });
    }
    mediaGlowTimer = setTimeout(() => {
      mediaGlowTimer = null;
      if (els.stage) {
        els.stage.classList.remove("is-media-glow");
        if (els.stage.dataset.islandPulse === "media") {
          delete els.stage.dataset.islandPulse;
        }
      }
    }, 3600);
  }

  function triggerIslandSubtlePulse(state = current, previewText = "", { pulseKey = null, brandColor = null, brandColor2 = null, iconSvg = "", particleKind = null } = {}) {
    if (notchExpanded || !els.stage) return;
    clearTimeout(islandPulseTimer);
    const resolvedState = validState(state) || current || "idle";
    const pulseDataset = pulseKey || resolvedState;
    const fx = FX[resolvedState] || FX.idle;

    els.stage.classList.remove("is-island-pulsing");
    void els.stage.offsetWidth;
    if (brandColor) {
      els.stage.style.setProperty("--notif-brand-color", brandColor);
      if (pulseKey !== "notif") {
        els.stage.style.setProperty("--island-illum-1", brandColor);
        els.stage.style.setProperty("--island-illum-2", brandColor2 || brandColor);
      }
    } else {
      syncNotifBrandColorOnStage();
    }
    els.stage.dataset.islandPulse = pulseDataset;
    els.stage.classList.add("is-island-pulsing");

    const miniKind =
      particleKind ||
      fx.miniParticle ||
      (fx.particle && fx.particle !== "food" ? fx.particle : (previewText ? "sparkle" : null));
    if (miniKind) {
      spawnMiniParticles(miniKind, resolvedState === "love" || resolvedState === "celebrate" ? 3 : 2);
    }

    const cleanPreview = String(previewText || "").replace(/\s+/g, " ").trim();
    if (cleanPreview && activeBrief === "avatar" && els.stateLabel) {
      const clipped = cleanPreview.length > 48 ? `${cleanPreview.slice(0, 47)}…` : cleanPreview;
      islandPulsePreviewText = clipped;
      islandPulsePreviewIconSvg = iconSvg || "";
      islandPulsePreviewColor = brandColor || "";
      setStateLabelContent(els.stateLabel, clipped, islandPulsePreviewIconSvg, islandPulsePreviewColor);
      if (!islandPulsePreviewIconSvg) {
        requestAnimationFrame(() => {
          if (els.stateLabel && !notchExpanded && islandPulsePreviewText === clipped && !els.stateLabel.classList.contains("has-inline-icon")) {
            checkAndApplyMarquee(els.stateLabel, { text: clipped });
          }
        });
      }
    } else {
      islandPulsePreviewText = null;
      islandPulsePreviewIconSvg = "";
      islandPulsePreviewColor = "";
    }

    islandPulseTimer = setTimeout(() => {
      islandPulseTimer = null;
      islandPulsePreviewText = null;
      islandPulsePreviewIconSvg = "";
      islandPulsePreviewColor = "";
      if (els.stage) {
        els.stage.classList.remove("is-island-pulsing");
        if (!(els.stage.classList.contains("is-media-glow") && els.stage.dataset.islandPulse === "media")) {
          delete els.stage.dataset.islandPulse;
        }
        syncNotifBrandColorOnStage();
      }
      updateStageBadges();
      syncIslandIllumination({ animate: false });
    }, 2600);
  }

  let pendingBubbleDock = null;
  let bubbleDockAnimTimer = null;
  let dockAnimResetTimer = null;

  function findAncestor(target, predicate) {
    let node = target;
    while (node) {
      if (predicate(node)) return node;
      node = node.parentElement || node.parentNode || null;
    }
    return null;
  }

  function isInteractiveStackChild(target) {
    if (!target) return false;
    if (typeof target.closest === "function") {
      try {
        return Boolean(target.closest("button, input, textarea, a, select"));
      } catch (_) {}
    }
    return Boolean(
      findAncestor(target, (node) => {
        const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : "";
        return tag === "BUTTON" || tag === "INPUT" || tag === "TEXTAREA" || tag === "A" || tag === "SELECT";
      })
    );
  }

  function findStackAttrTarget(target, attrName) {
    if (!target) return null;
    if (typeof target.closest === "function") {
      try {
        return target.closest(`[${attrName}]`);
      } catch (_) {}
    }
    return findAncestor(
      target,
      (node) => typeof node.getAttribute === "function" && node.getAttribute(attrName) != null
    );
  }

  function findStackFrontCard(container) {
    if (!container) return null;
    if (typeof container.querySelector === "function") {
      try {
        const found = container.querySelector('[data-stack-pos="0"]');
        if (found) return found;
      } catch (_) {}
    }
    for (const child of Array.from(container.children || [])) {
      const pos = child?.getAttribute?.("data-stack-pos") ?? child?.dataset?.stackPos;
      if (pos === "0") return child;
    }
    return null;
  }

  function dataAttrToDatasetKey(attr) {
    return attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
  }

  function getAttrOrDataset(el, attr) {
    if (!el) return null;
    const raw = typeof el.getAttribute === "function" ? el.getAttribute(attr) : null;
    if (raw != null) return raw;
    if (attr.startsWith("data-") && el.dataset) {
      const key = dataAttrToDatasetKey(attr);
      if (el.dataset[key] != null) return String(el.dataset[key]);
    }
    return null;
  }

  function setAttrIfChanged(el, attr, value) {
    if (!el) return;
    const isData = attr.startsWith("data-");
    const dsKey = isData ? dataAttrToDatasetKey(attr) : null;
    if (value == null) {
      const has = typeof el.hasAttribute === "function"
        ? el.hasAttribute(attr)
        : (el.getAttribute?.(attr) != null);
      if (has) el.removeAttribute?.(attr);
      if (dsKey && el.dataset && dsKey in el.dataset) {
        delete el.dataset[dsKey];
      }
      return;
    }
    const str = String(value);
    if (el.getAttribute?.(attr) !== str) {
      el.setAttribute?.(attr, str);
    }
    if (dsKey && el.dataset && el.dataset[dsKey] !== str) {
      el.dataset[dsKey] = str;
    }
  }

  function setTextIfChanged(el, text) {
    if (!el) return;
    const str = String(text ?? "");
    if (el.textContent !== str) {
      el.textContent = str;
    }
  }

  function removeChildNode(container, child) {
    if (!child) return;
    if (typeof child.remove === "function") {
      child.remove();
    } else if (container && typeof container.removeChild === "function") {
      container.removeChild(child);
    }
  }

  function clearStackCardGlide(card) {
    if (!card) return;
    const prevTimer = stackGlideTimers.get(card);
    if (prevTimer) {
      clearTimeout(prevTimer);
      stackGlideTimers.delete(card);
    }
    card.classList?.remove("is-glide-out-up", "is-glide-in-front");
  }

  function triggerStackCardGlide(card, glideClass, durationMs = STACK_GLIDE_MS) {
    if (!card || !glideClass || !card.classList) return;
    const hadGlide = card.classList.contains("is-glide-out-up") || card.classList.contains("is-glide-in-front");
    clearStackCardGlide(card);
    if (hadGlide) void card.offsetWidth;
    card.classList.add(glideClass);
    const timer = setTimeout(() => {
      stackGlideTimers.delete(card);
      card.classList?.remove(glideClass);
    }, durationMs);
    stackGlideTimers.set(card, timer);
  }

  function clearStackContainer(container) {
    if (!container) return;
    for (const child of Array.from(container.children || [])) {
      clearStackCardGlide(child);
    }
    if (typeof container.replaceChildren === "function") {
      container.replaceChildren();
    } else {
      for (const child of Array.from(container.children || [])) {
        removeChildNode(container, child);
      }
    }
    setAttrIfChanged(container, "data-stack-count", null);
    container.style?.removeProperty?.("--stack-card-h");
  }

  function reconcileStackOrder(container, orderedNodes, preserveNodesSet = null) {
    if (!container) return;
    const desiredSet = new Set(orderedNodes);
    for (const existing of Array.from(container.children || [])) {
      if (!desiredSet.has(existing) && !preserveNodesSet?.has(existing)) {
        clearStackCardGlide(existing);
        removeChildNode(container, existing);
      }
    }
    const currentVisible = () =>
      Array.from(container.children || []).filter((ch) => !preserveNodesSet?.has(ch));

    for (let i = 0; i < orderedNodes.length; i += 1) {
      const target = orderedNodes[i];
      const currentAtSlot = currentVisible()[i] || null;
      if (currentAtSlot === target) continue;
      if (typeof container.insertBefore === "function") {
        container.insertBefore(target, currentAtSlot);
      } else if (typeof container.appendChild === "function") {
        container.appendChild(target);
      }
    }
  }

  function applyStackPositionAndGlide(card, pos, idx, len, isStacked, dir) {
    if (!card) return;
    if (!isStacked) {
      clearStackCardGlide(card);
      setAttrIfChanged(card, "data-stack-pos", null);
      setAttrIfChanged(card, "data-stack-index", null);
      setAttrIfChanged(card, "aria-hidden", null);
      return;
    }

    const prevPosRaw = getAttrOrDataset(card, "data-stack-pos");
    const prevPos = prevPosRaw != null && prevPosRaw !== "" ? Number(prevPosRaw) : null;

    setAttrIfChanged(card, "data-stack-pos", String(pos));
    setAttrIfChanged(card, "data-stack-index", String(idx));
    setAttrIfChanged(card, "aria-hidden", pos === 0 ? "false" : "true");

    if (len > 1 && prevPos !== null && Number.isFinite(prevPos) && prevPos !== pos) {
      if (dir === "next" && prevPos === 0 && pos === len - 1) {
        triggerStackCardGlide(card, "is-glide-out-up", STACK_GLIDE_MS);
      } else if (dir === "prev" && prevPos === len - 1 && pos === 0) {
        triggerStackCardGlide(card, "is-glide-in-front", STACK_GLIDE_MS);
      } else {
        clearStackCardGlide(card);
      }
    }
  }

  const stackCardMinHeights = new WeakMap();
  const observedStackContainers = new WeakSet();
  const observedStackFrontCards = new WeakMap();
  const stackCardToContainer = new WeakMap();
  let stackResizeObserver = null;

  function ensureStackResizeObserver() {
    if (stackResizeObserver || typeof ResizeObserver !== "function") return stackResizeObserver;
    stackResizeObserver = new ResizeObserver((entries) => {
      if (!notchExpanded) return;
      const seen = new Set();
      for (const entry of entries || []) {
        const target = entry?.target;
        if (!target) continue;
        const container = stackCardToContainer.get(target) || target;
        if (!container || seen.has(container)) continue;
        seen.add(container);
        const minH = stackCardMinHeights.get(container) || 56;
        applyStackContainerHeight(container, minH);
      }
    });
    return stackResizeObserver;
  }

  function observeStackGeometry(container, frontCard, minH) {
    if (!container) return;
    stackCardMinHeights.set(container, minH);
    const ro = ensureStackResizeObserver();
    if (!ro) return;
    if (!observedStackContainers.has(container)) {
      observedStackContainers.add(container);
      try { ro.observe(container); } catch (_) {}
    }
    const prevFront = observedStackFrontCards.get(container) || null;
    if (prevFront && prevFront !== frontCard) {
      try { ro.unobserve?.(prevFront); } catch (_) {}
      stackCardToContainer.delete(prevFront);
      observedStackFrontCards.delete(container);
    }
    if (frontCard && prevFront !== frontCard) {
      stackCardToContainer.set(frontCard, container);
      observedStackFrontCards.set(container, frontCard);
      try { ro.observe(frontCard); } catch (_) {}
    }
  }

  function measureFrontStackCardHeight(frontCard, minH) {
    if (!frontCard) return minH;
    const oh = Number(frontCard.offsetHeight) || 0;
    const measured = oh > 0 ? oh : (Number(frontCard.scrollHeight) || 0);
    return Math.ceil(Math.min(220, Math.max(minH, measured)));
  }

  function applyStackContainerHeight(container, minHeightPx = 56) {
    if (!container) return 0;
    const minH = Number.isFinite(Number(minHeightPx)) && Number(minHeightPx) > 0 ? Number(minHeightPx) : 56;
    const frontCard = findStackFrontCard(container);
    observeStackGeometry(container, frontCard, minH);
    if (!frontCard) {
      container.style?.removeProperty?.("--stack-card-h");
      requestExpandedHeightUpdate();
      return 0;
    }
    const h = measureFrontStackCardHeight(frontCard, minH);
    const val = `${h}px`;
    if (container.style?.getPropertyValue?.("--stack-card-h") !== val) {
      container.style?.setProperty?.("--stack-card-h", val);
    }
    requestExpandedHeightUpdate();
    return h;
  }

  function syncStackContainerHeight(container, minHeightPx = 56) {
    const h = applyStackContainerHeight(container, minHeightPx);
    if (container && notchExpanded && typeof requestAnimationFrame === "function") {
      const prevId = stackPostLayoutRafs.get(container);
      if (prevId != null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(prevId);
      }
      const rafId = requestAnimationFrame(() => {
        stackPostLayoutRafs.delete(container);
        if (notchExpanded) {
          applyStackContainerHeight(container, minHeightPx);
        }
      });
      stackPostLayoutRafs.set(container, rafId);
    }
    return h;
  }

  function syncVisibleStacks() {
    if (stageView === "hero" && hannaMessageHistory.length > 0) {
      syncStackContainerHeight(els.agentMessageStack || $("agentMessageStack"), 56);
    }
    if (stageView === "notifs") {
      const listEl = els.stageNotifList || $("stageNotifList");
      if (listEl?.classList?.contains?.("is-stacked")) {
        syncStackContainerHeight(listEl, 64);
      }
    }
  }

  function bindStackedDeckNavigation(el, { getCount, getIndex, setIndex } = {}) {
    if (!el || typeof getCount !== "function" || typeof getIndex !== "function" || typeof setIndex !== "function") {
      return;
    }
    if (boundStackDecks.has(el)) return;
    boundStackDecks.add(el);

    let wheelAccum = 0;
    let lastWheelEventAt = 0;
    let lastWheelTriggerAt = 0;
    el.addEventListener("wheel", (event) => {
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) {
        wheelAccum = 0;
        return;
      }

      const rawDy = Number(event.deltaY) || 0;
      const rawDx = Number(event.deltaX) || 0;
      if (rawDy === 0 && rawDx !== 0) return;

      const scale = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? 400 : 1);
      const dy = rawDy * scale;
      if (dy === 0) return;

      // Dejar que el scroll interno nativo (sin barra visible) funcione antes de voltear la tarjeta
      const scrollTarget = event.target?.closest?.(".notif-item__body, .brief-stack__card-text");
      if (scrollTarget) {
        const sh = Number(scrollTarget.scrollHeight) || 0;
        const ch = Number(scrollTarget.clientHeight) || 0;
        if (sh > ch + 1) {
          const st = Number(scrollTarget.scrollTop) || 0;
          const canScrollDown = dy > 0 && st + ch < sh - 1;
          const canScrollUp = dy < 0 && st > 1;
          if (canScrollDown || canScrollUp) {
            wheelAccum = 0;
            if (typeof event.stopPropagation === "function") event.stopPropagation();
            return;
          }
        }
      }

      if (typeof event.preventDefault === "function") event.preventDefault();
      if (typeof event.stopPropagation === "function") event.stopPropagation();

      const now = Date.now();
      if (now - lastWheelTriggerAt < STACK_WHEEL_COOLDOWN_MS) {
        wheelAccum = 0;
        return;
      }

      if (now - lastWheelEventAt > 260 || (wheelAccum !== 0 && Math.sign(dy) !== Math.sign(wheelAccum))) {
        wheelAccum = 0;
      }
      lastWheelEventAt = now;
      wheelAccum += dy;

      if (Math.abs(wheelAccum) < STACK_WHEEL_THRESHOLD) {
        return;
      }

      const dir = wheelAccum > 0 ? "next" : "prev";
      wheelAccum = 0;
      lastWheelTriggerAt = now;

      const idx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      if (dir === "next") {
        setIndex((idx + 1) % len, "next");
      } else {
        setIndex((idx - 1 + len) % len, "prev");
      }
    }, { passive: false });

    let dragStart = null;
    el.addEventListener("pointerdown", (event) => {
      if (event.button != null && event.button !== 0) return;
      if (isInteractiveStackChild(event.target)) return;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      dragStart = { x: Number(event.clientX) || 0, y: Number(event.clientY) || 0 };
    });

    el.addEventListener("pointerup", (event) => {
      if (!dragStart) return;
      const start = dragStart;
      dragStart = null;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      const dx = (Number(event.clientX) || 0) - start.x;
      const dy = (Number(event.clientY) || 0) - start.y;
      if (Math.abs(dy) < 24 || Math.abs(dy) < Math.abs(dx)) return;
      const idx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      if (dy < 0) {
        setIndex((idx + 1) % len, "next");
      } else {
        setIndex((idx - 1 + len) % len, "prev");
      }
    });

    el.addEventListener("pointercancel", () => {
      dragStart = null;
    });

    el.addEventListener("keydown", (event) => {
      if (isInputLikeElement(event.target)) return;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      const idx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      if (event.key === "ArrowDown") {
        event.preventDefault?.();
        event.stopPropagation?.();
        setIndex((idx + 1) % len, "next");
      } else if (event.key === "ArrowUp") {
        event.preventDefault?.();
        event.stopPropagation?.();
        setIndex((idx - 1 + len) % len, "prev");
      }
    });

    el.addEventListener("click", (event) => {
      if (isInteractiveStackChild(event.target)) return;
      const len = Number(getCount());
      if (!Number.isFinite(len) || len <= 1) return;
      const card = findStackAttrTarget(event.target, "data-stack-pos");
      if (!card) return;
      const pos = Number(card.getAttribute("data-stack-pos"));
      if (!Number.isFinite(pos) || pos === 0) return;
      event.stopPropagation?.();
      const idxAttr = card.getAttribute("data-stack-index");
      const currentIdx = Math.max(0, Math.min(len - 1, Number(getIndex()) || 0));
      const targetIdx = idxAttr != null ? Number(idxAttr) : (currentIdx + pos) % len;
      if (Number.isFinite(targetIdx) && targetIdx !== currentIdx) {
        setIndex(((targetIdx % len) + len) % len, "next");
      }
    });
  }

  function cleanDockBadgeLabel(raw, fallbackName) {
    const cleaned = String(raw || fallbackName || "")
      .replace(/^(?:✨|🎶|🔊|🔇|💡|⚠️|🔔|💬|🔒|⏰|💸|✅|✕|🔋|🪫)\s*/u, "")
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
    let dismissBtn;
    let textEl;

    const idStr = String(item.id);
    const toneStr = item.tone || "idle";
    const speakerStr = item.speaker || getCleanAvatarName(skin());
    const badgeStr = cleanDockBadgeLabel(item.badge, speakerStr);
    const timeStr = item.time || "";
    const textStr = item.text || "";
    const showCounter = len > 1 && pos === 0;
    const counterStr = showCounter ? `${idx + 1}/${len}` : "";
    const badgeVisual = resolveDockBadgeVisual(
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
      if (badgeSvg) badgeIconEl.innerHTML = badgeSvg;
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

      dismissBtn = document.createElement("button");
      dismissBtn.type = "button";
      dismissBtn.className = "stack-card__dismiss-btn";
      setAttrIfChanged(dismissBtn, "data-action", "dismiss-hanna");
      setAttrIfChanged(dismissBtn, "data-msg-id", idStr);
      dismissBtn.title = "Eliminar";
      dismissBtn.setAttribute("aria-label", "Eliminar");
      const closeSvg = window.MEKA_ICONS?.UI_ICONS?.close;
      if (closeSvg) {
        dismissBtn.innerHTML = closeSvg;
      } else {
        dismissBtn.textContent = "✕";
      }
      dismissBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        ev?.preventDefault?.();
        const targetId = getAttrOrDataset(dismissBtn, "data-msg-id");
        dismissHannaMessage(targetId);
      });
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
      dismissBtn = metaEl?.querySelector?.(".stack-card__dismiss-btn") || null;
      textEl = card.querySelector?.(".brief-stack__card-text") || card.children?.[1];

      if (badgeIconEl && badgeSvg && badgeIconEl.innerHTML !== badgeSvg) {
        badgeIconEl.innerHTML = badgeSvg;
      }
      if (badgeIconEl) {
        if (badgeVisual.color) {
          badgeIconEl.style.setProperty("--badge-icon-color", badgeVisual.color);
        } else {
          badgeIconEl.style.removeProperty("--badge-icon-color");
        }
      }
      if (badgeTextEl) {
        setTextIfChanged(badgeTextEl, badgeStr);
      } else if (badgeEl) {
        setTextIfChanged(badgeEl, badgeStr);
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
            setTextIfChanged(counterEl, counterStr);
          }
        } else if (counterEl) {
          removeChildNode(metaEl, counterEl);
        }

        if (timeEl) {
          setTextIfChanged(timeEl, timeStr);
          timeEl.hidden = !timeStr;
        }
        if (dismissBtn) {
          setAttrIfChanged(dismissBtn, "data-msg-id", idStr);
        }
      }
      if (textEl) setTextIfChanged(textEl, textStr);
    }

    setAttrIfChanged(card, "data-msg-id", idStr);
    setAttrIfChanged(card, "data-tone", toneStr);
    applyStackPositionAndGlide(card, pos, idx, len, true, dir);
    return card;
  }

  function reconcileHannaStackContainer(container, items, activeIdx, { dir = null, minHeightPx = 56 } = {}) {
    if (!container) return;
    const len = items.length;
    const existingMap = new Map();
    for (const child of Array.from(container.children || [])) {
      const msgId = getAttrOrDataset(child, "data-msg-id");
      if (msgId != null && msgId !== "") {
        existingMap.set(msgId, child);
      }
    }

    const orderedNodes = items.map((item, idx) => {
      const pos = (idx - activeIdx + len) % len;
      const existing = existingMap.get(String(item.id)) || null;
      return createOrUpdateHannaCard(existing, item, pos, idx, len, dir);
    });

    reconcileStackOrder(container, orderedNodes);
    setAttrIfChanged(container, "data-stack-count", String(len));
    syncStackContainerHeight(container, minHeightPx);
  }

  function renderHannaMessageStacks({ dir = null } = {}) {
    const dock = els.agentReplyDock || $("agentReplyDock");
    const dockText = els.agentDockText || $("agentDockText");
    const dockSpeaker = els.agentDockSpeaker || $("agentDockSpeaker");
    const dockBadge = els.agentDockBadge || $("agentDockBadge");
    const dockMeta = els.agentDockMeta || $("agentDockMeta");
    const agentStack = els.agentMessageStack || $("agentMessageStack");
    const agentCounter = els.agentStackCounter || $("agentStackCounter");

    const len = hannaMessageHistory.length;
    if (len === 0) {
      hannaActiveIndex = 0;
      dock?.classList.remove("has-stack");
      if (agentCounter) {
        setTextIfChanged(agentCounter, "1/1");
        agentCounter.hidden = true;
      }
      clearStackContainer(agentStack);
      requestExpandedHeightUpdate();
      return;
    }

    hannaActiveIndex = pendingConfirmId
      ? 0
      : Math.max(0, Math.min(hannaActiveIndex, len - 1));

    const activeMsg = hannaMessageHistory[hannaActiveIndex];
    if (dock) {
      dock.classList.add("has-stack");
      setAttrIfChanged(dock, "data-tone", activeMsg.tone || "idle");
    }
    if (dockText) setTextIfChanged(dockText, activeMsg.text);
    if (dockSpeaker && activeMsg.speaker) setTextIfChanged(dockSpeaker, activeMsg.speaker);
    if (dockBadge && activeMsg.badge) setTextIfChanged(dockBadge, cleanDockBadgeLabel(activeMsg.badge, activeMsg.speaker));
    if (dockMeta && activeMsg.time) setTextIfChanged(dockMeta, activeMsg.time);

    const counterLabel = `${hannaActiveIndex + 1}/${len}`;
    if (agentCounter) {
      setTextIfChanged(agentCounter, counterLabel);
      agentCounter.hidden = len <= 1;
    }

    reconcileHannaStackContainer(agentStack, hannaMessageHistory, hannaActiveIndex, { dir, minHeightPx: 56 });
    if (!agentStack) {
      requestExpandedHeightUpdate();
    }
  }

  function setHannaMessageIndex(nextIdx, dir = null) {
    const len = hannaMessageHistory.length;
    if (len === 0) {
      hannaActiveIndex = 0;
      return 0;
    }
    if (pendingConfirmId) {
      hannaActiveIndex = 0;
      renderHannaMessageStacks();
      return 0;
    }
    const prev = hannaActiveIndex;
    const numeric = Number(nextIdx);
    const target = Number.isFinite(numeric) ? ((Math.trunc(numeric) % len) + len) % len : 0;
    hannaActiveIndex = target;
    const resolvedDir = dir || (target !== prev ? (target > prev ? "next" : "prev") : null);
    renderHannaMessageStacks({ dir: resolvedDir });
    return hannaActiveIndex;
  }

  function dismissHannaMessage(msgId) {
    if (msgId == null || msgId === "") return false;
    const idStr = String(msgId);
    const idx = hannaMessageHistory.findIndex((m) => String(m?.id) === idStr);
    if (idx === -1) return false;
    hannaMessageHistory.splice(idx, 1);
    if (hannaMessageHistory.length === 0) {
      hannaActiveIndex = 0;
      hasDockMessage = false;
      if (els.agentDockText) els.agentDockText.textContent = "";
      if (els.agentDockMeta) els.agentDockMeta.textContent = "";
    } else if (idx < hannaActiveIndex) {
      hannaActiveIndex = Math.max(0, hannaActiveIndex - 1);
    } else if (hannaActiveIndex >= hannaMessageHistory.length) {
      hannaActiveIndex = hannaMessageHistory.length - 1;
    }
    renderHannaMessageStacks();
    return true;
  }

  function updateAgentDock(
    text,
    { tone = "reply", badge = null, brandKey = "", badgeSvg = "", badgeColor = "", animate = "update", speakLabel = null } = {}
  ) {
    const dock = els.agentReplyDock || $("agentReplyDock");
    const dockText = els.agentDockText || $("agentDockText");
    if (!dock && !dockText) return;
    const cleanText = String(text ?? "").trim();
    if (!cleanText) return;

    dockUpdateSeq += 1;
    hasDockMessage = true;
    const sk = skin();
    const speakerName = speakLabel || getCleanAvatarName(sk);
    const resolvedBadge = cleanDockBadgeLabel(badge, speakerName);
    const timeText = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    const latest = hannaMessageHistory[0];
    const isDuplicateConsecutive = Boolean(
      latest && latest.text === cleanText && latest.tone === tone
    );
    if (!isDuplicateConsecutive) {
      hannaMessageHistory.unshift({
        id: ++hannaMessageSeq,
        speaker: speakerName,
        badge: resolvedBadge,
        brandKey: brandKey || "",
        badgeSvg: badgeSvg || "",
        badgeColor: badgeColor || "",
        text: cleanText,
        tone,
        time: timeText,
      });
      if (hannaMessageHistory.length > HANNA_HISTORY_LIMIT) {
        hannaMessageHistory.length = HANNA_HISTORY_LIMIT;
      }
    } else {
      latest.speaker = speakerName;
      latest.badge = resolvedBadge;
      latest.brandKey = brandKey || latest.brandKey || "";
      latest.badgeSvg = badgeSvg || latest.badgeSvg || "";
      latest.badgeColor = badgeColor || latest.badgeColor || "";
      latest.time = timeText;
    }
    hannaActiveIndex = 0;

    if (els.agentDockSpeaker) els.agentDockSpeaker.textContent = speakerName;
    if (els.agentDockBadge) els.agentDockBadge.textContent = resolvedBadge;
    if (els.agentDockMeta) els.agentDockMeta.textContent = timeText;
    if (dock) {
      dock.dataset.tone = tone;
      dock.classList.toggle("has-stack", hannaMessageHistory.length > 0);
    }
    if (dockText) dockText.textContent = cleanText;
    if (els.agentDockBody) {
      els.agentDockBody.scrollTop = 0;
    }

    renderHannaMessageStacks();

    if (dock && animate !== "none") {
      clearTimeout(dockAnimResetTimer);
      dock.classList.remove("is-catching", "is-updating");
      void dock.offsetWidth;
      const cls = animate === "catch" ? "is-catching" : "is-updating";
      dock.classList.add(cls);
      dockAnimResetTimer = setTimeout(() => {
        (els.agentReplyDock || $("agentReplyDock"))?.classList.remove("is-catching", "is-updating");
      }, 420);
    }
  }

  function ensureBubbleAlwaysHidden() {
    if (els.bubble) {
      els.bubble.classList.remove("is-docking");
      if (!els.bubble.hidden) {
        hideElement(els.bubble);
      }
      els.bubble.hidden = true;
    }
  }

  function setConfirmDetailsUI(previewRaw, isDanger) {
    const previewEl = els.confirmPreview || $("confirmPreview");
    const dangerBadgeEl = els.confirmDangerBadge || $("confirmDangerBadge");
    const previewText = String(previewRaw || "").trim().slice(0, 300);
    if (previewEl) {
      previewEl.textContent = previewText;
      previewEl.hidden = !previewText;
    }
    if (dangerBadgeEl) {
      dangerBadgeEl.hidden = !isDanger;
    }
    if (els.agentReplyDock) {
      if (isDanger) {
        els.agentReplyDock.dataset.danger = "true";
      } else {
        delete els.agentReplyDock.dataset.danger;
      }
    }
  }

  async function flushBubbleToDock() {
    const queued = pendingBubbleDock;
    pendingBubbleDock = null;
    clearTimeout(bubbleDockAnimTimer);
    if (els.bubble) {
      els.bubble.classList.remove("is-docking");
      if (!els.bubble.hidden) {
        await hideElement(els.bubble);
      }
      els.bubble.hidden = true;
    }
    if (!pendingConfirmId) {
      if (els.confirmBar) els.confirmBar.hidden = true;
      if (els.bubbleTag) els.bubbleTag.hidden = true;
      if (els.agentReplyDock) delete els.agentReplyDock.dataset.confirmPending;
    }
    if (queued?.text) {
      updateAgentDock(queued.text, {
        tone: queued.tone || "idle",
        badge: queued.badge || `✨ ${getCleanAvatarName(skin())}`,
        animate: "catch",
      });
    }
    requestExpandedHeightUpdate();
  }

  function flushPendingDockQueue() {
    if (!pendingDockQueue.length) return false;
    const next = pendingDockQueue[pendingDockQueue.length - 1];
    pendingDockQueue = [];
    if (!next?.text) return false;
    updateAgentDock(next.text, {
      tone: next.tone || "idle",
      badge: next.badge || `✨ ${getCleanAvatarName(skin())}`,
      animate: "update",
    });
    requestExpandedHeightUpdate();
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
    const avatarName = getCleanAvatarName(skin());
    const dockTone =
      opts.dockTone || (confirmId ? "reminder" : (opts.directToDock || opts.fromChat ? "reply" : "idle"));
    const dockBadge =
      opts.dockBadge || (confirmId ? "🔐 Autorización" : (opts.directToDock || opts.fromChat ? `💬 ${avatarName}` : `✨ ${avatarName}`));

    if (!confirmId && pendingConfirmId) {
      if (pendingDockQueue.length >= 10) {
        pendingDockQueue.shift();
      }
      pendingDockQueue.push({ text: String(text), tone: dockTone, badge: dockBadge });
      if (!notchExpanded && !skipPulse) {
        const pulsePreview = opts.pulseText !== undefined ? opts.pulseText : String(text);
        triggerIslandSubtlePulse(opts.pulseState || current || "idle", pulsePreview, {
          brandColor: opts.brandColor || null,
          brandColor2: opts.brandColor2 || null,
        });
      }
      return;
    }

    clearTimeout(bubbleTimer);
    clearInterval(typeTimer);
    clearTimeout(bubbleDockAnimTimer);
    pendingBubbleDock = null;
    ensureBubbleAlwaysHidden();

    const charsLen = Array.from(String(text)).length;

    if (confirmId) {
      pendingConfirmId = confirmId;
      if (els.bubbleTag) els.bubbleTag.hidden = false;
      if (els.confirmBar) els.confirmBar.hidden = false;
      setConfirmDetailsUI(opts.confirmPreview, Boolean(opts.confirmDanger));
      if (els.agentReplyDock) els.agentReplyDock.dataset.confirmPending = "true";
      updateAgentDock(text, { tone: dockTone, badge: dockBadge, animate: "catch" });

      const ttl = ms || 120_000;
      bubbleTimer = setTimeout(() => {
        if (pendingConfirmId === confirmId) {
          pendingConfirmId = null;
          if (els.confirmBar) els.confirmBar.hidden = true;
          if (els.bubbleTag) els.bubbleTag.hidden = true;
          setConfirmDetailsUI("", false);
          if (els.agentReplyDock) delete els.agentReplyDock.dataset.confirmPending;
          if (!flushPendingDockQueue()) {
            updateAgentDock("Tiempo de espera de autorización agotado.", {
              tone: "idle",
              badge: "⏱️ Expirado",
              animate: "update",
            });
            requestExpandedHeightUpdate();
          }
        }
      }, ttl);

      if (!notchExpanded) {
        if (pet.autoExpandEvents && !suppressAutoExpand) {
          if (!wasCollapsedBeforeMomentary) {
            expandNotchTemporarily(ttl + 1000);
          }
        } else if (!skipPulse) {
          if (activeBrief !== "avatar" && userPinnedBrief !== "media" && userPinnedBrief !== "notif") {
            setActiveBrief("avatar", { syncView: false });
          }
          triggerIslandSubtlePulse(opts.pulseState || "surprise", opts.pulseText ?? `🔐 ${text}`);
        }
      } else {
        requestExpandedHeightUpdate();
      }
      return;
    }

    if (els.confirmBar) els.confirmBar.hidden = true;
    if (els.bubbleTag) els.bubbleTag.hidden = true;
    setConfirmDetailsUI("", false);
    if (els.agentReplyDock) delete els.agentReplyDock.dataset.confirmPending;
    updateAgentDock(text, {
      tone: dockTone,
      badge: dockBadge,
      brandKey: opts.dockBrandKey || "",
      badgeSvg: opts.dockBadgeSvg || "",
      badgeColor: opts.dockBadgeColor || "",
      animate: "update",
    });

    const ttl = ms || Math.min(8500, 2600 + charsLen * 45);
    if (!notchExpanded) {
      if (pet.autoExpandEvents && !suppressAutoExpand && (!focusActive || forceExpand)) {
        if (!wasCollapsedBeforeMomentary) {
          expandNotchTemporarily(ttl + 900);
        }
      } else if (!skipPulse) {
        const pulsePreview = opts.pulseText !== undefined ? opts.pulseText : String(text);
        triggerIslandSubtlePulse(opts.pulseState || current || "idle", pulsePreview, {
          brandColor: opts.brandColor || null,
          brandColor2: opts.brandColor2 || null,
          iconSvg: opts.pulseIconSvg || "",
        });
      }
    } else {
      requestExpandedHeightUpdate();
    }
  }

  function resolveConfirmation(approved) {
    const id = pendingConfirmId || "manual";
    const hadQueued = pendingDockQueue.length > 0;
    clearTimeout(bubbleTimer);
    pendingConfirmId = null;
    pendingBubbleDock = null;
    if (els.confirmBar) els.confirmBar.hidden = true;
    if (els.bubbleTag) els.bubbleTag.hidden = true;
    setConfirmDetailsUI("", false);
    if (els.agentReplyDock) delete els.agentReplyDock.dataset.confirmPending;
    ensureBubbleAlwaysHidden();

    core.send({ type: "user.confirm", data: { id, approved } });
    logActivity("user.confirm", `${id} → ${approved ? "permitido" : "cancelado"}`);

    if (approved) {
      play("celebrate", "Autorizado. Ejecutando operación ✨", {
        directToDock: true,
        dockTone: "reply",
        dockBadge: "✅ Autorizado",
      });
    } else {
      play("idle", "Operación cancelada.", {
        directToDock: true,
        dockTone: "idle",
        dockBadge: "✕ Cancelado",
      });
    }

    if (hadQueued) {
      const seqAfterResolve = dockUpdateSeq;
      setTimeout(() => {
        if (!pendingConfirmId && dockUpdateSeq === seqAfterResolve) {
          flushPendingDockQueue();
        }
      }, 1600);
    }
  }

  els.confirmApprove?.addEventListener("click", (event) => {
    event?.stopPropagation?.();
    resolveConfirmation(true);
  });
  els.confirmReject?.addEventListener("click", (event) => {
    event?.stopPropagation?.();
    resolveConfirmation(false);
  });

  els.bubble?.addEventListener("click", async () => {
    ensureBubbleAlwaysHidden();
    requestExpandedHeightUpdate();
  });

  // ------------------------------------------------------------------ cambio de personaje y acciones

  function onPetClick() {
    if (pet.sleeping) {
      wake();
      return;
    }
    const now = Date.now();
    if (now - lastPet < 450) return;
    lastPet = now;
    els.pet.classList.add("is-clicked");
    setTimeout(() => els.pet.classList.remove("is-clicked"), 200);
    const clickMoods = ["happy", "love", "excited", "shy", "proud", "curious", "chill"];
    const nextMood = clickMoods[petClickMoodIndex % clickMoods.length];
    petClickMoodIndex += 1;
    play(nextMood, line(nextMood));
  }

  function setSkin(id) {
    if (!CATALOG.skins[id]) return;
    pet.skin = id;
    preload(skin());
    if (els.miniThumb) els.miniThumb.src = skin().sprites.idle;
    renderPixel();
    show(current);
    updateStageBadges();
    updateAllMarquees();
    say(line("greet"));
    renderSkinCards();
    if (core.connected) {
      core.send({ type: "client.hello", data: { client: "pet", skin: pet.skin } });
    }
    save();
  }

  function toggleStyle() {
    pet.style = "anime";
    renderPixel();
    save();
  }

  function hydrateStaticIcons() {
    const icons = window.MEKA_ICONS;
    if (!icons) return;

    const toggleIcon = els.heroMoodToggleIcon || $("heroMoodToggleIcon");
    if (toggleIcon && icons.UI_ICONS?.chevronDown) {
      toggleIcon.innerHTML = icons.UI_ICONS.chevronDown;
    }

    const moodBar = els.heroMoodBar || $("heroMoodBar");
    if (moodBar && icons.MOOD_ICONS) {
      moodBar.querySelectorAll("[data-mood-icon]").forEach((el) => {
        const key = el.dataset.moodIcon;
        if (key && icons.MOOD_ICONS[key]) {
          el.innerHTML = icons.MOOD_ICONS[key];
        }
      });
    }

    if (icons.SETTINGS_ICONS) {
      document.querySelectorAll("[data-settings-icon]").forEach((el) => {
        const key = el.dataset.settingsIcon;
        if (!key || key === "theme") return;
        if (key === "settings" && icons.UI_ICONS?.settings) {
          el.innerHTML = icons.UI_ICONS.settings;
        } else if (icons.SETTINGS_ICONS[key]) {
          el.innerHTML = icons.SETTINGS_ICONS[key];
        }
      });
    }

    if (icons.UI_ICONS || icons.BRAND_ICONS) {
      const radarSvg = icons.UI_ICONS?.radar || icons.BRAND_ICONS?.radar_novedades?.svg || "";
      if (typeof document.querySelectorAll === "function") {
        document.querySelectorAll("[data-ui-icon]").forEach((el) => {
          const key = el.dataset?.uiIcon || el.getAttribute?.("data-ui-icon");
          if (!key) return;
          if (key === "battery" && typeof icons.getBatteryIcon === "function") {
            el.innerHTML = icons.getBatteryIcon(100, false);
          } else if (key === "radar" && radarSvg) {
            el.innerHTML = radarSvg;
          } else if (icons.UI_ICONS?.[key]) {
            el.innerHTML = icons.UI_ICONS[key];
          }
        });
      }

      const ensureRadarButtonHydrated = (btnEl) => {
        if (!btnEl || !radarSvg) return;
        const iconSlot = btnEl.querySelector?.(".ui-inline-icon") ||
          btnEl.querySelector?.(".settings-action-btn__icon") ||
          btnEl.children?.[0] ||
          null;
        if (iconSlot && iconSlot.tagName !== "SVG" && !String(iconSlot.innerHTML || "").includes("<svg")) {
          const uiKey = iconSlot.dataset?.uiIcon || iconSlot.getAttribute?.("data-ui-icon");
          if (uiKey === "radar" || !iconSlot.textContent) {
            iconSlot.innerHTML = radarSvg;
          }
        } else if (!iconSlot && !String(btnEl.innerHTML || "").includes("<svg")) {
          btnEl.innerHTML = `<span class="ui-inline-icon" data-ui-icon="radar" aria-hidden="true">${radarSvg}</span><span>Radar</span>`;
        }
      };
      ensureRadarButtonHydrated(els.notifRadarBtn || $("notifRadarBtn"));
      ensureRadarButtonHydrated(els.settingsRadarBtn || $("settingsRadarBtn"));

      const radarShortcutBtn = els.radarExternalShortcutBtn || $("radarExternalShortcutBtn");
      if (radarShortcutBtn && icons.UI_ICONS?.externalApp && !String(radarShortcutBtn.innerHTML || "").includes("<svg")) {
        radarShortcutBtn.innerHTML = icons.UI_ICONS.externalApp;
      }

      const compactClose = els.compactNotifCloseBtn || $("compactNotifCloseBtn");
      if (compactClose && icons.UI_ICONS?.close && !String(compactClose.innerHTML || "").includes("<svg")) {
        compactClose.innerHTML = icons.UI_ICONS.close;
      }
    }
  }

  function applyTheme(theme) {
    pet.theme = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = pet.theme;
    const isLight = pet.theme === "light";
    if (els.themeToggle) {
      els.themeToggle.classList.toggle("is-active", isLight);
      els.themeToggle.setAttribute("aria-checked", String(isLight));
      const lbl = els.themeToggleLabel || els.themeToggle.querySelector(".win-switch__label");
      if (lbl) {
        lbl.textContent = "Tema claro";
      }
      const iconWrap = els.themeToggle.querySelector("[data-settings-icon]");
      const settingsIcons = window.MEKA_ICONS?.SETTINGS_ICONS;
      if (iconWrap && settingsIcons) {
        const svgMarkup = isLight ? settingsIcons.themeLight : settingsIcons.themeDark;
        if (svgMarkup) iconWrap.innerHTML = svgMarkup;
      }
    }
  }

  function setPrivateMode(enabled, { persist = true } = {}) {
    pet.privateMode = Boolean(enabled);
    const privBtn = els.privateToggleBtn || $("privateToggleBtn");
    if (privBtn) {
      privBtn.classList.toggle("is-active", pet.privateMode);
      privBtn.setAttribute("aria-checked", String(pet.privateMode));
    }
    if (persist) {
      save(pet);
    }
  }

  function setAutoExpandMode(enabled, { persist = true } = {}) {
    pet.autoExpandEvents = Boolean(enabled);
    if (persist) {
      pet.autoExpandManual = true;
    }
    const autoBtn = els.autoExpandToggleBtn || $("autoExpandToggleBtn");
    if (autoBtn) {
      autoBtn.classList.toggle("is-active", pet.autoExpandEvents);
      autoBtn.setAttribute("aria-checked", String(pet.autoExpandEvents));
    }
    if (persist) {
      save(pet);
    }
  }

  function setWinEventsEnabled(enabled, { persist = true } = {}) {
    pet.winEventsEnabled = Boolean(enabled);
    const winBtn = els.winEventsToggleBtn || $("winEventsToggleBtn");
    if (winBtn) {
      winBtn.classList.toggle("is-active", pet.winEventsEnabled);
      winBtn.setAttribute("aria-checked", String(pet.winEventsEnabled));
    }
    if (persist) {
      save(pet);
    }
  }

  async function syncAutoStartUI(explicitState) {
    const btn = els.autoStartToggleBtn || $("autoStartToggleBtn");
    if (!btn) return;
    if (!hasNativeHost() || typeof window.mekaGetAutoStart !== "function") {
      btn.hidden = true;
      return;
    }
    btn.hidden = false;
    try {
      const enabled = typeof explicitState === "boolean"
        ? explicitState
        : Boolean(await Promise.resolve(window.mekaGetAutoStart()));
      btn.classList.toggle("is-active", enabled);
      btn.setAttribute("aria-checked", String(enabled));
    } catch (_) {
      // Silencioso si el host aún inicializa
    }
  }

  async function toggleAutoStart() {
    if (typeof window.mekaSetAutoStart !== "function") return;
    const btn = els.autoStartToggleBtn || $("autoStartToggleBtn");
    const next = !(btn && btn.getAttribute("aria-checked") === "true");
    try {
      const resulting = Boolean(await Promise.resolve(window.mekaSetAutoStart(next)));
      await syncAutoStartUI(resulting);
    } catch (_) {
      await syncAutoStartUI();
    }
  }

  function setGlassMode(mode, { persist = true } = {}) {
    const nextGlass = mode === "normal" ? "normal" : "liquid";
    pet.glass = nextGlass;
    document.documentElement.dataset.glass = nextGlass;
    if (els.stage) {
      els.stage.dataset.glass = nextGlass;
    }
    const isLiquid = nextGlass === "liquid";
    const glassBtn = els.glassToggleBtn || $("glassToggleBtn");
    if (glassBtn) {
      glassBtn.classList.toggle("is-active", isLiquid);
      glassBtn.setAttribute("aria-checked", String(isLiquid));
    }
    if (persist) {
      save(pet);
    }
  }

  function launchPopout() {
    const url = new URL(location.href);
    url.searchParams.set("desktop", "1");
    window.open(
      url.toString(),
      "MekaCompanionPopup",
      "width=300,height=380,menubar=no,toolbar=no,location=no,status=no,resizable=no"
    );
  }

  els.popoutBtn?.addEventListener("click", launchPopout);
  els.styleToggleBtn?.addEventListener("click", toggleStyle);

  els.menuBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleSettingsCard();
  });

  // ------------------------------------------------------------------ chat con el agente

  els.chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text) return;
    els.chatInput.value = "";
    logActivity("user.message", pet.privateMode ? `🔒 ${text}` : text);
    if (core.connected) {
      core.send({
        type: "user.message",
        data: { text, private: Boolean(pet.privateMode) },
      });
      play("thinking", null, { duration: 15_000 });
      updateAgentDock("Procesando tu mensaje…", {
        tone: "working",
        badge: pet.privateMode ? "🔒 Pensando…" : "💭 Pensando…",
        animate: "update",
      });
    } else {
      play("thinking");
      updateAgentDock("Pensando…", {
        tone: "working",
        badge: "💭 En chat",
        animate: "update",
      });
      setTimeout(() => {
        play("happy", line("chat"), {
          directToDock: true,
          dockTone: "reply",
          dockBadge: "💬 Respuesta",
        });
      }, 900);
    }
  });

  // ------------------------------------------------------------------ menú contextual rápido

  let screenshotHideTimer = null;

  function hideTemporarilyForScreenshot(seconds = 10) {
    clearTimeout(screenshotHideTimer);
    els.stage?.classList.add("is-screenshot-hidden");
    if (typeof window.mekaHideTemporarily === "function") {
      window.mekaHideTemporarily(seconds);
      return;
    }
    if (typeof window.mekaSetWindowVisible === "function") {
      window.mekaSetWindowVisible(false);
    }
    screenshotHideTimer = setTimeout(() => {
      restoreScreenshotHidden();
    }, seconds * 1000);
  }

  function restoreFromNativeTempHide() {
    clearTimeout(screenshotHideTimer);
    els.stage?.classList.remove("is-screenshot-hidden");
  }

  function restoreScreenshotHidden() {
    clearTimeout(screenshotHideTimer);
    els.stage?.classList.remove("is-screenshot-hidden");
    if (typeof window.mekaSetWindowVisible === "function") {
      window.mekaSetWindowVisible(true);
    }
  }

  function hideToSystemTray(event) {
    event?.stopPropagation();
    setNotchExpanded(false);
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
    if (notificationInbox.length > 0) {
      const topNotif = notificationInbox[0];
      const emoji = getNotificationEmoji(topNotif.app, topNotif.title, topNotif.body, topNotif.aumid);
      items.push(
        [`${emoji} Notificación: ${topNotif.app || "App"} (Abrir)`, () => openNotification(topNotif.id)],
        [`✕ Marcar como vista (${topNotif.app || "App"})`, () => dismissNotification(topNotif.id)]
      );
      if (notificationInbox.length > 1) {
        items.push([`🧹 Limpiar todas (${notificationInbox.length})`, () => clearAllNotifications()]);
      }
      items.push("sep");
    }
    items.push(
      ["⚙️ Ajustes y modos", () => setSettingsCardOpen(true)],
      [
        focusActive ? "🎯 Modo concentración: ON" : "🎯 Modo concentración: OFF",
        () => (focusActive ? stopFocus() : startFocus()),
      ],
      [
        pet.glass === "liquid" ? "💧 Estilo: Liquid Glass" : "🌑 Estilo: Normal Oscuro",
        () => setGlassMode(pet.glass === "liquid" ? "normal" : "liquid"),
      ],
      [
        pet.privateMode ? "🔒 Modo privado: ON" : "🔓 Modo privado: OFF",
        () => setPrivateMode(!pet.privateMode),
      ],
      ["✨ ¿Qué tengo pendiente?", () => triggerProactiveCheck()],
      [pet.sleeping ? "☀️ Activar" : "😴 Modo reposo", () => (pet.sleeping ? wake() : sleep())],
      "sep",
      ["📸 Ocultar 10s (para captura)", () => hideTemporarilyForScreenshot(10)],
      ["↔ Esquivar centro / Volver", toggleDodge],
      ["🎯 Centrar en pantalla", centerNotch],
    );
    if (!IS_DESKTOP) items.push(["🗗 Ventana flotante", launchPopout]);
    if (hasNativeHost()) {
      items.push(
        "sep",
        ["📥 Ocultar en la bandeja", () => hideToSystemTray()],
        ["✖ Cerrar aplicación", () => window.mekaCloseWindow?.()]
      );
    }
    return items;
  }

  function openMenu(clientX, clientY) {
    els.menu.replaceChildren();
    for (const item of menuItems()) {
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
          closeMenu();
          action();
        });
        li.append(button);
      }
      els.menu.append(li);
    }
    showElement(els.menu);
    const stage = els.stage.getBoundingClientRect();
    const left = Math.min(Math.max(clientX - stage.left, 8), stage.width - els.menu.offsetWidth - 8);
    const top = Math.min(Math.max(clientY - stage.top, 8), stage.height - els.menu.offsetHeight - 8);
    els.menu.style.insetInlineStart = `${Math.max(8, left)}px`;
    els.menu.style.insetBlockStart = `${Math.max(8, top)}px`;
    els.menu.querySelector("button")?.focus();
    if (typeof window.mekaSetInteractiveOverlay === "function") {
      window.mekaSetInteractiveOverlay(true);
    }
  }

  function closeMenu() {
    hideElement(els.menu);
    if (typeof window.mekaSetInteractiveOverlay === "function") {
      window.mekaSetInteractiveOverlay(false);
    }
  }

  document.addEventListener("pointerdown", (event) => {
    if (!els.menu.hidden && !els.menu.contains(event.target)) closeMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (isInputLikeElement(event.target)) return;
    if (event.key === "Escape") {
      closeMenu();
      if (pendingConfirmId) resolveConfirmation(false);
    }
  });

  // ------------------------------------------------------------------ puntero: interactuar, arrastrar, menú

  const offset = { x: 0, y: 0 };
  let press = null;

  function startWindowDrag() {
    if (typeof window.mekaStartDrag === "function") {
      window.mekaStartDrag();
    }
  }

  let stageTopPress = null;
  let stageWasDragged = false;
  const stageTop = $("stageTop") || document.querySelector(".stage__top");
  stageTop?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("button") || event.target.closest("input")) return;
    stageTopPress = { x: event.clientX, y: event.clientY, moved: false };
  });

  stageTop?.addEventListener("pointermove", (event) => {
    if (!stageTopPress) return;
    const dx = event.clientX - stageTopPress.x;
    const dy = event.clientY - stageTopPress.y;
    if (!stageTopPress.moved && Math.hypot(dx, dy) >= 6) {
      stageTopPress.moved = true;
      stageWasDragged = true;
      if (hasNativeHost()) {
        startWindowDrag();
      }
    }
  });

  stageTop?.addEventListener("pointerup", () => {
    stageTopPress = null;
  });
  stageTop?.addEventListener("pointercancel", () => {
    stageTopPress = null;
  });
  stageTop?.addEventListener("dblclick", (event) => {
    if (event.target.closest("button") || event.target.closest("input")) return;
    centerNotch();
  });

  els.pet.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y, moved: false };
    press.long = setTimeout(() => {
      if (press && !press.moved) {
        openMenu(press.x, press.y);
        press = null;
      }
    }, 600);
    els.pet.setPointerCapture(event.pointerId);
  });

  els.pet.addEventListener("pointermove", (event) => {
    if (!press) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      press.moved = true;
      clearTimeout(press.long);
      if (hasNativeHost()) {
        try {
          els.pet.releasePointerCapture(event.pointerId);
        } catch (_) {}
        press = null;
        startWindowDrag();
        return;
      }
      els.pet.classList.add("is-dragging");
    }
    offset.x = Math.max(-80, Math.min(80, press.ox + dx));
    offset.y = Math.max(-90, Math.min(30, press.oy + dy));
    els.pet.style.translate = `${offset.x}px ${offset.y}px`;
  });

  function endPress(event, cancelled) {
    if (!press) return;
    clearTimeout(press.long);
    const wasDrag = press.moved;
    press = null;
    els.pet.classList.remove("is-dragging");
    if (!wasDrag && !cancelled) onPetClick();
  }

  els.pet.addEventListener("pointerup", (event) => endPress(event, false));
  els.pet.addEventListener("pointercancel", (event) => endPress(event, true));
  els.pet.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    openMenu(event.clientX, event.clientY);
  });
  els.pet.addEventListener("keydown", (event) => {
    if (isInputLikeElement(event.target)) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPetClick();
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const rect = els.pet.getBoundingClientRect();
      openMenu(rect.left + rect.width / 2, rect.top + 20);
    }
  });
  els.pet.addEventListener("dblclick", (event) => {
    event.stopPropagation();
    if (pet.sleeping || isAutoSleeping) {
      wake({ quiet: true });
    }
    petDoubleClickToggle = !petDoubleClickToggle;
    const specialMood = petDoubleClickToggle ? "love" : "excited";
    const burstParticle = specialMood === "love" ? "💖" : "🌟";
    triggerSquashAndStretch();
    play(specialMood, line(specialMood), { suppressAutoExpand: true });
    spawnParticles(burstParticle, 8);
    spawnMiniParticles(specialMood === "love" ? "heart" : "🌟", 4);
  });

  // ------------------------------------------------------------------ Samsung Brief & One UI 9 Logic

  const BRIEFS = ["avatar", "media", "notif"];
  let activeBrief = "avatar";
  let briefPreviewTimer = null;
  let userPinnedBrief = null;
  let userPinnedBriefTimer = null;
  const notificationInbox = [];
  const seenNotificationIds = new Set();
  let initialNotificationsLoaded = false;
  let systemSyncTimer = null;

  const STATE_ILLUM_PALETTES = {
    idle: ["#38bdf8", "#0284c7"],
    standby: ["#38bdf8", "#0284c7"],
    working: ["#0a84ff", "#38bdf8"],
    thinking: ["#38bdf8", "#64d2ff"],
    curious: ["#38bdf8", "#0ea5e9"],
    sleeping: ["#8b5cf6", "#6366f1"],
    yawn: ["#a78bfa", "#8b5cf6"],
    love: ["#fb7185", "#f43f5e"],
    happy: ["#ff375f", "#fb7185"],
    greet: ["#f472b6", "#ec4899"],
    shy: ["#f9a8d4", "#f472b6"],
    chill: ["#2dd4bf", "#06b6d4"],
    surprise: ["#fbbf24", "#f59e0b"],
    excited: ["#f59e0b", "#fbbf24"],
    celebrate: ["#ffd60a", "#f59e0b"],
    proud: ["#eab308", "#facc15"],
    dance: ["#38bdf8", "#ec4899"],
    eating: ["#ff9f0a", "#f97316"],
    charging: ["#4ade80", "#facc15"],
    gaming: ["#818cf8", "#c084fc"],
    focus: ["#38bdf8", "#0ea5e9"],
    sad: ["#64748b", "#475569"],
    sigh: ["#94a3b8", "#64748b"],
    dizzy: ["#f59e0b", "#94a3b8"],
    error: ["#ff453a", "#ef4444"],
  };
  let activeMediaAccents = ["#38bdf8", "#0ea5e9"];
  let lastIllumSignature = "";
  let illumTransitionTimer = null;

  function pinUserBrief(name) {
    clearTimeout(userPinnedBriefTimer);
    userPinnedBriefTimer = null;
    userPinnedBrief = name;
    if (name === "avatar") {
      userPinnedBriefTimer = setTimeout(() => {
        if (userPinnedBrief === "avatar") {
          userPinnedBrief = null;
        }
        userPinnedBriefTimer = null;
      }, 30_000);
    }
  }

  // Marquee horizontal text scrolling (One UI 9) & 360° continuous carousel
  function checkAndApplyMarquee(element, options = {}) {
    if (!element) return;
    const wrapper = element.closest ? element.closest(".marquee-wrapper") : null;

    const is360 = Boolean(
      options.marquee360 ||
      element.id === "briefMediaTitle" ||
      element.classList.contains("marquee-360") ||
      (wrapper && wrapper.classList.contains("marquee-360")) ||
      element.dataset.marquee360 === "true"
    );

    // Retrieve or set original text (clean of duplicate spans)
    let rawText = options.text;
    if (rawText !== undefined) {
      element.setAttribute("data-raw-text", rawText);
    } else {
      const firstSpan = element.querySelector(".marquee-item--primary");
      if (firstSpan) {
        rawText = element.getAttribute("data-raw-text") || firstSpan.textContent.trim();
      } else {
        rawText = element.textContent.trim() || element.getAttribute("data-raw-text") || "";
        element.setAttribute("data-raw-text", rawText);
      }
    }

    // Temporarily remove classes and custom properties to measure accurately
    element.classList.remove("is-marquee", "is-marquee-360");
    if (wrapper) wrapper.classList.remove("is-marquee", "is-marquee-360");
    element.style.removeProperty("--marquee-scroll-x");
    element.style.removeProperty("--marquee-distance");
    element.style.removeProperty("--marquee-duration");

    element.textContent = rawText;

    const scrollWidth = element.scrollWidth;
    const clientWidth = wrapper ? wrapper.clientWidth : element.clientWidth;

    if (scrollWidth > clientWidth && clientWidth > 0) {
      if (is360) {
        // Build dual-span loop content if text overflows so it rolls seamlessly in an infinite 360° carousel
        const separator = "\u00A0\u00A0\u00A0\u00A0·\u00A0\u00A0\u00A0\u00A0";
        element.innerHTML = "";

        const span1 = document.createElement("span");
        span1.className = "marquee-item marquee-item--primary";
        span1.textContent = rawText + separator;

        const span2 = document.createElement("span");
        span2.className = "marquee-item marquee-item--duplicate";
        span2.setAttribute("aria-hidden", "true");
        span2.textContent = rawText + separator;

        element.appendChild(span1);
        element.appendChild(span2);

        const spanWidth = span1.offsetWidth || scrollWidth;
        const duration = Math.max(5.0, Math.min(25.0, (spanWidth / 25) + 3.0));

        element.style.setProperty("--marquee-scroll-x", `-${spanWidth}px`);
        element.style.setProperty("--marquee-distance", `-${spanWidth}px`);
        element.style.setProperty("--marquee-duration", `${duration.toFixed(1)}s`);
        element.classList.add("is-marquee", "is-marquee-360");
        if (wrapper) wrapper.classList.add("is-marquee", "is-marquee-360");
      } else {
        const distance = scrollWidth - clientWidth + 8;
        const duration = Math.max(4.0, Math.min(16.0, (distance / 22) + 3.0));
        element.style.setProperty("--marquee-scroll-x", `-${distance}px`);
        element.style.setProperty("--marquee-duration", `${duration.toFixed(1)}s`);
        element.classList.add("is-marquee");
        if (wrapper) wrapper.classList.add("is-marquee");
      }
    } else {
      element.textContent = rawText;
    }
  }

  let marqueeRafId = null;
  let pendingMarqueeRefresh = false;

  function updateAllMarquees() {
    if (springAnimId !== null) {
      pendingMarqueeRefresh = true;
      return;
    }
    if (marqueeRafId !== null) return;
    marqueeRafId = requestAnimationFrame(() => {
      marqueeRafId = null;
      if (springAnimId !== null) {
        pendingMarqueeRefresh = true;
        return;
      }
      const sk = skin();
      const cleanName = getCleanAvatarName(sk);
      const displayName = transientEventAction
        ? `${cleanName} · ${transientEventAction}`
        : cleanName;
      if (els.skinNameLabel) {
        els.skinNameLabel.classList.remove("is-marquee", "is-marquee-360");
        els.skinNameLabel.textContent = displayName;
        els.skinNameLabel.setAttribute("data-raw-text", displayName);
      }
      const moodSpec = computeMoodSpec();
      if (els.stateLabel) {
        setStateLabelContent(els.stateLabel, moodSpec.text, moodSpec.iconSvg, moodSpec.iconColor);
      }
      if (els.briefMediaTitle) {
        const singleLine = activeMedia && (activeMedia.title || activeMedia.artist)
          ? (activeMedia.artist ? `${activeMedia.title} · ${activeMedia.artist}` : activeMedia.title)
          : "Sin reproducción";
        checkAndApplyMarquee(els.briefMediaTitle, { marquee360: true, text: singleLine });
      }
      if (els.briefNotifTitle) {
        const notifTitle = els.briefNotifTitle.getAttribute("data-raw-text") || els.briefNotifTitle.textContent;
        checkAndApplyMarquee(els.briefNotifTitle, { marquee360: true, text: notifTitle });
      }
      if (els.briefNotifSubtitle) {
        els.briefNotifSubtitle.hidden = true;
      }
      if (els.mediaTitle) {
        const titleRaw = els.mediaTitle.getAttribute("data-raw-text") || els.mediaTitle.textContent;
        checkAndApplyMarquee(els.mediaTitle, { marquee360: true, text: titleRaw });
      }
      if (els.mediaArtist) {
        const artistRaw = els.mediaArtist.getAttribute("data-raw-text") || els.mediaArtist.textContent;
        checkAndApplyMarquee(els.mediaArtist, { marquee360: true, text: artistRaw });
      }
    });
  }

  const BRAND_ICONS = {
    whatsapp: {
      brand: "whatsapp",
      color: "#25d366",
      emoji: "💬",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 11.5a8.5 8.5 0 0 1-12.56 7.46L4 20l1.08-3.82A8.5 8.5 0 1 1 20.5 11.5z"/><path d="M9.4 9.1c.25-.45.55-.46.82-.45.22.01.44.02.63.48.24.58.78 1.98.85 2.12.07.14.12.31.02.5-.1.19-.15.3-.3.47-.14.17-.3.37-.43.5-.14.14-.3.3-.13.59.17.29.74 1.22 1.6 1.98 1.1.98 2.02 1.29 2.31 1.43.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.64-.14.26.1 1.66.78 1.94.92.28.14.47.21.54.33.07.12.07.69-.17 1.36-.24.67-1.39 1.28-1.92 1.35-.49.07-1.12.1-1.8-.12-.42-.14-.96-.32-1.66-.62-2.92-1.26-4.82-4.21-4.97-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42z" fill="currentColor" stroke="none"/></svg>',
    },
    telegram: {
      brand: "telegram",
      color: "#38bdf8",
      emoji: "💬",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.2 4.4 2.8 11.7l6.1 2.2 2.4 6 3.1-3.6 4.7 3.5z"/><path d="M8.9 13.9 21.2 4.4"/></svg>',
    },
    discord: {
      brand: "discord",
      color: "#818cf8",
      emoji: "🎮",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 6.5a13 13 0 0 1 9 0l2 2.8a11 11 0 0 1 1 6.7l-3 1.5-1.3-1.7a9 9 0 0 1-6.4 0L7.5 17.5l-3-1.5a11 11 0 0 1 1-6.7z"/><circle cx="9.6" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="14.4" cy="12" r="1.1" fill="currentColor" stroke="none"/></svg>',
    },
    slack: {
      brand: "slack",
      color: "#c084fc",
      emoji: "💼",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="10" width="7" height="3" rx="1.5"/><rect x="14" y="11" width="7" height="3" rx="1.5"/><rect x="10" y="3" width="3" height="7" rx="1.5"/><rect x="11" y="14" width="3" height="7" rx="1.5"/></svg>',
    },
    teams: {
      brand: "teams",
      color: "#7b83eb",
      emoji: "👥",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="10.5" height="10.5" rx="2.2"/><path d="M6.4 10.3h3.7"/><path d="M8.25 10.3v4.4"/><circle cx="17.2" cy="8.5" r="2"/><path d="M15.5 13.5h3.5a2 2 0 0 1 2 2v1.6a2.8 2.8 0 0 1-2.8 2.8H16"/></svg>',
    },
    spotify: {
      brand: "spotify",
      color: "#1ed760",
      emoji: "🎵",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M7.8 9.6c2.9-.8 6.1-.5 8.7.7"/><path d="M8.5 12.6c2.3-.6 4.8-.4 6.9.6"/><path d="M9.3 15.5c1.7-.4 3.5-.3 5.1.4"/></svg>',
    },
    mail: {
      brand: "mail",
      color: "#fb7185",
      emoji: "📧",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg>',
    },
    security: {
      brand: "security",
      color: "#fbbf24",
      emoji: "🛡️",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v5.5c0 4.5 2.9 8.2 7 9.5 4.1-1.3 7-5 7-9.5V6z"/><path d="m9.5 12 1.8 1.8 3.4-3.6"/></svg>',
    },
    terminal: {
      brand: "terminal",
      color: "#e2e8f0",
      emoji: "⚙️",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m7.5 9.5 3 2.5-3 2.5"/><path d="M12.5 14.5h4"/></svg>',
    },
    calendar: {
      brand: "calendar",
      color: "#f472b6",
      emoji: "⏰",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6"/><path d="M9.5 3.5h5"/></svg>',
    },
    browser: {
      brand: "browser",
      color: "#60a5fa",
      emoji: "🌐",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M12 3a13 13 0 0 1 0 18 13 13 0 0 1 0-18z"/></svg>',
    },
    files: {
      brand: "files",
      color: "#a78bfa",
      emoji: "📁",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.4H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    },
    system: {
      brand: "system",
      color: "#38bdf8",
      emoji: "🔔",
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    },
  };

  function getNotificationBrandSpec(app, title, body, aumid) {
    const detector = window.MEKA_ICONS?.detectNotificationBrand;
    if (typeof detector === "function") {
      const detected = detector(app, title, body, aumid);
      if (detected && detected.brand && detected.svg) {
        return detected;
      }
    }
    const raw = `${app || ""} ${aumid || ""} ${title || ""} ${body || ""}`.toLowerCase();
    if (!raw.trim()) return BRAND_ICONS.system;
    if (/(?:microsoft\s*teams|msteams|teams)/.test(raw)) return BRAND_ICONS.teams;
    if (/whatsapp/.test(raw)) return BRAND_ICONS.whatsapp;
    if (/(?:telegram|signal|mensajer[ií]a|chat|sms|message)/.test(raw)) return BRAND_ICONS.telegram;
    if (/discord/.test(raw)) return BRAND_ICONS.discord;
    if (/slack/.test(raw)) return BRAND_ICONS.slack;
    if (/(?:alerta|seguridad|firewall|defender|antivirus|security|threat|danger|warning)/.test(raw)) {
      return BRAND_ICONS.security;
    }
    if (/(?:powershell|terminal|cmd|git|code|vscode|sistema|windows update|windows|configuraci[oó]n|settings|system)/.test(raw)) {
      return BRAND_ICONS.terminal;
    }
    if (/(?:spotify|m[uú]sica|youtube music|sonido|audio|music)/.test(raw)) return BRAND_ICONS.spotify;
    if (/(?:outlook|gmail|correo|mail)/.test(raw)) return BRAND_ICONS.mail;
    if (/(?:calendario|calendar|reloj|alarma|alarm|clock|timer|temporizador)/.test(raw)) {
      return BRAND_ICONS.calendar;
    }
    if (/(?:edge|chrome|firefox|navegador|browser|safari|opera|brave)/.test(raw)) return BRAND_ICONS.browser;
    if (/(?:descargas?|download|archivos?|explorador|file)/.test(raw)) return BRAND_ICONS.files;
    return BRAND_ICONS.system;
  }

  // Dynamic notification emojis mapping
  function getNotificationEmoji(app, title, body, aumid) {
    const detected = window.MEKA_ICONS?.detectNotificationBrand?.(app, title, body, aumid);
    if (detected?.emoji) return detected.emoji;
    const raw = `${app || ""} ${aumid || ""} ${title || ""} ${body || ""}`.toLowerCase();
    if (!raw.trim()) return "🔔";

    // 1. WhatsApp, Telegram, Signal, Mensajería -> '💬'
    if (/(?:whatsapp|telegram|signal|mensajer[ií]a|chat|sms|message)/.test(raw)) {
      return "💬";
    }
    // 2. Discord -> '🎮'
    if (/discord/.test(raw)) {
      return "🎮";
    }
    // 2b. Slack, Teams -> '💼'
    if (/(?:slack|teams)/.test(raw)) {
      return "💼";
    }
    // 3. Alertas, Seguridad, Firewall, Defender -> '🛡️' (antes de Windows genérico)
    if (/(?:alerta|seguridad|firewall|defender|antivirus|security|threat|danger|warning)/.test(raw)) {
      return "🛡️";
    }
    // 4. Sistema, Windows, Windows Update, Configuración, PowerShell -> '⚙️'
    if (/(?:sistema|windows update|windows|configuraci[oó]n|powershell|terminal|cmd|settings|system)/.test(raw)) {
      return "⚙️";
    }
    // 5. Spotify, Música, YouTube Music, Sonido -> '🎵'
    if (/(?:spotify|m[uú]sica|youtube music|sonido|audio|music)/.test(raw)) {
      return "🎵";
    }
    // 6. Outlook, Gmail, Correo, Mail -> '📧'
    if (/(?:outlook|gmail|correo|mail)/.test(raw)) {
      return "📧";
    }
    // 7. Calendario -> '📅'
    if (/(?:calendario|calendar)/.test(raw)) {
      return "📅";
    }
    // 7b. Reloj, Alarma -> '⏰'
    if (/(?:reloj|alarma|alarm|clock|timer|temporizador)/.test(raw)) {
      return "⏰";
    }
    // 8. Edge, Chrome, Firefox, Navegador -> '🌐'
    if (/(?:edge|chrome|firefox|navegador|browser|safari|opera|brave)/.test(raw)) {
      return "🌐";
    }
    // 9. Descargas, Archivo, Explorador -> '📁'
    if (/(?:descargas?|download|archivos?|explorador|file)/.test(raw)) {
      return "📁";
    }

    // 10. Fallback -> '🔔'
    return "🔔";
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  const SHORT_MONTHS_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

  function normalizeNotifTimestampMs(raw, fallbackMs = Date.now()) {
    if (raw == null || raw === "") return fallbackMs;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw > 1e11 ? Math.trunc(raw) : Math.trunc(raw * 1000);
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) return fallbackMs;
      const asNum = Number(trimmed);
      if (Number.isFinite(asNum) && asNum > 0) {
        return asNum > 1e11 ? Math.trunc(asNum) : Math.trunc(asNum * 1000);
      }
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.trunc(parsed);
      }
    }
    return fallbackMs;
  }

  function resolveNotifReceivedAtMs(item, fallbackMs = Date.now()) {
    if (!item || typeof item !== "object") return fallbackMs;
    const candidate = item.receivedAt ?? item.created_at ?? item.timestamp ?? item.ts ?? item.time;
    return normalizeNotifTimestampMs(candidate, fallbackMs);
  }

  function ensureNotifTimestamps(item, fallbackMs = Date.now()) {
    if (!item || typeof item !== "object") return item;
    const receivedAt = resolveNotifReceivedAtMs(item, fallbackMs);
    item.receivedAt = receivedAt;
    if (typeof item.time !== "number" || !Number.isFinite(item.time) || item.time <= 0) {
      item.time = receivedAt / 1000;
    }
    return item;
  }

  function getLocalDateKey(tsMs) {
    const ms = normalizeNotifTimestampMs(tsMs, NaN);
    if (!Number.isFinite(ms)) return "";
    const d = new Date(ms);
    if (isNaN(d.getTime())) return "";
    const yyyy = String(d.getFullYear());
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function isPastDayNotif(item, todayDateKey = getLocalDateKey(Date.now())) {
    const receivedAt = resolveNotifReceivedAtMs(item, NaN);
    const itemDateKey = getLocalDateKey(receivedAt);
    return Boolean(itemDateKey && todayDateKey && itemDateKey < todayDateKey);
  }

  function formatPastDayLabel(tsMs) {
    const ms = normalizeNotifTimestampMs(tsMs, NaN);
    if (!Number.isFinite(ms)) return "Anterior";
    const d = new Date(ms);
    if (isNaN(d.getTime())) return "Anterior";
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const itemDayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayDiff = Math.round((todayStart - itemDayStart) / 86_400_000);
    if (dayDiff === 1) return "Ayer";
    const dd = String(d.getDate()).padStart(2, "0");
    const mon = SHORT_MONTHS_ES[d.getMonth()] || "";
    return `${dd} ${mon}`.trim();
  }

  function sortNotifItemsByRecency(items, todayDateKey = getLocalDateKey(Date.now())) {
    return items.slice().sort((a, b) => {
      const aPast = isPastDayNotif(a, todayDateKey) ? 1 : 0;
      const bPast = isPastDayNotif(b, todayDateKey) ? 1 : 0;
      if (aPast !== bPast) return aPast - bPast;
      return resolveNotifReceivedAtMs(b, 0) - resolveNotifReceivedAtMs(a, 0);
    });
  }

  function formatNotifTime(time) {
    if (!time) return "Ahora";
    const ts = normalizeNotifTimestampMs(time, Date.now());
    const date = new Date(ts);
    if (isNaN(date.getTime())) return "Ahora";
    const now = Date.now();
    const diffSec = Math.floor((now - date.getTime()) / 1000);
    if (diffSec < 45) return "Ahora";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function syncIslandIllumination({ animate = true } = {}) {
    if (!els.stage) return;

    let c1;
    let c2;
    if (activeBrief === "media") {
      if (activeMedia && (activeMedia.title || activeMedia.playing)) {
        [c1, c2] = activeMediaAccents;
      } else {
        [c1, c2] = ["#38bdf8", "#0284c7"];
      }
    } else if (activeBrief === "notif") {
      if (notificationInbox.length > 0) {
        const spec = getNotificationBrandSpec(
          notificationInbox[0].app,
          notificationInbox[0].title,
          notificationInbox[0].body,
          notificationInbox[0].aumid
        );
        c1 = spec.color;
        c2 = spec.color;
        els.stage.style.setProperty("--notif-brand-color", spec.color);
      } else {
        [c1, c2] = ["#38bdf8", "#0284c7"];
        els.stage.style.setProperty("--notif-brand-color", "#38bdf8");
      }
    } else {
      [c1, c2] = STATE_ILLUM_PALETTES[current] || STATE_ILLUM_PALETTES.idle;
    }

    els.stage.setAttribute("data-active-brief", activeBrief);
    els.stage.style.setProperty("--island-illum-1", c1);
    els.stage.style.setProperty("--island-illum-2", c2);

    const signature = `${activeBrief}:${c1}:${c2}`;
    if (signature !== lastIllumSignature) {
      lastIllumSignature = signature;
      if (animate) {
        clearTimeout(illumTransitionTimer);
        if (els.stage.classList.contains("is-illum-transitioning")) {
          els.stage.classList.remove("is-illum-transitioning");
          void els.stage.offsetWidth;
        }
        els.stage.classList.add("is-illum-transitioning");
        illumTransitionTimer = setTimeout(() => {
          illumTransitionTimer = null;
          els.stage?.classList.remove("is-illum-transitioning");
        }, 840);
      }
    }
  }

  function setActiveBrief(name, { syncView = true, animate = true } = {}) {
    if (!BRIEFS.includes(name)) return;
    activeBrief = name;

    if (els.stage) {
      els.stage.setAttribute("data-active-brief", activeBrief);
    }
    if (els.skinBadge) {
      els.skinBadge.setAttribute("data-active-brief", activeBrief);
    }

    if (els.briefAvatar) {
      els.briefAvatar.classList.toggle("is-active", activeBrief === "avatar");
      els.briefAvatar.setAttribute("aria-hidden", String(activeBrief !== "avatar"));
    }
    if (els.briefMedia) {
      els.briefMedia.classList.toggle("is-active", activeBrief === "media");
      els.briefMedia.setAttribute("aria-hidden", String(activeBrief !== "media"));
    }
    if (els.briefNotif) {
      els.briefNotif.classList.toggle("is-active", activeBrief === "notif");
      els.briefNotif.setAttribute("aria-hidden", String(activeBrief !== "notif"));
    }

    if (els.briefDots) {
      const dots = els.briefDots.querySelectorAll("[data-brief-dot]");
      dots.forEach((dot) => {
        const isSelected = dot.dataset.briefDot === activeBrief;
        dot.classList.toggle("is-active", isSelected);
        dot.setAttribute("aria-selected", String(isSelected));
      });
    }

    // Sync expanded view with active brief solo en navegación directa del usuario
    const lockNotifView = stageView === "notifs" && isTaskQuickInputActive();
    if (syncView && notchExpanded && !skinsCardOpen && !wasCollapsedBeforeMomentary && !lockNotifView) {
      setStageView(briefToStageView(activeBrief));
    }

    syncIslandIllumination({ animate });
    updateAllMarquees();
  }

  function stepBrief(direction) {
    const curIdx = BRIEFS.indexOf(activeBrief);
    const nextIdx = (curIdx + direction + BRIEFS.length) % BRIEFS.length;
    const next = BRIEFS[nextIdx];
    pinUserBrief(next);
    setActiveBrief(next);
  }

  function previewBrief(name, durationMs = 9000) {
    clearTimeout(briefPreviewTimer);
    const prevBrief = activeBrief;
    const shouldStayOnMedia = Boolean(activeMedia && activeMedia.playing && userPinnedBrief !== "avatar");
    const returnTarget = shouldStayOnMedia
      ? "media"
      : (prevBrief === name ? "avatar" : prevBrief);
    setActiveBrief(name, { syncView: false });
    briefPreviewTimer = setTimeout(() => {
      if (activeBrief === name) {
        const stillPlaying = Boolean(activeMedia && activeMedia.playing && userPinnedBrief !== "avatar");
        const nextTarget = stillPlaying ? "media" : returnTarget;
        setActiveBrief(nextTarget, { syncView: false });
      }
    }, durationMs);
  }

  function stripNotificationUrls(text) {
    let s = String(text ?? "");
    if (!s) return "";
    s = s
      .replace(/\(\s*(?:https?:\/\/|file:\/\/\/|www\.)[^\s)]+\s*\)/gi, " ")
      .replace(/\[\s*(?:https?:\/\/|file:\/\/\/|www\.)[^\s\]]+\s*\]/gi, " ")
      .replace(/(^|[^A-Za-z0-9_])(?:https?:\/\/|file:\/\/\/|www\.)\S+/gi, "$1")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/(?:[ \t]*[·•][ \t]*){2,}/g, " · ")
      .replace(/(?:[ \t]*[—–][ \t]*){2,}/g, " — ")
      .replace(/^[ \t]*(?:[·•—–|:,]|-(?!\d))+[ \t]*/g, "")
      .replace(/[ \t]*[:|·•—–,-]+[ \t]*$/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s*\n\s*\n+/g, "\n")
      .trim();
    return s;
  }

  function renderNotifBrief() {
    if (!els.briefNotif) return;
    const count = notificationInbox.length;
    let singleLine;
    if (count === 0) {
      singleLine = "Notificaciones · Al día";
      if (els.briefNotifTitle) {
        els.briefNotifTitle.textContent = singleLine;
        els.briefNotifTitle.setAttribute("data-raw-text", singleLine);
      }
      if (els.briefNotifSubtitle) {
        els.briefNotifSubtitle.textContent = "";
        els.briefNotifSubtitle.hidden = true;
      }
      if (els.briefNotifDot) {
        els.briefNotifDot.classList.remove("has-unread");
        els.briefNotifDot.removeAttribute("data-count");
      }
      els.briefNotif.removeAttribute("data-unread");
      els.briefNotif.removeAttribute("data-count");
      if (els.briefNotifBrand) {
        els.briefNotifBrand.innerHTML = "";
        els.briefNotifBrand.hidden = true;
        els.briefNotifBrand.removeAttribute("data-brand");
        els.briefNotifBrand.style.removeProperty("--brand-color");
      }
      if (els.briefNotifEmoji) {
        els.briefNotifEmoji.textContent = "🔔";
        els.briefNotifEmoji.hidden = true;
      }
      if (els.briefNotifIcon) {
        els.briefNotifIcon.classList.remove("has-emoji", "has-brand");
        els.briefNotifIcon.removeAttribute("data-brand");
        els.briefNotifIcon.style.removeProperty("--brand-color");
      }
      if (els.stage) els.stage.style.removeProperty("--notif-brand-color");
      els.briefNotif.style.removeProperty("--notif-brand-color");
    } else {
      const latest = notificationInbox[0];
      const spec = getNotificationBrandSpec(
        latest.app,
        latest.detectTitle || latest.title,
        latest.detectBody || latest.body,
        latest.aumid
      );
      const app = String(latest.app || "Notificación").trim();
      const rawTitle = stripNotificationUrls(latest.title || "");
      const body = stripNotificationUrls(latest.body || "");
      const dedupTitle = rawTitle && rawTitle.toLowerCase() !== app.toLowerCase() ? rawTitle : "";
      singleLine = `${app} · ${dedupTitle || body || "Nueva notificación"}`;
      if (els.briefNotifTitle) {
        els.briefNotifTitle.textContent = singleLine;
        els.briefNotifTitle.setAttribute("data-raw-text", singleLine);
      }
      if (els.briefNotifSubtitle) {
        els.briefNotifSubtitle.textContent = "";
        els.briefNotifSubtitle.hidden = true;
      }
      if (els.briefNotifDot) {
        els.briefNotifDot.classList.add("has-unread");
        els.briefNotifDot.setAttribute("data-count", String(count));
      }
      els.briefNotif.setAttribute("data-unread", "true");
      els.briefNotif.setAttribute("data-count", String(count));
      if (els.briefNotifBrand) {
        els.briefNotifBrand.innerHTML = spec.svg;
        els.briefNotifBrand.dataset.brand = spec.brand;
        els.briefNotifBrand.style.setProperty("--brand-color", spec.color || "#38bdf8");
        els.briefNotifBrand.hidden = false;
      }
      if (els.briefNotifEmoji) {
        els.briefNotifEmoji.textContent = spec.emoji;
        els.briefNotifEmoji.hidden = true;
      }
      if (els.briefNotifIcon) {
        els.briefNotifIcon.dataset.brand = spec.brand;
        els.briefNotifIcon.style.setProperty("--brand-color", spec.color || "#38bdf8");
        els.briefNotifIcon.classList.remove("has-emoji");
        els.briefNotifIcon.classList.add("has-brand");
      }
      if (els.stage) els.stage.style.setProperty("--notif-brand-color", spec.color);
      els.briefNotif.style.setProperty("--notif-brand-color", spec.color);
    }
    if (els.notifCountBadge) {
      els.notifCountBadge.textContent = String(count);
      els.notifCountBadge.hidden = count === 0;
    }
    if (activeBrief === "notif") {
      syncIslandIllumination({ animate: true });
    }
    requestAnimationFrame(() => {
      if (els.briefNotifTitle) {
        checkAndApplyMarquee(els.briefNotifTitle, { marquee360: true, text: singleLine });
      }
    });
  }

  function createOrUpdateNotifCard(existingCard, notif, pos, idx, visibleCount, isStacked, dir) {
    let card = existingCard;
    const idStr = String(notif.id);
    const spec = getNotificationBrandSpec(
      notif.app,
      notif.detectTitle || notif.title,
      notif.detectBody || notif.body,
      notif.aumid
    );
    const isRadar = isRadarNotificationItem(notif);
    const appName = stripNotificationUrls(notif.app || "Sistema") || "Sistema";
    const titleStr = stripNotificationUrls(notif.title || "");
    const effectiveTitle = titleStr && titleStr.toLowerCase() !== appName.toLowerCase() ? titleStr : "";
    const bodyStr = stripNotificationUrls(notif.body || "");
    const receivedAtMs = resolveNotifReceivedAtMs(notif);
    const todayDateKey = getLocalDateKey(Date.now());
    const pastDay = isPastDayNotif(notif, todayDateKey);
    const staleBadgeText = pastDay ? `No vista · ${formatPastDayLabel(receivedAtMs)}` : "";
    const timeStr = formatNotifTime(receivedAtMs);
    const brandStr = String(spec.brand || "system");
    const colorStr = String(spec.color || "#38bdf8");

    const freeGameStoreHost = isRadar && isFreeGamesCategory(notif?.category) ? extractAllowedStoreHost(notif?.url) : "";
    const showFreeGameOpenBtn = Boolean(freeGameStoreHost);
    const freeGameBtnText = showFreeGameOpenBtn ? `Abrir en ${freeGameStoreHost}` : "Abrir";
    let headEl;
    let appMetaEl;
    let brandEl;
    let appEl;
    let staleBadgeEl;
    let timeEl;
    let headDismissBtn;
    let contentEl;
    let titleEl;
    let bodyEl;
    let actionsEl;
    let openBtn;
    let dismissBtn;

    if (!card) {
      card = document.createElement("div");
      card.className = pastDay ? "notif-item is-past-day" : "notif-item";
      setAttrIfChanged(card, "data-notif-id", idStr);
      setAttrIfChanged(card, "data-is-radar", isRadar ? "true" : null);
      setAttrIfChanged(card, "data-free-game", showFreeGameOpenBtn ? "true" : null);
      card.style?.setProperty?.("--brand-color", colorStr);

      headEl = document.createElement("div");
      headEl.className = "notif-item__head";

      appMetaEl = document.createElement("div");
      appMetaEl.className = "notif-item__app-meta";

      brandEl = document.createElement("span");
      brandEl.className = "notif-item__brand notif-brand-icon";
      brandEl.setAttribute("aria-hidden", "true");
      setAttrIfChanged(brandEl, "data-brand", brandStr);
      brandEl.style?.setProperty?.("--brand-color", colorStr);
      brandEl.innerHTML = spec.svg;

      appEl = document.createElement("span");
      appEl.className = "notif-item__app";
      appEl.textContent = appName;

      appMetaEl.appendChild(brandEl);
      appMetaEl.appendChild(appEl);
      if (pastDay) {
        staleBadgeEl = document.createElement("span");
        staleBadgeEl.className = "notif-item__stale-badge";
        staleBadgeEl.textContent = staleBadgeText;
        appMetaEl.appendChild(staleBadgeEl);
      }

      timeEl = document.createElement("span");
      timeEl.className = "notif-item__time";
      timeEl.textContent = timeStr;

      const closeIconSvg = window.MEKA_ICONS?.UI_ICONS?.close;

      headDismissBtn = document.createElement("button");
      headDismissBtn.type = "button";
      headDismissBtn.className = "notif-card__item-dismiss stack-card__dismiss-btn";
      setAttrIfChanged(headDismissBtn, "data-action", "dismiss");
      setAttrIfChanged(headDismissBtn, "data-id", idStr);
      headDismissBtn.title = "Eliminar";
      headDismissBtn.setAttribute("aria-label", "Eliminar");
      if (closeIconSvg) {
        headDismissBtn.innerHTML = closeIconSvg;
      } else {
        headDismissBtn.textContent = "✕";
      }
      headDismissBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        ev?.preventDefault?.();
        const rawId = Number(getAttrOrDataset(headDismissBtn, "data-id"));
        if (Number.isFinite(rawId)) dismissNotification(rawId);
      });

      headEl.appendChild(appMetaEl);
      headEl.appendChild(timeEl);
      headEl.appendChild(headDismissBtn);

      contentEl = document.createElement("div");
      contentEl.className = "notif-item__content";
      if (effectiveTitle) {
        titleEl = document.createElement("strong");
        titleEl.className = "notif-item__title";
        titleEl.textContent = effectiveTitle;
        contentEl.appendChild(titleEl);
      }
      if (bodyStr) {
        bodyEl = document.createElement("p");
        bodyEl.className = "notif-item__body";
        bodyEl.textContent = bodyStr;
        contentEl.appendChild(bodyEl);
      }

      actionsEl = document.createElement("div");
      actionsEl.className = "notif-item__actions";
      actionsEl.hidden = isRadar && !showFreeGameOpenBtn;

      openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "notif-btn notif-btn--open";
      setAttrIfChanged(openBtn, "data-action", "open");
      setAttrIfChanged(openBtn, "data-id", idStr);
      openBtn.title = showFreeGameOpenBtn ? freeGameBtnText : "Abrir aplicación";
      openBtn.textContent = freeGameBtnText;
      openBtn.hidden = isRadar && !showFreeGameOpenBtn;
      openBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        const rawId = Number(getAttrOrDataset(openBtn, "data-id"));
        if (Number.isFinite(rawId)) openNotification(rawId);
      });

      dismissBtn = document.createElement("button");
      dismissBtn.type = "button";
      dismissBtn.className = "notif-btn notif-btn--dismiss";
      setAttrIfChanged(dismissBtn, "data-action", "dismiss");
      setAttrIfChanged(dismissBtn, "data-id", idStr);
      dismissBtn.title = "Marcar como vista";
      dismissBtn.hidden = true;
      if (closeIconSvg) {
        dismissBtn.innerHTML = closeIconSvg;
      } else {
        dismissBtn.textContent = "✕";
      }
      dismissBtn.addEventListener("click", (ev) => {
        ev?.stopPropagation?.();
        const rawId = Number(getAttrOrDataset(dismissBtn, "data-id"));
        if (Number.isFinite(rawId)) dismissNotification(rawId);
      });

      actionsEl.appendChild(openBtn);
      actionsEl.appendChild(dismissBtn);

      card.appendChild(headEl);
      card.appendChild(contentEl);
      card.appendChild(actionsEl);
    } else {
      headEl = card.querySelector?.(".notif-item__head") || card.children?.[0];
      appMetaEl = headEl?.querySelector?.(".notif-item__app-meta") || headEl?.children?.[0];
      brandEl = appMetaEl?.querySelector?.(".notif-item__brand") || appMetaEl?.children?.[0];
      appEl = appMetaEl?.querySelector?.(".notif-item__app") || appMetaEl?.children?.[1];
      staleBadgeEl = appMetaEl?.querySelector?.(".notif-item__stale-badge") ||
        Array.from(appMetaEl?.children || []).find((ch) => ch.classList?.contains?.("notif-item__stale-badge")) ||
        null;
      timeEl = headEl?.querySelector?.(".notif-item__time") || headEl?.children?.[1];
      headDismissBtn = headEl?.querySelector?.(".notif-card__item-dismiss") || headEl?.children?.[2];
      contentEl = card.querySelector?.(".notif-item__content") || card.children?.[1];
      titleEl = contentEl?.querySelector?.(".notif-item__title") ||
        Array.from(contentEl?.children || []).find((ch) => ch.classList?.contains?.("notif-item__title")) || null;
      bodyEl = contentEl?.querySelector?.(".notif-item__body") ||
        Array.from(contentEl?.children || []).find((ch) => ch.classList?.contains?.("notif-item__body")) || null;
      actionsEl = card.querySelector?.(".notif-item__actions") || card.children?.[2];
      openBtn = actionsEl?.querySelector?.(".notif-btn--open") || actionsEl?.children?.[0];
      dismissBtn = actionsEl?.querySelector?.(".notif-btn--dismiss") || actionsEl?.children?.[1];

      card.classList?.toggle?.("is-past-day", pastDay);
      setAttrIfChanged(card, "data-notif-id", idStr);
      setAttrIfChanged(card, "data-is-radar", isRadar ? "true" : null);
      setAttrIfChanged(card, "data-free-game", showFreeGameOpenBtn ? "true" : null);
      if (card.style?.getPropertyValue?.("--brand-color") !== colorStr) {
        card.style?.setProperty?.("--brand-color", colorStr);
      }

      if (brandEl) {
        const prevBrand = getAttrOrDataset(brandEl, "data-brand");
        if (prevBrand !== brandStr) {
          setAttrIfChanged(brandEl, "data-brand", brandStr);
          if (brandEl.innerHTML !== spec.svg) {
            brandEl.innerHTML = spec.svg;
          }
        }
        if (brandEl.style?.getPropertyValue?.("--brand-color") !== colorStr) {
          brandEl.style?.setProperty?.("--brand-color", colorStr);
        }
      }
      if (appEl) setTextIfChanged(appEl, appName);
      if (appMetaEl) {
        if (pastDay) {
          if (!staleBadgeEl) {
            staleBadgeEl = document.createElement("span");
            staleBadgeEl.className = "notif-item__stale-badge";
            staleBadgeEl.textContent = staleBadgeText;
            appMetaEl.appendChild?.(staleBadgeEl);
          } else {
            setTextIfChanged(staleBadgeEl, staleBadgeText);
          }
        } else if (staleBadgeEl) {
          removeChildNode(appMetaEl, staleBadgeEl);
        }
      }
      if (timeEl) setTextIfChanged(timeEl, timeStr);
      if (headDismissBtn) setAttrIfChanged(headDismissBtn, "data-id", idStr);

      if (contentEl) {
        if (effectiveTitle) {
          if (!titleEl) {
            titleEl = document.createElement("strong");
            titleEl.className = "notif-item__title";
            titleEl.textContent = effectiveTitle;
            if (typeof contentEl.insertBefore === "function") {
              contentEl.insertBefore(titleEl, bodyEl || null);
            } else {
              contentEl.appendChild?.(titleEl);
            }
          } else {
            setTextIfChanged(titleEl, effectiveTitle);
          }
        } else if (titleEl) {
          removeChildNode(contentEl, titleEl);
        }

        if (bodyStr) {
          if (!bodyEl) {
            bodyEl = document.createElement("p");
            bodyEl.className = "notif-item__body";
            bodyEl.textContent = bodyStr;
            contentEl.appendChild?.(bodyEl);
          } else {
            setTextIfChanged(bodyEl, bodyStr);
          }
        } else if (bodyEl) {
          removeChildNode(contentEl, bodyEl);
        }
      }

      if (actionsEl) {
        actionsEl.hidden = isRadar && !showFreeGameOpenBtn;
      }
      if (openBtn) {
        setAttrIfChanged(openBtn, "data-id", idStr);
        openBtn.hidden = isRadar && !showFreeGameOpenBtn;
        openBtn.title = showFreeGameOpenBtn ? freeGameBtnText : "Abrir aplicación";
        setTextIfChanged(openBtn, freeGameBtnText);
      }
      if (dismissBtn) {
        setAttrIfChanged(dismissBtn, "data-id", idStr);
        dismissBtn.hidden = true;
      }
    }

    applyStackPositionAndGlide(card, pos, idx, visibleCount, isStacked, dir);
    return card;
  }

  function isRadarNotificationItem(item) {
    return Boolean(item && (item.isRadar || item.aumid === "meka.radar.novedades"));
  }

  function normalizeNotifSection(section) {
    const v = String(section || "").trim().toLowerCase();
    if (v === "tasks" || v === "pendientes") return "tasks";
    if (v === "radar") return "radar";
    return "system";
  }

  function getDisplayedNotifInbox() {
    if (notifSection === "tasks") return [];
    const baseList = notifSection === "radar"
      ? notificationInbox.filter((n) => isRadarNotificationItem(n))
      : notificationInbox.filter((n) => !isRadarNotificationItem(n));
    return sortNotifItemsByRecency(baseList);
  }

  function triggerNotifSectionTransition() {
    const scrollEl = els.notifScrollArea || $("notifScrollArea");
    if (!scrollEl || !scrollEl.classList) return;
    if (notifSectionSwitchTimer) {
      clearTimeout(notifSectionSwitchTimer);
      notifSectionSwitchTimer = null;
    }
    const hadClass = Boolean(scrollEl.classList.contains?.("is-switching"));
    const applyClass = () => {
      scrollEl.classList?.add?.("is-switching");
      notifSectionSwitchTimer = setTimeout(() => {
        notifSectionSwitchTimer = null;
        scrollEl.classList?.remove?.("is-switching");
        if (notchExpanded) syncVisibleStacks();
      }, 220);
    };
    if (hadClass) {
      scrollEl.classList.remove("is-switching");
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => applyClass());
      } else {
        applyClass();
      }
    } else {
      applyClass();
    }
  }

  function syncNotifSectionUI() {
    const isRadar = notifSection === "radar";
    const isTasks = notifSection === "tasks";
    const isSystem = notifSection === "system";
    const card = els.stageNotifCard || $("stageNotifCard");
    if (card) {
      if (card.dataset) card.dataset.notifSection = notifSection;
      setAttrIfChanged(card, "data-notif-section", notifSection);
    }
    const sysBtn = els.notifSystemBtn || $("notifSystemBtn");
    if (sysBtn) {
      sysBtn.classList?.toggle?.("is-active", isSystem);
      setAttrIfChanged(sysBtn, "aria-pressed", String(isSystem));
    }
    const radarBtn = els.notifRadarBtn || $("notifRadarBtn");
    if (radarBtn) {
      radarBtn.classList?.toggle?.("is-active", isRadar);
      setAttrIfChanged(radarBtn, "aria-pressed", String(isRadar));
    }
    const tasksBtn = els.proactiveAskBtn || $("proactiveAskBtn");
    if (tasksBtn) {
      tasksBtn.classList?.toggle?.("is-active", isTasks);
      setAttrIfChanged(tasksBtn, "aria-pressed", String(isTasks));
    }
    const radarBar = els.radarInboxBar || $("radarInboxBar");
    if (radarBar) {
      radarBar.hidden = !isRadar;
    }
    const quickForm = els.taskQuickForm || $("taskQuickForm");
    if (quickForm) {
      quickForm.hidden = !isTasks;
    }
    const tasksSec = els.proactiveTasksSection || $("proactiveTasksSection");
    if (tasksSec) {
      tasksSec.hidden = !isTasks;
    }
    const listEl = els.stageNotifList || $("stageNotifList");
    if (listEl) {
      listEl.hidden = isTasks;
    }
    const briefHeader = els.notifBriefHeader || $("notifBriefHeader");
    if (briefHeader && isTasks) {
      briefHeader.hidden = true;
    }
  }

  function setNotifSection(nextSection, { animate = true, switchToNotifs = false, refresh = true } = {}) {
    const normalized = normalizeNotifSection(nextSection);
    const changed = normalized !== notifSection;
    notifSection = normalized;
    notifStackIndex = 0;

    if (switchToNotifs) {
      exitCompactNotifState();
      if (!notchExpanded) {
        setNotchExpanded(true, { view: "notifs", silent: true });
      } else {
        setStageView("notifs");
      }
    }

    syncNotifSectionUI();
    renderPendingTasks();
    renderNotifInbox();
    syncVisibleStacks();

    if (animate && changed) {
      triggerNotifSectionTransition();
    }

    if (refresh && notifSection === "tasks") {
      void refreshProactiveTasks();
    }

    requestExpandedHeightUpdate();
    return notifSection;
  }

  function setRadarFilterOnly(enabled, { switchToNotifs = false } = {}) {
    return setNotifSection(enabled ? "radar" : "system", { animate: true, switchToNotifs });
  }

  function createOrUpdateNotifDivider(existingEl, kind, labelText, isHidden) {
    const divider = existingEl || document.createElement("div");
    divider.className = "notif-day-divider";
    setAttrIfChanged(divider, "role", "separator");
    setAttrIfChanged(divider, "data-notif-divider", kind);
    setTextIfChanged(divider, labelText);
    divider.hidden = Boolean(isHidden);
    return divider;
  }

  function renderNotifInbox({ dir = null } = {}) {
    syncNotifSectionUI();
    const isTasks = notifSection === "tasks";
    const isRadar = notifSection === "radar";
    const totalCount = notificationInbox.length;
    const displayedInbox = getDisplayedNotifInbox();
    const count = displayedInbox.length;

    if (els.notifCountBadge) {
      setTextIfChanged(els.notifCountBadge, String(totalCount));
      els.notifCountBadge.hidden = totalCount === 0;
    }
    if (els.notifClearAllBtn) {
      els.notifClearAllBtn.hidden = totalCount === 0 || isTasks;
    }

    const notifBriefHeader = els.notifBriefHeader || $("notifBriefHeader");
    const notifStackCounter = els.notifStackCounter || $("notifStackCounter");
    const notifStackModeBtn = els.notifStackModeBtn || $("notifStackModeBtn");
    const listEl = els.stageNotifList || $("stageNotifList");

    if (isTasks) {
      if (els.stageNotifEmpty) els.stageNotifEmpty.hidden = true;
      if (notifBriefHeader) notifBriefHeader.hidden = true;
      if (listEl) listEl.hidden = true;
      requestExpandedHeightUpdate();
      return;
    }

    if (els.stageNotifEmpty) {
      const emptyTextEl = els.stageNotifEmpty.querySelector?.(".notif-empty__text") ||
        els.stageNotifEmpty.children?.[1] ||
        null;
      if (emptyTextEl) {
        setTextIfChanged(
          emptyTextEl,
          isRadar
            ? "Sin novedades recientes en el Radar · Usa el acceso directo para abrir el Roadmap"
            : "Sin notificaciones pendientes"
        );
      }
      els.stageNotifEmpty.hidden = count > 0;
    }

    if (!listEl) return;
    listEl.hidden = false;

    const inboxIdSet = new Set(displayedInbox.map((n) => String(n.id)));
    const existingMap = new Map();
    const existingDividerMap = new Map();
    const dismissingIds = new Set();
    const dismissingPreserveSet = new Set();

    for (const child of Array.from(listEl.children || [])) {
      const dividerKind = getAttrOrDataset(child, "data-notif-divider");
      if (dividerKind) {
        existingDividerMap.set(dividerKind, child);
        continue;
      }
      const nid = getAttrOrDataset(child, "data-notif-id");
      if (!nid) continue;
      if (child.classList?.contains?.("is-dismissing")) {
        if (inboxIdSet.has(nid)) {
          dismissingIds.add(Number(nid));
          dismissingPreserveSet.add(child);
        }
      } else {
        existingMap.set(nid, child);
      }
    }

    if (count === 0 && dismissingPreserveSet.size === 0) {
      notifStackIndex = 0;
      notifStackExpandedAll = false;
      listEl.classList.remove("is-stacked");
      listEl.removeAttribute("tabindex");
      clearStackContainer(listEl);
      if (notifBriefHeader) notifBriefHeader.hidden = true;
      if (notifStackCounter) setTextIfChanged(notifStackCounter, "1/1");
      if (notifStackModeBtn) {
        setTextIfChanged(notifStackModeBtn, "Ver todas");
        setAttrIfChanged(notifStackModeBtn, "aria-pressed", "false");
      }
      requestExpandedHeightUpdate();
      return;
    }

    const visibleNotifs = displayedInbox.filter((n) => !dismissingIds.has(Number(n.id)));
    const visibleCount = visibleNotifs.length;
    if (visibleCount <= 1) {
      notifStackIndex = 0;
      notifStackExpandedAll = false;
    } else {
      notifStackIndex = Math.max(0, Math.min(notifStackIndex, visibleCount - 1));
    }

    const isStacked = !notifStackExpandedAll && visibleCount > 1;
    listEl.classList.toggle("is-stacked", isStacked);
    if (isStacked) {
      setAttrIfChanged(listEl, "tabindex", "0");
    } else {
      setAttrIfChanged(listEl, "tabindex", null);
    }

    if (notifBriefHeader) {
      notifBriefHeader.hidden = visibleCount <= 1;
    }
    if (notifStackCounter) {
      const counterStr = visibleCount > 0
        ? (isStacked ? `${notifStackIndex + 1}/${visibleCount}` : `${visibleCount}/${visibleCount}`)
        : "0/0";
      setTextIfChanged(notifStackCounter, counterStr);
    }
    if (notifStackModeBtn) {
      setTextIfChanged(notifStackModeBtn, notifStackExpandedAll ? "Apilar" : "Ver todas");
      setAttrIfChanged(notifStackModeBtn, "aria-pressed", String(notifStackExpandedAll));
    }

    const todayDateKey = getLocalDateKey(Date.now());
    const hasTodayItems = visibleNotifs.some((n) => !isPastDayNotif(n, todayDateKey));
    const hasPastDayItems = visibleNotifs.some((n) => isPastDayNotif(n, todayDateKey));
    const orderedNodes = [];
    let insertedTodayDivider = false;
    let insertedPastDivider = false;

    visibleNotifs.forEach((notif, idx) => {
      const past = isPastDayNotif(notif, todayDateKey);
      if (!past && hasTodayItems && hasPastDayItems && !insertedTodayDivider) {
        insertedTodayDivider = true;
        orderedNodes.push(
          createOrUpdateNotifDivider(
            existingDividerMap.get("today") || null,
            "today",
            "Hoy · Esta sesión",
            isStacked
          )
        );
      }
      if (past && hasPastDayItems && !insertedPastDivider) {
        insertedPastDivider = true;
        orderedNodes.push(
          createOrUpdateNotifDivider(
            existingDividerMap.get("past") || null,
            "past",
            "Días anteriores · No vistas",
            isStacked
          )
        );
      }
      const pos = isStacked ? ((idx - notifStackIndex + visibleCount) % visibleCount) : 0;
      const existing = existingMap.get(String(notif.id)) || null;
      orderedNodes.push(createOrUpdateNotifCard(existing, notif, pos, idx, visibleCount, isStacked, dir));
    });

    reconcileStackOrder(listEl, orderedNodes, dismissingPreserveSet);

    if (isStacked) {
      setAttrIfChanged(listEl, "data-stack-count", String(visibleCount));
      syncStackContainerHeight(listEl, 64);
    } else {
      setAttrIfChanged(listEl, "data-stack-count", null);
      listEl.style?.removeProperty?.("--stack-card-h");
      requestExpandedHeightUpdate();
    }
  }

  function setNotifStackIndex(nextIdx, dir = null) {
    const len = getDisplayedNotifInbox().length;
    if (len === 0) {
      notifStackIndex = 0;
      return 0;
    }
    const prev = notifStackIndex;
    const numeric = Number(nextIdx);
    const target = Number.isFinite(numeric) ? ((Math.trunc(numeric) % len) + len) % len : 0;
    notifStackIndex = target;
    const resolvedDir = dir || (target !== prev ? (target > prev ? "next" : "prev") : null);
    renderNotifInbox({ dir: resolvedDir });
    return notifStackIndex;
  }

  function sendNotificationAction(id, action) {
    if (id == null) return;
    const numId = Number(id);
    logActivity("notification.action", `${action}:${numId}`);
    if (core.connected) {
      core.send({ type: "user.notification", data: { id: numId, action } });
      return;
    }
    const cfg = coreHttpConfig();
    if (!cfg) return;
    fetch(`${cfg.baseUrl}/v1/system/notifications/${encodeURIComponent(numId)}`, {
      method: "POST",
      headers: { ...cfg.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch((err) => reportCoreFetchError(`/v1/system/notifications/${numId}`, err));
  }

  function openNotification(id) {
    if (id == null) return;
    const numId = Number(id);
    const item = notificationInbox.find((n) => n.id === numId);
    if (isRadarNotificationItem(item)) {
      if (isFreeGamesCategory(item.category) && extractAllowedStoreHost(item.url)) {
        void openRadarUrl(item.url, { category: item.category });
        return;
      }
      setNotifSection("radar", { switchToNotifs: true });
      return;
    }
    sendNotificationAction(id, "open");
  }

  function dismissNotification(id) {
    if (id == null) return;
    const numId = Number(id);
    const item = notificationInbox.find((n) => n.id === numId);
    if (isRadarNotificationItem(item)) {
      markRadarItemDismissed(item);
    } else if (numId >= 0) {
      sendNotificationAction(numId, "dismiss");
    }

    let itemEl = null;
    if (els.stageNotifList) {
      for (const child of Array.from(els.stageNotifList.children || [])) {
        if (getAttrOrDataset(child, "data-notif-id") === String(numId)) {
          itemEl = child;
          break;
        }
      }
    }
    if (itemEl && !itemEl.classList?.contains?.("is-dismissing")) {
      itemEl.classList?.add?.("is-dismissing");
      setTimeout(() => {
        onNotificationRemoved({ id: numId });
      }, 300);
    } else {
      onNotificationRemoved({ id: numId });
    }
  }

  function clearAllNotifications() {
    if (notificationInbox.length === 0) return;
    const keepNotifViewAtStart = stageView === "notifs" && isTaskQuickInputActive();
    const itemsSnapshot = notificationInbox.slice();
    for (const item of itemsSnapshot) {
      if (isRadarNotificationItem(item)) {
        markRadarItemDismissed(item);
      } else if (Number(item?.id) >= 0) {
        sendNotificationAction(item.id, "dismiss");
      }
    }
    if (els.stageNotifList) {
      for (const item of Array.from(els.stageNotifList.children || [])) {
        item.classList?.add?.("is-dismissing");
      }
    }
    setTimeout(() => {
      notificationInbox.length = 0;
      notifStackIndex = 0;
      notifStackExpandedAll = false;
      renderNotifBrief();
      renderNotifInbox();
      if (activeBrief === "notif") {
        clearTimeout(briefPreviewTimer);
        setActiveBrief("avatar", {
          syncView: !(keepNotifViewAtStart || (stageView === "notifs" && isTaskQuickInputActive())),
        });
      }
    }, 320);
  }

  function onNotification(notif) {
    if (!notif || notif.id == null) return;
    const id = Number(notif.id);
    seenNotificationIds.add(id);
    const idx = notificationInbox.findIndex((n) => n.id === id);
    if (idx !== -1) {
      notificationInbox.splice(idx, 1);
    }
    const cleanTitle = stripNotificationUrls(notif.title || "");
    const cleanBody = stripNotificationUrls(notif.body || "");
    const receivedAt = resolveNotifReceivedAtMs(notif, Date.now());
    notificationInbox.unshift({
      id,
      app: notif.app || "Sistema",
      aumid: notif.aumid || notif.app_id || "",
      title: cleanTitle,
      body: cleanBody,
      time: receivedAt / 1000,
      receivedAt,
    });
    notifStackIndex = 0;
    renderNotifBrief();
    renderNotifInbox();

    // Living avatar alert reaction with squash & stretch + iluminación de marca en Dynamic Island
    triggerSquashAndStretch();
    const spec = getNotificationBrandSpec(notif.app, notif.title, notif.body, notif.aumid || notif.app_id);
    const notifApp = window.MEKA_ICONS?.cleanWindowsProcessLabel?.(notif.app) || String(notif.app || "Notificación").trim();
    triggerTransientAvatarReaction({ actionText: notifApp, mood: "surprise", durationMs: 4800 });

    if (spec.brand === "battery" || spec.brand === "battery_low") {
      const batParticle = spec.brand === "battery_low" ? "batteryLow" : "battery";
      spawnParticles(batParticle, 4);
      spawnMiniParticles(batParticle, 2);
    } else if (spec?.svg) {
      spawnParticles({ key: spec.brand, svg: spec.svg, color: spec.color }, 3);
      spawnMiniParticles({ key: spec.brand, svg: spec.svg, color: spec.color }, 2);
    }

    // Separación estricta de canales: las notificaciones externas NO se copian a #agentMessageStack.
    if (!isRadarNotificationItem(notif)) {
      const burstNow = Date.now();
      recentNonRadarNotifTimes.push(burstNow);
      while (recentNonRadarNotifTimes.length > 0 && burstNow - recentNonRadarNotifTimes[0] > 45_000) {
        recentNonRadarNotifTimes.shift();
      }
      if (recentNonRadarNotifTimes.length >= 3) {
        const nonRadarInboxCount = notificationInbox.filter((n) => !isRadarNotificationItem(n)).length;
        triggerSituationalProactivity("notif_burst", {
          count: Math.max(nonRadarInboxCount, recentNonRadarNotifTimes.length),
          burstCount: recentNonRadarNotifTimes.length,
        });
      }
    }

    previewBrief("notif", 9000);

    const notifTime = typeof notif.time === "number" ? notif.time : Date.now() / 1000;
    if (canActivateCompactNotif()) {
      showCompactNotification({
        id,
        isRadar: false,
        url: "",
        appLabel: notifApp,
        title: cleanTitle,
        body: cleanBody,
        time: notifTime,
        brand: String(spec.brand || "system"),
        svg: String(spec.svg || ""),
        color: String(spec.color || "#38bdf8"),
        mood: agentWorking ? "working" : "happy",
      });
    } else if (!notchExpanded) {
      triggerIslandSubtlePulse("surprise", notifApp, {
        pulseKey: "notif",
        brandColor: spec.color,
        iconSvg: spec.svg || "",
        particleKind: spec.svg ? { key: spec.brand, svg: spec.svg, color: spec.color } : null,
      });
    }
    syncIslandIllumination({ animate: true });
  }

  function onNotificationRemoved(data) {
    if (!data || data.id == null) return;
    const id = Number(data.id);
    const idx = notificationInbox.findIndex((n) => n.id === id);
    if (idx !== -1) {
      notificationInbox.splice(idx, 1);
    }
    if (notificationInbox.length <= 1) {
      notifStackIndex = 0;
    } else {
      notifStackIndex = Math.min(notifStackIndex, notificationInbox.length - 1);
    }
    renderNotifBrief();
    renderNotifInbox();
    if (notificationInbox.length === 0 && activeBrief === "notif") {
      clearTimeout(briefPreviewTimer);
      setActiveBrief("avatar", { syncView: !(stageView === "notifs" && isTaskQuickInputActive()) });
    }
  }

  let activeMedia = null;
  let mediaTicker = null;
  let hostVisible = typeof document !== "undefined" ? !document.hidden : true;
  let lastSystemSnapshotAt = 0;
  let activeMediaSyncedAt = 0;
  let activeMediaSyncedPos = 0;

  const ONE_UI_MEDIA_PALETTES = [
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

  function coreHttpEndpoint(path, wsUrlOverride, tokenOverride) {
    const cfg = coreHttpConfig(wsUrlOverride, tokenOverride);
    if (!cfg) {
      throw new Error("Invalid Core URL");
    }
    return { base: cfg.baseUrl, url: `${cfg.baseUrl}${path}`, headers: cfg.headers, token: cfg.token };
  }

  let activeCoverObjectUrl = null;
  let activeCoverResolveToken = 0;
  let mediaCoverRetryTimer = null;
  let activeCoverTrackKey = "";
  let activeCoverSourceKey = "";
  let activeCoverDisplayUrl = null;
  let activeCoverRetrySourceKey = "";

  function clearMediaCoverRetry() {
    if (mediaCoverRetryTimer) {
      clearTimeout(mediaCoverRetryTimer);
      mediaCoverRetryTimer = null;
    }
    activeCoverRetrySourceKey = "";
  }

  function revokeActiveCoverObjectUrl() {
    if (activeCoverObjectUrl) {
      try {
        URL.revokeObjectURL(activeCoverObjectUrl);
      } catch (_) {}
      activeCoverObjectUrl = null;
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
      activeMediaAccents = [c1, c2];
      for (const target of [els.stage, els.mediaWidget, els.briefMedia]) {
        if (!target) continue;
        target.style.setProperty("--media-accent", c1);
        target.style.setProperty("--media-accent-2", c2);
      }
      syncIslandIllumination({ animate: activeBrief === "media" });
    } catch {
      applyMediaPalette(fallbackTitle, fallbackArtist);
    }
  }

  function applyMediaCoverVisuals(coverUrl, { title = "", artist = "", playing = false } = {}) {
    const coverImgs = [els.mediaCoverImg, els.mediaCoverBackdropImg, els.briefMediaCover].filter(Boolean);
    const briefIcon = els.briefMediaIcon || $("briefMediaIcon");
    const discIcon = els.mediaDiscIcon || $("mediaDiscIcon");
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
      try { return coreHttpEndpoint("").base; } catch { return ""; }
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
          applyCoverAccentFromImage(img, title, artist);
        }
      };
      img.onerror = () => {
        img.hidden = true;
        img.removeAttribute("src");
        if (img === els.mediaCoverImg) {
          els.mediaArtworkWrap?.classList.remove("has-cover");
          if (discIcon) discIcon.hidden = false;
          applyMediaPalette(title, artist);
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
            applyCoverAccentFromImage(img, title, artist);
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
      try { return coreHttpEndpoint("").base; } catch { return ""; }
    })();

    if (typeof raw === "string" && raw.trim()) {
      const s = raw.trim();
      if (s.startsWith("data:") || s.startsWith("http://") || s.startsWith("https://") || s.startsWith("blob:")) {
        const isCoreArtwork = Boolean(coreBase && s.startsWith(`${coreBase}/v1/`));
        return { url: s, needsAuth: false, isCoreArtwork };
      }
      if (s.startsWith("/")) {
        try {
          const ep = coreHttpEndpoint(s);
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
        return resolveMediaCoverCandidate({ cover: urlVal });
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
        const ep = coreHttpEndpoint("/v1/system/media/artwork");
        return { url: ep.url, needsAuth: Boolean(ep.token), isCoreArtwork: true };
      } catch {
        return null;
      }
    }
    return null;
  }

  async function syncMediaCover(d, { title = "", artist = "", playing = false } = {}, attempt = 0) {
    if (!d || (!title && !playing && !d.artwork && !d.cover)) {
      clearMediaCoverRetry();
      activeCoverResolveToken++;
      activeCoverTrackKey = "";
      activeCoverSourceKey = "";
      activeCoverDisplayUrl = null;
      applyMediaCoverVisuals(null, { title, artist, playing });
      revokeActiveCoverObjectUrl();
      return;
    }

    const trackKey = mediaTrackKey(title, artist);
    if (trackKey !== activeCoverTrackKey) {
      clearMediaCoverRetry();
      activeCoverTrackKey = trackKey;
      activeCoverSourceKey = "";
      activeCoverDisplayUrl = null;
      applyMediaCoverVisuals(null, { title, artist, playing });
      revokeActiveCoverObjectUrl();
    }

    const candidate = resolveMediaCoverCandidate(d);
    if (!candidate) {
      clearMediaCoverRetry();
      activeCoverResolveToken++;
      activeCoverSourceKey = "";
      activeCoverDisplayUrl = null;
      applyMediaCoverVisuals(null, { title, artist, playing });
      revokeActiveCoverObjectUrl();
      return;
    }

    const sourceKey = `${trackKey}::${candidate.url}`;
    if (attempt === 0) {
      if (activeCoverSourceKey === sourceKey && activeCoverDisplayUrl) {
        applyMediaCoverVisuals(activeCoverDisplayUrl, { title, artist, playing });
        return;
      }
      if (activeCoverRetrySourceKey === sourceKey && mediaCoverRetryTimer) {
        return;
      }
      clearMediaCoverRetry();
    }

    const resolveId = ++activeCoverResolveToken;
    const coreBase = (() => {
      try { return coreHttpEndpoint("").base; } catch { return ""; }
    })();
    const isCoreUrl = Boolean(
      candidate.isCoreArtwork ||
      (coreBase && candidate.url.startsWith(`${coreBase}/v1/`))
    );

    if (!isCoreUrl && !candidate.needsAuth) {
      activeCoverSourceKey = sourceKey;
      activeCoverDisplayUrl = candidate.url;
      applyMediaCoverVisuals(candidate.url, { title, artist, playing });
      revokeActiveCoverObjectUrl();
      return;
    }

    const isSameActiveTrack = () =>
      Boolean(activeMedia) && mediaTrackKey(activeMedia.title, activeMedia.artist) === trackKey;
    const RETRY_DELAYS_MS = [900, 2200];

    const handleCoreMiss = async (networkFailure = false) => {
      if (resolveId !== activeCoverResolveToken || !isSameActiveTrack()) return;

      if (attempt < RETRY_DELAYS_MS.length) {
        activeCoverRetrySourceKey = sourceKey;
        mediaCoverRetryTimer = setTimeout(() => {
          mediaCoverRetryTimer = null;
          activeCoverRetrySourceKey = "";
          if (!isSameActiveTrack()) return;
          syncMediaCover(
            d,
            {
              title: activeMedia?.title ?? title,
              artist: activeMedia?.artist ?? artist,
              playing: Boolean(activeMedia?.playing),
            },
            attempt + 1
          );
        }, RETRY_DELAYS_MS[attempt]);
      }

      if (!activeCoverDisplayUrl && (attempt >= RETRY_DELAYS_MS.length || (networkFailure && !core.connected))) {
        applyMediaCoverVisuals(null, { title, artist, playing });
      }
    };

    try {
      const ep = coreHttpEndpoint("");
      let fetchUrl = candidate.url;
      if (isCoreUrl && !fetchUrl.includes("?")) {
        fetchUrl = `${fetchUrl}?t=${encodeURIComponent(trackKey)}_${attempt}`;
      }
      const res = await fetch(fetchUrl, { headers: ep.headers, mode: "cors", cache: "no-store" });
      if (resolveId !== activeCoverResolveToken) return;
      if (!res.ok) {
        await handleCoreMiss(false);
        return;
      }
      const blob = await res.blob();
      if (resolveId !== activeCoverResolveToken) return;
      if (!blob || blob.size === 0) {
        await handleCoreMiss(false);
        return;
      }
      clearMediaCoverRetry();
      const nextObjectUrl = URL.createObjectURL(blob);
      const prevObjectUrl = activeCoverObjectUrl;
      activeCoverObjectUrl = nextObjectUrl;
      activeCoverSourceKey = sourceKey;
      activeCoverDisplayUrl = nextObjectUrl;
      applyMediaCoverVisuals(nextObjectUrl, {
        title,
        artist,
        playing: Boolean(activeMedia?.playing ?? playing),
      });
      if (prevObjectUrl && prevObjectUrl !== nextObjectUrl) {
        try {
          URL.revokeObjectURL(prevObjectUrl);
        } catch (_) {}
      }
    } catch (err) {
      console.warn("[MEKA] No se pudo cargar la carátula multimedia:", err);
      if (resolveId === activeCoverResolveToken) {
        await handleCoreMiss(true);
      }
    }
  }

  function applyMediaPalette(title = "", artist = "") {
    const hasTrack = Boolean(title || artist);
    const key = `${title || ""}|${artist || ""}`;
    const palette = hasTrack
      ? ONE_UI_MEDIA_PALETTES[hashTrackKey(key) % ONE_UI_MEDIA_PALETTES.length]
      : ONE_UI_MEDIA_PALETTES[0];
    const [accent1, accent2] = palette;
    activeMediaAccents = [accent1, accent2];
    for (const target of [els.stage, els.mediaWidget, els.briefMedia]) {
      if (!target) continue;
      target.style.setProperty("--media-accent", accent1);
      target.style.setProperty("--media-accent-2", accent2);
    }
    syncIslandIllumination({ animate: activeBrief === "media" });
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }
  const fmtSec = formatTime;

  function syncMediaButtonIcon(playing) {
    if (!els.mediaPlayPause) return;
    els.mediaPlayPause.classList.toggle("is-playing", Boolean(playing));
    els.mediaPlayPause.dataset.playing = String(Boolean(playing));
    els.mediaPlayPause.setAttribute("aria-label", playing ? "Pausar" : "Reproducir");
    const icons = window.MEKA_ICONS?.UI_ICONS;
    const svg = playing ? icons?.pause : icons?.play;
    if (svg) {
      els.mediaPlayPause.innerHTML = svg;
    } else {
      els.mediaPlayPause.textContent = playing ? "⏸" : "▶";
    }
  }

  function syncMediaMuteIcon(muted) {
    const muteBtn = els.mediaMuteBtn || $("mediaMuteBtn");
    if (!muteBtn) return;
    const isMuted = Boolean(muted);
    muteBtn.setAttribute("aria-pressed", String(isMuted));
    muteBtn.classList.toggle("is-active", isMuted);
    muteBtn.setAttribute("title", isMuted ? "Reactivar audio (rueda ajusta volumen)" : "Silenciar audio (rueda ajusta volumen)");
    const icons = window.MEKA_ICONS?.UI_ICONS;
    const svg = isMuted ? icons?.volumeMuted : icons?.volumeOn;
    if (svg) {
      muteBtn.innerHTML = svg;
    }
  }

  function syncMediaSourceBadge(appName, title) {
    const iconWrap = els.mediaDeviceIcon || $("mediaDeviceIcon");
    const briefIcon = els.briefMediaIcon || $("briefMediaIcon");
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
        iconWrap.innerHTML = defaultHeadphonesSvg;
      }
      if (briefIcon) {
        briefIcon.style?.removeProperty?.("--brand-color");
        briefIcon.style?.removeProperty?.("color");
        briefIcon.innerHTML = defaultNoteSvg;
      }
      return null;
    }

    const spec = getNotificationBrandSpec(appName, title || "", "", "");
    if (spec?.svg) {
      if (iconWrap) {
        iconWrap.innerHTML = spec.svg;
        if (spec.color) {
          iconWrap.style?.setProperty?.("--brand-color", spec.color);
          iconWrap.style?.setProperty?.("color", spec.color);
        }
      }
      if (briefIcon) {
        briefIcon.innerHTML = spec.svg;
        if (spec.color) {
          briefIcon.style?.setProperty?.("--brand-color", spec.color);
          briefIcon.style?.setProperty?.("color", spec.color);
        }
      }
    }
    return spec;
  }

  function renderMediaProgress() {
    if (!activeMedia || !els.mediaWidget) return;
    const pos = activeMedia.position || 0;
    const dur = activeMedia.duration || 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
    const pctStr = `${pct.toFixed(2)}%`;
    const posStr = fmtSec(pos);
    const durStr = fmtSec(dur);
    const remStr = dur > 0 ? `-${fmtSec(Math.max(0, dur - pos))}` : durStr;
    if (els.mediaBarFill) els.mediaBarFill.style.inlineSize = pctStr;
    if (els.mediaProgressNative) els.mediaProgressNative.value = pct;
    els.mediaBar?.style.setProperty("--media-progress", pctStr);
    if (els.mediaTimeCurrent) els.mediaTimeCurrent.textContent = posStr;
    if (els.mediaTimeTotal) {
      els.mediaTimeTotal.textContent = (mediaShowRemaining && dur > 0) ? remStr : durStr;
      els.mediaTimeTotal.setAttribute("aria-pressed", String(mediaShowRemaining));
    }
    if (els.mediaTime) els.mediaTime.textContent = `${posStr} / ${durStr}`;
  }

  function syncMediaProgressFromAnchor() {
    if (activeMedia && activeMedia.playing && activeMediaSyncedAt > 0) {
      const elapsedSec = Math.max(0, (Date.now() - activeMediaSyncedAt) / 1000);
      let nextPos = activeMediaSyncedPos + elapsedSec;
      if (activeMedia.duration && nextPos > activeMedia.duration) {
        nextPos = activeMedia.duration;
      }
      activeMedia.position = nextPos;
    }
  }

  function syncMediaTickerState() {
    stopMediaTicker();
    if (!hostVisible || (typeof document !== "undefined" && document.hidden) || !activeMedia || !activeMedia.playing || !notchExpanded || stageView !== "media") {
      return;
    }
    syncMediaProgressFromAnchor();
    renderMediaProgress();
    mediaTicker = setInterval(() => {
      if (!hostVisible || (typeof document !== "undefined" && document.hidden) || !activeMedia || !activeMedia.playing || !notchExpanded || stageView !== "media") {
        stopMediaTicker();
        return;
      }
      syncMediaProgressFromAnchor();
      renderMediaProgress();
    }, 1000);
  }

  function startMediaTicker() {
    syncMediaTickerState();
  }

  function stopMediaTicker() {
    if (mediaTicker) {
      clearInterval(mediaTicker);
      mediaTicker = null;
    }
  }

  function setHostVisible(visible) {
    const next = Boolean(visible);
    if (hostVisible === next) {
      document.documentElement?.classList?.toggle("is-island-hidden", !next);
      return;
    }
    hostVisible = next;
    document.documentElement?.classList?.toggle("is-island-hidden", !hostVisible);
    if (!hostVisible) {
      stopMediaTicker();
      clearInterval(particleTimer);
      particleTimer = null;
      clearInterval(miniParticleTimer);
      miniParticleTimer = null;
      return;
    }
    syncMediaTickerState();
    if (core.connected && (Date.now() - lastSystemSnapshotAt > 30_000)) {
      fetchSystemSnapshot(core.url, core.token, { silent: true });
    }
  }

  function applySystemMedia(d) {
    const wasPlaying = Boolean(activeMedia?.playing);
    const nowPlaying = Boolean(d?.playing);

    if (!d || (!d.title && !d.playing)) {
      activeMedia = null;
      activeMediaSyncedAt = 0;
      activeMediaSyncedPos = 0;
      clearMediaCoverRetry();
      if (userPinnedBrief === "media") {
        clearTimeout(userPinnedBriefTimer);
        userPinnedBriefTimer = null;
        userPinnedBrief = null;
      }
      if (activeBrief === "media") {
        clearTimeout(briefPreviewTimer);
        setActiveBrief("avatar", { syncView: false });
      }
      stopMediaTicker();
      if (isMusicReactivity) {
        isMusicReactivity = false;
        musicActiveLabel = null;
        if (!agentWorking && !pet.sleeping) {
          setBase("idle", { interrupt: true });
          show("idle");
          updateStageBadges();
        }
      }
      // ITEM 3: Equalizer bars never display in the avatar brief (#briefAvatar)
      if (els.miniMusicBar) els.miniMusicBar.hidden = true;
      if (els.mediaWidget) {
        els.mediaWidget.hidden = (stageView !== "media");
        els.mediaWidget.dataset.playing = "false";
        els.mediaWidget.setAttribute("data-media-playing", "false");
        els.mediaWidget.classList.remove("is-playing");
      }
      if (els.stage) {
        els.stage.setAttribute("data-media-playing", "false");
        els.stage.classList.remove("is-playing-media");
        clearIslandMediaGlow();
      }
      applyMediaPalette("", "");
      syncMediaCover(null);
      if (els.mediaTitle) checkAndApplyMarquee(els.mediaTitle, { marquee360: true, text: "Sin reproducción" });
      if (els.mediaArtist) checkAndApplyMarquee(els.mediaArtist, { marquee360: true, text: "—" });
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
      syncMediaSourceBadge("", "");
      syncMediaButtonIcon(false);
      if (els.briefMediaTitle) {
        els.briefMediaTitle.textContent = "Sin reproducción";
        checkAndApplyMarquee(els.briefMediaTitle, { marquee360: true, text: "Sin reproducción" });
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
      syncIslandIllumination({ animate: true });
      return;
    }

    const prevTitle = activeMedia?.title;
    const prevArtist = activeMedia?.artist;
    const hadMediaBefore = Boolean(activeMedia && activeMedia.title && activeMedia.title !== "Sin título");
    const isNewTrack = !hadMediaBefore || (d.title && d.title !== prevTitle) || (d.artist && d.artist !== prevArtist);
    const justStartedPlaying = nowPlaying && !wasPlaying;
    const justDetectedPlayer = !hadMediaBefore && Boolean(d.title && d.title !== "Sin título");

    activeMedia = {
      playing: Boolean(d.playing),
      title: d.title || "Sin título",
      artist: d.artist || "",
      album: d.album || "",
      app: d.app || "Música",
      artwork: d.artwork !== undefined ? d.artwork : (!isNewTrack ? activeMedia?.artwork : null),
      cover: d.cover !== undefined ? d.cover : (!isNewTrack ? activeMedia?.cover : null),
      position: typeof d.position === "number" ? d.position : (activeMedia?.position || 0),
      duration: typeof d.duration === "number" ? d.duration : (activeMedia?.duration || 0),
    };
    activeMediaSyncedPos = Number(activeMedia.position) || 0;
    activeMediaSyncedAt = activeMedia.playing ? Date.now() : 0;

    applyMediaPalette(activeMedia.title, activeMedia.artist);
    syncMediaCover(
      {
        ...d,
        title: activeMedia.title,
        artist: activeMedia.artist,
        artwork: activeMedia.artwork,
        cover: activeMedia.cover,
      },
      {
        title: activeMedia.title,
        artist: activeMedia.artist,
        playing: activeMedia.playing,
      }
    );

    // Living avatar music reactivity:
    // Animación y etiqueta breve al iniciar reproducción o cambiar de canción; vuelve a estado normal tras 4.5s
    if (nowPlaying && (!wasPlaying || isNewTrack)) {
      const musicLabel = pick(["Escuchando música 🎶", "Bailando 🎵"]);
      const danceState = (skin().states && skin().states.dance) ? "dance" : "happy";
      triggerTransientAvatarReaction({ actionText: musicLabel, mood: danceState, durationMs: 4500 });
    } else if (!nowPlaying && wasPlaying) {
      clearIslandMediaGlow();
      if (transientEventAction) {
        clearTimeout(transientEventTimer);
        transientEventAction = null;
        if (!agentWorking && !pet.sleeping) {
          setBase("idle", { interrupt: true });
          show("idle");
        }
        updateStageBadges();
      }
    }

    // ITEM 3: Audio equalizer bars never display in the avatar brief (#briefAvatar)
    if (els.miniMusicBar) {
      els.miniMusicBar.hidden = true;
    }

    // ITEM 1: Format title + artist as a single line (e.g. Di Que Sí · Grupo Marca Registrada)
    const singleLine = activeMedia.artist
      ? `${activeMedia.title} · ${activeMedia.artist}`
      : activeMedia.title;

    if (els.briefMediaTitle) {
      requestAnimationFrame(() => {
        checkAndApplyMarquee(els.briefMediaTitle, { marquee360: true, text: singleLine });
      });
    }
    if (els.briefMediaArtist) {
      els.briefMediaArtist.textContent = "";
      els.briefMediaArtist.hidden = true;
    }

    if (els.briefWaveform) {
      els.briefWaveform.setAttribute("data-playing", String(activeMedia.playing));
      els.briefWaveform.classList.toggle("is-playing", activeMedia.playing);
    }
    if (els.briefMedia) {
      els.briefMedia.setAttribute("data-media-playing", String(activeMedia.playing));
    }

    if (isNewTrack && hadMediaBefore && userPinnedBrief === "avatar") {
      clearTimeout(userPinnedBriefTimer);
      userPinnedBriefTimer = null;
      userPinnedBrief = null;
    }

    // ITEM 2 + T-061: Preview en píldora y expansión momentánea al detectar reproductor, reproducir o cambiar de canción
    if ((isNewTrack || justStartedPlaying || justDetectedPlayer) && activeMedia.title && activeMedia.title !== "Sin título") {
      previewBrief("media", 9000);
      const mediaSpec = getNotificationBrandSpec(activeMedia.app || "Música", activeMedia.title || "", "", "");
      const cleanMediaApp = window.MEKA_ICONS?.cleanWindowsProcessLabel?.(activeMedia.app) || activeMedia.app || "Música";
      if (!agentWorking && !pendingConfirmId) {
        updateAgentDock(singleLine, {
          tone: "idle",
          badge: cleanMediaApp,
          brandKey: mediaSpec?.brand || "",
          badgeSvg: mediaSpec?.svg || "",
          badgeColor: mediaSpec?.color || "",
          animate: "update",
        });
      }
      const shouldMomentaryExpand = activeMedia.playing || (isNewTrack && hadMediaBefore);
      const isUserInteracting =
        (els.menu && !els.menu.hidden) ||
        isAnyStageInputActive() ||
        isStageHovered() ||
        Boolean(pendingConfirmId) ||
        skinsCardOpen;
      if (pet.autoExpandEvents && shouldMomentaryExpand && !focusActive && !notchExpanded && !isUserInteracting) {
        triggerMomentaryExpansion("hero", 5000);
      } else if (!notchExpanded && shouldMomentaryExpand) {
        const danceMood = (skin().states && skin().states.dance) ? "dance" : "happy";
        triggerIslandSubtlePulse(danceMood, activeBrief === "avatar" ? singleLine : "", { pulseKey: "media" });
        triggerIslandMediaGlow(singleLine);
      }
    }

    if (els.stage) {
      els.stage.setAttribute("data-media-playing", String(activeMedia.playing));
      els.stage.classList.toggle("is-playing-media", activeMedia.playing);
    }
    if (els.mediaWidget) {
      els.mediaWidget.hidden = (stageView !== "media");
      els.mediaWidget.dataset.playing = String(activeMedia.playing);
      els.mediaWidget.setAttribute("data-media-playing", String(activeMedia.playing));
      els.mediaWidget.classList.toggle("is-playing", activeMedia.playing);
      const sourceText = String(activeMedia.app || "Música").replace(/^🎵\s*/, "").trim() || "Música";
      const clippedSource = sourceText.length > 14 ? sourceText.slice(0, 12) + "…" : sourceText;
      if (els.mediaSource) els.mediaSource.textContent = clippedSource;
      if (els.mediaApp && els.mediaApp !== els.mediaSource) els.mediaApp.textContent = clippedSource;
      syncMediaSourceBadge(activeMedia.app || sourceText, activeMedia.title || "");
      if (els.mediaTitle) els.mediaTitle.textContent = activeMedia.title;
      if (els.mediaArtist) els.mediaArtist.textContent = activeMedia.artist || "Reproductor";
      if (els.mediaAlbum) {
        const albumTxt = String(activeMedia.album || "").trim();
        els.mediaAlbum.textContent = albumTxt;
        els.mediaAlbum.hidden = !albumTxt;
      }
      if (els.mediaDot) els.mediaDot.hidden = !activeMedia.artist;
      syncMediaButtonIcon(activeMedia.playing);
      renderMediaProgress();
      requestAnimationFrame(() => {
        if (els.mediaTitle) checkAndApplyMarquee(els.mediaTitle, { marquee360: true, text: activeMedia.title });
        if (els.mediaArtist) checkAndApplyMarquee(els.mediaArtist, { marquee360: true, text: activeMedia.artist || "Reproductor" });
      });
    }

    if (activeMedia.playing) {
      startMediaTicker();
    } else {
      stopMediaTicker();
    }
    syncIslandIllumination({ animate: true });
  }
  const updateMedia = applySystemMedia;

  function updateBattery(d) {
    if (!d || typeof d.percent !== "number") return;
    const isCharging = Boolean(d.charging);
    const pct = Math.round(d.percent);

    // ITEM 4: Discreet battery update: never render bulky center chips
    if (els.hudBatteryChip) {
      els.hudBatteryChip.hidden = true;
    }

    // Update #headerBattery in top header (minimalist custom SVG battery)
    const batterySvg = window.MEKA_ICONS?.getBatteryIcon?.(pct, isCharging);
    if (els.hudBatteryIcon && batterySvg) {
      els.hudBatteryIcon.innerHTML = batterySvg;
    }
    const headerBat = $("headerBattery") || els.headerBattery;
    const headerBatIcon = $("headerBatteryIcon");
    const headerBatText = $("headerBatteryText");
    if (headerBat) {
      headerBat.hidden = false;
      const fallbackTxt = isCharging ? "[+]" : "";
      if (headerBatIcon && headerBatText) {
        if (batterySvg) {
          headerBatIcon.innerHTML = batterySvg;
        } else {
          headerBatIcon.textContent = fallbackTxt;
        }
        headerBatText.textContent = `${pct}%`;
      } else {
        headerBat.textContent = `${pct}%`;
      }
      headerBat.title = `Batería: ${pct}%${isCharging ? " (Cargando)" : ""}`;
      if (isCharging) {
        headerBat.style.color = "#30d158";
      } else if (pct <= 20) {
        headerBat.style.color = "#ff453a";
      } else {
        headerBat.style.removeProperty("color");
      }
    }
  }

  let lastFriendlyErrorMsg = "";
  let lastFriendlyErrorAt = 0;
  let friendlyErrorTimer = null;

  function sanitizeFriendlyUserMessage(rawMsg) {
    const clean = String(rawMsg || "").replace(/\s+/g, " ").trim();
    if (!clean) return "Algo no salió como esperábamos. Intenta de nuevo en unos segundos.";
    if (/(?:TypeError|ReferenceError|SyntaxError|0x[0-9a-f]+|traceback|exception|ECONNREFUSED|stack)/i.test(clean)) {
      return "No pudimos completar esta acción ahora mismo. Inténtalo de nuevo en un momento.";
    }
    return clean;
  }

  function notifyFriendlyError(userMessage, { kicker = "Aviso", autoHideMs = 4200 } = {}) {
    const cleanMsg = sanitizeFriendlyUserMessage(userMessage);
    const now = Date.now();
    if (cleanMsg === lastFriendlyErrorMsg && now - lastFriendlyErrorAt < 2500) {
      return cleanMsg;
    }
    lastFriendlyErrorMsg = cleanMsg;
    lastFriendlyErrorAt = now;

    showProactiveAlert({
      kind: "error",
      taskId: null,
      title: cleanMsg,
      kicker,
      icon: "!",
      showTaskActions: false,
      mood: "surprise",
      skipPulse: false,
      skipExpand: true,
    });
    updateAgentDock(cleanMsg, {
      tone: "error",
      badge: "Aviso",
      animate: "update",
    });

    clearTimeout(friendlyErrorTimer);
    if (autoHideMs > 0) {
      friendlyErrorTimer = setTimeout(() => {
        if (activeProactiveAlert?.kind === "error") {
          hideProactiveAlert();
        }
      }, autoHideMs);
    }
    return cleanMsg;
  }

  async function runSafeUiAction(fallbackUserMessage, fn) {
    try {
      return await fn();
    } catch (err) {
      try {
        logActivity("ui.error", err?.message ? String(err.message) : "error_ui");
      } catch (_) {}
      notifyFriendlyError(fallbackUserMessage);
      return { ok: false, message: fallbackUserMessage };
    }
  }

  async function sendMediaAction(action) {
    const valid = action === "previous" || action === "play_pause" || action === "next";
    if (!valid) {
      notifyFriendlyError("Esta acción del reproductor no está disponible.");
      return { ok: false };
    }
    logActivity("media.action", action);

    return runSafeUiAction("No pudimos controlar tu música en este momento.", async () => {
      if (core.connected) {
        try {
          core.send({ type: "user.media", data: { action } });
          return { ok: true };
        } catch (_) {}
      }

      const cfg = coreHttpConfig();
      if (cfg) {
        try {
          const resp = await fetch(`${cfg.baseUrl}/v1/system/media`, {
            method: "POST",
            headers: { ...cfg.headers, "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
          });
          if (resp && resp.ok) {
            return { ok: true };
          }
        } catch (_) {}
      }

      if (typeof window.mekaMediaControl === "function") {
        const nativeRes = await window.mekaMediaControl(action);
        if (nativeRes && nativeRes.ok === false) {
          notifyFriendlyError(nativeRes.message || "No pudimos controlar tu música en este momento.");
          return nativeRes;
        }
        return nativeRes || { ok: true };
      }

      notifyFriendlyError("Ahora mismo no hay conexión con tu reproductor de música.");
      return { ok: false };
    });
  }

  // ------------------------------------------------------------------ Modo Concentración (T-051 · Contrato 1.9 · Interruptor sin temporizador)

  function stopFocusRenewal() {
    if (focusRenewTimer) {
      clearInterval(focusRenewTimer);
      focusRenewTimer = null;
    }
    if (focusInterval) {
      clearInterval(focusInterval);
      focusInterval = null;
    }
  }

  function renewFocusSilently() {
    if (!focusActive) return;
    if (core.connected) {
      core.send({ type: "user.focus", data: { action: "start", minutes: 240 } });
      return;
    }
    const cfg = coreHttpConfig();
    if (cfg) {
      fetch(`${cfg.baseUrl}/v1/focus`, {
        method: "POST",
        headers: { ...cfg.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ minutes: 240 }),
      }).catch((err) => reportCoreFetchError("POST /v1/focus (renovación)", err));
    }
  }

  function scheduleFocusRenewal() {
    stopFocusRenewal();
    if (!focusActive) return;
    focusRenewTimer = setInterval(() => {
      if (!focusActive) {
        stopFocusRenewal();
        return;
      }
      renewFocusSilently();
    }, FOCUS_RENEW_MS);
  }

  function updateFocusUI() {
    const badge = $("focusBadge") || els.focusBadge;
    const timerText = $("focusTimerText") || els.focusTimerText;
    const toggleBtn = $("focusToggleBtn") || els.focusToggleBtn;
    const cardSwitchBtn = $("focusCardSwitchBtn") || els.focusCardSwitchBtn;
    const cardSwitchLabel = $("focusCardSwitchLabel") || els.focusCardSwitchLabel;

    if (els.stage) {
      els.stage.classList.toggle("is-focus-active", focusActive);
      els.stage.dataset.focus = String(focusActive);
    }

    if (badge) badge.hidden = !focusActive;
    if (timerText) {
      timerText.textContent = "Concentración";
    } else if (badge && focusActive) {
      badge.textContent = "🎯 Concentración";
    }

    if (toggleBtn) {
      toggleBtn.classList.toggle("is-active", focusActive);
      toggleBtn.setAttribute("aria-checked", String(focusActive));
      toggleBtn.removeAttribute("aria-pressed");
    }
    if (cardSwitchBtn) {
      cardSwitchBtn.classList.toggle("is-active", focusActive);
      cardSwitchBtn.setAttribute("aria-checked", String(focusActive));
    }
    if (cardSwitchLabel) {
      cardSwitchLabel.textContent = focusActive ? "Activado" : "Desactivado";
    }
    updateStageBadges();
  }

  function handleFocusStarted(d = {}) {
    focusActive = true;
    const mins = Number(d.minutes) > 0 ? Number(d.minutes) : 240;
    focusUntil = typeof d.until === "number" && d.until > 0
      ? d.until
      : (Date.now() / 1000) + mins * 60;
    const summaryEl = els.focusSummaryText || $("focusSummaryText");
    if (summaryEl) summaryEl.hidden = true;

    updateFocusUI();
    scheduleFocusRenewal();
    requestExpandedHeightUpdate();
  }

  async function refreshNotificationsFromCore() {
    try {
      const cfg = coreHttpConfig();
      if (!cfg) return;
      const notifRes = await fetch(`${cfg.baseUrl}/v1/system/notifications`, { headers: cfg.headers });
      if (notifRes.ok) {
        const notifData = await notifRes.json();
        const list = Array.isArray(notifData.notifications) ? notifData.notifications : [];
        notificationInbox.length = 0;
        for (const item of list) {
          notificationInbox.push(item);
        }
        mergeLocalRadarIntoInbox();
        renderNotifBrief();
        renderNotifInbox();
      } else {
        console.warn(`[MEKA] /v1/system/notifications respondió HTTP ${notifRes.status}`);
      }
    } catch (err) {
      reportCoreFetchError("/v1/system/notifications", err);
    }
  }

  function handleFocusEnded(d = {}) {
    focusActive = false;
    focusUntil = null;
    stopFocusRenewal();
    updateFocusUI();
    const summaryMsg = `Mientras te concentrabas: ${d.notifications || 0} notificaciones ✨`;
    const summaryEl = els.focusSummaryText || $("focusSummaryText");
    if (summaryEl) {
      summaryEl.textContent = summaryMsg;
      summaryEl.hidden = false;
    }
    say(summaryMsg, {
      directToDock: true,
      dockTone: "idle",
      dockBadge: "🎯 Concentración",
      forceExpand: Boolean(pet.autoExpandEvents),
      pulseState: "celebrate",
      pulseText: summaryMsg,
    });
    refreshNotificationsFromCore();
    requestExpandedHeightUpdate();
  }

  function startFocus() {
    const now = Date.now();
    if (now - lastFocusToggleAt < 350) return;
    lastFocusToggleAt = now;

    const mins = 240;
    logActivity("user.focus", `start:${mins}m`);
    if (core.connected) {
      core.send({ type: "user.focus", data: { action: "start", minutes: mins } });
      return;
    }

    handleFocusStarted({ until: (Date.now() / 1000) + mins * 60, minutes: mins });
    const cfg = coreHttpConfig();
    if (cfg) {
      fetch(`${cfg.baseUrl}/v1/focus`, {
        method: "POST",
        headers: { ...cfg.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ minutes: mins }),
      })
        .then((res) => {
          if (!res.ok) {
            console.warn(`[MEKA] POST /v1/focus respondió HTTP ${res.status}`);
            return null;
          }
          return res.json();
        })
        .then((data) => {
          if (data && data.active && !focusActive) {
            handleFocusStarted({ until: data.until, minutes: mins });
          }
        })
        .catch((err) => reportCoreFetchError("POST /v1/focus", err));
    }
  }

  function stopFocus() {
    const now = Date.now();
    if (now - lastFocusToggleAt < 350) return;
    lastFocusToggleAt = now;

    logActivity("user.focus", "stop");
    stopFocusRenewal();
    if (core.connected) {
      core.send({ type: "user.focus", data: { action: "stop" } });
      return;
    }

    if (focusActive) {
      handleFocusEnded({ reason: "user", held: 0, notifications: 0 });
    }
    const cfg = coreHttpConfig();
    if (cfg) {
      fetch(`${cfg.baseUrl}/v1/focus`, {
        method: "DELETE",
        headers: cfg.headers,
      })
        .then((res) => {
          if (!res.ok) {
            console.warn(`[MEKA] DELETE /v1/focus respondió HTTP ${res.status}`);
            return null;
          }
          return res.json();
        })
        .then((data) => {
          if (data && focusActive) {
            handleFocusEnded(data);
          }
        })
        .catch((err) => reportCoreFetchError("DELETE /v1/focus", err));
    }
  }

  async function fetchFocusStatus(wsUrl, token = "") {
    try {
      const cfg = coreHttpConfig(wsUrl, token);
      if (!cfg) return;
      const res = await fetch(`${cfg.baseUrl}/v1/focus`, { headers: cfg.headers });
      if (res.ok) {
        const data = await res.json();
        if (data && data.active && data.until) {
          handleFocusStarted({ until: data.until, minutes: 240 });
        }
      } else {
        console.warn(`[MEKA] GET /v1/focus respondió HTTP ${res.status}`);
      }
    } catch (err) {
      reportCoreFetchError("GET /v1/focus", err);
    }
  }

  // ------------------------------------------------------------------ Hanna Proactiva & Agenda (T-057 · Contrato 1.10)

  function clearMomentaryExpansionTimer() {
    if (momentaryExpandTimer) {
      clearTimeout(momentaryExpandTimer);
      momentaryExpandTimer = null;
    }
  }

  function scheduleMomentaryCollapse(delayMs) {
    clearMomentaryExpansionTimer();
    momentaryExpandTimer = setTimeout(() => {
      momentaryExpandTimer = null;
      if (!wasCollapsedBeforeMomentary) return;
      if (isStageHovered() || !canAutoCollapse()) {
        return;
      }
      hideProactiveAlert();
      wasCollapsedBeforeMomentary = false;
      setNotchExpanded(false);
    }, delayMs);
  }

  function triggerMomentaryExpansion(targetView = "hero", durationMs = 8500) {
    if (isAnyStageInputActive()) return;
    clearMomentaryExpansionTimer();
    clearTimeout(notchCollapseTimer);
    clearTimeout(notchAutoExpandTimer);

    if (!notchExpanded) {
      wasCollapsedBeforeMomentary = true;
      setNotchExpanded(true, { view: targetView, silent: true });
    } else if (!skinsCardOpen && stageView !== targetView) {
      if (!(stageView === "notifs" && isTaskQuickInputActive())) {
        setStageView(targetView);
      }
    }

    if (wasCollapsedBeforeMomentary) {
      momentaryCollapseAt = Date.now() + durationMs;
      scheduleMomentaryCollapse(durationMs);
    }
  }

  function showProactiveAlert({
    kind = "nudge",
    taskId = null,
    title = "",
    kicker = "💡 Hanna Proactiva",
    icon = "✨",
    showTaskActions = false,
    mood = null,
    skipPulse = false,
    skipExpand = false,
  } = {}) {
    activeProactiveAlert = {
      kind,
      taskId: taskId != null ? Number(taskId) : null,
      title,
    };
    if (els.proactiveBanner) {
      els.proactiveBanner.dataset.kind = kind;
      els.proactiveBanner.hidden = false;
    }
    if (els.proactiveBannerIcon) {
      const uiIcons = window.MEKA_ICONS?.UI_ICONS;
      const alertSvg = kind === "reminder"
        ? uiIcons?.clock
        : (kind === "error" ? window.MEKA_ICONS?.PARTICLE_ICONS?.alert?.svg : uiIcons?.sparkleMini);
      if (alertSvg) {
        els.proactiveBannerIcon.innerHTML = alertSvg;
      } else {
        els.proactiveBannerIcon.textContent = icon || "!";
      }
    }
    if (els.proactiveBannerKicker) els.proactiveBannerKicker.textContent = kicker || "Hanna Proactiva";
    if (els.proactiveBannerTitle) els.proactiveBannerTitle.textContent = title || "";
    if (els.proactiveBannerActions) {
      els.proactiveBannerActions.hidden = !(showTaskActions && activeProactiveAlert.taskId != null);
    }

    const targetMood = mood || (kind === "reminder" ? "surprise" : (kind === "welcome" ? "greet" : "happy"));
    setState(targetMood);
    spawnParticles(targetMood === "surprise" ? "alert" : (targetMood === "greet" ? "wave" : "sparkle"), 4);
    if (!skipExpand && pet.autoExpandEvents && !focusActive && !notchExpanded) {
      triggerMomentaryExpansion("hero", 9000);
    } else if (!notchExpanded && !skipPulse) {
      triggerIslandSubtlePulse(targetMood, title);
    }
    requestExpandedHeightUpdate();
  }

  function hideProactiveAlert() {
    activeProactiveAlert = null;
    if (els.proactiveBanner) {
      els.proactiveBanner.hidden = true;
      delete els.proactiveBanner.dataset.kind;
    }
    requestExpandedHeightUpdate();
  }

  function sanitizeRadarColor(raw) {
    const val = String(raw || "").trim();
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(val)) return val;
    if (/^(?:rgb|hsl)a?\(\s*[0-9.,%\s+-]+\)$/i.test(val)) return val;
    if (/^[a-z]{3,20}$/i.test(val)) return val;
    return "#38bdf8";
  }

  const FREE_GAMES_CATEGORY = "juegos gratis";
  const ALLOWED_STORE_HOSTS = new Set(["store.epicgames.com", "store.steampowered.com"]);

  function isFreeGamesCategory(category) {
    return String(category || "").trim().toLowerCase() === FREE_GAMES_CATEGORY;
  }

  function cleanFreeGameText(value, limit = 200) {
    return String(value ?? "")
      .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
      .trim()
      .slice(0, Math.max(1, Number(limit) || 200));
  }

  function sanitizeStoreUrl(raw) {
    if (typeof raw !== "string" || !raw || raw.length > 200 || /[\\@?#]/.test(raw)) return "";
    for (let i = 0; i < raw.length; i += 1) {
      const code = raw.charCodeAt(i);
      if (code < 0x21 || code > 0x7e) return "";
    }
    const m = /^https:\/\/([^/?#:@%]+)(?:\/|$)/i.exec(raw);
    if (!m) return "";
    try {
      const parsed = new URL(raw);
      if (parsed.protocol.toLowerCase() !== "https:") return "";
      if (parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) return "";
      const host = parsed.hostname.toLowerCase();
      if (!host || host.includes("xn--") || !ALLOWED_STORE_HOSTS.has(host) || m[1].toLowerCase() !== host) return "";
      if (parsed.pathname.split("/").some((seg) => seg === "..")) return "";
      return `https://${host}${raw.slice(8 + m[1].length)}`;
    } catch { return ""; }
  }

  function extractAllowedStoreHost(raw) {
    const clean = sanitizeStoreUrl(raw);
    if (!clean) return "";
    try { return new URL(clean).hostname.toLowerCase(); } catch { return ""; }
  }

  function sanitizeRadarUrl(raw, categoryOrOpts = "") {
    const category = typeof categoryOrOpts === "object" && categoryOrOpts !== null ? categoryOrOpts.category : categoryOrOpts;
    if (isFreeGamesCategory(category)) return sanitizeStoreUrl(typeof raw === "string" ? raw : String(raw || ""));
    const val = String(raw || "").trim();
    if (!val || /[\x00-\x1f\x7f]/.test(val) || /docs\.google\.com\/spreadsheets/i.test(val)) return "";
    try {
      const parsed = new URL(val);
      const proto = parsed.protocol.toLowerCase();
      if (parsed.username || parsed.password) return "";
      if (proto === "https:") {
        const host = parsed.hostname.toLowerCase();
        const path = (parsed.pathname || "").toLowerCase();
        if ((host === "docs.google.com" || host.endsWith(".docs.google.com")) && path.includes("/spreadsheets")) return "";
        return host ? val : "";
      }
      if (proto === "file:") {
        if (!/^file:\/\/\//i.test(val) || parsed.host || /\\|%5c|%2f|%2e%2e/i.test(val)) return "";
        const rawPathPart = val.slice("file://".length).split(/[?#]/)[0];
        if (/(?:^|\/)\.\.(?:\/|$)/.test(rawPathPart)) return "";
        let decodedPath = "";
        try { decodedPath = decodeURIComponent(parsed.pathname || ""); } catch { return ""; }
        if (decodedPath.startsWith("//") || decodedPath.includes("\\") || !/^\/[A-Za-z]:\//.test(decodedPath)) return "";
        if (decodedPath.split("/").some((seg) => seg === "..") || !/\.html?$/i.test(decodedPath) || /\/\.html?$/i.test(decodedPath)) return "";
        return val;
      }
    } catch { return ""; }
    return "";
  }

  function setRadarOpenButtonLabel(btn, text) {
    if (!btn) return;
    const labelSpan = btn.querySelector?.("span:last-child");
    if (labelSpan) setTextIfChanged(labelSpan, text);
    else setTextIfChanged(btn, text);
    btn.title = text;
    if (typeof btn.setAttribute === "function") btn.setAttribute("aria-label", text);
  }

  async function openRadarUrl(rawUrl, opts = {}) {
    const category = typeof opts === "string" ? opts : (opts?.category || "");
    const cleaned = sanitizeRadarUrl(rawUrl, category);
    if (!cleaned) return false;
    if (isFreeGamesCategory(category) && typeof window.openStoreUrl === "function") {
      try {
        const res = await window.openStoreUrl(cleaned);
        if (res && res.ok === false) { console.warn("[MEKA] openStoreUrl rechazó la URL:", res.message || cleaned); return false; }
        return true;
      } catch (err) { console.warn("[MEKA] Error al invocar openStoreUrl:", err); return false; }
    }
    if (typeof window.openExternalUrl === "function") {
      try {
        const res = await window.openExternalUrl(cleaned);
        if (res && res.ok === false) { console.warn("[MEKA] openExternalUrl rechazó la URL:", res.message || cleaned); return false; }
        return true;
      } catch (err) { console.warn("[MEKA] Error al invocar openExternalUrl:", err); return false; }
    }
    window.open(cleaned, "_blank", "noopener,noreferrer");
    return true;
  }

  function clearRadarAutoHideTimer() {
    if (radarAutoHideTimer) {
      clearTimeout(radarAutoHideTimer);
      radarAutoHideTimer = null;
    }
  }

  function scheduleRadarAutoHide(delayMs = RADAR_ALERT_AUTO_HIDE_MS) {
    clearRadarAutoHideTimer();
    if (!activeRadarAlert) return;
    const waitMs = Math.max(1000, Number(delayMs) || RADAR_ALERT_AUTO_HIDE_MS);
    if (radarBannerHovered || isStageHovered()) {
      radarRemainingMs = Math.max(2500, waitMs);
      radarAutoHideDeadline = 0;
      return;
    }
    radarRemainingMs = waitMs;
    radarAutoHideDeadline = Date.now() + waitMs;
    radarAutoHideTimer = setTimeout(() => {
      radarAutoHideTimer = null;
      if (!activeRadarAlert) return;
      if (radarBannerHovered || isStageHovered()) {
        radarRemainingMs = 2500;
        radarAutoHideDeadline = 0;
        return;
      }
      hideRadarAlert({ collapseIfMomentary: true });
    }, waitMs);
  }

  function pauseRadarAutoHide() {
    radarBannerHovered = true;
    if (radarAutoHideDeadline > Date.now()) {
      radarRemainingMs = Math.max(2500, radarAutoHideDeadline - Date.now());
    } else if (activeRadarAlert && radarRemainingMs <= 0) {
      radarRemainingMs = 2500;
    }
    radarAutoHideDeadline = 0;
    clearRadarAutoHideTimer();
  }

  function resumeRadarAutoHide() {
    radarBannerHovered = false;
    if (!activeRadarAlert) return;
    scheduleRadarAutoHide(radarRemainingMs > 0 ? radarRemainingMs : RADAR_ALERT_AUTO_HIDE_MS);
  }

  function hashRadarNotifId(seed) {
    const str = String(seed || "radar");
    let hash = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const positive = (hash >>> 0) % 2147483000;
    return -(positive + 1);
  }

  function getRadarIdentityKeys(item) {
    const rawId = typeof item?.radarId === "string" && item.radarId.trim()
      ? item.radarId
      : (typeof item?.radarKey === "string" && item.radarKey.trim()
        ? item.radarKey
        : (typeof item?.id === "string" ? item.id : ""));
    const radarId = String(rawId || "").trim();
    const radarKey = radarId.toLowerCase();
    const titleKey = String(item?.title || "").trim().toLowerCase();
    const dismissKey = radarKey || (titleKey ? `title:${titleKey}` : "");
    return { radarId, radarKey, titleKey, dismissKey };
  }

  function isRadarItemDismissed(radarKey, titleKey) {
    if (radarKey && dismissedRadarIds.has(radarKey)) return true;
    if (titleKey && dismissedRadarIds.has(`title:${titleKey}`)) return true;
    return false;
  }

  function getRadarSessionStorage() {
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage) return sessionStorage;
    } catch (_) {}
    return null;
  }

  function isRadarRecordExpiredForToday(entry, todayKey = getLocalDateKey(Date.now())) {
    if (!entry || typeof entry !== "object" || !todayKey) return false;
    const endDate = String(entry.endDate || entry.end_date || "").trim();
    const startDate = String(entry.startDate || entry.start_date || "").trim();
    if (endDate && endDate < todayKey) return true;
    if (!endDate && startDate && startDate < todayKey) return true;
    return false;
  }

  function saveLocalRadarInbox() {
    try {
      if (localRadarInbox.length > RADAR_SESSION_MAX_ITEMS) {
        localRadarInbox.length = RADAR_SESSION_MAX_ITEMS;
      }
      const sess = getRadarSessionStorage();
      if (sess) {
        sess.setItem(RADAR_SESSION_STORAGE_KEY, JSON.stringify(localRadarInbox));
      }
    } catch (_) {}
  }

  function saveDismissedRadarIds() {
    try {
      const list = Array.from(dismissedRadarIds).slice(-250);
      localStorage.setItem(RADAR_DISMISSED_STORAGE_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function loadRadarPersistence() {
    dismissedRadarIds = new Set();
    try {
      localStorage.removeItem(RADAR_INBOX_STORAGE_KEY);
    } catch (_) {}
    try {
      const rawDismissed = localStorage.getItem(RADAR_DISMISSED_STORAGE_KEY);
      if (rawDismissed) {
        const parsed = JSON.parse(rawDismissed);
        if (Array.isArray(parsed)) {
          for (const k of parsed.slice(-250)) {
            const clean = String(k || "").trim().toLowerCase();
            if (clean) dismissedRadarIds.add(clean);
          }
        }
      }
    } catch (_) {}

    localRadarInbox = [];
    const todayKey = getLocalDateKey(Date.now());
    try {
      const sess = getRadarSessionStorage();
      const rawInbox = sess ? sess.getItem(RADAR_SESSION_STORAGE_KEY) : null;
      if (rawInbox) {
        const parsed = JSON.parse(rawInbox);
        if (Array.isArray(parsed)) {
          const seenKeys = new Set();
          for (const entry of parsed) {
            if (!entry || typeof entry !== "object") continue;
            if (isRadarRecordExpiredForToday(entry, todayKey)) continue;
            const { radarId, radarKey, titleKey } = getRadarIdentityKeys(entry);
            if (!radarKey && !titleKey) continue;
            if (isRadarItemDismissed(radarKey, titleKey)) continue;
            const dedupe = radarKey || `title:${titleKey}`;
            if (seenKeys.has(dedupe)) continue;
            seenKeys.add(dedupe);
            const numericId = typeof entry.id === "number" && Number.isFinite(entry.id) && entry.id < 0
              ? entry.id
              : hashRadarNotifId(radarKey || titleKey);
            const receivedAt = resolveNotifReceivedAtMs(entry, Date.now());
            localRadarInbox.push({
              id: numericId,
              isRadar: true,
              radarId,
              radarKey,
              radarKind: String(entry.radarKind || entry.kind || ""),
              badge: String(entry.badge || ""),
              startDate: String(entry.startDate || entry.start_date || ""),
              endDate: String(entry.endDate || entry.end_date || ""),
              eventTime: String(entry.eventTime || entry.event_time || ""),
              sessionLive: Boolean(entry.sessionLive),
              category: String(entry.category || "Radar de Novedades").trim() || "Radar de Novedades",
              url: sanitizeRadarUrl(entry.url, entry.category),
              app: String(entry.app || "Radar de Novedades").trim() || "Radar de Novedades",
              aumid: "meka.radar.novedades",
              title: String(entry.title || "Novedad en el Radar").trim() || "Novedad en el Radar",
              body: String(entry.body || ""),
              detectTitle: String(entry.detectTitle || entry.title || ""),
              detectBody: String(entry.detectBody || entry.body || ""),
              time: receivedAt / 1000,
              receivedAt,
            });
            if (localRadarInbox.length >= RADAR_SESSION_MAX_ITEMS) break;
          }
        }
      }
    } catch (_) {}
  }

  function markRadarItemDismissed(item) {
    if (!item) return;
    const { radarKey, titleKey, dismissKey } = getRadarIdentityKeys(item);
    if (radarKey) dismissedRadarIds.add(radarKey);
    if (dismissKey) dismissedRadarIds.add(dismissKey);
    saveDismissedRadarIds();

    localRadarInbox = localRadarInbox.filter((entry) => {
      const ek = getRadarIdentityKeys(entry);
      if (radarKey && ek.radarKey === radarKey) return false;
      if (titleKey && ek.titleKey === titleKey) return false;
      if (Number(entry?.id) === Number(item?.id)) return false;
      return true;
    });
    saveLocalRadarInbox();
  }

  function mergeLocalRadarIntoInbox() {
    const nonRadarItems = notificationInbox
      .filter((n) => n && !isRadarNotificationItem(n))
      .map((n) => ensureNotifTimestamps(n));
    const combinedRadar = [];
    const seenRadarDedupe = new Set();

    const todayKey = getLocalDateKey(Date.now());
    const considerRadar = (entry) => {
      if (!entry || typeof entry !== "object") return;
      if (isRadarRecordExpiredForToday(entry, todayKey)) return;
      const { radarId, radarKey, titleKey } = getRadarIdentityKeys(entry);
      if (!radarKey && !titleKey) return;
      if (isRadarItemDismissed(radarKey, titleKey)) return;
      const dedupe = radarKey || `title:${titleKey}`;
      if (seenRadarDedupe.has(dedupe)) return;
      seenRadarDedupe.add(dedupe);
      const numericId = typeof entry.id === "number" && Number.isFinite(entry.id) && entry.id < 0
        ? entry.id
        : hashRadarNotifId(radarKey || titleKey);
      const receivedAt = resolveNotifReceivedAtMs(entry, Date.now());
      combinedRadar.push({
        ...entry,
        id: numericId,
        isRadar: true,
        radarId: radarId || entry.radarId || "",
        radarKey,
        aumid: entry.aumid || "meka.radar.novedades",
        time: receivedAt / 1000,
        receivedAt,
      });
    };

    for (const item of localRadarInbox) {
      considerRadar(item);
      if (combinedRadar.length >= RADAR_SESSION_MAX_ITEMS) break;
    }
    for (const item of notificationInbox) {
      if (combinedRadar.length >= RADAR_SESSION_MAX_ITEMS) break;
      if (isRadarNotificationItem(item)) considerRadar(item);
    }

    const merged = sortNotifItemsByRecency([...combinedRadar, ...nonRadarItems]);

    notificationInbox.length = 0;
    for (const item of merged) {
      notificationInbox.push(item);
    }
    const displayedLen = getDisplayedNotifInbox().length;
    if (displayedLen <= 1) {
      notifStackIndex = 0;
    } else if (notifStackIndex >= displayedLen) {
      notifStackIndex = displayedLen - 1;
    }
  }

  function pushRadarAlertToInbox({
    radarId,
    app,
    title,
    displayBody,
    detectTitle,
    detectBody,
    aumid,
    url,
    time,
    startDate = "",
    endDate = "",
    eventTime = "",
    radarKind = "",
    badge = "",
    category = "",
    sessionLive = false,
    fromSeed = false,
    skipRender = false,
  }) {
    const cleanRadarId = String(radarId || "").trim();
    const radarKey = cleanRadarId.toLowerCase();
    const titleKey = String(title || "").trim().toLowerCase();
    if (!radarKey && !titleKey) return null;

    if (fromSeed && isRadarItemDismissed(radarKey, titleKey)) {
      return null;
    }
    const todayKey = getLocalDateKey(Date.now());
    const cleanStart = String(startDate || "").trim();
    const cleanEnd = String(endDate || "").trim();
    if (isRadarRecordExpiredForToday({ startDate: cleanStart, endDate: cleanEnd }, todayKey)) {
      return null;
    }
    if (!fromSeed) {
      if (radarKey && dismissedRadarIds.has(radarKey)) {
        dismissedRadarIds.delete(radarKey);
        saveDismissedRadarIds();
      }
      if (titleKey && dismissedRadarIds.has(`title:${titleKey}`)) {
        dismissedRadarIds.delete(`title:${titleKey}`);
        saveDismissedRadarIds();
      }
    }

    const matchEntry = (n) => {
      if (!n) return false;
      const nk = getRadarIdentityKeys(n);
      if (radarKey && nk.radarKey && nk.radarKey === radarKey) return true;
      return Boolean(titleKey && nk.titleKey && nk.titleKey === titleKey);
    };

    const localIdx = localRadarInbox.findIndex(matchEntry);
    const existingLocal = localIdx !== -1 ? localRadarInbox[localIdx] : null;
    let notifId = hashRadarNotifId(radarKey || titleKey || `${app}:${Date.now()}`);
    if (typeof existingLocal?.id === "number" && Number.isFinite(existingLocal.id) && existingLocal.id < 0) {
      notifId = existingLocal.id;
    }
    if (localIdx !== -1) {
      localRadarInbox.splice(localIdx, 1);
    }

    const resolvedReceivedAt = (time != null && time !== "")
      ? normalizeNotifTimestampMs(time, Date.now())
      : (fromSeed && existingLocal ? resolveNotifReceivedAtMs(existingLocal, Date.now()) : Date.now());

    const record = {
      id: notifId,
      isRadar: true,
      radarId: cleanRadarId,
      radarKey,
      radarKind: String(radarKind || existingLocal?.radarKind || ""),
      badge: String(badge || existingLocal?.badge || ""),
      startDate: cleanStart || String(existingLocal?.startDate || ""),
      endDate: cleanEnd || String(existingLocal?.endDate || ""),
      eventTime: String(eventTime || existingLocal?.eventTime || "").trim(),
      sessionLive: Boolean(sessionLive || existingLocal?.sessionLive || !fromSeed),
      category: cleanFreeGameText(category, 80) || String(existingLocal?.category || "Radar de Novedades"),
      url: sanitizeRadarUrl(url, category || existingLocal?.category),
      app: app || "Radar de Novedades",
      aumid: aumid || "meka.radar.novedades",
      title: title || "Novedad en el Radar",
      body: (fromSeed && existingLocal ? (displayBody || existingLocal.body || "") : (displayBody || "")),
      detectTitle: detectTitle || title || "",
      detectBody: detectBody || displayBody || "",
      time: resolvedReceivedAt / 1000,
      receivedAt: resolvedReceivedAt,
    };

    if (fromSeed && existingLocal) {
      localRadarInbox.push(record);
      localRadarInbox.sort((a, b) => resolveNotifReceivedAtMs(b, 0) - resolveNotifReceivedAtMs(a, 0));
    } else {
      localRadarInbox.unshift(record);
    }
    if (localRadarInbox.length > RADAR_SESSION_MAX_ITEMS) {
      localRadarInbox.length = RADAR_SESSION_MAX_ITEMS;
    }
    saveLocalRadarInbox();
    mergeLocalRadarIntoInbox();

    if (!skipRender) {
      if (!fromSeed) notifStackIndex = 0;
      renderNotifBrief();
      renderNotifInbox();
    }
    return record;
  }

  async function seedRadarRecentFromNative() {
    if (typeof window.mekaGetRadarRecent !== "function") return false;
    try {
      const raw = await Promise.resolve(window.mekaGetRadarRecent());
      const items = Array.isArray(raw)
        ? raw
        : (Array.isArray(raw?.items) ? raw.items : (Array.isArray(raw?.alerts) ? raw.alerts : []));
      const todayKey = getLocalDateKey(Date.now());
      localRadarInbox = localRadarInbox.filter((entry) => entry?.sessionLive && !isRadarRecordExpiredForToday(entry, todayKey));
      if (items.length === 0) {
        saveLocalRadarInbox();
        mergeLocalRadarIntoInbox();
        renderNotifBrief();
        renderNotifInbox();
        return false;
      }
      const baseNowSec = Date.now() / 1000;
      let addedOrUpdated = false;
      for (let i = 0; i < items.length && i < RADAR_INBOX_MAX_ITEMS; i += 1) {
        const p = items[i];
        if (!p || typeof p !== "object") continue;
        const startDate = String(p.start_date || p.startDate || "").trim();
        const endDate = String(p.end_date || p.endDate || "").trim();
        if (isRadarRecordExpiredForToday({ startDate, endDate }, todayKey)) continue;
        const rawTitle = String(p.title || "").trim();
        const title = stripNotificationUrls(rawTitle);
        const id = String(p.id || "").trim();
        if (!title && !id) continue;
        const app = stripNotificationUrls(p.app || "") || "Radar de Novedades";
        const rawSummary = String(p.summary || "").trim();
        const summary = stripNotificationUrls(rawSummary);
        const category = stripNotificationUrls(p.category || "") || "Radar de Novedades";
        const categoryKey = String(p.category_key || "").trim();
        const source = stripNotificationUrls(p.source || "");
        const franchise = String(p.franchise || "").trim();
        const tags = Array.isArray(p.tags)
          ? p.tags.map((t) => String(t || "").trim()).filter(Boolean)
          : [];
        const badge = String(p.badge || "").trim();
        const eventTime = String(p.event_time || p.eventTime || "").trim();
        const radarKind = String(p.kind || "").trim();
        const detectTitle = [rawTitle || title, franchise, source].filter(Boolean).join(" · ");
        const detectBody = [category, categoryKey, ...tags, rawSummary || summary].filter(Boolean).join(" · ");
        const displayBody = stripNotificationUrls(
          [badge, source || (category !== app ? category : ""), summary]
            .filter(Boolean)
            .join(" · ")
        );
        const rawSeedTime = p.receivedAt ?? p.created_at ?? p.timestamp ?? p.ts ?? p.time;
        const seeded = pushRadarAlertToInbox({
          radarId: id,
          app,
          title: title || "Novedad en el Radar",
          displayBody,
          detectTitle,
          detectBody,
          aumid: "meka.radar.novedades",
          url: "",
          time: rawSeedTime != null && rawSeedTime !== ""
            ? normalizeNotifTimestampMs(rawSeedTime, (baseNowSec - i * 0.01) * 1000)
            : (baseNowSec - i * 0.01) * 1000,
          startDate,
          endDate,
          eventTime,
          radarKind,
          badge,
          fromSeed: true,
          skipRender: true,
        });
        if (seeded) addedOrUpdated = true;
      }
      saveLocalRadarInbox();
      mergeLocalRadarIntoInbox();
      renderNotifBrief();
      renderNotifInbox();
      if (addedOrUpdated && typeof evaluateHannaProactivePulse === "function") {
        evaluateHannaProactivePulse({ source: "radar_seed" });
      }
      return addedOrUpdated;
    } catch (_) {
      return false;
    }
  }

  async function openRadarDashboard() {
    return runSafeUiAction("No pudimos abrir el Radar de Novedades en este momento.", async () => {
      if (typeof window.mekaOpenRadarDashboard === "function") {
        const res = await Promise.resolve(window.mekaOpenRadarDashboard());
        if (res === true || (res && typeof res === "object" && res.ok !== false)) {
          return { ok: true };
        }
        const safeFallback = sanitizeRadarUrl(
          (res && typeof res === "object" && res.url) || activeRadarAlert?.url || ""
        );
        if (safeFallback) {
          const opened = await openRadarUrl(safeFallback);
          if (opened) return { ok: true };
        }
        notifyFriendlyError(res?.message || "No encontramos el tablero HTML del Radar de Novedades en este equipo.");
        return { ok: false };
      }

      const fallbackUrl = sanitizeRadarUrl(activeRadarAlert?.url || "");
      if (fallbackUrl) {
        const opened = await openRadarUrl(fallbackUrl);
        if (opened) return { ok: true };
      }
      notifyFriendlyError("El tablero HTML del Radar de Novedades está disponible desde la app de escritorio.");
      return { ok: false };
    });
  }

  function clearCompactNotifTimer() {
    if (compactNotifTimer) {
      clearTimeout(compactNotifTimer);
      compactNotifTimer = null;
    }
  }

  function exitCompactNotifState() {
    clearCompactNotifTimer();
    compactNotifActive = false;
    activeCompactNotif = null;
    compactNotifDeadline = 0;
    compactNotifRemainingMs = 0;
    compactNotifHovered = false;
    els.stage?.classList.remove("is-compact-notif");
    const compactEl = els.stageCompactNotif || $("stageCompactNotif");
    if (compactEl) {
      compactEl.hidden = true;
    }
  }

  function canActivateCompactNotif() {
    if (focusActive) return false;
    if (els.menu && !els.menu.hidden) return false;
    if (isAnyStageInputActive()) return false;
    if (pendingConfirmId) return false;
    if (skinsCardOpen) return false;
    if (heroMoodDrawerOpen) return false;
    if (notchExpanded && !compactNotifActive) {
      if (stageView !== "hero" || agentWorking) return false;
    }
    return Boolean(els.stageCompactNotif || $("stageCompactNotif"));
  }

  function scheduleCompactNotifAutoHide(delayMs = COMPACT_NOTIF_AUTO_HIDE_MS) {
    clearCompactNotifTimer();
    if (!compactNotifActive) return;
    const waitMs = Math.max(1200, Number(delayMs) || COMPACT_NOTIF_AUTO_HIDE_MS);
    if (compactNotifHovered || isStageHovered()) {
      compactNotifRemainingMs = Math.max(2500, waitMs);
      compactNotifDeadline = 0;
      return;
    }
    compactNotifRemainingMs = waitMs;
    compactNotifDeadline = Date.now() + waitMs;
    compactNotifTimer = setTimeout(() => {
      compactNotifTimer = null;
      if (!compactNotifActive) return;
      if (compactNotifHovered || isStageHovered()) {
        compactNotifRemainingMs = 2500;
        compactNotifDeadline = 0;
        return;
      }
      dismissCompactNotifPopup({ fromAutoHide: true });
    }, waitMs);
  }

  function pauseCompactNotifAutoHide() {
    compactNotifHovered = true;
    if (!compactNotifActive) return;
    if (compactNotifDeadline > Date.now()) {
      compactNotifRemainingMs = Math.max(2500, compactNotifDeadline - Date.now());
    } else if (compactNotifRemainingMs <= 0) {
      compactNotifRemainingMs = 2500;
    }
    compactNotifDeadline = 0;
    clearCompactNotifTimer();
  }

  function resumeCompactNotifAutoHide() {
    compactNotifHovered = false;
    if (!compactNotifActive) return;
    scheduleCompactNotifAutoHide(compactNotifRemainingMs > 0 ? compactNotifRemainingMs : 2800);
  }

  function dismissCompactNotifPopup({ fromAutoHide = false } = {}) {
    if (!compactNotifActive) return;
    const shouldStayExpanded = compactNotifWasExpandedBefore;
    const restoreView = compactNotifPrevView || "hero";
    exitCompactNotifState();
    if (els.radarBanner && !els.radarBanner.hidden) {
      clearRadarAutoHideTimer();
      activeRadarAlert = null;
      els.radarBanner.hidden = true;
    }
    if (shouldStayExpanded && (!fromAutoHide || isStageHovered() || !canAutoCollapse())) {
      setStageView(restoreView);
      refreshExpandedTargetHeight();
      startSpring();
    } else if (shouldStayExpanded) {
      setStageView(restoreView);
      refreshExpandedTargetHeight();
      startSpring();
    } else {
      wasCollapsedBeforeMomentary = false;
      clearMomentaryExpansionTimer();
      setNotchExpanded(false, { force: true });
    }
  }

  function openCompactNotifTarget({ preferPanel = false } = {}) {
    const entry = activeCompactNotif;
    exitCompactNotifState();
    compactNotifWasExpandedBefore = false;
    wasCollapsedBeforeMomentary = false;
    clearMomentaryExpansionTimer();

    if (entry?.isRadar) {
      setNotifSection("radar", { animate: false });
    }
    clearTimeout(briefPreviewTimer);
    setActiveBrief("notif", { syncView: false });
    if (!notchExpanded) {
      setNotchExpanded(true, { view: "notifs", silent: true });
    } else {
      setStageView("notifs");
      refreshExpandedTargetHeight();
      startSpring();
    }
  }

  function showCompactNotification(entry = {}) {
    const compactEl = els.stageCompactNotif || $("stageCompactNotif");
    if (!compactEl || !els.stage) return false;

    if (!compactNotifActive) {
      compactNotifWasExpandedBefore = Boolean(notchExpanded && !wasCollapsedBeforeMomentary);
      compactNotifPrevView = stageView || "hero";
    }

    clearMomentaryExpansionTimer();
    clearTimeout(notchCollapseTimer);
    clearTimeout(notchAutoExpandTimer);

    const avatarImg = els.compactNotifAvatarImg || $("compactNotifAvatarImg");
    const cardEl = els.compactNotifCard || $("compactNotifCard");
    const brandEl = els.compactNotifBrand || $("compactNotifBrand");
    const appEl = els.compactNotifApp || $("compactNotifApp");
    const timeEl = els.compactNotifTime || $("compactNotifTime");
    const closeBtn = els.compactNotifCloseBtn || $("compactNotifCloseBtn");
    const scrollEl = els.compactNotifScroll || $("compactNotifScroll");
    const titleEl = els.compactNotifTitle || $("compactNotifTitle");
    const bodyEl = els.compactNotifBody || $("compactNotifBody");

    const sk = skin();
    const desiredMood = pet.sleeping && !isAutoSleeping
      ? "sleeping"
      : (entry.mood && sk?.states?.[entry.mood] ? entry.mood : (agentWorking ? "working" : "happy"));
    const spriteSrc = spriteFor(desiredMood) || sk?.sprites?.idle || "skins/hana/idle.webp";
    if (avatarImg && avatarImg.getAttribute?.("src") !== spriteSrc) {
      avatarImg.src = spriteSrc;
    }

    const accentColor = String(entry.color || "#38bdf8");
    const brandName = String(entry.brand || "system");
    const svgMarkup = String(entry.svg || window.MEKA_ICONS?.UI_ICONS?.bell || "").trim();

    if (cardEl) {
      cardEl.style?.setProperty?.("--brand-color", accentColor);
    }
    if (brandEl) {
      setAttrIfChanged(brandEl, "data-brand", brandName);
      brandEl.style?.setProperty?.("--brand-color", accentColor);
      if (brandEl.style) brandEl.style.color = accentColor;
      if (svgMarkup && brandEl.innerHTML !== svgMarkup) {
        brandEl.innerHTML = svgMarkup;
      }
    }
    const cleanAppLabel = stripNotificationUrls(entry.appLabel || "Notificación") || "Notificación";
    if (appEl) {
      setTextIfChanged(appEl, cleanAppLabel);
    }
    if (timeEl) {
      setTextIfChanged(timeEl, formatNotifTime(entry.time ?? (Date.now() / 1000)));
    }
    if (closeBtn && !String(closeBtn.innerHTML || "").includes("<svg")) {
      const closeSvg = window.MEKA_ICONS?.UI_ICONS?.close;
      if (closeSvg) closeBtn.innerHTML = closeSvg;
      else closeBtn.textContent = "✕";
    }

    const cleanTitle = stripNotificationUrls(entry.title || "");
    const cleanBody = stripNotificationUrls(entry.body || "");
    if (titleEl) {
      setTextIfChanged(titleEl, cleanTitle || (!cleanBody ? cleanAppLabel : ""));
      titleEl.hidden = !cleanTitle && Boolean(cleanBody);
    }
    if (bodyEl) {
      setTextIfChanged(bodyEl, cleanBody);
      bodyEl.hidden = !cleanBody;
    }
    if (scrollEl) {
      scrollEl.scrollTop = 0;
    }

    if (!notchExpanded) {
      setNotchExpanded(true, { view: "hero", silent: true });
    }

    activeCompactNotif = { ...entry };
    compactNotifActive = true;
    compactEl.hidden = false;
    els.stage.classList.add("is-compact-notif");

    if (heightUpdateRafId !== null) {
      cancelAnimationFrame(heightUpdateRafId);
      heightUpdateRafId = null;
    }
    refreshExpandedTargetHeight();
    widthSpring.setParams(4.2, 0.88, 0.16);
    heightSpring.setParams(4.2, 0.88, 0.16);
    radiusSpring.setParams(4.2, 0.88, 0.16);
    startSpring();

    compactNotifHovered = isStageHovered();
    scheduleCompactNotifAutoHide(COMPACT_NOTIF_AUTO_HIDE_MS);
    return true;
  }

  function showRadarAlert(d = {}) {
    const payload = d && typeof d === "object" ? d : {};
    const app = stripNotificationUrls(payload.app || "") || "Radar de Novedades";
    const rawCategory = cleanFreeGameText(payload.category || "", 80);
    const isFreeGames = isFreeGamesCategory(rawCategory);
    const category = isFreeGames ? "Juegos gratis" : (stripNotificationUrls(rawCategory) || "Radar de Novedades");
    const safeStoreUrl = isFreeGames ? sanitizeRadarUrl(payload.url, category) : "";
    const storeHost = isFreeGames ? extractAllowedStoreHost(safeStoreUrl) : "";
    if (isFreeGames && (!safeStoreUrl || !storeHost)) {
      console.warn("[MEKA] radar.alert de Juegos gratis rechazado por URL inválida:", payload.url);
      return;
    }
    const rawTitle = String(payload.title || "").trim();
    const title = isFreeGames
      ? (cleanFreeGameText(rawTitle, 200) || "Juego gratis")
      : (stripNotificationUrls(rawTitle) || "Novedad en el Radar");
    const rawSummary = String(payload.summary || "").trim();
    const summary = isFreeGames
      ? cleanFreeGameText(rawSummary, 1000)
      : stripNotificationUrls(rawSummary);
    const categoryKey = String(payload.category_key || "").trim();
    const source = isFreeGames ? cleanFreeGameText(payload.source || "", 60) : stripNotificationUrls(payload.source || "");
    const franchise = String(payload.franchise || "").trim();
    const tags = Array.isArray(payload.tags) ? payload.tags.map((t) => String(t || "").trim()).filter(Boolean) : [];
    const badge = isFreeGames
      ? (cleanFreeGameText(payload.badge || "GRATIS", 40) || "GRATIS")
      : String(payload.badge || "").trim();
    const radarAumid = "meka.radar.novedades";
    const detectTitle = [isFreeGames ? title : (rawTitle || title), franchise, source].filter(Boolean).join(" · ");
    const detectBody = [category, categoryKey, ...tags, isFreeGames ? summary : (rawSummary || summary)].filter(Boolean).join(" · ");

    let brandSpec = null;
    try { brandSpec = getNotificationBrandSpec(app, detectTitle, detectBody, radarAumid); } catch (_) { brandSpec = null; }
    const brandColor = typeof brandSpec?.color === "string" ? brandSpec.color.trim() : "";
    const accentColor = payload.color ? sanitizeRadarColor(payload.color) : sanitizeRadarColor(brandColor);
    const iconColor = brandColor || accentColor;

    const displayBody = isFreeGames
      ? [badge, summary].filter(Boolean).join(" · ")
      : stripNotificationUrls([badge, source || (category !== app ? category : ""), summary].filter(Boolean).join(" · "));
    const radarBadgeUpper = badge.toUpperCase();
    const inferredRadarKind = String(payload.kind || "").trim() ||
      (radarBadgeUpper === "NUEVO" ? "new"
        : (radarBadgeUpper === "ÚLTIMO DÍA" || radarBadgeUpper === "SE VA PRONTO" ? "ending_soon"
          : (radarBadgeUpper === "MAÑANA" || radarBadgeUpper === "PRÓXIMO" ? "upcoming" : "today")));
    const savedRecord = pushRadarAlertToInbox({
      radarId: payload.id,
      app,
      title,
      displayBody,
      detectTitle,
      detectBody,
      aumid: radarAumid,
      category,
      url: isFreeGames ? safeStoreUrl : "",
      time: payload.receivedAt ?? payload.created_at ?? payload.timestamp ?? payload.ts ?? payload.time,
      startDate: String(payload.start_date || payload.startDate || "").trim(),
      endDate: String(payload.end_date || payload.endDate || "").trim(),
      eventTime: String(payload.event_time || payload.eventTime || "").trim(),
      radarKind: inferredRadarKind,
      badge,
      sessionLive: true,
    });

    // En modo concentración guardamos la alerta en bandeja sin interrumpir con banners ni popups.
    if (focusActive) return;

    activeRadarAlert = {
      id: String(payload.id || ""),
      app,
      title,
      summary,
      category,
      categoryKey,
      source,
      franchise,
      tags,
      badge,
      kind: inferredRadarKind,
      eventTime: String(payload.event_time || payload.eventTime || "").trim(),
      brand: String(brandSpec?.brand || "radar_novedades"),
      color: accentColor,
      url: isFreeGames ? safeStoreUrl : "",
    };

    const svgMarkup = typeof brandSpec?.svg === "string" ? brandSpec.svg.trim() : "";
    if (els.radarBannerIcon) {
      if (svgMarkup) {
        els.radarBannerIcon.innerHTML = svgMarkup;
        setAttrIfChanged(els.radarBannerIcon, "data-brand", String(brandSpec.brand || "radar_novedades"));
        els.radarBannerIcon.style?.setProperty?.("--brand-color", iconColor);
        if (els.radarBannerIcon.style) els.radarBannerIcon.style.color = iconColor;
      } else {
        els.radarBannerIcon.textContent = brandSpec?.emoji || "📡";
        setAttrIfChanged(els.radarBannerIcon, "data-brand", null);
        els.radarBannerIcon.style?.removeProperty?.("--brand-color");
        els.radarBannerIcon.style?.removeProperty?.("color");
      }
    }
    if (els.radarBannerCategory) els.radarBannerCategory.textContent = category;
    if (els.radarBannerBadge) {
      els.radarBannerBadge.textContent = badge;
      els.radarBannerBadge.hidden = !badge;
    }
    if (els.radarBannerTitle) els.radarBannerTitle.textContent = title;
    if (els.radarBannerSummary) {
      els.radarBannerSummary.textContent = summary;
      els.radarBannerSummary.hidden = !summary;
    }
    if (els.radarOpenBtn) {
      if (isFreeGames && storeHost && safeStoreUrl) {
        setRadarOpenButtonLabel(els.radarOpenBtn, `Abrir en ${storeHost}`);
        els.radarOpenBtn.hidden = false;
      } else {
        els.radarOpenBtn.hidden = true;
      }
    }

    const badgeUpper = badge.toUpperCase();
    const targetMood = badgeUpper === "HOY" || badgeUpper === "NUEVO" || isFreeGames ? "surprise" : "curious";
    setState(targetMood);
    spawnParticles("sparkle", 3);

    if (!isFreeGames) {
      if (badgeUpper === "NUEVO" || inferredRadarKind === "new") {
        triggerSituationalProactivity("radar_new", { title, category, source, badge });
      } else if (badgeUpper === "ÚLTIMO DÍA" || badgeUpper === "SE VA PRONTO" || inferredRadarKind === "ending_soon") {
        triggerSituationalProactivity("radar_ending_soon", { title, category, source, badge });
      } else if (badgeUpper === "HOY" || inferredRadarKind === "today") {
        triggerSituationalProactivity("radar_today", { title, category, source, badge, eventTime: activeRadarAlert.eventTime || "" });
      }
    }

    if (!isFreeGames && canActivateCompactNotif()) {
      if (els.radarBanner) {
        els.radarBanner.style?.setProperty?.("--radar-accent", accentColor);
        els.radarBanner.hidden = true;
      }
      clearRadarAutoHideTimer();
      showCompactNotification({
        id: savedRecord?.id ?? hashRadarNotifId(payload.id || title),
        isRadar: true,
        url: "",
        appLabel: badge ? `${category} · ${badge}` : category,
        title,
        body: summary || source || "",
        time: savedRecord?.time ?? (Date.now() / 1000),
        brand: String(brandSpec?.brand || "radar_novedades"),
        svg: svgMarkup || window.MEKA_ICONS?.UI_ICONS?.radar || "",
        color: iconColor || accentColor || "#38bdf8",
        mood: badgeUpper === "HOY" ? "happy" : "working",
      });
      return;
    }
    if (isFreeGames && compactNotifActive) exitCompactNotifState();

    if (els.radarBanner) {
      els.radarBanner.style?.setProperty?.("--radar-accent", accentColor);
      els.radarBanner.hidden = false;
    }

    const isUserInteracting =
      (els.menu && !els.menu.hidden) ||
      isAnyStageInputActive() ||
      skinsCardOpen;

    if (!notchExpanded) {
      if (!isUserInteracting) {
        triggerMomentaryExpansion("hero", RADAR_ALERT_AUTO_HIDE_MS);
      } else {
        triggerIslandSubtlePulse(targetMood, badge ? `${badge} · ${title}` : title, {
          pulseKey: "radar",
          brandColor: iconColor,
          brandColor2: accentColor,
          iconSvg: brandSpec?.svg || "",
        });
      }
    } else {
      requestExpandedHeightUpdate();
    }

    radarBannerHovered = isStageHovered();
    scheduleRadarAutoHide(RADAR_ALERT_AUTO_HIDE_MS);
  }

  function hideRadarAlert({ collapseIfMomentary = false } = {}) {
    clearRadarAutoHideTimer();
    activeRadarAlert = null;
    radarAutoHideDeadline = 0;
    radarRemainingMs = 0;
    radarBannerHovered = false;
    if (els.radarBanner) {
      els.radarBanner.hidden = true;
    }
    requestExpandedHeightUpdate();
    if (collapseIfMomentary && wasCollapsedBeforeMomentary && !isStageHovered() && canAutoCollapse()) {
      wasCollapsedBeforeMomentary = false;
      clearMomentaryExpansionTimer();
      setNotchExpanded(false);
    }
  }

  const SPANISH_NUM_WORDS = {
    un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6,
    siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13,
    catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
    diecinueve: 19, veinte: 20, veintiuno: 21, veintiuna: 21, veintidos: 22,
    veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26,
    veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30,
  };

  function foldTaskSpanText(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function replaceSpanishTimeNumberWords(raw) {
    return String(raw || "").replace(
      /\b(treinta|veintinueve|veintiocho|veintisiete|veintiseis|veinticinco|veinticuatro|veintitres|veintidos|veintiuna|veintiuno|veinte|diecinueve|dieciocho|diecisiete|dieciseis|quince|catorce|trece|doce|once|diez|nueve|ocho|siete|seis|cinco|cuatro|tres|dos|una|uno|un)\b(?=\s+(?:minutos?|mins?|m|horas?|hrs?|h|segundos?|segs?|s)\b)/gi,
      (m) => String(SPANISH_NUM_WORDS[foldTaskSpanText(m)] ?? m)
    );
  }

  function formatQuickDurationHuman(deltaMs) {
    const totalSec = Math.max(1, Math.round(deltaMs / 1000));
    if (totalSec < 60) return `en ${totalSec}s`;
    const mins = Math.round(totalSec / 60);
    if (mins < 60) return `en ${mins} min`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `en ${hrs}h ${rem}m` : `en ${hrs}h`;
  }

  function parseQuickTaskSchedule(rawInput, { explicitTime = "", chipOffsetMin = 0, nowMs = Date.now() } = {}) {
    const cleanNowMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const orig = String(rawInput || "").trim().replace(/\s+/g, " ");
    const withoutPrefix = orig
      .replace(/^(?:recuerdame|recu[eé]rdame|recuerda\s*me|recordarme|recuerdeme|no\s+me\s+dejes\s+olvidar|(?:pon|ponme|crea|cr[eé]ame)\s+(?:un\s+)?recordatorio(?:\s+(?:para|de))?|(?:a[nñ]ade|agrega|apunta|anota|recuerda)(?:me)?)(?:\s+(?:que|de))?\s*:?\s*/i, "")
      .trim();

    let working = replaceSpanishTimeNumberWords(withoutPrefix || orig);
    let folded = foldTaskSpanText(working);

    let dueMs = null;
    let relativeMatched = false;

    const quarterMatch = folded.match(/\b(?:en|dentro\s+de)\s+un\s+cuarto\s+de\s+hora\b/);
    const halfMatch = folded.match(/\b(?:en|dentro\s+de)\s+media\s+hora\b/);
    const relMatch = folded.match(/\b(?:en|dentro\s+de)\s+(\d+(?:[.,]\d+)?)\s*(segundos?|segs?|s|minutos?|mins?|m|horas?|hrs?|h|dias?)\b/);

    const stripMatchSpan = (m) => {
      if (!m || m.index == null) return;
      working = `${working.slice(0, m.index)} ${working.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
      folded = foldTaskSpanText(working);
    };

    if (quarterMatch) {
      dueMs = cleanNowMs + 15 * 60_000;
      relativeMatched = true;
      stripMatchSpan(quarterMatch);
    } else if (halfMatch) {
      dueMs = cleanNowMs + 30 * 60_000;
      relativeMatched = true;
      stripMatchSpan(halfMatch);
    } else if (relMatch) {
      const amount = parseFloat(String(relMatch[1]).replace(",", "."));
      const unit = relMatch[2];
      let unitMs = 60_000;
      if (unit.startsWith("s")) unitMs = 1000;
      else if (unit.startsWith("h")) unitMs = 3_600_000;
      else if (unit.startsWith("d")) unitMs = 86_400_000;
      if (Number.isFinite(amount) && amount > 0) {
        dueMs = cleanNowMs + Math.round(amount * unitMs);
        relativeMatched = true;
        stripMatchSpan(relMatch);
      }
    }

    let dayOffset = null;
    if (!relativeMatched) {
      const dayMatch = folded.match(/\b(pasado\s+manana|manana|hoy|esta\s+noche|esta\s+tarde)\b/);
      if (dayMatch) {
        const token = dayMatch[1].replace(/\s+/g, " ");
        if (token.includes("pasado")) dayOffset = 2;
        else if (token === "manana") dayOffset = 1;
        else dayOffset = 0;
        stripMatchSpan(dayMatch);
      }

      let targetHour = null;
      let targetMin = 0;
      const noonMatch = folded.match(/\b(?:a|al)\s+(mediodia|medianoche)\b/);
      const timeMatch = folded.match(
        /\b(?:(?:a|sobre|para)\s+las?\s+)(\d{1,2})(?:[:.](\d{2}))?(?:\s*(?:hrs?|h)\b)?(?:\s*(am|pm|a\.\s?m\.|p\.\s?m\.))?(?:\s+(?:de|en|por)\s+la\s+(manana|tarde|noche|madrugada))?/
      );
      const bareColonMatch = !timeMatch && !noonMatch
        ? folded.match(/\b(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/)
        : null;

      if (noonMatch) {
        targetHour = noonMatch[1] === "medianoche" ? 0 : 12;
        targetMin = 0;
        stripMatchSpan(noonMatch);
      } else if (timeMatch || bareColonMatch) {
        const m = timeMatch || bareColonMatch;
        let hh = parseInt(m[1], 10);
        const mm = m[2] ? parseInt(m[2], 10) : 0;
        const ampm = foldTaskSpanText(m[3] || "").replace(/[.\s]/g, "");
        const period = foldTaskSpanText(m[4] || "");
        if (Number.isFinite(hh) && hh >= 0 && hh <= 23 && Number.isFinite(mm) && mm >= 0 && mm <= 59) {
          if (ampm === "pm" || period === "tarde" || period === "noche") {
            if (hh >= 1 && hh < 12) hh += 12;
          } else if (ampm === "am" || period === "manana" || period === "madrugada") {
            if (hh === 12) hh = 0;
          }
          targetHour = hh;
          targetMin = mm;
          stripMatchSpan(m);
        }
      }

      const cleanExplicit = String(explicitTime || "").trim();
      const chipMins = Number(chipOffsetMin) > 0 ? Number(chipOffsetMin) : 0;
      if (targetHour == null && chipMins > 0 && dayOffset == null) {
        dueMs = cleanNowMs + chipMins * 60_000;
        relativeMatched = true;
      } else {
        if (targetHour == null && /^\d{1,2}:\d{2}$/.test(cleanExplicit)) {
          const [eh, em] = cleanExplicit.split(":").map((n) => parseInt(n, 10));
          if (Number.isFinite(eh) && eh >= 0 && eh <= 23 && Number.isFinite(em) && em >= 0 && em <= 59) {
            targetHour = eh;
            targetMin = em;
          }
        }
        if (targetHour != null) {
          const d = new Date(cleanNowMs);
          if (dayOffset != null) d.setDate(d.getDate() + dayOffset);
          d.setHours(targetHour, targetMin, 0, 0);
          if (dayOffset == null && d.getTime() <= cleanNowMs) {
            d.setDate(d.getDate() + 1);
          }
          dueMs = d.getTime();
        } else if (dayOffset != null) {
          const d = new Date(cleanNowMs);
          d.setDate(d.getDate() + dayOffset);
          d.setHours(9, 0, 0, 0);
          if (dayOffset === 0 && d.getTime() <= cleanNowMs) {
            d.setTime(cleanNowMs + 60 * 60_000);
          }
          dueMs = d.getTime();
        }
      }
    }

    const cleanTitle = (working || withoutPrefix || orig)
      .replace(/(?:\s+(?:para|antes|el|la|de|del|a|en|por))+\s*$/i, "")
      .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "")
      .trim() || orig;

    if (dueMs == null || !Number.isFinite(dueMs)) {
      return {
        title: cleanTitle,
        dueAtSec: null,
        remindAtSec: null,
        hasSchedule: false,
        humanWhen: "",
      };
    }

    const dueAtSec = Math.round(dueMs) / 1000;
    const dueDate = new Date(dueMs);
    const hhmm = dueDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const deltaMs = dueMs - cleanNowMs;
    const humanWhen = relativeMatched && deltaMs > 0 && deltaMs <= 6 * 3_600_000
      ? `${formatQuickDurationHuman(deltaMs)} · ${hhmm}`
      : formatTaskDue(dueAtSec, dueAtSec, cleanNowMs);

    return {
      title: cleanTitle,
      dueAtSec,
      remindAtSec: dueAtSec,
      hasSchedule: true,
      humanWhen,
    };
  }

  function loadLocalTasksMirror() {
    try {
      const raw = localStorage.getItem(LOCAL_TASKS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveLocalTasksMirror(list) {
    try {
      const clean = Array.isArray(list) ? list.slice(-200) : [];
      localStorage.setItem(LOCAL_TASKS_STORAGE_KEY, JSON.stringify(clean));
    } catch (_) {}
  }

  async function loadPendingTasksFromLocalStore() {
    let fromNative = [];
    if (typeof window.mekaListLocalTasks === "function") {
      try {
        const res = await Promise.resolve(window.mekaListLocalTasks());
        if (Array.isArray(res)) {
          fromNative = res.filter((t) => t && (!t.status || t.status === "pending"));
        }
      } catch (_) {}
    }
    const mirror = loadLocalTasksMirror().filter((t) => t && (!t.status || t.status === "pending"));
    const byId = new Map();
    for (const r of mirror) {
      if (r?.id != null) byId.set(Number(r.id), r);
    }
    for (const r of fromNative) {
      if (r?.id != null) byId.set(Number(r.id), r);
    }
    return Array.from(byId.values()).sort((a, b) => {
      const ta = a.due_at ?? a.remind_at ?? Infinity;
      const tb = b.due_at ?? b.remind_at ?? Infinity;
      return ta - tb;
    });
  }

  async function saveTaskToLocalStore(rec) {
    if (!rec || !rec.title) return rec;
    let saved = {
      id: rec.id != null ? Number(rec.id) : (offlineLocalTaskSeq--),
      core_id: rec.core_id != null ? Number(rec.core_id) : (Number(rec.id) > 0 ? Number(rec.id) : 0),
      title: String(rec.title).trim(),
      due_at: rec.due_at != null && Number.isFinite(Number(rec.due_at)) ? Number(rec.due_at) : null,
      remind_at: rec.remind_at != null && Number.isFinite(Number(rec.remind_at)) ? Number(rec.remind_at) : null,
      reminded_at: rec.reminded_at != null && Number.isFinite(Number(rec.reminded_at)) ? Number(rec.reminded_at) : null,
      status: rec.status || "pending",
      private: Boolean(rec.private),
      synced_core: Boolean(rec.synced_core || Number(rec.core_id || rec.id) > 0),
      created_at: rec.created_at || (Date.now() / 1000),
    };
    if (typeof window.mekaSaveLocalTask === "function") {
      try {
        const nativeSaved = await Promise.resolve(window.mekaSaveLocalTask(saved));
        if (nativeSaved && typeof nativeSaved === "object" && nativeSaved.id != null) {
          saved = { ...saved, ...nativeSaved };
        }
      } catch (_) {}
    }
    const mirror = loadLocalTasksMirror();
    const idx = mirror.findIndex((it) => Number(it.id) === Number(saved.id) || (saved.core_id > 0 && Number(it.core_id || it.id) === Number(saved.core_id)));
    if (idx !== -1) mirror[idx] = saved;
    else mirror.push(saved);
    saveLocalTasksMirror(mirror);
    return saved;
  }

  async function actOnLocalTaskStore(id, action, minutes = 0) {
    const numId = Number(id);
    if (!Number.isFinite(numId) || numId === 0) return false;
    if (typeof window.mekaActLocalTask === "function") {
      try {
        await Promise.resolve(window.mekaActLocalTask(numId, String(action), Number(minutes) || 0));
      } catch (_) {}
    }
    const mirror = loadLocalTasksMirror();
    const idx = mirror.findIndex((it) => Number(it.id) === numId || Number(it.core_id) === numId);
    if (idx !== -1) {
      if (action === "done") mirror[idx].status = "done";
      else if (action === "reopen") mirror[idx].status = "pending";
      else if (action === "delete") mirror.splice(idx, 1);
      else if (action === "reminded") mirror[idx].reminded_at = Date.now() / 1000;
      else if (action === "snooze") {
        const mins = Math.max(1, Number(minutes) || 10);
        mirror[idx].status = "pending";
        mirror[idx].remind_at = Date.now() / 1000 + mins * 60;
        mirror[idx].reminded_at = null;
      }
      saveLocalTasksMirror(mirror);
    }
    return true;
  }

  function buildTaskReminderKey(id, remindSec) {
    return `${Number(id)}:${Math.round(Number(remindSec) || 0)}`;
  }

  function wasTaskReminderRecentlyFiredLocally(taskId, dueSec, nowMs = Date.now()) {
    if (taskId == null) return false;
    const key = dueSec != null ? buildTaskReminderKey(taskId, dueSec) : null;
    if (key && firedTaskReminderKeys.has(key)) return true;
    const lastIdAt = firedTaskReminderKeys.get(`id:${Number(taskId)}`);
    return Boolean(lastIdAt && nowMs - lastIdAt < 120_000);
  }

  function fireDueTaskReminder(task, remindSec) {
    if (!task) return;
    const nowMs = Date.now();
    const exactKey = buildTaskReminderKey(task.id, remindSec);
    if (firedTaskReminderKeys.has(exactKey)) return;
    firedTaskReminderKeys.set(exactKey, nowMs);
    firedTaskReminderKeys.set(`id:${Number(task.id)}`, nowMs);
    task.reminded_at = nowMs / 1000;
    void actOnLocalTaskStore(task.id, "reminded");

    const avatarName = getCleanAvatarName(skin());
    const whenText = formatTaskDue(task.due_at, task.remind_at, nowMs);
    const title = String(task.title || "Recordatorio pendiente").trim();
    const reminderText = `⏰ Te recuerdo: ${title}`;

    showProactiveAlert({
      kind: "reminder",
      taskId: task.id,
      title: `${title}${whenText !== "Sin fecha" ? ` · ${whenText}` : ""}`,
      kicker: `⏰ Recordatorio de ${avatarName}`,
      icon: "⏰",
      showTaskActions: Boolean(task.id),
      mood: "surprise",
      skipPulse: true,
    });
    say(reminderText, {
      duration: 7500,
      forceExpand: Boolean(pet.autoExpandEvents),
      directToDock: true,
      dockTone: "reminder",
      dockBadge: task.private ? "🔒 Recordatorio" : "⏰ Recordatorio",
      pulseState: "surprise",
      pulseText: title,
    });
    renderPendingTasks();
    schedulePendingTaskAlarm();
  }

  function schedulePendingTaskAlarm() {
    clearTimeout(taskAlarmTimer);
    taskAlarmTimer = null;
    const nowMs = Date.now();
    let earliestTask = null;
    let earliestMs = Infinity;

    for (const task of pendingTasks) {
      if (!task || (task.status && task.status !== "pending")) continue;
      if (task.reminded_at != null && Number.isFinite(Number(task.reminded_at))) continue;
      const rawSec = task.remind_at ?? task.due_at;
      if (rawSec == null || !Number.isFinite(Number(rawSec))) continue;
      const fireMs = Number(rawSec) * 1000;
      const key = buildTaskReminderKey(task.id, rawSec);
      if (firedTaskReminderKeys.has(key)) continue;
      if (fireMs < earliestMs) {
        earliestMs = fireMs;
        earliestTask = { task, rawSec: Number(rawSec) };
      }
    }

    if (!earliestTask) return;
    const delayMs = Math.max(0, earliestMs - nowMs);
    if (delayMs === 0 && (nowMs - earliestMs) <= 300_000) {
      fireDueTaskReminder(earliestTask.task, earliestTask.rawSec);
      return;
    }
    if (delayMs > 0) {
      const clampedDelay = Math.min(delayMs, 2_147_000_000);
      taskAlarmTimer = setTimeout(() => {
        taskAlarmTimer = null;
        if (clampedDelay < delayMs) {
          schedulePendingTaskAlarm();
          return;
        }
        fireDueTaskReminder(earliestTask.task, earliestTask.rawSec);
      }, clampedDelay);
    }
  }

  function formatTaskDue(dueAt, remindAt, nowMs = Date.now()) {
    const ts = remindAt ?? dueAt;
    if (!ts || !Number.isFinite(Number(ts))) return "Sin fecha";
    const ms = Number(ts) * 1000;
    const date = new Date(ms);
    if (isNaN(date.getTime())) return "Sin fecha";
    const now = new Date(nowMs);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const taskDayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const dayDiff = Math.round((taskDayStart - todayStart) / 86_400_000);
    const timeStr = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const diffMs = ms - nowMs;

    if (diffMs > 0 && diffMs < 60_000) {
      const secs = Math.max(1, Math.ceil(diffMs / 1000));
      return `⏰ en ${secs}s · ${timeStr}`;
    }
    if (diffMs >= 60_000 && diffMs < 3_600_000) {
      const mins = Math.max(1, Math.round(diffMs / 60_000));
      return `⏰ en ${mins}m · ${timeStr}`;
    }

    let label;
    if (dayDiff === 0) label = `Hoy ${timeStr}`;
    else if (dayDiff === 1) label = `Mañana ${timeStr}`;
    else if (dayDiff === -1) label = `Ayer ${timeStr}`;
    else {
      const dateStr = date.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
      label = `${dateStr} ${timeStr}`;
    }
    return ms < nowMs ? `Vencida · ${label}` : label;
  }

  function renderPendingTasks() {
    const count = pendingTasks.length;
    const isTasksSection = notifSection === "tasks";
    if (els.taskCountBadge) {
      els.taskCountBadge.textContent = String(count);
    }
    const tasksSec = els.proactiveTasksSection || $("proactiveTasksSection");
    if (tasksSec) {
      tasksSec.hidden = !isTasksSection;
    }
    const quickForm = els.taskQuickForm || $("taskQuickForm");
    if (quickForm) {
      quickForm.hidden = !isTasksSection;
    }
    if (els.stageNotifEmpty && isTasksSection) {
      els.stageNotifEmpty.hidden = true;
    }
    if (!els.stageTaskList) return;

    if (count === 0) {
      const emptyEl = document.createElement("div");
      emptyEl.className = "task-empty-msg";
      emptyEl.textContent = "Sin pendientes ni recordatorios";
      if (typeof els.stageTaskList.replaceChildren === "function") {
        els.stageTaskList.replaceChildren(emptyEl);
      } else {
        els.stageTaskList.innerHTML = "";
        els.stageTaskList.appendChild?.(emptyEl);
      }
      requestExpandedHeightUpdate();
      return;
    }

    const fragment = document.createDocumentFragment();
    const nowMs = Date.now();
    for (const task of pendingTasks) {
      const item = document.createElement("div");
      const dueTs = task.remind_at ?? task.due_at;
      const dueMs = dueTs ? Number(dueTs) * 1000 : null;
      const isOverdue = Boolean(dueMs && dueMs < nowMs);
      const isDueSoon = Boolean(dueMs && !isOverdue && (dueMs - nowMs) <= 20 * 60_000);
      item.className = `task-item${isOverdue ? " is-overdue" : ""}${isDueSoon ? " is-due-soon" : ""}`;
      item.setAttribute("role", "listitem");
      item.dataset.taskId = String(task.id);

      const info = document.createElement("div");
      info.className = "task-item__head";

      const titleEl = document.createElement("strong");
      titleEl.className = "task-item__title";
      titleEl.textContent = task.title || "Tarea pendiente";

      const metaEl = document.createElement("span");
      metaEl.className = "task-item__meta";
      const whenText = formatTaskDue(task.due_at, task.remind_at, nowMs);
      metaEl.textContent = task.private ? `🔒 ${whenText}` : whenText;

      info.append(titleEl, metaEl);

      const actions = document.createElement("div");
      actions.className = "task-item__actions";

      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "task-btn task-btn--done";
      doneBtn.dataset.taskAction = "done";
      doneBtn.dataset.taskId = String(task.id);
      doneBtn.title = "Marcar como hecha";
      doneBtn.setAttribute("aria-label", `Completar ${task.title || "tarea"}`);
      doneBtn.textContent = "✓";

      const snoozeBtn = document.createElement("button");
      snoozeBtn.type = "button";
      snoozeBtn.className = "task-btn task-btn--snooze";
      snoozeBtn.dataset.taskAction = "snooze";
      snoozeBtn.dataset.taskId = String(task.id);
      snoozeBtn.dataset.minutes = "10";
      snoozeBtn.title = "Posponer 10 minutos";
      snoozeBtn.setAttribute("aria-label", `Posponer ${task.title || "tarea"} 10 minutos`);
      snoozeBtn.textContent = "💤 10m";

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "task-btn task-btn--delete";
      deleteBtn.dataset.taskAction = "delete";
      deleteBtn.dataset.taskId = String(task.id);
      deleteBtn.title = "Eliminar tarea";
      deleteBtn.setAttribute("aria-label", `Eliminar ${task.title || "tarea"}`);
      deleteBtn.textContent = "✕";

      actions.append(doneBtn, snoozeBtn, deleteBtn);
      item.append(info, actions);
      fragment.append(item);
    }

    els.stageTaskList.replaceChildren(fragment);
    requestExpandedHeightUpdate();
  }

  async function syncOfflineLocalTasksToCore(cfg) {
    if (!cfg) return;
    const localItems = await loadPendingTasksFromLocalStore();
    for (const item of localItems) {
      if (!item || item.synced_core || Number(item.id) > 0) continue;
      try {
        const res = await fetch(`${cfg.baseUrl}/v1/users/${encodeURIComponent(proactiveUser)}/tasks`, {
          method: "POST",
          headers: { ...cfg.headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            title: item.title,
            ...(item.due_at != null ? { due_at: item.due_at } : {}),
            ...(item.remind_at != null ? { remind_at: item.remind_at } : {}),
            private: Boolean(item.private),
            source: "pet",
          }),
        });
        if (!res.ok) continue;
        const created = await res.json();
        const coreId = Number(created?.id);
        await actOnLocalTaskStore(item.id, "delete");
        if (Number.isFinite(coreId) && coreId > 0) {
          await saveTaskToLocalStore({ ...created, core_id: coreId, synced_core: true });
        }
      } catch (_) {}
    }
  }

  async function fetchPendingTasks(wsUrlOverride, tokenOverride) {
    const cfg = coreHttpConfig(wsUrlOverride, tokenOverride);
    const localItems = await loadPendingTasksFromLocalStore();
    if (!cfg) {
      pendingTasks = localItems;
      renderPendingTasks();
      schedulePendingTaskAlarm();
      return pendingTasks;
    }
    try {
      await syncOfflineLocalTasksToCore(cfg);
      const res = await fetch(
        `${cfg.baseUrl}/v1/users/${encodeURIComponent(proactiveUser)}/tasks?status=pending`,
        { headers: cfg.headers }
      );
      if (!res.ok) {
        console.warn(`[MEKA] GET /v1/users/${proactiveUser}/tasks respondió HTTP ${res.status}`);
        if (localItems.length > 0 && pendingTasks.length === 0) {
          pendingTasks = localItems;
          renderPendingTasks();
          schedulePendingTaskAlarm();
        }
        return pendingTasks;
      }
      const data = await res.json();
      const coreTasks = Array.isArray(data?.tasks) ? data.tasks : [];
      const offlinePending = (await loadPendingTasksFromLocalStore()).filter((t) => !t.synced_core && Number(t.id) < 0);
      for (const ct of coreTasks) {
        if (ct && ct.id != null) {
          await saveTaskToLocalStore({ ...ct, core_id: Number(ct.id), synced_core: true });
        }
      }
      pendingTasks = [...coreTasks, ...offlinePending].sort((a, b) => {
        const ta = a.remind_at ?? a.due_at ?? Infinity;
        const tb = b.remind_at ?? b.due_at ?? Infinity;
        return ta - tb;
      });
      renderPendingTasks();
      schedulePendingTaskAlarm();
      return pendingTasks;
    } catch (err) {
      reportCoreFetchError(`/v1/users/${proactiveUser}/tasks`, err);
      pendingTasks = localItems;
      renderPendingTasks();
      schedulePendingTaskAlarm();
      return pendingTasks;
    }
  }

  async function sendTaskAction(id, action, minutes) {
    if (id == null) return;
    const numId = Number(id);
    const payload = {
      id: numId,
      action,
      ...(minutes ? { minutes: Number(minutes) } : {}),
    };
    logActivity("user.task", `${action}:${numId}`);
    await actOnLocalTaskStore(numId, action, minutes);

    if (numId < 0) {
      if (action === "done" || action === "delete") {
        pendingTasks = pendingTasks.filter((t) => Number(t.id) !== numId);
      } else if (action === "snooze") {
        const idx = pendingTasks.findIndex((t) => Number(t.id) === numId);
        if (idx !== -1) {
          const mins = Math.max(1, Number(minutes) || 10);
          pendingTasks[idx].remind_at = Date.now() / 1000 + mins * 60;
          pendingTasks[idx].reminded_at = null;
        }
      }
      renderPendingTasks();
      schedulePendingTaskAlarm();
      return;
    }

    let sentViaWs = false;
    if (core.connected) {
      try {
        core.send({ type: "user.task", data: payload });
        sentViaWs = true;
      } catch {
        sentViaWs = false;
      }
    }

    if (!sentViaWs) {
      const cfg = coreHttpConfig();
      if (cfg) {
        try {
          const res = await fetch(
            `${cfg.baseUrl}/v1/users/${encodeURIComponent(proactiveUser)}/tasks/${encodeURIComponent(numId)}`,
            {
              method: "POST",
              headers: { ...cfg.headers, "Content-Type": "application/json" },
              body: JSON.stringify({
                action,
                ...(minutes ? { minutes: Number(minutes) } : {}),
              }),
            }
          );
          if (!res.ok) {
            console.warn(`[MEKA] POST /v1/users/${proactiveUser}/tasks/${numId} respondió HTTP ${res.status}`);
          }
        } catch (err) {
          reportCoreFetchError(`/v1/users/${proactiveUser}/tasks/${numId}`, err);
        }
      }
      await fetchPendingTasks();
    } else {
      setTimeout(() => {
        fetchPendingTasks();
      }, 180);
    }
  }

  const HANNA_PROACTIVE_COOLDOWNS_MS = {
    radar_new: 8 * 60 * 1000,
    radar_today: 10 * 60 * 1000,
    radar_ending_soon: 45 * 60 * 1000,
    radar_upcoming_time: 30 * 60 * 1000,
    pending_due_soon: 25 * 60 * 1000,
    notif_burst: 12 * 60 * 1000,
    context_focus: 20 * 60 * 1000,
    context_break: 20 * 60 * 1000,
    power_care: 15 * 60 * 1000,
    session_return: 20 * 60 * 1000,
  };
  const CONTEXT_BREAK_THRESHOLD_MS = 50 * 60 * 1000;

  function getProactiveTimeOfDay(nowMs = Date.now()) {
    const h = new Date(nowMs).getHours();
    if (h >= 6 && h < 12) return "morning";
    if (h >= 12 && h < 19) return "afternoon";
    if (h >= 19 && h < 23) return "evening";
    return "late_night";
  }

  function resolveProactiveSpeakerName() {
    if (pet.skin === "hana") return "Hanna";
    return getCleanAvatarName(skin()) || "Hanna";
  }

  const HANNA_PROACTIVE_PRESETS = {
    radar_new: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.radar_new,
      dockTone: "nudge",
      badge: ({ speakerName }) => `📡 ${speakerName} · Nuevo en Radar`,
      brandKey: "radar_novedades",
      text: ({ payload }) => {
        const cleanTitle = stripNotificationUrls(payload?.title || "");
        const cat = stripNotificationUrls(payload?.category || "");
        const catHint = cat && cat !== "Radar de Novedades" ? ` en ${cat}` : "";
        return cleanTitle
          ? `Acaba de entrar algo nuevo al Radar${catHint}: «${cleanTitle}». Lo dejé guardado en esta sesión.`
          : `Llegó una novedad nueva a tu Radar${catHint}. La guardé en esta sesión para que la revises.`;
      },
    },
    radar_ending_soon: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.radar_ending_soon,
      dockTone: "nudge",
      badge: ({ speakerName }) => `⏳ ${speakerName} · Por terminar`,
      brandKey: "radar_novedades",
      text: ({ payload }) => {
        const cleanTitle = stripNotificationUrls(payload?.title || "");
        const isLastDay = String(payload?.badge || "").toUpperCase().includes("ÚLTIMO");
        if (cleanTitle) {
          return isLastDay
            ? `Hoy es el último día de «${cleanTitle}» en tu Radar. Si te interesa, conviene checarlo antes de que se vaya.`
            : `Ojo: «${cleanTitle}» termina muy pronto en tu Radar. Te aviso para que no se te pase.`;
        }
        return "Tienes un evento en Radar que termina muy pronto; dale un vistazo cuando tengas un respiro.";
      },
    },
    radar_upcoming_time: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.radar_upcoming_time,
      dockTone: "nudge",
      badge: ({ speakerName }) => `🕒 ${speakerName} · Próximo evento`,
      brandKey: "radar_novedades",
      text: ({ payload }) => {
        const cleanTitle = stripNotificationUrls(payload?.title || "");
        const mins = Math.max(1, Math.round(Number(payload?.minutesUntil) || 15));
        const timeStr = String(payload?.eventTime || "").trim();
        const atPart = timeStr ? ` (${timeStr})` : "";
        return cleanTitle
          ? `Faltan ~${mins} min para «${cleanTitle}»${atPart} en tu Radar.`
          : `Un evento de tu Radar arranca en ~${mins} min${atPart}.`;
      },
    },
    pending_due_soon: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.pending_due_soon,
      dockTone: "nudge",
      badge: ({ speakerName }) => `⏰ ${speakerName} · Pendiente`,
      text: ({ payload }) => {
        const cleanTitle = String(payload?.title || "un pendiente").trim();
        if (payload?.overdue) {
          return `Oye, tienes pendiente vencido «${cleanTitle}» en tu lista. ¿Lo hacemos ahora o lo pospones?`;
        }
        const mins = Math.max(1, Math.round(Number(payload?.minutesUntil) || 5));
        return `En ${mins} min toca tu recordatorio «${cleanTitle}». Te aviso puntual cuando llegue la hora.`;
      },
    },
    radar_today: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.radar_today,
      dockTone: "nudge",
      badge: ({ speakerName }) => `📡 ${speakerName} · Radar`,
      brandKey: "radar_novedades",
      text: ({ timeOfDay, payload }) => {
        const rawCat = stripNotificationUrls(payload?.category || "");
        const hint = rawCat && rawCat !== "Radar de Novedades" ? ` de ${rawCat}` : "";
        if (timeOfDay === "morning") {
          return `Arrancando el día hay una novedad marcada para hoy en tu Radar${hint}. Cuando hagas una pausa puedes verla en el Roadmap.`;
        }
        if (timeOfDay === "late_night") {
          return `Salió una novedad de hoy en el Radar${hint}. La dejé guardada en tu sección Radar para cuando descanses.`;
        }
        return `Oye, acaba de llegar una novedad de hoy en tu Radar${hint}. Cuando tengas un respiro le echamos un vistazo en el Roadmap.`;
      },
    },
    notif_burst: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.notif_burst,
      dockTone: "nudge",
      badge: ({ speakerName }) => `💬 ${speakerName} · Bandeja`,
      text: ({ timeOfDay, payload }) => {
        const count = Math.max(3, Number(payload?.count) || 3);
        if (timeOfDay === "morning") {
          return `Tu mañana arrancó movida: ya van ${count} avisos en tu bandeja. Sigue en lo tuyo y luego los repasamos.`;
        }
        if (timeOfDay === "late_night") {
          return `Entraron ${count} avisos seguidos a esta hora; los guardé en Notificaciones para no distraerte.`;
        }
        return `Tu bandeja se puso concurrida: llegaron ${count} avisos seguidos. Los tengo ordenados cuando quieras revisarlos.`;
      },
    },
    context_focus: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.context_focus,
      dockTone: "idle",
      badge: ({ speakerName, payload, isBreak }) => {
        if (isBreak) return `☕ ${speakerName} · Descanso`;
        return payload?.mode === "gaming" ? `🎮 ${speakerName} · Gaming` : `💻 ${speakerName} · Enfoque`;
      },
      text: ({ timeOfDay, skinName, payload, isBreak }) => {
        const mode = String(payload?.mode || "coding").toLowerCase();
        const appHint = payload?.app ? ` en ${payload.app}` : "";
        if (isBreak) {
          if (timeOfDay === "late_night") {
            return mode === "gaming"
              ? `Llevas más de 50 min jugando${appHint} y ya es noche. Toma agua y descansa la vista un par de minutos.`
              : `Llevas más de 50 min seguidos programando${appHint} y ya es tarde. Estira los hombros y toma agua.`;
          }
          return mode === "gaming"
            ? `Llevas más de 50 min en partida${appHint}. Una pausa breve de 2 min te mantiene con buen ritmo.`
            : `Llevas más de 50 min de enfoque continuo${appHint}. Haz una micro-pausa, hidrátate y descansa los ojos.`;
        }
        if (mode === "gaming") {
          return timeOfDay === "late_night"
            ? `Modo gaming nocturno${appHint} activado. ${skinName} queda en guardia silenciosa para no tapar tu partida.`
            : `Modo gaming${appHint} listo. Dejo tus avisos ordenados en segundo plano mientras juegas.`;
        }
        if (timeOfDay === "morning") {
          return `Buen arranque de código${appHint}. Te acompaño en silencio mientras avanzas.`;
        }
        if (timeOfDay === "late_night") {
          return `Sesión nocturna${appHint}. ${skinName} mantiene el radar tranquilo para que te concentres.`;
        }
        return `Modo enfoque${appHint} activo. ${skinName} vigila tus pendientes sin interrumpirte.`;
      },
    },
    power_care: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.power_care,
      dockTone: "nudge",
      badge: ({ speakerName, payload }) =>
        payload?.event === "plugged" ? `🔋 ${speakerName} · Energía` : `🪫 ${speakerName} · Batería`,
      text: ({ timeOfDay, payload }) => {
        const pct = typeof payload?.percent === "number" && Number.isFinite(payload.percent)
          ? `${Math.round(payload.percent)}%`
          : "";
        if (payload?.event === "plugged") {
          const pctPart = pct ? ` (${pct})` : "";
          return timeOfDay === "late_night"
            ? `Cargador conectado${pctPart}. Ya puedes cerrar el día tranquilo o seguir sin quedarte sin batería.`
            : `Energía conectada${pctPart}. Recargando el equipo para seguir a buen ritmo.`;
        }
        const pctPart = pct ? ` al ${pct}` : "";
        return timeOfDay === "late_night"
          ? `Tu batería va${pctPart} sin cargador y ya es tarde; guarda tu progreso antes de que se apague.`
          : `Batería${pctPart} sin cargador. Conviene enchufar el equipo pronto para no perder lo que estés haciendo.`;
      },
    },
    session_return: {
      cooldownMs: HANNA_PROACTIVE_COOLDOWNS_MS.session_return,
      dockTone: "idle",
      badge: ({ speakerName }) => `✨ ${speakerName} · Regreso`,
      text: ({ timeOfDay, skinName, payload }) => {
        const unseen = Math.max(0, Number(payload?.unseenCount ?? notificationInbox.length) || 0);
        const greeting =
          timeOfDay === "morning"
            ? "¡Buenos días! Qué gusto verte por aquí."
            : (timeOfDay === "afternoon"
              ? "¡Buenas tardes! Lista para retomar contigo."
              : (timeOfDay === "evening"
                ? "¡Buenas noches! Bienvenido de vuelta."
                : "¡Hola de nuevo en turno nocturno!"));
        const summary = unseen > 0
          ? ` Tienes ${unseen} notificación${unseen === 1 ? "" : "es"} por revisar.`
          : ` ${skinName} tiene tu bandeja al día.`;
        return `${greeting}${summary}`;
      },
    },
  };

  function triggerSituationalProactivity(trigger, payload = {}) {
    const key = String(trigger || "").trim();
    const preset = Object.hasOwn(HANNA_PROACTIVE_PRESETS, key) ? HANNA_PROACTIVE_PRESETS[key] : null;
    if (!preset) return { triggered: false, reason: "unknown_trigger" };

    const data = payload && typeof payload === "object" ? payload : {};
    if (key === "context_focus" && String(data.mode || "").toLowerCase() === "meeting") {
      if (!focusActive && !pet.sleeping && !isAutoSleeping && !pendingConfirmId && !agentWorking) {
        triggerTempBodyMotion("shush", 2400);
      }
      return { triggered: false, reason: "meeting_shush" };
    }

    if (
      focusActive ||
      pet.sleeping ||
      isAutoSleeping ||
      pendingConfirmId ||
      agentWorking ||
      activeWindowsContext === "meeting"
    ) {
      return { triggered: false, reason: "guard" };
    }

    const now = Date.now();
    const timeOfDay = getProactiveTimeOfDay(now);
    const speakerName = resolveProactiveSpeakerName();
    const skinName = getCleanAvatarName(skin()) || speakerName;

    let cooldownKey = key;
    let cooldownMs = preset.cooldownMs;
    let isBreak = false;

    if (key === "context_focus") {
      const mode = String(data.mode || "normal").toLowerCase();
      if (mode !== "coding" && mode !== "gaming") {
        return { triggered: false, reason: "non_focus_mode" };
      }
      const elapsedMs = Number.isFinite(Number(data.durationMs))
        ? Number(data.durationMs)
        : (contextFocusStartedAt ? Math.max(0, now - contextFocusStartedAt) : 0);
      isBreak = elapsedMs >= CONTEXT_BREAK_THRESHOLD_MS;
      if (isBreak) {
        cooldownKey = "context_break";
        cooldownMs = HANNA_PROACTIVE_COOLDOWNS_MS.context_break;
      } else if (data.prevMode && String(data.prevMode).toLowerCase() === mode) {
        return { triggered: false, reason: "same_mode" };
      }
    }

    const lastAt = proactiveCooldowns.get(cooldownKey) || 0;
    if (lastAt > 0 && now - lastAt < cooldownMs) {
      return { triggered: false, reason: "cooldown", cooldownKey };
    }

    const messageText = preset.text({ timeOfDay, skinName, speakerName, payload: data, isBreak });
    const badgeLabel = preset.badge({ timeOfDay, skinName, speakerName, payload: data, isBreak });
    const isRadarTrigger = key.startsWith("radar_");
    const badgeSvg = isRadarTrigger ? (window.MEKA_ICONS?.UI_ICONS?.radar || "") : "";
    const badgeColor = isRadarTrigger ? "#38bdf8" : "";

    proactiveCooldowns.set(cooldownKey, now);
    if (isBreak && contextFocusStartedAt) {
      contextFocusStartedAt = now;
    }

    updateAgentDock(messageText, {
      tone: preset.dockTone || "nudge",
      badge: badgeLabel,
      brandKey: preset.brandKey || "",
      badgeSvg,
      badgeColor,
      animate: "update",
      speakLabel: speakerName,
    });

    if (key === "session_return" && core.connected) {
      const lastAiAt = proactiveCooldowns.get("session_return_ai") || 0;
      if (lastAiAt === 0 || now - lastAiAt >= HANNA_PROACTIVE_COOLDOWNS_MS.session_return) {
        proactiveCooldowns.set("session_return_ai", now);
        void triggerProactiveCheck({ silentIfEmpty: true });
      }
    }

    return {
      triggered: true,
      trigger: key,
      category: cooldownKey,
      text: messageText,
      badge: badgeLabel,
      tone: preset.dockTone || "nudge",
      timeOfDay,
      skinName,
    };
  }

  function parseRadarHourMinuteMs(eventTimeStr, baseMs = Date.now()) {
    const m = String(eventTimeStr || "").trim().match(/^(\d{1,2})[:.](\d{2})/);
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (!Number.isFinite(hh) || hh < 0 || hh > 23 || !Number.isFinite(mm) || mm < 0 || mm > 59) {
      return null;
    }
    const d = new Date(baseMs);
    d.setHours(hh, mm, 0, 0);
    return d.getTime();
  }

  function evaluateHannaProactivePulse({ source = "heartbeat", nowMs = Date.now() } = {}) {
    if (
      focusActive ||
      pet.sleeping ||
      isAutoSleeping ||
      pendingConfirmId ||
      agentWorking ||
      activeWindowsContext === "meeting"
    ) {
      return { triggered: false, reason: "guard" };
    }

    // 1. Check pending tasks/reminders saved in DB Local / SQLite
    let nearestSoon = null;
    let firstOverdue = null;
    for (const task of pendingTasks) {
      if (!task || (task.status && task.status !== "pending")) continue;
      const tsSec = task.remind_at ?? task.due_at;
      if (tsSec == null || !Number.isFinite(Number(tsSec))) continue;
      const dueMs = Number(tsSec) * 1000;
      const diffMs = dueMs - nowMs;
      if (diffMs < -60_000 && !firstOverdue) {
        firstOverdue = { task, diffMs };
      } else if (diffMs >= 60_000 && diffMs <= 20 * 60_000) {
        if (!nearestSoon || diffMs < nearestSoon.diffMs) {
          nearestSoon = { task, diffMs };
        }
      }
    }
    if (nearestSoon) {
      const res = triggerSituationalProactivity("pending_due_soon", {
        taskId: nearestSoon.task.id,
        title: nearestSoon.task.title,
        minutesUntil: Math.max(1, Math.round(nearestSoon.diffMs / 60_000)),
        overdue: false,
      });
      if (res?.triggered) return res;
    } else if (firstOverdue) {
      const res = triggerSituationalProactivity("pending_due_soon", {
        taskId: firstOverdue.task.id,
        title: firstOverdue.task.title,
        overdue: true,
      });
      if (res?.triggered) return res;
    }

    // 2. Check Radar events for today/imminent start times, ending-soon, and session new alerts
    const todayKey = getLocalDateKey(nowMs);
    let endingSoonItem = null;
    let todayItem = null;

    for (const item of localRadarInbox) {
      if (!item || isRadarRecordExpiredForToday(item, todayKey)) continue;
      const kind = String(item.radarKind || "").toLowerCase();
      const badgeUpper = String(item.badge || "").toUpperCase();
      const isToday = kind === "today" || badgeUpper === "HOY" || item.startDate === todayKey;

      if (isToday && item.eventTime) {
        const startMs = parseRadarHourMinuteMs(item.eventTime, nowMs);
        if (startMs != null) {
          const deltaMs = startMs - nowMs;
          if (deltaMs > 0 && deltaMs <= 30 * 60_000) {
            const res = triggerSituationalProactivity("radar_upcoming_time", {
              title: item.title,
              category: item.app,
              eventTime: item.eventTime,
              minutesUntil: Math.max(1, Math.round(deltaMs / 60_000)),
            });
            if (res?.triggered) return res;
          }
        }
      }

      if (!endingSoonItem && (kind === "ending_soon" || badgeUpper.includes("ÚLTIMO") || badgeUpper.includes("SE VA PRONTO"))) {
        endingSoonItem = item;
      }
      if (!todayItem && isToday) {
        todayItem = item;
      }
    }

    if (endingSoonItem) {
      const res = triggerSituationalProactivity("radar_ending_soon", {
        title: endingSoonItem.title,
        category: endingSoonItem.app,
        badge: endingSoonItem.badge,
      });
      if (res?.triggered) return res;
    }

    if ((source === "radar_seed" || source === "session_return" || source === "startup") && todayItem) {
      const res = triggerSituationalProactivity("radar_today", {
        title: todayItem.title,
        category: todayItem.app,
        badge: todayItem.badge || "HOY",
      });
      if (res?.triggered) return res;
    }

    return { triggered: false, reason: "nothing_imminent" };
  }

  async function refreshProactiveTasks() {
    return fetchPendingTasks();
  }

  async function triggerProactiveCheck(opts = {}) {
    const silentIfEmpty = Boolean(opts && typeof opts === "object" && opts.silentIfEmpty);
    const cfg = coreHttpConfig();
    if (!cfg) {
      if (!silentIfEmpty) {
        say("Conéctate a MEKA Core para revisar tus pendientes ✨", {
          directToDock: true,
          dockTone: "idle",
          dockBadge: "✨ Pendientes",
          forceExpand: Boolean(pet.autoExpandEvents),
          pulseState: "thinking",
        });
      }
      return null;
    }
    try {
      const res = await fetch(`${cfg.baseUrl}/v1/proactive/check`, {
        method: "POST",
        headers: cfg.headers,
      });
      await fetchPendingTasks();
      const data = res.ok ? await res.json() : null;
      if (data?.nudge?.text) {
        if (!core.connected || silentIfEmpty) {
          showProactiveAlert({
            kind: data.nudge.kind || "nudge",
            taskId: null,
            title: data.nudge.text,
            kicker: "💡 Hanna Proactiva",
            icon: "✨",
            showTaskActions: false,
            skipPulse: true,
          });
          say(data.nudge.text, {
            duration: 7500,
            directToDock: true,
            dockTone: "nudge",
            dockBadge: "💡 Hanna",
            forceExpand: silentIfEmpty ? false : Boolean(pet.autoExpandEvents),
          });
        }
        return data;
      }
      if (silentIfEmpty && pendingTasks.length === 0) {
        return data;
      }
      if (!silentIfEmpty && notchExpanded && stageView !== "hero" && !isTaskQuickInputActive()) {
        setStageView("hero");
      }
      if (pendingTasks.length > 0) {
        const preview = pendingTasks.slice(0, 3).map((t) => t.title).join(", ");
        const extra = pendingTasks.length > 3 ? ` y ${pendingTasks.length - 3} más` : "";
        say(`Tienes ${pendingTasks.length} pendiente(s): ${preview}${extra}.`, {
          duration: 7000,
          forceExpand: silentIfEmpty ? false : Boolean(pet.autoExpandEvents),
          directToDock: true,
          dockTone: "reminder",
          dockBadge: "📌 Pendientes",
        });
      } else {
        say("No tienes pendientes ni recordatorios próximos ✅", {
          duration: 5000,
          forceExpand: Boolean(pet.autoExpandEvents),
          directToDock: true,
          dockTone: "idle",
          dockBadge: "✅ Al día",
        });
      }
      return data;
    } catch (err) {
      reportCoreFetchError("POST /v1/proactive/check", err);
      if (!silentIfEmpty) {
        say("No pude consultar tus pendientes ahora mismo.", {
          forceExpand: Boolean(pet.autoExpandEvents),
          directToDock: true,
          dockTone: "error",
          dockBadge: "⚠️ Sin conexión",
          pulseState: "error",
        });
      }
      return null;
    }
  }

  // ------------------------------------------------------------------ contrato de eventos con MEKA Core

  const EVENTS = {
    "agent.working": (d) => {
      agentWorking = true;
      if (pet.sleeping) wake({ quiet: true });
      setBase("working", { interrupt: true });
      if (!focusActive) {
        say(d.task ? `Trabajando en: ${d.task} 📂` : line("working"), {
          directToDock: true,
          dockTone: "working",
          dockBadge: "⚙️ Trabajando",
        });
      }
    },
    "agent.done": (d) => {
      agentWorking = false;
      if (!pet.sleeping) base = "idle";
      if (!focusActive) {
        play("celebrate", d.summary || line("celebrate"), {
          directToDock: true,
          dockTone: "reply",
          dockBadge: "✅ Completado",
        });
      } else {
        show("idle");
      }
    },
    "agent.error": (d) => {
      agentWorking = false;
      if (!pet.sleeping) base = "idle";
      play("error");
      say(d.message || line("error"), {
        forceExpand: Boolean(pet.autoExpandEvents),
        directToDock: true,
        dockTone: "error",
        dockBadge: "⚠️ Error",
        pulseState: "error",
      });
    },
    "agent.confirm": (d) => {
      const confirmId = d.id || `confirm-${Date.now()}`;
      // Calcular duración precisa a partir de expires_at o timeout del Core
      let durationMs = 120_000;
      if (d.expires_at) {
        const remainingSeconds = d.expires_at - (Date.now() / 1000);
        durationMs = Math.max(2000, Math.round(remainingSeconds * 1000));
      } else if (d.timeout) {
        durationMs = Math.max(2000, d.timeout * 1000);
      }
      const details = d?.details && typeof d.details === "object" ? d.details : {};
      const confirmDanger = Boolean(details.danger);
      const confirmPreview = typeof details.preview === "string" ? details.preview : "";
      play(
        "thinking",
        `¿Autorizas ${d.action || "ejecutar esta acción"}?`,
        {
          confirmId,
          confirmPreview,
          confirmDanger,
          duration: durationMs,
          pulseState: "surprise",
          pulseText: `${confirmDanger ? "⚠️" : "🔐"} Autorizar: ${d.action || "acción"}`,
        }
      );
    },
    "agent.confirmed": (d) => {
      // Cierra el diálogo de confirmación si se resolvió en otro cliente (ej. Telegram), API o timeout
      if (pendingConfirmId && (!d.id || pendingConfirmId === d.id)) {
        const hadQueued = pendingDockQueue.length > 0;
        clearTimeout(bubbleTimer);
        pendingConfirmId = null;
        if (els.confirmBar) els.confirmBar.hidden = true;
        if (els.bubbleTag) els.bubbleTag.hidden = true;
        setConfirmDetailsUI("", false);
        if (els.agentReplyDock) {
          delete els.agentReplyDock.dataset.confirmPending;
        }
        ensureBubbleAlwaysHidden();
        if (d.approved) {
          play("celebrate", `Autorizado por ${d.by || "usuario"} ✨`, {
            directToDock: true,
            dockTone: "reply",
            dockBadge: "✅ Autorizado",
          });
        } else {
          play("idle", d.by === "timeout" ? "Tiempo de espera de autorización agotado." : "Acción cancelada.", {
            directToDock: true,
            dockTone: "idle",
            dockBadge: "✕ Cancelado",
          });
        }
        if (hadQueued) {
          const seqAfterResolve = dockUpdateSeq;
          setTimeout(() => {
            if (!pendingConfirmId && dockUpdateSeq === seqAfterResolve) {
              flushPendingDockQueue();
            }
          }, 1600);
        }
      }
    },
    message: (d) => {
      const st = normalizeEmotion(d.emotion, d.text) || "happy";
      const avatarName = getCleanAvatarName(skin());
      if (st === "error") {
        play("error");
        say(d.text || line("error"), {
          forceExpand: Boolean(pet.autoExpandEvents),
          directToDock: true,
          dockTone: "error",
          dockBadge: "⚠️ Error",
          pulseState: "error",
        });
      } else {
        play(st, d.text, {
          directToDock: true,
          dockTone: "reply",
          dockBadge: d.private ? `🔒 ${avatarName}` : `💬 ${avatarName}`,
          pulseState: st,
        });
      }
    },
    emotion: (d) => {
      const state = normalizeEmotion(d.emotion, d.text);
      if (state) play(state);
    },
    "budget.low": () => play("sad", line("broke"), {
      directToDock: true,
      dockTone: "error",
      dockBadge: "💸 Presupuesto",
    }),
    "system.media": (d) => applySystemMedia(d),
    "system.battery": (d) => updateBattery(d),
    "system.notification": (d) => onNotification(d),
    "system.notification_removed": (d) => onNotificationRemoved(d),
    "focus.started": (d) => handleFocusStarted(d),
    "focus.ended": (d) => handleFocusEnded(d),
    "reminder.due": (d) => {
      if (wasTaskReminderRecentlyFiredLocally(d.id, d.due)) {
        fetchPendingTasks();
        return;
      }
      const nowMs = Date.now();
      if (d.id != null) {
        firedTaskReminderKeys.set(`id:${Number(d.id)}`, nowMs);
        if (d.due != null) {
          firedTaskReminderKeys.set(buildTaskReminderKey(d.id, d.due), nowMs);
        }
        void actOnLocalTaskStore(d.id, "reminded");
      }
      const avatarName = getCleanAvatarName(skin());
      const reminderText = d.text || d.title || "Recordatorio pendiente";
      showProactiveAlert({
        kind: "reminder",
        taskId: d.id,
        title: d.title || d.text || "Recordatorio pendiente",
        kicker: `⏰ Recordatorio de ${avatarName}`,
        icon: "⏰",
        showTaskActions: Boolean(d.id),
        mood: "surprise",
        skipPulse: true,
      });
      say(reminderText, {
        duration: 7000,
        forceExpand: Boolean(pet.autoExpandEvents),
        directToDock: true,
        dockTone: "reminder",
        dockBadge: d.private ? "🔒 Recordatorio" : "⏰ Recordatorio",
        pulseState: "surprise",
        pulseText: d.title || reminderText,
      });
      fetchPendingTasks();
    },
    nudge: (d) => {
      if (!focusActive) {
        const avatarName = getCleanAvatarName(skin());
        const isWelcome = d.kind === "welcome";
        const nudgeMood = isWelcome ? "greet" : "happy";
        showProactiveAlert({
          kind: d.kind || "nudge",
          taskId: null,
          title: d.text || "Tienes pendientes por revisar",
          kicker: isWelcome ? "👋 Mientras no estabas" : `💡 ${avatarName} Proactiva`,
          icon: isWelcome ? "👋" : "✨",
          showTaskActions: false,
          mood: nudgeMood,
          skipPulse: Boolean(d.text),
        });
        if (d.text) {
          say(d.text, {
            duration: 7500,
            forceExpand: Boolean(pet.autoExpandEvents),
            directToDock: true,
            dockTone: "nudge",
            dockBadge: isWelcome ? "👋 Mientras no estabas" : `💡 ${avatarName}`,
            pulseState: nudgeMood,
          });
        }
      }
      fetchPendingTasks();
    },
    "task.changed": (d) => {
      const isSameAlert =
        activeProactiveAlert &&
        activeProactiveAlert.taskId != null &&
        Number(activeProactiveAlert.taskId) === Number(d.id);
      if (
        isSameAlert &&
        (d.status === "done" ||
          d.action === "delete" ||
          d.action === "deleted" ||
          d.action === "snooze" ||
          d.action === "snoozed")
      ) {
        hideProactiveAlert();
      }
      fetchPendingTasks();
    },
    "radar.alert": (d) => showRadarAlert(d),
  };

  function handleEvent(event) {
    const handler = event && EVENTS[event.type];
    if (!handler) {
      console.warn("Evento desconocido de MEKA Core:", event);
      return;
    }
    const detail =
      event.data?.task ||
      event.data?.summary ||
      event.data?.message ||
      event.data?.action ||
      event.data?.text ||
      event.data?.title ||
      event.data?.emotion ||
      (event.data?.app ? `${event.data.app}: ${event.data.title || event.data.body || ""}` : "") ||
      "";
    logActivity(event.type, detail);
    handler(event.data || {});
  }

  // ------------------------------------------------------------------ Eventos nativos locales de Windows (pet/desktop -> window.MEKA.emitNativeEvent)

  const NATIVE_WINDOWS_EVENTS = {
    "win.idle": (d = {}) => {
      lastNativeIdleAt = Date.now();
      clearTimeout(localYawnTimer);
      localYawnTimer = null;
      isLocalYawning = false;

      const phase = String(d.phase || "").toLowerCase();
      if (phase === "yawn") {
        if (!pet.sleeping && !agentWorking && !pendingConfirmId && !activeMedia?.playing) {
          clearTimeout(transientTimer);
          transientTimer = null;
          show("yawn");
          say(line("yawn"), {
            suppressAutoExpand: true,
            pulseState: "yawn",
            pulseText: "Bostezando… 🥱",
          });
        }
        return;
      }

      if (phase === "sleeping" || (d.idle === true && phase !== "active")) {
        if (!agentWorking && !pendingConfirmId && !activeMedia?.playing) {
          enterAutoSleep();
        }
        return;
      }

      if (phase === "active" || d.idle === false) {
        scheduleInactivityTimer();
        if (isAutoSleeping || current === "yawn") {
          if (pet.sleeping) {
            wake();
          } else {
            const restoredBase = agentWorking
              ? "working"
              : (activeWindowsContext === "gaming"
                ? "gaming"
                : (activeWindowsContext === "coding" || activeWindowsContext === "meeting" ? "focus" : "idle"));
            setBase(restoredBase, { interrupt: true });
            show(base);
          }
        }
      }
    },

    "win.power": (d = {}) => {
      const hasPlugged = typeof d.plugged === "boolean" || typeof d.charging === "boolean";
      const plugged = hasPlugged ? Boolean(d.plugged ?? d.charging) : lastPowerPlugged;
      // Si lastPowerPlugged === null (primer estado recibido), guardar sin disparar animación engañosa
      const becamePlugged = hasPlugged && lastPowerPlugged === false && plugged === true;
      const hasPercent = typeof d.percent === "number" && Number.isFinite(d.percent);
      const isLow20 = !plugged && hasPercent && d.percent <= 20;
      const isLowOrSaver = Boolean(d.low || d.saver);
      const becameLowOrSaver = lastPowerPlugged !== null && !plugged && isLowOrSaver && !lastPowerLowOrSaver;
      const becameLow20 = lastPowerPlugged !== null && isLow20 && !lastPowerLow20;

      if (hasPercent) {
        updateBattery({ percent: d.percent, charging: Boolean(plugged) });
      }

      lastPowerPlugged = plugged;
      lastPowerLowOrSaver = isLowOrSaver;
      lastPowerLow20 = isLow20;

      if (becamePlugged) {
        spawnParticles("battery", 5);
        spawnMiniParticles("battery", 2);
        play("charging", "Cargador conectado", {
          suppressAutoExpand: true,
          pulseState: "charging",
          pulseText: "Cargador conectado",
          duration: 4200,
        });
        triggerSituationalProactivity("power_care", {
          event: "plugged",
          percent: hasPercent ? d.percent : null,
          plugged: true,
        });
        return;
      }

      if (becameLowOrSaver || becameLow20) {
        const msg = d.saver ? "Ahorro de batería activo" : "Batería baja";
        spawnParticles("batteryLow", 4);
        spawnMiniParticles("batteryLow", 2);
        if (!pet.sleeping) {
          play("dizzy", msg, {
            suppressAutoExpand: true,
            pulseState: "dizzy",
            pulseText: msg,
            brandColor: "#f59e0b",
            brandColor2: "#fbbf24",
            duration: 4200,
          });
        } else {
          triggerIslandSubtlePulse("dizzy", msg, {
            brandColor: "#f59e0b",
            brandColor2: "#fbbf24",
          });
        }
        if (becameLow20 || (becameLowOrSaver && (!hasPercent || d.percent <= 20))) {
          triggerSituationalProactivity("power_care", {
            event: "low",
            percent: hasPercent ? d.percent : null,
            saver: Boolean(d.saver),
            plugged: false,
          });
        }
      }
    },

    "win.session": (d = {}) => {
      const st = String(d.state || d.action || "").toLowerCase();
      if (st === "locked" || st === "suspend") {
        lastNativeIdleAt = Date.now();
        enterAutoSleep();
        return;
      }
      if (st === "unlocked" || st === "resume") {
        lastNativeIdleAt = Date.now();
        scheduleInactivityTimer();
        // Respetar el reposo manual si el usuario lo activó explícitamente antes del bloqueo
        if (pet.sleeping && !isAutoSleeping) {
          return;
        }
        isAutoSleeping = false;
        pet.sleeping = false;
        setBase(agentWorking ? "working" : "idle", { interrupt: true });
        triggerTempBodyMotion("peek", 1800);
        save();
        const proRes = triggerSituationalProactivity("session_return", {
          unseenCount: notificationInbox.length,
        });
        if (!proRes?.triggered) {
          evaluateHannaProactivePulse({ source: "session_return" });
          play("greet", "¡Hola de nuevo! ✨", {
            suppressAutoExpand: true,
            pulseState: "greet",
            pulseText: "¡Hola de nuevo! ✨",
            duration: 4200,
          });
        } else {
          play("greet", null, { suppressAutoExpand: true });
        }
      }
    },

    "win.context": (d = {}) => {
      const prevMode = activeWindowsContext;
      const mode = String(d.mode || "normal").toLowerCase();
      activeWindowsContext = mode;
      activeWindowsApp = String(d.app || "").trim();
      activeWindowsContextSpec =
        window.MEKA_ICONS?.resolveContextAppIcon?.(mode, activeWindowsApp, d.title || "") || null;

      if (mode === "coding" || mode === "gaming") {
        if (prevMode !== mode || !contextFocusStartedAt) {
          contextFocusStartedAt = Date.now();
        }
      } else {
        contextFocusStartedAt = 0;
      }

      if (pet.sleeping || isAutoSleeping || agentWorking || pendingConfirmId || activeMedia?.playing) {
        return;
      }

      if (mode === "gaming") {
        clearTimeout(transientTimer);
        transientTimer = null;
        setBase("gaming", { interrupt: true });
        show("gaming");
        if (!notchExpanded) {
          triggerIslandSubtlePulse("gaming", activeWindowsContextSpec?.label || activeWindowsApp || "Modo Gaming", {
            brandColor: activeWindowsContextSpec?.color,
            brandColor2: activeWindowsContextSpec?.secondary,
            iconSvg: activeWindowsContextSpec?.svg || "",
            particleKind: activeWindowsContextSpec?.particle || "gamepad",
          });
        }
        triggerSituationalProactivity("context_focus", {
          mode,
          prevMode,
          app: activeWindowsContextSpec?.label || activeWindowsApp || "",
          durationMs: contextFocusStartedAt ? Math.max(0, Date.now() - contextFocusStartedAt) : 0,
        });
        return;
      }

      if (mode === "coding") {
        clearTimeout(transientTimer);
        transientTimer = null;
        setBase("focus", { interrupt: true });
        show("focus");
        if (!notchExpanded) {
          triggerIslandSubtlePulse("focus", activeWindowsContextSpec?.label || activeWindowsApp || "Enfoque activo", {
            brandColor: activeWindowsContextSpec?.color,
            brandColor2: activeWindowsContextSpec?.secondary,
            iconSvg: activeWindowsContextSpec?.svg || "",
            particleKind: activeWindowsContextSpec?.particle || "focus",
          });
        }
        triggerSituationalProactivity("context_focus", {
          mode,
          prevMode,
          app: activeWindowsContextSpec?.label || activeWindowsApp || "",
          durationMs: contextFocusStartedAt ? Math.max(0, Date.now() - contextFocusStartedAt) : 0,
        });
        return;
      }

      if (mode === "meeting") {
        clearTimeout(transientTimer);
        transientTimer = null;
        setBase("focus", { interrupt: true });
        show("focus");
        triggerTempBodyMotion("shush", 2400);
        if (!notchExpanded) {
          triggerIslandSubtlePulse("focus", activeWindowsContextSpec?.label || activeWindowsApp || "En reunión", {
            brandColor: activeWindowsContextSpec?.color,
            brandColor2: activeWindowsContextSpec?.secondary,
            iconSvg: activeWindowsContextSpec?.svg || "",
            particleKind: activeWindowsContextSpec?.particle || "meeting",
          });
        }
        return;
      }

      activeWindowsApp = "";
      activeWindowsContextSpec = null;
      if (base === "gaming" || base === "focus" || current === "gaming" || current === "focus") {
        setBase(agentWorking ? "working" : "idle", { interrupt: true });
        show(base);
      }
    },

    "win.device": (d = {}) => {
      const st = String(d.state || d.action || "").toLowerCase();
      const kind = String(d.kind || d.type || "usb").toLowerCase();
      const devBrand = kind === "audio"
        ? window.MEKA_ICONS?.BRAND_ICONS?.audio_device
        : window.MEKA_ICONS?.BRAND_ICONS?.usb_device;
      if (st === "connected") {
        const label = kind === "audio" ? "Dispositivo de audio conectado" : "USB conectado";
        play("curious", label, {
          suppressAutoExpand: true,
          pulseState: "curious",
          pulseText: label,
          pulseIconSvg: devBrand?.svg || "",
          brandColor: devBrand?.color || "#38bdf8",
          dockBrandKey: devBrand?.brand || "",
          dockBadgeSvg: devBrand?.svg || "",
          dockBadgeColor: devBrand?.color || "",
          particle: devBrand ? { key: devBrand.brand, svg: devBrand.svg, color: devBrand.color } : undefined,
          duration: 4200,
        });
        return;
      }
      if (st === "disconnected") {
        const label = kind === "audio" ? "Dispositivo de audio desconectado" : "USB desconectado";
        play("sigh", label, {
          suppressAutoExpand: true,
          pulseState: "sigh",
          pulseText: label,
          pulseIconSvg: devBrand?.svg || "",
          brandColor: devBrand?.color || "#94a3b8",
          dockBrandKey: devBrand?.brand || "",
          dockBadgeSvg: devBrand?.svg || "",
          dockBadgeColor: devBrand?.color || "",
          particle: devBrand ? { key: devBrand.brand, svg: devBrand.svg, color: devBrand.color } : undefined,
          duration: 3600,
        });
      }
    },

    "win.screenshot": () => {
      triggerTempBodyMotion("camera", 1800);
      const snipBrand = window.MEKA_ICONS?.BRAND_ICONS?.snipping;
      spawnParticles("camera", 3);
      spawnMiniParticles("camera", 2);
      try {
        els.stage?.animate(
          [{ filter: "brightness(1)" }, { filter: "brightness(1.25)" }, { filter: "brightness(1)" }],
          { duration: 460, easing: "ease-out" }
        );
      } catch (_) {}
      say("Captura detectada", {
        suppressAutoExpand: true,
        pulseState: "surprise",
        pulseText: "Captura detectada",
        pulseIconSvg: snipBrand?.svg || "",
        brandColor: snipBrand?.color || "#e879f9",
        dockBrandKey: snipBrand?.brand || "snipping",
        dockBadgeSvg: snipBrand?.svg || "",
        dockBadgeColor: snipBrand?.color || "#e879f9",
      });
    },

    "win.network": (d = {}) => {
      if (typeof d.online !== "boolean") return;
      const isOnline = d.online;
      const prevOnline = lastNetworkOnline;
      lastNetworkOnline = isOnline;

      if (!isOnline) {
        const netOffBrand = window.MEKA_ICONS?.BRAND_ICONS?.network_off;
        play("dizzy", "Sin conexión", {
          suppressAutoExpand: true,
          pulseState: "dizzy",
          pulseText: "Sin conexión",
          pulseIconSvg: netOffBrand?.svg || "",
          brandColor: "#f59e0b",
          dockBrandKey: netOffBrand?.brand || "network_off",
          dockBadgeSvg: netOffBrand?.svg || "",
          dockBadgeColor: "#f59e0b",
          duration: 4500,
        });
        return;
      }

      if (prevOnline !== true) {
        const netOnBrand = window.MEKA_ICONS?.BRAND_ICONS?.network;
        play("happy", "Conexión restaurada", {
          suppressAutoExpand: true,
          pulseState: "happy",
          pulseText: "Conexión restaurada",
          pulseIconSvg: netOnBrand?.svg || "",
          brandColor: "#30d158",
          brandColor2: "#4ade80",
          dockBrandKey: netOnBrand?.brand || "network",
          dockBadgeSvg: netOnBrand?.svg || "",
          dockBadgeColor: "#30d158",
          duration: 4200,
        });
      }
    },

    "win.volume": (d = {}) => {
      const hasPercent = typeof d.percent === "number" && Number.isFinite(d.percent);
      const pct = hasPercent ? Math.max(0, Math.min(100, Math.round(d.percent))) : lastVolumePercent;
      const hasMuted = typeof d.muted === "boolean";
      const muted = hasMuted ? d.muted : Boolean(lastVolumeMuted);

      const prevPercent = lastVolumePercent;
      const prevMuted = lastVolumeMuted;
      lastVolumePercent = pct;
      lastVolumeMuted = muted;
      syncMediaMuteIcon(muted);

      if (muted === true) {
        triggerTempBodyMotion("shush", 1800);
        if (!notchExpanded) {
          triggerIslandSubtlePulse(current || "idle", "Audio silenciado", {
            brandColor: "#94a3b8",
            brandColor2: "#64748b",
          });
        } else if (!activeMedia?.playing && !agentWorking && !pendingConfirmId) {
          updateAgentDock("Audio silenciado", {
            tone: "idle",
            badge: "Audio",
            animate: "update",
          });
        }
        return;
      }

      if (hasPercent && (pct !== prevPercent || prevMuted === true)) {
        const volText = `Volumen ${pct}%`;
        if (!notchExpanded) {
          triggerIslandSubtlePulse(current || "idle", volText);
        } else if (!activeMedia?.playing && !agentWorking && !pendingConfirmId) {
          updateAgentDock(volText, {
            tone: "idle",
            badge: "Audio",
            animate: "update",
          });
        }
      }
    },

    "radar.alert": (d = {}) => showRadarAlert(d),
  };

  function emitNativeEvent(event) {
    if (!event || typeof event !== "object") return false;
    if (!pet.winEventsEnabled) return false;
    const type = String(event.type || "").trim();
    const handler = type && Object.hasOwn(NATIVE_WINDOWS_EVENTS, type)
      ? NATIVE_WINDOWS_EVENTS[type]
      : null;
    if (!handler) {
      console.warn("[MEKA] Evento nativo de Windows desconocido:", event);
      return false;
    }
    const data = event.data && typeof event.data === "object" ? event.data : event;
    const detail =
      data.phase ||
      data.mode ||
      data.state ||
      data.source ||
      data.title ||
      (typeof data.online === "boolean" ? (data.online ? "online" : "offline") : "") ||
      (typeof data.percent === "number" ? `${Math.round(data.percent)}%` : "");
    logActivity(type, String(detail || ""));
    handler(data);
    return true;
  }

  // ------------------------------------------------------------------ conexión WebSocket + REST

  function setCoreStatus(text, connected = false) {
    core.offline = !connected && text !== "conectando…";
    const el = $("coreStatus");
    if (el) el.textContent = text;
    if (els.coreBadge) els.coreBadge.dataset.connected = String(connected);
    if (els.hudCoreText) els.hudCoreText.textContent = connected ? "Core: Conectado" : "Core desconectado";
    if (els.hudCoreDot) {
      els.hudCoreDot.style.background = connected ? "#30d158" : "#ff453a";
      els.hudCoreDot.style.boxShadow = connected ? "0 0 6px #30d158" : "0 0 6px #ff453a";
    }
    updateStageBadges();
  }

  function buildWsUrl(rawUrl, token) {
    if (!token) return rawUrl;
    try {
      const u = new URL(rawUrl);
      u.searchParams.set("token", token);
      return u.toString();
    } catch {
      return rawUrl;
    }
  }

  async function fetchPendingConfirmations(rawUrl, token = "") {
    try {
      const u = new URL(rawUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${httpProto}//${u.host}/v1/confirmations`, { headers });
      if (!res.ok) {
        console.warn(`[MEKA] GET /v1/confirmations respondió HTTP ${res.status}`);
        return;
      }
      const data = await res.json();
      const list = Array.isArray(data.pending) ? data.pending : [];
      if (list.length > 0) {
        const oldest = list[0];
        logActivity("confirm.pending", `${oldest.id}: ${oldest.action}`);
        handleEvent({ type: "agent.confirm", data: oldest });
      }
    } catch (err) {
      reportCoreFetchError("GET /v1/confirmations", err);
    }
  }

  async function inspectCoreHealthAndContract(wsUrl, token = "") {
    if (!els.coreHealthInfo) return;
    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      // 1. Consultar estado del núcleo (/v1/health)
      const healthRes = await fetch(`${httpProto}//${u.host}/v1/health`, { headers });
      if (!healthRes.ok) {
        console.warn(`[MEKA] GET /v1/health respondió HTTP ${healthRes.status}`);
        return;
      }
      const healthData = await healthRes.json();

      // 2. Consultar contrato publicado (/v1/contract) y verificar compatibilidad
      let contractVersion = healthData.contract || "1.0";
      try {
        const contractRes = await fetch(`${httpProto}//${u.host}/v1/contract`);
        if (contractRes.ok) {
          const contractData = await contractRes.json();
          if (contractData.version) contractVersion = contractData.version;
        } else {
          console.warn(`[MEKA] GET /v1/contract respondió HTTP ${contractRes.status}`);
        }
      } catch (err) {
        console.warn("[MEKA] Error al consultar /v1/contract:", err);
      }

      const major = String(contractVersion).split(".")[0];
      if (major !== "1") {
        els.coreHealthInfo.textContent = `⚠️ Contrato incompatible: Core v${contractVersion} (se esperaba 1.x). Actualiza MEKA.`;
        els.coreHealthInfo.hidden = false;
        logActivity("contract.warn", `Versión mayor incompatible: ${contractVersion}`);
        return;
      }

      // Sincronizar personaje activo de MEKA Core con los avatares disponibles
      const activePersona = healthData.persona;
      const personaSkinMap = { dva: "hana", hana: "hana", "2b": "2b", kiriko: "kiriko", marin: "marin", yotsuba: "yotsuba" };
      if (activePersona && personaSkinMap[activePersona] && CATALOG.skins[personaSkinMap[activePersona]]) {
        const candidate = personaSkinMap[activePersona];
        if (!params.get("skin") && pet.skin !== candidate && !localStorage.getItem(STORAGE_KEY)) {
          setSkin(candidate);
        }
      }

      const brainSummary = typeof healthData.brain === "object"
        ? (healthData.brain.model || "Local")
        : (healthData.brain || "Local");

      els.coreHealthInfo.textContent = `Core v${healthData.version} · Contrato v${contractVersion} · ${healthData.persona || "MEKA"} · ${brainSummary}`;
      els.coreHealthInfo.hidden = false;
      logActivity("core.ready", `Contrato v${contractVersion} verificado`);
    } catch (err) {
      els.coreHealthInfo.hidden = true;
      reportCoreFetchError("GET /v1/health", err);
    }
  }

  let activeTtsAudio = null;
  let activeTtsObjectUrl = null;

  async function playAudioClip(audioId) {
    if (!audioId) return;
    try {
      const ep = coreHttpEndpoint(`/v1/audio/${encodeURIComponent(String(audioId))}`);
      const res = await fetch(ep.url, { headers: ep.headers });
      if (!res.ok) return;
      const blob = await res.blob();
      if (activeTtsAudio) {
        try { activeTtsAudio.pause(); } catch (_) {}
      }
      if (activeTtsObjectUrl) {
        URL.revokeObjectURL(activeTtsObjectUrl);
        activeTtsObjectUrl = null;
      }
      const clipUrl = URL.createObjectURL(blob);
      activeTtsObjectUrl = clipUrl;
      const audio = new Audio(clipUrl);
      activeTtsAudio = audio;
      const cleanup = () => {
        if (activeTtsObjectUrl === clipUrl) {
          URL.revokeObjectURL(clipUrl);
          activeTtsObjectUrl = null;
        }
      };
      audio.addEventListener("ended", cleanup, { once: true });
      audio.addEventListener("error", cleanup, { once: true });
      await audio.play().catch((err) => {
        console.warn("[MEKA] Audio autoplay/playback bloqueado:", err);
      });
    } catch (err) {
      console.warn("[MEKA] Audio playback opcional falló:", err);
    }
  }

  async function fetchCoreDiagnosticsSummary(wsUrlOverride, tokenOverride) {
    if (!els.coreRunsSummary) return;
    try {
      const runsEp = coreHttpEndpoint("/v1/runs?days=7&limit=5", wsUrlOverride, tokenOverride);
      const proactiveEp = coreHttpEndpoint("/v1/proactive", wsUrlOverride, tokenOverride);
      const [runsRes, proRes] = await Promise.allSettled([
        fetch(runsEp.url, { headers: runsEp.headers }),
        fetch(proactiveEp.url, { headers: proactiveEp.headers }),
      ]);

      const parts = [];
      if (runsRes.status === "fulfilled" && runsRes.value.ok) {
        const runsData = await runsRes.value.json();
        const summary = runsData.summary || {};
        const totalRuns = Number(summary.runs ?? runsData.runs?.length ?? 0);
        const totalCost = Number(summary.cost_usd ?? 0);
        parts.push(`Últimos 7d: ${totalRuns} ejec.${totalCost > 0 ? ` ($${totalCost.toFixed(4)})` : ""}`);
      }
      if (proRes.status === "fulfilled" && proRes.value.ok) {
        const proData = await proRes.value.json();
        const statusTxt = proData.enabled === false
          ? "Pausado"
          : (proData.at_desk ? "Activo · en escritorio" : "Activo");
        parts.push(`Proactivo: ${statusTxt}`);
      }

      if (parts.length > 0) {
        els.coreRunsSummary.textContent = parts.join(" · ");
        els.coreRunsSummary.hidden = false;
      } else {
        els.coreRunsSummary.hidden = true;
      }
    } catch (err) {
      els.coreRunsSummary.hidden = true;
      reportCoreFetchError("/v1/runs /v1/proactive", err);
    }
  }

  async function resetCoreSession() {
    if (!core.connected) {
      updateAgentDock("Conecta MEKA Core primero para reiniciar la sesión.", {
        tone: "error",
        badge: "⚠️ Sin conexión",
        animate: "update",
      });
      return;
    }
    try {
      const ep = coreHttpEndpoint("/v1/sessions/ws%3Apet/reset");
      const res = await fetch(ep.url, { method: "POST", headers: ep.headers });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      logActivity("session.reset", "ws:pet reiniciada");
      updateAgentDock("Memoria de esta sesión reiniciada.", {
        tone: "idle",
        badge: "🧹 Sesión limpia",
        animate: "update",
      });
      if (els.coreRunsSummary) {
        els.coreRunsSummary.textContent = "Sesión ws:pet reiniciada correctamente.";
        els.coreRunsSummary.hidden = false;
      }
      setTimeout(() => fetchCoreDiagnosticsSummary(), 600);
    } catch (err) {
      console.warn("[MEKA] Error en POST /v1/sessions/ws:pet/reset:", err);
      updateAgentDock("No pude reiniciar la sesión en MEKA Core.", {
        tone: "error",
        badge: "⚠️ Error",
        animate: "update",
      });
    }
  }

  async function createQuickTask(rawTitle, scheduleOpts = {}) {
    const rawStr = String(rawTitle || "").trim();
    if (!rawStr) return false;
    const savedAtMs = Date.now();
    const quickTimeEl = els.taskQuickTime || $("taskQuickTime");
    const explicitTime = scheduleOpts?.explicitTime ?? quickTimeEl?.value ?? "";
    const chipOffsetMin = scheduleOpts?.chipOffsetMin ?? activeTaskChipMinutes;
    const parsed = parseQuickTaskSchedule(rawStr, {
      explicitTime,
      chipOffsetMin,
      nowMs: savedAtMs,
    });
    const title = parsed.title;
    if (!title) return false;

    const whenSuffix = parsed.hasSchedule && parsed.humanWhen ? ` (${parsed.humanWhen})` : "";
    let coreCreated = null;
    try {
      const cfg = coreHttpConfig();
      if (cfg) {
        const res = await fetch(`${cfg.baseUrl}/v1/users/${encodeURIComponent(proactiveUser)}/tasks`, {
          method: "POST",
          headers: {
            ...cfg.headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title,
            ...(parsed.dueAtSec != null ? { due_at: parsed.dueAtSec, remind_at: parsed.remindAtSec } : {}),
            private: Boolean(pet.privateMode),
            source: "pet",
          }),
        });
        if (res.ok) {
          coreCreated = await res.json();
        }
      }
    } catch (err) {
      reportCoreFetchError(`POST /v1/users/${proactiveUser}/tasks`, err);
    }

    if (coreCreated && coreCreated.id != null) {
      await saveTaskToLocalStore({
        ...coreCreated,
        core_id: Number(coreCreated.id),
        synced_core: true,
      });
      logActivity("task.create", `${title}${whenSuffix}`);
      await fetchPendingTasks();
      updateAgentDock(`Recordatorio guardado: ${title}${whenSuffix}`, {
        tone: "reminder",
        badge: pet.privateMode ? "🔒 Tarea" : (parsed.hasSchedule ? "⏰ Programado" : "📌 Tarea"),
        animate: "update",
      });
      return true;
    }

    // Fallback offline/respaldo en BD local de escritorio (%LOCALAPPDATA%\MEKA\local_tasks_db.json)
    const localSaved = await saveTaskToLocalStore({
      title,
      due_at: parsed.dueAtSec,
      remind_at: parsed.remindAtSec,
      status: "pending",
      private: Boolean(pet.privateMode),
      synced_core: false,
      created_at: savedAtMs / 1000,
    });
    pendingTasks = [...pendingTasks.filter((t) => Number(t.id) !== Number(localSaved.id)), localSaved].sort((a, b) => {
      const ta = a.remind_at ?? a.due_at ?? Infinity;
      const tb = b.remind_at ?? b.due_at ?? Infinity;
      return ta - tb;
    });
    renderPendingTasks();
    schedulePendingTaskAlarm();
    logActivity("task.create.local", `${title}${whenSuffix}`);
    updateAgentDock(`Guardado en BD local: ${title}${whenSuffix}`, {
      tone: "reminder",
      badge: parsed.hasSchedule ? "⏰ BD Local" : "📌 BD Local",
      animate: "update",
    });
    return true;
  }

  async function fetchSystemSnapshot(wsUrl, token = "", { silent = false } = {}) {
    lastSystemSnapshotAt = Date.now();
    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${httpProto}//${u.host}/v1/system`, { headers, cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === "object") {
          if (data.media && (data.media.title || data.media.playing)) {
            const nextPlaying = Boolean(data.media.playing);
            const nextTitle = data.media.title || "Sin título";
            const nextArtist = data.media.artist || "";
            const nextArt = data.media.artwork || null;
            const mediaChanged = !activeMedia
              ? true
              : (
                  nextPlaying !== Boolean(activeMedia.playing) ||
                  nextTitle !== activeMedia.title ||
                  nextArtist !== activeMedia.artist ||
                  (nextArt !== null && nextArt !== activeMedia.artwork)
                );
            if (mediaChanged || !silent) {
              updateMedia(data.media);
            } else if (typeof data.media.position === "number" && activeMedia) {
              activeMediaSyncedPos = data.media.position;
              activeMediaSyncedAt = activeMedia.playing ? Date.now() : 0;
              if (Math.abs((activeMedia.position || 0) - data.media.position) > 2.5) {
                activeMedia.position = data.media.position;
                if (typeof data.media.duration === "number") activeMedia.duration = data.media.duration;
                renderMediaProgress();
              }
            }
          } else if (activeMedia !== null || !silent) {
            updateMedia(null);
          }
          if (data.battery) updateBattery(data.battery);
        }
      } else {
        console.warn(`[MEKA] GET /v1/system respondió HTTP ${res.status}`);
      }
    } catch (err) {
      reportCoreFetchError("GET /v1/system", err);
    }

    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const notifRes = await fetch(`${httpProto}//${u.host}/v1/system/notifications`, { headers, cache: "no-store" });
      if (notifRes.ok) {
        const notifData = await notifRes.json();
        const list = Array.isArray(notifData.notifications) ? notifData.notifications : [];
        if (!initialNotificationsLoaded) {
          initialNotificationsLoaded = true;
          notificationInbox.length = 0;
          for (const item of list) {
            if (!item || typeof item !== "object") continue;
            if (item?.id != null) seenNotificationIds.add(Number(item.id));
            notificationInbox.push(ensureNotifTimestamps({
              ...item,
              title: stripNotificationUrls(item.title || ""),
              body: stripNotificationUrls(item.body || ""),
            }));
          }
          mergeLocalRadarIntoInbox();
          renderNotifBrief();
          renderNotifInbox();
        } else {
          const serverIds = new Set(list.map((it) => Number(it?.id)).filter(Number.isFinite));
          for (const item of [...list].reverse()) {
            if (!item || item.id == null) continue;
            const nid = Number(item.id);
            if (!seenNotificationIds.has(nid)) {
              seenNotificationIds.add(nid);
              onNotification(item);
            }
          }
          const existingSnapshot = notificationInbox.slice();
          for (const existingItem of existingSnapshot) {
            const oldId = Number(existingItem?.id);
            if (isRadarNotificationItem(existingItem) || oldId < 0) continue;
            if (!serverIds.has(oldId)) {
              onNotificationRemoved({ id: oldId });
            }
          }
          mergeLocalRadarIntoInbox();
          renderNotifBrief();
          renderNotifInbox();
        }
      } else {
        console.warn(`[MEKA] GET /v1/system/notifications respondió HTTP ${notifRes.status}`);
      }
    } catch (err) {
      reportCoreFetchError("GET /v1/system/notifications", err);
    }
  }

  function connectCore(rawUrl, token = "") {
    clearTimeout(core.timer);
    clearInterval(systemSyncTimer);
    systemSyncTimer = null;
    if (core.ws) {
      core.ws.onclose = null;
      core.ws.close();
    }
    core.url = rawUrl || DEFAULT_CORE_URL;
    core.token = token || "";
    const url = buildWsUrl(core.url, core.token);
    setCoreStatus("conectando…", false);
    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      core.offline = true;
      setCoreStatus("URL no válida", false);
      return;
    }
    core.ws = ws;
    ws.onopen = () => {
      core.connected = true;
      core.offline = false;
      core.retry = 1000;
      setCoreStatus("conectado", true);
      logActivity("ws.open", rawUrl);
      core.send({ type: "client.hello", data: { client: "pet", skin: pet.skin } });
      inspectCoreHealthAndContract(rawUrl, token);
      fetchCoreDiagnosticsSummary(rawUrl, token);
      fetchPendingConfirmations(rawUrl, token);
      fetchSystemSnapshot(rawUrl, token, { silent: false });
      fetchFocusStatus(rawUrl, token);
      fetchPendingTasks(rawUrl, token);
      clearInterval(systemSyncTimer);
      systemSyncTimer = null;
    };
    ws.onmessage = (message) => {
      try {
        handleEvent(JSON.parse(message.data));
      } catch {
        console.warn("Mensaje no válido de MEKA Core:", message.data);
      }
    };
    ws.onclose = () => {
      core.connected = false;
      core.offline = true;
      clearInterval(systemSyncTimer);
      systemSyncTimer = null;
      setCoreStatus(`desconectado (reintento en ${core.retry / 1000} s)`, false);
      core.timer = setTimeout(() => connectCore(rawUrl, token), core.retry);
      core.retry = Math.min(core.retry * 2, 30_000);
    };
  }

  // ------------------------------------------------------------------ renderizado del Drawer de personajes

  function renderSkinCards() {
    if (!els.skinCards) return;
    els.skinCards.replaceChildren();
    for (const [id, sk] of Object.entries(CATALOG.skins)) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `skin-card${id === pet.skin ? " is-active" : ""}`;
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(id === pet.skin));

      const thumb = document.createElement("img");
      thumb.className = "skin-card__thumb";
      thumb.src = sk.sprites.idle;
      thumb.alt = "";

      const info = document.createElement("span");
      info.className = "skin-card__info";

      const name = document.createElement("strong");
      name.className = "skin-card__name";
      name.textContent = `${sk.name} ${id === pet.skin ? "✓" : ""}`.trim();

      const meta = document.createElement("small");
      meta.className = "skin-card__meta";
      meta.textContent = sk.description;

      info.append(name, meta);
      card.append(thumb, info);
      card.addEventListener("click", () => setSkin(id));
      els.skinCards.append(card);
    }
  }

  function setupControls() {
    hydrateStaticIcons();
    applyTheme(pet.theme);
    setGlassMode(pet.glass, { persist: false });
    setPrivateMode(pet.privateMode, { persist: false });
    setAutoExpandMode(pet.autoExpandEvents, { persist: false });
    setWinEventsEnabled(pet.winEventsEnabled, { persist: false });
    setHeroMoodDrawerOpen(false);
    syncAutoStartUI();
    updateStageBadges();

    els.themeToggle?.addEventListener("click", () => {
      applyTheme(pet.theme === "dark" ? "light" : "dark");
      save(pet);
    });

    els.settingsCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      setSettingsCardOpen(false);
    });
    els.privateToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      setPrivateMode(!pet.privateMode);
    });
    els.autoExpandToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      setAutoExpandMode(!pet.autoExpandEvents);
    });
    els.winEventsToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      setWinEventsEnabled(!pet.winEventsEnabled);
    });
    (els.autoStartToggleBtn || $("autoStartToggleBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleAutoStart();
    });
    els.sleepToggleBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      if (pet.sleeping || isAutoSleeping) wake();
      else sleep();
    });
    els.settingsProactiveBtn?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      setNotifSection("tasks", { switchToNotifs: true });
    });
    (els.settingsRadarBtn || $("settingsRadarBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      setNotifSection("radar", { switchToNotifs: true });
    });
    els.settingsCenterBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      centerNotch();
    });
    els.settingsDodgeBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleDodge();
    });
    els.settingsScreenshotBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      setStageView("hero");
      hideTemporarilyForScreenshot(10);
    });
    els.settingsHideTrayBtn?.addEventListener("click", (event) => {
      setStageView("hero");
      hideToSystemTray(event);
    });
    els.topHideTrayBtn?.addEventListener("click", hideToSystemTray);
    els.closeAppBtn?.addEventListener("click", closeMekaApplication);
    els.topCloseAppBtn?.addEventListener("click", closeMekaApplication);
    const moodDrawer = els.heroMoodDrawer || $("heroMoodDrawer");
    const moodToggle = els.heroMoodToggle || $("heroMoodToggle");
    let lastMoodFocusFromKey = false;
    moodDrawer?.addEventListener("pointerdown", () => {
      lastMoodFocusFromKey = false;
      heroMoodKeyboardFocus = false;
    });
    moodDrawer?.addEventListener("keydown", (event) => {
      if (event.key === "Tab" || event.key.startsWith("Arrow")) {
        lastMoodFocusFromKey = true;
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Tab") {
        lastMoodFocusFromKey = true;
      }
    }, true);
    moodToggle?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      setHeroMoodDrawerOpen(!heroMoodDrawerOpen);
    });
    moodDrawer?.addEventListener("mouseenter", () => {
      clearHeroMoodAutoHideTimer();
    });
    moodDrawer?.addEventListener("mouseleave", () => {
      heroMoodKeyboardFocus = false;
      if (heroMoodDrawerOpen) {
        scheduleHeroMoodAutoHide(HERO_MOOD_AUTO_HIDE_MS);
      }
    });
    moodDrawer?.addEventListener("focusin", (event) => {
      const target = event?.target;
      const isFocusVisible = typeof target?.matches === "function" && target.matches(":focus-visible");
      if (lastMoodFocusFromKey || isFocusVisible) {
        heroMoodKeyboardFocus = true;
        if (heroMoodDrawerOpen) {
          clearHeroMoodAutoHideTimer();
        }
      }
      lastMoodFocusFromKey = false;
    });
    moodDrawer?.addEventListener("focusout", (event) => {
      const containsRelated = typeof moodDrawer?.contains === "function" && moodDrawer.contains(event?.relatedTarget);
      if (!containsRelated) {
        heroMoodKeyboardFocus = false;
        const isHovered = typeof moodDrawer?.matches === "function" && moodDrawer.matches(":hover");
        if (heroMoodDrawerOpen && !isHovered) {
          scheduleHeroMoodAutoHide(HERO_MOOD_AUTO_HIDE_MS);
        }
      }
    });
    (els.heroMoodBar || $("heroMoodBar"))?.addEventListener("click", (event) => {
      const btn = event?.target?.closest?.("button[data-mood]") ||
        findAncestor(event?.target, (node) => Boolean(node?.dataset?.mood || node?.getAttribute?.("data-mood")));
      if (!btn) return;
      event?.stopPropagation?.();
      const mood = btn.dataset?.mood || btn.getAttribute?.("data-mood");
      if (!mood) return;
      if (mood === "sleeping") {
        if (pet.sleeping || isAutoSleeping) wake();
        else sleep();
      } else {
        if (pet.sleeping || isAutoSleeping) wake({ quiet: true });
        const safeMood = validState(mood) || "happy";
        play(safeMood, line(safeMood), { suppressAutoExpand: true });
      }
      clearHeroMoodAutoHideTimer();
      if (heroMoodDrawerOpen && !isHeroMoodDrawerEngaged()) {
        scheduleHeroMoodAutoHide(HERO_MOOD_AUTO_HIDE_MS);
      }
    });
    els.coreResetSessionBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      resetCoreSession();
    });
    const quickForm = els.taskQuickForm || $("taskQuickForm");
    const syncTaskTimeChipsUI = () => {
      quickForm?.querySelectorAll?.(".task-time-chip")?.forEach((btn) => {
        const mins = Number(btn.dataset?.offsetMin || btn.getAttribute?.("data-offset-min")) || 0;
        const active = mins > 0 && mins === activeTaskChipMinutes;
        btn.classList?.toggle?.("is-active", active);
        btn.setAttribute?.("aria-pressed", String(active));
      });
    };
    quickForm?.addEventListener("click", (event) => {
      const chipBtn = event?.target?.closest?.(".task-time-chip");
      if (!chipBtn) return;
      event.preventDefault();
      event.stopPropagation();
      const mins = Number(chipBtn.dataset?.offsetMin || chipBtn.getAttribute?.("data-offset-min")) || 0;
      activeTaskChipMinutes = activeTaskChipMinutes === mins ? 0 : mins;
      if (activeTaskChipMinutes > 0 && (els.taskQuickTime || $("taskQuickTime"))) {
        (els.taskQuickTime || $("taskQuickTime")).value = "";
      }
      syncTaskTimeChipsUI();
    });
    (els.taskQuickTime || $("taskQuickTime"))?.addEventListener("change", () => {
      if ((els.taskQuickTime || $("taskQuickTime"))?.value) {
        activeTaskChipMinutes = 0;
        syncTaskTimeChipsUI();
      }
    });
    quickForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const quickInput = els.taskQuickInput || $("taskQuickInput");
      const quickTime = els.taskQuickTime || $("taskQuickTime");
      if (!quickInput) return;
      clearTimeout(notchCollapseTimer);
      clearMomentaryExpansionTimer();
      wasCollapsedBeforeMomentary = false;
      const wasInNotifs = stageView === "notifs" || document.activeElement === quickInput;
      const ok = await createQuickTask(quickInput.value, {
        explicitTime: quickTime?.value || "",
        chipOffsetMin: activeTaskChipMinutes,
      });
      if (ok) {
        quickInput.value = "";
        if (quickTime) quickTime.value = "";
        activeTaskChipMinutes = 0;
        syncTaskTimeChipsUI();
      }
      if (wasInNotifs && notchExpanded && stageView !== "notifs") {
        setStageView("notifs");
      }
    });

    const buttons = $("eventButtons");
    if (buttons) {
      for (const [label, event] of SAMPLE_EVENTS) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => handleEvent(structuredClone(event)));
        buttons.append(button);
      }
    }

    renderSkinCards();
    logActivity("ready", `Avatar activo: ${skin().name}`);

    $("coreForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      connectCore($("coreUrl").value.trim(), els.coreToken?.value.trim() || "");
    });
    els.clearLog?.addEventListener("click", () => {
      els.eventLog?.replaceChildren();
    });

    (els.mediaPrev || $("mediaPrev"))?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      void sendMediaAction("previous");
    });
    (els.mediaPlayPause || $("mediaPlayPause"))?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      void sendMediaAction("play_pause");
    });
    (els.mediaNext || $("mediaNext"))?.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      void sendMediaAction("next");
    });

    const mediaBarEl = els.mediaBar || $("mediaBar");
    const mediaProgEl = els.mediaProgressNative || $("mediaProgressNative");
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
        if (activeMedia && Number(activeMedia.duration) > 0) {
          const nextSec = ratio * Number(activeMedia.duration);
          activeMedia.position = nextSec;
          activeMediaSyncedPos = nextSec;
          activeMediaSyncedAt = activeMedia.playing ? Date.now() : 0;
          renderMediaProgress();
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
      await runSafeUiAction("No pudimos abrir el reproductor en este momento.", async () => {
        const rawHint = String(activeMedia?.app || els.mediaSource?.textContent || "").trim();
        const isGeneric = !rawHint || /^(?:sin reproducci[oó]n|m[uú]sica|reproductor|—)$/i.test(rawHint);
        const appHint = isGeneric ? (activeMedia?.playing ? "Spotify" : "") : rawHint;
        if (!appHint && !activeMedia?.title) {
          notifyFriendlyError("No hay ningún reproductor activo para abrir.");
          return;
        }
        if (typeof window.mekaFocusMediaApp !== "function") {
          notifyFriendlyError("El acceso directo al reproductor solo está disponible en la app de escritorio.");
          return;
        }
        const res = await window.mekaFocusMediaApp(appHint || "Spotify");
        if (res === false || (res && typeof res === "object" && res.ok === false)) {
          notifyFriendlyError(res?.message || "No encontramos ningún reproductor abierto en este momento.");
        }
      });
    };
    (els.mediaDevicePill || $("mediaDevicePill"))?.addEventListener("click", focusActivePlayer);
    (els.mediaOpenAppBtn || $("mediaOpenAppBtn"))?.addEventListener("click", focusActivePlayer);

    const copyBtn = els.mediaCopyTrackBtn || $("mediaCopyTrackBtn");
    copyBtn?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await runSafeUiAction("No pudimos copiar el nombre de la canción.", async () => {
        const title = String(activeMedia?.title || "").trim();
        const artist = String(activeMedia?.artist || "").trim();
        if (!title || /^(?:sin reproducci[oó]n|sin t[ií]tulo)$/i.test(title)) {
          notifyFriendlyError("No hay ninguna canción reproduciéndose para copiar.");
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
          notifyFriendlyError("No pudimos copiar el título de la canción al portapapeles.");
          return;
        }
        const icons = window.MEKA_ICONS?.UI_ICONS;
        copyBtn.classList?.add?.("is-active");
        if (icons?.check) copyBtn.innerHTML = icons.check;
        clearTimeout(lastCopiedTrackTimer);
        lastCopiedTrackTimer = setTimeout(() => {
          copyBtn.classList?.remove?.("is-active");
          if (icons?.copy) copyBtn.innerHTML = icons.copy;
        }, 1200);
      });
    });

    (els.mediaSearchYtBtn || $("mediaSearchYtBtn"))?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await runSafeUiAction("No pudimos buscar esta canción en YouTube.", async () => {
        const title = String(activeMedia?.title || "").trim();
        const artist = String(activeMedia?.artist || "").trim();
        if (!title || /^(?:sin reproducci[oó]n|sin t[ií]tulo)$/i.test(title)) {
          notifyFriendlyError("Reproduce una canción primero para buscarla en YouTube.");
          return;
        }
        const q = artist ? `${title} ${artist}` : title;
        if (typeof window.mekaSearchYouTube === "function") {
          const res = await window.mekaSearchYouTube(q);
          if (res && typeof res === "object" && res.ok === false) {
            notifyFriendlyError(res.message || "No pudimos abrir YouTube en tu navegador.");
          }
        } else if (typeof window.open === "function") {
          window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, "_blank", "noopener");
        } else {
          notifyFriendlyError("No pudimos abrir YouTube en este entorno.");
        }
      });
    });

    (els.mediaTimeTotal || $("mediaTimeTotal"))?.addEventListener("click", (event) => {
      try {
        event?.stopPropagation?.();
        mediaShowRemaining = !mediaShowRemaining;
        renderMediaProgress();
      } catch (_) {}
    });

    const muteBtn = els.mediaMuteBtn || $("mediaMuteBtn");
    muteBtn?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await runSafeUiAction("No pudimos silenciar o reactivar el audio en este momento.", async () => {
        if (typeof window.mekaToggleMute === "function") {
          const res = await window.mekaToggleMute();
          if (res && res.ok === false) {
            notifyFriendlyError(res.message || "No pudimos cambiar el silencio del audio en este momento.");
            return;
          }
          if (res && typeof res.muted === "boolean") {
            lastVolumeMuted = res.muted;
            syncMediaMuteIcon(res.muted);
            return;
          }
        }
        const next = muteBtn.getAttribute?.("aria-pressed") !== "true";
        lastVolumeMuted = next;
        syncMediaMuteIcon(next);
      });
    });
    muteBtn?.addEventListener("wheel", async (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      await runSafeUiAction("No pudimos ajustar el volumen en este momento.", async () => {
        if (typeof window.mekaStepVolume !== "function") return;
        const delta = Number(event?.deltaY || 0) < 0 ? 2 : -2;
        const res = await window.mekaStepVolume(delta);
        if (res && res.ok === false) {
          notifyFriendlyError(res.message || "No pudimos ajustar el volumen en este momento.");
          return;
        }
        if (res && typeof res.muted === "boolean") {
          lastVolumeMuted = res.muted;
          syncMediaMuteIcon(res.muted);
        }
      });
    }, { passive: false });

    const outBtn = els.mediaOutputBtn || $("mediaOutputBtn");
    outBtn?.addEventListener("click", async (event) => {
      event?.stopPropagation?.();
      await runSafeUiAction("No pudimos abrir las opciones de sonido de Windows.", async () => {
        if (typeof window.mekaOpenVolumeMixer === "function") {
          const res = await window.mekaOpenVolumeMixer();
          if (res && typeof res === "object" && res.ok === false) {
            notifyFriendlyError(res.message || "No pudimos abrir las opciones de sonido de Windows.");
            return;
          }
        } else if (!notchExpanded) {
          setNotchExpanded(true, { view: "media", silent: true });
        } else {
          setStageView("media");
        }
        outBtn.classList?.add?.("is-active");
        setTimeout(() => outBtn?.classList?.remove?.("is-active"), 550);
      });
    });

    els.proactiveDoneBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const taskId = activeProactiveAlert?.taskId;
      if (taskId != null) {
        sendTaskAction(taskId, "done");
      }
      hideProactiveAlert();
    });
    els.proactiveSnoozeBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const taskId = activeProactiveAlert?.taskId;
      if (taskId != null) {
        sendTaskAction(taskId, "snooze", 10);
      }
      hideProactiveAlert();
    });
    els.proactiveCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      hideProactiveAlert();
    });
    els.radarOpenBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const targetUrl = activeRadarAlert?.url;
      const targetCat = activeRadarAlert?.category;
      if (targetUrl) {
        void openRadarUrl(targetUrl, { category: targetCat });
      }
      hideRadarAlert({ collapseIfMomentary: true });
    });
    els.radarCloseBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      hideRadarAlert({ collapseIfMomentary: true });
    });
    els.radarBanner?.addEventListener("mouseenter", () => {
      pauseRadarAutoHide();
    });
    els.radarBanner?.addEventListener("mouseleave", () => {
      resumeRadarAutoHide();
    });
    (els.notifSystemBtn || $("notifSystemBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      setNotifSection("system");
    });
    (els.proactiveAskBtn || $("proactiveAskBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      setNotifSection(notifSection === "tasks" ? "system" : "tasks");
    });
    (els.notifRadarBtn || $("notifRadarBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      setNotifSection(notifSection === "radar" ? "system" : "radar");
    });
    (els.radarExternalShortcutBtn || $("radarExternalShortcutBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      void openRadarDashboard();
    });
    (els.radarOpenDashboardBtn || $("radarOpenDashboardBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      void openRadarDashboard();
    });
    (els.radarShowAllNotifsBtn || $("radarShowAllNotifsBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      setNotifSection("all");
    });
    (els.compactNotifCloseBtn || $("compactNotifCloseBtn"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      dismissCompactNotifPopup();
    });
    (els.compactNotifAvatarTrigger || $("compactNotifAvatarTrigger"))?.addEventListener("click", (event) => {
      event.stopPropagation?.();
      openCompactNotifTarget({ preferPanel: true });
    });
    const compactCardEl = els.compactNotifCard || $("compactNotifCard");
    let compactCardDownPos = null;
    compactCardEl?.addEventListener("pointerdown", (event) => {
      compactCardDownPos = { x: Number(event?.clientX) || 0, y: Number(event?.clientY) || 0 };
    });
    compactCardEl?.addEventListener("click", (event) => {
      const target = event?.target;
      const closeBtn = els.compactNotifCloseBtn || $("compactNotifCloseBtn");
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
      openCompactNotifTarget({ preferPanel: false });
    });
    (els.compactNotifScroll || $("compactNotifScroll"))?.addEventListener("wheel", (event) => {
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
        sendTaskAction(id, "snooze", Number(btn.dataset.minutes || 10));
      } else if (action === "done" || action === "delete" || action === "reopen") {
        sendTaskAction(id, action);
      }
    });
  }

  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const updated = JSON.parse(event.newValue);
      if (updated.skin && updated.skin !== pet.skin) {
        pet.skin = updated.skin;
        preload(skin());
        if (els.miniThumb) els.miniThumb.src = skin().sprites.idle;
        renderPixel();
        show(current);
        updateStageBadges();
        updateAllMarquees();
        renderSkinCards();
      }
      if (updated.glass && updated.glass !== pet.glass) {
        setGlassMode(updated.glass, { persist: false });
      }
      if (typeof updated.privateMode === "boolean" && updated.privateMode !== pet.privateMode) {
        setPrivateMode(updated.privateMode, { persist: false });
      }
      if (typeof updated.autoExpandEvents === "boolean" && updated.autoExpandEvents !== pet.autoExpandEvents) {
        setAutoExpandMode(updated.autoExpandEvents, { persist: false });
      }
      if (typeof updated.winEventsEnabled === "boolean" && updated.winEventsEnabled !== pet.winEventsEnabled) {
        setWinEventsEnabled(updated.winEventsEnabled, { persist: false });
      }
    } catch {
      /* Ignorar lecturas parciales */
    }
  });

  // ------------------------------------------------------------------ Dynamic Island Top Notch & Resorte de Física (DynamicWin)
  let notchExpanded = false;
  let notchCollapseTimer = null;
  let notchAutoExpandTimer = null;

  // Resorte de segundo orden (física estándar masa-resorte-amortiguador inspirada en DynamicWin).
  function createSpring(initialValue, f = 2.5, z = 0.65, r = 0.1) {
    let k1 = z / (Math.PI * f);
    let k2 = 1 / ((2 * Math.PI * f) ** 2);
    let k3 = (r * z) / (2 * Math.PI * f);
    let y = initialValue;
    let yd = 0;
    let xp = initialValue;
    let tgt = initialValue;

    return {
      setParams(newF, newZ, newR = 0.1) {
        f = newF; z = newZ; r = newR;
        k1 = z / (Math.PI * f);
        k2 = 1 / ((2 * Math.PI * f) ** 2);
        k3 = (r * z) / (2 * Math.PI * f);
      },
      update(target, dt) {
        if (target !== undefined) tgt = target;
        if (dt <= 0) return y;
        const xd = (tgt - xp) / dt;
        xp = tgt;
        const substeps = dt > 0.01 ? 3 : 2;
        const stepDt = dt / substeps;
        const k2s = Math.max(k2, (stepDt * stepDt) / 2 + (stepDt * k1) / 2, stepDt * k1);
        for (let s = 0; s < substeps; s++) {
          y += stepDt * yd;
          yd += (stepDt * (tgt + (s === 0 ? k3 * xd : 0) - y - k1 * yd)) / k2s;
        }
        return y;
      },
      get value() { return y; },
      get velocity() { return yd; },
      get target() { return tgt; },
      set target(v) { tgt = v; },
      set value(v) { y = v; xp = v; tgt = v; yd = 0; }
    };
  }

  const EXPANDED_ISLAND_WIDTH = 352;
  const COLLAPSED_ISLAND_WIDTH = 236;
  const widthSpring = createSpring(COLLAPSED_ISLAND_WIDTH, 4.0, 0.86, 0.2);
  const heightSpring = createSpring(46, 4.0, 0.86, 0.2);
  const radiusSpring = createSpring(23, 4.0, 0.86, 0.2);

  let springAnimId = null;
  let lastSpringTime = 0;
  let cachedExpandedTargetH = 434;
  let lastSpringIpcMs = 0;
  let lastAppliedW = null;
  let lastAppliedH = null;
  let lastAppliedR = null;

  function measureNodeBoxHeight(el) {
    if (!el) return 0;
    return Math.max(el.offsetHeight || 0, el.scrollHeight || 0);
  }

  function getStackPeekPadding(stackEl, count, isNotifStack = false) {
    const cs = stackEl && typeof getComputedStyle === "function" ? getComputedStyle(stackEl) : null;
    const cssPadBottom = parseFloat(cs?.paddingBottom);
    if (Number.isFinite(cssPadBottom) && cssPadBottom > 0) {
      return cssPadBottom;
    }
    const n = Number(count) || 0;
    if (n <= 1) return 0;
    const table = isNotifStack ? [0, 9, 14, 19] : [0, 7, 13, 18];
    return table[Math.min(3, n - 1)];
  }

  function measureStackContainerHeight(stackEl, count, isNotifStack = false) {
    if (!stackEl) return 0;
    const inlineH = parseFloat(stackEl.style?.getPropertyValue?.("--stack-card-h"));
    const cs = typeof getComputedStyle === "function" ? getComputedStyle(stackEl) : null;
    const cssVarH = parseFloat(cs?.getPropertyValue?.("--stack-card-h"));
    const cardH = Number.isFinite(inlineH) && inlineH > 0
      ? inlineH
      : (Number.isFinite(cssVarH) && cssVarH > 0 ? cssVarH : 0);

    const peekPad = getStackPeekPadding(stackEl, count, isNotifStack);
    if (cardH > 0) {
      return Math.ceil(cardH + peekPad);
    }
    const frontCard = findStackFrontCard(stackEl);
    const frontH = measureFrontStackCardHeight(frontCard, isNotifStack ? 64 : 56);
    if (frontCard && frontH > 0) {
      return Math.ceil(frontH + peekPad);
    }
    return measureNodeBoxHeight(stackEl);
  }

  function computeNotifCardHeight(notifCard, cs) {
    const cardPadY = cs ? ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) : 0;
    const cardBorderY = cs ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) : 0;
    const cardGap = parseFloat(cs?.rowGap || cs?.gap) || 6;
    const minCardH = parseFloat(cs?.minBlockSize) || 0;
    const maxCardH = parseFloat(cs?.maxBlockSize);
    const capCardH = Number.isFinite(maxCardH) && maxCardH > 0 ? maxCardH : Infinity;

    const scrollAreaEl = els.notifScrollArea || $("notifScrollArea");
    const notifListEl = els.stageNotifList || $("stageNotifList");
    const notifEmptyEl = els.stageNotifEmpty || $("stageNotifEmpty");

    let innerH = 0;
    let visibleParts = 0;
    for (const part of Array.from(notifCard.children || [])) {
      if (part.hidden || part.hasAttribute?.("hidden")) continue;
      const pcs = typeof getComputedStyle === "function" ? getComputedStyle(part) : null;
      if (pcs && (pcs.display === "none" || pcs.position === "absolute" || pcs.position === "fixed")) continue;

      let partH = measureNodeBoxHeight(part);
      if (part === scrollAreaEl) {
        const scrollMaxH = parseFloat(pcs?.maxBlockSize);
        const scrollCapH = Number.isFinite(scrollMaxH) && scrollMaxH > 0 ? scrollMaxH : Infinity;
        const scrollPadY = pcs
          ? ((parseFloat(pcs.paddingTop) || 0) + (parseFloat(pcs.paddingBottom) || 0))
          : 0;
        const scrollGap = parseFloat(pcs?.rowGap || pcs?.gap) || 0;
        let sectionsH = 0;
        let visibleSections = 0;
        for (const sec of Array.from(part.children || [])) {
          if (sec.hidden || sec.hasAttribute?.("hidden")) continue;
          const scs = typeof getComputedStyle === "function" ? getComputedStyle(sec) : null;
          if (scs && (scs.display === "none" || scs.position === "absolute" || scs.position === "fixed")) continue;

          let secH = 0;
          if (sec === notifListEl) {
            if (sec.classList?.contains?.("is-stacked")) {
              const stackCount = Number(getAttrOrDataset(sec, "data-stack-count")) || sec.children?.length || notificationInbox.length;
              secH = measureStackContainerHeight(sec, stackCount, true);
            } else {
              secH = measureNodeBoxHeight(sec);
              if (secH === 0 && (sec.children?.length || 0) > 0) {
                let listInner = 0;
                for (const item of Array.from(sec.children || [])) {
                  listInner += measureNodeBoxHeight(item);
                }
                secH = listInner;
              }
            }
          } else {
            secH = measureNodeBoxHeight(sec);
          }

          if (secH <= 0) continue;
          const smt = parseFloat(scs?.marginTop) || 0;
          const smb = parseFloat(scs?.marginBottom) || 0;
          sectionsH += secH + smt + smb;
          visibleSections += 1;
        }
        const computedScrollH = scrollPadY + sectionsH + Math.max(0, visibleSections - 1) * scrollGap;
        if (visibleSections > 0 && computedScrollH > 0) {
          partH = Math.min(scrollCapH, computedScrollH);
        } else {
          partH = Math.min(scrollCapH, partH);
        }
      }

      if (partH <= 0) continue;
      const pmt = parseFloat(pcs?.marginTop) || 0;
      const pmb = parseFloat(pcs?.marginBottom) || 0;
      innerH += partH + pmt + pmb;
      visibleParts += 1;
    }

    if (visibleParts > 0 && innerH > 0) {
      const total = cardBorderY + cardPadY + innerH + Math.max(0, visibleParts - 1) * cardGap;
      return Math.min(capCardH, Math.max(minCardH, total));
    }
    return Math.min(capCardH, Math.max(minCardH, measureNodeBoxHeight(notifCard)));
  }

  function computeHeroCardHeight(heroCard, cs) {
    const heroPadY = cs ? ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) : 0;
    const heroBorderY = cs ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) : 0;
    const heroGap = parseFloat(cs?.rowGap || cs?.gap) || 6;
    const minHeroH = parseFloat(cs?.minBlockSize) || 0;
    const heroMaxH = parseFloat(cs?.maxBlockSize);
    const capH = Number.isFinite(heroMaxH) && heroMaxH > 0 ? heroMaxH : Infinity;

    let drawerDelta = 0;
    if (els.heroMoodDrawerPanel && els.heroMoodDrawerInner) {
      const drawerOpen = Boolean(els.heroMoodDrawer?.classList.contains("is-open"));
      const currentPanelH = els.heroMoodDrawerPanel.offsetHeight || 0;
      const fullPanelH = els.heroMoodDrawerInner.scrollHeight || 0;
      const targetPanelH = drawerOpen ? fullPanelH : 0;
      drawerDelta = targetPanelH - currentPanelH;
    }

    let innerH = 0;
    let visibleParts = 0;
    const dockEl = els.agentReplyDock || $("agentReplyDock");
    const stackWrapEl = els.agentStackWrap || $("agentStackWrap");
    const agentStackEl = els.agentMessageStack || $("agentMessageStack");
    const dockBodyEl = els.agentDockBody || $("agentDockBody");

    for (const part of Array.from(heroCard.children || [])) {
      if (part.hidden || part.hasAttribute?.("hidden")) continue;
      const pcs = typeof getComputedStyle === "function" ? getComputedStyle(part) : null;
      if (pcs && (pcs.display === "none" || pcs.position === "absolute" || pcs.position === "fixed")) continue;
      let partH = measureNodeBoxHeight(part);
      if (part === els.heroMoodDrawer && drawerDelta !== 0) {
        partH = Math.max(0, partH + drawerDelta);
      } else if (part === dockEl) {
        const dcs = pcs;
        const dockPadY = dcs ? ((parseFloat(dcs.paddingTop) || 0) + (parseFloat(dcs.paddingBottom) || 0)) : 0;
        const dockBorderY = dcs ? ((parseFloat(dcs.borderTopWidth) || 0) + (parseFloat(dcs.borderBottomWidth) || 0)) : 0;
        const dockGap = parseFloat(dcs?.rowGap || dcs?.gap) || 4;
        const minDockH = parseFloat(dcs?.minBlockSize) || 0;
        const hasStack = Boolean(dockEl.classList?.contains?.("has-stack") && hannaMessageHistory.length > 0);
        let dockChildrenH = 0;
        let dockVisible = 0;
        for (const dockPart of Array.from(part.children || [])) {
          if (dockPart.hidden || dockPart.hasAttribute?.("hidden")) continue;
          if (hasStack && dockPart === dockBodyEl) continue;
          if (!hasStack && dockPart === stackWrapEl) continue;
          const dpcs = typeof getComputedStyle === "function" ? getComputedStyle(dockPart) : null;
          if (dpcs && dpcs.display === "none") continue;
          const isStackPart = dockPart === stackWrapEl || dockPart === agentStackEl;
          const dpH = isStackPart
            ? measureStackContainerHeight(agentStackEl, hannaMessageHistory.length, false)
            : measureNodeBoxHeight(dockPart);
          if (dpH <= 0) continue;
          dockChildrenH += dpH + (parseFloat(dpcs?.marginTop) || 0) + (parseFloat(dpcs?.marginBottom) || 0);
          dockVisible += 1;
        }
        if (dockVisible > 0 && dockChildrenH > 0) {
          partH = Math.max(
            minDockH,
            dockBorderY + dockPadY + dockChildrenH + Math.max(0, dockVisible - 1) * dockGap
          );
        }
      }
      if (partH <= 0) continue;
      innerH += partH + (parseFloat(pcs?.marginTop) || 0) + (parseFloat(pcs?.marginBottom) || 0);
      visibleParts += 1;
    }

    if (visibleParts > 0 && innerH > 0) {
      const total = heroBorderY + heroPadY + innerH + Math.max(0, visibleParts - 1) * heroGap;
      return Math.min(capH, Math.max(minHeroH, total));
    }

    const fallbackH = Math.max(heroCard.offsetHeight || 0, heroCard.scrollHeight || 0);
    return Math.min(capH, Math.max(minHeroH, fallbackH + drawerDelta));
  }

  function computeStagePanelCardHeight(cardEl, cs, scrollBodyEl = null) {
    if (!cardEl) return 0;
    const padY = cs ? ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) : 0;
    const borderY = cs ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) : 0;
    const gap = parseFloat(cs?.rowGap || cs?.gap) || 0;
    const minH = parseFloat(cs?.minBlockSize) || 0;
    const maxH = parseFloat(cs?.maxBlockSize);
    const capH = Number.isFinite(maxH) && maxH > 0 ? maxH : Infinity;

    if (scrollBodyEl) {
      let innerH = 0;
      let visible = 0;
      for (const part of Array.from(cardEl.children || [])) {
        if (part.hidden || part.hasAttribute?.("hidden")) continue;
        const pcs = typeof getComputedStyle === "function" ? getComputedStyle(part) : null;
        if (pcs && (pcs.display === "none" || pcs.position === "absolute" || pcs.position === "fixed")) continue;
        const pH = part === scrollBodyEl
          ? Math.max(part.offsetHeight || 0, part.scrollHeight || 0)
          : measureNodeBoxHeight(part);
        if (pH <= 0) continue;
        innerH += pH + (parseFloat(pcs?.marginTop) || 0) + (parseFloat(pcs?.marginBottom) || 0);
        visible += 1;
      }
      if (visible > 0 && innerH > 0) {
        return Math.min(capH, Math.max(minH, borderY + padY + innerH + Math.max(0, visible - 1) * gap));
      }
    }

    const rawH = Math.max(cardEl.offsetHeight || 0, cardEl.scrollHeight || 0);
    return Math.min(capH, Math.max(minH, rawH));
  }

  function computeExpandedHeight() {
    if (compactNotifActive) {
      const cardEl = els.compactNotifCard || $("compactNotifCard");
      const headEl = cardEl?.querySelector?.(".compact-notif__head") || cardEl?.children?.[0] || null;
      const scrollEl = els.compactNotifScroll || $("compactNotifScroll");
      const rawHeadH = Number(headEl?.offsetHeight) || Number(headEl?.scrollHeight) || 0;
      const headH = rawHeadH > 0 ? Math.min(34, rawHeadH) : 22;
      let scrollContentH = Number(scrollEl?.scrollHeight) || Number(scrollEl?.offsetHeight) || 0;
      if (scrollContentH <= 0) {
        const tLen = String((els.compactNotifTitle || $("compactNotifTitle"))?.textContent || "").length;
        const bLen = String((els.compactNotifBody || $("compactNotifBody"))?.textContent || "").length;
        const estLines = Math.max(1, Math.ceil(tLen / 30) + Math.ceil(bLen / 34));
        scrollContentH = estLines * 18;
      }
      const clampedScrollH = Math.min(132, scrollContentH);
      const rawCompactH = Math.max(84, headH + clampedScrollH) + 22;
      return Math.round(Math.max(96, Math.min(184, rawCompactH)));
    }
    const maxViewportH = Math.max(176, Math.min((window.innerHeight || 600) - 16, 560));
    const stageStyle = els.stage && typeof getComputedStyle === "function" ? getComputedStyle(els.stage) : null;
    const borderY = stageStyle
      ? ((parseFloat(stageStyle.borderTopWidth) || 0) + (parseFloat(stageStyle.borderBottomWidth) || 0))
      : 0;
    const topPad = parseFloat(stageStyle?.paddingTop) || 0;
    const bottomPad = Math.max(12, parseFloat(stageStyle?.paddingBottom) || 0);
    const stageGap = parseFloat(stageStyle?.rowGap || stageStyle?.gap) || 0;
    const topH = els.stageTop?.offsetHeight || 46;

    let shelfTotal = 0;
    if (els.stageShelf) {
      const shelfStyle = typeof getComputedStyle === "function" ? getComputedStyle(els.stageShelf) : null;
      if (!els.stageShelf.hidden && (!shelfStyle || shelfStyle.display !== "none")) {
        const gap = parseFloat(shelfStyle?.rowGap || shelfStyle?.gap) || 8;
        const shelfPadY = shelfStyle
          ? ((parseFloat(shelfStyle.paddingTop) || 0) + (parseFloat(shelfStyle.paddingBottom) || 0))
          : 0;
        let visibleChildren = 0;
        let childrenH = 0;
        for (const child of Array.from(els.stageShelf.children || [])) {
          if (child.hidden || child.hasAttribute?.("hidden")) continue;
          const cs = typeof getComputedStyle === "function" ? getComputedStyle(child) : null;
          if (cs && (cs.display === "none" || cs.position === "absolute" || cs.position === "fixed")) continue;
          let childH;
          if (child === (els.stageHero || $("stageHero"))) {
            childH = computeHeroCardHeight(child, cs);
          } else if (child === (els.stageNotifCard || $("stageNotifCard"))) {
            childH = computeNotifCardHeight(child, cs);
          } else if (child === (els.stageSkinsCard || $("stageSkinsCard"))) {
            childH = computeStagePanelCardHeight(child, cs, els.skinCards || $("skinCards"));
          } else if (child === (els.stageSettingsCard || $("stageSettingsCard"))) {
            childH = computeStagePanelCardHeight(child, cs, els.settingsScrollArea || $("settingsScrollArea"));
          } else {
            childH = computeStagePanelCardHeight(child, cs, null);
          }
          if (childH <= 0) continue;
          const mt = parseFloat(cs?.marginTop) || 0;
          const mb = parseFloat(cs?.marginBottom) || 0;
          childrenH += childH + mt + mb;
          visibleChildren += 1;
        }
        if (visibleChildren > 0) {
          shelfTotal = shelfPadY + childrenH + Math.max(0, visibleChildren - 1) * gap;
        }
      }
    }

    let chatH = 0;
    if (els.chatForm && !els.chatForm.hidden && !els.chatForm.hasAttribute?.("hidden")) {
      const chatStyle = typeof getComputedStyle === "function" ? getComputedStyle(els.chatForm) : null;
      if (!chatStyle || chatStyle.display !== "none") {
        const rawChatH = Math.max(els.chatForm.offsetHeight || 0, els.chatForm.scrollHeight || 0);
        if (rawChatH > 0) {
          const mt = parseFloat(chatStyle?.marginTop) || 0;
          const mb = parseFloat(chatStyle?.marginBottom) || 0;
          chatH = rawChatH + mt + mb;
        }
      }
    }

    const stageRows = 1 + (shelfTotal > 0 ? 1 : 0) + (chatH > 0 ? 1 : 0);
    const total = borderY + topPad + topH + shelfTotal + chatH + Math.max(0, stageRows - 1) * stageGap + bottomPad;
    return Math.round(Math.max(176, Math.min(maxViewportH, total)));
  }

  function refreshExpandedTargetHeight() {
    cachedExpandedTargetH = computeExpandedHeight();
    return cachedExpandedTargetH;
  }

  function requestExpandedHeightUpdate() {
    if (!notchExpanded || heightUpdateRafId !== null) return;
    heightUpdateRafId = requestAnimationFrame(() => {
      heightUpdateRafId = null;
      if (!notchExpanded) return;
      const newTargetH = refreshExpandedTargetHeight();
      if (Math.abs((heightSpring.target || 0) - newTargetH) >= 1) {
        heightSpring.setParams(4.2, 0.88, 0.15);
        heightSpring.target = newTargetH;
        reportIslandRectFast(EXPANDED_ISLAND_WIDTH, newTargetH);
        lastSpringIpcMs = performance.now();
        if (!springAnimId) {
          startSpring();
        }
      } else if (!springAnimId && els.stage) {
        const trackedH = lastAppliedH !== null ? lastAppliedH : heightSpring.value;
        if (Math.abs((trackedH || 0) - newTargetH) >= 1) {
          heightSpring.setParams(4.2, 0.88, 0.15);
          heightSpring.target = newTargetH;
          startSpring();
        }
      }
    });
  }

  function reportIslandRect() {
    if (!els.stage || springAnimId !== null) return;
    const r = els.stage.getBoundingClientRect();
    if (typeof window.mekaIslandRect === "function") {
      window.mekaIslandRect(r.left, r.top, r.right, r.bottom);
    }
  }

  function reportIslandRectFast(w, h) {
    if (typeof window.mekaIslandRect !== "function") return;
    const winW = window.innerWidth || 400;
    const left = Math.round((winW - w) / 2);
    const top = 8;
    const right = left + Math.round(w);
    const bottom = top + Math.round(h);
    window.mekaIslandRect(left, top, right, bottom);
  }

  function tickSpring(now) {
    if (!lastSpringTime) lastSpringTime = now;
    const dt = Math.min((now - lastSpringTime) / 1000, 0.035);
    lastSpringTime = now;

    const targetW = notchExpanded ? EXPANDED_ISLAND_WIDTH : COLLAPSED_ISLAND_WIDTH;
    const targetH = notchExpanded ? cachedExpandedTargetH : 46;
    const targetR = notchExpanded ? 28 : 23;
    widthSpring.target = targetW;
    heightSpring.target = targetH;
    radiusSpring.target = targetR;

    const currentW = widthSpring.update(targetW, dt);
    const currentH = heightSpring.update(targetH, dt);
    const currentR = radiusSpring.update(targetR, dt);

    const prevAppliedW = lastAppliedW;
    if (els.stage) {
      const nextW = Math.round(currentW * 10) / 10;
      const nextH = Math.round(currentH * 10) / 10;
      const nextR = Math.round(currentR * 10) / 10;
      if (nextW !== lastAppliedW) {
        els.stage.style.inlineSize = `${nextW}px`;
        lastAppliedW = nextW;
      }
      if (nextH !== lastAppliedH) {
        els.stage.style.blockSize = `${nextH}px`;
        lastAppliedH = nextH;
      }
      if (nextR !== lastAppliedR) {
        els.stage.style.borderRadius = `${nextR}px`;
        lastAppliedR = nextR;
      }
    }

    if (notchExpanded && Math.abs(currentW - targetW) < 2 && (prevAppliedW == null || Math.abs(prevAppliedW - targetW) >= 2)) {
      syncVisibleStacks();
    }

    if (now - lastSpringIpcMs >= 90) {
      lastSpringIpcMs = now;
      reportIslandRectFast(Math.max(currentW, notchExpanded ? targetW : currentW), Math.max(currentH, notchExpanded ? targetH : currentH));
    }

    const diffW = Math.abs(currentW - targetW);
    const diffH = Math.abs(currentH - targetH);
    const diffR = Math.abs(currentR - targetR);
    const isSettled =
      diffW < 0.8 &&
      diffH < 0.8 &&
      diffR < 0.4 &&
      Math.abs(widthSpring.velocity) < 12 &&
      Math.abs(heightSpring.velocity) < 12;

    if (!isSettled) {
      springAnimId = requestAnimationFrame(tickSpring);
    } else {
      widthSpring.value = targetW;
      heightSpring.value = targetH;
      radiusSpring.value = targetR;
      if (els.stage) {
        if (lastAppliedW !== targetW) {
          els.stage.style.inlineSize = `${targetW}px`;
          lastAppliedW = targetW;
        }
        if (lastAppliedH !== targetH) {
          els.stage.style.blockSize = `${targetH}px`;
          lastAppliedH = targetH;
        }
        if (lastAppliedR !== targetR) {
          els.stage.style.borderRadius = `${targetR}px`;
          lastAppliedR = targetR;
        }
        els.stage.classList.remove("is-spring-active");
      }
      springAnimId = null;
      lastSpringTime = 0;
      if (notchExpanded) {
        syncVisibleStacks();
      }
      reportIslandRect();
      if (pendingMarqueeRefresh) {
        pendingMarqueeRefresh = false;
        updateAllMarquees();
      }
    }
  }

  function startSpring() {
    if (springAnimId) cancelAnimationFrame(springAnimId);
    els.stage?.classList.add("is-spring-active");
    lastSpringTime = 0;
    lastSpringIpcMs = performance.now();
    reportIslandRectFast(notchExpanded ? EXPANDED_ISLAND_WIDTH : COLLAPSED_ISLAND_WIDTH, notchExpanded ? cachedExpandedTargetH : 46);
    springAnimId = requestAnimationFrame(tickSpring);
  }

  function canAutoCollapse() {
    if (!notchExpanded) return false;
    if (pendingConfirmId) return false;
    if (skinsCardOpen) return false;
    if (isAnyStageInputActive()) return false;
    if (els.menu && !els.menu.hidden) return false;
    return true;
  }

  function setNotchExpanded(expanded, { force = false, view = null, silent = false } = {}) {
    if (notchExpanded === expanded && !force) return;
    clearTimeout(notchCollapseTimer);

    if (expanded) {
      notchExpanded = true;
      clearIslandSubtlePulse();
      widthSpring.setParams(4.0, 0.86, 0.2);
      heightSpring.setParams(4.0, 0.86, 0.2);
      radiusSpring.setParams(4.0, 0.86, 0.2);

      if (typeof window.mekaSetNotchExpanded === "function") {
        window.mekaSetNotchExpanded(true);
      }
      els.stage?.classList.add("is-expanded");
      document.body?.classList.add("notch-is-expanded");

      // Expand into the card of the requested view, pending confirm, or current active brief
      if (view) {
        setStageView(view);
      } else if (stageView === "notifs" && isTaskQuickInputActive()) {
        setStageView("notifs");
      } else if (pendingConfirmId) {
        setStageView("hero");
      } else if (!skinsCardOpen) {
        setStageView(briefToStageView(activeBrief));
      }

      if (els.chatForm) {
        els.chatForm.hidden = !notchExpanded || (stageView !== "hero");
      }

      updateStageBadges();
      syncVisibleStacks();
      syncMediaTickerState();
      if (heightUpdateRafId !== null) {
        cancelAnimationFrame(heightUpdateRafId);
        heightUpdateRafId = null;
      }
      refreshExpandedTargetHeight();
      startSpring();

      if (!silent && stageView === "hero" && !hasDockMessage && !pendingConfirmId) {
        say(pet.sleeping ? line("sleeping") : line("greet"));
      }
    } else {
      if (!force && !canAutoCollapse()) return;

      clearMomentaryExpansionTimer();
      wasCollapsedBeforeMomentary = false;
      if (compactNotifActive) {
        exitCompactNotifState();
      }
      if (els.proactiveBanner && !els.proactiveBanner.hidden) {
        activeProactiveAlert = null;
        els.proactiveBanner.hidden = true;
        delete els.proactiveBanner.dataset.kind;
      }
      if (els.radarBanner && !els.radarBanner.hidden) {
        clearRadarAutoHideTimer();
        activeRadarAlert = null;
        radarAutoHideDeadline = 0;
        radarRemainingMs = 0;
        radarBannerHovered = false;
        els.radarBanner.hidden = true;
      }

      if (skinsCardOpen) {
        setSkinsCardOpen(false);
      }
      if (heroMoodDrawerOpen) {
        setHeroMoodDrawerOpen(false);
      }

      notchExpanded = false;
      if (heightUpdateRafId !== null) {
        cancelAnimationFrame(heightUpdateRafId);
        heightUpdateRafId = null;
      }
      widthSpring.setParams(4.6, 0.92, 0.0);
      heightSpring.setParams(4.6, 0.92, 0.0);
      radiusSpring.setParams(4.6, 0.92, 0.0);

      if (els.chatForm) {
        els.chatForm.hidden = !notchExpanded || (stageView !== "hero");
      }

      els.stage?.classList.remove("is-expanded");
      document.body?.classList.remove("notch-is-expanded");
      syncMediaTickerState();
      startSpring();

      if (typeof window.mekaSetNotchExpanded === "function") {
        window.mekaSetNotchExpanded(false);
      }
    }
  }

  function scheduleNotchCollapse(delay = 450) {
    clearTimeout(notchCollapseTimer);
    notchCollapseTimer = setTimeout(() => {
      setNotchExpanded(false);
    }, delay);
  }

  function expandNotchTemporarily(ttl = 6000) {
    setNotchExpanded(true);
    clearTimeout(notchAutoExpandTimer);
    notchAutoExpandTimer = setTimeout(() => {
      if (!isStageHovered() && canAutoCollapse()) {
        setNotchExpanded(false);
      }
    }, ttl);
  }

  function engageStageInput({ keepNotifsView = false } = {}) {
    clearTimeout(stageInputFocusOutTimer);
    stageInputFocusOutTimer = null;
    clearTimeout(notchCollapseTimer);
    clearMomentaryExpansionTimer();
    wasCollapsedBeforeMomentary = false;
    if (!notchExpanded) {
      setNotchExpanded(true, keepNotifsView ? { view: "notifs", silent: true } : { silent: true });
    } else if (keepNotifsView && stageView !== "notifs") {
      setStageView("notifs");
    }
    if (typeof window.mekaWantsKeyboard === "function") {
      window.mekaWantsKeyboard(true);
    }
  }

  function scheduleStageInputFocusOutCheck() {
    clearTimeout(stageInputFocusOutTimer);
    stageInputFocusOutTimer = setTimeout(() => {
      stageInputFocusOutTimer = null;
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (isStageInputElement(active)) {
        return;
      }
      if (typeof window.mekaWantsKeyboard === "function") {
        window.mekaWantsKeyboard(false);
      }
      if (!isStageHovered() && canAutoCollapse()) {
        scheduleNotchCollapse(350);
      }
    }, 40);
  }

  function setupNotch() {
    if (!els.stage) return;

    // Reportar el rectángulo inicial de la Dynamic Island a Go para click-through exacto
    setTimeout(reportIslandRect, 80);
    window.addEventListener("resize", reportIslandRect);

    // Alternar entre píldora y modo desplegado al hacer clic explícito en el notch
    els.stage.addEventListener("click", (event) => {
      if (stageWasDragged) {
        stageWasDragged = false;
        return;
      }
      if (compactNotifActive) {
        return;
      }
      // Ignorar clics en botones de acción (drawer, menú, chips), inputs, formularios o dots de paginación
      if (
        event.target?.closest?.("button") ||
        event.target?.closest?.("input") ||
        event.target?.closest?.("textarea") ||
        event.target?.closest?.("form") ||
        event.target?.closest?.(".brief-dots")
      ) {
        return;
      }
      // Si está expandido y el clic es en el cuerpo inferior (mascota, dock), mantener desplegado para interactuar
      if (notchExpanded && !event.target?.closest?.("#stageTop")) return;
      // En modo colapsado: cualquier clic despliega.
      // En modo desplegado: un clic en la cabecera (#stageTop) repliega a píldora.
      setNotchExpanded(!notchExpanded);
    });

    // Auto-colapso suave al salir el cursor o trackpad del área extendida
    els.stage.addEventListener("mouseleave", () => {
      if (compactNotifActive) {
        resumeCompactNotifAutoHide();
        return;
      }
      if (activeRadarAlert) {
        resumeRadarAutoHide();
      }
      if (isAnyStageInputActive()) {
        clearTimeout(notchCollapseTimer);
        clearMomentaryExpansionTimer();
        wasCollapsedBeforeMomentary = false;
        return;
      }
      if (wasCollapsedBeforeMomentary) {
        const remaining = Math.max(450, momentaryCollapseAt - Date.now(), activeRadarAlert ? radarRemainingMs : 0);
        scheduleMomentaryCollapse(remaining);
      } else if (canAutoCollapse()) {
        scheduleNotchCollapse(350);
      }
    });

    // Al pasar el cursor solo mantiene la isla abierta si ya estaba desplegada; nunca auto-despliega
    els.stage.addEventListener("mouseenter", () => {
      clearTimeout(notchCollapseTimer);
      if (compactNotifActive) {
        pauseCompactNotifAutoHide();
      }
      if (activeRadarAlert) {
        pauseRadarAutoHide();
      }
    });

    // Si la ventana pierde foco (ej. clic en otra app), replegar automáticamente a píldora
    window.addEventListener("blur", () => {
      if (compactNotifActive) {
        resumeCompactNotifAutoHide();
        return;
      }
      if (!isAnyStageInputActive() && canAutoCollapse()) {
        scheduleNotchCollapse(200);
      }
    });

    // Clic fuera del contenido (light-dismiss moderno estilo Samsung Brief / dialog)
    document.addEventListener("click", (event) => {
      if (!notchExpanded) return;
      if (!els.stage.contains(event.target) && !isAnyStageInputActive() && canAutoCollapse()) {
        setNotchExpanded(false);
      }
    });

    // Tecla Escape para replegar selector, replegar notch o restaurar si estaba oculto para captura
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const quickInput = els.taskQuickInput || $("taskQuickInput");
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (quickInput && (event.target === quickInput || active === quickInput)) {
        event.preventDefault?.();
        event.stopPropagation?.();
        if (typeof quickInput.blur === "function") {
          quickInput.blur();
        }
        return;
      }
      if (isInputLikeElement(event.target) || isInputLikeElement(active)) {
        return;
      }
      if (els.stage?.classList.contains("is-screenshot-hidden")) {
        restoreScreenshotHidden();
      } else if (heroMoodDrawerOpen) {
        setHeroMoodDrawerOpen(false);
      } else if (skinsCardOpen) {
        setSkinsCardOpen(false);
      } else if (notchExpanded) {
        setNotchExpanded(false, { force: true });
      }
    });

    // Mantener expandido y gestionar foco nativo (WS_EX_NOACTIVATE) mientras cualquier input de stage tenga foco
    const bindStageInputGuards = (inputEl, { keepNotifsView = false } = {}) => {
      if (!inputEl) return;
      const activate = () => engageStageInput({ keepNotifsView });
      inputEl.addEventListener("focus", activate);
      inputEl.addEventListener("pointerdown", activate);
      inputEl.addEventListener("input", activate);
      inputEl.addEventListener("blur", scheduleStageInputFocusOutCheck);
    };

    bindStageInputGuards(els.chatInput, { keepNotifsView: false });
    const pInput = $("promptInput");
    if (pInput && pInput !== els.chatInput) {
      bindStageInputGuards(pInput, { keepNotifsView: false });
    }
    bindStageInputGuards(els.taskQuickInput || $("taskQuickInput"), { keepNotifsView: true });

    els.stage.addEventListener("pointerdown", (event) => {
      const target = event.target;
      const inQuickForm = Boolean(target?.closest?.("#taskQuickForm"));
      if (inQuickForm || isInputLikeElement(target)) {
        clearTimeout(stageInputFocusOutTimer);
        stageInputFocusOutTimer = null;
        clearTimeout(notchCollapseTimer);
        clearMomentaryExpansionTimer();
        wasCollapsedBeforeMomentary = false;
        if (inQuickForm && notchExpanded && stageView !== "notifs") {
          setStageView("notifs");
        }
        if (typeof window.mekaWantsKeyboard === "function" && isInputLikeElement(target)) {
          window.mekaWantsKeyboard(true);
        }
      }
    });

    els.stage.addEventListener("input", (event) => {
      if (!isInputLikeElement(event.target)) return;
      const quickInput = els.taskQuickInput || $("taskQuickInput");
      engageStageInput({ keepNotifsView: event.target === quickInput });
    });

    els.stage.addEventListener("focusin", (event) => {
      if (!isInputLikeElement(event.target)) return;
      const quickInput = els.taskQuickInput || $("taskQuickInput");
      engageStageInput({ keepNotifsView: event.target === quickInput });
    });

    els.stage.addEventListener("focusout", (event) => {
      if (!isInputLikeElement(event.target)) return;
      scheduleStageInputFocusOutCheck();
    });

    // Delegación global para inputs dentro/fuera del stage
    document.addEventListener("focusin", (event) => {
      if (!isInputLikeElement(event.target)) return;
      if (isStageInputElement(event.target)) {
        const quickInput = els.taskQuickInput || $("taskQuickInput");
        engageStageInput({ keepNotifsView: event.target === quickInput });
      } else if (typeof window.mekaWantsKeyboard === "function") {
        window.mekaWantsKeyboard(true);
      }
    });
    document.addEventListener("focusout", (event) => {
      if (!isInputLikeElement(event.target)) return;
      if (isStageInputElement(event.target)) {
        scheduleStageInputFocusOutCheck();
      } else {
        setTimeout(() => {
          const active = typeof document !== "undefined" ? document.activeElement : null;
          if (!isInputLikeElement(active) && typeof window.mekaWantsKeyboard === "function") {
            window.mekaWantsKeyboard(false);
          }
        }, 40);
      }
    });

    // Accesos directos rápidos del HUD (estilo DynamicWin Shortcuts)
    els.hudActionGreet?.addEventListener("click", (event) => {
      event.stopPropagation();
      play("greet", line("greet"));
    });
    els.hudActionSleep?.addEventListener("click", (event) => {
      event.stopPropagation();
      if (pet.sleeping) wake();
      else sleep();
    });
    els.hudActionStyle?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleStyle();
    });

    // Botones switch de Modo Concentración y Liquid Glass (#focusToggleBtn, #focusCardSwitchBtn, #glassToggleBtn, #focusBadge)
    document.addEventListener("click", (event) => {
      const glassBtn = event.target.closest("#glassToggleBtn");
      if (glassBtn) {
        event.stopPropagation();
        setGlassMode(pet.glass === "liquid" ? "normal" : "liquid");
        return;
      }
      const focusBtn = event.target.closest("#focusToggleBtn, #focusCardSwitchBtn");
      if (focusBtn) {
        event.stopPropagation();
        if (focusActive) stopFocus();
        else startFocus();
        return;
      }
      const focusPill = event.target.closest("#focusBadge");
      if (focusPill && focusActive) {
        event.stopPropagation();
        stopFocus();
      }
    });

    // ResizeObserver sobre los hijos de contenido (nunca els.stage directo para evitar bucles durante el resorte)
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => {
        if (notchExpanded) {
          requestExpandedHeightUpdate();
        }
      });
      const observedTargets = [
        els.stageShelf,
        els.stageHero,
        els.heroMoodDrawer,
        els.heroMoodDrawerPanel,
        els.stageNotifCard,
        els.notifScrollArea,
        els.stageNotifList,
        els.stageSkinsCard,
        els.stageFocusCard,
        els.stageSettingsCard,
        els.mediaWidget,
        els.agentReplyDock,
        els.agentMessageStack || $("agentMessageStack"),
        els.proactiveBanner,
        els.radarBanner,
        els.chatForm,
      ];
      for (const target of observedTargets) {
        if (target) ro.observe(target);
      }
    }

    // MutationObserver en #stageShelf para cambios de hidden, open o hijos dinámicos
    if (typeof MutationObserver === "function" && els.stageShelf) {
      const mo = new MutationObserver(() => {
        if (notchExpanded) {
          requestExpandedHeightUpdate();
        }
      });
      mo.observe(els.stageShelf, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "open", "data-stage-view"],
      });
    }
  }

  // ------------------------------------------------------------------ Micrófono: Nota de voz Core (/v1/voice) + Web Speech fallback (#promptMic)

  let speechRecognizer = null;
  let speechListening = false;
  let voiceRecorder = null;
  let voiceStream = null;
  let voiceChunks = [];
  let voiceRecording = false;
  let voiceMaxTimer = null;

  function setMicVisualState(active) {
    const micBtn = $("promptMic") || els.promptMic;
    if (micBtn) {
      micBtn.classList.toggle("is-listening", Boolean(active));
      micBtn.setAttribute("aria-pressed", String(Boolean(active)));
    }
  }

  function releaseVoiceStream() {
    clearTimeout(voiceMaxTimer);
    voiceMaxTimer = null;
    voiceRecording = false;
    if (voiceStream) {
      for (const track of voiceStream.getTracks()) {
        try { track.stop(); } catch (_) {}
      }
      voiceStream = null;
    }
    setMicVisualState(false);
  }

  async function uploadVoiceBlob(audioBlob, mimeType) {
    if (!audioBlob || audioBlob.size === 0) return;
    play("thinking", null, { duration: 15_000 });
    updateAgentDock("Procesando nota de voz…", {
      tone: "working",
      badge: pet.privateMode ? "🔒🎙️ Procesando…" : "🎙️ Procesando…",
      animate: "update",
    });

    const ext = mimeType.includes("ogg") ? "voice.ogg" : (mimeType.includes("mp4") ? "voice.m4a" : "voice.webm");
    const form = new FormData();
    form.append("file", audioBlob, ext);
    form.append("session", "ws:pet");
    form.append("user", proactiveUser);
    form.append("audio", "true");
    form.append("private", String(Boolean(pet.privateMode)));

    try {
      const ep = coreHttpEndpoint("/v1/voice");
      const res = await fetch(ep.url, {
        method: "POST",
        headers: ep.headers,
        body: form,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (typeof data.transcription === "string" && data.transcription.trim()) {
        logActivity("user.voice", data.transcription.trim());
      } else {
        logActivity("user.voice", "audio nativo enviado");
      }

      const replies = Array.isArray(data.replies) ? data.replies : [];
      const texts = replies.map((r) => (r && typeof r.text === "string" ? r.text.trim() : "")).filter(Boolean);
      const firstReply = replies.find((r) => r && (r.text || r.emotion)) || {};
      const st = normalizeEmotion(firstReply.emotion, firstReply.text) || "happy";

      if (texts.length > 0) {
        play(st, texts.join("\n\n"), {
          directToDock: true,
          dockTone: st === "error" ? "error" : "reply",
          dockBadge: pet.privateMode ? "🔒🎙️ Voz" : "🎙️ Voz",
          forceExpand: Boolean(pet.autoExpandEvents),
        });
      } else {
        show("idle");
        updateAgentDock("Nota de voz recibida.", {
          tone: "reply",
          badge: "🎙️ Voz",
          animate: "update",
        });
      }

      const firstAudio = replies.find((r) => r && r.audio)?.audio;
      if (firstAudio) {
        playAudioClip(firstAudio);
      }
    } catch (err) {
      reportCoreFetchError("/v1/voice", err);
      play("error");
      say("No pude enviar la nota de voz a MEKA Core.", {
        forceExpand: Boolean(pet.autoExpandEvents),
        directToDock: true,
        dockTone: "error",
        dockBadge: "⚠️ Voz",
        pulseState: "error",
      });
    }
  }

  async function startCoreVoiceRecording() {
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
    ];
    let mimeType = "";
    if (typeof MediaRecorder.isTypeSupported === "function") {
      mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
    }
    voiceChunks = [];
    const recorder = mimeType ? new MediaRecorder(voiceStream, { mimeType }) : new MediaRecorder(voiceStream);
    voiceRecorder = recorder;
    voiceRecording = true;
    setMicVisualState(true);
    updateAgentDock("Grabando nota de voz… pulsa de nuevo el micrófono para enviar.", {
      tone: "working",
      badge: "🎙️ Grabando",
      animate: "update",
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        voiceChunks.push(ev.data);
      }
    };
    recorder.onerror = () => {
      releaseVoiceStream();
    };
    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || "audio/webm";
      const blob = new Blob(voiceChunks, { type: actualMime });
      voiceChunks = [];
      voiceRecorder = null;
      releaseVoiceStream();
      if (blob.size > 0) {
        uploadVoiceBlob(blob, actualMime);
      }
    };

    recorder.start();
    voiceMaxTimer = setTimeout(() => {
      if (voiceRecorder && voiceRecorder.state === "recording") {
        try { voiceRecorder.stop(); } catch (_) { releaseVoiceStream(); }
      }
    }, 25_000);
  }

  function initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return null;

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = "es-ES";

      recognition.onstart = () => {
        speechListening = true;
        setMicVisualState(true);
      };

      recognition.onend = () => {
        speechListening = false;
        setMicVisualState(false);
      };

      recognition.onerror = () => {
        speechListening = false;
        setMicVisualState(false);
      };

      recognition.onresult = (event) => {
        let transcript = "";
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          transcript += event.results[i][0].transcript;
        }
        const input = $("promptInput") || $("chatInput") || els.chatInput;
        if (input && transcript) {
          input.value = transcript;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.focus();
        }
      };

      return recognition;
    } catch (err) {
      console.warn("SpeechRecognition init error:", err);
      return null;
    }
  }

  async function toggleSpeechListening() {
    if (voiceRecording && voiceRecorder) {
      try {
        voiceRecorder.stop();
      } catch (_) {
        releaseVoiceStream();
      }
      return;
    }

    if (core.connected && navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder === "function") {
      try {
        await startCoreVoiceRecording();
        return;
      } catch {
        releaseVoiceStream();
      }
    }

    if (!speechRecognizer) {
      speechRecognizer = initSpeechRecognition();
    }
    if (!speechRecognizer) {
      say("Reconocimiento de voz no compatible o sin permiso de micrófono 🎙️", {
        directToDock: true,
        dockTone: "error",
        dockBadge: "🎙️ Micrófono",
        forceExpand: Boolean(pet.autoExpandEvents),
        pulseState: "error",
      });
      return;
    }

    if (speechListening) {
      try {
        speechRecognizer.stop();
      } catch (_) {}
    } else {
      try {
        speechRecognizer.start();
      } catch (err) {
        console.warn("SpeechRecognition start error:", err);
      }
    }
  }

  function setupMicrophone() {
    document.addEventListener("click", (event) => {
      const mic = event.target.closest("#promptMic");
      if (!mic) return;
      event.preventDefault();
      event.stopPropagation();
      toggleSpeechListening(mic);
    });
  }

  // ------------------------------------------------------------------ Samsung Brief interacciones (rueda y dots)

  let lastBriefWheelTime = 0;
  const BRIEF_WHEEL_COOLDOWN = 350; // ms (throttle de 350ms para evitar saltos rápidos)

  function handleBriefWheel(event) {
    const isOverPill =
      Boolean(event.target.closest("#skinBadge")) ||
      Boolean(event.target.closest("#stageTop")) ||
      Boolean(event.target.closest(".brief-viewport"));
    if (!isOverPill) return;

    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (Math.abs(delta) < 4) return;

    event.preventDefault();

    const now = performance.now();
    if (now - lastBriefWheelTime < BRIEF_WHEEL_COOLDOWN) return;
    lastBriefWheelTime = now;

    clearTimeout(briefPreviewTimer);

    if (delta > 0) {
      stepBrief(1);
    } else {
      stepBrief(-1);
    }
  }

  function setupBriefInteractions() {
    // 1. Wheel listener on #skinBadge y #stageTop con throttle de 350ms
    if (els.stageTop) {
      els.stageTop.addEventListener("wheel", handleBriefWheel, { passive: false });
    }
    if (els.skinBadge && els.skinBadge !== els.stageTop) {
      els.skinBadge.addEventListener("wheel", handleBriefWheel, { passive: false });
    }

    // 2. Click listener en #briefDots para cambiar directamente de tarjeta (compatibilidad si existe)
    if (els.briefDots) {
      els.briefDots.addEventListener("click", (event) => {
        event?.stopPropagation?.();
        const dot = event?.target?.closest?.("[data-brief-dot]");
        if (dot) {
          const target = dot.dataset?.briefDot || dot.getAttribute?.("data-brief-dot");
          if (target) {
            clearTimeout(briefPreviewTimer);
            pinUserBrief(target);
            setActiveBrief(target);
          }
        }
      });
    }

    // 3. Click listener en #stageNotifList para acciones de notificación (open / dismiss)
    if (els.stageNotifList) {
      els.stageNotifList.addEventListener("click", (event) => {
        const btn = event?.target?.closest?.("button[data-action]");
        if (!btn) return;
        event?.stopPropagation?.();
        const action = getAttrOrDataset(btn, "data-action");
        const id = Number(getAttrOrDataset(btn, "data-id"));
        if (id == null || isNaN(id)) return;
        if (action === "dismiss") {
          dismissNotification(id);
        } else if (action === "open") {
          openNotification(id);
        }
      });
    }

    const agentStackRoot = els.agentMessageStack || $("agentMessageStack");
    if (agentStackRoot) {
      agentStackRoot.addEventListener("click", (event) => {
        const btn = event?.target?.closest?.("button[data-action='dismiss-hanna']");
        if (!btn) return;
        event?.stopPropagation?.();
        dismissHannaMessage(getAttrOrDataset(btn, "data-msg-id"));
      });
    }

    // 4. Click listener en botón de limpiar todas (#notifClearAllBtn)
    if (els.notifClearAllBtn) {
      els.notifClearAllBtn.addEventListener("click", (event) => {
        event?.stopPropagation?.();
        clearAllNotifications();
      });
    }

    // 5. Click listeners contextuales en las tarjetas de brief para desplegar la vista correspondiente
    if (els.briefAvatar) {
      els.briefAvatar.addEventListener("click", (event) => {
        try {
          event?.stopPropagation?.();
          clearTimeout(briefPreviewTimer);
          pinUserBrief("avatar");
          setActiveBrief("avatar");
          if (!notchExpanded) {
            setNotchExpanded(true, { view: "hero" });
          } else {
            setStageView("hero");
          }
        } catch (_) {}
      });
    }
    if (els.briefMedia) {
      els.briefMedia.addEventListener("click", (event) => {
        try {
          event?.stopPropagation?.();
          clearTimeout(briefPreviewTimer);
          pinUserBrief("media");
          setActiveBrief("media");
          if (!notchExpanded) {
            setNotchExpanded(true, { view: "media" });
          } else {
            setStageView("media");
          }
        } catch (_) {}
      });
    }
    if (els.briefNotif) {
      els.briefNotif.addEventListener("click", (event) => {
        try {
          event?.stopPropagation?.();
          clearTimeout(briefPreviewTimer);
          pinUserBrief("notif");
          setActiveBrief("notif");
          if (!notchExpanded) {
            setNotchExpanded(true, { view: "notifs" });
          } else {
            setStageView("notifs");
          }
        } catch (_) {}
      });
    }

    // 6. Navegación One UI 9 Stacked Cards (mensajes de avatar acoplados + notificaciones apiladas)
    bindStackedDeckNavigation(els.agentMessageStack || $("agentMessageStack"), {
      getCount: () => (pendingConfirmId ? 1 : hannaMessageHistory.length),
      getIndex: () => hannaActiveIndex,
      setIndex: (idx, dir) => setHannaMessageIndex(idx, dir),
    });
    bindStackedDeckNavigation(els.stageNotifList || $("stageNotifList"), {
      getCount: () => {
        const shown = getDisplayedNotifInbox();
        return !notifStackExpandedAll && shown.length > 1 ? shown.length : 0;
      },
      getIndex: () => notifStackIndex,
      setIndex: (idx, dir) => setNotifStackIndex(idx, dir),
    });

    const stackModeBtn = els.notifStackModeBtn || $("notifStackModeBtn");
    if (stackModeBtn) {
      stackModeBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        notifStackExpandedAll = !notifStackExpandedAll;
        renderNotifInbox();
      });
    }

    // 7. Recalcular marquees en resize de ventana
    window.addEventListener("resize", () => {
      updateAllMarquees();
    });

    // Render inicial de pilas de mensajes e inbox de notificaciones
    renderHannaMessageStacks();
    renderNotifInbox();

    // Estado inicial en brief avatar
    setActiveBrief("avatar", { animate: false });
  }

  // ------------------------------------------------------------------ arranque

  function start() {
    document.documentElement.classList.toggle("desktop", hasNativeHost() || IS_DESKTOP);
    const skinParam = params.get("skin");
    if (skinParam && CATALOG.skins[skinParam]) {
      pet.skin = skinParam;
    }
    loadRadarPersistence();
    mergeLocalRadarIntoInbox();
    setupSkinsSelector();
    setupControls();
    setupNotch();
    setupBriefInteractions();
    syncIslandIllumination({ animate: false });
    setupMicrophone();
    setupLivingAvatarInteractions();

    // Estado inicial sincronizado de vistas contextuales
    ensureBubbleAlwaysHidden();
    if (els.menu) els.menu.hidden = true;
    if (els.stageCompactNotif && !compactNotifActive) els.stageCompactNotif.hidden = true;
    syncNotifSectionUI();
    renderPendingTasks();
    if (els.radarBanner && !activeRadarAlert) els.radarBanner.hidden = true;
    if (els.proactiveBanner && !activeProactiveAlert) els.proactiveBanner.hidden = true;
    if (els.confirmBar && !pendingConfirmId) els.confirmBar.hidden = true;
    if (els.bubbleTag && !pendingConfirmId) els.bubbleTag.hidden = true;
    setStageView(briefToStageView(activeBrief));
    if (els.miniMusicBar) els.miniMusicBar.hidden = true;
    if (els.hudBatteryChip) els.hudBatteryChip.hidden = true;

    preload(skin());
    if (els.miniThumb) els.miniThumb.src = skin().sprites.idle;
    renderPixel();
    show(base);

    // Actualizar marquees una vez renderizado el estado inicial
    updateAllMarquees();

    const coreUrl = params.get("core") || DEFAULT_CORE_URL;
    const token = BOOT_TOKEN;
    if ($("coreUrl") && params.get("core")) $("coreUrl").value = coreUrl;
    if (els.coreToken && token) els.coreToken.value = token;
    updateFocusUI();
    connectCore(coreUrl, token);
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => setHostVisible(!document.hidden));
      if (document.hidden !== undefined) {
        setHostVisible(!document.hidden);
      }
    }
    if (typeof window !== "undefined" && !window.__mekaGlobalGuardBound && typeof window.addEventListener === "function") {
      window.__mekaGlobalGuardBound = true;
      window.addEventListener("error", (ev) => {
        try {
          logActivity("ui.error", String(ev?.message || "unexpected_error"));
        } catch (_) {}
      });
      window.addEventListener("unhandledrejection", (ev) => {
        if (typeof ev?.preventDefault === "function") ev.preventDefault();
        try {
          logActivity("ui.error", String(ev?.reason?.message || ev?.reason || "unhandled_promise"));
        } catch (_) {}
      });
    }
    if (typeof window.mekaNotifyReady === "function") {
      try {
        window.mekaNotifyReady();
      } catch (_) {}
    }
    void fetchPendingTasks();
    void seedRadarRecentFromNative();
    clearInterval(taskTickTimer);
    taskTickTimer = setInterval(() => {
      schedulePendingTaskAlarm();
      if (notifSection === "tasks" && notchExpanded) {
        renderPendingTasks();
      }
    }, 15_000);
    clearInterval(hannaPulseTimer);
    hannaPulseTimer = setInterval(() => {
      evaluateHannaProactivePulse({ source: "heartbeat" });
    }, 5 * 60_000);
    setTimeout(() => {
      evaluateHannaProactivePulse({ source: "startup" });
    }, 10_000);
  }

  window.MEKA = {
    emit: handleEvent, emitNativeEvent, setHostVisible, isHostVisible: () => hostVisible,
    restoreFromNativeTempHide, hideToSystemTray,
    state: () => ({
      ...pet, current, base, activeBrief, stageView, notchExpanded, hannaActiveIndex,
      notifStackIndex, notifStackExpandedAll, notifSection, radarFilterOnly: notifSection === "radar",
      compactNotifActive, focusActive, focusUntil, notifications: [...notificationInbox],
      localRadarInbox: [...localRadarInbox], pendingTasks: [...pendingTasks], activeProactiveAlert,
    }),
    canAutoCollapse, isAnyStageInputActive,
    getHannaMessages: () => [...hannaMessageHistory],
    setHannaMessageIndex, dismissHannaMessage, setNotifStackIndex,
    get notifSection() { return notifSection; },
    get radarFilterOnly() { return notifSection === "radar"; },
    setNotifSection, setRadarFilterOnly, refreshProactiveTasks, getLocalDateKey, formatPastDayLabel,
    openRadarDashboard, seedRadarRecentFromNative, sanitizeRadarUrl, sanitizeStoreUrl,
    isAllowedStoreUrl: (u) => Boolean(sanitizeStoreUrl(u)), extractAllowedStoreHost,
    stripNotificationUrls, dismissCompactNotifPopup, setBrief: setActiveBrief, cycleBrief: stepBrief,
    toggleNotch: () => setNotchExpanded(!notchExpanded), syncAutoStartUI, openNotification,
    dismissNotification, clearAllNotifications, getNotificationEmoji, getNotificationBrandSpec,
    checkAndApplyMarquee, updateAllMarquees, setStageView, setSkinsCardOpen, setHeroMoodDrawerOpen,
    setGlassMode, setAutoExpandMode, setWinEventsEnabled, setState, normalizeEmotion,
    triggerTempBodyMotion, spawnParticles, spawnMiniParticles, startMiniParticles,
    triggerIslandSubtlePulse, triggerIslandMediaGlow, syncIslandIllumination, applySystemMedia,
    showProactiveAlert, hideProactiveAlert, triggerMomentaryExpansion, fetchPendingTasks, sendTaskAction,
    triggerProactiveCheck, triggerSituationalProactivity, evaluateHannaProactivePulse,
    parseQuickTaskSchedule, createQuickTask, schedulePendingTaskAlarm, HANNA_PROACTIVE_PRESETS,
    toggleSpeechListening, startFocus, stopFocus, computeExpandedHeight,
  };

  start();
})();
