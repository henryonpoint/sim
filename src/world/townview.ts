import { MeshBVH } from 'three-mesh-bvh';
import {
  AdditiveBlending, CanvasTexture, BufferAttribute, BufferGeometry, CircleGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, MeshLambertNodeMaterial, Quaternion, SRGBColorSpace, Vector3, type Material, type PerspectiveCamera,
} from 'three/webgpu';
import { drop, inView, type Engine } from '../engine/engine';
import { isLight } from '../engine/quality';
import t from '../engine/tsl';
import { SITES, STREETS } from '../model/city';
import { frameOf, siteOf, toTown, type Frame, type Plot, type TownDoc } from '../model/town';
import type { Vec2 } from '../model/types';
import type { Look } from '../town/neighborhood';
import { GLOW, pack, SIZES, type Outline, type Yard } from '../town/outline';
import { buildLand, type Land } from './land';
import { buildCrossings, buildStreet, type Paint, type Plate, type Streets, type Tree } from './streets';
import { lightTree, type TreeShape } from './tree';

const { attribute, float, fract, mix, positionLocal, positionWorld, sin, smoothstep, texture, time, uniform, uv, vec3 } = t;

const UP = new Vector3(0, 1, 0);
/** Light trees that stand in for the ones people plant. */
const STAND_IN: Record<string, { kind: TreeShape; scale: number }> = { 'live-oak': { kind: 'round', scale: 1 }, 'crape-myrtle': { kind: 'tall', scale: 0.62 }, holly: { kind: 'bush', scale: 1 } };

interface Front { key: string; look: Look | null; /** Still being drawn. */ waiting: boolean; mesh: Mesh | null; upTo: number[]; yard: Yard | null; frame: Frame;
  /** What is left of it from far away, in town coordinates. */
  far: Pick<Outline, 'position' | 'normal' | 'color'> | null;
  /** Still standing until the new one is drawn. */
  prior: Mesh | null }
/** Something solid, in town coordinates, and the ground it covers. */
interface Solid { position: Float32Array; box: [number, number, number, number] }
/** Lots that stand together. From far away they are drawn as one, with only their largest surfaces. */
interface Cluster { ids: string[]; at: Vec2[]; mesh: Mesh | null; /** Told by what is in it. */ key: string; away: boolean }
interface Road { key: string; streets: Streets; mesh: Mesh }

/** How far away, in meters, trees still have all their branches and leaves, and shade under them. */
const FULL = { light: 70, rich: 95 };
/** Trees are at their simplest beyond this many times as far. */
const DISTANT = 1.3;
/** From here on a group of lots is drawn as one, and from further out all else about them is forgotten until someone comes closer. */
const APART = 125;
const FORGET = 215;
/** Solid things are made ready this close to someone's feet, and let go of a little further out. */
const TOUCH = 38;

/**
 * Everything around the open lot: the streets, the river, the woods and the
 * neighbors' homes. It is laid out once and then moved as a whole, so that the
 * open lot always lies in the middle of the world. What is far away is drawn
 * with fewer triangles, always too small to be missed.
 */
export class TownView {
  /** Lies and turns with the city: whatever is put in here can use town coordinates. */
  readonly group = new Group();
  private readonly fronts = new Map<string, Front>();
  readonly glow = uniform(0);
  private readonly pool = uniform(0);
  private readonly shade = uniform(0.3);
  /** Each street by its id, and the avenues. */
  private readonly roads = new Map<string, Road>();
  private land: Land | null = null;
  private pools: Mesh | null = null;
  private readonly trees = new Map<string, Grove>();
  private here = '';
  private readonly plain: Material;
  private readonly bark = new MeshLambertNodeMaterial({ vertexColors: true });

  constructor(private readonly engine: Engine, private readonly leaves: Material) {
    const m = new MeshLambertNodeMaterial();
    const c = attribute('color', 'vec4');
    const glows = c.a.mul(GLOW);
    // Lap siding is drawn as a thin shadow under every board.
    const board = fract(positionLocal.y.div(0.127));
    const line = smoothstep(0, 0.14, board).mul(0.26).add(0.74).add(board.mul(0.05));
    m.colorNode = c.rgb.mul(mix(float(1), line, glows.negate().clamp(0, 1)));
    m.emissiveNode = vec3(1, 0.72, 0.42).mul(glows.max(0)).mul(this.glow);
    this.plain = m;
    this.group.matrixAutoUpdate = false;
    engine.scene.add(this.group);
  }

  private mesh(g: BufferGeometry, m: Material): Mesh {
    const x = new Mesh(g, m);
    x.receiveShadow = true;
    inView(x);
    this.group.add(x);
    return x;
  }
  private static shape(o: Pick<Outline, 'position' | 'normal' | 'color'>): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(o.position, 3));
    g.setAttribute('normal', new BufferAttribute(o.normal, 4, true));
    g.setAttribute('color', new BufferAttribute(o.color, 4, true));
    g.computeBoundingSphere();
    return g;
  }
  private painted(p: Paint): Mesh { return this.mesh(TownView.shape(pack(p.position, p.normal, p.color)), this.plain); }

  /** Whether a plot is pictured the way it looks now. */
  shows(plot: Plot, look: Look | null): boolean { return this.fronts.get(plot.id)?.key === (look?.key ?? ''); }

  /** Redraws the front of one plot if its home looks different now. */
  async show(plot: Plot, look: Look | null): Promise<boolean> {
    const old = this.fronts.get(plot.id);
    const key = look?.key ?? '';
    if (old?.key === key) return false;
    const f: Front = { key, look, far: old?.far ?? null, waiting: true, mesh: null, upTo: [], yard: null, frame: frameOf(plot, null), prior: old?.mesh ?? old?.prior ?? null };
    this.fronts.set(plot.id, f);
    const made = look ? await look.draw().catch((e) => { console.error('A home could not be drawn from outside', e); return null; }) : null;
    // A newer home may have taken the plot meanwhile.
    if (this.fronts.get(plot.id) !== f) return false;
    f.waiting = false;
    if (f.prior) { drop(f.prior); f.prior = null; }
    this.solids.delete(plot.id);
    if (made) { f.yard = made.yard; f.frame = frameOf(plot, made.yard); }
    this.build(plot.id, f, made);
    this.looked.x = 1e9;
    return true;
  }
  private build(id: string, f: Front, made: Outline | null): void {
    if (made?.position.length) {
      f.mesh = this.mesh(TownView.shape(made), this.plain);
      f.upTo = made.upTo;
      f.mesh.matrixAutoUpdate = false;
      f.mesh.matrix.makeRotationY(f.frame.yaw).setPosition(f.frame.x, 0, f.frame.z);
      f.mesh.visible = id !== this.here;
      f.mesh.updateMatrixWorld(true);
      if (made.solid.length) {
        const at = new Float32Array(made.solid.length);
        const v = new Vector3();
        for (let i = 0; i < at.length; i += 3) v.set(made.solid[i]!, made.solid[i + 1]!, made.solid[i + 2]!).applyMatrix4(f.mesh.matrix).toArray(at, i);
        this.solids.set(id, solid(at));
      }
    }
    f.far = made?.position.length ? shrink(made, f.mesh!.matrix, made.upTo[isLight(this.engine.quality) ? 7 : 6]!) : null;
  }

  private readonly clusters: Cluster[] = group();
  /** Joins far groups of lots into one, takes near ones apart again, and lets go of what nobody can see. */
  private gather(eye: Vector3, zoom: number, home: Vec2 | null): void {
    const up = Math.max(0, eye.y - 12);
    const back: [number, Cluster][] = [];
    for (const c of this.clusters) {
      const far = Math.min(...c.at.map(([x, z]) => Math.hypot(x - eye.x, z - eye.z, up))) * Math.min(1.15, zoom);
      const mine = c.ids.flatMap((id) => { const f = this.fronts.get(id); return f && id !== this.here ? [f] : []; });
      // What to let go of depends on where the player is, not on how high above the map the camera hangs.
      const off = Math.min(...c.at.map(([x, z]) => (home ? Math.hypot(x - home[0], z - home[1]) : Math.hypot(x - eye.x, z - eye.z, up)))) * (home ? 1 : Math.min(1.15, zoom));
      const ready = mine.every((f) => !f.waiting);
      // Homes that were let go of stay in the joined picture until every one of them is back.
      const bare = !!c.mesh && mine.some((f) => f.far && !f.mesh && !f.prior);
      c.away = bare || (far > (c.away ? APART - 8 : APART) && ready);
      if (c.away && ready) {
        const key = mine.map((f) => f.key).join(' ');
        if (c.key !== key) {
          c.key = key;
          if (c.mesh) { drop(c.mesh); c.mesh = null; }
          const parts = mine.flatMap((f) => (f.far ? [f.far] : []));
          if (parts.length) c.mesh = this.mesh(TownView.shape(join(parts)), this.plain);
        }
      }
      if (c.mesh) c.mesh.visible = c.away;
      for (const f of mine) {
        const m = f.mesh ?? f.prior;
        if (m) m.visible = !c.away;
        if (c.away && off > FORGET && f.mesh) { drop(f.mesh); f.mesh = null; }
      }
      if (c.away && off > FORGET) for (const id of c.ids) if (id !== this.here) this.solids.delete(id);
      if (off < FORGET - 25) back.push([off, c]);
    }
    // Somebody is on the way back: have it ready before it is needed, the nearest first.
    for (const [, c] of back.sort((a, b) => a[0] - b[0])) for (const id of c.ids) { const f = this.fronts.get(id); if (f && id !== this.here && !f.mesh && f.far && !f.waiting) this.recall(id, f); }
  }
  private recall(id: string, f: Front): void {
    f.waiting = true;
    void f.look!.draw().catch(() => null).then((made) => {
      if (this.fronts.get(id) !== f) return;
      f.waiting = false;
      this.solids.delete(id);
      if (made) this.build(id, f, made); else f.far = null;
      this.looked.x = 1e9;
    });
  }

  /** Lays the streets, with a dip in the curb at every driveway. Only those where something changed. */
  pave(here: Plot, open: Yard, at: Frame): void {
    let fresh = false;
    if (!this.land) {
      fresh = true;
      this.land = buildLand(this.engine.quality.trees * 5);
      this.painted(this.land.paint);
      const { hills } = this.land;
      this.mesh(TownView.shape(pack(hills.position, smooth(hills.position), hills.color)), this.plain).receiveShadow = false;
      this.stream(this.land.water);
      this.lay('crossings', '', buildCrossings());
      this.wall('land', this.land.paint.solid);
      this.plates([...this.roads.values()].flatMap((r) => r.streets.plates));
    }
    for (const s of STREETS) {
      const lots = [...this.fronts].filter(([id]) => siteOf({ id }).street === s.id).map(([id, f]) => ({ ...(id === here.id ? { frame: at, lot: open } : { frame: f.frame, lot: f.yard }), zone: siteOf({ id }).zone }));
      const key = JSON.stringify(lots.map((l) => [l.frame, l.lot?.paths]));
      const old = this.roads.get(s.id);
      if (old?.key === key) continue;
      // While its homes are still coming in, a street that lies there already waits for the last of them.
      const mine = [...this.fronts].filter(([id]) => id !== here.id && siteOf({ id }).street === s.id);
      if (old && (mine.length < SITES.filter((q) => q.street === s.id && q.id !== here.id).length || mine.some(([, f]) => f.waiting))) continue;
      this.lay(s.id, key, buildStreet(s, lots));
      fresh = true;
    }
    if (!fresh) return;
    if (this.pools) { drop(this.pools); }
    this.pools = this.light([...this.land.lamps, ...[...this.roads.values()].flatMap((r) => r.streets.lamps)]);
  }
  private lay(id: string, key: string, streets: Streets): void {
    const old = this.roads.get(id)?.mesh;
    if (old) { drop(old); }
    this.roads.set(id, { key, streets, mesh: this.painted(streets.paint) });
    this.wall(id, streets.paint.solid);
  }

  private plateTexture: CanvasTexture | null = null;
  /** The names of the streets on their corner posts, all on one picture. */
  private plates(list: Plate[]): void {
    const names = STREETS.map((s) => s.name);
    const [W, H] = [512, 64];
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H * names.length;
    const g = c.getContext('2d')!;
    names.forEach((n, i) => {
      g.fillStyle = '#2f6b52';
      g.fillRect(0, i * H, W, H);
      g.strokeStyle = g.fillStyle = '#f4f1e6';
      g.lineWidth = 3;
      g.strokeRect(5, i * H + 5, W - 10, H - 10);
      g.font = '600 38px "Figtree Variable", system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(n, W / 2, i * H + H / 2 + 2, W - 40);
    });
    const map = (this.plateTexture = new CanvasTexture(c));
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    const [pos, nor, uvs]: [number[], number[], number[]] = [[], [], []];
    for (const { at: [x, z], y, yaw, text } of list) for (const s of [-1, 1]) {
      const [c, n] = [Math.cos(yaw), Math.sin(yaw)];
      const [half, tall] = [1.0, 0.25];
      const [v0, v1] = [1 - (text + 1) / names.length, 1 - text / names.length];
      for (const [i, j] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]] as const) {
        // Each side is a sheet of its own, so the name reads the right way round from both.
        const u = i * half * s;
        pos.push(x + u * c + s * 0.06 * n, y + j * tall, z - u * n + s * 0.06 * c);
        nor.push(s * n, 0, s * c);
        uvs.push((i + 1) / 2, j ? v1 : v0);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    geometry.computeBoundingSphere();
    this.mesh(geometry, new MeshLambertNodeMaterial({ map: this.plateTexture }));
  }

  private waterMaterial: Material | null = null;
  private stream(w: Land['water']): Mesh {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(w.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(w.position.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('across', new BufferAttribute(new Float32Array(w.across), 1));
    if (!this.waterMaterial) {
      const m = new MeshLambertNodeMaterial();
      const noise = this.engine.materials.textures.noise;
      const side = attribute('across', 'float').abs();
      const p = positionWorld.xz;
      const [a, b] = [texture(noise, p.mul(0.045).add(time.mul(0.018))).x, texture(noise, p.mul(0.11).sub(time.mul(0.027))).y];
      const wave = a.add(b).mul(0.5);
      const deep = mix(vec3(0.03, 0.17, 0.235), vec3(0.09, 0.36, 0.4), smoothstep(0.35, 1, side.add(wave.sub(0.5).mul(0.5))));
      // Light catches the crests, and foam gathers along the banks.
      const crest = smoothstep(0.6, 0.68, wave).mul(0.3);
      const foam = smoothstep(0.93, 0.99, side.add(sin(p.x.mul(1.7).add(time)).mul(0.012)).add(b.sub(0.5).mul(0.06))).mul(0.55);
      m.colorNode = mix(deep, vec3(0.72, 0.86, 0.88), crest.add(foam).clamp(0, 1));
      this.waterMaterial = m;
    }
    g.computeBoundingSphere();
    return this.mesh(g, this.waterMaterial);
  }

  private glowMaterial: Material | null = null;
  /** Circles of light under the street lamps. */
  private light(lamps: Vec2[]): Mesh {
    const one = new CircleGeometry(6.5, 28).rotateX(-Math.PI / 2);
    const [p, q] = [one.getAttribute('position'), one.getAttribute('uv')];
    const [pos, uvs]: [number[], number[]] = [[], []];
    for (const [x, z] of lamps) for (let i = 0; i < one.index!.count; i++) { const k = one.index!.getX(i); pos.push(p.getX(k) + x, 0.17, p.getZ(k) + z); uvs.push(q.getX(k), q.getY(k)); }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    g.computeBoundingSphere();
    if (!this.glowMaterial) {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
      const r = uv().sub(0.5).length().mul(2);
      m.colorNode = vec3(1, 0.74, 0.45).mul(r.oneMinus().clamp(0, 1).pow(1.7)).mul(this.pool);
      this.glowMaterial = m;
    }
    const mesh = this.mesh(g, this.glowMaterial);
    mesh.receiveShadow = false;
    return mesh;
  }

  /** What stands beside the road: lamps and trees. */
  get posts(): Vec2[] { return [...(this.land?.posts ?? []), ...[...this.roads.values()].flatMap((r) => r.streets.posts)]; }
  get drives(): Streets['drives'] { return [...this.roads.values()].flatMap((r) => r.streets.drives); }
  /** 0 by day, 1 at night. */
  dusk = 0;

  private readonly disc = new CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  private discMaterial: Material | null = null;
  /** Every tree outside the open lot, and a soft patch of shade under each. */
  private plant(): void {
    if (!this.land) return;
    const at: Record<TreeShape, Matrix4[]> = { round: [], tall: [], bush: [] };
    const under: Matrix4[] = [];
    const trunks = new Map<string, number[]>();
    const put = (kind: TreeShape, [x, z]: Vec2, s: number, k: number) => {
      at[kind].push(new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromAxisAngle(UP, k * 2.4), new Vector3(s, s * (0.92 + ((k * 7) % 10) / 45), s)));
      const r = (kind === 'round' ? 3.3 : kind === 'tall' ? 2.4 : 1.15) * s;
      under.push(new Matrix4().makeScale(r, 1, r).setPosition(x, 0.135, z));
      if (kind === 'bush') return;
      const cell = `trunks ${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      const list = trunks.get(cell) ?? [];
      trunks.set(cell, list);
      list.push(...column(x, z, 0.27 * s));
    };
    const loose: Tree[] = [this.land, ...[...this.roads.values()].map((r) => r.streets)].flatMap((s) => s.trees);
    loose.forEach((q, i) => put(q.kind, q.at, q.scale, i));
    for (const [id, f] of this.fronts) if (id !== this.here) f.yard?.plants.forEach((q, i) => { const s = STAND_IN[q.species]; if (s) put(s.kind, toTown(f.frame, q.position), s.scale * q.scale, i); });
    for (const k of [...this.solids.keys()]) if (k.startsWith('trunks')) this.solids.delete(k);
    for (const [k, list] of trunks) this.solids.set(k, solid(new Float32Array(list)));

    if (!this.discMaterial) {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      const r = uv().sub(0.5).length().mul(2);
      m.colorNode = vec3(0);
      m.opacityNode = smoothstep(1, 0.25, r).mul(this.shade);
      this.discMaterial = m;
    }
    const set = (key: string, g: () => BufferGeometry, m: Material, list: Matrix4[], from = 0, to = from ? Infinity : 1) => {
      let t = this.trees.get(key);
      // The same grove is planted again and again; a new one costs far more than new places for its trees.
      if (!t || t.room < list.length) { t?.drop(); this.trees.set(key, (t = new Grove(this.group, g(), m, list.length, from, to))); }
      t.at = list;
      t.mesh.visible = !this.flat;
    };
    for (const kind of Object.keys(at) as TreeShape[]) {
      set(`${kind} trunks`, () => this.shape(kind, false).solid, this.bark, at[kind]);
      set(`${kind} leaves`, () => this.shape(kind, false).leaves, this.leaves, at[kind]);
      set(`${kind} far`, () => this.shape(kind, true).solid, this.bark, at[kind], 1, DISTANT);
      // Bushes that far away are smaller than a point on the screen.
      if (kind !== 'bush') set(`${kind} distant`, () => lightTree(kind, 7, true, true).solid, this.bark, at[kind], DISTANT);
    }
    set('shade', () => this.disc, this.discMaterial, under);
    this.looked.x = 1e9;
  }
  private readonly shapes = new Map<string, ReturnType<typeof lightTree>>();
  private shape(kind: TreeShape, coarse: boolean): ReturnType<typeof lightTree> {
    const key = `${kind} ${coarse}`;
    let s = this.shapes.get(key);
    if (!s) this.shapes.set(key, (s = lightTree(kind, 7, coarse)));
    return s;
  }

  /** From straight above, trees and pools of light only hide the plan. */
  plan(on: boolean): void { for (const t of this.trees.values()) t.mesh.visible = !on; this.flat = on; }
  private flat = false;

  /** Makes one plot the middle of the world and takes its stand-in away. */
  stand(town: TownDoc, frame: Frame): void {
    this.here = town.here;
    for (const [id, f] of this.fronts) { const m = f.mesh ?? f.prior; if (m) m.visible = id !== town.here; }
    this.looked.x = 1e9;
    const m = new Matrix4().makeTranslation(frame.x, 0, frame.z).multiply(new Matrix4().makeRotationY(frame.yaw)).invert();
    if (!m.equals(this.group.matrix)) {
      this.group.matrix.copy(m);
      this.group.updateMatrixWorld(true);
      this.held.clear();
    }
    this.plant();
  }

  private readonly looked = new Vector3(1e9, 0, 0);
  private readonly eye = new Vector3();
  /** Picks how much of everything to draw from where the camera is. */
  look(camera: PerspectiveCamera, home: Vec2 | null = null): void {
    // A long lens brings things closer.
    const zoom = Math.tan((camera.fov * Math.PI) / 360) / 0.6;
    const eye = this.eye.copy(camera.position).applyMatrix4(this.back.copy(this.group.matrix).invert());
    // Which way it looks along the ground, and how wide: whatever stands behind needs no drawing.
    const way = camera.getWorldDirection(this.way).transformDirection(this.back);
    const flat = Math.hypot(way.x, way.z);
    way.set(way.x / (flat || 1), 0, way.z / (flat || 1));
    const wide = flat > 0.8 ? Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.max(camera.aspect, 0.6)) + 0.34 : Math.PI;
    if (eye.distanceToSquared(this.looked) < 9 && Math.abs(zoom - this.zoomed) < 0.02 && Math.abs(wide - this.wide) < 0.05 && way.dot(this.faced) > 0.975) return;
    this.looked.copy(eye);
    this.faced.copy(way);
    this.wide = wide;
    this.zoomed = zoom;
    const light = isLight(this.engine.quality);
    this.gather(eye, zoom, home);
    for (const f of this.fronts.values()) if (f.mesh?.visible) {
      // Nothing that is left out would be wider than a few points on the screen.
      const [dx, dz] = [Math.max(0, Math.abs(eye.x - f.frame.x) - 14), Math.max(0, Math.abs(eye.z - f.frame.z) - 14)];
      const least = (Math.hypot(dx, dz, Math.max(0, eye.y - 12)) * zoom * (light ? 0.003 : 0.002)) ** 2;
      let k = 0;
      while (k < SIZES.length - 1 && SIZES[k + 1]! <= least) k++;
      f.mesh.geometry.setDrawRange(0, f.upTo[k]!);
    }
    const reach = (light ? FULL.light : FULL.rich) / zoom;
    for (const t of this.trees.values()) t.pick(eye, reach, way, wide);
  }
  private readonly way = new Vector3();
  private readonly faced = new Vector3();
  private wide = 0;
  private readonly back = new Matrix4();
  private zoomed = 0;

  private readonly solids = new Map<string, Solid>();
  /** Sorts what can be bumped into by where it stands. */
  private wall(id: string, position: number[]): void {
    for (const k of [...this.solids.keys()]) if (k.startsWith(`${id} `)) this.solids.delete(k);
    const cells = new Map<string, number[]>();
    for (let i = 0; i < position.length; i += 9) {
      const k = `${id} ${Math.floor(position[i]! / CELL)},${Math.floor(position[i + 2]! / CELL)}`;
      let list = cells.get(k);
      if (!list) cells.set(k, (list = []));
      for (let j = 0; j < 9; j++) list.push(position[i + j]!);
    }
    for (const [k, list] of cells) this.solids.set(k, solid(new Float32Array(list)));
  }
  private readonly held = new Map<string, { from: Solid; tree: MeshBVH }>();
  /**
   * What someone standing here could bump into, in the open lot's own terms. One
   * new piece is made ready per call, long before anyone gets there; all of them
   * at once when someone has just arrived. Null when nothing changed.
   */
  around(feet: Vector3, all = false): MeshBVH[] | null {
    const at = this.eye.copy(feet).applyMatrix4(this.back.copy(this.group.matrix).invert());
    const far = ({ box: [x0, z0, x1, z1] }: Solid) => Math.hypot(Math.max(x0 - at.x, 0, at.x - x1), Math.max(z0 - at.z, 0, at.z - z1));
    let changed = all;
    for (const [k, h] of this.held) { const s = this.solids.get(k); if (s !== h.from || k === this.here || far(s) > TOUCH + 25) { this.held.delete(k); changed = true; } }
    for (const [k, s] of this.solids) {
      if (k === this.here || this.held.has(k) || far(s) > TOUCH) continue;
      const g = new BufferGeometry().setAttribute('position', new BufferAttribute(s.position.slice(), 3)).applyMatrix4(this.group.matrix);
      this.held.set(k, { from: s, tree: new MeshBVH(g) });
      changed = true;
      if (!all) break;
    }
    return changed ? [...this.held.values()].map((h) => h.tree) : null;
  }

  /** What a car near a spot could run into, in town terms. What was `held` stays a little longer. */
  *stills(x: number, z: number, held: (key: string) => boolean): Generator<{ key: string; from: object; position: Float32Array }> {
    for (const [key, s] of this.solids) {
      if (key === this.here) continue;
      const [x0, z0, x1, z1] = s.box;
      const far = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
      if (far < 42 || (far < 62 && held(key))) yield { key, from: s, position: s.position };
    }
  }

  /** Windows and street lamps come on as the light goes. */
  tick(): void {
    const sky = this.engine.sky.light.total[1];
    const dusk = 1 - Math.min(1, Math.max(0, (sky - 0.12) / 1.1));
    this.dusk = dusk;
    const e = Math.max(1e-4, this.engine.exposure.value);
    this.glow.value = (dusk * 0.95) / e;
    this.pool.value = (dusk * 0.3) / e;
    this.shade.value = 0.42 * (1 - dusk * 0.6);
    if (this.pools) this.pools.visible = dusk > 0.01 && !this.flat;
  }
}

/** Things to bump into are kept in squares this wide. */
const CELL = 40;
function solid(position: Float32Array): Solid {
  const box: Solid['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) {
    box[0] = Math.min(box[0], position[i]!); box[1] = Math.min(box[1], position[i + 2]!);
    box[2] = Math.max(box[2], position[i]!); box[3] = Math.max(box[3], position[i + 2]!);
  }
  return { position, box };
}

/** Neighbors that can be drawn as one from far away. */
function group(): Cluster[] {
  const left = [...SITES];
  const out: Cluster[] = [];
  while (left.length) {
    const first = left[0]!;
    const near = left.map((s) => ({ s, d: Math.hypot(s.at[0] - first.at[0], s.at[1] - first.at[1]) })).filter((q) => q.d < 100).sort((a, b) => a.d - b.d).slice(0, 7).map((q) => q.s);
    for (const s of near) left.splice(left.indexOf(s), 1);
    out.push({ ids: near.map((s) => s.id), at: near.map((s) => s.at), mesh: null, key: '', away: false });
  }
  return out;
}
/** The first `count` corners of a lot, which are its largest surfaces, moved to where it stands. */
function shrink(o: Outline, m: Matrix4, count: number): NonNullable<Front['far']> {
  const [position, normal, color] = [new Float32Array(count * 3), o.normal.slice(0, count * 4), o.color.slice(0, count * 4)];
  const v = new Vector3();
  const [c, s] = [m.elements[0]!, m.elements[8]!];
  for (let i = 0; i < count; i++) {
    v.fromArray(o.position, i * 3).applyMatrix4(m).toArray(position, i * 3);
    const [x, z] = [normal[i * 4]!, normal[i * 4 + 2]!];
    normal[i * 4] = Math.round(x * c + z * s); normal[i * 4 + 2] = Math.round(z * c - x * s);
  }
  return { position, normal, color };
}
function join(parts: NonNullable<Front['far']>[]): NonNullable<Front['far']> {
  const n = parts.reduce((k, q) => k + q.position.length / 3, 0);
  const out = { position: new Float32Array(n * 3), normal: new Int8Array(n * 4), color: new Int16Array(n * 4) };
  let at = 0;
  for (const q of parts) { out.position.set(q.position, at * 3); out.normal.set(q.normal, at * 4); out.color.set(q.color, at * 4); at += q.position.length / 3; }
  return out;
}

/** Many of the same tree, of which only those near the eye are drawn, or only those far from it. */
class Grove {
  readonly mesh: InstancedMesh;
  readonly room: number;
  at: Matrix4[] = [];
  constructor(group: Group, g: BufferGeometry, m: Material, count: number, private readonly from: number, private readonly to: number) {
    this.room = Math.ceil(count * 1.3) + 40;
    this.mesh = new InstancedMesh(g, m, this.room);
    // Which trees these are changes all the time, so there is no telling where they lie.
    this.mesh.frustumCulled = false;
    inView(this.mesh);
    group.add(this.mesh);
  }
  /** `way` is where the eye looks, `wide` how far to either side it sees. */
  pick(eye: Vector3, reach: number, way: Vector3, wide: number): void {
    let n = 0;
    const least = Math.cos(Math.min(Math.PI, wide));
    for (const m of this.at) {
      const e = m.elements;
      const [dx, dz] = [e[12]! - eye.x, e[14]! - eye.z];
      const d = Math.hypot(dx, dz);
      if (d > 14 && dx * way.x + dz * way.z < d * least) continue;
      const away = Math.hypot(dx, dz, eye.y) / reach;
      if (away >= this.from && away < this.to) this.mesh.setMatrixAt(n++, m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  drop(): void { this.mesh.removeFromParent(); this.mesh.dispose(); }
}

/** Normals shared by corners that meet, so hills look round. */
function smooth(position: number[]): Float32Array {
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const sum = new Map<string, Vector3>();
  const key = (i: number) => `${Math.round(position[i * 3]! * 20)},${Math.round(position[i * 3 + 1]! * 20)},${Math.round(position[i * 3 + 2]! * 20)}`;
  for (let i = 0; i < n.count; i++) { const v = sum.get(key(i)) ?? new Vector3(); v.x += n.getX(i); v.y += n.getY(i); v.z += n.getZ(i); sum.set(key(i), v); }
  const out = new Float32Array(position.length);
  for (let i = 0; i < n.count; i++) sum.get(key(i))!.clone().normalize().toArray(out, i * 3);
  return out;
}

/** Four thin walls around a trunk. */
function column(x: number, z: number, r: number): number[] {
  const out: number[] = [];
  const c: Vec2[] = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
  c.forEach((a, i) => { const b = c[(i + 1) % 4]!; out.push(a[0], 0, a[1], b[0], 0, b[1], b[0], 2.4, b[1], a[0], 0, a[1], b[0], 2.4, b[1], a[0], 2.4, a[1]); });
  return out;
}
