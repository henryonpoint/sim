import { Euler, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { MeshSink } from '../build/sink';
import { box } from '../build/solids';
import { FURNITURE } from '../catalog/furniture';
import { ITEMS } from '../catalog/items';
import { Kit } from '../catalog/kit';
import { spaces } from '../model/outdoors';
import { contains } from '../model/rooms';
import type { Building, Level } from '../model/types';

/** Things that stand still outside and are worth seeing from a distance. */
const SEEN = new Set(Object.entries(ITEMS).filter(([, s]) => s.kit && (s.category === 'Outside' || s.category === 'Dining' || s.category === 'Shop')).map(([k]) => k));

/** High up, pieces with more triangles than this are drawn as blocks. */
export const FAR = 150;
/** The furniture of a floor's terraces and balconies, as simple as the street needs it. World coordinates. */
export function standing(b: Pick<Building, 'origin' | 'rotation'>, level: Level, s = spaces(level), rich = 1300): MeshSink {
  const sink = new MeshSink();
  const world = new Matrix4().makeRotationY(b.rotation).setPosition(...b.origin);
  const rooms = s.rooms.filter((_, k) => !s.outdoor[k]);
  for (const o of Object.values(level.objects)) {
    const spec = ITEMS[o.item];
    if (!spec?.kit || !SEEN.has(o.item)) continue;
    const place = world.clone().multiply(new Matrix4().makeTranslation(0, level.elevation, 0)).multiply(new Matrix4().compose(new Vector3(...o.position), new Quaternion().setFromEuler(new Euler(0, o.rotation, 0)), new Vector3(1, 1, 1)));
    if (rooms.some((r) => contains(r.polygon, [o.position[0], o.position[2]]))) continue;
    const kit = new Kit();
    kit.text = o.text ?? spec.text ?? '';
    const finishes = Object.fromEntries((spec.parts ?? []).map((x) => [x.slot, o.finishes?.[x.slot] ?? x.finish]));
    FURNITURE[spec.kit]!(kit, finishes, { ...spec.params, ...o.params });
    const total = [...kit.sink.buckets.values()].reduce((t, x) => t + x.index.length / 3, 0);
    sink.within(place, () => {
      for (const x of kit.sink.buckets.values()) {
        const green = x.finish.material === 'foliage' || /leaf|leaves/.test(x.finish.material);
        // Simple pieces whole; rich ones as blocks, their leaves as one round bush.
        if (total < rich || o.item === 'fountain' || x.finish.material === 'water') { const y = sink.bucket(x.finish); const from = y.position.length / 3; for (let k = 0; k < x.position.length; k += 3) sink.vertex(y, [x.position[k]!, x.position[k + 1]!, x.position[k + 2]!], [x.normal[k]!, x.normal[k + 1]!, x.normal[k + 2]!], [0, 0]); for (const k of x.index) y.index.push(from + k); }
        else if (green) {
          const [lo, hi] = [[9, 9, 9], [-9, -9, -9]];
          x.position.forEach((v, k) => { lo[k % 3] = Math.min(lo[k % 3]!, v); hi[k % 3] = Math.max(hi[k % 3]!, v); });
          const ball = new IcosahedronGeometry(1, 1);
          ball.applyMatrix4(new Matrix4().makeScale((hi[0]! - lo[0]!) / 2, (hi[1]! - lo[1]!) / 2, (hi[2]! - lo[2]!) / 2).setPosition((lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2));
          sink.geometry(x.finish, ball);
        }
      }
      if (total >= rich && o.item !== 'fountain') for (const q of kit.stands) sink.within(q.matrix, () => box(sink, q.finish, [0, 0, 0], q.size, 0));
    });
  }
  return sink;
}
