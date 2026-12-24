import {
  BufferAttribute, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshLambertNodeMaterial, Object3D, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import species from '../content/plants.json';
import { inView, type Engine } from '../engine/engine';
import t from '../engine/tsl';
import { contains, segmentDistance } from '../model/rooms';
import { PLOT, toLot, type Frame } from '../model/town';
import type { LotDoc, Vec2 } from '../model/types';
import { GROUND, GROUND_MID } from './land';
import { Lawn, lawnGround } from './lawn';
import { buildSite, dug } from './site';
import { lightTree, type TreeShape } from './tree';

const { attribute, fwidth, mix, normalLocal, positionLocal, positionWorld, sin, smoothstep, texture, time, uv, vec3, frontFacing, normalView, select } = t;

interface Species { name: string; models: string[]; leaves: string; trunk?: number; solid?: number }
const SPECIES = species as Record<string, Species>;

/** The lot around the buildings: ground, lawn, planting, walks and fences. */
export class Grounds {
  private readonly far = new PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2);
  private siteKey = '';
  private readonly siteGroup = new Group();
  private siteSolid: BufferGeometry[] = [];
  private houses: Vec2[][] = [];
  private bare: Vec2[][] = [];
  private planted: { mesh: InstancedMesh; at: Matrix4[]; tall: boolean }[] = [];
  private lawn!: Lawn;
  private readonly loader: GLTFLoader;
  private readonly forward = new Vector3();

  constructor(readonly engine: Engine, public lot: LotDoc, private readonly alone = false) {
    this.loader = new GLTFLoader().setKTX2Loader(engine.materials.textures.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  async load(): Promise<void> {
    const { engine, lot } = this;
    const { materials } = engine;
    const tex = materials.textures;
    const leafKinds = [...new Set(Object.values(SPECIES).map((s) => s.leaves))];
    await Promise.all(['lawn-c'].map((n) => tex.load(n)));
    await Promise.all(leafKinds.flatMap((k) => [tex.load(`leaves-${k}-c`)]));

    engine.scene.add(this.siteGroup);

    const ground = this.ground = new Mesh(new PlaneGeometry(...GROUND, 70, 88).rotateX(-Math.PI / 2), this.groundMaterial());
    // The outermost row reaches far out, so that the map from above never shows where the grass ends.
    const rim = ground.geometry.attributes.position!;
    for (let i = 0; i < rim.count; i++) if (Math.abs(rim.getX(i)) > GROUND[0] / 2 - 0.1 || Math.abs(rim.getZ(i)) > GROUND[1] / 2 - 0.1) rim.setXYZ(i, rim.getX(i) * 3, rim.getY(i), rim.getZ(i) * 3);
    ground.geometry.computeBoundingSphere();
    ground.receiveShadow = true;
    inView(ground);
    // For bounced light the lawn is calmer in color: eyes balance out the green it would throw on the ceiling.
    // Many small squares, not one sheet: triangles this large are clipped badly in the capture views and shine through walls.
    const lawn = new PlaneGeometry(90, 90, 24, 24).rotateX(-Math.PI / 2);
    // Trees and houses around the lot hide the brightest band of sky; without them rooms get a hard line of light.
    const trees = new CylinderGeometry(42, 42, 9, 24, 1, true).translate(0, 4.5, 0);
    for (const [g, c] of [[lawn, [0.165, 0.17, 0.14]], [trees, [0.1, 0.115, 0.075]]] as const) g.setAttribute('color', new BufferAttribute(new Float32Array(g.attributes.position!.count * 3).map((_, i) => c[i % 3]!), 3));
    // The ring is seen from inside.
    trees.scale(-1, 1, 1);
    trees.computeVertexNormals();
    const around = new Mesh(mergeGeometries([lawn, trees]), engine.roughMaterial);
    around.receiveShadow = true;
    engine.rough.add(around);
    engine.scene.add(ground);

    const q = engine.quality.name;
    this.lawn = new Lawn(tex.noise, this.green(),
      q === 'low' || q === 'lite' ? 0 : q === 'medium' ? 0.22 : 0.6, q === 'medium' ? 9 : 16);
    for (const m of this.lawn.meshes) engine.scene.add(m);
    if (this.alone) this.surround();
    await this.plant();
    this.sync(lot);
  }

  private ground!: Mesh;
  /** The grass reaches to the hills on every side of the city, not of the open lot. */
  settle(frame: Frame): void {
    const [x, z] = toLot(frame, GROUND_MID);
    this.ground.position.set(x, 0, z);
    this.ground.rotation.y = -frame.yaw;
    this.ground.updateMatrixWorld(true);
  }

  /** Where blades of grass may stand: the whole plot, up to the sidewalk. */
  private green(): { x: number; z0: number; z1: number } { const front = this.lot.size[1] / 2; return { x: PLOT[0] / 2 + 1, z0: front - PLOT[1] - 1, z1: front + 0.2 }; }

  /** Rebuilds steps, walks and fences after an edit, and clears the lawn and shrubs from under the house. */
  sync(lot: LotDoc): void {
    this.lot = lot;
    if (this.plantKey && JSON.stringify(lot.plants) !== this.plantKey) void this.plant();
    const key = JSON.stringify([lot.size, lot.paths, lot.fences, lot.buildings.map((b) => [b.origin, b.rotation, b.steps, b.levels[0]?.elevation, b.levels[0]?.nodes, b.levels[0]?.walls, dug(b).map((o) => [o.item, o.position, o.rotation])])]);
    if (key === this.siteKey) return;
    this.siteKey = key;
    for (const m of this.siteGroup.children) (m as Mesh).geometry.dispose();
    this.siteGroup.clear();
    this.siteSolid.forEach((g) => g.dispose());
    const site = buildSite(lot);
    for (const { finish, geometry } of site.sink.build()) {
      const m = new Mesh(geometry, this.engine.materials.get(finish));
      m.castShadow = m.receiveShadow = true;
      inView(m);
      this.siteGroup.add(m);
    }
    this.engine.refreshSun();
    this.siteSolid = site.collider.build().map((g) => g.geometry);
    this.houses = site.houses;
    this.bare = site.bare;
    this.lawn.setBare(site.bare, this.green());
    this.clear();
  }

  /** Takes plants away from under the house. */
  private clear(): void {
    const gone = new Matrix4().makeScale(0, 0, 0);
    for (const p of this.planted) {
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
    // Set back a little in depth, so streets lying on it stay whole when seen from a tower.
    const m = new MeshLambertNodeMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
    const p = positionWorld.xz;
    const c = texture(textures.get('lawn-c'), p.div(3)).rgb.dot(vec3(0.2126, 0.7152, 0.0722)).div(0.245);
    m.colorNode = lawnGround(textures.noise, p).mul(c.mul(0.4).add(0.6));
    return m;
  }

  /** The leaves of light trees, shared with the woods around the neighborhood. */
  get oakLeaves(): Material { return (this.oak ??= this.leafMaterial('oak')); }
  private oak: Material | null = null;

  private leafMaterial(kind: string): Material {
    const { textures } = this.engine.materials;
    const map = textures.get(`leaves-${kind}-c`);
    const m = new MeshLambertNodeMaterial({ side: DoubleSide });
    const v = attribute('color', 'vec4');
    const c = texture(map, uv());
    // Leaves keep their density far away instead of dissolving.
    const far = smoothstep(0.002, 0.05, fwidth(uv().x));
    m.opacityNode = c.a;
    m.alphaTestNode = mix(0.42, 0.3, far);
    m.colorNode = c.rgb.mul(v.rgb).mul(vec3(0.66, 0.98, 0.5));
    m.aoNode = v.a;
    // The normal set on the model describes the whole crown; both faces of a card share it.
    m.normalNode = select(frontFacing, normalView, normalView.negate());
    const at = positionWorld;
    const sway = sin(time.mul(1.1).add(at.x.mul(0.5)).add(at.z.mul(0.4))).mul(0.016).add(sin(time.mul(3.1).add(at.x.mul(3)).add(at.y.mul(4))).mul(0.005));
    m.positionNode = positionLocal.add(normalLocal.mul(sway).mul(smoothstep(0.4, 3, positionLocal.y)));
    return m;
  }

  /** Trees and brush around the lot, far enough out to close the horizon. */
  private surround(): void {
    let seed = 41;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const [hx, hz] = [this.lot.size[0] / 2, this.lot.size[1] / 2];
    const at: Record<TreeShape, Matrix4[]> = { round: [], tall: [], bush: [] };
    const put = (kind: TreeShape, x: number, z: number, s: number) => at[kind].push(new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromEuler(new Euler(0, rnd() * 6.3, 0)), new Vector3(s, s * (0.9 + rnd() * 0.25), s)));
    const count = this.engine.quality.trees;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.12;
      const d = 34 + rnd() * rnd() * 60 + (i % 3) * 7;
      const [x, z] = [Math.sin(a) * d, Math.cos(a) * d];
      if (Math.abs(x) < hx + 6 && Math.abs(z) < hz + 6) continue;
      put(i % 4 === 1 ? 'tall' : 'round', x, z, 0.95 + rnd() * 0.7);
    }
    const bushes = Math.round(count * 1.3);
    for (let i = 0; i < bushes; i++) {
      const a = (i / bushes) * Math.PI * 2 + rnd() * 0.05;
      const d = 62 + rnd() * 34;
      put('bush', Math.sin(a) * d, Math.cos(a) * d, 4 + rnd() * 3.5);
    }
    const solid = new MeshLambertNodeMaterial({ vertexColors: true });
    const leaves = this.oakLeaves;
    for (const kind of Object.keys(at) as TreeShape[]) {
      const tree = lightTree(kind);
      for (const [g, m] of [[tree.solid, solid], [tree.leaves, leaves]] as const) {
        const mesh = new InstancedMesh(g, m, at[kind].length);
        at[kind].forEach((x, i) => mesh.setMatrixAt(i, x));
        mesh.computeBoundingSphere();
        inView(mesh);
        this.engine.scene.add(mesh);
      }
    }
  }

  private readonly models = new Map<string, Promise<Object3D>>();
  private readonly leaf = new Map<string, Material>();
  private plantKey = '';

  /** Plants the lot's own list again. */
  private async plant(): Promise<void> {
    const { engine } = this;
    const key = JSON.stringify(this.lot.plants);
    this.plantKey = key;
    const groups = new Map<string, { model: string; leaves: string; at: Matrix4[]; tall: boolean }>();
    const put = (model: string, leaves: string, x: number, z: number, scale: number, turn: number, tall: boolean) => {
      const g = groups.get(model) ?? { model, leaves, at: [], tall };
      g.at.push(new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromEuler(new Euler(0, turn, 0)), new Vector3(scale, scale, scale)));
      groups.set(model, g);
    };
    for (const p of this.lot.plants) {
      const s = SPECIES[p.species];
      if (!s) throw new Error(`Unknown plant: ${p.species}`);
      put(s.models[(p.variant ?? 0) % s.models.length]!, s.leaves, ...p.position, p.scale, p.rotation, !!s.trunk);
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
    // A newer edit may have planted something else while the models loaded.
    if (key !== this.plantKey) return;
    for (const p of this.planted) { p.mesh.removeFromParent(); p.mesh.dispose(); }
    this.planted = [];
    for (const { g, scene } of made) {
      scene.traverse((n) => {
        const src = n as Mesh;
        if (!src.isMesh) return;
        const isLeaf = (src.material as Material).name.startsWith('leaves');
        if (isLeaf && !leaf.has(g.leaves)) leaf.set(g.leaves, this.leafMaterial(g.leaves));
        const m = new InstancedMesh(src.geometry, isLeaf ? leaf.get(g.leaves)! : bark, g.at.length);
        const at = g.at.map((x) => x.clone().multiply(src.matrixWorld));
        at.forEach((x, i) => m.setMatrixAt(i, x));
        this.planted.push({ mesh: m, at, tall: g.tall });
        m.castShadow = m.receiveShadow = true;
        m.computeBoundingSphere();
        inView(m);
        m.visible = !(g.tall && this.off);
        engine.scene.add(m);
      });
    }
    this.clear();
    this.engine.refreshSun();
    this.engine.lamps.refreshShadows();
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
