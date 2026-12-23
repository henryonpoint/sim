import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import cottage from '../src/content/cottage.json';
import { buildBuilding } from '../src/build/building';
import { MeshSink } from '../src/build/sink';
import { loadLot } from '../src/model/lot';

function backwards(s: MeshSink): Record<string, number> {
  const bad: Record<string, number> = {};
  for (const { finish, geometry } of s.build()) {
    const p = geometry.getAttribute('position');
    const n = geometry.getAttribute('normal');
    const ix = geometry.index!;
    const [a, b, c, m] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < ix.count; i += 3) {
      const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)] as const;
      a.fromBufferAttribute(p, t[0]); b.fromBufferAttribute(p, t[1]); c.fromBufferAttribute(p, t[2]);
      const g = b.sub(a).cross(c.sub(a));
      if (g.length() < 1e-9) continue;
      m.set(0, 0, 0);
      for (const k of t) m.add(new Vector3().fromBufferAttribute(n, k));
      if (g.dot(m) <= 0) bad[finish.material] = (bad[finish.material] ?? 0) + 1;
    }
  }
  return bad;
}

describe('cottage', () => {
  const lot = loadLot(cottage);
  const built = buildBuilding(lot.buildings[0]!);
  it('has every triangle facing outward', () => {
    expect(backwards(built.sink)).toEqual({});
    for (const d of built.doors) expect(backwards(d.sink)).toEqual({});
  });
  it('knows its room, doors and windows', () => {
    expect(built.rooms).toHaveLength(1);
    expect(built.doors).toHaveLength(1);
    expect(built.portals).toHaveLength(4);
    const south = built.portals.filter((p) => p.normal[2] > 0.9);
    expect(south).toHaveLength(3);
  });
  it('round-trips through JSON unchanged', () => {
    expect(loadLot(JSON.parse(JSON.stringify(lot)))).toEqual(lot);
  });
});
