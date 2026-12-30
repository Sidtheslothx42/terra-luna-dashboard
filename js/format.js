// Formatting helpers. Every displayed time is UTC.
(function (root) {
  "use strict";
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (n) => String(n).padStart(2, "0");
  function utc(iso, opts) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return "—";
    const base = pad(d.getUTCDate()) + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear();
    if (opts && opts.dateOnly) return base;
    return base + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + (opts && opts.seconds ? ":" + pad(d.getUTCSeconds()) : "") + " UTC";
  }
  function monthLabel(ym) { const [y, m] = ym.split("-"); return MON[Number(m) - 1] + " " + y.slice(2); }
  function countdown(ms) {
    if (ms == null || !isFinite(ms)) return "—";
    const past = ms < 0;
    let s = Math.floor(Math.abs(ms) / 1000);
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60);
    let out;
    if (d > 0) out = d + "d " + h + "h";
    else if (h > 0) out = h + "h " + m + "m";
    else out = m + "m";
    return past ? out + " ago" : out + " left";
  }
  function ago(iso, now) {
    if (!iso) return "—";
    return countdown(Date.parse(iso) - (now || Date.now()));
  }
  function pct(x, digits) {
    if (x == null || !isFinite(x)) return "—";
    return (x * 100).toFixed(digits == null ? 1 : digits) + "%";
  }
  function tokens(uluna, digits) {
    const v = Number(uluna) / 1e6;
    if (!isFinite(v)) return "—";
    if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2) + "B";
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return v.toFixed(digits == null ? 0 : digits);
  }
  function num(v, d) { return Number(v).toLocaleString("en-US", { maximumFractionDigits: d == null ? 0 : d }); }
  function usd(v) {
    if (v == null || !isFinite(v)) return "—";
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + v.toFixed(v < 1 ? 4 : 2);
  }
  function shortAddr(a) { if (!a) return "—"; return a.length > 16 ? a.slice(0, 9) + "…" + a.slice(-5) : a; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function duration(sec) {
    if (!sec) return "—";
    const d = sec / 86400;
    if (d >= 1) return (Math.round(d * 10) / 10) + " days";
    return Math.round(sec / 3600) + " h";
  }
  const api = { utc, monthLabel, countdown, ago, pct, tokens, num, usd, shortAddr, esc, duration };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TG_FMT = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
