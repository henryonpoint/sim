import { describe, expect, it } from 'vitest';
import emptyLot from '../src/content/empty-lot.json';
import { MeshSink } from '../src/build/sink';
import { sweep } from '../src/build/solids';
import { buildLevel } from '../src/build/building';
import { addLevel, addOpening, addRoom, editLevel, moveWall, setWall, wallUnder } from '../src/edit/plan';
import { History } from '../src/edit/history';
import { loadLot, validateLot } from '../src/model/lot';
import { canOpen, covered, roofed, spaces } from '../src/model/outdoors';
import { signedArea } from '../src/model/rooms';
import { doorSteps } from '../src/model/steps';
import type { LotDoc, Roof, Vec2, WallType } from '../src/model/types';

const DOOR = { kind: 'door' as const, style: 'panel', width: 0.9, height: 2.05, sill: 0, finishes: {} };
/** A room with a second one in front of it, the front one opened up. */
function porch(type: WallType = 'columns', style?: string): LotDoc {
  const lot = loadLot(emptyLot);
  const b = lot.buildings[0]!;
  editLevel(b, 0, (l) => { addRoom(l, [-4, -4], [4, 2]); addRoom(l, [-4, 2], [4, 5]); });
  editLevel(b, 0, (l) => { const w = wallUnder(l, [1, 2])!; addOpening(l, w.id, w.along, DOOR); });
  for (const p of [[0, 5], [-4, 3.5], [4, 3.5]] as Vec2[]) editLevel(b, 0, (l) => { const w = wallUnder(l, p)!; setWall(l, w.id, type, true); if (style) l.walls[w.id]!.style = style; });
  return lot;
}
const level = (lot: LotDoc) => lot.buildings[0]!.levels[0]!;

describe('porches, terraces and balconies', () => {
  it('a room with open edges counts as outdoors, the one behind it does not', () => {
    const l = level(porch());
    const s = spaces(l);
    expect(s.rooms).toHaveLength(2);
    expect(s.outdoor.filter(Boolean)).toHaveLength(1);
    const k = s.outdoor.indexOf(true);
    expect(covered(l, s.rooms[k]!, undefined)).toBe(true);
    expect(l.rooms.map((r) => r.name)).toContain('Porch');
  });
  it('is open to the sky behind a railing, and the roof leaves it out', () => {
    const l = level(porch('railing'));
    expect(l.rooms.map((r) => r.name)).toContain('Terrace');
    const area = roofed(l).reduce((t, p) => t + Math.abs(signedArea(p)), 0);
    expect(area).toBeGreaterThan(47);
    expect(area).toBeLessThan(52);
  });
  it('gives a ground floor porch one way down, with steps, and none at the door inside', () => {
    const lot = porch();
    const steps = doorSteps(lot.buildings[0]!);
    expect(steps).toHaveLength(1);
    expect(steps[0]!.position[1]).toBeGreaterThan(4.9);
  });
  it('turns back into a room with walls, crown and boards', () => {
    const lot = porch();
    const b = lot.buildings[0]!;
    for (const p of [[0, 5], [-4, 3.5], [4, 3.5]] as Vec2[]) editLevel(b, 0, (l) => { setWall(l, wallUnder(l, p)!.id, 'solid', true); });
    const l = level(lot);
    expect(spaces(l).outdoor.some(Boolean)).toBe(false);
    expect(l.rooms.every((r) => r.baseboard && !/Porch/.test(r.name))).toBe(true);
    expect(validateLot(lot)).toEqual([]);
  });
  it('can be undone in one step', () => {
    const h = new History(loadLot(emptyLot));
    h.edit('room', (d) => { editLevel(d.buildings[0]!, 0, (l) => { addRoom(l, [0, 0], [4, 4]); }); });
    const was = structuredClone(h.doc);
    h.edit('open', (d) => { editLevel(d.buildings[0]!, 0, (l) => { setWall(l, wallUnder(l, [2, 4])!.id, 'arches', true); }); });
    expect(h.doc).not.toEqual(was);
    h.undo();
    expect(h.doc).toEqual(was);
  });
  const kinds: [WallType, string?][] = [['columns', 'round'], ['columns', 'square'], ['columns', 'slim'], ['arches', 'pier'], ['arches', 'round'], ['railing', 'stone'], ['railing', 'iron'], ['railing', 'glass'], ['railing', 'wood'], ['half'], ['open']];
  for (const [t, st] of kinds) for (const roof of ['gable', 'hip', 'flat', 'slab'] as Roof['type'][]) it(`builds ${t} ${st ?? ''} under a ${roof} roof with sound shapes`, () => {
    const lot = porch(t, st);
    const b = lot.buildings[0]!;
    b.roofs[0]!.type = roof;
    const built = buildLevel(b, 0);
    for (const k of ['shell', 'parts', 'outside', 'ceiling', 'roof', 'collider', 'blocker'] as const) for (const { geometry } of built[k].build()) {
      for (const at of ['position', 'normal', 'uv']) { const a = geometry.getAttribute(at); if (a) for (const v of a.array as Float32Array) if (!Number.isFinite(v)) throw new Error(`${k} ${at}`); }
    }
    expect(built.storey.rooms).toHaveLength(1);
  });
  for (const type of ['shed', 'slab'] as const) for (const finish of ['shingles', 'roof-tile', 'metal-roof']) it(`covers a porch beside a taller house with a ${type} roof of ${finish}`, () => {
    const lot = porch();
    const b = lot.buildings[0]!;
    addLevel(b);
    expect(spaces(b.levels[1]!).rooms).toHaveLength(1);
    b.roofs.push({ ...structuredClone(b.roofs[0]!), id: 'low', low: true, type, pitch: 0.3, finish: { material: finish } });
    const g = buildLevel(b, 0).roof.build();
    let reach = -9;
    for (const { geometry } of g) { const p = geometry.getAttribute('position'); for (let i = 0; i < p.count; i++) { reach = Math.max(reach, p.getZ(i)); expect(Number.isFinite(p.getY(i))).toBe(true); } }
    expect(reach).toBeGreaterThan(5.3);
  });

  /* Things a reviewer broke. */
  const heights = (g: { geometry: import('three/webgpu').BufferGeometry }[], x: number, z: number): number[] => g.flatMap(({ geometry }) => {
    const [p, ix] = [geometry.getAttribute('position'), geometry.index!];
    const out: number[] = [];
    for (let t = 0; t < ix.count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => { const v = ix.getX(t + n); return [p.getX(v), p.getY(v), p.getZ(v)] as const; }) as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
      const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
      if (u > -1e-6 && v > -1e-6 && u + v < 1 + 1e-6) out.push(u * a[1] + v * b[1] + (1 - u - v) * c[1]);
    }
    return out;
  });
  it('leaves the way down open under a flat lower roof', () => {
    const lot = loadLot(emptyLot);
    const b = lot.buildings[0]!;
    editLevel(b, 0, (l) => { addRoom(l, [-4, -4], [4, 4]); });
    b.levels[0]!.stairs = { s: { position: [0, 0], rotation: 0, width: 1, run: 3.6, finishes: {} } as never };
    addLevel(b);
    const g = buildLevel(b, 0);
    for (const k of ['roof', 'collider'] as const) expect(heights(g[k].build(), 0.1, 0.13).filter((y) => y > 2.6)).toEqual([]);
    expect(heights(g.collider.build(), 3, 3).some((y) => y > 2.6)).toBe(true);
  });
  for (const t of ['railing', 'open', 'columns', 'half'] as WallType[]) it(`has a ceiling over a ${t} edge between two rooms`, () => {
    const lot = loadLot(emptyLot);
    const b = lot.buildings[0]!;
    editLevel(b, 0, (l) => { addRoom(l, [-4, -3], [0, 3]); addRoom(l, [0, -3], [4, 3]); });
    editLevel(b, 0, (l) => { setWall(l, wallUnder(l, [0, 0])!.id, t, true); if (t === 'columns') l.walls[wallUnder(l, [0, 0])!.id]!.style = 'slim'; });
    const h = level(lot).wallHeight + b.origin[1];
    for (const x of [-0.14, 0, 0.14]) expect(heights(buildLevel(b, 0).ceiling.build(), x, 0.7).map((y) => Math.round((y - h) * 10)), `at ${x}`).toContain(0);
  });
  it('keeps the floor of a porch that is made much bigger', () => {
    const lot = porch();
    const b = lot.buildings[0]!;
    const f = () => level(lot).rooms.find((r) => r.name === 'Porch')!;
    f().floor = { material: 'terracotta', color: '#a86f52' };
    editLevel(b, 0, (l) => { moveWall(l, wallUnder(l, [0, 5])!.id, 5); });
    expect(f().floor.material).toBe('terracotta');
  });
  it('gives a courtyard its own name and floor, and knows its roof cannot open', () => {
    const lot = loadLot(emptyLot);
    const b = lot.buildings[0]!;
    editLevel(b, 0, (l) => { addRoom(l, [-6, -6], [6, 6]); });
    editLevel(b, 0, (l) => { addRoom(l, [-3, -3], [3, 3]); });
    editLevel(b, 0, (l) => { for (const p of [[0, 6], [0, -6], [6, 0], [-6, 0]] as Vec2[]) setWall(l, wallUnder(l, p)!.id, 'arches', true); });
    editLevel(b, 0, (l) => { for (const p of [[0, 3], [0, -3], [3, 0], [-3, 0]] as Vec2[]) setWall(l, wallUnder(l, p)!.id, 'columns', true); });
    const l = level(lot);
    expect(l.rooms.every((r) => /^Porch/.test(r.name) && !r.baseboard)).toBe(true);
    const s = spaces(l);
    expect(s.rooms.map((r, i) => canOpen(l, i, s) === r.holes.length > 0)).toEqual([true, true]);
  });
  it('takes down what hung on a wall or ceiling that is gone', () => {
    const lot = porch('columns');
    const b = lot.buildings[0]!;
    const l = level(lot);
    l.objects.lamp = { item: 'ceiling-light', position: [0, l.wallHeight, 3.5], rotation: 0 };
    l.objects.inside = { item: 'ceiling-light', position: [0, l.wallHeight, -1], rotation: 0 };
    l.objects.art = { item: 'sconce', position: [-4 + l.walls[wallUnder(l, [-4, -1])!.id]!.thickness / 2, 1.5, -1], rotation: Math.PI / 2 };
    editLevel(b, 0, (x) => { x.rooms.find((r) => r.name === 'Porch')!.sky = true; });
    expect(Object.keys(level(lot).objects).sort()).toEqual(['art', 'inside']);
    editLevel(b, 0, (x) => { setWall(x, wallUnder(x, [-4, -1])!.id, 'railing', true); });
    expect(level(lot).objects.art).toBeUndefined();
  });
  it('never leaves a gap over a drop upstairs, and gives a wall its door back', () => {
    const lot = loadLot(emptyLot);
    const b = lot.buildings[0]!;
    editLevel(b, 0, (l) => { addRoom(l, [-4, -4], [4, 4]); });
    addLevel(b);
    for (const i of [0, 1]) editLevel(b, i, (l) => { const w = wallUnder(l, [0, 4])!; l.walls[w.id]!.openings = []; addOpening(l, w.id, w.along, DOOR); });
    for (const i of [0, 1]) editLevel(b, i, (l) => { setWall(l, wallUnder(l, [0, 4])!.id, 'railing', i === 0); });
    const at = (i: number) => { const l = b.levels[i]!; return l.walls[wallUnder(l, [0, 4])!.id]!.openings; };
    expect(at(1)).toEqual([]);
    expect(at(0).map((o) => o.style)).toEqual(['gap']);
    editLevel(b, 0, (l) => { setWall(l, wallUnder(l, [0, 4])!.id, 'solid', true); });
    expect(at(0).map((o) => o.kind)).toEqual(['door']);
  });
  it('runs trim along a path that repeats a point or doubles back', () => {
    const s = new MeshSink();
    sweep(s, { material: 'trim-paint' }, [[0, 0], [0.02, 0], [0.02, 0.1]], [[0, 0, 0], [0, 0, 0], [2, 0, 0], [0.5, 0, 0], [0.5, 0, 3], [0, 0, 0]], [0, 1, 0], true);
    const g = s.build();
    expect(g).toHaveLength(1);
    for (const v of g[0]!.geometry.getAttribute('position').array as Float32Array) expect(Math.abs(v)).toBeLessThan(4);
  });
});
