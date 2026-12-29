/* MEKA · Core Diagnostics UI: Backup Status, Brain Status & Clients (Contrato 1.21) */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const F = M.fn;
  const els = M.els;

  const BRAIN_PROBLEM_LABELS = {
    arrancando: "El cerebro local está arrancando…",
    no_instalado: "Cerebro local no instalado.",
    fallo: "El cerebro local tuvo un fallo.",
    sin_comprobar: "Estado del cerebro aún sin comprobar.",
  };

  function formatBackupTimestamp(tsSec) {
    const num = Number(tsSec);
    if (!Number.isFinite(num) || num <= 0) return "sin copias aún";
    const diffSec = Math.max(0, Math.floor(Date.now() / 1000 - num));
    if (diffSec < 120) return "hace un momento";
    if (diffSec < 3600) return `hace ${Math.floor(diffSec / 60)} min`;
    if (diffSec < 86400) return `hace ${Math.floor(diffSec / 3600)} h`;
    const days = Math.floor(diffSec / 86400);
    return days === 1 ? "hace 1 día" : `hace ${days} días`;
  }

  function formatUsdShort(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return "$0.00";
    if (num > 0 && num < 0.01) return `$${num.toFixed(4)}`;
    return `$${num.toFixed(2)}`;
  }

  function renderBrainStatus(brainStatus) {
    const el = els.coreBrainStatus || F.$("coreBrainStatus");
    if (!el) return;
    if (!brainStatus || typeof brainStatus !== "object") {
      S.coreBrainStatus = null;
      el.hidden = true;
      el.textContent = "";
      delete el.dataset.tone;
      return;
    }
    S.coreBrainStatus = brainStatus;
    const ready = Boolean(brainStatus.ready);
    const problem = typeof brainStatus.problem === "string" ? brainStatus.problem.trim() : "";
    const detail = typeof brainStatus.detail === "string" ? brainStatus.detail.trim() : "";

    let text = "";
    let tone = "ok";
    if (ready && !problem && !brainStatus.cloud_paused) {
      text = detail || "Cerebro listo para responder.";
      tone = "ok";
    } else {
      const parts = [];
      if (detail) parts.push(detail);
      else if (problem) parts.push(BRAIN_PROBLEM_LABELS[problem] || `Estado del cerebro: ${problem}`);
      else parts.push("Cerebro no disponible por ahora.");
      if (brainStatus.cloud_paused) parts.push("Nube pausada (responde local).");
      text = parts.join(" · ");
      tone = problem === "fallo" || problem === "no_instalado" ? "error" : "warn";
    }
    el.textContent = text;
    el.dataset.tone = tone;
    el.hidden = false;
  }

  function renderBackupStatus(data) {
    const box = els.coreBackupBox || F.$("coreBackupBox");
    const localEl = els.coreBackupLocal || F.$("coreBackupLocal");
    const cloudEl = els.coreBackupCloud || F.$("coreBackupCloud");
    if (!box) return;
    if (!data || typeof data !== "object") {
      S.backupStatus = null;
      box.hidden = true;
      return;
    }
    S.backupStatus = data;

    if (data.enabled === false) {
      if (localEl) {
        localEl.textContent = "Copias de seguridad desactivadas.";
        localEl.dataset.tone = "muted";
      }
      if (cloudEl) {
        cloudEl.textContent = "";
        cloudEl.hidden = true;
      }
      box.hidden = false;
      return;
    }

    const loc = data.local && typeof data.local === "object" ? data.local : {};
    const locCount = Number.isFinite(Number(loc.count)) ? Number(loc.count) : 0;
    const locWhen = formatBackupTimestamp(loc.last_ts);
    const locParts = [`Local: ${locWhen}`];
    if (locCount > 0) locParts.push(`${locCount} ${locCount === 1 ? "copia" : "copias"}`);
    if (loc.stale) locParts.push("desactualizada");
    if (localEl) {
      localEl.textContent = locParts.join(" · ");
      localEl.dataset.tone = loc.stale ? "warn" : (loc.last_ts ? "ok" : "muted");
      localEl.hidden = false;
    }

    const cld = data.cloud && typeof data.cloud === "object" ? data.cloud : null;
    if (cloudEl) {
      if (!cld || !cld.configured) {
        cloudEl.textContent = "Nube: no configurada (solo copia local).";
        cloudEl.dataset.tone = "muted";
      } else if (cld.key_ready === false) {
        cloudEl.textContent = "Nube: falta clave de cifrado (crea la frase con scripts/copia.py clave).";
        cloudEl.dataset.tone = "warn";
      } else if (cld.available === false) {
        const errCode = cld.last_error ? ` (${String(cld.last_error)})` : "";
        cloudEl.textContent = `Nube: carpeta no disponible${errCode}.`;
        cloudEl.dataset.tone = "error";
      } else {
        const cldCount = Number.isFinite(Number(cld.count)) ? Number(cld.count) : 0;
        const cldWhen = formatBackupTimestamp(cld.last_ts);
        const cldParts = [`Nube: ${cldWhen}`];
        if (cldCount > 0) cldParts.push(`${cldCount} ${cldCount === 1 ? "copia" : "copias"}`);
        if (cld.stale) cldParts.push("desactualizada");
        if (cld.last_error) cldParts.push(`error: ${String(cld.last_error)}`);
        cloudEl.textContent = cldParts.join(" · ");
        cloudEl.dataset.tone = cld.last_error ? "error" : (cld.stale ? "warn" : "ok");
      }
      cloudEl.hidden = false;
    }
    box.hidden = false;
  }

  function handleBackupStatusEvent(d = {}) {
    const payload = d && typeof d === "object" ? d : {};
    const state = String(payload.state || payload.status || "ok").trim().toLowerCase();
    const target = String(payload.target || "local").trim().toLowerCase();
    const rawMsg = typeof payload.message === "string" ? payload.message.trim() : "";
    const days = Number(payload.days_since);
    S.lastBackupEvent = { state, target, days_since: Number.isFinite(days) ? days : null, message: rawMsg, at: Date.now() };
    F.logActivity?.("backup.status", `${target}:${state}`);

    const isOk = state === "ok";
    const targetLabel = target === "cloud" ? "nube" : "local";
    const fallbackMsg = isOk
      ? `Copia de seguridad (${targetLabel}) al día.`
      : `Aviso de copia de seguridad (${targetLabel}): ${state}.`;
    const visibleMsg = rawMsg || fallbackMsg;

    const badge = isOk ? "💾 Copia de seguridad" : "⚠️ Copia de seguridad";
    const tone = isOk ? "idle" : "error";
    const mood = isOk ? "happy" : "dizzy";

    if (!isOk || rawMsg) {
      F.showProactiveAlert?.({
        kind: "backup",
        taskId: null,
        title: visibleMsg,
        kicker: badge,
        icon: isOk ? "💾" : "⚠️",
        showTaskActions: false,
        mood,
        skipPulse: true,
      });
      F.say?.(visibleMsg, {
        duration: 7500,
        forceExpand: Boolean(S.pet?.autoExpandEvents),
        directToDock: true,
        dockTone: tone,
        dockBadge: badge,
        pulseState: mood,
        pulseText: visibleMsg,
      });
      if (!isOk) F.announceLive?.(visibleMsg, "polite");
    }
  }

  function renderCoreClients(data) {
    const box = els.coreClientsBox || F.$("coreClientsBox");
    const listEl = els.coreClientsList || F.$("coreClientsList");
    if (!box || !listEl) return;
    if (!data || !Array.isArray(data.clients)) {
      S.coreClients = null;
      box.hidden = true;
      listEl.replaceChildren();
      return;
    }
    S.coreClients = data.clients;
    listEl.replaceChildren();
    if (data.clients.length === 0) {
      const empty = document.createElement("p");
      empty.className = "core-diag-line";
      empty.dataset.tone = "muted";
      empty.textContent = "Sin clientes externos registrados.";
      listEl.appendChild(empty);
      box.hidden = false;
      return;
    }
    for (const cli of data.clients) {
      if (!cli || typeof cli !== "object") continue;
      const row = document.createElement("div");
      row.className = "core-client-item";

      const head = document.createElement("div");
      head.className = "core-client-item__head";
      const nameEl = document.createElement("strong");
      nameEl.className = "core-client-item__name";
      nameEl.textContent = String(cli.name || "cliente");
      const statusEl = document.createElement("span");
      statusEl.className = "core-client-item__status";
      statusEl.dataset.active = String(Boolean(cli.active));
      statusEl.textContent = cli.active ? "Activo" : "Revocado";
      head.append(nameEl, statusEl);

      const meta = document.createElement("span");
      meta.className = "core-client-item__meta";
      const scopes = Array.isArray(cli.scopes) ? cli.scopes.filter(Boolean) : [];
      const scopeTxt = scopes.length ? scopes.join(", ") : "sin permisos";
      const spentTxt = formatUsdShort(cli.spent_usd ?? 0);
      const capTxt = cli.cloud_cap_usd == null ? "sin tope" : `tope ${formatUsdShort(cli.cloud_cap_usd)}`;
      meta.textContent = `${spentTxt} (${capTxt}) · ${scopeTxt}`;

      row.append(head, meta);
      listEl.appendChild(row);
    }
    box.hidden = false;
  }

  async function fetchBackupStatus(wsUrlOverride, tokenOverride) {
    try {
      const ep = F.coreHttpEndpoint?.("/v1/backup/status", wsUrlOverride, tokenOverride);
      if (!ep) return null;
      const res = await fetch(ep.url, { headers: ep.headers, cache: "no-store" });
      if (res.status === 401) {
        F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        return null;
      }
      if (res.status === 404) {
        renderBackupStatus(null);
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      renderBackupStatus(data);
      return data;
    } catch (err) {
      F.reportCoreFetchError?.("GET /v1/backup/status", err);
      return null;
    }
  }

  async function fetchCoreClients(wsUrlOverride, tokenOverride) {
    try {
      const ep = F.coreHttpEndpoint?.("/v1/clients", wsUrlOverride, tokenOverride);
      if (!ep) return null;
      const res = await fetch(ep.url, { headers: ep.headers, cache: "no-store" });
      if (res.status === 401) {
        F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        return null;
      }
      if (res.status === 404) {
        renderCoreClients(null);
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      renderCoreClients(data);
      return data;
    } catch (err) {
      F.reportCoreFetchError?.("GET /v1/clients", err);
      return null;
    }
  }

  function refreshSettingsDiagnostics() {
    if (!S.core?.connected) return;
    F.fetchCoreDiagnosticsSummary?.();
    F.inspectCoreHealthAndContract?.(S.core.url, S.core.token);
    void fetchBackupStatus();
    void fetchCoreClients();
  }

  Object.assign(F, {
    renderBrainStatus,
    renderBackupStatus,
    handleBackupStatusEvent,
    renderCoreClients,
    fetchBackupStatus,
    fetchCoreClients,
    refreshSettingsDiagnostics,
  });
})(typeof window !== "undefined" ? window : globalThis);
