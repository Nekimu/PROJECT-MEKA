/* MEKA · Icon Library (3/5): Settings, Moods, UI, Battery & Particle Icons. */
(function (root) {
  "use strict";

  const parts = root.__MEKA_ICONS_PARTS__;
  const { svg, svgSolid, BRAND_ICONS } = parts;

  const SETTINGS_ICONS = Object.freeze({
    // Modos e interfaz (toggles)
    focus: BRAND_ICONS.focus.svg,
    glass: svg(
      '<path d="M12 3.2 5.6 11.4a7.2 7.2 0 1 0 12.8 0Z"/>' +
        '<path d="M9.2 14.3a3.4 3.4 0 0 0 3.2 3.1"/>'
    ),
    private: svg(
      '<rect x="5" y="11" width="14" height="9.5" rx="2.5"/>' +
        '<path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>' +
        '<circle cx="12" cy="15.7" r="1.1" fill="currentColor" stroke="none"/>'
    ),
    sleep: svg(
      '<path d="M19.8 14.2A7.8 7.8 0 1 1 9.8 4.2a6.2 6.2 0 0 0 10 10Z"/>'
    ),
    themeLight: svg(
      '<circle cx="12" cy="12" r="4"/>' +
        '<path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>'
    ),
    themeDark: svg(
      '<path d="M19.4 14.4A7.4 7.4 0 1 1 9.6 4.6a5.8 5.8 0 0 0 9.8 9.8Z"/>' +
        '<path d="M17.5 4.8v2.6M16.2 6.1h2.6"/>'
    ),
    autoExpand: svg(
      '<rect x="5" y="4.5" width="14" height="5" rx="2.5"/>' +
        '<path d="m8.5 13 3.5 3.5 3.5-3.5"/>' +
        '<path d="M8 19h8"/>'
    ),
    winEvents: svg(
      '<rect x="4" y="4" width="7" height="7" rx="1.2"/>' +
        '<rect x="13" y="4" width="7" height="7" rx="1.2"/>' +
        '<rect x="4" y="13" width="7" height="7" rx="1.2"/>' +
        '<rect x="13" y="13" width="7" height="7" rx="1.2"/>'
    ),
    autoStart: svg(
      '<path d="M12 3.5c3.4 2.2 4.8 5.6 4.8 9.7l-2.1 2.3H9.3L7.2 13.2c0-4.1 1.4-7.5 4.8-9.7Z"/>' +
        '<circle cx="12" cy="9.8" r="1.4"/>' +
        '<path d="M9.5 18v2.5M14.5 18v2.5M12 18v3"/>'
    ),

    // Acciones rápidas
    proactive: svg(
      '<path d="M11.5 3.8 13.2 8.4l4.6 1.7-4.6 1.7-1.7 4.6-1.7-4.6L5.2 10.1l4.6-1.7Z"/>' +
        '<path d="M18.5 15.5v3M17 17h3"/>'
    ),
    center: svg(
      '<circle cx="12" cy="12" r="5.5"/>' +
        '<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>' +
        '<circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>'
    ),
    dodge: svg(
      '<path d="M7.5 8.5 4 12l3.5 3.5"/>' +
        '<path d="M16.5 8.5 20 12l-3.5 3.5"/>' +
        '<path d="M4.5 12h15"/>'
    ),
    screenshot: svg(
      '<path d="M4.5 8.5a2 2 0 0 1 2-2h2l1.4-2h4.2l1.4 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2Z"/>' +
        '<circle cx="12" cy="13" r="3.2"/>'
    ),
    popout: svg(
      '<path d="M19 11V7a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2H10"/>' +
        '<rect x="12.5" y="13.5" width="8" height="5.5" rx="1.4"/>'
    ),
    close: svg(
      '<path d="M12 3.5v7"/>' +
        '<path d="M16.6 6.2a7.5 7.5 0 1 1-9.2 0"/>'
    ),
  });

  const MOOD_ICONS = Object.freeze({
    love: svg(
      '<path d="M12 19.8s-6.8-4.4-8.4-8.4A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.4 4.8c-1.6 4-8.4 8.4-8.4 8.4Z"/>'
    ),
    excited: svg(
      '<path d="M12 3.2 14.3 8.4 20 9.1l-4.2 3.9 1.1 5.7-4.9-2.8-4.9 2.8 1.1-5.7L4 9.1l5.7-.7Z"/>'
    ),
    shy: svg(
      '<path d="M12 9.8C9.28 6.88 9.6 3.64 12 3.1c2.4.54 2.72 3.78 0 6.7"/>' +
        '<path d="M14.09 11.32c1.94-3.49 5.12-4.18 6.37-2.07.23 2.45-2.75 3.76-6.37 2.07"/>' +
        '<path d="M13.29 13.78c3.92.76 5.57 3.58 3.94 5.42-2.25.98-4.42-1.46-3.94-5.42"/>' +
        '<path d="M10.71 13.78c.48 3.96-1.69 6.4-3.94 5.42-1.63-1.84.02-4.66 3.94-5.42"/>' +
        '<path d="M9.91 11.32C6.29 13.01 3.31 11.7 3.54 9.25c1.25-2.11 4.43-1.42 6.37 2.07"/>' +
        '<circle cx="12" cy="12" r="2"/>'
    ),
    chill: svg(
      '<path d="M4.5 10.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z"/>' +
        '<path d="M15.5 11.5h1.8a2.2 2.2 0 0 1 0 4.4h-1.8"/>' +
        '<path d="M8 5.2c0 1.2 1.2 1.4 1.2 2.6M12 4.8c0 1.2 1.2 1.4 1.2 2.6"/>'
    ),
    curious: svg(
      '<circle cx="10.8" cy="10.8" r="6.2"/>' +
        '<path d="m15.4 15.4 4.6 4.6"/>'
    ),
    gaming: svgSolid(
      '<path d="M4.73,20q-1.5,0-2.56-1.07t-1.11-2.6q0-0.22 0.02-0.45t0.08-0.45l2.1-8.4Q3.6,5.68 4.68,4.84T7.13,4h9.75q1.38,0 2.45,0.84q1.07,0.84 1.42,2.19l2.1,8.4q0.05,0.23 0.09,0.46t0.04,0.46q0,1.52-1.09,2.59T19.28,20q-1.05,0-1.95-0.55q-0.9-0.55-1.35-1.5l-0.7-1.45q-0.13-0.25-0.38-0.38T14.38,16H9.63Q9.35,16 9.1,16.13T8.73,16.5l-0.7,1.45q-0.45,0.95-1.35,1.5T4.73,20ZM4.8,18q0.47,0 0.86-0.25t0.59-0.68l0.7-1.42q0.38-0.78 1.1-1.21T9.63,14h4.75q0.85,0 1.58,0.45t1.12,1.2l0.7,1.42q0.2,0.43 0.59,0.68T19.23,18q0.7,0 1.2-0.46t0.53-1.16q0,0.02-0.05-0.47L18.8,7.52q-0.18-0.68-0.7-1.1T16.88,6H7.13Q6.43,6 5.89,6.43T5.2,7.52L3.1,15.9q-0.05,0.15-0.05,0.45q0,0.7 0.51,1.17Q4.08,18 4.8,18Zm9.41-7.29Q14.5,10.43 14.5,10q0-0.43-0.29-0.71T13.5,9T12.79,9.29T12.5,10t0.29,0.71T13.5,11t0.71-0.29Zm2-2Q16.5,8.42 16.5,8q0-0.43-0.29-0.71T15.5,7T14.79,7.29T14.5,8q0,0.42 0.29,0.71T15.5,9t0.71-0.29Zm0,4Q16.5,12.43 16.5,12t-0.29-0.71T15.5,11t-0.71,0.29T14.5,12t0.29,0.71T15.5,13t0.71-0.29Zm2-2Q18.5,10.43 18.5,10q0-0.43-0.29-0.71T17.5,9T16.79,9.29T16.5,10t0.29,0.71T17.5,11t0.71-0.29ZM9.04,12.29q0.21-0.21 0.21-0.54v-1h1q0.33,0 0.54-0.21T11,10q0-0.33-0.21-0.54T10.25,9.25h-1v-1q0-0.32-0.21-0.54Q8.83,7.5 8.5,7.5q-0.32,0-0.54,0.21Q7.75,7.93 7.75,8.25v1h-1q-0.32,0-0.54,0.21T6,10t0.21,0.54t0.54,0.21h1v1q0,0.32 0.21,0.54T8.5,12.5q0.33,0 0.54-0.21Z"/>'
    ),
    focus: BRAND_ICONS.focus.svg,
    sleeping: svg(
      '<path d="M18.6 14.2a7 7 0 1 1-8.8-8.8 5.5 5.5 0 0 0 8.8 8.8Z"/>' +
        '<path d="M15.5 5h3.8l-3.8 4h3.8"/>'
    ),
  });

  function getBatteryIcon(percent, charging) {
    const pct = Number.isFinite(Number(percent))
      ? Math.max(0, Math.min(100, Math.round(Number(percent))))
      : 100;
    const fillW = pct > 0 ? Math.max(1.8, Math.round((pct / 100) * 12.6 * 10) / 10) : 0;
    const body =
      '<rect x="2" y="7" width="17" height="10" rx="2.5"/>' +
      '<path d="M21 10.5v3"/>' +
      (fillW > 0
        ? '<rect x="4.2" y="9.2" width="' +
          fillW +
          '" height="5.6" rx="1" fill="currentColor" stroke="none" opacity="' +
          (charging ? '0.45' : '0.92') +
          '"/>'
        : '');
    const bolt = charging
      ? '<path d="M11.6 4.2 8.2 12h3.1l-1.3 7.8 3.9-7.8h-3l.7-7.8z" fill="currentColor" stroke="var(--bg, #0d111a)" stroke-width="1.15"/>'
      : '';
    return svg(body + bolt);
  }

  const UI_ICONS = Object.freeze({
    chevronDown: svg('<path d="m6 9 6 6 6-6"/>'),
    bell: BRAND_ICONS.system.svg,
    radar: BRAND_ICONS.radar_novedades.svg,
    settings: svg(
      '<circle cx="12" cy="12" r="3"/>' +
        '<path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18"/>'
    ),
    close: svg('<path d="M6 6 18 18M18 6 6 18"/>'),
    sparkles: SETTINGS_ICONS.proactive,
    focus: svg(
      '<circle cx="12" cy="12" r="7.5"/>' +
        '<circle cx="12" cy="12" r="2.6"/>' +
        '<path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4"/>'
    ),
    moreHorizontal: svg(
      '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/>' +
        '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>' +
        '<circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>'
    ),
    sendArrow: svg('<path d="M12 19V5M6.5 10.5 12 5l5.5 5.5"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    pin: svg('<path d="M9 4.5h6l-1 5 2.5 2.5v1.5H7.5V12L10 9.5l-1-5zM12 13.5V20"/>'),
    clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v4.5l3 1.8"/>'),
    check: svg('<path d="m5.5 12.5 4.2 4.2L18.5 7.5"/>'),
    snooze: svg('<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5h4.8l-4.8 5h4.8"/>'),
    cpu: svg(
      '<rect x="7" y="7" width="10" height="10" rx="2"/>' +
        '<path d="M9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5"/>'
    ),
    reset: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9M4.5 4.5V9H9"/>'),
    play: svg('<path d="m8 6 10 6-10 6V6z" fill="currentColor" stroke="none"/>'),
    pause: svg(
      '<rect x="7" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none"/>' +
        '<rect x="13.5" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none"/>'
    ),
    prevTrack: svg(
      '<path d="M6.5 6.5v11"/>' +
        '<path d="m17.5 6.5-8.5 5.5 8.5 5.5V6.5z" fill="currentColor" stroke="none"/>'
    ),
    nextTrack: svg(
      '<path d="m6.5 6.5 8.5 5.5-8.5 5.5V6.5z" fill="currentColor" stroke="none"/>' +
        '<path d="M17.5 6.5v11"/>'
    ),
    volumeOn: svg(
      '<path d="M11 5.5 6.5 9.5H3.5v5h3L11 18.5V5.5z"/>' +
        '<path d="M15 9.2a4.5 4.5 0 0 1 0 5.6M17.8 6.8a8 8 0 0 1 0 10.4"/>'
    ),
    volumeMuted: svg(
      '<path d="M11 5.5 6.5 9.5H3.5v5h3L11 18.5V5.5z"/>' +
        '<path d="m15.5 9.5 5 5M20.5 9.5l-5 5"/>'
    ),
    audioMixer: svg(
      '<path d="M5 5v14M12 5v14M19 5v14"/>' +
        '<circle cx="5" cy="9" r="2" fill="currentColor"/>' +
        '<circle cx="12" cy="15" r="2" fill="currentColor"/>' +
        '<circle cx="19" cy="11" r="2" fill="currentColor"/>'
    ),
    externalApp: svg(
      '<path d="M14 4.5h5.5V10M19.5 4.5l-8.5 8.5"/>' +
        '<path d="M18.5 13.5v4a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2h4"/>'
    ),
    copy: svg(
      '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/>' +
        '<path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>'
    ),
    searchVideo: svg(
      '<circle cx="11" cy="11" r="6.5"/>' +
        '<path d="m16 16 4 4"/>' +
        '<path d="m9.5 8.5 4 2.5-4 2.5v-5z" fill="currentColor" stroke="none"/>'
    ),
    messageBubble: svg(
      '<path d="M5 6.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H9.5l-4 3v-3H5A1.5 1.5 0 0 1 3.5 16V8A1.5 1.5 0 0 1 5 6.5Z"/>'
    ),
    sparkleMini: svg('<path d="M12 3.5 14 9l5.5 2-5.5 2-2 5.5L10 13l-5.5-2L10 9l2-5.5Z"/>'),
    gamepadDown: BRAND_ICONS.game_update.svg,
    music: svg('<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="3.5" y="13.5" width="3.5" height="6" rx="1.6"/><rect x="17" y="13.5" width="3.5" height="6" rx="1.6"/>'),
    trayHide: svg('<path d="M5 12h14" stroke-width="2.2"/>'),
  });

  const PARTICLE_ICONS = Object.freeze({
    heart: {
      color: "#f472b6",
      svg: svg('<path d="M12 19.6s-6.8-4.4-8.4-8.2A4.7 4.7 0 0 1 12 6.8a4.7 4.7 0 0 1 8.4 4.6c-1.6 3.8-8.4 8.2-8.4 8.2Z" fill="currentColor" fill-opacity="0.28"/>'),
    },
    sparkle: {
      color: "#fbbf24",
      svg: svg('<path d="M12 3l2.1 6.1L20 11.2l-5.9 2.1L12 19.5l-2.1-6.2L4 11.2l5.9-2.1L12 3Z" fill="currentColor" fill-opacity="0.24"/>'),
    },
    star: {
      color: "#fde047",
      svg: svg('<path d="m12 3.4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 3.4Z" fill="currentColor" fill-opacity="0.24"/>'),
    },
    flower: {
      color: "#f9a8d4",
      svg: svg('<circle cx="12" cy="12" r="2.2" fill="currentColor" fill-opacity="0.45"/><path d="M12 4.5a2.3 2.3 0 0 1 2.3 2.5c0 1.4-2.3 2.8-2.3 2.8S9.7 8.4 9.7 7A2.3 2.3 0 0 1 12 4.5Zm0 15a2.3 2.3 0 0 1-2.3-2.5c0-1.4 2.3-2.8 2.3-2.8s2.3 1.4 2.3 2.8A2.3 2.3 0 0 1 12 19.5Zm7.5-7.5a2.3 2.3 0 0 1-2.5 2.3c-1.4 0-2.8-2.3-2.8-2.3s1.4-2.3 2.8-2.3a2.3 2.3 0 0 1 2.5 2.3Zm-15 0A2.3 2.3 0 0 1 7 9.7c1.4 0 2.8 2.3 2.8 2.3S8.4 14.3 7 14.3A2.3 2.3 0 0 1 4.5 12Z"/>'),
    },
    coffee: {
      color: "#f59e0b",
      svg: svg('<path d="M5 10.5h10v4.8a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-4.8Z" fill="currentColor" fill-opacity="0.2"/><path d="M15 11.5h2a2 2 0 0 1 0 4h-2"/><path d="M8.5 5.2v2M12 4.5v2.7"/>'),
    },
    question: {
      color: "#38bdf8",
      svg: svg('<circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.14"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.7c0 1.6-2.4 2-2.4 3.4"/><circle cx="12" cy="16.5" r="0.9" fill="currentColor" stroke="none"/>'),
    },
    trophy: {
      color: "#facc15",
      svg: svg('<path d="M7.5 5h9v4.5a4.5 4.5 0 0 1-9 0V5Z" fill="currentColor" fill-opacity="0.22"/><path d="M7.5 6.5H5a1.5 1.5 0 0 0 0 3h2.5M16.5 6.5H19a1.5 1.5 0 0 1 0 3h-2.5M12 14v4.5M8.8 18.5h6.4"/>'),
    },
    music: {
      color: "#c084fc",
      svg: svg('<path d="M10 17V6.5l8-1.5v10.5"/><circle cx="7.5" cy="17.5" r="2.5" fill="currentColor" fill-opacity="0.3"/><circle cx="15.5" cy="15.5" r="2.5" fill="currentColor" fill-opacity="0.3"/>'),
    },
    bolt: {
      color: "#34d399",
      svg: svg('<path d="M13 3.5 6.5 13h5l-1 7.5L17.5 11h-5l.5-7.5Z" fill="currentColor" fill-opacity="0.26"/>'),
    },
    battery: {
      color: "#34d399",
      svg: BRAND_ICONS.battery.svg,
    },
    batteryLow: {
      color: "#f59e0b",
      svg: BRAND_ICONS.battery_low.svg,
    },
    thought: {
      color: "#a78bfa",
      svg: svg('<path d="M8.2 15.2a4 4 0 0 1-.4-7.9A4.8 4.8 0 0 1 17 8.4a3.4 3.4 0 0 1-.4 6.8H8.2Z" fill="currentColor" fill-opacity="0.2"/><circle cx="7.2" cy="18.2" r="1.2" fill="currentColor" stroke="none"/><circle cx="5.2" cy="20.4" r="0.7" fill="currentColor" stroke="none"/>'),
    },
    sleepZ: {
      color: "#a78bfa",
      svg: svg('<path d="M6.5 8.5h6l-6 7h6"/><path d="M14.5 5.5h4l-4 4.5h4" stroke-width="1.6"/>'),
    },
    gamepad: {
      color: "#a855f7",
      svg: MOOD_ICONS.gaming,
    },
    focus: {
      color: "#38bdf8",
      svg: svg('<circle cx="12" cy="12" r="7.5" fill="currentColor" fill-opacity="0.14"/><circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none"/>'),
    },
    dizzy: {
      color: "#fbbf24",
      svg: svg('<path d="M12 12c0-1.4 1.3-2.2 2.4-1.8 1.6.5 2.1 2.4 1.2 3.8-1.2 1.9-3.9 2.2-5.6.9-2.2-1.7-2.4-5-.5-7.1 2.1-2.3 5.8-2.3 8-.2"/>'),
    },
    sweat: {
      color: "#60a5fa",
      svg: svg('<path d="M12 4.5s5 5.6 5 9.2a5 5 0 0 1-10 0c0-3.6 5-9.2 5-9.2Z" fill="currentColor" fill-opacity="0.28"/>'),
    },
    droplet: {
      color: "#38bdf8",
      svg: svg('<path d="M12 5s4.6 5.2 4.6 8.5a4.6 4.6 0 1 1-9.2 0C7.4 10.2 12 5 12 5Z" fill="currentColor" fill-opacity="0.28"/>'),
    },
    alert: {
      color: "#f87171",
      svg: svg('<circle cx="12" cy="12" r="8.2" fill="currentColor" fill-opacity="0.18"/><path d="M12 8v4.8"/><circle cx="12" cy="15.8" r="0.9" fill="currentColor" stroke="none"/>'),
    },
    wave: {
      color: "#60a5fa",
      svg: svg('<path d="M5 13.5c2-3 4.5-3 6.5 0s4.5 3 7.5 0M5 9.5c2-2.5 4.5-2.5 6.5 0s4.5 2.5 7.5 0"/>'),
    },
    sigh: {
      color: "#94a3b8",
      svg: svg('<path d="M5 10h9.5a2.2 2.2 0 1 0-2.2-2.2M5 14.5h12.5a2 2 0 1 1-2 2"/>'),
    },
    camera: {
      color: "#e879f9",
      svg: svg('<rect x="4" y="7" width="16" height="12" rx="2.6" fill="currentColor" fill-opacity="0.18"/><path d="M9 7l1.2-2h3.6L15 7"/><circle cx="12" cy="13" r="3"/>'),
    },
    snack: {
      color: "#fb923c",
      svg: svg('<path d="M12 4.5 19 16.5H5L12 4.5Z" fill="currentColor" fill-opacity="0.22"/><path d="M7.5 16.5h9"/>'),
    },
    antigravity: {
      color: "#60a5fa",
      svg: BRAND_ICONS.antigravity.svg,
    },
    claude: {
      color: BRAND_ICONS.claude.color,
      svg: BRAND_ICONS.claude.svg,
    },
    meeting: {
      color: "#38bdf8",
      svg: svg('<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="12" width="3.5" height="6" rx="1.5" fill="currentColor" fill-opacity="0.25"/><rect x="17.5" y="12" width="3.5" height="6" rx="1.5" fill="currentColor" fill-opacity="0.25"/>'),
    },
    headset: {
      color: "#a855f7",
      svg: svg('<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="3" y="13" width="3.6" height="6" rx="1.6" fill="currentColor" fill-opacity="0.3"/><rect x="17.4" y="13" width="3.6" height="6" rx="1.6" fill="currentColor" fill-opacity="0.3"/><path d="M9 19.5c1.8 1 4.2 1 6 0"/>'),
    },
    glasses: {
      color: "#38bdf8",
      svg: svg('<rect x="3.2" y="9" width="7.2" height="5.6" rx="2.2" fill="currentColor" fill-opacity="0.22"/><rect x="13.6" y="9" width="7.2" height="5.6" rx="2.2" fill="currentColor" fill-opacity="0.22"/><path d="M10.4 11.4h3.2M5.5 10.6l2.2 1.6"/>'),
    },
  });

  const PARTICLE_EMOJI_ALIASES = Object.freeze({
    antigravity: "antigravity",
    claude: "claude",
    meeting: "meeting",
    headset: "headset",
    headphones: "headset",
    glasses: "glasses",
    lens: "glasses",
    heart: "heart",
    "💖": "heart",
    "💕": "heart",
    "💗": "heart",
    sparkle: "sparkle",
    "✨": "sparkle",
    star: "star",
    "🌟": "star",
    "⭐": "star",
    flower: "flower",
    "🌸": "flower",
    coffee: "coffee",
    "☕": "coffee",
    "🧋": "coffee",
    question: "question",
    "❔": "question",
    "❓": "question",
    trophy: "trophy",
    "🏆": "trophy",
    music: "music",
    "🎶": "music",
    "🎵": "music",
    bolt: "bolt",
    "⚡": "bolt",
    battery: "battery",
    "🔋": "battery",
    batteryLow: "batteryLow",
    battery_low: "batteryLow",
    "🪫": "batteryLow",
    thought: "thought",
    "💭": "thought",
    sleepZ: "sleepZ",
    zzz: "sleepZ",
    "💤": "sleepZ",
    gamepad: "gamepad",
    "🎮": "gamepad",
    focus: "focus",
    "🎯": "focus",
    dizzy: "dizzy",
    "💫": "dizzy",
    sweat: "sweat",
    "💦": "sweat",
    droplet: "droplet",
    "💧": "droplet",
    alert: "alert",
    "❗": "alert",
    "⚠️": "alert",
    wave: "wave",
    "👋": "wave",
    sigh: "sigh",
    "💨": "sigh",
    camera: "camera",
    "📸": "camera",
    snack: "snack",
    food: "snack",
    "🍰": "snack",
    "🍙": "snack",
    "🍩": "snack",
    "🍡": "snack",
    "🍓": "snack",
    "🍪": "snack",
    "🤩": "sparkle",
  });

  const MEDIA_ATTACHMENT_ICONS = Object.freeze({
    photo: Object.freeze({
      label: "Imagen",
      svg: svg(
        '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/>' +
          '<circle cx="9" cy="9.5" r="1.4" fill="currentColor" stroke="none"/>' +
          '<path d="m4.5 16.5 4.8-4.8a1.2 1.2 0 0 1 1.7 0l3.2 3.2 2-2a1.2 1.2 0 0 1 1.7 0l2.1 2.1"/>'
      ),
    }),
    video: Object.freeze({
      label: "Video",
      svg: svg(
        '<rect x="3" y="6.5" width="13" height="11" rx="2.2"/>' +
          '<path d="m16 10.2 5-3v9.6l-5-3Z" fill="currentColor" fill-opacity="0.22"/>'
      ),
    }),
    audio: Object.freeze({
      label: "Audio",
      svg: svg(
        '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/>' +
          '<path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>'
      ),
    }),
    attachment: Object.freeze({
      label: "Archivo adjunto",
      svg: svg(
        '<path d="m19.5 11.2-7.8 7.8a4.6 4.6 0 0 1-6.5-6.5l8.5-8.5a3.1 3.1 0 0 1 4.4 4.4l-8.5 8.5a1.6 1.6 0 0 1-2.3-2.3l7.4-7.4"/>'
      ),
    }),
    document: Object.freeze({
      label: "Documento",
      svg: svg(
        '<path d="M6.5 3.5h7.5l4.5 4.5V19a1.8 1.8 0 0 1-1.8 1.8H6.5A1.8 1.8 0 0 1 4.7 19V5.3a1.8 1.8 0 0 1 1.8-1.8Z"/>' +
          '<path d="M14 3.5V8h4.5M8.5 12h7M8.5 15.5h5.2"/>'
      ),
    }),
    sticker: Object.freeze({
      label: "Sticker",
      svg: svg(
        '<path d="M6 4h9.5A4.5 4.5 0 0 1 20 8.5V14l-6 6H6a2.5 2.5 0 0 1-2.5-2.5v-11A2.5 2.5 0 0 1 6 4Z"/>' +
          '<path d="M14 20v-4.5a1.5 1.5 0 0 1 1.5-1.5H20"/>' +
          '<circle cx="9.2" cy="10" r="1" fill="currentColor" stroke="none"/>' +
          '<circle cx="14.2" cy="10" r="1" fill="currentColor" stroke="none"/>' +
          '<path d="M9.2 13.4a3 3 0 0 0 5 0"/>'
      ),
    }),
    gif: Object.freeze({
      label: "GIF",
      svg: svg(
        '<rect x="3" y="5.5" width="18" height="13" rx="2.6"/>' +
          '<path d="M9.3 10.2H7.6a1.4 1.4 0 0 0-1.4 1.4v.8a1.4 1.4 0 0 0 1.4 1.4h1.7v-1.7H8.1M12 10.2v3.6M14.7 13.8v-3.6h2.7M14.7 12h2" stroke-width="1.6"/>'
      ),
    }),
    location: Object.freeze({
      label: "Ubicación",
      svg: svg(
        '<path d="M12 20.8s6.2-5.4 6.2-10.3a6.2 6.2 0 1 0-12.4 0c0 4.9 6.2 10.3 6.2 10.3Z"/>' +
          '<circle cx="12" cy="10.5" r="2.2"/>'
      ),
    }),
    contact: Object.freeze({
      label: "Contacto",
      svg: svg(
        '<rect x="4" y="4" width="16" height="16" rx="2.8"/>' +
          '<circle cx="12" cy="9.8" r="2.4"/>' +
          '<path d="M7.8 17c.8-2 2.4-3 4.2-3s3.4 1 4.2 3"/>'
      ),
    }),
    poll: Object.freeze({
      label: "Encuesta",
      svg: svg(
        '<rect x="4" y="5.5" width="16" height="3" rx="1.2"/>' +
          '<rect x="4" y="10.5" width="10.5" height="3" rx="1.2" fill="currentColor" fill-opacity="0.24"/>' +
          '<rect x="4" y="15.5" width="13.5" height="3" rx="1.2"/>'
      ),
    }),
    call: Object.freeze({
      label: "Llamada",
      svg: svg(
        '<path d="M6.8 5.2 9.4 4.5l1.6 3.5-1.8 1.4a11 11 0 0 0 5.4 5.4l1.4-1.8 3.5 1.6-.7 2.6a2 2 0 0 1-2.1 1.5C10.5 18.2 5.8 13.5 5.3 7.3a2 2 0 0 1 1.5-2.1Z"/>' +
          '<path d="m14.5 5.5 4 4m0-4-4 4"/>'
      ),
    }),
  });

  parts.SETTINGS_ICONS = SETTINGS_ICONS;
  parts.MOOD_ICONS = MOOD_ICONS;
  parts.getBatteryIcon = getBatteryIcon;
  parts.UI_ICONS = UI_ICONS;
  parts.PARTICLE_ICONS = PARTICLE_ICONS;
  parts.PARTICLE_EMOJI_ALIASES = PARTICLE_EMOJI_ALIASES;
  parts.MEDIA_ATTACHMENT_ICONS = MEDIA_ATTACHMENT_ICONS;
})(typeof window !== "undefined" ? window : globalThis);
