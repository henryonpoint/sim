import { Bone, type BufferGeometry, DoubleSide, Group, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3 } from 'three/webgpu';
import { drop, PEOPLE_LAYER } from '../engine/engine';
import t, { type N } from '../engine/tsl';
import { COLORS, doc, figureOf, jointsOf, lookUp, paintOf, table, writePalette, type Look } from './figure';
import { DrawnMaterial } from './ink';
import { MANNERS, mannerOf, stepAt, type Manner } from './manners';
export { loadPeople, type Look } from './figure';

export type Act = 'none' | 'sit' | 'lie' | 'reach' | 'wash' | 'cook' | 'shower' | 'bathe' | 'eat' | 'wave' | 'talk' | 'dance' | 'read' | 'smell' | 'hug' | 'swing';

const PARENT: Record<string, string> = {
  torso: 'hips', chest: 'torso', neck: 'chest', head: 'neck', clav0: 'chest', arm0: 'clav0', fore0: 'arm0', hand0: 'fore0', clav1: 'chest', arm1: 'clav1', fore1: 'arm1', hand1: 'fore1',
  thigh0: 'hips', shin0: 'thigh0', foot0: 'shin0', thigh1: 'hips', shin1: 'thigh1', foot1: 'shin1', tail: 'head', hem: 'hips',
};
/** Limbs hang straight down when their joint is at rest; this is where the next joint lies in the model. */
const TOWARD: Record<string, string> = { arm0: 'fore0', fore0: 'hand0', hand0: 'tip0', arm1: 'fore1', fore1: 'hand1', hand1: 'tip1', thigh0: 'shin0', shin0: 'foot0', thigh1: 'shin1', shin1: 'foot1' };
const DOWN = new Vector3(0, -1, 0);
const { PI, sin, cos, exp, max, min, abs } = Math;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));
const ss = (a: number, b: number, x: number) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
/** Now and then, for a while, softly in and out: every `every` seconds, a share `part` of the time. */
const spell = (time: number, every: number, part: number) => { const k = (((time / every) % 1) + 1) % 1; return ss(0, 0.12, k) * (1 - ss(part, part + 0.12, k)); };

/** Where each body has got to, and how fast it is getting there. */
type Pose = Record<string, number>;

/** Up to this many full bodies at once have their colors in one table. */
const ROWS = 48;
let shared: DrawnMaterial | null = null;
let palette: ReturnType<typeof table> | null = null;
const taken = new Set<number>();
function paint(): DrawnMaterial {
  if (shared) return shared;
  palette ??= table(COLORS, ROWS);
  const own = (first: unknown, pick: (b: Body) => unknown): N => t.uniform(first as never).onObjectUpdate(({ object }: { object: { userData: { body?: Body } } }) => (object.userData.body ? pick(object.userData.body) : first));
  const [row, mood, glow] = [own(0, (b) => b.row), own(new Vector3(), (b) => b.mood), own(0, (b) => b.glow)];
  const m = new DrawnMaterial();
  m.side = DoubleSide;
  const vertex = paintOf(m, lookUp(palette, t.int(row.add(0.5))), () => mood);
  m.positionNode = t.Fn(() => t.positionLocal.add(vertex()))();
  m.emissiveNode = t.diffuseColor.rgb.mul(glow);
  return (shared = m);
}

/** What of a look is shape; the rest is color and size. */
const cutOf = ({ colors: _c, prints: _p, tall: _t, ...cut }: Look): string => JSON.stringify(Object.entries(cut).sort());

/**
 * A person, moved by code. Faces -Z when `group.rotation.y` is 0, like the camera.
 * Everyone in the world wears one, the player included.
 */
export class Body {
  readonly group = new Group();
  act: Act = 'none';
  /** Something in the hands, and whether it is being eaten; both go with sitting and walking alike. */
  holding = false;
  eating = false;
  /** For people in town: where the head turns, a raised hand and a moving mouth, whatever else they do. */
  gaze: number | null = null;
  waving = false;
  says = false;
  /** Where the stride and everything slower have got to. */
  phase = 0;
  time = Math.random() * 20;
  /** The hand that holds it: 0 to eat from it with the other, 1 to bring it to the mouth. */
  grip: 0 | 1 = 0;
  /** On a swing: 1 on the way forward, -1 on the way back. */
  sway = 0;
  /** Which row of colors, and how the face looks right now: eyes shut, mouth open, smiling. */
  readonly row: number;
  readonly mood = new Vector3();
  /** A little light of their own, for seeing a face well while it is being changed. */
  glow = 0;
  /** The way of moving; the crowd's film sets it to record every one. */
  manner: Manner;
  private stride = 0;
  private readonly bones: Record<string, Bone> = {};
  readonly mesh: SkinnedMesh;
  private readonly at: Pose = {};
  private readonly going: Pose = {};
  /** Height of the hips when standing, and the lengths that keep feet on the ground. */
  hip = 1;
  private thigh = 0.4;
  private shin = 0.4;
  eyes = 1.6;
  private readonly wide: number;
  private was = { yaw: 0, speed: 0, air: false, known: false };
  private turning = 0;
  private push = 0;

  constructor(public look: Look) {
    const { joints } = doc(), where = jointsOf(look.kind);
    const at = (n: string) => new Vector3(...where[n]!);
    this.manner = MANNERS[mannerOf(look)]!;
    // Thick clothes keep the arms a little away from the body.
    this.wide = /hoodie|zipHoodie|jacket|sweater|cardigan/i.test(look.top) ? 0.05 : 0;
    // Each joint gets a frame in which its limb hangs straight down, so poses read the same for every body.
    const frame: Record<string, Quaternion> = {};
    const binds: Matrix4[] = [];
    for (const n of joints) {
      const b = (this.bones[n] = new Bone());
      const parent = PARENT[n];
      const up = parent && TOWARD[parent] ? frame[parent]! : new Quaternion();
      frame[n] = up.clone();
      const to = TOWARD[n];
      if (to) {
        const dir = at(to).sub(at(n)).normalize().applyQuaternion(up.clone().invert());
        frame[n]!.multiply(new Quaternion().setFromUnitVectors(DOWN, dir));
      }
      if (/^(fore|hand)/.test(n)) {
        // Palms rest facing the thighs; the turn is shared between forearm and wrist.
        const i = n.slice(-1);
        const palm = at(`palm${i}`).sub(at(`hand${i}`)).applyQuaternion(frame[n]!.clone().invert());
        const inward = i === '0' ? 1 : -1;
        const off = Math.atan2(palm.x, palm.z) - Math.atan2(inward, 0.35);
        frame[n]!.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(sin(off), cos(off)) * (n.startsWith('hand') ? 1 : 0.5)));
      }
      if (n.startsWith('foot')) frame[n] = new Quaternion();
      if (parent) {
        b.position.copy(at(n).sub(at(parent)).applyQuaternion((frame[parent] ?? new Quaternion()).clone().invert()));
        this.bones[parent]!.add(b);
      } else b.position.copy(at(n));
      binds.push(new Matrix4().compose(at(n), frame[n]!, new Vector3(1, 1, 1)).invert());
    }
    this.hip = at('hips').y;
    this.thigh = at('thigh0').distanceTo(at('shin0'));
    this.shin = at('shin0').distanceTo(at('foot0'));
    this.eyes = at('eyes').y * (look.tall ?? 1);
    const material = paint();
    let row = 0;
    while (taken.has(row) && row < ROWS - 1) row++;
    taken.add((this.row = row));
    writePalette(palette!, row, look);
    this.mesh = new SkinnedMesh(figureOf(look, false) as BufferGeometry, material);
    this.mesh.bind(new Skeleton(joints.map((n) => this.bones[n]!), binds), new Matrix4());
    this.mesh.userData.body = this;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(PEOPLE_LAYER);
    this.group.add(this.mesh, this.bones.hips!);
    this.group.scale.setScalar(look.tall ?? 1);
  }

  /** Other colors, patterns or height need no new body. Says whether that was all. */
  recolor(look: Look): boolean {
    if (cutOf(look) !== cutOf(this.look)) return false;
    this.look = look;
    writePalette(palette!, this.row, look);
    this.group.scale.setScalar(look.tall ?? 1);
    this.eyes = jointsOf(look.kind).eyes![1]! * (look.tall ?? 1);
    return true;
  }
  /** Goes on moving where another left off. */
  takeOver(from: Body): void {
    for (const k of ['time', 'phase', 'stride', 'turning', 'push', 'glow', 'gaze', 'act', 'holding', 'eating', 'grip', 'sway'] as const) (this as Record<string, unknown>)[k] = from[k];
    Object.assign(this.at, from.at); Object.assign(this.going, from.going); Object.assign(this.was, from.was);
    this.mood.copy(from.mood);
    this.group.position.copy(from.group.position); this.group.rotation.copy(from.group.rotation);
  }

  get visible(): boolean { return this.group.visible; }
  set visible(on: boolean) { this.group.visible = on; }

  dispose(): void { this.group.removeFromParent(); drop(this.mesh); this.mesh.skeleton.dispose(); taken.delete(this.row); }

  /** Advances the pose. `speed` is how fast the feet travel over the ground. */
  update(dt: number, speed: number, airborne = false): void {
    this.time += dt;
    const { act, time, manner: M } = this;
    const still = act === 'sit' || act === 'lie' || act === 'bathe' || act === 'swing';
    const run = clamp((speed - 3) / 1.6);
    this.stride += ((still ? 0 : clamp(speed / 1.3)) - this.stride) * (1 - exp(-dt * 9));
    const k = this.stride;
    const idle = 1 - k;
    // How the body as a whole is being moved: around a bend, off the mark, to a stop, onto the ground.
    const yaw = this.group.rotation.y;
    const quick = dt > 0 && dt < 0.1 && this.was.known;
    const spin = quick ? clamp(Math.atan2(sin(yaw - this.was.yaw), cos(yaw - this.was.yaw)) / dt, -5, 5) : 0;
    const gain = quick ? clamp((speed - this.was.speed) / dt, -9, 9) : 0;
    this.turning += (spin - this.turning) * (1 - exp(-dt * 7));
    this.push += (gain - this.push) * (1 - exp(-dt * 8));
    if (quick && this.was.air && !airborne) this.going.sink = (this.going.sink ?? 0) + 1.5;
    this.was = { yaw, speed, air: airborne, known: true };
    const bend = still ? 0 : this.turning;
    /** How far a leg swings either way; steps get longer as well as quicker, so feet do not slide. */
    const swing = mix(stepAt(speed), 0.76, run) * M.step;
    this.phase += (dt * speed * PI) / (4 * sin(swing) * (this.thigh + this.shin) * mix(1, 1.55, run));
    const p = this.phase * 2;
    const breathe = sin(time * 1.7);
    // Standing, the weight goes from one leg to the other and rests there: never quite the same for long.
    const side = Math.tanh(2.2 * sin(time * 0.42 + sin(time * 0.17) * 1.3)) * idle;
    const drift = (sin(time * 0.9) + sin(time * 0.53 + 2)) * 0.5 * idle;
    const glance = Math.tanh(3 * sin(time * 0.37) * sin(time * 0.23 + 1)) * idle;
    const want: Pose = {
      sink: 0, x: side * 0.03 + sin(p) * 0.016 * k * M.sway, z: 0, roll: side * 0.07 + cos(p - 0.35) * 0.055 * k * M.sway, turnHips: sin(p) * -0.13 * k * M.sway - side * 0.08,
      torso: -0.02 - run * 0.11 - k * 0.03 - clamp(this.push * 0.018, -0.12, 0.12), chest: 0.02 + breathe * 0.014 - run * 0.05 + cos(p * 2 + 0.6) * 0.018 * k * M.bounce,
      twist: sin(p + 0.2) * 0.2 * k * mix(M.arms, 1.2, run) + side * 0.05, tilt: -side * 0.075 - cos(p - 0.1) * 0.035 * k * M.sway + drift * 0.012 + clamp(bend * speed * 0.012, -0.16, 0.16),
      nod: -0.015 + sin(time * 0.61) * 0.03 * idle + cos(p * 2 - 0.5) * 0.028 * k * M.bounce, look: glance * 0.42 + clamp(bend * 0.13, -0.4, 0.4), cock: side * 0.05 + drift * 0.03 - cos(p - 0.7) * 0.025 * k,
      rise: breathe * 0.02, up0: 0, up1: 0,
      // Loose things lag behind: hair and hems.
      tailX: (-0.05 - run * 0.28 - speed * 0.02) * k + cos(p * 2 - 1.1) * 0.05 * k * (1 + run) + drift * 0.02, tailZ: sin(p - 0.9) * 0.07 * k + clamp(bend * 0.06, -0.25, 0.25) - side * 0.02,
      hemX: (-0.04 - run * 0.2) * k + cos(p * 2 - 0.8) * 0.05 * k, hemZ: sin(p - 0.8) * 0.09 * k + clamp(bend * 0.05, -0.2, 0.2) + side * 0.02, hemY: sin(p - 0.6) * 0.1 * k,
    };
    for (const [i, s] of [[0, 1], [1, -1]] as const) {
      const w = sin(p) * s;
      // The leg that is moving forward lifts its foot; the one on the ground stays nearly straight.
      const lift = max(0, cos(p) * s);
      const free = max(0, side * -s);
      want[`thigh${i}`] = (w * swing + lift * mix(0.16, 0.5, run) + 0.03) * k + idle * (0.015 + free * 0.2);
      want[`shin${i}`] = -((lift * mix(1.05, 1.6, run) * (0.9 + 0.1 * M.bounce) + max(0, w) * 0.05 + max(0, -w) * 0.2 + 0.07) * k + idle * (0.03 + free * 0.36));
      want[`foot${i}`] = (w > 0 ? w * 0.26 : w * 0.5) * k;
      want[`splay${i}`] = 0.035 * (1 - k * 0.7) + free * 0.05;
      want[`toe${i}`] = 0.12 * idle + free * 0.18;
      // Arms swing from the shoulder; the elbow follows a little later and the wrist later still.
      const [a, b, c] = [-sin(p) * s, -sin(p - 0.5) * s, -sin(p - 1) * s];
      want[`arm${i}`] = (a * mix(0.42 * M.arms, 0.8, run) - 0.02) * k + idle * (0.03 + breathe * 0.01 + drift * 0.04 * s);
      want[`fore${i}`] = mix(0.24 + breathe * 0.015 + max(0, side * s) * 0.1, mix(0.34 + b * 0.22 * M.arms, 1.55 + b * 0.18, run), k);
      want[`out${i}`] = 0.13 + this.wide + run * 0.1 + abs(sin(p)) * 0.03 * k + free * 0.03;
      want[`roll${i}`] = 0.25 + run * 0.15;
      want[`hand${i}`] = 0.08 + c * 0.16 * k + drift * 0.05;
      want[`up${i}`] = breathe * 0.012 + a * 0.05 * k;
    }
    if (act === 'none' && !this.holding && !this.eating && !this.waving && !this.says && idle > 0.02) {
      // A habit of one's own, now and then.
      const h = spell(time, 11, 0.45) * idle;
      const to = (n: string, v: number) => { want[n] = mix(want[n]!, v, h); };
      if (M.habit === 'hip') { to('arm1', -0.55); to('out1', 0.72); to('fore1', 1.5); to('roll1', 1.15); to('hand1', 0.5); want.roll! += h * 0.03; }
      if (M.habit === 'phone') { to('arm1', 0.5); to('out1', 0.16); to('fore1', 1.5); to('roll1', 0.05); to('nod', -0.3 + sin(time * 0.8) * 0.02); to('look', -0.16); }
      if (M.habit === 'rock') { const r = sin(time * 3.1) * h; want.sink! -= (0.5 + 0.5 * r) * 0.012 * h; want.x! += r * 0.02; want.tilt! += r * 0.03; to('arm0', -0.3); to('arm1', -0.3); to('fore0', 0.5); to('fore1', 0.5); to('roll0', 0.9); to('roll1', 0.9); }
      if (M.habit === 'look') { want.nod! += h * 0.12; want.look! *= 1.5; want.torso! += 0.03 * h; }
    }
    if (airborne && act === 'none') Object.assign(want, { thigh0: 0.85, shin0: -1.15, thigh1: 0.05, shin1: -0.7, foot0: -0.35, foot1: -0.5, arm0: 0.6, arm1: 0.3, out0: 0.95, out1: 0.95, fore0: 0.5, fore1: 0.5, up0: 0.2, up1: 0.2, nod: 0.08, tailX: 0.3, hemX: 0 });
    if (act === 'sit') Object.assign(want, { x: 0, roll: 0, torso: 0.05, chest: -0.05, thigh0: 1.45, thigh1: 1.45, shin0: -1.35, shin1: -1.4, foot0: 0, foot1: 0, splay0: 0.1, splay1: 0.1, arm0: 0.42, arm1: 0.42, fore0: 0.85, fore1: 0.85, out0: 0.12, out1: 0.12, roll0: 0.75, roll1: 0.75 });
    if (act === 'lie') Object.assign(want, { x: 0, roll: 0, torso: 0, chest: 0, look: 0, nod: 0.1, arm0: 0.12, arm1: 0.12, fore0: 0.75, fore1: 0.75, roll0: 0.8, roll1: 0.8, thigh0: 0.05, thigh1: 0.05, shin0: -0.08, shin1: -0.08, foot0: -0.4, foot1: -0.4 });
    if (act === 'reach') Object.assign(want, { arm1: 1.15, fore1: 0.4, torso: -0.12, hand1: 0 });
    if (act === 'wash') Object.assign(want, { arm0: 0.75 + sin(time * 9) * 0.08, arm1: 0.75 - sin(time * 9) * 0.08, fore0: 1, fore1: 1, roll0: 0.7, roll1: 0.7, torso: -0.2, nod: -0.25 });
    if (act === 'eat') { const e = max(0, sin(time * 2.6)); Object.assign(want, { arm1: 0.52 + e * 0.48, fore1: 1.3 + e * 0.42, roll1: 0.6, nod: -0.08 }); }
    if (act === 'wave') Object.assign(want, { arm1: 0.25, out1: 1.75, fore1: 1.25 + sin(time * 9) * 0.3, roll1: -1.45, hand1: 0 });
    if (act === 'talk') { const [a, b] = [sin(time * 2.1), sin(time * 1.43 + 1)]; Object.assign(want, { arm1: 0.4 + a * 0.16, fore1: 1.2 + b * 0.3, roll1: -0.15 + a * 0.3, hand1: -0.25, arm0: 0.2 + b * 0.12, fore0: 0.8 + a * 0.25, roll0: -0.05, hand0: -0.2, nod: sin(time * 2.9) * 0.06, chest: a * 0.03 }); }
    if (act === 'dance') { const b = sin(time * 5.2); Object.assign(want, { sink: 0.04 + abs(b) * 0.03, x: b * 0.05, roll: b * 0.09, twist: -b * 0.22, tilt: -b * 0.08, arm0: 0.7 + b * 0.35, arm1: 0.7 - b * 0.35, fore0: 1.5, fore1: 1.5, thigh0: 0.2 + b * 0.1, thigh1: 0.2 - b * 0.1, shin0: -0.42 - b * 0.1, shin1: -0.42 + b * 0.1, nod: abs(b) * -0.08 }); }

    if (act === 'cook') { const c = time * 5; Object.assign(want, { arm1: 0.72 + sin(c) * 0.09, out1: 0.16 + cos(c) * 0.09, fore1: 1.0 - sin(c) * 0.12, roll1: 0.35, arm0: 0.35, fore0: 1.15, roll0: 0.5, torso: -0.1, nod: -0.24, look: -0.1 }); }
    if (act === 'shower') { const c = time * 8; Object.assign(want, { arm0: 2.7 + sin(c) * 0.12, arm1: 2.7 - sin(c) * 0.12, out0: 0.55, out1: 0.55, fore0: 1.35 + cos(c) * 0.12, fore1: 1.35 - cos(c) * 0.12, roll0: 0.9, roll1: 0.9, torso: 0.02, nod: 0.12, x: sin(time * 2) * 0.02, roll: sin(time * 2) * 0.05, look: sin(time * 1.4) * 0.25 }); }
    if (act === 'bathe') Object.assign(want, { x: 0, roll: 0, torso: 0.2, chest: 0.14, nod: -0.16, look: sin(time * 0.5) * 0.35, thigh0: 1.62, thigh1: 1.62, shin0: -0.5, shin1: -0.38, foot0: 0.2, foot1: 0.2, splay0: 0.08, splay1: 0.08, arm0: 0.3, arm1: 0.3 + max(0, sin(time * 0.7)) * 0.5, out0: 0.62, out1: 0.62, fore0: 0.55, fore1: 0.55, roll0: 0.1, roll1: 0.1 });
    if (act === 'read') Object.assign(want, { arm0: 0.5, arm1: 0.5 + max(0, sin(time * 1.1) - 0.9) * 1.5, fore0: 1.25, fore1: 1.25, roll0: 0.75, roll1: 0.75, out0: 0.05, out1: 0.05, nod: -0.34, look: sin(time * 0.9) * 0.12 });
    if (act === 'smell') { const s = sin(time * 1.9); Object.assign(want, { torso: -0.42 - s * 0.05, chest: -0.1 + s * 0.05, nod: -0.06 + s * 0.1, look: 0, arm0: -0.25, arm1: -0.25, fore0: 0.5, fore1: 0.5 }); }
    if (act === 'hug') Object.assign(want, { torso: -0.4, sink: 0.12, thigh0: 0.4, thigh1: 0.4, shin0: -0.7, shin1: -0.7, arm0: 1.25, arm1: 1.25, fore0: 0.55, fore1: 0.55, out0: 0.3, out1: 0.3, roll0: 0.9, roll1: 0.9, look: 0.5, roll: sin(time * 2.6) * 0.05 });
    if (act === 'swing') Object.assign(want, { x: 0, roll: 0, torso: 0.06, chest: -0.04, look: 0, thigh0: 1.45, thigh1: 1.45, shin0: -0.95 + this.sway * 0.45, shin1: -0.95 + this.sway * 0.45, foot0: 0, foot1: 0, arm0: 0.5, arm1: 0.5, out0: 0.16, out1: 0.16, roll0: -0.2, roll1: -0.2, fore0: 1.75, fore1: 1.75 });
    if (this.holding && !this.eating && act !== 'cook') Object.assign(want, this.grip ? { arm1: 0.3, fore1: 1.35, roll1: 0.35, out1: 0.08 } : { arm0: 0.3, fore0: 1.35, roll0: 0.35, out0: 0.08 });
    if (this.eating) { const e = max(0, sin(time * 3)); Object.assign(want, { ...(this.grip ? {} : { arm0: 0.5, fore0: 1.4, roll0: 0.5, out0: 0.05 }), arm1: 0.5 + e * 0.5, fore1: 1.35 + e * 0.4, roll1: 0.6, nod: -0.12 }); }

    if (this.waving) Object.assign(want, { arm1: 0.25, out1: 1.75, fore1: 1.25 + sin(time * 9) * 0.3, roll1: -1.45, hand1: 0 });
    if (this.gaze !== null) want.look = this.gaze;


    // Legs keep exact time with the ground. Everything else is on springs: it sets off softly, goes a touch too far and settles.
    const { at, going, bones } = this;
    const leg = 1 - exp(-dt * (act === 'none' ? 22 : 9));
    const steps = dt >= 0.1 ? 0 : Math.ceil(dt / 0.012);
    for (const [n, v] of Object.entries(want)) {
      if (!(n in at) || (!steps && dt > 0)) { at[n] = v; going[n] = 0; continue; }
      if (/^(thigh|shin|foot)/.test(n)) { at[n] = mix(at[n]!, v, leg); continue; }
      const loose = n.startsWith('tail') || n.startsWith('hem');
      const [pull, drag] = loose ? [90, 5.5] : n === 'sink' ? [260, 15] : /^(arm|fore|hand|out|roll|up)/.test(n) ? [k > 0.5 ? 330 : 150, k > 0.5 ? 27 : 16] : [k > 0.5 ? 300 : 110, k > 0.5 ? 27 : 15];
      const h = dt / max(1, steps);
      for (let i = 0; i < steps; i++) { going[n] = (going[n]! + (v - at[n]!) * pull * h) / (1 + drag * h); at[n]! += going[n]! * h; }
    }
    const v = at as Record<keyof typeof want, number>;
    // The hips ride on whichever leg reaches lowest.
    const reach = max(...[0, 1].map((i) => this.thigh * cos(v[`thigh${i}`]!) + this.shin * cos(v[`thigh${i}`]! + v[`shin${i}`]!)));
    const drop = this.thigh + this.shin - reach;
    bones.hips!.position.y = this.hip - (still || airborne ? 0 : drop) - v.sink! + run * k * abs(cos(p)) * 0.06 + (1 - run) * k * M.bounce * (0.5 + 0.5 * cos(p * 2)) * 0.012;
    bones.hips!.position.x = v.x!;
    bones.hips!.rotation.set(0, v.turnHips!, v.roll!);
    bones.torso!.rotation.set(v.torso!, (v.twist! - v.turnHips!) * 0.45, (v.tilt! - v.roll!) * 0.6);
    bones.chest!.rotation.set(v.chest!, (v.twist! - v.turnHips!) * 0.55, (v.tilt! - v.roll!) * 0.4);
    bones.chest!.scale.set(1 + v.rise! * 0.35, 1, 1 + v.rise!);
    bones.neck!.scale.set(1 / (1 + v.rise! * 0.35), 1, 1 / (1 + v.rise!));
    const up = -(v.torso! + v.chest!);
    bones.neck!.rotation.set(up * 0.5 + v.nod! * 0.3, (v.look! - v.twist!) * 0.4, -v.tilt! * 0.3);
    bones.head!.rotation.set(up * 0.4 + v.nod! * 0.7, (v.look! - v.twist!) * 0.6, -v.tilt! * 0.4 + v.cock!);
    // Long hair hangs from the head but lies with the shoulders.
    bones.tail!.rotation.set(-(up * 0.4 + v.nod! * 0.7) * 0.75 + v.tailX!, -(v.look! - v.twist!) * 0.45, v.tailZ! - v.cock!);
    bones.hem!.rotation.set(still ? 0 : v.hemX!, still ? 0 : v.hemY!, still ? 0 : v.hemZ!);
    // Blinks, now and then two in a row; the mouth opens only for words.
    const b = (time * 0.29) % 1;
    const shut = act === 'lie' || abs(b - 0.5) < 0.02 || (time % 9 < 3.45 && abs(b - 0.58) < 0.02);
    const talk = act === 'talk' || this.says ? sin(time * 9.3) * sin(time * 3.1 + 1) > 0.12 : act === 'eat' ? sin(time * 2.6) > 0.35 : this.eating ? sin(time * 3) > 0.35 : act === 'wave' || act === 'dance';
    const quick2 = 1 - exp(-min(dt, 0.1) * 26), glad = this.waving || act === 'wave' || act === 'dance' || act === 'hug' ? 1 : act === 'talk' || this.says ? 0.55 : 0.12;
    this.mood.set(mix(this.mood.x, shut ? 1 : 0, dt >= 0.1 ? 1 : quick2), mix(this.mood.y, talk && !shut ? 0.8 : talk ? 0.7 : 0, dt >= 0.1 ? 1 : quick2 * 0.7), mix(this.mood.z, glad, dt >= 0.1 ? 1 : quick2 * 0.25));
    for (const [i, s] of [[0, -1], [1, 1]] as const) {
      // A raised arm takes its shoulder along.
      const raised = clamp(max(v[`out${i}`]! - 0.6, abs(v[`arm${i}`]!) - 0.9) * 0.3, 0, 0.4);
      bones[`clav${i}`]!.rotation.set(0, s * v[`arm${i}`]! * 0.12, s * (raised + v[`up${i}`]!));
      bones[`arm${i}`]!.rotation.set(v[`arm${i}`]!, s * v[`roll${i}`]!, s * (v[`out${i}`]! - raised), 'ZXY');
      bones[`fore${i}`]!.rotation.x = v[`fore${i}`]!;
      bones[`hand${i}`]!.rotation.x = v[`hand${i}`]!;
      bones[`thigh${i}`]!.rotation.set(v[`thigh${i}`]!, s * -v[`toe${i}`]! * 0.5 - v.turnHips! * 0.7, s * v[`splay${i}`]! - v.roll!, 'ZXY');
      bones[`shin${i}`]!.rotation.x = v[`shin${i}`]!;
      // Feet stay level with the ground, then heel and toe.
      bones[`foot${i}`]!.rotation.set(act === 'lie' ? v[`foot${i}`]! : -(v[`thigh${i}`]! + v[`shin${i}`]!) + v[`foot${i}`]!, s * -v[`toe${i}`]! * 0.5, 0);
    }
  }

  /** Where a palm is in the world. */
  hand(i: 0 | 1, out: Vector3): Vector3 {
    this.group.updateMatrixWorld(true);
    return out.set(0, -0.075, 0).applyMatrix4(this.bones[`hand${i}`]!.matrixWorld);
  }

  /** Puts the body on its feet, in a seat or on its back. `y` is the ground, or the eyes when resting. */
  stand(x: number, y: number, z: number, yaw: number): void {
    const g = this.group;
    g.rotation.set(0, yaw, 0, 'YXZ');
    g.position.set(x, y, z);
    if (this.act === 'sit' || this.act === 'bathe' || this.act === 'swing') g.position.y = y - this.hip * (this.look.tall ?? 1) - 0.6; // the hips meet the seat, however tall the head is
    if (this.act === 'lie') {
      g.rotation.x = Math.PI / 2;
      // Head where the eyes are, feet the way they look.
      g.position.set(x - Math.sin(yaw) * this.eyes, y - 0.1, z - Math.cos(yaw) * this.eyes);
    }
  }
}
