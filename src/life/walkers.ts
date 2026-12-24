import type { Look } from '../live/body';
import { gapTo, SIZES, type InTheWay, type Someone, type Turns } from './traffic';
import { CURB, facing, footing, HALF_WALK, HALF_ZEBRA, yawOf, type Drive, type Walk, type Ways } from './ways';
import { AVENUES, STREETS } from '../model/city';
import { STREET } from '../model/town';
import type { Vec2 } from '../model/types';

/** What the body is doing, as far as the picture needs to know. */
export type Doing = 'walk' | 'stand' | 'talk' | 'wave' | 'sit';
type State = 'stroll' | 'wait' | 'look' | 'meet' | 'chat' | 'toSeat' | 'seated' | 'rise' | 'dodge';

/** A bench beside the sidewalk, looking away from the road. */
export interface Bench { x: number; z: number; yaw: number; walk: Walk; s: number; side: number; taken: [Person | null, Person | null] }

export interface Person {
  id: number;
  look: Look;
  x: number; y: number; z: number;
  yaw: number;
  speed: number;
  /** Where the legs are in their stride, in the terms of `Body`. */
  phase: number;
  doing: Doing;
  /** Seconds since `doing` changed. */
  since: number;
  /** Set while the mouth moves. */
  says: boolean;
  /** Which way the head turns, apart from the body. */
  gaze: number | null;
  off: boolean;

  state: State;
  /** Seconds left of whatever it is. */
  left: number;
  walk: Walk;
  /** Walking from `a` to `b`. */
  ahead: boolean;
  next: Walk;
  /** Meters done on this walk, and how far right of its middle. */
  s: number;
  aside: number;
  habit: number;
  pace: number;
  goal: Vec2;
  friend: Person | null;
  bench: Bench | null;
  seat: 0 | 1;
  /** Seconds the player still has their attention, and how often they met. */
  hail: number;
  met: number;
  rest: number;
  stuck: number;
}

const SKINS = ['#efb48c', '#e8a67c', '#dc986c', '#c98a5c', '#a96d42', '#87522f', '#693f27', '#f0bb98'];
const HAIRS = ['#2e1d17', '#452b1b', '#643c26', '#8a552d', '#b87a3a', '#dcae5c', '#241d20', '#a4482a', '#c9c2b8', '#3a241b', '#74492a', '#c98f4a', '#7a4d72', '#3f6f86'];
const DARK = ['#2e1d17', '#241d20', '#3a241b', '#452b1b', '#643c26'];
const EYES = ['#3f8f6c', '#4379ae', '#7a4c28', '#5a3a24', '#8a6430'];
const TOPS = ['#2f8a96', '#e0663f', '#eab13c', '#6fa35c', '#d6678a', '#4f68ad', '#f3e8d2', '#a4568a', '#3ba38a', '#c74a3a', '#8b7cc4', '#f2b795'];
const LEGS = ['#35507c', '#2c3344', '#74604a', '#a08a62', '#4a6654', '#8a4c58', '#d3bd90', '#5a74a4'];
const SHOES = ['#f0ebe0', '#3d3230', '#cc5638', '#3f7288', '#e5b748', '#d6678a'];
/** Every way people are dressed. Few, so that a crowd takes few draws; the colors do the rest. */
export const OUTFITS: Pick<Look, 'body' | 'hairdo' | 'wears' | 'below'>[] = [
  { body: 'woman', hairdo: 'long', wears: 'tee', below: 'skirt' }, { body: 'man', hairdo: 'swept', wears: 'hoodie', below: 'jeans' },
  { body: 'woman', hairdo: 'bun', wears: 'sweater', below: 'jeans' }, { body: 'man', hairdo: 'curly', wears: 'tee', below: 'shorts' },
  { body: 'woman', hairdo: 'curly', wears: 'jacket', below: 'jeans' }, { body: 'man', hairdo: 'crop', wears: 'jacket', below: 'jeans' },
  { body: 'woman', hairdo: 'bob', wears: 'sweater', below: 'skirt' }, { body: 'man', hairdo: 'curly', wears: 'hoodie', below: 'jeans' },
  { body: 'woman', hairdo: 'pony', wears: 'hoodie', below: 'shorts' }, { body: 'man', hairdo: 'crop', wears: 'sweater', below: 'jeans' },
];
export function dressUp(i: number, rnd: () => number): Look {
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
  const top = pick(TOPS);
  const skin = pick(SKINS);
  // Deeper skin mostly goes with dark hair and brown eyes.
  const deep = SKINS.indexOf(skin) >= 3 && SKINS.indexOf(skin) <= 6;
  return { ...OUTFITS[i % OUTFITS.length]!, skin, hair: pick(deep ? DARK : HAIRS), eyes: pick(deep ? EYES.slice(2) : EYES), top, legs: pick(LEGS.filter((c) => c !== top)), shoes: pick(SHOES), tall: 0.93 + rnd() * 0.15 };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const turnTo = (p: Person, yaw: number, dt: number, quick = 6) => { p.yaw = wrap(p.yaw + wrap(yaw - p.yaw) * (1 - Math.exp(-dt * quick))); };
const across = (d: Vec2): Vec2 => [-d[1], d[0]];
/** How far from the middle of the sidewalk people walk at most. */
const EDGE = HALF_WALK - 0.2;
const SEAT_AT = 4.93;

/** A car that may come from anywhere, unlike those that keep to their lanes. */
export interface Danger { x: number; z: number; yaw: number; speed: number; length: number; width: number; horn: boolean }
export interface Surroundings { car?: Danger | null; /** Cars left standing where people may want to walk. */ left?: InTheWay[]; /** Told when somebody had to jump aside. */ jumped?: (p: Person) => void; me: Someone | null; /** Whether a spot can change without anybody noticing. */ hidden: (x: number, z: number) => boolean; /** How far people are kept around the player. */ range: number }

/** Benches where the grass strip has nothing else on it. `keep` holds lamps, trees and the like. */
export function layBenches(w: Ways, drives: Drive[], keep: Vec2[], share = 1): Bench[] {
  const out: Bench[] = [];
  for (const k of w.walks) {
    if (k.zebra || !k.street) continue;
    const z = STREETS.find((s) => s.id === k.street)!.z;
    const south = k.from[1] > z ? 1 : -1;
    for (let i = 0; i < 6 * share; i++) for (let slide = 0; slide < 14; slide += 1.5) {
      const s = ((i + 0.5) / (6 * share)) * k.length + (i % 2 ? slide : -slide);
      const [x, bz] = [k.from[0] + k.dir[0] * s, z + south * SEAT_AT];
      if (s < 9 || s > k.length - 9 || keep.some((q) => Math.abs(q[1] - bz) < 1.3 && Math.abs(q[0] - x) < 1.7) || drives.some((d) => d.street === k.street && d.south === south > 0 && Math.abs(d.x - x) < d.width / 2 + 1.6)) continue;
      out.push({ x, z: bz, yaw: yawOf(0, south), walk: k, s, side: south, taken: [null, null] });
      break;
    }
  }
  return out;
}
export const BENCH = { width: 1.55, depth: 0.52, seat: 0.43 };

/** People out and about. Each follows the sidewalks, minds the others, and now and then stops for something. */
export class Walkers {
  readonly people: Person[] = [];
  benches: Bench[] = [];

  constructor(private readonly ways: Ways, private readonly turns: Turns, private readonly rnd: () => number, many: number) {
    const walk = ways.walks[0]!;
    for (let i = 0; i < many; i++) this.people.push({
      id: i, look: dressUp(i, rnd), x: 0, y: 0.11, z: 0, yaw: 0, speed: 0, phase: rnd() * 3, doing: 'stand', since: rnd() * 9, says: false, gaze: null, off: true,
      state: 'stroll', left: 0, walk, ahead: true, next: walk, s: 0, aside: 0, habit: 0.3, pace: 1.35, goal: [0, 0], friend: null, bench: null, seat: 0, hail: 0, met: 0, rest: 0, stuck: 0,
    });
  }

  /** New benches or new driveways: whoever was sitting gets up. */
  furnish(benches: Bench[]): void {
    for (const p of this.people) if (p.bench) this.free(p);
    this.benches = benches;
  }

  /* ——— Coming and going ——— */
  private place(p: Person, k: Walk, s: number, ahead: boolean): void {
    p.walk = k; p.s = s; p.ahead = ahead;
    p.habit = 0.12 + this.rnd() * 0.5;
    p.aside = p.habit;
    p.pace = 1.15 + this.rnd() * 0.45;
    const [d, start] = this.way(p);
    const r = across(d);
    p.x = start[0] + d[0] * s + r[0] * p.aside; p.z = start[1] + d[1] * s + r[1] * p.aside; p.y = 0.11;
    p.yaw = yawOf(d[0], d[1]);
    p.speed = p.pace;
    Object.assign(p, { off: false, state: 'stroll', left: 0, friend: null, bench: null, hail: 0, met: 0, says: false, gaze: null, stuck: 0, rest: 4 + this.rnd() * 20, doing: 'walk', since: 0 });
    p.next = this.choose(p);
  }
  private enter(p: Person, me: Vec2, from: number, to: number, fits: (x: number, z: number) => boolean): boolean {
    // Only walks that pass near enough, longer stretches more often.
    const near = this.ways.walks.flatMap((k) => {
      if (k.zebra || k.length < 20) return [];
      const [dx, dz] = [me[0] - k.from[0], me[1] - k.from[1]];
      const m = dx * k.dir[0] + dz * k.dir[1];
      const reach = to ** 2 - (dx * k.dir[1] - dz * k.dir[0]) ** 2;
      if (reach <= 0) return [];
      const [a, b] = [Math.max(3, m - Math.sqrt(reach)), Math.min(k.length - 3, m + Math.sqrt(reach))];
      return b > a ? [{ k, a, b }] : [];
    });
    const all = near.reduce((n, q) => n + q.b - q.a, 0);
    for (let i = 0; i < 24 && all; i++) {
      let r = this.rnd() * all;
      const { k, a, b } = near.find((q) => (r -= q.b - q.a) < 0) ?? near[0]!;
      const s = a + this.rnd() * (b - a);
      const [x, z] = [k.from[0] + k.dir[0] * s, k.from[1] + k.dir[1] * s];
      const d = Math.hypot(x - me[0], z - me[1]);
      if (d < from || d > to || !fits(x, z) || this.people.some((o) => !o.off && Math.hypot(o.x - x, o.z - z) < 2.2)) continue;
      const ahead = this.rnd() < 0.5;
      this.place(p, k, ahead ? s : k.length - s, ahead);
      return true;
    }
    return false;
  }
  private leave(p: Person): void { if (p.bench) this.free(p); if (p.friend) this.part(p); this.turns.done(p); p.off = true; }
  private free(p: Person): void { const b = p.bench!; b.taken[p.seat] = null; p.bench = null; if (p.state === 'seated' || p.state === 'toSeat' || p.state === 'rise') { p.state = 'stroll'; this.back(p); } }

  /** Starts over around a new place: some sit, some talk, most walk. */
  scatter(want: number, me: Vec2, range: number): void {
    for (const p of this.people) if (!p.off) this.leave(p);
    for (const p of this.people.slice(0, want)) if (this.enter(p, me, 5, range, () => true)) {
      const k = this.rnd();
      if (k < 0.16) this.sitDown(p, true);
      else if (k < 0.3) this.gazeAt(p);
      else if (k < 0.5) {
        const o = this.people.find((q) => q !== p && !q.off && q.state === 'stroll' && !q.friend);
        if (o && !p.walk.zebra && p.s > 4 && p.s < p.walk.length - 4) {
          this.place(o, p.walk, p.walk.length - p.s, !p.ahead);
          this.greet(p, o);
          for (const q of [p, o]) { [q.x, q.z] = q.goal; this.back(q); }
        }
      }
    }
  }
  /** Keeps the number of people near the player right, changing it only where nobody looks. */
  fill(want: number, env: Surroundings): void {
    if (!env.me) return;
    const me: Vec2 = [env.me.x, env.me.z];
    let out = 0;
    for (const p of this.people) {
      if (p.off) continue;
      if (Math.hypot(p.x - me[0], p.z - me[1]) > env.range + 18) this.leave(p);
      else out++;
    }
    if (out < want) { const p = this.people.find((q) => q.off); if (p) this.enter(p, me, 22, env.range + 12, env.hidden); }
    else if (out > want) { const p = this.people.find((q) => !q.off && !q.friend && q.hail <= 0 && !this.onRoad(q) && env.hidden(q.x, q.z)); if (p) this.leave(p); }
  }

  /* ——— Finding the way ——— */
  /** Direction of travel, and where this walk starts for this person. */
  private way(p: Person): [Vec2, Vec2] {
    const { from, dir, length } = p.walk;
    return p.ahead ? [dir, from] : [[-dir[0], -dir[1]], [from[0] + dir[0] * length, from[1] + dir[1] * length]];
  }
  private end(p: Person): number { return p.ahead ? p.walk.b : p.walk.a; }
  private choose(p: Person): Walk {
    const node = this.end(p);
    const [d] = this.way(p);
    const all = this.ways.at[node]!.filter((k) => k !== p.walk);
    const score = all.map((k) => {
      const t = k.a === node ? 1 : -1;
      const straight = k.dir[0] * t * d[0] + k.dir[1] * t * d[1] > 0.9;
      // Two crosswalks in a row lead round in circles.
      return (straight ? 1.6 : 1) * (k.zebra ? (p.walk.zebra ? 0.3 : 0.9) : k.length < 20 ? 0.5 : 1);
    });
    let r = this.rnd() * score.reduce((a, b) => a + b, 0);
    return all.find((_, i) => (r -= score[i]!) < 0) ?? all[0]!;
  }
  /** Takes up the walk again from wherever they stand. */
  private back(p: Person): void {
    const [d, start] = this.way(p);
    p.s = (p.x - start[0]) * d[0] + (p.z - start[1]) * d[1];
    p.aside = -(p.x - start[0]) * d[1] + (p.z - start[1]) * d[0];
  }
  private turnBack(p: Person): void { p.ahead = !p.ahead; p.habit = 0.12 + this.rnd() * 0.5; this.back(p); p.next = this.choose(p); }
  onRoad(p: Person): boolean { return !!p.walk.zebra && p.s > CURB - 0.3 && p.s < p.walk.length - CURB + 0.3; }
  /** Those a driver has to watch for. */
  crossing(): Someone[] { return this.people.filter((p) => !p.off && this.onRoad(p)).map((p) => { const [x, z] = facing(p.yaw); return { x: p.x, z: p.z, vx: x * p.speed, vz: z * p.speed }; }); }

  /* ——— Things to stop for ——— */
  private gazeAt(p: Person): void { p.state = 'look'; p.left = 4 + this.rnd() * 7; }
  private greet(p: Person, o: Person): void {
    // Both step to the grass side, so that others can pass.
    const k = p.walk;
    const mid = ((p.x + o.x) / 2 - k.from[0]) * k.dir[0] + ((p.z + o.z) / 2 - k.from[1]) * k.dir[1];
    const out = this.roadSide(k) * 0.6;
    const r = across(k.dir);
    for (const [q, f] of [[p, o], [o, p]] as const) {
      const to = mid + (q.ahead ? -0.48 : 0.48);
      q.goal = [k.from[0] + k.dir[0] * to + r[0] * out, k.from[1] + k.dir[1] * to + r[1] * out];
      Object.assign(q, { friend: f, state: 'meet', left: 5 });
    }
  }
  private part(p: Person): void {
    const o = p.friend;
    p.friend = null;
    p.rest = 40 + this.rnd() * 60;
    if (p.state === 'meet' || p.state === 'chat') { p.state = 'stroll'; p.says = false; this.back(p); }
    if (o?.friend === p) this.part(o);
  }
  /** Which side of a walk, in its own direction, the road lies on: 1 is right. */
  private roadSide(k: Walk): number {
    const at: Vec2 = [k.from[0] + k.dir[0] * (k.length / 2), k.from[1] + k.dir[1] * (k.length / 2)];
    const r = across(k.dir);
    const near = this.ways.lanes.reduce((m, l) => { const s = (at[0] - l.from[0]) * l.dir[0] + (at[1] - l.from[1]) * l.dir[1]; if (s < 0 || s > l.length) return m; const v: Vec2 = [l.from[0] + l.dir[0] * s - at[0], l.from[1] + l.dir[1] * s - at[1]]; return Math.hypot(...v) < Math.hypot(...m) ? v : m; }, [1e9, 1e9] as Vec2);
    return near[0] * r[0] + near[1] * r[1] > 0 ? 1 : -1;
  }
  private sitDown(p: Person, now = false): boolean {
    const b = this.benches.find((q) => q.walk === p.walk && (now || (Math.abs((p.ahead ? p.s : p.walk.length - p.s) - q.s) < 1.2)) && q.taken.includes(null));
    if (!b) return false;
    p.seat = b.taken[0] ? 1 : 0;
    b.taken[p.seat] = p;
    p.bench = b;
    p.state = 'toSeat';
    const [f, r] = [facing(b.yaw), across(facing(b.yaw))];
    const o = p.seat ? 0.37 : -0.37;
    // In front of the bench first, still on the sidewalk.
    p.goal = [b.x + r[0] * o + f[0] * 0.62, b.z + r[1] * o + f[1] * 0.62];
    p.left = 6;
    if (now) { [p.x, p.z] = p.goal; p.yaw = b.yaw; this.settle(p); p.since = 5; this.ease(p, 9); }
    return true;
  }
  private settle(p: Person): void {
    const b = p.bench!;
    const [f, r] = [facing(b.yaw), across(facing(b.yaw))];
    const o = p.seat ? 0.37 : -0.37;
    p.goal = [b.x + r[0] * o + f[0] * 0.04, b.z + r[1] * o + f[1] * 0.04];
    p.state = 'seated';
    p.left = 45 + this.rnd() * 90;
  }
  /** Slides toward the goal without steps: down onto a seat, or a last shuffle. */
  private ease(p: Person, dt: number): void { const k = 1 - Math.exp(-dt * 5); p.x += (p.goal[0] - p.x) * k; p.z += (p.goal[1] - p.z) * k; }

  /* ——— Living ——— */
  tick(dt: number, env: Surroundings): void { for (const p of this.people) if (!p.off) this.live(p, dt, env); }

  private do(p: Person, d: Doing): void { if (p.doing !== d) { p.doing = d; p.since = 0; } }

  /** The player says hello. */
  hello(p: Person): void { p.hail = 5.2; p.met++; p.stuck = 0; }
  /** Whoever could be spoken to from here. */
  near(x: number, z: number, fits: (p: Person) => boolean = () => true, reach = 2.4): Person | null {
    let best: Person | null = null;
    let d = reach;
    for (const p of this.people) { const g = Math.hypot(p.x - x, p.z - z); if (!p.off && g < d && !this.onRoad(p) && p.hail <= 0 && p.state !== 'rise' && p.state !== 'toSeat' && fits(p)) { best = p; d = g; } }
    return best;
  }

  /** Jumps out of the way of a car. True while busy with that; nobody is ever run over. */
  private dodge(p: Person, dt: number, env: Surroundings): boolean {
    const car = env.car!;
    const [f, r] = [facing(car.yaw), across(facing(car.yaw))];
    const way = car.speed < 0 ? -1 : 1;
    const [dx, dz] = [p.x - car.x, p.z - car.z];
    const a = (dx * f[0] + dz * f[1]) * way;
    const b = dx * r[0] + dz * r[1];
    const pace = Math.abs(car.speed);
    const [front, side] = [car.length / 2, car.width / 2];
    const jumping = p.state === 'dodge';
    const reach = front + 0.5 + pace * (car.horn ? 1.9 : 1.25);
    const risk = pace > 0.8 && a > -front - 0.2 && a < reach && Math.abs(b) < side + (jumping ? 0.95 : 0.6);
    const close = Math.abs(a) < front + 0.34 && Math.abs(b) < side + 0.34;
    if (!risk && !close && !jumping) return false;
    if (p.state === 'seated' || p.state === 'rise') return false;
    if (!jumping) {
      if (p.friend) this.part(p);
      if (p.bench) this.free(p);
      this.turns.done(p);
      p.state = 'dodge';
      p.left = 1.3;
      p.hail = 0;
      p.says = false;
      p.goal = [b < 0 ? -1 : 1, 0];
      if (risk && a < front + pace) env.jumped?.(p);
    }
    const to = p.goal[0];
    if (risk || close) {
      const go = Math.min(6.2 * dt, 0.5);
      p.x += r[0] * to * go; p.z += r[1] * to * go;
      p.left = Math.max(p.left, 0.8);
      p.speed = 3.2;
      turnTo(p, yawOf(r[0] * to, r[1] * to), dt, 14);
      this.do(p, 'walk');
      this.pace(p, 4 * dt);
      // The last word: whatever happened, the car never covers anybody.
      const [ex, ez] = [p.x - car.x, p.z - car.z];
      const [ea, eb] = [ex * f[0] + ez * f[1], ex * r[0] + ez * r[1]];
      if (Math.abs(ea) < front + 0.26 && Math.abs(eb) < side + 0.26) {
        const out = eb < 0 ? -1 : 1;
        const [da, db] = [front + 0.26 - Math.abs(ea), side + 0.26 - Math.abs(eb)];
        if (da < db) { const q = ea < 0 ? -1 : 1; p.x += f[0] * q * da; p.z += f[1] * q * da; } else { p.x += r[0] * out * db; p.z += r[1] * out * db; }
      }
    } else {
      p.speed = 0;
      turnTo(p, yawOf(car.x - p.x, car.z - p.z), dt, 9);
      this.do(p, p.left < 0.9 && p.id % 2 ? 'wave' : 'stand');
      if ((p.left -= dt) < 0) { p.state = 'stroll'; p.stuck = 0; p.rest = 10; this.back(p); }
    }
    // A hop that comes down where the feet belong.
    const road = STREETS.some((s) => Math.abs(p.z - s.z) < STREET.road) && Math.abs(p.x) < AVENUES[1]!.x || AVENUES.some((q) => Math.abs(p.x - q.x) < STREET.road);
    const y = (road ? 0.05 : 0.11) + (risk ? 0.2 * Math.abs(Math.sin(p.since * 9)) : 0);
    p.y += (y - p.y) * (1 - Math.exp(-dt * 16));
    return true;
  }

  private live(p: Person, dt: number, env: Surroundings): void {
    p.since += dt;
    p.rest -= dt;
    if (env.car && Math.abs(p.x - env.car.x) + Math.abs(p.z - env.car.z) < 60 && this.dodge(p, dt, env)) return;
    if (p.state === 'dodge') { p.state = 'stroll'; this.back(p); }
    p.gaze = null;
    const me = env.me;
    const far = me ? Math.hypot(me.x - p.x, me.z - p.z) : Infinity;
    const toMe = me ? yawOf(me.x - p.x, me.z - p.z) : 0;
    // A glance at whoever passes close by.
    if (far < 4.5 && Math.abs(wrap(toMe - p.yaw)) < 1.35) p.gaze = Math.max(-0.95, Math.min(0.95, wrap(toMe - p.yaw)));
    if (p.hail > 0) {
      p.hail = far > 7 ? 0 : p.hail - dt;
      p.speed = 0;
      const t = 5.2 - p.hail;
      p.says = t > 0.35 && t < 2.9;
      if (p.state !== 'seated') { turnTo(p, toMe, dt, 8); this.do(p, t < 1.9 ? 'wave' : t < 3.2 ? 'talk' : 'stand'); }
      if (p.hail > 0) return;
      p.says = false;
    }
    switch (p.state) {
      case 'stroll': case 'wait': return this.stroll(p, dt, env, far);
      case 'look': {
        p.speed = 0;
        const [d] = this.way(p);
        // Toward the houses and shop windows, not the traffic.
        const side = -this.roadSide(p.walk) * (p.ahead ? 1 : -1);
        turnTo(p, yawOf(d[0] * 0.35 - d[1] * side, d[1] * 0.35 + d[0] * side), dt, 4);
        this.do(p, 'stand');
        if ((p.left -= dt) < 0) { p.state = 'stroll'; p.rest = 25 + this.rnd() * 50; this.back(p); }
        return;
      }
      case 'meet': {
        const there = this.step(p, dt, 1.2);
        if (there) { turnTo(p, yawOf(p.friend!.x - p.x, p.friend!.z - p.z), dt); this.do(p, 'stand'); p.speed = 0; }
        if ((p.left -= dt) < 0) return this.part(p);
        if (there && Math.hypot(p.friend!.x - p.friend!.goal[0], p.friend!.z - p.friend!.goal[1]) < 0.12) { const t = 14 + this.rnd() * 34; for (const q of [p, p.friend!]) { q.state = 'chat'; q.left = t; } }
        return;
      }
      case 'chat': {
        const o = p.friend!;
        p.speed = 0;
        turnTo(p, yawOf(o.x - p.x, o.z - p.z), dt);
        p.gaze = 0;
        // They take turns, and wave when they part.
        const turn = Math.sin(p.left * 0.9) + Math.sin(p.left * 0.37) > 0;
        const mine = turn === p.id < o.id;
        p.says = mine && p.left > 1.6;
        this.do(p, p.left < 1.6 ? 'wave' : mine ? 'talk' : 'stand');
        if ((p.left -= dt) < 0) this.part(p);
        return;
      }
      case 'toSeat': {
        if ((p.left -= dt) < 0) return this.free(p);
        if (this.step(p, dt, 1)) { p.speed = 0; this.do(p, 'stand'); turnTo(p, p.bench!.yaw, dt, 7); if (Math.abs(wrap(p.yaw - p.bench!.yaw)) < 0.15) this.settle(p); }
        return;
      }
      case 'seated': {
        p.speed = 0;
        this.do(p, 'sit');
        this.ease(p, dt);
        turnTo(p, p.bench!.yaw, dt, 8);
        // Two on a bench have something to say to each other.
        const other = p.bench!.taken[p.seat ? 0 : 1];
        if (other?.state === 'seated') { const turn = Math.sin((p.left + other.left) * 0.4) > 0; p.gaze ??= p.seat ? 0.7 : -0.7; p.says = p.hail <= 0 && turn === !!p.seat; }
        else p.says = false;
        if ((p.left -= dt) < 0) { p.state = 'rise'; p.left = 0.7; p.says = false; const f = facing(p.bench!.yaw); p.goal = [p.goal[0] + f[0] * 0.58, p.goal[1] + f[1] * 0.58]; }
        return;
      }
      case 'rise': {
        this.do(p, 'stand');
        this.ease(p, dt);
        if ((p.left -= dt) < 0) { this.free(p); p.rest = 40; }
      }
    }
  }

  /** Walks straight to the goal; true once there. */
  private step(p: Person, dt: number, pace: number): boolean {
    const [dx, dz] = [p.goal[0] - p.x, p.goal[1] - p.z];
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    p.speed += (Math.min(pace, d * 3 + 0.15) - p.speed) * (1 - Math.exp(-dt * 8));
    const k = Math.min(1, (p.speed * dt) / d);
    p.x += dx * k; p.z += dz * k;
    if (d > 0.2) { turnTo(p, yawOf(dx, dz), dt, 9); this.do(p, 'walk'); } else this.do(p, 'stand');
    this.pace(p, p.speed * dt);
    return false;
  }
  /** Moves the legs along with the ground, so that feet do not slide. */
  private pace(p: Person, moved: number): void { p.phase += moved * (p.look.below === 'skirt' ? STRIDE.skirt : STRIDE.plain)[p.look.body] / (p.look.tall ?? 1); }

  private stroll(p: Person, dt: number, env: Surroundings, far: number): void {
    const [d, start] = this.way(p);
    const r = across(d);
    const { zebra, length } = p.walk;
    const me = env.me;
    // A car stands right across the way: they go somewhere else.
    if (env.left && p.stuck < 1 && env.left.some((o) => { const g = gapTo(o, SIZES[o.kind], p.x, p.z); return g < 1.4 && gapTo(o, SIZES[o.kind], p.x + d[0], p.z + d[1]) < Math.min(g, 0.35); })) { this.turnBack(p); return; }

    // Room to pass: look at everyone ahead, then pick the clearest line.
    let want = p.habit;
    let limit = zebra ? 1.75 : p.pace;
    const others: { a: number; o: number; v: number; me: boolean }[] = [];
    const see = (x: number, z: number, vx: number, vz: number, mine: boolean) => {
      const [dx, dz] = [x - p.x, z - p.z];
      if (dx * dx + dz * dz > 25) return;
      others.push({ a: dx * d[0] + dz * d[1], o: p.aside + dx * r[0] + dz * r[1], v: vx * d[0] + vz * d[1], me: mine });
    };
    for (const q of this.people) if (q !== p && !q.off && q.state !== 'seated') { const f = facing(q.yaw); see(q.x, q.z, f[0] * q.speed, f[1] * q.speed, false); }
    if (me) see(me.x, me.z, me.vx, me.vz, true);
    const edge = zebra ? HALF_ZEBRA - 0.3 : EDGE;
    let quick = 0.9;
    if (others.length) {
      let least = Infinity;
      for (const c of [-edge, -edge / 2, 0, edge / 2, edge, p.habit]) {
        let cost = Math.abs(c - p.habit) * 0.5 + Math.abs(c - p.aside) * 0.35;
        for (const q of others) {
          const wide = q.me ? 0.78 : 0.6;
          const reach = 3 + Math.max(0, -q.v) * 0.8;
          if (q.a < -0.5 || q.a > reach) continue;
          const room = Math.abs(c - q.o);
          if (room < wide) cost += (1.15 - q.a / reach) * 6 * (1 - room / wide) * (q.v > p.speed * 0.9 && q.a > 0.8 ? 0.2 : 1);
        }
        if (cost < least) { least = cost; want = c; }
      }
      for (const q of others) {
        if (q.me && q.a > -0.8 && q.a < 3.2) quick = 2.3;
        const wide = q.me ? 0.55 : 0.42;
        if (q.a > 0 && q.a < 1.3 && Math.abs(q.o - p.aside) < wide && (q.me || p.stuck < 1.2)) limit = Math.min(limit, Math.max(q.a < (q.me ? 0.62 : 0.5) ? 0 : 0.25, q.v));
      }
    }

    // At the curb: wait until it is your turn, then cross without dawdling.
    const stand = 0.45 + (p.id % 3) * 0.12;
    if (zebra && p.s < CURB - 0.4) {
      const free = this.turns.may(p, zebra.id);
      if (!free) {
        limit = Math.min(limit, Math.max(0, (stand - p.s) * 2.5));
        if (p.s > stand - 0.1) { p.state = 'wait'; limit = 0; p.gaze ??= Math.sin(p.since * 0.9 + p.id) * 0.8; } else p.state = 'stroll';
      } else p.state = 'stroll';
    } else if (zebra) { p.state = 'stroll'; if (p.s > length - CURB + 0.2) this.turns.done(p); }

    p.speed += (limit - p.speed) * (1 - Math.exp(-dt * (limit < p.speed ? 9 : 3.5)));
    if (p.speed < 0.03 && limit === 0) p.speed = 0;
    const shift = Math.max(-quick * dt, Math.min(quick * dt, want - p.aside)) * (p.state !== 'wait' || (me && far < 1.6) ? 1 : 0);
    let aside = p.aside + shift;
    aside = Math.max(-edge, Math.min(edge, aside));

    // Steps out of the player's way rather than be walked through.
    let [x, z] = [start[0] + d[0] * (p.s + p.speed * dt) + r[0] * aside, start[1] + d[1] * (p.s + p.speed * dt) + r[1] * aside];
    if (me && Math.hypot(me.x - x, me.z - z) < 0.5 && Math.hypot(me.x - x, me.z - z) < far) { x = p.x; z = p.z; p.speed = 0; }
    const moved = Math.hypot(x - p.x, z - p.z);
    if (moved > 1e-5) {
      // Corners are rounded by the turning of the body and a short slide of the feet.
      const max = Math.max(p.speed * 1.4, quick) * dt + 1e-4;
      const k = Math.min(1, max / moved);
      p.x += (x - p.x) * k; p.z += (z - p.z) * k;
    }
    this.back(p);
    const y = footing(p.walk, p.ahead ? p.s : length - p.s);
    p.y += (y - p.y) * (1 - Math.exp(-dt * 14));
    if (p.speed > 0.12) turnTo(p, yawOf(d[0] * p.speed + r[0] * (shift / dt) * 0.6, d[1] * p.speed + r[1] * (shift / dt) * 0.6), dt, 5.5);
    else if (p.state === 'wait') turnTo(p, yawOf(d[0], d[1]), dt, 5);
    this.do(p, p.speed > 0.12 ? 'walk' : 'stand');
    this.pace(p, p.speed * dt);

    // Round the corner, keeping to the same side of the way.
    const nd = this.dirFrom(p.next, this.end(p));
    const turn = d[0] * nd[1] - d[1] * nd[0];
    const early = turn > 0.5 ? p.habit : turn < -0.5 ? -p.habit : 0;
    if (p.s >= length - early) {
      if (zebra) this.turns.done(p);
      const node = this.end(p);
      p.walk = p.next;
      p.ahead = p.walk.a === node;
      p.next = this.choose(p);
      this.back(p);
      p.stuck = 0;
      return;
    }
    // In a crowd they squeeze through after a moment; if even that fails they turn round.
    p.stuck = p.speed < 0.15 && p.state !== 'wait' ? p.stuck + dt : Math.max(0, p.stuck - dt * 0.7);
    if (zebra) { if (p.stuck > 5 && p.s < CURB - 0.4) { this.turns.done(p); p.stuck = 0; } return; }
    if (p.stuck > 5) { p.stuck = 0; this.turnBack(p); return; }
    if (p.rest > 0 || p.s < 5 || p.s > length - 5) return;
    // Something catches the eye, a free bench, or a familiar face.
    const o = p.walk.street ? this.people.find((q) => q !== p && !q.off && q.state === 'stroll' && q.walk === p.walk && q.ahead !== p.ahead && q.hail <= 0 && q.rest < 10 && Math.abs(length - q.s - p.s - 2.6) < 0.8 && q.s > 5 && q.s < length - 5) : undefined;
    if (o && !this.people.some((q) => q !== p && q !== o && !q.off && Math.hypot(q.x - p.x, q.z - p.z) < 4) && this.rnd() < 0.4) return this.greet(p, o);
    if (this.rnd() < dt * 0.22 && this.sitDown(p)) return;
    if (this.rnd() < dt * 0.02) this.gazeAt(p);
  }
  private dirFrom(k: Walk, node: number): Vec2 { return k.a === node ? k.dir : [-k.dir[0], -k.dir[1]]; }
}

/** How far the stride moves on for every meter walked, by body: taken from the way `Body` walks at an easy pace. */
export const PACE = 1.4;
const swing = 0.26 + PACE * 0.085;
const stride = (leg: number, k: number) => Math.PI / (4 * Math.sin(swing * k) * leg);
const LEG = { man: 0.8, woman: 0.727 };
const STRIDE = { plain: { man: stride(LEG.man, 1), woman: stride(LEG.woman, 1) }, skirt: { man: stride(LEG.man, 0.75), woman: stride(LEG.woman, 0.75) } };

/** More people by day, a few at night. */
export function busy(hour: number): number {
  const up = (a: number, b: number) => Math.min(1, Math.max(0, (hour - a) / (b - a)));
  return 0.14 + 0.86 * Math.min(up(5.5, 9), 1 - 0.45 * up(18, 20.5) - 0.55 * up(20.5, 23.5));
}
