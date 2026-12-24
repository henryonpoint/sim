import { Bone, BufferAttribute, BufferGeometry, Color, Group, Matrix4, MeshLambertNodeMaterial, Quaternion, Skeleton, SkinnedMesh, Vector3 } from 'three/webgpu';
import { PEOPLE_LAYER } from '../engine/engine';

/** What someone looks like. Plain data, so a person can be saved, edited and made at random. */
export interface Look {
  body: 'man' | 'woman';
  skin: string;
  hair: string;
  hairdo: 'swept' | 'crop' | 'curly' | 'long' | 'bob' | 'bun' | 'pony';
  eyes: string;
  top: string;
  wears: 'tee' | 'sweater' | 'hoodie' | 'jacket';
  legs: string;
  below: 'jeans' | 'shorts' | 'skirt';
  shoes: string;
  /** 1 is average height for the body. */
  tall?: number;
}

export type Act = 'none' | 'sit' | 'lie' | 'reach' | 'wash' | 'cook' | 'shower' | 'bathe' | 'eat' | 'wave' | 'talk' | 'dance' | 'read' | 'smell' | 'hug' | 'swing';

type Span = [number, number];
interface PartDoc { p: Span; n: Span; j: Span; w: Span; c: Span; near: Span; far: Span }
interface PersonDoc { joints: Record<string, [number, number, number]>; height: number; parts: Record<string, PartDoc> }
interface PeopleDoc { slots: Record<string, number>; joints: string[]; people: Record<string, PersonDoc> }

let people: { doc: PeopleDoc; data: ArrayBuffer; at: number } | null = null;
/** The bodies, clothes and hair everyone is put together from. */
export async function loadPeople(): Promise<void> {
  if (people) return;
  const r = await fetch(`${import.meta.env.BASE_URL}assets/people.bin`);
  if (!r.ok) throw new Error(`people.bin: ${r.status}`);
  const data = await r.arrayBuffer();
  const n = new DataView(data).getUint32(0, true);
  people = { doc: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as PeopleDoc, data, at: 4 + n };
}

const PARENT: Record<string, string> = {
  torso: 'hips', chest: 'torso', neck: 'chest', head: 'neck', arm0: 'chest', fore0: 'arm0', hand0: 'fore0', arm1: 'chest', fore1: 'arm1', hand1: 'fore1',
  thigh0: 'hips', shin0: 'thigh0', foot0: 'shin0', thigh1: 'hips', shin1: 'thigh1', foot1: 'shin1', eyes: 'head', mouth: 'head',
};
/** Limbs hang straight down when their joint is at rest; this is where the next joint lies in the model. */
const TOWARD: Record<string, string> = { arm0: 'fore0', fore0: 'hand0', hand0: 'tip0', arm1: 'fore1', fore1: 'hand1', hand1: 'tip1', thigh0: 'shin0', shin0: 'foot0', thigh1: 'shin1', shin1: 'foot1' };
const DOWN = new Vector3(0, -1, 0);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
let shared: MeshLambertNodeMaterial | null = null;

/** Where each body has got to at a moment, eased toward `want`. */
type Pose = Record<string, number>;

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
  private stride = 0;
  private readonly bones: Record<string, Bone> = {};
  readonly meshes: SkinnedMesh[] = [];
  private readonly at: Pose = {};
  /** Height of the hips when standing, and the lengths that keep feet on the ground. */
  hip = 1;
  private thigh = 0.4;
  private shin = 0.4;
  eyes = 1.6;

  constructor(readonly look: Look) {
    if (!people) throw new Error('People are not loaded');
    shared ??= new MeshLambertNodeMaterial({ vertexColors: true });
    const { doc } = people;
    const who = doc.people[look.body]!;
    const at = (n: string) => new Vector3(...who.joints[n]!);
    // Each joint gets a frame in which its limb hangs straight down, so poses read the same for every body.
    const frame: Record<string, Quaternion> = {};
    const binds: Matrix4[] = [];
    for (const n of doc.joints) {
      const b = (this.bones[n] = new Bone());
      const parent = PARENT[n];
      const up = parent && !/^(chest|hips|torso)$/.test(parent) ? frame[parent]! : new Quaternion();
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
        frame[n]!.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(Math.sin(off), Math.cos(off)) * (n.startsWith('hand') ? 1 : 0.5)));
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
    const skeleton = new Skeleton(doc.joints.map((n) => this.bones[n]!), binds);
    for (const g of dress(look)) {
      const m = new SkinnedMesh(g, shared);
      m.bind(skeleton, new Matrix4());
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.layers.set(PEOPLE_LAYER);
      this.meshes.push(m);
      this.group.add(m);
    }
    this.meshes[1]!.visible = false;
    this.group.add(this.bones.hips!);
    this.group.scale.setScalar(look.tall ?? 1);
  }

  get visible(): boolean { return this.group.visible; }
  set visible(on: boolean) { this.group.visible = on; }
  /** Swaps to the light version when nobody can tell. */
  set far(on: boolean) { this.meshes[0]!.visible = !on; this.meshes[1]!.visible = on; }

  dispose(): void { this.group.removeFromParent(); for (const m of this.meshes) m.geometry.dispose(); }

  /** Advances the pose. `speed` is how fast the feet travel over the ground. */
  update(dt: number, speed: number, airborne = false): void {
    this.time += dt;
    const { act, time } = this;
    const still = act === 'sit' || act === 'lie' || act === 'bathe' || act === 'swing';
    const run = clamp((speed - 3.4) / 2);
    this.stride += ((still ? 0 : clamp(speed / 1.3)) - this.stride) * (1 - Math.exp(-dt * 9));
    const k = this.stride;
    /** How far a leg swings either way; steps get longer as well as quicker, so feet do not slide. */
    const swing = mix(clamp(0.26 + speed * 0.085, 0, 0.5), 0.72, run) * (this.look.below === 'skirt' ? 0.75 : 1);
    this.phase += (dt * speed * Math.PI) / (4 * Math.sin(swing) * (this.thigh + this.shin) * mix(1, 1.55, run));
    const p = this.phase * 2;
    const breathe = Math.sin(time * 1.6);
    const lean = Math.sin(time * 0.31) * (1 - k);
    const want: Pose = {
      sink: 0, x: lean * 0.022 + Math.sin(p) * 0.012 * k, roll: lean * 0.045 + Math.cos(p) * 0.03 * k, turnHips: Math.sin(p) * -0.09 * k,
      torso: -0.02 - run * 0.09 - k * 0.02, chest: 0.03 + breathe * 0.008 - run * 0.06, twist: Math.sin(p) * 0.16 * k, tilt: -lean * 0.03,
      nod: -0.02 + Math.sin(time * 0.43) * 0.025, look: Math.sin(time * 0.37) * Math.sin(time * 0.13) * 0.3 * (1 - k),
    };
    for (const [i, s] of [[0, 1], [1, -1]] as const) {
      const w = Math.sin(p) * s;
      // The leg that is moving forward lifts its foot; the one on the ground stays nearly straight.
      const lift = Math.max(0, Math.cos(p) * s);
      want[`thigh${i}`] = (w * swing + lift * mix(0.12, 0.45, run) + 0.03) * k + (1 - k) * (0.015 + Math.max(0, lean * -s) * 0.13);
      want[`shin${i}`] = -((lift * mix(0.95, 1.5, run) + Math.max(0, w) * 0.05 + Math.max(0, -w) * 0.18 + 0.06) * k + (1 - k) * (0.03 + Math.max(0, lean * -s) * 0.24));
      want[`foot${i}`] = (w > 0 ? w * 0.22 : w * 0.42) * k;
      want[`splay${i}`] = 0.03 * (1 - k * 0.6);
      want[`arm${i}`] = (-w * mix(0.36, 0.72, run) + 0.02) * k + (1 - k) * (0.01 + breathe * 0.006);
      want[`fore${i}`] = mix(0.2 + breathe * 0.01, mix(0.32 - w * 0.12, 1.45, run), k);
      want[`out${i}`] = 0.11 + run * 0.06;
      want[`roll${i}`] = 0.25;
      want[`hand${i}`] = 0.1;
    }
    if (airborne && act === 'none') Object.assign(want, { thigh0: 0.75, shin0: -0.95, thigh1: 0.05, shin1: -0.6, foot0: -0.3, foot1: -0.4, arm0: 0.4, arm1: 0.1, out0: 0.55, out1: 0.55, fore0: 0.6, fore1: 0.6 });
    if (act === 'sit') Object.assign(want, { x: 0, roll: 0, torso: 0.05, chest: -0.05, thigh0: 1.45, thigh1: 1.45, shin0: -1.35, shin1: -1.4, foot0: 0, foot1: 0, splay0: 0.1, splay1: 0.1, arm0: 0.42, arm1: 0.42, fore0: 0.85, fore1: 0.85, out0: 0.12, out1: 0.12, roll0: 0.75, roll1: 0.75 });
    if (act === 'lie') Object.assign(want, { x: 0, roll: 0, torso: 0, chest: 0, look: 0, nod: 0.1, arm0: 0.12, arm1: 0.12, fore0: 0.75, fore1: 0.75, roll0: 0.8, roll1: 0.8, thigh0: 0.05, thigh1: 0.05, shin0: -0.08, shin1: -0.08, foot0: -0.4, foot1: -0.4 });
    if (act === 'reach') Object.assign(want, { arm1: 1.15, fore1: 0.4, torso: -0.12, hand1: 0 });
    if (act === 'wash') Object.assign(want, { arm0: 0.75 + Math.sin(time * 9) * 0.08, arm1: 0.75 - Math.sin(time * 9) * 0.08, fore0: 1, fore1: 1, roll0: 0.7, roll1: 0.7, torso: -0.2, nod: -0.25 });
    if (act === 'eat') { const e = Math.max(0, Math.sin(time * 2.6)); Object.assign(want, { arm1: 0.65 + e * 0.35, fore1: 1.25 + e * 0.95, roll1: 0.6, nod: -0.08 }); }
    if (act === 'wave') Object.assign(want, { arm1: 0.25, out1: 1.75, fore1: 1.25 + Math.sin(time * 9) * 0.3, roll1: -1.45, hand1: 0 });
    if (act === 'talk') { const [a, b] = [Math.sin(time * 2.1), Math.sin(time * 1.43 + 1)]; Object.assign(want, { arm1: 0.4 + a * 0.16, fore1: 1.2 + b * 0.3, roll1: -0.15 + a * 0.3, hand1: -0.25, arm0: 0.2 + b * 0.12, fore0: 0.8 + a * 0.25, roll0: -0.05, hand0: -0.2, nod: Math.sin(time * 2.9) * 0.06, chest: a * 0.03 }); }
    if (act === 'dance') { const b = Math.sin(time * 5.2); Object.assign(want, { sink: 0.04 + Math.abs(b) * 0.03, x: b * 0.05, roll: b * 0.09, twist: -b * 0.22, tilt: -b * 0.08, arm0: 0.7 + b * 0.35, arm1: 0.7 - b * 0.35, fore0: 1.5, fore1: 1.5, thigh0: 0.2 + b * 0.1, thigh1: 0.2 - b * 0.1, shin0: -0.42 - b * 0.1, shin1: -0.42 + b * 0.1, nod: Math.abs(b) * -0.08 }); }

    if (act === 'cook') { const c = time * 5; Object.assign(want, { arm1: 0.72 + Math.sin(c) * 0.09, out1: 0.16 + Math.cos(c) * 0.09, fore1: 1.0 - Math.sin(c) * 0.12, roll1: 0.35, arm0: 0.35, fore0: 1.15, roll0: 0.5, torso: -0.1, nod: -0.24, look: -0.1 }); }
    if (act === 'shower') { const c = time * 8; Object.assign(want, { arm0: 2.7 + Math.sin(c) * 0.12, arm1: 2.7 - Math.sin(c) * 0.12, out0: 0.55, out1: 0.55, fore0: 1.35 + Math.cos(c) * 0.12, fore1: 1.35 - Math.cos(c) * 0.12, roll0: 0.9, roll1: 0.9, torso: 0.02, nod: 0.12, x: Math.sin(time * 2) * 0.02, roll: Math.sin(time * 2) * 0.05, look: Math.sin(time * 1.4) * 0.25 }); }
    if (act === 'bathe') Object.assign(want, { x: 0, roll: 0, torso: 0.2, chest: 0.14, nod: -0.16, look: Math.sin(time * 0.5) * 0.35, thigh0: 1.62, thigh1: 1.62, shin0: -0.5, shin1: -0.38, foot0: 0.2, foot1: 0.2, splay0: 0.08, splay1: 0.08, arm0: 0.3, arm1: 0.3 + Math.max(0, Math.sin(time * 0.7)) * 0.5, out0: 0.62, out1: 0.62, fore0: 0.55, fore1: 0.55, roll0: 0.1, roll1: 0.1 });
    if (act === 'read') Object.assign(want, { arm0: 0.5, arm1: 0.5 + Math.max(0, Math.sin(time * 1.1) - 0.9) * 1.5, fore0: 1.25, fore1: 1.25, roll0: 0.75, roll1: 0.75, out0: 0.05, out1: 0.05, nod: -0.34, look: Math.sin(time * 0.9) * 0.12 });
    if (act === 'smell') { const s = Math.sin(time * 1.9); Object.assign(want, { torso: -0.42 - s * 0.05, chest: -0.1 + s * 0.05, nod: -0.06 + s * 0.1, look: 0, arm0: -0.25, arm1: -0.25, fore0: 0.5, fore1: 0.5 }); }
    if (act === 'hug') Object.assign(want, { torso: -0.4, sink: 0.12, thigh0: 0.4, thigh1: 0.4, shin0: -0.7, shin1: -0.7, arm0: 1.25, arm1: 1.25, fore0: 0.55, fore1: 0.55, out0: 0.3, out1: 0.3, roll0: 0.9, roll1: 0.9, look: 0.5, roll: Math.sin(time * 2.6) * 0.05 });
    if (act === 'swing') Object.assign(want, { x: 0, roll: 0, torso: 0.06, chest: -0.04, look: 0, thigh0: 1.45, thigh1: 1.45, shin0: -0.95 + this.sway * 0.45, shin1: -0.95 + this.sway * 0.45, foot0: 0, foot1: 0, arm0: 0.5, arm1: 0.5, out0: 0.16, out1: 0.16, roll0: -0.2, roll1: -0.2, fore0: 1.75, fore1: 1.75 });
    if (this.holding && !this.eating && act !== 'cook') Object.assign(want, this.grip ? { arm1: 0.3, fore1: 1.35, roll1: 0.35, out1: 0.08 } : { arm0: 0.3, fore0: 1.35, roll0: 0.35, out0: 0.08 });
    if (this.eating) { const e = Math.max(0, Math.sin(time * 3)); Object.assign(want, { ...(this.grip ? {} : { arm0: 0.5, fore0: 1.4, roll0: 0.5, out0: 0.05 }), arm1: 0.6 + e * 0.42, fore1: 1.3 + e * 0.95, roll1: 0.6, nod: -0.12 }); }

    if (this.waving) Object.assign(want, { arm1: 0.25, out1: 1.75, fore1: 1.25 + Math.sin(time * 9) * 0.3, roll1: -1.45, hand1: 0 });
    if (this.gaze !== null) want.look = this.gaze;

    const ease = 1 - Math.exp(-dt * (act === 'none' ? 20 : 8));
    const { at, bones } = this;
    for (const [n, v] of Object.entries(want)) at[n] = n in at ? mix(at[n]!, v, ease) : v;
    const v = at as Record<keyof typeof want, number>;
    // The hips ride on whichever leg reaches lowest.
    const reach = Math.max(...[0, 1].map((i) => this.thigh * Math.cos(v[`thigh${i}`]!) + this.shin * Math.cos(v[`thigh${i}`]! + v[`shin${i}`]!)));
    const drop = this.thigh + this.shin - reach;
    bones.hips!.position.y = this.hip - (still || airborne ? 0 : drop) - v.sink! + run * k * Math.abs(Math.cos(p)) * 0.05;
    bones.hips!.position.x = v.x!;
    bones.hips!.rotation.set(0, v.turnHips!, v.roll!);
    bones.torso!.rotation.set(v.torso!, (v.twist! - v.turnHips!) * 0.4, v.tilt! - v.roll!);
    bones.chest!.rotation.set(v.chest!, (v.twist! - v.turnHips!) * 0.6, 0);
    const up = -(v.torso! + v.chest!);
    bones.neck!.rotation.set(up * 0.5, (v.look! - v.twist!) * 0.4, 0);
    // Blinks, now and then two in a row; the mouth opens only for words.
    const b = (time * 0.29) % 1;
    const lid = Math.max(0, 1 - Math.abs(b - 0.5) / 0.022, time % 9 < 3.45 ? 1 - Math.abs(b - 0.58) / 0.022 : 0);
    bones.eyes!.scale.y = act === 'lie' ? 0.08 : 1 - lid * 0.92;
    const talk = act === 'talk' ? 0.35 + 0.65 * Math.abs(Math.sin(time * 9.3) * Math.sin(time * 3.1 + 1)) : act === 'dance' || act === 'wave' ? 1 : act === 'eat' ? Math.max(0, Math.sin(time * 2.6)) * 0.8 : this.eating ? Math.max(0, Math.sin(time * 3)) * 0.8 : act === 'shower' ? 0.3 + 0.5 * Math.abs(Math.sin(time * 3.1)) : this.says ? 0.35 + 0.65 * Math.abs(Math.sin(time * 9.3) * Math.sin(time * 3.1 + 1)) : 0;
    bones.mouth!.scale.set(talk ? 1 : 0.001, talk || 0.001, talk ? 1 : 0.001);
    bones.head!.rotation.set(up * 0.4 + v.nod!, (v.look! - v.twist!) * 0.6, -v.tilt! * 0.5);
    for (const [i, s] of [[0, -1], [1, 1]] as const) {
      bones[`arm${i}`]!.rotation.set(v[`arm${i}`]!, s * v[`roll${i}`]!, s * v[`out${i}`]!, 'ZXY');
      bones[`fore${i}`]!.rotation.x = v[`fore${i}`]!;
      bones[`hand${i}`]!.rotation.x = v[`hand${i}`]!;
      bones[`thigh${i}`]!.rotation.set(v[`thigh${i}`]!, 0, s * v[`splay${i}`]! - v.roll!, 'ZXY');
      bones[`shin${i}`]!.rotation.x = v[`shin${i}`]!;
      // Feet stay level with the ground, then heel and toe.
      bones[`foot${i}`]!.rotation.x = act === 'lie' ? v[`foot${i}`]! : -(v[`thigh${i}`]! + v[`shin${i}`]!) + v[`foot${i}`]!;
    }
  }

  /** Where a palm is in the world. */
  hand(i: 0 | 1, out: Vector3): Vector3 {
    this.group.updateMatrixWorld(true);
    return out.set(0, -0.085, 0).applyMatrix4(this.bones[`hand${i}`]!.matrixWorld);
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

/** The color of every slot a part can ask for, and last the one cheeks blush toward. */
export function tints(look: Look): Color[] {
  const skin = new Color(look.skin);
  const hair = new Color(look.hair);
  const paler = (hex: string, k: number, to = '#fff6e6') => new Color(hex).lerp(new Color(to), k);
  const color: Record<string, Color> = {
    skin, lips: skin.clone().multiplyScalar(0.72).lerp(new Color('#c8404a'), look.body === 'man' ? 0.22 : 0.6), mouth: new Color('#5e1a22'), tongue: new Color('#e5736f'),
    top: new Color(look.top), trim: new Color(look.top).multiplyScalar(0.78), legs: new Color(look.legs), cuff: paler(look.legs, 0.22), shoes: new Color(look.shoes),
    sole: new Color('#f2ede3'), hair, brow: hair.clone().multiplyScalar(0.62), lash: new Color('#1d1412'), white: new Color('#fbf8f2'), iris: new Color(look.eyes), pupil: new Color('#100b0a'), glint: new Color('#ffffff'),
  };
  const out = Object.entries(people!.doc.slots).reduce<Color[]>((a, [n, i]) => { a[i] = color[n]!; return a; }, []);
  // Warm on every skin: a flush, never a stain.
  const light = skin.r * 0.3 + skin.g * 0.6 + skin.b * 0.1;
  return [...out, skin.clone().lerp(new Color('#f0605a'), 0.16 + 0.34 * clamp(light / 0.55))];
}

/** Puts the chosen parts together into one mesh up close and one for far away. `plain` keeps the number of each color slot, its shade and its blush in place of the color. */
export function dress(look: Look, plain = false): [BufferGeometry, BufferGeometry] {
  const { doc, data, at } = people!;
  const who = doc.people[look.body]!;
  const names = ['head', 'face', 'shoes', `hair:${look.hairdo}`, `top:${look.wears}`, `legs:${look.below}`, look.wears === 'tee' ? 'arms' : 'hands', ...(look.below === 'jeans' ? [] : [look.below === 'skirt' ? 'shins' : 'legs'])];
  const parts = names.map((n) => { const p = who.parts[n]; if (!p) throw new Error(`No such part: ${n}`); return p; });
  const total = parts.reduce((s, p) => s + p.c[1] / 3, 0);
  const [pos, nor, col, joint, weight] = [new Float32Array(total * 3), new Float32Array(total * 3), new Float32Array(total * 3), new Uint16Array(total * 4), new Float32Array(total * 4)];
  const tint = new Color();
  const slots = tints(look);
  const blush = slots.pop()!;
  const index: [number[], number[]] = [[], []];
  let o = 0;
  for (const p of parts) {
    const n = p.c[1] / 3;
    const P = new Int16Array(data, at + p.p[0], n * 3);
    const N = new Int8Array(data, at + p.n[0], n * 3);
    const J = new Uint8Array(data, at + p.j[0], n * 4);
    const W = new Uint8Array(data, at + p.w[0], n * 4);
    const C = new Uint8Array(data, at + p.c[0], n * 3);
    for (let i = 0; i < n * 3; i++) { pos[o * 3 + i] = P[i]! / 15000; nor[o * 3 + i] = N[i]! / 127; }
    for (let i = 0; i < n * 4; i++) { joint[o * 4 + i] = J[i]!; weight[o * 4 + i] = W[i]! / 255; }
    for (let i = 0; i < n; i++) { const s = C[i * 3 + 1]! / 127; if (plain) { col.set([C[i * 3]!, s, C[i * 3 + 2]! / 255], (o + i) * 3); continue; } const b = C[i * 3 + 2]! / 255; const c = b ? tint.copy(slots[C[i * 3]!]!).lerp(blush, b) : slots[C[i * 3]!]!; col.set([c.r * s, c.g * s, c.b * s], (o + i) * 3); }
    for (const [k, l] of [[0, p.near], [1, p.far]] as const) for (const i of new Uint16Array(data, at + l[0], l[1])) index[k].push(i + o);
    o += n;
  }
  const attributes = { position: new BufferAttribute(pos, 3), normal: new BufferAttribute(nor, 3), color: new BufferAttribute(col, 3), skinIndex: new BufferAttribute(joint, 4), skinWeight: new BufferAttribute(weight, 4) };
  return index.map((i) => {
    const g = new BufferGeometry();
    for (const [n, a] of Object.entries(attributes)) g.setAttribute(n, a);
    g.setIndex(i);
    return g;
  }) as [BufferGeometry, BufferGeometry];
}
