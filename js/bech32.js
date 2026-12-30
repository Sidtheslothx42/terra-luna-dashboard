// Bech32 helpers: convert a validator operator address (terravaloper1...) to its account address (terra1...).
(function (root) {
  "use strict";
  const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  function polymod(values) {
    const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) {
      const b = chk >> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i];
    }
    return chk;
  }
  function hrpExpand(hrp) {
    const out = [];
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5);
    out.push(0);
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
    return out;
  }
  function decode(str) {
    str = String(str).toLowerCase();
    const pos = str.lastIndexOf("1");
    if (pos < 1) throw new Error("bad bech32");
    const hrp = str.slice(0, pos);
    const data = [];
    for (const c of str.slice(pos + 1)) {
      const i = CHARSET.indexOf(c);
      if (i < 0) throw new Error("bad bech32 char");
      data.push(i);
    }
    if (polymod(hrpExpand(hrp).concat(data)) !== 1) throw new Error("bad bech32 checksum");
    return { hrp, data: data.slice(0, -6) };
  }
  function encode(hrp, data) {
    const values = hrpExpand(hrp).concat(data).concat([0, 0, 0, 0, 0, 0]);
    const mod = polymod(values) ^ 1;
    const out = data.slice();
    for (let i = 0; i < 6; i++) out.push((mod >> (5 * (5 - i))) & 31);
    return hrp + "1" + out.map((d) => CHARSET[d]).join("");
  }
  function convertbits(data, from, to, pad) {
    let acc = 0, bits = 0;
    const out = [];
    const maxv = (1 << to) - 1;
    for (const v of data) {
      acc = (acc << from) | v;
      bits += from;
      while (bits >= to) { bits -= to; out.push((acc >> bits) & maxv); }
    }
    if (pad && bits > 0) out.push((acc << (to - bits)) & maxv);
    return out;
  }
  function valoperToAccount(valoper) {
    const { data } = decode(valoper);
    return encode("terra", data);
  }
  function isTerraAccount(a) {
    try { const d = decode(a); return d.hrp === "terra" && convertbits(d.data, 5, 8, false).length === 20; } catch (e) { return false; }
  }
  const api = { decode, encode, valoperToAccount, isTerraAccount };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TG_BECH32 = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
