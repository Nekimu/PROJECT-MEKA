/* MEKA · Dark-Mode Minimalist SVG Icon Library & Brand/Event Detector.
 * Attaches `window.MEKA_ICONS` (no dependencies, strictly relative runtime use).
 */
(() => {
  "use strict";

  const SVG_OPEN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  const SVG_SOLID_OPEN =
    '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">';
  const svg = (inner) => `${SVG_OPEN}${inner}</svg>`;
  const svgSolid = (inner) => `${SVG_SOLID_OPEN}${inner}</svg>`;

  const BRAND_ICONS = Object.freeze({
    antigravity: {
      brand: "antigravity",
      label: "Antigravity",
      color: "#60a5fa",
      secondary: "#818cf8",
      emoji: "✦",
      svg: svgSolid(
        '<path d="M18.9 19.6c-2.6-2.2-3.4-5.9-6.9-5.9-3.5 0-4.3 3.7-6.9 5.9-1.1.9-2.2.3-1.6-1.2C5.9 12.2 8.9 4.4 12 4.4s6.1 7.8 8.5 14c.6 1.5-.5 2.1-1.6 1.2Z"/>'
      ),
    },
    claude: {
      brand: "claude",
      label: "Claude",
      color: "#d97757",
      secondary: "#f59e0b",
      emoji: "✳️",
      svg: svg(
        '<line x1="9.07" y1="11.38" x2="2.81" y2="10.05"/>' +
          '<line x1="9.99" y1="9.77" x2="6.71" y2="6.13"/>' +
          '<line x1="11.69" y1="9.02" x2="11.02" y2="2.65"/>' +
          '<line x1="13.5" y1="9.4" x2="15.95" y2="5.16"/>' +
          '<line x1="14.74" y1="10.78" x2="20.59" y2="8.18"/>' +
          '<line x1="14.93" y1="12.62" x2="19.73" y2="13.64"/>' +
          '<line x1="14.01" y1="14.23" x2="18.29" y2="18.99"/>' +
          '<line x1="12.31" y1="14.98" x2="12.83" y2="19.86"/>' +
          '<line x1="10.5" y1="14.6" x2="7.3" y2="20.14"/>' +
          '<line x1="9.26" y1="13.22" x2="4.78" y2="15.21"/>'
      ),
    },
    gemini: {
      brand: "gemini",
      label: "Gemini",
      color: "#60a5fa",
      secondary: "#a78bfa",
      emoji: "✨",
      svg: svg(
        '<path d="M12 2.8C12.9 8.3 15.7 11.1 21.2 12c-5.5.9-8.3 3.7-9.2 9.2-.9-5.5-3.7-8.3-9.2-9.2 5.5-.9 8.3-3.7 9.2-9.2Z"/>'
      ),
    },
    whatsapp: {
      brand: "whatsapp",
      label: "WhatsApp",
      color: "#25d366",
      secondary: "#128c7e",
      emoji: "💬",
      svg: svg(
        '<path d="M5.1 17.1 3.7 20.6l3.6-1.1a8.5 8.5 0 1 0-2.2-2.4Z" stroke-width="2.1"/>' +
          '<path d="M9.1 8.4c.22-.38.48-.4.74-.38.2.02.42.04.6.48l.85 2.04c.08.18.08.34-.04.48l-.52.6c-.12.14-.22.28-.08.54.28.48.8 1.24 1.56 1.94.92.84 1.72 1.14 2.12 1.3.26.1.44.08.6-.1l.76-.94c.18-.22.34-.2.58-.1l1.78.84c.26.12.44.2.5.32.06.14.06.72-.18 1.32-.24.64-1.34 1.22-1.88 1.28-.48.06-1.1.08-1.78-.14-1.26-.42-2.68-1.32-3.96-2.6-1.26-1.26-2.16-2.68-2.58-3.94-.22-.68-.2-1.3-.14-1.78.06-.54.64-1.62 1.28-1.86.14-.06.3-.1.48-.06Z" fill="currentColor" stroke="none"/>'
      ),
    },
    telegram: {
      brand: "telegram",
      label: "Telegram",
      color: "#38bdf8",
      secondary: "#0ea5e9",
      emoji: "💬",
      svg: svg(
        '<path d="M21 4.5 3.2 11.6l5.8 2.1 2.3 5.8 3-3.4 4.6 3.4Z"/>' +
          '<path d="M9 13.7 21 4.5"/>'
      ),
    },
    discord: {
      brand: "discord",
      label: "Discord",
      color: "#818cf8",
      secondary: "#5865f2",
      emoji: "🎮",
      svg: svg(
        '<path d="M7.6 6.6a12.6 12.6 0 0 1 8.8 0l1.9 2.7a10.8 10.8 0 0 1 1 6.5l-2.9 1.4-1.2-1.6a8.8 8.8 0 0 1-6.4 0l-1.2 1.6-2.9-1.4a10.8 10.8 0 0 1 1-6.5Z"/>' +
          '<circle cx="9.6" cy="12" r="1.1" fill="currentColor" stroke="none"/>' +
          '<circle cx="14.4" cy="12" r="1.1" fill="currentColor" stroke="none"/>'
      ),
    },
    slack: {
      brand: "slack",
      label: "Slack",
      color: "#c084fc",
      secondary: "#e879f9",
      emoji: "💼",
      svg: svg(
        '<rect x="3" y="10" width="7" height="3" rx="1.5"/>' +
          '<rect x="14" y="11" width="7" height="3" rx="1.5"/>' +
          '<rect x="10" y="3" width="3" height="7" rx="1.5"/>' +
          '<rect x="11" y="14" width="3" height="7" rx="1.5"/>'
      ),
    },
    teams: {
      brand: "teams",
      label: "Microsoft Teams",
      color: "#7b83eb",
      secondary: "#4f46e5",
      emoji: "👥",
      svg: svg(
        '<rect x="3" y="7" width="10.5" height="10.5" rx="2.2"/>' +
          '<path d="M6.4 10.3h3.7"/>' +
          '<path d="M8.25 10.3v4.4"/>' +
          '<circle cx="17.2" cy="8.5" r="2"/>' +
          '<path d="M15.5 13.5h3.5a2 2 0 0 1 2 2v1.6a2.8 2.8 0 0 1-2.8 2.8H16"/>'
      ),
    },
    spotify: {
      brand: "spotify",
      label: "Spotify",
      color: "#1ed760",
      secondary: "#1db954",
      emoji: "🎵",
      svg: svg(
        '<circle cx="12" cy="12" r="9"/>' +
          '<path d="M7.8 9.6c2.9-.8 6.1-.5 8.7.7"/>' +
          '<path d="M8.5 12.6c2.3-.6 4.8-.4 6.9.6"/>' +
          '<path d="M9.3 15.5c1.7-.4 3.5-.3 5.1.4"/>'
      ),
    },
    youtube: {
      brand: "youtube",
      label: "YouTube",
      color: "#ff453a",
      secondary: "#ef4444",
      emoji: "▶️",
      svg: svg(
        '<rect x="2.8" y="5.5" width="18.4" height="13" rx="3.6"/>' +
          '<polygon points="10.2,9.2 15.8,12 10.2,14.8" fill="currentColor" stroke="none"/>'
      ),
    },
    vscode: {
      brand: "vscode",
      label: "VS Code",
      color: "#38bdf8",
      secondary: "#007acc",
      emoji: "💻",
      svg: svg(
        '<path d="M16.5 3.8 20 5.5v13l-3.5 1.7-12-10.8 1.6-1.6 10.4 7.7V8.5L6.1 16.2 4.5 14.6Z"/>'
      ),
    },
    github: {
      brand: "github",
      label: "GitHub",
      color: "#e2e8f0",
      secondary: "#94a3b8",
      emoji: "🐙",
      svg: svg(
        '<path d="M15 20.5v-3.2c0-.9.1-1.3-.5-1.9 2.7-.3 5.4-1.3 5.4-5.9a4.5 4.5 0 0 0-1.2-3.1 4.1 4.1 0 0 0-.1-3.1s-1-.3-3.4 1.3a11.8 11.8 0 0 0-6.4 0C6.4 3 5.4 3.3 5.4 3.3a4.1 4.1 0 0 0-.1 3.1A4.5 4.5 0 0 0 4.1 9.5c0 4.6 2.7 5.6 5.4 5.9-.6.6-.5 1.1-.5 1.9v3.2"/>' +
          '<path d="M9 17.8c-4.2 1.3-4.2-1.9-5.6-2.4"/>'
      ),
    },
    mail: {
      brand: "mail",
      label: "Correo",
      color: "#fb7185",
      secondary: "#f43f5e",
      emoji: "📧",
      svg: svg(
        '<rect x="3" y="5" width="18" height="14" rx="2.5"/>' +
          '<path d="m4 7 8 6 8-6"/>'
      ),
    },
    security: {
      brand: "security",
      label: "Seguridad",
      color: "#fbbf24",
      secondary: "#f59e0b",
      emoji: "🛡️",
      svg: svg(
        '<path d="M12 3 5 6v5.5c0 4.5 2.9 8.2 7 9.5 4.1-1.3 7-5 7-9.5V6Z"/>' +
          '<path d="m9.5 12 1.8 1.8 3.4-3.6"/>'
      ),
    },
    terminal: {
      brand: "terminal",
      label: "Terminal",
      color: "#e2e8f0",
      secondary: "#94a3b8",
      emoji: "⌘",
      svg: svg(
        '<rect x="3" y="4" width="18" height="16" rx="2.5"/>' +
          '<path d="m7.5 9.5 3 2.5-3 2.5"/>' +
          '<path d="M12.5 14.5h4"/>'
      ),
    },
    calendar: {
      brand: "calendar",
      label: "Recordatorio",
      color: "#f472b6",
      secondary: "#ec4899",
      emoji: "⏰",
      svg: svg(
        '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/>' +
          '<path d="M8 3v3.5M16 3v3.5M3.5 9.5h17"/>' +
          '<circle cx="12" cy="14.8" r="1.4" fill="currentColor" stroke="none"/>'
      ),
    },
    browser: {
      brand: "browser",
      label: "Navegador",
      color: "#60a5fa",
      secondary: "#3b82f6",
      emoji: "🌐",
      svg: svg(
        '<circle cx="12" cy="12" r="9"/>' +
          '<path d="M3.6 9h16.8"/>' +
          '<path d="M3.6 15h16.8"/>' +
          '<ellipse cx="12" cy="12" rx="4" ry="9"/>'
      ),
    },
    files: {
      brand: "files",
      label: "Archivos",
      color: "#a78bfa",
      secondary: "#8b5cf6",
      emoji: "📁",
      svg: svg(
        '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.4H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'
      ),
    },
    agent_confirm: {
      brand: "agent_confirm",
      label: "Autorización",
      color: "#fbbf24",
      secondary: "#f59e0b",
      emoji: "🔐",
      svg: svg(
        '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/>' +
          '<path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>' +
          '<path d="m9.5 15.5 1.7 1.7 3.3-3.4"/>'
      ),
    },
    agent_task: {
      brand: "agent_task",
      label: "Tarea",
      color: "#34d399",
      secondary: "#10b981",
      emoji: "✅",
      svg: svg(
        '<rect x="4" y="4" width="16" height="16" rx="3"/>' +
          '<path d="m8.5 10 1.8 1.8 3.7-3.8"/>' +
          '<path d="M8.5 15.5h7"/>'
      ),
    },
    agent_proactive: {
      brand: "agent_proactive",
      label: "Proactivo",
      color: "#38bdf8",
      secondary: "#a78bfa",
      emoji: "💡",
      svg: svg(
        '<path d="M12 4.5C12.7 8.8 15.2 11.3 19.5 12c-4.3.7-6.8 3.2-7.5 7.5-.7-4.3-3.2-6.8-7.5-7.5 4.3-.7 6.8-3.2 7.5-7.5Z"/>' +
          '<path d="M18.5 3.5v2.6M17.2 4.8h2.6"/>'
      ),
    },
    focus: {
      brand: "focus",
      label: "Concentración",
      color: "#38bdf8",
      secondary: "#0284c7",
      emoji: "🎯",
      svg: svg(
        '<circle cx="12" cy="12" r="8.5"/>' +
          '<circle cx="12" cy="12" r="4.5"/>' +
          '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>'
      ),
    },
    outlook: {
      brand: "outlook",
      label: "Outlook",
      color: "#38bdf8",
      secondary: "#0284c7",
      emoji: "📧",
      svg: svg(
        '<rect x="3" y="5" width="18" height="14" rx="2.5"/>' +
          '<path d="m4 7 8 5.5L20 7"/>' +
          '<circle cx="17.5" cy="15.5" r="2.1"/>'
      ),
    },
    zoom: {
      brand: "zoom",
      label: "Zoom",
      color: "#2d8cff",
      secondary: "#1d4ed8",
      emoji: "🎥",
      svg: svg(
        '<rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/>' +
          '<path d="m15.5 10.2 5.2-2.7v9l-5.2-2.7Z"/>'
      ),
    },
    meet: {
      brand: "meet",
      label: "Google Meet",
      color: "#34d399",
      secondary: "#10b981",
      emoji: "📹",
      svg: svg(
        '<rect x="3" y="6.5" width="12.5" height="11" rx="2.4"/>' +
          '<path d="m15.5 10.5 5-3v9l-5-3Z"/>' +
          '<path d="M7.2 12h4"/>' +
          '<path d="M9.2 10v4"/>'
      ),
    },
    copilot: {
      brand: "copilot",
      label: "Copilot",
      color: "#60a5fa",
      secondary: "#a78bfa",
      emoji: "✨",
      svg: svg(
        '<path d="M7.5 7.5a3.5 3.5 0 0 1 5.8-1.4L16.5 9a3.5 3.5 0 0 1-5.8 1.4Z"/>' +
          '<path d="M7.5 16.5a3.5 3.5 0 0 0 5.8 1.4l3.2-2.9a3.5 3.5 0 0 0-5.8-1.4Z"/>' +
          '<path d="M4.2 12h2.6M17.2 12h2.6"/>'
      ),
    },
    chatgpt: {
      brand: "chatgpt",
      label: "ChatGPT",
      color: "#10a37f",
      secondary: "#34d399",
      emoji: "🤖",
      svg: svg(
        '<path d="M12 3.2 19 7.2v9.6L12 20.8 5 16.8V7.2Z"/>' +
          '<circle cx="12" cy="12" r="2.7"/>' +
          '<path d="M12 6.5v2.8M12 14.7v2.8M7.3 9.3l2.4 1.4M14.3 13.3l2.4 1.4"/>'
      ),
    },
    cursor: {
      brand: "cursor",
      label: "Cursor",
      color: "#e2e8f0",
      secondary: "#94a3b8",
      emoji: "⚡",
      svg: svg(
        '<path d="M12 3.2 19.5 7.6v8.8L12 20.8l-7.5-4.4V7.6Z"/>' +
          '<path d="m10 8.5 6 3.5-4 1.4-2 3.6Z"/>'
      ),
    },
    notion: {
      brand: "notion",
      label: "Notion",
      color: "#f8fafc",
      secondary: "#cbd5e1",
      emoji: "📝",
      svg: svg(
        '<rect x="4" y="4" width="16" height="16" rx="2.6"/>' +
          '<path d="M8.5 16V8l7 8V8"/>'
      ),
    },
    jira: {
      brand: "jira",
      label: "Tareas / Jira",
      color: "#3b82f6",
      secondary: "#60a5fa",
      emoji: "📋",
      svg: svg(
        '<rect x="4.5" y="4" width="15" height="16" rx="2.5"/>' +
          '<path d="M8.5 9h7M8.5 13h7M8.5 17h4.5"/>'
      ),
    },
    figma: {
      brand: "figma",
      label: "Figma",
      color: "#a78bfa",
      secondary: "#f472b6",
      emoji: "🎨",
      svg: svg(
        '<rect x="7" y="3.5" width="5" height="5.5" rx="2.5"/>' +
          '<rect x="12" y="3.5" width="5" height="5.5" rx="2.5"/>' +
          '<rect x="7" y="9" width="5" height="5.5" rx="2.5"/>' +
          '<circle cx="14.5" cy="11.75" r="2.6"/>' +
          '<path d="M9.5 14.5A2.75 2.75 0 1 0 12 17.25V14.5Z"/>'
      ),
    },
    gitlab: {
      brand: "gitlab",
      label: "GitLab",
      color: "#fc6d26",
      secondary: "#fb923c",
      emoji: "🦊",
      svg: svg(
        '<path d="m12 20-8-6.2L6.2 4.5 9.4 10h5.2l3.2-5.5L20 13.8Z"/>'
      ),
    },
    postman: {
      brand: "postman",
      label: "Postman",
      color: "#ff6c37",
      secondary: "#fb923c",
      emoji: "🚀",
      svg: svg(
        '<circle cx="12" cy="12" r="8.5"/>' +
          '<path d="m10 14 5.5-5.5"/>' +
          '<circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/>' +
          '<path d="M7.5 14.8a3.2 3.2 0 0 1 3.7-3.7"/>'
      ),
    },
    steam: {
      brand: "steam",
      label: "Steam",
      color: "#66c0f4",
      secondary: "#38bdf8",
      emoji: "🎮",
      svg: svgSolid(
        '<path fill-rule="evenodd" d="M6.8 2.4h10.4A4.4 4.4 0 0 1 21.6 6.8v10.4a4.4 4.4 0 0 1-4.4 4.4H6.8a4.4 4.4 0 0 1-4.4-4.4v-2.6l4.7 1.9a3.1 3.1 0 0 0 6-1.1l3.2-2.3a3.7 3.7 0 1 0-3.7-3.7l-2.3 3.3a3.1 3.1 0 0 0-2.1.6L2.4 10.9V6.8A4.4 4.4 0 0 1 6.8 2.4Z"/>' +
          '<circle cx="15.3" cy="8.7" r="1.8"/>' +
          '<circle cx="10.0" cy="15.3" r="1.25"/>'
      ),
    },
    onedrive: {
      brand: "onedrive",
      label: "Nube / Drive",
      color: "#38bdf8",
      secondary: "#0ea5e9",
      emoji: "☁️",
      svg: svg(
        '<path d="M7 18h10.2a3.8 3.8 0 0 0 .5-7.5A5.4 5.4 0 0 0 7.4 9.1 4.4 4.4 0 0 0 7 18Z"/>'
      ),
    },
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

  function normalizeBrandText(text) {
    return String(text || "").replace(/[_!./\\:-]+/g, " ").trim();
  }

  function cleanWindowsProcessLabel(raw) {
    let clean = String(raw || "").trim();
    if (!clean) return "";
    clean = clean.replace(/\.exe$/i, "").replace(/-win\d+-shipping$/i, "").trim();
    const low = clean.toLowerCase();
    const known = {
      code: "VS Code",
      "code - insiders": "VS Code Insiders",
      msedge: "Edge",
      chrome: "Chrome",
      brave: "Brave",
      firefox: "Firefox",
      opera: "Opera",
      antigravity: "Antigravity",
      agy: "Antigravity",
      "ms-teams": "Teams",
      msteams: "Teams",
      windowsterminal: "Terminal",
      wt: "Terminal",
      pwsh: "PowerShell",
      powershell: "PowerShell",
      explorer: "Explorador",
      systemsettings: "Configuración",
      applicationframehost: "Windows",
      "claude-code": "Claude Code",
      spotify: "Spotify",
      discord: "Discord",
      whatsapp: "WhatsApp",
      telegram: "Telegram",
      telegramdesktop: "Telegram",
      slack: "Slack",
      zoom: "Zoom",
      vlc: "VLC",
      obs64: "OBS Studio",
      devenv: "Visual Studio",
      radar: "Radar de Novedades",
      "radar-app": "Radar de Novedades",
      radar_novedades: "Radar de Novedades",
      "radar novedades": "Radar de Novedades",
      "radar de novedades": "Radar de Novedades",
    };
    if (known[low]) return known[low];
    clean = clean.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    if (clean === clean.toLowerCase() && clean.length > 1) {
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    }
    return clean;
  }

  const MONOGRAM_PALETTE = [
    ["#60a5fa", "#3b82f6"],
    ["#a78bfa", "#8b5cf6"],
    ["#34d399", "#10b981"],
    ["#f472b6", "#ec4899"],
    ["#38bdf8", "#0ea5e9"],
    ["#fbbf24", "#f59e0b"],
    ["#2dd4bf", "#14b8a6"],
    ["#fb7185", "#f43f5e"],
  ];

  function buildCustomAppMonogramSpec(rawAppName) {
    const label = cleanWindowsProcessLabel(rawAppName) || String(rawAppName || "App").trim();
    let hash = 0;
    for (let i = 0; i < label.length; i++) {
      hash = ((hash << 5) - hash + label.charCodeAt(i)) | 0;
    }
    const [color, secondary] = MONOGRAM_PALETTE[Math.abs(hash) % MONOGRAM_PALETTE.length];
    const letterMatch = label.match(/[A-Za-z0-9ÁÉÍÓÚÑ]/);
    const initial = letterMatch ? letterMatch[0].toUpperCase() : "";
    const slug = `app_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "win"}`;
    const innerGlyph = initial
      ? `<rect x="3.5" y="3.5" width="17" height="17" rx="4.5" fill="currentColor" fill-opacity="0.14"/>` +
        `<text x="12" y="15.8" text-anchor="middle" font-family="Segoe UI Variable,system-ui,sans-serif" font-size="11.5" font-weight="700" fill="currentColor" stroke="none">${initial}</text>`
      : `<rect x="3.5" y="4.5" width="17" height="15" rx="3.2" fill="currentColor" fill-opacity="0.14"/>` +
        `<path d="M3.5 9.2h17"/>`;
    return {
      brand: slug,
      label,
      color,
      secondary,
      emoji: "✦",
      isCustomMonogram: true,
      svg: svg(innerGlyph),
    };
  }

  const SPECIFIC_APP_MATCHERS = [
    ["battery_low", /(?:ahorro\s*de\s*(?:energ[ií]a|bater[ií]a)|bater[ií]a\s*baja|battery\s*(?:low|saver)|power\s*saver)/i],
    ["battery", /(?:energ[ií]a\s*y\s*bater[ií]a|\bbater[ií]a\b|\bbattery\b|power\s*(?:management|supply)|cargador)/i],
    ["antigravity", /\b(?:antigravity(?:ide)?|agy)\b/i],
    ["claude", /(?:claude|anthropic)/i],
    ["gemini", /\b(?:gemini|google\s*ai|bard)\b/i],
    ["chatgpt", /(?:chatgpt|openai|\bcodex\b)/i],
    ["copilot", /(?:copilot|microsoftofficehub)/i],
    ["teams", /(?:microsoft\s*teams|ms[-_\s]*teams|msteams|teams\.microsoft\.com|teams\.live\.com|reuni[oó]n\s+de\s+teams|\bteams\b)/i],
    ["zoom", /(?:zoom\s*workplace|zoom\s*meeting|zoom\.us|us\.zoom|\bzoom\b)/i],
    ["meet", /(?:google\s*meet|meet\.google\.com|\bmeet\s*-\s*[a-z]{3})/i],
    ["whatsapp", /whatsapp/i],
    ["telegram", /\b(?:telegram|signal|sms|mensajer[ií]a)\b|telegramdesktop/i],
    ["discord", /discord/i],
    ["slack", /\bslack\b/i],
    ["outlook", /outlook/i],
    ["mail", /\b(?:gmail|mail\.google\.com|thunderbird|proton\s*mail|correo|e?-?mail|inbox)\b|windowslive\s*mail/i],
    ["windsurf", /\bwindsurf\b/i],
    ["cursor", /\bcursor\b/i],
    ["visualstudio", /(?:visual\s*studio(?!\s*code)|\bdevenv\b)/i],
    ["jetbrains", /(?:\b(?:android\s*studio|intellij|idea64|pycharm|pycharm64|webstorm|goland|goland64|rider64|clion|phpstorm|datagrip|jetbrains)\b)/i],
    ["vscode", /(?:vs\s*code|vscode|visual\s*studio\s*code|\bcode(?:\s*-\s*insiders)?\b)/i],
    ["zed", /\bzed\b/i],
    ["code_editor", /\b(?:sublime_text|sublime|nvim|neovide|gvim|emacs|notepad\+\+)\b/i],
    ["docker", /\bdocker(?:\s*desktop)?\b/i],
    ["obsidian", /\bobsidian\b/i],
    ["gitlab", /\b(?:gitlab|bitbucket|azure\s*devops)\b/i],
    ["github", /\b(?:github|dependabot)\b/i],
    ["postman", /\b(?:postman|insomnia)\b/i],
    ["notion", /\b(?:notion|onenote|sticky\s*notes|notas\s*r[aá]pidas)\b/i],
    ["jira", /(?:\b(?:jira|atlassian|linear|trello|asana|clickup|planner)\b|\bmicrosoft\s*to\s*do\b|\bmicrosoft\s*todos?\b)/i],
    ["figma", /\bfigma\b/i],
    ["onedrive", /(?:onedrive|google\s*drive|drive\.google\.com|dropbox|sharepoint|icloud)/i],
    ["phone_link", /(?:enlace\s*m[oó]vil|phone\s*link|yourphone|link\s*to\s*windows)/i],
    ["office", /(?:\b(?:microsoft\s*(?:word|excel|powerpoint|365)|power\s*automate|google\s*(?:docs|sheets|slides))\b|winword|\bexcel\b|\bpowerpnt\b|\bpowerpoint\b)/i],
    ["linkedin", /linkedin/i],
    ["obs", /\b(?:obs\s*studio|obs64|streamlabs)\b/i],
    ["prime_gaming", /\b(?:prime\s*gaming|amazon\s*gaming|twitch\s*drops?|amazon\s*luna)\b/i],
    ["twitch", /\b(?:twitch|kick\.com)\b/i],
    ["gog", /\b(?:gog(?:\.com|\s*galaxy)?|good\s*old\s*games)\b/i],
    ["playstation", /\b(?:playstation|psn|ps[45]|ps\s*plus|ps\s*store|dualshock|dualsense)\b/i],
    ["xbox", /(?:\b(?:xbox|game\s*pass|pc\s*game\s*pass|game\s*bar)\b|xboxgamingoverlay)/i],
    ["nintendo", /\b(?:nintendo|switch\s*2?|eshop|e-shop|nintendo\s*direct)\b/i],
    ["ubisoft", /\b(?:ubisoft(?:\s*connect)?|uplay)\b/i],
    ["ea", /(?:\bea\s*(?:games|play|app|sports|desktop)\b|\beadesktop\b|\borigin\b)/i],
    ["humble", /\b(?:humble\s*bundle|humble\s*choice|humble\s*store|humblebundle)\b/i],
    ["itchio", /\b(?:itch\.io|itchio)\b/i],
    ["minecraft", /minecraft/i],
    ["epic", /\b(?:epic\s*games(?:\s*store)?|epicgames|battle\.net|riot\s*client|valorant|fortnite|overwatch|genshin|eldenring|cyberpunk|rocketleague|r5apex|cs2)\b/i],
    ["steam", /(?:\b(?:steam|steamdb|steampowered|play\s*games)\b)/i],
    ["ytmusic", /(?:yt\s*music|youtube\s*music|music\.youtube)/i],
    ["youtube", /(?:youtube|youtu\.be)/i],
    ["vlc", /\bvlc\b/i],
    ["apple_music", /(?:apple\s*music|applemusic|itunes)/i],
    ["spotify", /(?:spotify|\b(?:m[uú]sica|music)\b)/i],
    ["netflix", /\b(?:netflix|prime\s*video|disney|crunchyroll|pel[ií]culas|movies)\b/i],
    ["instagram", /instagram/i],
    ["x_twitter", /\b(?:twitter|x\.com)\b/i],
    ["messenger", /\b(?:messenger|facebook)\b/i],
    ["reddit", /\breddit\b/i],
    ["tiktok", /\btiktok\b/i],
    ["social", /\b(?:threads|skype)\b|skypeapp/i],
    ["snipping", /\b(?:snippingtool|screensketch|recortes|captura\s*de\s*pantalla)\b/i],
    ["windows_settings", /(?:\bsystemsettings\b|configuraci[oó]n\s*de\s*windows|panel\s*de\s*control)/i],
    ["photos", /(?:\bmicrosoft\.photos\b|\bfotos\b|\bphotos\b)/i],
    ["security", /(?:\b(?:defender|firewall|antivirus|security|seguridad|alerta|threat|warning|danger)\b|sechealthui)/i],
    ["store", /(?:microsoft\s*store|windowsstore|windows\s*update|\bwinget\b|actualizaciones?\s*de\s*windows)/i],
    ["terminal", /(?:\b(?:powershell|pwsh|windows\s*terminal|terminal|cmd|command\s*prompt|s[ií]mbolo\s*del\s*sistema|bash|zsh|wsl|shell|alacritty|wezterm|mintty|git-bash)\b|windowsterminal|\bwt\b)/i],
    ["calendar", /(?:\b(?:calendar(?:io)?|recordatorio|reminder|alarma?|alarm|reloj|clock|timer|temporizador)\b|windowsalarms)/i],
  ];

  const GENERIC_HOST_MATCHERS = [
    ["edge", /\b(?:msedge|microsoft\s*edge|\bedge\b)\b/i],
    ["chrome", /\b(?:google\s*chrome|chrome|chromium)\b/i],
    ["brave", /\bbrave\b/i],
    ["firefox", /\bfirefox\b/i],
    ["opera", /\bopera\b/i],
    ["browser", /\b(?:safari|vivaldi|arc|navegador|browser)\b/i],
    ["files", /\b(?:descargas?|downloads?|archivos?|explorador|explorer|files?|carpetas?|folders?)\b/i],
  ];

  const RADAR_SOURCE_PATTERN =
    /(?:\bradar(?:\s+de)?\s+novedades\b|\bradar[-_\s]?app\b|\bradar[-_\s]?novedades\b|\bmeka\.?radar(?:\.?novedades)?\b|\bradar\b|\bnovedades\b)/i;

  const RADAR_STORE_MATCHERS = [
    ["prime_gaming", /\b(?:prime\s*gaming|amazon\s*gaming|twitch\s*drops?|amazon\s*luna)\b/i],
    ["epic", /\b(?:epic\s*games(?:\s*store)?|epicgames|\bepic\b|fortnite|rocket\s*league|alan\s*wake)\b/i],
    ["steam", /\b(?:steam|steamdb|steampowered|valve)\b/i],
    ["gog", /\b(?:gog(?:\.com|\s*galaxy)?|good\s*old\s*games)\b/i],
    ["playstation", /\b(?:playstation|psn|ps[45]|ps\s*plus|ps\s*store|sony\s*interactive)\b/i],
    ["xbox", /\b(?:xbox|game\s*pass|pc\s*game\s*pass|xcloud)\b/i],
    ["nintendo", /\b(?:nintendo|switch\s*2?|eshop|e-shop|nintendo\s*direct)\b/i],
    ["ubisoft", /\b(?:ubisoft(?:\s*connect)?|uplay)\b/i],
    ["ea", /(?:\bea\s*(?:games|play|app|sports|desktop)\b|\beadesktop\b|\borigin\b|\bEA\b)/],
    ["humble", /\b(?:humble\s*bundle|humble\s*choice|humble\s*store|humblebundle|\bhumble\b)\b/i],
    ["itchio", /\b(?:itch\.io|itchio|\bitch\b)\b/i],
    ["twitch", /\b(?:twitch|kick\.com)\b/i],
    ["minecraft", /\bminecraft\b/i],
  ];

  const RADAR_CATEGORY_MATCHERS = [
    ["free_games", /\b(?:juego(?:s)?\s*gratis|free\s*game(?:s)?|gratis|freebie(?:s)?|100%\s*(?:off|desc(?:uento)?)|reclama(?:r|lo)?\s*gratis|claim\s*free|regalo(?:s)?\s*de\s*juego|regala(?:n|do)?|free\s*to\s*keep|free_games)\b/i],
    ["game_update", /\b(?:actualizaci[oó]n(?:es)?|update(?:s)?|parche(?:s)?|patch(?:\s*notes?)?|dlc|expansi[oó]n|expansion|season\s*pass|hotfix|changelog|remaster(?:ed)?|next-?gen\s*update|game_update)\b/i],
    ["game_release", /\b(?:estreno(?:s)?|lanzamiento(?:s)?|new\s*release(?:s)?|indie(?:s)?|early\s*access|acceso\s*anticipado|demo\s*disponible|ya\s*disponible|available\s*now|tr[aá]iler|gameplay|anunciado|announced|game_release)\b/i],
    ["tech_news", /\b(?:tecnolog[ií]a|tech|ia\b|\bai\b|inteligencia\s*artificial|software|open\s*source|llm|modelo(?:s)?\s*de\s*ia|ciencia|programaci[oó]n|tech_news)\b/i],
    ["streaming_news", /\b(?:anime|manga|streaming|serie(?:s)?|pel[ií]cula(?:s)?|movie(?:s)?|cine|entretenimiento|entertainment|temporada\s*\d+|episodio|crunchyroll|netflix|disney\+?|hbo|max|prime\s*video|streaming_news)\b/i],
    ["deals_news", /\b(?:hardware|oferta(?:s)?|descuento(?:s)?|deal(?:s)?|rebaja(?:s)?|chollo(?:s)?|promo(?:ci[oó]n|ciones)?|gpu|rtx|radeon|cpu|ryzen|ssd|monitor|teclado|mouse|perif[eé]rico(?:s)?|bundle|sale|deals_news)\b/i],
  ];

  const EVENT_MATCHERS = [
    ["battery_low", /(?:ahorro\s*de\s*(?:energ[ií]a|bater[ií]a)|bater[ií]a\s*baja|battery\s*(?:low|saver)|power\s*saver)/i],
    ["battery", /(?:energ[ií]a\s*y\s*bater[ií]a|\bbater[ií]a\b|\bbattery\b|cargador|charging)/i],
    ["github", /\b(?:pull\s*request|merge\s*request|commit)\b/i],
    ["teams", /(?:llamada\s+entrante\s+de\s+teams|reuni[oó]n\s+(?:de\s+)?teams|teams\s+(?:call|meeting))/i],
    ["agent_confirm", /(?:autorizaci[oó]n|confirmaci[oó]n|confirmar|permitir|aprobaci[oó]n|approve|confirm|permission|agent\.confirm)/i],
    ["focus", /\b(?:focus|concentraci[oó]n|no\s*molestar|dnd|pomodoro)\b/i],
    ["agent_task", /(?:agent[._\s-]*(?:task|working|done)|tarea|agente|completad[oa]|subagent|workflow)/i],
    ["agent_proactive", /(?:proactiv[oa]|nudge|aviso|sugerencia|pendientes?|resumen)/i],
    ["terminal", /\bgit\b/i],
    ["chat", /\b(?:chat|message|mensaje|dm|direct\s*message)\b/i],
    ["radar_novedades", /(?:\bradar(?:\s+de)?\s+novedades\b|\bradar[-_\s]?novedades\b|\bradar[-_\s]?app\b|\bmeka\.?radar(?:\.?novedades)?\b)/i],
  ];

  function matchBrandFromText(text, matchers) {
    if (!text) return null;
    const raw = String(text).trim();
    if (!raw) return null;
    const normalized = normalizeBrandText(raw);
    for (const [key, pattern] of matchers) {
      if (pattern.test(raw) || (normalized && normalized !== raw && pattern.test(normalized))) {
        return BRAND_ICONS[key] || BRAND_ICONS.system;
      }
    }
    return null;
  }

  function detectNotificationBrand(app, title, body, aumid, category) {
    if (app && typeof app === "object") {
      const obj = app;
      const extraTitle = [obj.title, obj.franchise, obj.source].filter(Boolean).join(" ");
      const extraBody = [
        obj.body || obj.summary,
        obj.category,
        obj.category_key,
        Array.isArray(obj.tags) ? obj.tags.join(" ") : "",
      ]
        .filter(Boolean)
        .join(" ");
      category = [obj.category, obj.category_key, obj.source, category].filter(Boolean).join(" ");
      aumid = obj.aumid || obj.app_id || aumid;
      body = extraBody;
      title = extraTitle;
      app = obj.app;
    }
    const appStr = String(app || "").trim();
    const aumidStr = String(aumid || "").trim();
    const titleStr = String(title || "").trim();
    const bodyStr = String(body || "").trim();
    const categoryStr = String(category || "").trim();
    const appSource = `${appStr} ${aumidStr}`.trim();
    const titleAndBody = `${titleStr} ${bodyStr}`.trim();
    const radarContext = `${titleStr} ${bodyStr} ${categoryStr}`.trim();

    const isRadarSource =
      (appSource && RADAR_SOURCE_PATTERN.test(appSource)) ||
      (categoryStr && RADAR_SOURCE_PATTERN.test(categoryStr));

    if (isRadarSource) {
      if (titleStr) {
        const titleStore = matchBrandFromText(titleStr, RADAR_STORE_MATCHERS);
        if (titleStore) return titleStore;
      }
      if (radarContext) {
        const contextStore = matchBrandFromText(radarContext, RADAR_STORE_MATCHERS);
        if (contextStore) return contextStore;
      }
      if (titleStr) {
        const titleCategory = matchBrandFromText(titleStr, RADAR_CATEGORY_MATCHERS);
        if (titleCategory) return titleCategory;
      }
      if (radarContext) {
        const contextCategory = matchBrandFromText(radarContext, RADAR_CATEGORY_MATCHERS);
        if (contextCategory) return contextCategory;
      }
      return BRAND_ICONS.radar_novedades;
    }

    if (appSource) {
      const specificApp = matchBrandFromText(appSource, SPECIFIC_APP_MATCHERS);
      if (specificApp) {
        if (specificApp.brand === "battery" && titleAndBody) {
          const lowMatch = matchBrandFromText(titleAndBody, [
            ["battery_low", /(?:ahorro\s*de\s*(?:energ[ií]a|bater[ií]a)|bater[ií]a\s*baja|battery\s*(?:low|saver)|power\s*saver)/i],
          ]);
          if (lowMatch) return lowMatch;
        }
        return specificApp;
      }
    }

    const hostMatch = appSource ? matchBrandFromText(appSource, GENERIC_HOST_MATCHERS) : null;
    const isGenericApp =
      !appStr || /^(?:windows|sistema|system|notificaci[oó]n|notification|m[uú]sica|music|reproductor|applicationframehost(?:\.exe)?)$/i.test(appStr);

    if (hostMatch || isGenericApp) {
      if (titleStr) {
        const fromTitleSpecific = matchBrandFromText(titleStr, SPECIFIC_APP_MATCHERS);
        if (fromTitleSpecific) return fromTitleSpecific;
      }
      if (titleAndBody) {
        const fromPushSpecific = matchBrandFromText(titleAndBody, SPECIFIC_APP_MATCHERS);
        if (fromPushSpecific) return fromPushSpecific;
      }
      if (hostMatch) return hostMatch;
    }

    if (titleStr) {
      const fromTitle = matchBrandFromText(titleStr, SPECIFIC_APP_MATCHERS);
      if (fromTitle) return fromTitle;
    }

    if (appStr && !isGenericApp && !hostMatch) {
      return buildCustomAppMonogramSpec(appStr);
    }

    const appAndTitle = `${appSource} ${titleStr}`.trim();
    if (appAndTitle) {
      const fromEvent = matchBrandFromText(appAndTitle, EVENT_MATCHERS);
      if (fromEvent) return fromEvent;
    }

    if (bodyStr) {
      const fromBodyApp = matchBrandFromText(bodyStr, SPECIFIC_APP_MATCHERS);
      if (fromBodyApp) return fromBodyApp;
      const fromBodyEvent = matchBrandFromText(bodyStr, EVENT_MATCHERS);
      if (fromBodyEvent) return fromBodyEvent;
    }

    if (hostMatch) return hostMatch;

    return BRAND_ICONS.system;
  }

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
  });

  const PARTICLE_EMOJI_ALIASES = Object.freeze({
    antigravity: "antigravity",
    claude: "claude",
    meeting: "meeting",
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

  function resolveParticleSpec(kind) {
    if (kind && typeof kind === "object" && kind.svg) {
      return {
        key: String(kind.brand || kind.key || "custom"),
        color: kind.color || "#c084fc",
        svg: kind.svg,
      };
    }
    const raw = String(kind || "").trim();
    if (!raw || raw === "z") return null;
    const key = PARTICLE_EMOJI_ALIASES[raw] || (PARTICLE_ICONS[raw] ? raw : null);
    if (key && PARTICLE_ICONS[key]) {
      return { key, ...PARTICLE_ICONS[key] };
    }
    if (BRAND_ICONS[raw]) {
      return {
        key: BRAND_ICONS[raw].brand || raw,
        color: BRAND_ICONS[raw].color || "#c084fc",
        svg: BRAND_ICONS[raw].svg,
      };
    }
    const detected = detectNotificationBrand(raw, "", "", "");
    if (detected && detected.brand && detected.brand !== "system" && detected.svg) {
      return {
        key: detected.brand,
        color: detected.color || "#c084fc",
        svg: detected.svg,
      };
    }
    return null;
  }

  function resolveDockBadgeIcon({ badge = "", text = "", tone = "", brandKey = "", badgeSvg = "", badgeColor = "", speaker = "" } = {}) {
    if (badgeSvg) {
      return { svg: badgeSvg, color: badgeColor || (brandKey && BRAND_ICONS[brandKey]?.color) || "" };
    }
    if (brandKey && BRAND_ICONS[brandKey]) {
      return { svg: BRAND_ICONS[brandKey].svg, color: BRAND_ICONS[brandKey].color || "" };
    }
    const combined = `${String(badge || "")} ${String(text || "")}`.trim();
    if (/(?:ahorro\s*de\s*(?:energ[ií]a|bater[ií]a)|bater[ií]a\s*baja|battery\s*(?:low|saver)|power\s*saver)/i.test(combined)) {
      return { svg: BRAND_ICONS.battery_low.svg, color: BRAND_ICONS.battery_low.color };
    }
    if (/(?:energ[ií]a\s*y\s*bater[ií]a|\bbater[ií]a\b|\bbattery\b|cargador)/i.test(combined)) {
      return { svg: BRAND_ICONS.battery.svg, color: BRAND_ICONS.battery.color };
    }
    if (/(?:silenciado|\bmute\b)/i.test(badge)) {
      return { svg: UI_ICONS.volumeMuted, color: "#94a3b8" };
    }
    if (/(?:\baudio\b|\bvolumen\b|dispositivo\s+de\s+audio)/i.test(badge)) {
      return { svg: BRAND_ICONS.audio_device.svg, color: BRAND_ICONS.audio_device.color };
    }
    if (/\busb\b/i.test(badge)) {
      return { svg: BRAND_ICONS.usb_device.svg, color: BRAND_ICONS.usb_device.color };
    }
    if (/captura/i.test(badge)) {
      return { svg: BRAND_ICONS.snipping.svg, color: BRAND_ICONS.snipping.color };
    }
    if (/sin\s*conexi[oó]n/i.test(badge)) {
      return { svg: BRAND_ICONS.network_off.svg, color: BRAND_ICONS.network_off.color };
    }
    if (/conexi[oó]n/i.test(badge)) {
      return { svg: BRAND_ICONS.network.svg, color: BRAND_ICONS.network.color };
    }
    if (tone === "reminder" && /recordatorio/i.test(badge)) {
      return { svg: UI_ICONS.clock, color: "#f472b6" };
    }
    if (tone === "working") {
      return { svg: UI_ICONS.cpu, color: "#38bdf8" };
    }
    if (tone === "error") {
      return { svg: PARTICLE_ICONS.alert.svg, color: "#f87171" };
    }
    const cleanBadge = String(badge || "").trim();
    const cleanSpeaker = String(speaker || "").trim();
    const isAvatarOrGenericBadge =
      !cleanBadge ||
      (cleanSpeaker && cleanBadge.toLowerCase() === cleanSpeaker.toLowerCase()) ||
      /^(?:meka|aviso|alerta|autorizado|cancelado|expirado|sistema|notificaci[oó]n)$/i.test(cleanBadge);
    if (!isAvatarOrGenericBadge) {
      const detected = detectNotificationBrand(cleanBadge, text, "", "");
      if (detected && detected.brand !== "system" && detected.svg) {
        return { svg: detected.svg, color: detected.color || "" };
      }
    }
    return { svg: UI_ICONS.sparkleMini, color: "" };
  }

  function resolveContextAppIcon(mode, appName = "", title = "") {
    const m = String(mode || "").toLowerCase().trim();
    const appStr = String(appName || "").trim();
    const titleStr = String(title || "").trim();
    if (!m || (m === "normal" && !appStr)) {
      return null;
    }
    if (m === "normal") {
      return null;
    }

    const cleanLabel = cleanWindowsProcessLabel(appStr);
    const detected = detectNotificationBrand(appStr, titleStr, "", "");
    if (detected && detected.brand && detected.brand !== "system" && detected.svg) {
      return {
        key: detected.brand,
        label: cleanLabel || detected.label || appStr || "Activo",
        svg: detected.svg,
        color: detected.color || "#38bdf8",
        secondary: detected.secondary || detected.color || "#0ea5e9",
        particle: PARTICLE_ICONS[detected.brand]
          ? detected.brand
          : { key: detected.brand, svg: detected.svg, color: detected.color || "#38bdf8" },
      };
    }

    if (m === "coding") {
      return {
        key: "focus",
        label: cleanLabel || appStr || "Enfoque activo",
        svg: UI_ICONS.focus,
        color: "#38bdf8",
        secondary: "#0ea5e9",
        particle: "focus",
      };
    }

    if (m === "gaming") {
      return {
        key: "gaming",
        label: cleanLabel || appStr || "Modo Gaming",
        svg: PARTICLE_ICONS.gamepad.svg,
        color: "#a855f7",
        secondary: "#ec4899",
        particle: "gamepad",
      };
    }

    if (m === "meeting") {
      return {
        key: "meeting",
        label: cleanLabel || appStr || "En reunión",
        svg: PARTICLE_ICONS.meeting.svg,
        color: "#38bdf8",
        secondary: "#818cf8",
        particle: "meeting",
      };
    }

    return null;
  }

  const API = Object.freeze({
    BRAND_ICONS,
    SETTINGS_ICONS,
    MOOD_ICONS,
    UI_ICONS,
    PARTICLE_ICONS,
    getBatteryIcon,
    cleanWindowsProcessLabel,
    buildCustomAppMonogramSpec,
    detectNotificationBrand,
    resolveParticleSpec,
    resolveDockBadgeIcon,
    resolveContextAppIcon,
  });

  const root = typeof window !== "undefined" ? window : globalThis;
  root.MEKA_ICONS = API;
})();
