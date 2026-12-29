/* MEKA · Core Health, Contract, TTS Audio & Reset */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const C = M.cfg;
  const F = M.fn;
  const els = M.els;

  function setCoreStatus(text, connected = false) {
    const isAuthErr = !connected && Boolean(S.core?.authError);
    const effectiveText = isAuthErr && text !== "conectando…" ? (text || "Token inválido (401)") : text;
    S.core.offline = !connected && effectiveText !== "conectando…";
    const el = F.$("coreStatus");
    if (el) el.textContent = effectiveText;
    if (els.coreBadge) {
      els.coreBadge.dataset.connected = String(connected);
      els.coreBadge.dataset.authError = String(isAuthErr);
    }
    if (els.hudCoreText) {
      els.hudCoreText.textContent = connected
        ? "Core: Conectado"
        : (isAuthErr ? "Token inválido (401)" : "Core desconectado");
    }
    if (els.hudCoreDot) {
      els.hudCoreDot.style.background = connected ? "#30d158" : "#ff453a";
      els.hudCoreDot.style.boxShadow = connected ? "0 0 6px #30d158" : "0 0 6px #ff453a";
    }
    F.updateStageBadges();
    F.syncStatusPills?.();
  }

  function handleCoreUnauthorized(msg = "Token inválido o ausente (401)") {
    const detail = String(msg || "Token inválido o ausente (401)");
    if (S.core) {
      S.core.authError = true;
      S.core.authErrorMsg = detail;
      S.core.connected = false;
      S.core.offline = true;
      clearTimeout(S.core.timer);
      S.core.timer = null;
    }
    if (typeof F.setCoreAuthError === "function") F.setCoreAuthError(true, detail);
    else F.setCoreStatus("Token inválido (401)", false);
    if (els.coreHealthInfo) {
      els.coreHealthInfo.textContent = "🔑 Token inválido o ausente (401). Revisa el token en Ajustes.";
      els.coreHealthInfo.hidden = false;
    }
    F.logActivity?.("core.auth.error", detail);
  }

  async function fetchPendingConfirmations(rawUrl, token = "") {
    try {
      const u = new URL(rawUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${httpProto}//${u.host}/v1/confirmations`, { headers });
      if (res.status === 401) {
        F.handleCoreUnauthorized("Token inválido o ausente (401)");
        return;
      }
      if (!res.ok) {
        console.warn(`[MEKA] GET /v1/confirmations respondió HTTP ${res.status}`);
        return;
      }
      const data = await res.json();
      const list = Array.isArray(data.pending) ? data.pending : [];
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        F.logActivity("confirm.pending", `${item.id || "?"}: ${item.action || ""}`);
        F.handleEvent({ type: "agent.confirm", data: item });
      }
    } catch (err) {
      F.reportCoreFetchError("GET /v1/confirmations", err);
    }
  }

  async function inspectCoreHealthAndContract(wsUrl, token = "") {
    if (!els.coreHealthInfo) return;
    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      // 1. Consultar estado del núcleo (/v1/health)
      const healthRes = await fetch(`${httpProto}//${u.host}/v1/health`, { headers });
      if (healthRes.status === 401) {
        F.handleCoreUnauthorized("Token inválido o ausente (401)");
        return;
      }
      if (!healthRes.ok) {
        console.warn(`[MEKA] GET /v1/health respondió HTTP ${healthRes.status}`);
        return;
      }
      const healthData = await healthRes.json();

      // 2. Consultar contrato publicado (/v1/contract) y verificar compatibilidad
      let contractVersion = healthData.contract || "1.0";
      try {
        const contractRes = await fetch(`${httpProto}//${u.host}/v1/contract`);
        if (contractRes.ok) {
          const contractData = await contractRes.json();
          if (contractData.version) contractVersion = contractData.version;
        } else {
          console.warn(`[MEKA] GET /v1/contract respondió HTTP ${contractRes.status}`);
        }
      } catch (err) {
        console.warn("[MEKA] Error al consultar /v1/contract:", err);
      }

      const major = String(contractVersion).split(".")[0];
      if (major !== "1") {
        els.coreHealthInfo.textContent = `⚠️ Contrato incompatible: Core v${contractVersion} (se esperaba 1.x). Actualiza MEKA.`;
        els.coreHealthInfo.hidden = false;
        F.logActivity("contract.warn", `Versión mayor incompatible: ${contractVersion}`);
        return;
      }

      // Sincronizar personaje activo de MEKA Core con los avatares disponibles
      const activePersona = healthData.persona;
      const personaSkinMap = { dva: "hana", hana: "hana", "2b": "2b", kiriko: "kiriko", marin: "marin", yotsuba: "yotsuba" };
      if (activePersona && personaSkinMap[activePersona] && C.CATALOG.skins[personaSkinMap[activePersona]]) {
        const candidate = personaSkinMap[activePersona];
        if (!C.params.get("skin") && S.pet.skin !== candidate && !localStorage.getItem(C.STORAGE_KEY)) {
          F.setSkin(candidate);
        }
      }

      const brainSummary = typeof healthData.brain === "object"
        ? (healthData.brain.model || "Local")
        : (healthData.brain || "Local");

      els.coreHealthInfo.textContent = `Core v${healthData.version} · Contrato v${contractVersion} · ${healthData.persona || "MEKA"} · ${brainSummary}`;
      els.coreHealthInfo.hidden = false;
      F.logActivity("core.ready", `Contrato v${contractVersion} verificado`);
    } catch (err) {
      els.coreHealthInfo.hidden = true;
      F.reportCoreFetchError("GET /v1/health", err);
    }
  }

  async function playAudioClip(audioId) {
    if (!audioId) return;
    try {
      const ep = F.coreHttpEndpoint(`/v1/audio/${encodeURIComponent(String(audioId))}`);
      const res = await fetch(ep.url, { headers: ep.headers });
      if (res.status === 401) {
        F.handleCoreUnauthorized("Token inválido o ausente (401)");
        return;
      }
      if (!res.ok) return;
      const blob = await res.blob();
      if (S.activeTtsAudio) {
        try { S.activeTtsAudio.pause(); } catch (_) {}
      }
      if (S.activeTtsObjectUrl) {
        URL.revokeObjectURL(S.activeTtsObjectUrl);
        S.activeTtsObjectUrl = null;
      }
      const clipUrl = URL.createObjectURL(blob);
      S.activeTtsObjectUrl = clipUrl;
      const audio = new Audio(clipUrl);
      S.activeTtsAudio = audio;
      const cleanup = () => {
        if (S.activeTtsObjectUrl === clipUrl) {
          URL.revokeObjectURL(clipUrl);
          S.activeTtsObjectUrl = null;
        }
      };
      audio.addEventListener("ended", cleanup, { once: true });
      audio.addEventListener("error", cleanup, { once: true });
      await audio.play().catch((err) => {
        console.warn("[MEKA] Audio autoplay/playback bloqueado:", err);
      });
    } catch (err) {
      console.warn("[MEKA] Audio playback opcional falló:", err);
    }
  }

  async function fetchCoreDiagnosticsSummary(wsUrlOverride, tokenOverride) {
    if (!els.coreRunsSummary) return;
    try {
      const runsEp = F.coreHttpEndpoint("/v1/runs?days=7&limit=5", wsUrlOverride, tokenOverride);
      const budgetEp = F.coreHttpEndpoint("/v1/budget", wsUrlOverride, tokenOverride);
      const proactiveEp = F.coreHttpEndpoint("/v1/proactive", wsUrlOverride, tokenOverride);
      const [runsRes, budgetRes, proRes] = await Promise.allSettled([
        fetch(runsEp.url, { headers: runsEp.headers }),
        fetch(budgetEp.url, { headers: budgetEp.headers }),
        fetch(proactiveEp.url, { headers: proactiveEp.headers }),
      ]);

      if (
        (runsRes.status === "fulfilled" && runsRes.value.status === 401) ||
        (budgetRes.status === "fulfilled" && budgetRes.value.status === 401) ||
        (proRes.status === "fulfilled" && proRes.value.status === 401)
      ) {
        F.handleCoreUnauthorized("Token inválido o ausente (401)");
        return;
      }

      const parts = [];
      if (runsRes.status === "fulfilled" && runsRes.value.ok) {
        const runsData = await runsRes.value.json();
        const summary = runsData?.summary && typeof runsData.summary === "object" ? runsData.summary : {};
        const totalCalls = Object.values(summary).reduce(
          (acc, s) => acc + (Number(s?.calls) || 0),
          0
        );
        parts.push(`Últimos 7d: ${totalCalls} llamadas`);
      }
      if (budgetRes.status === "fulfilled" && budgetRes.value.ok) {
        const budgetData = await budgetRes.value.json();
        if (budgetData && typeof budgetData === "object") {
          S.cloudBudget = { ...budgetData, updatedAt: Date.now() };
          F.syncStatusPills?.();
          const spent = Number(budgetData.spent_usd);
          const limit = Number(budgetData.limit_usd);
          if (Number.isFinite(spent)) {
            const spentStr = spent > 0 && spent < 0.01 ? spent.toFixed(4) : spent.toFixed(2);
            const limitStr = Number.isFinite(limit) && limit > 0 ? `/$${limit.toFixed(2)}` : "";
            parts.push(`Mes: $${spentStr}${limitStr}`);
          }
        }
      }
      if (proRes.status === "fulfilled" && proRes.value.ok) {
        const proData = await proRes.value.json();
        const statusTxt = proData.enabled === false
          ? "Pausado"
          : (proData.at_desk ? "Activo · en escritorio" : "Activo");
        parts.push(`Proactivo: ${statusTxt}`);
      }

      if (parts.length > 0) {
        els.coreRunsSummary.textContent = parts.join(" · ");
        els.coreRunsSummary.hidden = false;
      } else {
        els.coreRunsSummary.hidden = true;
      }
    } catch (err) {
      els.coreRunsSummary.hidden = true;
      F.reportCoreFetchError("/v1/runs /v1/budget /v1/proactive", err);
    }
  }

  async function resetCoreSession() {
    if (!S.core.connected) {
      F.updateAgentDock("Conecta MEKA Core primero para reiniciar la sesión.", {
        tone: "error",
        badge: "⚠️ Sin conexión",
        animate: "update",
      });
      return;
    }
    try {
      const ep = F.coreHttpEndpoint("/v1/sessions/ws%3Apet/reset");
      const res = await fetch(ep.url, { method: "POST", headers: ep.headers });
      if (res.status === 401) {
        F.handleCoreUnauthorized("Token inválido o ausente (401)");
        F.updateAgentDock("Token inválido o ausente (401). Revisa el token en Ajustes.", {
          tone: "error",
          badge: "🔑 Error token",
          animate: "update",
        });
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      F.logActivity("session.reset", "ws:pet reiniciada");
      F.updateAgentDock("Memoria de esta sesión reiniciada.", {
        tone: "idle",
        badge: "🧹 Sesión limpia",
        animate: "update",
      });
      if (els.coreRunsSummary) {
        els.coreRunsSummary.textContent = "Sesión ws:pet reiniciada correctamente.";
        els.coreRunsSummary.hidden = false;
      }
      setTimeout(() => F.fetchCoreDiagnosticsSummary(), 600);
    } catch (err) {
      console.warn("[MEKA] Error en POST /v1/sessions/ws:pet/reset:", err);
      F.updateAgentDock("No pude reiniciar la sesión en MEKA Core.", {
        tone: "error",
        badge: "⚠️ Error",
        animate: "update",
      });
    }
  }

  Object.assign(F, { setCoreStatus, handleCoreUnauthorized, fetchPendingConfirmations, inspectCoreHealthAndContract, playAudioClip, fetchCoreDiagnosticsSummary, resetCoreSession });
})(typeof window !== "undefined" ? window : globalThis);
