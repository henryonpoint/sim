import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshLambertNodeMaterial, type Object3D, Quaternion, SphereGeometry, Vector2, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PEOPLE_LAYER } from '../engine/engine';
import t from '../engine/tsl';
import type { Act, Body } from './body';
import type { Player } from './player';

/**
 * Things to do at home. A piece of furniture names its deed in the catalog; this
 * says where the body goes, how it moves, and what steams, drips or bubbles.
 */
export type DeedId = 'cook' | 'snack' | 'bath' | 'shower' | 'wash' | 'rinse';

interface Puffs { rate: number; at: [number, number, number]; spread: number; up: number; drift: number; fall: number; life: number; size: number; grow: number; long: number; colors: string[] }
interface Deed {
  prompt: string;
  act: Act;
  /** Where the feet or the hips go, in the furniture's own frame. */
  at: [number, number];
  /** Height of the eyes above the floor. */
  eyes: number;
  /** Which way the body points: 0 faces the back of the piece, a half turn faces the room. */
  turn: number;
  pitch: number;
  /** Seconds until it is done by itself. Left out: until you get up. */
  seconds?: number;
  puffs: Puffs[];
}
const steam = (at: [number, number, number], rate: number, size = 0.034): Puffs => ({ rate, at, spread: 0.12, up: 0.38, drift: 0.1, fall: 0, life: 1.7, size, grow: 2.2, long: 1, colors: ['#ffffff', '#eef3f5'] });
const drops = (at: [number, number, number], rate: number, spread: number, life: number): Puffs => ({ rate, at, spread, up: -1.6, drift: 0.12, fall: 5, life, size: 0.012, grow: 1, long: 5, colors: ['#3fa4dc', '#62bbe8', '#8fd2f2'] });
export const DEEDS: Record<DeedId, Deed> = {
  cook: {
    prompt: 'Cook a meal', act: 'cook', at: [-0.12, 0.72], eyes: 1.6, turn: 0, pitch: -0.55, seconds: 9,
    puffs: [steam([-0.21, 1.02, 0.13], 9), { rate: 5, at: [-0.21, 1.0, 0.13], spread: 0.07, up: 1.25, drift: 0.12, fall: 4.6, life: 0.52, size: 0.016, grow: 1, long: 1, colors: ['#e2512f', '#f2b632', '#6faa3c', '#f3e6c0'] }],
  },
  snack: { prompt: 'Get a snack', act: 'reach', at: [0.05, 0.85], eyes: 1.6, turn: 0, pitch: -0.2, seconds: 1.3, puffs: [{ ...steam([0, 0.5, 0.42], 14, 0.035), up: -0.12, colors: ['#e4f3fa'] }] },
  wash: { prompt: 'Wash your hands', act: 'wash', at: [0, 0.6], eyes: 1.6, turn: 0, pitch: -0.6, seconds: 4.5, puffs: [drops([0, 1.03, -0.06], 46, 0.008, 0.1), { ...steam([0, 0.98, 0.08], 6, 0.018), up: 0.16, life: 0.9, grow: 1.1 }] },
  rinse: { prompt: 'Wash your hands', act: 'wash', at: [0, 0.66], eyes: 1.6, turn: 0, pitch: -0.6, seconds: 4.5, puffs: [drops([0, 1.18, -0.02], 60, 0.008, 0.2), { ...steam([0, 0.92, 0.1], 6, 0.018), up: 0.16, life: 0.9, grow: 1.1 }] },
  shower: { prompt: 'Take a shower', act: 'shower', at: [0, 0.02], eyes: 1.6, turn: Math.PI, pitch: -0.12, puffs: [drops([0, 2.0, -0.06], 110, 0.1, 0.62), steam([0, 0.35, 0.1], 8, 0.05), { ...steam([0, 1.72, 0.02], 7, 0.028), up: 0.12, life: 1.1, grow: 1.2 }] },
  bath: { prompt: 'Take a bath', act: 'bathe', at: [-0.3, 0], eyes: 0.88, turn: -Math.PI / 2, pitch: -0.2, puffs: [{ ...steam([0.1, 0.68, 0], 6, 0.022), spread: 0.36, up: 0.14, life: 2.6, grow: 1.4, colors: ['#ffffff', '#e2f3fb', '#fbe6f1'] }] },
};

const MANY = 150;
interface Puff { p: Vector3; v: Vector3; age: number; kind: Puffs; size: number }
const UP = new Vector3(0, 1, 0);

/** Several plain shapes with a color each, as one mesh. */
function model(parts: [BufferGeometry, string][], material: MeshLambertNodeMaterial): Mesh {
  const all = parts.map(([g, c]) => {
    const f = g.index ? g.toNonIndexed() : g;
    f.deleteAttribute('uv');
    const k = new Color(c);
    f.setAttribute('color', new BufferAttribute(new Float32Array(f.attributes.position!.count * 3).map((_, i) => [k.r, k.g, k.b][i % 3]!), 3));
    return f;
  });
  const m = new Mesh(mergeGeometries(all), material);
  m.layers.set(PEOPLE_LAYER);
  m.receiveShadow = true;
  m.visible = false;
  return m;
}
const ball = (r: number, x: number, y: number, z: number, flat = 1) => new SphereGeometry(r, 12, 8).scale(1, flat, 1).translate(x, y, z);

export class Deeds {
  private readonly group = new Group();
  private readonly puffs: Puff[] = [];
  private readonly mesh: InstancedMesh;
  /** Color and strength of each puff. */
  private readonly tint = new InstancedBufferAttribute(new Float32Array(MANY * 4), 4);
  private readonly pan: Mesh;
  private readonly spoon: Mesh;
  private readonly tub: Mesh;
  private readonly bowl: Mesh;
  private readonly apple: Mesh;
  private now: { id: DeedId; deed: Deed; place: Matrix4; yaw: number; time: number; owed: number[] } | null = null;
  /** What is in the hand, waiting to be eaten. */
  food: 'bowl' | 'apple' | null = null;
  private bites = 0;

  constructor(scene: Object3D, private readonly player: Player) {
    const solid = new MeshLambertNodeMaterial({ vertexColors: true });
    const soft = new MeshLambertNodeMaterial({ transparent: true, depthWrite: false });
    const shape = new IcosahedronGeometry(1, 2).setAttribute('tint', this.tint);
    soft.colorNode = t.attribute('tint', 'vec4').xyz;
    soft.opacityNode = t.attribute('tint', 'vec4').w;
    this.mesh = new InstancedMesh(shape, soft, MANY);
    this.mesh.layers.set(PEOPLE_LAYER);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.pan = model([
      [new LatheGeometry([[0.0001, 0], [0.105, 0], [0.13, 0.045], [0.124, 0.045], [0.101, 0.007], [0.0001, 0.007]].map(([x, y]) => new Vector2(x, y)), 24), '#34363a'],
      [new CylinderGeometry(0.011, 0.014, 0.17, 8).rotateX(Math.PI / 2).translate(0, 0.04, 0.21), '#8a5a35'],
      [new CylinderGeometry(0.103, 0.098, 0.016, 20).translate(0, 0.016, 0), '#c9542f'],
      ...([[0.05, 0.02, '#6faa3c'], [-0.05, 0.035, '#f2b632'], [0.01, -0.06, '#f3e6c0'], [-0.03, -0.02, '#6faa3c'], [0.03, 0.06, '#e8703a']] as const).map(([x, z, c]): [BufferGeometry, string] => [ball(0.019, x, 0.028, z, 0.7), c]),
    ], solid);
    this.spoon = model([[new CylinderGeometry(0.007, 0.009, 0.26, 8).translate(0, 0.14, 0), '#c08a52'], [ball(0.024, 0, 0.012, 0, 0.6), '#c08a52']], solid);
    const foam: [BufferGeometry, string][] = [[new CylinderGeometry(1, 1, 0.01, 40).scale(0.76, 1, 0.33).translate(0, 0.53, 0), '#9fd8ee']];
    for (let i = 0; i < 46; i++) {
      // Spread evenly like seeds in a sunflower, so no patch of water is left bare for long.
      const [r, a] = [Math.sqrt((i + 0.5) / 46), i * 2.39996];
      foam.push([ball(0.055 + 0.028 * Math.abs(Math.sin(i * 7.3)), Math.cos(a) * r * 0.66, 0.545, Math.sin(a) * r * 0.25, 0.8), i % 7 ? '#fbfdff' : '#f3e3ef']);
    }
    // A duck, because there has to be one.
    foam.push([ball(0.042, 0.5, 0.645, 0.06, 0.8), '#ffd23f'], [ball(0.028, 0.475, 0.687, 0.06), '#ffd23f'], [new ConeGeometry(0.012, 0.026, 8).rotateZ(Math.PI / 2).translate(0.44, 0.685, 0.06), '#f08a24']);
    this.tub = model(foam, solid);
    this.bowl = model([
      [new LatheGeometry([[0.0001, 0], [0.035, 0], [0.078, 0.045], [0.074, 0.046], [0.03, 0.006], [0.0001, 0.006]].map(([x, y]) => new Vector2(x, y)), 24), '#4f93a8'],
      [ball(0.066, 0, 0.036, 0, 0.42), '#d9683a'], [ball(0.016, 0.02, 0.062, 0.01), '#6faa3c'], [ball(0.015, -0.025, 0.06, -0.012), '#f2b632'], [ball(0.013, 0.002, 0.064, -0.028), '#f3e6c0'],
    ], solid);
    this.apple = model([[ball(0.037, 0, 0.03, 0, 0.92), '#d63c33'], [new BoxGeometry(0.004, 0.022, 0.004).translate(0, 0.072, 0), '#5b3b22'], [ball(0.012, 0.012, 0.074, 0, 0.35), '#6faa3c']], solid);
    this.group.add(this.mesh, this.pan, this.spoon, this.tub, this.bowl, this.apple);
    scene.add(this.group);
  }

  get busy(): DeedId | null { return this.now?.id ?? null; }
  /** Whether pressing the use key with nothing in reach does anything. */
  get hungry(): boolean { return !!this.food && !this.bites; }
  get eating(): boolean { return this.bites > 0; }

  /** What the use key offers right now, if this has a say in it. */
  prompt(resting: boolean): string | null {
    if (this.now) return this.now.deed.seconds ? 'Stop' : this.now.id === 'bath' ? 'Get out' : 'Step out';
    if (this.hungry) return resting ? 'Get up' : 'Eat';
    return null;
  }

  begin(id: DeedId, place: Matrix4, yaw: number, third: boolean): void {
    this.end();
    const deed = DEEDS[id];
    const at = new Vector3(deed.at[0], 0, deed.at[1]).applyMatrix4(place);
    const facing = yaw + deed.turn;
    // From behind, the view swings round to where there is something to see.
    const look = !third ? facing : deed.turn ? yaw + (id === 'bath' ? 0.35 : 0.25) : yaw + 0.85;
    this.player.sit(new Vector3(at.x, at.y + deed.eyes, at.z), facing, third ? (id === 'bath' ? -0.5 : -0.22) : deed.pitch, { act: deed.act, floor: at.y, look });
    this.now = { id, deed, place: place.clone(), yaw, time: 0, owed: deed.puffs.map(() => 0) };
    if (id === 'cook') { this.set(this.pan, place, [-0.21, 0.936, 0.13]); this.pan.visible = true; }
    if (id === 'bath') { this.set(this.tub, place, [0, 0, 0]); this.tub.visible = true; }
  }

  eat(): void { if (this.hungry) this.bites = 6; }

  /** Stops whatever is going on. Food in the hand stays there. */
  end(): void {
    this.now = null;
    this.pan.visible = this.tub.visible = this.spoon.visible = false;
  }
  /** Leaves nothing behind, for when the building tools come out. */
  clear(): void {
    this.end();
    this.food = null;
    this.bites = 0;
    this.puffs.length = 0;
    this.draw();
    this.bowl.visible = this.apple.visible = false;
  }

  private set(m: Mesh, place: Matrix4, at: [number, number, number]): void {
    new Matrix4().makeTranslation(...at).premultiply(place).decompose(m.position, m.quaternion, m.scale);
  }

  tick(dt: number, me: Body): void {
    const n = this.now;
    // Walking off ends it as surely as pressing the key.
    if (n && !this.player.rest) this.end();
    else if (n) {
      n.time += dt;
      n.deed.puffs.forEach((k, i) => {
        n.owed[i]! += Math.min(dt, 0.1) * k.rate;
        while (n.owed[i]! >= 1) {
          n.owed[i]!--;
          if (this.puffs.length >= MANY) continue;
          const [a, r] = [Math.random() * Math.PI * 2, Math.sqrt(Math.random()) * k.spread];
          const wide = n.id === 'bath' && i === 0 ? 0.45 : 1;
          const p = new Vector3(k.at[0] + Math.cos(a) * r, k.at[1], k.at[2] + Math.sin(a) * r * wide).applyMatrix4(n.place);
          this.puffs.push({ p, v: new Vector3((Math.random() - 0.5) * 2 * k.drift, k.up * (0.8 + Math.random() * 0.4), (Math.random() - 0.5) * 2 * k.drift), age: 0, kind: k, size: k.size * (0.7 + Math.random() * 0.6) });
        }
      });
      if (n.deed.seconds && n.time > n.deed.seconds) {
        if (n.id === 'cook') this.food = 'bowl';
        if (n.id === 'snack') this.food = 'apple';
        this.end();
        this.player.stand();
      }
    }
    // Sitting down with a meal is all it takes to start on it.
    if (this.hungry && this.player.rest && !this.now) this.bites = 9;
    if (this.bites > 0 && (this.bites -= dt) <= 0) { this.bites = 0; this.food = null; }
    me.eating = this.eating;
    me.holding = !!this.food;
    this.hands(me);
    if (this.puffs.length || this.mesh.visible) {
      for (let i = this.puffs.length; i--;) {
        const q = this.puffs[i]!;
        q.age += dt;
        if (q.age > q.kind.life) { this.puffs.splice(i, 1); continue; }
        q.v.y -= q.kind.fall * dt;
        q.p.addScaledVector(q.v, dt);
      }
      this.draw();
    }
  }

  private readonly q = new Quaternion();
  /** Puts the bowl, the apple and the spoon where the hands have got to. */
  private hands(me: Body): void {
    const seen = me.visible;
    this.bowl.visible = seen && this.food === 'bowl';
    this.apple.visible = seen && this.food === 'apple';
    this.spoon.visible = seen && this.busy === 'cook';
    if (this.bowl.visible) { me.hand(0, this.bowl.position); this.bowl.position.y += 0.012; }
    if (this.apple.visible) { me.hand(1, this.apple.position); this.apple.position.y += 0.005; }
    if (this.spoon.visible) {
      const hand = me.hand(1, new Vector3());
      const foot = new Vector3(-0.21, 0.955, 0.13).applyMatrix4(this.now!.place);
      const t = this.now!.time * 5;
      foot.x += Math.cos(t) * 0.045;
      foot.z += Math.sin(t) * 0.045;
      this.spoon.position.copy(foot);
      this.spoon.quaternion.copy(this.q.setFromUnitVectors(UP, hand.sub(foot).normalize()));
    }
  }

  private draw(): void {
    const [m, q, s, c] = [new Matrix4(), new Quaternion(), new Vector3(), new Color()];
    this.puffs.forEach((p, i) => {
      const k = p.age / p.kind.life;
      // In quickly, then swelling and thinning away to nothing.
      const r = p.size * Math.min(1, k * 8) * (1 + (p.kind.grow - 1) * k) * (p.kind.grow > 1 ? Math.min(1, (1 - k) * 2.5) : 1);
      m.compose(p.p, q, s.set(r, r * p.kind.long, r));
      this.mesh.setMatrixAt(i, m);
      c.set(p.kind.colors[Math.floor((p.size * 1e5) % p.kind.colors.length)]!);
      // Steam is see-through and fades; drops and vegetables are not.
      this.tint.setXYZW(i, c.r, c.g, c.b, p.kind.grow > 2 ? 0.34 * (1 - k) : 0.9);
    });
    this.mesh.count = this.puffs.length;
    this.mesh.visible = this.puffs.length > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.tint.needsUpdate = true;
  }
}
