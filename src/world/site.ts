import { Matrix4, Vector3 } from 'three/webgpu';
import { MeshSink } from '../build/sink';
import { box } from '../build/solids';
import type { Finish, LotDoc, Vec2 } from '../model/types';

/** A turned rectangle on the ground where nothing should grow. */
export interface Bare { center: Vec2; half: Vec2; angle: number }

export interface Site { sink: MeshSink; collider: MeshSink; bare: Bare[] }

const SOLID: Finish = { material: 'collider' };
const RISE = 0.172;
const TREAD = 0.3;

/** Everything built on the ground around the house: steps, walks and fences. */
export function buildSite(lot: LotDoc): Site {
  const sink = new MeshSink();
  const collider = new MeshSink();
  const bare: Bare[] = [];
  const both = (f: Finish, c: [number, number, number], s: [number, number, number], r: number) => { box(sink, f, c, s, r); box(collider, SOLID, c, s, 0); };

  for (const b of lot.buildings) {
    const world = new Matrix4().makeRotationY(b.rotation).setPosition(b.origin[0], 0, b.origin[2]);
    const nodes = b.levels.flatMap((l) => Object.values(l.nodes));
    const [x0, x1] = [Math.min(...nodes.map((n) => n[0])), Math.max(...nodes.map((n) => n[0]))];
    const [z0, z1] = [Math.min(...nodes.map((n) => n[1])), Math.max(...nodes.map((n) => n[1]))];
    const mid = new Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2).applyMatrix4(world);
    bare.push({ center: [mid.x, mid.z], half: [(x1 - x0) / 2 + 0.22, (z1 - z0) / 2 + 0.22], angle: b.rotation });
    for (const st of b.steps ?? []) {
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
      bare.push({ center: [c.x, c.z], half: [st.width / 2 + 0.02, (st.landing + TREAD * (count - 1)) / 2 + 0.02], angle: b.rotation + st.rotation });
    }
  }

  for (const p of lot.paths) for (let i = 1; i < p.points.length; i++) {
    const [a, b] = [p.points[i - 1]!, p.points[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const angle = Math.atan2(b[0] - a[0], b[1] - a[1]);
    // Poured in squares with tooled joints, each settled a hair differently.
    const n = Math.max(1, Math.round(len / p.width));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const m = new Matrix4().makeRotationY(angle).setPosition(a[0] + (b[0] - a[0]) * t, Math.sin(k * 7.3) * 0.0025, a[1] + (b[1] - a[1]) * t);
      sink.within(m, () => box(sink, p.finish, [0, -0.03, 0], [p.width, 0.1, len / n - 0.008], 0.007, 2, k * 1.37 + 0.2));
    }
    bare.push({ center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], half: [p.width / 2 + 0.005, len / 2], angle });
  }

  for (const f of lot.fences ?? []) for (let i = 1; i < f.points.length; i++) {
    const [a, b] = [f.points[i - 1]!, f.points[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const m = new Matrix4().makeRotationY(-Math.atan2(b[1] - a[1], b[0] - a[0])).setPosition(a[0], 0, a[1]);
    sink.within(m, () => {
      const pick = 0.14;
      const n = Math.floor(len / (pick + 0.004));
      for (let k = 0; k < n; k++) {
        const w = Math.sin(k * 12.9898 + i) * 43758.5453;
        const r = w - Math.floor(w);
        box(sink, f.finish, [(k + 0.5) * (len / n), f.height / 2 + r * 0.012, -0.011 + r * 0.003], [pick, f.height, 0.016], 0.0015, 1, r * 9 + k * 0.1);
      }
      for (const y of [0.3, f.height * 0.52, f.height - 0.25]) box(sink, f.finish, [len / 2, y, 0.02], [len, 0.085, 0.036], 0.003, 0, y * 3);
      for (let x = 0; x <= len + 0.01; x += 2.4) box(sink, f.finish, [Math.min(x, len - 0.045), f.height / 2 - 0.03, 0.06], [0.089, f.height, 0.089], 0.004, 1, x);
    });
    collider.within(m, () => box(collider, SOLID, [len / 2, f.height / 2, 0.03], [len, f.height, 0.12], 0));
  }
  return { sink, collider, bare };
}
