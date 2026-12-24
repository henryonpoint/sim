import { Matrix4 } from 'three/webgpu';
import type { Finish, Vec2 } from '../model/types';
import { GARDEN } from './garden';
import { SHOP } from './shop';
import { OFFICE } from './office';
import { Kit, curve } from './kit';

type V3 = [number, number, number];
type F = Record<string, Finish>;
const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];
const back = (v: V3): V3 => [-v[0], -v[1], -v[2]];
const DARK: Finish = { material: 'plastic', color: '#1c1c1c' };
const GLASS: Finish = { material: 'black-glass' };
const CHROME: Finish = { material: 'chrome' };
const WHITE: Finish = { material: 'porcelain' };

/** A box of doors and drawers. `rows` lists drawer heights from the top; what is left becomes doors. */
function carcass(k: Kit, body: Finish, metal: Finish, c: V3, w: number, h: number, d: number, o: { drawers?: number[]; columns?: number; doors?: number; framed?: boolean; plinth?: number; handle?: 'pull' | 'knob' }): void {
  const [x, y, z] = c;
  const toe = o.plinth ?? 0;
  if (toe) k.box({ ...body }, [x, y + toe / 2, z - 0.03], [w - 0.004, toe, d - 0.06], 0.001, 0);
  k.box(body, [x, y + toe + (h - toe) / 2, z - 0.01], [w, h - toe, d - 0.02], 0.002, h > w ? 1 : 0);
  const face = z + d / 2 - 0.02;
  const gap = 0.004;
  let top = y + h - gap;
  const cols = o.columns ?? 1;
  for (const row of o.drawers ?? []) {
    for (let i = 0; i < cols; i++) { const cw = w / cols; k.front(body, [x - w / 2 + cw * (i + 0.5), top - row / 2, face], cw - gap, row - gap, metal, o.handle ?? 'pull', o.framed && row > 0.2); }
    top -= row;
  }
  const rest = top - (y + toe) - gap;
  if (rest > 0.1 && o.doors) for (let i = 0; i < o.doors; i++) {
    const dw = w / o.doors;
    const side = o.doors === 1 ? 1 : i % 2 ? -1 : 1;
    k.front(body, [x - w / 2 + dw * (i + 0.5), top - rest / 2, face], dw - gap, rest - gap, metal, o.handle === 'knob' ? 'knob' : 'upright', o.framed, side);
  }
}

function tap(k: Kit, f: Finish, c: V3, high: number, reach: number): void {
  const [x, y, z] = c;
  const r = reach / 2;
  k.turned(f, [[0.026, 0], [0.026, 0.006], [0.0135, 0.012]], [x, y, z], 20);
  k.pipe(f, [[x, y + 0.005, z], [x, y + high - r, z], ...curve([x, y + high - r, z + r], back(Z), Y, r, 0, 180, 14).slice(1), [x, y + high - r - 0.045, z + reach]], 0.0105, 14);
  k.bar(f, [x + 0.012, y + 0.06, z], [x + 0.045, y + 0.06, z], 0.011);
  k.bar(f, [x + 0.04, y + 0.06, z], [x + 0.052, y + 0.13, z], 0.0045, 0.0035);
}

function bed(k: Kit, f: F, w: number, l: number, pillows: number): void {
  const frame = f.frame!;
  const y = 0.3;
  const z0 = -l / 2 - 0.05;
  // Headboard with upright channels.
  const n = Math.round(w / 0.19);
  for (let i = 0; i < n; i++) k.soft(f.headboard!, [-(w + 0.08) / 2 + ((w + 0.08) * (i + 0.5)) / n, 0.68, z0 - 0.035], [(w + 0.08) / n + 0.004, 0.96, 0.1], 0.035, 0.012, 0, i);
  k.box(frame, [0, 0.215, 0.0], [w + 0.08, 0.15, l + 0.06], 0.012, 2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar(f.legs ?? frame, [sx * (w / 2 - 0.06), 0.142, sz * (l / 2 - 0.08)], [sx * (w / 2 - 0.05), 0, sz * (l / 2 - 0.07)], 0.022, 0.015);
  k.soft(f.sheet!, [0, y + 0.115, 0.01], [w, 0.24, l], 0.05, 0.01);
  // The cover hangs over both sides and the foot, turned back near the pillows.
  k.soft(f.cover!, [0, y + 0.12, l * 0.14], [w + 0.07, 0.3, l * 0.74], 0.055, 0.018, 0.0075, 1.7);
  k.soft(f.sheet!, [0, y + 0.135, -l * 0.205], [w + 0.082, 0.29, 0.27], 0.05, 0.012, 0.004, 4.1);
  const pw = pillows > 1 ? w / 2 - 0.05 : 0.68;
  for (let i = 0; i < pillows; i++) {
    const x = pillows > 1 ? (i ? 1 : -1) * (pw / 2 + 0.02) : 0;
    k.within(new Matrix4().makeRotationX(-1.02).setPosition(x, y + 0.4, -l / 2 + 0.15), () => k.soft(f.sheet!, [0, 0, 0], [pw, 0.13, 0.46], 0.05, 0.05, 0.004, i * 3 + 1));
    k.within(new Matrix4().makeRotationX(-0.72).setPosition(x, y + 0.375, -l / 2 + 0.31), () => k.soft(f.accent!, [0, 0, 0], [pw * 0.92, 0.12, 0.42], 0.05, 0.05, 0.004, i * 3 + 2));
  }
  // A folded throw at the foot.
  k.soft(f.accent!, [0, y + 0.128, l * 0.36], [w + 0.1, 0.32, 0.42], 0.06, 0.012, 0.006, 7.3);
}

function chair(k: Kit, f: F, seat: number, wide: number, low: boolean): void {
  const w = wide / 2;
  const wood = f.frame!;
  const legs: [V3, V3][] = [
    [[-w + 0.035, seat - 0.05, w - 0.035], [-w + 0.02, 0, w - 0.01]], [[w - 0.035, seat - 0.05, w - 0.035], [w - 0.02, 0, w - 0.01]],
    [[-w + 0.04, seat - 0.05, -w + 0.04], [-w + 0.025, 0, -w - 0.01]], [[w - 0.04, seat - 0.05, -w + 0.04], [w - 0.025, 0, -w - 0.01]],
  ];
  for (const [a, b] of legs) k.bar(wood, a, b, 0.017, 0.0115);
  if (!low) { const y = seat * 0.36; k.pipe(wood, [[-w + 0.03, y, w - 0.022], [w - 0.03, y, w - 0.022]], 0.009); for (const s of [-1, 1]) k.pipe(wood, [[s * (w - 0.03), y + 0.06, w - 0.022], [s * (w - 0.032), y + 0.06, -w + 0.02]], 0.009); }
  k.box(wood, [0, seat - 0.045, 0], [wide - 0.03, 0.04, wide - 0.03], 0.01, 0);
  k.soft(f.seat!, [0, seat - 0.005, 0.005], [wide, 0.055, wide], 0.024, 0.014);
  const top = low ? seat + 0.38 : seat + 0.24;
  for (const s of [-1, 1]) k.pipe(wood, [[s * (w - 0.04), seat - 0.06, -w + 0.04], [s * (w - 0.032), seat + 0.12, -w + 0.022], [s * (w - 0.03), top, -w - 0.045]], 0.0135);
  const rail = curve([0, 0, -w + 0.4], X, back(Z), 0.47, 63, 117, 12).map(([x, , z]): V3 => [x, top - 0.02, z! + 0.03]);
  for (let i = 0; i < 5; i++) k.pipe(i === 0 || i === 4 ? wood : f.seat!, rail.map(([x, y, z]): V3 => [x, y - i * 0.024, z + i * 0.004]), 0.0125, 10);
}

function rug(k: Kit, f: F, outline: Vec2[], edge: Finish): void {
  const c = outline.length;
  for (let i = 0; i < c; i++) {
    const [a, b] = [outline[i]!, outline[(i + 1) % c]!];
    k.sink.tri(f.rug!, [[0, 0.011, 0], [a[0], 0.011, a[1]], [b[0], 0.011, b[1]]], [0, 1, 0], [[0, 0], a, b]);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: V3 = [-(b[1] - a[1]) / l, 0, (b[0] - a[0]) / l];
    k.sink.quad(edge, [[b[0], 0, b[1]], [a[0], 0, a[1]], [a[0], 0.011, a[1]], [b[0], 0.011, b[1]]], back(n), [[l, 0], [0, 0], [0, 0.011], [l, 0.011]]);
  }
}

/** Pieces made in code. Every one faces +Z with its back toward -Z; wall pieces start at z = 0, ceiling pieces hang from y = 0. */
export const FURNITURE: Record<string, (k: Kit, f: F, p: Record<string, number>) => void> = {
  'bed-queen': (k, f) => bed(k, f, 1.53, 2.03, 2),
  'bed-single': (k, f) => bed(k, f, 0.99, 1.91, 1),
  nightstand(k, f) {
    carcass(k, f.wood!, f.metal!, [0, 0.16, 0], 0.5, 0.34, 0.4, { drawers: [0.165, 0.165] });
    k.box(f.wood!, [0, 0.51, 0], [0.52, 0.022, 0.42], 0.005, 0);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.bar(f.wood!, [x * 0.2, 0.165, z * 0.15], [x * 0.225, 0, z * 0.175], 0.017, 0.011);
  },
  dresser(k, f) {
    carcass(k, f.wood!, f.metal!, [0, 0.14, 0], 1.5, 0.66, 0.46, { drawers: [0.2, 0.225, 0.225], columns: 2 });
    k.box(f.wood!, [0, 0.813, 0], [1.54, 0.026, 0.49], 0.006, 0);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.bar(f.wood!, [x * 0.68, 0.145, z * 0.17], [x * 0.71, 0, z * 0.2], 0.021, 0.013);
  },
  wardrobe(k, f) {
    carcass(k, f.wood!, f.metal!, [0, 0, 0], 1.5, 2.12, 0.6, { drawers: [], doors: 3, plinth: 0.08, framed: true });
    k.box(f.wood!, [0, 2.135, 0.005], [1.54, 0.03, 0.63], 0.008, 0);
  },
  'dining-table'(k, f) {
    k.box(f.wood!, [0, 0.735, 0], [2.0, 0.036, 0.95], 0.008, 0);
    for (const z of [-1, 1]) k.box(f.wood!, [0, 0.675, z * 0.36], [1.66, 0.085, 0.024], 0.004, 0);
    for (const x of [-1, 1]) { k.box(f.wood!, [x * 0.84, 0.675, 0], [0.024, 0.085, 0.7], 0.004, 2); for (const z of [-1, 1]) k.bar(f.wood!, [x * 0.86, 0.718, z * 0.37], [x * 0.92, 0, z * 0.415], 0.034, 0.019, 18); }
  },
  'round-table'(k, f) {
    k.turned(f.top!, [[0.0001, 0.712], [0.56, 0.712], [0.592, 0.722], [0.6, 0.734], [0.596, 0.746], [0.585, 0.75], [0.0001, 0.75]], [0, 0, 0], 64);
    k.turned(f.base!, [[0.31, 0], [0.31, 0.012], [0.3, 0.02], [0.16, 0.05], [0.075, 0.13], [0.05, 0.28], [0.05, 0.5], [0.085, 0.64], [0.17, 0.7], [0.2, 0.713]], [0, 0, 0], 48);
  },
  'dining-chair': (k, f) => chair(k, f, 0.46, 0.46, true),
  'bar-stool': (k, f) => chair(k, f, 0.67, 0.42, false),
  desk(k, f) {
    k.box(f.wood!, [0, 0.735, 0], [1.4, 0.03, 0.66], 0.006, 0);
    carcass(k, f.wood!, f.metal!, [0.45, 0.59, 0], 0.46, 0.13, 0.58, { drawers: [0.126] });
    carcass(k, f.wood!, f.metal!, [-0.45, 0.59, 0], 0.46, 0.13, 0.58, { drawers: [0.126] });
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.bar(f.metal!, [x * 0.63, 0.592, z * 0.25], [x * 0.66, 0, z * 0.285], 0.014, 0.01);
  },
  bench(k, f) {
    k.soft(f.seat!, [0, 0.43, 0], [1.3, 0.1, 0.42], 0.035, 0.014);
    k.box(f.wood!, [0, 0.365, 0], [1.24, 0.04, 0.37], 0.008, 0);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.bar(f.wood!, [x * 0.55, 0.35, z * 0.13], [x * 0.58, 0, z * 0.165], 0.02, 0.013);
  },
  pouf(k, f) { k.soft(f.fabric!, [0, 0.205, 0], [0.56, 0.4, 0.56], 0.13, 0.025, 0.003, 2); },
  shelf(k, f) {
    k.box(f.wood!, [0, 0, 0.12], [0.95, 0.032, 0.24], 0.005, 0);
    for (const x of [-0.34, 0.34]) { k.box(f.metal!, [x, -0.075, 0.004], [0.022, 0.12, 0.008], 0.002, 1); k.box(f.metal!, [x, -0.02, 0.105], [0.022, 0.008, 0.2], 0.002, 2); k.pipe(f.metal!, [[x, -0.125, 0.01], [x, -0.022, 0.18]], 0.0045); }
  },
  'rug-plain'(k, f, p) { const [w, d] = [(p.width ?? 3) / 2, (p.depth ?? 2) / 2]; rug(k, f, [[-w, d], [w, d], [w, -d], [-w, -d]], f.rug!); for (const s of [1, -1]) { k.box(f.border!, [0, 0.0065, s * (d - 0.09)], [2 * w - 0.12, 0.0118, 0.035], 0.001, 0); k.box(f.border!, [s * (w - 0.09), 0.0066, 0], [0.035, 0.0118, 2 * d - 0.18], 0.001, 2); } },
  'rug-round'(k, f) { rug(k, f, Array.from({ length: 64 }, (_, i): Vec2 => [Math.cos((i / 64) * Math.PI * 2) * 1.1, -Math.sin((i / 64) * Math.PI * 2) * 1.1]), f.rug!); k.turned(f.border!, [[0.98, 0.0112], [1.015, 0.0125]].reverse() as Vec2[], [0, 0, 0], 64); },

  /* Kitchen: 0.6 deep, counters at 0.91. */
  'kitchen-doors'(k, f, p) { const w = p.width ?? 0.9; carcass(k, f.cabinet!, f.metal!, [0, 0, 0], w, 0.875, 0.6, { drawers: [0.16], columns: w > 0.7 ? 2 : 1, doors: w > 0.7 ? 2 : 1, plinth: 0.1, framed: true }); k.box(f.counter!, [0, 0.8925, 0.012], [w, 0.035, 0.635], 0.004, 0); },
  'kitchen-drawers'(k, f, p) { const w = p.width ?? 0.9; carcass(k, f.cabinet!, f.metal!, [0, 0, 0], w, 0.875, 0.6, { drawers: [0.16, 0.3, 0.305], plinth: 0.1, framed: true }); k.box(f.counter!, [0, 0.8925, 0.012], [w, 0.035, 0.635], 0.004, 0); },
  'kitchen-sink'(k, f) {
    const w = 0.9;
    carcass(k, f.cabinet!, f.metal!, [0, 0, 0], w, 0.66, 0.6, { doors: 2, plinth: 0.1, framed: true });
    // Apron-front sink set into the counter.
    const [sw, sd] = [0.76, 0.46];
    k.box(WHITE, [0, 0.79, 0.3], [sw, 0.25, 0.03], 0.008);
    for (const s of [-1, 1]) { k.box(WHITE, [(s * (sw - 0.022)) / 2, 0.79, 0.075], [0.022, 0.25, sd], 0.006); k.box(f.cabinet!, [s * (w / 2 - 0.035), 0.77, 0], [0.07, 0.21, 0.58], 0.002, 1); k.box(f.counter!, [s * (w / 2 - 0.035), 0.8925, 0.012], [0.07, 0.035, 0.635], 0.003, 2); }
    k.box(WHITE, [0, 0.79, -0.145], [sw, 0.25, 0.022], 0.006);
    k.box(WHITE, [0, 0.69, 0.075], [sw - 0.03, 0.03, sd], 0.004);
    k.turned(CHROME, [[0.044, 0.001], [0.044, 0.003], [0.03, 0.002], [0.0001, 0.0005]], [0, 0.705, 0.07], 24);
    k.box(f.counter!, [0, 0.8925, -0.231], [w - 0.14, 0.035, 0.15], 0.003, 0);
    tap(k, f.metal!, [0, 0.91, -0.22], 0.36, 0.2);
  },
  range(k, f) {
    const w = 0.76;
    k.box(f.body!, [0, 0.46, -0.015], [w, 0.84, 0.6], 0.004);
    k.box(DARK, [0, 0.025, -0.03], [w - 0.04, 0.05, 0.54], 0.002);
    k.box(f.body!, [0, 0.13, 0.297], [w - 0.012, 0.13, 0.03], 0.006);
    k.box(f.body!, [0, 0.48, 0.3], [w - 0.012, 0.53, 0.036], 0.008);
    k.box(GLASS, [0, 0.46, 0.3182], [w - 0.2, 0.3, 0.002], 0.0005);
    k.bar(CHROME, [-0.31, 0.69, 0.362], [0.31, 0.69, 0.362], 0.0105);
    for (const x of [-0.27, 0.27]) k.bar(CHROME, [x, 0.69, 0.316], [x, 0.69, 0.362], 0.0075);
    k.box(f.body!, [0, 0.818, 0.3], [w - 0.004, 0.105, 0.04], 0.008);
    for (const x of [-0.29, -0.16, 0, 0.16, 0.29]) this.dial!(k, { metal: CHROME }, { x, y: 0.818, z: 0.32 });
    k.box(DARK, [0, 0.889, -0.01], [w, 0.022, 0.62], 0.004);
    for (const [x, z, r] of [[-0.21, 0.13, 0.05], [0.21, 0.13, 0.042], [-0.21, -0.15, 0.036], [0.21, -0.15, 0.05]] as const) k.turned(DARK, [[r, 0], [r, 0.008], [r * 0.7, 0.012], [r * 0.7, 0.017], [0.0001, 0.018]], [x, 0.9, z], 24);
    const iron: Finish = { material: 'steel', color: '#1f1f1f' };
    for (const s of [-1, 1]) {
      for (const z of [-0.27, 0.25]) k.box(iron, [s * 0.185, 0.93, z], [0.345, 0.011, 0.011], 0.002, 0);
      for (const x of [0.018, 0.185, 0.352]) k.box(iron, [s * x, 0.93, -0.01], [0.011, 0.011, 0.52], 0.002, 2);
      for (const z of [-0.15, -0.01, 0.13]) k.box(iron, [s * 0.185, 0.93, z], [0.345, 0.009, 0.009], 0.002, 0);
      for (const x of [0.018, 0.352]) for (const z of [-0.27, 0.25]) k.box(iron, [s * x, 0.913, z], [0.012, 0.028, 0.012], 0.002, 1);
    }
  },
  dial(k, f, p) { k.within(new Matrix4().makeRotationX(Math.PI / 2).setPosition(p.x ?? 0, p.y ?? 0, p.z ?? 0), () => k.turned(f.metal!, [[0.024, 0], [0.024, 0.004], [0.0185, 0.008], [0.0175, 0.028], [0.015, 0.031], [0.0001, 0.031]], [0, 0, 0], 20)); },
  fridge(k, f) {
    const [w, h] = [0.9, 1.78];
    k.box(f.body!, [0, h / 2 + 0.02, -0.03], [w, h - 0.04, 0.66], 0.006);
    k.box(DARK, [0, 0.03, -0.03], [w - 0.04, 0.06, 0.6], 0.002);
    for (const s of [-1, 1]) {
      k.box(f.body!, [(s * w) / 4, 1.2, 0.335], [w / 2 - 0.004, 1.13, 0.06], 0.014);
      k.bar(CHROME, [s * 0.045, 0.82, 0.41], [s * 0.045, 1.55, 0.41], 0.011);
      for (const y of [0.88, 1.49]) k.bar(CHROME, [s * 0.045, y, 0.362], [s * 0.045, y, 0.41], 0.008);
    }
    k.box(f.body!, [0, 0.345, 0.335], [w - 0.004, 0.565, 0.06], 0.014);
    k.bar(CHROME, [-0.36, 0.575, 0.41], [0.36, 0.575, 0.41], 0.011);
    for (const x of [-0.31, 0.31]) k.bar(CHROME, [x, 0.575, 0.362], [x, 0.575, 0.41], 0.008);
  },
  'kitchen-wall'(k, f, p) { const w = p.width ?? 0.9; carcass(k, f.cabinet!, f.metal!, [0, 0, 0.175], w, 0.76, 0.35, { doors: 2, framed: true }); k.box(f.cabinet!, [0, 0.775, 0.18], [w, 0.03, 0.37], 0.006, 0); },
  island(k, f) {
    for (const s of [-1, 1]) k.at([s * 0.45, 0, -0.1], Math.PI, () => carcass(k, f.cabinet!, f.metal!, [0, 0, 0], 0.88, 0.875, 0.6, { drawers: [0.16], columns: 2, doors: 2, plinth: 0.1, framed: true }));
    for (const s of [-1, 1]) k.box(f.cabinet!, [s * 0.905, 0.4375, 0.05], [0.03, 0.875, 0.92], 0.003, 1);
    k.box(f.cabinet!, [0, 0.4875, 0.215], [1.78, 0.775, 0.02], 0.002, 1);
    k.box(f.counter!, [0, 0.895, 0.06], [2.0, 0.04, 1.06], 0.005, 0);
  },

  /* Bath */
  toilet(k, f) {
    const w = f.body!;
    k.soft(w, [0, 0.58, -0.255], [0.4, 0.36, 0.18], 0.03);
    k.soft(w, [0, 0.772, -0.255], [0.425, 0.034, 0.2], 0.014);
    k.turned(CHROME, [[0.021, 0], [0.021, 0.004], [0.017, 0.007], [0.0001, 0.007]], [0, 0.789, -0.255], 20);
    k.basin(w, [0, 0.4, 0.075], 0.185, 0.255, 0.17, 0.045, [[0.5, -0.4], [0.52, -0.395], [0.53, -0.3], [0.6, -0.2], [0.82, -0.1], [0.96, -0.05], [1, -0.02], [1, -0.006]], 2.2);
    k.soft(w, [0, 0.2, -0.15], [0.21, 0.4, 0.36], 0.05);
    k.at([0, 0.4, 0.075], 0, () => {
      // Closed lid over the seat.
      const lid = (rx: number, rz: number, y: number, t: number) => k.within(new Matrix4().makeScale(rx, 1, rz), () => k.turned(w, [[1, y], [1.0, y + t * 0.6], [0.985, y + t * 0.9], [0.94, y + t], [0.0001, y + t * 1.15]], [0, 0, 0], 48));
      lid(0.188, 0.26, 0.002, 0.014);
      lid(0.19, 0.264, 0.019, 0.016);
    });
  },
  bathtub(k, f) {
    k.basin(f.body!, [0, 0.58, 0], 0.84, 0.39, 0.42, 0.04, [[0.8, -0.58], [0.81, -0.575], [0.84, -0.4], [0.9, -0.2], [0.965, -0.06], [0.99, -0.03], [1.012, -0.018], [1.014, -0.006], [1.005, 0.001]], 2.7);
    const m = f.metal!;
    k.pipe(m, [[0, 0, -0.47], [0, 0.86, -0.47]], 0.014);
    k.turned(m, [[0.04, 0], [0.04, 0.005], [0.018, 0.012]], [0, 0, -0.47], 24);
    k.pipe(m, [[0, 0.84, -0.47], ...curve([0, 0.84, -0.38], back(Z), Y, 0.09, 0, 90, 8), [0, 0.93, -0.27], ...curve([0, 0.905, -0.27], Y, Z, 0.025, 0, 90, 5), [0, 0.86, -0.245]], 0.0125);
    for (const s of [-1, 1]) { k.pipe(m, [[0, 0.76, -0.47], [s * 0.075, 0.76, -0.47]], 0.011); k.bar(m, [s * 0.075, 0.735, -0.47], [s * 0.075, 0.785, -0.47], 0.017); }
  },
  shower(k, f) {
    const [w, d, h] = [1.0, 0.95, 2.15];
    k.box(f.body!, [0, 0.04, 0], [w, 0.08, d], 0.012);
    k.turned(CHROME, [[0.04, 0], [0.04, 0.003], [0.03, 0.002], [0.0001, 0.001]], [0, 0.08, -0.1], 20);
    // Tiled at the back and on one side; the other two stay open to walk in.
    k.box(f.tile!, [0, h / 2 + 0.04, -d / 2 + 0.03], [w, h - 0.08, 0.06], 0.004, 0);
    k.box(f.tile!, [-w / 2 + 0.03, h / 2 + 0.04, 0.03], [0.06, h - 0.08, d - 0.06], 0.004, 0);
    const m = f.metal!;
    k.pipe(m, [[0, 1.0, -d / 2 + 0.075], [0, 2.0, -d / 2 + 0.075], ...curve([0, 2.0, -d / 2 + 0.175], back(Z), Y, 0.1, 0, 90, 8).slice(1), [0, 2.1, -0.06], [0, 2.06, -0.06]], 0.011);
    k.turned(m, [[0.0001, 0], [0.115, 0], [0.12, 0.008], [0.03, 0.026], [0.0001, 0.028]], [0, 2.035, -0.06], 28);
    k.bar(m, [-0.09, 1.08, -d / 2 + 0.085], [0.09, 1.08, -d / 2 + 0.085], 0.022);
    // A rail across the open corner with the curtain drawn back.
    k.pipe(m, [[w / 2 - 0.012, 2.06, -d / 2 + 0.06], [w / 2 - 0.012, 2.06, d / 2 - 0.012], [-w / 2 + 0.03, 2.06, d / 2 - 0.012]], 0.009);
    for (let i = 0; i < 6; i++) k.soft(f.curtain!, [w / 2 - 0.036 + (i % 2 ? 0.006 : -0.012), 1.13, -d / 2 + 0.1 + i * 0.047], [0.05, 1.8, 0.06], 0.024, 0.006, 0, i);
  },
  vanity(k, f) {
    const w = 1.0;
    carcass(k, f.wood!, f.metal!, [0, 0.16, -0.01], w - 0.02, 0.64, 0.5, { drawers: [0.2], columns: 1, doors: 2, framed: true });
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(f.wood!, [x * (w / 2 - 0.045), 0.08, z * 0.2 - 0.01], [0.05, 0.17, 0.05], 0.004, 1);
    k.box(f.counter!, [0, 0.815, 0], [w, 0.03, 0.54], 0.004, 0);
    k.box(f.counter!, [0, 0.88, -0.26], [w, 0.1, 0.018], 0.003, 0);
    k.basin(WHITE, [0, 0.95, 0.02], 0.235, 0.17, 0.095, 0.014, [[0.72, -0.12], [0.76, -0.117], [0.88, -0.08], [0.97, -0.03], [1, -0.005]], 2.3);
    tap(k, f.metal!, [0, 0.83, -0.195], 0.28, 0.13);
  },
  mirror(k, f) {
    const [w, h] = [0.62, 0.9];
    k.box({ material: 'mirror' }, [0, 0, 0.0125], [w - 0.02, h - 0.02, 0.007], 0.001);
    for (const s of [-1, 1]) { k.box(f.frame!, [(s * w) / 2, 0, 0.013], [0.022, h + 0.022, 0.026], 0.003, 1); k.box(f.frame!, [0, (s * h) / 2, 0.013], [w, 0.022, 0.026], 0.003, 0); }
  },
  television(k) {
    k.box(DARK, [0, 0, 0.03], [1.42, 0.81, 0.028], 0.005);
    k.box(GLASS, [0, 0.003, 0.0445], [1.404, 0.79, 0.0016], 0.0005);
    k.box(DARK, [0, 0, 0.009], [0.4, 0.3, 0.018], 0.002);
  },

  /* Lights. A `shade` part glows and a `bulb` part is the lamp itself. */
  pendant(k, f) {
    const m = f.metal!;
    k.turned(m, [[0.06, 0], [0.06, -0.018], [0.052, -0.024], [0.0001, -0.026]].reverse() as Vec2[], [0, 0, 0], 28);
    k.bar(DARK, [0, -0.62, 0], [0, -0.02, 0], 0.003);
    k.turned(m, [[0.0001, -0.7], [0.022, -0.7], [0.024, -0.64], [0.012, -0.615], [0.0001, -0.612]], [0, 0, 0], 24);
    const dome = (r: number, h: number): Vec2[] => Array.from({ length: 13 }, (_, i): Vec2 => { const a = (i / 12) * 1.47; return [Math.cos(a) * r, -0.84 + Math.sin(a) * h]; });
    k.turned(f.shade!, dome(0.23, 0.192), [0, 0, 0], 48);
    k.turned(f.shade!, dome(0.227, 0.189).reverse(), [0, 0, 0], 48);
    k.turned({ material: 'bulb' }, [[0.0001, -0.795], [0.018, -0.79], [0.03, -0.77], [0.028, -0.745], [0.015, -0.715], [0.012, -0.7]], [0, 0, 0], 20);
  },
  'ceiling-light'(k, f) {
    k.turned(f.metal!, [[0.17, -0.03], [0.172, -0.026], [0.172, 0]], [0, 0, 0], 48);
    k.turned(f.shade!, Array.from({ length: 11 }, (_, i): Vec2 => [Math.max(0.0001, Math.sin((i / 10) * Math.PI / 2) * 0.165), -0.03 - Math.cos((i / 10) * Math.PI / 2) * 0.07]), [0, 0, 0], 48);
  },
  sconce(k, f) {
    const m = f.metal!;
    k.within(new Matrix4().makeRotationX(Math.PI / 2), () => k.turned(m, [[0.055, 0], [0.055, 0.01], [0.048, 0.016], [0.0001, 0.016]], [0, 0, 0], 28));
    k.pipe(m, [[0, 0, 0.012], [0, 0, 0.07], ...curve([0, 0.03, 0.07], back(Y), Z, 0.03, 0, 90, 6), [0, 0.065, 0.1]], 0.0065);
    k.turned(f.shade!, [[0.072, 0.05], [0.05, 0.2]], [0, 0, 0.1], 32);
    k.turned(f.shade!, [[0.0485, 0.2], [0.0705, 0.05]], [0, 0, 0.1], 32);
    k.turned({ material: 'bulb' }, [[0.011, 0.07], [0.014, 0.085], [0.027, 0.115], [0.022, 0.14], [0.0001, 0.148]], [0, 0, 0.1], 18);
  },
  ...GARDEN,
  ...SHOP,
  ...OFFICE,
};
