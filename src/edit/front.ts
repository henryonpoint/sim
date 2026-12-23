import { contains, footprints } from '../model/rooms';
import { doorSteps } from '../model/steps';
import type { LotDoc, Vec2 } from '../model/types';

/** Gives a new house a walk to the street and low planting along its front, unless the lot has its own. */
export function dressFront(lot: LotDoc): void {
  const b = lot.buildings[0];
  const ground = b?.levels[0];
  if (!b || !ground) return;
  const [c, s] = [Math.cos(b.rotation), Math.sin(b.rotation)];
  const world = (p: Vec2): Vec2 => [b.origin[0] + p[0] * c + p[1] * s, b.origin[2] - p[0] * s + p[1] * c];
  const street = lot.size[1] / 2;
  const houses = footprints(ground).map((o) => o.map(world));
  const steps = doorSteps(b).map((st) => ({ st, at: world(st.position), turn: b.rotation + st.rotation }));
  const front = steps.filter((q) => Math.cos(q.turn) > 0.95).sort((p, q) => q.at[1] - p.at[1])[0];

  if (lot.paths.every((p) => p.auto)) {
    const from = front && front.at[1] + front.st.landing + 0.3 * Math.max(0, Math.round(front.st.height / 0.172) - 1);
    const clear = front && from! < street - 0.5 && !houses.some((h) => { for (let z = from! + 0.1; z < street; z += 0.2) if (contains(h, [front.at[0], z])) return true; return false; });
    lot.paths = clear ? [{ id: 'walk', auto: true, points: [[front.at[0], from!], [front.at[0], street]], width: 1.22, finish: { material: 'concrete', color: '#b5afa3' } }] : [];
  }

  const own = lot.plants.filter((p) => !p.auto);
  if (own.some((p) => p.species === 'holly')) return;
  const doors = steps.map((q) => q.at);
  const things = Object.values(ground.objects).filter((o) => o.position[1] < -0.1).map((o) => world([o.position[0], o.position[2]]));
  // Glass that reaches the floor keeps its view.
  const low: Vec2[] = Object.values(ground.walls).flatMap((w) => {
    const [p, q] = [ground.nodes[w.a]!, ground.nodes[w.b]!];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return w.openings.filter((o) => o.sill < 0.4).map((o): Vec2 => { const t = (o.offset + o.width / 2) / len; return world([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); });
  });
  const hedge: LotDoc['plants'] = [];
  for (const h of houses) h.forEach((p, i) => {
    const q = h[(i + 1) % h.length]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1.2 || Math.abs(q[1] - p[1]) > 0.05 * len) return;
    const mid: Vec2 = [(p[0] + q[0]) / 2, p[1] + 0.2];
    if (contains(h, mid)) return;
    const n = Math.floor((len - 0.6) / 0.92);
    for (let k = 0; k < n && hedge.length < 40; k++) {
      const x = Math.min(p[0], q[0]) + len / 2 + (k - (n - 1) / 2) * 0.92;
      const at: Vec2 = [Math.round(x * 1000) / 1000, Math.round((p[1] + 0.78) * 1000) / 1000];
      if ([...doors, ...low].some((d) => Math.abs(d[0] - at[0]) < 1.25 && Math.abs(d[1] - at[1]) < 2) || things.some((t) => Math.hypot(t[0] - at[0], t[1] - at[1]) < 1.1) || houses.some((o) => contains(o, at))) continue;
      const r = Math.abs(Math.sin(k * 12.9898 + 4.1) * 43758.5453) % 1;
      hedge.push({ species: 'holly', auto: true, position: at, scale: Math.round((0.68 + r * 0.2) * 100) / 100, rotation: Math.round(r * 62) / 10, variant: k % 2 });
    }
  });
  lot.plants = [...own, ...hedge];
}
