import { Matrix4, Vector3 } from 'three/webgpu';
import { MeshSink } from '../build/sink';
import { box } from '../build/solids';
import { ITEMS } from '../catalog/items';
import { contains, footprints } from '../model/rooms';
import { doorSteps } from '../model/steps';
import { add, leftOf, sub, unit } from '../model/walls';
import type { Building, Finish, LotDoc, Vec2 } from '../model/types';

export interface Site {
  sink: MeshSink;
  collider: MeshSink;
  /** Outlines on the ground where nothing should grow. */
  bare: Vec2[][];
  /** Where the buildings stand. */
  houses: Vec2[][];
}

/** Things on the ground that nothing should grow through. */
export const dug = (b: Building) => Object.values(b.levels[0]?.objects ?? {}).filter((o) => ITEMS[o.item]?.dug && o.position[1] < -0.1);

const SOLID: Finish = { material: 'collider' };
const RISE = 0.172;
const TREAD = 0.3;

/** Everything built on the ground around the house: steps, walks and fences. */
export function buildSite(lot: LotDoc): Site {
  const sink = new MeshSink();
  const collider = new MeshSink();
  const bare: Vec2[][] = [];
  const houses: Vec2[][] = [];
  const patch = (center: Vec2, half: Vec2, angle: number) => {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    bare.push(([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Vec2[]).map(([i, j]): Vec2 => [center[0] + i * half[0] * c + j * half[1] * s, center[1] - i * half[0] * s + j * half[1] * c]));
  };
  const both = (f: Finish, c: [number, number, number], s: [number, number, number], r: number) => { box(sink, f, c, s, r); box(collider, SOLID, c, s, 0); };

  for (const b of lot.buildings) {
    const world = new Matrix4().makeRotationY(b.rotation).setPosition(b.origin[0], 0, b.origin[2]);
    const ground = b.levels[0];
    for (const o of ground ? footprints(ground) : []) {
      const w = o.map((p): Vec2 => { const v = new Vector3(p[0], 0, p[1]).applyMatrix4(world); return [v.x, v.z]; });
      houses.push(w);
      bare.push(w);
      // A bare strip along the walls, wide enough that blades never poke through.
      w.forEach((p, i) => { const q = w[(i + 1) % w.length]!; const d = unit(sub(q, p)); const n = leftOf(d); bare.push([add(add(p, n, 0.12), d, -0.12), add(add(q, n, 0.12), d, 0.12), add(add(q, n, -0.12), d, 0.12), add(add(p, n, -0.12), d, -0.12)]); });
    }
    for (const st of doorSteps(b)) {
      const m = world.clone().multiply(new Matrix4().makeRotationY(st.rotation).setPosition(st.position[0], 0, st.position[1]));
      const count = Math.max(1, Math.round(st.height / RISE));
      const rise = st.height / count;
      sink.within(m, () => collider.within(m, () => {
        both(st.finish, [0, st.height / 2 - 0.1, st.landing / 2], [st.width, st.height + 0.2, st.landing], 0.012);
        for (let i = 1; i < count; i++) {
          const h = st.height - rise * i;
          both(st.finish, [0, h / 2 - 0.1, st.landing + TREAD * (i - 0.5)], [st.width, h + 0.2, TREAD + 0.004], 0.012);
        }
      }));
      const c = new Vector3(0, 0, (st.landing + TREAD * (count - 1)) / 2).applyMatrix4(m);
      patch([c.x, c.z], [st.width / 2 + 0.02, (st.landing + TREAD * (count - 1)) / 2 + 0.02], b.rotation + st.rotation);
    }
  }

  // Pools and the like are set into the lawn.
  for (const b of lot.buildings) for (const o of dug(b)) {
    const s = ITEMS[o.item]!;
    const m = new Matrix4().makeRotationY(b.rotation).setPosition(b.origin[0], 0, b.origin[2]);
    const c = new Vector3(o.position[0], 0, o.position[2]).applyMatrix4(m);
    patch([c.x, c.z], [s.size[0]! / 2 - 0.03, s.size[2]! / 2 - 0.03], b.rotation + o.rotation);
  }

  for (const p of lot.paths) for (let i = 1; i < p.points.length; i++) {
    const [a, b] = [p.points[i - 1]!, p.points[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const angle = Math.atan2(b[0] - a[0], b[1] - a[1]);
    // Poured in squares with tooled joints, each settled a hair differently.
    const n = Math.max(1, Math.round(len / p.width));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (houses.some((h) => contains(h, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]))) continue;
      const m = new Matrix4().makeRotationY(angle).setPosition(a[0] + (b[0] - a[0]) * t, Math.sin(k * 7.3) * 0.0025, a[1] + (b[1] - a[1]) * t);
      sink.within(m, () => box(sink, p.finish, [0, -0.018, 0], [p.width, 0.1, len / n - 0.008], 0.007, 2, k * 1.37 + 0.2));
    }
    patch([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [p.width / 2 + 0.005, len / 2], angle);
  }

  for (const f of lot.fences ?? []) for (let i = 1; i < f.points.length; i++) {
    const [a, b] = [f.points[i - 1]!, f.points[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const m = new Matrix4().makeRotationY(-Math.atan2(b[1] - a[1], b[0] - a[0])).setPosition(a[0], 0, a[1]);
    // Fences give way where the house has grown over them.
    const open = (x: number) => !houses.some((h) => contains(h, [a[0] + ((b[0] - a[0]) * x) / len, a[1] + ((b[1] - a[1]) * x) / len]));
    const runs: [number, number][] = [];
    for (let x = 0; x < len; x += 0.1) { if (!open(x + 0.05)) continue; const l = runs[runs.length - 1]; if (l && l[1] > x - 0.01) l[1] = Math.min(len, x + 0.1); else runs.push([x, Math.min(len, x + 0.1)]); }
    sink.within(m, () => {
      const pick = 0.14;
      const n = Math.floor(len / (pick + 0.004));
      for (let k = 0; k < n; k++) {
        if (!open((k + 0.5) * (len / n))) continue;
        const w = Math.sin(k * 12.9898 + i) * 43758.5453;
        const r = w - Math.floor(w);
        box(sink, f.finish, [(k + 0.5) * (len / n), f.height / 2 + r * 0.012, -0.011 + r * 0.003], [pick, f.height, 0.016], 0.0015, 1, r * 9 + k * 0.1);
      }
      for (const [r0, r1] of runs) for (const y of [0.3, f.height * 0.52, f.height - 0.25]) box(sink, f.finish, [(r0 + r1) / 2, y, 0.02], [r1 - r0, 0.085, 0.036], 0.003, 0, y * 3);
      for (let x = 0; x <= len + 0.01; x += 2.4) if (open(Math.min(x, len - 0.045))) box(sink, f.finish, [Math.min(x, len - 0.045), f.height / 2 - 0.03, 0.06], [0.089, f.height, 0.089], 0.004, 1, x);
    });
    collider.within(m, () => { for (const [r0, r1] of runs) box(collider, SOLID, [(r0 + r1) / 2, f.height / 2, 0.03], [r1 - r0, f.height, 0.12], 0); });
  }
  return { sink, collider, bare, houses };
}
