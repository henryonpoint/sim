import {
  Color, CylinderGeometry, DoubleSide, Euler, InstancedMesh, Matrix4, Mesh, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import species from '../content/plants.json';
import { showIn, type Engine } from '../engine/engine';
import t, { type N } from '../engine/tsl';
import type { LotDoc } from '../model/types';
import { Lawn, lawnGround } from './lawn';
import { buildSite } from './site';

const { attribute, fwidth, mix, normalLocal, normalMap, positionLocal, positionWorld, sin, smoothstep, texture, time, uv, vec3, frontFacing, normalView, select, normalWorld } = t;

interface Species { name: string; models: string[]; far?: string; leaves: string; trunk?: number; solid?: number }
const SPECIES = species as Record<string, Species>;

/** The lot around the buildings: ground, lawn, planting, walks and fences. */
export class Grounds {
  private readonly solid: BufferGeometry[] = [];
  private lawn!: Lawn;
  private readonly loader: GLTFLoader;
  private readonly forward = new Vector3();

  constructor(readonly engine: Engine, readonly lot: LotDoc) {
    this.loader = new GLTFLoader().setKTX2Loader(engine.materials.textures.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  async load(): Promise<void> {
    const { engine, lot } = this;
    const { materials } = engine;
    const tex = materials.textures;
    const leafKinds = [...new Set(Object.values(SPECIES).map((s) => s.leaves))];
    await Promise.all(['lawn-c', 'lawn-n'].map((n) => tex.load(n)));
    await Promise.all(leafKinds.flatMap((k) => [tex.load(`leaves-${k}-c`), tex.load(`leaves-${k}-n`)]));

    const site = buildSite(lot);
    for (const { finish, geometry } of site.sink.build()) {
      const m = new Mesh(geometry, materials.get(finish));
      m.castShadow = m.receiveShadow = true;
      showIn(m, 'view');
      engine.scene.add(m);
    }
    this.solid.push(...site.collider.build().map((g) => g.geometry), new PlaneGeometry(240, 240).rotateX(-Math.PI / 2));

    const ground = new Mesh(new PlaneGeometry(700, 700).rotateX(-Math.PI / 2), this.groundMaterial());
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
    this.lawn = new Lawn(tex.noise, site.bare, { x: lot.size[0] / 2 + 14, z0: -lot.size[1] / 2 - 8, z1: lot.size[1] / 2 + 6 },
      q === 'low' ? 0.35 : q === 'medium' ? 0.65 : 1, q === 'low' ? 9 : q === 'medium' ? 14 : 20);
    engine.scene.add(...this.lawn.meshes);
    await this.plant();
  }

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

  private async plant(): Promise<void> {
    const { engine } = this;
    const groups = new Map<string, { model: string; leaves: string; at: Matrix4[]; far: boolean }>();
    const put = (model: string, leaves: string, x: number, z: number, scale: number, turn: number, far = false) => {
      const key = far ? `${model}|far` : model;
      const g = groups.get(key) ?? { model, leaves, at: [], far };
      g.at.push(new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromEuler(new Euler(0, turn, 0)), new Vector3(scale, scale, scale)));
      groups.set(key, g);
    };
    for (const p of this.lot.plants) {
      const s = SPECIES[p.species];
      if (!s) throw new Error(`Unknown plant: ${p.species}`);
      put(s.models[(p.variant ?? 0) % s.models.length]!, s.leaves, ...p.position, p.scale, p.rotation);
      const r = s.trunk ?? s.solid;
      if (r) this.solid.push(new CylinderGeometry(r * p.scale, r * p.scale, 2, 8).translate(p.position[0], 1, p.position[1]));
    }
    // The neighborhood's own trees, far enough out to close the horizon.
    let seed = 41;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const [hx, hz] = [this.lot.size[0] / 2, this.lot.size[1] / 2];
    const count = engine.quality.name === 'low' ? 60 : 110;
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
    const leaf = new Map<string, Material>();
    await Promise.all([...groups.values()].map(async (g) => {
      const scene = (await this.loader.loadAsync(`${import.meta.env.BASE_URL}assets/models/${g.model}.glb`)).scene;
      scene.updateMatrixWorld(true);
      scene.traverse((n) => {
        const src = n as Mesh;
        if (!src.isMesh) return;
        const isLeaf = (src.material as Material).name.startsWith('leaves');
        if (isLeaf && !leaf.has(g.leaves)) leaf.set(g.leaves, this.leafMaterial(g.leaves));
        const m = new InstancedMesh(src.geometry, isLeaf ? leaf.get(g.leaves)! : bark, g.at.length);
        g.at.forEach((x, i) => m.setMatrixAt(i, x.clone().multiply(src.matrixWorld)));
        m.castShadow = !g.far;
        m.receiveShadow = true;
        m.computeBoundingSphere();
        showIn(m, 'view');
        engine.scene.add(m);
      });
    }));
  }

  colliders(): BufferGeometry[] {
    return this.solid;
  }

  tick(_dt: number, eye: Vector3): void {
    this.lawn.update(eye, this.engine.camera.getWorldDirection(this.forward));
  }
}
