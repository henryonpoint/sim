import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, MeshLambertNodeMaterial, Quaternion, Vector3, type Material,
} from 'three/webgpu';
import { inView, type Engine } from '../engine/engine';
import { isLight } from '../engine/quality';
import t from '../engine/tsl';
import { frameOf, toTown, type Frame, type Plot, type TownDoc } from '../model/town';
import type { LotDoc, Vec2 } from '../model/types';
import type { Crew } from '../town/crew';
import type { Facade } from './facade';
import { buildStreets, type Streets } from './streets';
import { lightTree, type TreeShape } from './tree';

const { attribute, float, fract, mix, positionLocal, positionWorld, sin, smoothstep, texture, time, uniform, uv, vec3 } = t;

const UP = new Vector3(0, 1, 0);
/** Light trees that stand in for the ones people plant. */
const STAND_IN: Record<string, { kind: TreeShape; scale: number }> = { 'live-oak': { kind: 'round', scale: 1 }, 'crape-myrtle': { kind: 'tall', scale: 0.62 }, holly: { kind: 'bush', scale: 1 } };

interface Front { key: string; mesh: Mesh | null; solid: Float32Array | null; lot: LotDoc | null; frame: Frame;
  /** Still standing until the new one is drawn. */
  prior: Mesh | null }

/**
 * Everything around the open lot: the street, the river, the woods and the
 * neighbors' homes. It is laid out once and then moved as a whole, so that the
 * open lot always lies in the middle of the world.
 */
export class TownView {
  readonly group = new Group();
  private readonly fronts = new Map<string, Front>();
  private readonly glow = uniform(0);
  private readonly pool = uniform(0);
  private readonly shade = uniform(0.3);
  private streets: Streets | null = null;
  private road: Mesh | null = null;
  private river: Mesh | null = null;
  private hills: Mesh | null = null;
  private pools: Mesh | null = null;
  private trees: InstancedMesh[] = [];
  private readonly shapes = new Map<string, ReturnType<typeof lightTree>>();
  private waysKey = '';
  private here = '';
  private readonly plain: Material;
  private readonly bark = new MeshLambertNodeMaterial({ vertexColors: true });

  constructor(private readonly engine: Engine, private readonly crew: Crew, private readonly leaves: Material) {
    const m = new MeshLambertNodeMaterial();
    const c = attribute('color', 'vec4');
    // Lap siding is drawn as a thin shadow under every board.
    const board = fract(positionLocal.y.div(0.127));
    const line = smoothstep(0, 0.14, board).mul(0.26).add(0.74).add(board.mul(0.05));
    m.colorNode = c.rgb.mul(mix(float(1), line, c.a.negate().clamp(0, 1)));
    m.emissiveNode = vec3(1, 0.72, 0.42).mul(c.a.max(0)).mul(this.glow);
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
  private static shape(position: ArrayLike<number>, normal: ArrayLike<number>, color: ArrayLike<number>): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(color), 4));
    g.computeBoundingSphere();
    return g;
  }

  /** Redraws the front of one plot if its home looks different now. */
  async show(plot: Plot, lot: LotDoc | null): Promise<boolean> {
    const key = lot ? JSON.stringify([lot.size, lot.buildings, lot.paths, lot.fences, lot.plants]) : '';
    const old = this.fronts.get(plot.id);
    if (old?.key === key) return false;
    const f: Front = { key, mesh: null, solid: null, lot, frame: frameOf(plot, lot), prior: old?.mesh ?? old?.prior ?? null };
    this.fronts.set(plot.id, f);
    const made: Facade | null = lot ? await this.crew.facade(lot).catch((e) => { console.error('A home could not be drawn from outside', e); return null; }) : null;
    // A newer home may have taken the plot meanwhile.
    if (this.fronts.get(plot.id) !== f) return false;
    if (f.prior) { f.prior.removeFromParent(); f.prior.geometry.dispose(); f.prior = null; }
    if (made?.position.length) {
      f.mesh = this.mesh(TownView.shape(made.position, made.normal, made.color), this.plain);
      f.mesh.matrixAutoUpdate = false;
      f.mesh.matrix.makeRotationY(f.frame.turn * Math.PI).setPosition(f.frame.x, 0, f.frame.z);
      f.mesh.visible = plot.id !== this.here;
      f.mesh.updateMatrixWorld(true);
      f.solid = made.solid;
    }
    return true;
  }

  /** Lays the street, with a dip in the curb at every driveway. */
  pave(here: string, open: LotDoc, at: Frame): void {
    const lots = [...this.fronts].map(([id, f]) => (id === here ? { frame: at, lot: open } : { frame: f.frame, lot: f.lot }));
    const key = JSON.stringify(lots.map((l) => [l.frame, l.lot?.paths]));
    if (key !== this.waysKey) {
      this.waysKey = key;
      this.streets = buildStreets(lots, this.engine.quality.trees * 2.4);
      const { paint, water, lamps, hills } = this.streets;
      for (const m of [this.road, this.river, this.pools, this.hills]) if (m) { m.removeFromParent(); m.geometry.dispose(); }
      this.road = this.mesh(TownView.shape(paint.position, paint.normal, paint.color), this.plain);
      this.hills = this.mesh(TownView.shape(hills.position, smooth(hills.position), hills.color), this.plain);
      this.hills.receiveShadow = false;
      this.river = this.stream(water);
      this.pools = this.light(lamps);
    }
  }

  private waterMaterial: Material | null = null;
  private stream(w: Streets['water']): Mesh {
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

  private readonly disc = new CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  private discMaterial: Material | null = null;
  /** Every tree outside the open lot, and a soft patch of shade under each. */
  private plant(): void {
    if (!this.streets) return;
    const at: Record<TreeShape, Matrix4[]> = { round: [], tall: [], bush: [] };
    const under: Matrix4[] = [];
    const put = (kind: TreeShape, [x, z]: Vec2, s: number, k: number) => {
      at[kind].push(new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromAxisAngle(UP, k * 2.4), new Vector3(s, s * (0.92 + ((k * 7) % 10) / 45), s)));
      const r = (kind === 'round' ? 3.3 : kind === 'tall' ? 2.4 : 1.15) * s;
      under.push(new Matrix4().makeScale(r, 1, r).setPosition(x, 0.135, z));
    };
    this.streets.trees.forEach((q, i) => put(q.kind, q.at, q.scale, i));
    for (const [id, f] of this.fronts) if (id !== this.here) f.lot?.plants.forEach((q, i) => { const s = STAND_IN[q.species]; if (s) put(s.kind, toTown(f.frame, q.position), s.scale * q.scale, i); });
    for (const m of this.trees) { m.removeFromParent(); m.dispose(); }
    this.trees = [];
    const add = (g: BufferGeometry, m: Material, list: Matrix4[]) => {
      if (!list.length) return;
      const mesh = new InstancedMesh(g, m, list.length);
      list.forEach((x, i) => mesh.setMatrixAt(i, x));
      mesh.computeBoundingSphere();
      inView(mesh);
      this.group.add(mesh);
      this.trees.push(mesh);
    };
    const light = isLight(this.engine.quality);
    for (const kind of Object.keys(at) as TreeShape[]) {
      // The woods are far from every place to stand, and do with simpler trees.
      const away = (m: Matrix4) => kind !== 'bush' && (m.elements[14]! < -96 || m.elements[14]! > 74 || Math.abs(m.elements[12]!) > 150);
      for (const coarse of [false, true]) {
        const key = `${kind} ${coarse}`;
        let shape = this.shapes.get(key);
        if (!shape) this.shapes.set(key, (shape = lightTree(kind, 7, coarse)));
        // In three stretches along the street, so that what lies behind the camera is left out.
        const cuts = kind === 'round' ? [-1e9, -45, 45, 1e9] : [-1e9, 1e9];
        for (let i = 1; i < cuts.length; i++) {
          const some = at[kind].filter((m) => away(m) === coarse && m.elements[12]! >= cuts[i - 1]! && m.elements[12]! < cuts[i]!);
          add(shape.solid, this.bark, some);
          if (!light) add(shape.leaves, this.leaves, some);
          // On light settings the woods do without separate leaves.
          else if (!coarse) add(shape.leaves, this.leaves, some.filter((m) => Math.abs(m.elements[14]!) < 56 && Math.abs(m.elements[12]!) < 132));
        }
      }
    }
    if (!this.discMaterial) {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      const r = uv().sub(0.5).length().mul(2);
      m.colorNode = vec3(0);
      m.opacityNode = smoothstep(1, 0.25, r).mul(this.shade);
      this.discMaterial = m;
    }
    add(this.disc, this.discMaterial, under);
  }

  /** From straight above, trees and pools of light only hide the plan. */
  plan(on: boolean): void { for (const m of this.trees) m.visible = !on; this.flat = on; }
  private flat = false;

  /** Makes one plot the middle of the world and takes its stand-in away. */
  stand(town: TownDoc, frame: Frame): void {
    this.here = town.here;
    for (const [id, f] of this.fronts) { const m = f.mesh ?? f.prior; if (m) m.visible = id !== town.here; }
    this.group.matrix.copy(new Matrix4().makeTranslation(frame.x, 0, frame.z).multiply(new Matrix4().makeRotationY(frame.turn * Math.PI)).invert());
    this.group.updateMatrixWorld(true);
    this.plant();
  }

  /** Everything solid outside the open lot, in the open lot's own terms. */
  colliders(): BufferGeometry[] {
    const all: Float32Array[] = [];
    const v = new Vector3();
    const add = (from: ArrayLike<number>, m: Matrix4) => {
      const out = new Float32Array(from.length);
      for (let i = 0; i < from.length; i += 3) v.set(from[i]!, from[i + 1]!, from[i + 2]!).applyMatrix4(m).toArray(out, i);
      all.push(out);
    };
    if (this.streets) {
      add(this.streets.paint.solid, this.group.matrix);
      const post: number[] = [];
      for (const { at: [x, z], scale, kind } of this.streets.trees) if (kind !== 'bush' && Math.abs(x) < 145 && z < 75) post.push(...column(x, z, 0.26 * scale));
      for (const [id, f] of this.fronts) if (id !== this.here) for (const q of f.lot?.plants ?? []) if (STAND_IN[q.species]?.kind !== 'bush') post.push(...column(...toTown(f.frame, q.position), 0.28 * q.scale));
      add(post, this.group.matrix);
    }
    for (const [id, f] of this.fronts) if (id !== this.here && f.solid && f.mesh) add(f.solid, this.group.matrix.clone().multiply(f.mesh.matrix));
    return all.filter((a) => a.length).map((a) => new BufferGeometry().setAttribute('position', new BufferAttribute(a, 3)));
  }

  /** Windows and street lamps come on as the light goes. */
  tick(): void {
    const sky = this.engine.sky.light.total[1];
    const dusk = 1 - Math.min(1, Math.max(0, (sky - 0.12) / 1.1));
    const e = Math.max(1e-4, this.engine.exposure.value);
    this.glow.value = (dusk * 0.95) / e;
    this.pool.value = (dusk * 0.3) / e;
    this.shade.value = 0.42 * (1 - dusk * 0.6);
    if (this.pools) this.pools.visible = dusk > 0.01 && !this.flat;
  }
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
