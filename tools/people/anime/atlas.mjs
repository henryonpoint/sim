/** Everything drawn on people, on one sheet: taken from the characters, with their colors taken out so that any color can go in. */
import { face, find, vrm } from './bodies.mjs';

export const W = 4096, H = 2048;
const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
export async function atlas(dir, both, file, sharp) {
  const image = async (o, i, w, h) => { const { data, info } = await sharp(Buffer.from(o.image(i))).ensureAlpha().resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true }); return { data: Uint8Array.from(data), w: info.width, h: info.height }; };
  const of = async (name, re, w, h = w) => { const o = vrm(dir, name); return image(o, find(o, re).image, w, h); };
  const each = (p, fn) => { for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const i = (y * p.w + x) * 4, c = fn([p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]], x / p.w, y / p.h); for (let k = 0; k < 4; k++) p.data[i + k] = Math.max(0, Math.min(255, c[k] ?? 255)); } return p; };
  const lum = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;
  /** Skin as how it differs from its own middle tone. */
  const pale = (p, base) => each(p, (c) => [...base.map((b, k) => 236 + ((c[k] / b) * 236 - 236) * 0.72), 255]);
  const tone = (p, x0, y0, x1, y1) => [0, 1, 2].map((k) => { const a = []; for (let y = Math.floor(y0 * p.h); y < y1 * p.h; y++) for (let x = Math.floor(x0 * p.w); x < x1 * p.w; x++) a.push(p.data[(y * p.w + x) * 4 + k]); return med(a); });
  /** Cloth as light and shade: from its darkest folds to its brightest, whatever color it was made in. */
  const cloth = (p, { floor = 0.42, tint = 0.5, inside = () => true, gamma = 1, middle = 0.86 } = {}) => {
    const a = []; for (let y = 0; y < p.h; y += 3) for (let x = 0; x < p.w; x += 3) { const i = (y * p.w + x) * 4; if (p.data[i + 3] > 200 && inside(x / p.w, y / p.h)) a.push(lum([p.data[i], p.data[i + 1], p.data[i + 2]])); }
    a.sort((x, y) => x - y); const [lo, mid, hi] = [a[Math.floor(a.length * 0.02)], a[a.length >> 1], a[Math.floor(a.length * 0.985)]];
    return (c) => { const l = lum(c), k = l < mid ? ((l - lo) / Math.max(1, mid - lo)) * middle : middle + ((l - mid) / Math.max(1, hi - mid)) * (1 - middle), s = floor + (1 - floor) * Math.max(0, Math.min(1, k)) ** gamma, d = (1 - s) * tint; return [255 * (s - d * 0.12), 255 * (s - d * 0.16), 255 * (s + d * 0.3), c[3]]; };
  };
  /** The form of a face, painted in: sockets, the sides of the nose, nostrils, cheekbones, and lips in their own color (told by how clear the sheet is). In millimeters from the middle of the eyes. */
  const spot = (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2), step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const form = (d, i, x, y, his) => {
    const my = his ? -70.2 : -62.2, half = his ? 17.5 : 13.6, up = his ? 3.6 : 4.4, low = his ? 5 : 6.2, g = his ? 1.9 : 1.45, ny = his ? -45 : -42.5;
    let s = 0.1 * spot(x, y, 25, 17, 17, 5) + 0.07 * spot(x, y, 10, 5, 6, 9) + 0.04 * spot(x, y, 9.5, -20, 5, 14);
    s += 0.17 * spot(x, y, 0, ny - 1.5, 7, 2.2) + 0.34 * spot(x, y, 3.9, ny, 1.7, 0.95) + 0.09 * spot(x, y, 9.2, ny + 2.5, 1.6, 3.2);
    s += 0.05 * spot(x, y, 0, my + 9, 1.6, 4.5) + 0.1 * spot(x, y, 0, my - low - 3.6, 8, 2.2) + (his ? 0.034 : 0.045) * spot(x, y, 56, my + 14, 17, 24) + 0.05 * spot(x, y, 62, 14, 12, 20);
    const l = 0.03 * spot(x, y, 0, -20, 3.6, 13) + 0.05 * spot(x, y, 0, ny + 5.5, 3, 2.6) + 0.045 * spot(x, y, 38, -20, 14, 7) + 0.03 * spot(x, y, 0, my - 19, 9, 6);
    s *= g; d[i] = Math.min(255, d[i] * (1 - s * 0.62 + l)); d[i + 1] = Math.min(255, d[i + 1] * (1 - s + l)); d[i + 2] = Math.min(255, d[i + 2] * (1 - s * 0.98 + l));
    const t = x / half; if (t >= 1.1) return;
    const round = Math.max(0, 1 - t * t), top = up * round ** 0.75 * (1 - 0.26 * spot(x, 0, 0, 0, 1.9, 1)), bottom = low * round ** 0.62, v = y - my;
    const inside = v > 0 ? step(top + 0.7, top - 0.7, v) : step(bottom + 0.9, bottom - 0.9, -v), lip = inside * step(1.08, 0.86, t);
    if (lip <= 0) return;
    const k = (v > 0 ? 0.9 : 1 + 0.1 * spot(x, v, 3, -low * 0.5, 4, 1.1)) * (1 - 0.3 * spot(0, v, 0, 0, 1, 0.8));
    for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * (1 + (k - 1) * lip)); d[i + 3] = 255 - 150 * lip * (his ? 0.62 : 1);
  };
  const list = {}, put = (name, p) => { list[name] = p; };
  for (const k of ['her', 'his']) {
    const file2 = k === 'her' ? 'base_female' : 'base_male', f = await of(file2, /Face_00_SKIN/, 1024), base = tone(f, 0.35, 0.3, 0.65, 0.42);
    pale(f, base);
    { // Warm cheeks, and a touch of the same on the nose.
      const o = face(dir, both[k], file2).find((p) => p.cell === 'face'), e = both[k].joints.eyes, warm = k === 'her' ? 0.16 : 0;
      for (let t = 0; t < o.f.length; t += 3) { const q = [0, 1, 2].map((i) => o.f[t + i]); if (q.every((i) => o.v[i * 3 + 2] > e[2] + 0.05)) continue; const [a, b, c] = q.map((i) => [o.uv[i * 2] * f.w, o.uv[i * 2 + 1] * f.h]), area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (!area) continue;
        for (let y = Math.ceil(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++) for (let x = Math.ceil(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
          const w0 = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area, w1 = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area, w2 = 1 - w0 - w1; if (w0 < 0 || w1 < 0 || w2 <= 0) continue;
          const P = [0, 1].map((d) => o.v[q[0] * 3 + d] * w0 + o.v[q[1] * 3 + d] * w1 + o.v[q[2] * 3 + d] * w2), dx = (Math.abs(P[0]) - 0.04) / 0.019, dy = (P[1] - e[1] + 0.029) / 0.0115, n = Math.hypot(P[0] / 0.007, (P[1] - e[1] + 0.036) / 0.006), m = warm * (Math.exp(-dx * dx - dy * dy) + 0.4 * Math.exp(-n * n)), i = (y * f.w + x) * 4;
          f.data[i + 1] *= 1 - m; f.data[i + 2] *= 1 - m * 0.85;
          form(f.data, i, Math.abs(P[0]) * 1000, (P[1] - e[1]) * 1000, k === 'his');
        } }
    }
    put(`face_${k}`, f);
    // Bare legs and feet come from the one character drawn without stockings.
    const bare = await of('hairsample_female', /Body_00_SKIN/, 512), own = await of(file2, /Body_00_SKIN/, 512), b0 = tone(bare, 0.05, 0.25, 0.18, 0.4), b1 = tone(own, 0.05, 0.25, 0.18, 0.4);
    pale(bare, b0); pale(own, b1);
    put(`skin_${k}`, each(own, (c, x, y) => { const i = (Math.floor(y * bare.h) * bare.w + Math.floor(x * bare.w)) * 4, other = [bare.data[i], bare.data[i + 1], bare.data[i + 2], 255]; const leg = (x < 0.245 || x > 0.755) && y > 0.5, foot = x > 0.24 && x < 0.76 && y > 0.4 && y < 0.8; return k === 'her' || leg || foot ? other : c; }));
    // Under everything, everybody wears a plain dark band and shorts.
    { const p = list[`skin_${k}`], { skin, joints: at } = both[k], v = skin.v; for (let t = 0; t < skin.f.length; t += 3) { const q = [0, 1, 2].map((i) => skin.f[t + i]), y = q.reduce((s2, i) => s2 + v[i * 3 + 1], 0) / 3, x = Math.abs(q.reduce((s2, i) => s2 + v[i * 3], 0) / 3); const chest = k === 'her' && x < Math.abs(at.arm0[0]) - 0.005 && y > at.chest[1] + 0.01 && y < at.chest[1] + 0.115, shorts = x < 0.24 && y < at.hips[1] + 0.05 && y > at.thigh0[1] - 0.13; if (!chest && !shorts) continue; const U = q.map((i) => [skin.uv[i * 2] * p.w, skin.uv[i * 2 + 1] * p.h]); const [a, b, c2] = U, area = (b[0] - a[0]) * (c2[1] - a[1]) - (b[1] - a[1]) * (c2[0] - a[0]) || 1e-9; for (let Y = Math.floor(Math.min(a[1], b[1], c2[1])) - 1; Y <= Math.max(a[1], b[1], c2[1]) + 1; Y++) for (let X = Math.floor(Math.min(a[0], b[0], c2[0])) - 1; X <= Math.max(a[0], b[0], c2[0]) + 1; X++) { const e = 0.08, w0 = ((b[0] - X) * (c2[1] - Y) - (b[1] - Y) * (c2[0] - X)) / area, w1 = ((c2[0] - X) * (a[1] - Y) - (c2[1] - Y) * (a[0] - X)) / area; if (w0 < -e || w1 < -e || w0 + w1 > 1 + e || X < 0 || Y < 0 || X >= p.w || Y >= p.h) continue; const o = (Y * p.w + X) * 4; p.data[o] = 62; p.data[o + 1] = 66; p.data[o + 2] = 80; } } }
    for (const [n, re, w, h] of [['mouth', /FaceMouth/, 160, 160], ['white', /EyeWhite/, 256, 128], ['eyeline', /FaceEyeline/, 512, 128], ['lash', /FaceEyelash/, 512, 128], ['brow', /FaceBrow/, 512, 128]]) { const p = await of(file2, re, w, h); put(`${n}_${k}`, n === 'white' ? each(p, (c) => { const l = Math.min(1, lum(c) / 224); return [255 * l ** 1.1, 255 * l ** 1.25, 255 * l ** 1.3, 255]; }) : n === 'mouth' ? each(p, (c) => (k === 'his' ? [c[0] * 0.3, c[1] * 0.24, c[2] * 0.25, 255] : [c[0] * 0.42, c[1] * 0.32, c[2] * 0.33, 255])) : p); }
    const cap = await of(file2, /HairBack/, 320);
    // The drawn hairline is a row of spikes: here it thins out softly instead.
    { const soft = await sharp(Buffer.from(cap.data.filter((_, i) => i % 4 === 3)), { raw: { width: cap.w, height: cap.h, channels: 1 } }).blur(7).toColourspace('b-w').raw().toBuffer(); for (let i = 0; i < soft.length; i++) cap.data[i * 4 + 3] = soft[i]; } put(`cap_${k}`, each(cap, (c) => { const l = 0.45 + 0.55 * Math.min(1, lum(c) / 200); return [l * 255, l * 255, l * 255, c[3]]; }));
  }
  for (const name of ['base_female', 'avatarsample_g', 'sendagaya_shino', 'avatarsample_f', 'avatarsample_e', 'hairsample_female', 'base_male', 'hairsample_male', 'sakurada_fumiriya']) {
    // The iris: how bright it is in red, how much of its own color it has in green.
    const p = await of(name, /EyeIris/, 512, 256); let top = 1; for (let i = 0; i < p.data.length; i += 4) if (p.data[i + 3] > 200) top = Math.max(top, Math.max(p.data[i], p.data[i + 1], p.data[i + 2]));
    { const dim = /^base|^hairsample/.test(name); put(`iris_${name}`, each(p, (c, x, y) => { const hi = Math.max(c[0], c[1], c[2]), lo = Math.min(c[0], c[1], c[2]); return [(hi / top) * 255, ((hi - lo) / Math.max(40, hi)) * 255 * (dim && y < 0.5 ? 0.2 : 1), (lo / top) * 255, c[3]]; })); }
    put(`spark_${name}`, await of(name, /EyeHighlight/, 256, 128));
  }
  const hood = await of('hairsample_male', /Tops/, 896); put('hoodie', each(hood, cloth(hood, { floor: 0.5, inside: (x, y) => x > 0.25 && x < 0.75 && y > 0.5 && y < 0.9 })));
  const gown = await of('hairsample_female', /Tops/, 704); put('dress', each(gown, cloth(gown, { floor: 0.5, inside: (x, y) => y > 0.55 })));
  for (const [k, n] of [['Her', 'base_female'], ['His', 'base_male']]) { const p = await of(n, /Tops/, 576), vest = cloth(p, { floor: 0.45, inside: (x, y) => y > 0.5 && y < 0.93 && x > 0.15 && x < 0.85 }), shirt = cloth(p, { floor: 0.5, inside: (x, y) => y < 0.3 && ((x > 0.1 && x < 0.28) || (x > 0.72 && x < 0.9)) }); put(`shirt${k}`, each(p, (c, x, y) => (c[2] > c[0] * 1.9 || lum(c) > 120 || y < 0.36 ? shirt : vest)(c))); }
  const pants = await of('hairsample_male', /Bottoms/, 704); put('pants', each(pants, cloth(pants, { floor: 0.42, middle: 0.8, inside: (x, y) => y > 0.12 && y < 0.95 && (x < 0.44 || x > 0.56) })));
  const skirt = await of('base_female', /Bottoms/, 512, 256); put('skirt', each(skirt, cloth(skirt, { floor: 0.42, inside: (x, y) => y > 0.4 && y < 0.95 })));
  const loaf = await of('base_male', /Shoes/, 320); put('loafers', each(loaf, cloth(loaf, { floor: 0.4 })));
  const boots = await of('hairsample_female', /Shoes/, 320); put('boots', each(boots, cloth(boots, { floor: 0.5, inside: (x, y) => x > 0.3 && x < 0.7 && y > 0.3 && y < 0.8 })));
  const o = vrm(dir, 'sakurada_fumiriya'), strand = o.pieces.find((p) => /^Hair\d/.test(p.mesh)); const hair = await image(o, strand.image, 320, 448); put('hair', each(hair, (c) => { const l = 0.34 + 0.66 * Math.min(1, lum(c) / 238); return [l * 255, l * 255, l * 255, 255]; }));
  put('paper', { w: 16, h: 16, data: new Uint8Array(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? 128 : 255)) }); // Half clear: cloth nobody drew folds on.

  // Only what is drawn on goes on the sheet: the eyes use a corner of what they came on.
  const cells = {}, sheet = Buffer.alloc(W * H * 4, 255), trims = {};
  for (const [n, p] of Object.entries(list)) { let t = [0, 0, p.w, p.h]; const use = { iris: [0.09, 0.16, 0.91, 0.83], spark: [0.09, 0.16, 0.91, 0.83], eyeline: [0, 0.01, 1, 0.88], lash: [0, 0, 1, 0.78], brow: [0.04, 0.01, 0.96, 0.99] }[n.split('_')[0]]; if (use) t = [Math.floor(use[0] * p.w), Math.floor(use[1] * p.h), Math.ceil(use[2] * p.w), Math.ceil(use[3] * p.h)]; trims[n] = t; }
  const order = Object.keys(list).sort((a, b) => trims[b][3] - trims[b][1] - (trims[a][3] - trims[a][1]) || trims[b][2] - trims[b][0] - (trims[a][2] - trims[a][0]));
  // Lowest place first: the outline of what is already there, as steps.
  let sky = [[0, 0, W]]; const PAD = 4;
  for (const n of order) {
    const [x0, y0, x1, y1] = trims[n], w = x1 - x0 + PAD * 2, h = y1 - y0 + PAD * 2; let best = null;
    for (let i = 0; i < sky.length; i++) { const x = sky[i][0]; if (x + w > W) continue; let y = 0; for (const [sx, sy, sw] of sky) if (sx < x + w && sx + sw > x) y = Math.max(y, sy); if (y + h <= H && (!best || y < best[1])) best = [x, y]; }
    if (!best) throw new Error(`no room for ${n} ${w}x${h}`);
    const [X, Y] = best, next = []; for (const [sx, sy, sw] of sky) { if (sx + sw <= X || sx >= X + w) next.push([sx, sy, sw]); else { if (sx < X) next.push([sx, sy, X - sx]); if (sx + sw > X + w) next.push([X + w, sy, sx + sw - X - w]); } } next.push([X, Y + h, w]); sky = next.sort((a, b) => a[0] - b[0]);
    const p = list[n], line = /^spark_/.test(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = Math.min(x1 - 1, Math.max(x0, x + x0 - PAD)), sy = Math.min(y1 - 1, Math.max(y0, y + y0 - PAD)), i = (sy * p.w + sx) * 4, o2 = ((Y + y) * W + X + x) * 4; for (let k = 0; k < 4; k++) sheet[o2 + k] = p.data[i + k]; if (line) for (let k = 0; k < 3; k++) sheet[o2 + k] = 255; }
    // Where the whole picture would lie, so that its own coordinates still fit.
    cells[n] = { x: (X + PAD - x0) / W, y: (Y + PAD - y0) / H, w: p.w / W, h: p.h / H };
  }
  await sharp(sheet, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 88, alphaQuality: 90, effort: 5, exact: true }).toFile(file);
  await sharp(sheet, { raw: { width: W, height: H, channels: 4 } }).resize(W / 2, H / 2).webp({ quality: 88, alphaQuality: 90, effort: 5, exact: true }).toFile(file.replace('.webp', '-small.webp'));
  void both; return cells;
}
