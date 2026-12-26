/**
 * Gives every head a new face: skull, cheeks, chin, a ball of a nose, lids and lips are round forms melted into
 * one smooth surface, and the front of the head is wrapped onto it. Ears, neck and scalp stay as they were.
 */
import { shapeOf } from './shape.mjs';
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hill = (v, r) => Math.exp(-((v / r) ** 2));
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
const join = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * h * k / 6; };
const egg = (x, y, z, c, r) => { const [a, b, d] = [(x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]]; const k0 = Math.hypot(a, b, d), k1 = Math.hypot(a / r[0], b / r[1], d / r[2]); return k1 ? (k0 * (k0 - 1)) / k1 : -r[0]; };
const rod = (x, y, z, a, b, r0, r1) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], p = [x - a[0], y - a[1], z - a[2]]; const t = Math.max(0, Math.min(1, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2))); return Math.hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - (r0 + (r1 - r0) * t); };

/** How far a spot is from the skin; the head is the same left and right. */
export function skinOf(f) {
  const ny = -0.0695 + f.noseY, n = f.nose;
  return (X, y, z) => {
    const x = Math.abs(X);
    let d = egg(x, y, z, [0, 0.035, 0], [0.167, 0.187, 0.17]);
    d = join(d, egg(x, y, z, [0.058, -0.082, 0.058], [(f.girl ? 0.096 : 0.099) * f.cheek, 0.074, 0.093]), 0.07);
    d = join(d, egg(x, y, z, [0, -0.114 + f.chin, 0.064], [(f.girl ? 0.082 : 0.087) * f.jaw, 0.053, 0.076]), 0.06);
    d = join(d, egg(x, y, z, [0, -0.143 + f.chin, 0.096], [0.036, 0.018, 0.028]), 0.045);
    // Sockets: a shallow dip on both sides of the bridge.
    const s = -egg(x, y, z, [f.eyeX, f.eyeY - 0.002, 0.192], [0.056, 0.05, 0.047]);
    d = -join(-d, -s, 0.03);
    // The eyeball, a little proud again.
    d = join(d, egg(x, y, z, [f.eyeX, f.eyeY, 0.104], [0.05, 0.05, 0.05]), 0.012);
    // Around the mouth, and the lips.
    d = join(d, egg(x, y, z, [0, f.mouthY + 0.002, 0.125], [0.044, 0.024, 0.03]), 0.045);
    // The faintest bridge, and a button of a nose.
    d = join(d, rod(x, y, z, [0, -0.035, 0.143], [0, ny + 0.006, 0.15], 0.002, 0.004), 0.04);
    d = join(d, egg(x, y, z, [0, ny + f.tip, 0.168], [0.0168 * n * f.wide, 0.0152 * n, 0.0185 * n]), 0.009);
    return d;
  };
}

export function sculpt(m, { center: C, scale: Z }, id, look) {
  const f = shapeOf(id, look), skin = skinOf(f);
  const isFace = (i) => m.c[i * 4 + 2] === 20 || m.c[i * 4 + 2] === 21;
  const read = (i) => [-(m.v[i * 3] - C[0]) / Z, (m.v[i * 3 + 1] - C[1]) / Z, (-m.v[i * 3 + 2] - C[2]) / Z];
  const key = (p) => p.map((q) => Math.round(q * 2e4)).join();

  // First the old features melt away, so that the new ones start from a plain front.
  let P = []; const n0 = m.v.length / 3; for (let i = 0; i < n0; i++) P.push(read(i));
  const at = new Map(), one = []; const near = new Map();
  for (let i = 0; i < n0; i++) if (isFace(i)) { const k = key(P[i]); if (!at.has(k)) at.set(k, i); one[i] = at.get(k); }
  for (let t = 0; t < m.t.length; t += 3) { if (one[m.t[t]] === undefined) continue; const abc = [0, 1, 2].map((q) => one[m.t[t + q]]); for (const a of abc) for (const b of abc) if (a !== b) { if (!near.has(a)) near.set(a, new Set()); near.get(a).add(b); } }
  const hold = new Map([...near.keys()].map((i) => { const [x, y, z] = P[i]; return [i, ss(0.0, 0.05, z) * ss(-0.215, -0.19, y) * ss(0.18, 0.12, y) * ss(0.172, 0.155, Math.abs(x))]; }));
  for (let turn = 0; turn < 90; turn++) {
    const next = [];
    for (const [i, w] of hold) if (w) { const all = [...near.get(i)]; next.push([i, P[i].map((v, q) => v + (all.reduce((s, j) => s + P[j][q], 0) / all.length - v) * (turn % 2 ? -0.35 : 0.6) * w)]); }
    for (const [i, p] of next) P[i] = p;
  }
  for (let i = 0; i < n0; i++) if (one[i] !== undefined && one[i] !== i) P[i] = [...P[one[i]]];

  // Then finer triangles: everywhere in front once, around eyes, nose and mouth again.
  const wide = { n: 3, c: 4, e: 2, j: 4, w: 4 };
  for (const name of Object.keys(wide)) m[name] = Array.from(m[name]);
  m.k = Array.from(m.k); m.t = Array.from(m.t);
  const split = (want) => {
    const mids = new Map();
    const mid = (a, b) => {
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      if (!mids.has(k)) {
        const i = P.length; mids.set(k, i);
        P.push(P[a].map((v, q) => (v + P[b][q]) / 2));
        for (const [name, w] of Object.entries(wide)) for (let q = 0; q < w; q++) {
          // Joints and kinds are names, not amounts: they come from one end.
          const own = name === 'j' || name === 'w' || (name === 'c' && q < 3);
          const from = name === 'c' && q === 2 && m.c[b * 4 + 2] === 20 ? b : a;
          m[name].push(own ? m[name][from * w + q] : (m[name][a * w + q] + m[name][b * w + q]) / 2);
        }
        m.k.push(m.k[a]);
      }
      return mids.get(k);
    };
    // An edge is cut by where it lies alone, so both of its sides always agree.
    const cut = (a, b) => want(P[a].map((v, q) => (v + P[b][q]) / 2));
    const out = [];
    for (let t = 0; t < m.t.length; t += 3) {
      const v = [m.t[t], m.t[t + 1], m.t[t + 2]];
      if (!isFace(v[0])) { out.push(...v); continue; }
      const e = [0, 1, 2].map((q) => (cut(v[q], v[(q + 1) % 3]) ? mid(v[q], v[(q + 1) % 3]) : -1)), many = e.filter((q) => q >= 0).length;
      if (!many) out.push(...v);
      else if (many === 3) out.push(v[0], e[0], e[2], e[0], v[1], e[1], e[2], e[1], v[2], e[0], e[1], e[2]);
      else if (many === 1) { const q = e.findIndex((s) => s >= 0); out.push(v[q], e[q], v[(q + 2) % 3], e[q], v[(q + 1) % 3], v[(q + 2) % 3]); }
      else { const q = e.findIndex((s) => s < 0), [a, b, c] = [v[q], v[(q + 1) % 3], v[(q + 2) % 3]], [eb, ec] = [e[(q + 1) % 3], e[(q + 2) % 3]]; out.push(c, ec, eb, a, b, eb, a, eb, ec); }
    }
    m.t = out;
  };
  split(([, y]) => y < 0.12);
  split(([x, y, z]) => z > 0.03 && y > -0.2 && y < 0.1);
  split(([x, y, z]) => z > 0.08 && Math.abs(x) < 0.108 && y > -0.145 && y < 0.03);
  split(([x, y, z]) => z > 0.1 && Math.abs(x) < 0.034 && y > -0.1 && y < -0.045);

  // The front of the head goes onto the new skin, along lines from the middle of the head.
  const O = [0, -0.03, 0];
  const n = P.length;
  const slope = (p, h = 0.0012) => unit([0, 1, 2].map((q) => { const a = [...p], b = [...p]; a[q] += h; b[q] -= h; return skin(...a) - skin(...b); }));
  m.v = Array.from(m.v); m.v.length = n * 3;
  for (let i = 0; i < n; i++) {
    const p = P[i];
    if (isFace(i)) {
      const d = unit(p.map((q, j) => q - O[j]));
      const w = ss(0.1, 0.36, d[2]) * ss(0.17, 0.1, p[1]) * (p[2] < 0.07 ? ss(0.176, 0.165, Math.abs(p[0])) : 1);
      if (w > 0) {
        let far = 0.05; for (let k = 0; k < 60; k++) { const s = skin(...O.map((o, j) => o + d[j] * far)); far -= s * 0.9; if (Math.abs(s) < 1e-5) break; }
        const q = O.map((o, j) => o + d[j] * far), N = slope(q);
        // Inside the lids the eye lies a little deeper; the mouth is a soft fold.
        const ex = (Math.abs(q[0]) - f.eyeX) / f.eyeW, ey = (q[1] - f.eyeY) / (f.eyeW * f.eyeH);
        const eye = ss(1.12, 0.97, Math.hypot(ex, ey)), lid = hill(Math.hypot(ex, ey) - 1.2, 0.16) * ss(-0.6, 0.5, ey);
        const mx = q[0] / f.mouthW, my = q[1] - f.mouthY - 0.0115 * f.smile * (mx * mx - 0.4);
        const fold = hill(my, 0.0032) * ss(1.15, 0.8, Math.abs(mx)) * 0.0014, lip = (hill(my - 0.0055, 0.004) * 0.0012 + hill(my + 0.0065, 0.005) * 0.0022) * ss(0.95, 0.4, Math.abs(mx)), corner = hill(Math.abs(mx) - 1.08, 0.16) * hill(my, 0.006) * 0.0026;
        const push = -eye * 0.0042 + lid * 0.0026 - fold + lip - corner;
        const a = [0.004, 0.01, 0.02, 0.034].reduce((s, h, j) => s + Math.max(0, h - skin(q[0] + N[0] * h, q[1] + N[1] * h, q[2] + N[2] * h)) * [26, 16, 9, 5][j], 0);
        m.true ??= []; m.true[i] = N;
        const goal = q.map((v, j) => v + N[j] * push);
        P[i] = p.map((v, j) => v + (goal[j] - v) * w);
        m.c[i * 4 + 3] = m.c[i * 4 + 3] * (1 - w) + w * Math.max(0.55, 1 - a);
        // How much of the shape's own light it takes, below.
        m.soft ??= []; m.soft[i] = w;
      }
    }
  }
  // Ears, jaw and the underside of the chin are drawn smooth too, without shrinking; the front has its shape already.
  const spots = new Map(), name = P.map(key), by = new Map(), rest = new Map();
  for (let i = 0; i < n; i++) if (isFace(i)) { if (!spots.has(name[i])) spots.set(name[i], []); spots.get(name[i]).push(i); }
  for (let t = 0; t < m.t.length; t += 3) if (isFace(m.t[t])) for (let q = 0; q < 3; q++) { const [a, b] = [name[m.t[t + q]], name[m.t[t + (q + 1) % 3]]]; if (a === b) continue; for (const [u, v] of [[a, b], [b, a]]) { if (!by.has(u)) by.set(u, new Set()); by.get(u).add(v); } }
  const now = new Map([...spots].map(([k, l]) => [k, [...P[l[0]]]]));
  for (const [k, l] of spots) { const w = Math.max(...l.map((i) => m.soft?.[i] ?? 0)), y = P[l[0]][1]; const free = (1 - ss(0.75, 1, w)) * ss(0.14, 0.1, y); if (free > 0 && by.has(k) && by.get(k).size > 2) rest.set(k, free); }
  for (let turn = 0; turn < 24; turn++) {
    const next = []; for (const [k, w] of rest) { const all = [...by.get(k)], p = now.get(k); next.push([k, p.map((v, q) => v + (all.reduce((s, j) => s + now.get(j)[q], 0) / all.length - v) * (turn % 2 ? -0.52 : 0.5) * w)]); }
    for (const [k, p] of next) now.set(k, p);
  }
  for (const [k, l] of spots) for (const i of l) P[i] = [...now.get(k)];
  for (let i = 0; i < n; i++) { const p = P[i]; m.v[i * 3] = C[0] - p[0] * Z; m.v[i * 3 + 1] = C[1] + p[1] * Z; m.v[i * 3 + 2] = -(C[2] + p[2] * Z); }

  // Light: mostly the true shape, a little rounder than it is.
  const sum = new Map(), spot = P.map(key);
  for (let t = 0; t < m.t.length; t += 3) {
    if (!isFace(m.t[t])) continue;
    const [a, b, c] = [0, 1, 2].map((q) => P[m.t[t + q]]), u = b.map((v, q) => v - a[q]), v = c.map((s, q) => s - a[q]);
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let q = 0; q < 3; q++) { const k = spot[m.t[t + q]]; if (!sum.has(k)) sum.set(k, [0, 0, 0]); const s = sum.get(k); for (let j = 0; j < 3; j++) s[j] += x[j]; }
  }
  for (let i = 0; i < n; i++) {
    if (!isFace(i)) continue;
    const w = m.soft?.[i] ?? 0;
    const was = [-m.n[i * 3], m.n[i * 3 + 1], -m.n[i * 3 + 2]], p = P[i];
    // The true shape comes from the forms themselves, with only a hint of the triangles: lids and lips.
    let own = unit(sum.get(spot[i]));
    if (own[0] * (p[0] - O[0]) + own[1] * (p[1] - O[1]) + own[2] * (p[2] - O[2]) < 0) own = own.map((q) => -q);
    const flat = own; if (m.true?.[i]) own = unit(own.map((q, j) => q * 0.12 + m.true[i][j] * 0.88));
    const round = unit([p[0] / 0.17 ** 2, (p[1] + 0.02) / 0.24 ** 2 + 0.7, p[2] / 0.175 ** 2]);
    // The button of the nose is lit by its own shape.
    const k = 0.42 + 0.45 * hill(Math.hypot(p[0], p[1] + 0.0695 - f.noseY), 0.027);
    const lit = unit(own.map((q, j) => (q * k + round[j] * (1 - k)) * w + (rest.has(name[i]) ? flat : was)[j] * (1 - w)));
    m.n[i * 3] = -lit[0]; m.n[i * 3 + 1] = lit[1]; m.n[i * 3 + 2] = -lit[2];
  }
  delete m.soft; delete m.true;
}
