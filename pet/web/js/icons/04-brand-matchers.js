/* MEKA · Icon Library (4/5): Process Label Cleaners, Brand Matchers & Cached Detector. */
(function (root) {
  "use strict";

  const parts = root.__MEKA_ICONS_PARTS__;
  const { svg, BRAND_ICONS } = parts;

  const RE_BRAND_NORM = /[_!./\\:-]+/g;
  const RE_EXE_SUFFIX = /\.exe$/i;
  const RE_WIN_SHIPPING = /-win\d+-shipping$/i;
  const RE_PROC_SEP = /[_-]+/g;
  const RE_WHITESPACE = /\s+/g;
  const RE_INITIAL = /[A-Za-z0-9ÁÉÍÓÚÑ]/;
  const RE_SLUG_CLEAN = /[^a-z0-9]+/g;
  const RE_SLUG_EDGE = /^_|_$/g;
  const RE_BATTERY_LOW =
    /(?:ahorro\s*de\s*(?:energ[ií]a|bater[ií]a)|bater[ií]a\s*baja|battery\s*(?:low|saver)|power\s*saver)/i;
  const RE_GENERIC_APP =
    /^(?:windows|sistema|system|notificaci[oó]n|notification|m[uú]sica|music|reproductor|applicationframehost(?:\.exe)?)$/i;

  const KNOWN_PROCESS_LABELS = Object.freeze({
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
  });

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

  const SPECIFIC_APP_MATCHERS = [
    ["battery_low", RE_BATTERY_LOW],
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
    ["fortnite", /\b(?:fortnite|fornite|v-?bucks)\b/i],
    ["zenless", /\b(?:zenless(?:\s*zone\s*zero)?|zzz)\b/i],
    ["genshin", /\b(?:genshin(?:\s*impact)?|teyvat)\b/i],
    ["overwatch", /\b(?:overwatch(?:\s*2)?|ow2)\b/i],
    ["nikke", /\b(?:nikke|goddess\s*of\s*victory)\b/i],
    ["stellar_blade", /\b(?:stellar\s*blade)\b/i],
    ["efootball", /\b(?:efootball|e-?football|efutbol)\b/i],
    ["cyberpunk", /\b(?:cyberpunk(?:\s*2077|:\s*edgerunners)?|edgerunners)\b/i],
    ["epic", /\b(?:epic\s*games(?:\s*store)?|epicgames|battle\.net|riot\s*client|valorant|eldenring|rocketleague|r5apex|cs2)\b/i],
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

  const RADAR_FRANCHISE_MATCHERS = [
    ["radar_antigravity", /\b(?:google\s*antigravity|antigravity(?:ide)?)\b/i],
    ["radar_claude", /\b(?:claude(?:\s*code|\s*duet|\s*design)?|anthropic)\b/i],
    ["radar_chatgpt", /\b(?:chatgpt|openai|\bcodex\b|gpt-\d)/i],
    ["radar_gemini", /\b(?:google\s*gemini|gemini(?:\s*api|\s*app|\s*\d)?)\b/i],
    ["fortnite", /\b(?:fortnite|fornite|v-?bucks)\b/i],
    ["zenless", /\b(?:zenless(?:\s*zone\s*zero)?|zzz)\b/i],
    ["genshin", /\b(?:genshin(?:\s*impact)?|teyvat)\b/i],
    ["overwatch", /\b(?:overwatch(?:\s*2)?|ow2)\b/i],
    ["stellar_blade", /\b(?:stellar\s*blade)\b/i],
    ["nikke", /\b(?:nikke|goddess\s*of\s*victory)\b/i],
    ["nier_automata", /\b(?:nier(?:\s*automata)?|yorha)\b/i],
    ["street_fighter", /\b(?:street\s*fighter(?:\s*\d)?)\b/i],
    ["stardew_valley", /\b(?:stardew\s*valley)\b/i],
    ["resident_evil", /\b(?:resident\s*evil|biohazard)\b/i],
    ["silent_hill", /\b(?:silent\s*hill)\b/i],
    ["the_last_of_us", /\b(?:the\s*last\s*of\s*us|tlou)\b/i],
    ["efootball", /\b(?:efootball|e-?football|efutbol)\b/i],
    ["cyberpunk", /\b(?:cyberpunk(?:\s*2077|:\s*edgerunners)?|edgerunners)\b/i],
    ["chainsaw_man", /\b(?:chainsaw\s*man|chain\s*saw\s*man)\b/i],
    ["my_dress_up_darling", /\b(?:my\s*dress[- ]?up\s*darling|sono\s*bisque\s*doll|marin\s*kitagawa)\b/i],
    ["frieren", /\b(?:frieren|sousou\s*no\s*frieren)\b/i],
    ["quintillizas", /\b(?:quintillizas|gotoubun|quintessential\s*quintuplets)\b/i],
    ["komi_san", /\b(?:komi[\s-]*san|komi\s+can['’]?t\s+communicate)\b/i],
    ["overlord", /\b(?:overlord|ainz\s*ooal\s*gown)\b/i],
    ["ghibli", /\b(?:studio\s*ghibli|ghibli|totoro)\b/i],
    ["hello_kitty", /\b(?:hello\s+kitty|sanrio|kuromi|cinnamoroll|my\s*melody)\b/i],
    ["snoopy", /\b(?:snoopy|peanuts|woodstock)\b/i],
    ["the_weeknd", /\b(?:the\s*weeke?nd)\b/i],
    ["fuerza_regida", /\b(?:fuerza\s*regida)\b/i],
    ["joji", /\bjoji\b/i],
    ["hatsune_miku", /\b(?:hatsune\s*miku|vocaloid)\b/i],
    ["sabrina_carpenter", /\b(?:sabrina\s*carpenter|short\s*n['’]?\s*sweet)\b/i],
    ["bruno_mars", /\b(?:bruno\s*mars)\b/i],
    ["tito_doble_p", /\b(?:tito\s*dou?ble\s*p)\b/i],
  ];

  const RADAR_STORE_MATCHERS = [
    ["prime_gaming", /\b(?:prime\s*gaming|amazon\s*gaming|twitch\s*drops?|amazon\s*luna)\b/i],
    ["epic", /\b(?:epic\s*games(?:\s*store)?|epicgames|\bepic\b|rocket\s*league|alan\s*wake)\b/i],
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
    ["spotify", /\b(?:spotify|concierto(?:s)?|vinilo(?:s)?|m[uú]sica)\b/i],
  ];

  const RADAR_CATEGORY_MATCHERS = [
    ["free_games", /\b(?:juego(?:s)?\s*gratis|dlc\s*gratis|free\s*game(?:s)?|freebie(?:s)?|100%\s*(?:off|desc(?:uento)?)|reclama(?:r|lo)?\s*gratis|claim\s*free|regalo(?:s)?\s*de\s*juego|regala(?:n|do)?|free\s*to\s*keep|free_games)\b/i],
    ["game_update", /\b(?:actualizaci[oó]n(?:es)?|update(?:s)?|parche(?:s)?|patch(?:\s*notes?)?|dlc|expansi[oó]n|expansion|season\s*pass|hotfix|changelog|remaster(?:ed)?|next-?gen\s*update|game_update)\b/i],
    ["game_release", /\b(?:estreno(?:s)?|lanzamiento(?:s)?|new\s*release(?:s)?|indie(?:s)?|early\s*access|acceso\s*anticipado|demo\s*disponible|ya\s*disponible|available\s*now|tr[aá]iler|gameplay|anunciado|announced|game_release)\b/i],
    ["tech_news", /\b(?:tecnolog[ií]a|tech|ia\b|\bai\b|inteligencia\s*artificial|software|open\s*source|llm|modelo(?:s)?\s*de\s*ia|ciencia|programaci[oó]n|tech_news)\b/i],
    ["streaming_news", /\b(?:anime|manga|streaming|serie(?:s)?|pel[ií]cula(?:s)?|movie(?:s)?|cine|entretenimiento|entertainment|temporada\s*\d+|episodio|crunchyroll|netflix|disney\+?|hbo|max|prime\s*video|streaming_news)\b/i],
    ["deals_news", /\b(?:hardware|oferta(?:s)?|descuento(?:s)?|deal(?:s)?|rebaja(?:s)?|chollo(?:s)?|promo(?:ci[oó]n|ciones)?|gpu|rtx|radeon|cpu|ryzen|ssd|monitor|teclado|mouse|perif[eé]rico(?:s)?|bundle|sale|deals_news)\b/i],
  ];

  const EVENT_MATCHERS = [
    ["battery_low", RE_BATTERY_LOW],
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

  const BATTERY_LOW_MATCHERS = [["battery_low", RE_BATTERY_LOW]];
  const BRAND_DETECT_CACHE_MAX = 128;
  const brandDetectCache = new Map();

  function normalizeBrandText(text) {
    return String(text || "").replace(RE_BRAND_NORM, " ").trim();
  }

  function cleanWindowsProcessLabel(raw) {
    let clean = String(raw || "").trim();
    if (!clean) return "";
    clean = clean.replace(RE_EXE_SUFFIX, "").replace(RE_WIN_SHIPPING, "").trim();
    const low = clean.toLowerCase();
    if (KNOWN_PROCESS_LABELS[low]) return KNOWN_PROCESS_LABELS[low];
    clean = clean.replace(RE_PROC_SEP, " ").replace(RE_WHITESPACE, " ").trim();
    if (!clean) return "";
    if (clean === clean.toLowerCase() && clean.length > 1) {
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    }
    return clean;
  }

  function buildCustomAppMonogramSpec(rawAppName) {
    const label = cleanWindowsProcessLabel(rawAppName) || String(rawAppName || "App").trim();
    let hash = 0;
    for (let i = 0; i < label.length; i++) {
      hash = ((hash << 5) - hash + label.charCodeAt(i)) | 0;
    }
    const [color, secondary] = MONOGRAM_PALETTE[Math.abs(hash) % MONOGRAM_PALETTE.length];
    const letterMatch = label.match(RE_INITIAL);
    const initial = letterMatch ? letterMatch[0].toUpperCase() : "";
    const slug = `app_${label.toLowerCase().replace(RE_SLUG_CLEAN, "_").replace(RE_SLUG_EDGE, "") || "win"}`;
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

  function resolveNotificationBrandUncached(appStr, aumidStr, titleStr, bodyStr, categoryStr) {
    const appSource = `${appStr} ${aumidStr}`.trim();
    const titleAndBody = `${titleStr} ${bodyStr}`.trim();
    const radarContext = `${titleStr} ${bodyStr} ${categoryStr}`.trim();

    const isRadarSource =
      (appSource && RADAR_SOURCE_PATTERN.test(appSource)) ||
      (categoryStr && RADAR_SOURCE_PATTERN.test(categoryStr));

    if (isRadarSource) {
      if (titleStr) {
        const titleFranchise = matchBrandFromText(titleStr, RADAR_FRANCHISE_MATCHERS);
        if (titleFranchise) return titleFranchise;
      }
      if (radarContext) {
        const contextFranchise = matchBrandFromText(radarContext, RADAR_FRANCHISE_MATCHERS);
        if (contextFranchise) return contextFranchise;
      }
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
          const lowMatch = matchBrandFromText(titleAndBody, BATTERY_LOW_MATCHERS);
          if (lowMatch) return lowMatch;
        }
        return specificApp;
      }
    }

    const hostMatch = appSource ? matchBrandFromText(appSource, GENERIC_HOST_MATCHERS) : null;
    const isGenericApp = !appStr || RE_GENERIC_APP.test(appStr);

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

    const cacheKey = `${appStr}\0${aumidStr}\0${titleStr}\0${bodyStr}\0${categoryStr}`;
    if (brandDetectCache.has(cacheKey)) {
      return brandDetectCache.get(cacheKey);
    }

    const result = resolveNotificationBrandUncached(appStr, aumidStr, titleStr, bodyStr, categoryStr);
    if (brandDetectCache.size >= BRAND_DETECT_CACHE_MAX) {
      const oldestKey = brandDetectCache.keys().next().value;
      brandDetectCache.delete(oldestKey);
    }
    brandDetectCache.set(cacheKey, result);
    return result;
  }

  parts.cleanWindowsProcessLabel = cleanWindowsProcessLabel;
  parts.buildCustomAppMonogramSpec = buildCustomAppMonogramSpec;
  parts.detectNotificationBrand = detectNotificationBrand;
})(typeof window !== "undefined" ? window : globalThis);
