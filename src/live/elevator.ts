import { BoxGeometry, BufferAttribute, Color, Group, Matrix4, Mesh, MeshBasicNodeMaterial, Vector3, type BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { carParts, landingLeaf, shaftFrame, type CarPart } from '../build/elevator';
import { VIEW_LAYER, inView, type Engine } from '../engine/engine';
import t from '../engine/tsl';
import { CAR_TALL, carOf, DOORWAY } from '../model/elevators';
import type { Building, Elevator } from '../model/types';
import type { MovingBox } from './player';
import { Eased, type Usable } from './things';

const { attribute, uniform } = t;

/** How long the car needs for a climb, in seconds. Tall climbs get faster rather than longer. */
export const rideTime = (climb: number): number => Math.min(5.6, 1.7 + Math.abs(climb) / 14);
/** Doors that nobody uses close after this long. */
const WAIT = 3.5;

/** Where an elevator's car is and what its doors are doing. Knows nothing about pictures, so it can be tested alone. */
export class Ride {
  /** Height of the car's floor. */
  y: number;
  /** The floor it stands at, or left last. */
  at = 0;
  to: number | null = null;
  readonly door = new Eased(0, 0.65);
  private part = 0;
  private idle = 0;
  private span = 1;

  constructor(readonly e: Elevator, public stops: number[]) { this.y = stops[0]!; }

  /** The car is on its way between floors. */
  get moving(): boolean { return this.to !== null && this.door.value === 0 && this.part > 0; }
  /** The floor it stands at or is passing. */
  get nearest(): number { let best = 0; this.stops.forEach((y, i) => { if (Math.abs(y - this.y) < Math.abs(this.stops[best]! - this.y)) best = i; }); return best; }
  /** Whether someone can walk through the doors on this floor. */
  open(floor: number): boolean { return this.at === floor && this.part === 0 && this.door.value > 0.88; }
  /** How far the doors on this floor stand open. */
  gap(floor: number): number { return this.at === floor && this.part === 0 ? this.door.smooth : 0; }

  /** In the car's own frame: is this spot inside it, or between the doors? */
  where(x: number, y: number, z: number): 'in' | 'way' | 'out' {
    const { half, back, front } = carOf(this.e);
    if (y < this.y - 0.5 || y > this.y + CAR_TALL) return 'out';
    if (Math.abs(x) <= half && z >= back && z <= front - 0.2) return 'in';
    return Math.abs(x) <= DOORWAY[0] / 2 + 0.1 && z > front - 0.2 && z < this.e.depth / 2 + 0.3 ? 'way' : 'out';
  }

  /** Sends the car to a floor, or opens the doors if it is already there. */
  send(floor: number): void {
    if (this.to !== null || !(floor in this.stops)) return;
    this.idle = 0;
    if (floor === this.at) { this.door.target = 1; return; }
    this.to = floor;
    this.door.target = 0;
  }

  /** `ready` tells whether the floor it goes to can be walked on yet. Returns how far the car moved. */
  tick(dt: number, who: 'in' | 'way' | 'out', ready: boolean): number {
    // Nobody is ever caught between the doors.
    if (this.part === 0 && who === 'way' && this.door.value > 0) this.door.target = 1;
    else if (this.to !== null && this.part === 0) this.door.target = 0;
    this.door.tick(dt);
    if (this.to === null) {
      this.idle = who === 'out' && this.door.value === 1 ? this.idle + dt : 0;
      if (this.idle > WAIT) this.door.target = 0;
      return 0;
    }
    if (this.door.value > 0) return 0;
    const [from, goal] = [this.stops[this.at]!, this.stops[this.to]!];
    if (this.part === 0) this.span = rideTime(goal - from) * (who === 'in' ? 1 : 0.55);
    this.part = Math.min(1, this.part + dt / this.span);
    const p = this.part;
    const was = this.y;
    this.y = from + (goal - from) * p * p * p * (p * (p * 6 - 15) + 10);
    if (p === 1 && ready) {
      this.y = goal;
      this.at = this.to;
      this.to = null;
      this.part = this.idle = 0;
      this.door.target = 1;
    }
    return this.y - was;
  }
}

const shape = (parts: CarPart[]): BufferGeometry => mergeGeometries(parts.map(({ at, size, color, lit }) => {
  const g = new BoxGeometry(...size).translate(...at);
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const c = new Color(color);
  // Shading that comes from the lamp in the car's ceiling: floors brightest, walls dimmer toward the floor.
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = lit ? 2.1 : n.getY(i) > 0.5 ? 0.86 : n.getY(i) < -0.5 ? 0.62 : (n.getX(i) ? 0.72 : 0.8) * (0.72 + 0.28 * Math.min(1, p.getY(i) / 1.8));
    c.clone().multiplyScalar(k).toArray(out, i * 3);
  }
  g.setAttribute('color', new BufferAttribute(out, 3));
  g.deleteAttribute('uv');
  return g;
}));

/** One elevator in the world: its car, its doors on the floors that are set up, and what can be pressed. */
export class Lift {
  readonly ride: Ride;
  readonly car = new Group();
  private readonly leaves: Mesh[];
  private readonly glow = uniform(1);
  private readonly material = new MeshBasicNodeMaterial();
  private readonly base: Matrix4;
  private readonly back: Matrix4;
  private readonly spot = new Vector3();
  private landings = new Map<number, { leaves: Mesh[]; box: MovingBox; usable: Usable; at: Vector3 }>();
  who: 'in' | 'way' | 'out' = 'out';
  /** The floor chosen on the panel. */
  pick = 0;
  readonly boxes: MovingBox[] = [];
  /** The car's floor, which carries whoever stands on it. */
  readonly deck: MovingBox;

  constructor(private readonly engine: Engine, readonly key: string, b: Building, e: Elevator) {
    this.ride = new Ride(e, b.levels.map((l) => b.origin[1] + l.elevation));
    this.base = new Matrix4().makeRotationY(b.rotation).setPosition(b.origin[0], 0, b.origin[2]).multiply(shaftFrame(e, 0));
    this.back = this.base.clone().invert();
    const parts = carParts(e);
    this.material.colorNode = attribute('color', 'vec3').mul(this.glow);
    const add = (g: BufferGeometry) => { const m = new Mesh(g, this.material); inView(m); this.car.add(m); return m; };
    add(shape(parts.body));
    this.leaves = ([-1, 1] as const).map((s) => add(shape([parts.leaf(s)])));
    this.car.matrixAutoUpdate = false;
    engine.scene.add(this.car);
    const { half, back, front } = carOf(e);
    const [mid, deep, T] = [(front + back) / 2, front - back, CAR_TALL];
    const m = this.car.matrixWorld;
    const wall = (center: [number, number, number], size: [number, number, number], solid?: () => boolean) => this.boxes.push({ matrix: m, center, size, solid });
    wall([0, T / 2, back - 0.05], [2 * half + 0.2, T, 0.1]);
    for (const s of [-1, 1]) {
      wall([s * (half + 0.05), T / 2, mid], [0.1, T, deep]);
      const w = half + 0.1 - DOORWAY[0] / 2;
      wall([s * (DOORWAY[0] / 2 + w / 2), T / 2, front + 0.03], [w, T, 0.05]);
    }
    wall([0, T / 2, front + 0.03], [DOORWAY[0], T, 0.05], () => this.ride.moving || this.ride.door.value < 0.88);
    wall([0, T + 0.05, mid], [2 * half + 0.2, 0.1, deep + 0.2]);
    this.deck = { matrix: m, center: [0, -0.05, (back + e.depth / 2) / 2], size: [2 * half, 0.1, e.depth / 2 - back] };
    this.place();
  }

  /** Hangs doors on the floors that are set up in full. */
  serve(floors: number[]): void {
    const { e } = this.ride;
    for (const [i, l] of this.landings) if (!floors.includes(i)) { for (const m of l.leaves) { m.removeFromParent(); m.geometry.dispose(); } this.landings.delete(i); }
    for (const i of floors) {
      if (this.landings.has(i) || !(i in this.ride.stops)) continue;
      const matrix = this.base.clone().multiply(new Matrix4().makeTranslation(0, this.ride.stops[i]!, 0));
      const leaves = ([-1, 1] as const).map((s) => {
        const { finish, geometry } = landingLeaf(e, s).build()[0]!;
        const m = new Mesh(geometry, this.engine.materials.get(finish));
        m.castShadow = m.receiveShadow = true;
        inView(m);
        m.matrixAutoUpdate = false;
        m.matrix.copy(matrix);
        this.engine.scene.add(m);
        return m;
      });
      const shut = () => !this.ride.open(i);
      const usable: Usable = {
        id: `${this.key}/${i}`, box: { matrix, center: [0.12, 1.08, e.depth / 2], size: [DOORWAY[0] + 0.5, 2.1, 0.06] },
        // Once the doors stand open there is nothing left to press.
        get reach() { return shut() ? 2.3 : 0; },
        prompt: () => (this.ride.to === null ? 'Call the elevator' : 'It is on its way'),
        use: () => this.ride.send(i),
      };
      this.landings.set(i, { leaves, usable, at: new Vector3(0, 1, e.depth / 2).applyMatrix4(matrix), box: { matrix, center: [0, 1.1, e.depth / 2 - 0.06], size: [DOORWAY[0], 2.2, 0.06], solid: shut } });
    }
    this.hang();
  }
  get usables(): Usable[] { return [...this.landings.values()].map((l) => l.usable); }
  get solids(): MovingBox[] { return [...this.boxes, ...[...this.landings.values()].map((l) => l.box)]; }

  private place(): void {
    this.car.matrix.copy(this.base).multiply(new Matrix4().makeTranslation(0, this.ride.y, 0));
    this.car.matrixWorldNeedsUpdate = true;
    this.car.updateMatrixWorld(true);
  }
  private hung = -1;
  private hang(): void {
    const slide = DOORWAY[0] / 2 - 0.03;
    const k = this.ride.gap(this.ride.at);
    this.leaves.forEach((m, j) => { m.matrixAutoUpdate = false; m.matrix.makeTranslation((j ? 1 : -1) * slide * k, 0, 0); m.matrixWorldNeedsUpdate = true; });
    this.car.updateMatrixWorld(true);
    const lift = new Matrix4();
    for (const [i, l] of this.landings) l.leaves.forEach((m, j) => {
      m.matrix.copy(l.box.matrix).multiply(lift.makeTranslation((j ? 1 : -1) * slide * this.ride.gap(i), 0, 0));
      m.matrixWorldNeedsUpdate = true;
    });
    this.hung = k + this.ride.at;
  }

  /** Moves the car and its doors on. Returns how far it carried the person in it. */
  tick(dt: number, feet: Vector3, ready: boolean): number {
    const { ride } = this;
    this.spot.copy(feet).applyMatrix4(this.back);
    this.who = ride.where(this.spot.x, this.spot.y, this.spot.z);
    // The lamp in the car looks the same whatever the eye is used to, but holds still for whoever rides in it.
    if (this.who !== 'in') this.glow.value = 0.42 / Math.max(1e-4, this.engine.exposure.value);
    const by = ride.tick(dt, this.who, ready);
    if (by) this.place();
    if (ride.gap(ride.at) + ride.at !== this.hung) { this.hang(); this.engine.refreshSun(); }
    return this.who === 'in' ? by : 0;
  }

  /** In the plan, the floor that is looked at. */
  cut: number | null = null;
  /** Draws only what can be seen: the car behind open doors, the doors of the floor the eye is on. */
  show(eye: Vector3): void {
    const inside = this.who !== 'out';
    this.car.visible = this.cut === null && (inside || this.ride.gap(this.ride.at) > 0);
    for (const [i, l] of this.landings) {
      const on = this.cut !== null ? i <= this.cut : l.at.distanceTo(eye) < 30 && Math.abs(l.at.y - eye.y) < 4;
      for (const m of l.leaves) if (on) m.layers.enable(VIEW_LAYER); else m.layers.disable(VIEW_LAYER);
    }
  }

  dispose(): void {
    this.serve([]);
    this.car.removeFromParent();
    for (const m of this.car.children as Mesh[]) m.geometry.dispose();
    this.material.dispose();
  }
}
