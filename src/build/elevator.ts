import { Matrix4 } from 'three/webgpu';
import { carOf, CAR_TALL, DOORWAY, SHAFT } from '../model/elevators';
import type { Elevator, Finish } from '../model/types';
import { MeshSink } from './sink';
import { box } from './solids';

type V3 = [number, number, number];
const SOLID: Finish = { material: 'collider' };
const WALL: Finish = { material: 'paint', color: '#e7e1d5' };
export const DOOR: Finish = { material: 'brushed-steel', color: '#c3c0b8' };

export const shaftFrame = (e: Elevator, y: number) => new Matrix4().makeRotationY(e.rotation).setPosition(e.position[0], y, e.position[1]);

/** Which of the seven strokes of a digit are lit. */
const STROKES = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011'];
/** A number made of thin bars, middle at `at`, facing +Z. */
function digits(s: MeshSink, f: Finish, n: number, at: V3, h: number): void {
  const text = String(n);
  const [w, t] = [h * 0.5, h * 0.13];
  [...text].forEach((c, i) => {
    const x = at[0] + (i - (text.length - 1) / 2) * (w + h * 0.22);
    const bars: [number, number, number, number][] = [[0, h / 2, w, t], [-w / 2, h / 4, t, h / 2], [w / 2, h / 4, t, h / 2], [0, 0, w, t], [-w / 2, -h / 4, t, h / 2], [w / 2, -h / 4, t, h / 2], [0, -h / 2, w, t]];
    bars.forEach(([bx, by, bw, bh], k) => { if (STROKES[Number(c)]![k] === '1') box(s, f, [x + bx, at[1] + by, at[2]], [bw + (bw > bh ? t : 0), bh, 0.012], 0); });
  });
}

/** The shaft on one floor. `rise` reaches to the next floor, `tall` is the height of the room. */
export function buildShaft(to: { shell: MeshSink; parts: MeshSink; collider: MeshSink; blocker: MeshSink }, e: Elevator, floor: number, tall: number, rise: number): void {
  const { shell, parts, collider, blocker } = to;
  const f = e.finishes.wall ?? WALL;
  const trim = e.finishes.trim ?? DOOR;
  const [w, d] = [e.width / 2, e.depth / 2];
  const [dw, dh] = [DOORWAY[0] / 2, DOORWAY[1]];
  const walls: [V3, V3][] = [
    [[0, rise / 2, -d + SHAFT / 2], [2 * w, rise, SHAFT]],
    [[-w + SHAFT / 2, rise / 2, 0], [SHAFT, rise, 2 * d - 2 * SHAFT]],
    [[w - SHAFT / 2, rise / 2, 0], [SHAFT, rise, 2 * d - 2 * SHAFT]],
    [[-(w + dw) / 2, rise / 2, d - SHAFT / 2], [w - dw, rise, SHAFT]],
    [[(w + dw) / 2, rise / 2, d - SHAFT / 2], [w - dw, rise, SHAFT]],
    [[0, (dh + rise) / 2, d - SHAFT / 2], [2 * dw, rise - dh, SHAFT]],
  ];
  for (const [c, s] of walls) { box(collider, SOLID, c, s, 0); box(blocker, SOLID, c, s, 0); }
  // Only what faces the room is drawn; nobody ever sees the inside of the shaft.
  const face = (a: V3, b: V3, n: V3, lo: number, hi: number) => {
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    shell.quad(f, [[a[0], lo, a[2]], [b[0], lo, b[2]], [b[0], hi, b[2]], [a[0], hi, a[2]]], n, [[0, lo], [len, lo], [len, hi], [0, hi]]);
  };
  face([w, 0, -d], [-w, 0, -d], [0, 0, -1], 0, tall);
  face([-w, 0, -d], [-w, 0, d], [-1, 0, 0], 0, tall);
  face([w, 0, d], [w, 0, -d], [1, 0, 0], 0, tall);
  face([-w, 0, d], [-dw, 0, d], [0, 0, 1], 0, tall);
  face([dw, 0, d], [w, 0, d], [0, 0, 1], 0, tall);
  face([-dw, 0, d], [dw, 0, d], [0, 0, 1], dh, tall);
  // The frame around the doors, the sill, the button and the number of the floor.
  for (const s of [-1, 1]) box(parts, trim, [s * (dw + 0.03), (dh + 0.06) / 2, d - SHAFT / 2 + 0.012], [0.06, dh + 0.06, SHAFT + 0.024], 0.002, 1);
  box(parts, trim, [0, dh + 0.03, d - SHAFT / 2 + 0.012], [2 * dw, 0.06, SHAFT + 0.024], 0.002, 0);
  box(parts, trim, [0, -0.02, d - SHAFT / 2], [2 * dw, 0.05, SHAFT + 0.02], 0.002, 0);
  box(collider, SOLID, [0, -0.05, d - SHAFT], [2 * dw, 0.1, 2 * SHAFT + 0.06], 0);
  const x = Math.min(w - 0.1, dw + 0.2);
  box(parts, trim, [x, 1.1, d + 0.006], [0.1, 0.2, 0.012], 0.002, 1);
  box(parts, { material: 'trim-paint', color: '#e9b44c' }, [x, 1.1, d + 0.016], [0.045, 0.045, 0.01], 0);
  digits(parts, trim, floor + 1, [0, Math.min(tall - 0.14, dh + 0.2), d + 0.007], 0.13);
}

/** One leaf of the doors on a floor. Stands in the thickness of the shaft's front wall, from the middle outward. */
export function landingLeaf(e: Elevator, side: -1 | 1): MeshSink {
  const s = new MeshSink();
  const w = DOORWAY[0] / 2;
  box(s, e.finishes.door ?? DOOR, [side * (w / 2 + 0.012), DOORWAY[1] / 2 + 0.012, e.depth / 2 - 0.06], [w + 0.024, DOORWAY[1] + 0.024, 0.03], 0, 1);
  return s;
}

/** A surface of the car: a box, its color, and how it is lit. */
export interface CarPart { at: V3; size: V3; color: string; lit?: boolean }
/** The car in its own frame, standing at y = 0. Drawn in plain colors that carry their own light. */
export function carParts(e: Elevator): { body: CarPart[]; leaf: (side: -1 | 1) => CarPart } {
  const { half, back, front } = carOf(e);
  const [deep, mid] = [front - back, (front + back) / 2];
  const T = CAR_TALL;
  const t = 0.03;
  const [dw, dh] = [DOORWAY[0] / 2, DOORWAY[1]];
  const wood = e.finishes.car?.color ?? '#a9805a';
  const pale = '#d8d0c0';
  const steel = '#c9c4b8';
  const body: CarPart[] = [
    { at: [0, -0.02, mid], size: [2 * half + 2 * t, 0.05, deep + 2 * t], color: '#5b5f63' },
    { at: [0, T + t / 2, mid], size: [2 * half + 2 * t, t, deep + 2 * t], color: '#cfcac0' },
    { at: [0, T - 0.008, mid], size: [2 * half * 0.72, 0.016, deep * 0.62], color: '#fff3dc', lit: true },
  ];
  // Wood below, a pale panel above, a rail between.
  const side = (at: (y: number) => V3, size: (h: number) => V3) => { body.push({ at: at(0.5), size: size(1), color: wood }, { at: at(1 + (T - 1) / 2), size: size(T - 1), color: pale }); };
  side((y) => [0, y, back - t / 2], (h) => [2 * half + 2 * t, h, t]);
  for (const s of [-1, 1]) {
    side((y) => [s * (half + t / 2), y, mid], (h) => [t, h, deep]);
    body.push({ at: [s * (dw + (half - dw) / 2 + 0.005), dh / 2, front + 0.01], size: [Math.max(0.01, half - dw - 0.01), dh, 0.02], color: steel });
    body.push({ at: [s * (half - 0.05), 0.95, mid], size: [0.03, 0.045, deep - 0.3], color: '#e2b65c' });
  }
  body.push({ at: [0, 0.95, back + 0.05], size: [2 * half - 0.2, 0.045, 0.03], color: '#e2b65c' });
  body.push({ at: [0, (dh + T) / 2, front + 0.01], size: [2 * half, T - dh, 0.02], color: steel });
  // The panel with the buttons.
  if (half - dw > 0.12) body.push({ at: [dw + (half - dw) / 2, 1.2, front - 0.006], size: [Math.min(0.16, half - dw - 0.03), 0.42, 0.014], color: '#8b8a86' }, { at: [dw + (half - dw) / 2, 1.34, front - 0.015], size: [0.07, 0.05, 0.008], color: '#ffd27a', lit: true });
  // The leaves reach a little behind the wall beside them, so nothing shines through while it moves.
  return { body, leaf: (s) => ({ at: [s * (dw / 2 + 0.012), dh / 2 + 0.012, front + 0.03], size: [dw + 0.024, dh + 0.024, 0.02], color: steel }) };
}
