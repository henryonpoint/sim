import { type DataTexture, DoubleSide, Group, InstancedBufferAttribute, type InstancedBufferGeometry, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, MeshBasicNodeMaterial, type MeshLambertNodeMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import { PEOPLE_LAYER } from '../engine/engine';
import t, { type N } from '../engine/tsl';
import { Body, type Act } from '../live/body';
import { CAST, type Kind } from '../live/looks';
import { MANNERS, mannerOf } from '../live/manners';
import { COLORS, figureOf, lookUp, paintOf, table, writePalette } from '../live/figure';
import { DrawnMaterial } from '../live/ink';
import { PACE, type Doing, type Person } from './walkers';

const { Fn, attribute, float, floor, int, ivec2, length, mix, positionLocal, smoothstep, textureLoad, transformNormalToView, uniform, varyingProperty, vec2, vec3, vec4 } = t;

/** Stretches of movement taken from the real body once, at the start: how many poses, and how many a second. */
const CLIPS: Record<Doing, { act: Act; frames: number; rate: number }> = {
  walk: { act: 'none', frames: 44, rate: 0 },
  stand: { act: 'none', frames: 64, rate: 6 },
  talk: { act: 'talk', frames: 72, rate: 9 },
  wave: { act: 'wave', frames: 14, rate: 14 / ((2 * Math.PI) / 9) },
  sit: { act: 'sit', frames: 48, rate: 5 },
};
const ORDER = Object.keys(CLIPS) as Doing[];
const LENGTH = ORDER.reduce((s, d) => s + CLIPS[d].frames, 0);
const FROM = Object.fromEntries(ORDER.map((d, i) => [d, ORDER.slice(0, i).reduce((s, q) => s + CLIPS[q].frames, 0)])) as Record<Doing, number>;
/** Every pose of every clip as three rows of a matrix per joint, once for each manner. */
const KINDS: Kind[] = ['her', 'his'];
function film(): { poses: DataTexture; hip: Record<Kind, number> } {
  const hip = { her: 1, his: 1 };
  let poses: DataTexture | null = null;
  KINDS.forEach((kind, nth) => {
  const body = new Body({ ...CAST.find((c) => c.kind === kind)!, tall: 1 });
  hip[kind] = body.hip;
  const { skeleton } = body.mesh;
  const joints = skeleton.bones.length;
  poses ??= table(joints * 3, LENGTH * MANNERS.length * KINDS.length);
  const out = poses.image.data as Float32Array;
  MANNERS.forEach((manner, r) => {
    body.manner = manner;
    for (const d of ORDER) {
      const { act, frames, rate } = CLIPS[d];
      body.act = act;
      body.time = 3;
      const walk = d === 'walk';
      for (let i = 0; i < 6; i++) body.update(0.5, walk ? PACE : 0);
      const before = body.phase;
      body.update(0.5, walk ? PACE : 0);
      const moved = body.phase - before;
      body.time = 3;
      for (let i = 0; i < frames; i++) {
        // Half a second at once, so that nothing is left of the pose before.
        if (walk) { body.phase = (i / frames) * Math.PI - moved; body.time = 3; } else body.time = 3 + i / rate - 0.5;
        body.update(0.5, walk ? PACE : 0);
        body.group.updateMatrixWorld(true);
        skeleton.update();
        const row = ((nth * MANNERS.length + r) * LENGTH + FROM[d] + i) * joints * 12;
        for (let j = 0; j < joints; j++) for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) out[row + j * 12 + a * 4 + b] = skeleton.boneMatrices![j * 16 + b * 4 + a]!;
      }
    }
  });
  body.dispose();
  });
  return { poses: poses!, hip };
}

/** What the picture remembers of each person from one frame to the next. */
export interface Figure { was: Doing; now: Doing; time: number; /** 0 on their feet, 1 on a seat. */ low: number; lit: number; sunny: boolean; body: Body | null }
export const figure = (id: number): Figure => ({ was: 'stand', now: 'stand', time: id * 3.7, low: 0, lit: 0, sunny: true, body: null });

/**
 * People seen from a few steps away: a simpler figure whose poses come from a
 * texture, so that everyone in the same outfit is a single draw and moving costs
 * the processor next to nothing.
 */
export class Crowd {
  readonly group = new Group();
  private readonly meshes = new Map<number, { mesh: Mesh; shape: InstancedBufferGeometry; both: InstancedInterleavedBuffer; place: InterleavedBufferAttribute; frame: InterleavedBufferAttribute }>();
  private readonly shade: InstancedMesh;
  private readonly lit: InstancedBufferAttribute;
  private readonly long = uniform(1);
  private readonly poses: DataTexture;
  private readonly palette: DataTexture;
  readonly hip: Record<Kind, number>;

  constructor(people: Person[]) {
    const { poses, hip } = film();
    this.poses = poses;
    this.hip = hip;
    this.palette = table(COLORS + 1, people.length);
    for (const p of people) {
      writePalette(this.palette, p.id, p.look);
      (this.palette.image.data as Float32Array).set([p.look.tall ?? 1, 0, 0, 0], (p.id * (COLORS + 1) + COLORS) * 4);
    }
    const m = this.material();
    // Everybody with the same face and clothes is one draw.
    CAST.forEach((look, who) => {
      const many = people.filter((p) => p.id % CAST.length === who).length;
      if (!many) return;
      const g = figureOf(look, true);
      const both = new InstancedInterleavedBuffer(new Float32Array(many * 8), 8);
      const [place, frame] = [new InterleavedBufferAttribute(both, 4, 0), new InterleavedBufferAttribute(both, 4, 4)];
      g.setAttribute('place', place);
      g.setAttribute('frame', frame);
      g.instanceCount = 0;
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.visible = false;
      mesh.layers.set(PEOPLE_LAYER);
      this.group.add(mesh);
      this.meshes.set(who, { mesh, shape: g, both, place, frame });
    });
    [this.shade, this.lit] = this.shades(people.length);
  }

  private material(): MeshLambertNodeMaterial {
    const m = new DrawnMaterial();
    m.side = DoubleSide;
    const normal = varyingProperty('vec3', 'vPersonNormal');
    const who = () => int(floor(attribute('frame', 'vec4').w.add(0.01)));
    const own = () => textureLoad(this.palette, ivec2(int(COLORS), who()));
    const paint = paintOf(m, (slot) => lookUp(this.palette, who())(slot), () => { const k = attribute('frame', 'vec4').w.fract().mul(4).add(0.1).floor(); return vec3(k.equal(1).select(float(1), float(0)), k.equal(2).select(float(0.8), float(0)), float(0.2)); });
    m.positionNode = Fn(() => {
      const moved = paint();
      const [place, frame, joint, weight] = [attribute('place', 'vec4'), attribute('frame', 'vec4'), attribute('joint', 'vec4'), attribute('weight', 'vec4')];
      const row = [vec4(0).toVar(), vec4(0).toVar(), vec4(0).toVar()];
      const [a, b] = [int(frame.x.add(0.5)).toVar(), int(frame.y.add(0.5)).toVar()];
      for (const k of ['x', 'y', 'z', 'w']) {
        const j = int(joint[k].mul(255).add(0.5)).mul(3).toVar();
        const w = weight[k];
        row.forEach((r, i) => r.addAssign(mix(textureLoad(this.poses, ivec2(j.add(i), a)), textureLoad(this.poses, ivec2(j.add(i), b)), frame.z).mul(w)));
      }
      const [p, n] = [vec4(attribute('position', 'vec3').add(moved), 1), vec4(attribute('normal', 'vec4').xyz, 0)];
      const at = vec3(row[0]!.dot(p), row[1]!.dot(p), row[2]!.dot(p)).mul(own().x).toVar();
      const up = vec3(row[0]!.dot(n), row[1]!.dot(n), row[2]!.dot(n)).toVar();
      const [s, c] = [place.w.sin().toVar(), place.w.cos().toVar()];
      const spin = (v: N) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
      normal.assign(spin(up));
      return spin(at).add(place.xyz);
    })();
    m.normalNode = transformNormalToView(normal.normalize()).normalize();
    return m;
  }

  /** Soft shade at everybody's feet, and in the sun a figure lying away from the light: `Shade`, for many at once. */
  private shades(n: number): [InstancedMesh, InstancedBufferAttribute] {
    const m = new MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const p = varyingProperty('vec2', 'vShadeAt');
    const g = new PlaneGeometry(1.1, 3.8).rotateX(-Math.PI / 2).translate(0, 0, 1.4);
    const lit = new InstancedBufferAttribute(new Float32Array(n), 1);
    g.setAttribute('lit', lit);
    m.positionNode = Fn(() => { const q = attribute('position', 'vec3'); p.assign(vec2(q.x, q.z)); return positionLocal; })();
    const under = smoothstep(0.08, 0.42, length(p)).oneMinus().mul(0.5);
    const f = p.y.div(this.long);
    const wide = mix(0.13, 0.23, smoothstep(0.2, 0.62, f)).mul(smoothstep(0.8, 0.86, f).mul(0.5).oneMinus());
    const soft = mix(0.03, 0.1, f.clamp(0, 1));
    const body = smoothstep(wide.sub(soft), wide.add(soft), p.x.abs()).oneMinus().mul(smoothstep(-0.12, 0.04, p.y)).mul(smoothstep(0.92, 1.03, f).oneMinus());
    m.opacityNode = under.max(body.mul(attribute('lit', 'float')).mul(0.55));
    const mesh = new InstancedMesh(g, m, n);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.layers.set(PEOPLE_LAYER);
    this.group.add(mesh);
    return [mesh, lit];
  }

  /** The pose of someone right now: two rows of the film and how far between them. */
  private pose(p: Person, f: Figure): [number, number, number] {
    const base = (KINDS.indexOf(p.look.kind) * MANNERS.length + mannerOf(p.look)) * LENGTH;
    const at = (d: Doing): [number, number] => {
      const { frames, rate } = CLIPS[d];
      if (d === 'walk') return [FROM[d], ((((p.phase / Math.PI) % 1) + 1) % 1) * frames];
      if (d === 'wave') return [FROM[d], (f.time * rate) % frames];
      // There and back again, so the end always meets the beginning.
      const k = (f.time * rate) % (2 * (frames - 1));
      return [FROM[d], k < frames - 1 ? k : 2 * (frames - 1) - k];
    };
    const [from, k] = at(f.now);
    const { frames } = CLIPS[f.now];
    if (p.since < 0.28 && f.was !== f.now) { const [g, q] = at(f.was); return [base + g + Math.floor(q) % CLIPS[f.was].frames, base + from + Math.floor(k) % frames, p.since / 0.28]; }
    return [base + from + (Math.floor(k) % frames), base + from + ((Math.floor(k) + 1) % frames), k % 1];
  }

  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  /** `near` are the ones a full body stands in for; they only leave their shade here. */
  draw(seen: [Person, Figure, number][], sun: Vector3): void {
    for (const x of this.meshes.values()) x.shape.instanceCount = 0;
    this.shade.count = 0;
    const flat = Math.hypot(sun.x, sun.z);
    this.long.value = Math.min(3.2, Math.max(0.35, (1.75 * flat) / Math.max(sun.y, 0.05)));
    this.q.setFromAxisAngle(this.v.set(0, 1, 0), Math.atan2(-sun.x, -sun.z));
    for (const [p, f, y] of seen) {
      if (f.low < 0.5) {
        this.m.compose(this.v.set(p.x, p.y + 0.022, p.z), this.q, this.one);
        this.lit.setX(this.shade.count, f.lit);
        this.shade.setMatrixAt(this.shade.count++, this.m);
      }
      if (f.body) continue;
      const x = this.meshes.get(p.id % CAST.length)!;
      const i = x.shape.instanceCount++;
      const [a, b, k] = this.pose(p, f);
      x.place.setXYZW(i, p.x, y, p.z, p.yaw);
      // Eyes shut now and then; the mouth moves for words.
      const [w, g] = [(f.time * 0.29) % 1, f.time * 9.3];
      const mood = Math.abs(w - 0.5) < 0.02 ? 1 : (f.now === 'talk' && p.says) || f.now === 'wave' ? (f.now === 'wave' || Math.sin(g) > 0 ? 2 : 0) : 0;
      x.frame.setXYZW(i, a, b, k, p.id + mood / 4);
    }
    for (const x of this.meshes.values()) { x.mesh.visible = x.shape.instanceCount > 0; if (x.mesh.visible) x.both.needsUpdate = true; }
    this.shade.visible = this.shade.count > 0;
    this.shade.instanceMatrix.needsUpdate = this.lit.needsUpdate = true;
  }
  dispose(): void {
    this.group.removeFromParent();
    this.poses.dispose();
    this.palette.dispose();
    for (const x of this.group.children as Mesh[]) { x.geometry.dispose(); (x.material as MeshLambertNodeMaterial).dispose(); }
    this.shade.dispose();
  }
}
