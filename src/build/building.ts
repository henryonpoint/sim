import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three/webgpu';
import type { Building, Finish, Level, Opening, RoomFinish, Stair, Vec2 } from '../model/types';
import { covered, HALF, isOpen, outlineOf, roofed, spaces } from '../model/outdoors';
import { contains, footprints, segmentDistance, type DetectedRoom, roomHas } from '../model/rooms';
import { dot, outlineWalls, sub, wallJoints, type WallOutline } from '../model/walls';
import { buildArch, buildDoor, buildWindow, fixedPanes, type MovingPart } from './openings';
import { BASEBOARD, CROWN } from './profiles';
import { MeshSink } from './sink';
import { above as fillAbove, curveOf, riseOf } from './arch';
import { arcade, colonnade, railing, runsOf, type Edge } from './edges';
import { buildRoof, flatRoof, leanRoof, slabRoof } from './roof';
import { isLap, skin } from './skin';
import { around, box, sweep } from './solids';
import { SHAFT } from '../model/elevators';
import { buildShaft, shaftFrame } from './elevator';
import { buildGuard, buildStair, stairFrame } from './stairs';

type V3 = [number, number, number];

/** What lighting and movement need to know about a finished room. */
export interface RoomVolume {
  name: string;
  min: V3;
  max: V3;
  polygon: Vec2[];
  holes: Vec2[][];
}

/** One floor as lighting sees it, in world coordinates. */
export interface Storey { y0: number; y1: number; outline: Vec2[][]; rooms: RoomVolume[] }

export interface Portal {
  center: V3;
  /** Unit normal pointing outdoors. */
  normal: V3;
  width: number;
  height: number;
  door: string | null;
}

/** An opening, or a flight of stairs, that joins two spaces. World coordinates; `a` and `b` are its ends on the plan. */
export interface Link { a: Vec2; b: Vec2; y0: number; y1: number; thickness: number; door: string | null; clear: boolean; stairs: boolean }

/** One floor of a building, in parts that can be shown or hidden on their own. */
export interface BuiltLevel {
  id: string;
  /** Inside faces of walls and floors: seen, and seen by light. */
  shell: MeshSink;
  /** Trim, windows and stairs. */
  parts: MeshSink;
  /** The outside skin. Never lights a room. */
  outside: MeshSink;
  ceiling: MeshSink;
  /** Cut tops of the walls, for looking in from above. */
  tops: MeshSink;
  /** Roof standing on this floor. */
  roof: MeshSink;
  /** Simple shapes the player walks into. Not drawn. */
  collider: MeshSink;
  /** Solid walls with true openings, used only to cast shadows. */
  blocker: MeshSink;
  /** The same for ceilings. */
  lid: MeshSink;
  doors: MovingPart[];
  portals: Portal[];
  links: Link[];
  storey: Storey;
}

const SOLID: Finish = { material: 'collider' };
/** How far finished lap siding drops below the floor to cover the framing. */
const SKIRT = 0.3;
const TOP: Finish = { material: 'wall-top' };
const TRIM: Finish = { material: 'trim-paint', color: '#efece4' };

/** Frame for one side of a wall: X along it, Y up, Z out of that face. Origin at mid-wall. */
function sideFrame(o: WallOutline, side: 'left' | 'right', y: number): Matrix4 {
  const d = side === 'right' ? o.dir : ([-o.dir[0], -o.dir[1]] as Vec2);
  const p = side === 'right' ? o.a : o.b;
  return new Matrix4().makeBasis(new Vector3(d[0], 0, d[1]), new Vector3(0, 1, 0), new Vector3(-d[1], 0, d[0])).setPosition(p[0], y, p[1]);
}
const along = (o: WallOutline, side: 'left' | 'right', op: Opening) => (side === 'right' ? op.offset : o.length - op.offset - op.width);
function span(o: WallOutline, side: 'left' | 'right'): [number, number] {
  return side === 'right'
    ? [dot(sub(o.ra, o.a), o.dir), dot(sub(o.rb, o.a), o.dir)]
    : [-dot(sub(o.lb, o.b), o.dir), -dot(sub(o.la, o.b), o.dir)];
}

/** What is left of a triangle outside a rectangle given by its frame and half sizes. */
function outsideOf(tri: Vec2[], cut: Cut): Vec2[][] {
  const out: Vec2[][] = [];
  let rest = tri;
  for (const [nx, nz, d] of cut.planes) {
    const side = (p: Vec2) => p[0] * nx + p[1] * nz - d;
    const split = (keep: 1 | -1) => {
      const r: Vec2[] = [];
      rest.forEach((p, i) => {
        const q = rest[(i + 1) % rest.length]!;
        const [a, b] = [side(p) * keep, side(q) * keep];
        if (a >= 0) r.push(p);
        if (a > 0 !== b > 0 && Math.abs(a - b) > 1e-12) { const t = a / (a - b); r.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      });
      return r;
    };
    const beyond = split(1);
    if (beyond.length > 2) out.push(beyond);
    rest = split(-1);
    if (rest.length < 3) break;
  }
  return out;
}
interface Cut { planes: [number, number, number][] }
const cutFor = (st: Stair): Cut => {
  const [c, s] = [Math.cos(st.rotation), Math.sin(st.rotation)];
  const x: Vec2 = [c, -s];
  const z: Vec2 = [s, c];
  const plane = (n: Vec2, h: number): [number, number, number] => [n[0], n[1], dot(n, st.position) + h];
  return { planes: [plane(x, st.width / 2), plane([-x[0], -x[1]], st.width / 2), plane(z, st.run / 2), plane([-z[0], -z[1]], st.run / 2)] };
};

function flat(s: MeshSink, f: Finish, room: Pick<DetectedRoom, 'polygon' | 'holes'>, y: number, up: boolean, cuts: Cut[] = []): void {
  const outer = room.polygon.map((p) => new Vector2(...p));
  const holes = room.holes.map((h) => h.map((p) => new Vector2(...p)));
  if (ShapeUtils.isClockWise(outer)) outer.reverse();
  for (const h of holes) if (!ShapeUtils.isClockWise(h)) h.reverse();
  const all = [...outer, ...holes.flat()];
  for (const t of ShapeUtils.triangulateShape(outer, holes)) {
    let pieces: Vec2[][] = [t.map((i): Vec2 => [all[i]!.x, all[i]!.y])];
    for (const c of cuts) pieces = pieces.flatMap((p) => outsideOf(p, c));
    for (const piece of pieces) for (let i = 1; i + 1 < piece.length; i++) {
      const tri = [piece[0]!, piece[i]!, piece[i + 1]!];
      const area = (tri[1]![0] - tri[0]![0]) * (tri[2]![1] - tri[0]![1]) - (tri[2]![0] - tri[0]![0]) * (tri[1]![1] - tri[0]![1]);
      if (Math.abs(area) < 1e-9) continue;
      // Counter-clockwise in X/Z faces down in a Y-up world.
      const order = area > 0 === up ? [tri[0]!, tri[2]!, tri[1]!] : tri;
      const p = order.map((q): V3 => [q[0], y, q[1]]) as [V3, V3, V3];
      s.tri(f, p, [0, up ? 1 : -1, 0], p.map((q): Vec2 => [q[0], q[2]]) as [Vec2, Vec2, Vec2]);
    }
  }
}

/** Runs a molding around a room, stopping at the given gaps. */
function runMolding(s: MeshSink, f: Finish, room: DetectedRoom, profile: Vec2[], y: number, gaps: (edge: number) => [number, number][]): void {
  const paths: V3[][] = [];
  let current: V3[] = [];
  let broken = false;
  room.edges.forEach((e, i) => {
    const len = Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]);
    if (len < 1e-6) return;
    const at = (t: number): V3 => [e.from[0] + ((e.to[0] - e.from[0]) * t) / len, y, e.from[1] + ((e.to[1] - e.from[1]) * t) / len];
    if (!current.length || broken === false) current.push(at(0));
    for (const [a, b] of gaps(i).sort((p, q) => p[0] - q[0])) {
      current.push(at(a));
      paths.push(current);
      current = [at(b)];
      broken = true;
    }
    // Later corners are added as the start of the next edge.
    if (broken) current.push(at(len));
  });
  if (!paths.length) return sweep(s, f, profile, current, [0, 1, 0], true);
  // Join the tail to the first run: they are the same stretch of wall.
  const first = paths.shift()!;
  const tail = current.slice(0, -1);
  paths.push([...tail, ...first]);
  for (const p of paths) if (p.length > 1) sweep(s, f, profile, p, [0, 1, 0]);
}

/** The cladding most of the building wears. */
export function mainCladding(b: Building): Finish {
  const count = new Map<string, { f: Finish; n: number }>();
  for (const level of b.levels) {
    const { inside } = spaces(level);
    for (const [id, w] of Object.entries(level.walls)) for (const side of ['left', 'right'] as const) {
      if (inside.has(id + side) || isOpen(w)) continue;
      const key = JSON.stringify(w[side]);
      const c = count.get(key) ?? { f: w[side], n: 0 };
      c.n += Math.hypot(level.nodes[w.a]![0] - level.nodes[w.b]![0], level.nodes[w.a]![1] - level.nodes[w.b]![1]);
      count.set(key, c);
    }
  }
  return [...count.values()].sort((p, q) => q.n - p.n)[0]?.f ?? { material: 'siding' };
}

const PARTS = ['shell', 'parts', 'outside', 'ceiling', 'tops', 'roof', 'collider', 'blocker', 'lid'] as const;

export function buildBuilding(b: Building): BuiltLevel[] {
  const cladding = mainCladding(b);
  return b.levels.map((_, i) => buildLevel(b, i, cladding));
}

/** Everything a floor's picture depends on: itself, the stairs below it, what stands on it, and shared finishes. */
export function levelKey(b: Building, index: number, cladding = mainCladding(b)): string {
  const above = b.levels[index + 1];
  return JSON.stringify([b.origin, b.rotation, b.roofs, b.foundation, cladding, b.elevators, b.levels[index], b.levels[index - 1]?.stairs, above && [above.nodes, Object.values(above.walls).map((w) => [w.a, w.b, w.thickness])], index === b.levels.length - 1]);
}

/** `cladding` is asked for once by whoever builds many floors: finding it looks at every wall of the building. */
export function buildLevel(b: Building, index: number, cladding = mainCladding(b)): BuiltLevel {
  const level = b.levels[index]!;
  const world = new Matrix4().makeRotationY(b.rotation).setPosition(...b.origin);
  const outlines = outlineWalls(level);
  const sinks = Object.fromEntries(PARTS.map((k) => [k, new MeshSink()])) as Record<(typeof PARTS)[number], MeshSink>;
  const top = level.elevation + level.wallHeight;
  const at = (p: Vec2): Vec2 => { const v = new Vector3(p[0], 0, p[1]).applyMatrix4(world); return [v.x, v.z]; };
  const base = b.origin[1];
  const out: BuiltLevel = {
    id: level.id, ...sinks, doors: [], portals: [], links: [],
    storey: { y0: base + level.elevation - (index ? level.slabThickness / 2 : 0.05), y1: base + top + (index === b.levels.length - 1 ? 0.05 : level.slabThickness / 2), outline: indoors(level, outlines).map((o) => o.map(at)), rooms: [] },
  };
  PARTS.reduceRight<() => void>((fn, k) => () => sinks[k].within(world, fn), () => fill(b, index, level, outlines, out, world, cladding))();
  return out;
}

/** The part of a floor that light treats as indoors. */
function indoors(level: Level, outlines: Record<string, WallOutline>): Vec2[][] {
  const s = spaces(level, outlines);
  return outlineOf(level, s.rooms.filter((_, i) => !s.outdoor[i]));
}

function fill(b: Building, index: number, level: Level, outlines: Record<string, WallOutline>, out: BuiltLevel, world: Matrix4, cladding: Finish): void {
  const { shell, parts, outside, ceiling, tops, collider, blocker, lid } = out;
  const space = spaces(level, outlines);
  const { rooms, inside, floored } = space;
  const docOf = (room: DetectedRoom) => level.rooms.find((r) => roomHas(room, r.anchor));
  const y = level.elevation;
  const trim = b.roofs[0]?.trim ?? TRIM;
  const ground = index === 0;

  // Open edges first: columns, arches and railings, each corner post drawn once.
  const posted = new Set<string>();
  const solidAt = new Set(Object.values(level.walls).filter((w) => !isOpen(w)).flatMap((w) => [w.a, w.b]));
  const order = ['arches', 'columns', 'railing', 'open'];
  for (const o of Object.values(outlines).filter((q) => order.includes(q.wall.type)).sort((p, q) => order.indexOf(p.wall.type) - order.indexOf(q.wall.type))) {
    const { wall } = o;
    const half = wall.thickness / 2;
    const H = wall.height ?? level.wallHeight;
    const frame = sideFrame(o, 'right', y);
    const want = (node: string) => { if (wall.type === 'open' || solidAt.has(node) || posted.has(node)) return false; posted.add(node); return true; };
    const edge: Edge = { wall, length: o.length, height: H, ends: [want(wall.a), want(wall.b)] };
    const beside = rooms.find((q) => [...q.edges, ...q.holeEdges.flat()].some((e) => e.wall === o.id));
    fan(outside, (beside && docOf(beside)?.floor) ?? b.foundation, [o.la, o.lb, o.rb, o.ra], y);
    parts.within(frame, () => out.roof.within(frame, () => collider.within(frame, () => {
      if (wall.type === 'columns') colonnade(parts, out.roof, collider, edge);
      if (wall.type === 'arches') arcade(parts, out.roof, collider, edge, half);
      if (wall.type === 'railing') railing(parts, parts, collider, edge);
      box(collider, SOLID, [o.length / 2, -SKIRT / 2, 0], [o.length + 2 * half, SKIRT, 2 * half], 0);
    })));
    for (const side of ['left', 'right'] as const) if (!floored.has(o.id + side)) {
      // The edge of the floor itself.
      const [u0, u1] = span(o, side);
      const [m, w] = [(u0 + u1) / 2, u1 - u0];
      parts.within(sideFrame(o, side, y), () => {
        parts.quad(isLap(cladding) ? trim : cladding, [[u0, -SKIRT, half], [u1, -SKIRT, half], [u1, 0, half], [u0, 0, half]], [0, 0, 1], [[u0, -SKIRT], [u1, -SKIRT], [u1, 0], [u0, 0]]);
        box(parts, trim, [m, -0.03, half + 0.016], [w + 0.03, 0.055, 0.045], 0.01, 0);
        if (ground) box(parts, b.foundation, [m, -SKIRT - 0.45, half - 0.04], [w, 0.92, 0.06], 0.004, 0);
      });
    }
    if (inside.has(o.id + 'left') && inside.has(o.id + 'right')) {
      const wm = world.clone().multiply(frame);
      const [p, q] = [0, o.length].map((x): Vec2 => { const v = new Vector3(x, 0, 0).applyMatrix4(wm); return [v.x, v.z]; }) as [Vec2, Vec2];
      out.links.push({ a: p, b: q, y0: b.origin[1] + y, y1: b.origin[1] + y + H, thickness: wall.thickness, door: null, clear: true, stairs: false });
    }
  }

  // Full walls meet as if nothing low or open touched them, so their faces run on unbroken above a railing.
  const tall = Object.fromEntries(Object.entries(level.walls).filter(([, w]) => w.type !== 'half' && !isOpen(w)));
  const full = Object.keys(tall).length === Object.keys(level.walls).length ? outlines : { ...outlines, ...outlineWalls({ nodes: level.nodes, walls: tall }) };
  for (const o of Object.values(full)) {
    if (order.includes(o.wall.type)) continue;
    const low = o.wall.type === 'half';
    const H = low ? HALF : o.wall.height ?? level.wallHeight;
    const half = o.wall.thickness / 2;
    for (const side of ['left', 'right'] as const) {
      const frame = sideFrame(o, side, y);
      const [u0, u1] = span(o, side);
      const holes = o.wall.openings.map((op): [number, number, number, number] => {
        const a = along(o, side, op);
        return [a, a + op.width, op.sill, low ? H + 1 : op.sill + op.height];
      });
      // Wall filling the corners over round heads.
      const heads = (to: MeshSink, z: number) => { for (const op of o.wall.openings) if (op.top && !low) { const rise = riseOf(op); fillAbove(to, o.wall[side], curveOf(op.width, op.sill + op.height - rise, rise), along(o, side, op), op.sill + op.height, z); } };
      const finish = o.wall[side];
      if (inside.has(o.id + side)) {
        shell.within(frame, () => {
          for (const [a, c, lo, hi] of around(u0, u1, 0, H, holes)) {
            shell.quad(finish, [[a, lo, half], [c, lo, half], [c, hi, half], [a, hi, half]], [0, 0, 1], [[a, lo], [c, lo], [c, hi], [a, hi]]);
          }
          // The same again just behind, reaching past the edges: hairline gaps between pieces show wall, not daylight.
          const back = half - 0.012;
          heads(shell, half);
          heads(shell, back);
          for (const [a, c, lo, hi] of around(u0 - 0.02, u1 + 0.02, -0.02, H + 0.02, holes)) shell.quad(finish, [[a, lo, back], [c, lo, back], [c, hi, back], [a, hi, back]], [0, 0, 1], [[a, lo], [c, lo], [c, hi], [a, hi]]);
        });
      } else {
        outside.within(frame, () => {
          skin(outside, finish, half, u0, u1, floored.has(o.id + side) ? 0 : -SKIRT, H + (low ? 0 : 0.02), holes);
          heads(outside, half);
          heads(outside, half - 0.01);
          // Backing, so no pinhole between boards shows the lit room at night.
          for (const [a, c, lo, hi] of around(u0, u1, -SKIRT, H, holes)) outside.quad(finish, [[a, lo, half - 0.01], [c, lo, half - 0.01], [c, hi, half - 0.01], [a, hi, half - 0.01]], [0, 0, 1], [[a, lo], [c, lo], [c, hi], [a, hi]]);
        });
        parts.within(frame, () => {
          // Corner boards, only where lap siding turns outward.
          if (isLap(finish)) {
            if (u0 < -1e-3) box(parts, trim, [u0 + 0.05, (H - SKIRT) / 2, half + 0.012], [0.1 + 0.046, H + SKIRT + 0.02, 0.024], 0.002, 1);
            if (u1 > o.length + 1e-3) box(parts, trim, [u1 - 0.05, (H - SKIRT) / 2, half + 0.012], [0.1 + 0.046, H + SKIRT + 0.02, 0.024], 0.002, 1);
          }
          if (isLap(finish)) {
            const [m, w] = [(u0 + u1) / 2, u1 - u0 + 0.02];
            // A board under the eaves and one at the foot of the wall finish the siding.
            if (index === b.levels.length - 1 && !low && !holes.some((h) => h[3] > H - 0.3)) box(parts, trim, [m, H - 0.09, half + 0.02], [w, 0.2, 0.034], 0.003, 0);
            if (ground && !floored.has(o.id + side)) { box(parts, trim, [m, -SKIRT + 0.1, half + 0.02], [w, 0.2, 0.034], 0.003, 0); box(parts, trim, [m, -SKIRT + 0.21, half + 0.028], [w + 0.02, 0.024, 0.05], 0.004, 0); }
          }
          // A band where one floor meets the next, with a small drip edge on top.
          if (!ground && !floored.has(o.id + side)) {
            const [m, w] = [(u0 + u1) / 2, u1 - u0 + 0.03];
            box(parts, trim, [m, -0.16, half + 0.014], [w, 0.24, 0.03], 0.003, 0);
            box(parts, trim, [m, -0.03, half + 0.024], [w + 0.02, 0.03, 0.05], 0.004, 0);
          }
          if (ground && !floored.has(o.id + side)) box(parts, b.foundation, [(u0 + u1) / 2, -SKIRT - 0.45, half - 0.04], [u1 - u0, 0.92, 0.06], 0.004, 0);
        });
      }
      if (side === 'right') {
        const doorHoles = o.wall.openings.filter((op) => op.kind !== 'window').map((op): [number, number, number, number] => [op.offset, op.offset + op.width, op.sill, op.sill + op.height]);
        blocker.within(frame, () => {
          // Reaches past the ceiling and floor so no seam lets light through.
          for (const [a, c, lo, hi] of around(-half, o.length + half, -SKIRT, H + (low ? 0 : 0.12), holes)) box(blocker, SOLID, [(a + c) / 2, (lo + hi) / 2, 0], [c - a, hi - lo, o.wall.thickness - 0.012], 0);
          for (const op of o.wall.openings) if (op.top && !low) {
            const rise = riseOf(op);
            const [w, spring, n] = [op.width / 2, op.sill + op.height - rise, 5];
            for (let i = 0; i < n; i++) {
              const [lo, hi] = [spring + (rise * i) / n, spring + (rise * (i + 1)) / n];
              const clear = w * Math.sqrt(1 - ((i + 0.5) / n) ** 2);
              for (const k of [-1, 1]) box(blocker, SOLID, [op.offset + w + (k * (w + clear)) / 2, (lo + hi) / 2, 0], [w - clear, hi - lo, o.wall.thickness - 0.012], 0);
            }
          }
        });
        collider.within(frame, () => {
          for (const [a, c, lo, hi] of around(-half, o.length + half, -SKIRT, H, low ? holes : doorHoles)) box(collider, SOLID, [(a + c) / 2, (lo + hi) / 2, 0], [c - a, hi - lo, o.wall.thickness], 0);
        });
      }
    }
    if (low) {
      parts.within(sideFrame(o, 'right', y), () => { for (const [a, c] of runsOf(o.length, o.wall.openings)) box(parts, o.wall.right.material === 'stucco' || o.wall.right.material === 'stone' ? b.foundation : trim, [(a + c) / 2, H + 0.018, 0], [c - a + 0.05, 0.04, o.wall.thickness + 0.06], 0.008, 0); });
      if (inside.has(o.id + 'left') && inside.has(o.id + 'right')) { const [p, q] = [at2(world, o.a), at2(world, o.b)]; out.links.push({ a: p, b: q, y0: b.origin[1] + y, y1: b.origin[1] + y + level.wallHeight, thickness: o.wall.thickness, door: null, clear: true, stairs: false }); }
      continue;
    }
    fan(tops, TOP, [o.la, o.lb, o.rb, o.ra], y + H + 0.004);

    // Openings face the room; between two rooms, the way the door swings.
    const [r, l] = [inside.has(o.id + 'right'), inside.has(o.id + 'left')];
    const toOutside = r !== l;
    for (const op of o.wall.openings) {
      const face = toOutside ? (r ? 'right' : 'left') : op.swing ?? 'right';
      const m = sideFrame(o, face, y).multiply(new Matrix4().makeTranslation(along(o, face, op), op.sill, 0));
      const between = r && l;
      parts.within(m, () => {
        if (op.kind === 'window') buildWindow(parts, op, o.wall.thickness, between);
        else if (op.kind === 'arch') buildArch(parts, op, o.wall.thickness, between);
        else {
          const flip = { ...op };
          if (face === 'left') flip.hinge = op.hinge === 'end' ? 'start' : 'end';
          out.doors.push(...buildDoor(parts, flip, o.wall.thickness, world.clone().multiply(m), between));
          // Glass that stays put still stops you.
          collider.within(m, () => { for (const [a, c] of fixedPanes(op)) box(collider, SOLID, [(a + c) / 2, op.height / 2, 0], [c - a, op.height, 0.08], 0); });
        }
      });
      const wm = world.clone().multiply(m);
      const ends = [0, op.width].map((x): Vec2 => { const v = new Vector3(x, 0, 0).applyMatrix4(wm); return [v.x, v.z]; }) as [Vec2, Vec2];
      out.links.push({
        a: ends[0], b: ends[1], y0: b.origin[1] + y + op.sill, y1: b.origin[1] + y + op.sill + op.height, thickness: o.wall.thickness,
        door: op.kind === 'door' ? op.id : null, clear: op.kind !== 'door' || !!op.top || ['glass', 'craftsman', 'slider'].includes(op.style), stairs: false,
      });
      if (toOutside) {
        const c = new Vector3(op.width / 2, op.height / 2, 0).applyMatrix4(wm);
        const n = new Vector3(0, 0, -1).transformDirection(wm);
        out.portals.push({ center: c.toArray() as V3, normal: n.toArray() as V3, width: op.width, height: op.height, door: op.kind === 'window' ? null : op.id });
      }
    }
  }

  const joints = wallJoints(level, Object.fromEntries(Object.keys(tall).map((id) => [id, full[id]!])));
  if (full !== outlines) joints.caps.push(...wallJoints(level, outlines).caps.filter((c) => level.walls[c.wall]!.type === 'half'));
  for (const f of joints.fills) fan(tops, TOP, f, y + level.wallHeight + 0.004);
  for (const c of joints.caps) {
    const len = Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1]);
    const o = outlines[c.wall]!;
    if (order.includes(o.wall.type)) continue;
    const H = o.wall.type === 'half' ? HALF : o.wall.height ?? level.wallHeight;
    const f = o.wall[c.side];
    const isIn = inside.has(c.wall + c.side);
    const u: Vec2 = [(c.to[0] - c.from[0]) / len, (c.to[1] - c.from[1]) / len];
    const m = new Matrix4().makeBasis(new Vector3(u[0], 0, u[1]), new Vector3(0, 1, 0), new Vector3(-u[1], 0, u[0])).setPosition(c.from[0], y, c.from[1]);
    const to = isIn ? shell : outside;
    to.within(m, () => {
      if (isIn) to.quad(f, [[0, 0, 0], [len, 0, 0], [len, H, 0], [0, H, 0]], [0, 0, 1], [[0, 0], [len, 0], [len, H], [0, H]]);
      else skin(to, f, 0, 0, len, -SKIRT, H + 0.02, []);
    });
  }

  const own = Object.values(level.stairs ?? {});
  const below = Object.values(index ? (b.levels[index - 1]!.stairs ?? {}) : {});
  const last = index === b.levels.length - 1;
  const lifts = Object.values(b.elevators ?? {});
  const shafts = b.levels.length > 1 ? lifts.map((e) => cutFor({ position: e.position, rotation: e.rotation, width: e.width - SHAFT, run: e.depth - SHAFT, finishes: {} })) : [];
  const up = last ? [] : [...own.map(cutFor), ...shafts];
  const down = index ? [...below.map(cutFor), ...shafts] : [];
  rooms.forEach((room, k) => {
    const f: RoomFinish = docOf(room) ?? {
      anchor: room.center, name: 'Room', floor: { material: 'subfloor' }, ceiling: { material: 'paint', color: '#f4f2ec' },
    };
    if (space.outdoor[k]) {
      flat(outside, f.floor, room, y, true, down);
      flat(collider, SOLID, room, y, true, down);
      if (!covered(level, room, f)) return;
      flat(ceiling, f.ceiling, room, y + level.wallHeight, false, up);
      flat(lid, SOLID, room, y + level.wallHeight + 0.07, true, up);
      return;
    }
    flat(shell, f.floor, room, y, true, down);
    flat(ceiling, f.ceiling, room, y + level.wallHeight, false, up);
    // Backed like the walls, so no hairline gap shows a bright spot.
    flat(ceiling, f.ceiling, room, y + level.wallHeight + 0.012, false, up);
    flat(collider, SOLID, room, y, true, down);
    flat(lid, SOLID, room, y + level.wallHeight + 0.07, true, up);
    flat(blocker, SOLID, room, y - 0.02, true, down);
    const gaps = (i: number): [number, number][] => {
      const e = room.edges[i]!;
      const o = full[e.wall]!;
      const [u0] = span(o, e.side);
      const casing = 0.092;
      const len = Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]);
      if (order.includes(o.wall.type)) return [[0.001, len - 0.001]];
      return o.wall.openings.filter((op) => op.sill < 0.1).map((op) => {
        const a = along(o, e.side, op) - u0;
        return [Math.max(0.001, a - casing), Math.min(len - 0.001, a + op.width + casing)];
      });
    };
    if (f.baseboard) runMolding(parts, f.baseboard, room, BASEBOARD, y, gaps);
    if (f.crown) runMolding(ceiling, f.crown, room, CROWN, y + level.wallHeight, () => []);
    const poly = room.polygon.map((p): Vec2 => { const v = new Vector3(p[0], 0, p[1]).applyMatrix4(world); return [v.x, v.z]; });
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    const lo = b.origin[1] + y;
    out.storey.rooms.push({
      name: f.name, min: [Math.min(...xs), lo, Math.min(...zs)], max: [Math.max(...xs), lo + level.wallHeight, Math.max(...zs)], polygon: poly,
      holes: room.holes.map((h) => h.map((p): Vec2 => { const v = new Vector3(p[0], 0, p[1]).applyMatrix4(world); return [v.x, v.z]; })),
    });
  });

  // Over an open edge the ceilings of both sides meet.
  const roofless = new Set(rooms.flatMap((r, k) => (space.outdoor[k] && !covered(level, r, docOf(r)) ? [...r.edges, ...r.holeEdges.flat()].map((e) => e.wall + e.side) : [])));
  for (const o of Object.values(outlines)) {
    if (!isOpen(o.wall)) continue;
    const sides = (['left', 'right'] as const).filter((s) => floored.has(o.id + s) && !roofless.has(o.id + s));
    if (!sides.length) continue;
    const beside = rooms.find((r) => [...r.edges, ...r.holeEdges.flat()].some((e) => e.wall === o.id && e.side === sides[0]))!;
    const strip = { polygon: [o.la, o.lb, o.rb, o.ra], holes: [] };
    flat(ceiling, docOf(beside)?.ceiling ?? { material: 'paint', color: '#f4f2ec' }, strip, y + level.wallHeight, false, up);
    flat(lid, SOLID, strip, y + level.wallHeight + 0.07, true, up);
  }

  const near = (p: Vec2, l: Record<string, WallOutline>) => Object.values(l).some((o) => segmentDistance(p, o.a, o.b) < o.wall.thickness / 2 + 0.16);
  const spot = (st: Stair, x: number, z: number): Vec2 => { const v = new Vector3(x, 0, z).applyMatrix4(stairFrame(st, 0)); return [v.x, v.z]; };
  /** Flights right above each other: the upper one starts where the hole of the lower one does. */
  const stacked = (p: Stair, q: Stair) => Math.hypot(p.position[0] - q.position[0], p.position[1] - q.position[1]) < 0.6 && Math.cos(p.rotation - q.rotation) > 0.99;
  if (!last) for (const st of own) {
    const rise = b.levels[index + 1]!.elevation - y;
    const foot = new Vector3(st.position[0], 0, st.position[1]).applyMatrix4(world);
    out.links.push({ a: [foot.x, foot.z], b: [foot.x, foot.z], y0: b.origin[1] + y, y1: b.origin[1] + y + rise, thickness: 0, door: null, clear: true, stairs: true });
    const open = (side: number) => !near(spot(st, (side * st.width) / 2, 0), outlines);
    const m = stairFrame(st, y);
    parts.within(m, () => collider.within(m, () => buildStair(parts, collider, st, rise, open(-1), open(1), below.some((q) => stacked(st, q)))));
  }
  for (const st of below) {
    const m = stairFrame(st, y);
    const slab = b.levels[index - 1]!.slabThickness;
    const [w, r] = [st.width / 2, st.run / 2];
    parts.within(m, () => collider.within(m, () => {
      for (const [from, to] of [[[-w, r], [-w, -r]], [[w, r], [w, -r]], [[-w, r], [w, r]]] as [Vec2, Vec2][]) {
        const mid = spot(st, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
        if (from[0] !== to[0] && !last && own.some((q) => stacked(st, q))) continue;
        if (!near(mid, outlines)) buildGuard(parts, collider, st, from, to);
      }
      // The cut edge of the floor.
      const p = st.finishes.riser ?? TRIM;
      for (const [a, c, n] of [[[-w, r], [-w, -r], [1, 0, 0]], [[w, -r], [w, r], [-1, 0, 0]], [[w, r], [-w, r], [0, 0, -1]], [[-w, -r], [w, -r], [0, 0, 1]]] as [Vec2, Vec2, V3][]) {
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        parts.quad(p, [[a[0], -slab, a[1]], [c[0], -slab, c[1]], [c[0], 0, c[1]], [a[0], 0, a[1]]], n, [[0, 0], [len, 0], [len, slab], [0, slab]]);
      }
    }));
  }

  if (shafts.length) for (const e of lifts) {
    const m = shaftFrame(e, y);
    shell.within(m, () => parts.within(m, () => collider.within(m, () => blocker.within(m, () => buildShaft(out, e, index, level.wallHeight, last ? level.wallHeight : b.levels[index + 1]!.elevation - y)))));
  }

  // Roofs: the main one on top, and one of its own where the floor above is smaller.
  const plans = roofed(level, space);
  const roof = b.roofs.find((r) => !r.low);
  const top = y + level.wallHeight;
  if (last) { if (roof) for (const p of plans) buildRoof(out.roof, collider, roof, p, top, cladding); } else {
    const above = footprints(b.levels[index + 1]!);
    const own = b.roofs.find((r) => r.low);
    // Stairs come up through whatever covers this floor.
    const lay = (s: MeshSink, f: Finish, q: Vec2[], h: number, face: boolean) => flat(s, f, { polygon: q, holes: [] }, h, face, up);
    for (const p of plans) {
      // Nothing to cover where the floor above stands on all of it.
      const bare = p.some((q, i) => { const n = p[(i + 1) % p.length]!; return [0, 0.25, 0.5, 0.75].some((t) => { const m: Vec2 = [q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]; return !above.some((a) => contains(a, m) || a.some((c, j) => segmentDistance(m, c, a[(j + 1) % a.length]!) < 0.08)); }); });
      if (own?.type === 'slab' && bare) slabRoof(out.roof, collider, own, p, top, lay);
      else if (own?.type === 'shed' && bare) leanRoof(out.roof, collider, own, p, above, top, cladding);
      else flatRoof(out.roof, collider, p, top, cladding, trim, above, lay);
    }
  }
  // Seen only where a floor reaches past the one below it.
  if (!ground) for (const p of footprints(level, outlines)) flat(outside, roof?.soffit ?? TRIM, { polygon: p, holes: [] }, y - b.levels[index - 1]!.slabThickness + 0.012, false, down);
}

const at2 = (m: Matrix4, p: Vec2): Vec2 => { const v = new Vector3(p[0], 0, p[1]).applyMatrix4(m); return [v.x, v.z]; };

/** A flat shape facing up, from corners in either order. */
function fan(s: MeshSink, f: Finish, pts: Vec2[], y: number): void {
  const c: Vec2 = [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    const area = (p[0] - c[0]) * (q[1] - c[1]) - (q[0] - c[0]) * (p[1] - c[1]);
    if (Math.abs(area) < 1e-9) return;
    const [a, b] = area > 0 ? [q, p] : [p, q];
    s.tri(f, [[c[0], y, c[1]], [a[0], y, a[1]], [b[0], y, b[1]]], [0, 1, 0], [c, a, b]);
  });
}
