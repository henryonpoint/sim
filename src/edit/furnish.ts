import { ITEMS, middle } from '../catalog/items';
import type { Level, PlacedObject, Vec2 } from '../model/types';

type Spot = Pick<PlacedObject, 'position' | 'rotation'>;
interface Box { at: Vec2; x: Vec2; w: number; d: number; low: number; high: number }

const turn = (v: Vec2, a: number): Vec2 => { const [c, s] = [Math.cos(a), Math.sin(a)]; return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c]; };

function boxOf(item: string, s: Spot, trim = 0.02): Box {
  const [w, h, d] = ITEMS[item]!.size as [number, number, number];
  const [x, y, z] = middle(item);
  const o = turn([x, z], s.rotation);
  return { at: [s.position[0] + o[0], s.position[2] + o[1]], x: turn([1, 0], s.rotation), w: Math.max(0.01, w / 2 - trim), d: Math.max(0.01, d / 2 - trim), low: s.position[1] + y - h / 2 + trim, high: s.position[1] + y + h / 2 - trim };
}

function meet(a: Box, b: Box): boolean {
  if (a.high <= b.low || b.high <= a.low) return false;
  const v: Vec2 = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
  const side = (q: Box): Vec2 => [-q.x[1], q.x[0]];
  for (const n of [a.x, side(a), b.x, side(b)]) {
    const reach = (q: Box) => q.w * Math.abs(q.x[0] * n[0] + q.x[1] * n[1]) + q.d * Math.abs(-q.x[1] * n[0] + q.x[0] * n[1]);
    if (Math.abs(v[0] * n[0] + v[1] * n[1]) >= reach(a) + reach(b)) return false;
  }
  return true;
}

/** Why a piece can't stand somewhere, or null when it can. Chairs may tuck under tables and desks. */
export function blocked(l: Level, item: string, spot: Spot, self: string | null = null): string | null {
  const spec = ITEMS[item]!;
  const mount = spec.mount ?? 'floor';
  const me = boxOf(item, spot);
  const tucks = (a: string, b: string) => { const [p, q] = [ITEMS[a]!, ITEMS[b]!]; return !!p.seats && p.size[0]! < 0.8 && !!q.top && !q.seats; };
  const body = mount === 'floor' && (spec.solid || spec.size[1]! > 0.3);
  const bulky = (id: string) => { const s = ITEMS[id]; return !!s?.category && ((s.mount ?? 'floor') === 'floor' ? !!s.solid || s.size[1]! > 0.3 : s.mount === 'wall'); };
  if (body || mount === 'wall') for (const [id, o] of Object.entries(l.objects)) {
    if (id === self || !bulky(o.item) || tucks(item, o.item) || tucks(o.item, item)) continue;
    if (meet(me, boxOf(o.item, o))) return `${ITEMS[o.item]!.name} is in the way`;
  }
  for (const w of Object.values(l.walls)) {
    const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const x: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    if (body && meet(me, { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], x, w: len / 2, d: w.thickness / 2, low: 0, high: l.wallHeight })) return 'A wall is in the way';
    for (const o of w.openings) {
      const m = o.offset + o.width / 2;
      // Doorways need room to walk through. Tall things may not cover a window, and wall pieces cover nothing.
      const deep = o.kind === 'window' ? w.thickness / 2 + 0.06 : w.thickness / 2 + (body ? 0.45 : 0.06);
      if ((body || mount === 'wall') && meet(me, { at: [a[0] + x[0] * m, a[1] + x[1] * m], x, w: o.width / 2, d: deep, low: o.sill + (o.kind === 'window' && body ? 0.25 : 0), high: o.sill + o.height })) return o.kind === 'window' ? 'That would cover a window' : 'That would block the doorway';
    }
  }
  if (body) for (const s of Object.values(l.stairs ?? {})) {
    const x = turn([1, 0], s.rotation);
    if (meet(me, { at: s.position, x, w: s.width / 2, d: s.run / 2, low: 0, high: l.wallHeight })) return 'The stairs are in the way';
    const foot = turn([0, s.run / 2 + 0.3], s.rotation);
    if (meet(me, { at: [s.position[0] + foot[0], s.position[1] + foot[1]], x, w: s.width / 2, d: 0.3, low: 0, high: 2 })) return 'That would block the stairs';
  }
  return null;
}

/** Small things standing on a piece. They go where it goes. */
export function riders(l: Level, id: string): string[] {
  const o = l.objects[id];
  const s = o && ITEMS[o.item];
  if (!s?.top) return [];
  const b = boxOf(o.item, o, 0);
  return Object.entries(l.objects).filter(([k, r]) => {
    if (k === id || ITEMS[r.item]?.mount !== 'table' || r.position[1] < 0.02) return false;
    const v: Vec2 = [r.position[0] - b.at[0], r.position[2] - b.at[1]];
    return r.position[1] < o.position[1] + s.top! + 0.03 && r.position[1] > o.position[1] && Math.abs(v[0] * b.x[0] + v[1] * b.x[1]) <= b.w && Math.abs(-v[0] * b.x[1] + v[1] * b.x[0]) <= b.d;
  }).map(([k]) => k);
}

/** Moves a piece and everything standing on it. */
export function carry(l: Level, id: string, to: Spot): void {
  const o = l.objects[id]!;
  const by = to.rotation - o.rotation;
  for (const k of riders(l, id)) {
    const r = l.objects[k]!;
    const v = turn([r.position[0] - o.position[0], r.position[2] - o.position[2]], by);
    r.position = [to.position[0] + v[0], r.position[1] + to.position[1] - o.position[1], to.position[2] + v[1]];
    r.rotation = Math.atan2(Math.sin(r.rotation + by), Math.cos(r.rotation + by));
  }
  Object.assign(o, to);
}

const TELLS: [RegExp, string][] = [[/^bed-/, 'Bedroom'], [/^(kitchen-|range|fridge|island)/, 'Kitchen'], [/^(toilet|bathtub|vanity)/, 'Bathroom'], [/^(dining-table|round-table)/, 'Dining room'], [/^desk/, 'Study'], [/^(sofa|television)/, 'Living room']];
const telling = (item: string) => TELLS.find(([r]) => r.test(item))?.[1];

/** The first telling piece in a room gives it a name, unless someone named it already. Returns the new name or null. */
export function nameAfter(name: string, item: string, others: string[], used: string[]): string | null {
  const base = telling(item);
  if (!base || !/^(Closet|Bathroom|Bedroom|Living room)( \d+)?$/.test(name) || name.replace(/ \d+$/, '') === base || others.some(telling)) return null;
  if (!used.includes(base)) return base;
  for (let i = 2; ; i++) if (!used.includes(`${base} ${i}`)) return `${base} ${i}`;
}
