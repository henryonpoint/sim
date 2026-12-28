/** A modern wardrobe, cut from the folds of the drawn clothes and fitted to both bodies. */
import { find, KIND, SLOT, vrm, wear } from './bodies.mjs';
import { box, carry, clamp, clear, cut, hem, islands, J, join, keep, mark, mix, N, nearest, neighbors, skeleton, smoothNormals, ss, surface, evenRim, rings } from './kit.mjs';

const { abs, max, min, hypot, atan2, sin, cos, PI } = Math;
const low = (p, f) => cut(p, f).low, high = (p, f) => cut(p, f).high;

export function wardrobe(dir, body, other) {
  const { kind, joints: at, surface: skin } = body, her = kind === 'her';
  const y = (name, k = 0) => at[name][1] + k, waist = mix(at.torso[1], at.chest[1], her ? 0.35 : 0.1);
  /** A piece of somebody's clothes, on this body. */
  const take = (file, re, options = {}) => {
    const o = vrm(dir, file), from = { at: skeleton(o.at), raw: o.at }, his = /male$|fumiriya/.test(file) && !/female/.test(file);
    return carry(find(o, re), from, body, kind, { fit: his === !her ? {} : body.fit, ...options });
  };
  const uv = (p, pass) => keep(p, (t) => { const m = [0, 1].map((c) => t.reduce((s, i) => s + p.uv[i * 2 + c], 0) / 3); return pass(m[0], m[1]); });
  const top = (p, a = SLOT.top, b = SLOT.top2) => wear(p, a, b, KIND.cloth);
  const puff = (p, d) => { const n = p.v.length / 3; for (let i = 0; i < n; i++) { const k = typeof d === 'function' ? d([p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]]) : d; for (let a = 0; a < 3; a++) p.v[i * 3 + a] += p.n[i * 3 + a] * k; } return p; };
  const cell = (p, c) => ((p.cell = c), p);
  /** Cloth that lies close: the skin itself, a little further out. White paper in the atlas, so light alone draws it. */
  const close = (pass, out = 0.006) => { const s = { v: Float64Array.from(body.skin.v), n: Float64Array.from(body.skin.n), uv: Float64Array.from(body.skin.uv), w: Float64Array.from(body.skin.w), f: body.skin.f }; const p = pass(s); smoothNormals(p); return cell(puff(p, out), 'paper'); };
  const armX = (k) => mix(at.arm0[0], at.fore0[0], k), foreX = (k) => mix(at.fore0[0], at.hand0[0], k);
  const sleeves = (p, x) => low(p, ([px]) => abs(px) - abs(x));

  // --- Tops -----------------------------------------------------------------
  const hoodieRaw = cell(take('hairsample_male', /Tops/), 'hoodie');
  clear(hoodieRaw, skin, 0.008);
  const pieces = islands(hoodieRaw), strings = pieces.slice(1), shell = pieces[0];
  const isHood = (u, v) => u > 0.27 && u < 0.73 && v < 0.42;
  const hood = uv(shell, isHood), coat = uv(shell, (u, v) => !isHood(u, v));
  const ribs = (p) => mark(p, 'b', SLOT.top2);
  /** The open edge at the neck, drawn up into a ribbed collar. */
  const collar = (p, tall = 0.022, gap = 0.007, slot = SLOT.top2) => {
    const neck = at.neck[1], edge = rim(p, ([x, py, z]) => hypot(x, z - at.neck[2]) < 0.125 && py > at.chest[1] + 0.1), rows = 4, v = [], n = [], u = [], w = [], f = [];
    if (edge.length < 8) return p;
    const c = [0, at.neck[2]]; const ring = edge.map((i) => [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2], i]).sort((a, b) => atan2(a[0], a[2] - c[1]) - atan2(b[0], b[2] - c[1]));
    const M = 40, line = Array.from({ length: M }, (_, k) => { const a = -PI + (k / M) * 2 * PI; let s = [0, 0, 0], sum = 0; for (const q of ring) { let d = atan2(q[0], q[2] - c[1]) - a; d = atan2(sin(d), cos(d)); const g = Math.exp(-((d / 0.16) ** 2)); sum += g; for (let i = 0; i < 3; i++) s[i] += q[i] * g; } return s.map((x) => x / sum); });
    line.forEach((q) => { for (let r = 0; r <= rows; r++) {
      const k = r / (rows - 1), last = r === rows; let pt = [q[0], q[1] + (last ? 1 : k) * tall - 0.004, q[2]]; const h = nearest(skin, pt);
      const want = mix(max(h.side, gap), gap, last ? 1 : ss(0, 1, k)) - (last ? 0.004 : 0), out = r === 0 ? h.side + 0.002 : want + sin(PI * clamp(k)) * 0.003;
      pt = h.point.map((x, i) => x + h.normal[i] * out); v.push(...pt); n.push(...h.normal); u.push(0.5, 0.5); const row = new Array(N).fill(0); row[J.chest] = 0.55 * (1 - 0.4 * k); row[J.neck] = 1 - row[J.chest]; w.push(...row);
    } });
    const R = rows + 1; for (let i = 0; i < M; i++) for (let r = 0; r < rows; r++) { const [a, b] = [i * R + r, ((i + 1) % M) * R + r]; f.push(a, b, a + 1, b, b + 1, a + 1); }
    const band = cell(wear({ v: Float64Array.from(v), n: Float64Array.from(n), uv: Float64Array.from(u), w: Float64Array.from(w), f }, slot, slot, KIND.cloth), 'paper');
    smoothNormals(band); outward(band);
    return [p, band];
  };
  const outward = (p) => { let s = 0; for (let i = 0; i < p.v.length / 3; i++) { const h = nearest(skin, [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]]); s += h.normal[0] * p.n[i * 3] + h.normal[1] * p.n[i * 3 + 1] + h.normal[2] * p.n[i * 3 + 2]; } if (s < 0) { for (let i = 0; i < p.f.length; i += 3) [p.f[i], p.f[i + 1]] = [p.f[i + 1], p.f[i]]; for (let i = 0; i < p.n.length; i++) p.n[i] *= -1; } return p; };

  const out = {}, hips = at.hips[1];
  const hoodie = () => [top(join(coat, hood)), ...strings.map((s) => cell(top(join(s), SLOT.top2), 'paper'))];
  out.hoodie = { group: 'top', sleeve: foreX(0.95), parts: hoodie() };
  /**
   * A knitted top cut from the body itself: it hangs straight down from the chest, with sleeves as wide as asked.
   * `ease` is how loose it is, `end` where the sleeve stops, `neck` how wide the neck is cut.
   */
  const neckline = (neck, drop) => ([x, py, z]) => py - (at.neck[1] - (neck - 0.05) * 0.8 + max(0, hypot(max(0, abs(x) - 0.045), 0.012) - 0.012) * 1.3 + (z - at.neck[2]) * 0.42 - (z < at.neck[2] ? drop * ss(0.08, 0, abs(x)) * 0.8 : 0));
  /** Lets cloth span the small hollows of what it lies on. */
  const calm = (p, rounds = 6, off = 0.005) => { const near = neighbors(p), key = (i) => [0, 1, 2].map((a) => Math.round(p.v[i * 3 + a] * 2e4)).join(), held = new Set(rim(p, () => true).map(key)), fixed = Array.from(near, (_, i) => held.has(key(i))); for (let r = 0; r < rounds; r++) { const v = Float64Array.from(p.v); near.forEach((o, i) => { if (fixed[i] || !o.length) return; for (let a = 0; a < 3; a++) { let m = 0; for (const q of o) m += v[q * 3 + a]; p.v[i * 3 + a] = mix(v[i * 3 + a], m / o.length, 0.55); } }); } clear(p, skin, off); return smoothNormals(p); };
  const loose = ({ to = hips - 0.03, end = armX(0.62), ease = 0.012, sleeve = 0.35, neck = 0.066, drop = 0.03, gather = 0 } = {}) => {
    const s = { v: Float64Array.from(body.skin.v), n: Float64Array.from(body.skin.n), uv: Float64Array.from(body.skin.uv), w: Float64Array.from(body.skin.w), f: body.skin.f }, z0 = at.chest[2], shoulder = abs(at.arm0[0]), pit = at.chest[1] + (her ? 0.075 : 0.085);
    let p = sleeves(s, end); p = high(p, ([, py]) => py - to);
    // The neck is cut along a slanting line: low at the throat, high at the nape.
p = low(p, neckline(neck, drop));
    smoothNormals(p);
    // How far the body reaches at every height and in every direction; cloth spans the hollows and falls from there.
    const M = 48, H = 40, top2 = pit, dirs = Array.from({ length: M }, (_, k) => [sin((k / M) * 2 * PI), cos((k / M) * 2 * PI)]), reach = Array.from({ length: H }, () => new Float64Array(M).fill(0.05)), v0 = body.skin.v;
    for (let i = 0; i < v0.length; i += 3) { const [x, py, z] = [v0[i], v0[i + 1], v0[i + 2] - z0]; if (abs(x) > shoulder + 0.03 || py > top2 + 0.02 || py < to - 0.02) continue; const h = ((top2 - py) / (top2 - to)) * (H - 1); for (const r of [Math.floor(h), Math.ceil(h)]) if (r >= 0 && r < H) for (let k = 0; k < M; k++) reach[r][k] = max(reach[r][k], x * dirs[k][0] + z * dirs[k][1]); }
    const fall = ((top2 - to) / (H - 1)) * 0.2; for (let r = 1; r < H; r++) for (let k = 0; k < M; k++) reach[r][k] = max(reach[r][k], reach[r - 1][k] - fall);
    const hull = reach.map((h) => Float64Array.from({ length: M }, (_, k) => { let m = 9; for (let j = -10; j <= 10; j++) m = min(m, h[(k + j + M) % M] / cos((j / M) * 2 * PI)); return m; }));
    const n = p.v.length / 3;
    for (let i = 0; i < n; i++) {
      const [x, py, z] = [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]], arm = ss(shoulder - 0.005, shoulder + 0.045, abs(x)) * ss(at.chest[1], at.chest[1] + 0.06, py); let q = [x, py, z].map((c, a) => c + p.n[i * 3 + a] * (0.006 + ease * 0.4));
      const down = ss(pit + 0.03, pit - 0.05, py) * (1 - arm);
      if (down > 0) { const h = clamp((top2 - py) / (top2 - to)) * (H - 1), r = min(H - 2, Math.floor(h)), g = ((atan2(x, z - z0) / (2 * PI) + 1) % 1) * M, k = Math.floor(g), R = mix(mix(hull[r][k % M], hull[r][(k + 1) % M], g - k), mix(hull[r + 1][k % M], hull[r + 1][(k + 1) % M], g - k), h - r); const low2 = ss(to + 0.09, to, py), a = atan2(x, z - z0), fold = (sin(a * 7 + 1) * 0.5 + sin(a * 12)) * 0.0022 * ss(pit, to, py) * (1 - low2 * 0.5); const l = R + 0.006 + ease - low2 * gather + fold; q = [mix(q[0], sin(a) * l, down), q[1], mix(q[2], z0 + cos(a) * l, down)]; }
      if (arm > 0) { const s0 = x < 0 ? '0' : '1', t = clamp((abs(x) - shoulder) / (abs(at.hand0[0]) - shoulder)), A = t < 0.5 ? at[`arm${s0}`] : at[`fore${s0}`], B = t < 0.5 ? at[`fore${s0}`] : at[`hand${s0}`], u = clamp((x - A[0]) / (B[0] - A[0])), c = [mix(A[1], B[1], u), mix(A[2], B[2], u)], wide = sleeve * ss(0, 0.05, abs(x) - shoulder + 0.01) * (1 - ss(0.07, 0.01, abs(end) - abs(x)) * (gather ? 0.75 : 0)), pull = 1 + wide * arm; q = [q[0], c[0] + (q[1] - c[0]) * pull - 0.004 * arm * sleeve, c[1] + (q[2] - c[1]) * pull]; }
      for (let a = 0; a < 3; a++) p.v[i * 3 + a] = q[a];
    }
    // Knit bridges what lies under it.
    const near = neighbors(p), edge = new Set(rim(p, () => true)), ids = new Map(); { const key = (i) => [0, 1, 2].map((a) => Math.round(p.v[i * 3 + a] * 2e4)).join(), held = new Set([...edge].map(key)); for (let i = 0; i < n; i++) ids.set(i, held.has(key(i))); }
    for (let round = 0; round < 6; round++) { const v = Float64Array.from(p.v); near.forEach((o, i) => { if (ids.get(i) || !o.length) return; for (let a = 0; a < 3; a++) { let m = 0; for (const q of o) m += v[q * 3 + a]; p.v[i * 3 + a] = mix(v[i * 3 + a], m / o.length, 0.5); } }); }
    { const y = Float64Array.from(p.v); clear(p, skin, 0.005); for (let i = 1; i < y.length; i += 3) p.v[i] = mix(p.v[i], y[i], ss(pit + 0.05, pit - 0.03, y[i])); }
    evenRim(p, ([x, py, z]) => py > at.chest[1] + 0.09 && hypot(x, z - at.neck[2]) < 0.14);
    // At the neck it lies on the skin.
    for (let i = 0; i < n; i++) { const q = [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]], k = ss(0.12, 0.085, hypot(q[0], q[2] - at.neck[2])) * ss(at.chest[1] + 0.12, at.chest[1] + 0.17, q[1]); if (k > 0) { const h = nearest(skin, q); for (let a = 0; a < 3; a++) p.v[i * 3 + a] = mix(q[a], h.point[a] + h.normal[a] * 0.0055, k); } }
    smoothNormals(p);
    return cell(p, 'paper');
  };
  /** Sewn-on band at the neck. */
  const necked = (p, tall = 0.013) => {
    const ring = rings(p, ([x, py, z]) => py > at.chest[1] + 0.09 && hypot(x, z - at.neck[2]) < 0.14).sort((a, b) => b.length - a.length)[0]; if (!ring) return p;
    const n = ring.length, W = p.w.length / (p.v.length / 3), rows = [[-0.0035, 0.0062, -0.9], [-0.001, 0.0086, -0.35], [tall * 0.5, 0.0092, 0.1], [tall - 0.002, 0.0082, 0.5], [tall, 0.003, 0.9]], v = [], nn = [], u = [], w = [], f = [];
    const P = (k) => { const i = ring[(k + n) % n]; return [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]]; }, mid = [0, 1, 2].map((a) => ring.reduce((q, i) => q + p.v[i * 3 + a], 0) / n);
    for (let k = 0; k <= n; k++) {
      const c = P(k), i = ring[k % n], a = P(k - 2), b = P(k + 2), t = b.map((x, q) => x - a[q]), l = hypot(...t) || 1, h = nearest(skin, c), o = h.normal;
      let d = [t[1] * o[2] - t[2] * o[1], t[2] * o[0] - t[0] * o[2], t[0] * o[1] - t[1] * o[0]].map((x) => x / l); if (d.reduce((q, x, e) => q + x * (mid[e] + (e === 1 ? 0.03 : 0) - c[e]), 0) < 0) d = d.map((x) => -x);
      for (const [far, off, lean] of rows) { const g = nearest(skin, c.map((x, q) => x + d[q] * far)), m = o.map((x, q) => x + d[q] * lean), r = hypot(...m); v.push(...g.point.map((x, q) => x + g.normal[q] * off)); nn.push(...m.map((x) => x / r)); u.push(p.uv[i * 2], p.uv[i * 2 + 1]); for (let e = 0; e < W; e++) w.push(p.w[i * W + e]); }
      if (k < n) for (let q = 0; q < rows.length - 1; q++) { const e = k * rows.length + q, g = e + rows.length; f.push(e, g, e + 1, e + 1, g, g + 1); }
    }
    const e = f.slice(0, 3).map((i) => v.slice(i * 3, i * 3 + 3)), x = e[1].map((y, q) => y - e[0][q]), y = e[2].map((z, q) => z - e[0][q]), face = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    if (face.reduce((q, z, a) => q + z * nn[3 + a], 0) < 0) for (let i = 0; i < f.length; i += 3) [f[i], f[i + 1]] = [f[i + 1], f[i]];
    const band = { v: Float64Array.from(v), n: Float64Array.from(nn), uv: Float64Array.from(u), w: Float64Array.from(w), f }; band.cell = p.cell; return [p, top(band)];
  };
  const knit = (options, tall, slot) => [necked(top(loose(options)), tall, slot)].flat();
  const waisted = mix(hips, waist, her ? 0.72 : 0.5);
  out.sweater = { group: 'top', sleeve: foreX(0.94), parts: knit({ to: hips - 0.045, end: foreX(0.96), ease: 0.022, sleeve: 0.5, gather: 0.012 }, 0.022, SLOT.top) };
  out.crop = { group: 'top', only: 'her', sleeve: foreX(0.94), parts: knit({ to: waisted, end: foreX(0.96), ease: 0.018, sleeve: 0.55, gather: 0.01 }, 0.022, SLOT.top) };
  out.tee = { group: 'top', sleeve: armX(0.6), parts: knit({}) };
  out.cropTee = { group: 'top', only: 'her', sleeve: armX(0.48), parts: knit({ to: waisted, end: armX(0.5), ease: 0.009, sleeve: 0.3 }) };
  out.longSleeve = { group: 'top', sleeve: foreX(0.93), parts: knit({ end: foreX(0.95), ease: 0.009, sleeve: 0.18 }) };
  {
    // Sleeves in the second color: a baseball shirt.
    const p = loose({ end: foreX(0.3), sleeve: 0.22 }), arm = (q) => abs(q[0]) - (abs(at.arm0[0]) + 0.012 + clamp((at.arm0[1] - q[1]) * 0.35, -0.03, 0.03));
    const c = cut(p, arm); out.raglan = { group: 'top', sleeve: foreX(0.28), parts: [necked(top(c.low), 0.016, SLOT.top2), top(c.high, SLOT.top2)].flat() };
  }
  {
    const shirt = cell(clear(take(her ? 'base_female' : 'base_male', /Tops/), skin, 0.007), her ? 'shirtHer' : 'shirtHis');
    const vest = uv(shirt, (u, v) => v > 0.37 && !(abs(u - 0.5) < 0.075 && v < 0.5 && v > 0.36 && abs(u - 0.5) < (0.5 - v) * 0.6)), rest = uv(shirt, (u, v) => !(v > 0.37 && !(abs(u - 0.5) < 0.075 && v < 0.5 && v > 0.36 && abs(u - 0.5) < (0.5 - v) * 0.6)));
    out.polo = { group: 'top', parts: [top(vest), top(rest)] };
    out.vest = { group: 'top', parts: [top(join(vest)), top(join(rest), SLOT.top2)] };
  }
  const strap = (inner, outer) => ([x, py, z]) => { const h = py - at.neck[1]; return abs(abs(x) - (inner + outer) / 2) - (outer - inner) / 2 - (h > -0.09 ? 0 : 1); };
  const chestTop = (depth, width) => ([x, py]) => { const k = ss(width * 0.25, width, abs(x)); return py - (at.neck[1] - depth + k * depth * 0.62); };
  /** Close to the body, without sleeves: straps over the shoulders. */
  const tank = (bottom, depth, width, out2 = 0.007, back = 0.6) => close((s) => {
    let p = sleeves(s, at.arm0[0] - (her ? -0.002 : -0.014));
    p = low(p, ([x, py, z]) => { const d = z > at.neck[2] ? depth * back : depth; return min(0.034 * width - abs(x) + 0.02, py - (at.neck[1] - d + (abs(x) / 0.078) ** 2.4 * 0.045)) ; });
    // Nothing of the head comes with it.
    p = low(p, ([, py]) => py - (at.neck[1] + 0.02));
    p = high(p, ([, py]) => py - bottom);
    return p;
  }, out2);
  const edges = (p) => hem(p, () => true, 0.008, 0.004);
  out.tank = { group: 'top', parts: [top(calm(tank(hips - 0.015, her ? 0.105 : 0.095, 1.7, 0.007)))] };
  if (her) out.cropTank = { group: 'top', only: 'her', parts: [top(calm(tank(waist + 0.005, 0.115, 1.7, 0.007)))] };
  {
    const roll = close((s) => high(sleeves(s, foreX(0.93)), ([, py, z]) => max(py - (hips - 0.01), 0) - (py < hips - 0.01 ? 1 : 0)), 0.007);
    const p = low(roll, ([, py]) => py - (at.neck[1] + 0.045));
    out.turtleneck = { group: 'top', parts: [top((high(p, ([, py]) => py - (hips - 0.015))))] };
  }
  /** Worn open over a shirt: the front edges run from the collar down to the hem. */
  const openFront = (p, wide = 0.05, flare = 0.03) => { const line = ([x, py, z]) => (z > at.neck[2] ? 1 : abs(x) - wide - flare * ss(at.neck[1], hips, py)); return high(p, line); };
  const under = (bottom = hips - 0.02) => top(calm(close((s) => { let p = sleeves(s, at.arm0[0]); p = low(p, neckline(0.068, 0.03)); return high(p, ([, py]) => py - bottom); }, 0.006)), SLOT.top2);
  {
    const shellOut = (p, d = 0.007) => puff(join(p), d);
    out.zipHoodie = { group: 'top', sleeve: foreX(0.95), parts: [top(join(openFront(shellOut(coat)), shellOut(hood, 0.003))), under()] };
    out.cardigan = { group: 'top', sleeve: foreX(0.94), parts: [top(openFront(loose({ to: hips - 0.05, end: foreX(0.96), ease: 0.026, sleeve: 0.6, gather: 0.006, neck: 0.072 }), 0.05, 0.02)), under()] };
    out.jacket = { group: 'top', sleeve: foreX(0.94), parts: [top(openFront(loose({ to: hips - 0.01, end: foreX(0.96), ease: 0.03, sleeve: 0.65, gather: 0.006, neck: 0.07 }), 0.05, 0.012)), under()] };
  }
  // --- Bottoms --------------------------------------------------------------
  const legs = (x) => (x < 0 ? '0' : '1');
  // Parted before fitting: on a slim waist the buckle would otherwise grow into the belt.
  const [cloth, buckle] = islands(take('hairsample_male', /Bottoms/)).map((p) => cell(clear(p, skin, 0.007), 'pants')), floor = 0.018;
  for (let i = 1; i < cloth.v.length; i += 3) if (cloth.v[i] < at.shin0[1]) cloth.v[i] = mix(floor + 0.035, cloth.v[i], 1) < floor + 0.03 ? floor + 0.03 : cloth.v[i];
  const bottom = (p, a = SLOT.bottom, b = SLOT.bottom2) => wear(p, a, b, KIND.cloth);
  const belt = (p) => mark(p, 'a', (_, i) => (p.uv[i * 2 + 1] < 0.075 ? SLOT.bottom2 : SLOT.bottom));
  const beltLine = (p) => { const m = p.v.length / 3; const c = cut(p, (_, i) => (i < m ? p.uv[i * 2 + 1] - 0.072 : 0)); return [bottom(c.low, SLOT.bottom2), bottom(c.high)]; };
  out.jeans = { group: 'bottom', parts: [...beltLine(cloth), cell(wear(join(buckle), SLOT.white, SLOT.white, KIND.metal), 'pants')] };
  const kneel = (k) => mix(at.thigh0[1], at.shin0[1], k), shinY = (k) => mix(at.shin0[1], at.foot0[1], k);
  const legCut = (p, h, flare = 0) => { const q = high(p, ([, py]) => py - h); if (flare) { const n = q.v.length / 3; for (let i = 0; i < n; i++) { const k = ss(at.thigh0[1], h, q.v[i * 3 + 1]), c = at[`thigh${legs(q.v[i * 3])}`]; q.v[i * 3] += (q.v[i * 3] - c[0]) * flare * k; q.v[i * 3 + 2] += (q.v[i * 3 + 2] - c[2]) * flare * k; } } return hem(q, ([, py]) => py < h + 0.004, 0.012, 0.008); };
  out.shorts = { group: 'bottom', parts: beltLine(legCut(join(cloth), kneel(her ? 0.42 : 0.72), her ? 0.12 : 0.1)) };
  out.cropped = { group: 'bottom', parts: beltLine(legCut(join(cloth), shinY(0.62), 0.06)) };
  {
    // Sweatpants: no belt, gathered at the ankle.
    const p = join(cloth); const n = p.v.length / 3;
    for (let i = 0; i < n; i++) { const [x, py, z] = [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]], c = at[`foot${legs(x)}`], k = ss(shinY(0.98), shinY(0.72), py), wide = 0.16 * ss(at.thigh0[1], at.shin0[1], py) * k, tight = mix(0.8, 1, k); p.v[i * 3] = c[0] + (x - c[0]) * (py < at.shin0[1] ? tight * (1 + wide) : 1); p.v[i * 3 + 2] = c[2] + (z - c[2]) * (py < at.shin0[1] ? tight * (1 + wide) : 1); }
    const q = high(p, ([, py]) => py - shinY(0.97)), c = cut(clear(smoothNormals(q), skin, 0.007), ([, py]) => py - shinY(0.88)); const m = c.high.v.length / 3, w = cut(c.high, (_, i) => (i < m ? c.high.uv[i * 2 + 1] - 0.072 : 0));
    const plain = (s) => { const r = join(s); for (let i = 0; i < r.uv.length; i += 2) { r.uv[i] = 0.5; r.uv[i + 1] = 0.5; } return cell(r, 'paper'); };
    out.sweatpants = { group: 'bottom', parts: [bottom(w.high), bottom(plain(w.low), SLOT.bottom2), bottom(plain(hem(c.low, ([, py]) => py < shinY(0.97) + 0.004, 0.02)), SLOT.bottom2)] };
  }
  const tights = (to, lift = 0.005) => edges(close((s) => { let p = low(s, ([x, py]) => max(py - waist, abs(x) - 0.3)); return high(p, ([, py]) => py - to); }, lift));
  out.leggings = { group: 'bottom', parts: [bottom(tights(shinY(0.9)))] };
  if (her) out.bikeShorts = { group: 'bottom', only: 'her', parts: [bottom(tights(kneel(0.62)))] };
  const swing = (p, front = 0.62) => { const n = p.v.length / 3; for (let i = 0; i < n; i++) { const [x, py, z] = [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]], k = ss(at.thigh0[1] + 0.06, at.thigh0[1] - 0.12, py), f = clamp(0.5 - (z - at.hips[2]) * 5), side = ss(-0.07, 0.07, x), legs2 = k * mix(0.4, front, f); for (let j = 0; j < N; j++) p.w[i * N + j] = 0; p.w[i * N + J.thigh0] = legs2 * (1 - side); p.w[i * N + J.thigh1] = legs2 * side; p.w[i * N + J.hem] = k * 0.3 * (1 - legs2); p.w[i * N + J.hips] = 1 - legs2 - k * 0.3 * (1 - legs2); } return p; };
  if (her) {
    /** Without its lining, which would show through the cloth at the hem. */
    const unlined = (p) => { const f = []; for (let t = 0; t < p.f.length; t += 3) { const [a, b, c] = [0, 1, 2].map((i) => [0, 1, 2].map((x) => p.v[p.f[t + i] * 3 + x])), u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], o = [a[0] + b[0] + c[0], (a[2] + b[2] + c[2]) - 3 * at.hips[2]]; if ((n[0] * o[0] + n[2] * o[1]) / (Math.hypot(...n) * Math.hypot(...o) || 1) > -0.15) f.push(p.f[t], p.f[t + 1], p.f[t + 2]); } return { ...p, f }; };
    const skirt = cell(clear(take('base_female', /Bottoms/), skin, 0.008), 'skirt');
    {
      // Worn at the waist: its band is drawn up from the hips and closes around the body.
      const lo = 0.86, hi = box(skirt).hi[1], b0 = box(skirt).lo[1], to = waist - 0.004; void lo; for (let i = 0; i < skirt.v.length; i += 3) { const k = clamp((skirt.v[i + 1] - b0) / (hi - b0)); skirt.v[i + 1] += (to - hi) * k; }
      clear(skirt, skin, 0.008); smoothNormals(skirt);
    }
    out.pleats = { group: 'bottom', only: 'her', parts: [bottom(swing(skirt))] };
    const gown = cell(clear(take('hairsample_female', /Tops/), skin, 0.007), 'dress'), all = islands(gown), dress = all[0], bow = all.slice(1);
    const belly = waist + 0.012; const c = cut(dress, ([, py]) => py - belly);
    const wide = c.low, bodice = c.high, waistband = (p) => p;
    const flat = (h) => hem(high(join(wide), ([, py]) => py - h), ([, py]) => py < h + 0.004, 0.03, 0.004), longest = box(wide).lo[1];
    const drop = (p, by) => { const n = p.v.length / 3; for (let i = 0; i < n; i++) { const k = clamp((belly - p.v[i * 3 + 1]) / (belly - longest)); p.v[i * 3 + 1] -= k * by; const s = 1 - k * 0.22; p.v[i * 3] *= s; p.v[i * 3 + 2] = at.hips[2] + (p.v[i * 3 + 2] - at.hips[2]) * s; } return p; };
    out.midi = { group: 'bottom', only: 'her', parts: [bottom(swing(smoothNormals(drop(join(wide), 0.2)), 0.7))] };
    out.flare = { group: 'bottom', only: 'her', parts: [bottom(unlined(swing(flat(kneel(0.66)))))] };
    {
      const p = join(cloth), mini = close((s) => { const q = low(s, ([x, py]) => max(py - (waist - 0.02), abs(x) - 0.3)); return high(q, ([, py]) => py - (at.thigh0[1] - 0.02)); }, 0.009);
      // One tube over both legs: a straight skirt of thick cloth.
      const M = 44, R = 9, topY = waist - 0.02, end = kneel(0.45), v = [], n = [], u = [], w = [], f = [];
      for (let r = 0; r <= R; r++) for (let i = 0; i <= M; i++) { const a = (i / M) * 2 * PI, py = mix(topY, end, r / R), d = [sin(a), cos(a)]; let far = 0; const s = skinReach(body, min(topY, py), d, at.hips[2]); far = s; v.push(d[0] * far, py, at.hips[2] + d[1] * far); n.push(d[0], 0, d[1]); u.push(0.5, 0.5); const row = new Array(N).fill(0); row[J.hips] = 1; w.push(...row); }
      for (let r = 0; r < R; r++) for (let i = 0; i < M; i++) { const a = r * (M + 1) + i, b = a + M + 1; f.push(a, a + 1, b, b, a + 1, b + 1); }
      const tube = outward(smoothNormals({ v: Float64Array.from(v), n: Float64Array.from(n), uv: Float64Array.from(u), w: Float64Array.from(w), f }));
      out.skirt = { group: 'bottom', only: 'her', parts: [cell(bottom(swing(hem(tube, ([, py]) => py < end + 0.004, 0.03, 0.004), 0.7)), 'paper')] };
    }
    const sash = (p) => { const s = cut(p, ([, py]) => py - (belly + 0.018)); return s; };
    const noNeck = (p) => low(p, ([, py]) => py - (at.neck[1] + 0.012));
    out.blouse = { group: 'top', only: 'her', parts: [top(hem(high(join(bodice), ([, py]) => py - (belly + 0.02)), ([, py]) => py < belly + 0.024, 0.02))] };
    const whole = (p) => { const s = cut(p, ([, py]) => py - (at.thigh0[1] + 0.06)); return join(swing(s.low), s.high); };
    const skirtPart = (long) => { const p = long ? smoothNormals(drop(join(wide), long)) : join(wide); const s = swing(p); return top(s); };
    out.dress = { group: 'dress', only: 'her', parts: [top(join(bodice)), skirtPart(0), ...bow.map((b) => cell(top(join(b), SLOT.top2), 'dress'))] };
    out.sundress = { group: 'dress', only: 'her', parts: [top(calm(tank(belly - 0.045, 0.12, 1.7, 0.009))), skirtPart(0)] };
    out.maxi = { group: 'dress', only: 'her', parts: [top(calm(tank(belly - 0.045, 0.12, 1.7, 0.009)), SLOT.top), skirtPart(0.3)] };
    {
      // A long tee: the shirt, and one straight piece from the hips down.
      const M = 44, R = 10, y0 = hips + 0.02, end = kneel(0.42), v = [], u = [], w = [], f = []; let last = new Float64Array(M + 1).fill(0);
      for (let r = 0; r <= R; r++) { const py = mix(y0, end, r / R); last = Float64Array.from(last, (was, i) => { const a = (i / M) * 2 * PI, far = max(skinReach(body, py, [sin(a), cos(a)], at.hips[2]) + 0.012, was); v.push(sin(a) * far, py, at.hips[2] + cos(a) * far); u.push(0.5, 0.5); const row = new Array(N).fill(0); row[J.hips] = 1; w.push(...row); return far; }); }
      for (let r = 0; r < R; r++) for (let i = 0; i < M; i++) { const a = r * (M + 1) + i, b = a + M + 1; f.push(a, a + 1, b, b, a + 1, b + 1); }
      const tube = outward(smoothNormals({ v: Float64Array.from(v), n: new Float64Array(v.length), uv: Float64Array.from(u), w: Float64Array.from(w), f }));
      const shirt = loose({ to: hips, ease: 0.014 }); clear(shirt, surface({ v: tube.v, n: tube.n, f: tube.f }), 0.002, ([x, py]) => py < y0 && abs(x) < 0.24); smoothNormals(shirt);
      out.teeDress = { group: 'dress', only: 'her', sleeve: armX(0.6), parts: [top(shirt), top(cell(swing(tube, 0.7), 'paper'))] };
    }
  }

  // --- Shoes ----------------------------------------------------------------
  const boots = cell(clear(take('hairsample_female', /Shoes/), skin, 0.006), 'boots'), loafers = cell(clear(take(her ? 'base_female' : 'base_male', /Shoes/), skin, 0.0065), 'loafers');
  // Soles as thick as shoes have them, on the ground.
  for (const [p, flat] of [[boots, 0.034], [loafers, 0.022]]) { const lo = box(p).lo[1]; for (let i = 1; i < p.v.length; i += 3) if (p.v[i] < flat) p.v[i] = ((p.v[i] - lo) / (flat - lo)) * flat; }
  const shoe = (p, sole = 0.028) => { const c = cut(p, ([, py]) => py - sole); return [wear(c.high, SLOT.shoes, SLOT.shoes2, KIND.cloth), wear(c.low, SLOT.shoes2, SLOT.shoes2, KIND.cloth)]; };
  const ankle = at.foot0[1];
  out.sneakers = { group: 'shoes', parts: shoe(hem(low(join(boots), ([, py, z]) => py - (ankle - 0.012 + z * 0.12)), ([, py, z]) => abs(py - (ankle - 0.012 + z * 0.12)) < 0.004, 0.02, 0.005), 0.034) };
  out.highTops = { group: 'shoes', parts: shoe(join(boots), 0.034) };
  out.loafers = { group: 'shoes', parts: shoe(join(loafers), 0.022) };
  out.boots = { group: 'shoes', parts: (() => { const p = join(boots); const n = p.v.length / 3; for (let i = 0; i < n; i++) { const py = p.v[i * 3 + 1]; if (py > ankle) p.v[i * 3 + 1] = ankle + (py - ankle) * 1.7; } return shoe(clear(p, skin, 0.01), 0.03); })() };
  // Socks show between shoe and hem.
  out.socks = { group: 'socks', parts: [cell(wear(edges(close((s) => low(s, ([, py]) => py - (ankle + 0.075)), 0.0025)), SLOT.shoes2, SLOT.shoes2, KIND.cloth), 'paper')] };
  // Shirts hang over what is worn below, coats over shirts.
  const trouser = surface(join(...[...out.jeans.parts.slice(0, 2), ...out.sweatpants.parts.slice(0, 1)].map((p) => ({ v: p.v, n: p.n, f: p.f })))), line = box(cloth).hi[1] + 0.02;
  // Cloth gives way sideways, never up or down.
  const aside = (p, from, gap, only) => { const y = Float64Array.from(p.v); clear(p, from, gap, only); for (let i = 1; i < y.length; i += 3) p.v[i] = y[i]; smoothNormals(p); };
  for (const [id, x] of Object.entries(out)) if (x.group === 'top') {
    const inner = ['zipHoodie', 'cardigan', 'jacket'].includes(id) ? x.parts.at(-1) : null;
    const besides = ([px, py]) => py < line && abs(px) < 0.21;
    if (inner) { aside(inner, trouser, 0.004, besides); smoothNormals(inner); const shirt = surface({ v: inner.v, n: inner.n, f: inner.f }); for (const p of x.parts.slice(0, -1)) aside(p, shirt, 0.009, ([px]) => abs(px) < abs(at.arm0[0]) + 0.03); }
    for (const p of x.parts) if (p !== inner) aside(p, trouser, 0.007, besides);
    // Coats and the drawn hoodies are open under the arms; there a lining in their own color shows.
    if (inner) { const { low: middle, high: sides } = cut(inner, ([px]) => abs(px) - 0.095); x.parts.splice(-1, 1, top(sides), top(middle, SLOT.top2)); }
    if (id === 'hoodie') { const lining = top(high(under(hips + 0.05), ([, py]) => py - (hips + 0.08))); x.parts.push(lining); }
  }
  return out;
}
/** Points on open edges. */
function rim(part, where) {
  const used = new Map(), id = new Map(), key = (i) => [0, 1, 2].map((a) => Math.round(part.v[i * 3 + a] * 2e4)).join();
  const w = Array.from({ length: part.v.length / 3 }, (_, i) => { const k = key(i); if (!id.has(k)) id.set(k, i); return id.get(k); });
  for (let i = 0; i < part.f.length; i += 3) for (let k = 0; k < 3; k++) { const [a, b] = [w[part.f[i + k]], w[part.f[i + ((k + 1) % 3)]]], q = a < b ? `${a},${b}` : `${b},${a}`; used.set(q, (used.get(q) ?? 0) + 1); }
  const out = new Set(); for (const [q, n] of used) if (n === 1) for (const i of q.split(',').map(Number)) if (where([part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]])) out.add(i);
  return [...out];
}
/** How far the body reaches in a direction at some height, both legs taken together. */
function skinReach(body, y, [dx, dz], z0) {
  const { v, w } = body.skin; let far = 0.05;
  for (let i = 0; i < v.length / 3; i++) { if (abs(v[i * 3 + 1] - y) > 0.03 || abs(v[i * 3]) > 0.3) continue; far = max(far, v[i * 3] * dx + (v[i * 3 + 2] - z0) * dz); }
  return far + 0.007;
}
export { neighbors, hypot };
