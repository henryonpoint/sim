import { BufferAttribute, Group, Matrix4, Mesh, PlaneGeometry, Vector3, type BufferGeometry, type Material } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildLevel, levelKey, type BuiltLevel, type Portal, type Storey } from '../build/building';
import type { MovingPart } from '../build/openings';
import { MeshSink } from '../build/sink';
import { VIEW_LAYER, blockOnly, inView, type Engine } from '../engine/engine';
import { tone } from '../engine/tone';
import { GlareFilm } from '../engine/glass';
import { Eased, type Usable } from '../live/things';
import type { LotDoc } from '../model/types';
import { OUTDOORS, Sight } from './sight';
import type { Bus } from '../sim/bus';

export interface Door { id: string; key: string; leaves: { group: Group; rough: Group; at: Vector3; closed: Matrix4; angle: number; slide: number; usable: Usable }[]; swing: Eased;
  /** Opened by someone walking up to it, so it closes behind them. */
  auto: boolean; mid: Vector3 }

interface LevelView {
  key: string;
  built: BuiltLevel;
  group: Group;
  /** Hidden when looking into this floor from above. */
  cover: Group;
  tops: Group;
  doors: Door[];
  /** The same floor as plain colored shapes, for measuring bounced light. */
  rough: Group;
  collider: BufferGeometry[];
}

/** Never seen when a room's light is captured, even inside. */
const OUTDOOR = new Set(['shingles', 'roof-tile', 'concrete', 'brass']);

/** The picture of every building on the lot. Rebuilds only the floors an edit touched. */
/** Keeps the triangles of a shape that are larger than a hand. */
function broad(g: BufferGeometry): void {
  const p = g.attributes.position!;
  const from = g.index ? Array.from(g.index.array) : Array.from({ length: p.count }, (_, i) => i);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const keep: number[] = [];
  for (let i = 0; i < from.length; i += 3) {
    a.fromBufferAttribute(p, from[i]!); b.fromBufferAttribute(p, from[i + 1]!).sub(a); c.fromBufferAttribute(p, from[i + 2]!).sub(a);
    if (b.cross(c).length() > 2 * HAND) keep.push(from[i]!, from[i + 1]!, from[i + 2]!);
  }
  g.setIndex(keep);
}
const HAND = 0.015;

export class HouseView {
  levels: LevelView[] = [];
  readonly film = new GlareFilm();
  private cut: number | null = null;
  sight = new Sight([], []);

  constructor(private readonly engine: Engine, private readonly bus: Bus) {}

  /** Returns how many floors had to be rebuilt. */
  sync(lot: LotDoc): number {
    const old = new Map(this.levels.map((l) => [l.key, l]));
    let made = 0;
    this.levels = lot.buildings.flatMap((b) => b.levels.map((_, i) => {
      const key = levelKey(b, i);
      const same = old.get(key);
      if (same) { old.delete(key); return same; }
      made++;
      return this.make(key, buildLevel(b, i));
    }));
    for (const l of old.values()) this.drop(l);
    this.doors = this.levels.flatMap((l) => l.doors);
    this.usables = this.doors.flatMap((d) => d.leaves.map((l) => l.usable));
    if (made || old.size) this.sight = new Sight(this.storeys.flatMap((x) => x.rooms), this.levels.flatMap((l) => l.built.links));
    if (made) {
      const pts = this.storeys.flatMap((s) => s.outline.flat());
      if (pts.length) {
        const xs = pts.map((p) => p[0]);
        const zs = pts.map((p) => p[1]);
        const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
        const top = Math.max(...this.storeys.map((s) => s.y1));
        this.engine.coverSun(lot.size[0] / 2 + 1, lot.size[1] / 2 + 1, Math.max(top + 1, 8));
        this.engine.fitBake([(x0 + x1) / 2, top / 2, (z0 + z1) / 2], Math.hypot(x1 - x0, z1 - z0, top) / 2 + 3);
      }
    }
    this.setCut(this.cut);
    return made;
  }

  get storeys(): Storey[] { return this.levels.map((l) => l.built.storey); }
  get portals(): Portal[] { return this.levels.flatMap((l) => l.built.portals); }
  /** Remade only when floors are. */
  doors: Door[] = [];
  usables: Usable[] = [];
  colliders(): BufferGeometry[] { return this.levels.flatMap((l) => l.collider); }

  /** Takes the roof off and hides everything above one floor. */
  setCut(level: number | null): void {
    this.cut = level;
    this.engine.refreshSun();
    this.levels.forEach((l, i) => {
      l.group.visible = level === null || i <= level;
      l.cover.visible = level === null || i < level;
      l.tops.visible = level === i;
    });
  }
  readonly isOpen = (key: string): boolean => (this.doors.find((d) => d.key === key)?.swing.value ?? 0) > 0.01;

  /** Draws only the doors that can be seen. Their shadows do not depend on it. */
  show(seen: Set<number> | null, eye?: Vector3): void {
    for (const d of this.doors) {
      const ends = this.sight.joins.get(d.key);
      const on = !seen || !ends || seen.has(ends[0]) || seen.has(ends[1]);
      // From across the yard only the door itself is worth drawing, not its handle.
      const near = !eye || eye.distanceTo(d.leaves[0]!.at) < 7;
      for (const leaf of d.leaves) for (const m of leaf.group.children as Mesh[]) {
        if (m.userData.shadow) continue;
        if (on && (near || !m.userData.fitting)) m.layers.enable(VIEW_LAYER); else m.layers.disable(VIEW_LAYER);
      }
    }
  }

  /** While one room's light is measured, floors and doors it cannot see are left out. Returns the way back. */
  isolate(room: number): () => void {
    const near = this.sight.around(room, this.isOpen);
    const hidden: Group[] = [];
    let first = 0;
    for (const l of this.levels) {
      const n = l.built.storey.rooms.length;
      const own = [...near].some((r) => r >= first && r < first + n);
      first += n;
      if (!own) { hidden.push(l.rough); continue; }
      for (const d of l.doors) if (!this.sight.joins.get(d.key)?.some((r) => near.has(r) && r !== OUTDOORS)) hidden.push(...d.leaves.map((x) => x.rough));
    }
    for (const g of hidden) g.visible = false;
    return () => { for (const g of hidden) g.visible = true; };
  }
  get cutting(): boolean { return this.cut !== null; }

  private make(key: string, built: BuiltLevel): LevelView {
    const { engine } = this;
    const group = new Group();
    const cover = new Group();
    const tops = new Group();
    this.dress(group, built.shell, false);
    this.dress(group, built.parts, true);
    this.dress(group, built.outside, false);
    this.dress(cover, built.ceiling, false);
    this.dress(cover, built.roof, true);
    this.dress(tops, built.tops, false);
    const rough = new Group();
    this.block(group, built.blocker, rough);
    this.block(cover, built.lid, rough);
    this.simplify(rough, [built.shell, built.parts, built.ceiling]);
    const doors: Door[] = [];
    for (const part of built.doors) this.addDoor(part, doors, group, rough);
    for (const p of built.portals) group.add(this.filmFor(p));
    group.add(cover, tops);
    group.updateMatrixWorld(true);
    engine.scene.add(group);
    engine.rough.add(rough);
    return { key, built, group, rough, cover, tops, doors, collider: built.collider.build().map((g) => g.geometry) };
  }

  private drop(l: LevelView): void {
    for (const g of [l.group, l.rough]) {
      g.removeFromParent();
      g.traverse((o) => { (o as Mesh).geometry?.dispose(); });
    }
    l.collider.forEach((g) => g.dispose());
  }

  /** Solid shapes for shadows only: light cannot sneak between separate skins. */
  private block(to: Group, sink: MeshSink, rough: Group): void {
    const parts = sink.build().map((g) => g.geometry);
    if (!parts.length) return;
    const m = new Mesh(mergeGeometries(parts), this.engine.materials.shadowOnly());
    m.castShadow = m.userData.shadow = true;
    blockOnly(m);
    to.add(m);
    const again = m.clone();
    blockOnly(again);
    rough.add(again);
  }

  /** All surfaces of a floor as one shape, each in its own flat color. Strips and slivers of trim are left out: they are most of the triangles and none of the light. */
  private simplify(to: Group, sinks: MeshSink[]): void {
    const parts = sinks.flatMap((s) => s.build()).filter((p) => p.finish.material !== 'glass' && !OUTDOOR.has(p.finish.material)).map(({ finish, geometry }) => {
      const c = tone(finish).toArray();
      geometry.deleteAttribute('uv');
      broad(geometry);
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(geometry.attributes.position!.count * 3).map((_, i) => c[i % 3]!), 3));
      return geometry;
    });
    const all = parts.filter((g) => g.index!.count);
    if (!all.length) return;
    const m = new Mesh(mergeGeometries(all), this.engine.roughMaterial);
    m.receiveShadow = true;
    to.add(m);
  }

  private dress(to: Group, sink: MeshSink, cast: boolean): void {
    for (const { finish, geometry } of sink.build()) {
      const glass = finish.material === 'glass';
      const m = new Mesh(geometry, this.engine.materials.get(finish) as Material);
      m.castShadow = cast && !glass;
      m.receiveShadow = !glass;
      inView(m);
      if (glass) m.renderOrder = 5;
      m.userData.fitting = finish.material === 'brass';
      to.add(m);
    }
  }

  private addDoor(part: MovingPart, doors: Door[], to: Group, rough: Group): void {
    const [key] = part.id.split('~') as [string];
    let door = doors.find((d) => d.key === key);
    if (!door) doors.push((door = { id: part.id, key, leaves: [], swing: new Eased(0, 0.45), auto: false, mid: new Vector3() }));
    const own = door;
    const g = new Group();
    const plain = new Group();
    this.dress(g, part.sink, true);
    this.block(g, part.blocker, plain);
    this.simplify(plain, [part.sink]);
    g.matrixAutoUpdate = plain.matrixAutoUpdate = false;
    rough.add(plain);
    own.leaves.push({
      group: g, rough: plain, at: new Vector3().setFromMatrixPosition(part.matrix), closed: part.matrix, angle: part.openAngle, slide: part.slide ?? 0,
      usable: {
        id: part.id, reach: 2.1, box: { matrix: g.matrixWorld, center: part.center, size: part.size },
        prompt: () => (own.swing.target > 0.5 ? 'Close door' : 'Open door'),
        use: (actor) => {
          own.auto = false;
          own.swing.target = own.swing.target > 0.5 ? 0 : 1;
          this.bus.emit('thing:used', { id: own.key, actor, state: { open: own.swing.target } });
        },
      },
    });
    own.mid.set(0, 0, 0);
    for (const l of own.leaves) own.mid.add(new Vector3(...l.usable.box.center).applyMatrix4(l.closed).divideScalar(own.leaves.length));
    this.hang(own);
    to.add(g);
  }

  hang(d: Door): void {
    for (const l of d.leaves) {
      l.group.matrix.copy(l.closed).multiply(l.slide ? new Matrix4().makeTranslation(l.slide * d.swing.smooth, 0, 0) : new Matrix4().makeRotationY(l.angle * d.swing.smooth));
      l.group.matrixWorldNeedsUpdate = true;
      l.group.updateMatrixWorld(true);
      l.rough.matrix.copy(l.group.matrix);
      l.rough.matrixWorldNeedsUpdate = true;
    }
  }

  private filmFor(p: Portal): Mesh {
    const m = new Mesh(new PlaneGeometry(p.width, p.height), p.door ? this.film.door : this.film.window);
    const n = new Vector3(...p.normal);
    m.position.set(...p.center).addScaledVector(n, 0.13);
    m.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n.negate());
    inView(m);
    m.renderOrder = 4;
    return m;
  }
}
