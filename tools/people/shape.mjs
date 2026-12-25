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
    cheek: r(1, 0.88, 1.05) * (girl ? 0.95 : 1.02), jaw: r(2, 0.82, 1.04) * (girl ? 0.9 : 1.04), chin: r(3, -0.006, 0.006),
    nose: r(4, 0.8, 1) * (girl ? 0.86 : 1.02), wide: r(5, 0.9, 1.2), tip: r(6, -0.002, 0.004), noseY: r(7, -0.004, 0.003),
    eyeX: r(8, 0.063, 0.069), eyeY: r(9, -0.021, -0.013), eyeW: r(10, 0.031, 0.0345) * (girl ? 1.04 : 0.98), eyeH: r(11, 0.88, 1.02),
    smile: r(12, 1, 1.4), mouthW: r(13, 0.039, 0.047), mouthY: -0.113, side: r(14, -1, 1),
  };
}
