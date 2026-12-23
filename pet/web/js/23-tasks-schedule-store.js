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
      id: rec.id != null ? Number(rec.id) : (S.offlineLocalTaskSeq--),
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
      F.saveLocalTasksMirror(mirror);
    }
    return true;
  }

  Object.assign(F, { foldTaskSpanText, replaceSpanishTimeNumberWords, formatQuickDurationHuman, parseQuickTaskSchedule, loadLocalTasksMirror, saveLocalTasksMirror, loadPendingTasksFromLocalStore, saveTaskToLocalStore, actOnLocalTaskStore });
})(typeof window !== "undefined" ? window : globalThis);
