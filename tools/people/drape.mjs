/**
 * Folds for the clothes: soft, fat rolls stacked above the cuffs, creases at elbows and knees, cloth gathered over a hem and
 * drawn in from under the arms. One field for the whole body moves every layer, so buttons, pockets and prints stay on their cloth.
 * Meters, resting shape, before the figure is stretched; -z is the front.
 */
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hill = (x, w) => Math.exp(-((x / w) ** 2)), unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
/** Fat rolls with narrow valleys: 1 on a roll, 0 in a valley. `x` counts rolls. */
const rolls = (x) => Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * x), 0.8);
/** Each roll runs only part of the way round, and the next one starts elsewhere. */
const part = (x, an, seed) => { const k = Math.floor(x), f = x - k, at = (i) => 0.62 + 0.38 * Math.sin(an + i * 2.4 + seed); return at(k) * (1 - ss(0.75, 1, f)) + at(k + 1) * ss(0.75, 1, f); };
/** Where one crease runs across the way `x`: a dent with a lip on both sides. */
const crease = (x, w) => 0.5 * hill(Math.abs(x) - w * 1.7, w) - hill(x, w * 0.8);
const SKIN = 23, RIB = 3, SHOE = new Set([6, 7, 29, 31]);
const ARM = { at: [0.12, 1.215], along: [0.607, -0.795], long: 0.392 };

/** What a person is wearing, as far as folds go. `loose` 0 is a shirt, 1 a thick jacket. */
function wearing(m) {
  const box = new Map();
  for (let i = 0; i < m.v.length / 3; i++) {
    if (m.c[i * 4 + 2] === SKIN || SHOE.has(m.c[i * 4])) continue;
    const b = box.get(m.k[i]) ?? { n: 0, lo: [9, 9, 9], hi: [-9, -9, -9], slot: m.c[i * 4] };
    for (let q = 0; q < 3; q++) { b.lo[q] = Math.min(b.lo[q], m.v[i * 3 + q]); b.hi[q] = Math.max(b.hi[q], m.v[i * 3 + q]); }
    b.n++; box.set(m.k[i], b);
  }
  const all = [...box.values()].filter((b) => b.n > 90);
  const reach = Math.max(0, ...all.map((b) => b.hi[0]));
  const top = all.filter((b) => b.hi[1] > 1.15), low = all.filter((b) => b.hi[1] < 1.1 && b.hi[1] > 0.6 && b.hi[1] - b.lo[1] > 0.12);
  const hem = Math.min(1, ...top.map((b) => b.lo[1]));
  const skirt = hem < 0.6 || low.some((b) => b.lo[1] > 0.28 && b.hi[2] - b.lo[2] > 0.26);
  const leg = low.length && !skirt ? Math.min(...low.map((b) => b.lo[1])) : null;
  // Wide legs fall straight; narrow ones pile up at the ankle.
  const wide = leg !== null && Math.max(...low.map((b) => b.hi[0])) > 0.185;
  // An open jacket lies over a shirt without sleeves of its own.
  const inner = [...box].filter(([, b]) => b.n > 90 && b.hi[1] > 1.15 && b.hi[1] - b.lo[1] > 0.3), coat = reach > 0.2 ? inner.filter(([, b]) => Math.max(b.hi[0], -b.lo[0]) > 0.2) : [];
  const open = coat.length > 0 && inner.some(([, b]) => Math.max(b.hi[0], -b.lo[0]) < 0.2 && b.slot !== coat[0][1].slot);
  // Prints, buttons and straps lie on the cloth, and must not sink into it.
  const area = new Map(); for (let t = 0; t < m.t.length; t += 3) { const [a, b, c] = [0, 1, 2].map((q) => m.v.slice(m.t[t + q] * 3, m.t[t + q] * 3 + 3)), u = b.map((v, q) => v - a[q]), v = c.map((e, q) => e - a[q]); const k = m.k[m.t[t]]; area.set(k, (area.get(k) ?? 0) + Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2); }
  const turned = (b) => b.slot === 4 && b.hi[1] < 0.65 && b.hi[1] - b.lo[1] < 0.13;
  const cuffs = new Set([...box].filter(([, b]) => turned(b)).map(([k]) => k));
  const small = new Set([...box.keys()].filter((k) => area.get(k) < 0.05 && !turned(box.get(k))));
  const under = new Set(open ? inner.filter(([, b]) => Math.max(b.hi[0], -b.lo[0]) < 0.2 && b.slot !== coat[0][1].slot).map(([k]) => k) : []);
  // A quilted jacket is all folds already.
  const quilt = top.some((b) => b.hi[0] > 0.39 && b.lo[2] < -0.145) ? 0.1 : 1;
  // A shirt tucked in stays under the waistband.
  const belt = all.find((b) => b.lo[0] < -0.1 && b.hi[0] > 0.1 && b.lo[1] > 0.79 && b.hi[1] < 0.89 && low.some((q) => q.slot === b.slot))?.slot ?? -1;
  return { cuffs, belt, quilt, small, under, open, over: new Set(open ? coat.map(([k]) => k) : []), cuff: reach > 0.35 ? ARM.long : reach > 0.2 ? (reach - ARM.at[0]) / ARM.along[0] - 0.01 : 0, hem, skirt, leg, wide };
}

/** How far the cloth stands out at a point, in meters, for an arm (a), the trunk (b) and a leg (l) by how much of each it is. */
function fold(p, s, a, l, w) {
  let h = 0;
  const [x, y, z] = [Math.abs(p[0]), p[1], p[2]], side = 1.9 * ss(-0.03, 0.03, p[0]);
  if (a > 0 && w.cuff) {
    const t = (x - ARM.at[0]) * ARM.along[0] + (y - ARM.at[1]) * ARM.along[1], o = (x - ARM.at[0]) * -ARM.along[1] + (y - ARM.at[1]) * ARM.along[0];
    const an = Math.atan2(o, z), c = Math.cos(an - 0.7 - side), d = Math.sin(an + side), left = w.cuff - t;
    if (w.cuff > 0.3) {
      // Piled above the cuff, then the bend of the elbow, then long soft pulls from the shoulder.
      const pile = ss(0.17, 0.07, left) * ss(0.0, 0.03, left), n = left / 0.05 + 0.34 * c + 0.1 * Math.sin(an * 2 + side);
      h += pile * (0.0155 * rolls(n) * part(n, an, side) - 0.002);
      const bend = hill(t - 0.2, 0.06), inside = 0.5 + 0.5 * Math.cos(an + 1.9);
      h += bend * (0.35 + 0.65 * inside) * 0.0085 * (rolls((t - 0.2) / 0.062 + 0.45 * d + 0.3) - 0.35);
      h += ss(0.0, 0.05, t) * ss(0.17, 0.1, t) * 0.007 * crease(t - 0.085 - 0.04 * c, 0.018) * (0.6 + 0.4 * d);
    } else h += ss(0.02, 0.06, t) * 0.006 * (rolls(t / 0.075 + 0.5 * c) - 0.4) * (0.6 + 0.4 * d) * ss(0.0, 0.025, left);
    h *= a * w.quilt;
  }
  if (l > 0 && w.leg !== null) {
    const an = Math.atan2(p[0] - Math.sign(p[0]) * 0.09, -z), c = Math.cos(an - 0.5 - side), d = Math.sin(an * 1 + 0.6 + side), left = y - w.leg;
    let q = 0;
    const long = w.leg < 0.4;
    if (long && !w.wide) {
      const deep = w.leg > 0.12 ? 0.105 : 0, pile = ss(0.21, 0.08, left - deep) * ss(0.0, 0.025, left - deep), n = (left - deep) / 0.06 + 0.36 * c + 0.1 * Math.sin(an * 2);
      q += pile * (0.017 * rolls(n) * part(n, an, side + 1) - 0.002);
    } else if (long) q += ss(0.34, 0.1, y) * 0.007 * (rolls((an * 4.5) / Math.PI + 0.3 * side) - 0.4);
    if (long) {
      const knee = hill(y - 0.41, 0.06), back = 0.5 - 0.5 * Math.cos(an);
      q += knee * (0.2 + 0.8 * back) * 0.009 * (rolls((y - 0.41) / 0.072 + 0.4 * d + 0.4) - 0.35);
    } else q += ss(0, 0.05, left) * 0.006 * (rolls(left / 0.085 + 0.5 * c) - 0.4) * (0.6 + 0.4 * d);
    // Drawn up toward the middle of the hips.
    const up = y - 0.665, far = x - 0.015, r = Math.hypot(far, up), way = Math.atan2(up, Math.max(0.001, far));
    q += ss(0.03, 0.055, r) * ss(0.16, 0.08, r) * 0.0055 * (rolls(way * 1.35 + 0.25 + 0.2 * side) - 0.5) * ss(0.02, 0.05, Math.abs(z));
    h += q * l;
  }
  const b = Math.max(0, 1 - a - (w.leg !== null && w.hem < 0.6 ? 0 : l));
  if (b > 0) {
    const an = Math.atan2(p[0], -z * 1.35), c = Math.cos(an * 2 - 0.6), d = Math.sin(an * 1.5 + 0.9), hem = w.hem < 0.6 ? 0.86 : w.hem + 0.045, left = y - hem;
    // Gathered over the hem, more at the sides than in front.
    const pile = (w.hem < 0.6 ? hill(left, 0.055) * 0.7 : ss(0.19, 0.08, left) * ss(0.03, 0.08, left)) * (0.45 + 0.55 * ss(0.03, 0.1, x));
    let q = pile * (0.0065 * rolls(left / 0.06 + 0.4 * c + 0.12 * Math.sin(an * 3 + 1)) * part(left / 0.06 + 0.4 * c + 0.12 * Math.sin(an * 3 + 1), an * 2, 0.7) - 0.002);
    // Pulled in from under the arm toward the belly, front and back.
    const ax = 0.118 - x, ay = 1.13 - y, r = Math.hypot(ax, ay), way = Math.atan2(ay, ax);
    q += ss(0.012, 0.035, r) * ss(0.14, 0.05, r) * ss(0.2, 0.5, way) * 0.006 * (rolls(way * 1.1 + 0.3 + 0.12 * side) - 0.45);
    // A slow, uneven swell, so nothing is a smooth barrel.
    q += 0.0028 * Math.sin(p[0] * 31 + y * 17 + 1.3) * Math.sin(y * 26 - p[0] * 12) * ss(1.24, 1.18, y) * ss(hem - 0.03, hem + 0.04, y);
    if (w.skirt && y < 0.8) q = ss(0.8, 0.62, y) * 0.009 * (rolls((an * 5.5) / Math.PI + 0.35 * Math.sin(y * 9)) - 0.5);
    h += q * b * (w.open ? 0.5 : w.quilt);
  }
  return h;
}

/** Clothes are made as two halves. Sewn together down the middle, no gap can open there when they are lightened. */
function sew(m) {
  const seam = new Map(), to = new Map(), whole = new Map(), root = (k) => { while (whole.has(k)) k = whole.get(k); return k; };
  for (let i = 0; i < m.k.length; i++) {
    if (Math.abs(m.v[i * 3]) > 6e-4 || m.c[i * 4 + 2] === SKIN) continue;
    const key = [Math.round(m.v[i * 3 + 1] * 4000), Math.round(m.v[i * 3 + 2] * 4000), m.c[i * 4], m.c[i * 4 + 1], m.c[i * 4 + 2]].join();
    const j = seam.get(key); if (j === undefined) { seam.set(key, i); continue; }
    if (m.n[i * 3 + 1] * m.n[j * 3 + 1] + m.n[i * 3 + 2] * m.n[j * 3 + 2] < 0.3) continue;
    to.set(i, j); const [a, b] = [root(m.k[i]), root(m.k[j])]; if (a !== b) whole.set(a, b);
    const n = unit([0, m.n[i * 3 + 1] + m.n[j * 3 + 1], m.n[i * 3 + 2] + m.n[j * 3 + 2]]); for (let q = 0; q < 3; q++) m.n[j * 3 + q] = n[q];
    m.v[j * 3] = 0;
  }
  m.t = m.t.map((i) => to.get(i) ?? i); m.k = m.k.map(root);
}

export function drape(m, joints) {
  for (const k of ['v', 'n', 'c', 'e', 'j', 'w', 'k', 't']) m[k] = Array.from(m[k]);
  sew(m);
  const w = wearing(m), J = (re) => new Set(joints.map((n, i) => (re.test(n) ? i : -1)).filter((i) => i >= 0));
  const arm = J(/^(arm|fore|hand)/), leg = J(/^(thigh|shin|foot)/);
  const cloth = (i) => m.c[i * 4 + 2] !== SKIN && !SHOE.has(m.c[i * 4]);
  // Finer cloth first, so a fold has something to bend.
  for (let round = 0; round < 3; round++) {
    const mids = new Map(), out = [];
    const mid = (a, b) => {
      if (Math.hypot(m.v[a * 3] - m.v[b * 3], m.v[a * 3 + 1] - m.v[b * 3 + 1], m.v[a * 3 + 2] - m.v[b * 3 + 2]) < 0.013) return -1;
      const key = a < b ? `${a},${b}` : `${b},${a}`; if (mids.has(key)) return mids.get(key);
      const i = m.k.length, on = new Map(); mids.set(key, i);
      for (let q = 0; q < 3; q++) { m.v.push((m.v[a * 3 + q] + m.v[b * 3 + q]) / 2); m.n.push((m.n[a * 3 + q] + m.n[b * 3 + q]) / 2); }
      for (let q = 0; q < 4; q++) m.c.push(q < 3 ? m.c[a * 4 + q] : (m.c[a * 4 + q] + m.c[b * 4 + q]) / 2);
      for (let q = 0; q < 2; q++) m.e.push((m.e[a * 2 + q] + m.e[b * 2 + q]) / 2);
      for (const v of [a, b]) for (let q = 0; q < 4; q++) on.set(m.j[v * 4 + q], (on.get(m.j[v * 4 + q]) ?? 0) + m.w[v * 4 + q] / 2);
      const best = [...on].sort((p, q) => q[1] - p[1]).slice(0, 4), sum = best.reduce((s, q) => s + q[1], 0);
      for (let q = 0; q < 4; q++) { m.j.push(best[q]?.[0] ?? 0); m.w.push((best[q]?.[1] ?? 0) / sum); }
      m.k.push(m.k[a]); return i;
    };
    for (let t = 0; t < m.t.length; t += 3) {
      const v = [m.t[t], m.t[t + 1], m.t[t + 2]];
      if (!cloth(v[0]) || w.small.has(m.k[v[0]])) { out.push(...v); continue; }
      const e = [0, 1, 2].map((q) => mid(v[q], v[(q + 1) % 3])), many = e.filter((q) => q >= 0).length;
      if (!many) out.push(...v);
      else if (many === 3) out.push(v[0], e[0], e[2], e[0], v[1], e[1], e[2], e[1], v[2], e[0], e[1], e[2]);
      else if (many === 1) { const q = e.findIndex((s) => s >= 0); out.push(v[q], e[q], v[(q + 2) % 3], e[q], v[(q + 1) % 3], v[(q + 2) % 3]); }
      else { const q = e.findIndex((s) => s < 0), [a, b, c] = [v[q], v[(q + 1) % 3], v[(q + 2) % 3]], [eb, ec] = [e[(q + 1) % 3], e[(q + 2) % 3]]; out.push(c, ec, eb, a, b, eb, a, eb, ec); }
    }
    m.t = out;
  }
  m.small = w.small;
  const n = m.k.length, flat0 = m.v.slice();
  for (let i = 0; i < n; i++) {
    if (SHOE.has(m.c[i * 4])) continue;
    let a = 0, l = 0; for (let q = 0; q < 4; q++) { if (arm.has(m.j[i * 4 + q])) a += m.w[i * 4 + q]; if (leg.has(m.j[i * 4 + q])) l += m.w[i * 4 + q]; }
    const p = [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]], N = unit([m.n[i * 3], m.n[i * 3 + 1], m.n[i * 3 + 2]]), s = p[0] < 0 ? -1 : 1;
    if (!cloth(i)) {
      // The body draws back a little under its clothes.
      const k = Math.max(0.009 * (1 - a * 1.5), 0.018 * ss(0.15, 0.125, Math.abs(p[0])) * ss(0.07, 0.1, Math.abs(p[0]))) * ss(1.17, 1.12, p[1]) * ss(w.hem < 0.6 ? 0.6 : 0.7, 0.8, p[1]);
      const d = unit([p[0], 0, p[2] * 1.3]); for (let q = 0; q < 3; q++) m.v[i * 3 + q] -= d[q] * k;
      if (l > 0 && w.leg !== null) { const e = unit([p[0] - s * 0.09, 0, p[2]]), c = 0.009 * l * ss(w.leg + 0.02, w.leg + 0.05, p[1]); for (const q of [0, 2]) m.v[i * 3 + q] -= e[q] * c; }
      continue;
    }
    if (w.skirt) l = 0;
    const at = (q) => fold(q, s, a, l, w), own = at(p), h = w.under.has(m.k[i]) ? Math.min(0, own) - 0.003 - 0.013 * ss(0.07, 0.1, Math.abs(p[0])) * ss(0.84, 0.9, p[1]) : (w.over.has(m.k[i]) || w.open && w.small.has(m.k[i]) ? Math.max(0, own) + 0.004 : own) + (w.small.has(m.k[i]) && m.c[i * 4 + 2] !== RIB ? 0.003 : 0) + (w.cuffs.has(m.k[i]) ? 0.006 : 0) - (w.belt >= 0 && m.c[i * 4] !== w.belt && !w.small.has(m.k[i]) ? 0.012 * ss(0.868, 0.852, p[1]) * ss(0.68, 0.72, p[1]) : 0);
    if (Math.abs(h) < 1e-6) continue;
    // Away from the middle of the arm, leg or trunk, so a button moves with the cloth it sits on.
    const T = (Math.abs(p[0]) - ARM.at[0]) * ARM.along[0] + (p[1] - ARM.at[1]) * ARM.along[1];
    const ca = [p[0] - s * (ARM.at[0] + ARM.along[0] * T), p[1] - (ARM.at[1] + ARM.along[1] * T), p[2] - 0.006], cl = [p[0] - s * 0.09, 0, p[2]], cb = [p[0], 0, p[2] * 1.3];
    const [ua, ul, ub] = [ca, cl, cb].map(unit), bw = Math.max(0, 1 - a - l), out = unit([0, 1, 2].map((q) => ua[q] * a + ul[q] * l + ub[q] * bw));
    const g = [0, 1, 2].map((q) => { const u = [...p], v = [...p]; u[q] += 0.002; v[q] -= 0.002; return (at(u) - at(v)) / 0.004; });
    const face = Math.max(0, N[0] * out[0] + N[1] * out[1] + N[2] * out[2]), gn = g[0] * N[0] + g[1] * N[1] + g[2] * N[2];
    const flat = m.c[i * 4 + 2] === RIB ? 0.5 : 1.1;
    const tilt = unit(N.map((v, q) => v - (g[q] - gn * v) * flat * face));
    for (let q = 0; q < 3; q++) { m.v[i * 3 + q] = p[q] + out[q] * h; m.n[i * 3 + q] = tilt[q]; }
    // Light does not reach into the valleys.
    const around = [[0.012, 0], [-0.012, 0], [0, 0.012], [0, -0.012]].reduce((v, [y, z]) => v + at([p[0], p[1] + y, p[2] + z]), 0) / 4;
    m.c[i * 4 + 3] *= 1 + Math.max(-0.3, Math.min(0.1, (own - around) * 90)) * face;
  }
  // Whatever lies on the cloth goes exactly where the cloth under it went, and a hair further out.
  const base = []; for (let i = 0; i < n; i++) if (cloth(i) && !w.small.has(m.k[i])) base.push(i);
  for (let i = 0; i < n; i++) {
    if (!cloth(i) || !w.small.has(m.k[i]) || m.c[i * 4 + 2] === RIB) continue;
    const p = flat0.slice(i * 3, i * 3 + 3); let best = 9, who = -1;
    for (const j of base) { if (w.under.has(m.k[j])) continue; const d = (flat0[j * 3] - p[0]) ** 2 + (flat0[j * 3 + 1] - p[1]) ** 2 + (flat0[j * 3 + 2] - p[2]) ** 2; if (d < best) { best = d; who = j; } }
    if (best > 0.03 ** 2) continue;
    const out = unit([p[0], 0, p[2] * 1.3]);
    for (let q = 0; q < 3; q++) m.v[i * 3 + q] = p[q] + m.v[who * 3 + q] - flat0[who * 3 + q] + out[q] * (p[1] > 0.7 && Math.abs(p[0]) < 0.13 ? 0.0035 : 0.001);
  }
}
