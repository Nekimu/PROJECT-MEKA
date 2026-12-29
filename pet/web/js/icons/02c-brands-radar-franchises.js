/* MEKA · Icon Library (2c/5): Radar de Novedades Franchise Logos. */
(function (root) {
  "use strict";

  const parts = root.__MEKA_ICONS_PARTS__;

  function escAttr(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function logoImg(src, label, contain = false) {
    const cls = contain ? "brand-logo-img brand-logo-img--contain" : "brand-logo-img";
    return `<img class="${cls}" src="${escAttr(src)}" alt="${escAttr(label)}" draggable="false" decoding="async">`;
  }

  const FRANCHISE_SPECS = [
    ["fortnite", "Fortnite", "#38bdf8", "#3b82f6", "🎮", "assets/radar-logos/fortnite.webp", false],
    ["zenless", "Zenless Zone Zero", "#f59e0b", "#fbbf24", "⚡", "assets/radar-logos/zenless.webp", false],
    ["genshin", "Genshin Impact", "#8b5cf6", "#a78bfa", "✨", "assets/radar-logos/genshin.webp", false],
    ["nikke", "Nikke", "#d946ef", "#e879f9", "🎯", "assets/radar-logos/nikke.webp", false],
    ["overwatch", "Overwatch", "#f97316", "#fb923c", "🛡️", "assets/radar-logos/overwatch.webp", true],
    ["stellar_blade", "Stellar Blade", "#a855f7", "#c084fc", "⚔️", "assets/radar-logos/stellar_blade.webp", false],
    ["efootball", "eFootball", "#2563eb", "#3b82f6", "⚽", "assets/radar-logos/efootball.webp", false],
    ["cyberpunk", "Cyberpunk", "#eab308", "#facc15", "🌆", "assets/radar-logos/cyberpunk.webp", false],
    ["chainsaw_man", "Chainsaw Man", "#dc2626", "#ef4444", "🪚", "assets/radar-logos/chainsaw_man.webp", false],
    [
      "my_dress_up_darling",
      "My Dress-Up Darling",
      "#f472b6",
      "#ec4899",
      "👘",
      "assets/radar-logos/my_dress_up_darling.webp",
      false,
    ],
    ["ghibli", "Studio Ghibli", "#10b981", "#34d399", "🌿", "assets/radar-logos/ghibli.webp", false],
    ["hello_kitty", "Hello Kitty", "#ec4899", "#f472b6", "🎀", "assets/radar-logos/hello_kitty.webp", true],
    ["snoopy", "Snoopy", "#ef4444", "#f87171", "🐾", "assets/radar-logos/snoopy.webp", false],
    [
      "sabrina_carpenter",
      "Sabrina Carpenter",
      "#fb7185",
      "#f43f5e",
      "🎵",
      "assets/radar-logos/sabrina_carpenter.webp",
      false,
    ],
    ["radar_antigravity", "Google Antigravity", "#4285f4", "#60a5fa", "🚀", "assets/radar-logos/antigravity.webp", false],
    ["radar_claude", "Claude", "#d97757", "#f59e0b", "🧠", "assets/radar-logos/claude.webp", false],
    ["radar_chatgpt", "ChatGPT", "#10a37f", "#34d399", "💬", "assets/radar-logos/chatgpt.webp", false],
    ["radar_gemini", "Google Gemini", "#8b5cf6", "#60a5fa", "✨", "assets/radar-logos/gemini.webp", false],
    ["the_weeknd", "The Weeknd", "#e11d48", "#fb7185", "🎧", "assets/radar-logos/the_weeknd.webp", false],
    ["fuerza_regida", "Fuerza Regida", "#f59e0b", "#ef4444", "🎤", "assets/radar-logos/fuerza_regida.webp", false],
    ["joji", "Joji", "#6366f1", "#818cf8", "🌙", "assets/radar-logos/joji.webp", false],
    ["bruno_mars", "Bruno Mars", "#fb7185", "#f43f5e", "🎵", "assets/radar-logos/bruno_mars.webp", false],
    ["tito_doble_p", "Tito Double P", "#fb7185", "#f43f5e", "🎵", "assets/radar-logos/tito_doble_p.webp", false],
    ["hatsune_miku", "Hatsune Miku", "#06b6d4", "#22d3ee", "🎤", "assets/radar-logos/hatsune_miku.webp", false],
    ["nier_automata", "NieR:Automata", "#94a3b8", "#cbd5e1", "⚔️", "assets/radar-logos/nier_automata.webp", false],
    ["street_fighter", "Street Fighter", "#f97316", "#facc15", "🥊", "assets/radar-logos/street_fighter.webp", false],
    ["stardew_valley", "Stardew Valley", "#22c55e", "#facc15", "🌾", "assets/radar-logos/stardew_valley.webp", false],
    ["resident_evil", "Resident Evil", "#dc2626", "#991b1b", "☣️", "assets/radar-logos/resident_evil.webp", false],
    ["silent_hill", "Silent Hill", "#64748b", "#94a3b8", "🌫️", "assets/radar-logos/silent_hill.webp", false],
    ["the_last_of_us", "The Last of Us", "#84cc16", "#65a30d", "🌿", "assets/radar-logos/the_last_of_us.webp", false],
    ["frieren", "Frieren", "#60a5fa", "#a78bfa", "🪄", "assets/radar-logos/frieren.webp", false],
    ["quintillizas", "Quintillizas", "#f472b6", "#fb7185", "🌸", "assets/radar-logos/quintillizas.webp", false],
    ["komi_san", "Komi-san", "#a855f7", "#ec4899", "📓", "assets/radar-logos/komi_san.webp", false],
    ["overlord", "Overlord", "#ef4444", "#a855f7", "💀", "assets/radar-logos/overlord.webp", false],
  ];

  const additions = {};
  for (const [brand, label, color, secondary, emoji, logo, contain] of FRANCHISE_SPECS) {
    additions[brand] = {
      brand,
      label,
      color,
      secondary,
      emoji,
      logo,
      svg: logoImg(logo, label, contain),
    };
  }

  Object.assign(parts.BRAND_ICONS, additions);
})(typeof window !== "undefined" ? window : globalThis);
