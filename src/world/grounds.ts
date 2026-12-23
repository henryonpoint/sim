import {
  Color, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Object3D, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import species from '../content/plants.json';
import { showIn, type Engine } from '../engine/engine';
import t, { type N } from '../engine/tsl';
import { contains, segmentDistance } from '../model/rooms';
import type { LotDoc, Vec2 } from '../model/types';
import { Lawn, lawnGround } from './lawn';
import { buildSite } from './site';

const { attribute, fwidth, mix, normalLocal, normalMap, positionLocal, positionWorld, sin, smoothstep, texture, time, uv, vec3, frontFacing, normalView, select, normalWorld } = t;

interface Species { name: string; models: string[]; far?: string; leaves: string; trunk?: number; solid?: number }
const SPECIES = species as Record<string, Species>;

/** The lot around the buildings: ground, lawn, planting, walks and fences. */
export class Grounds {
  private readonly far = new PlaneGeometry(240, 240).rotateX(-Math.PI / 2);
  private siteKey = '';
  private readonly siteGroup = new Group();
  private siteSolid: BufferGeometry[] = [];
  private houses: Vec2[][] = [];
  private bare: Vec2[][] = [];
  private planted: { mesh: InstancedMesh; at: Matrix4[]; tall: boolean; own: boolean }[] = [];
  private lawn!: Lawn;
  private readonly loader: GLTFLoader;
  private readonly forward = new Vector3();

  constructor(readonly engine: Engine, public lot: LotDoc) {
    this.loader = new GLTFLoader().setKTX2Loader(engine.materials.textures.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  async load(): Promise<void> {
    const { engine, lot } = this;
    const { materials } = engine;
    const tex = materials.textures;
    const leafKinds = [...new Set(Object.values(SPECIES).map((s) => s.leaves))];
    await Promise.all(['lawn-c', 'lawn-n'].map((n) => tex.load(n)));
    await Promise.all(leafKinds.flatMap((k) => [tex.load(`leaves-${k}-c`), tex.load(`leaves-${k}-n`)]));

    engine.scene.add(this.siteGroup);

    const ground = new Mesh(new PlaneGeometry(700, 700, 56, 56).rotateX(-Math.PI / 2), this.groundMaterial());
    ground.receiveShadow = true;
    showIn(ground, 'view');
    // For bounced light the lawn is calmer in color: eyes balance out the green it would throw on the ceiling.
    // Many small squares, not one sheet: triangles this large are clipped badly in the capture views and shine through walls.
    const bounce = new Mesh(new PlaneGeometry(90, 90, 36, 36).rotateX(-Math.PI / 2), new MeshStandardNodeMaterial({ roughness: 1, color: new Color(0.165, 0.17, 0.14) }));
    bounce.receiveShadow = true;
    showIn(bounce, 'bake');
    // Trees and houses around the lot hide the brightest band of sky; without them rooms get a hard line of light.
    const horizon = new Mesh(new CylinderGeometry(42, 42, 9, 24, 1, true).translate(0, 4.5, 0), new MeshStandardNodeMaterial({ roughness: 1, side: DoubleSide, color: new Color(0.1, 0.115, 0.075) }));
    showIn(horizon, 'bake');
    engine.scene.add(ground, bounce, horizon);

    const q = engine.quality.name;
    this.lawn = new Lawn(tex.noise, { x: lot.size[0] / 2 + 14, z0: -lot.size[1] / 2 - 8, z1: lot.size[1] / 2 + 6 },
      q === 'low' ? 0.35 : q === 'medium' ? 0.65 : 1, q === 'low' ? 9 : q === 'medium' ? 14 : 20);
    engine.scene.add(...this.lawn.meshes);
    await Promise.all([this.plant(true), this.plant(false)]);
    this.sync(lot);
  }

  /** Rebuilds steps, walks and fences after an edit, and clears the lawn and shrubs from under the house. */
  sync(lot: LotDoc): void {
    this.lot = lot;
    if (this.plantKey && JSON.stringify(lot.plants) !== this.plantKey) void this.plant(true);
    const key = JSON.stringify([lot.paths, lot.fences, lot.buildings.map((b) => [b.origin, b.rotation, b.steps, b.levels[0]?.elevation, b.levels[0]?.nodes, b.levels[0]?.walls])]);
    if (key === this.siteKey) return;
    this.siteKey = key;
    for (const m of this.siteGroup.children) (m as Mesh).geometry.dispose();
    this.siteGroup.clear();
    this.siteSolid.forEach((g) => g.dispose());
    const site = buildSite(lot);
    for (const { finish, geometry } of site.sink.build()) {
      const m = new Mesh(geometry, this.engine.materials.get(finish));
      m.castShadow = m.receiveShadow = true;
      showIn(m, 'view');
      this.siteGroup.add(m);
    }
    this.siteSolid = site.collider.build().map((g) => g.geometry);
    this.houses = site.houses;
    this.bare = site.bare;
    this.lawn.setBare(site.bare);
    this.clear();
  }

  /** Takes plants away from under the house. */
  private clear(): void {
    const gone = new Matrix4().makeScale(0, 0, 0);
    for (const p of this.planted) {
      if (!p.own) continue;
      p.at.forEach((m, i) => p.mesh.setMatrixAt(i, this.blocked(m.elements[12]!, m.elements[14]!, p.tall ? 0.6 : 0.35) ? gone : m));
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private blocked(x: number, z: number, gap: number): boolean {
    const hit = (o: Vec2[], g: number) => contains(o, [x, z]) || o.some((a, i) => segmentDistance([x, z], a, o[(i + 1) % o.length]!) < g);
    return this.houses.some((h) => hit(h, gap)) || this.bare.some((b) => contains(b, [x, z]));
  }

  /** From above, grass blades and tree crowns only hide the plan. */
  setPlanView(on: boolean): void {
    this.off = on;
    if (on) for (const m of this.lawn.meshes) m.visible = false;
    for (const p of this.planted) if (p.tall) p.mesh.visible = !on;
  }
  private off = false;

  private groundMaterial(): Material {
    const { textures } = this.engine.materials;
    const m = new MeshPhysicalNodeMaterial({ roughness: 0.96, specularIntensity: 0.12 });
    const p = positionWorld.xz;
    const c = texture(textures.get('lawn-c'), p.div(2)).rgb;
    const c2 = texture(textures.get('lawn-c'), p.mul(0.137).add(0.4)).rgb;
    const gray = (v: N) => v.dot(vec3(0.2126, 0.7152, 0.0722)).div(0.245);
    m.colorNode = lawnGround(textures.noise, p).mul(gray(c).mul(0.65).add(0.35)).mul(gray(c2).mul(0.35).add(0.65));
    const s = texture(textures.get('lawn-n'), p.div(2));
    m.normalNode = normalMap(s.xyz.mul(vec3(1, 1, 0)).add(vec3(0, 0, 0.95)));
    return m;
  }

  private leafMaterial(kind: string): Material {
    const { textures } = this.engine.materials;
    const map = textures.get(`leaves-${kind}-c`);
    const m = new MeshPhysicalNodeMaterial({ side: DoubleSide, roughness: 0.75, specularIntensity: 0.2 });
    const v = attribute('color', 'vec4');
    const c = texture(map, uv());
    // Leaves keep their density far away instead of dissolving.
    const far = smoothstep(0.002, 0.05, fwidth(uv().x));
    m.opacityNode = c.a;
    m.alphaTestNode = mix(0.42, 0.3, far);
    m.colorNode = c.rgb.mul(v.rgb).mul(vec3(0.62, 0.86, 0.52));
    m.aoNode = v.a;
    // The normal set on the model describes the whole crown; both faces of a card share it.
    m.normalNode = select(frontFacing, normalView, normalView.negate());
    // Sun through leaves: brighter and yellower against the light.
    m.emissiveNode = this.engine.ambient.irradianceAt(positionWorld, normalWorld).mul(c.rgb).mul(vec3(0.03, 0.036, 0.006)).mul(v.a);
    const at = positionWorld;
    const sway = sin(time.mul(1.1).add(at.x.mul(0.5)).add(at.z.mul(0.4))).mul(0.016).add(sin(time.mul(3.1).add(at.x.mul(3)).add(at.y.mul(4))).mul(0.005));
    m.positionNode = positionLocal.add(normalLocal.mul(sway).mul(smoothstep(0.4, 3, positionLocal.y)));
    return m;
  }

  private readonly models = new Map<string, Promise<Object3D>>();
  private readonly leaf = new Map<string, Material>();
  private plantKey = '';

  /** `own` plants the lot's own list again; otherwise the land around it is planted, once. */
  private async plant(own: boolean): Promise<void> {
    const { engine } = this;
    const key = JSON.stringify(this.lot.plants);
    if (own) this.plantKey = key;
    const groups = new Map<string, { model: string; leaves: string; at: Matrix4[]; far: boolean; tall: boolean }>();
    const put = (model: string, leaves: string, x: number, z: number, scale: number, turn: number, far = false, tall = false) => {
      const key = far ? `${model}|far` : model;
      const g = groups.get(key) ?? { model, leaves, at: [], far, tall };
      g.at.push(new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromEuler(new Euler(0, turn, 0)), new Vector3(scale, scale, scale)));
      groups.set(key, g);
    };
    if (own) for (const p of this.lot.plants) {
      const s = SPECIES[p.species];
      if (!s) throw new Error(`Unknown plant: ${p.species}`);
      put(s.models[(p.variant ?? 0) % s.models.length]!, s.leaves, ...p.position, p.scale, p.rotation, false, !!s.trunk);
    }
    // The neighborhood's own trees, far enough out to close the horizon.
    let seed = 41;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const [hx, hz] = [this.lot.size[0] / 2, this.lot.size[1] / 2];
    const count = own ? 0 : engine.quality.name === 'low' ? 60 : 110;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.12;
      const d = 34 + rnd() * rnd() * 60 + (i % 3) * 7;
      const [x, z] = [Math.sin(a) * d, Math.cos(a) * d];
      if (Math.abs(x) < hx + 6 && Math.abs(z) < hz + 6) continue;
      put('oak-far', 'oak', x, z, 0.9 + rnd() * 0.75, rnd() * 6.3, true);
    }
    // Hedges and brush between the trunks, so the land never ends in a bare line.
    const brush = count * 2;
    for (let i = 0; i < brush; i++) {
      const a = (i / brush) * Math.PI * 2 + rnd() * 0.05;
      const d = 62 + rnd() * 34;
      put(i % 2 ? 'shrub-a' : 'shrub-b', 'holly', Math.sin(a) * d, Math.cos(a) * d, 4 + rnd() * 4.5, rnd() * 6.3, true);
    }
    const bark = engine.materials.get({ material: 'bark' }, true);
    const { leaf } = this;
    const made = await Promise.all([...groups.values()].map(async (g) => {
      let job = this.models.get(g.model);
      if (!job) this.models.set(g.model, (job = this.loader.loadAsync(`${import.meta.env.BASE_URL}assets/models/${g.model}.glb`).then((m) => m.scene)));
      const scene = await job;
      scene.updateMatrixWorld(true);
      return { g, scene };
    }));
    if (own) {
      // A newer edit may have planted something else while the models loaded.
      if (key !== this.plantKey) return;
      for (const p of this.planted.filter((q) => q.own)) { p.mesh.removeFromParent(); p.mesh.dispose(); }
      this.planted = this.planted.filter((q) => !q.own);
    }
    for (const { g, scene } of made) {
      scene.traverse((n) => {
        const src = n as Mesh;
        if (!src.isMesh) return;
        const isLeaf = (src.material as Material).name.startsWith('leaves');
        if (isLeaf && !leaf.has(g.leaves)) leaf.set(g.leaves, this.leafMaterial(g.leaves));
        const m = new InstancedMesh(src.geometry, isLeaf ? leaf.get(g.leaves)! : bark, g.at.length);
        const at = g.at.map((x) => x.clone().multiply(src.matrixWorld));
        at.forEach((x, i) => m.setMatrixAt(i, x));
        this.planted.push({ mesh: m, at, tall: g.tall, own: !g.far });
        m.castShadow = !g.far;
        m.receiveShadow = true;
        m.computeBoundingSphere();
        showIn(m, 'view');
        m.visible = !(g.tall && this.off);
        engine.scene.add(m);
      });
    }
    if (own) { this.clear(); this.engine.lamps.refreshShadows(); }
  }

  colliders(): BufferGeometry[] {
    const trunks = this.lot.plants.flatMap((p) => {
      const s = SPECIES[p.species]!;
      const r = s.trunk ?? s.solid;
      return r && !this.blocked(...p.position, s.trunk ? 0.6 : 0.35) ? [new CylinderGeometry(r * p.scale, r * p.scale, 2, 8).translate(p.position[0], 1, p.position[1])] : [];
    });
    return [this.far, ...this.siteSolid, ...trunks];
  }

  tick(_dt: number, eye: Vector3): void {
    if (this.off) return;
    this.lawn.update(eye, this.engine.camera.getWorldDirection(this.forward));
  }
}
