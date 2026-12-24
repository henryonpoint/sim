import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/catalog/items';
import { stairSound } from '../src/edit/stairs';
import { loadLot, validateLot } from '../src/model/lot';
import { drawShops, shopsOf } from '../src/town/shops';
import { reachAll } from './walk';
import { facade } from '../src/world/facade';

const seeds = Array.from({ length: 20 }, (_, i) => i);
describe('Main Street', () => {
  it.each(seeds)('shops %i are whole, furnished and have stairs that lead somewhere', (seed) => {
    const { lot, missed, name } = drawShops(seed);
    expect(missed).toEqual([]);
    expect(name).toBeTruthy();
    expect(validateLot(lot)).toEqual([]);
    const text = JSON.stringify(lot);
    expect(text.length).toBeLessThan(140000);
    const b = loadLot(JSON.parse(text)).buildings[0]!;
    for (const s of Object.values(b.levels[0]!.stairs ?? {})) expect(stairSound(b, 0, s)).toBe(true);
    for (const l of b.levels) for (const o of Object.values(l.objects)) expect(ITEMS[o.item], o.item).toBeTruthy();
    const seen = facade(lot).position.length / 9;
    expect(seen).toBeGreaterThan(1000);
    expect(seen).toBeLessThan(12000);
  });
  it('has every kind of shop in ten lots and never the same lot twice in a row', () => {
    for (const from of [0, 7, 23]) expect(new Set(Array.from({ length: 10 }, (_, i) => shopsOf(from + i)).flat()).size).toBe(12);
    for (const s of seeds) { expect(shopsOf(s)).not.toEqual(shopsOf(s + 1)); expect(drawShops(s).name).not.toBe(drawShops(s + 1).name); }
  });
  it.each(seeds)('every room of lot %i can be walked to from the sidewalk', (seed) => expect(reachAll(drawShops(seed).lot)).toEqual([]));
  it('comes out the same every time', () => {
    const shape = (n: number) => drawShops(n).lot.buildings[0]!.levels.map((l) => Object.values(l.objects).map((o) => [o.item, o.position]));
    expect(shape(4)).toEqual(shape(4));
  });
});
