import { describe, expect, it } from 'vitest';
import empty from '../src/content/empty-lot.json';
import { addOpening, addRoom, editLevel, joinAcross, joinDoors, nestle, wallUnder } from '../src/edit/plan';
import { loadLot, validateLot } from '../src/model/lot';
import { detectRooms } from '../src/model/rooms';
import type { Vec2 } from '../src/model/types';

const door = { kind: 'door', style: 'panel', width: 0.86, height: 2.05, sill: 0, finishes: {}, hinge: 'start', swing: 'right' } as never;
/** Two rooms with a gap between them. */
const apart = (gap: number, low = -3) => {
  const lot = loadLot(empty);
  const b = lot.buildings[0]!;
  editLevel(b, 0, (l) => addRoom(l, [-5, -3], [0, 3]));
  editLevel(b, 0, (l) => addRoom(l, [gap, low], [gap + 4, 2]));
  return { lot, b };
};
const doors = (b: ReturnType<typeof apart>['b']) => Object.values(b.levels[0]!.walls).flatMap((w) => w.openings).filter((o) => o.kind === 'door').length;

describe('a door between neighbors', () => {
  it('joins rooms drawn a little apart, from either side', () => {
    for (const gap of [0.1, 0.3, 0.6]) for (const side of [0, gap]) for (const low of [-3, -1.5]) {
      const { lot, b } = apart(gap, low);
      const at: Vec2 = [side, 0.4];
      editLevel(b, 0, (l) => { expect(joinAcross(l, wallUnder(l, at)!.id, at)).toBe(true); const on = wallUnder(l, at)!; addOpening(l, on.id, on.along, door); });
      const rooms = detectRooms(b.levels[0]!);
      expect([gap, side, low, rooms.length]).toEqual([gap, side, low, 2]);
      // The door's wall is shared: both rooms have it as an edge.
      const wall = Object.entries(b.levels[0]!.walls).find(([, w]) => w.openings.length)![0];
      expect(rooms.filter((r) => r.edges.some((e) => e.wall === wall))).toHaveLength(2);
      expect(validateLot(lot)).toEqual([]);
    }
  });
  it('mends homes saved with a door onto the gap', () => {
    const { b } = apart(0.3);
    editLevel(b, 0, (l) => { const on = wallUnder(l, [0, 0.4])!; addOpening(l, on.id, on.along, door); });
    expect(joinDoors(b)).toBe(true);
    expect(doors(b)).toBe(1);
    expect(joinDoors(b)).toBe(false);
  });
  it('leaves outside doors and rooms far apart alone', () => {
    const { b } = apart(1.5);
    editLevel(b, 0, (l) => { const on = wallUnder(l, [0, 0.4])!; expect(joinAcross(l, on.id, [0, 0.4])).toBe(false); addOpening(l, on.id, on.along, door); });
    expect(joinDoors(b)).toBe(false);
  });
  it('pulls a new room onto a wall it nearly touches', () => {
    const { b } = apart(3);
    expect(nestle(b.levels[0]!, [-5, 3.3], [0.2, 6])).toEqual([[-5, 3], [0, 6]]);
  });
});
