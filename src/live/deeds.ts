import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshLambertNodeMaterial, type Object3D, Quaternion, SphereGeometry, Vector2, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PEOPLE_LAYER } from '../engine/engine';
import t from '../engine/tsl';
import type { Act, Body, Look } from './body';
import type { Player } from './player';

/** What can be carried in a hand and finished off. */
export type Food = 'bowl' | 'apple' | 'coffee' | 'pastry' | 'cone' | 'juice' | 'popcorn';
/** How the eating prompt reads. Left out: `Eat`. */
const DRINKS = new Set<Food>(['coffee', 'juice']);
/** Held in the left hand and eaten from with the right. The rest goes straight to the mouth. */
const DISHES = new Set<Food>(['bowl', 'popcorn']);

/** Things to put on in a clothes shop. */
export type Outfit = Pick<Look, 'top' | 'wears' | 'legs' | 'below'>;
export const OUTFITS: Outfit[] = [
  { top: '#e0663f', wears: 'jacket', legs: '#2c3344', below: 'jeans' }, { top: '#eab13c', wears: 'tee', legs: '#4a6654', below: 'shorts' }, { top: '#4f68ad', wears: 'hoodie', legs: '#74604a', below: 'jeans' },
  { top: '#6fa35c', wears: 'jacket', legs: '#d3bd90', below: 'shorts' }, { top: '#d6678a', wears: 'tee', legs: '#35507c', below: 'jeans' }, { top: '#f3e8d2', wears: 'sweater', legs: '#4a6654', below: 'jeans' },
  { top: '#c74a3a', wears: 'hoodie', legs: '#2c3344', below: 'shorts' }, { top: '#2f8a96', wears: 'hoodie', legs: '#35507c', below: 'jeans' },
];

/**
 * Things to do at home and in town. A piece of furniture names its deed in the catalog; this
 * says where the body goes, how it moves, and what steams, drips or bubbles.
 */
export type DeedId = 'cook' | 'snack' | 'bath' | 'shower' | 'wash' | 'rinse' | 'coffee' | 'pastry' | 'icecream' | 'popcorn' | 'drink' | 'fruit' | 'read' | 'dress' | 'fit' | 'smell' | 'toy' | 'hug' | 'slide' | 'swing';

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
  /** What is in the hand afterwards. */
  gives?: Food;
  /** Which way the camera looks from behind, against the piece's own front. */
  look?: number;
  /** What the use key says meanwhile, for deeds that end when you want them to. */
  leave?: string;
  puffs: Puffs[];
}
const steam = (at: [number, number, number], rate: number, size = 0.034): Puffs => ({ rate, at, spread: 0.12, up: 0.38, drift: 0.1, fall: 0, life: 1.7, size, grow: 2.2, long: 1, colors: ['#ffffff', '#eef3f5'] });
const drops = (at: [number, number, number], rate: number, spread: number, life: number): Puffs => ({ rate, at, spread, up: -1.6, drift: 0.12, fall: 5, life, size: 0.012, grow: 1, long: 5, colors: ['#3fa4dc', '#62bbe8', '#8fd2f2'] });
const bits = (at: [number, number, number], rate: number, spread: number, colors: string[], up = 1.3): Puffs => ({ rate, at, spread, up, drift: 0.5, fall: 3.4, life: 0.85, size: 0.02, grow: 1, long: 1, colors });
export const DEEDS: Record<DeedId, Deed> = {
  cook: {
    prompt: 'Cook a meal', act: 'cook', at: [-0.12, 0.72], eyes: 1.6, turn: 0, pitch: -0.55, seconds: 9, gives: 'bowl',
    puffs: [steam([-0.21, 1.02, 0.13], 9), { rate: 5, at: [-0.21, 1.0, 0.13], spread: 0.07, up: 1.25, drift: 0.12, fall: 4.6, life: 0.52, size: 0.016, grow: 1, long: 1, colors: ['#e2512f', '#f2b632', '#6faa3c', '#f3e6c0'] }],
  },
  snack: { prompt: 'Get a snack', act: 'reach', at: [0.05, 0.85], eyes: 1.6, turn: 0, pitch: -0.2, seconds: 1.3, gives: 'apple', puffs: [{ ...steam([0, 0.5, 0.42], 14, 0.035), up: -0.12, colors: ['#e4f3fa'] }] },
  wash: { prompt: 'Wash your hands', act: 'wash', at: [0, 0.6], eyes: 1.6, turn: 0, pitch: -0.6, seconds: 4.5, puffs: [drops([0, 1.03, -0.06], 46, 0.008, 0.1), { ...steam([0, 0.98, 0.08], 6, 0.018), up: 0.16, life: 0.9, grow: 1.1 }] },
  rinse: { prompt: 'Wash your hands', act: 'wash', at: [0, 0.66], eyes: 1.6, turn: 0, pitch: -0.6, seconds: 4.5, puffs: [drops([0, 1.18, -0.02], 60, 0.008, 0.2), { ...steam([0, 0.92, 0.1], 6, 0.018), up: 0.16, life: 0.9, grow: 1.1 }] },
  shower: { prompt: 'Take a shower', act: 'shower', leave: 'Step out', at: [0, 0.02], eyes: 1.6, turn: Math.PI, pitch: -0.12, puffs: [drops([0, 2.0, -0.06], 110, 0.1, 0.62), steam([0, 0.35, 0.1], 8, 0.05), { ...steam([0, 1.72, 0.02], 7, 0.028), up: 0.12, life: 1.1, grow: 1.2 }] },
  bath: { prompt: 'Take a bath', act: 'bathe', leave: 'Get out', at: [-0.3, 0], eyes: 0.88, turn: -Math.PI / 2, pitch: -0.2, puffs: [{ ...steam([0.1, 0.68, 0], 6, 0.022), spread: 0.36, up: 0.14, life: 2.6, grow: 1.4, colors: ['#ffffff', '#e2f3fb', '#fbe6f1'] }] },
  // Out in town.
  coffee: { prompt: 'Order a coffee', act: 'reach', at: [-0.1, 0.85], eyes: 1.6, turn: 0, pitch: -0.3, seconds: 2.4, gives: 'coffee', puffs: [steam([-0.12, 1.08, 0.18], 12, 0.026), steam([-0.5, 1.08, 0.18], 8, 0.02)] },
  pastry: { prompt: 'Choose a pastry', act: 'reach', at: [0, 1.02], eyes: 1.6, turn: 0, pitch: -0.4, seconds: 1.5, gives: 'pastry', puffs: [] },
  icecream: { prompt: 'Order an ice cream', act: 'reach', at: [0, 0.92], eyes: 1.6, turn: 0, pitch: -0.4, seconds: 2, gives: 'cone', puffs: [{ ...steam([0, 1, 0.1], 12, 0.03), up: 0.12, spread: 0.5, colors: ['#e4f3fa', '#ffffff'] }] },
  popcorn: { prompt: 'Get some popcorn', act: 'reach', at: [0, 0.8], eyes: 1.6, turn: 0, pitch: -0.2, seconds: 2, gives: 'popcorn', puffs: [bits([0, 1.12, 0], 16, 0.2, ['#f6ecd0', '#ecc255'], 1.6)] },
  drink: { prompt: 'Take a cold drink', act: 'reach', at: [0, 0.9], eyes: 1.6, turn: 0, pitch: -0.1, seconds: 1.4, gives: 'juice', puffs: [{ ...steam([0, 0.9, 0.42], 14, 0.035), up: -0.12, spread: 0.4, colors: ['#e4f3fa'] }] },
  fruit: { prompt: 'Pick an apple', act: 'reach', at: [0, 1.02], eyes: 1.6, turn: 0, pitch: -0.5, seconds: 1.2, gives: 'apple', puffs: [] },
  read: { prompt: 'Leaf through a book', act: 'read', at: [0, 0.84], eyes: 1.6, turn: 0, pitch: -0.6, seconds: 8, puffs: [] },
  dress: { prompt: 'Try on something new', act: 'dance', at: [0, 0.95], eyes: 1.6, turn: Math.PI, pitch: -0.1, seconds: 2.8, puffs: [bits([0, 1.1, 0.95], 30, 0.42, ['#ffe9a8', '#f7b9c4', '#a9dbe6', '#ffffff'], 1.1)] },
  fit: { prompt: 'Try on something new', act: 'dance', at: [0, 0.05], eyes: 1.6, turn: Math.PI, pitch: -0.1, seconds: 2.8, puffs: [bits([0, 1.1, 0.1], 30, 0.42, ['#ffe9a8', '#f7b9c4', '#a9dbe6', '#ffffff'], 1.1)] },
  smell: { prompt: 'Smell the flowers', act: 'smell', at: [0, 1], eyes: 1.5, turn: 0, pitch: -0.6, seconds: 3.6, puffs: [{ ...steam([0, 0.95, 0.35], 9, 0.022), spread: 0.35, up: 0.3, grow: 1.2, colors: ['#f3a9b8', '#f6d27a', '#fbf3ea'] }] },
  toy: { prompt: 'Play with the toys', act: 'dance', at: [0, 0.95], eyes: 1.6, turn: 0, pitch: -0.4, seconds: 4.5, puffs: [bits([0, 0.9, 0.3], 18, 0.35, ['#e2512f', '#f2b632', '#4f9ac0', '#6faa3c'], 1.9)] },
  hug: { prompt: 'Hug the bear', act: 'hug', at: [0, 0.8], eyes: 1.4, turn: 0, pitch: -0.4, seconds: 3.4, puffs: [{ ...steam([0, 1.1, 0.3], 6, 0.03), spread: 0.25, up: 0.4, grow: 1.3, colors: ['#ee6f86', '#f59fb0'] }] },
  slide: { prompt: 'Go down the slide', act: 'reach', at: [0, -1.85], eyes: 1.6, turn: Math.PI, pitch: -0.3, look: Math.PI / 2 + 0.3, seconds: 3.3, puffs: [] },
  swing: { prompt: 'Sit on the swing', act: 'swing', at: [0.6, 0], eyes: 1.21, turn: Math.PI, pitch: -0.1, look: Math.PI + 0.45, leave: 'Hop off', puffs: [] },
};
/** Eyes on the way up the ladder and down the slide: height and depth in its own frame, and when. */
const RIDE: [number, number, number][] = [[0, 1.6, -1.85], [0.9, 2.45, -1.45], [1.4, 2.22, -0.8], [1.7, 2.18, -0.45], [2.45, 1.18, 0.95], [2.7, 1.04, 1.25], [3.05, 1.0, 1.7], [3.3, 1.0, 1.75]];
/** What a swing hangs from, and how it goes. */
const SWING = { top: 2.18, beat: 2.4, far: 0.55 };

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
  private now: { id: DeedId; deed: Deed; place: Matrix4; yaw: number; time: number; owed: number[]; part: Object3D | null; done: boolean } | null = null;
  /** What is in the hand, waiting to be eaten. */
  food: Food | null = null;
  /** New clothes were put on. */
  onDress: (outfit: Outfit) => void = () => {};
  private readonly foods = {} as Record<Food, Mesh>;
  private readonly book: Mesh;
  private worn = Math.floor(Math.random() * OUTFITS.length);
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
    this.foods.bowl = model([
      [new LatheGeometry([[0.0001, 0], [0.035, 0], [0.078, 0.045], [0.074, 0.046], [0.03, 0.006], [0.0001, 0.006]].map(([x, y]) => new Vector2(x, y)), 24), '#4f93a8'],
      [ball(0.066, 0, 0.036, 0, 0.42), '#d9683a'], [ball(0.016, 0.02, 0.062, 0.01), '#6faa3c'], [ball(0.015, -0.025, 0.06, -0.012), '#f2b632'], [ball(0.013, 0.002, 0.064, -0.028), '#f3e6c0'],
    ], solid);
    this.foods.apple = model([[ball(0.037, 0, 0.03, 0, 0.92), '#d63c33'], [new BoxGeometry(0.004, 0.022, 0.004).translate(0, 0.072, 0), '#5b3b22'], [ball(0.012, 0.012, 0.074, 0, 0.35), '#6faa3c']], solid);
    const cup = (y: number, r0: number, r1: number, h: number, c: string): [BufferGeometry, string] => [new CylinderGeometry(r1, r0, h, 14).translate(0, y + h / 2, 0), c];
    this.foods.coffee = model([cup(-0.01, 0.027, 0.036, 0.09, '#f6efe0'), cup(0.012, 0.031, 0.035, 0.036, '#c9694f'), cup(0.08, 0.039, 0.036, 0.014, '#5f4637')], solid);
    this.foods.juice = model([cup(-0.03, 0.028, 0.028, 0.1, '#e89a3c'), cup(0.07, 0.028, 0.013, 0.03, '#f2b85c'), cup(0.1, 0.014, 0.014, 0.018, '#fbf3ea')], solid);
    this.foods.pastry = model([-2, -1, 0, 1, 2].map((i): [BufferGeometry, string] => [ball(0.03 - Math.abs(i) * 0.005, i * 0.026, 0.03, Math.abs(i) * 0.01), i % 2 ? '#c98a4a' : '#b9743a']), solid);
    this.foods.cone = model([[new ConeGeometry(0.03, 0.12, 12).rotateX(Math.PI).translate(0, 0.02, 0), '#dba25c'], [ball(0.036, 0, 0.095, 0), '#f3b3c0'], [ball(0.031, 0.004, 0.142, 0), '#f8ecd2'], [ball(0.011, 0.004, 0.176, 0), '#d63c33']], solid);
    this.foods.popcorn = model([[new CylinderGeometry(0.06, 0.045, 0.12, 4, 1).rotateY(Math.PI / 4).translate(0, 0.05, 0), '#c4463b'], ...Array.from({ length: 11 }, (_, i): [BufferGeometry, string] => [ball(0.017, Math.cos(i * 2.4) * 0.011 * Math.sqrt(i), 0.118 - i * 0.0015, Math.sin(i * 2.4) * 0.011 * Math.sqrt(i)), i % 3 ? '#f8f0d8' : '#ecc255'])], solid);
    this.book = model([-1, 1].flatMap((s): [BufferGeometry, string][] => [[new BoxGeometry(0.15, 0.008, 0.21).rotateZ(s * 0.22).translate(s * 0.074, 0.016, 0), '#4f7f96'], [new BoxGeometry(0.138, 0.014, 0.195).rotateZ(s * 0.22).translate(s * 0.07, 0.026, 0), '#f8f1de']]), solid);
    this.group.add(this.mesh, this.pan, this.spoon, this.tub, this.book, ...Object.values(this.foods));
    scene.add(this.group);
  }

  get busy(): DeedId | null { return this.now?.id ?? null; }
  /** Whether pressing the use key with nothing in reach does anything. */
  get hungry(): boolean { return !!this.food && !this.bites; }
  get eating(): boolean { return this.bites > 0; }

  /** What the use key offers right now, if this has a say in it. */
  prompt(resting: boolean): string | null {
    if (this.now) return this.now.deed.leave ?? 'Stop';
    if (this.hungry) return resting ? 'Get up' : DRINKS.has(this.food!) ? 'Drink' : 'Eat';
    return null;
  }

  /** `part` is the piece of furniture that moves along, if it has one. */
  begin(id: DeedId, place: Matrix4, yaw: number, third: boolean, part: Object3D | null = null): void {
    this.end();
    const deed = DEEDS[id];
    const at = new Vector3(deed.at[0], 0, deed.at[1]).applyMatrix4(place);
    const facing = yaw + deed.turn;
    // From behind, the view swings round to where there is something to see.
    const look = !third ? facing : deed.look !== undefined ? yaw + deed.look : deed.turn ? yaw + (id === 'bath' ? 0.35 : 0.25) : yaw + 0.85;
    this.player.sit(new Vector3(at.x, at.y + deed.eyes, at.z), facing, third ? (id === 'bath' ? -0.5 : -0.22) : deed.pitch, { act: deed.act, floor: id === 'swing' ? undefined : at.y, look });
    this.now = { id, deed, place: place.clone(), yaw, time: 0, owed: deed.puffs.map(() => 0), part, done: false };
    if (id === 'cook') { this.set(this.pan, place, [-0.21, 0.936, 0.13]); this.pan.visible = true; }
    if (id === 'bath') { this.set(this.tub, place, [0, 0, 0]); this.tub.visible = true; }
  }

  eat(): void { if (this.hungry) this.bites = 6; }

  /** Stops whatever is going on. Food in the hand stays there. */
  end(): void {
    if (this.now?.part) this.tilt(this.now.part, 0);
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
    for (const m of Object.values(this.foods)) m.visible = false;
    this.book.visible = false;
  }

  private set(m: Mesh, place: Matrix4, at: [number, number, number]): void {
    new Matrix4().makeTranslation(...at).premultiply(place).decompose(m.position, m.quaternion, m.scale);
  }

  /** Hangs a swing at an angle. */
  private tilt(part: Object3D, angle: number): void {
    part.matrix.makeTranslation(0, SWING.top, 0).multiply(new Matrix4().makeRotationX(-angle)).multiply(new Matrix4().makeTranslation(0, -SWING.top, 0));
    part.updateMatrixWorld(true);
  }

  /** Moves whoever is on the swing or the slide. */
  private ride(me: Body): void {
    const n = this.now!;
    const { rest } = this.player;
    if (!rest) return;
    if (n.id === 'swing') {
      const angle = Math.sin(n.time * SWING.beat) * SWING.far * Math.min(1, n.time / 5);
      const top = new Vector3(n.deed.at[0], SWING.top, 0).applyMatrix4(n.place);
      const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0).transformDirection(n.place), -angle);
      const still = new Vector3(n.deed.at[0], n.deed.eyes, 0).applyMatrix4(n.place);
      rest.position.copy(still).sub(top).applyQuaternion(turn).add(top);
      me.sway = Math.cos(n.time * SWING.beat);
      me.stand(still.x, still.y, still.z, rest.yaw);
      me.group.position.sub(top).applyQuaternion(turn).add(top);
      me.group.quaternion.premultiply(turn);
      if (n.part) this.tilt(n.part, angle);
    } else {
      const i = Math.max(1, RIDE.findIndex((p) => p[0] >= n.time));
      const [a, b] = [RIDE[i - 1]!, RIDE[i]!];
      const k = Math.min(1, (n.time - a[0]) / (b[0] - a[0]));
      rest.position.set(0, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k).applyMatrix4(n.place);
      // Up the ladder on the feet, down on the seat of the trousers.
      const up = n.time < 1.2;
      rest.act = up ? 'reach' : 'sit';
      rest.floor = up ? rest.position.y - 1.6 : undefined;
    }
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
      if (n.id === 'swing' || n.id === 'slide') this.ride(me);
      if ((n.id === 'dress' || n.id === 'fit') && !n.done && n.time > 1.2) {
        n.done = true;
        // Never the same thing twice in a row.
        this.worn = (this.worn + 1 + Math.floor(Math.random() * (OUTFITS.length - 1))) % OUTFITS.length;
        this.onDress(OUTFITS[this.worn]!);
      }
      if (n.deed.seconds && n.time > n.deed.seconds) {
        if (n.deed.gives) this.food = n.deed.gives;
        if (n.id === 'slide') {
          this.player.feet.set(0, 0.05, 2.35).applyMatrix4(n.place);
          this.player.velocity.set(0, 0, 0);
        }
        this.end();
        this.player.stand();
      }
    }
    // Sitting down with a meal is all it takes to start on it.
    if (this.hungry && this.player.rest && !this.now) this.bites = 9;
    if (this.bites > 0 && (this.bites -= dt) <= 0) { this.bites = 0; this.food = null; }
    me.eating = this.eating;
    me.holding = !!this.food;
    me.grip = this.food && DISHES.has(this.food) ? 0 : 1;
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
  /** Puts food, book and spoon where the hands have got to. */
  private hands(me: Body): void {
    const seen = me.visible;
    for (const [id, m] of Object.entries(this.foods) as [Food, Mesh][]) if ((m.visible = seen && this.food === id)) { me.hand(me.grip, m.position); m.position.y += 0.008; m.rotation.y = me.group.rotation.y; }
    this.book.visible = seen && this.busy === 'read';
    this.spoon.visible = seen && this.busy === 'cook';
    if (this.book.visible) { me.hand(0, this.book.position).add(me.hand(1, new Vector3())).multiplyScalar(0.5); this.book.position.y += 0.03; this.book.rotation.set(0.5, me.group.rotation.y, 0, 'YXZ'); }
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
