import { expect, it } from 'vitest';
import cottageDoc from '../src/content/cottage.json';
import empty from '../src/content/empty-lot.json';
import { dressFront } from '../src/edit/front';
import { addOpening, addRoom, editLevel } from '../src/edit/plan';
import { loadLot, validateLot } from '../src/model/lot';

it('gives a new house a walk and planting that keep clear of its door', () => {
  const lot = loadLot(empty);
  const b = lot.buildings[0]!;
  editLevel(b, 0, (l) => { addRoom(l, [-4, -3], [4, 3]); });
  dressFront(lot);
  expect(lot.paths).toEqual([]);
  const full = lot.plants.filter((p) => p.auto).length;
  expect(full).toBeGreaterThan(5);
  editLevel(b, 0, (l) => {
    const id = Object.keys(l.walls).find((k) => l.nodes[l.walls[k]!.a]![1] === 3 && l.nodes[l.walls[k]!.b]![1] === 3)!;
    addOpening(l, id, 4, { kind: 'door', style: 'panel', width: 0.9, height: 2.05, sill: 0, finishes: {} });
  });
  dressFront(lot);
  expect(lot.paths.length).toBe(1);
  expect(lot.plants.filter((p) => p.auto).length).toBeLessThan(full);
  expect(validateLot(JSON.parse(JSON.stringify(lot)))).toEqual([]);
  const once = JSON.stringify(lot);
  dressFront(lot);
  expect(JSON.stringify(lot)).toBe(once);
});

it('leaves a yard somebody made alone', () => {
  const lot = loadLot(cottageDoc);
  const before = JSON.stringify([lot.paths, lot.plants]);
  dressFront(lot);
  expect(JSON.stringify([lot.paths, lot.plants])).toBe(before);
});
