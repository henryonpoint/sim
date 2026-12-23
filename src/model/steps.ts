import type { Building, StepsDoc, Vec2 } from './types';
import { detectRooms } from './rooms';
import { isOpen } from './outdoors';
import { add, outlineWalls } from './walls';

/** Steps for every ground-floor door that leads outside, unless the document places its own. */
export function doorSteps(b: Building): StepsDoc[] {
  if (b.steps) return b.steps;
  const level = b.levels[0];
  if (!level) return [];
  const outlines = outlineWalls(level);
  const inside = new Set(detectRooms(level, outlines).flatMap((r) => [...r.edges, ...r.holeEdges.flat()]).map((e) => e.wall + e.side));
  const out: StepsDoc[] = [];
  for (const o of Object.values(outlines)) {
    const [l, r] = [inside.has(o.id + 'left'), inside.has(o.id + 'right')];
    if (l === r) continue;
    const n: Vec2 = r ? o.left : [-o.left[0], -o.left[1]];
    const edge = isOpen(o.wall);
    for (const op of o.wall.openings) if (op.kind !== 'window') {
      const mid = add(add(o.a, o.dir, op.offset + op.width / 2), n, o.wall.thickness / 2 + 0.005);
      out.push({ id: op.id, position: mid, rotation: Math.atan2(n[0], n[1]), width: edge ? op.width : op.width + 0.74, landing: edge ? 0.3 : 0.95, height: b.origin[1] + level.elevation - 0.02, finish: { material: 'concrete', color: '#aca69a' } });
    }
  }
  return out;
}
