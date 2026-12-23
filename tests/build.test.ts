import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import cottage from '../src/content/cottage.json';
import { buildBuilding } from '../src/build/building';
import { MeshSink } from '../src/build/sink';
import empty from '../src/content/empty-lot.json';
import { addLevel, addRoom, editLevel } from '../src/edit/plan';
import { drawRoomMap } from '../src/engine/roommap';
import type { Vec2 } from '../src/model/types';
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
    for (const l of built) {
      for (const k of ['shell', 'parts', 'outside', 'ceiling', 'tops', 'roof', 'blocker', 'lid'] as const) expect([k, backwards(l[k])]).toEqual([k, {}]);
      for (const d of l.doors) expect(backwards(d.sink)).toEqual({});
    }
  });
  it('knows its room, doors and windows', () => {
    expect(built[0]!.storey.rooms).toHaveLength(1);
    expect(built[0]!.doors).toHaveLength(1);
    expect(built[0]!.portals).toHaveLength(4);
    const south = built[0]!.portals.filter((p) => p.normal[2] > 0.9);
    expect(south).toHaveLength(3);
  });
  it('round-trips through JSON unchanged', () => {
    expect(loadLot(JSON.parse(JSON.stringify(lot)))).toEqual(lot);
  });
});

describe('a house drawn by hand', () => {
  const make = (rooms: [Vec2, Vec2][], floors = 1, type: 'gable' | 'hip' | 'flat' = 'gable') => {
    const doc = loadLot(empty);
    const b = doc.buildings[0]!;
    b.roofs[0]!.type = type;
    editLevel(b, 0, (l) => { for (const [p, q] of rooms) addRoom(l, p, q); });
    for (let i = 1; i < floors; i++) addLevel(b);
    return b;
  };
  const plans: [string, [Vec2, Vec2][]][] = [
    ['one room', [[[0, 0], [5, 4]]]],
    ['an L', [[[0, 0], [8, 4]], [[0, 4], [4, 9]]]],
    ['a T with a hall', [[[-6, 0], [6, 4]], [[-1.5, 4], [1.5, 9]], [[-6, -3], [0, 0]]]],
    ['a courtyard', [[[0, 0], [12, 3]], [[0, 3], [3, 9]], [[9, 3], [12, 9]], [[0, 9], [12, 12]]]],
  ];
  for (const [name, plan] of plans) for (const type of ['gable', 'hip', 'flat'] as const) for (const floors of [1, 2]) {
    it(`${name}, ${type} roof, ${floors} floor(s), faces outward`, () => {
      const b = make(plan, floors, type);
      if (floors > 1) b.levels[0]!.stairs = { s: { position: [2, 2], rotation: 0, width: 0.95, run: 3, finishes: {} } };
      const built = buildBuilding(b);
      expect(built).toHaveLength(floors);
      for (const l of built) for (const k of ['shell', 'parts', 'outside', 'ceiling', 'tops', 'roof', 'blocker', 'lid'] as const) expect([k, backwards(l[k])]).toEqual([k, {}]);
      expect(built[0]!.storey.rooms.length).toBeGreaterThanOrEqual(plan.length);
      expect(built[floors - 1]!.roof.build().length).toBeGreaterThan(0);
    });
  }
  it('gives every spot on the plan to the right room', () => {
    const b = make(plans[1]![1]);
    const s = buildBuilding(b).map((l) => l.storey);
    const map = drawRoomMap(s.map((l) => ({ y0: l.y0, y1: l.y1, outline: l.outline, rooms: l.rooms.map((r, i) => ({ id: i + 1, polygon: r.polygon })) })));
    const at = (x: number, z: number) => map.data[Math.floor((z - map.origin[1]) / map.cell) * map.width + Math.floor((x - map.origin[0]) / map.cell)];
    expect(at(6, 2)).not.toBe(at(2, 6));
    expect(at(6, 2)).toBeGreaterThan(0);
    expect(at(6, 7)).toBe(0);
    expect(at(-0.3, 2)).toBe(0);
  });
});
