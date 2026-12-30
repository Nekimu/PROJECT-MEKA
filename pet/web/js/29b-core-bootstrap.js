/* MEKA · Core Contract 1.22 Bootstrap Reconnect & Privacy-Safe client.context */
(function (root) {
  "use strict";
  const M = (root.MEKA_APP = root.MEKA_APP || { state: {}, els: {}, fn: {}, cfg: {} });
  const S = M.state;
  const F = M.fn;

  const VALID_CONTEXT_MODES = new Set(["normal", "coding", "gaming", "meeting", "media_fullscreen"]);

  function normalizeClientContextMode(rawMode) {
    const mode = String(rawMode || "normal").trim().toLowerCase();
    return VALID_CONTEXT_MODES.has(mode) ? mode : "normal";
  }

  function syncClientContextToCore({ force = false } = {}) {
    if (!S.core?.connected || typeof F.sendClientContext !== "function") return false;
    const mode = normalizeClientContextMode(S.activeWindowsContext);
    const locked = Boolean(S.desktopSessionLocked);
    const prev = S.lastSentClientContext;
    if (!force && prev && prev.mode === mode && prev.locked === locked) {
      return false;
    }
    // Privacidad estricta (T-126): solo `mode` y `locked`, nunca títulos de ventana ni procesos
    const payload = { mode, locked };
    const sent = Boolean(F.sendClientContext(payload));
    if (sent) {
      S.lastSentClientContext = { mode, locked };
      F.logActivity?.("client.context", `mode=${mode} locked=${locked}`);
    }
    return sent;
  }

  function runLegacyCoreHydration(wsUrl, token) {
    F.inspectCoreHealthAndContract?.(wsUrl, token);
    F.fetchCoreDiagnosticsSummary?.(wsUrl, token);
    F.fetchPendingConfirmations?.(wsUrl, token);
    F.fetchSystemSnapshot?.(wsUrl, token, { silent: false });
    F.fetchFocusStatus?.(wsUrl, token);
    F.fetchPendingTasks?.(wsUrl, token);
    void F.fetchCloudBudget?.();
    void F.syncSessionPrivacy?.();
  }

  async function hasPendingLocalTaskChanges() {
    const tombstones = F.loadTaskTombstones?.();
    if (tombstones && typeof tombstones === "object" && Object.keys(tombstones).length > 0) {
      return true;
    }
    if (typeof F.loadPendingTasksFromLocalStore === "function") {
      const localItems = await F.loadPendingTasksFromLocalStore();
      if (
        Array.isArray(localItems) &&
        localItems.some((it) => it && !it.synced_core && !it.syncRejected && !(Number(it.id) > 0))
      ) {
        return true;
      }
    }
    return false;
  }

  async function hydrateFailedBootstrapParts(data, errors, wsUrl, token) {
    const has = (k) => Object.prototype.hasOwnProperty.call(data, k) && !errors[k];
    if (!has("health")) {
      void F.inspectCoreHealthAndContract?.(wsUrl, token);
    }
    if (!has("focus")) {
      void F.fetchFocusStatus?.(wsUrl, token);
    }
    if (!has("system")) {
      void F.fetchSystemSnapshot?.(wsUrl, token, { silent: false, includeNotifications: !has("notifications") });
    } else if (!has("notifications")) {
      void F.refreshNotificationsFromCore?.();
    }
    if (!has("confirmations")) {
      void F.fetchPendingConfirmations?.(wsUrl, token);
    }
    const missingDiag = ["runs", "budget", "proactive"].filter((k) => !has(k));
    if (missingDiag.length > 0) {
      void F.fetchCoreDiagnosticsSummary?.(wsUrl, token, { only: missingDiag });
    }
    if (!has("session")) {
      void F.syncSessionPrivacy?.();
    }
    if (!has("tasks")) {
      void F.fetchPendingTasks?.(wsUrl, token);
    }
    if (!has("backup") && errors.backup) {
      void F.fetchBackupStatus?.(wsUrl, token);
    }
  }

  async function bootstrapCoreOnOpen(wsUrl, token = "") {
    try {
      const ep = F.coreHttpEndpoint?.("/v1/bootstrap?session=ws%3Apet", wsUrl, token);
      if (!ep) {
        runLegacyCoreHydration(wsUrl, token);
        return { ok: false, fallback: true };
      }
      const res = await fetch(ep.url, { headers: ep.headers, cache: "no-store" });
      if (res.status === 401) {
        F.handleCoreUnauthorized?.("Token inválido o ausente (401)");
        return { ok: false, status: 401 };
      }
      if (res.status === 404 || !res.ok) {
        runLegacyCoreHydration(wsUrl, token);
        return { ok: false, status: res.status, fallback: true };
      }
      const data = await res.json();
      if (!data || typeof data !== "object") {
        runLegacyCoreHydration(wsUrl, token);
        return { ok: false, fallback: true };
      }
      const errors = data.errors && typeof data.errors === "object" ? data.errors : {};
      const has = (k) => Object.prototype.hasOwnProperty.call(data, k) && !errors[k];

      if (has("health")) {
        F.applyCoreHealthData?.(data.health, data.contract_version || data.health?.contract);
      }
      if (has("focus")) {
        F.applyFocusSnapshot?.(data.focus);
      }
      if (has("system")) {
        S.lastSystemSnapshotAt = Date.now();
        F.applySystemSnapshotData?.(data.system, { silent: false });
      }
      if (has("notifications")) {
        F.applyNotificationsSnapshotData?.(data.notifications, { silent: false });
      }
      if (has("confirmations")) {
        F.applyPendingConfirmationsData?.(data.confirmations);
      }
      if (has("runs") || has("budget") || has("proactive")) {
        F.applyDiagnosticsData?.({
          runs: has("runs") ? data.runs : null,
          budget: has("budget") ? data.budget : null,
          proactive: has("proactive") ? data.proactive : null,
        });
      }
      if (has("session")) {
        F.applySessionPrivacyData?.(data.session);
      }
      if (has("tasks")) {
        if (await hasPendingLocalTaskChanges()) {
          await F.fetchPendingTasks?.(wsUrl, token);
        } else {
          await F.applyTasksSnapshotData?.(data.tasks);
        }
      }
      if (has("backup")) {
        F.renderBackupStatus?.(data.backup);
      }

      void hydrateFailedBootstrapParts(data, errors, wsUrl, token);
      return { ok: true, errors };
    } catch (err) {
      F.reportCoreFetchError?.("GET /v1/bootstrap", err);
      runLegacyCoreHydration(wsUrl, token);
      return { ok: false, fallback: true };
    }
  }

  Object.assign(F, {
    normalizeClientContextMode,
    syncClientContextToCore,
    hasPendingLocalTaskChanges,
    bootstrapCoreOnOpen,
    runLegacyCoreHydration,
  });
})(typeof window !== "undefined" ? window : globalThis);
