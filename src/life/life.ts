import { BoxGeometry, BufferAttribute, Color, Frustum, Group, InstancedMesh, Matrix4, MeshLambertNodeMaterial, type PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import lines from '../content/hello.json';
import { PEOPLE_LAYER } from '../engine/engine';
import type { QualityName } from '../engine/quality';
import { Body } from '../live/body';
import type { MovingBox } from '../live/player';
import { STREETS } from '../model/city';
import { STREET } from '../model/town';
import type { Vec2 } from '../model/types';
import { CarView } from './cars';
import { Crowd, figure, type Figure } from './crowd';
import { gapTo, SIZES, touching, Traffic, Turns, type Car } from './traffic';
import { buildWays, layBays, seeded, zebraAt, type Drive } from './ways';
import { BENCH, busy, layBenches, Walkers, type Person } from './walkers';

/** How much is going on: people and cars at the busiest hour, full bodies and how near they are, and how far people are drawn. */
const LEVELS: Record<QualityName, { people: number; cars: number; bodies: number; close: number; range: number }> = {
  lite: { people: 14, cars: 10, bodies: 2, close: 4.5, range: 52 },
  low: { people: 20, cars: 14, bodies: 3, close: 5.5, range: 65 },
  medium: { people: 32, cars: 20, bodies: 5, close: 10, range: 85 },
  high: { people: 38, cars: 22, bodies: 7, close: 13, range: 100 },
  ultra: { people: 40, cars: 22, bodies: 9, close: 16, range: 110 },
};
const [MOST_PEOPLE, MOST_CARS, MOST_PARKED, MOST_BENCHES] = [40, 22, 64, 60];
/** Cars the player has driven that are kept about. */
const MOST_OWN = 4;

export interface LifeOptions {
  quality: QualityName;
  /** Points at the sun, in the world as drawn. */
  sun: () => Vector3;
  /** 0 by day to 1 at night, and how bright the picture is exposed. */
  dusk: () => number;
  exposure: () => number;
  /** Whether the sun reaches a spot in the world as drawn. */
  sunny?: (at: Vector3) => boolean;
  seed?: number;
}

/**
 * Cars and people about town. Everything is in town coordinates under `group`,
 * which belongs inside the group that holds the rest of the town.
 */
export class Life {
  readonly group = new Group();
  readonly ways = buildWays();
  readonly turns = new Turns();
  readonly traffic: Traffic;
  readonly walkers: Walkers;
  private readonly cars = new CarView(MOST_CARS + MOST_PARKED + MOST_OWN);
  private readonly crowd: Crowd;
  private readonly figures: Figure[];
  private readonly benches: InstancedMesh;
  private readonly bubble: HTMLElement;
  private readonly rnd: () => number;
  private level: (typeof LEVELS)[QualityName];
  private readonly boxes: { box: MovingBox; on: boolean }[];
  private hour = -99;
  private readonly was = new Vector3(1e9, 0, 0);
  private readonly me = { x: 0, z: 0, vx: 0, vz: 0 };
  private speaker: { who: Person; text: string; left: number } | null = null;
  private readonly told: string[] = [];
  private turn = 0;
  /** Milliseconds the last frames took, smoothed, for the record. */
  cost = 0;

  constructor(private readonly options: LifeOptions) {
    this.rnd = seeded(options.seed ?? 1 + Math.floor(Math.random() * 1e6));
    this.level = LEVELS[options.quality];
    this.traffic = new Traffic(this.ways, this.turns, this.rnd, MOST_CARS);
    this.walkers = new Walkers(this.ways, this.turns, this.rnd, MOST_PEOPLE);
    this.crowd = new Crowd(this.walkers.people);
    this.figures = this.walkers.people.map((p) => figure(p.id));
    this.benches = benchMesh();
    this.group.add(this.cars.group, this.crowd.group, this.benches);
    this.boxes = Array.from({ length: 14 }, () => {
      const slot: { box: MovingBox; on: boolean } = { on: false, box: { matrix: new Matrix4(), center: [0, 0, 0], size: [1, 1, 1], solid: () => slot.on } };
      return slot;
    });
    this.bubble = document.createElement('div');
    this.bubble.className = 'bubble';
    this.bubble.setAttribute('role', 'status');
    document.body.append(this.bubble);
    this.lay([], []);
  }

  private laid = '';
  private drives: Drive[] = [];
  /** Leaves driveways free, and keeps benches away from lamps, trees and anything else in the grass strip. */
  lay(drives: Drive[], keep: Vec2[]): void {
    const key = JSON.stringify([drives, keep]);
    if (key === this.laid) return;
    this.laid = key;
    this.drives = drives;
    this.traffic.park(layBays(this.ways, drives, seeded(5), MOST_PARKED));
    this.traffic.parked = this.traffic.parked.filter((c) => !this.traffic.own.some((o) => touching(c, o, 0.3)));
    const benches = layBenches(this.ways, drives, keep).slice(0, MOST_BENCHES);
    this.walkers.furnish(benches);
    const m = new Matrix4();
    benches.forEach((b, i) => this.benches.setMatrixAt(i, m.makeRotationY(b.yaw).setPosition(b.x, 0, b.z)));
    this.benches.count = benches.length;
    this.benches.instanceMatrix.needsUpdate = true;
    this.benches.computeBoundingSphere();
  }

  /* ——— The player's cars ——— */
  /** Whoever honks, and how far away. Set by whoever makes the sounds. */
  onHonk: (kind: Car['kind'], far: number) => void = () => {};
  private honked = 3;
  /** A car somebody standing here could get into. */
  carNear(at: Vec2, reach = 1.15, y = 0): Car | null {
    let best: Car | null = null;
    if (this.visible) for (const c of [...this.traffic.own, ...this.traffic.parked]) { if (Math.abs((c.y ?? 0) - y) > 1.2) continue; const d = gapTo(c, SIZES[c.kind], at[0], at[1]); if (d < reach) { reach = d; best = c; } }
    return best;
  }
  /** From here on the car is the player's. The latest is last. */
  take(c: Car): void {
    const { traffic } = this;
    // The curbs may have been laid out afresh since somebody walked up to it.
    traffic.parked = traffic.parked.filter((q) => q !== c && Math.hypot(q.x - c.x, q.z - c.z) > 0.6);
    traffic.own = [...traffic.own.filter((q) => q !== c), c];
    // The oldest goes back to being just a parked car.
    while (traffic.own.length > MOST_OWN) traffic.parked.push(Object.assign(traffic.own.shift()!, { shoved: true }));
  }
  /** Moves one of the player's cars to a free curb near a spot. */
  curb(c: Car, near: { x: number; z: number }): boolean {
    const at = this.traffic.curb(c.kind, near, this.drives, c);
    if (at) Object.assign(c, at, { y: 0, lean: 0, pitch: 0, steer: 0, speed: 0, shoved: false });
    return !!at;
  }

  set quality(q: QualityName) { if (LEVELS[q] !== this.level) { this.level = LEVELS[q]; this.hour = -99; } }

  get visible(): boolean { return this.group.visible; }
  set visible(on: boolean) {
    if (on === this.group.visible) return;
    this.group.visible = on;
    if (!on) { this.hush(); for (const b of this.boxes) b.on = false; }
  }

  private readonly view = new Frustum();
  private readonly m = new Matrix4();
  private readonly eye = new Vector3();
  private readonly v = new Vector3();
  private readonly toSun = new Vector3();
  private readonly turned = new Quaternion();
  /** One step. `me` is where the player stands in town, or null while nobody walks there; `wheel` is the car they drive. */
  tick(dt: number, me: Vec2 | null, hour: number, camera: PerspectiveCamera, wheel: { car: Car; horn: boolean } | null = null): void {
    if (!this.visible) return;
    const start = performance.now();
    dt = Math.min(dt, 0.1);
    const { level, walkers, traffic } = this;
    camera.updateMatrixWorld();
    // The camera and the sun, as the town sees them.
    this.group.updateWorldMatrix(true, false);
    const home = this.group.matrixWorld;
    this.view.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(home));
    this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.m.copy(home).invert());
    this.toSun.copy(this.options.sun()).applyQuaternion(this.turned.setFromRotationMatrix(home).invert());
    const at = this.me;
    const [x, z] = me ?? [this.eye.x, this.eye.z];
    const jumped = Math.hypot(x - this.was.x, z - this.was.z) > 25;
    const quick = dt > 1e-4 && !jumped ? 1 / dt : 0;
    at.vx = Math.max(-7, Math.min(7, (x - at.x) * quick)); at.vz = Math.max(-7, Math.min(7, (z - at.z) * quick));
    at.x = x; at.z = z;
    this.was.set(x, 0, z);

    const share = busy(hour);
    const want = Math.round(level.people * share);
    const drivers = Math.round(level.cars * (0.25 + 0.75 * share));
    const hidden = (px: number, pz: number) => { const d = Math.hypot(px - this.eye.x, pz - this.eye.z); return d > level.range * 0.95 || (d > 14 && !this.view.containsPoint(this.v.set(px, 1, pz))); };
    if (jumped || Math.abs(hour - this.hour) > 1.5) {
      walkers.scatter(want, [x, z], level.range);
      for (let i = 0; i < MOST_CARS; i++) traffic.fill(drivers, (cx, cz) => Math.hypot(cx - x, cz - z) > 14);
      for (const f of this.figures) f.low = -1;
    }
    this.hour = hour;
    const driven = wheel?.car ?? null;
    const car = wheel && { x: wheel.car.x, z: wheel.car.z, yaw: wheel.car.yaw, speed: wheel.car.speed, length: SIZES[wheel.car.kind].length, width: SIZES[wheel.car.kind].width, horn: wheel.horn };
    const left = [...traffic.own.filter((c) => Math.abs(c.speed) < 0.5), ...traffic.parked.filter((c) => c.shoved)];
    const env = { me: me ? at : null, hidden, range: level.range, car, left, jumped: (p: Person) => this.startle(p) };
    this.turn++;
    if (this.turn % 6 === 0) { walkers.fill(want, { ...env, me: at }); traffic.fill(drivers, (cx, cz) => Math.hypot(cx - this.eye.x, cz - this.eye.z) > 120 || (hidden(cx, cz) && Math.hypot(cx - x, cz - z) > 45)); }

    const people = walkers.crossing();
    if (me) people.push(at);
    // In steps short enough that nobody jumps, however slow the picture.
    const steps = Math.ceil(dt / 0.05);
    for (let i = 0; i < steps; i++) {
      this.turns.tick(dt / steps);
      this.turns.hold(this, me ? zebraAt(this.ways, x, z)?.id ?? null : null);
      // Nobody steps onto a crosswalk the player's car is on, or will be in a moment.
      const ahead = driven ? driven.speed * 1.1 : 0;
      this.turns.hold(this.cars, driven ? (zebraAt(this.ways, driven.x, driven.z) ?? zebraAt(this.ways, driven.x - Math.sin(driven.yaw) * ahead, driven.z - Math.cos(driven.yaw) * ahead))?.id ?? null : null);
      traffic.tick(dt / steps, people);
      walkers.tick(dt / steps, env);
    }
    this.grumble(dt, driven, x, z, hidden);
    this.guard(x, z);
    const [dusk, exposure] = [this.options.dusk(), Math.max(1e-4, this.options.exposure())];
    this.cars.draw([traffic.cars, traffic.parked, traffic.own], this.view, this.eye, this.toSun, dusk, exposure);
    this.show(dt, dusk);
    this.speak(dt, camera);
    this.cost += (performance.now() - start - this.cost) * 0.05;
  }

  /** Drivers held up by a car in the road honk; one that was left there goes to the curb once nobody looks. */
  private grumble(dt: number, driven: Car | null, x: number, z: number, hidden: (x: number, z: number) => boolean): void {
    if ((this.honked -= dt) > 0) return;
    const c = this.traffic.cars.find((q) => !q.off && q.held && q.still > 3);
    if (!c) return;
    this.honked = 5 + this.rnd() * 6;
    this.onHonk(c.kind, Math.hypot(c.x - x, c.z - z));
    const o = [...this.traffic.own, ...this.traffic.parked.filter((q) => q.shoved)].find((q) => q !== driven && Math.hypot(q.x - c.x, q.z - c.z) < 11);
    if (o && Math.hypot(o.x - x, o.z - z) > 40 && hidden(o.x, o.z)) this.curb(o, o);
    // Nobody waits forever where nobody sees them.
    else if (c.still > 20 && !c.goes && hidden(c.x, c.z)) { c.off = true; this.turns.done(c); }
  }
  /** Somebody just jumped aside, and has a word to say about it. */
  private startle(p: Person): void {
    if (this.speaker && this.speaker.left > 1.5) return;
    const fresh = lines.dodge.filter((l) => !this.told.includes(l));
    this.say(p, fresh[Math.floor(this.rnd() * fresh.length)] ?? lines.dodge[0]!, 2.4);
  }
  private say(who: Person, text: string, left: number): void {
    this.told.push(text);
    if (this.told.length > 24) this.told.shift();
    this.speaker = { who, text, left };
    this.bubble.textContent = text;
  }

  private readonly bodies: { body: Body; who: Person; used: number }[] = [];
  /** Full bodies for whoever is close, the crowd for the rest. */
  private show(dt: number, dusk: number): void {
    const { level, figures, eye } = this;
    const list: { p: Person; f: Figure; y: number; d: number }[] = [];
    for (const p of this.walkers.people) {
      const f = figures[p.id]!;
      f.time += dt;
      if (f.now !== p.doing) { f.was = f.now; f.now = p.doing; }
      const low = p.doing === 'sit' ? 1 : 0;
      f.low = f.low < 0 ? low : f.low + (low - f.low) * (1 - Math.exp(-dt * 9));
      const d = Math.hypot(p.x - eye.x, p.z - eye.z, eye.y - 1);
      const seen = !p.off && d < level.range && this.view.intersectsSphere(ballAt(p));
      if (!seen) { if (f.body) this.undress(f); continue; }
      const tall = p.look.tall ?? 1;
      const hip = this.crowd.hips[p.look.body === 'man' ? 0 : 1]! * tall;
      list.push({ p, f, d, y: p.y + (BENCH.seat + 0.085 - hip - p.y) * f.low });
    }
    list.sort((a, b) => a.d - b.d);
    // Those already in a full body keep it a little longer, so nobody flickers between the two.
    let left = level.bodies;
    let made = 0;
    for (const { p, f, d, y } of list) {
      const keep = left > 0 && d > 0.45 && (d < level.close + (f.body ? 1.5 : 0) || (p.hail > 0 && d < 12));
      if (!keep) { if (f.body) this.undress(f); continue; }
      left--;
      const fresh = !f.body && !made;
      if (fresh) { made++; f.body = this.dress(p, f); }
      const b = f.body;
      if (!b) continue;
      const act = f.now === 'talk' || f.now === 'wave' || f.now === 'sit' ? f.now : 'none';
      b.act = act;
      b.says = p.says;
      b.waving = act === 'sit' && p.hail > 3.4;
      b.gaze = p.gaze;
      b.phase = p.phase;
      // Straight into the pose the crowd had, not from the one this body was left in.
      b.update(fresh ? 1 : dt, f.now === 'walk' ? p.speed : 0);
      b.group.position.set(p.x, y, p.z);
      b.group.rotation.set(0, p.yaw, 0);
    }
    // The sun is looked up for one person at a time; it changes slowly enough.
    const turn = list[this.turn % Math.max(1, list.length)];
    if (turn && this.options.sunny) turn.f.sunny = this.options.sunny(this.v.set(turn.p.x, 1.2, turn.p.z).applyMatrix4(this.group.matrixWorld));
    const sun = this.toSun.y > 0.06 ? 1 - dusk : 0;
    for (const { f } of list) f.lit += ((f.sunny ? sun : 0) - f.lit) * (1 - Math.exp(-dt * 6));
    this.crowd.draw(list.map((q) => [q.p, q.f, q.y]), this.toSun);
  }
  private dress(p: Person, f: Figure): Body {
    let k = this.bodies.find((b) => b.who === p);
    if (!k) {
      // The one unseen for the longest makes room.
      if (this.bodies.length >= this.level.bodies * 2) {
        const old = this.bodies.filter((b) => !b.body.visible).sort((a, b) => a.used - b.used)[0];
        if (old) { old.body.dispose(); this.bodies.splice(this.bodies.indexOf(old), 1); }
      }
      k = { body: new Body(p.look), who: p, used: 0 };
      this.bodies.push(k);
      this.group.add(k.body.group);
    }
    k.used = this.turn;
    k.body.visible = true;
    k.body.time = f.time;
    return k.body;
  }
  private undress(f: Figure): void { f.body!.visible = false; f.body = null; }

  /** What the player cannot walk through. The list stays the same; what it holds changes every step. */
  blockers(): MovingBox[] { return this.boxes.map((b) => b.box); }
  private guard(x: number, z: number): void {
    const near: { d: number; set: (b: MovingBox) => void }[] = [];
    const put = (b: MovingBox, bx: number, bz: number, yaw: number, w: number, h: number, l: number, thin: boolean) => {
      b.matrix.makeRotationY(yaw).setPosition(bx, 0, bz).premultiply(this.group.matrixWorld);
      b.center = [0, h / 2, 0];
      b.size = [w, h, l];
      b.thin = thin;
    };
    const within = (bx: number, bz: number, r: number) => { const d = Math.hypot(bx - x, bz - z); return d < r ? d : null; };
    const car = (c: Car) => { const d = c.off ? null : within(c.x, c.z, 9); const s = SIZES[c.kind]; if (d !== null) near.push({ d: d - s.length / 2, set: (b) => put(b, c.x, c.z, c.yaw, s.width, s.height, s.length, false) }); };
    this.traffic.cars.forEach(car);
    this.traffic.parked.forEach(car);
    this.traffic.own.forEach(car);
    for (const b of this.walkers.benches) { const d = within(b.x, b.z, 3); if (d !== null) near.push({ d, set: (q) => put(q, b.x, b.z, b.yaw, BENCH.width, 0.8, BENCH.depth, true) }); }
    for (const p of this.walkers.people) { const d = p.off || p.state === 'seated' ? null : within(p.x, p.z, 3); if (d !== null) near.push({ d, set: (b) => put(b, p.x, p.z, p.yaw, 0.3, 1.6, 0.24, true) }); }
    near.sort((a, b) => a.d - b.d);
    this.boxes.forEach((slot, i) => { slot.on = i < near.length; near[i]?.set(slot.box); });
  }

  /* ——— Saying hello ——— */
  /** Somebody in view and close enough to talk to. */
  near(me: Vec2): Person | null { return this.visible && !this.speaker ? this.walkers.near(me[0], me[1], (p) => this.view.intersectsSphere(ballAt(p))) : null; }
  hello(me: Vec2): string | null {
    const p = this.near(me);
    if (!p) return null;
    const again = p.met > 0;
    this.walkers.hello(p);
    const text = this.line(p, again);
    this.say(p, text, 4.6);
    return text;
  }
  private line(p: Person, again: boolean): string {
    const { hour, rnd } = this;
    const street = STREETS.find((s) => Math.abs(p.z - s.z) < STREET.plot)?.id as keyof typeof lines | undefined;
    const time = hour < 5 || hour >= 22 ? 'night' : hour < 11 ? 'morning' : hour < 17 ? 'midday' : 'evening';
    const k = rnd();
    const pick = again && k < 0.8 ? lines.again : p.state === 'seated' && k < 0.4 ? lines.seated : k < 0.3 ? lines[time] : k < 0.58 && street && lines[street] ? lines[street] : lines.any;
    // Nobody repeats what was said a moment ago.
    const fresh = pick.filter((l) => !this.told.includes(l));
    const text = (fresh.length ? fresh : pick)[Math.floor(rnd() * (fresh.length || pick.length))]!;
    return text;
  }
  private hush(): void { this.speaker = null; this.bubble.classList.remove('bubble-on'); }
  private speak(dt: number, camera: PerspectiveCamera): void {
    const s = this.speaker;
    if (!s) return;
    if ((s.left -= dt) < 0 || s.who.off || (s.who.hail <= 0 && s.who.state !== 'dodge')) return this.hush();
    const f = this.figures[s.who.id]!;
    const p = this.v.set(s.who.x, (s.who.look.body === 'man' ? 1.86 : 1.76) * (s.who.look.tall ?? 1) - 0.42 * Math.max(0, f.low), s.who.z).applyMatrix4(this.group.matrixWorld).project(camera);
    const [w, h] = [innerWidth, innerHeight];
    const [px, py] = [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h];
    const on = p.z < 1 && px > -40 && px < w + 40;
    this.bubble.classList.toggle('bubble-on', on);
    // Never off the edge of the screen.
    const half = this.bubble.offsetWidth / 2 + 10;
    if (on) this.bubble.style.transform = `translate(${Math.max(half, Math.min(w - half, px)).toFixed(1)}px, ${Math.max(this.bubble.offsetHeight + 60, Math.min(h - 150, py)).toFixed(1)}px) translate(-50%, -100%)`;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const b of this.bodies) b.body.dispose();
    this.cars.dispose();
    this.crowd.dispose();
    this.benches.geometry.dispose();
    (this.benches.material as MeshLambertNodeMaterial).dispose();
    this.benches.dispose();
    this.bubble.remove();
  }
}

const _ball = { center: new Vector3(), radius: 1.1 };
const ballAt = (p: Person) => { _ball.center.set(p.x, 0.9, p.z); return _ball as never; };

function benchMesh(): InstancedMesh {
  const c = new Color();
  const part = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, tilt = 0) => {
    const g = new BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z).toNonIndexed();
    g.deleteAttribute('uv');
    c.set(color);
    return g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]!), 3));
  };
  const { width: w, seat } = BENCH;
  const [wood, wood2, iron] = ['#b07f55', '#bd8d62', '#3b4a4a'];
  const g = mergeGeometries([
    ...[-0.17, -0.02, 0.13].map((z, i) => part(w, 0.045, 0.13, 0, seat - 0.022, z, i % 2 ? wood2 : wood)),
    ...[0.58, 0.74].map((y, i) => part(w, 0.12, 0.04, 0, y, 0.235 + i * 0.035, i ? wood : wood2, 0.2)),
    ...[-1, 1].flatMap((s) => [part(0.06, seat - 0.05, 0.06, s * (w / 2 - 0.16), (seat - 0.05) / 2, -0.17, iron), part(0.06, 0.82, 0.06, s * (w / 2 - 0.16), 0.41, 0.235, iron, 0.1), part(0.06, 0.05, 0.46, s * (w / 2 - 0.16), seat - 0.07, 0.02, iron)]),
  ]);
  const mesh = new InstancedMesh(g, new MeshLambertNodeMaterial({ vertexColors: true }), MOST_BENCHES);
  mesh.receiveShadow = true;
  mesh.layers.set(PEOPLE_LAYER);
  return mesh;
}
