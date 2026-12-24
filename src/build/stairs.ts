import { Matrix4 } from 'three/webgpu';
import type { Finish, Stair } from '../model/types';
import type { MeshSink } from './sink';
import { box, lathe } from './solids';

const SOLID: Finish = { material: 'collider' };
const PAINT: Finish = { material: 'trim-paint', color: '#efece4' };
const OAK: Finish = { material: 'oak-solid' };
const NOSE = 0.028;
const RAIL = 0.92;

export const stairFrame = (s: Stair, y: number) => new Matrix4().makeRotationY(s.rotation).setPosition(s.position[0], y, s.position[1]);

/** Steps rise from the south end (+Z) to the north end, closed below unless `over` another flight, which needs the headroom. */
export function buildStair(s: MeshSink, collider: MeshSink, st: Stair, rise: number, railLeft: boolean, railRight: boolean, over = false): void {
  const n = Math.max(3, Math.round(rise / 0.18));
  const r = rise / n;
  const d = st.run / (n - 1);
  const w = st.width;
  const tread = st.finishes.tread ?? OAK;
  const paint = st.finishes.riser ?? PAINT;
  const rail = st.finishes.rail ?? OAK;
  const z0 = st.run / 2;
  for (let i = 0; i < n - 1; i++) {
    const top = r * (i + 1);
    const z = z0 - d * (i + 0.5);
    const low = over ? Math.max(0, top - r - 0.14) : 0;
    box(s, paint, [0, (low + top - 0.03) / 2, z], [w - 0.012, top - 0.03 - low, d + 0.001], 0.001, 0);
    box(s, tread, [0, top - 0.015, z + NOSE / 2], [w + (railLeft || railRight ? 0.03 : 0), 0.03, d + NOSE], 0.008, 0, i * 1.7 + 0.3);
    box(collider, SOLID, [0, (low + top) / 2, z], [w, top - low, d], 0);
  }
  const slope = Math.atan2(rise - r, st.run);
  for (const [on, side] of [[railLeft, -1], [railRight, 1]] as const) {
    if (!on) continue;
    const x = side * (w / 2 - 0.04);
    for (let i = 0; i < n - 1; i++) for (const k of [0.25, 0.75]) {
      const y = r * (i + 1);
      const z = z0 - d * (i + k);
      const top = r + ((z0 - z) / st.run) * (rise - r) + RAIL - 0.05;
      box(s, paint, [x, (y + top) / 2, z], [0.026, top - y, 0.026], 0.004, 1);
    }
    const len = Math.hypot(st.run, rise - r);
    s.within(new Matrix4().makeRotationX(slope).setPosition(x, r + (rise - r) / 2 + RAIL, 0), () => {
      box(s, rail, [0, 0, 0], [0.058, 0.045, len + 0.02], 0.018, 2);
      box(collider, SOLID, [0, 0, 0], [0.001, 0.001, 0.001], 0);
    });
    collider.within(new Matrix4().makeRotationX(slope).setPosition(x, r + (rise - r) / 2 + RAIL / 2, 0), () => box(collider, SOLID, [0, 0, 0], [0.05, RAIL * Math.cos(slope), len], 0));
    newel(s, paint, rail, x, 0, z0 - 0.02, r + RAIL + 0.09);
  }
}

function newel(s: MeshSink, paint: Finish, cap: Finish, x: number, y: number, z: number, h: number): void {
  box(s, paint, [x, y + h / 2, z], [0.09, h, 0.09], 0.006, 1);
  box(s, cap, [x, y + h + 0.012, z], [0.115, 0.024, 0.115], 0.008, 0);
  s.within(new Matrix4().setPosition(x, y + h + 0.024, z), () => lathe(s, cap, [[0.036, 0], [0.034, 0.012], [0.022, 0.024], [0, 0.03]], [0, 0, 0], 20));
}

/** Railing around the opening upstairs, from one corner to the next. */
export function buildGuard(s: MeshSink, collider: MeshSink, st: Stair, from: [number, number], to: [number, number]): void {
  const paint = st.finishes.riser ?? PAINT;
  const rail = st.finishes.rail ?? OAK;
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const m = new Matrix4().makeRotationY(-Math.atan2(to[1] - from[1], to[0] - from[0])).setPosition(from[0], 0, from[1]);
  s.within(m, () => {
    const n = Math.round(len / 0.105);
    for (let i = 1; i < n; i++) box(s, paint, [(i * len) / n, RAIL / 2, 0], [0.026, RAIL, 0.026], 0.004, 1);
    box(s, rail, [len / 2, RAIL + 0.02, 0], [len + 0.04, 0.045, 0.058], 0.018, 0);
    box(s, paint, [len / 2, 0.008, 0], [len, 0.016, 0.07], 0.004, 0);
    newel(s, paint, rail, 0, 0, 0, RAIL + 0.09);
    newel(s, paint, rail, len, 0, 0, RAIL + 0.09);
  });
  collider.within(m, () => box(collider, SOLID, [len / 2, 0.5, 0], [len, 1, 0.06], 0));
}
