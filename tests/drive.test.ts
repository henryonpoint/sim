import { beforeAll, describe, expect, it } from 'vitest';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CarWorld, FEEL, loadRapier, type Pedals } from '../src/drive/physics';
import { SIZES, touching, Traffic, Turns, type Car, type CarKind } from '../src/life/traffic';
import { Walkers } from '../src/life/walkers';
import { buildWays, layBays, seeded, STOP } from '../src/life/ways';
import { EDGE } from '../src/model/city';

let R: typeof RAPIER;
beforeAll(async () => { R = await loadRapier(); });
const ways = buildWays();
const lane = ways.lanes[0]!;
const car = (over: Partial<Car> = {}): Car => ({ id: 900, kind: 'wagon', color: '#ffffff', x: 0, z: 1.5, yaw: -Math.PI / 2, speed: 0, roll: 0, pitch: 0, braking: false, off: false, lane, next: lane.turns[0]!, s: 0, hurry: 1, goes: false, still: 0, y: 0, ...over });
const DRIVE: Pedals = { gas: 1, steer: 0, hand: false };
const REST: Pedals = { gas: 0, steer: 0, hand: false };
const go = (w: CarWorld, s: number, p: Pedals, moving: Car[] = [], parked: Car[] = []) => { for (let i = 0; i < s * 60; i++) w.step(1 / 60, p, moving, parked); };
/** A wall across x, as two triangles. */
const wall = (x: number, y = 3) => ({ key: 'wall', from: {}, position: new Float32Array([x, 0, -20, x, 0, 20, x, y, 20, x, 0, -20, x, y, 20, x, y, -20]) });

describe('the car', () => {
  it('pulls away straight, reaches its speed and brakes to a stop', () => {
    for (const kind of Object.keys(SIZES) as CarKind[]) {
      const w = new CarWorld(R, EDGE);
      const c = car({ kind, x: -100 });
      w.drive(c);
      go(w, 6, DRIVE);
      expect(c.x).toBeGreaterThan(-60);
      expect(Math.abs(c.z - 1.5)).toBeLessThan(0.05);
      expect(c.speed).toBeGreaterThan(FEEL[kind].top * 0.75);
      expect(c.speed).toBeLessThanOrEqual(FEEL[kind].top + 0.01);
      const x = c.x;
      go(w, 1.6, { gas: 0, steer: 0, hand: true });
      for (let i = 0; i < 90 && c.speed > 0.3; i++) w.step(1 / 60, { ...REST, gas: -1 }, [], []);
      expect(c.speed).toBeLessThan(0.4);
      expect(c.x - x).toBeLessThan(45);
      w.dispose();
    }
  });
  it('steers right with the right key, also turns the other way backing up', () => {
    const w = new CarWorld(R, EDGE);
    const c = car();
    w.drive(c);
    go(w, 1, DRIVE);
    go(w, 0.5, { gas: 0.4, steer: 1, hand: false });
    // Heading east, right is south.
    expect(Math.cos(c.yaw)).toBeLessThan(-0.1);
    const d = car({ yaw: 0 });
    w.drive(d);
    go(w, 1.5, { gas: -1, steer: 1, hand: false });
    expect(d.speed).toBeLessThan(-2);
    expect(d.yaw).toBeGreaterThan(0.1);
    w.dispose();
  });
  it('never passes a wall, however fast, and gets free again', () => {
    for (const aim of [0, 0.5, -0.9]) {
      const w = new CarWorld(R, EDGE);
      const c = car({ yaw: -Math.PI / 2 + aim });
      w.surround([wall(30)], true);
      w.drive(c);
      let hit = 0;
      for (let i = 0; i < 400 && Math.abs(c.z) < 17; i++) { w.step(1 / 60, DRIVE, [], []); hit = Math.max(hit, w.bump); expect(c.x + 0.6).toBeLessThan(30); }
      if (!aim) expect(hit).toBeGreaterThan(5);
      const x = c.x;
      go(w, 2, { gas: -1, steer: 0, hand: false });
      if (!aim) expect(c.x).toBeLessThan(x - 3);
      w.dispose();
    }
  });
  it('rolls over a curb and stands level on it', () => {
    const w = new CarWorld(R, EDGE);
    const t = 0.11;
    w.surround([{ key: 'walk', from: {}, position: new Float32Array([5, t, -20, 5, t, 20, 90, t, 20, 5, t, -20, 90, t, 20, 90, t, -20, 5, 0, -20, 5, 0, 20, 5, t, 20, 5, 0, -20, 5, t, 20, 5, t, -20]) }], true);
    const c = car();
    w.drive(c);
    go(w, 2.5, DRIVE);
    expect(c.x).toBeGreaterThan(12);
    expect(c.y).toBeCloseTo(t, 2);
    w.dispose();
  });
  it('stays inside the world', () => {
    const w = new CarWorld(R, EDGE);
    const c = car({ x: EDGE.x - 20 });
    w.drive(c);
    go(w, 5, DRIVE);
    expect(c.x).toBeLessThan(EDGE.x);
    w.dispose();
  });
  it('nudges a parked car but does not run through it', () => {
    const w = new CarWorld(R, EDGE);
    const c = car();
    const p = car({ id: 1000, x: 14, y: undefined });
    w.drive(c);
    go(w, 3, DRIVE, [], [p]);
    expect(p.x).toBeGreaterThan(14.1);
    expect(touching({ ...c, x: c.x - 0.1 }, p)).toBe(false);
    w.dispose();
  });
  it('lets the driver out on a free side, or says there is none', () => {
    const w = new CarWorld(R, EDGE);
    const c = car({ yaw: 0, z: 0 });
    w.drive(c);
    go(w, 0.1, REST);
    expect(w.beside(c)![0]).toBeLessThan(-1);
    w.surround([wall(-1.2)], true);
    go(w, 0.1, REST);
    expect(w.beside(c)![0]).toBeGreaterThan(1);
    w.dispose();
  });
  it('lets go of what it left behind', () => {
    const w = new CarWorld(R, EDGE);
    w.drive(car());
    const before = w.count;
    for (let i = 0; i < 20; i++) w.surround([{ ...wall(30 + i), key: `w${i}`, from: {} }], true);
    expect(w.count).toBe(before + 1);
    w.surround([], true);
    expect(w.count).toBe(before);
    w.dispose();
  });
});

describe('the town around the car', () => {
  it('leaves no invisible car behind when one is gone or put elsewhere', () => {
    const w = new CarWorld(R, EDGE);
    const c = car({ x: -20 });
    const other = car({ x: 0 });
    w.drive(c);
    w.step(1 / 60, REST, [], [other]);
    const full = w.count;
    w.step(1 / 60, REST, [], []);
    expect(w.count).toBe(full - 1);
    w.step(1 / 60, REST, [], [other]);
    Object.assign(other, { x: -5, z: 20 });
    go(w, 3, DRIVE, [], [other]);
    expect(c.x).toBeGreaterThan(0);
    expect(other).toMatchObject({ x: -5, z: 20 });
    w.dispose();
  });
  it('turns into a bigger car only where one fits', () => {
    const w = new CarWorld(R, EDGE);
    const c = car({ kind: 'pip' });
    w.drive(c);
    expect(w.room('bus')).toEqual([0, 1.5]);
    const near = [car({ x: -4.4 }), car({ x: 4.4 })];
    w.step(1 / 60, REST, [], near);
    expect(w.room('pip')).toEqual([c.x, c.z]);
    expect(w.room('bus')).toBeNull();
    w.step(1 / 60, REST, [], [near[0]!]);
    const at = w.room('bus')!;
    expect(at[0]).toBeGreaterThan(0.4);
    [c.x, c.z] = at;
    c.kind = 'bus';
    w.drive(c);
    go(w, 1, REST, [], [near[0]!]);
    expect(Math.hypot(c.x - at[0], c.z - at[1])).toBeLessThan(0.05);
    w.dispose();
  });
  it('a parked car pushed into the road holds up traffic', () => {
    const w = new CarWorld(R, EDGE);
    const c = car({ kind: 'bus', x: -9 });
    const parked = car({ kind: 'pip', x: 0 });
    w.drive(c);
    go(w, 1.5, DRIVE, [], [parked]);
    expect(parked.shoved).toBe(true);
    w.dispose();
    const t = new Traffic(ways, new Turns(), seeded(3), 1);
    t.parked = [car({ shoved: true, x: lane.from[0] + lane.dir[0] * 60, z: lane.from[1] })];
    const q = t.cars[0]!;
    Object.assign(q, { off: false, lane, next: lane.turns[0]!, s: 30, speed: 6 });
    for (let i = 0; i < 12 * 60; i++) { t.tick(1 / 60, []); expect(touching(q, t.parked[0]!)).toBe(false); }
    expect(q.speed).toBeLessThan(0.1);
  });
  it('traffic waits behind a car left in the road, and never drives into it', () => {
    const t = new Traffic(ways, new Turns(), seeded(3), 6);
    const own = car({ id: 2000, x: lane.from[0] + lane.dir[0] * 90, z: lane.from[1] + lane.dir[1] * 90, yaw: Math.atan2(-lane.dir[0], -lane.dir[1]) + 0.3 });
    t.own = [own];
    const c = t.cars[0]!;
    Object.assign(c, { lane, next: lane.turns[0], s: 40, speed: 7, off: false });
    for (let i = 0; i < 20 * 60; i++) { t.tick(1 / 60, []); expect(touching(c, own)).toBe(false); }
    expect(c.speed).toBeLessThan(0.05);
    expect(c.held).toBe(true);
    expect(90 - c.s).toBeLessThan(10);
    t.own = [];
    for (let i = 0; i < 180; i++) t.tick(1 / 60, []);
    expect(c.speed).toBeGreaterThan(2);
  });
  it('traffic passes a car that stands at the curb', () => {
    const t = new Traffic(ways, new Turns(), seeded(3), 6);
    const at = t.curb('van', { x: lane.from[0] + lane.dir[0] * 90, z: lane.from[1] }, [])!;
    t.own = [car({ id: 2000, kind: 'van', ...at })];
    const l = ways.lanes.find((q) => Math.hypot(q.dir[0] * Math.sin(at.yaw) + q.dir[1] * Math.cos(at.yaw) + 1) < 0.1 && Math.abs((at.x - q.from[0]) * q.dir[1] - (at.z - q.from[1]) * q.dir[0]) < 2)!;
    const c = t.cars[0]!;
    Object.assign(c, { lane: l, next: l.turns[0], s: 20, speed: 7, off: false });
    for (let i = 0; i < 25 * 60; i++) { t.tick(1 / 60, []); expect(touching(c, t.own[0]!)).toBe(false); }
    expect(c.lane !== l || c.s > (at.x - l.from[0]) * l.dir[0] + 15).toBe(true);
  });
  it('finds room at the curb, clear of others and of crossings', () => {
    const t = new Traffic(ways, new Turns(), seeded(3), 6);
    t.park(layBays(ways, [], seeded(5)));
    for (const near of [{ x: 0, z: 0 }, { x: -110, z: 100 }, { x: 60, z: 300 }]) for (const kind of Object.keys(SIZES) as CarKind[]) {
      const at = t.curb(kind, near, [])!;
      expect(Math.hypot(at.x - near.x, at.z - near.z)).toBeLessThan(40);
      expect(t.parked.some((p) => touching(p, { ...at, kind }))).toBe(false);
      for (const c of ways.crossings) expect(Math.max(Math.abs(at.x - c.at[0]), Math.abs(at.z - c.at[1]))).toBeGreaterThan(STOP);
    }
  });
  it('people jump aside and are never run over, whatever the driver does', () => {
    const rnd = seeded(11);
    const w = new Walkers(ways, new Turns(), rnd, 40);
    w.scatter(40, [0, 0], 90);
    let jumped = 0;
    const c = car({ kind: 'pickup', x: -60, z: 6.4 });
    const size = SIZES.pickup;
    const phys = new CarWorld(R, EDGE);
    phys.drive(c);
    for (let i = 0; i < 90 * 60; i++) {
      // Up and down the sidewalk, weaving.
      if (i % 600 === 0) { Object.assign(c, { x: (i / 600) % 2 ? 60 : -60, z: 6.4, yaw: (i / 600) % 2 ? Math.PI / 2 : -Math.PI / 2, speed: 0 }); phys.drive(c); }
      phys.step(1 / 60, { gas: 1, steer: Math.sin(i / 25) * 0.25 - (c.z - 6.4) * 0.15 * -Math.sin(c.yaw), hand: false }, [], []);
      w.tick(1 / 60, { me: null, hidden: () => true, range: 90, car: { ...c, length: size.length, width: size.width, horn: false }, left: [], jumped: () => { jumped++; } });
      for (const p of w.people) {
        if (p.off || p.state === 'seated' || p.state === 'rise') continue;
        const [dx, dz, s, k] = [p.x - c.x, p.z - c.z, Math.sin(c.yaw), Math.cos(c.yaw)];
        const inside = Math.abs(k * dx - s * dz) < size.width / 2 && Math.abs(s * dx + k * dz) < size.length / 2;
        expect(inside).toBe(false);
      }
    }
    expect(jumped).toBeGreaterThan(5);
    phys.dispose();
  });
});
