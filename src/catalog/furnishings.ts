import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, Euler, Group, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Quaternion, Vector3,
  type Material, type Object3D,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { VIEW_LAYER, showIn, type Engine } from '../engine/engine';
import { STYLE } from '../config';
import { Contacts, type Contact } from './contacts';
import { MATERIALS } from '../engine/materials';
import t from '../engine/tsl';
import type { Glow } from '../engine/lamps';
import { Eased, type Usable } from '../live/things';
import type { Player } from '../live/player';
import type { Building, Finish, Level, LotDoc, PlacedObject } from '../model/types';
import type { Bus } from '../sim/bus';
import { FURNITURE } from './furniture';
import { ITEMS, middle, type ItemSpec } from './items';
import { Kit } from './kit';
import { BUILDERS } from './parametric';

const { positionWorld, uniform, vec3 } = t;

/** Average color of the wood pictures, for stand-ins. */
const WOODS: Record<string, [number, number, number]> = { 'oak-solid': [0.5, 0.33, 0.19], walnut: [0.32, 0.2, 0.13] };

interface Rough { material: string; color: [number, number, number]; position: number[]; index: number[] }

interface Lamp { id: string; glow: Glow; level: Eased; power: { value: number }; full: number; flames: Object3D[] }

/** Warm-to-cool color of a lamp, linear and scaled so its brightest part is 1. */
function kelvin(k: number): Color {
  const v = k / 100;
  const r = v <= 66 ? 255 : 329.7 * (v - 60) ** -0.1332;
  const g = v <= 66 ? 99.47 * Math.log(v) - 161.12 : 288.12 * (v - 60) ** -0.0755;
  const b = v >= 66 ? 255 : v <= 19 ? 0 : 138.52 * Math.log(v - 10) - 305.04;
  return new Color().setRGB(...([r, g, b].map((x) => Math.max(0, Math.min(1, x / 255))) as [number, number, number]), 'srgb');
}

/** One placed thing and everything that belongs to it. */
interface Piece {
  key: string;
  level: number;
  group: Group;
  usables: Usable[];
  solids: BufferGeometry[];
  proxies: BufferGeometry[];
  /** Shapes and materials made for this piece alone. */
  own: { dispose(): void }[];
  lamp: Lamp | null;
  center: Vector3;
  /** Largest side, meters. */
  size: number;
  casts: boolean;
  contact: Omit<Contact, 'at' | 'level'> | null;
}

/** Everything placed in the buildings: models, made-to-measure parts, lamps and seats. */
export class Furnishings {
  private readonly pieces = new Map<string, Piece>();
  private readonly contacts = new Contacts();
  private readonly loading = new Map<string, string>();
  private readonly loader: GLTFLoader;
  private readonly models = new Map<string, Promise<Object3D>>();
  private readonly rough = new Map<string, Promise<Rough[]>>();
  private readonly stand = new Mesh(new BufferGeometry(), new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 }));
  private cut: number | null = null;
  /** Goes up whenever pieces come or go. */
  version = 0;

  constructor(readonly engine: Engine, readonly bus: Bus, readonly player: Player) {
    this.loader = new GLTFLoader().setKTX2Loader(engine.materials.textures.ktx2).setMeshoptDecoder(MeshoptDecoder);
    this.stand.castShadow = this.stand.receiveShadow = true;
    this.stand.visible = false;
    showIn(this.stand, 'bake');
    engine.scene.add(this.stand);
  }

  private get lamps(): Lamp[] { return [...this.pieces.values()].flatMap((p) => p.lamp ?? []); }
  get usables(): Usable[] { return [...this.pieces.values()].flatMap((p) => p.usables); }

  /** Brings the furniture in line with the document. Only pieces that changed are touched. */
  async sync(lot: LotDoc, progress: (f: number) => void = () => {}): Promise<boolean> {
    const want = new Map<string, { key: string; b: Building; level: Level; id: string; o: PlacedObject; index: number }>();
    for (const b of lot.buildings) b.levels.forEach((level, index) => {
      for (const [id, o] of Object.entries(level.objects)) want.set(`${level.id}/${id}`, { key: JSON.stringify([b.origin, b.rotation, level.elevation, index, o, ITEMS[o.item]?.mount === 'ceiling' && level.wallHeight]), b, level, id, o, index });
    });
    let changed = false;
    for (const [at, p] of this.pieces) if (!want.has(at)) { this.drop(at, p); changed = true; }
    for (const at of this.loading.keys()) if (!want.has(at)) this.loading.delete(at);
    let done = 0;
    const jobs = [...want].filter(([at, w]) => this.pieces.get(at)?.key !== w.key && this.loading.get(at) !== w.key).map(async ([at, w]) => {
      this.loading.set(at, w.key);
      const piece = await this.make(w.b, w.level, w.id, w.o);
      piece.key = w.key;
      piece.level = w.index;
      // A newer edit may have replaced or removed this one while its model loaded.
      if (this.loading.get(at) !== w.key) { this.discard(piece); return; }
      this.loading.delete(at);
      const old = this.pieces.get(at);
      if (old) { if (old.lamp && piece.lamp) { piece.lamp.level.value = old.lamp.level.value; piece.lamp.level.target = old.lamp.level.target; this.apply(piece.lamp); } this.discard(old); }
      this.pieces.set(at, piece);
      piece.group.visible = this.cut === null || piece.level <= this.cut;
      changed = true;
      progress(++done / jobs.length);
    });
    await Promise.all(jobs);
    if (changed) {
      this.version++;
      if (!this.contacts.group.parent) this.engine.scene.add(this.contacts.group);
      this.contacts.set([...this.pieces].flatMap(([at, p]) => (p.contact ? [{ ...p.contact, at, level: p.level }] : [])));
      this.contacts.setCut(this.cut);
      const all = [...this.pieces.values()].flatMap((p) => p.proxies);
      this.stand.geometry.dispose();
      this.stand.geometry = all.length ? mergeGeometries(all) : new BufferGeometry();
      this.stand.visible = all.length > 0;
      this.engine.lamps.refreshShadows();
      this.engine.bakeSun.shadow.needsUpdate = true;
    }
    return changed;
  }

  private discard(p: Piece): void {
    p.group.removeFromParent();
    p.solids.forEach((g) => g.dispose());
    p.proxies.forEach((g) => g.dispose());
    p.own.forEach((g) => g.dispose());
    if (p.lamp) this.engine.lamps.glows.delete(p.lamp.glow);
  }
  private drop(at: string, p: Piece): void { this.discard(p); this.pieces.delete(at); }

  setCut(level: number | null): void {
    this.cut = level;
    this.contacts.setCut(level);
    for (const p of this.pieces.values()) p.group.visible = level === null || p.level <= level;
  }

  /**
   * Draws only what is in a visible room and big enough to notice. `eye` null shows everything.
   * Layers rather than visibility, so lit shades still light rooms you cannot see.
   */
  show(eye: Vector3 | null, inSight: (p: Vector3) => boolean, indoors: boolean): void {
    for (const p of this.pieces.values()) {
      const d = eye ? p.center.distanceTo(eye) : 0;
      const on = !eye || (p.size / d > (indoors ? 0.006 : 0.045) && inSight(p.center));
      const casts = !eye || indoors || d < 9;
      if (on === p.group.layers.isEnabled(VIEW_LAYER) && casts === p.casts) continue;
      p.casts = casts;
      p.group.traverse((o) => {
        if (on) o.layers.enable(VIEW_LAYER); else o.layers.disable(VIEW_LAYER);
        if (o.userData.casts) o.castShadow = casts;
      });
    }
  }

  /** Moves a piece on screen while it is being dragged. The document changes only when it is put down. */
  preview(at: string, place: Matrix4 | null): void {
    const p = this.pieces.get(at);
    if (!p) return;
    p.group.visible = !!place;
    if (!place) return;
    p.group.matrix.copy(place);
    this.contacts.move(at, place);
    p.group.updateMatrixWorld(true);
  }

  static placeOf(b: Building, elevation: number, o: Pick<PlacedObject, 'position' | 'rotation' | 'params'>): Matrix4 {
    return new Matrix4().makeRotationY(b.rotation).setPosition(b.origin[0], b.origin[1] + elevation, b.origin[2])
      .multiply(new Matrix4().compose(new Vector3(...o.position), new Quaternion().setFromEuler(new Euler(o.params?.tilt ?? 0, o.rotation, 0, 'YXZ')), new Vector3(1, 1, 1)));
  }

  /** A loose copy of an item to carry around before it is placed. */
  async ghost(o: PlacedObject): Promise<Group> {
    const b = { origin: [0, 0, 0], rotation: 0 } as unknown as Building;
    const p = await this.make(b, { elevation: 0 } as Level, 'ghost', { ...o, position: [0, 0, 0], rotation: 0 });
    if (p.lamp) this.engine.lamps.glows.delete(p.lamp.glow);
    p.group.userData.free = () => this.discard(p);
    return p.group;
  }

  /** This piece's rough stand-in, used only for bouncing light. */
  private async proxy(name: string, place: Matrix4, o: PlacedObject): Promise<BufferGeometry[]> {
    let job = this.rough.get(name);
    if (!job) this.rough.set(name, (job = fetch(`${import.meta.env.BASE_URL}assets/models/proxies/${name}.json`).then((r) => r.json() as Promise<Rough[]>)));
    job.catch(() => this.rough.delete(name));
    return (await job).map((p) => {
      const [id, tint] = p.material.split('@') as [string, string | undefined];
      const chosen = o.finishes?.[id]?.color ?? tint;
      const c = chosen && chosen !== '#ffffff' ? new Color(chosen) : new Color().setRGB(...(tint ? [0.35, 0.33, 0.3] as [number, number, number] : p.color));
      let g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(p.position), 3));
      g.setIndex(p.index);
      g = g.toNonIndexed();
      g.applyMatrix4(place);
      g.computeVertexNormals();
      const n = g.getAttribute('position').count;
      g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).map((_, i) => c.toArray()[i % 3]!), 3));
      return g;
    });
  }

  /** One plain block of a code-made piece's stand-in. */
  private block(size: [number, number, number], at: Matrix4, f: Finish, place: Matrix4): BufferGeometry {
    const g = new BoxGeometry(...size).toNonIndexed().applyMatrix4(at).applyMatrix4(place);
    g.deleteAttribute('uv');
    const tint = new Color(f.color ?? MATERIALS[f.material]?.color ?? '#999');
    const c = WOODS[f.material] ? new Color().setRGB(...WOODS[f.material]!).multiply(tint) : tint;
    g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).map((_, i) => c.toArray()[i % 3]!), 3));
    return g;
  }

  private model(name: string): Promise<Object3D> {
    let p = this.models.get(name);
    if (!p) this.models.set(name, (p = this.loader.loadAsync(`${import.meta.env.BASE_URL}assets/models/${name}.glb`).then((g) => g.scene)));
    // A download that failed is tried again next time.
    p.catch(() => this.models.delete(name));
    return p;
  }

  private async make(b: Building, level: Level, id: string, o: PlacedObject): Promise<Piece> {
    const spec = ITEMS[o.item];
    if (!spec) throw new Error(`Unknown item: ${o.item}`);
    const { engine } = this;
    const place = Furnishings.placeOf(b, level.elevation, o);
    const piece: Piece = { key: '', level: 0, group: new Group(), usables: [], solids: [], proxies: [], own: [], lamp: null, center: new Vector3(...middle(o.item)).applyMatrix4(place), size: Math.max(...spec.size), casts: true, contact: null };
    if ((spec.mount ?? 'floor') === 'floor' && spec.category && spec.size[1]! > 0.15) {
      const [x, , z] = middle(o.item);
      // Things on legs darken the floor less than things that sit flat on it.
      const open = !!spec.seats || !!spec.top;
      piece.contact = { place, center: [x, z], size: [spec.size[0]! * (open ? 0.92 : 0.98), spec.size[2]! * (open ? 0.92 : 0.98)], dark: open ? 0.6 : 0.7 };
    }
    const { group } = piece;
    const lamp = spec.light ? this.makeLamp(id, o, spec, place) : null;
    piece.lamp = lamp;
    const art = spec.art ? await engine.materials.textures.load(`${spec.art}-c`) : null;

    const addMesh = (geometry: BufferGeometry, material: Material, name: string) => {
      const m = new Mesh(geometry, material);
      m.castShadow = m.userData.casts = name !== 'bulb' && name !== 'art';
      m.receiveShadow = name !== 'bulb';
      // Lit shades are light sources, so the bake needs the real ones.
      showIn(m, name === 'shade' ? 'both' : 'view');
      group.add(m);
      if (name === 'shade' || name === 'bulb' || name === 'art') piece.own.push(material);
      if (spec.kit || spec.build) piece.own.push(geometry);
      return m;
    };

    if (spec.kit) {
      const kit = new Kit();
      const finishes = Object.fromEntries((spec.parts ?? []).map((p) => [p.slot, o.finishes?.[p.slot] ?? p.finish]));
      FURNITURE[spec.kit]!(kit, finishes, { ...spec.params, ...o.params });
      piece.proxies = kit.stands.map((q) => this.block(q.size, q.matrix, q.finish, place));
      const shade = JSON.stringify(finishes.shade);
      for (const { finish, geometry } of kit.sink.build()) {
        const lit = lamp && JSON.stringify(finish) === shade;
        const name = finish.material === 'bulb' ? 'bulb' : lit ? 'shade' : finish.material;
        addMesh(geometry, name === 'bulb' ? this.bulb(lamp!, spec) : lit ? this.shade(lamp, spec, finish, place, false) : engine.materials.get(finish), name);
        if (spec.fire && lit) { lamp.flames.push(group.children[group.children.length - 1]!); this.apply(lamp); }
      }
    } else if (spec.build) {
      for (const { finish, geometry } of BUILDERS[spec.build]!(o.params ?? {}, o.finishes ?? {}).build()) addMesh(geometry, engine.materials.get(finish), finish.material);
    } else {
      const scene = await this.model(spec.model!);
      piece.proxies = await this.proxy(spec.model!, place, o);
      scene.updateMatrixWorld(true);
      scene.traverse((n) => {
        const src = n as Mesh;
        if (!src.isMesh) return;
        const own = src.material as Material & { map?: unknown };
        const [name, tint] = own.name.split('@') as [string, string | undefined];
        let material: Material;
        if (name === 'bulb') material = this.bulb(lamp!, spec);
        else if (name === 'art') { const a = new MeshPhysicalNodeMaterial({ map: art!, roughness: 0.55 }); a.specularIntensity = 0.5; material = a; }
        else if (engine.materials.has(name)) {
          const finish: Finish = o.finishes?.[name] ?? { material: name, ...(tint ? { color: tint } : {}) };
          material = name === 'shade' && lamp ? this.shade(lamp, spec, finish, place) : engine.materials.get(finish, true);
        } else material = own;
        const m = addMesh(src.geometry, material, name);
        m.applyMatrix4(src.matrixWorld);
      });
    }
    group.applyMatrix4(place);
    group.layers.enable(VIEW_LAYER);
    group.updateMatrixWorld(true);
    group.traverse((n) => { n.matrixAutoUpdate = false; });
    engine.scene.add(group);

    const [w, h, d] = spec.size as [number, number, number];
    const [ox, oz] = (spec.offset ?? [0, 0]) as [number, number];
    const box = { matrix: group.matrixWorld, center: middle(o.item), size: [w, h, d] as [number, number, number] };
    if (spec.post) piece.solids.push(new BoxGeometry(spec.post, h, spec.post).translate(ox, h / 2, oz).applyMatrix4(place));
    if (spec.solid) {
      // Seats are walked around at knee height; backs and arms do not need their own shape for that.
      const tall = spec.wall ?? h;
      const k = spec.wall ? 1 : 0.94;
      piece.solids.push(new BoxGeometry(w * k, tall, d * k).translate(ox, tall / 2, oz).applyMatrix4(place));
    }
    if (spec.seats) {
      const seats = spec.seats.map((s) => new Vector3(...(s as [number, number, number])).applyMatrix4(place));
      const yaw = b.rotation + o.rotation + Math.PI;
      piece.usables.push({
        id, reach: 2.4, box, prompt: () => 'Sit down',
        use: (actor) => {
          const near = seats.reduce((a, c) => (c.distanceTo(this.engine.camera.position) < a.distanceTo(this.engine.camera.position) ? c : a));
          if (actor === 'player') this.player.sit(near, yaw, -0.06);
          this.bus.emit('thing:used', { id, actor, state: { occupied: 1 } });
        },
      });
    }
    if (spec.bed) {
      const spots = spec.bed.map((v) => new Vector3(...(v as [number, number, number])).applyMatrix4(place));
      const yaw = b.rotation + o.rotation + Math.PI;
      piece.usables.push({
        id, reach: 2.6, box, prompt: () => 'Lie down',
        use: (actor) => {
          const near = spots.reduce((p, q) => (q.distanceTo(this.engine.camera.position) < p.distanceTo(this.engine.camera.position) ? q : p));
          if (actor === 'player') this.player.sit(near, yaw, 0.42);
          this.bus.emit('thing:used', { id, actor, state: { occupied: 1 } });
        },
      });
    }
    if (lamp) {
      piece.usables.push({
        id, reach: 2.4, box, prompt: () => (spec.fire ? (lamp.level.target > 0.5 ? 'Put out the fire' : 'Light the fire') : lamp.level.target > 0.5 ? 'Turn off lamp' : 'Turn on lamp'),
        use: (actor) => {
          lamp.level.target = lamp.level.target > 0.5 ? 0 : 1;
          this.bus.emit('thing:used', { id, actor, state: { on: lamp.level.target } });
        },
      });
    }
    return piece;
  }

  private makeLamp(id: string, o: PlacedObject, spec: ItemSpec, place: Matrix4): Lamp {
    const l = spec.light!;
    // Lumens to thousands of candela, spread over a full sphere.
    const full = l.lumens / (4 * Math.PI) / 1000;
    // Eyes settle on lamp light until it looks only gently warm; the full physical orange would read as wrong.
    const glow: Glow = {
      color: kelvin(l.kelvin).lerp(new Color(1, 1, 1), STYLE.softLamp), full, value: 0,
      position: new Vector3(...(l.at as [number, number, number])).applyMatrix4(place),
    };
    this.engine.lamps.glows.add(glow);
    const lamp: Lamp = { id, glow, level: new Eased(o.state?.on ?? 0, 0.3), power: uniform(o.state?.on ?? 0), full, flames: [] };
    this.apply(lamp);
    return lamp;
  }

  private bulb(lamp: Lamp, spec: ItemSpec): Material {
    const m = new MeshBasicNodeMaterial();
    const c = lamp.glow.color;
    // A frosted bulb: its light divided by its own surface.
    const glow = (spec.light!.lumens / 1000) / (Math.PI * 4 * Math.PI * 0.028 ** 2);
    m.colorNode = vec3(c.r, c.g, c.b).mul(lamp.power).mul(glow).add(vec3(0.35).mul(0.02));
    return m;
  }

  private shade(lamp: Lamp, spec: ItemSpec, finish: Finish, place: Matrix4, soft = true): Material {
    const m = this.engine.materials.fresh(finish, soft) as MeshPhysicalNodeMaterial;
    const c = lamp.glow.color;
    const at = new Vector3(...(spec.light!.at as [number, number, number])).applyMatrix4(place);
    // Cloth is brightest beside the bulb and falls off toward the rims.
    const y = positionWorld.y.sub(at.y - 0.02).div(spec.light!.shade);
    const glow = y.mul(y).mul(1.1).add(1).reciprocal().mul((spec.light!.lumens / 1000) * 0.22);
    m.emissiveNode = vec3(c.r, c.g * 0.94, c.b * 0.82).mul(glow).mul(lamp.power).mul(m.colorNode as never);
    return m;
  }

  private apply(l: Lamp): void {
    const v = l.level.smooth;
    l.glow.value = v;
    l.power.value = v;
    for (const m of l.flames) m.visible = v > 0.02;
  }

  colliders(): BufferGeometry[] {
    return [...this.pieces.values()].flatMap((p) => p.solids);
  }

  setLamps(on: boolean): void {
    for (const l of this.lamps) {
      l.level.value = l.level.target = on ? 1 : 0;
      this.apply(l);
    }
  }

  /** A door or a piece of furniture moved: lamp shadows need redrawing. */
  refreshShadows(): void {
    this.engine.lamps.refreshShadows();
  }

  /** Returns true when a lamp has just finished changing. */
  tick(dt: number): boolean {
    let settled = false;
    for (const l of this.lamps) if (l.level.tick(dt)) {
      this.apply(l);
      if (!l.level.moving) settled = true;
    }
    return settled;
  }
}
