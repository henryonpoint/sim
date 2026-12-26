/**
 * What makes one face different from the next: a few proportions, shared by the sculptor (sculpt.mjs) and the
 * painter (faces.html) so that painted eyes always land in sculpted sockets. Head units, y up, z to the front.
 */
const hash = (s, k) => { let h = 2166136261 ^ (k * 7919); for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function shapeOf(id, look) {
  const r = (k, a, b) => a + (b - a) * hash(id, k);
  const girl = look.lash > 0;
  return {
    girl,
    /** Full or slim cheeks, jaw and chin. */
    cheek: r(1, 0.99, 1.05) * (girl ? 1 : 1.01), jaw: r(2, 1.06, 1.18) * (girl ? 1 : 1.07), chin: r(3, 0.004, 0.012),
    nose: r(4, 0.92, 1.08) * (girl ? 0.94 : 1.08), wide: r(5, 1.04, 1.2), tip: r(6, -0.001, 0.002), noseY: r(7, -0.003, 0.003),
    eyeX: r(8, 0.074, 0.078), eyeY: r(9, -0.022, -0.017), eyeW: r(10, 0.042, 0.0445) * (girl ? 1.03 : 0.96), eyeH: r(11, 0.84, 0.9),
    smile: r(12, 1, 1.35), mouthW: r(13, 0.038, 0.043), mouthY: -0.107, side: r(14, -1, 1),
  };
}

/** Hair, a touch calmer than the paint it was given. */
export const calm = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return '#' + c.map((v) => Math.round(v + (g - v) * 0.2).toString(16).padStart(2, '0')).join(''); };
/** Skin the way it is painted for films: soft, with warmth in it that full daylight does not wash out. */
export const toneOf = (hex) => {
  const raw = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), gray = raw[0] * 0.3 + raw[1] * 0.59 + raw[2] * 0.11, c = raw.map((v) => v + (gray - v) * 0.12), k = Math.max(0, Math.min(1, (c[1] - 40) / 120));
  const to = [255, 205, 176].map((v, i) => v * k + [150, 100, 78][i] * (1 - k)), t = 0.16 + 0.34 * k;
  return '#' + c.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
