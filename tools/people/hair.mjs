/**
 * Sculpted hair: a few dozen thick locks, each a tapered, grooved ribbon that rises from the scalp, sweeps along
 * it and comes to a point, the way hair is modelled for animated films. Braids, buns and tails stay as baked.
 * Head units, y up, z to the front, x to the head's left and right.
 */
const D = Math.PI / 180, LOCKS = 22, TIE = 35, SIDES = 12;
const SKULL = { c: [0, 0.035, 0], r: [0.169, 0.189, 0.172] };
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
/** Round the head (0 is the face, 90 the right, 180 the back) and up from the middle of the skull, in degrees. */
const toward = (az, el) => [Math.sin(az * D) * Math.cos(el * D), Math.sin(el * D), Math.cos(az * D) * Math.cos(el * D)];
const onSkull = (d, lift) => { const k = 1 / Math.hypot(d[0] / SKULL.r[0], d[1] / SKULL.r[1], d[2] / SKULL.r[2]); return add(SKULL.c, d, k + lift); };
const outOf = (p) => unit(p.map((v, i) => (v - SKULL.c[i]) / SKULL.r[i] ** 2));

/** A smooth line through a handful of points. */
function spline(pts, t) {
  const n = pts.length - 1, f = Math.min(n - 1e-6, t * n), i = Math.floor(f), u = f - i;
  const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(n, i + 2)]];
  return b.map((_, q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u ** 3));
}

/** Everything a style needs to lay hair: `r(a, b)` is a random amount that is the same every time. */
function comb(seed, hat = false) {
  let s = seed; const r = (a = 0, b = 1) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return a + ((b - a) * (s >>> 8)) / 16777216; };
  const out = [];
  /** `pts`: [around, up, lift] on the head, or {at: [x, y, z]} hanging free. */
  const lock = (pts, wide, thick, more = {}) => out.push({ pts: pts.map((p) => (!Array.isArray(p) ? p.at ?? onSkull(unit(p.dir), hat && !p.free ? p.lift * 0.12 : p.lift) : onSkull(toward(p[0], p[1]), hat && p[1] > 20 ? p[2] * 0.12 : p[2]))), wide, thick, steps: 15, root: 0.55, ...more });
  return { r, lock, out };
}

const STYLES = {
  /** Swept over from a part on one side, full on top, ragged at the ends. */
  swoop({ r, lock }, { side = 1, high = 0.05, low = 13, nape = -34, mess = 1 }) {
    for (let i = 0; i < 9; i++) { const a = 180 + (i - 4) * 27; lock([[a * 0.94 + 10, 72, 0.012], [a + r(-6, 6), 38, 0.034], [a + r(-8, 8), 4, 0.022], [a + r(-5, 5), nape + r(-3, 3), 0.014]], 0.08, 0.024, { tip: 0.03, taper: 0.45 }); }
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const a = s * (62 + i * 14); lock([[s * 40 + i * 6 * s, 66, 0.02], [a, 40, 0.03], [a + s * r(0, 6), 16, 0.021], [a + s * r(-2, 8), i < 1 ? -10 : i < 4 ? -2 : -14 - r(0, 6), 0.01 + 0.008 * mess * r()]], i ? 0.07 : 0.04, 0.02, { tip: 0.03, taper: 0.45 }); }
    // The top rises from the part and rolls over to the other side in fat waves, back to front.
    for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) {
      const z = mix(-0.75, 0.62, (i + row * 0.5) / 5.5), k = high * (row ? 0.72 : 1), e = r(-0.03, 0.03);
      lock([{ dir: [side * 0.5, 0.78, z * 0.9], lift: 0.012 }, { dir: [side * 0.2, 0.93, z * 0.85 + 0.04], lift: k * 0.95 }, { dir: [-side * 0.32, 0.84, z * 0.8 + 0.1], lift: k }, { dir: [-side * 0.78, 0.55, z * 0.7 + 0.2 + e], lift: k * 0.72 }, { dir: [-side * 0.95, 0.2 + row * 0.16 + r(-0.05, 0.05), z * 0.6 + 0.3 + e], lift: 0.02 + 0.016 * mess * r() }], 0.096, 0.026, { steps: 20, taper: 0.45, tip: 0.03 });
    }
    // The front of it falls over the brow.
    const lo = Math.sin(low * D);
    for (let i = 0; i < 6; i++) { const f = i / 5, x = mix(0.42, -0.5, f), n = r(-0.02, 0.02); lock([{ dir: [side * 0.45, 0.74, 0.5], lift: 0.012 }, { dir: [side * mix(0.42, 0.05, f), 0.78, 0.66], lift: high }, { dir: [side * mix(0.4, -0.25, f), 0.58, 0.85], lift: high * 0.9 }, { dir: [side * (x + 0.04), 0.36, 0.95], lift: 0.036 }, { dir: [side * (x - 0.24) + n, lo + (f < 0.3 ? 0.1 : 0) + (i % 2 ? 0.1 : -0.07) * mess, 0.95 - Math.abs(x) * 0.25], lift: 0.022 + 0.014 * r() }], 0.08, 0.025, { steps: 20, taper: 0.4, tip: 0.03 }); }
    // Loose ones on top of it all: over the crown, off the far side, at the temples and the nape.
    if (mess > 1.5) {
      for (let i = 0; i < 6; i++) { const z = mix(-0.7, 0.55, i / 5), n = r(-0.12, 0.12); lock([{ dir: [side * 0.3, 0.9, z], lift: high }, { dir: [-side * 0.1, 0.95, z + n], lift: high * 1.35 }, { dir: [-side * 0.55, 0.72, z + 0.1 + n * 2], lift: high * 1.3 }, { dir: [-side * (0.8 + r(0, 0.1)), 0.5, z + 0.16 + n * 3], lift: high * r(1, 1.5) }], 0.05, 0.022); }
      for (let i = 0; i < 4; i++) { const x = mix(0.25, -0.55, i / 3), n = r(-0.12, 0.12); lock([{ dir: [side * 0.25, 0.85, 0.5], lift: high }, { dir: [side * (x + 0.1), 0.66, 0.75], lift: high * 1.3 }, { dir: [side * x, 0.42, 0.9], lift: high * 0.95 }, { dir: [side * x - side * 0.3 + n, lo + r(-0.04, 0.16), 0.92], lift: 0.03 + r(0, 0.02) }], 0.046, 0.02, { taper: 0.3 }); }
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) lock([[s * (100 + i * 22), 30, 0.03], [s * (106 + i * 22), 8, 0.034], [s * (116 + i * 22), -8 - i * 5, 0.026], [s * (128 + i * 22), -15 - i * 7, 0.044]], 0.04, 0.016);
    }
  },
  /** Combed forward from the crown, with a choppy fringe. */
  tousle({ r, lock }, { low = 13, curl = 0, hat = false }) {
    for (let ring = hat ? 1 : 0; ring < 3; ring++) { const n = [8, 11, 14][ring]; for (let i = 0; i < n; i++) {
      const a = ((i + ring * 0.5) / n) * 360 - 180, front = Math.cos(a * D), e0 = [86, 74, 58][ring], e1 = front > 0.45 ? low + [22, 8, 0][ring] : Math.abs(a) < 112 ? [36, 14, -4][ring] : [30, 0, -34][ring];
      const w = r(-6, 6), up = [0.045, 0.036, 0.022][ring];
      lock([[a, e0, 0.014], [a + w * 0.4, mix(e0, e1, 0.4), up], [a + w, mix(e0, e1, 0.75), up * 0.85], [a + w * 1.8 + r(-5, 5), e1 + r(-8, 6), 0.014 + r(0, 0.03)]], [0.084, 0.076, 0.066][ring], 0.025, { curl, taper: 0.35, tip: 0.03, steps: 18 });
    } }
  },
  /** Combed straight back off the brow. */
  slick({ r, lock }) {
    for (let i = 0; i < 11; i++) { const x = (i - 5) / 5, a = x * 62; lock([[a, 33 - Math.abs(x) * 10, 0.004], [a * 1.02, 48 - Math.abs(x) * 14, 0.03], [a * 1.1, 68 - Math.abs(x) * 24, 0.042], [x * 100, 76 - Math.abs(x) * 34, 0.034], [180 - x * 55, 44 - Math.abs(x) * 6, 0.024], [180 - x * 50 + r(-4, 4), 4 + r(-6, 6), 0.012]], 0.078, 0.024, { steps: 20, root: 0.35, tip: 0.03, taper: 0.45 }); }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) lock([[s * (66 + i * 5), 34 - i * 7, 0.008], [s * (98 + i * 7), 26 - i * 5, 0.02], [s * (138 + i * 6), 4 - i * 4, 0.016], [s * (160 + i * 4), -16 - i * 4, 0.01]], 0.066, 0.02, { root: 0.3, tip: 0.03, taper: 0.45 });
    for (let i = 0; i < 6; i++) lock([[180 + (i - 2.5) * 22, 26, 0.012], [180 + (i - 2.5) * 21, 0, 0.022], [180 + (i - 2.5) * 17, -36, 0.01]], 0.064, 0.02);
  },
  /** Drawn back tight to a bun, puffs or tails; `ends` are where the hair is gathered. */
  gathered({ r, lock }, { ends, bangs = 0, part = false, low = 12 }) {
    const n = 26;
    // From a part: down both sides of it to where the hair is tied.
    if (part) for (const s of [-1, 1]) for (let i = 0; i < 10; i++) {
      const q = mix(33, 150, i / 9) * D, start = unit([s * -0.02, Math.sin(q), Math.cos(q)]), end = [...ends].sort((p, o) => s * o[0] - s * p[0])[0], to = unit(add(end, SKULL.c, -1));
      const side = unit([s * 0.95, 0.18 - 0.1 * i / 9, mix(0.42, -0.5, i / 9)]), way = (a, b, t, lift) => ({ at: onSkull(unit(a.map((v, k) => mix(v, b[k], t))), lift) });
      lock([way(start, side, 0, 0.012), way(start, side, 0.4, 0.034), way(start, side, 0.85, 0.028), way(side, to, 0.55, 0.02), way(side, to, 0.98, 0.012)], 0.084, 0.024, { root: 0.8, tip: 0.45, steps: 18 });
    }
    for (let i = 0; i < n; i++) {
      if (part && Math.abs((i / n) * 360 - 175) < 115 === false && Math.cos(((i / n) * 360 - 180) * D) > -0.2) continue;
      const a = (i / n) * 360 - 180 + (part ? 5 : 0), front = Math.cos(a * D), e = front > 0.5 ? 34 : Math.abs(a) < 105 ? mix(8, 30, ss(0, 0.5, front)) : -30;
      if (bangs && front > 0.62) continue;
      const root = onSkull(toward(a, e), 0.004);
      const end = [...ends].sort((p, q) => Math.hypot(...add(p, root, -1)) - Math.hypot(...add(q, root, -1)))[0], to = unit(add(end, SKULL.c, -1));
      const start = toward(a, e), way = (t, lift) => ({ at: onSkull(unit(start.map((v, q) => mix(v, to[q], t))), lift) });
      lock([way(0, -0.004), way(0.3, 0.018), way(0.65, 0.022), way(0.97, 0.014)], 0.076, 0.022, { root: 0.9, tip: 0.5, steps: 14 });
    }
    if (bangs) STYLES.fringe({ r, lock }, { low });
  },
  /** A full fringe down to the brows. */
  fringe({ r, lock }, { low = 12, from = 78 }) {
// Broad locks of different length that part over the brow, then thin ones across them.
    for (const [a, e, w, lean] of [[-54, -14, 0.075, -8], [-37, 0, 0.09, -7], [-17, low - 7, 0.098, -5], [2, low + 3, 0.09, 6], [20, low - 6, 0.098, 6], [39, 1, 0.09, 7], [55, -13, 0.075, 8]]) lock([[a * 0.6, from, 0.012], [a * 0.9, 58, 0.04], [a, 38, 0.04], [a + lean, e - 4, 0.022]], w, 0.024, { tip: 0.02, taper: 0.3, steps: 20 });
    for (let i = 0; i < 6; i++) { const a = -46 + i * 18 + r(-3, 3), s = i % 2 ? 1 : -1; lock([[a * 0.6, from, 0.02], [a * 0.9, 58, 0.05], [a + s * 3, 36, 0.049], [a + s * r(9, 15), low - Math.abs(a) * 0.16 - r(2, 9), 0.034]], 0.034, 0.016, { tip: 0.02, taper: 0.3, steps: 20 }); }
  },
  /**
   * Loose hair, fanned out from a part on one side: low over the brow, close to the head, then down behind the shoulders
   * in one mass. Every lock on a side follows the same big waves (`wave`), so they read as one, and rolls in at the end.
   */
  long({ r, lock }, { end = -0.3, side = 1, wave = 0, bangs = 0, low = 12, full = 1, front = 64, hat = false }) {
    for (let row = 0; row < 2; row++) for (const s of [-1, 1]) for (let i = 0; i < 9 - row; i++) {
      const q = (i + row * 0.5) / 8, F = full * (row ? 0.55 : 1), y = end + 0.05 * Math.sin(q * 7 + s) + r(-0.012, 0.012) + (q < 0.2 ? 0.04 : 0), far = s !== side;
      if (bangs && q < 0.2) continue;
      const f = mix(36, 128, q) * D, from = unit([side * 0.26, Math.sin(f), Math.cos(f)]), to = toward(s * mix(front, 172, Math.pow(q, 0.9)), -2);
      const dip = ss(0.45, 0, q) * (far ? 0.1 : 0.03), way = (t, lift) => ({ dir: from.map((v, n) => mix(v, to[n], t) - (n === 1 ? dip * Math.sin(Math.PI * t) : 0)), lift: lift * F, free: t > 0.55 });
      const top = [0, 0.09, 0.2, 0.32, 0.45, 0.58, 0.72, 0.86, 1].map((t) => way(t, 0.008 + 0.038 * ss(0, 0.42, t) - 0.016 * ss(0.62, 1, t)));
      const p = onSkull(unit(to), 0.03 * F), steps = [], n = Math.max(3, Math.round((-0.03 - y) / 0.04));
      for (let h = 1; h <= n; h++) {
        const d = h / n, Y = mix(p[1] - 0.02, y, d), deep = ss(-0.1, -0.26, Y), A = wave * ss(-0.03, -0.2, Y) * (1 + 0.25 * d), w = -Y * 17 + (s > 0 ? 0.3 : 0) - 0.7;
        const X = p[0] * mix(1, 1.12, deep) + s * (0.02 * full * Math.sin(Math.PI * Math.min(1, d * 1.1)) * (wave ? 0.4 : 1) + A * Math.sin(w) * (0.5 + 0.5 * Math.min(1, Math.abs(p[0]) / 0.15)));
        const Z = mix(p[2], Math.min(p[2], -0.085 + (p[2] + 0.1) * 0.35), deep) + A * 0.45 * Math.cos(w) * (row ? 1 : 0.7);
        const roll = wave ? 0 : ss(0.6, 1, d) * 0.028; steps.push({ at: [X * (1 - roll / 0.19), Y, Z - Math.sign(Z + 0.02) * roll * 0.5] });
      }
      if (wave) { const l = steps[n - 1].at, t = steps[n - 2].at, o = Math.sign(l[0] - t[0]) || s; steps.push({ at: [l[0] + o * 0.022, l[1] - 0.012, l[2]] }, { at: [l[0] + o * 0.036, l[1] + 0.012, l[2] + 0.006] }); }
      lock([...top, ...steps], 0.124 - row * 0.03, row ? 0.02 : 0.028, { steps: 22 + n * 2 + (wave ? 5 : 0), root: 0.6, taper: 0.82, tip: 0.2 });
    }
    // Long strands that frame the face, in front of the ears, and a few loose ones over the brow.
    for (const s of [-1, 1]) lock([[s * 34, 60, 0.008], [s * 56, 34, 0.012], [s * 66, 6, 0.014], { at: [s * 0.163, -0.1, 0.082] }, { at: [s * 0.158, -0.2, 0.07] }, { at: [s * 0.138, -0.3 - r(0, 0.03), 0.078] }], 0.05, 0.02, { steps: 26, taper: 0.45, tip: 0.03 });
// Curtain bangs: from the part to both sides, over the ends of the brows.
    if (!bangs) for (const s of [side]) for (let i = hat ? 1 : 0; i < 2; i++) { const a = side * 13; lock([[a + s * 2, 64, 0.034 * full], [mix(a, s * (30 + i * 11), 0.45), 48 - i * 2, 0.056 * full], [s * (27 + i * 10), 24 - i * 4, 0.05], [s * (37 + i * 8), 4 - i * 6, 0.036], [s * (46 + i * 6), -9 - i * 7, 0.046]], 0.066, 0.02, { steps: 22, root: 0.5, taper: 0.4, tip: 0.03 }); }
    if (bangs) STYLES.fringe({ r, lock }, { low });
  },
  /** A cloud of fat curls. `balls`: where, how big. */
  cloud({ r, out }, { balls, cut = () => true, size = 0.03 }) {
    for (const { c, R, n } of balls) {
      out.push({ ball: c, R: R.map((q) => q * 0.97) });
      for (let i = 0; i < n; i++) {
        const y = 1 - (2 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996 + r(-0.2, 0.2), d = [q * Math.cos(a), y, q * Math.sin(a)];
        const p = c.map((v, j) => v + d[j] * R[j]);
        if (!cut(p)) continue;
        const N = unit(d.map((v, j) => v / R[j])), U = unit(cross(N, unit([r(-1, 1), r(-1, 1), r(-1, 1)]))), V = cross(N, U), S = size * r(0.85, 1.2), pts = [];
        for (let k = 0; k <= 6; k++) { const w = (k / 6) * 5.2, l = S * (0.72 - 0.05 * k); pts.push(add(add(add(p, U, Math.cos(w) * l), V, Math.sin(w) * l), N, -0.012 + 0.003 * k + S * 0.25)); }
        out.push({ pts, wide: S * 1.05, thick: S * 0.42, steps: 9, root: 0.7, tip: 0.55, about: c, sides: 6 });
      }
    }
  },
};

const brow = ([x, y, z]) => !(y < -0.03 && z > -0.12) && !(z > 0.05 && y < 0.13 - Math.abs(x) * 0.3) && !(Math.abs(x) > 0.1 && z > -0.075 && y < 0.06);
const cast = {
  max: (h) => STYLES.swoop(h, { side: 1, high: 0.05, low: 1, mess: 1.3 }),
  omar: (h) => STYLES.swoop(h, { side: -1, high: 0.052, low: 3, mess: 1.1 }),
  leo: (h) => STYLES.swoop(h, { side: -1, high: 0.044, low: 6, mess: 0.8 }),
  dev: (h) => STYLES.swoop(h, { side: 1, high: 0.058, low: 2, mess: 1.4 }),
  finn: (h) => STYLES.tousle(h, { low: 3 }),
  sam: (h) => STYLES.tousle(h, { low: 11, hat: true }),
  teo: (h) => STYLES.tousle(h, { low: 14, hat: true, curl: 1 }),
  hugo: (h) => STYLES.slick(h),
  theo: (h) => STYLES.cloud(h, { size: 0.036, cut: brow, balls: [{ c: [0, 0.05, -0.008], R: [0.176, 0.2, 0.182], n: 84 }] }),
  amara: (h) => STYLES.cloud(h, { size: 0.056, cut: brow, balls: [{ c: [0, 0.07, -0.03], R: [0.245, 0.225, 0.215], n: 84 }] }),
  cole: (h) => STYLES.cloud(h, { size: 0.05, cut: brow, balls: [{ c: [0, 0.075, -0.02], R: [0.21, 0.22, 0.2], n: 84 }] }),
  nia: (h, e) => { STYLES.gathered(h, { ends: e }); STYLES.cloud(h, { size: 0.042, balls: e.map((c) => ({ c: add(c, unit(add(c, SKULL.c, -1)), 0.07), R: [0.088, 0.084, 0.084], n: 30 })) }); },
  mei: (h) => STYLES.long(h, { end: -0.15, bangs: 1, low: 11 }),
  sofia: (h) => STYLES.long(h, { end: -0.66, side: 1, wave: 0.04, front: 78 }),
  kai: (h) => STYLES.long(h, { end: -0.17, side: -1, full: 0.85 }),
  lila: (h) => STYLES.long(h, { end: -0.42, side: 1, wave: 0.026, full: 0.8, hat: true }),
  noa: (h) => STYLES.long(h, { end: -0.86, side: -1, wave: 0.03, full: 1.1, front: 74, bangs: 1, low: 5 }),
  june: (h, e) => STYLES.gathered(h, { ends: e, part: true }),
  pip: (h, e) => STYLES.gathered(h, { ends: e, bangs: 1 }),
  ivy: (h, e) => STYLES.gathered(h, { ends: e, bangs: 1 }),
  ruby: (h, e) => STYLES.gathered(h, { ends: e, bangs: 1 }),
  wren: (h, e) => STYLES.gathered(h, { ends: e }),
  bea: (h, e) => STYLES.gathered(h, { ends: e, part: true }),
};
/** What stays of the baked hair: whatever hangs or sits off the head. Curly puffs and loose hair are made new. */
const keeps = new Set(['june', 'pip', 'ivy', 'ruby', 'wren', 'bea']);

export function dress(m, { center: C, scale: Z }, id) {
  if (!cast[id]) return;
  const read = (i) => [-(m.v[i * 3] - C[0]) / Z, (m.v[i * 3 + 1] - C[1]) / Z, (-m.v[i * 3 + 2] - C[2]) / Z];
  const n = m.v.length / 3, hair = [], shapes = new Map(), ties = new Map();
  for (let i = 0; i < n; i++) {
    const list = m.c[i * 4 + 2] === LOCKS ? shapes : m.c[i * 4] === TIE ? ties : null; if (!list) continue;
    if (list === shapes) hair.push(i); if (!list.has(m.k[i])) list.set(m.k[i], []); list.get(m.k[i]).push(i);
  }
  const mid = (l) => l.map(read).reduce((s, p) => add(s, p, 1 / l.length), [0, 0, 0]);
  // Ties next to each other hold one tail.
  const ends = []; for (const l of ties.values()) { const p = mid(l); if (!ends.some((q) => Math.hypot(...add(p, q, -1)) < 0.09)) ends.push(p); }
  const off = (p) => Math.hypot(...p.map((v, i) => (v - SKULL.c[i]) / SKULL.r[i]));
  const stay = new Set(keeps.has(id) ? [...shapes].filter(([, l]) => l.reduce((s, i) => s + off(read(i)), 0) / l.length > 1.32 && (id !== 'wren' || mid(l)[1] > 0.1)).map(([k]) => k) : []);
  m.t = m.t.filter((_, q) => { const i = m.t[q - (q % 3)]; return m.c[i * 4 + 2] !== LOCKS || stay.has(m.k[i]); });
  // A braid is tied off at its far end as well: hair is gathered where the tail leaves the head.
  if (id === 'june') ends.splice(0, ends.length, [-0.165, -0.1, -0.03], [0.165, -0.1, -0.03]);

  const h = comb([...id].reduce((s, c) => Math.imul(s, 31) + c.charCodeAt(0), 7) >>> 0, ['sam', 'teo', 'lila'].includes(id));
  cast[id](h, ends);
  const [slotA, slotB] = [m.c[hair[0] * 4], m.c[hair[0] * 4 + 1]];
  const old = hair.filter((_, i) => i % 5 === 0).map((i) => [read(i), i]);
  let shape = m.k.reduce((a, b) => Math.max(a, b), 0);
  const put = (p, nrm, shade, u, tip) => {
    const i = m.v.length / 3;
    m.v.push(C[0] - p[0] * Z, C[1] + p[1] * Z, -(C[2] + p[2] * Z)); m.n.push(-nrm[0], nrm[1], -nrm[2]);
    m.c.push(slotA, slotB, LOCKS, shade); m.e.push(u, tip); m.k.push(shape);
    // It moves like the hair that was there before it.
    let best = 9, who = old[0][1]; if (p[1] < -0.08) for (const [q, j] of old) { const l = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (l < best) { best = l; who = j; } } else who = -1;
    for (let q = 0; q < 4; q++) { m.j.push(who < 0 ? (q ? 0 : 4) : m.j[who * 4 + q]); m.w.push(who < 0 ? (q ? 0 : 1) : m.w[who * 4 + q]); }
    return i;
  };
  for (const l of h.out) {
    shape++;
    if (l.ball) {
      const [A, B] = [20, 12], at = [];
      for (let b = 0; b <= B; b++) for (let a = 0; a <= A; a++) { const d = [Math.sin((b / B) * Math.PI) * Math.cos((a / A) * 2 * Math.PI), Math.cos((b / B) * Math.PI), Math.sin((b / B) * Math.PI) * Math.sin((a / A) * 2 * Math.PI)]; let p = d.map((v, j) => l.ball[j] + v * l.R[j]); if (p[2] > 0.0 && p[1] < 0.13 && id !== 'nia') p = add(SKULL.c, add(p, SKULL.c, -1), Math.min(1, 0.8 / Math.max(0.01, off(p)))); else if (p[1] < 0.02 && p[2] > -0.07 && id !== 'nia') p = add(SKULL.c, add(p, SKULL.c, -1), Math.min(1, 0.8 / off(p))); at.push(put(p, unit(d), 0.72, a, 0)); }
      for (let b = 0; b < B; b++) for (let a = 0; a < A; a++) { const i = b * (A + 1) + a; m.t.push(at[i], at[i + 1], at[i + A + 1], at[i + 1], at[i + A + 2], at[i + A + 1]); }
      continue;
    }
    const sides = l.sides ?? SIDES, rows = [], strands = Math.max(3, l.wide * 130), u0 = 2 + h.r(0, 90);
    for (let k = 0; k <= l.steps; k++) {
      // Closer together at the end, where the tip rounds off.
      const t = 1 - (1 - k / l.steps) ** 1.25, p = spline(l.pts, t), along = unit(add(spline(l.pts, Math.min(1, t + 0.02)), spline(l.pts, Math.max(0, t - 0.02)), -1));
      let N = l.about ? unit(add(p, l.about, -1)) : p[1] < -0.02 ? unit([p[0], 0.0, p[2]]) : outOf(p);
      N = unit(add(N, along, -dot(N, along))); const X = cross(along, N);
      const taper = (1 - (l.flat ?? 0) * ss(0.45, 0.7, t)) * (l.root + (1 - l.root) * ss(0, 0.3, t)) * mix(1, l.tip ?? 0.04, Math.pow(ss(l.taper ?? 0.5, 1, t), 1.35));
      const end = taper * ((l.tip ?? 0) > 0.09 ? Math.sqrt(Math.max(0.004, 1 - Math.max(0, (t - 0.84) / 0.16) ** 2)) : 1);
      const sway = l.curl ? Math.sin(t * 9 + u0) * 0.011 * t : 0;
      const row = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * 2 * Math.PI, [ca, sa] = [Math.cos(a), Math.sin(a)];
        // Round above with two soft grooves, nearly flat below.
        const groove = sa > 0 ? 1 - 0.1 * Math.cos(ca * 7.5) ** 2 * sa : 0.35;
        const q = add(add(p, X, ca * l.wide * 0.5 * end + sway), N, sa * l.thick * groove * Math.pow(end, 0.7));
        const own = unit(add(X.map((v) => (v * ca) / (l.wide * 0.5)), N, sa / (l.thick * (sa > 0 ? 1 : 0.35))));
        // The light falls on the hair as one round mass, with only a hint of the single lock: that is what makes it look combed.
        const all = l.about ? unit(add(q, l.about, -1)) : unit(outOf(q).map((v, j) => mix(v, unit([q[0], 0, q[2] + 0.04])[j], ss(0.02, -0.1, q[1]))));
        const nr = unit(own.map((v, j) => v * (l.about ? 0.6 : 0.2) + all[j] * (l.about ? 0.4 : 0.8)));
        row.push([q, nr, mix(l.about ? 0.7 : 0.84, 1.02, ss(-0.4, 0.7, sa)) * mix(0.93, 1, ss(0, 0.3, t)), u0 + ((ca + 1) / 2) * strands, Math.max(0, t - 0.35) * 0.7]);
      }
      rows.push(row.map((v) => put(...v)));
    }
    for (let k = 0; k < l.steps; k++) for (let s = 0; s < sides; s++) { const [a, b, c, d] = [rows[k][s], rows[k][(s + 1) % sides], rows[k + 1][s], rows[k + 1][(s + 1) % sides]]; m.t.push(a, c, b, b, c, d); }
  }
}
