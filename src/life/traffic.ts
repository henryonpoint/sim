import { LANE } from '../model/city';
import { along, blocked, facing, PARK, yawOf, type Drive, onLane, onTurn, STOP, BOX, type Bay, type Lane, type Spot, type Turn, type Ways } from './ways';

/**
 * Cars that drive themselves. A car is plain data (where it is, where it points,
 * how fast it goes, what kind it is), so that one day somebody can take the wheel.
 */
export type CarKind = 'pip' | 'wagon' | 'van' | 'pickup' | 'cab' | 'bus';
export const SIZES: Record<CarKind, { length: number; width: number; height: number; wheel: number; axles: [number, number] }> = {
  pip: { length: 3.2, width: 1.62, height: 1.5, wheel: 0.31, axles: [-0.98, 0.98] },
  wagon: { length: 4.2, width: 1.68, height: 1.48, wheel: 0.32, axles: [-1.3, 1.25] },
  van: { length: 4.4, width: 1.7, height: 1.98, wheel: 0.33, axles: [-1.42, 1.3] },
  pickup: { length: 4.5, width: 1.7, height: 1.62, wheel: 0.36, axles: [-1.4, 1.35] },
  cab: { length: 4, width: 1.68, height: 1.58, wheel: 0.32, axles: [-1.22, 1.18] },
  bus: { length: 6.8, width: 1.9, height: 2.6, wheel: 0.4, axles: [-2.1, 1.9] },
};
export interface Car extends Spot {
  id: number;
  kind: CarKind;
  color: string;
  speed: number;
  /** How far the wheels have turned, and how much the car leans on its springs. */
  roll: number;
  pitch: number;
  braking: boolean;
  /** Out for the night. */
  off: boolean;
  lane: Lane;
  next: Turn;
  /** Meters along the lane; past its end the car is in the turn. */
  s: number;
  hurry: number;
  goes: boolean;
  still: number;
  /** Behind a car of the player's that stands in the road. */
  held?: boolean;
  /** Parked, and pushed off its spot: from here on it is in the way like any car left standing. */
  shoved?: boolean;
  /** Set once somebody has driven it: its height, its lean to the side and the turn of its front wheels. */
  y?: number;
  lean?: number;
  steer?: number;
}
/** A car that does not follow the lanes, such as the player's own. */
export type InTheWay = Pick<Car, 'kind' | 'x' | 'z' | 'yaw' | 'speed'>;
/** Somebody a car has to stop for. */
export interface Someone { x: number; z: number; vx: number; vz: number }

interface Ask { who: object; turn: Turn | null; zebra: number; since: number; able: boolean; fresh: number }
const clash = (a: Ask, b: Ask) => (a.turn ? (b.turn ? a.turn.clash.has(b.turn.id) : a.turn.zebras.includes(b.zebra)) : !!b.turn && b.turn.zebras.includes(a.zebra));
/** Who may go at the crossings: whoever came first, people and cars alike, and together with everyone who is not in the way. */
export class Turns {
  private readonly waiting = new Map<object, Ask>();
  private readonly going = new Map<object, Ask>();
  private time = 0;
  /** Asks to go. Has to be asked again every step until the answer is yes. */
  may(who: object, what: Turn | number, able = true): boolean {
    if (this.going.has(who)) return true;
    let a = this.waiting.get(who);
    if (!a) this.waiting.set(who, (a = { who, turn: typeof what === 'number' ? null : what, zebra: typeof what === 'number' ? what : -1, since: this.time, able, fresh: 0 }));
    a.able = able;
    a.fresh = this.time;
    if (!able) return false;
    for (const b of this.going.values()) if (clash(a, b)) return false;
    for (const b of this.waiting.values()) if (b !== a && b.able && b.since < a.since && clash(a, b)) return false;
    this.waiting.delete(who);
    this.going.set(who, a);
    return true;
  }
  done(who: object): void { this.going.delete(who); this.waiting.delete(who); }
  /** Somebody stands on a crosswalk without having asked. */
  hold(who: object, zebra: number | null): void {
    if (zebra === null) this.going.delete(who);
    else this.going.set(who, { who, turn: null, zebra, since: 0, able: true, fresh: 0 });
  }
  tick(dt: number): void {
    this.time += dt;
    for (const [k, a] of this.waiting) if (this.time - a.fresh > 0.5) this.waiting.delete(k);
  }
}

/** From a spot to the outside of a car standing at `at`. 0 is inside. */
export function gapTo(at: Spot, size: { length: number; width: number }, x: number, z: number): number {
  const [dx, dz, s, c] = [x - at.x, z - at.z, Math.sin(at.yaw), Math.cos(at.yaw)];
  return Math.hypot(Math.max(0, Math.abs(c * dx - s * dz) - size.width / 2), Math.max(0, Math.abs(s * dx + c * dz) - size.length / 2));
}

const COLORS = ['#c8644f', '#e0b04c', '#5f8fa6', '#7fa06a', '#e9e2d2', '#8c7aa8', '#d98a5b', '#4f6f7a', '#b9c4c0', '#a8505c'];
const MIX: CarKind[] = ['pip', 'wagon', 'cab', 'pip', 'van', 'pickup', 'wagon', 'bus', 'pip', 'cab', 'van', 'pickup'];
export const paintOf = (kind: CarKind, k: number): string => (kind === 'cab' ? '#7cc3b2' : kind === 'bus' ? '#e58f5a' : COLORS[Math.floor(k * COLORS.length) % COLORS.length]!);

/** Whether two cars standing like this would touch, with `room` to spare. */
export function touching(a: Spot & { kind: CarKind }, b: Spot & { kind: CarKind }, room = 0): boolean {
  const corners = (c: Spot & { kind: CarKind }) => {
    const [s, k, w, l] = [Math.sin(c.yaw), Math.cos(c.yaw), SIZES[c.kind].width / 2 + room / 2, SIZES[c.kind].length / 2 + room / 2];
    return [[-w, -l], [w, -l], [w, l], [-w, l]].map(([x, z]) => [c.x + k * x! + s * z!, c.z - s * x! + k * z!] as const);
  };
  const [p, q] = [corners(a), corners(b)];
  return [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2].every((t) => {
    const on = (l: typeof p) => l.map(([x, z]) => x * Math.cos(t) - z * Math.sin(t));
    const [m, n] = [on(p), on(q)];
    return Math.max(...m) > Math.min(...n) && Math.max(...n) > Math.min(...m);
  });
}

/** Somebody's body plus the room a driver leaves beside it. */
const BESIDE = 0.8;
/** A car never comes closer to anyone than this by its own doing. */
const TOUCH = 0.32;
/** Cars drive this far around the player. */
const ABOUT = 250;
const GO = 2.1;
const SLOW = 2.6;

export class Traffic {
  readonly cars: Car[] = [];
  parked: Car[] = [];
  /** Cars the player has driven, wherever they were left. */
  own: Car[] = [];
  /** Cars that stand or drive where no lane expects them. */
  stray: Car[] = [];

  constructor(private readonly ways: Ways, readonly turns: Turns, private readonly rnd: () => number, many: number) {
    for (let i = 0; i < many; i++) {
      const kind = MIX[i % MIX.length]!;
      const lane = ways.lanes[0]!;
      const c: Car = { id: i, kind, color: paintOf(kind, rnd()), x: 0, z: 0, yaw: 0, speed: 0, roll: 0, pitch: 0, braking: false, off: true, lane, next: lane.turns[0]!, s: 0, hurry: 0.9 + rnd() * 0.2, goes: false, still: 0 };
      this.cars.push(c);
    }
  }

  /** Fills the curbs. The same curb always holds the same car. */
  park(bays: Bay[]): void {
    this.parked = bays.map((b, i): Car => {
      const k = Math.abs(Math.sin(b.x * 12.9898 + b.z * 78.233) * 43758.5453) % 1;
      const kind = (['pip', 'wagon', 'pickup', 'van', 'pip', 'wagon'] as const)[Math.floor(k * 6)]!;
      const [sx, sz] = [Math.sin(b.yaw), Math.cos(b.yaw)];
      // Wide and narrow cars alike stand with their wheels near the curb.
      const out = 0.85 - SIZES[kind].width / 2;
      return { id: 1000 + i, kind, color: paintOf(kind, (k * 97) % 1), x: b.x + sz * out, z: b.z - sx * out, yaw: b.yaw, speed: 0, roll: k * 6, pitch: 0, braking: false, off: false, lane: b.lane, next: b.lane.turns[0]!, s: b.s, hurry: 1, goes: false, still: 0 };
    });
  }

  /** Room at the curb for a car, as near as can be to a spot: clear of crossings, driveways and other cars. */
  curb(kind: CarKind, near: { x: number; z: number }, drives: Drive[], self?: Car): Spot | null {
    let best: Spot | null = null;
    let least = Infinity;
    const others = [...this.parked, ...this.own].filter((c) => c !== self);
    for (const l of this.ways.lanes) for (let s = STOP + 7; s < l.length - STOP - 7; s += 1.5) {
      if (s === STOP + 7 && !l.path.near(near.x, near.z, least)) break;
      const [x, z] = l.path.beside(s, PARK - LANE);
      const d = Math.hypot(x - near.x, z - near.z);
      if (d >= least || blocked(drives, x, z, SIZES[kind].length / 2 + 0.8)) continue;
      const q = l.path.at(s);
      const at = { x, z, yaw: yawOf(q.dx, q.dz) };
      if (others.some((o) => touching({ ...at, kind }, o, 1.2))) continue;
      best = at; least = d;
    }
    return best;
  }

  /** Puts a car on the road where there is room and `fits` agrees. */
  private enter(c: Car, fits: (x: number, z: number) => boolean, around: { x: number; z: number }): boolean {
    const near = this.ways.lanes.filter((l) => l.path.near(around.x, around.z, ABOUT * 0.8));
    for (let k = 0; k < 12 && near.length; k++) {
      const lane = near[Math.floor(this.rnd() * near.length)]!;
      const s = 14 + this.rnd() * (lane.length - 44);
      const at = onLane(lane, s);
      if (!fits(at.x, at.z) || Math.hypot(at.x - around.x, at.z - around.z) > ABOUT || this.cars.some((o) => !o.off && Math.hypot(o.x - at.x, o.z - at.z) < 16) || this.own.some((o) => Math.hypot(o.x - at.x, o.z - at.z) < 22)) continue;
      Object.assign(c, at, { lane, s, speed: lane.speed * 0.8, off: false, goes: false, still: 0, next: this.choose(lane) });
      return true;
    }
    return false;
  }
  /** Where to at the next crossing: anywhere, but rather where few others are. */
  private choose(lane: Lane): Turn {
    const odds = lane.turns.map((t) => 1 / (1 + 1.5 * this.cars.filter((c) => !c.off && (c.lane === t.to || (c.next?.to === t.to && c.lane === lane))).length));
    let r = this.rnd() * odds.reduce((a, b) => a + b, 0);
    return lane.turns.find((_, i) => (r -= odds[i]!) < 0) ?? lane.turns[0]!;
  }

  /** Brings the number on the road closer to `want`, out of sight if `hidden` says where that is. */
  fill(want: number, hidden: (x: number, z: number) => boolean, around = { x: 0, z: 0 }): void {
    // Cars keep to the part of town the player is in; those left behind come round again there.
    for (const c of this.cars) if (!c.off && Math.hypot(c.x - around.x, c.z - around.z) > ABOUT + 40 && !c.goes && c.s < c.lane.length) { c.off = true; this.turns.done(c); }
    const out = this.cars.filter((c) => !c.off);
    if (out.length < want) { const c = this.cars.find((q) => q.off); if (c) this.enter(c, hidden, around); }
    else if (out.length > want) { const c = out.find((q) => !q.goes && q.s < q.lane.length && hidden(q.x, q.z)); if (c) { c.off = true; this.turns.done(c); } }
  }

  private spot(c: Car, s: number): Spot { return s <= c.lane.length ? onLane(c.lane, s) : onTurn(c.next, s - c.lane.length); }

  private readonly passing = new Map<Car, { lane: Lane; at: { s: number; k: number } }>();
  /** Traffic eases over for a car the player left at the curb, as it does for all others there. */
  private ease(dt: number): void {
    for (const c of this.stray) {
      let found: { lane: Lane; s: number } | null = null;
      if (Math.abs(c.speed) < 0.1) for (const lane of this.ways.lanes) {
        if (!lane.path.near(c.x, c.z, 5)) continue;
        const { s, d: out } = lane.path.project(c.x, c.z);
        const q = lane.path.at(s);
        const turn = Math.abs(Math.sin(c.yaw - yawOf(q.dx, q.dz)));
        const inner = out - SIZES[c.kind].width / 2 - (turn * SIZES[c.kind].length) / 2;
        if (s > 9 && s < lane.length - 9 && inner > 0.1 && inner < 1.05) found = { lane, s };
      }
      const had = this.passing.get(c);
      if (found && (!had || had.lane !== found.lane || Math.abs(had.at.s - found.s) > 0.5)) {
        if (had) had.lane.left = had.lane.left.filter((q) => q !== had.at);
        const at = { s: found.s, k: 0 };
        found.lane.left.push(at);
        this.passing.set(c, { lane: found.lane, at });
      }
    }
    for (const [c, p] of this.passing) {
      const stays = this.stray.includes(c) && Math.abs(c.speed) < 0.1;
      p.at.k = Math.max(0, Math.min(1, p.at.k + (stays ? dt : -dt) / 2.5));
      if (!stays && !p.at.k) { p.lane.left = p.lane.left.filter((q) => q !== p.at); this.passing.delete(c); }
    }
  }

  tick(dt: number, people: Someone[]): void {
    this.stray = [...this.own, ...this.parked.filter((c) => c.shoved)];
    if (this.stray.length || this.passing.size) this.ease(dt);
    for (const c of this.cars) if (!c.off) this.drive(c, dt, people);
  }

  private drive(c: Car, dt: number, people: Someone[]): void {
    const { length, width } = SIZES[c.kind];
    const { lane, next } = c;
    const nose = c.s + length / 2;
    const line = lane.length + BOX - STOP;
    // Free road, a bend to slow down for, and whatever stands ahead: the slowest of these decides.
    let top = lane.speed * c.hurry;
    if (c.s >= lane.length) top = Math.min(top, next.speed);
    else top = Math.min(top, Math.sqrt(next.speed ** 2 + 2 * 1.7 * Math.max(0, lane.length - c.s - 1)));
    let push = GO * (1 - (c.speed / Math.max(0.1, top)) ** 4);
    const behind = (gap: number, speed: number, keep: number) => {
      const wish = keep + Math.max(0, c.speed * 0.9 + (c.speed * (c.speed - speed)) / (2 * Math.sqrt(GO * SLOW)));
      push = Math.min(push, GO * (1 - (c.speed / Math.max(0.1, top)) ** 4 - (wish / Math.max(0.05, gap)) ** 2));
    };

    // The next car on the way, whether on this lane, in the turn, or beyond it.
    let [best, lead] = [Infinity, null as Car | null];
    for (const o of this.cars) {
      if (o === c || o.off) continue;
      let at = Infinity;
      if (o.lane === lane) at = o.s;
      else if (o.lane === next.to) at = lane.length + next.length + o.s;
      const d = at - SIZES[o.kind].length / 2 - nose;
      if (at > c.s && d < best) { best = d; lead = o; }
    }
    if (lead && best < 40) behind(best, lead.speed, 1.8);

    if (!c.goes && nose < line + 1.2) {
      const left = line - nose;
      // Only the first in line asks, and only for a turn it can get out of again.
      const first = !lead || lead.lane !== lane || lead.s < c.s;
      const room = this.cars.every((o) => o === c || o.off || o.lane !== next.to || o.s >= o.lane.length || o.s - SIZES[o.kind].length / 2 > length + 4.5);
      if (left < 15 && first) c.goes = this.turns.may(c, next, room);
      if (!c.goes) behind(Math.max(0.05, left + 0.25), 0, 0.25);
    }
    // One that was let through but is held up before the line gives its turn away.
    c.still = c.speed < 0.1 ? c.still + dt : 0;
    c.held = false;
    if (c.goes && c.still > 5 && nose < line + 0.3) { c.goes = false; c.still = 0; this.turns.done(c); }

    for (const p of people) {
      if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 > 26 ** 2) continue;
      const soon = { x: p.x + p.vx * 0.7, z: p.z + p.vz * 0.7 };
      for (let d = 0; d < 18; d += 0.7) {
        const q = along(lane, next, nose + d);
        const near = Math.min(Math.hypot(p.x - q.x, p.z - q.z), Math.hypot(soon.x - q.x, soon.z - q.z));
        if (near < width / 2 + BESIDE) { behind(Math.max(0.05, d), 0, 1.7); break; }
      }
    }

    // Cars that keep to no lane, wherever they are and will be in a moment.
    for (const o of this.stray) {
      if ((o.x - c.x) ** 2 + (o.z - c.z) ** 2 > 32 ** 2) continue;
      const f = facing(o.yaw);
      const soon = { ...o, x: o.x + f[0] * o.speed * 0.6, z: o.z + f[1] * o.speed * 0.6 };
      for (let d = 0; d < 24; d += 0.8) {
        const q = along(lane, next, nose + d);
        if (gapTo(o, SIZES[o.kind], q.x, q.z) >= width / 2 + 0.1 && gapTo(soon, SIZES[o.kind], q.x, q.z) >= width / 2 + 0.1) continue;
        const g = facing(q.yaw);
        behind(Math.max(0.05, d), Math.max(0, (f[0] * g[0] + f[1] * g[1]) * o.speed), 1.6);
        if (d < 4) c.held = Math.abs(o.speed) < 0.3;
        break;
      }
    }

    push = Math.max(-9, push);
    const was = c.speed;
    c.speed = Math.max(0, c.speed + push * dt);
    if (c.speed < 0.04 && push < 0.05) c.speed = 0;
    let s = c.s + c.speed * dt;
    let at = this.spot(c, s);
    // The last word: a car stands still rather than come any closer to somebody.
    if (c.speed > 0 && people.some((p) => { const now = gapTo(at, SIZES[c.kind], p.x, p.z); return now < TOUCH && now < gapTo(c, SIZES[c.kind], p.x, p.z) - 1e-6; })) { c.speed = 0; s = c.s; at = c; }
    if (c.speed > 0 && this.stray.some((o) => touching({ ...at, kind: c.kind }, o, 0.1) && !touching(c, o) && gapTo(o, SIZES[o.kind], at.x, at.z) < gapTo(o, SIZES[o.kind], c.x, c.z))) { c.speed = 0; s = c.s; at = c; }
    c.roll += (s - c.s) / SIZES[c.kind].wheel;
    c.pitch += (Math.max(-3, Math.min(2.5, (c.speed - was) / dt)) * 0.011 - c.pitch) * (1 - Math.exp(-dt * 7));
    c.braking = push < -0.5 || c.speed < 0.3;
    c.s = s;
    c.x = at.x; c.z = at.z; c.yaw = at.yaw;
    if (c.s > lane.length + next.length) {
      c.s -= lane.length + next.length;
      c.lane = next.to;
      c.next = this.choose(c.lane);
      this.leaving.add(c);
    }
    if (this.leaving.has(c) && c.s - length / 2 > STOP - BOX) { this.leaving.delete(c); this.turns.done(c); c.goes = false; }
  }
  /** Cars that are through a crossing but whose tail is still on the crosswalk. */
  private readonly leaving = new Set<Car>();
}
