import { ITEMS, middle } from '../catalog/items';
import { covered, isOpen, spaces } from '../model/outdoors';
import { contains, detectRooms, type DetectedRoom, roomHas } from '../model/rooms';
import type { Level, PlacedObject, Vec2, Wall } from '../model/types';

type Spot = Pick<PlacedObject, 'position' | 'rotation'>;
interface Box { at: Vec2; x: Vec2; w: number; d: number; low: number; high: number }

const WALL = 'A wall is in the way';
export const turn = (v: Vec2, a: number): Vec2 => { const [c, s] = [Math.cos(a), Math.sin(a)]; return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c]; };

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
export function blocked(l: Level, item: string, spot: Spot, self: string | null = null, below: Level | null = null): string | null {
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
    if (body && meet(me, { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], x, w: len / 2, d: w.thickness / 2, low: 0, high: l.wallHeight })) return WALL;
    if (spec.over) continue;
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
  if (body) for (const s of Object.values(below?.stairs ?? {})) {
    if (meet(me, { at: s.position, x: turn([1, 0], s.rotation), w: s.width / 2, d: s.run / 2, low: 0, high: 2 })) return 'The stairs come up here';
  }
  return null;
}

/** Whether a flight of stairs would run into furniture, and which piece. */
export function stairsHit(l: Level, s: { position: Vec2; rotation: number; width: number; run: number }, hole = false): string | null {
  const box: Box = { at: s.position, x: turn([1, 0], s.rotation), w: s.width / 2, d: s.run / 2, low: 0, high: hole ? 2 : l.wallHeight };
  for (const o of Object.values(l.objects)) {
    const spec = ITEMS[o.item];
    if (spec?.category && (spec.mount ?? 'floor') === 'floor' && spec.size[1]! > 0.05 && meet(boxOf(o.item, o), box)) return spec.name;
  }
  return null;
}

/** Which piece stands where an elevator's shaft goes, or right before its doors. */
export function shaftHit(l: Level, e: { position: Vec2; rotation: number; width: number; depth: number }): string | null {
  const x = turn([1, 0], e.rotation);
  const front = turn([0, e.depth / 2 + 0.4], e.rotation);
  const shaft: Box = { at: e.position, x, w: e.width / 2, d: e.depth / 2, low: 0, high: l.wallHeight };
  const way: Box = { at: [e.position[0] + front[0], e.position[1] + front[1]], x, w: 0.45, d: 0.4, low: 0, high: 2 };
  for (const o of Object.values(l.objects)) {
    const spec = ITEMS[o.item];
    if (!spec?.category || ((spec.mount ?? 'floor') === 'floor' && spec.size[1]! <= 0.05)) continue;
    const it = boxOf(o.item, o);
    if (meet(it, shaft) || meet(it, way)) return spec.name;
  }
  return null;
}
/** Whether a piece would stand in the shaft or before its doors. */
export const inShaft = (item: string, spot: Spot, e: { position: Vec2; rotation: number; width: number; depth: number }): boolean => !!shaftHit({ objects: { it: { item, ...spot } }, wallHeight: 9 } as unknown as Level, e);

/** Height of whatever a small thing would stand on at this spot. */
export function restOn(l: Level, p: Vec2, self: string | null = null, floor = 0): number {
  let y = floor;
  for (const [id, o] of Object.entries(l.objects)) {
    const s = ITEMS[o.item];
    if (!s?.top || id === self) continue;
    const b = boxOf(o.item, o, 0);
    const v: Vec2 = [p[0] - b.at[0], p[1] - b.at[1]];
    if (Math.abs(v[0] * b.x[0] + v[1] * b.x[1]) < b.w && Math.abs(-v[0] * b.x[1] + v[1] * b.x[0]) < b.d) y = Math.max(y, o.position[1] + s.top);
  }
  return y;
}

/** Small things standing on a piece. They go where it goes. */
export function riders(l: Level, id: string): string[] {
  const o = l.objects[id];
  const s = o && ITEMS[o.item];
  if (!s?.top) return [];
  const b = boxOf(o.item, o, 0);
  return Object.entries(l.objects).filter(([k, r]) => {
    if (k === id || ITEMS[r.item]?.mount !== 'table' || r.position[1] < o.position[1] + 0.01) return false;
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
  if (!base || !/^(Closet|Bathroom|Bedroom|Living room|Dining room|Family room|Room)( \d+)?$/.test(name) || name.replace(/ \d+$/, '') === base || others.some(telling)) return null;
  if (!used.includes(base)) return base;
  for (let i = 2; ; i++) if (!used.includes(`${base} ${i}`)) return `${base} ${i}`;
}

interface Face { id: string; wall: Wall; a: Vec2; x: Vec2; n: Vec2; length: number; along: number; off: number }

/** The wall face a piece rests against: how far along it, and how far its middle is from the center line. */
function faceOf(l: Level, o: PlacedObject, slack = 0.06): Face | null {
  const spec = ITEMS[o.item]!;
  const flat = spec.mount === 'wall';
  // Curtains and their rods hang on the wall though they are listed without a mount.
  if (/^curtain/.test(o.item)) return nearFace(l, o, turn([0, 1], o.rotation));
  if (!flat && !(spec.back && (spec.mount ?? 'floor') === 'floor')) return null;
  const n = turn([0, 1], o.rotation);
  let best: Face | null = null;
  for (const [id, wall] of Object.entries(l.walls)) {
    // Nothing hangs on columns or a railing.
    if (flat && isOpen(wall)) continue;
    const [a, b] = [l.nodes[wall.a]!, l.nodes[wall.b]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const x: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    if (Math.abs(x[0] * n[0] + x[1] * n[1]) > 0.02) continue;
    const v: Vec2 = [o.position[0] - a[0], o.position[2] - a[1]];
    const along = v[0] * x[0] + v[1] * x[1];
    const off = v[0] * n[0] + v[1] * n[1];
    const back = off - wall.thickness / 2 - (flat ? 0 : spec.size[2]! / 2 - (spec.offset?.[1] ?? 0));
    if (along < -0.05 || along > length + 0.05 || back < 0.03 - slack || back > slack) continue;
    if (!best || off < best.off) best = { id, wall, a, x, n, length, along, off };
  }
  return best;
}

/** The closest wall face behind something that hangs a little way off it. */
function nearFace(l: Level, o: PlacedObject, n: Vec2): Face | null {
  let best: Face | null = null;
  for (const [id, wall] of Object.entries(l.walls)) {
    if (isOpen(wall)) continue;
    const [a, b] = [l.nodes[wall.a]!, l.nodes[wall.b]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const x: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    if (Math.abs(x[0] * n[0] + x[1] * n[1]) > 0.02) continue;
    const v: Vec2 = [o.position[0] - a[0], o.position[2] - a[1]];
    const [along, off] = [v[0] * x[0] + v[1] * x[1], v[0] * n[0] + v[1] * n[1]];
    if (along < 0 || along > length || off < 0 || off > wall.thickness / 2 + 0.25) continue;
    if (!best || off < best.off) best = { id, wall, a, x, n, length, along, off };
  }
  return best;
}

/** Tells whether a spot is in a terrace or balcony with no roof. */
function underSky(l: Level): (p: Vec2) => boolean {
  let open: DetectedRoom[] | null = null;
  const find = () => { if (!Object.values(l.walls).some(isOpen)) return []; const s = spaces(l); return s.rooms.filter((r, i) => s.outdoor[i] && !covered(l, r, l.rooms.find((f) => roomHas(r, f.anchor)))); };
  return (p) => (open ??= find()).some((r) => roomHas(r, p));
}

/** After walls or heights change, furniture keeps its place: against its wall, under the ceiling, out of the walls. */
export function follow(before: Level, l: Level, lawn: number | null = null): void {
  const held = new Set<string>();
  const [sky, sky0] = [underSky(l), underSky(before)];
  for (const [id, o] of Object.entries(l.objects)) {
    const spec = ITEMS[o.item];
    const old = before.objects[id];
    if (!spec) continue;
    if (spec.mount === 'ceiling') {
      const at: Vec2 = [o.position[0], o.position[2]];
      // No ceiling, no ceiling lamp.
      if (sky(at) && !sky0(at)) delete l.objects[id]; else o.position[1] = l.wallHeight;
      continue;
    }
    if (spec.mount === 'wall') { const top = middle(o.item)[1] + spec.size[1]! / 2; if (spec.category && before.wallHeight !== l.wallHeight) o.position[1] = Math.max(0, Math.min(o.position[1], l.wallHeight - top - 0.02)); }
    // Something the edit itself put down stays where it was put.
    if (!old || held.has(id) || JSON.stringify(old.position) !== JSON.stringify(o.position) || old.rotation !== o.rotation) continue;
    const was = faceOf(before, old);
    if (!was || (l.walls[was.id] && faceOf(l, o)?.wall.thickness === was.wall.thickness)) continue;
    // A room built against a long wall cuts it into pieces: it stays at the piece it already stands against.
    const now = faceOf(l, o, 0.12);
    if (now && now.n[0] * was.n[0] + now.n[1] * was.n[1] > 0.999 && Math.abs((now.a[0] - was.a[0]) * was.n[0] + (now.a[1] - was.a[1]) * was.n[1]) < 0.01) {
      const by = (now.wall.thickness - was.wall.thickness) / 2;
      for (const k of riders(l, id)) held.add(k);
      carry(l, id, { position: [o.position[0] + now.n[0] * by, o.position[1], o.position[2] + now.n[1] * by], rotation: o.rotation });
      continue;
    }
    const hung = spec.mount === 'wall' || /^curtain/.test(o.item);
    const w = hung && l.walls[was.id] && isOpen(l.walls[was.id]!) ? undefined : l.walls[was.id];
    const [a, b] = w ? [l.nodes[w.a]!, l.nodes[w.b]!] : [null, null];
    if (!w || !a || !b) {
      if (faceOf(l, o)) continue;
      // Its wall is gone. What hung there comes down; what stood there stays standing.
      if (hung) { for (const k of riders(l, id)) l.objects[k]!.position[1] = 0; delete l.objects[id]; }
      continue;
    }
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const x: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const side = Math.sign(-was.n[0] * was.x[1] + was.n[1] * was.x[0]);
    const n: Vec2 = [-x[1] * side, x[0] * side];
    const half = Math.min(spec.size[0]! / 2, length / 2);
    // Measured from the end that stayed put, so a longer wall does not slide its furniture.
    const still = Math.hypot(b[0] - before.nodes[was.wall.b]![0], b[1] - before.nodes[was.wall.b]![1]) < 1e-6 && Math.hypot(a[0] - was.a[0], a[1] - was.a[1]) > 1e-6;
    const along = Math.max(half, Math.min(length - half, still ? length - (was.length - was.along) : was.along));
    const off = was.off + (w.thickness - was.wall.thickness) / 2;
    const to: Spot = { position: [a[0] + x[0] * along + n[0] * off, o.position[1], a[1] + x[1] * along + n[1] * off], rotation: Math.atan2(n[0], n[1]) };
    for (const k of riders(l, id)) held.add(k);
    carry(l, id, to);
  }
  // Anything a wall now runs through steps aside, to the room it was in if it can.
  if (JSON.stringify([before.nodes, before.walls]) === JSON.stringify([l.nodes, l.walls])) return;
  const rooms = detectRooms(l);
  settle(before, l, rooms, lawn);
  for (const [id, o] of Object.entries(l.objects)) {
    if (!before.objects[id] || blocked(l, o.item, o, id) !== WALL || blocked(before, o.item, o, id) === WALL) continue;
    const home = rooms.filter((r) => contains(r.polygon, [o.position[0], o.position[2]]));
    find: for (let r = 0.1; r < 2.5; r += 0.1) for (let k = 0; k < 8; k++) {
      const p: Vec2 = [o.position[0] + Math.cos((k * Math.PI) / 4) * r, o.position[2] + Math.sin((k * Math.PI) / 4) * r];
      if (home.length && !home.some((h) => contains(h.polygon, p))) continue;
      const to: Spot = { position: [p[0], o.position[1], p[1]], rotation: o.rotation };
      if (!blocked(l, o.item, to, id)) { carry(l, id, to); break find; }
    }
  }
}

/** Things whose room came or went get the right ground under them: floor, lawn, or away when there is none. */
function settle(before: Level, l: Level, rooms: DetectedRoom[], lawn: number | null): void {
  const under = (x: Level, r: DetectedRoom[], p: Vec2) => r.some((q) => contains(q.polygon, p) && !q.holes.some((h) => contains(h, p))) || Object.values(x.walls).some((w) => {
    const [a, b] = [x.nodes[w.a]!, x.nodes[w.b]!];
    const d: Vec2 = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1)));
    return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t) <= w.thickness / 2;
  });
  const old = detectRooms(before);
  const carried = new Set<string>();
  for (const id of Object.keys(l.objects)) for (const k of riders(l, id)) carried.add(k);
  for (const [id, o] of Object.entries(l.objects)) {
    const mount = ITEMS[o.item]?.mount ?? 'floor';
    const was = before.objects[id];
    if (!was || mount === 'wall' || carried.has(id) || /^curtain/.test(o.item)) continue;
    const at: Vec2 = [o.position[0], o.position[2]];
    const [had, has] = [under(before, old, [was.position[0], was.position[2]]), under(l, rooms, at)];
    if (had === has) continue;
    // Outlets and the like belong to the wall that went.
    if (!has && !ITEMS[o.item]?.category && was.position[1] > 0.1) { delete l.objects[id]; continue; }
    if (has) { if (mount !== 'ceiling') carry(l, id, { position: [at[0], 0, at[1]], rotation: o.rotation }); continue; }
    if (mount !== 'ceiling' && lawn !== null) { carry(l, id, { position: [at[0], lawn, at[1]], rotation: o.rotation }); continue; }
    // Upstairs, or a lamp whose ceiling went: the nearest room takes it, if there is one close by.
    let home: Spot | null = null;
    for (let r = 0.2; r < 3.2 && !home; r += 0.2) for (let k = 0; k < 12 && !home; k++) {
      const p: Vec2 = [at[0] + Math.cos((k * Math.PI) / 6) * r, at[1] + Math.sin((k * Math.PI) / 6) * r];
      const to: Spot = { position: [p[0], o.position[1], p[1]], rotation: o.rotation };
      if (rooms.some((q) => contains(q.polygon, p)) && !blocked(l, o.item, to, id)) home = to;
    }
    if (home) carry(l, id, home); else { for (const k of riders(l, id)) delete l.objects[k]; delete l.objects[id]; }
  }
}
