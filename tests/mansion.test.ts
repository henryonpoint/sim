import { expect, it } from 'vitest';
import { buildBuilding, buildLevel, levelKey } from '../src/build/building';
import { addWall, editLevel } from '../src/edit/plan';
import { validateLot } from '../src/model/lot';
import { detectRooms } from '../src/model/rooms';
import { mansion } from './mansion';

const time = <T>(fn: () => T): [T, number] => { const t = performance.now(); const r = fn(); return [r, performance.now() - t]; };

it('a mansion of 54 rooms is sound and quick to edit', () => {
  const lot = mansion();
  const b = lot.buildings[0]!;
  expect(validateLot(lot)).toEqual([]);
  expect(b.levels.map((l) => detectRooms(l).length)).toEqual([18, 18, 18]);
  expect(new Set(b.levels.flatMap((l) => Object.values(l.objects))).size).toBe(162);
  const [built, whole] = time(() => buildBuilding(b));
  expect(built.flatMap((l) => l.storey.rooms).length).toBe(54);
  const keys = b.levels.map((_, i) => levelKey(b, i));
  const [, edit] = time(() => editLevel(b, 1, (l) => addWall(l, [-13.5, 0], [-9, 0])));
  expect(b.levels.map((_, i) => levelKey(b, i) !== keys[i])).toEqual([true, true, false]);
  const [, floor] = time(() => buildLevel(b, 1));
  console.info(`whole house ${whole.toFixed(0)} ms, edit ${edit.toFixed(0)} ms, one floor ${floor.toFixed(0)} ms`);
  expect(edit).toBeLessThan(150);
  expect(floor).toBeLessThan(400);
});
