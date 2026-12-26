/**
 * Turns slim, long-legged figures into film characters: a big head on a short neck, soft sloping shoulders, a compact
 * body, short legs and big shoes. Clothes, folds and hair are made in the old shape first; this moves the finished thing,
 * joints and all, so every movement still fits.
 */
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Legs, trunk and neck: how much of their length is kept. Then everything grows back to a person's height. */
export const CAST = { legs: 0.92, body: 0.92, neck: 0.55, head: 0.9, foot: 1.08, drop: 0.035, size: 1.07 };
const [Y0, Y1, Y2, Y3] = [0.1, 0.698, 1.237, 1.315];
const up = (y) => {
  if (y < Y0) return y;
  let at = Y0; at += (Math.min(y, Y1) - Y0) * CAST.legs; if (y > Y1) at += (Math.min(y, Y2) - Y1) * CAST.body; if (y > Y2) at += (Math.min(y, Y3) - Y2) * CAST.neck; if (y > Y3) at += y - Y3;
  return at;
};
const squeeze = (y) => (y < Y0 ? 1 : y < Y1 ? CAST.legs : y < Y2 ? CAST.body : y < Y3 ? CAST.neck : 1);
const PIVOT = [0, up(1.3), 0.012];
const K = CAST.size;
const onHead = (p) => p.map((v, q) => PIVOT[q] + (v - PIVOT[q]) * CAST.head);
/** `arm`, `foot`, `head`: how much a spot belongs to each. */
function put([x, y, z], arm, foot, head) {
  let p = [x, up(y) - CAST.drop * arm, z];
  if (head) { const h = onHead(p); p = p.map((v, q) => v + (h[q] - v) * head); }
  if (foot) { const c = Math.sign(x) * 0.098, k = 1 + (CAST.foot - 1) * foot; p = [c + (p[0] - c) * k, p[1] * k, 0.006 + (p[2] - 0.006) * k]; }
  return p.map((v) => v * K);
}
export function recast(m, joints, kind) {
  const has = (re) => new Set(joints.map((n, i) => (re.test(n) ? i : -1)).filter((i) => i >= 0));
  const [arms, clav, feet] = [has(/^(arm|fore|hand)/), has(/^clav/), has(/^foot/)];
  for (let i = 0; i < m.v.length / 3; i++) {
    let a = 0, f = 0; for (let q = 0; q < 4; q++) { const j = m.j[i * 4 + q], w = m.w[i * 4 + q]; if (arms.has(j)) a += w; else if (clav.has(j)) a += w * 0.45; if (feet.has(j)) f += w; }
    const p = [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
    // Shoulders slope: the further out, the lower.
    if (kind === 'outfits') a = Math.max(a, ss(0.04, 0.13, Math.abs(p[0])) * ss(1.08, 1.2, p[1]));
    const head = kind === 'heads' ? 1 : 0, r = put(p, head ? 0 : a, f * ss(0.3, 0.16, p[1]), head), k = head ? 1 : 1 / Math.sqrt(squeeze(p[1])); // softer than it is, or folds pressed together look sharp
    const n = [m.n[i * 3] * k, m.n[i * 3 + 1], m.n[i * 3 + 2] * k], l = Math.hypot(...n) || 1;
    for (let q = 0; q < 3; q++) { m.v[i * 3 + q] = r[q]; m.n[i * 3 + q] = n[q] / l; }
  }
}
export function recastDoc(src, face) {
  const at = Object.fromEntries(Object.entries(src.at).map(([n, p]) => [n, put(p, /^(arm|fore|hand|tip|palm)/.test(n) ? 1 : /^clav/.test(n) ? 0.45 : 0, 0, /^(head|tail|eyes)/.test(n) ? 1 : 0)]));
  const [l0, l1, lk] = src.legs, [b0, b1, bk] = src.body;
  return { at, face: { ...face, center: put(face.center, 0, 0, 1), scale: face.scale * CAST.head * K }, legs: [l0, l1, lk * CAST.legs], body: [b0, b1, bk * CAST.body], size: K };
}
