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
    /** Slim or full cheeks and jaw; how low the chin is. */
    cheek: r(1, 0.985, 1.015), jaw: r(2, 0.95, 1.05), low: r(3, -0.003, 0.003) - (girl ? 0.2 : 0.208),
    nose: r(4, 0.9, 1.08) * (girl ? 0.9 : 1.08), wide: r(5, 0.92, 1.1), noseAt: r(7, -0.003, 0.003) - (girl ? 0.097 : 0.1),
    eyeX: r(8, 0.073, 0.0755), eyeY: r(9, -0.037, -0.033), eyeW: r(10, 0.044, 0.046) * (girl ? 1 : 0.94), eyeH: r(11, 0.95, 1.05) * (girl ? 0.6 : 0.42),
    smile: r(12, 0.6, 1.1), mouthW: r(13, 0.034, 0.038) * (girl ? 1 : 1.08), mouthY: girl ? -0.142 : -0.147, side: r(14, -1, 1),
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
