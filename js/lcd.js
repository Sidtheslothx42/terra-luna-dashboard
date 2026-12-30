// LCD client: read-only chain queries with endpoint fallback, timeouts and gov v1 / v1beta1 handling.
// No signing, no transactions. A future wallet layer can sit beside this module.
(function (root) {
  "use strict";

  async function fetchJson(url, timeoutMs, headers) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 15000) : null;
    try {
      const res = await fetch(url, { signal: ctrl ? ctrl.signal : undefined, headers: Object.assign({ Accept: "application/json" }, headers || {}) });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) {}
      if (!res.ok) {
        const err = new Error("HTTP " + res.status + (json && json.message ? " " + json.message : ""));
        err.status = res.status;
        err.body = json;
        throw err;
      }
      if (!json) throw new Error("Bad JSON");
      return json;
    } finally {
      if (t) clearTimeout(t);
    }
  }

  function client(chainKey) {
    const cfg = root.TG_CONFIG.chains[chainKey];
    const state = { active: null, lastErrors: [], govVersion: null };

    async function get(path, opts) {
      opts = opts || {};
      const lcds = cfg.lcds.slice();
      if (state.active) lcds.sort((a, b) => (a === state.active ? -1 : b === state.active ? 1 : 0));
      const errors = [];
      let lastErr = null;
      for (const base of lcds) {
        try {
          const json = await fetchJson(base + path, opts.timeoutMs, opts.headers);
          state.active = base;
          return json;
        } catch (e) {
          lastErr = e;
          errors.push(base.replace("https://", "") + ": " + (e && e.message ? e.message : e));
          // A 4xx/5xx application error (e.g. "not found") is the same on every node; don't retry unless it's a gateway error.
          if (e && e.status && e.status < 500 && e.status !== 429 && !opts.retryClientErrors) break;
        }
      }
      state.lastErrors = errors;
      const err = new Error("All LCD endpoints failed for " + path + " (" + errors.join("; ") + ")");
      err.cause = lastErr;
      err.status = lastErr && lastErr.status;
      throw err;
    }

    // Gov query that prefers v1 and falls back to v1beta1 (older nodes).
    // v1beta1 cannot serialise proposals with several messages, so v1 is always tried first.
    async function gov(suffixV1, suffixBeta) {
      if (state.govVersion !== "v1beta1") {
        try {
          const j = await get("/cosmos/gov/v1/" + suffixV1);
          state.govVersion = "v1";
          return { version: "v1", json: j };
        } catch (e) {
          if (!(e.status === 501 || e.status === 404 || e.status === 400 || e.status === 405)) throw e;
        }
      }
      const j = await get("/cosmos/gov/v1beta1/" + (suffixBeta || suffixV1));
      state.govVersion = "v1beta1";
      return { version: "v1beta1", json: j };
    }

    async function pages(path, key, limit) {
      const out = [];
      let next = null;
      for (let i = 0; i < 50; i++) {
        const sep = path.includes("?") ? "&" : "?";
        const j = await get(path + sep + "pagination.limit=" + (limit || 500) + (next ? "&pagination.key=" + encodeURIComponent(next) : ""));
        out.push.apply(out, j[key] || []);
        next = j.pagination && j.pagination.next_key;
        if (!next) break;
      }
      return out;
    }

    return { cfg, state, get, gov, pages };
  }

  const api = { client, fetchJson };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TG_LCD = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
