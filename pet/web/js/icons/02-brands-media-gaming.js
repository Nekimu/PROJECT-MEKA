/* MEKA · Icon Library (2/5): Productivity, Media, Social & Core Gaming Brands. */
(function (root) {
  "use strict";

  const parts = root.__MEKA_ICONS_PARTS__;
  const { svg, svgSolid } = parts;

  Object.assign(parts.BRAND_ICONS, {
    phone_link: {
      brand: "phone_link",
      label: "Enlace Móvil",
      color: "#38bdf8",
      secondary: "#818cf8",
      emoji: "📱",
      svg: svg(
        '<rect x="7" y="3.2" width="10" height="17.6" rx="2.4"/>' +
          '<path d="M10.5 6.2h3"/>' +
          '<circle cx="12" cy="17.6" r="1" fill="currentColor" stroke="none"/>'
      ),
    },
    office: {
      brand: "office",
      label: "Microsoft 365",
      color: "#f97316",
      secondary: "#fb923c",
      emoji: "📄",
      svg: svg(
        '<path d="M6.5 3.5h7.5L18.5 8v12.5h-12Z"/>' +
          '<path d="M14 3.5V8h4.5"/>' +
          '<path d="M9 12h6M9 15.5h4.5"/>'
      ),
    },
    linkedin: {
      brand: "linkedin",
      label: "LinkedIn",
      color: "#0a66c2",
      secondary: "#38bdf8",
      emoji: "💼",
      svg: svg(
        '<rect x="3.5" y="3.5" width="17" height="17" rx="3.2"/>' +
          '<path d="M8 10.5V16"/>' +
          '<circle cx="8" cy="7.6" r="1" fill="currentColor" stroke="none"/>' +
          '<path d="M11.5 16v-5.5M11.5 12.6a2.3 2.3 0 0 1 4.5.7V16"/>'
      ),
    },
    twitch: {
      brand: "twitch",
      label: "Streaming",
      color: "#a855f7",
      secondary: "#c084fc",
      emoji: "📡",
      svg: svgSolid(
        '<path fill-rule="evenodd" d="M5.4 2.8 3.6 6.4v12.8h4.2V22l2.8-2.8h3.2l6.6-6.6V2.8H5.4Zm13 9-2.8 2.8H11l-2.4 2.4v-2.4H5.6V4.6h12.8v7.2Z"/>' +
          '<rect x="10.2" y="7.4" width="1.9" height="4.8" rx="0.3"/>' +
          '<rect x="14.5" y="7.4" width="1.9" height="4.8" rx="0.3"/>'
      ),
    },
    social: {
      brand: "social",
      label: "Redes",
      color: "#f472b6",
      secondary: "#fb7185",
      emoji: "📣",
      svg: svg(
        '<circle cx="12" cy="12" r="3.6"/>' +
          '<path d="M15.6 12v1.2a2.4 2.4 0 0 0 4.8 0V12a8.4 8.4 0 1 0-3.2 6.6"/>'
      ),
    },
    store: {
      brand: "store",
      label: "Store / Updates",
      color: "#60a5fa",
      secondary: "#38bdf8",
      emoji: "🛍️",
      svg: svg(
        '<path d="M5 8.5h14l-.9 11a2 2 0 0 1-2 1.8H7.9a2 2 0 0 1-2-1.8Z"/>' +
          '<path d="M9 8.5V6.8a3 3 0 0 1 6 0v1.7"/>' +
          '<path d="M10 13.5h4M12 11.5v4"/>'
      ),
    },
    chat: {
      brand: "chat",
      label: "Mensajes",
      color: "#38bdf8",
      secondary: "#818cf8",
      emoji: "💬",
      svg: svg(
        '<path d="M20 11.5a7.5 7.5 0 0 1-11.2 6.5L4.5 19l1-3.8A7.5 7.5 0 1 1 20 11.5Z"/>' +
          '<circle cx="9.2" cy="11.5" r=".9" fill="currentColor" stroke="none"/>' +
          '<circle cx="12" cy="11.5" r=".9" fill="currentColor" stroke="none"/>' +
          '<circle cx="14.8" cy="11.5" r=".9" fill="currentColor" stroke="none"/>'
      ),
    },
    system: {
      brand: "system",
      label: "Sistema",
      color: "#38bdf8",
      secondary: "#0ea5e9",
      emoji: "🔔",
      svg: svg(
        '<path d="M18 8.5a6 6 0 0 0-12 0c0 6.5-2.8 8.5-2.8 8.5h17.6S18 15 18 8.5"/>' +
          '<path d="M10.3 20.5a2 2 0 0 0 3.4 0"/>'
      ),
    },
    battery: {
      brand: "battery",
      label: "Energía y batería",
      color: "#34d399",
      secondary: "#10b981",
      emoji: "🔋",
      svg: svg(
        '<rect x="2.5" y="6.5" width="16.5" height="11" rx="2.6"/>' +
          '<path d="M21.5 10.2v3.6"/>' +
          '<rect x="5" y="9" width="7.2" height="6" rx="1.1" fill="currentColor" stroke="none" opacity="0.88"/>' +
          '<path d="M15.4 9.4l-1.5 2.6h2l-1.4 2.6" stroke-width="1.55"/>'
      ),
    },
    battery_low: {
      brand: "battery_low",
      label: "Ahorro de energía",
      color: "#f59e0b",
      secondary: "#fbbf24",
      emoji: "🪫",
      svg: svg(
        '<rect x="2.5" y="6.5" width="16.5" height="11" rx="2.6"/>' +
          '<path d="M21.5 10.2v3.6"/>' +
          '<rect x="5" y="9" width="3.8" height="6" rx="1" fill="currentColor" stroke="none" opacity="0.92"/>' +
          '<path d="M13 9.7v2.7"/>' +
          '<circle cx="13" cy="14.4" r="0.75" fill="currentColor" stroke="none"/>'
      ),
    },
    chrome: {
      brand: "chrome",
      label: "Google Chrome",
      color: "#60a5fa",
      secondary: "#facc15",
      emoji: "🌐",
      svg: svg(
        '<circle cx="12" cy="12" r="8.5"/>' +
          '<circle cx="12" cy="12" r="3.4"/>' +
          '<path d="M12 8.6h7.8M9 13.7 5.1 7M15 13.7l-3.9 6.7"/>'
      ),
    },
    edge: {
      brand: "edge",
      label: "Microsoft Edge",
      color: "#38bdf8",
      secondary: "#2dd4bf",
      emoji: "🌐",
      svg: svg(
        '<path d="M19.5 13.5a7.5 7.5 0 0 1-14.2 3.3 5.2 5.2 0 0 0 6.8-1.4 4.2 4.2 0 1 1 5.9-5.9A8.2 8.2 0 0 0 4.2 12a8 8 0 0 0 8 8"/>' +
          '<path d="M9.5 11.5c1.5-2 5-2 6.8 0"/>'
      ),
    },
    brave: {
      brand: "brave",
      label: "Brave",
      color: "#fb923c",
      secondary: "#f97316",
      emoji: "🌐",
      svg: svgSolid(
        '<path fill-rule="evenodd" d="M6.8 3.2h10.4l2.1 2.7-1.1 2.3 1.3 2.5-1.4 4.8L12 21.4 5.9 15.5 4.5 10.7l1.3-2.5L4.7 5.9 6.8 3.2ZM7.4 8.2l3.5 1.1-1.3 1.4-2.2-.8V8.2Zm9.2 0v1.7l-2.2.8-1.3-1.4 3.5-1.1Zm-4.6 3.1 2 2.4-2 2.1-2-2.1 2-2.4ZM8.6 14.8l3.4 3.3 3.4-3.3-1.6-1.1-1.8 1.5-1.8-1.5-1.6 1.1Z"/>'
      ),
    },
    firefox: {
      brand: "firefox",
      label: "Firefox",
      color: "#fb923c",
      secondary: "#f43f5e",
      emoji: "🌐",
      svg: svg(
        '<circle cx="12.5" cy="12.5" r="7.5"/>' +
          '<path d="M7.5 7.2c-1.8 2.2-1.8 6.4.6 8.8 2.5 2.5 6.8 2.4 9.2-.3"/>' +
          '<path d="M10.5 8.2c2-.8 4.4.4 5 2.4"/>'
      ),
    },
    opera: {
      brand: "opera",
      label: "Opera",
      color: "#f87171",
      secondary: "#ef4444",
      emoji: "🌐",
      svg: svg(
        '<ellipse cx="12" cy="12" rx="8.2" ry="8.8"/>' +
          '<ellipse cx="12.4" cy="12" rx="3.4" ry="5.4"/>'
      ),
    },
    windsurf: {
      brand: "windsurf",
      label: "Windsurf",
      color: "#2dd4bf",
      secondary: "#0ea5e9",
      emoji: "💻",
      svg: svg(
        '<path d="M4.5 16.5c2.2-4.8 4.8-7.5 9-9l-2 9h8"/>' +
          '<path d="M5.5 11.5c3-2.5 6-3.8 11-4.5"/>'
      ),
    },
    visualstudio: {
      brand: "visualstudio",
      label: "Visual Studio",
      color: "#a855f7",
      secondary: "#8b5cf6",
      emoji: "💻",
      svg: svg(
        '<path d="m17 3.8 3.2 1.6v13.2L17 20.2 5 9l1.6-1.5 10.4 7.7V8.8L6.6 16.5 5 15Z"/>'
      ),
    },
    jetbrains: {
      brand: "jetbrains",
      label: "JetBrains IDE",
      color: "#f472b6",
      secondary: "#fb923c",
      emoji: "💻",
      svg: svg(
        '<rect x="4" y="4" width="16" height="16" rx="3.2"/>' +
          '<path d="M8 15.5h5"/>' +
          '<path d="m8 9 2.5 2L8 13"/>'
      ),
    },
    zed: {
      brand: "zed",
      label: "Zed",
      color: "#60a5fa",
      secondary: "#3b82f6",
      emoji: "💻",
      svg: svg(
        '<rect x="4" y="4" width="16" height="16" rx="2.8"/>' +
          '<path d="M8 8.5h8l-8 7h8"/>'
      ),
    },
    code_editor: {
      brand: "code_editor",
      label: "Editor de código",
      color: "#34d399",
      secondary: "#10b981",
      emoji: "💻",
      svg: svg(
        '<path d="m8.5 8-4.5 4 4.5 4M15.5 8l4.5 4-4.5 4M13.2 6.5l-2.4 11"/>'
      ),
    },
    docker: {
      brand: "docker",
      label: "Docker",
      color: "#38bdf8",
      secondary: "#0284c7",
      emoji: "🐳",
      svg: svg(
        '<path d="M3.5 13.5h15.2c1.2 0 1.8-.8 2.2-1.8-.8-.5-1.8-.4-2.4.1-.3-1.4-.2-2.6.2-3.4-1 .3-1.8 1.2-2.1 2.2H3.5v2.9c0 3 2.5 5.2 6.2 5.2 4.3 0 7.6-2 9-5.2"/>' +
          '<path d="M6.5 10.5h2.5v3H6.5ZM10 10.5h2.5v3H10ZM13.5 10.5H16v3h-2.5ZM10 7.5h2.5v3H10Z"/>'
      ),
    },
    obsidian: {
      brand: "obsidian",
      label: "Obsidian",
      color: "#a855f7",
      secondary: "#7c3aed",
      emoji: "📝",
      svg: svg(
        '<path d="m12 3 6.2 4.5L16.5 18 11.5 21 5.8 14.5 7.5 6.8Z"/>' +
          '<path d="M12 3v18M7.5 6.8l9 11.2"/>'
      ),
    },
    ytmusic: {
      brand: "ytmusic",
      label: "YouTube Music",
      color: "#ff453a",
      secondary: "#fb7185",
      emoji: "🎵",
      svg: svg(
        '<circle cx="12" cy="12" r="9"/>' +
          '<circle cx="12" cy="12" r="5"/>' +
          '<polygon points="10.5,9.5 15,12 10.5,14.5" fill="currentColor" stroke="none"/>'
      ),
    },
    vlc: {
      brand: "vlc",
      label: "VLC",
      color: "#fb923c",
      secondary: "#f97316",
      emoji: "🎬",
      svg: svg(
        '<path d="M10.2 4.5h3.6l3.2 12H7l3.2-12Z"/>' +
          '<path d="M4.5 19.5h15l-1.5-3H6l-1.5 3Z"/>' +
          '<path d="M9.2 9.5h5.6M8.2 13h7.6"/>'
      ),
    },
    apple_music: {
      brand: "apple_music",
      label: "Apple Music",
      color: "#fb7185",
      secondary: "#f43f5e",
      emoji: "🎵",
      svg: svg(
        '<path d="M10 17V6.5l8-1.8v10.8"/>' +
          '<circle cx="7.6" cy="17.4" r="2.4"/>' +
          '<circle cx="15.6" cy="15.5" r="2.4"/>'
      ),
    },
    netflix: {
      brand: "netflix",
      label: "Streaming",
      color: "#ef4444",
      secondary: "#f87171",
      emoji: "🎬",
      svg: svg(
        '<rect x="3.5" y="5" width="17" height="14" rx="2.6"/>' +
          '<path d="M8.5 16V8l7 8V8"/>'
      ),
    },
    obs: {
      brand: "obs",
      label: "OBS Studio",
      color: "#cbd5e1",
      secondary: "#94a3b8",
      emoji: "📡",
      svg: svg(
        '<circle cx="12" cy="12" r="8.5"/>' +
          '<circle cx="12" cy="8.8" r="2.4"/>' +
          '<circle cx="9.2" cy="13.8" r="2.4"/>' +
          '<circle cx="14.8" cy="13.8" r="2.4"/>'
      ),
    },
    instagram: {
      brand: "instagram",
      label: "Instagram",
      color: "#ec4899",
      secondary: "#f59e0b",
      emoji: "📣",
      svg: svg(
        '<rect x="4" y="4" width="16" height="16" rx="4.5"/>' +
          '<circle cx="12" cy="12" r="3.6"/>' +
          '<circle cx="16.5" cy="7.5" r="0.9" fill="currentColor" stroke="none"/>'
      ),
    },
    x_twitter: {
      brand: "x_twitter",
      label: "X",
      color: "#e2e8f0",
      secondary: "#94a3b8",
      emoji: "📣",
      svg: svg(
        '<path d="M5 4.5h3.5l10.5 15H15.5Z"/>' +
          '<path d="M18.5 4.5 5.5 19.5"/>'
      ),
    },
    messenger: {
      brand: "messenger",
      label: "Messenger",
      color: "#3b82f6",
      secondary: "#8b5cf6",
      emoji: "💬",
      svg: svg(
        '<path d="M12 3.8a8.2 8.2 0 0 0-8.2 8c0 2.5 1.1 4.8 3 6.3V21l2.8-1.5a8.6 8.6 0 0 0 2.4.3 8.2 8.2 0 0 0 8.2-8 8.2 8.2 0 0 0-8.2-8Z"/>' +
          '<path d="m8.4 13.4 2.7-2.8 2 1.8 2.6-2.8-2.7 2.8-2-1.8Z"/>'
      ),
    },
    reddit: {
      brand: "reddit",
      label: "Reddit",
      color: "#fb923c",
      secondary: "#f97316",
      emoji: "📣",
      svg: svg(
        '<ellipse cx="12" cy="14" rx="7.5" ry="5.5"/>' +
          '<path d="M12 8.5 13.8 4.8l3.2.7"/>' +
          '<circle cx="17.8" cy="5.7" r="1.2"/>' +
          '<circle cx="9.2" cy="13.5" r="0.9" fill="currentColor" stroke="none"/>' +
          '<circle cx="14.8" cy="13.5" r="0.9" fill="currentColor" stroke="none"/>'
      ),
    },
    tiktok: {
      brand: "tiktok",
      label: "TikTok",
      color: "#2dd4bf",
      secondary: "#f43f5e",
      emoji: "🎵",
      svg: svg(
        '<path d="M14.5 4.5v10a3.5 3.5 0 1 1-3.5-3.5"/>' +
          '<path d="M14.5 4.5a4.5 4.5 0 0 0 4.5 4.5"/>'
      ),
    },
    xbox: {
      brand: "xbox",
      label: "Xbox / Game Pass",
      color: "#22c55e",
      secondary: "#16a34a",
      emoji: "🎮",
      svg: svg(
        '<circle cx="12" cy="12" r="9" stroke-width="2"/>' +
          '<path d="M7 6.3c2.4 1.3 4.8 3.4 6.5 5.9 1.6 2.3 2.7 4.7 3.1 6.7-.9-1.2-2.5-3.2-4.6-4.7-2.1 1.5-3.7 3.5-4.6 4.7.4-2 1.5-4.4 3.1-6.7-1.6-2.4-3.6-4.4-5.4-5.4.6-.2 1.3-.4 1.9-.5Z" fill="currentColor" stroke="none"/>' +
          '<path d="M17 6.3c-1.8 1-3.8 3-5.4 5.4l1.1 1.3c1.6-2.3 3.5-4.4 5.3-5.6-.3-.4-.6-.8-1-1.1Z" fill="currentColor" stroke="none"/>'
      ),
    },
    epic: {
      brand: "epic",
      label: "Epic Games",
      color: "#c084fc",
      secondary: "#818cf8",
      emoji: "🎮",
      svg: svgSolid(
        '<path fill-rule="evenodd" d="M5 2.5h14A1.5 1.5 0 0 1 20.5 4v12.2a1.6 1.6 0 0 1-.85 1.4L12 21.6 4.35 17.6a1.6 1.6 0 0 1-.85-1.4V4A1.5 1.5 0 0 1 5 2.5Zm.8 2.7v7.5h2.6v-1.3H7.1V9.6h1.2V8.3H7.1V6.5h1.3V5.2H5.8Zm3.4 0v7.5h1.3v-2.7h.9a1.4 1.4 0 0 0 1.4-1.4v-2a1.4 1.4 0 0 0-1.4-1.4H9.2Zm1.3 1.3h1v2.2h-1V6.5Zm3 6.2V5.2h1.3v7.5h-1.3Zm4.7-7.5h-1.3a1.4 1.4 0 0 0-1.4 1.4v4.7a1.4 1.4 0 0 0 1.4 1.4h1.3v-1.3h-1.1a.3.3 0 0 1-.3-.3V6.8a.3.3 0 0 1 .3-.3h1.1V5.2ZM7.4 14.3h9.2v1.6H7.4v-1.6Z"/>'
      ),
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
