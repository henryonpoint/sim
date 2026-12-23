import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three/webgpu';
import type { Building, Finish, Level, Opening, RoomFinish, Vec2 } from '../model/types';
import { contains, detectRooms, type DetectedRoom } from '../model/rooms';
import { dot, outlineWalls, sub, type WallOutline } from '../model/walls';
import { buildDoor, buildWindow, type MovingPart } from './openings';
import { BASEBOARD, CROWN } from './profiles';
import { MeshSink } from './sink';
import { around, box, sweep } from './solids';

type V3 = [number, number, number];

/** What lighting and movement need to know about a finished room. */
export interface RoomVolume {
  name: string;
  min: V3;
  max: V3;
  polygon: Vec2[];
}

export interface Portal {
  center: V3;
  /** Unit normal pointing outdoors. */
  normal: V3;
  width: number;
  height: number;
  door: string | null;
}

export interface BuiltBuilding {
  sink: MeshSink;
  /** Simple shapes the player walks into. Not drawn. */
  collider: MeshSink;
  /** Solid walls and roof with true openings, used only to cast shadows. */
  blocker: MeshSink;
  doors: MovingPart[];
  rooms: RoomVolume[];
  portals: Portal[];
}

const SOLID: Finish = { material: 'collider' };
/** How far finished lap siding drops below the floor to cover the framing. */
const SKIRT = 0.3;
const EXPOSURE = 0.127;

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

/** Lap siding as real overlapping boards, so it throws real shadow lines. */
function siding(s: MeshSink, f: Finish, z: number, u0: number, u1: number, y0: number, y1: number, holes: [number, number, number, number][], slope?: (y: number) => [number, number]): void {
  const lap = 0.011;
  const count = Math.ceil((y1 - y0) / EXPOSURE);
  for (let i = 0; i < count; i++) {
    const lo = y0 + i * EXPOSURE;
    const hi = Math.min(y1, lo + EXPOSURE);
    const depth = (y: number) => z + 0.004 + lap * (1 - (y - lo) / EXPOSURE);
    const n: V3 = [0, 0.0862, 0.9963];
    const seed = (i * 0.731) % 1;
    for (const [a, b, c, d] of around(u0, u1, lo, hi, holes)) {
      let [a0, b0, a1, b1] = [a, b, a, b];
      if (slope) {
        const [l0, r0] = slope(c);
        const [l1, r1] = slope(d);
        [a0, b0, a1, b1] = [Math.max(a, l0), Math.min(b, r0), Math.max(a, l1), Math.min(b, r1)];
        if (b0 - a0 < 0.001) continue;
        if (b1 < a1) a1 = b1 = (a1 + b1) / 2;
      }
      s.quad(f, [[a0, c, depth(c)], [b0, c, depth(c)], [b1, d, depth(d)], [a1, d, depth(d)]], n,
        [[a0 + seed * 9, c], [b0 + seed * 9, c], [b1 + seed * 9, d], [a1 + seed * 9, d]]);
      if (c === lo) s.quad(f, [[a0, c, z + 0.003], [b0, c, z + 0.003], [b0, c, depth(c)], [a0, c, depth(c)]], [0, -1, 0], [[a0, 0], [b0, 0], [b0, 0.012], [a0, 0.012]]);
    }
  }
}

function flat(s: MeshSink, f: Finish, room: DetectedRoom, y: number, up: boolean): void {
  const outer = room.polygon.map((p) => new Vector2(...p));
  const holes = room.holes.map((h) => h.map((p) => new Vector2(...p)));
  if (ShapeUtils.isClockWise(outer)) outer.reverse();
  for (const h of holes) if (!ShapeUtils.isClockWise(h)) h.reverse();
  const all = [...outer, ...holes.flat()];
  for (const t of ShapeUtils.triangulateShape(outer, holes)) {
    // Counter-clockwise in X/Z faces down in a Y-up world.
    const order = up ? [t[0]!, t[2]!, t[1]!] : [t[0]!, t[1]!, t[2]!];
    const p = order.map((i): V3 => [all[i]!.x, y, all[i]!.y]) as [V3, V3, V3];
    s.tri(f, p, [0, up ? 1 : -1, 0], p.map((q): Vec2 => [q[0], q[2]]) as [Vec2, Vec2, Vec2]);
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

export function buildBuilding(b: Building): BuiltBuilding {
  const sink = new MeshSink();
  const collider = new MeshSink();
  const blocker = new MeshSink();
  const out: BuiltBuilding = { sink, collider, blocker, doors: [], rooms: [], portals: [] };
  const world = new Matrix4().makeRotationY(b.rotation).setPosition(...b.origin);
  sink.within(world, () => collider.within(world, () => blocker.within(world, () => {
    for (const level of b.levels) buildLevel(b, level, out, world);
    buildRoof(b, sink, collider);
  })));
  return out;
}

function buildLevel(b: Building, level: Level, out: BuiltBuilding, world: Matrix4): void {
  const { sink, collider, blocker } = out;
  const outlines = outlineWalls(level);
  const rooms = detectRooms(level, outlines);
  const inside = new Set(rooms.flatMap((r) => [...r.edges, ...r.holeEdges.flat()].map((e) => e.wall + e.side)));
  const y = level.elevation;

  for (const o of Object.values(outlines)) {
    const H = o.wall.height ?? level.wallHeight;
    const half = o.wall.thickness / 2;
    for (const side of ['left', 'right'] as const) {
      const frame = sideFrame(o, side, y);
      const [u0, u1] = span(o, side);
      const holes = o.wall.openings.map((op): [number, number, number, number] => {
        const a = along(o, side, op);
        return [a, a + op.width, op.sill, op.sill + op.height];
      });
      const finish = o.wall[side];
      sink.within(frame, () => {
        if (inside.has(o.id + side)) {
          for (const [a, c, lo, hi] of around(u0, u1, 0, H, holes)) {
            sink.quad(finish, [[a, lo, half], [c, lo, half], [c, hi, half], [a, hi, half]], [0, 0, 1], [[a, lo], [c, lo], [c, hi], [a, hi]]);
          }
        } else {
          siding(sink, finish, half, u0, u1, -SKIRT, H + 0.02, holes);
          const trim = b.roofs[0]?.trim ?? { material: 'trim-paint' };
          // Corner boards, only where the building turns outward.
          if (u0 < -1e-3) box(sink, trim, [u0 + 0.05, (H - SKIRT) / 2, half + 0.012], [0.1 + 0.046, H + SKIRT + 0.02, 0.024], 0.002, 1);
          if (u1 > o.length + 1e-3) box(sink, trim, [u1 - 0.05, (H - SKIRT) / 2, half + 0.012], [0.1 + 0.046, H + SKIRT + 0.02, 0.024], 0.002, 1);
          box(sink, b.foundation, [(u0 + u1) / 2, -SKIRT - 0.45, half - 0.04], [u1 - u0, 0.92, 0.06], 0.004, 0);
        }
      });
      if (side === 'right') {
        const doorHoles = o.wall.openings.filter((op) => op.kind !== 'window').map((op): [number, number, number, number] => [op.offset, op.offset + op.width, op.sill, op.sill + op.height]);
        blocker.within(frame, () => {
          // Reaches past the ceiling and floor so no seam lets light through.
          for (const [a, c, lo, hi] of around(-half, o.length + half, -SKIRT, H + 0.12, holes)) box(blocker, SOLID, [(a + c) / 2, (lo + hi) / 2, 0], [c - a, hi - lo, o.wall.thickness - 0.012], 0);
        });
        collider.within(frame, () => {
          for (const [a, c, lo, hi] of around(-half, o.length + half, -SKIRT, H, doorHoles)) box(collider, SOLID, [(a + c) / 2, (lo + hi) / 2, 0], [c - a, hi - lo, o.wall.thickness], 0);
        });
      }
    }

    // Openings are built from the inside face when only one side is indoors.
    const face = inside.has(o.id + 'right') ? 'right' : 'left';
    const toOutside = inside.has(o.id + 'right') !== inside.has(o.id + 'left');
    for (const op of o.wall.openings) {
      const m = sideFrame(o, face, y).multiply(new Matrix4().makeTranslation(along(o, face, op), op.sill, 0));
      sink.within(m, () => {
        if (op.kind === 'window') buildWindow(sink, op, o.wall.thickness);
        else if (op.kind === 'door') {
          const flip = { ...op };
          if (face === 'left') flip.hinge = op.hinge === 'end' ? 'start' : 'end';
          out.doors.push(buildDoor(sink, flip, o.wall.thickness, world.clone().multiply(m)));
        }
      });
      if (toOutside) {
        const wm = world.clone().multiply(m);
        const c = new Vector3(op.width / 2, op.height / 2, 0).applyMatrix4(wm);
        const n = new Vector3(0, 0, -1).transformDirection(wm);
        out.portals.push({ center: c.toArray() as V3, normal: n.toArray() as V3, width: op.width, height: op.height, door: op.kind === 'door' ? op.id : null });
      }
    }
  }

  for (const room of rooms) {
    const f: RoomFinish = level.rooms.find((r) => contains(room.polygon, r.anchor)) ?? {
      anchor: room.center, name: 'Room', floor: { material: 'subfloor' }, ceiling: { material: 'paint', color: '#f4f2ec' },
    };
    flat(sink, f.floor, room, y, true);
    flat(sink, f.ceiling, room, y + level.wallHeight, false);
    flat(collider, SOLID, room, y, true);
    flat(blocker, SOLID, room, y + level.wallHeight + 0.02, true);
    flat(blocker, SOLID, room, y - 0.02, true);
    const gaps = (i: number): [number, number][] => {
      const e = room.edges[i]!;
      const o = outlines[e.wall]!;
      const [u0] = span(o, e.side);
      const casing = 0.092;
      return o.wall.openings.filter((op) => op.sill < 0.1).map((op) => {
        const a = along(o, e.side, op) - u0;
        return [a - casing, a + op.width + casing];
      });
    };
    if (f.baseboard) runMolding(sink, f.baseboard, room, BASEBOARD, y, gaps);
    if (f.crown) runMolding(sink, f.crown, room, CROWN, y + level.wallHeight, () => []);
    const xs = room.polygon.map((p) => p[0]);
    const zs = room.polygon.map((p) => p[1]);
    const a = new Vector3(Math.min(...xs), y, Math.min(...zs)).applyMatrix4(world);
    const c = new Vector3(Math.max(...xs), y + level.wallHeight, Math.max(...zs)).applyMatrix4(world);
    out.rooms.push({
      name: f.name,
      min: [Math.min(a.x, c.x), a.y, Math.min(a.z, c.z)],
      max: [Math.max(a.x, c.x), c.y, Math.max(a.z, c.z)],
      polygon: room.polygon.map((p) => { const v = new Vector3(p[0], 0, p[1]).applyMatrix4(world); return [v.x, v.z]; }),
    });
  }
}

/** Gable roof over the building's outline. The full roof system arrives in Phase 2. */
function buildRoof(b: Building, s: MeshSink, collider: MeshSink): void {
  const roof = b.roofs[0];
  const level = b.levels[b.levels.length - 1];
  if (!roof || !level) return;
  const os = Object.values(outlineWalls(level));
  const pts = os.flatMap((o) => [o.la, o.lb, o.ra, o.rb]);
  const x0 = Math.min(...pts.map((p) => p[0]));
  const x1 = Math.max(...pts.map((p) => p[0]));
  const z0 = Math.min(...pts.map((p) => p[1]));
  const z1 = Math.max(...pts.map((p) => p[1]));
  const top = level.elevation + level.wallHeight;
  // Work with the ridge along local X; turn the whole thing for the other direction.
  const turn = roof.ridge === 'x' ? new Matrix4() : new Matrix4().makeRotationY(Math.PI / 2);
  const center = new Matrix4().makeTranslation((x0 + x1) / 2, top, (z0 + z1) / 2).multiply(turn);
  const L = (roof.ridge === 'x' ? x1 - x0 : z1 - z0) / 2;
  const W = (roof.ridge === 'x' ? z1 - z0 : x1 - x0) / 2;
  const { pitch, overhang } = roof;
  const heel = 0.14;
  const ridgeY = W * pitch + heel;
  const thick = 0.045;
  const run = Math.hypot(1, pitch);
  const wallFinish = Object.values(level.walls)[0]!.left;
  const outsideFinish = os.map((o) => o.wall).flatMap((w) => [w.left, w.right]).find((f) => f.material.includes('siding')) ?? wallFinish;

  s.within(center, () => {
    const X = L + overhang;
    for (const side of [1, -1]) {
      s.within(new Matrix4().makeRotationY(side > 0 ? 0 : Math.PI), () => {
        const Z = W + overhang;
        const yAt = (z: number) => ridgeY - z * pitch;
        const n: V3 = [0, 1 / run, pitch / run];
        const len = Z * run;
        const lift = (p: V3, d: number): V3 => [p[0], p[1] + n[1] * d, p[2] + n[2] * d];
        const ridge0: V3 = [-X, ridgeY, 0];
        const ridge1: V3 = [X, ridgeY, 0];
        const eave1: V3 = [X, yAt(Z), Z];
        const eave0: V3 = [-X, yAt(Z), Z];
        // Shingles in real courses, each a thin step.
        const courses = Math.ceil(len / 0.143);
        for (let i = 0; i < courses; i++) {
          const a = i * 0.143;
          const c = Math.min(len + 0.02, a + 0.143);
          const P = (x: number, d: number, up: number): V3 => {
            const z = Z - d / run;
            return lift([x, yAt(z), z], thick + up);
          };
          s.quad(roof.finish, [P(-X - 0.015, a - 0.015 * (i ? 0 : 1), 0.006), P(X + 0.015, a - 0.015 * (i ? 0 : 1), 0.006), P(X + 0.015, c, 0.001), P(-X - 0.015, c, 0.001)], n,
            [[-X, a], [X, a], [X, c], [-X, c]]);
          s.quad(roof.finish, [P(-X - 0.015, a - 0.015 * (i ? 0 : 1), 0), P(X + 0.015, a - 0.015 * (i ? 0 : 1), 0), P(X + 0.015, a - 0.015 * (i ? 0 : 1), 0.006), P(-X - 0.015, a - 0.015 * (i ? 0 : 1), 0.006)],
            [0, -pitch / run, 1 / run], [[-X, a], [X, a], [X, a + 0.006], [-X, a + 0.006]]);
        }
        // Deck seen from below at the eaves.
        s.quad(roof.soffit, [eave0, ridge0, ridge1, eave1], [0, -n[1], -n[2]], [[-X, 0], [-X, len], [X, len], [X, 0]]);
        // Fascia.
        box(s, roof.trim, [0, yAt(Z) - 0.035, Z + 0.011], [2 * X, 0.15, 0.022], 0.002, 0);
        // Exposed rafter tails.
        const tails = Math.round((2 * L) / 0.6096);
        for (let i = 0; i <= tails; i++) {
          const x = -L + (2 * L * i) / tails;
          s.within(new Matrix4().makeTranslation(x, yAt(W + overhang / 2), W + overhang / 2).multiply(new Matrix4().makeRotationX(Math.atan(pitch))), () =>
            box(s, roof.trim, [0, -0.046, 0], [0.04, 0.09, overhang * run + 0.1], 0.003, 2));
        }
      });
    }
    // Gable ends: siding triangle and rake boards.
    for (const side of [1, -1]) {
      s.within(new Matrix4().makeRotationY((side * Math.PI) / 2), () => {
        siding(s, outsideFinish, L, -W, W, 0.02, ridgeY, [], (y) => { const r = Math.min(W, (ridgeY - y) / pitch); return [-r, r]; });
        for (const k of [1, -1]) {
          const len = (W + overhang) * run;
          s.within(new Matrix4().makeTranslation((k * (W + overhang)) / 2, ridgeY - ((W + overhang) * pitch) / 2, L + overhang + 0.011).multiply(new Matrix4().makeRotationZ(-k * Math.atan(pitch))), () =>
            box(s, roof.trim, [0, -0.028, 0], [len + 0.02, 0.15, 0.022], 0.002, 0));
        }
      });
    }
    box(s, roof.finish, [0, ridgeY + thick * run + 0.004, 0], [2 * X + 0.03, 0.012, 0.16], 0.004, 0);
    box(collider, SOLID, [0, 0.1, 0], [2 * L, 0.1, 2 * W], 0);
  });
}
