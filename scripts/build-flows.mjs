// Builds data/flows.json:
//  - unbonding wave: every unbonding entry across all validators, bucketed by UTC completion day (next 21 days)
//  - redelegations and undelegations from tx search (MsgBeginRedelegate / MsgUndelegate), last 7+ days
//  - net redelegation stake per validator over 24h and 7d
//  - self-delegation per bonded validator (for the staking helper)
//  - validator status memory (data/validator-state.json) used for jailed / dropped-out alerts
// Read-only public queries. Run: node scripts/build-flows.mjs
import fs from "fs";

const LCDS = ["https://terra-rest.publicnode.com", "https://terra-lcd.publicnode.com", "https://terra2-api.meshrpc.com"];
const dataDir = new URL("../data/", import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, timeoutMs = 40000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    if (!res.ok || !json) { const e = new Error("HTTP " + res.status); e.status = res.status; throw e; }
    return json;
  } finally { clearTimeout(t); }
}
async function lcd(path) {
  let last;
  for (const base of LCDS) {
    for (let i = 0; i < 2; i++) {
      try { return await getJson(base + path); } catch (e) { last = e; if (e.status && e.status < 500 && e.status !== 429) break; await sleep(700); }
    }
  }
  throw last;
}
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
function readJson(name, fallback) { try { return JSON.parse(fs.readFileSync(new URL(name, dataDir), "utf8")); } catch (e) { return fallback; } }
const luna = (u) => Number(u) / 1e6;
const dayKey = (iso) => new Date(iso).toISOString().slice(0, 10);

const B32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function bech32Decode(str) {
  str = str.toLowerCase(); const pos = str.lastIndexOf("1");
  const data = []; for (const c of str.slice(pos + 1)) data.push(B32.indexOf(c));
  return { hrp: str.slice(0, pos), data: data.slice(0, -6) };
}
function polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) { const b = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i]; }
  return chk;
}
function bech32Encode(hrp, data) {
  const exp = []; for (const c of hrp) exp.push(c.charCodeAt(0) >> 5); exp.push(0); for (const c of hrp) exp.push(c.charCodeAt(0) & 31);
  const mod = polymod(exp.concat(data, [0, 0, 0, 0, 0, 0])) ^ 1;
  const chk = []; for (let i = 0; i < 6; i++) chk.push((mod >> (5 * (5 - i))) & 31);
  return hrp + "1" + data.concat(chk).map((d) => B32[d]).join("");
}
function valoperToAccount(v) { return bech32Encode("terra", bech32Decode(v).data); }

async function txSearch(action, sinceMs, maxPages) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const q = encodeURIComponent("message.action='" + action + "'");
    let d;
    try { d = await lcd("/cosmos/tx/v1beta1/txs?query=" + q + "&order_by=ORDER_BY_DESC&pagination.limit=100&page=" + page); }
    catch (e) { console.warn("tx search failed", action, page, e.message); break; }
    const rs = d.tx_responses || [];
    out.push(...rs);
    if (rs.length < 100) break;
    if (Date.parse(rs[rs.length - 1].timestamp) < sinceMs) break;
  }
  return out;
}
function attr(ev, k) { const a = (ev.attributes || []).find((x) => x.key === k); return a ? a.value : null; }
function amountLuna(s) { if (!s) return 0; const m = String(s).match(/^([0-9.]+)uluna$/); return m ? luna(m[1]) : 0; }

async function main() {
  const now = Date.now();
  const vals = [];
  {
    let key = null;
    for (let i = 0; i < 10; i++) {
      const d = await lcd("/cosmos/staking/v1beta1/validators?pagination.limit=500" + (key ? "&pagination.key=" + encodeURIComponent(key) : ""));
      vals.push(...d.validators);
      key = d.pagination && d.pagination.next_key;
      if (!key) break;
    }
  }
  const names = {};
  for (const v of vals) names[v.operator_address] = (v.description && v.description.moniker || "").trim();

  // ---- unbonding wave ----
  const today = new Date(now).toISOString().slice(0, 10);
  const days = [];
  for (let i = 0; i < 22; i++) days.push(new Date(Date.parse(today + "T00:00:00Z") + i * 86400e3).toISOString().slice(0, 10));
  const buckets = Object.fromEntries(days.map((d) => [d, { day: d, amount: 0, entries: 0, byValidator: {} }]));
  let entriesTotal = 0, later = 0, scanned = 0;
  await pool(vals, 8, async (v) => {
    let key = null;
    for (let i = 0; i < 20; i++) {
      let d;
      try { d = await lcd("/cosmos/staking/v1beta1/validators/" + v.operator_address + "/unbonding_delegations?pagination.limit=1000" + (key ? "&pagination.key=" + encodeURIComponent(key) : "")); }
      catch (e) { console.warn("unbonding query failed", v.operator_address, e.message); return; }
      for (const r of d.unbonding_responses || []) {
        for (const e of r.entries || []) {
          entriesTotal++;
          const k = dayKey(e.completion_time);
          const amt = luna(e.balance);
          if (buckets[k]) { buckets[k].amount += amt; buckets[k].entries++; buckets[k].byValidator[v.operator_address] = (buckets[k].byValidator[v.operator_address] || 0) + amt; }
          else if (k > days[days.length - 1]) later += amt;
        }
      }
      key = d.pagination && d.pagination.next_key;
      if (!key) break;
    }
    scanned++;
  });
  const dayRows = days.map((d) => {
    const b = buckets[d];
    const top = Object.entries(b.byValidator).sort((a, c) => c[1] - a[1])[0];
    return { day: d, amount: Math.round(b.amount * 1e3) / 1e3, entries: b.entries, topValidator: top ? top[0] : null, topAmount: top ? Math.round(top[1]) : 0 };
  });
  // "Next 21 days" = today (rest of today) + the following 21 days.
  const window21 = dayRows.slice(0, 22);
  const total21 = window21.reduce((s, d) => s + d.amount, 0);
  const next7 = dayRows.slice(0, 8).reduce((s, d) => s + d.amount, 0);
  const sortedDays = window21.filter((d) => d.amount > 0).sort((a, b) => b.amount - a.amount);
  const peak = sortedDays[0] || null;
  const avg = total21 / window21.length;
  const bigDays = sortedDays.filter((d) => d.amount >= Math.max(avg * 2, total21 * 0.1)).map((d) => d.day);

  // ---- redelegations / undelegations ----
  const since = now - 8 * 86400e3;
  const [reTx, unTx] = await Promise.all([
    txSearch("/cosmos.staking.v1beta1.MsgBeginRedelegate", since, 6),
    txSearch("/cosmos.staking.v1beta1.MsgUndelegate", since, 8),
  ]);
  const redelegations = [];
  for (const r of reTx) {
    if (r.code) continue;
    for (const e of r.events || []) {
      if (e.type !== "redelegate") continue;
      const src = attr(e, "source_validator"), dst = attr(e, "destination_validator");
      const amount = amountLuna(attr(e, "amount"));
      if (!src || !dst || !amount) continue;
      redelegations.push({ t: r.timestamp, h: Number(r.height), tx: r.txhash, src, dst, amount: Math.round(amount * 1e6) / 1e6, done: (attr(e, "completion_time") || "").startsWith("0001") });
    }
  }
  const undelegations = [];
  for (const r of unTx) {
    if (r.code) continue;
    for (const e of r.events || []) {
      if (e.type !== "unbond") continue;
      const val = attr(e, "validator");
      const amount = amountLuna(attr(e, "amount"));
      if (!val || !amount) continue;
      undelegations.push({ t: r.timestamp, h: Number(r.height), tx: r.txhash, val, amount: Math.round(amount * 1e6) / 1e6, completes: attr(e, "completion_time") });
    }
  }
  redelegations.sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
  undelegations.sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
  const oldestRe = redelegations.length ? redelegations[redelegations.length - 1].t : null;

  function net(hours) {
    const cut = now - hours * 3600e3;
    const m = {};
    const add = (op, k, v) => { m[op] = m[op] || { op, in: 0, out: 0, inN: 0, outN: 0 }; m[op][k] += v; m[op][k + "N"]++; };
    let count = 0, total = 0;
    for (const r of redelegations) {
      if (Date.parse(r.t) < cut) continue;
      count++; total += r.amount;
      add(r.dst, "in", r.amount); add(r.src, "out", r.amount);
    }
    const rows = Object.values(m).map((x) => ({ ...x, net: x.in - x.out, in: Math.round(x.in * 1e3) / 1e3, out: Math.round(x.out * 1e3) / 1e3 }));
    rows.forEach((x) => { x.net = Math.round(x.net * 1e3) / 1e3; });
    return { hours, count, total: Math.round(total), gainers: rows.filter((x) => x.net > 0).sort((a, b) => b.net - a.net).slice(0, 10), losers: rows.filter((x) => x.net < 0).sort((a, b) => a.net - b.net).slice(0, 10) };
  }
  function flows(hours) {
    const cut = now - hours * 3600e3;
    const m = {};
    for (const r of redelegations) {
      if (Date.parse(r.t) < cut) continue;
      const k = r.src + ">" + r.dst;
      m[k] = m[k] || { src: r.src, dst: r.dst, amount: 0, n: 0 };
      m[k].amount += r.amount; m[k].n++;
    }
    return Object.values(m).map((x) => ({ ...x, amount: Math.round(x.amount * 1e3) / 1e3 })).sort((a, b) => b.amount - a.amount);
  }
  function unbondSum(hours) {
    const cut = now - hours * 3600e3;
    const xs = undelegations.filter((u) => Date.parse(u.t) >= cut);
    return { count: xs.length, total: Math.round(xs.reduce((s, u) => s + u.amount, 0)) };
  }

  // ---- self-delegation for bonded validators ----
  const bonded = vals.filter((v) => v.status === "BOND_STATUS_BONDED");
  const selfDel = {};
  await pool(bonded, 8, async (v) => {
    const acc = valoperToAccount(v.operator_address);
    try {
      const d = await lcd("/cosmos/staking/v1beta1/validators/" + v.operator_address + "/delegations/" + acc);
      selfDel[v.operator_address] = luna(d.delegation_response.balance.amount);
    } catch (e) { selfDel[v.operator_address] = 0; }
  });

  const out = {
    generatedAt: new Date().toISOString(),
    names,
    unbonding: { days: dayRows, total21: Math.round(total21), next7: Math.round(next7), peak, bigDays, avgPerDay: Math.round(avg), entries: entriesTotal, validatorsScanned: scanned, laterThanWindow: Math.round(later), unbondingPeriodDays: 21 },
    redelegations: redelegations.filter((r) => Date.parse(r.t) >= now - 7 * 86400e3).slice(0, 300),
    redelegationOldest: oldestRe,
    net24h: net(24), net7d: net(24 * 7),
    flows24h: flows(24).slice(0, 40), flows7d: flows(24 * 7).slice(0, 40),
    undelegations: undelegations.filter((u) => Date.parse(u.t) >= now - 7 * 86400e3).slice(0, 300),
    unbond24h: unbondSum(24), unbond7d: unbondSum(24 * 7),
    selfDelegation: selfDel,
  };
  fs.writeFileSync(new URL("flows.json", dataDir), JSON.stringify(out));

  // ---- validator status memory for alerts ----
  const state = readJson("validator-state.json", { validators: {}, events: [] });
  const events = state.events || [];
  const prev = state.validators || {};
  const cur = {};
  const stamp = new Date().toISOString();
  for (const v of vals) {
    const st = v.status === "BOND_STATUS_BONDED" ? "bonded" : v.status === "BOND_STATUS_UNBONDING" ? "unbonding" : "unbonded";
    cur[v.operator_address] = { s: st, j: !!v.jailed, t: Math.round(luna(v.tokens)) };
    const p = prev[v.operator_address];
    if (!p) { if (Object.keys(prev).length && st === "bonded") events.push({ t: stamp, kind: "entered", op: v.operator_address }); continue; }
    if (!p.j && v.jailed) events.push({ t: stamp, kind: "jailed", op: v.operator_address });
    if (p.j && !v.jailed) events.push({ t: stamp, kind: "unjailed", op: v.operator_address });
    if (p.s === "bonded" && st !== "bonded") events.push({ t: stamp, kind: "dropped", op: v.operator_address, to: st, tokens: p.t });
    if (p.s !== "bonded" && st === "bonded") events.push({ t: stamp, kind: "entered", op: v.operator_address });
  }
  const keep = events.filter((e) => Date.parse(e.t) >= now - 30 * 86400e3).slice(-200);
  fs.writeFileSync(new URL("validator-state.json", dataDir), JSON.stringify({ updatedAt: stamp, validators: cur, events: keep }));

  console.log("unbonding next 21d", out.unbonding.total21, "peak", peak && peak.day, peak && Math.round(peak.amount), "big", bigDays.join(","), "entries", entriesTotal, "scanned", scanned);
  console.log("redelegations 7d", out.redelegations.length, "oldest fetched", oldestRe, "undelegations 7d", out.undelegations.length);
  console.log("net24h gainers", out.net24h.gainers.slice(0, 3).map((x) => names[x.op] + " " + x.net), "losers", out.net24h.losers.slice(0, 3).map((x) => names[x.op] + " " + x.net));
  console.log("net7d gainers", out.net7d.gainers.slice(0, 3).map((x) => names[x.op] + " " + x.net), "losers", out.net7d.losers.slice(0, 3).map((x) => names[x.op] + " " + x.net));
  console.log("status events", keep.length);
}
main().catch((e) => { console.error(e); process.exit(1); });
