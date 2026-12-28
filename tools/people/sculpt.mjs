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

/** A smooth curve through [at, value] pairs that never swings past them. */
export const curve = (pts) => {
  const n = pts.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  for (let i = 0; i < n; i++) m.push(!i ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, u = 1 - t;
    return pts[i][1] * (1 + 2 * t) * u * u + m[i] * h * t * u * u + pts[i + 1][1] * t * t * (3 - 2 * t) - m[i + 1] * h * t * t * u;
  };
};

/**
 * The head as an artist lays it out: the outline from the front (`wide`), the profile (`front`), the line of the jaw from
 * the ear to the chin (`back`) and where it is widest (`mid`), each a curve over the height. Nose and lips stand out of it.
 */
export function skinOf(f) {
  const g = f.girl, j = f.jaw, c = f.cheek, e = f.low, n = f.nose, ny = f.noseAt, my = f.mouthY;
  const wide = curve(g
    ? [[e, 0], [e + 0.003, 0.022 * j], [e + 0.01, 0.04 * j], [e + 0.022, 0.062 * j], [e + 0.042, 0.092 * j], [e + 0.066, 0.119 * j], [e + 0.095, 0.14 * c], [e + 0.128, 0.151 * c], [-0.03, 0.155], [0, 0.163], [0.035, 0.167], [0.1, 0.157], [0.18, 0.106], [0.222, 0]]
    : [[e, 0], [e + 0.003, 0.028 * j], [e + 0.01, 0.047 * j], [e + 0.022, 0.07 * j], [e + 0.044, 0.101 * j], [e + 0.07, 0.124 * j], [e + 0.1, 0.14 * c], [e + 0.135, 0.151 * c], [-0.03, 0.156], [0, 0.163], [0.035, 0.167], [0.1, 0.157], [0.18, 0.106], [0.222, 0]]);
  const front = curve([[e, 0.12], [e + 0.003, 0.136], [e + 0.01, 0.146], [e + 0.021, 0.15], [my - 0.018, 0.147], [my, 0.15], [ny - 0.012, 0.152], [ny + 0.02, 0.156], [-0.03, 0.157], [-0.005, 0.163], [0.035, 0.169], [0.08, 0.165], [0.13, 0.147], [0.18, 0.108], [0.222, 0]]);
  const back = curve([[e, 0.112], [e + 0.01, 0.08], [e + 0.03, 0.03], [e + 0.055, -0.02], [e + 0.085, -0.075], [-0.06, -0.15], [0.035, -0.17], [0.1, -0.16], [0.18, -0.108], [0.222, 0]]);
  const mid = curve([[e, 0.116], [e + 0.01, 0.1], [e + 0.03, 0.066], [e + 0.055, 0.034], [e + 0.085, 0.012], [-0.06, 0], [0.222, 0]]);
  // How far the nose stands out along its ridge, and how wide it is there.
  const ridge = curve([[ny - 0.013, 0], [ny - 0.0075, 0.006 * n], [ny - 0.0025, 0.0195 * n], [ny + 0.002, 0.0222 * n], [ny + 0.008, 0.0195 * n], [ny + 0.028, 0.0105 * n], [ny + 0.05, 0.004], [ny + 0.075, 0]]);
  const sides = curve([[ny - 0.01, 0.012], [ny, 0.0118 * f.wide], [ny + 0.02, 0.0088], [ny + 0.06, 0.013]]);
  const L = g ? 1 : 0.62, lips = curve([[my - 0.022, 0], [my - 0.0155, -0.0016], [my - 0.0095, 0.0066 * L], [my - 0.0055, 0.0074 * L], [my - 0.0003, 0.0022 * L], [my + 0.0042, 0.0078 * L], [my + 0.0078, 0.006 * L], [my + 0.014, 0.0004], [my + 0.02, 0]]);
  const out = (x, y) => ridge(y) * hill(x, sides(y)) + lips(y) * Math.exp(-((x / (f.mouthW * 0.72)) ** 4)) - 0.0055 * hill(x - f.eyeX, 0.042) * hill(y - f.eyeY - 0.004, 0.026);
  return (X, y, z) => {
    const x = Math.abs(X); if (y <= e + 2e-4 || y >= 0.2215) return 0.02;
    const m = mid(y), q = z > 0.04 ? z - out(x, y) * ss(0.04, 0.1, z) : z, r = Math.max(5e-4, q > m ? front(y) - m : m - back(y));
    return (Math.pow(Math.pow(x / Math.max(5e-4, wide(y)), 2.25) + Math.pow(Math.abs(q - m) / r, 2.25), 1 / 2.25) - 1) * 0.12;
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
  split(([x, y, z]) => z > 0.1 && Math.abs(x) < 0.034 && y > -0.16 && y < -0.05);

  // The front of the head goes onto the new skin, along lines from the middle of the head.
  const O = [0, -0.03, 0];
  const n = P.length;
  const slope = (p, h = 0.0012) => unit([0, 1, 2].map((q) => { const a = [...p], b = [...p]; a[q] += h; b[q] -= h; return skin(...a) - skin(...b); }));
  m.v = Array.from(m.v); m.v.length = n * 3;
  for (let i = 0; i < n; i++) {
    const p = P[i];
    if (isFace(i)) {
      const d = unit(p.map((q, j) => q - O[j]));
      const w = Math.max(ss(0.1, 0.36, d[2]), ss(-0.42, -0.12, d[2]) * ss(-0.075, -0.105, p[1]) * ss(-0.235, -0.205, p[1])) * ss(0.17, 0.1, p[1]) * (p[2] < 0.07 ? ss(0.176, 0.165, Math.abs(p[0])) : 1);
      if (w > 0) {
// From outside inward, so that nothing that stands out is missed.
        const at = (r) => skin(...O.map((o, j) => o + d[j] * r)); let far = 0.26; while (far > 0.03 && at(far) > 0) far -= 0.002;
        for (let lo = far, hi = far + 0.002, k = 0; k < 18; k++) { far = (lo + hi) / 2; if (at(far) > 0) hi = far; else lo = far; }
        const q = O.map((o, j) => o + d[j] * far), N = slope(q);
        // Inside the lids the eye lies a little deeper; the mouth is a soft fold.
        const ex = (Math.abs(q[0]) - f.eyeX) / f.eyeW, ey = (q[1] - f.eyeY) / (f.eyeW * f.eyeH);
        const eye = ss(1.12, 0.97, Math.hypot(ex, ey)), lid = hill(Math.hypot(ex, ey) - 1.2, 0.16) * ss(-0.6, 0.5, ey);
        const mx = q[0] / f.mouthW, my = q[1] - f.mouthY - 0.0115 * f.smile * (mx * mx - 0.4);
        const fold = hill(my, 0.0032) * ss(1.15, 0.8, Math.abs(mx)) * 0.0014, lip = (hill(my - 0.0055, 0.004) * 0.0012 + hill(my + 0.0065, 0.005) * 0.0022) * ss(0.95, 0.4, Math.abs(mx)), corner = hill(Math.abs(mx) - 1.08, 0.16) * hill(my, 0.006) * 0.0026;
        const push = -eye * 0.0022 + lid * 0.001 - corner * 0.4;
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
  // Ears are drawn small.
  for (let i = 0; i < n; i++) if (isFace(i)) { const [x, y, z] = P[i], k = ss(0.15, 0.172, Math.abs(x)) * ss(-0.14, -0.12, y) * ss(0.05, 0.03, y) * 0.26; if (k) P[i] = [x + (Math.sign(x) * 0.16 - x) * k, y + (-0.035 - y) * k, z + (-0.008 - z) * k]; }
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
    // Clean skin: the whole face, back to the ears, is lit as one calm form.
    const w = Math.max(m.soft?.[i] ?? 0, ss(-0.09, -0.05, P[i][2]) * ss(0.168, 0.158, Math.abs(P[i][0])) * ss(-0.215, -0.195, P[i][1]) * ss(0.17, 0.1, P[i][1]));
    const was = [-m.n[i * 3], m.n[i * 3 + 1], -m.n[i * 3 + 2]], p = P[i];
    // The true shape comes from the forms themselves, with only a hint of the triangles: lids and lips.
    let own = unit(sum.get(spot[i]));
    if (own[0] * (p[0] - O[0]) + own[1] * (p[1] - O[1]) + own[2] * (p[2] - O[2]) < 0) own = own.map((q) => -q);
    const flat = own; if (m.true?.[i]) own = unit(own.map((q, j) => q * 0.12 + m.true[i][j] * 0.88));
    const round = unit([p[0] / 0.17 ** 2, (p[1] + 0.12) / 0.26 ** 2 + 2.4, p[2] / 0.175 ** 2]);
    // The button of the nose is lit by its own shape.
    const k = 0.2 + 0.16 * hill(Math.hypot(p[0], p[1] - f.noseAt), 0.02);
    const lit = unit(own.map((q, j) => (q * k + round[j] * (1 - k)) * w + (rest.has(name[i]) ? flat : was)[j] * (1 - w)));
    m.n[i * 3] = -lit[0]; m.n[i * 3 + 1] = lit[1]; m.n[i * 3 + 2] = -lit[2];
  }
  delete m.soft; delete m.true;
}
