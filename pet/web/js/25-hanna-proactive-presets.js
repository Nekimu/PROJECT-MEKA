/* MEKA · Hanna Proactive Presets & Situational Triggers */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  C.HANNA_PROACTIVE_COOLDOWNS_MS = {
    radar_new: 8 * 60 * 1000,
    radar_today: 10 * 60 * 1000,
    radar_ending_soon: 45 * 60 * 1000,
    radar_upcoming_time: 30 * 60 * 1000,
    pending_due_soon: 25 * 60 * 1000,
    notif_burst: 12 * 60 * 1000,
    context_focus: 20 * 60 * 1000,
    context_break: 20 * 60 * 1000,
    power_care: 15 * 60 * 1000,
    session_return: 20 * 60 * 1000,
  };
  C.CONTEXT_BREAK_THRESHOLD_MS = 50 * 60 * 1000;

  function getProactiveTimeOfDay(nowMs = Date.now()) {
    const h = new Date(nowMs).getHours();
    if (h >= 6 && h < 12) return "morning";
    if (h >= 12 && h < 19) return "afternoon";
    if (h >= 19 && h < 23) return "evening";
    return "late_night";
  }

  function resolveProactiveSpeakerName() {
    if (S.pet.skin === "hana") return "Hanna";
    return F.getCleanAvatarName(F.skin()) || "Hanna";
  }

  C.HANNA_PROACTIVE_PRESETS = {
    radar_new: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.radar_new,
      dockTone: "nudge",
      badge: ({ speakerName }) => `📡 ${speakerName} · Nuevo en Radar`,
      brandKey: "radar_novedades",
      text: ({ payload }) => {
        const cleanTitle = F.stripNotificationUrls(payload?.title || "");
        const cat = F.stripNotificationUrls(payload?.category || "");
        const catHint = cat && cat !== "Radar de Novedades" ? ` en ${cat}` : "";
        return cleanTitle
          ? `Acaba de entrar algo nuevo al Radar${catHint}: «${cleanTitle}». Lo dejé guardado en esta sesión.`
          : `Llegó una novedad nueva a tu Radar${catHint}. La guardé en esta sesión para que la revises.`;
      },
    },
    radar_ending_soon: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.radar_ending_soon,
      dockTone: "nudge",
      badge: ({ speakerName }) => `⏳ ${speakerName} · Por terminar`,
      brandKey: "radar_novedades",
      text: ({ payload }) => {
        const cleanTitle = F.stripNotificationUrls(payload?.title || "");
        const isLastDay = String(payload?.badge || "").toUpperCase().includes("ÚLTIMO");
        if (cleanTitle) {
          return isLastDay
            ? `Hoy es el último día de «${cleanTitle}» en tu Radar. Si te interesa, conviene checarlo antes de que se vaya.`
            : `Ojo: «${cleanTitle}» termina muy pronto en tu Radar. Te aviso para que no se te pase.`;
        }
        return "Tienes un evento en Radar que termina muy pronto; dale un vistazo cuando tengas un respiro.";
      },
    },
    radar_upcoming_time: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.radar_upcoming_time,
      dockTone: "nudge",
      badge: ({ speakerName }) => `🕒 ${speakerName} · Próximo evento`,
      brandKey: "radar_novedades",
      text: ({ payload }) => {
        const cleanTitle = F.stripNotificationUrls(payload?.title || "");
        const mins = Math.max(1, Math.round(Number(payload?.minutesUntil) || 15));
        const timeStr = String(payload?.eventTime || "").trim();
        const atPart = timeStr ? ` (${timeStr})` : "";
        return cleanTitle
          ? `Faltan ~${mins} min para «${cleanTitle}»${atPart} en tu Radar.`
          : `Un evento de tu Radar arranca en ~${mins} min${atPart}.`;
      },
    },
    pending_due_soon: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.pending_due_soon,
      dockTone: "nudge",
      badge: ({ speakerName }) => `⏰ ${speakerName} · Pendiente`,
      text: ({ payload }) => {
        const cleanTitle = String(payload?.title || "un pendiente").trim();
        if (payload?.overdue) {
          return `Oye, tienes pendiente vencido «${cleanTitle}» en tu lista. ¿Lo hacemos ahora o lo pospones?`;
        }
        const mins = Math.max(1, Math.round(Number(payload?.minutesUntil) || 5));
        return `En ${mins} min toca tu recordatorio «${cleanTitle}». Te aviso puntual cuando llegue la hora.`;
      },
    },
    radar_today: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.radar_today,
      dockTone: "nudge",
      badge: ({ speakerName }) => `📡 ${speakerName} · Radar`,
      brandKey: "radar_novedades",
      text: ({ timeOfDay, payload }) => {
        const rawCat = F.stripNotificationUrls(payload?.category || "");
        const hint = rawCat && rawCat !== "Radar de Novedades" ? ` de ${rawCat}` : "";
        if (timeOfDay === "morning") {
          return `Arrancando el día hay una novedad marcada para hoy en tu Radar${hint}. Cuando hagas una pausa puedes verla en el Roadmap.`;
        }
        if (timeOfDay === "late_night") {
          return `Salió una novedad de hoy en el Radar${hint}. La dejé guardada en tu sección Radar para cuando descanses.`;
        }
        return `Oye, acaba de llegar una novedad de hoy en tu Radar${hint}. Cuando tengas un respiro le echamos un vistazo en el Roadmap.`;
      },
    },
    notif_burst: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.notif_burst,
      dockTone: "nudge",
      badge: ({ speakerName }) => `💬 ${speakerName} · Bandeja`,
      text: ({ timeOfDay, payload }) => {
        const count = Math.max(3, Number(payload?.count) || 3);
        if (timeOfDay === "morning") {
          return `Tu mañana arrancó movida: ya van ${count} avisos en tu bandeja. Sigue en lo tuyo y luego los repasamos.`;
        }
        if (timeOfDay === "late_night") {
          return `Entraron ${count} avisos seguidos a esta hora; los guardé en Notificaciones para no distraerte.`;
        }
        return `Tu bandeja se puso concurrida: llegaron ${count} avisos seguidos. Los tengo ordenados cuando quieras revisarlos.`;
      },
    },
    context_focus: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.context_focus,
      dockTone: "idle",
      badge: ({ speakerName, payload, isBreak }) => {
        if (isBreak) return `☕ ${speakerName} · Descanso`;
        return payload?.mode === "gaming" ? `🎮 ${speakerName} · Gaming` : `💻 ${speakerName} · Enfoque`;
      },
      text: ({ timeOfDay, skinName, payload, isBreak }) => {
        const mode = String(payload?.mode || "coding").toLowerCase();
        const appHint = payload?.app ? ` en ${payload.app}` : "";
        if (isBreak) {
          if (timeOfDay === "late_night") {
            return mode === "gaming"
              ? `Llevas más de 50 min jugando${appHint} y ya es noche. Toma agua y descansa la vista un par de minutos.`
              : `Llevas más de 50 min seguidos programando${appHint} y ya es tarde. Estira los hombros y toma agua.`;
          }
          return mode === "gaming"
            ? `Llevas más de 50 min en partida${appHint}. Una pausa breve de 2 min te mantiene con buen ritmo.`
            : `Llevas más de 50 min de enfoque continuo${appHint}. Haz una micro-pausa, hidrátate y descansa los ojos.`;
        }
        if (mode === "gaming") {
          return timeOfDay === "late_night"
            ? `Modo gaming nocturno${appHint} activado. ${skinName} queda en guardia silenciosa para no tapar tu partida.`
            : `Modo gaming${appHint} listo. Dejo tus avisos ordenados en segundo plano mientras juegas.`;
        }
        if (timeOfDay === "morning") {
          return `Buen arranque de código${appHint}. Te acompaño en silencio mientras avanzas.`;
        }
        if (timeOfDay === "late_night") {
          return `Sesión nocturna${appHint}. ${skinName} mantiene el radar tranquilo para que te concentres.`;
        }
        return `Modo enfoque${appHint} activo. ${skinName} vigila tus pendientes sin interrumpirte.`;
      },
    },
    power_care: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.power_care,
      dockTone: "nudge",
      badge: ({ speakerName, payload }) =>
        payload?.event === "plugged" ? `🔋 ${speakerName} · Energía` : `🪫 ${speakerName} · Batería`,
      text: ({ timeOfDay, payload }) => {
        const pct = typeof payload?.percent === "number" && Number.isFinite(payload.percent)
          ? `${Math.round(payload.percent)}%`
          : "";
        if (payload?.event === "plugged") {
          const pctPart = pct ? ` (${pct})` : "";
          return timeOfDay === "late_night"
            ? `Cargador conectado${pctPart}. Ya puedes cerrar el día tranquilo o seguir sin quedarte sin batería.`
            : `Energía conectada${pctPart}. Recargando el equipo para seguir a buen ritmo.`;
        }
        const pctPart = pct ? ` al ${pct}` : "";
        return timeOfDay === "late_night"
          ? `Tu batería va${pctPart} sin cargador y ya es tarde; guarda tu progreso antes de que se apague.`
          : `Batería${pctPart} sin cargador. Conviene enchufar el equipo pronto para no perder lo que estés haciendo.`;
      },
    },
    session_return: {
      cooldownMs: C.HANNA_PROACTIVE_COOLDOWNS_MS.session_return,
      dockTone: "idle",
      badge: ({ speakerName }) => `✨ ${speakerName} · Regreso`,
      text: ({ timeOfDay, skinName, payload }) => {
        const awayCount = Math.max(0, Number(payload?.awayCount) || 0);
        const unseen = Math.max(0, Number(payload?.unseenCount ?? S.notificationInbox.length) || 0);
        const greeting =
          timeOfDay === "morning"
            ? "¡Buenos días! Qué gusto verte por aquí."
            : (timeOfDay === "afternoon"
              ? "¡Buenas tardes! Lista para retomar contigo."
              : (timeOfDay === "evening"
                ? "¡Buenas noches! Bienvenido de vuelta."
                : "¡Hola de nuevo en turno nocturno!"));
        const summary = awayCount > 0
          ? ` Mientras no estabas ${awayCount === 1 ? "llegó 1 notificación" : `llegaron ${awayCount} notificaciones`}.`
          : (unseen > 0
            ? ` Tienes ${unseen} notificación${unseen === 1 ? "" : "es"} por revisar.`
            : ` ${skinName} tiene tu bandeja al día.`);
        return `${greeting}${summary}`;
      },
    },
  };

  function triggerSituationalProactivity(trigger, payload = {}) {
    const key = String(trigger || "").trim();
    const preset = Object.hasOwn(C.HANNA_PROACTIVE_PRESETS, key) ? C.HANNA_PROACTIVE_PRESETS[key] : null;
    if (!preset) return { triggered: false, reason: "unknown_trigger" };

    const data = payload && typeof payload === "object" ? payload : {};
    if (key === "context_focus" && String(data.mode || "").toLowerCase() === "meeting") {
      if (!S.focusActive && !S.pet.sleeping && !S.isAutoSleeping && !S.pendingConfirmId && !S.agentWorking) {
        F.triggerTempBodyMotion("shush", 2400);
      }
      return { triggered: false, reason: "meeting_shush" };
    }

    if (
      S.focusActive ||
      S.pet.sleeping ||
      S.isAutoSleeping ||
      S.pendingConfirmId ||
      S.agentWorking ||
      S.activeWindowsContext === "meeting"
    ) {
      return { triggered: false, reason: "guard" };
    }

    const now = Date.now();
    const timeOfDay = F.getProactiveTimeOfDay(now);
    const speakerName = F.resolveProactiveSpeakerName();
    const skinName = F.getCleanAvatarName(F.skin()) || speakerName;

    let cooldownKey = key;
    let cooldownMs = preset.cooldownMs;
    let isBreak = false;

    if (key === "context_focus") {
      const mode = String(data.mode || "normal").toLowerCase();
      if (mode !== "coding" && mode !== "gaming") {
        return { triggered: false, reason: "non_focus_mode" };
      }
      const elapsedMs = Number.isFinite(Number(data.durationMs))
        ? Number(data.durationMs)
        : (S.contextFocusStartedAt ? Math.max(0, now - S.contextFocusStartedAt) : 0);
      isBreak = elapsedMs >= C.CONTEXT_BREAK_THRESHOLD_MS;
      if (isBreak) {
        cooldownKey = "context_break";
        cooldownMs = C.HANNA_PROACTIVE_COOLDOWNS_MS.context_break;
      } else if (data.prevMode && String(data.prevMode).toLowerCase() === mode) {
        return { triggered: false, reason: "same_mode" };
      }
    }

    const lastAt = S.proactiveCooldowns.get(cooldownKey) || 0;
    if (lastAt > 0 && now - lastAt < cooldownMs) {
      return { triggered: false, reason: "cooldown", cooldownKey };
    }

    const messageText = preset.text({ timeOfDay, skinName, speakerName, payload: data, isBreak });
    const badgeLabel = preset.badge({ timeOfDay, skinName, speakerName, payload: data, isBreak });
    const isRadarTrigger = key.startsWith("radar_");
    const badgeSvg = isRadarTrigger ? (window.MEKA_ICONS?.UI_ICONS?.radar || "") : "";
    const badgeColor = isRadarTrigger ? "#38bdf8" : "";

    S.proactiveCooldowns.set(cooldownKey, now);
    if (isBreak && S.contextFocusStartedAt) {
      S.contextFocusStartedAt = now;
    }

    F.updateAgentDock(messageText, {
      tone: preset.dockTone || "nudge",
      badge: badgeLabel,
      brandKey: preset.brandKey || "",
      badgeSvg,
      badgeColor,
      animate: "update",
      speakLabel: speakerName,
    });

    if (key === "session_return" && S.core.connected) {
      const lastAiAt = S.proactiveCooldowns.get("session_return_ai") || 0;
      if (lastAiAt === 0 || now - lastAiAt >= C.HANNA_PROACTIVE_COOLDOWNS_MS.session_return) {
        S.proactiveCooldowns.set("session_return_ai", now);
        void F.triggerProactiveCheck({ silentIfEmpty: true });
      }
    }

    return {
      triggered: true,
      trigger: key,
      category: cooldownKey,
      text: messageText,
      badge: badgeLabel,
      tone: preset.dockTone || "nudge",
      timeOfDay,
      skinName,
    };
  }

  Object.assign(F, { getProactiveTimeOfDay, resolveProactiveSpeakerName, triggerSituationalProactivity });
})(typeof window !== "undefined" ? window : globalThis);
