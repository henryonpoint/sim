import { describe, expect, it } from 'vitest';
import { outlineWalls, dist } from '../src/model/walls';
import { detectRooms, signedArea } from '../src/model/rooms';
import type { Vec2, Wall } from '../src/model/types';

const paint = { material: 'paint' };
const wall = (a: string, b: string, thickness = 0.2): Wall => ({ a, b, thickness, type: 'interior', left: paint, right: paint, openings: [] });
function loop(points: Vec2[], prefix = 'n', t = 0.2) {
  const nodes: Record<string, Vec2> = {};
  const walls: Record<string, Wall> = {};
  points.forEach((p, i) => {
    nodes[prefix + i] = p;
    walls[prefix + 'w' + i] = wall(prefix + i, prefix + ((i + 1) % points.length), t);
  });
  return { nodes, walls };
}
/** Footprint of all walls, by summing their quads plus the leftover middle of each junction. */
const quad = (o: ReturnType<typeof outlineWalls>[string]) => Math.abs(signedArea([o.la, o.lb, o.rb, o.ra]));

describe('wall corners', () => {
  it('miters a square room exactly', () => {
    const o = outlineWalls(loop([[0, 0], [5, 0], [5, 4], [0, 4]]));
    const total = Object.values(o).reduce((s, w) => s + quad(w), 0);
    expect(total).toBeCloseTo(5.2 * 4.2 - 4.8 * 3.8, 9);
  });

  it('shares corners at odd angles and different thicknesses', () => {
    for (const deg of [25, 40, 67, 90, 111, 135, 160, 179, 200, 275, 330]) {
      const r = (deg * Math.PI) / 180;
      const o = outlineWalls({
        nodes: { c: [0, 0], p: [3, 0], q: [3 * Math.cos(r), 3 * Math.sin(r)] },
        walls: { p: wall('c', 'p', 0.1), q: wall('q', 'c', 0.3) },
      });
      expect(dist(o.p!.ra, o.q!.rb), `${deg}`).toBeLessThan(1e-9 + (deg === 179 ? 1 : 0));
      expect(dist(o.p!.la, o.q!.lb), `${deg}`).toBeLessThan(1e-9 + (deg === 179 ? 1 : 0));
    }
  });

  it('meets three to six walls at one node with no overlap', () => {
    for (let n = 3; n <= 6; n++) {
      const nodes: Record<string, Vec2> = { c: [0, 0] };
      const walls: Record<string, Wall> = {};
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.3;
        nodes['e' + i] = [Math.cos(a) * 4, Math.sin(a) * 4];
        walls['w' + i] = i % 2 ? wall('c', 'e' + i) : wall('e' + i, 'c');
      }
      const o = outlineWalls({ nodes, walls });
      const inner = (i: number, side: 'l' | 'r') => {
        const w = o['w' + i]!;
        return i % 2 ? (side === 'r' ? w.ra : w.la) : side === 'r' ? w.lb : w.rb;
      };
      for (let i = 0; i < n; i++) expect(dist(inner(i, 'r'), inner((i + 1) % n, 'l'))).toBeLessThan(1e-9);
    }
  });

  it('squares off needle-sharp corners', () => {
    const o = outlineWalls({ nodes: { c: [0, 0], p: [5, 0], q: [5, 0.2] }, walls: { p: wall('c', 'p'), q: wall('c', 'q') } });
    for (const w of Object.values(o)) for (const p of [w.la, w.ra]) expect(dist(p, [0, 0])).toBeLessThan(1);
  });
});

describe('room detection', () => {
  it('finds one room, measured to the finished faces, either drawing direction', () => {
    const pts: Vec2[] = [[0, 0], [5, 0], [5, 4], [0, 4]];
    for (const p of [pts, [...pts].reverse()]) {
      const rooms = detectRooms(loop(p));
      expect(rooms).toHaveLength(1);
      expect(rooms[0]!.area).toBeCloseTo(4.8 * 3.8, 9);
      expect(rooms[0]!.center[0]).toBeCloseTo(2.5);
    }
  });

  it('splits when a dividing wall is added, and ignores a wall that stops short', () => {
    const { nodes, walls } = loop([[0, 0], [3, 0], [6, 0], [6, 4], [3, 4], [0, 4]]);
    expect(detectRooms({ nodes, walls })).toHaveLength(1);
    walls.mid = wall('n1', 'n4', 0.1);
    const rooms = detectRooms({ nodes, walls });
    expect(rooms).toHaveLength(2);
    expect(rooms[0]!.area + rooms[1]!.area).toBeCloseTo(2 * 2.85 * 3.8, 9);
    delete walls.mid;
    nodes.stub = [3, 1.5];
    walls.stub = wall('n1', 'stub', 0.1);
    const one = detectRooms({ nodes, walls });
    expect(one).toHaveLength(1);
    expect(one[0]!.area).toBeCloseTo(5.8 * 3.8 - 0.1 * 1.4, 6);
  });

  it('handles L shapes and rooms standing inside rooms', () => {
    const l = detectRooms(loop([[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]]));
    expect(l).toHaveLength(1);
    const outer = loop([[0, 0], [10, 0], [10, 10], [0, 10]], 'o');
    const inner = loop([[4, 4], [6, 4], [6, 6], [4, 6]], 'i');
    const rooms = detectRooms({ nodes: { ...outer.nodes, ...inner.nodes }, walls: { ...outer.walls, ...inner.walls } });
    expect(rooms).toHaveLength(2);
    const big = rooms.find((r) => r.holes.length === 1)!;
    expect(big.area).toBeCloseTo(9.8 * 9.8 - 2.2 * 2.2, 6);
  });
});
