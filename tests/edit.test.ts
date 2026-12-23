import { describe, expect, it } from 'vitest';
import { History } from '../src/edit/history';
import { addLevel, addOpening, addRoom, addWall, editLevel, fitOpening, moveNode, moveWall, removeWall, wallLength } from '../src/edit/plan';
import { loadLot, validateLot } from '../src/model/lot';
import { detectRooms, footprints, signedArea } from '../src/model/rooms';
import cottage from '../src/content/cottage.json';
import type { Building, Level, LotDoc, Vec2 } from '../src/model/types';

const empty = (): Level => ({ id: 'l', elevation: 0, wallHeight: 2.75, slabThickness: 0.3, nodes: {}, walls: {}, rooms: [], objects: {} });
const house = (l: Level): Building => ({ id: 'b', name: '', style: '', origin: [0, 0.45, 0], rotation: 0, levels: [l], roofs: [], foundation: { material: 'concrete' } });
const window_ = { kind: 'window' as const, style: 'double-hung', width: 1, height: 1.4, sill: 0.8, finishes: {} };
const lot = (b: Building) => ({ ...(cottage as unknown as LotDoc), buildings: [b] });
const sound = (b: Building) => expect(validateLot(lot(b))).toEqual([]);

function box(): Building {
  const b = house(empty());
  editLevel(b, 0, (l) => addRoom(l, [0, 0], [8, 6]));
  return b;
}
const wallNear = (l: Level, p: Vec2) => Object.entries(l.walls).find(([, w]) => { const a = l.nodes[w.a]!; const b = l.nodes[w.b]!; return Math.hypot((a[0] + b[0]) / 2 - p[0], (a[1] + b[1]) / 2 - p[1]) < 0.3; })![0];

describe('drawing walls', () => {
  it('makes a room from a rectangle, with a floor, inside paint and outside siding', () => {
    const b = box();
    const l = b.levels[0]!;
    expect(Object.keys(l.walls)).toHaveLength(4);
    expect(l.rooms).toHaveLength(1);
    const sides = Object.values(l.walls).flatMap((w) => [w.left.material, w.right.material]).sort();
    expect(sides).toEqual([...Array(4).fill('paint'), ...Array(4).fill('siding')]);
    expect(Math.abs(signedArea(footprints(l)[0]!))).toBeCloseTo(8.165 * 6.165, 6);
    sound(b);
  });

  it('splits walls it meets, keeps the old room and names the new one', () => {
    const b = box();
    b.levels[0]!.rooms[0]!.name = 'Studio';
    editLevel(b, 0, (l) => addWall(l, [5, 0], [5, 6]));
    const l = b.levels[0]!;
    expect(Object.keys(l.walls)).toHaveLength(7);
    expect(l.rooms.map((r) => r.name)).toContain('Studio');
    expect(new Set(l.rooms.map((r) => r.name)).size).toBe(2);
    const mid = l.walls[wallNear(l, [5, 3])]!;
    expect([mid.type, mid.left.material, mid.right.material]).toEqual(['interior', 'paint', 'paint']);
    sound(b);
  });

  it('splits walls it crosses, both ways', () => {
    const b = box();
    editLevel(b, 0, (l) => addWall(l, [5, 0], [5, 6]));
    editLevel(b, 0, (l) => addWall(l, [0, 3], [8, 3]));
    expect(detectRooms(b.levels[0]!)).toHaveLength(4);
    sound(b);
  });

  it('puts the plan back as it was when a dividing wall is removed', () => {
    const b = box();
    const area = detectRooms(b.levels[0]!)[0]!.area;
    editLevel(b, 0, (l) => addWall(l, [5, 0], [5, 6]));
    const l = b.levels[0]!;
    editLevel(b, 0, (x) => removeWall(x, wallNear(l, [5, 3])));
    expect(Object.keys(b.levels[0]!.walls)).toHaveLength(4);
    expect(b.levels[0]!.rooms).toHaveLength(1);
    expect(detectRooms(b.levels[0]!)[0]!.area).toBeCloseTo(area, 6);
  });

  it('adds an L-shaped wing as one outline', () => {
    const b = box();
    editLevel(b, 0, (l) => addRoom(l, [8, 0], [12, 4]));
    expect(detectRooms(b.levels[0]!)).toHaveLength(2);
    expect(footprints(b.levels[0]!)).toHaveLength(1);
    sound(b);
  });
});

describe('moving things', () => {
  it('keeps windows where they stand when a corner moves', () => {
    const b = box();
    const l = b.levels[0]!;
    const id = wallNear(l, [4, 0]);
    addOpening(l, id, 3, window_);
    const at = () => { const w = b.levels[0]!.walls[id]!; const a = b.levels[0]!.nodes[w.a]!; const c = b.levels[0]!.nodes[w.b]!; const len = wallLength(b.levels[0]!, w); const m = (w.openings[0]!.offset + 0.5) / len; return a[0] + (c[0] - a[0]) * m; };
    const x = at();
    const corner = Object.keys(l.nodes).find((n) => l.nodes[n]![0] === 0 && l.nodes[n]![1] === 0)!;
    editLevel(b, 0, (m) => moveNode(m, corner, [-2, 0]));
    expect(at()).toBeCloseTo(x, 6);
    sound(b);
  });

  it('slides a wall and stretches its neighbors', () => {
    const b = box();
    const id = wallNear(b.levels[0]!, [4, 0]);
    editLevel(b, 0, (l) => moveWall(l, id, 1));
    expect([5, 7].some((d) => Math.abs(detectRooms(b.levels[0]!)[0]!.area - 7.835 * (d - 0.165)) < 1e-6)).toBe(true);
    sound(b);
  });

  it('leaves a clean jog when only part of a straight wall moves', () => {
    const b = box();
    editLevel(b, 0, (l) => addWall(l, [5, 0], [5, 6]));
    const id = wallNear(b.levels[0]!, [2.5, 0]);
    editLevel(b, 0, (l) => moveWall(l, id, 0.8));
    expect(detectRooms(b.levels[0]!)).toHaveLength(2);
    sound(b);
  });

  it('merges a corner dropped on another', () => {
    const b = box();
    const l = b.levels[0]!;
    const n = (x: number, y: number) => Object.keys(l.nodes).find((k) => l.nodes[k]![0] === x && l.nodes[k]![1] === y)!;
    editLevel(b, 0, (m) => moveNode(m, n(0, 0), [0, 6]));
    expect(Object.keys(b.levels[0]!.walls)).toHaveLength(3);
    sound(b);
  });
});

describe('openings', () => {
  it('finds the nearest free space and refuses when there is none', () => {
    const b = box();
    const l = b.levels[0]!;
    const id = wallNear(l, [4, 0]);
    for (let i = 0; i < 20; i++) addOpening(l, id, 4, window_);
    const w = l.walls[id]!;
    expect(w.openings.length).toBeGreaterThan(4);
    expect(w.openings.length).toBeLessThan(8);
    expect(fitOpening(l, w, 4, 1)).toBeNull();
    sound(b);
  });
});

describe('floors and history', () => {
  it('adds a floor over the outside walls only', () => {
    const b = box();
    editLevel(b, 0, (l) => addWall(l, [5, 0], [5, 6]));
    const up = addLevel(b);
    expect(Object.keys(up.walls)).toHaveLength(4);
    expect(up.elevation).toBeCloseTo(3.05);
    expect(up.rooms).toHaveLength(1);
    sound(b);
  });

  it('undoes and redoes exactly, through random edits', () => {
    const h = new History<LotDoc>(lot(box()));
    const states = [JSON.stringify(h.doc)];
    let s = 7;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const p = (): Vec2 => [Math.round(r() * 24) / 2 - 2, Math.round(r() * 20) / 2 - 2];
    for (let i = 0; i < 120; i++) {
      const did = h.edit('random', (d) => {
        const b = d.buildings[0]!;
        const l = b.levels[0]!;
        const walls = Object.keys(l.walls);
        const pick = walls[Math.floor(r() * walls.length)]!;
        const k = r();
        const nodes = Object.keys(l.nodes);
        if (k < 0.4) { const a = p(); const c = p(); return editLevel(b, 0, (x) => addWall(x, a, r() < 0.5 ? [a[0], c[1]] : [c[0], a[1]])) ? undefined : false; }
        if (k < 0.55 && walls.length > 6) editLevel(b, 0, (x) => removeWall(x, pick));
        else if (k < 0.7) editLevel(b, 0, (x) => moveWall(x, pick, r() - 0.5));
        else if (k < 0.85) { const t = p(); const n = nodes[Math.floor(r() * nodes.length)]!; editLevel(b, 0, (x) => moveNode(x, n, t)); }
        else editLevel(b, 0, (x) => { addOpening(x, pick, r() * 5, window_); });
      });
      if (did) { expect(validateLot(h.doc), `edit ${i}`).toEqual([]); states.push(JSON.stringify(h.doc)); }
    }
    expect(states.length).toBeGreaterThan(80);
    const sorted = (t: string) => { const v = (x: unknown): unknown => (Array.isArray(x) ? x.map(v) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([m], [n]) => (m < n ? -1 : 1)).map(([k, y]) => [k, v(y)])) : x); return JSON.stringify(v(JSON.parse(t))); };
    for (let i = states.length - 2; i >= 0; i--) { h.undo(); expect(sorted(JSON.stringify(h.doc))).toBe(sorted(states[i]!)); }
    while (h.redo());
    expect(sorted(JSON.stringify(h.doc))).toBe(sorted(states[states.length - 1]!));
  }, 60000);
});

describe('finishes follow the building', () => {
  const house = () => { const b = structuredClone(loadLot(cottage)).buildings[0]!; return b; };
  const outside = (l: Level) => { const i = new Set(detectRooms(l).flatMap((r) => r.edges).map((e) => e.wall + e.side)); return Object.entries(l.walls).flatMap(([id, w]) => (['left', 'right'] as const).filter((s) => !i.has(id + s)).map((s) => w[s])); };
  it('gives an addition the same siding as the house', () => {
    const b = house();
    editLevel(b, 0, (l) => addRoom(l, [3, -2.4], [7, 1.2]));
    for (const f of outside(b.levels[0]!)) expect(f).toEqual({ material: 'siding', color: '#6fa3a6' });
  });
  it('leaves a brick wall indoors and paint outdoors alone', () => {
    const b = house();
    const l = b.levels[0]!;
    l.walls.north!.right = { material: 'brick', color: '#a4573f' };
    l.walls.north!.left = { material: 'paint', color: '#ffffff' };
    editLevel(b, 0, (x) => addRoom(x, [3, -2.4], [7, 1.2]));
    editLevel(b, 0, (x) => addWall(x, [0, -2.4], [0, 2.4]) !== undefined);
    const all = Object.values(l.walls).flatMap((w) => [w.left, w.right]);
    expect(all.filter((f) => f.material === 'brick').length).toBeGreaterThanOrEqual(1);
    expect(all.filter((f) => f.color === '#ffffff').length).toBeGreaterThanOrEqual(1);
  });
  it('copies the look of the floor below', () => {
    const b = house();
    const top = addLevel(b);
    expect(new Set(outside(top).map((f) => f.color))).toEqual(new Set(['#6fa3a6']));
  });
});

it('a door takes the place of a window in its way', () => {
  const b = box();
  const [id] = Object.keys(b.levels[0]!.walls) as [string];
  editLevel(b, 0, (l) => addOpening(l, id, 2, window_) !== null);
  editLevel(b, 0, (l) => addOpening(l, id, 2.2, { kind: 'arch', style: 'cased', width: 1.4, height: 2.2, sill: 0, finishes: {} }) !== null);
  expect(b.levels[0]!.walls[id]!.openings.map((o) => o.kind)).toEqual(['arch']);
});
