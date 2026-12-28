/**
 * Gives the finished figures the build of grown anime characters: a small head on a slim neck, square shoulders, a waist,
 * long legs and long arms. Clothes, folds and hair are made in the old shape first; this moves the finished thing,
 * joints and all, so every movement still fits.
 */
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How much longer legs, trunk and neck get; how big the head is; how long and thick the arms are; the whole. */
export const CAST = { legs: 1.24, body: 1, neck: 1.12, head: 0.62, arm: 1.27, thick: 1.1, hand: 0.95, foot: 0.82, size: 1 };
const [Y0, Y1, Y2, Y3] = [0.1, 0.698, 1.237, 1.315];
const up = (y) => {
  if (y < Y0) return y;
  let at = Y0; at += (Math.min(y, Y1) - Y0) * CAST.legs; if (y > Y1) at += (Math.min(y, Y2) - Y1) * CAST.body; if (y > Y2) at += (Math.min(y, Y3) - Y2) * CAST.neck; if (y > Y3) at += y - Y3;
  return at;
};
const squeeze = (y) => (y < Y0 ? 1 : y < Y1 ? CAST.legs : y < Y2 ? CAST.body : y < Y3 ? CAST.neck : 1);
const line = (pts, y) => { for (let i = 1; i < pts.length; i++) if (y < pts[i][0]) { const [a, b] = [pts[i - 1], pts[i]]; return a[1] + (b[1] - a[1]) * ss(a[0], b[0], y); } return pts[pts.length - 1][1]; };
/** How much wider or slimmer the trunk gets at each height. Everybody shares legs and shoulders, so all clothes fit all. */
const BUILD = {
  her: [[0, 1.06], [0.62, 1.06], [0.76, 1.1], [0.93, 0.9], [1.1, 1.06], [1.2, 1.17], [1.235, 1.12], [1.29, 0.74], [9, 0.74]],
  his: [[0, 1.06], [0.7, 1.04], [0.76, 1.02], [0.93, 1.04], [1.1, 1.2], [1.2, 1.21], [1.235, 1.16], [1.29, 0.84], [9, 0.84]],
};
const deep = (y) => line([[0, 1.04], [1.1, 1.04], [1.2, 1], [1.29, 0.8], [9, 0.8]], y);
const S = [0.12, 1.215, 0.006], WAY = [0.607, -0.795], SHOULDER = [0.142, up(1.215) - 0.006, 0.006];
const WRIST = 0.392, ANKLE = [0.104, 0.012];
const PIVOT = [0, up(1.3), 0.012], K = CAST.size;
/** From the eyes down the face is drawn out: a grown face is longer than a child's. In head units: from, to, how much. */
export const LONG = [-0.02, -0.21, 1.15];
const EYES = 1.548, UNIT = 1.2, LIFT = 0.016;
const drawn = (y) => { const h = (y - EYES) / UNIT; return y + (h > LONG[0] ? 0 : (Math.max(h, LONG[1]) - LONG[0]) * (LONG[2] - 1)) * UNIT; };
const onHead = ([x, y, z]) => [x, drawn(y), z].map((v, q) => PIVOT[q] + (v - PIVOT[q]) * CAST.head + (q === 1 ? LIFT : 0));
const onArm = ([x, y, z]) => {
  const s = Math.sign(x) || 1, d = [Math.abs(x) - S[0], y - S[1], z - S[2]], t = d[0] * WAY[0] + d[1] * WAY[1];
  // Slimmer from the wrist on, and the hand a little shorter: these are grown hands on long arms.
  const k = CAST.thick * (1 - 0.17 * ss(0.33, 0.41, t)), far = Math.min(t, WRIST) * CAST.arm + Math.max(0, t - WRIST) * CAST.hand;
  return [s * (SHOULDER[0] + (d[0] - WAY[0] * t) * k + WAY[0] * far), SHOULDER[1] + (d[1] - WAY[1] * t) * k + WAY[1] * far, SHOULDER[2] + d[2] * k];
};
/** `arm`, `head`: how much a spot belongs to each. */
function put([x, y, z], arm, head, build = BUILD.his) {
  let p = [x, up(y), z];
  if (head) p = onHead(p);
  else {
    p = [x * line(build, y), p[1], z * deep(y)];
    // Shoes are smaller, about the ankle.
    const f = arm ? 0 : ss(0.24, 0.07, y), a = (Math.sign(x) || 1) * ANKLE[0]; if (f) { p[0] += (a - p[0]) * (1 - CAST.foot) * f; p[2] += (ANKLE[1] - p[2]) * (1 - CAST.foot) * f; }
    if (arm) { const h = onArm([x, y, z]); p = p.map((v, q) => v + (h[q] - v) * arm); }
  }
  return p.map((v) => v * K);
}
export function recast(m, joints, kind, her) {
  const arms = new Set(joints.map((n, i) => (/^(arm|fore|hand)/.test(n) ? i : -1)).filter((i) => i >= 0)), head = kind === 'heads' ? 1 : 0;
  for (let i = 0; i < m.v.length / 3; i++) {
    let a = 0; for (let q = 0; q < 4; q++) if (arms.has(m.j[i * 4 + q])) a += m.w[i * 4 + q];
    const p = [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]], r = put(p, a, head, her ? BUILD.her : BUILD.his), k = head ? 1 : Math.sqrt(squeeze(p[1]));
    const n = [m.n[i * 3] * k, m.n[i * 3 + 1], m.n[i * 3 + 2] * k], l = Math.hypot(...n) || 1;
    for (let q = 0; q < 3; q++) { m.v[i * 3 + q] = r[q]; m.n[i * 3 + q] = n[q] / l; }
    // How much of it is arm goes along, so that prints keep their size (figure.ts).
    if (!head) m.e[i * 2 + 1] = a;
  }
}
export function recastDoc(src, face) {
  const at = Object.fromEntries(Object.entries(src.at).map(([n, p]) => [n, put(p, /^(arm|fore|hand|tip|palm)/.test(n) ? 1 : 0, /^(head|tail|eyes)/.test(n) ? 1 : 0)]));
  const [l0, l1, lk] = src.legs, [b0, b1, bk] = src.body;
  return { at, face: { ...face, center: put(face.center, 0, 1), scale: face.scale * CAST.head * K, long: LONG }, legs: [l0, l1, lk * CAST.legs], body: [b0, b1, bk * CAST.body], size: K, arm: { from: S.map((v, q) => (q === 1 ? up(v) : v)), to: SHOULDER, way: WAY, long: CAST.arm, thick: CAST.thick } };
}
