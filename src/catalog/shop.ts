import { IcosahedronGeometry, Matrix4 } from 'three/webgpu';
import type { Finish, Vec2 } from '../model/types';
import type { Kit } from './kit';

type V3 = [number, number, number];
type F = Record<string, Finish>;
type P = Record<string, number>;
const paint = (color: string): Finish => ({ material: 'paint', color });
const DARK: Finish = { material: 'plastic', color: '#2b2926' };
const CHROME: Finish = { material: 'chrome' };
const LEAF: Finish = { material: 'foliage', color: '#55783f' };
/** Everything on sale comes in these few colors, so a full shop is still only a few drawings. */
const RED = paint('#c9503f');
const ORANGE = paint('#e08a3c');
const YELLOW = paint('#ecc255');
const GREEN = paint('#7a9f58');
const BLUE = paint('#4f8bab');
const CREAM = paint('#f3e9d2');
const PINK = paint('#e6a0ab');
const BROWN = paint('#9a653c');
const GOODS = [RED, CREAM, BLUE, YELLOW, GREEN, ORANGE, PINK, BROWN];
const good = (i: number): Finish => GOODS[((i % 8) + 8) % 8]!;
/** The same mixed-up order every time. */
const mixed = (n: number): number => Math.floor(Math.abs(Math.sin(n * 12.9898 + 4.1) * 43758.5453) % 1 * 997);

const round = new IcosahedronGeometry(1, 0);
round.setAttribute('normal', round.getAttribute('position').clone());
/** A fruit, a bloom, a scoop: twenty triangles that shade like a ball. */
function blob(k: Kit, f: Finish, at: V3, r: number, tall = 1): void {
  k.sink.within(new Matrix4().makeScale(r, r * tall, r).setPosition(...at), () => k.sink.geometry(f, round));
}
const tin = (k: Kit, f: Finish, [x, y, z]: V3, r: number, h: number, r1 = r, n = 9): void => k.turned(f, [[0.0001, 0], [r, 0], [r1, h], [0.0001, h]], [x, y, z], n);

/** A flat shape facing +Z. Corners counter-clockwise, seen whole from the first one. */
function plate(k: Kit, f: Finish, pts: Vec2[], z: number): void {
  for (let i = 1; i + 1 < pts.length; i++) { const t = [pts[0]!, pts[i]!, pts[i + 1]!]; k.sink.tri(f, t.map(([x, y]): V3 => [x, y, z]) as [V3, V3, V3], [0, 0, 1], t as [Vec2, Vec2, Vec2]); }
}
/** The same with a thickness. */
function slab(k: Kit, f: Finish, pts: Vec2[], z0: number, z1: number): void {
  plate(k, f, pts, z1);
  k.sink.within(new Matrix4().makeRotationY(Math.PI), () => plate(k, f, pts.map(([x, y]): Vec2 => [-x, y]).reverse(), -z0));
  pts.forEach(([x, y], i) => {
    const [u, v] = pts[(i + 1) % pts.length]!;
    const l = Math.hypot(u - x, v - y) || 1;
    k.sink.quad(f, [[x, y, z1], [x, y, z0], [u, v, z0], [u, v, z1]], [(v - y) / l, -(u - x) / l, 0], [[0, 0], [z1 - z0, 0], [z1 - z0, l], [0, l]]);
  });
}
const ring = (x: number, y: number, r: number, n = 14, from = 0, to = 360): Vec2[] => Array.from({ length: n + (to - from < 360 ? 1 : 0) }, (_, i): Vec2 => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; });
/** A line drawn with a broad brush, flat on z. */
function stroke(k: Kit, f: Finish, pts: Vec2[], w: number, z: number): void {
  for (let i = 1; i < pts.length; i++) {
    const [[x, y], [u, v]] = [pts[i - 1]!, pts[i]!];
    const l = Math.hypot(u - x, v - y) || 1;
    const [a, b] = [((u - x) / l) * w * 0.5, ((v - y) / l) * w * 0.5];
    plate(k, f, [[x - a + b, y - b - a], [u + a + b, v + b - a], [u + a - b, v + b + a], [x - a - b, y - b + a]], z);
  }
}

/* ——— Lettering ——— */

/** Letters as brush strokes on a grid 4 wide and 6 high: two digits a point. */
const O = '1030414536160501 10'.replace(' ', '');
const LETTERS: Record<string, string> = {
  A: '002640 1232', B: '0006 063645443303 3342413000', C: '4536160501103041', D: '00062644422000', E: '46060040 0333', F: '460600 0333', G: '45361605011030414323', H: '0006 4046 0343', I: '0006', J: '3631201001', K: '0006 460340',
  L: '060030', M: '0006234640', N: '00064046', O, P: '00063645443303', Q: `${O} 2240`, R: '00063645443303 2340', S: '453616050413334241301001', T: '0646 2620', U: '060110304146', V: '062046', W: '0610233046', X: '0046 0640', Y: '062346 2320', Z: '06460040',
  '&': '400516252401102042', "'": '0605', '-': '1333', '!': '0602 0001', '.': '0001', '0': O, '1': '051610', '2': '051636454400 0040'.replace(' ', ''), '3': '0516364544334241301001 1333', '4': '30360242', '5': '460604344341301001', '6': '4536160501103041423303', '7': '064610', '8': '13040516364544331302011030414233', '9': '011030414536160504 1343'.replace(' ', ''),
};
/** Writes a line of text centered on 0, 0, as large as the space allows. */
export function write(k: Kit, f: Finish, text: string, w: number, h: number, z: number): void {
  const list = [...text.toUpperCase()].map((c) => {
    const lines = (LETTERS[c] ?? '').split(' ').filter(Boolean).map((s) => Array.from({ length: s.length / 2 }, (_, i): Vec2 => [+s[i * 2]!, +s[i * 2 + 1]!]));
    return { lines, wide: lines.length ? Math.max(...lines.flat().map((p) => p[0])) : 1.4 };
  });
  const total = list.reduce((t, c) => t + c.wide + 1.7, -1.7);
  const s = Math.min(h / 7, w / Math.max(6, total + 1));
  let x = (-total * s) / 2;
  for (const c of list) { for (const l of c.lines) stroke(k, f, l.map(([a, b]): Vec2 => [x + a * s, (b - 3) * s]), s * 1.05, z); x += (c.wide + 1.7) * s; }
}

/** Pictures that say what a shop sells, about 2 units across, for signs and boards. */
export const ICONS = ['cup', 'loaf', 'apple', 'book', 'shirt', 'flower', 'bear', 'cone', 'hammer', 'burger', 'star'] as const;
function picture(k: Kit, n: number, s: number, z: number): void {
  const step = 0.004;
  const at = (l: Vec2[]) => l.map(([x, y]): Vec2 => [x * s, y * s]);
  const p = (f: Finish, l: Vec2[], up = 1) => plate(k, f, at(l), z + up * step);
  const b = (f: Finish, l: Vec2[], w: number, up = 1) => stroke(k, f, at(l), w * s, z + up * step);
  const draw: Record<(typeof ICONS)[number], () => void> = {
    cup() { b(BLUE, ring(0.42, -0.08, 0.24, 8, -90, 90), 0.12); p(BLUE, [[-0.36, -0.55], [0.26, -0.55], [0.45, 0.28], [-0.55, 0.28]], 2); for (const x of [-0.25, 0.12]) b(BROWN, [[x, 0.42], [x + 0.08, 0.55], [x - 0.02, 0.7], [x + 0.06, 0.82]], 0.08); },
    loaf() { p(BROWN, [[-0.65, -0.45], [0.65, -0.45], [0.75, 0.05], [0.6, 0.38], [0.25, 0.52], [-0.25, 0.52], [-0.6, 0.38], [-0.75, 0.05]]); for (const x of [-0.38, 0, 0.38]) b(YELLOW, [[x - 0.12, -0.05], [x + 0.1, 0.32]], 0.12, 2); },
    apple() { p(RED, ring(-0.22, -0.1, 0.46)); p(RED, ring(0.22, -0.1, 0.46)); b(BROWN, [[0, 0.25], [0.08, 0.62]], 0.1, 2); p(GREEN, [[0.1, 0.45], [0.35, 0.42], [0.55, 0.65], [0.3, 0.7]], 2); },
    book() { for (const d of [-1, 1]) { const l: Vec2[] = [[0, -0.5], [d * 0.72, -0.36], [d * 0.72, 0.5], [0, 0.36]]; p(BLUE, d > 0 ? l : [...l].reverse()); for (const y of [0.18, -0.02, -0.22]) b(CREAM, [[d * 0.16, y + 0.03], [d * 0.56, y + 0.11]], 0.07, 2); } },
    shirt() { p(GREEN, [[-0.36, -0.62], [0.36, -0.62], [0.36, 0.5], [-0.36, 0.5]]); p(GREEN, [[-0.36, 0.5], [-0.82, 0.12], [-0.6, -0.12], [-0.3, 0.12]]); p(GREEN, [[0.3, 0.12], [0.6, -0.12], [0.82, 0.12], [0.36, 0.5]]); p(CREAM, ring(0, 0.5, 0.17, 6, 180, 360), 2); },
    flower() { b(GREEN, [[0, 0], [0.05, -0.8]], 0.1); for (let i = 0; i < 6; i++) p(PINK, ring(Math.cos(i * 1.047) * 0.36, 0.2 + Math.sin(i * 1.047) * 0.36, 0.23, 9), 2); p(YELLOW, ring(0, 0.2, 0.2, 10), 3); },
    bear() { for (const x of [-0.45, 0.45]) p(BROWN, ring(x, 0.42, 0.23, 10)); p(BROWN, ring(0, -0.05, 0.62, 18), 2); p(CREAM, ring(0, -0.25, 0.27, 12), 3); p(DARK, ring(0, -0.15, 0.09, 8), 4); for (const x of [-0.24, 0.24]) p(DARK, ring(x, 0.12, 0.07, 8), 4); },
    cone() { p(ORANGE, [[0, -0.85], [0.36, 0.02], [-0.36, 0.02]]); p(PINK, ring(-0.18, 0.2, 0.32, 12), 2); p(CREAM, ring(0.2, 0.22, 0.3, 12), 3); p(RED, ring(0.02, 0.52, 0.3, 12), 4); },
    hammer() { b(BROWN, [[-0.45, -0.7], [0.15, 0.3]], 0.2); b(BLUE, [[-0.28, 0.55], [0.5, 0.1]], 0.36, 2); },
    burger() { p(ORANGE, ring(0, 0.1, 0.68, 10, 0, 180)); b(GREEN, [[-0.6, 0.02], [0.6, 0.02]], 0.16, 2); b(BROWN, [[-0.55, -0.16], [0.55, -0.16]], 0.2, 3); p(ORANGE, [[-0.55, -0.55], [0.55, -0.55], [0.68, -0.3], [-0.68, -0.3]], 2); for (const [x, y] of [[-0.3, 0.42], [0.05, 0.52], [0.32, 0.36]] as const) p(CREAM, ring(x, y, 0.05, 6), 2); },
    star() { for (let i = 0; i < 5; i++) { const a = 90 + i * 72; const at0 = (d: number, r: number): Vec2 => [Math.cos((d * Math.PI) / 180) * r, Math.sin((d * Math.PI) / 180) * r]; p(YELLOW, [[0, 0], at0(a - 36, 0.36), at0(a, 0.82), at0(a + 36, 0.36)]); } },
  };
  draw[ICONS[n] ?? 'star']();
}

/* ——— Goods ——— */

const croissant = (k: Kit, [x, y, z]: V3) => { for (let i = -2; i <= 2; i++) blob(k, BROWN, [x + i * 0.03, y + 0.022, z + Math.abs(i) * 0.011], 0.031 - Math.abs(i) * 0.005); };
const donut = (k: Kit, [x, y, z]: V3, f: Finish) => k.turned(f, [[0.02, 0.012], [0.03, 0], [0.05, 0], [0.058, 0.016], [0.045, 0.034], [0.028, 0.032], [0.02, 0.012]], [x, y, z], 9);
const cupcake = (k: Kit, [x, y, z]: V3, f: Finish) => { tin(k, CREAM, [x, y, z], 0.026, 0.04, 0.037, 8); blob(k, f, [x, y + 0.055, z], 0.038, 0.9); };
const loaf = (k: Kit, [x, y, z]: V3, l = 0.24) => k.box(BROWN, [x, y + 0.045, z], [0.11, 0.09, l], 0.03, 2);
const shirt = (k: Kit, f: Finish, s = 1) => {
  slab(k, f, [[-0.17, -0.56], [0.17, -0.56], [0.19, 0], [-0.19, 0]].map(([x, y]): Vec2 => [x! * s, y! * s]), -0.022, 0.022);
  for (const d of [-1, 1]) { const l = ([[0.15, 0], [0.18, -0.2], [0.3, -0.24], [0.34, -0.17]] as Vec2[]).map(([x, y]): Vec2 => [d * x * s, y * s]); slab(k, f, d > 0 ? [l[1]!, l[2]!, l[3]!, l[0]!] : [l[0]!, l[3]!, l[2]!, l[1]!], -0.018, 0.018); }
};
/** A bucket of one kind of flower. */
const bunch = (k: Kit, [x, y, z]: V3, i: number, bucket: Finish) => {
  tin(k, bucket, [x, y, z], 0.085, 0.24, 0.11, 10);
  blob(k, LEAF, [x, y + 0.3, z], 0.12, 0.9);
  for (let j = 0; j < 7; j++) { const a = j * 1.047; const r = j ? 0.095 : 0; blob(k, [PINK, YELLOW, RED, CREAM, ORANGE][i % 5]!, [x + Math.cos(a) * r, y + 0.42 - (j ? 0.035 : 0) + (j % 2) * 0.02, z + Math.sin(a) * r], 0.045); }
};
const sprout = (k: Kit, [x, y, z]: V3, i: number) => { tin(k, i % 2 ? { material: 'clay', color: '#b9693f' } : CREAM, [x, y, z], 0.055, 0.1, 0.075, 9); if (i % 3 === 2) { blob(k, LEAF, [x, y + 0.2, z], 0.055, 2.2); } else for (let j = 0; j < 4; j++) blob(k, LEAF, [x + Math.cos(j * 1.6) * 0.045, y + 0.16 + (j % 2) * 0.04, z + Math.sin(j * 1.6) * 0.045], 0.055, 1.3); };
/** Books standing on a board, a few of each color together. */
function books(k: Kit, x0: number, x1: number, y: number, z: number, d: number, high: number, seed: number): void {
  for (let x = x0, i = seed; x < x1 - 0.03; i++) {
    const w = Math.min(x1 - x, 0.035 + (mixed(i) % 5) * 0.016);
    const h = high * (0.72 + (mixed(i + 40) % 6) * 0.05);
    if (mixed(i + 7) % 9) k.box(good(mixed(i + 3)), [x + w / 2, y + h / 2, z], [w - 0.003, h, d], 0, 1);
    x += w;
  }
}
function crate(k: Kit, wood: Finish, c: V3, w: number, d: number, tilt: number, fill: (x: number, z: number, i: number) => void): void {
  k.within(new Matrix4().makeRotationX(tilt).setPosition(...c), () => {
    k.box(wood, [0, 0.01, 0], [w, 0.02, d], 0, 0);
    for (const s of [-1, 1]) { k.box(wood, [0, 0.06, s * (d / 2 - 0.01)], [w, 0.12, 0.02], 0, 0); k.box(wood, [s * (w / 2 - 0.01), 0.06, 0], [0.02, 0.12, d], 0, 2); }
    let i = 0;
    for (let x = -w / 2 + 0.075; x < w / 2 - 0.05; x += 0.105) for (let z = -d / 2 + 0.075; z < d / 2 - 0.05; z += 0.105) fill(x + (i % 2) * 0.008, z, i++);
  });
}
const FRUIT: [Finish, number][] = [[RED, 0.055], [ORANGE, 0.055], [YELLOW, 0.05], [GREEN, 0.056], [PINK, 0.052], [BROWN, 0.048]];

function counter(k: Kit, f: F, w: number, h = 0.95, d = 0.6): void {
  k.box(DARK, [0, 0.04, -0.02], [w - 0.06, 0.08, d - 0.1], 0, 0);
  k.box(f.body!, [0, (h + 0.04) / 2, -0.01], [w - 0.02, h - 0.12, d - 0.06], 0, 1);
  const n = Math.max(2, Math.round(w / 0.42));
  for (let i = 0; i < n; i++) k.box(f.panel ?? f.body!, [-w / 2 + ((i + 0.5) * w) / n, (h + 0.05) / 2, d / 2 - 0.03], [w / n - 0.07, h - 0.27, 0.02], 0.006, 1);
  k.box(f.top!, [0, h - 0.02, 0], [w, 0.04, d], 0.008, 0);
}
/** Upright boards with shelves between. Gives the height of each shelf. */
function rack(k: Kit, wood: Finish, w: number, h: number, d: number, shelves: number, low = 0.1): number[] {
  for (const s of [-1, 1]) k.box(wood, [s * (w / 2 - 0.0125), h / 2, 0], [0.025, h, d], 0, 1);
  k.box(wood, [0, h / 2 + low / 2, -d / 2 + 0.01], [w - 0.05, h - low, 0.02], 0, 0);
  k.box(wood, [0, h - 0.0125, 0], [w - 0.05, 0.025, d], 0, 0);
  k.box(wood, [0, low / 2, 0.005], [w - 0.05, low, d - 0.05], 0, 0);
  const ys = Array.from({ length: shelves }, (_, i) => low + ((h - low - 0.03) * i) / shelves);
  for (const y of ys.slice(1)) k.box(wood, [0, y - 0.011, 0.005], [w - 0.05, 0.022, d - 0.03], 0, 0);
  return ys;
}
function canopy(k: Kit, a: Finish, b: Finish, w: number, back: number, front: number, deep: number, z0 = 0): void {
  const n = Math.max(4, Math.round(w / 0.36));
  const l = Math.hypot(back - front, deep);
  const up: V3 = [0, deep / l, (back - front) / l];
  const z1 = z0 + deep;
  for (let i = 0; i < n; i++) {
    const f = i % 2 ? b : a;
    const [x0, x1, m] = [-w / 2 + (w * i) / n, -w / 2 + (w * (i + 1)) / n, -w / 2 + (w * (i + 0.5)) / n];
    const uv = [[x0, 0], [x1, 0], [x1, l], [x0, l]] as [Vec2, Vec2, Vec2, Vec2];
    k.sink.quad(f, [[x0, front, z1], [x1, front, z1], [x1, back, z0], [x0, back, z0]], up, uv);
    k.sink.quad(f, [[x0, back - 0.015, z0], [x1, back - 0.015, z0], [x1, front - 0.015, z1], [x0, front - 0.015, z1]], [0, -up[1], -up[2]], uv);
    // The hanging edge, cut into points.
    const edge: Vec2[] = [[x0, front - 0.13], [m, front - 0.2], [x1, front - 0.13], [x1, front], [x0, front]];
    plate(k, f, edge, z1);
    k.sink.within(new Matrix4().makeRotationY(Math.PI), () => plate(k, f, edge.map(([x, y]): Vec2 => [-x, y]).reverse(), -z1 + 0.004));
  }
}
/** A swing seat on its two ropes, hanging from y = 2.12. */
const seat = (k: Kit, f: Finish, x: number) => { k.box(f, [x, 0.5, 0], [0.46, 0.035, 0.2], 0.008, 0); for (const s of [-0.2, 0.2]) k.box(f, [x + s, 1.31, 0], [0.018, 1.62, 0.018], 0, 1); };

/** Things for shops, markets, picture houses and playgrounds. */
export const SHOP: Record<string, (k: Kit, f: F, p: P) => void> = {
  'shop-counter': (k, f, p) => counter(k, f, p.w ?? 1.5),
  till(k, f) {
    k.box(f.body!, [0, 0.05, 0], [0.36, 0.1, 0.36], 0.01, 0);
    k.within(new Matrix4().makeRotationX(0.5).setPosition(0, 0.15, -0.05), () => { k.box(f.body!, [0, 0, 0], [0.32, 0.06, 0.24], 0.01, 0); for (let i = 0; i < 9; i++) k.box(i === 8 ? RED : CREAM, [-0.08 + (i % 3) * 0.08, 0.036, -0.06 + Math.floor(i / 3) * 0.06], [0.05, 0.015, 0.04], 0, 0); });
    k.box(f.body!, [0, 0.24, -0.13], [0.24, 0.13, 0.05], 0.01, 0);
    k.box({ material: 'black-glass' }, [0, 0.245, -0.103], [0.19, 0.075, 0.004], 0, 0);
  },
  'coffee-bar'(k, f) {
    counter(k, f, 1.8);
    const m = f.metal!;
    k.box(m, [-0.3, 1.13, -0.03], [0.78, 0.3, 0.38], 0.03, 0);
    k.box(DARK, [-0.3, 1.0, 0.0], [0.7, 0.06, 0.42], 0.01, 0);
    k.box(f.panel!, [-0.3, 1.3, -0.03], [0.82, 0.05, 0.42], 0.015, 0);
    for (const x of [-0.5, -0.12]) { k.bar(CHROME, [x, 1.13, 0.17], [x, 1.08, 0.17], 0.035, 0.035, 9); k.bar(DARK, [x, 1.09, 0.18], [x, 1.08, 0.29], 0.013, 0.013, 6); tin(k, CREAM, [x, 1.03, 0.16], 0.022, 0.035, 0.03, 8); }
    for (let i = 0; i < 6; i++) tin(k, i % 2 ? CREAM : f.panel!, [-0.58 + i * 0.11, 1.325, -0.05], 0.032, 0.055, 0.042, 8);
    tin(k, DARK, [0.32, 0.95, -0.06], 0.075, 0.2, 0.06, 10);
    k.turned(BROWN, [[0.06, 1.15], [0.095, 1.36], [0.0001, 1.36]], [0.32, 0, -0.06], 10);
    for (const [x, c] of [[0.55, RED], [0.67, YELLOW], [0.79, GREEN]] as const) { tin(k, c, [x, 0.95, -0.12], 0.034, 0.17, 0.034, 8); tin(k, DARK, [x, 1.12, -0.12], 0.012, 0.05, 0.012, 6); }
  },
  'pastry-case'(k, f) {
    const w = 1.5;
    counter(k, { ...f, top: f.body! }, w, 0.6, 0.7);
    for (const x of [-1, 1]) { k.box(f.metal!, [x * (w / 2 - 0.012), 0.95, -0.33], [0.024, 0.7, 0.024], 0, 1); k.box(f.metal!, [x * (w / 2 - 0.012), 0.95, 0.2], [0.024, 0.7, 0.024], 0, 1); }
    k.box(f.body!, [0, 0.95, -0.335], [w - 0.05, 0.7, 0.012], 0, 0);
    k.box(CREAM, [0, 0.93, -0.08], [w - 0.03, 0.018, 0.48], 0, 0);
    k.box(f.top!, [0, 1.3, -0.07], [w, 0.035, 0.56], 0.006, 0);
    const line = (y: number, zs: number[], n: number, one: (at: V3, i: number) => void) => { let i = 0; for (const z of zs) for (let j = 0; j < n; j++) one([-0.62 + (1.24 * j) / (n - 1), y, z], i++); };
    line(0.6, [0.12, -0.08], 6, (c, i) => (i % 6 < 3 ? croissant(k, c) : loaf(k, c, 0.17)));
    line(0.94, [0.08, -0.08], 8, (c, i) => (i % 8 < 4 ? donut(k, c, [PINK, BROWN, CREAM, YELLOW][i % 4]!) : cupcake(k, c, [PINK, CREAM, RED, BLUE][i % 4]!)));
    line(1.317, [-0.05], 4, (c, i) => (i % 3 ? loaf(k, c) : cupcake(k, [c[0], c[1] + 0.0, c[2]], RED)));
  },
  'shelf-goods'(k, f, p) {
    const w = 1.2;
    const ys = rack(k, f.wood!, w, 1.75, 0.42, 4);
    const kind = p.kind ?? 0;
    ys.forEach((y, r) => {
      if (kind === 1) { for (let i = 0; i < 6; i++) { const c = good(r * 3 + i); tin(k, c, [-0.47 + i * 0.188, y, 0.05], 0.075, 0.17, 0.075, 10); tin(k, CREAM, [-0.47 + i * 0.188, y + 0.17, 0.05], 0.068, 0.012, 0.068, 10); } return; }
      if (kind === 3) { for (let i = 0; i < 6; i++) if ((r + i) % 3) loaf(k, [-0.46 + i * 0.184, y, 0.04], 0.32); else for (let j = 0; j < 2; j++) croissant(k, [-0.46 + i * 0.184, y, -0.04 + j * 0.13]); return; }
      if (kind === 2) { for (let i = 0; i < 5; i++) sprout(k, [-0.45 + i * 0.225, y, 0.05 + (i % 2) * 0.03], r * 2 + i); return; }
      for (let x = -0.55, i = r * 9; x < 0.5; i++) {
        const c = good(mixed(i));
        const n = 2 + (mixed(i + 5) % 2);
        for (let j = 0; j < n && x < 0.5; j++) {
          if (mixed(i + 9) % 2) { tin(k, c, [x + 0.045, y, 0.08], 0.038, 0.13 + (mixed(i) % 3) * 0.03, 0.038, 8); x += 0.09; } else { const q = 0.1 + (mixed(i) % 3) * 0.02; const h = 0.16 + (mixed(i + 2) % 4) * 0.035; k.box(c, [x + q / 2, y + h / 2, 0.06], [q - 0.008, h, 0.2], 0, 1); k.box(good(mixed(i) + 3), [x + q / 2, y + h * 0.55, 0.1605], [q * 0.6, h * 0.3, 0.002], 0, 0); x += q; }
        }
      }
    });
  },
  'fridge-wall'(k, f) {
    const [w, h, d] = [1.8, 2.05, 0.7];
    k.box(f.body!, [0, h / 2, -d / 2 + 0.03], [w, h, 0.06], 0, 0);
    for (const x of [-1, 1]) k.box(f.body!, [x * (w / 2 - 0.02), h / 2, 0], [0.04, h, d], 0.006, 1);
    k.box(f.body!, [0, 0.14, 0], [w - 0.08, 0.28, d], 0.006, 0);
    k.box(f.accent!, [0, h - 0.12, 0.02], [w - 0.08, 0.24, d - 0.04], 0.006, 0);
    k.box(CREAM, [0, h - 0.25, 0.1], [w - 0.1, 0.02, 0.4], 0, 0);
    for (const y of [0.28, 0.66, 1.02, 1.37]) {
      if (y > 0.3) k.box(CREAM, [0, y - 0.01, -0.03], [w - 0.08, 0.02, 0.52], 0, 0);
      for (let i = 0; i < 13; i++) {
        const [x, c] = [-0.78 + i * 0.13, good(Math.floor(i / 3) + Math.round(y * 7))];
        if (y < 0.4) k.box(c, [x, y + 0.1, 0.12], [0.1, 0.2, 0.2], 0, 1); else { tin(k, c, [x, y, 0.14], 0.036, 0.19, 0.03, 7); tin(k, CREAM, [x, y + 0.19, 0.14], 0.014, 0.05, 0.014, 6); }
      }
    }
  },
  'fruit-stand'(k, f) {
    for (const x of [-0.66, 0.66]) { k.box(f.wood!, [x, 0.3, 0.32], [0.05, 0.6, 0.05], 0, 1); k.box(f.wood!, [x, 0.44, -0.36], [0.05, 0.88, 0.05], 0, 1); k.box(f.wood!, [x, 0.12, 0], [0.04, 0.05, 0.7], 0, 2); }
    [0, 1, 2, 3, 4, 5].forEach((i) => { const [c, r] = FRUIT[i]!; crate(k, f.wood!, [-0.46 + (i % 3) * 0.46, i < 3 ? 0.6 : 0.8, i < 3 ? 0.18 : -0.22], 0.44, 0.38, 0.42, (x, z) => blob(k, c, [x, 0.08, z], r)); });
  },
  'book-wall'(k, f) { rack(k, f.wood!, 1.2, 2.15, 0.34, 6, 0.12).forEach((y, i) => books(k, -0.56, 0.56, y, 0.02, 0.2, 0.32, i * 31 + 3)); },
  'book-table'(k, f) {
    k.box(f.wood!, [0, 0.72, 0], [1.4, 0.04, 0.8], 0.008, 0);
    k.box(f.wood!, [0, 0.2, 0], [1.24, 0.03, 0.64], 0, 0);
    for (const x of [-0.64, 0.64]) for (const z of [-0.34, 0.34]) k.box(f.wood!, [x, 0.35, z], [0.06, 0.7, 0.06], 0, 1);
    for (let i = 0; i < 8; i++) { const [x, z, n] = [-0.51 + (i % 4) * 0.34, i < 4 ? 0.19 : -0.18, 2 + (mixed(i) % 4)]; for (let j = 0; j < n; j++) k.at([x, 0.758 + j * 0.036, z], (mixed(i + j) % 5) * 0.05 - 0.1, () => k.box(good(mixed(i) + (j < n - 1 ? j : 3)), [0, 0, 0], [0.19, 0.034, 0.26], 0, 2)); }
    k.at([0.4, 0.216, 0], 0, () => { for (let i = 0; i < 4; i++) k.box(good(i + 2), [-0.75 + i * 0.27, 0.08, 0.05], [0.2, 0.16, 0.3], 0, 2); });
  },
  'clothes-rack'(k, f) {
    const m = f.metal!;
    for (const x of [-0.7, 0.7]) { k.bar(m, [x, 0.02, 0], [x, 1.5, 0], 0.014, 0.014, 7); k.box(m, [x, 0.02, 0], [0.04, 0.03, 0.5], 0, 2); }
    k.within(new Matrix4().makeRotationZ(-Math.PI / 2), () => k.turned(m, [[0.0001, -0.7], [0.014, -0.7], [0.014, 0.7], [0.0001, 0.7]], [-1.5, 0, 0], 7));
    for (let i = 0; i < 9; i++) k.at([-0.56 + i * 0.14, 1.4, 0], Math.PI / 2 + (mixed(i) % 5) * 0.05 - 0.1, () => { k.box(DARK, [0, 0.05, 0], [0.008, 0.1, 0.008], 0, 1); shirt(k, good(mixed(i + 2)), 0.9 + (i % 3) * 0.15); });
  },
  mannequin(k, f) {
    const s = f.body!;
    tin(k, DARK, [0, 0, 0], 0.2, 0.025, 0.19, 18);
    k.bar(CHROME, [0, 0.02, 0], [0, 0.9, 0], 0.014, 0.014, 7);
    k.within(new Matrix4().makeScale(1, 1, 0.62), () => {
      k.turned(f.skirt!, [[0.27, 0.55], [0.17, 0.98], [0.0001, 0.98]], [0, 0, 0], 16);
      k.turned(f.skirt!, [[0.0001, 0.56], [0.26, 0.56]].reverse() as Vec2[], [0, 0, 0], 16);
      k.turned(f.top!, [[0.172, 0.94], [0.15, 1.08], [0.19, 1.28], [0.2, 1.4], [0.13, 1.47], [0.06, 1.49]], [0, 0, 0], 16);
    });
    k.turned(s, [[0.05, 1.47], [0.045, 1.55], [0.09, 1.62], [0.098, 1.7], [0.075, 1.78], [0.0001, 1.81]], [0, 0, 0], 14);
    for (const d of [-1, 1]) k.bar(f.top!, [d * 0.19, 1.4, 0], [d * 0.24, 1.08, 0.02], 0.05, 0.042, 8);
    k.box(RED, [0, 1.47, 0.02], [0.17, 0.045, 0.16], 0.015, 0);
  },
  'fitting-room'(k, f) {
    const [w, h, d] = [1.15, 2.15, 1.05];
    for (const s of [-1, 1]) k.box(f.wood!, [s * (w / 2 - 0.02), h / 2, 0], [0.04, h, d], 0, 1);
    k.box(f.wood!, [0, h / 2, -d / 2 + 0.02], [w - 0.08, h, 0.04], 0, 1);
    k.box({ material: 'mirror' }, [0, 1.1, -d / 2 + 0.046], [0.5, 1.5, 0.006], 0, 1);
    k.bar(CHROME, [-w / 2 + 0.04, h - 0.1, d / 2 - 0.05], [w / 2 - 0.04, h - 0.1, d / 2 - 0.05], 0.012, 0.012, 7);
    for (let i = 0; i < 5; i++) k.box(f.curtain!, [-w / 2 + 0.08 + i * 0.066, h / 2 + 0.02, d / 2 - 0.05 + (i % 2) * 0.025], [0.07, h - 0.3, 0.035], 0.012, 1);
  },
  'flower-stand'(k, f) {
    for (const [y, z] of [[0.18, 0.18], [0.42, -0.14]] as const) { k.box(f.wood!, [0, y - 0.015, z], [1.2, 0.03, 0.32], 0, 0); for (const x of [-0.56, 0.56]) k.box(f.wood!, [x, y / 2 - 0.015, z], [0.04, y - 0.03, 0.28], 0, 1); }
    for (let i = 0; i < 4; i++) bunch(k, [-0.44 + (i % 2) * 0.58 + (i > 1 ? 0.29 : 0), i < 2 ? 0.18 : 0.42, i < 2 ? 0.18 : -0.14], i + 1, f.bucket!);
  },
  'plant-stand': (k, f) => { for (const [y, z] of [[0.3, 0.16], [0.68, -0.08], [1.06, -0.16]] as const) k.box(f.wood!, [0, y, z], [1.2, 0.03, 0.26], 0, 0); for (const x of [-0.57, 0.57]) { k.box(f.wood!, [x, 0.53, -0.16], [0.04, 1.06, 0.2], 0, 1); k.box(f.wood!, [x, 0.15, 0.16], [0.04, 0.29, 0.24], 0, 1); } for (let i = 0; i < 12; i++) { const r = Math.floor(i / 4); sprout(k, [-0.42 + (i % 4) * 0.28, [0.315, 0.695, 1.075][r]!, [0.16, -0.08, -0.16][r]!], i + r); } },
  'toy-shelf'(k, f) {
    const ys = rack(k, f.wood!, 1.2, 1.5, 0.4, 3, 0.1);
    const y = (i: number) => ys[i]!;
    // Bears, a train, blocks, balls and a rocket.
    for (const [x, c] of [[-0.4, BROWN], [-0.12, CREAM], [0.16, PINK]] as const) { blob(k, c, [x, y(1) + 0.1, 0.05], 0.1); blob(k, c, [x, y(1) + 0.24, 0.05], 0.075); for (const s of [-1, 1]) { blob(k, c, [x + s * 0.055, y(1) + 0.3, 0.05], 0.03); blob(k, c, [x + s * 0.09, y(1) + 0.04, 0.12], 0.04); } blob(k, DARK, [x, y(1) + 0.235, 0.125], 0.014); }
    for (let i = 0; i < 3; i++) { k.box(good([0, 2, 3][i]!), [-0.4 + i * 0.22, y(0) + 0.1, 0.06], [0.19, 0.12, 0.13], 0.01, 0); for (const s of [-1, 1]) for (const z of [-0.01, 0.13]) blob(k, DARK, [-0.4 + i * 0.22 + s * 0.055, y(0) + 0.03, z], 0.03); }
    k.box(DARK, [-0.45, y(0) + 0.2, 0.06], [0.04, 0.09, 0.04], 0, 1);
    for (const [x, h, c] of [[0.3, 0, BLUE], [0.42, 0, RED], [0.36, 1, YELLOW]] as const) k.box(c, [x, y(0) + 0.055 + h * 0.11, 0.06], [0.105, 0.105, 0.105], 0.006, 0);
    k.turned(RED, [[0.05, 0], [0.065, 0.12], [0.045, 0.24], [0.0001, 0.34]], [0.42, y(1) + 0.03, 0.05], 10);
    for (let i = 0; i < 3; i++) k.at([0.42, y(1) + 0.06, 0.05], i * 2.1, () => k.box(YELLOW, [0.075, 0, 0], [0.06, 0.1, 0.014], 0, 1));
    for (let i = 0; i < 5; i++) blob(k, good(i * 3 + 2), [-0.44 + i * 0.2, y(2) + 0.085, 0.05], 0.085);
  },
  'big-bear'(k, f) {
    const c = f.fur!;
    k.turned(c, [[0.0001, 0], [0.24, 0.02], [0.3, 0.2], [0.26, 0.42], [0.14, 0.58], [0.0001, 0.6]], [0, 0, 0], 16);
    k.turned(c, [[0.0001, 0.54], [0.15, 0.57], [0.23, 0.72], [0.2, 0.88], [0.1, 0.95], [0.0001, 0.96]], [0, 0, 0], 16);
    for (const s of [-1, 1]) { blob(k, c, [s * 0.17, 0.94, 0], 0.085); k.bar(c, [s * 0.2, 0.48, 0.06], [s * 0.31, 0.24, 0.2], 0.085, 0.075, 9); k.bar(c, [s * 0.15, 0.1, 0.12], [s * 0.21, 0.11, 0.42], 0.105, 0.1, 9); blob(k, CREAM, [s * 0.21, 0.11, 0.4], 0.06); blob(k, DARK, [s * 0.08, 0.79, 0.19], 0.022); }
    blob(k, CREAM, [0, 0.69, 0.18], 0.09, 0.8);
    blob(k, DARK, [0, 0.72, 0.265], 0.026, 0.8);
    k.box(RED, [0, 0.565, 0.14], [0.2, 0.07, 0.05], 0.02, 0);
  },
  'ice-counter'(k, f) {
    counter(k, f, 1.8, 0.95, 0.75);
    for (let i = 0; i < 10; i++) { const [x, z] = [-0.7 + (i % 5) * 0.35, i < 5 ? 0.15 : -0.14]; k.box(CHROME, [x, 0.953, z], [0.32, 0.012, 0.26], 0, 0); const c = [PINK, CREAM, BROWN, YELLOW, GREEN, RED, BLUE, CREAM, ORANGE, PINK][i]!; for (const s of [-0.075, 0.075]) blob(k, c, [x + s, 0.965, z], 0.085, 0.75); }
    for (const x of [-0.88, 0.88]) k.box(f.metal ?? CHROME, [x, 1.09, 0.3], [0.02, 0.28, 0.02], 0, 1);
    k.box(f.panel!, [0, 1.24, 0.3], [1.8, 0.03, 0.14], 0.006, 0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) k.turned(ORANGE, [[0.0001, 0], [0.034, 0.12], [0.0001, 0.12]], [-0.6 + i * 0.6, 1.255 + j * 0.03, 0.3], 8);
  },
  'tool-wall'(k, f) {
    const w = 1.4;
    k.box(f.wood!, [0, 1.35, -0.18], [w, 1.4, 0.03], 0, 0);
    k.box(f.wood!, [0, 0.62, 0.0], [w, 0.04, 0.4], 0.006, 0);
    for (const x of [-0.66, 0.66]) k.box(f.wood!, [x, 0.3, 0], [0.05, 0.6, 0.36], 0, 1);
    k.box(f.wood!, [0, 0.12, 0], [w - 0.14, 0.03, 0.36], 0, 0);
    const z = -0.14;
    for (let i = 0; i < 4; i++) { const x = -0.54 + i * 0.17; k.box(BROWN, [x, 1.72, z], [0.028, 0.32, 0.028], 0, 1); k.box(i % 2 ? RED : BLUE, [x, 1.88, z], [0.13, 0.05, 0.045], 0, 0); }
    for (let i = 0; i < 5; i++) { const x = -0.56 + i * 0.11; k.box(good(i * 2), [x, 1.4, z], [0.032, 0.11, 0.032], 0.006, 1); k.box(CHROME, [x, 1.27, z], [0.012, 0.15, 0.012], 0, 1); }
    slab(k, CHROME, [[0.12, 1.3], [0.52, 1.36], [0.52, 1.42], [0.12, 1.45]], z - 0.004, z + 0.004); k.box(YELLOW, [0.58, 1.39, z], [0.12, 0.13, 0.025], 0.008, 1);
    for (const [x, c] of [[0.22, GREEN], [0.42, ORANGE], [0.6, RED]] as const) { k.box(c, [x, 1.78, z + 0.02], [0.1, 0.1, 0.06], 0.012, 0); k.box(DARK, [x - 0.01, 1.68, z + 0.02], [0.045, 0.13, 0.045], 0, 1); }
    for (let i = 0; i < 6; i++) k.box(good(i + 1), [-0.55 + i * 0.22, 0.7, 0.06], [0.18, 0.12, 0.22], 0.006, 2);
    for (let i = 0; i < 4; i++) tin(k, good(i * 3), [-0.48 + i * 0.32, 0.135, 0.02], 0.11, 0.2, 0.11, 10);
  },
  booth(k, f) {
    const w = 1.3;
    k.box(DARK, [0, 0.05, -0.02], [w - 0.06, 0.1, 0.5], 0, 0);
    k.box(f.trim!, [0, 0.22, -0.01], [w - 0.02, 0.26, 0.56], 0.006, 0);
    k.box(f.trim!, [0, 0.6, -0.27], [w, 0.98, 0.07], 0.012, 0);
    k.box(f.seat!, [0, 0.4, 0.03], [w - 0.02, 0.12, 0.56], 0.04, 0);
    for (let i = 0; i < 5; i++) k.box(f.seat!, [-w / 2 + ((i + 0.5) * w) / 5, 0.75, -0.2], [w / 5 - 0.008, 0.6, 0.1], 0.035, 1);
  },
  'diner-table'(k, f) { k.box(CHROME, [0, 0.735, 0], [1.2, 0.03, 0.7], 0.006, 0); k.box(f.top!, [0, 0.745, 0], [1.18, 0.03, 0.68], 0.006, 0); k.bar(CHROME, [0, 0.02, 0], [0, 0.73, 0], 0.045, 0.045, 12); tin(k, CHROME, [0, 0, 0], 0.26, 0.03, 0.22, 16); tin(k, RED, [-0.5, 0.76, -0.2], 0.026, 0.13, 0.02, 8); tin(k, YELLOW, [-0.42, 0.76, -0.23], 0.026, 0.13, 0.02, 8); },
  'diner-stool'(k, f) { tin(k, CHROME, [0, 0, 0], 0.2, 0.025, 0.18, 14); k.bar(CHROME, [0, 0.02, 0], [0, 0.6, 0], 0.032, 0.032, 10); k.turned(CHROME, [[0.0001, 0.59], [0.19, 0.59], [0.195, 0.64]], [0, 0, 0], 16); k.turned(f.seat!, [[0.19, 0.64], [0.2, 0.68], [0.17, 0.72], [0.0001, 0.725]], [0, 0, 0], 16); },
  'menu-board'(k, f, p) {
    const [w, h] = [1.3, 0.8];
    k.box(f.frame!, [0, 0, 0.012], [w, h, 0.024], 0, 0);
    k.box(f.board!, [0, 0, 0.018], [w - 0.07, h - 0.07, 0.024], 0, 0);
    k.at([-0.08, 0.27, 0], 0, () => write(k, CREAM, k.text || 'Today', w - 0.6, 0.12, 0.033));
    for (let i = 0; i < 8; i++) { const [x, y] = [i < 4 ? -0.56 : 0.08, 0.12 - (i % 4) * 0.12]; stroke(k, CREAM, [[x, y], [x + 0.2 + (mixed(i) % 4) * 0.035, y]], 0.022, 0.032); stroke(k, YELLOW, [[x + 0.4, y], [x + 0.47, y]], 0.022, 0.032); }
    k.at([0.5, 0.26, 0.03], 0, () => picture(k, p.icon ?? 0, 0.1, 0));
  },
  'board-stand'(k, f, p) {
    for (const s of [0, Math.PI]) k.at([0, 0, 0], s, () => k.within(new Matrix4().makeRotationX(-0.16).setPosition(0, 0, 0.18), () => { k.box(f.frame!, [0, 0.5, 0], [0.62, 1.0, 0.03], 0, 1); k.box(f.board!, [0, 0.55, 0.008], [0.54, 0.8, 0.024], 0, 1); k.at([0, 0.62, 0.021], 0, () => picture(k, p.icon ?? 0, 0.2, 0)); stroke(k, CREAM, [[-0.16, 0.32], [0.16, 0.32]], 0.03, 0.022); stroke(k, CREAM, [[-0.1, 0.25], [0.1, 0.25]], 0.03, 0.022); }));
  },
  awning(k, f, p) {
    const w = p.w ?? 2.4;
    canopy(k, f.canopy!, f.stripe!, w, 0.35, 0, 1.1, 0.02);
    for (const s of [-1, 1]) { k.bar(DARK, [s * (w / 2 - 0.05), -0.28, 0.01], [s * (w / 2 - 0.05), -0.02, 1.08], 0.012, 0.012, 6); }
    k.box(f.stripe!, [0, 0.345, 0.03], [w, 0.05, 0.06], 0, 0);
  },
  'shop-sign'(k, f, p) {
    const w = p.w ?? 3;
    k.box(f.edge!, [0, 0, 0.025], [w, 0.6, 0.05], 0, 0);
    k.box(f.board!, [0, 0, 0.04], [w - 0.07, 0.53, 0.05], 0, 0);
    write(k, f.letters!, k.text || 'My shop', w - 0.4, 0.36, 0.069);
  },
  'hanging-sign'(k, f, p) {
    k.box(DARK, [0, 0.3, 0.01], [0.05, 0.2, 0.02], 0, 1);
    k.box(DARK, [0, 0.36, 0.4], [0.025, 0.025, 0.78], 0, 2);
    for (const z of [0.28, 0.6]) k.box(DARK, [0, 0.32, z], [0.012, 0.08, 0.012], 0, 1);
    k.at([0, -0.05, 0.44], Math.PI / 2, () => {
      slab(k, f.edge!, ring(0, 0, 0.36, 20), -0.022, 0.022);
      for (const s of [0, Math.PI]) k.at([0, 0, 0], s, () => { plate(k, f.board!, ring(0, 0, 0.325, 20), 0.026); picture(k, p.icon ?? 0, 0.27, 0.027); });
    });
  },
  /** The crown of a shop front. `kind` 0 is straight, 1 has a raised middle, 2 a round one. */
  cornice(k, f, p) {
    const w = p.w ?? 4;
    const c = f.trim!;
    k.box(c, [0, -0.02, 0.035], [w, 0.6, 0.07], 0, 0);
    k.box(c, [0, 0.31, 0.15], [w, 0.09, 0.3], 0.012, 0);
    k.box(c, [0, 0.235, 0.11], [w, 0.06, 0.2], 0, 0);
    k.box(c, [0, -0.31, 0.06], [w, 0.06, 0.12], 0, 0);
    const n = Math.max(3, Math.round(w / 0.95));
    for (let i = 0; i < n; i++) { const x = -w / 2 + ((i + 0.5) * w) / n; k.box(c, [x, 0.09, 0.13], [0.11, 0.25, 0.14], 0, 1); }
    for (let i = 0; i + 1 < n; i++) k.box(f.accent!, [-w / 2 + ((i + 1) * w) / n, -0.09, 0.07], [w / n - 0.24, 0.22, 0.02], 0, 0);
    if (p.kind === 1) { k.box(c, [0, 0.56, 0.06], [w * 0.42, 0.42, 0.12], 0, 0); k.box(c, [0, 0.8, 0.09], [w * 0.42 + 0.14, 0.07, 0.2], 0.01, 0); }
    if (p.kind === 2) { const r = Math.min(w * 0.2, 1); slab(k, c, ring(0, 0.35, r, 14, 0, 180).map(([x, y]): Vec2 => [x * 1.25, 0.35 + (y - 0.35) * 0.62]), 0, 0.14); plate(k, f.accent!, ring(0, 0.38, r * 0.76, 14, 0, 180).map(([x, y]): Vec2 => [x * 1.25, 0.38 + (y - 0.38) * 0.6]), 0.145); }
  },
  stall(k, f, p) {
    const w = 2.4;
    for (const x of [-1, 1]) { k.box(f.wood!, [x * (w / 2 - 0.06), 1.0, 0.5], [0.06, 2.0, 0.06], 0, 1); k.box(f.wood!, [x * (w / 2 - 0.06), 1.17, -0.6], [0.06, 2.34, 0.06], 0, 1); }
    k.within(new Matrix4(), () => canopy(k, f.canopy!, f.stripe!, w, 2.4, 2.02, 1.55, -0.75));
    k.box(f.wood!, [0, 0.8, 0.12], [w - 0.18, 0.04, 0.9], 0, 0);
    k.box(f.canopy!, [0, 0.42, 0.5], [w - 0.18, 0.72, 0.03], 0, 1);
    for (const x of [-1, 1]) k.box(f.wood!, [x * (w / 2 - 0.16), 0.4, -0.2], [0.05, 0.78, 0.05], 0, 1);
    const kind = p.kind ?? 0;
    if (kind === 0) for (let i = 0; i < 4; i++) { const [c, r] = FRUIT[i]!; crate(k, f.wood!, [-0.81 + i * 0.54, 0.9, 0.12], 0.5, 0.6, 0.25, (x, z, j) => { if (j % 5 !== 3) blob(k, c, [x, 0.08, z], r); }); }
    if (kind === 1) for (let i = 0; i < 5; i++) bunch(k, [-0.88 + i * 0.44, 0.82, i % 2 ? 0.02 : 0.3], i, CREAM);
    if (kind === 2) { for (let i = 0; i < 5; i++) loaf(k, [-0.9 + i * 0.2, 0.82, 0.3], 0.34); for (let i = 0; i < 6; i++) croissant(k, [0.2 + (i % 3) * 0.28, 0.82, i < 3 ? 0.36 : 0.12]); for (let i = 0; i < 4; i++) k.at([-0.8 + i * 0.22, 0.86, -0.12], 1.3, () => loaf(k, [0, -0.04, 0], 0.28)); }
    if (kind === 3) for (let i = 0; i < 8; i++) { const [x, z] = [-0.85 + (i % 4) * 0.56, i < 4 ? 0.34 : 0.0]; const c = good(i * 3 + 1); if (i % 2) k.turned(c, [[0.05, 0], [0.09, 0.1], [0.05, 0.22], [0.065, 0.27]], [x, 0.82, z], 10); else { tin(k, c, [x, 0.82, z], 0.07, 0.07, 0.12, 10); } }
  },
  'cinema-seats'(k, f) {
    for (let i = 0; i < 3; i++) { const x = -0.58 + i * 0.58; k.box(f.seat!, [x, 0.43, 0.04], [0.5, 0.12, 0.48], 0.04, 0); k.within(new Matrix4().makeRotationX(-0.14).setPosition(x, 0.76, -0.24), () => k.box(f.seat!, [0, 0, 0], [0.5, 0.64, 0.1], 0.04, 1)); }
    for (let i = 0; i < 4; i++) { const x = -0.87 + i * 0.58; k.box(f.frame!, [x, 0.31, 0.02], [0.05, 0.62, 0.4], 0, 1); k.box(f.frame!, [x, 0.635, 0.05], [0.07, 0.03, 0.42], 0.006, 2); }
  },
  'cinema-screen'(k, f) {
    const [w, h] = [4.4, 2.5];
    k.box(DARK, [0, -0.09, 0.03], [w, h, 0.028], 0, 0);
    k.box({ material: 'black-glass' }, [0, -0.087, 0.0445], [w - 0.05, h - 0.06, 0.0016], 0, 0);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.box(f.curtain!, [s * (w / 2 + 0.05 + i * 0.09), -0.09, 0.05 + (i % 2) * 0.04], [0.1, h, 0.07], 0.025, 1);
    k.box(f.curtain!, [0, h / 2 - 0.03, 0.07], [w + 0.8, 0.24, 0.12], 0.02, 0);
  },
  'popcorn-cart'(k, f) {
    for (const s of [-1, 1]) k.within(new Matrix4().makeRotationZ(Math.PI / 2).setPosition(s * 0.4, 0.24, 0), () => k.turned(YELLOW, [[0.0001, -0.02], [0.24, -0.02], [0.24, 0.02], [0.0001, 0.02]], [0, 0, 0], 16));
    k.box(f.body!, [0, 0.58, 0], [0.74, 0.62, 0.5], 0.01, 1);
    k.box(CREAM, [0, 0.6, 0.253], [0.5, 0.3, 0.01], 0, 0);
    k.at([0, 0.6, 0.259], 0, () => picture(k, 10, 0.15, 0));
    for (const x of [-0.34, 0.34]) for (const z of [-0.22, 0.22]) k.box(f.body!, [x, 1.24, z], [0.035, 0.7, 0.035], 0, 1);
    for (let i = 0; i < 26; i++) blob(k, i % 3 ? CREAM : YELLOW, [-0.27 + (i % 7) * 0.09, 0.93 + (mixed(i) % 4) * 0.045, -0.15 + (Math.floor(i / 7) * 0.1)], 0.06);
    k.box(f.body!, [0, 1.61, 0], [0.82, 0.06, 0.58], 0.01, 0);
    slab(k, f.body!, [[-0.36, 1.64], [0.36, 1.64], [0.2, 1.8], [-0.2, 1.8]], -0.22, 0.22);
  },
  'park-bench'(k, f) {
    for (const x of [-0.68, 0.68]) { k.box(f.metal!, [x, 0.21, 0.18], [0.05, 0.42, 0.05], 0, 1); k.box(f.metal!, [x, 0.42, -0.22], [0.05, 0.84, 0.05], 0, 1); k.box(f.metal!, [x, 0.6, 0], [0.05, 0.035, 0.46], 0, 2); k.box(f.metal!, [x, 0.5, 0.2], [0.04, 0.2, 0.04], 0, 1); }
    for (const z of [-0.12, 0.02, 0.16]) k.box(f.wood!, [0, 0.43, z], [1.6, 0.035, 0.125], 0.006, 0);
    for (const y of [0.6, 0.76]) k.box(f.wood!, [0, y, -0.18], [1.6, 0.12, 0.03], 0.006, 0);
  },
  bin(k, f) { tin(k, f.body!, [0, 0, 0], 0.2, 0.75, 0.23, 10); tin(k, DARK, [0, 0.75, 0], 0.24, 0.05, 0.24, 10); k.turned(f.body!, [[0.2, 0.8], [0.13, 0.9], [0.0001, 0.92]], [0, 0, 0], 10); },
  'stoop-rail'(k, f) {
    // Level along the landing, then down with the steps.
    const m = f.metal!;
    const [z0, turn, z1, up] = [-1.2, -0.25, 1.2, 0.98];
    const floor = (z: number) => (z < turn ? up : up * (1 - (z - turn) / (z1 - turn)));
    for (const x of [-0.8, 0.8]) {
      k.bar(m, [x, up + 0.88, z0], [x, up + 0.88, turn], 0.024, 0.024, 6);
      k.bar(m, [x, up + 0.88, turn], [x, 0.88, z1], 0.024, 0.024, 6);
      for (let i = 0; i <= 6; i++) { const z = z0 + ((z1 - z0) * i) / 6; const t = i % 3 ? 0.02 : 0.05; k.box(m, [x, floor(z) + 0.44, z], [t, 0.88, t], 0, 1); }
      blob(k, m, [x, 0.92, z1], 0.055);
    }
  },
  'garden-wall'(k, f) { k.box(f.wall!, [0, 0.6, 0], [2, 1.2, 0.18], 0, 0); k.box(f.cap!, [0, 1.23, 0], [2, 0.06, 0.25], 0, 0); },
  'garden-rail'(k, f) {
    const m = f.metal!;
    for (const y of [0.12, 0.68]) k.box(m, [0, y, 0], [2, 0.03, 0.02], 0, 0);
    for (let i = 0; i < 9; i++) { const end = i % 8 === 0; k.box(m, [-0.98 + i * 0.245, end ? 0.41 : 0.38, 0], [end ? 0.045 : 0.018, end ? 0.82 : 0.76, end ? 0.045 : 0.018], 0, 1); }
  },
  'window-box'(k, f) {
    k.box(f.wood!, [0, -0.086, 0.13], [1.1, 0.2, 0.22], 0, 0);
    k.box(LEAF, [0, 0.05, 0.13], [1.02, 0.1, 0.17], 0, 0);
    for (let i = 0; i < 6; i++) blob(k, f.bloom!, [-0.44 + i * 0.176, 0.12, 0.12 + (i % 2) * 0.03], 0.066);
  },

  /* Playground */
  slide(k, f) {
    const c = f.chute!;
    const m = f.frame!;
    for (const x of [-0.32, 0.32]) { k.box(m, [x, 1.15, -1.1], [0.06, 2.3, 0.06], 0, 1); k.box(m, [x, 1.15, -0.56], [0.06, 2.3, 0.06], 0, 1); k.within(new Matrix4().makeRotationX(0.32).setPosition(x, 0.74, -1.38), () => k.box(m, [0, 0, 0], [0.05, 1.56, 0.06], 0, 1)); k.box(m, [x, 1.95, -0.83], [0.045, 0.05, 0.56], 0, 2); }
    k.box(f.roof!, [0, 1.48, -0.83], [0.66, 0.05, 0.6], 0, 0);
    for (let i = 0; i < 5; i++) k.box(m, [0, 0.24 + i * 0.28, -1.565 + i * 0.093], [0.6, 0.04, 0.09], 0, 0);
    slab(k, f.roof!, [[-0.45, 2.24], [0.45, 2.24], [0, 2.58]], -1.18, -0.48);
    const path: Vec2[] = [[-0.55, 1.5], [-0.35, 1.44], [0.95, 0.46], [1.25, 0.32], [1.75, 0.29]];
    for (let i = 1; i < path.length; i++) {
      const [[z0, y0], [z1, y1]] = [path[i - 1]!, path[i]!];
      const l = Math.hypot(z1 - z0, y1 - y0);
      k.within(new Matrix4().makeRotationX(Math.atan2(y0 - y1, z1 - z0)).setPosition(0, (y0 + y1) / 2, (z0 + z1) / 2), () => { k.box(c, [0, 0, 0], [0.56, 0.035, l + 0.02], 0, 2); for (const s of [-1, 1]) k.box(c, [s * 0.29, 0.07, 0], [0.04, 0.18, l + 0.02], 0, 2); });
    }
    for (const x of [-0.24, 0.24]) k.box(m, [x, 0.14, 1.5], [0.05, 0.28, 0.05], 0, 1);
  },
  swings(k, f) {
    for (const x of [-1.35, 1.35]) for (const s of [-1, 1]) k.bar(f.frame!, [x, 2.18, 0], [x, 0, s * 0.75], 0.042, 0.042, 8);
    k.within(new Matrix4().makeRotationZ(-Math.PI / 2), () => k.turned(f.frame!, [[0.0001, -1.42], [0.05, -1.42], [0.05, 1.42], [0.0001, 1.42]], [-2.18, 0, 0], 8));
    seat(k, f.other!, -0.6);
    seat(k, f.seat!, 0.6);
  },
  'climbing-frame'(k, f) {
    const m = f.frame!;
    for (const x of [-1.2, -0.2]) for (const z of [-0.5, 0.5]) k.box(m, [x, 1.1, z], [0.07, 2.2, 0.07], 0, 1);
    for (const z of [-0.5, 0.5]) k.box(m, [1.2, 0.95, z], [0.07, 1.9, 0.07], 0, 1);
    k.box(f.deck!, [-0.7, 1.1, 0], [1.0, 0.05, 1.0], 0, 0);
    for (let i = 0; i < 4; i++) { k.box(f.rung!, [-1.2, 0.25 + i * 0.25, 0], [0.045, 0.045, 0.95], 0, 2); k.box(f.rung!, [1.2, 0.3 + i * 0.4, 0], [0.045, 0.045, 0.95], 0, 2); }
    for (const z of [-0.5, 0.5]) { k.box(m, [0.5, 1.88, z], [1.4, 0.05, 0.05], 0, 0); k.box(f.rung!, [-0.7, 1.55, z], [0.95, 0.045, 0.045], 0, 0); }
    for (let i = 0; i < 5; i++) k.box(f.rung!, [0.02 + i * 0.24, 1.88, 0], [0.04, 0.04, 0.96], 0, 2);
    // A little tent roof over the deck.
    k.at([-0.7, 0, 0], Math.PI / 2, () => slab(k, f.deck!, [[-0.62, 2.18], [0.62, 2.18], [0, 2.6]], -0.58, 0.58));
  },
  sandbox(k, f) {
    const w = 2.4;
    for (const s of [-1, 1]) { k.box(f.wood!, [0, 0.13, s * (w / 2 - 0.09)], [w, 0.26, 0.18], 0.01, 0); k.box(f.wood!, [s * (w / 2 - 0.09), 0.13, 0], [0.18, 0.26, w - 0.36], 0.01, 2); }
    k.box(f.sand!, [0, 0.08, 0], [w - 0.36, 0.16, w - 0.36], 0, 0);
    for (const [x, z, r, h] of [[-0.3, -0.3, 0.26, 0.2], [0.1, -0.42, 0.14, 0.3], [-0.55, 0.02, 0.13, 0.26], [0.5, 0.35, 0.34, 0.1]] as const) k.turned(f.sand!, [[r, 0], [r * 0.62, h], [0.0001, h * 1.05]], [x, 0.155, z], 10);
    tin(k, RED, [0.35, 0.16, -0.05], 0.08, 0.17, 0.11, 10);
    k.at([0.0, 0.18, 0.4], 0.7, () => { k.box(YELLOW, [0, 0, 0], [0.03, 0.025, 0.3], 0, 2); k.box(YELLOW, [0, 0, 0.2], [0.11, 0.02, 0.14], 0, 2); });
  },
};
