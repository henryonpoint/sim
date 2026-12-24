import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three/webgpu';
import { contains, footprints, roomHas, segmentDistance } from '../model/rooms';
import type { Building, Finish, Level, Vec2 } from '../model/types';
import { HALF, isOpen, roofed, spaces, covered } from '../model/outdoors';
import { outlineWalls } from '../model/walls';
import { buildRoof, flatRoof } from './roof';
import { MeshSink } from './sink';
import { around, box } from './solids';

type V3 = [number, number, number];
const TRIM: Finish = { material: 'trim-paint', color: '#efece4' };
/** Windows seen from outside only: with a lamp on behind them after dark, and without. */
export const PANE: Record<'lit' | 'dark', Finish> = { lit: { material: 'glass', color: '#ffd9a0' }, dark: { material: 'glass', color: '#13202a' } };
const FOOT = 0.3;

/** Buildings with more floors than this are only set up in full where the player is. */
export const TALL = 4;

const hash = (a: number, b: number, c: number): number => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };

/** One floor's outside as a few flat shapes, in the building's own frame with the floor at y = 0. */
interface Skin { sink: MeshSink; panes: { p: [V3, V3, V3, V3]; n: V3; at: Vec2 }[] }

function draw(b: Building, index: number, cladding: Finish): Skin {
  const level = b.levels[index]!;
  const outlines = outlineWalls(level);
  const s = spaces(level, outlines);
  const sink = new MeshSink();
  const panes: Skin['panes'] = [];
  const trim = b.roofs[0]?.trim ?? TRIM;
  const last = index === b.levels.length - 1;
  const v = new Vector3();
  for (const o of Object.values(outlines)) {
    const half = o.wall.thickness / 2;
    const H = o.wall.type === 'half' ? HALF : o.wall.height ?? level.wallHeight;
    for (const side of ['left', 'right'] as const) {
      if (s.inside.has(o.id + side)) continue;
      const d: Vec2 = side === 'right' ? o.dir : [-o.dir[0], -o.dir[1]];
      const from = side === 'right' ? o.a : o.b;
      const m = new Matrix4().makeBasis(new Vector3(d[0], 0, d[1]), new Vector3(0, 1, 0), new Vector3(-d[1], 0, d[0])).setPosition(from[0], 0, from[1]);
      const spot = (p: Vec2) => (p[0] - from[0]) * d[0] + (p[1] - from[1]) * d[1];
      const [u0, u1] = side === 'right' ? [spot(o.ra), spot(o.rb)] : [spot(o.lb), spot(o.la)];
      const flat = (f: Finish, a: number, c: number, lo: number, hi: number, z: number) => sink.quad(f, [[a, lo, z], [c, lo, z], [c, hi, z], [a, hi, z]], [0, 0, 1], [[a, lo], [c, lo], [c, hi], [a, hi]]);
      sink.within(m, () => {
        if (o.wall.type === 'railing') {
          const f = o.wall.style === 'glass' ? { material: 'steel' } : o.wall.left;
          flat(f, u0, u1, 0.95, 1.03, 0.025);
          sink.quad(f, [[u0, 1.03, 0.025], [u1, 1.03, 0.025], [u1, 1.03, -0.025], [u0, 1.03, -0.025]], [0, 1, 0], [[u0, 0], [u1, 0], [u1, 0.05], [u0, 0.05]]);
          flat(f, u0, u1, 0, 0.08, 0.025);
          const n = o.wall.style === 'glass' ? 0 : Math.round((u1 - u0) / 0.6);
          for (let i = 0; i <= n && n; i++) { const x = u0 + ((u1 - u0) * i) / n; flat(f, x - 0.03, x + 0.03, 0.08, 0.95, 0.02); }
          if (!s.floored.has(o.id + side)) flat(cladding, u0, u1, -FOOT, 0, half);
          return;
        }
        if (isOpen(o.wall) && o.wall.type !== 'half') {
          if (o.wall.type !== 'open') for (const x of [u0 + 0.13, u1 - 0.13]) box(sink, o.wall.left, [x, H / 2, 0], [0.26, H, 0.26], 0);
          if (!s.floored.has(o.id + side)) flat(cladding, u0, u1, -FOOT, 0, half);
          return;
        }
        const finish = o.wall[side];
        const holes = o.wall.openings.map((op): [number, number, number, number] => { const a = side === 'right' ? op.offset : o.length - op.offset - op.width; return [a, a + op.width, op.sill, Math.min(H, op.sill + op.height)]; });
        const lo = s.floored.has(o.id + side) ? 0 : -FOOT;
        for (const [a, c, y0, y1] of around(u0, u1, lo, H, holes)) flat(finish, a, c, y0, y1, half);
        // The band between two floors.
        if (index && !s.floored.has(o.id + side)) flat(trim, u0, u1, -0.28, -0.02, half + 0.03);
        o.wall.openings.forEach((op, i) => {
          const [a, c, y0, y1] = holes[i]!;
          const frame = op.finishes.frame ?? trim;
          const t = 0.07;
          // The frame lies behind the glass, which stands a little proud of it: two shapes instead of five.
          flat(frame, a, c, y0, y1, half);
          // Wide windows keep a bar in the middle.
          const cuts = c - a > 1.5 ? [a + t, (a + c) / 2 - 0.025, (a + c) / 2 + 0.025, c - t] : [a + t, c - t];
          const mid: Vec2 = [from[0] + (d[0] * (a + c)) / 2, from[1] + (d[1] * (a + c)) / 2];
          for (let k = 0; k < cuts.length; k += 2) {
            const p = ([[cuts[k]!, y0 + t], [cuts[k + 1]!, y0 + t], [cuts[k + 1]!, y1 - t], [cuts[k]!, y1 - t]] as Vec2[]).map((q) => v.set(q[0], q[1], half + 0.025).applyMatrix4(m).toArray() as V3) as [V3, V3, V3, V3];
            panes.push({ p, n: [m.elements[8]!, 0, m.elements[10]!], at: mid });
          }
        });
      });
    }
  }
  const lay = (f: Finish, poly: Vec2[], y: number, up: boolean) => fanOut(sink, f, poly, y, up);
  s.rooms.forEach((r, k) => {
    if (!s.outdoor[k]) return;
    const doc = level.rooms.find((x) => roomHas(r, x.anchor));
    lay(doc?.floor ?? cladding, r.polygon, 0, true);
    if (covered(level, r, doc)) lay(doc?.ceiling ?? trim, r.polygon, level.wallHeight, false);
  });
  const roof = b.roofs.find((r) => !r.low);
  const none = new MeshSink();
  if (last) { if (roof) { const plain = { ...roof, finish: roof.type === 'flat' ? roof.finish : { material: 'membrane', color: roof.finish.color } }; for (const p of roofed(level, s)) buildRoof(sink, none, plain, p, level.wallHeight, cladding); } } else {
    const above = footprints(b.levels[index + 1]!);
    for (const p of roofed(level, s)) if (sticksOut(p, above)) flatRoof(sink, none, p, level.wallHeight, cladding, trim, above);
  }
  // The underside, where a floor reaches past the one below it.
  if (index) { const below = footprints(b.levels[index - 1]!); for (const p of footprints(level, outlines)) if (sticksOut(p, below)) lay(roof?.soffit ?? trim, p, -level.slabThickness + 0.012, false); }
  return { sink, panes };
}

const sticksOut = (p: Vec2[], over: Vec2[][]): boolean => p.some((q, i) => {
  const n = p[(i + 1) % p.length]!;
  return [0, 0.25, 0.5, 0.75].some((t) => { const m: Vec2 = [q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]; return !over.some((a) => contains(a, m) || a.some((c, j) => segmentDistance(m, c, a[(j + 1) % a.length]!) < 0.08)); });
});

/** A flat outline, cut into triangles. */
function fanOut(s: MeshSink, f: Finish, poly: Vec2[], y: number, up: boolean): void {
  for (const t of ShapeUtils.triangulateShape(poly.map((p) => new Vector2(...p)), [])) {
    const [a, c, e] = t.map((i) => poly[i]!) as [Vec2, Vec2, Vec2];
    const area = (c[0] - a[0]) * (e[1] - a[1]) - (e[0] - a[0]) * (c[1] - a[1]);
    const q = area > 0 === up ? [a, e, c] : [a, c, e];
    s.tri(f, q.map((p): V3 => [p[0], y, p[1]]) as [V3, V3, V3], [0, up ? 1 : -1, 0], q as [Vec2, Vec2, Vec2]);
  }
}

/**
 * The outsides of whole floors for a tenth of the triangles. Floors that repeat
 * are worked out once. Used for the towers across the street and for those floors
 * of the open tower nobody is near.
 */
export class LightFloors {
  private readonly made = new Map<string, Skin>();
  private readonly world: Matrix4;
  constructor(private readonly b: Building, private readonly cladding: Finish) { this.world = new Matrix4().makeRotationY(b.rotation).setPosition(...b.origin); }

  /** Adds one floor to `to`, in world coordinates. */
  add(to: MeshSink, index: number): void {
    const { b } = this;
    const level = b.levels[index]!;
    const walls = (l: Level | undefined) => l && [l.nodes, Object.values(l.walls).map((w) => [w.a, w.b, w.thickness, w.type])];
    const key = JSON.stringify([level.nodes, level.walls, level.wallHeight, level.rooms, index > 0, walls(b.levels[index + 1]), walls(b.levels[index - 1])], (k, v) => (k === 'id' ? undefined : v));
    let skin = this.made.get(key);
    if (!skin) this.made.set(key, (skin = draw(b, index, this.cladding)));
    const at = this.world.clone().multiply(new Matrix4().makeTranslation(0, level.elevation, 0));
    to.within(at, () => {
      for (const from of skin.sink.buckets.values()) {
        const into = to.bucket(from.finish);
        const base = into.position.length / 3;
        for (let i = 0; i < from.position.length; i += 3) to.vertex(into, [from.position[i]!, from.position[i + 1]!, from.position[i + 2]!], [from.normal[i]!, from.normal[i + 1]!, from.normal[i + 2]!], [from.uv[(i / 3) * 2]!, from.uv[(i / 3) * 2 + 1]!]);
        for (const i of from.index) into.index.push(base + i);
      }
      const uv: [Vec2, Vec2, Vec2, Vec2] = [[0, 0], [1, 0], [1, 1], [0, 1]];
      // Rooms of several windows are lit together, so the light of a tower comes in patches.
      for (const { p, n, at: q } of skin.panes) to.quad(hash(Math.round(q[0] / 3.5), index, Math.round(q[1] / 3.5)) < 0.42 ? PANE.lit : PANE.dark, p, n, uv);
    });
  }
}
