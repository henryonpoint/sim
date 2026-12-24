import type { PerspectiveCamera } from 'three/webgpu';
import type { Life } from '../life/life';
import { SIZES, type Car, type CarKind } from '../life/traffic';
import { AVENUES, EDGE, STREETS } from '../model/city';
import { toLot, type Frame } from '../model/town';
import type { Vec2 } from '../model/types';
import { CarWorld, loadRapier, type Block, type Pedals, type Still } from './physics';
import { CarSound } from './sound';

/** What the wheel needs to know about the world around it. */
export interface Around {
  life: Life;
  frame: () => Frame;
  stills: (x: number, z: number, held: (key: string) => boolean) => Iterable<Still>;
}
/** Where the eyes are when looking over the hood: height, and how far ahead of the middle. */
const SEAT: Record<CarKind, [number, number]> = { pip: [1.34, 0.95], wagon: [1.34, 1.05], van: [1.6, 2.26], pickup: [1.46, 1.2], cab: [1.38, 1.0], bus: [2.0, 3.46] };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const KEY = 'simulation.car.v1';
/** Cars of the player's are numbered from here; below 1000 the lights are on. */
const [DRIVEN, LEFT] = [900, 2000];

/** The player at the wheel: getting in and out, the camera behind the car, and where the car was left. */
export class Wheel {
  car: Car | null = null;
  readonly sound = new CarSound();
  private world: CarWorld | null = null;
  private blocks: { from: object; list: Block[] } | null = null;
  /** Braking to a stop, then out. */
  private leaving = false;
  private follow = 0;
  private turn = 0;
  private tilt = 0;
  private untouched = 9;
  private reach = 0;
  private shake = 0;
  private swell = 0;
  back = 6.2;
  horn = false;

  constructor(private readonly at: Around) {}

  /** Fetches what driving needs, so that the first ride starts at once. */
  warm(): void { void loadRapier().catch(() => {}); }

  /** Gets into a car. Fails only when its part of the game cannot be downloaded. `still` is the car the player stands at once that is done, if any. */
  async enter(view: () => number, still: () => Car | null): Promise<void> {
    const R = await loadRapier();
    const c = still();
    if (this.car || !c || c.off) return;
    this.world ??= new CarWorld(R, EDGE);
    const { life } = this.at;
    life.take(c);
    c.id = DRIVEN;
    c.y ??= 0;
    this.car = c;
    this.leaving = false;
    this.surround(true);
    this.world.drive(c);
    this.follow = c.yaw;
    this.turn = wrap(view() - c.yaw);
    this.tilt = 0;
    this.untouched = 0.6;
    this.reach = 2.5;
    this.sound.start();
  }

  /** Wants out: the car brakes first. */
  ask(): void { this.leaving = true; }
  /** Out at once, wherever that is. The car stays where it stands. */
  exit(): { at: Vec2; yaw: number; y: number } | null {
    const { car, world } = this;
    if (!car || !world) return null;
    world.halt();
    const spot = world.beside(car);
    world.drive(null);
    this.car = null;
    this.leaving = this.horn = false;
    car.id = LEFT;
    car.braking = false;
    car.steer = 0;
    this.sound.stop();
    this.keep();
    return { at: spot ?? this.roadside(car), yaw: car.yaw + this.turn, y: car.y ?? 0 };
  }
  /** Boxed in on all sides: the nearest sidewalk. */
  private roadside(c: Car): Vec2 {
    const { ways } = this.at.life;
    let best: Vec2 = [c.x, c.z];
    let least = Infinity;
    for (const k of ways.walks) if (!k.zebra) {
      const s = Math.max(1, Math.min(k.length - 1, (c.x - k.from[0]) * k.dir[0] + (c.z - k.from[1]) * k.dir[1]));
      const p: Vec2 = [k.from[0] + k.dir[0] * s, k.from[1] + k.dir[1] * s];
      const d = Math.hypot(p[0] - c.x, p[1] - c.z);
      if (d < least) { least = d; best = p; }
    }
    return best;
  }

  look(dx: number, dy: number): void {
    this.untouched = 0;
    this.turn = wrap(this.turn - dx);
    this.tilt = Math.max(-0.75, Math.min(0.6, this.tilt - dy));
  }
  zoom(steps: number): void { this.back = Math.max(4.2, Math.min(14, this.back * (steps > 0 ? 1.15 : 0.87))); }

  paint(color: string): void { if (this.car) { this.car.color = color; this.keep(); } }
  /** Another body for the same car. Only at a standstill, and only where it fits. */
  swap(kind: CarKind): 'done' | 'moving' | 'tight' {
    const { car, world } = this;
    if (!car || !world || kind === car.kind || Math.abs(car.speed) > 0.6) return 'moving';
    const at = world.room(kind);
    if (!at) return 'tight';
    [car.x, car.z] = at;
    car.kind = kind;
    world.drive(car);
    this.keep();
    return 'done';
  }

  /** One frame at the wheel. True when the player is to get out now. */
  tick(dt: number, pedals: Pedals): boolean {
    const { car, world } = this;
    if (!car || !world) return false;
    this.surround(false);
    const { life } = this.at;
    const foot = this.leaving ? { gas: Math.abs(car.speed) > 0.3 ? -Math.sign(car.speed) : 0, steer: pedals.steer, hand: false } : pedals;
    const n = Math.max(1, Math.ceil(dt * 60 - 0.01));
    let [bump, slip] = [0, 0];
    for (let i = 0; i < n; i++) {
      world.step(dt / n, foot, life.traffic.cars, [...life.traffic.parked, ...life.traffic.own]);
      bump = Math.max(bump, world.bump);
      slip = Math.max(slip, world.slip);
    }
    if (bump > 0.7) { this.sound.thud(bump); this.shake = Math.min(1, this.shake + bump * 0.12); }
    this.sound.hoot(this.horn ? car.kind : null);
    this.sound.tick(dt, car.kind, car.speed, foot.gas, slip, false);
    this.untouched += dt;
    // The view swings round behind the car, unless somebody is looking about.
    this.follow = wrap(this.follow + wrap(car.yaw - this.follow) * (1 - Math.exp(-dt * 5)));
    if (this.untouched > 1 && Math.abs(car.speed) > 1) { const e = Math.exp(-dt * Math.min(3, Math.abs(car.speed) * 0.4)); this.turn *= e; this.tilt *= e; }
    this.shake *= Math.exp(-dt * 7);
    if (this.leaving && Math.abs(car.speed) < 0.35) return true;
    return false;
  }
  /** Stands still while the player looks at the map. */
  pause(): void { this.world?.halt(); this.horn = false; this.sound.hoot(null); if (this.car) this.sound.tick(0.1, this.car.kind, 0, 0, 0, true); }

  private surround(all: boolean): void {
    const { car, world } = this;
    if (!car || !world) return;
    world.surround(this.at.stills(car.x, car.z, (k) => world.holds(k)), all);
    const { benches } = this.at.life.walkers;
    if (this.blocks?.from !== benches) this.blocks = { from: benches, list: benches.map((b) => ({ x: b.x, z: b.z, yaw: b.yaw, width: 1.55, depth: 0.52 })) };
    world.furnish(this.blocks.list);
  }

  /** Which way the view points, in the open lot's terms. */
  get view(): number { return this.follow + this.turn + this.at.frame().turn * Math.PI; }
  /** Puts the camera behind the car, or over its hood. */
  aim(camera: PerspectiveCamera, dt: number, third: boolean, steady: boolean, fov: number): void {
    const { car, world } = this;
    if (!car || !world) return;
    const frame = this.at.frame();
    const about = frame.turn * Math.PI;
    const y0 = car.y ?? 0;
    const jolt = steady ? 0 : this.shake * 0.05;
    let [x, y, z] = [car.x, y0, car.z];
    let yaw: number;
    let pitch: number;
    if (third) {
      yaw = this.follow + this.turn;
      pitch = -0.2 + this.tilt;
      const size = SIZES[car.kind];
      const up = 0.75 + size.height * 0.45;
      const far = (this.back + (size.length - 4) * 0.9) * (camera.aspect < 1 ? 1.25 : 1);
      const [c, s] = [Math.cos(pitch), -Math.sin(pitch)];
      const [dx, dy, dz] = [Math.sin(yaw) * c, s, Math.cos(yaw) * c];
      y += up;
      const free = Math.max(1.2, world.free(x, y, z, dx, dy, dz, far + 0.4) - 0.35);
      this.reach = free < this.reach ? free : this.reach + (Math.min(far, free) - this.reach) * (1 - Math.exp(-dt * 4));
      x += dx * this.reach; z += dz * this.reach; y = Math.max(y0 + 0.35, y + dy * this.reach);
    } else {
      yaw = car.yaw + this.turn;
      pitch = -0.05 + this.tilt + car.pitch * 0.5;
      const [h, f] = SEAT[car.kind];
      x -= Math.sin(car.yaw) * f; z -= Math.cos(car.yaw) * f; y += h;
    }
    const [lx, lz] = toLot(frame, [x, z]);
    camera.position.set(lx + jolt * Math.sin(this.untouched * 71), y + jolt * Math.sin(this.untouched * 93), lz);
    camera.rotation.set(pitch, yaw + about, 0, 'YXZ');
    // A little wider the faster it goes.
    const want = steady ? 0 : Math.min(1, Math.abs(car.speed) / 20) * 7;
    this.swell += (want - this.swell) * (1 - Math.exp(-dt * 2.5));
    if (Math.abs(camera.fov - fov - this.swell) > 0.02) { camera.fov = fov + this.swell; camera.updateProjectionMatrix(); }
  }

  /* ——— Where the car was left ——— */
  keep(): void {
    const c = this.car ?? this.last;
    if (!c) return;
    try { localStorage.setItem(KEY, JSON.stringify({ kind: c.kind, color: c.color, x: c.x, z: c.z, yaw: c.yaw, y: c.y ?? 0 })); } catch { /* private browsing: the car is there for this visit */ }
  }
  /** The car driven last. */
  get last(): Car | null { return this.at.life.traffic.own.at(-1) ?? null; }
  /** Puts the car from the last visit back. */
  restore(): void {
    if (this.last) return;
    const read = (): Record<string, unknown> | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null; } catch { return null; } };
    const k = read();
    if (!k || typeof k !== 'object' || !Object.hasOwn(SIZES, String(k.kind)) || typeof k.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(k.color)) return;
    const [x, z, yaw, y] = [k.x, k.z, k.yaw, k.y ?? 0].map(Number) as [number, number, number, number];
    if (![x, z, yaw, y].every(Number.isFinite) || Math.abs(x) > EDGE.x || z < EDGE.north || z > EDGE.south) return;
    const lane = this.at.life.ways.lanes[0]!;
    const c: Car = { id: LEFT, kind: k.kind as CarKind, color: k.color, x, z, yaw, y: Math.max(0, Math.min(2, y)), speed: 0, roll: 0, pitch: 0, braking: false, off: false, lane, next: lane.turns[0]!, s: 0, hurry: 1, goes: false, still: 0 };
    this.at.life.take(c);
    // What was left in the way of others waits at the curb.
    if (this.onRoad(c) && !this.atCurb(c)) this.at.life.curb(c, c);
  }
  private onRoad(c: Car): boolean { return STREETS.some((s) => Math.abs(s.z - c.z) < 4 && Math.abs(c.x) < AVENUES[1]!.x + 4) || AVENUES.some((a) => Math.abs(a.x - c.x) < 4 && c.z > -4 && c.z < STREETS.at(-1)!.z + 4); }
  private atCurb(c: Car): boolean { const r = 4 - SIZES[c.kind].width / 2 - 0.55; return STREETS.some((s) => { const d = Math.abs(s.z - c.z); return d > r && d < 4; }) || AVENUES.some((a) => { const d = Math.abs(a.x - c.x); return d > r && d < 4; }); }
  /** Something was built where a car stood: it goes to the curb. `hits` tells whether a box, in lot terms, runs into the open home. */
  clear(hits: (x: number, z: number, yaw: number, y: number, size: { width: number; height: number; length: number }) => boolean): void {
    const f = this.at.frame();
    for (const c of this.at.life.traffic.own) if (c !== this.car) { const [x, z] = toLot(f, [c.x, c.z]); if (hits(x, z, c.yaw + f.turn * Math.PI, c.y ?? 0, SIZES[c.kind])) { this.at.life.curb(c, c); if (c === this.last) this.keep(); } }
  }
  /** The car follows its owner when they travel by map. */
  fetch(near: Vec2): void {
    const c = this.last;
    if (!c || this.car || Math.hypot(c.x - near[0], c.z - near[1]) < 45) return;
    this.at.life.curb(c, { x: near[0], z: near[1] });
    this.keep();
  }
}
