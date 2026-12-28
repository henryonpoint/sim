/** Glasses, hats and earrings, made here. Measured from the head joint, before the head is made its final size. */
import { KIND, SLOT, wear } from './bodies.mjs';
import { join, mix, smoothNormals, ss } from './kit.mjs';

const { PI, sin, cos, hypot, abs } = Math;
const mesh = (v, f) => smoothNormals({ v: Float64Array.from(v), n: new Float64Array(v.length), uv: new Float64Array((v.length / 3) * 2).fill(0.5), f });
const EYE = [0.0355, 0.0655, -0.108];
export function extras() {
  const tube = (path, R, closed = false, sides = 7) => {
    const v = [], f = [], n = path.length, P = (i) => path[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
    for (let i = 0; i < n; i++) { const d = unit(P(i + 1).map((x, q) => x - P(i - 1)[q])), up = abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], s = unit(cross(d, up)), t = cross(s, d); for (let k = 0; k < sides; k++) { const a = (k / sides) * 2 * PI; v.push(...P(i).map((x, q) => x + (s[q] * cos(a) + t[q] * sin(a)) * R)); } }
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < sides; k++) { const a = i * sides + k, b = i * sides + ((k + 1) % sides), c = ((i + 1) % n) * sides + k, e = ((i + 1) % n) * sides + ((k + 1) % sides); f.push(a, c, b, b, c, e); }
    return mesh(v, f);
  };
  const paper = (p, a, b = a, kind = KIND.cloth) => { const q = wear(p, a, b, kind); q.cell = 'paper'; return q; };
  const bend = (x) => EYE[2] + ss(0.02, 0.09, abs(x)) * 0.03 + 0;
  const glasses = (shape, R, lens) => {
    const ring = (s) => Array.from({ length: 26 }, (_, i) => { const [x, y] = shape((i / 26) * 2 * PI); const X = s * EYE[0] + x; return [X, EYE[1] + y, bend(X)]; });
    const arm = (s) => { const [x] = shape(0); const e = s * (EYE[0] + abs(x)); return tube([[e, EYE[1] + 0.006, bend(e)], [s * 0.088, EYE[1] + 0.008, -0.07], [s * 0.098, EYE[1] + 0.008, -0.03], [s * 0.1, EYE[1], 0.002], [s * 0.099, EYE[1] - 0.016, 0.014]], R * 0.85); };
    const parts = [...[-1, 1].flatMap((s) => [tube(ring(s), R, true), arm(s)]), tube([[-0.011, EYE[1] + 0.006, bend(0) - 0.004], [0, EYE[1] + 0.009, bend(0) - 0.006], [0.011, EYE[1] + 0.006, bend(0) - 0.004]], R)];
    const out = [paper(join(...parts), SLOT.extra)];
    if (lens) out.push(paper(join(...[-1, 1].map((s) => { const q = ring(s), v = [s * EYE[0], EYE[1], bend(EYE[0]) - 0.004, ...q.flat()], f = []; for (let i = 0; i < q.length; i++) f.push(0, 1 + i, 1 + ((i + 1) % q.length)); return mesh(v, f); })), SLOT.extra2, SLOT.extra2, KIND.glass));
    return out;
  };
  const round = (a) => [cos(a) * 0.0245, sin(a) * 0.0235], square = (a) => { const [x, y] = [cos(a), sin(a)], p = 4, l = (abs(x) ** p + abs(y) ** p) ** (1 / p); return [(x / l) * 0.0265, (y / l) * 0.0185 - 0.001]; }, wide = (a) => { const [x, y] = square(a); return [x * 1.06, y * 1.12 + (y > 0 ? x * 0.12 : 0)]; };
  /** A dome over the hair. */
  const dome = (R, low, front, thick = 0) => { const v = [], f = [], M = 40, K = 12; for (let k = 0; k <= K; k++) for (let i = 0; i <= M; i++) { const a = (i / M) * 2 * PI, e = mix(PI / 2, low + (front - low) * (0.5 + 0.5 * cos(a)), k / K); v.push(sin(a) * cos(e) * (R[0] + thick), 0.088 + sin(e) * (R[1] + thick), -0.016 - cos(a) * cos(e) * (R[2] + thick)); } for (let k = 0; k < K; k++) for (let i = 0; i < M; i++) { const a = k * (M + 1) + i, b = a + M + 1; f.push(a, a + 1, b, a + 1, b + 1, b); } return mesh(v, f); };
  const band = (R, y0, y1, tilt, out = 0.006) => { const v = [], f = [], M = 44, prof = [[0, 0], [out, 0.1], [out * 1.3, 0.5], [out, 0.9], [0, 1]]; for (let i = 0; i <= M; i++) { const a = (i / M) * 2 * PI; for (const [o, t] of prof) v.push(sin(a) * (R[0] + o), mix(y0, y1, t) + cos(a) * tilt, -0.016 - cos(a) * (R[2] + o)); } const W = prof.length; for (let i = 0; i < M; i++) for (let k = 0; k < W - 1; k++) { const a = i * W + k, b = a + W; f.push(a, a + 1, b, a + 1, b + 1, b); } return mesh(v, f); };
  const brim = (R, wide2, y, tilt, all) => { const v = [], f = [], M = 44, K = 5; for (let i = 0; i <= M; i++) { const a = all ? (i / M) * 2 * PI : mix(-1.05, 1.05, i / M), w = all ? wide2 : wide2 * cos((a / 1.05) * (PI / 2)) ** 0.45; for (let k = 0; k <= K; k++) { const t = k / K; v.push(sin(a) * (R[0] + w * t * (all ? 1 : 0.55)), y + cos(a) * tilt - (all ? t * wide2 * 0.55 : t * t * 0.012 + sin(a) ** 2 * 0.012), -0.016 - cos(a) * (R[2] + w * t)); } } for (let i = 0; i < M; i++) for (let k = 0; k < K; k++) { const a = i * (K + 1) + k, b = a + K + 1; f.push(a, a + 1, b, a + 1, b + 1, b); } return mesh(v, f); };
  const H = [0.122, 0.132, 0.134], ear = (s) => [s * 0.099, 0.022, -0.004];
  return {
    roundGlasses: { group: 'glasses', parts: glasses(round, 0.0016) }, squareGlasses: { group: 'glasses', parts: glasses(square, 0.002) }, boldGlasses: { group: 'glasses', parts: glasses(wide, 0.0031) },
    sunglasses: { group: 'glasses', parts: glasses(wide, 0.0024, true) }, roundShades: { group: 'glasses', parts: glasses(round, 0.0016, true) },
    beanie: { group: 'hat', parts: [paper(dome([0.121, 0.138, 0.131], -0.02, 0.2), SLOT.extra), paper(band([0.119, 0, 0.129], 0.082, 0.118, 0.014, 0.007), SLOT.extra2)] },
    cap: { group: 'hat', parts: [paper(dome([0.12, 0.128, 0.13], -0.06, 0.2), SLOT.extra), paper(brim([0.116, 0, 0.125], 0.07, 0.108, 0.006, false), SLOT.extra2)] },
    capBack: { group: 'hat', parts: [turned(paper(dome([0.12, 0.128, 0.13], 0.22, 0.0), SLOT.extra)), turned(paper(brim([0.116, 0, 0.125], 0.06, 0.09, -0.004, false), SLOT.extra2))].map((p) => p) },
    bucket: { group: 'hat', parts: [paper(dome([0.121, 0.124, 0.131], 0.06, 0.16), SLOT.extra), paper(brim([0.119, 0, 0.129], 0.045, 0.101, 0.006, true), SLOT.extra)] },
    hoops: { group: 'earrings', parts: [paper(join(...[-1, 1].map((s) => tube(Array.from({ length: 18 }, (_, i) => { const a = (i / 18) * 2 * PI, e = ear(s); return [e[0], e[1] - 0.012 + cos(a) * 0.012, e[2] + sin(a) * 0.012]; }), 0.0013, true, 5))), SLOT.white, SLOT.white, KIND.metal)] },
    studs: { group: 'earrings', parts: [paper(join(...[-1, 1].map((s) => { const e = ear(s); return tube([[e[0] - s * 0.002, e[1], e[2]], [e[0] + s * 0.0015, e[1], e[2]], [e[0] + s * 0.003, e[1], e[2]]], 0.0026, false, 8); })), SLOT.white, SLOT.white, KIND.metal)] },
    headphones: { group: 'hat', parts: [paper(tube(Array.from({ length: 21 }, (_, i) => { const a = mix(-0.05, PI + 0.05, i / 20); return [cos(a) * 0.128, 0.05 + sin(a) * 0.172, 0.0]; }), 0.0065), SLOT.extra), paper(join(...[-1, 1].map((s) => tube([[s * 0.103, 0.045, 0], [s * 0.106, 0.045, 0], [s * 0.128, 0.045, 0], [s * 0.132, 0.045, 0]], 0.034, false, 18))), SLOT.extra2)] },
  };
}
function turned(p) { for (const k of ['v', 'n']) for (let i = 0; i < p[k].length; i += 3) { p[k][i] *= -1; p[k][i + 2] = -p[k][i + 2] - (k === 'v' ? 0.032 : 0); } return p; }
const unit = (a) => { const l = hypot(...a) || 1; return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
