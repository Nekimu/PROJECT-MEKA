/* MEKA · Icon Library (2b/5): System Devices, Stores & Radar Categories. */
(function (root) {
  "use strict";

  const parts = root.__MEKA_ICONS_PARTS__;
  const { svg, svgSolid } = parts;

  Object.assign(parts.BRAND_ICONS, {
    minecraft: {
      brand: "minecraft",
      label: "Minecraft",
      color: "#4ade80",
      secondary: "#22c55e",
      emoji: "🎮",
      svg: svgSolid(
        '<path fill-rule="evenodd" d="M5.5 2.5h13a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3v-13a3 3 0 0 1 3-3Zm.5 4.5v4h4V7H6Zm8 0v4h4V7h-4Zm-4 4v2H8v5.5h2.2V16h3.6v2.5H16V13h-2v-2h-4Z"/>'
      ),
    },
    windows_settings: {
      brand: "windows_settings",
      label: "Configuración",
      color: "#60a5fa",
      secondary: "#38bdf8",
      emoji: "⚙️",
      svg: svg(
        '<circle cx="12" cy="12" r="3"/>' +
          '<path d="M12 4v2.2M12 17.8V20M4 12h2.2M17.8 12H20M6.4 6.4l1.5 1.5M16.1 16.1l1.5 1.5M17.6 6.4l-1.5 1.5M7.9 16.1l-1.5 1.5"/>'
      ),
    },
    snipping: {
      brand: "snipping",
      label: "Captura",
      color: "#e879f9",
      secondary: "#c084fc",
      emoji: "📸",
      svg: svg(
        '<rect x="4" y="7" width="16" height="12" rx="2.6"/>' +
          '<path d="M9 7l1.2-2h3.6L15 7"/>' +
          '<circle cx="12" cy="13" r="3"/>'
      ),
    },
    photos: {
      brand: "photos",
      label: "Fotos",
      color: "#38bdf8",
      secondary: "#818cf8",
      emoji: "🖼️",
      svg: svg(
        '<rect x="3.5" y="5" width="17" height="14" rx="2.6"/>' +
          '<circle cx="8.5" cy="9.8" r="1.4"/>' +
          '<path d="m5.5 16.5 4.2-4.2 3.3 3.2 2.2-2.2 3.3 3.2"/>'
      ),
    },
    usb_device: {
      brand: "usb_device",
      label: "Dispositivo USB",
      color: "#38bdf8",
      secondary: "#60a5fa",
      emoji: "🔌",
      svg: svg(
        '<path d="M12 4v13"/>' +
          '<path d="m9.5 6.5 2.5-2.5 2.5 2.5"/>' +
          '<path d="M12 13l-4.5-3.2V8M12 14.5l4.5-2.8V10"/>' +
          '<circle cx="12" cy="18.5" r="1.8"/>'
      ),
    },
    audio_device: {
      brand: "audio_device",
      label: "Dispositivo de audio",
      color: "#a78bfa",
      secondary: "#38bdf8",
      emoji: "🎧",
      svg: svg(
        '<path d="M4 13v-1a8 8 0 0 1 16 0v1"/>' +
          '<rect x="3" y="12.5" width="3.5" height="6" rx="1.5"/>' +
          '<rect x="17.5" y="12.5" width="3.5" height="6" rx="1.5"/>'
      ),
    },
    network: {
      brand: "network",
      label: "Red conectada",
      color: "#34d399",
      secondary: "#38bdf8",
      emoji: "🌐",
      svg: svg(
        '<path d="M4.5 9.5a11 11 0 0 1 15 0M7.5 13a7 7 0 0 1 9 0M10.5 16.5a3 3 0 0 1 3 0"/>' +
          '<circle cx="12" cy="19.2" r="1" fill="currentColor" stroke="none"/>'
      ),
    },
    network_off: {
      brand: "network_off",
      label: "Sin conexión",
      color: "#f59e0b",
      secondary: "#fbbf24",
      emoji: "📡",
      svg: svg(
        '<path d="M4.5 9.5a11 11 0 0 1 15 0M8 13.2a6.5 6.5 0 0 1 8 0"/>' +
          '<path d="M4.5 4.5 19.5 19.5"/>' +
          '<circle cx="12" cy="19" r="1" fill="currentColor" stroke="none"/>'
      ),
    },
    radar_novedades: {
      brand: "radar_novedades",
      label: "Radar de Novedades",
      color: "#22d3ee",
      secondary: "#34d399",
      emoji: "📡",
      svg: svg(
        '<circle cx="12" cy="12" r="8.8"/>' +
          '<path d="M12 7.2a4.8 4.8 0 1 1-4.8 4.8"/>' +
          '<path d="M12 12V3.2A8.8 8.8 0 0 1 18.2 5.8Z" fill="currentColor" fill-opacity="0.2" stroke="none"/>' +
          '<path d="M12 12 17.8 6.2"/>' +
          '<path d="M12 3.2v1.6M20.8 12h-1.6M12 20.8v-1.6M3.2 12h1.6" stroke-opacity="0.55"/>' +
          '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>' +
          '<circle cx="16.2" cy="8.2" r="1.35" fill="currentColor" stroke="none"/>'
      ),
    },
    radar: {
      brand: "radar_novedades",
      label: "Radar de Novedades",
      color: "#22d3ee",
      secondary: "#34d399",
      emoji: "📡",
      svg: svg(
        '<circle cx="12" cy="12" r="8.8"/>' +
          '<path d="M12 7.2a4.8 4.8 0 1 1-4.8 4.8"/>' +
          '<path d="M12 12V3.2A8.8 8.8 0 0 1 18.2 5.8Z" fill="currentColor" fill-opacity="0.2" stroke="none"/>' +
          '<path d="M12 12 17.8 6.2"/>' +
          '<path d="M12 3.2v1.6M20.8 12h-1.6M12 20.8v-1.6M3.2 12h1.6" stroke-opacity="0.55"/>' +
          '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>' +
          '<circle cx="16.2" cy="8.2" r="1.35" fill="currentColor" stroke="none"/>'
      ),
    },
    gog: {
      brand: "gog",
      label: "GOG",
      color: "#c084fc",
      secondary: "#a855f7",
      emoji: "🎮",
      svg: svg(
        '<rect x="3.2" y="4.5" width="17.6" height="15" rx="3.4"/>' +
          '<circle cx="12" cy="12" r="2.2"/>' +
          '<path d="M8.5 9.8a2.2 2.2 0 1 0 0 4.4h.4v-2h-1.1"/>' +
          '<path d="M17.8 9.8a2.2 2.2 0 1 0 0 4.4h.4v-2h-1.1"/>'
      ),
    },
    playstation: {
      brand: "playstation",
      label: "PlayStation",
      color: "#3b82f6",
      secondary: "#60a5fa",
      emoji: "🎮",
      svg: svgSolid(
        '<path d="M9.6 3.5v16.4l3.6 1.2V7.2c0-.9.5-1.4 1.2-1.1.8.3 1.1.9 1.1 1.9v5.4c2.4 1.2 4.3.1 4.3-3.2 0-3.1-1.2-4.6-4.4-5.7-1.7-.6-3.9-1.2-5.8-1Z"/>' +
          '<path d="M2.5 16.5c0 .9.9 1.6 2.5 2 1.6.4 3.1.1 4-.3v-2.1l-2.4.8c-1.1.3-1.9.1-1.9-.3s.6-.8 1.6-1.1L9 14.5v-2.1l-4.2 1.4c-1.6.6-2.3 1.4-2.3 2.7Z"/>' +
          '<path d="m14 17.6 5-1.7c1.6-.6 2.5-1.3 2.5-2.3s-.9-1.5-2.6-1.9c-1.3-.3-2.9-.1-4.9.5v2.1l2.8-.9c1-.3 1.8-.1 1.8.3s-.5.8-1.5 1.1L14 15.9v1.7Z"/>'
      ),
    },
    nintendo: {
      brand: "nintendo",
      label: "Nintendo",
      color: "#ef4444",
      secondary: "#f87171",
      emoji: "🎮",
      svg: svg(
        '<path d="M10.5 4.2H7.6a3.4 3.4 0 0 0-3.4 3.4v8.8a3.4 3.4 0 0 0 3.4 3.4h2.9Z"/>' +
          '<path d="M13.5 4.2h2.9a3.4 3.4 0 0 1 3.4 3.4v8.8a3.4 3.4 0 0 1-3.4 3.4h-2.9Z" fill="currentColor" fill-opacity="0.18"/>' +
          '<circle cx="7.4" cy="9.2" r="1.2" fill="currentColor" stroke="none"/>' +
          '<circle cx="16.6" cy="14.6" r="1.2" fill="currentColor" stroke="none"/>'
      ),
    },
    ubisoft: {
      brand: "ubisoft",
      label: "Ubisoft",
      color: "#38bdf8",
      secondary: "#818cf8",
      emoji: "🎮",
      svg: svg(
        '<path d="M12 3.6a8.4 8.4 0 1 1-7.4 12.2A6.2 6.2 0 1 1 16.8 9a4 4 0 1 1-5.8 4.9"/>' +
          '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>'
      ),
    },
    ea: {
      brand: "ea",
      label: "EA Games",
      color: "#f43f5e",
      secondary: "#fb7185",
      emoji: "🎮",
      svg: svg(
        '<circle cx="12" cy="12" r="8.8"/>' +
          '<path d="M6.8 9.2h4.2M6.2 12h3.8M5.8 14.8h4.2"/>' +
          '<path d="M12.2 14.8 15.2 9.2l2.6 5.6M13.3 13h3.4"/>'
      ),
    },
    prime_gaming: {
      brand: "prime_gaming",
      label: "Prime Gaming",
      color: "#38bdf8",
      secondary: "#a855f7",
      emoji: "👑",
      svg: svg(
        '<path d="M4.2 14.8 5.8 7.5l4.2 3.6L12 6.2l2 4.9 4.2-3.6 1.6 7.3Z"/>' +
          '<path d="M5.5 18.2c3.8 1.8 9.2 1.8 13 0"/>'
      ),
    },
    humble: {
      brand: "humble",
      label: "Humble Bundle",
      color: "#fb7185",
      secondary: "#f43f5e",
      emoji: "🎁",
      svg: svg(
        '<rect x="4" y="4" width="16" height="16" rx="4"/>' +
          '<path d="M8.5 7.5v9M8.5 12.2c1.2-1.8 3.8-2.2 5-.4.6.9.7 2.2.7 4.7"/>' +
          '<path d="M14.2 14.2c.8.8 1.6.9 2.3.4"/>'
      ),
    },
    itchio: {
      brand: "itchio",
      label: "Itch.io",
      color: "#fa5c5c",
      secondary: "#fb7185",
      emoji: "🕹️",
      svg: svg(
        '<path d="M4.5 6.2 6.2 4h11.6l1.7 2.2v1.6a2.2 2.2 0 0 1-4.4 0 2.2 2.2 0 0 1-4.4 0 2.2 2.2 0 0 1-4.4 0Z"/>' +
          '<path d="M5.5 10.2v7.6a2.2 2.2 0 0 0 2.2 2.2h8.6a2.2 2.2 0 0 0 2.2-2.2v-7.6"/>' +
          '<path d="M9.2 14.8h2.6M10.5 13.5v2.6"/>' +
          '<circle cx="15" cy="14.8" r="1" fill="currentColor" stroke="none"/>'
      ),
    },
    free_games: {
      brand: "free_games",
      label: "Juegos Gratis",
      color: "#34d399",
      secondary: "#10b981",
      emoji: "🎁",
      svg: svg(
        '<rect x="4.2" y="10" width="15.6" height="10" rx="2"/>' +
          '<path d="M3.5 7.2h17v2.8h-17Z"/>' +
          '<path d="M12 7.2V20"/>' +
          '<path d="M12 7.2H9.2a1.8 1.8 0 1 1 0-3.6C11 3.6 12 7.2 12 7.2Zm0 0h2.8a1.8 1.8 0 1 0 0-3.6C13 3.6 12 7.2 12 7.2Z"/>'
      ),
    },
    game_update: {
      brand: "game_update",
      label: "Actualización / DLC",
      color: "#38bdf8",
      secondary: "#60a5fa",
      emoji: "🔄",
      svg: svgSolid(
        '<path d="M12,10.5l-3-3V2h6V7.5l-3,3ZM16.5,15l-3-3l3-3H22v6H16.5ZM2,15V9H7.5l3,3l-3,3H2Zm7,7V16.5l3-3l3,3V22H9ZM12,7.65l1-1V4H11V6.65l1,1ZM4,13H6.65l1-1l-1-1H4v2Zm13.35,0H20V11H17.35l-1,1l1,1Z"/>'
      ),
    },
    game_release: {
      brand: "game_release",
      label: "Estreno / Indie",
      color: "#f472b6",
      secondary: "#c084fc",
      emoji: "🚀",
      svg: svg(
        '<path d="M14.5 9.5c2.2-2.2 4.5-3.2 5.7-3.4-.2 1.2-1.2 3.5-3.4 5.7l-3.6 3.6-4.6-4.6Z"/>' +
          '<path d="M10.4 10.8 6.8 11.4 4.8 13.4l3 1.2"/>' +
          '<path d="M13.2 13.6 12.6 17.2l-2 2-1.2-3"/>' +
          '<circle cx="14.8" cy="9.2" r="1" fill="currentColor" stroke="none"/>' +
          '<path d="M5.2 18.8 8 16"/>'
      ),
    },
    tech_news: {
      brand: "tech_news",
      label: "Tech / IA",
      color: "#818cf8",
      secondary: "#38bdf8",
      emoji: "🧠",
      svg: svg(
        '<rect x="7" y="7" width="10" height="10" rx="2.2"/>' +
          '<rect x="10" y="10" width="4" height="4" rx="0.8" fill="currentColor" fill-opacity="0.25"/>' +
          '<path d="M9.5 3.8V7M14.5 3.8V7M9.5 17v3.2M14.5 17v3.2M3.8 9.5H7M3.8 14.5H7M17 9.5h3.2M17 14.5h3.2"/>'
      ),
    },
    streaming_news: {
      brand: "streaming_news",
      label: "Anime / Streaming",
      color: "#fb7185",
      secondary: "#a78bfa",
      emoji: "🎬",
      svg: svg(
        '<rect x="3.5" y="5.5" width="17" height="13" rx="2.8"/>' +
          '<polygon points="10.2,9.4 15.6,12 10.2,14.6" fill="currentColor" stroke="none"/>' +
          '<path d="M18.6 3.2 19.1 4.8 20.7 5.3 19.1 5.8 18.6 7.4 18.1 5.8 16.5 5.3 18.1 4.8Z" fill="currentColor" stroke="none"/>'
      ),
    },
    deals_news: {
      brand: "deals_news",
      label: "Hardware / Ofertas",
      color: "#fbbf24",
      secondary: "#f59e0b",
      emoji: "🏷️",
      svg: svg(
        '<path d="M12.2 3.8H6.5a2.7 2.7 0 0 0-2.7 2.7v5.7a2 2 0 0 0 .6 1.4l6.8 6.8a2 2 0 0 0 2.8 0l5.4-5.4a2 2 0 0 0 0-2.8l-6.8-6.8a2 2 0 0 0-1.4-.6Z"/>' +
          '<circle cx="8.2" cy="8.2" r="1.2" fill="currentColor" stroke="none"/>' +
          '<path d="m11.5 14.5 4-4"/>'
      ),
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
