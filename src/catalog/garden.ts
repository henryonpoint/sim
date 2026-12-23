import { Matrix4 } from 'three/webgpu';
import type { Finish, Vec2 } from '../model/types';
import type { Kit } from './kit';

type V3 = [number, number, number];
type F = Record<string, Finish>;
const WATER: Finish = { material: 'water' };
const TILE: Finish = { material: 'subway-tile', color: '#8fd0d6' };
const BARK: Finish = { material: 'walnut', color: '#8d7a66' };
const soil: Finish = { material: 'clay', color: '#4a3a2c' };

const wave = (a: number, b: number, c: number) => Math.sin(a * 3.1 + c) * Math.sin(b * 4.7 + c * 1.7) + 0.5 * Math.sin(a * 7.3 + b * 5.1 + c * 2.3);

/** A clipped or natural clump of leaves: a round shape with a lumpy skin. `shape` gives radius by height, 0 to 1. */
function clump(k: Kit, f: Finish, at: V3, r: number, h: number, shape: (t: number) => number, lump = 0.05, seed = 1, n = 14, m = 12): void {
  const P = (i: number, j: number): V3 => {
    const t = i / m;
    const a = ((j % n) / n) * Math.PI * 2;
    const q = r * shape(t) * (1 + lump * wave(a * 1.5 + 1, t * 6, seed) + lump * 0.8 * Math.sin(a * 5 + i * 2.4 + seed));
    return [at[0] + Math.cos(a) * q, at[1] + t * h, at[2] - Math.sin(a) * q];
  };
  const N = (i: number, j: number): V3 => {
    const [a, b, c, d] = [P(i, j + n - 1), P(i, j + 1), P(Math.max(0, i - 1), j), P(Math.min(m, i + 1), j)];
    const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - c[0], d[1] - c[1], d[2] - c[2]]] as [V3, V3];
    const x: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...x);
    return l < 1e-7 ? [0, i ? 1 : -1, 0] : [x[0] / l, x[1] / l, x[2] / l];
  };
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
    const c = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]] as const;
    k.sink.quad(f, c.map(([p, q]) => P(p, q)) as [V3, V3, V3, V3], c.map(([p, q]) => N(p, q)) as [V3, V3, V3, V3], c.map(([p, q]): Vec2 => [(q / n) * r * 6, (p / m) * h]) as [Vec2, Vec2, Vec2, Vec2]);
  }
}
const ball = (t: number) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
const spire = (t: number) => Math.min(1, (t + 0.02) * 9) ** 0.6 * (1 - t) ** 0.55 * (1.12 - 0.12 * t);

/** A flower pot with a rolled rim. Returns the height of its soil. */
function pot(k: Kit, f: Finish, r: number, h: number): number {
  k.turned(f, [[0.0001, 0], [r * 0.66, 0], [r * 0.7, 0.012], [r * 0.93, h * 0.8], [r * 0.94, h * 0.84], [r * 1.03, h * 0.86], [r * 1.05, h * 0.92], [r * 1.02, h], [r * 0.9, h], [r * 0.88, h * 0.92]], [0, 0, 0], 26);
  k.turned(soil, [[r * 0.89, h * 0.91], [0.0001, h * 0.93]], [0, 0, 0], 18);
  return h * 0.9;
}

/** Things that belong in a garden, on a terrace or beside a pool. */
export const GARDEN: Record<string, (k: Kit, f: F, p: Record<string, number>) => void> = {
  pool(k, f, p) {
    const [w, d] = [p.w ?? 8, p.d ?? 4];
    const e = 0.45;
    const h = 0.12;
    // Edge stones, each a real piece.
    const stones = (len: number, at: (x: number) => V3, size: (l: number) => V3) => { const n = Math.max(1, Math.round(len / 0.75)); for (let i = 0; i < n; i++) k.box(f.coping!, at(-len / 2 + (len * (i + 0.5)) / n), size(len / n - 0.012), 0.014); };
    for (const s of [-1, 1]) {
      stones(w + 2 * e, (x) => [x, h / 2 - 0.02, s * (d / 2 + e / 2)], (l) => [l, h + 0.04, e]);
      stones(d, (z) => [s * (w / 2 + e / 2), h / 2 - 0.02, z], (l) => [e, h + 0.04, l]);
      k.sink.quad(TILE, s > 0 ? [[-w / 2, 0.01, d / 2], [-w / 2, h, d / 2], [w / 2, h, d / 2], [w / 2, 0.01, d / 2]] : [[w / 2, 0.01, -d / 2], [w / 2, h, -d / 2], [-w / 2, h, -d / 2], [-w / 2, 0.01, -d / 2]], [0, 0, -s], [[0, 0], [0, h], [w, h], [w, 0]]);
      k.sink.quad(TILE, s < 0 ? [[-w / 2, 0.01, -d / 2], [-w / 2, 0.01, d / 2], [-w / 2, h, d / 2], [-w / 2, h, -d / 2]].reverse() as [V3, V3, V3, V3] : [[w / 2, 0.01, d / 2], [w / 2, 0.01, -d / 2], [w / 2, h, -d / 2], [w / 2, h, d / 2]].reverse() as [V3, V3, V3, V3], [-s, 0, 0], [[0, 0], [d, 0], [d, h], [0, h]]);
    }
    // The water's picture of its depths needs the pool's size, which rides along in the finish.
    const y = 0.045;
    k.sink.quad({ ...WATER, scale: w, rotation: d }, [[-w / 2, y, d / 2], [w / 2, y, d / 2], [w / 2, y, -d / 2], [-w / 2, y, -d / 2]], [0, 1, 0], [[0, 0], [w, 0], [w, d], [0, d]]);
    // Handrail.
    const x = w / 2 - 0.35;
    for (const z of [-0.25, 0.25]) k.pipe({ material: 'chrome' }, [[x + 0.62, 0.05, z], [x + 0.62, 0.5, z], [x + 0.56, 0.68, z], [x + 0.42, 0.76, z], [x + 0.28, 0.7, z], [x + 0.1, 0.4, z], [x + 0.06, 0.05, z]], 0.019, 10);
  },
  lounger(k, f) {
    const wood = f.frame!;
    for (const x of [-0.33, 0.33]) k.box(wood, [x, 0.27, 0], [0.05, 0.07, 1.96], 0.01, 2);
    for (const x of [-0.33, 0.33]) for (const z of [-0.86, 0.86]) k.box(wood, [x, 0.13, z], [0.055, 0.26, 0.055], 0.008, 1);
    for (let i = 0; i < 9; i++) k.box(wood, [0, 0.285, -0.2 + i * 0.14], [0.62, 0.02, 0.09], 0.004, 0);
    k.soft(f.cushion!, [0, 0.355, 0.32], [0.62, 0.1, 1.28], 0.045, 0.01);
    k.within(new Matrix4().makeRotationX(0.75).setPosition(0, 0.56, -0.57), () => { k.box(wood, [0, -0.06, 0], [0.62, 0.025, 0.72], 0.006, 0); k.soft(f.cushion!, [0, 0.005, 0], [0.62, 0.1, 0.76], 0.045, 0.01); k.soft(f.cushion!, [0, 0.085, -0.25], [0.46, 0.09, 0.2], 0.044, 0.02); });
  },
  parasol(k, f) {
    k.turned({ material: 'polished-concrete', color: '#9b978e' }, [[0.0001, 0], [0.27, 0], [0.28, 0.02], [0.27, 0.07], [0.05, 0.085], [0.045, 0.2], [0.0001, 0.2]], [0, 0, 0], 28);
    k.bar(f.pole!, [0, 0.1, 0], [0, 2.6, 0], 0.024, 0.02);
    const n = 8;
    const R = 1.34;
    const p = (i: number): V3 => { const a = ((i + 0.5) / n) * Math.PI * 2; return [Math.cos(a) * R, 2.08, -Math.sin(a) * R]; };
    const top: V3 = [0, 2.58, 0];
    for (let i = 0; i < n; i++) {
      const [a, b] = [p(i), p(i + 1)];
      const u: V3 = [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2];
      const l = Math.hypot(u[0], u[2]);
      const nn: V3 = [(u[0] / l) * 0.37, 0.93, (u[2] / l) * 0.37];
      k.sink.tri(f.canopy!, [a, b, top], nn, [[0, 0], [1, 0], [0.5, 1.3]]);
      k.sink.tri(f.canopy!, [b, a, [0, 2.565, 0]], [-nn[0], -nn[1], -nn[2]], [[1, 0], [0, 0], [0.5, 1.3]]);
      const [a2, b2]: [V3, V3] = [[a[0], 1.93, a[2]], [b[0], 1.93, b[2]]];
      k.sink.quad(f.canopy!, [a2, b2, b, a], [u[0] / l, 0, u[2] / l], [[0, 0], [1, 0], [1, 0.15], [0, 0.15]]);
      k.sink.quad(f.canopy!, [b2, a2, a, b], [-u[0] / l, 0, -u[2] / l], [[0, 0], [1, 0], [1, 0.15], [0, 0.15]]);
      k.bar(f.pole!, [0, 2.5, 0], [a[0] * 0.98, 2.06, a[2] * 0.98], 0.009, 0.007, 6);
    }
    k.turned(f.pole!, [[0.03, 2.57], [0.036, 2.6], [0.02, 2.64], [0.0001, 2.65]], [0, 0, 0], 14);
  },
  'garden-sofa'(k, f, p) {
    const w = p.w ?? 2.1;
    const wood = f.frame!;
    const n = w > 1.2 ? 2 : 1;
    for (const x of [-1, 1]) {
      k.box(wood, [x * (w / 2 - 0.05), 0.55, 0], [0.1, 0.045, 0.84], 0.012, 2);
      for (const z of [-0.37, 0.37]) k.box(wood, [x * (w / 2 - 0.05), 0.27, z], [0.07, 0.54, 0.07], 0.01, 1);
    }
    k.box(wood, [0, 0.22, 0], [w - 0.14, 0.07, 0.78], 0.01, 0);
    for (const y of [0.42, 0.55, 0.68]) k.box(wood, [0, y, -0.39], [w - 0.1, 0.07, 0.03], 0.008, 0);
    const cw = (w - 0.24) / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.12 + cw * (i + 0.5);
      k.soft(f.cushion!, [x, 0.33, 0.04], [cw - 0.01, 0.16, 0.74], 0.06, 0.02);
      k.within(new Matrix4().makeRotationX(-0.18).setPosition(x, 0.6, -0.27), () => k.soft(f.cushion!, [0, 0, 0], [cw - 0.02, 0.42, 0.16], 0.06, 0.03));
    }
    k.within(new Matrix4().makeRotationX(-0.3).setPosition(-w / 2 + 0.36, 0.56, -0.1), () => k.soft(f.accent!, [0, 0, 0], [0.4, 0.4, 0.12], 0.05, 0.05, 0, 3));
  },
  'garden-table'(k, f) {
    for (let i = 0; i < 6; i++) k.box(f.top!, [0, 0.732, -0.415 + i * 0.166], [2.2, 0.036, 0.158], 0.006, 0);
    for (const x of [-0.85, 0.85]) { for (const z of [-0.4, 0.4]) k.box(f.legs!, [x, 0.355, z], [0.06, 0.71, 0.06], 0.006, 1); k.box(f.legs!, [x, 0.695, 0], [0.06, 0.04, 0.86], 0.004, 2); }
    k.box(f.legs!, [0, 0.695, 0], [1.7, 0.04, 0.06], 0.004, 0);
  },
  'fire-pit'(k, f) {
    k.turned(f.bowl!, [[0.0001, 0], [0.26, 0], [0.28, 0.03], [0.47, 0.32], [0.5, 0.42], [0.49, 0.45], [0.44, 0.45], [0.42, 0.38], [0.0001, 0.34]], [0, 0, 0], 36);
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.3; k.bar(BARK, [Math.cos(a) * 0.32, 0.4, Math.sin(a) * 0.32], [Math.cos(a) * -0.05, 0.6, Math.sin(a) * -0.05], 0.035, 0.03, 8); }
    for (let i = 0; i < 6; i++) { const a = i * 1.05; const r = i ? 0.12 : 0; k.turned(f.shade!, [[0.0001, 0.42], [0.055, 0.48], [0.05, 0.56], [0.02, 0.66 + (i % 3) * 0.05], [0.0001, 0.74 + (i % 3) * 0.05]], [Math.cos(a) * r, 0, Math.sin(a) * r], 8); }
  },
  fountain(k, f) {
    const s = f.stone!;
    k.turned(s, [[1.02, 0], [1.06, 0.04], [1.04, 0.1], [0.99, 0.13], [0.99, 0.36], [1.05, 0.4], [1.09, 0.44], [1.08, 0.5], [0.94, 0.5], [0.92, 0.45], [0.92, 0.3]], [0, 0, 0], 40);
    const disc = (r: number, y: number) => { for (let i = 0; i < 28; i++) { const [a, b] = [(i / 28) * Math.PI * 2, ((i + 1) / 28) * Math.PI * 2]; const p = (t: number): V3 => [Math.cos(t) * r, y, -Math.sin(t) * r]; k.sink.tri({ ...WATER, scale: 9, rotation: 9 }, [[0, y, 0], p(a), p(b)], [0, 1, 0], [[4.5, 4.5], [4.5 + Math.cos(a) * r, 4.5 + Math.sin(a) * r], [4.5 + Math.cos(b) * r, 4.5 + Math.sin(b) * r]]); } };
    disc(0.93, 0.4);
    k.turned(s, [[0.24, 0.3], [0.24, 0.5], [0.17, 0.55], [0.12, 0.7], [0.11, 0.86], [0.17, 0.94], [0.42, 1.03], [0.54, 1.1], [0.56, 1.15], [0.52, 1.16], [0.46, 1.1], [0.0001, 1.08]], [0, 0, 0], 36);
    disc(0.48, 1.125);
    k.turned(s, [[0.09, 1.08], [0.07, 1.2], [0.055, 1.38], [0.09, 1.43], [0.2, 1.49], [0.24, 1.53], [0.22, 1.55], [0.09, 1.52], [0.06, 1.56], [0.075, 1.63], [0.05, 1.7], [0.0001, 1.75]], [0, 0, 0], 28);
    // Threads of falling water.
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; const c = [Math.cos(a), Math.sin(a)] as const; k.pipe({ material: 'porcelain', color: '#cfe8ee' }, [[c[0] * 0.55, 1.15, c[1] * 0.55], [c[0] * 0.62, 1.08, c[1] * 0.62], [c[0] * 0.66, 0.8, c[1] * 0.66], [c[0] * 0.67, 0.4, c[1] * 0.67]], 0.011, 6); }
  },
  cypress(k, f, p) {
    const h = p.h ?? 4.6;
    const y = p.pot ? pot(k, f.pot!, 0.24, 0.42) : 0;
    k.bar(BARK, [0, y - 0.02, 0], [0, y + 0.35, 0], p.pot ? 0.03 : 0.07, 0.03, 8);
    clump(k, f.leaf!, [0, y + (p.pot ? 0.1 : 0.16), 0], p.pot ? 0.27 : 0.46, h - y - 0.16, spire, 0.075, 2.1, 16, 22);
  },
  olive(k, f) {
    const y = pot(k, f.pot!, 0.3, 0.5);
    k.pipe(BARK, [[0, y - 0.03, 0], [0.04, y + 0.3, 0.01], [-0.02, y + 0.62, 0.03], [0.05, y + 0.95, 0]], 0.036, 8);
    k.pipe(BARK, [[-0.02, y + 0.6, 0.03], [-0.16, y + 0.8, 0], [-0.24, y + 1.0, -0.05]], 0.02, 6);
    for (const [x, u, z, r] of [[0.05, 1.45, 0, 0.46], [-0.3, 1.32, -0.08, 0.32], [0.34, 1.3, 0.12, 0.31], [0.02, 1.27, 0.32, 0.3], [0.08, 1.3, -0.33, 0.31]] as const) clump(k, f.leaf!, [x, u - r * 0.85, z], r, r * 1.7, ball, 0.1, x * 9 + 2, 12, 9);
  },
  ball(k, f) {
    const y = pot(k, f.pot!, 0.25, 0.42);
    clump(k, f.leaf!, [0, y - 0.02, 0], 0.31, 0.62, ball, 0.035, 4, 16, 12);
  },
  hedge(k, f) {
    k.soft(f.leaf!, [0, 0.425, 0], [2, 0.85, 0.58], 0.09, 0, 0.012, 2);
  },
  planter(k, f) {
    const c = f.pot!;
    for (const s of [-1, 1]) { k.box(c, [0, 0.24, s * 0.205], [1.5, 0.48, 0.04], 0.006, 0); k.box(c, [s * 0.73, 0.24, 0], [0.04, 0.48, 0.37], 0.006, 2); }
    k.box(soil, [0, 0.42, 0], [1.42, 0.02, 0.37], 0.001, 0);
    for (let i = 0; i < 7; i++) {
      const x = -0.6 + i * 0.2;
      for (let j = 0; j < 11; j++) {
        const a = j * 2.4 + i;
        const [r, h] = [0.1 + ((j * 7) % 5) * 0.025, 0.34 + ((j * 3 + i) % 4) * 0.055];
        const [c1, s1] = [Math.cos(a), Math.sin(a) * 0.8];
        const z = ((i % 2) - 0.5) * 0.1;
        k.bar(f.leaf!, [x + c1 * 0.03, 0.42, z + s1 * 0.03], [x + c1 * r, 0.42 + h, z + s1 * r], 0.011, 0.002, 5);
      }
    }
  },
  flowers(k, f) {
    const y = pot(k, f.pot!, 0.2, 0.34);
    clump(k, f.leaf!, [0, y - 0.05, 0], 0.27, 0.38, ball, 0.08, 3, 13, 9);
    for (let i = 0; i < 22; i++) {
      const v = 1 - ((i + 0.5) / 22) * 1.25;
      const a = i * 2.39996;
      const q = Math.sqrt(Math.max(0, 1 - v * v));
      const c: V3 = [Math.cos(a) * q * 0.27, y + 0.14 + v * 0.2, Math.sin(a) * q * 0.27];
      clump(k, f.bloom!, [c[0], c[1] - 0.035, c[2]], 0.045, 0.075, ball, 0.1, i, 7, 5);
    }
  },
  'garden-lamp'(k, f) {
    const m = f.metal!;
    k.turned(m, [[0.0001, 0], [0.09, 0], [0.09, 0.015], [0.022, 0.03], [0.02, 0.46], [0.06, 0.48], [0.085, 0.49], [0.085, 0.5], [0.0001, 0.5]], [0, 0, 0], 20);
    k.turned(f.shade!, [[0.07, 0.5], [0.072, 0.66], [0.0001, 0.665]], [0, 0, 0], 22);
    k.turned({ material: 'bulb' }, [[0.0001, 0.51], [0.02, 0.53], [0.02, 0.6], [0.0001, 0.62]], [0, 0, 0], 10);
    k.turned(m, [[0.105, 0.665], [0.105, 0.68], [0.03, 0.71], [0.0001, 0.715]], [0, 0, 0], 22);
    for (let i = 0; i < 4; i++) { const a = (i + 0.5) * Math.PI / 2; k.bar(m, [Math.cos(a) * 0.08, 0.5, Math.sin(a) * 0.08], [Math.cos(a) * 0.08, 0.67, Math.sin(a) * 0.08], 0.005, 0.005, 6); }
  },
  lantern(k, f) {
    const m = f.metal!;
    k.at([0, 0.075, 0], 0, () => {
    k.box(m, [0, 0.02, 0.008], [0.1, 0.24, 0.016], 0.004, 1);
    k.pipe(m, [[0, 0.1, 0.01], [0, 0.17, 0.06], [0, 0.2, 0.14]], 0.009, 8);
    k.turned(m, [[0.105, 0.115], [0.1, 0.13], [0.03, 0.185], [0.015, 0.21], [0.0001, 0.215]], [0, 0, 0.14], 4);
    k.turned(m, [[0.0001, -0.12], [0.02, -0.105], [0.065, -0.085], [0.068, -0.07], [0.0001, -0.07]], [0, 0, 0.14], 4);
    k.turned(f.shade!, [[0.058, -0.07], [0.082, 0.115]], [0, 0, 0.14], 4);
    k.turned({ material: 'bulb' }, [[0.0001, -0.05], [0.016, -0.03], [0.018, 0.02], [0.0001, 0.05]], [0, 0, 0.14], 10);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; k.bar(m, [Math.cos(a) * 0.063, -0.07, 0.14 - Math.sin(a) * 0.063], [Math.cos(a) * 0.09, 0.118, 0.14 - Math.sin(a) * 0.09], 0.005, 0.005, 6); }
    });
  },
};
