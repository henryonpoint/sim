import { describe, expect, it } from 'vitest';
import { blocked, carry, nameAfter, riders } from '../src/edit/furnish';
import { ITEMS } from '../src/catalog/items';
import cottage from '../src/content/cottage.json';
import type { Building, Level, PlacedObject } from '../src/model/types';

const level = (objects: Record<string, PlacedObject> = {}): Level => ({
  id: 'l', elevation: 0, wallHeight: 2.75, slabThickness: 0.3, nodes: { a: [-3, -3], b: [3, -3] }, rooms: [], objects,
  walls: { w: { a: 'a', b: 'b', thickness: 0.14, openings: [{ id: 'd', kind: 'door', style: 'panel', offset: 4, width: 0.9, height: 2.05, sill: 0, finishes: {} }, { id: 'v', kind: 'window', style: 'casement', offset: 1, width: 1, height: 1.2, sill: 0.9, finishes: {} }] } },
}) as unknown as Level;
const at = (x: number, y: number, z: number, rotation = 0) => ({ position: [x, y, z] as [number, number, number], rotation });

describe('where furniture may stand', () => {
  it('keeps solid pieces apart but lets cabinets touch and chairs tuck in', () => {
    const l = level({ t: { item: 'dining-table', ...at(0, 0, 0) }, k: { item: 'kitchen-doors', ...at(0, 0, 3) } });
    expect(blocked(l, 'nightstand', at(0.5, 0, 0.2))).toContain('in the way');
    expect(blocked(l, 'dining-chair', at(0, 0, 0.6, Math.PI))).toBeNull();
    expect(blocked(l, 'kitchen-drawers', at(0.9, 0, 3))).toBeNull();
    expect(blocked(l, 'rug-plain', at(0, 0, 0))).toBeNull();
    expect(blocked(l, 'lamp-floor', at(0, 0, 0))).toContain('in the way');
  });
  it('keeps walls, doorways and windows clear', () => {
    const l = level();
    expect(blocked(l, 'sofa', at(0, 0, -3))).toBe('A wall is in the way');
    expect(blocked(l, 'nightstand', at(1.45, 0, -2.68))).toBe('That would block the doorway');
    expect(blocked(l, 'wardrobe', at(-1.5, 0, -2.6))).toBe('That would cover a window');
    expect(blocked(l, 'kitchen-doors', at(-1.5, 0, -2.6))).toBeNull();
    expect(blocked(l, 'print-tall', at(-1.5, 1.55, -2.92))).toBe('That would cover a window');
    expect(blocked(l, 'print-tall', at(0, 1.55, -2.92))).toBeNull();
  });
  it('finds nothing wrong with the cottage as it comes', () => {
    const b = cottage.buildings[0] as unknown as Building;
    for (const l of b.levels) for (const [id, o] of Object.entries(l.objects)) expect([id, ITEMS[o.item]?.category ? blocked(l, o.item, o, id) : null]).toEqual([id, null]);
  });
  it('keeps the way onto the stairs clear', () => {
    const l = { ...level(), stairs: { s: { position: [0, 0], rotation: 0, width: 1, run: 3, finishes: {} } } } as unknown as Level;
    expect(blocked(l, 'nightstand', at(0, 0, 1))).toBe('The stairs are in the way');
    expect(blocked(l, 'nightstand', at(0, 0, 1.9))).toBe('That would block the stairs');
    expect(blocked(l, 'nightstand', at(0, 0, 2.5))).toBeNull();
  });
  it('names a room after its first telling piece only', () => {
    expect(nameAfter('Living room 2', 'range', ['pouf'], ['Living room', 'Living room 2'])).toBe('Kitchen');
    expect(nameAfter('Living room 2', 'desk', ['bed-queen'], [])).toBeNull();
    expect(nameAfter('Library', 'bed-queen', [], [])).toBeNull();
    expect(nameAfter('Living room', 'bed-queen', [], ['Bedroom'])).toBe('Bedroom 2');
  });
  it('carries what stands on a piece', () => {
    const l = level({ n: { item: 'nightstand', ...at(1, 0, 1) }, v: { item: 'vase-tall', ...at(1.1, 0.521, 1) }, f: { item: 'vase-wide', ...at(2, 0, 1) } });
    expect(riders(l, 'n')).toEqual(['v']);
    carry(l, 'n', at(0, 0, 0, Math.PI / 2));
    expect(l.objects.v!.position.map((x) => +x.toFixed(3))).toEqual([0, 0.521, -0.1]);
  });
});
