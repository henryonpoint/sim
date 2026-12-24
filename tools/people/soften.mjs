/**
 * Softens the sculpted heads: creases melt away, cheeks run down to a small round chin, and light rolls
 * over the whole face instead of catching on every bump. Works in the head's own units, y up and z to the front.
 */
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hill = (v, r) => Math.exp(-((v / r) ** 2));

export function soften(m, { center: C, scale: Z }, kid = 0) {
  const n = m.v.length / 3;
  const face = [];
  for (let i = 0; i < n; i++) if (m.c[i * 4 + 2] === 20 || m.c[i * 4 + 2] === 21) face.push(i);
  // The file looks to -z and has x turned round.
  const P = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) P.set([-(m.v[i * 3] - C[0]) / Z, (m.v[i * 3 + 1] - C[1]) / Z, (-m.v[i * 3 + 2] - C[2]) / Z], i * 3);

  // Points in one place are one point, whatever they are painted with.
  const at = new Map(), one = new Map(), near = new Map();
  for (const i of face) { const k = [0, 1, 2].map((q) => Math.round(P[i * 3 + q] * 2e4)).join(); if (!at.has(k)) at.set(k, i); one.set(i, at.get(k)); }
  for (let t = 0; t < m.t.length; t += 3) {
    if (!one.has(m.t[t])) continue;
    const abc = [0, 1, 2].map((q) => one.get(m.t[t + q]));
    for (const a of abc) for (const b of abc) if (a !== b) { if (!near.has(a)) near.set(a, new Set()); near.get(a).add(b); }
  }
  /** How much of the smoothing a spot takes: all of it on cheeks, brow and chin, none at ears, neck and scalp. */
  const soft = new Map();
  for (const i of near.keys()) {
    const [x, y, z] = P.subarray(i * 3, i * 3 + 3);
    const nose = hill(x, 0.026) * hill(y + 0.064, 0.026);
    soft.set(i, ss(-0.01, 0.05, z) * ss(-0.215, -0.19, y) * ss(0.2, 0.14, y) * ss(0.172, 0.155, Math.abs(x)) * (1 - 0.5 * nose));
  }
  for (let turn = 0; turn < 46; turn++) {
    // A step in and most of a step back out, so the head keeps its size.
    const by = turn % 2 ? -0.42 : 0.6;
    const next = new Map();
    for (const [i, w] of soft) {
      if (!w) continue;
      const all = [...near.get(i)], sum = [0, 0, 0];
      for (const j of all) for (let q = 0; q < 3; q++) sum[q] += P[j * 3 + q];
      next.set(i, sum.map((s, q) => P[i * 3 + q] + (s / all.length - P[i * 3 + q]) * by * w));
    }
    for (const [i, p] of next) P.set(p, i * 3);
  }
  for (const i of face) { const o = one.get(i); if (o !== i) P.copyWithin(i * 3, o * 3, o * 3 + 3); }

  // Hair, hats and glasses follow the same bend, so nothing comes loose.
  for (let i = 0; i < n; i++) {
    const [x, y, z] = P.subarray(i * 3, i * 3 + 3);
    const front = ss(-0.08, 0.06, z), above = ss(-0.235, -0.2, y);
    // Full cheeks, then a short way round to a small chin.
    P[i * 3] = x * (1 + front * above * (0.022 * hill(y + 0.075, 0.045) - (0.13 - 0.03 * kid) * hill(y + 0.18, 0.045)));
    // The widest jaws come in a little, so nobody looks puffed up.
    const out = Math.abs(P[i * 3]) - 0.132;
    if (out > 0) P[i * 3] -= Math.sign(x) * out * 0.42 * front * above * ss(-0.03, -0.09, y);
    P[i * 3 + 1] = y + 0.007 * front * above * ss(-0.1, -0.18, y);
    // A tiny nose, turned up a little.
    const nose = hill(x, 0.03) * hill(y + 0.066, 0.026) * ss(0.1, 0.15, z);
    P[i * 3 + 2] = z - 0.013 * nose + 0.005 * front * above * hill(y + 0.09, 0.045) * hill(Math.abs(x) - 0.095, 0.045);
    P[i * 3 + 1] += 0.004 * nose;
  }
  for (let i = 0; i < n; i++) { m.v[i * 3] = C[0] - P[i * 3] * Z; m.v[i * 3 + 1] = C[1] + P[i * 3 + 1] * Z; m.v[i * 3 + 2] = -(C[2] + P[i * 3 + 2] * Z); }

  const N = new Map([...near.keys()].map((i) => [i, [0, 0, 0]]));
  for (let t = 0; t < m.t.length; t += 3) {
    if (!one.has(m.t[t])) continue;
    const [a, b, c] = [0, 1, 2].map((q) => one.get(m.t[t + q]));
    const u = [0, 1, 2].map((q) => P[b * 3 + q] - P[a * 3 + q]), v = [0, 1, 2].map((q) => P[c * 3 + q] - P[a * 3 + q]);
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) if (N.has(i)) for (let q = 0; q < 3; q++) N.get(i)[q] += x[q];
  }
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
  for (const i of face) {
    const o = one.get(i);
    const w = soft.get(o) ?? 0;
    if (!w) continue;
    const [x, y, z] = P.subarray(o * 3, o * 3 + 3);
    const was = [-m.n[i * 3], m.n[i * 3 + 1], -m.n[i * 3 + 2]];
    let own = unit(N.get(o));
    if (own[0] * was[0] + own[1] * was[1] + own[2] * was[2] < 0) own = own.map((q) => -q);
    // Lit mostly as if it were an egg. Only the nose keeps a shape of its own.
    const nose = hill(x, 0.024) * hill(y + 0.064, 0.024);
    // Tipped up a little too, as in drawn films: no dark mask under the brow, nose and cheeks.
    const egg = unit([x / 0.19 ** 2, (y + 0.01) / 0.26 ** 2 + 0.9, (z + 0.03) / 0.175 ** 2]);
    const k = 0.92 - 0.22 * nose;
    const now = unit(own.map((q, j) => (q * (1 - k) + egg[j] * k) * w + was[j] * (1 - w)));
    m.n[i * 3] = -now[0]; m.n[i * 3 + 1] = now[1]; m.n[i * 3 + 2] = -now[2];
    // Shade in creases that are no longer there.
    m.c[i * 4 + 3] += (1 - m.c[i * 4 + 3]) * w * 0.75;
  }
}
