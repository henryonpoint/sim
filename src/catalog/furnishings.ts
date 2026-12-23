import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, Euler, Group, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, PointLight, Quaternion, Vector3,
  type Material, type Object3D,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { VIEW_MASK, showIn, type Engine } from '../engine/engine';
import t from '../engine/tsl';
import { Eased, type Usable } from '../live/things';
import type { Player } from '../live/player';
import type { Building, Finish, Level, LotDoc, PlacedObject } from '../model/types';
import type { Bus } from '../sim/bus';
import { ITEMS, type ItemSpec } from './items';
import { BUILDERS } from './parametric';

const { positionWorld, uniform, vec3 } = t;

interface Lamp { id: string; light: PointLight; level: Eased; power: { value: number }; full: number }

/** Warm-to-cool color of a lamp, linear and scaled so its brightest part is 1. */
function kelvin(k: number): Color {
  const v = k / 100;
  const r = v <= 66 ? 255 : 329.7 * (v - 60) ** -0.1332;
  const g = v <= 66 ? 99.47 * Math.log(v) - 161.12 : 288.12 * (v - 60) ** -0.0755;
  const b = v >= 66 ? 255 : v <= 19 ? 0 : 138.52 * Math.log(v - 10) - 305.04;
  return new Color().setRGB(...([r, g, b].map((x) => Math.max(0, Math.min(1, x / 255))) as [number, number, number]), 'srgb');
}

/** Everything placed in a building: models, made-to-measure parts, lamps and seats. */
export class Furnishings {
  readonly usables: Usable[] = [];
  private readonly solids: BufferGeometry[] = [];
  private readonly lamps: Lamp[] = [];
  private readonly proxies: BufferGeometry[] = [];
  private readonly loader: GLTFLoader;
  private readonly models = new Map<string, Promise<Object3D>>();

  constructor(readonly engine: Engine, readonly bus: Bus, readonly player: Player) {
    this.loader = new GLTFLoader().setKTX2Loader(engine.materials.textures.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  async load(lot: LotDoc, progress: (f: number) => void): Promise<void> {
    const jobs: Promise<void>[] = [];
    let done = 0;
    let total = 0;
    for (const b of lot.buildings) for (const level of b.levels) for (const [id, o] of Object.entries(level.objects)) {
      total++;
      jobs.push(this.add(b, level, id, o).then(() => progress(++done / total)));
    }
    await Promise.all(jobs);
    if (this.proxies.length) {
      const m = new Mesh(mergeGeometries(this.proxies), new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 }));
      m.castShadow = m.receiveShadow = true;
      showIn(m, 'bake');
      this.engine.scene.add(m);
    }
  }

  /** Adds this piece's rough stand-in to the one mesh used for bouncing light. */
  private async addProxy(name: string, place: Matrix4, o: PlacedObject): Promise<void> {
    const parts = (await (await fetch(`${import.meta.env.BASE_URL}assets/models/proxies/${name}.json`)).json()) as { material: string; color: [number, number, number]; position: number[]; index: number[] }[];
    for (const p of parts) {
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
      this.proxies.push(g);
    }
  }

  private model(name: string): Promise<Object3D> {
    let p = this.models.get(name);
    if (!p) this.models.set(name, (p = this.loader.loadAsync(`${import.meta.env.BASE_URL}assets/models/${name}.glb`).then((g) => g.scene)));
    return p;
  }

  private async add(b: Building, level: Level, id: string, o: PlacedObject): Promise<void> {
    const spec = ITEMS[o.item];
    if (!spec) throw new Error(`Unknown item: ${o.item}`);
    const { engine } = this;
    const place = new Matrix4().makeRotationY(b.rotation).setPosition(b.origin[0], b.origin[1] + level.elevation, b.origin[2])
      .multiply(new Matrix4().compose(new Vector3(...o.position), new Quaternion().setFromEuler(new Euler(o.params?.tilt ?? 0, o.rotation, 0, 'YXZ')), new Vector3(1, 1, 1)));
    const group = new Group();
    const lamp = spec.light ? this.makeLamp(id, o, spec, place) : null;
    const art = spec.art ? await engine.materials.textures.load(`${spec.art}-c`) : null;

    const addMesh = (geometry: BufferGeometry, material: Material, name: string) => {
      const m = new Mesh(geometry, material);
      m.castShadow = name !== 'bulb' && name !== 'art';
      m.receiveShadow = name !== 'bulb';
      // Lit shades are light sources, so the bake needs the real ones.
      showIn(m, name === 'shade' ? 'both' : 'view');
      group.add(m);
      return m;
    };

    if (spec.build) {
      for (const { finish, geometry } of BUILDERS[spec.build]!(o.params ?? {}, o.finishes ?? {}).build()) addMesh(geometry, engine.materials.get(finish), finish.material);
    } else {
      const scene = await this.model(spec.model!);
      await this.addProxy(spec.model!, place, o);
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
    group.updateMatrixWorld(true);
    group.traverse((n) => { n.matrixAutoUpdate = false; });
    engine.scene.add(group);

    const [w, h, d] = spec.size as [number, number, number];
    const [ox, oz] = (spec.offset ?? [0, 0]) as [number, number];
    const box = { matrix: group.matrixWorld, center: [ox, h / 2, oz] as [number, number, number], size: [w, h, d] as [number, number, number] };
    if (spec.solid) {
      // Seats are walked around at knee height; backs and arms do not need their own shape for that.
      this.solids.push(new BoxGeometry(w * 0.94, h, d * 0.94).translate(ox, h / 2, oz).applyMatrix4(place));
    }
    if (spec.seats) {
      const seats = spec.seats.map((s) => new Vector3(...(s as [number, number, number])).applyMatrix4(place));
      const yaw = b.rotation + o.rotation + Math.PI;
      this.usables.push({
        id, reach: 2.4, box, prompt: () => 'Sit down',
        use: (actor) => {
          const near = seats.reduce((a, c) => (c.distanceTo(this.engine.camera.position) < a.distanceTo(this.engine.camera.position) ? c : a));
          if (actor === 'player') this.player.sit(near, yaw, -0.06);
          this.bus.emit('thing:used', { id, actor, state: { occupied: 1 } });
        },
      });
    }
    if (lamp) {
      this.usables.push({
        id, reach: 2.4, box, prompt: () => (lamp.level.target > 0.5 ? 'Turn off lamp' : 'Turn on lamp'),
        use: (actor) => {
          lamp.level.target = lamp.level.target > 0.5 ? 0 : 1;
          this.bus.emit('thing:used', { id, actor, state: { on: lamp.level.target } });
        },
      });
    }
  }

  private makeLamp(id: string, o: PlacedObject, spec: ItemSpec, place: Matrix4): Lamp {
    const l = spec.light!;
    // Lumens to thousands of candela, spread over a full sphere.
    const full = l.lumens / (4 * Math.PI) / 1000;
    // Eyes settle on lamp light until it looks only gently warm; the full physical orange would read as wrong.
    const light = new PointLight(kelvin(l.kelvin).lerp(new Color(1, 1, 1), 0.52), 0, 0, 2);
    light.position.set(...(l.at as [number, number, number])).applyMatrix4(place);
    light.castShadow = true;
    light.shadow.mapSize.setScalar(this.engine.quality.name === 'low' ? 256 : 512);
    light.shadow.camera.near = 0.03;
    light.shadow.camera.far = 9;
    light.shadow.bias = -0.002;
    light.shadow.normalBias = 0.012;
    light.shadow.radius = 3;
    light.shadow.camera.layers.mask = VIEW_MASK;
    light.shadow.autoUpdate = false;
    light.shadow.needsUpdate = true;
    showIn(light, 'both');
    this.engine.scene.add(light);
    const lamp: Lamp = { id, light, level: new Eased(o.state?.on ?? 0, 0.3), power: uniform(o.state?.on ?? 0), full };
    this.lamps.push(lamp);
    this.apply(lamp);
    return lamp;
  }

  private bulb(lamp: Lamp, spec: ItemSpec): Material {
    const m = new MeshBasicNodeMaterial();
    const c = lamp.light.color;
    // A frosted bulb: its light divided by its own surface.
    const glow = (spec.light!.lumens / 1000) / (Math.PI * 4 * Math.PI * 0.028 ** 2);
    m.colorNode = vec3(c.r, c.g, c.b).mul(lamp.power).mul(glow).add(vec3(0.35).mul(0.02));
    return m;
  }

  private shade(lamp: Lamp, spec: ItemSpec, finish: Finish, place: Matrix4): Material {
    const m = this.engine.materials.fresh(finish, true) as MeshPhysicalNodeMaterial;
    const c = lamp.light.color;
    const at = new Vector3(...(spec.light!.at as [number, number, number])).applyMatrix4(place);
    // Cloth is brightest beside the bulb and falls off toward the rims.
    const y = positionWorld.y.sub(at.y - 0.02).div(spec.light!.shade);
    const glow = y.mul(y).mul(1.1).add(1).reciprocal().mul((spec.light!.lumens / 1000) * 0.22);
    m.emissiveNode = vec3(c.r, c.g * 0.94, c.b * 0.82).mul(glow).mul(lamp.power).mul(m.colorNode as never);
    return m;
  }

  private apply(l: Lamp): void {
    const v = l.level.smooth;
    l.light.intensity = l.full * v;
    l.power.value = v;
  }

  colliders(): BufferGeometry[] {
    return this.solids;
  }

  setLamps(on: boolean): void {
    for (const l of this.lamps) {
      l.level.value = l.level.target = on ? 1 : 0;
      this.apply(l);
    }
  }

  /** A door or a piece of furniture moved: lamp shadows need redrawing. */
  refreshShadows(): void {
    for (const l of this.lamps) l.light.shadow.needsUpdate = true;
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
