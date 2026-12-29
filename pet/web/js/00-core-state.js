/* MEKA · Core Config & Shared State */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  C.CATALOG = window.MEKA_SKINS;
  C.STORAGE_KEY = "meka.companion.v2";
  F.hasNativeHost = () =>
    typeof window.mekaStartDrag === "function" || Boolean(window.MEKA_NATIVE);
  C.params = new URLSearchParams(location.search);
  C.BOOT_TOKEN = C.params.get("token") || "";
  if (C.params.has("token")) {
    C.params.delete("token");
    try {
      if (typeof window.history?.replaceState === "function") {
        const cleanQuery = C.params.toString();
        window.history.replaceState(null, "", `${location.pathname || "/"}${cleanQuery ? `?${cleanQuery}` : ""}${location.hash || ""}`);
      }
    } catch (_) {}
  }
  C.IS_DESKTOP = F.hasNativeHost() || C.params.has("desktop");
  C.DEFAULT_CORE_URL = "ws://127.0.0.1:8765/v1/events";

  C.FX = {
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

  C.HEAD_FX = {
    gaming_headset: { particle: "headset", altParticle: "music", miniParticle: "headset", every: 1550, miniEvery: 2800, color: "#a855f7", color2: "#38bdf8" },
    focus_glasses:  { particle: "glasses", altParticle: "sparkle", miniParticle: "glasses", every: 1750, miniEvery: 3000, color: "#38bdf8", color2: "#818cf8" },
    sleep_cozy:     { particle: "z", altParticle: "sleepZ", miniParticle: "z", every: 1250, miniEvery: 2600, color: "#a78bfa", color2: "#6366f1" },
    default:        { particle: null, altParticle: null, miniParticle: null, every: 0, miniEvery: 0, color: "", color2: "" },
  };

  C.SAMPLE_EVENTS = [
    ["📂 Trabajando", { type: "agent.working", data: { task: "Organizando repositorio" } }],
    ["✅ Completado", { type: "agent.done", data: { summary: "Tarea finalizada con éxito ✨" } }],
    ["🤔 Pensando", { type: "emotion", data: { emotion: "thinking" } }],
    ["🔐 Autorizar", { type: "agent.confirm", data: { id: "demo-1", action: "Borrar nota.txt en ordenar", client: "gemini", details: { folder: "ordenar", op: "delete", paths: ["nota.txt"], danger: false } } }],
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

  F.$ = (id) => document.getElementById(id);
  F.pick = (list) => list[Math.floor(Math.random() * list.length)];


  // Shared config constants used across modules
  Object.assign(C, {
    FOCUS_RENEW_MS: 180 * 60 * 1000,
    RADAR_ALERT_AUTO_HIDE_MS: 12_000,
    RADAR_INBOX_STORAGE_KEY: "meka.radar.inbox.v1",
    RADAR_SESSION_STORAGE_KEY: "meka.radar.session.v2",
    RADAR_DISMISSED_STORAGE_KEY: "meka.radar.dismissed.v1",
    RADAR_INBOX_MAX_ITEMS: 8,
    RADAR_SESSION_MAX_ITEMS: 20,
    LOCAL_TASKS_STORAGE_KEY: "meka.local.tasks.v1",
    COMPACT_NOTIF_AUTO_HIDE_MS: 7000,
    STALE_NOTIF_SILENT_AGE_MS: 60_000,
    AWAY_RETURN_MIN_MS: 5 * 60 * 1000,
    INACTIVITY_DELAY_MS: 60_000,
    NATIVE_IDLE_FRESH_MS: 75_000,
    YAWN_DURATION_MS: 3500,
    HANNA_HISTORY_LIMIT: 10,
    STACK_GLIDE_MS: 280,
    STACK_WHEEL_THRESHOLD: 22,
    STACK_WHEEL_COOLDOWN_MS: 240,
    HERO_MOOD_AUTO_HIDE_MS: 3000,
    BRIEFS: ["avatar", "media", "notif"],
    FREE_GAMES_CATEGORY: "juegos gratis",
    ALLOWED_STORE_HOSTS: new Set(["store.epicgames.com", "store.steampowered.com"]),
    CONTEXT_BREAK_THRESHOLD_MS: 50 * 60 * 1000,
    EXPANDED_ISLAND_WIDTH: 352,
    COLLAPSED_ISLAND_WIDTH: 236,
    BRIEF_WHEEL_COOLDOWN: 350,
  });

  function defaults() {
    return {
      skin: "hana",
      outfit: "",
      headVariant: "",
      scenesEnabled: true,
      style: "anime",
      theme: "dark",
      glass: "liquid",
      sleeping: false,
      privateMode: false,
      autoExpandEvents: false,
      winEventsEnabled: true,
      headsetInMedia: true,
    };
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(C.STORAGE_KEY));
      if (saved && typeof saved === "object") {
        const glass = saved.glass === "normal" || saved.glass === "lite" ? saved.glass : "liquid";
        // Ignora autoExpandEvents de sesiones antiguas salvo toggle manual explícito
        const autoExpandEvents = saved.autoExpandManual === true
          ? Boolean(saved.autoExpandEvents)
          : false;
        const winEventsEnabled = typeof saved.winEventsEnabled === "boolean"
          ? saved.winEventsEnabled
          : true;
        const headsetInMedia = typeof saved.headsetInMedia === "boolean"
          ? saved.headsetInMedia
          : true;
        return { ...F.defaults(), ...saved, glass, autoExpandEvents, winEventsEnabled, headsetInMedia, style: "anime" };
      }
    } catch {
      /* Almacenamiento no disponible */
    }
    return F.defaults();
  }

  function save(nextState) {
    if (nextState && typeof nextState === "object") {
      Object.assign(S.pet, nextState);
    }
    try {
      localStorage.setItem(C.STORAGE_KEY, JSON.stringify(S.pet));
    } catch {
      /* Modo privado */
    }
  }

  Object.assign(F, { defaults, load, save });
  S.pet = F.load();
  if (!C.CATALOG?.skins?.[S.pet.skin]) {
    S.pet.skin = C.CATALOG?.skins?.[C.CATALOG?.default] ? C.CATALOG.default : "hana";
    F.save();
  }
  S.pet.style = "anime";


  // Shared runtime state initialized cleanly on M.state
  Object.assign(S, {
    supportsDisplayTransition: undefined,
    base: S.pet.sleeping ? "sleeping" : "idle",
    current: S.pet.sleeping ? "sleeping" : "idle",
    agentWorking: false, pendingConfirmId: null, confirmQueue: [], confirmGuardTimer: null, pendingDockQueue: [], dockUpdateSeq: 0,
    transientTimer: null, particleTimer: null, particleSeq: 0, miniParticleTimer: null, miniParticleSeq: 0,
    activeParticleKind: null, activeParticleEvery: 450, activeMiniParticleKind: null, activeMiniParticleEvery: 1100,
    bubbleTimer: null, typeTimer: null, lastPet: 0, inactivityTimer: null, isAutoSleeping: false,
    isMusicReactivity: false, musicActiveLabel: null, transientEventTimer: null, transientEventAction: null,
    islandPulseTimer: null, mediaGlowTimer: null, islandPulsePreviewText: null, petClickMoodIndex: 0,
    hasDockMessage: false, focusActive: false, focusUntil: null, focusInterval: null, focusRenewTimer: null,
    lastFocusToggleAt: 0, proactiveUser: new URLSearchParams(window.location.search).get("user") || "me",
    pendingTasks: [], activeProactiveAlert: null, localRadarInbox: [], dismissedRadarIds: new Set(),
    taskAlarmTimer: null, taskTickTimer: null, hannaPulseTimer: null, activeTaskChipMinutes: 0,
    offlineLocalTaskSeq: -5000, firedTaskReminderKeys: new Map(), notifSection: "system",
    notifSectionSwitchTimer: null, activeRadarAlert: null, radarAutoHideTimer: null, radarAutoHideDeadline: 0,
    radarRemainingMs: 0, radarBannerHovered: false, compactNotifActive: false, activeCompactNotif: null,
    compactNotifTimer: null, compactNotifDeadline: 0, compactNotifRemainingMs: 0, compactNotifHovered: false,
    compactNotifWasExpandedBefore: false, compactNotifPrevView: "hero", momentaryExpandTimer: null,
    momentaryCollapseAt: 0, wasCollapsedBeforeMomentary: false, lastNativeIdleAt: 0, localYawnTimer: null,
    awaySinceAt: 0, hostHiddenAt: 0, awayNotifIds: new Set(),
    isLocalYawning: false, tempBodyMotionTimer: null, activeTempBodyMotion: null, lastPowerPlugged: null,
    lastPowerLowOrSaver: false, activeWindowsContext: "normal", activeWindowsApp: "",
    activeWindowsContextSpec: null, islandPulsePreviewIconSvg: "", islandPulsePreviewColor: "",
    lastNetworkOnline: null, lastVolumePercent: null, lastVolumeMuted: null, petDoubleClickToggle: false,
    heightUpdateRafId: null, hannaMessageHistory: [], hannaActiveIndex: 0, hannaMessageSeq: 0,
    notifStackIndex: 0, notifStackExpandedAll: false, mediaShowRemaining: false, lastCopiedTrackTimer: null,
    stageInputFocusOutTimer: null, boundStackDecks: new WeakSet(), stackGlideTimers: new WeakMap(),
    stackPostLayoutRafs: new WeakMap(), proactiveCooldowns: new Map(), recentNonRadarNotifTimes: [],
    contextFocusStartedAt: 0, lastPowerLow20: false, skinsCardOpen: false, stageView: "hero",
    heroMoodDrawerOpen: false, heroMoodAutoHideTimer: null, heroMoodKeyboardFocus: false,
    lastNeonStateKey: "", stateNeonIgniteTimer: null, lastUserActivityTime: 0,
    ambientStandbyTimer: null, ambientProactiveStep: 0, pendingBubbleDock: null,
    activeSceneId: null, activeSceneFg: null, activeSceneMode: "classic",
    manualSceneOverride: null, manualHeadOverride: null, sceneApplyToken: 0, sceneEvictTimer: null,
    bubbleDockAnimTimer: null, dockAnimResetTimer: null, stackCardMinHeights: new WeakMap(),
    observedStackContainers: new WeakSet(), observedStackFrontCards: new WeakMap(),
    stackCardToContainer: new WeakMap(), stackResizeObserver: null, screenshotHideTimer: null,
    offset: { x: 0, y: 0 }, press: null, stageTopPress: null, stageWasDragged: false,
    activeBrief: "avatar", briefPreviewTimer: null, userPinnedBrief: null, userPinnedBriefTimer: null,
    notificationInbox: [], seenNotificationIds: new Set(), notifContentLedger: new Map(), initialNotificationsLoaded: false,
    systemSyncTimer: null, activeMediaAccents: ["#38bdf8", "#0ea5e9"], lastIllumSignature: "",
    illumTransitionTimer: null, marqueeRafId: null, pendingMarqueeRefresh: false,
    activeMedia: null, mediaTicker: null, hostVisible: typeof document !== "undefined" ? !document.hidden : true,
    lastSystemSnapshotAt: 0, activeMediaSyncedAt: 0, activeMediaSyncedPos: 0,
    activeCoverObjectUrl: null, activeCoverResolveToken: 0, mediaCoverRetryTimer: null,
    activeCoverTrackKey: "", activeCoverSourceKey: "", activeCoverDisplayUrl: null, activeCoverRetrySourceKey: "",
    lastFriendlyErrorMsg: "", lastFriendlyErrorAt: 0, friendlyErrorTimer: null,
    activeTtsAudio: null, activeTtsObjectUrl: null, notchExpanded: false, notchCollapseTimer: null,
    notchAutoExpandTimer: null, springAnimId: null, lastSpringTime: 0, cachedExpandedTargetH: 434,
    lastSpringIpcMs: 0, lastAppliedW: null, lastAppliedH: null, lastAppliedR: null,
    speechRecognizer: null, speechListening: false, voiceRecorder: null, voiceStream: null,
    voiceChunks: [], voiceRecording: false, voiceMaxTimer: null, lastBriefWheelTime: 0,
  });

  S.core = {
    ws: null,
    connected: false,
    offline: false,
    authError: false,
    authErrorMsg: "",
    retry: 1000,
    timer: null,
    url: C.DEFAULT_CORE_URL,
    token: "",
  };
  S.core.send = (message) => {
    const ws = S.core.ws;
    if (!S.core.connected || !ws || typeof ws.send !== "function") return false;
    if (typeof ws.readyState === "number" && ws.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
