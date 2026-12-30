/* MEKA · Quick Task Schedule Parser & Local Store */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  C.SPANISH_NUM_WORDS = {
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
      (m) => String(C.SPANISH_NUM_WORDS[F.foldTaskSpanText(m)] ?? m)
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

    let working = F.replaceSpanishTimeNumberWords(withoutPrefix || orig);
    let folded = F.foldTaskSpanText(working);

    let dueMs = null;
    let relativeMatched = false;

    const quarterMatch = folded.match(/\b(?:en|dentro\s+de)\s+un\s+cuarto\s+de\s+hora\b/);
    const halfMatch = folded.match(/\b(?:en|dentro\s+de)\s+media\s+hora\b/);
    const relMatch = folded.match(/\b(?:en|dentro\s+de)\s+(\d+(?:[.,]\d+)?)\s*(segundos?|segs?|s|minutos?|mins?|m|horas?|hrs?|h|dias?)\b/);

    const stripMatchSpan = (m) => {
      if (!m || m.index == null) return;
      working = `${working.slice(0, m.index)} ${working.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
      folded = F.foldTaskSpanText(working);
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
        const ampm = F.foldTaskSpanText(m[3] || "").replace(/[.\s]/g, "");
        const period = F.foldTaskSpanText(m[4] || "");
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
      ? `${F.formatQuickDurationHuman(deltaMs)} · ${hhmm}`
      : F.formatTaskDue(dueAtSec, dueAtSec, cleanNowMs);

    return {
      title: cleanTitle,
      dueAtSec,
      remindAtSec: dueAtSec,
      hasSchedule: true,
      humanWhen,
    };
  }

  C.TASK_TOMBSTONES_STORAGE_KEY = "meka.local.task_tombstones.v1";
  C.REPEAT_FREQS = new Set(["daily", "weekdays", "weekly", "monthly"]);
  C.REPEAT_WEEKDAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

  function normalizeRepeatRule(raw, { defaultTime = "", nowMs = Date.now() } = {}) {
    if (!raw || typeof raw !== "object") return null;
    const freq = String(raw.freq || "").trim().toLowerCase();
    if (!C.REPEAT_FREQS.has(freq)) return null;
    const rule = { freq };
    const rawTime = String(raw.time ?? defaultTime ?? "").trim();
    const tm = rawTime.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (tm) {
      rule.time = `${String(Number(tm[1])).padStart(2, "0")}:${tm[2]}`;
    }
    const nowDate = new Date(Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now());
    if (freq === "weekly") {
      const list = Array.isArray(raw.weekdays) ? raw.weekdays : [];
      const cleanDays = [...new Set(
        list.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      )].sort((a, b) => a - b);
      rule.weekdays = cleanDays.length > 0 ? cleanDays : [(nowDate.getDay() + 6) % 7];
    } else if (freq === "monthly") {
      const dayNum = Number(raw.day);
      rule.day = Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 31 ? dayNum : nowDate.getDate();
    }
    return rule;
  }

  function formatRepeatLabel(rule) {
    const clean = normalizeRepeatRule(rule);
    if (!clean) return "";
    const timeSuffix = clean.time ? ` · ${clean.time}` : "";
    if (clean.freq === "daily") return `🔁 Diario${timeSuffix}`;
    if (clean.freq === "weekdays") return `🔁 Lun–Vie${timeSuffix}`;
    if (clean.freq === "monthly") return `🔁 Día ${clean.day}${timeSuffix}`;
    const names = (clean.weekdays || []).map((d) => C.REPEAT_WEEKDAY_SHORT[d]).filter(Boolean);
    return names.length > 0 ? `🔁 Semanal (${names.join(", ")})${timeSuffix}` : `🔁 Semanal${timeSuffix}`;
  }

  async function extractCoreErrorDetail(res) {
    try {
      const data = await res.json();
      if (typeof data?.detail === "string" && data.detail.trim()) return data.detail.trim();
      if (Array.isArray(data?.detail) && data.detail.length > 0) {
        const msg = data.detail.map((e) => e?.msg || e?.message || String(e)).filter(Boolean).join("; ");
        if (msg) return msg;
      }
      if (typeof data?.message === "string" && data.message.trim()) return data.message.trim();
    } catch (_) {}
    return `HTTP ${res?.status || 422}`;
  }

  function loadTaskTombstones() {
    try {
      const raw = localStorage.getItem(C.TASK_TOMBSTONES_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveTaskTombstones(map) {
    try {
      const clean = map && typeof map === "object" && !Array.isArray(map) ? map : {};
      localStorage.setItem(C.TASK_TOMBSTONES_STORAGE_KEY, JSON.stringify(clean));
    } catch (_) {}
  }

  function setTaskTombstone(id, action, extra = null) {
    const numId = Number(id);
    if (!Number.isFinite(numId) || numId <= 0) return false;
    if (action !== "done" && action !== "delete" && action !== "snooze") return false;
    const map = loadTaskTombstones();
    const key = String(numId);
    const prev = map[key];
    if (prev?.action === "delete") return true;
    if (action === "snooze") {
      if (prev?.action === "done") return true;
      const absRemindAt = Number(extra?.remind_at);
      if (!Number.isFinite(absRemindAt) || absRemindAt <= 0) return false;
      map[key] = { id: numId, action: "snooze", remind_at: absRemindAt, at: Date.now() };
      saveTaskTombstones(map);
      return true;
    }
    const nextAction = action === "delete" ? "delete" : action;
    map[key] = { id: numId, action: nextAction, at: Date.now() };
    saveTaskTombstones(map);
    return true;
  }

  function clearTaskTombstone(id) {
    const numId = Number(id);
    if (!Number.isFinite(numId)) return;
    const map = loadTaskTombstones();
    const key = String(numId);
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      delete map[key];
      saveTaskTombstones(map);
    }
  }

  function sortTasksByDue(list) {
    return [...(Array.isArray(list) ? list : [])].sort(
      (a, b) => (a.remind_at ?? a.due_at ?? Infinity) - (b.remind_at ?? b.due_at ?? Infinity)
    );
  }

  async function replayPendingTaskTombstones(cfg) {
    if (!cfg) return;
    const tombstones = loadTaskTombstones();
    for (const [key, entry] of Object.entries(tombstones)) {
      const numId = Number(entry?.id ?? key);
      const action = entry?.action;
      if (!Number.isFinite(numId) || numId <= 0 || (action !== "done" && action !== "delete" && action !== "snooze")) {
        clearTaskTombstone(key);
        continue;
      }
      let payload = { action };
      if (action === "snooze") {
        const targetSec = Number(entry?.remind_at);
        if (!Number.isFinite(targetSec) || targetSec <= 0) {
          clearTaskTombstone(numId);
          continue;
        }
        const remainingSec = targetSec - (Date.now() / 1000);
        if (remainingSec <= 0) {
          clearTaskTombstone(numId);
          continue;
        }
        payload = { action: "snooze", minutes: Math.max(1, Math.min(10080, Math.round(remainingSec / 60))) };
      }
      try {
        const res = await fetch(
          `${cfg.baseUrl}/v1/users/${encodeURIComponent(S.proactiveUser)}/tasks/${encodeURIComponent(numId)}`,
          { method: "POST", headers: { ...cfg.headers, "Content-Type": "application/json" }, body: JSON.stringify(payload) }
        );
        if (res.status === 401) { F.handleCoreUnauthorized?.("Token inválido o ausente (401)"); break; }
        if (res.ok || res.status === 404 || res.status === 422) clearTaskTombstone(numId);
      } catch (_) {}
    }
  }

  function loadLocalTasksMirror() {
    try {
      const raw = localStorage.getItem(C.LOCAL_TASKS_STORAGE_KEY);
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
      localStorage.setItem(C.LOCAL_TASKS_STORAGE_KEY, JSON.stringify(clean));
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
    const mirror = F.loadLocalTasksMirror().filter((t) => t && (!t.status || t.status === "pending"));
    const tombstones = loadTaskTombstones();
    const isTombstoned = (t) => {
      if (!t) return true;
      if (t.pendingAction === "done" || t.pendingAction === "delete") return true;
      const cid = Number(t.core_id || t.id);
      const entry = Number.isFinite(cid) && cid > 0 ? tombstones[String(cid)] : null;
      if (entry && (entry.action === "delete" || (entry.action === "done" && !t.repeat))) return true;
      return false;
    };
    const applyPendingSnooze = (t) => {
      const cid = Number(t?.core_id || t?.id);
      const entry = Number.isFinite(cid) && cid > 0 ? tombstones[String(cid)] : null;
      if (entry?.action === "snooze" && Number.isFinite(Number(entry.remind_at))) {
        return { ...t, status: "pending", remind_at: Number(entry.remind_at), reminded_at: null };
      }
      return t;
    };
    const byId = new Map();
    for (const r of mirror) {
      if (r?.id != null && !isTombstoned(r)) byId.set(Number(r.id), applyPendingSnooze(r));
    }
    for (const r of fromNative) {
      if (r?.id != null && !isTombstoned(r)) {
        const prev = byId.get(Number(r.id));
        const merged = prev ? { ...prev, ...r, repeat: r.repeat ?? prev.repeat ?? null, syncRejected: Boolean(r.syncRejected ?? prev.syncRejected), syncError: r.syncError ?? prev.syncError ?? "" } : r;
        byId.set(Number(r.id), applyPendingSnooze(merged));
      }
    }
    return Array.from(byId.values()).sort((a, b) => {
      const ta = a.due_at ?? a.remind_at ?? Infinity;
      const tb = b.due_at ?? b.remind_at ?? Infinity;
      return ta - tb;
    });
  }

  async function saveTaskToLocalStore(rec) {
    if (!rec || !rec.title) return rec;
    const cleanRepeat = rec.repeat ? normalizeRepeatRule(rec.repeat) : null;
    let saved = {
      id: rec.id != null ? Number(rec.id) : (S.offlineLocalTaskSeq--),
      core_id: rec.core_id != null ? Number(rec.core_id) : (Number(rec.id) > 0 ? Number(rec.id) : 0),
      title: String(rec.title).trim(),
      due_at: rec.due_at != null && Number.isFinite(Number(rec.due_at)) ? Number(rec.due_at) : null,
      remind_at: rec.remind_at != null && Number.isFinite(Number(rec.remind_at)) ? Number(rec.remind_at) : null,
      reminded_at: rec.reminded_at != null && Number.isFinite(Number(rec.reminded_at)) ? Number(rec.reminded_at) : null,
      status: rec.status || "pending",
      private: Boolean(rec.private),
      repeat: cleanRepeat,
      synced_core: Boolean(rec.synced_core || Number(rec.core_id || rec.id) > 0),
      syncRejected: Boolean(rec.syncRejected),
      syncError: rec.syncError ? String(rec.syncError) : "",
      created_at: rec.created_at || (Date.now() / 1000),
    };
    if (typeof window.mekaSaveLocalTask === "function") {
      try {
        const nativeSaved = await Promise.resolve(window.mekaSaveLocalTask(saved));
        if (nativeSaved && typeof nativeSaved === "object" && nativeSaved.id != null) {
          saved = { ...saved, ...nativeSaved, repeat: cleanRepeat, syncRejected: saved.syncRejected, syncError: saved.syncError };
        }
      } catch (_) {}
    }
    const mirror = F.loadLocalTasksMirror();
    const idx = mirror.findIndex((it) => Number(it.id) === Number(saved.id) || (saved.core_id > 0 && Number(it.core_id || it.id) === Number(saved.core_id)));
    if (idx !== -1) mirror[idx] = saved;
    else mirror.push(saved);
    F.saveLocalTasksMirror(mirror);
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
    const mirror = F.loadLocalTasksMirror();
    const idx = mirror.findIndex((it) => Number(it.id) === numId || Number(it.core_id) === numId);
    if (idx !== -1) {
      if (action === "done") {
        if (mirror[idx].repeat) mirror[idx].reminded_at = Date.now() / 1000;
        else mirror[idx].status = "done";
      } else if (action === "reopen") mirror[idx].status = "pending";
      else if (action === "delete") mirror.splice(idx, 1);
      else if (action === "reminded") mirror[idx].reminded_at = Date.now() / 1000;
      else if (action === "snooze") {
        const mins = Math.max(1, Number(minutes) || 10);
        mirror[idx].status = "pending";
        mirror[idx].remind_at = Date.now() / 1000 + mins * 60;
        mirror[idx].reminded_at = null;
      }
      F.saveLocalTasksMirror(mirror);
    }
    return true;
  }

  Object.assign(F, {
    foldTaskSpanText, replaceSpanishTimeNumberWords, formatQuickDurationHuman, parseQuickTaskSchedule,
    normalizeRepeatRule, formatRepeatLabel, extractCoreErrorDetail, sortTasksByDue,
    loadTaskTombstones, saveTaskTombstones, setTaskTombstone, clearTaskTombstone, replayPendingTaskTombstones,
    loadLocalTasksMirror, saveLocalTasksMirror, loadPendingTasksFromLocalStore, saveTaskToLocalStore, actOnLocalTaskStore,
  });
})(typeof window !== "undefined" ? window : globalThis);
