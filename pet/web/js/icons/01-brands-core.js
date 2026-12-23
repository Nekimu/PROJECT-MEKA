/* MEKA · Icon Library (1/5): Core Brands & Shared SVG Helpers. */
(function (root) {
  "use strict";

  const SVG_OPEN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  const SVG_SOLID_OPEN =
    '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">';
  const svg = (inner) => `${SVG_OPEN}${inner}</svg>`;
  const svgSolid = (inner) => `${SVG_SOLID_OPEN}${inner}</svg>`;

  const parts = root.__MEKA_ICONS_PARTS__ || (root.__MEKA_ICONS_PARTS__ = {});
  parts.svg = svg;
  parts.svgSolid = svgSolid;
  parts.BRAND_ICONS = parts.BRAND_ICONS || {};

  Object.assign(parts.BRAND_ICONS, {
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
  });
})(typeof window !== "undefined" ? window : globalThis);
