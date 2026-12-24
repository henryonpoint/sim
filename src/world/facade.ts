import { Color, Euler, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { buildLevel } from '../build/building';
import { MeshSink } from '../build/sink';
import { box } from '../build/solids';
import { FURNITURE } from '../catalog/furniture';
import { ITEMS } from '../catalog/items';
import { Kit } from '../catalog/kit';
import materials from '../content/materials.json';
import { spaces } from '../model/outdoors';
import { contains } from '../model/rooms';
import type { Finish, LotDoc, Vec2 } from '../model/types';
import { buildSite } from './site';

/**
 * A home seen from the street: only its outside, in one piece, in plain colors.
 * Made from the same document as the real thing, so a neighbor's house looks
 * the way it was built.
 */
export interface Facade {
  position: Float32Array;
  normal: Float32Array;
  /** Red, green, blue, and how much a spot glows after dark. Below zero: boards, drawn as lines instead of glowing. */
  color: Float32Array;
  /** What people bump into. Positions only, three corners at a time. */
  solid: Float32Array;
}

const kinds = materials as Record<string, { color?: string }>;
const tint = new Color();
const GLASS: [number, number, number] = [0.075, 0.12, 0.155];
const WARM = 1;

/** Things that stand still outside and are worth seeing from a distance. */
const SEEN = new Set(Object.entries(ITEMS).filter(([, s]) => s.kit && (s.category === 'Outside' || s.category === 'Dining')).map(([k]) => k));

export function facade(lot: LotDoc): Facade {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const solid: number[] = [];

  /** Colors of lap siding on this lot. */
  const lapped = new Set<string>();
  /** Adds what is worth drawing of a set of shapes: big faces, and only those `keep` agrees with. */
  const take = (sink: MeshSink, least: number, boards = false, keep?: (x: number, y: number, z: number) => boolean) => {
    for (const b of sink.buckets.values()) {
      const { position: p, normal: n, index } = b;
      const glass = b.finish.material === 'glass';
      const c = hue(b.finish);
      const lap = boards && lapped.has(b.finish.color ?? '');
      for (let i = 0; i < index.length; i += 3) {
        const [u, v, w] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
        if (area(p, u, v, w) <= least) continue;
        const [x, y, z] = [(p[u]! + p[v]! + p[w]!) / 3, (p[u + 1]! + p[v + 1]! + p[w + 1]!) / 3, (p[u + 2]! + p[v + 2]! + p[w + 2]!) / 3];
        if (keep && !glass && !keep(x, y, z)) continue;
        // Each window is lit or dark as a whole.
        const lit = glass ? (hash(Math.round(x / 1.6), Math.round(y / 1.6), Math.round(z / 1.6)) < 0.62 ? WARM : 0.03) : b.finish.material === 'bulb' ? 1.6 : lap && b.finish.material === 'paint' ? -1 : 0;
        const corner = (k: number, s: number) => { position.push(p[k]!, p[k + 1]!, p[k + 2]!); normal.push(s * n[k]!, s * n[k + 1]!, s * n[k + 2]!); color.push(...(glass ? GLASS : c), lit); };
        for (const k of [u, v, w]) corner(k, 1);
        // A pane is one sheet, seen from both sides.
        if (glass) for (const k of [w, v, u]) corner(k, -1);
      }
    }
  };
  const block = (sink: MeshSink) => { for (const b of sink.buckets.values()) for (const i of b.index) solid.push(b.position[i * 3]!, b.position[i * 3 + 1]!, b.position[i * 3 + 2]!); };

  for (const real of lot.buildings) {
    // Barrel tiles are thousands of curves; from the street their color is enough.
    const plain = (f: Finish): Finish => { if (f.material !== 'siding') return f; const c = f.color ?? kinds.siding!.color!; lapped.add(c); return { material: 'paint', color: c }; };
    const b = {
      ...real,
      roofs: real.roofs.map((r) => (r.finish.material === 'roof-tile' ? { ...r, finish: { ...r.finish, material: 'shingles' } } : r)),
      levels: real.levels.map((l) => ({ ...l, walls: Object.fromEntries(Object.entries(l.walls).map(([id, w]) => [id, { ...w, left: plain(w.left), right: plain(w.right), openings: w.openings.map((o) => (o.shutters ? { ...o, shutters: false } : o)) }])) })),
    };
    const world = new Matrix4().makeRotationY(b.rotation).setPosition(...b.origin);
    const back = world.clone().invert();
    const q = new Vector3();
    b.levels.forEach((level, i) => {
      const built = buildLevel(b, i);
      const s = spaces(level);
      const rooms = s.rooms.filter((_, k) => !s.outdoor[k]);
      const outdoors = (x: number, y: number, z: number) => { q.set(x, y, z).applyMatrix4(back); const at: Vec2 = [q.x, q.z]; return !rooms.some((r) => contains(r.polygon, at)); };
      take(built.outside, 0.004, true);
      take(built.roof, 0.012, true);
      take(built.parts, 0.014, false, outdoors);
      block(built.collider);
      // Doors stand closed.
      const sink = new MeshSink();
      for (const [id, w] of Object.entries(level.walls)) {
        if (s.inside.has(`${id}left`) === s.inside.has(`${id}right`)) continue;
        const [p, e] = [level.nodes[w.a]!, level.nodes[w.b]!];
        const frame = world.clone().multiply(new Matrix4().makeRotationY(-Math.atan2(e[1] - p[1], e[0] - p[0])).setPosition(p[0], level.elevation, p[1]));
        for (const o of real.levels[i]!.walls[id]!.openings) if (o.shutters) sink.within(frame, () => {
          const wide = o.width / 2;
          const z = (s.inside.has(`${id}left`) ? 1 : -1) * (w.thickness / 2 + 0.035);
          for (const x of [o.offset - wide / 2 - 0.09, o.offset + o.width + wide / 2 + 0.09]) box(sink, o.finishes.shutter ?? { material: 'door-paint' }, [x, o.sill + o.height / 2, z], [wide, o.height, 0.04], 0);
        });
        for (const o of w.openings) if (o.kind === 'door') sink.within(frame, () => {
          const clear = /glass|french|slider/.test(o.style);
          const f: Finish = o.finishes.leaf ?? { material: 'trim-paint' };
          const face = (finish: Finish, inset: number, z: number) => {
            const [x0, x1, y0, y1] = [o.offset + inset, o.offset + o.width - inset, inset ? inset + 0.1 : 0, o.height - inset];
            sink.quad(finish, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
            sink.quad(finish, [[x1, y0, -z], [x0, y0, -z], [x0, y1, -z], [x1, y1, -z]], [0, 0, -1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
          };
          face(f, 0, 0.02);
          if (clear) face({ material: 'glass' }, 0.13, 0.03);
          // Shut doors stop people too.
          const [x0, x1] = [o.offset, o.offset + o.width];
          for (const v of [[x0, 0], [x1, 0], [x1, o.height], [x0, 0], [x1, o.height], [x0, o.height]] as Vec2[]) { q.set(v[0], v[1], 0).applyMatrix4(frame); solid.push(q.x, q.y, q.z); }
        });
      }
      take(sink, 0);
      for (const o of Object.values(level.objects)) {
        const spec = ITEMS[o.item];
        if (!spec?.kit || !SEEN.has(o.item)) continue;
        const place = world.clone().multiply(new Matrix4().makeTranslation(0, level.elevation, 0)).multiply(new Matrix4().compose(new Vector3(...o.position), new Quaternion().setFromEuler(new Euler(0, o.rotation, 0)), new Vector3(1, 1, 1)));
        q.set(0, 0, 0).applyMatrix4(place);
        if (!outdoors(q.x, q.y, q.z)) continue;
        const kit = new Kit();
        const finishes = Object.fromEntries((spec.parts ?? []).map((x) => [x.slot, o.finishes?.[x.slot] ?? x.finish]));
        FURNITURE[spec.kit]!(kit, finishes, { ...spec.params, ...o.params });
        const total = [...kit.sink.buckets.values()].reduce((t, x) => t + x.index.length / 3, 0);
        const sink = new MeshSink();
        sink.within(place, () => {
          for (const x of kit.sink.buckets.values()) {
            const green = x.finish.material === 'foliage' || /leaf|leaves/.test(x.finish.material);
            // Simple pieces whole; rich ones as blocks, their leaves as one round bush.
            if (total < 1300 || o.item === 'fountain' || x.finish.material === 'water') { const y = sink.bucket(x.finish); const from = y.position.length / 3; for (let k = 0; k < x.position.length; k += 3) sink.vertex(y, [x.position[k]!, x.position[k + 1]!, x.position[k + 2]!], [x.normal[k]!, x.normal[k + 1]!, x.normal[k + 2]!], [0, 0]); for (const k of x.index) y.index.push(from + k); }
            else if (green) {
              const [lo, hi] = [[9, 9, 9], [-9, -9, -9]];
              x.position.forEach((v, k) => { lo[k % 3] = Math.min(lo[k % 3]!, v); hi[k % 3] = Math.max(hi[k % 3]!, v); });
              const ball = new IcosahedronGeometry(1, 1);
              ball.applyMatrix4(new Matrix4().makeScale((hi[0]! - lo[0]!) / 2, (hi[1]! - lo[1]!) / 2, (hi[2]! - lo[2]!) / 2).setPosition((lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2));
              sink.geometry(x.finish, ball);
            }
          }
          if (total >= 1300 && o.item !== 'fountain') for (const q of kit.stands) sink.within(q.matrix, () => box(sink, q.finish, [0, 0, 0], q.size, 0));
        });
        take(sink, 0.0012);
      }
    });
  }
  const site = buildSite(lot);
  take(site.sink, 0.012);
  block(site.collider);
  return { position: new Float32Array(position), normal: new Float32Array(normal), color: new Float32Array(color), solid: new Float32Array(solid) };
}

/** The color of a finish on its own, as light sees it. */
export function hue(f: Finish): [number, number, number] {
  tint.set(f.color ?? kinds[f.material]?.color ?? '#b9b3a8');
  return [tint.r, tint.g, tint.b];
}
function area(p: number[], u: number, v: number, w: number): number {
  const [ax, ay, az] = [p[v]! - p[u]!, p[v + 1]! - p[u + 1]!, p[v + 2]! - p[u + 2]!];
  const [bx, by, bz] = [p[w]! - p[u]!, p[w + 1]! - p[u + 1]!, p[w + 2]! - p[u + 2]!];
  return Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
}
const hash = (a: number, b: number, c: number): number => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
