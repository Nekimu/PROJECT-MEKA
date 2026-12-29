/* MEKA · Voice Microphone & Brief Interactions */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  let voiceHudTimer = null;
  function setMicVisualState(active) {
    const micBtn = F.$("promptMic") || els.promptMic;
    if (micBtn) {
      micBtn.classList.toggle("is-listening", Boolean(active));
      micBtn.setAttribute("aria-pressed", String(Boolean(active)));
    }
    clearInterval(voiceHudTimer);
    voiceHudTimer = null;
    if (active) {
      const started = Date.now();
      const tick = () => {
        if (!S.hostVisible || (typeof document !== "undefined" && document.hidden)) return;
        const sec = Math.min(25, Math.floor((Date.now() - started) / 1000));
        F.showStageFeedbackToast?.(`● 0:${String(sec).padStart(2, "0")} / 0:25 · Esc cancelar`, { durationMs: 26_000 });
      };
      tick();
      voiceHudTimer = setInterval(tick, 1000);
    } else {
      F.hideStageFeedbackToast?.();
    }
  }

  function releaseVoiceStream() {
    clearTimeout(S.voiceMaxTimer);
    S.voiceMaxTimer = null;
    S.voiceRecording = false;
    if (S.voiceStream) {
      for (const track of S.voiceStream.getTracks()) {
        try { track.stop(); } catch (_) {}
      }
      S.voiceStream = null;
    }
    F.setMicVisualState(false);
  }

  async function uploadVoiceBlob(audioBlob, mimeType) {
    if (!audioBlob || audioBlob.size === 0) return;
    F.play("thinking", null, { duration: 15_000 });
    F.updateAgentDock("Procesando nota de voz…", {
      tone: "working",
      badge: S.pet.privateMode ? "🔒🎙️ Procesando…" : "🎙️ Procesando…",
      animate: "update",
    });

    const ext = mimeType.includes("ogg") ? "voice.ogg" : (mimeType.includes("mp4") ? "voice.m4a" : "voice.webm");
    const form = new FormData();
    form.append("file", audioBlob, ext);
    form.append("session", "ws:pet");
    form.append("user", S.proactiveUser);
    form.append("audio", "true");
    form.append("private", String(Boolean(S.pet.privateMode)));

    try {
      const ep = F.coreHttpEndpoint("/v1/voice");
      const res = await fetch(ep.url, {
        method: "POST",
        headers: ep.headers,
        body: form,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (typeof data.transcription === "string" && data.transcription.trim()) {
        F.logActivity("user.voice", data.transcription.trim());
      } else {
        F.logActivity("user.voice", "audio nativo enviado");
      }

      const replies = Array.isArray(data.replies) ? data.replies : [];
      const texts = replies.map((r) => (r && typeof r.text === "string" ? r.text.trim() : "")).filter(Boolean);
      const firstReply = replies.find((r) => r && (r.text || r.emotion)) || {};
      const st = F.normalizeEmotion(firstReply.emotion, firstReply.text) || "happy";

      if (texts.length > 0) {
        F.play(st, texts.join("\n\n"), {
          directToDock: true,
          dockTone: st === "error" ? "error" : "reply",
          dockBadge: S.pet.privateMode ? "🔒🎙️ Voz" : "🎙️ Voz",
          forceExpand: Boolean(S.pet.autoExpandEvents),
        });
      } else {
        F.show("idle");
        F.updateAgentDock("Nota de voz recibida.", {
          tone: "reply",
          badge: "🎙️ Voz",
          animate: "update",
        });
      }

      const firstAudio = replies.find((r) => r && r.audio)?.audio;
      if (firstAudio) {
        F.playAudioClip(firstAudio);
      }
    } catch (err) {
      F.reportCoreFetchError("/v1/voice", err);
      F.play("error");
      F.say("No pude enviar la nota de voz a MEKA Core.", {
        forceExpand: Boolean(S.pet.autoExpandEvents),
        directToDock: true,
        dockTone: "error",
        dockBadge: "⚠️ Voz",
        pulseState: "error",
      });
    }
  }

  async function startCoreVoiceRecording() {
    S.voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
    ];
    let mimeType = "";
    if (typeof MediaRecorder.isTypeSupported === "function") {
      mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
    }
    S.voiceChunks = [];
    const recorder = mimeType ? new MediaRecorder(S.voiceStream, { mimeType }) : new MediaRecorder(S.voiceStream);
    S.voiceRecorder = recorder;
    S.voiceRecording = true;
    F.setMicVisualState(true);
    F.updateAgentDock("Grabando nota de voz… pulsa de nuevo el micrófono para enviar.", {
      tone: "working",
      badge: "🎙️ Grabando",
      animate: "update",
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        S.voiceChunks.push(ev.data);
      }
    };
    recorder.onerror = () => {
      F.releaseVoiceStream();
    };
    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || "audio/webm";
      const blob = new Blob(S.voiceChunks, { type: actualMime });
      S.voiceChunks = [];
      S.voiceRecorder = null;
      F.releaseVoiceStream();
      if (blob.size > 0) {
        F.uploadVoiceBlob(blob, actualMime);
      }
    };

    recorder.start();
    S.voiceMaxTimer = setTimeout(() => {
      if (S.voiceRecorder && S.voiceRecorder.state === "recording") {
        try { S.voiceRecorder.stop(); } catch (_) { F.releaseVoiceStream(); }
      }
    }, 25_000);
  }

  function initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return null;

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = "es-ES";

      recognition.onstart = () => {
        S.speechListening = true;
        F.setMicVisualState(true);
      };

      recognition.onend = () => {
        S.speechListening = false;
        F.setMicVisualState(false);
      };

      recognition.onerror = () => {
        S.speechListening = false;
        F.setMicVisualState(false);
      };

      recognition.onresult = (event) => {
        let transcript = "";
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          transcript += event.results[i][0].transcript;
        }
        const input = F.$("promptInput") || F.$("chatInput") || els.chatInput;
        if (input && transcript) {
          input.value = transcript;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.focus();
        }
      };

      return recognition;
    } catch (err) {
      console.warn("SpeechRecognition init error:", err);
      return null;
    }
  }

  async function toggleSpeechListening() {
    if (S.voiceRecording && S.voiceRecorder) {
      try {
        S.voiceRecorder.stop();
      } catch (_) {
        F.releaseVoiceStream();
      }
      return;
    }

    if (S.core.connected && navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder === "function") {
      try {
        await F.startCoreVoiceRecording();
        return;
      } catch {
        releaseVoiceStream();
      }
    }

    if (!S.speechRecognizer) {
      S.speechRecognizer = F.initSpeechRecognition();
    }
    if (!S.speechRecognizer) {
      F.say("Reconocimiento de voz no compatible o sin permiso de micrófono 🎙️", {
        directToDock: true,
        dockTone: "error",
        dockBadge: "🎙️ Micrófono",
        forceExpand: Boolean(S.pet.autoExpandEvents),
        pulseState: "error",
      });
      return;
    }

    if (S.speechListening) {
      try {
        S.speechRecognizer.stop();
      } catch (_) {}
    } else {
      try {
        S.speechRecognizer.start();
      } catch (err) {
        console.warn("SpeechRecognition start error:", err);
      }
    }
  }

  function setupMicrophone() {
    document.addEventListener("click", (event) => {
      const mic = event.target.closest("#promptMic");
      if (!mic) return;
      event.preventDefault();
      event.stopPropagation();
      F.toggleSpeechListening(mic);
    });
  }

  function handleBriefWheel(event) {
    const isOverPill =
      Boolean(event.target.closest("#skinBadge")) ||
      Boolean(event.target.closest("#stageTop")) ||
      Boolean(event.target.closest(".brief-viewport"));
    if (!isOverPill) return;

    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (Math.abs(delta) < 4) return;

    event.preventDefault();

    const now = performance.now();
    if (now - S.lastBriefWheelTime < C.BRIEF_WHEEL_COOLDOWN) return;
    S.lastBriefWheelTime = now;

    clearTimeout(S.briefPreviewTimer);

    if (delta > 0) {
      F.stepBrief(1);
    } else {
      F.stepBrief(-1);
    }
  }

  function setupBriefInteractions() {
    // 1. Wheel listener on #skinBadge y #stageTop con throttle de 350ms
    if (els.stageTop) {
      els.stageTop.addEventListener("wheel", F.handleBriefWheel, { passive: false });
    }
    if (els.skinBadge && els.skinBadge !== els.stageTop) {
      els.skinBadge.addEventListener("wheel", F.handleBriefWheel, { passive: false });
    }

    // 2. Click listener en #briefDots para cambiar directamente de tarjeta (compatibilidad si existe)
    if (els.briefDots) {
      els.briefDots.addEventListener("click", (event) => {
        event?.stopPropagation?.();
        const dot = event?.target?.closest?.("[data-brief-dot]");
        if (dot) {
          const target = dot.dataset?.briefDot || dot.getAttribute?.("data-brief-dot");
          if (target) {
            clearTimeout(S.briefPreviewTimer);
            F.pinUserBrief(target);
            F.setActiveBrief(target);
          }
        }
      });
    }

    // 3. Click listener en #stageNotifList para acciones de notificación (open / dismiss)
    if (els.stageNotifList) {
      els.stageNotifList.addEventListener("click", (event) => {
        const btn = event?.target?.closest?.("button[data-action]");
        if (!btn) return;
        event?.stopPropagation?.();
        const action = F.getAttrOrDataset(btn, "data-action");
        const id = Number(F.getAttrOrDataset(btn, "data-id"));
        if (id == null || isNaN(id)) return;
        if (action === "dismiss") {
          const cardEl = btn.closest?.(".notif-item") || null;
          if (btn.disabled || cardEl?.classList?.contains?.("is-dismissing")) return;
          F.dismissNotification(id, { cardEl });
        } else if (action === "open") {
          F.openNotification(id);
        }
      });
    }

    const agentStackRoot = els.agentMessageStack || F.$("agentMessageStack");
    if (agentStackRoot) {
      agentStackRoot.addEventListener("click", (event) => {
        const btn = event?.target?.closest?.("button[data-action='dismiss-hanna']");
        if (!btn) return;
        event?.stopPropagation?.();
        F.dismissHannaMessage(F.getAttrOrDataset(btn, "data-msg-id"));
      });
    }

    // 4. Click listener en botón de limpiar todas (#notifClearAllBtn)
    if (els.notifClearAllBtn) {
      els.notifClearAllBtn.addEventListener("click", (event) => {
        event?.stopPropagation?.();
        F.clearAllNotifications();
      });
    }

    // 5. Click listeners contextuales en las tarjetas de brief para desplegar la vista correspondiente
    if (els.briefAvatar) {
      els.briefAvatar.addEventListener("click", (event) => {
        try {
          event?.stopPropagation?.();
          clearTimeout(S.briefPreviewTimer);
          F.pinUserBrief("avatar");
          F.setActiveBrief("avatar");
          if (!S.notchExpanded) {
            F.setNotchExpanded(true, { view: "hero" });
          } else {
            F.setStageView("hero");
          }
        } catch (_) {}
      });
    }
    if (els.briefMedia) {
      els.briefMedia.addEventListener("click", (event) => {
        try {
          event?.stopPropagation?.();
          clearTimeout(S.briefPreviewTimer);
          F.pinUserBrief("media");
          F.setActiveBrief("media");
          if (!S.notchExpanded) {
            F.setNotchExpanded(true, { view: "media" });
          } else {
            F.setStageView("media");
          }
        } catch (_) {}
      });
    }
    if (els.briefNotif) {
      els.briefNotif.addEventListener("click", (event) => {
        try {
          event?.stopPropagation?.();
          clearTimeout(S.briefPreviewTimer);
          F.pinUserBrief("notif");
          F.setActiveBrief("notif");
          if (!S.notchExpanded) {
            F.setNotchExpanded(true, { view: "notifs" });
          } else {
            F.setStageView("notifs");
          }
        } catch (_) {}
      });
    }

    // 6. Navegación One UI 9 Stacked Cards (mensajes de avatar acoplados + notificaciones apiladas)
    F.bindStackedDeckNavigation(els.agentMessageStack || F.$("agentMessageStack"), {
      getCount: () => (S.pendingConfirmId ? 1 : S.hannaMessageHistory.length),
      getIndex: () => S.hannaActiveIndex,
      setIndex: (idx, dir) => F.setHannaMessageIndex(idx, dir),
    });
    F.bindStackedDeckNavigation(els.stageNotifList || F.$("stageNotifList"), {
      getCount: () => {
        const shown = F.getDisplayedNotifInbox();
        return !S.notifStackExpandedAll && shown.length > 1 ? shown.length : 0;
      },
      getIndex: () => S.notifStackIndex,
      setIndex: (idx, dir) => F.setNotifStackIndex(idx, dir),
    });

    const stackModeBtn = els.notifStackModeBtn || F.$("notifStackModeBtn");
    if (stackModeBtn) {
      stackModeBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        S.notifStackExpandedAll = !S.notifStackExpandedAll;
        F.renderNotifInbox();
      });
    }

    // 7. Recalcular marquees en resize de ventana
    window.addEventListener("resize", () => {
      F.updateAllMarquees();
    });

    // Render inicial de pilas de mensajes e inbox de notificaciones
    F.renderHannaMessageStacks();
    F.renderNotifInbox();

    // Estado inicial en brief avatar
    F.setActiveBrief("avatar", { animate: false });
  }

  Object.assign(F, { setMicVisualState, releaseVoiceStream, uploadVoiceBlob, startCoreVoiceRecording, initSpeechRecognition, toggleSpeechListening, setupMicrophone, handleBriefWheel, setupBriefInteractions });
})(typeof window !== "undefined" ? window : globalThis);
