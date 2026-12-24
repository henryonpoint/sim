import type RAPIER from '@dimforge/rapier3d-compat';
import { SIZES, type Car, type CarKind } from '../life/traffic';

/**
 * How the player's car moves and what it bumps into, in town coordinates. The
 * engine and tires are a simple model made to be fun; Rapier finds the contacts.
 * The car stands upright on the ground beneath its wheels, so it can never end
 * up on its roof.
 */
type Rapier = typeof RAPIER;
let ready: Promise<Rapier> | null = null;
/** Fetched the first time somebody comes near a car. A failed download may be tried again. */
export function loadRapier(): Promise<Rapier> {
  ready ??= import('@dimforge/rapier3d-compat').then(async (m) => { const R = (m.default ?? m) as Rapier; await R.init(); return R; }).catch((e) => { ready = null; throw e; });
  return ready;
}

export interface Pedals { gas: number; steer: number; hand: boolean }
/** Something that never moves, as loose triangles. A new `from` means it has changed. */
export interface Still { key: string; from: object; position: Float32Array | (() => Float32Array) }
export interface Block { x: number; z: number; yaw: number; width: number; depth: number }

/** Top speed (meters per second), pull, weight and how eagerly it turns. */
export const FEEL: Record<CarKind, { top: number; pull: number; mass: number; turn: number }> = {
  pip: { top: 18, pull: 8, mass: 0.9, turn: 1.15 }, wagon: { top: 19, pull: 7.2, mass: 1.3, turn: 1 }, van: { top: 16, pull: 6, mass: 1.7, turn: 0.92 },
  pickup: { top: 18, pull: 7, mass: 1.7, turn: 0.95 }, cab: { top: 20, pull: 7.8, mass: 1.3, turn: 1.05 }, bus: { top: 14, pull: 4.6, mass: 4, turn: 0.85 },
};
const BACK = 6;
const GRIP = 9;
/** What passes under the car, such as a curb. */
const UNDER = 0.24;
const LIFT = 0.38;

interface Loose { car: Car; body: RAPIER.RigidBody; moving: boolean; /** Where it was found. */ from: [number, number] }

export class CarWorld {
  private readonly world: RAPIER.World;
  private readonly stills = new Map<string, { from: object; collider: RAPIER.Collider | null }>();
  private readonly loose = new Map<Car, Loose>();
  private readonly blocks: RAPIER.Collider[] = [];
  private laid: readonly Block[] | null = null;
  private mine: { car: Car; body: RAPIER.RigidBody } | null = null;
  private heights = [0, 0, 0, 0];
  /** How hard the car hit something in the last step, meters per second. */
  bump = 0;
  /** Sideways slip of the tires, meters per second. */
  slip = 0;

  constructor(private readonly R: Rapier, edge: { west: number; east: number; north: number; south: number }) {
    this.world = new R.World({ x: 0, y: 0, z: 0 });
    // The edge of the world.
    const [w, l, m, c] = [(edge.east - edge.west) / 2, (edge.south - edge.north) / 2, (edge.south + edge.north) / 2, (edge.east + edge.west) / 2];
    for (const [x, z, a, b] of [[edge.west - 1, m, 1, l], [edge.east + 1, m, 1, l], [c, edge.north - 1, w, 1], [c, edge.south + 1, w, 1]] as const) this.world.createCollider(R.ColliderDesc.cuboid(a, 6, b).setTranslation(x, 5, z));
  }

  private shape(kind: CarKind): RAPIER.ColliderDesc {
    const { length, width, height } = SIZES[kind];
    const round = 0.18;
    const up = (height - UNDER) / 2;
    return this.R.ColliderDesc.roundCuboid(width / 2 - round, up - round, length / 2 - round, round).setTranslation(0, UNDER + up, 0).setMass(FEEL[kind].mass).setFriction(0.12).setRestitution(0.18);
  }
  private body(c: Car, moving: boolean): RAPIER.RigidBody {
    const { R } = this;
    const d = moving ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic().enabledTranslations(true, false, true).enabledRotations(false, true, false);
    const body = this.world.createRigidBody(d.setTranslation(c.x, c.y ?? 0, c.z).setRotation(turned(c.yaw)));
    this.world.createCollider(this.shape(c.kind), body);
    return body;
  }

  /** Takes the wheel of a car, also after its shape changed. */
  drive(c: Car | null): void {
    if (this.mine) { this.world.removeRigidBody(this.mine.body); this.mine = null; }
    if (!c) return;
    this.forget(c);
    const body = this.body(c, false);
    body.enableCcd(true);
    this.mine = { car: c, body };
    this.heights.fill(c.y ?? 0);
  }
  private forget(c: Car): void { const l = this.loose.get(c); if (l) { this.world.removeRigidBody(l.body); this.loose.delete(c); } }

  /** What stands around the car. One new piece is taken in per call, or all of them. True when something was. */
  surround(stills: Iterable<Still>, all = false): boolean {
    const seen = new Set<string>();
    let took = false;
    for (const s of stills) {
      seen.add(s.key);
      const had = this.stills.get(s.key);
      if (had?.from === s.from || (took && !all)) continue;
      if (had?.collider) this.world.removeCollider(had.collider, false);
      const position = low(typeof s.position === 'function' ? s.position() : s.position);
      const n = position.length / 3;
      const collider = n ? this.world.createCollider(this.R.ColliderDesc.trimesh(position, Uint32Array.from({ length: n }, (_, i) => i)).setFriction(0.1)) : null;
      this.stills.set(s.key, { from: s.from, collider });
      took = true;
    }
    for (const [k, h] of this.stills) if (!seen.has(k)) { if (h.collider) this.world.removeCollider(h.collider, false); this.stills.delete(k); }
    return took;
  }
  holds(key: string): boolean { return this.stills.has(key); }
  /** Benches and the like. */
  furnish(blocks: readonly Block[]): void {
    if (blocks === this.laid) return;
    this.laid = blocks;
    for (const c of this.blocks.splice(0)) this.world.removeCollider(c, false);
    for (const b of blocks) this.blocks.push(this.world.createCollider(this.R.ColliderDesc.cuboid(b.width / 2, 0.4, b.depth / 2).setTranslation(b.x, 0.5, b.z).setRotation(turned(b.yaw))));
  }

  /** Other cars nearby: those that drive have their own way, parked ones can be nudged. */
  private meet(moving: Car[], parked: Car[]): void {
    const me = this.mine!.car;
    const near = (c: Car, r: number) => c !== me && !c.off && (c.x - me.x) ** 2 + (c.z - me.z) ** 2 < r * r;
    const listed = [new Set(parked), new Set(moving)];
    for (const l of [...this.loose.values()]) {
      const t = l.body.translation();
      // Gone from town, or put somewhere else by someone other than us: its body goes too.
      if (!near(l.car, 36) || !listed[+l.moving]!.has(l.car) || (!l.moving && Math.hypot(t.x - l.car.x, t.z - l.car.z) > 0.05)) this.forget(l.car);
    }
    for (const [list, drives] of [[moving, true], [parked, false]] as const) for (const c of list) if (near(c, 28) && !this.loose.has(c)) this.loose.set(c, { car: c, moving: drives, body: this.body(c, drives), from: [c.x, c.z] });
    for (const { car, body, moving: drives } of this.loose.values()) {
      if (!drives) continue;
      const t = body.translation();
      // One that turned up somewhere else is not dragged through everything in between.
      if (Math.hypot(t.x - car.x, t.z - car.z) > 3) { body.setTranslation({ x: car.x, y: 0, z: car.z }, true); body.setRotation(turned(car.yaw), true); }
      body.setNextKinematicTranslation({ x: car.x, y: 0, z: car.z });
      body.setNextKinematicRotation(turned(car.yaw));
    }
  }

  /** The ground at a spot, looking down from a little above `from`. */
  ground(x: number, z: number, from: number): number {
    const ray = new this.R.Ray({ x, y: from + LIFT, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, from + LIFT + 0.5, true, this.R.QueryFilterFlags.ONLY_FIXED);
    return hit ? Math.max(0, from + LIFT - hit.timeOfImpact) : 0;
  }
  /** How far a ray gets before a wall. */
  free(x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number): number {
    const hit = this.world.castRay(new this.R.Ray({ x, y, z }, { x: dx, y: dy, z: dz }), far, true, this.R.QueryFilterFlags.ONLY_FIXED);
    return hit ? hit.timeOfImpact : far;
  }

  /** Where the driven car could stand as another kind: where it is or a step aside. Null when there is no room. */
  room(kind: CarKind): [number, number] | null {
    if (!this.mine) return null;
    const { car: c, body } = this.mine;
    const { length, width, height } = SIZES[kind];
    const up = (height - UNDER) / 2;
    const box = new this.R.Cuboid(width / 2 + 0.02, up - 0.02, length / 2 + 0.02);
    const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    for (const along of [0, 0.5, -0.5, 1, -1, 1.7, -1.7, 2.4, -2.4]) for (const aside of [0, 0.3, -0.3, 0.7, -0.7]) {
      const at: [number, number] = [c.x + k * aside + s * along, c.z - s * aside + k * along];
      const y = Math.max(c.y ?? 0, this.ground(at[0], at[1], c.y ?? 0));
      if (!this.world.intersectionWithShape({ x: at[0], y: y + UNDER + up + 0.02, z: at[1] }, turned(c.yaw), box, undefined, undefined, undefined, body)) return at;
    }
    return null;
  }

  /** Where somebody can stand beside the car: the driver's side first. */
  beside(c: Car): [number, number] | null {
    const { length: l, width: w } = SIZES[c.kind];
    const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    const body = new this.R.Capsule(0.45, 0.26);
    const a = w / 2 + 0.55;
    const b = l / 2 + 0.6;
    for (const [x, z] of [[-a, -0.3], [a, -0.3], [-a, 1.2], [a, 1.2], [-a, -1.4], [a, -1.4], [0, b], [0, -b], [-a - 0.6, 0], [a + 0.6, 0], [-a, b], [a, b]] as const) {
      const at: [number, number] = [c.x + k * x + s * z, c.z - s * x + k * z];
      const y = this.ground(at[0], at[1], c.y ?? 0);
      if (this.world.intersectionWithShape({ x: at[0], y: y + 1.1, z: at[1] }, NO_TURN, body)) continue;
      // Not through a wall that happens to be thin.
      const [dx, dz] = [at[0] - c.x, at[1] - c.z];
      const d = Math.hypot(dx, dz);
      if (this.free(c.x, (c.y ?? 0) + 1, c.z, dx / d, 0, dz / d, d) < d) continue;
      return at;
    }
    return null;
  }

  /** One step of at most a few hundredths of a second. The car's own numbers are brought up to date. */
  step(dt: number, pedals: Pedals, moving: Car[], parked: Car[]): void {
    if (!this.mine) return;
    const { car: c, body } = this.mine;
    const feel = FEEL[c.kind];
    const size = SIZES[c.kind];
    this.meet(moving, parked);
    const v = body.linvel();
    const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    let along = -s * v.x - k * v.z;
    let aside = k * v.x - s * v.z;
    const { hand } = pedals;
    const gas = Math.max(-1, Math.min(1, pedals.gas));
    let braking = hand;
    if (gas && gas * along < -0.4) { along += Math.sign(gas) * Math.min(Math.abs(along), 15 * Math.abs(gas) * dt); braking = true; }
    else if (gas > 0) along += feel.pull * gas * Math.max(0, 1 - (along / feel.top) ** 2) * dt;
    else if (gas < 0) along += feel.pull * 0.8 * gas * Math.max(0, 1 - (along / BACK) ** 2) * dt;
    else along -= Math.sign(along) * Math.min(Math.abs(along), (1.1 + Math.abs(along) * 0.12) * dt);
    if (hand) along -= Math.sign(along) * Math.min(Math.abs(along), 6.5 * dt);
    aside *= Math.exp(-dt * (hand ? 1.7 : GRIP));
    // The faster, the less the wheels turn; with the handbrake on the tail swings round.
    const most = 0.62 / (1 + Math.abs(along) * 0.105);
    const want = Math.max(-1, Math.min(1, pedals.steer)) * most;
    const steer = (c.steer = (c.steer ?? 0) + (want - (c.steer ?? 0)) * (1 - Math.exp(-dt * 10)));
    const base = size.axles[1] - size.axles[0];
    let spin = (-along * Math.tan(steer) * feel.turn) / base;
    if (hand) spin *= 1.55;
    spin = Math.max(-2.6, Math.min(2.6, spin));
    const w = body.angvel().y;
    const turn = w + (spin - w) * (1 - Math.exp(-dt * (hand ? 6 : 11)));
    const [vx, vz] = [-s * along + k * aside, -k * along - s * aside];
    body.setLinvel({ x: vx, y: 0, z: vz }, true);
    body.setAngvel({ x: 0, y: turn, z: 0 }, true);
    for (const l of this.loose.values()) if (!l.moving) {
      // Parked with the brake on: a nudge moves them a little and no more.
      const [q, a] = [l.body.linvel(), l.body.angvel().y];
      const v = Math.hypot(q.x, q.z);
      const e = v > 1e-3 ? Math.max(0, v * Math.exp(-dt * 3.2) - 2.5 * dt) / v : 0;
      l.body.setLinvel({ x: q.x * e, y: 0, z: q.z * e }, false);
      l.body.setAngvel({ x: 0, y: a * Math.exp(-dt * 4), z: 0 }, false);
    }
    this.world.timestep = dt;
    this.world.step();

    const t = body.translation();
    const now = body.linvel();
    this.bump = Math.hypot(now.x - vx, now.z - vz);
    this.slip = Math.abs(aside);
    const was = c.speed;
    c.x = t.x; c.z = t.z;
    c.yaw = yawOfTurn(body.rotation());
    c.speed = -Math.sin(c.yaw) * now.x - Math.cos(c.yaw) * now.z;
    c.braking = braking;
    c.roll += (c.speed * dt) / size.wheel;
    this.settle(c, dt, (c.speed - was) / dt, turn);
    body.setTranslation({ x: t.x, y: c.y!, z: t.z }, true);
    for (const l of this.loose.values()) if (!l.moving && !l.body.isSleeping()) { const p = l.body.translation(); l.car.x = p.x; l.car.z = p.z; l.car.yaw = yawOfTurn(l.body.rotation()); l.car.y = this.ground(p.x, p.z, l.car.y ?? 0); if (Math.hypot(p.x - l.from[0], p.z - l.from[1]) > 0.3) l.car.shoved = true; }
  }
  /** The car's height and slope from the ground under its wheels, and its lean on the springs. */
  private settle(c: Car, dt: number, push: number, turn: number): void {
    const size = SIZES[c.kind];
    const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    const e = 1 - Math.exp(-dt * 16);
    const y = c.y ?? 0;
    this.heights = this.heights.map((h, i) => {
      const [x, z] = [(i % 2 ? 1 : -1) * (size.width / 2 - 0.15), size.axles[i < 2 ? 0 : 1]];
      return h + (this.ground(c.x + k * x + s * z, c.z - s * x + k * z, y) - h) * e;
    });
    const [a, b, d, f] = this.heights as [number, number, number, number];
    c.y = (a + b + d + f) / 4;
    const base = size.axles[1] - size.axles[0];
    const nose = Math.atan2((a + b - d - f) / 2, base) + Math.max(-9, Math.min(9, push)) * 0.005;
    const lean = Math.atan2((b + f - a - d) / 2, size.width - 0.3) + Math.max(-0.07, Math.min(0.07, -c.speed * turn * 0.006));
    const g = 1 - Math.exp(-dt * 9);
    c.pitch += (nose - c.pitch) * g;
    c.lean = (c.lean ?? 0) + (lean - (c.lean ?? 0)) * g;
  }

  /** Brings the car to a stop at once. */
  halt(): void { if (this.mine) { this.mine.body.setLinvel({ x: 0, y: 0, z: 0 }, false); this.mine.body.setAngvel({ x: 0, y: 0, z: 0 }, false); this.mine.car.speed = 0; } }
  /** How many things it holds, to see that none are left behind. */
  get count(): number { return this.world.colliders.len(); }
  dispose(): void { this.world.free(); }
}

/** Upper floors never matter to a car or the camera behind it. */
function low(p: Float32Array): Float32Array {
  const out = new Float32Array(p.length - (p.length % 9));
  let n = 0;
  for (let i = 0; i + 8 < p.length; i += 9) if (Math.min(p[i + 1]!, p[i + 4]!, p[i + 7]!) < 7) { for (let k = 0; k < 9; k++) out[n++] = p[i + k]!; }
  return out.slice(0, n);
}
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 };
const turned = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
const yawOfTurn = (q: { y: number; w: number }) => { const a = 2 * Math.atan2(q.y, q.w); return Math.atan2(Math.sin(a), Math.cos(a)); };
