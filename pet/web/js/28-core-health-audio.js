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

  function applyPendingConfirmationsData(data) {
    const list = Array.isArray(data?.pending) ? data.pending : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      F.logActivity("confirm.pending", `${item.id || "?"}: ${item.action || ""}`);
      F.handleEvent({ type: "agent.confirm", data: item });
    }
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
      applyPendingConfirmationsData(await res.json());
    } catch (err) {
      F.reportCoreFetchError("GET /v1/confirmations", err);
    }
  }

  function applyCoreHealthData(healthData, contractVersionOverride) {
    if (!healthData || typeof healthData !== "object") return;
    const contractVersion = contractVersionOverride || healthData.contract || "1.0";
    if (Object.prototype.hasOwnProperty.call(healthData, "brain_status")) {
      F.renderBrainStatus?.(healthData.brain_status);
    } else {
      F.renderBrainStatus?.(null);
    }
    if (!els.coreHealthInfo) return;
    const major = String(contractVersion).split(".")[0];
    if (major !== "1") {
      els.coreHealthInfo.textContent = `⚠️ Contrato incompatible: Core v${contractVersion} (se esperaba 1.x). Actualiza MEKA.`;
      els.coreHealthInfo.hidden = false;
      F.logActivity("contract.warn", `Versión mayor incompatible: ${contractVersion}`);
      return;
    }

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
    S.coreHealthBrain = String(brainSummary || "");

    els.coreHealthInfo.textContent = `Core v${healthData.version} · Contrato v${contractVersion} · ${healthData.persona || "MEKA"} · ${brainSummary}`;
    els.coreHealthInfo.hidden = false;
    F.logActivity("core.ready", `Contrato v${contractVersion} verificado`);
  }

  async function inspectCoreHealthAndContract(wsUrl, token = "") {
    if (!els.coreHealthInfo) return;
    try {
      const u = new URL(wsUrl);
      const httpProto = u.protocol === "wss:" ? "https:" : "http:";
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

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

      applyCoreHealthData(healthData, contractVersion);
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

  function applyDiagnosticsData({ runs, budget, proactive, merge = false } = {}) {
    if (!els.coreRunsSummary) return;
    const prev = merge && S.coreDiagnostics && typeof S.coreDiagnostics === "object" ? S.coreDiagnostics : {};
    const merged = {
      runs: runs !== undefined ? runs : (merge ? prev.runs : null),
      budget: budget !== undefined ? budget : (merge ? prev.budget : null),
      proactive: proactive !== undefined ? proactive : (merge ? prev.proactive : null),
    };
    S.coreDiagnostics = merged;
    const parts = [];
    if (merged.runs && typeof merged.runs === "object") {
      const summary = merged.runs.summary && typeof merged.runs.summary === "object" ? merged.runs.summary : {};
      const totalCalls = Object.values(summary).reduce((acc, s) => acc + (Number(s?.calls) || 0), 0);
      parts.push(`Últimos 7d: ${totalCalls} llamadas`);
    }
    if (merged.budget && typeof merged.budget === "object") {
      S.cloudBudget = { ...merged.budget, updatedAt: Date.now() };
      F.syncStatusPills?.();
      const spent = Number(merged.budget.spent_usd);
      const limit = Number(merged.budget.limit_usd);
      if (Number.isFinite(spent)) {
        const spentStr = spent > 0 && spent < 0.01 ? spent.toFixed(4) : spent.toFixed(2);
        const limitStr = Number.isFinite(limit) && limit > 0 ? `/$${limit.toFixed(2)}` : "";
        parts.push(`Mes: $${spentStr}${limitStr}`);
      }
    }
    if (merged.proactive && typeof merged.proactive === "object") {
      const statusTxt = merged.proactive.enabled === false
        ? "Pausado"
        : (merged.proactive.at_desk ? "Activo · en escritorio" : "Activo");
      const ctxFlags = [];
      if (typeof merged.proactive.context_mode === "string" && merged.proactive.context_mode && merged.proactive.context_mode !== "normal") {
        ctxFlags.push(merged.proactive.context_mode);
      }
      if (merged.proactive.locked === true) ctxFlags.push("bloqueado");
      const ctxSuffix = ctxFlags.length ? ` (${ctxFlags.join(", ")})` : "";
      parts.push(`Proactivo: ${statusTxt}${ctxSuffix}`);
    }
    if (parts.length > 0) {
      els.coreRunsSummary.textContent = parts.join(" · ");
      els.coreRunsSummary.hidden = false;
    } else {
      els.coreRunsSummary.hidden = true;
    }
  }

  async function fetchCoreDiagnosticsSummary(wsUrlOverride, tokenOverride, { only } = {}) {
    if (!els.coreRunsSummary) return;
    try {
      const targets = Array.isArray(only) && only.length > 0 ? new Set(only) : new Set(["runs", "budget", "proactive"]);
      const isPartial = Array.isArray(only) && only.length > 0;
      const specs = [
        ["runs", "/v1/runs?days=7&limit=5"],
        ["budget", "/v1/budget"],
        ["proactive", "/v1/proactive"],
      ].filter(([k]) => targets.has(k));
      if (!specs.length) return;
      const settled = await Promise.allSettled(
        specs.map(([, path]) => {
          const ep = F.coreHttpEndpoint(path, wsUrlOverride, tokenOverride);
          return fetch(ep.url, { headers: ep.headers });
        })
      );
      if (settled.some((r) => r.status === "fulfilled" && r.value.status === 401)) {
        F.handleCoreUnauthorized("Token inválido o ausente (401)");
        return;
      }
      const patch = { merge: isPartial };
      for (let i = 0; i < specs.length; i++) {
        const [key] = specs[i];
        const res = settled[i];
        patch[key] = res.status === "fulfilled" && res.value.ok ? await res.value.json() : null;
      }
      applyDiagnosticsData(patch);
    } catch (err) {
      if (!Array.isArray(only) || only.length === 0) els.coreRunsSummary.hidden = true;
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

  Object.assign(F, { setCoreStatus, handleCoreUnauthorized, applyPendingConfirmationsData, fetchPendingConfirmations, applyCoreHealthData, inspectCoreHealthAndContract, playAudioClip, applyDiagnosticsData, fetchCoreDiagnosticsSummary, resetCoreSession });
})(typeof window !== "undefined" ? window : globalThis);
