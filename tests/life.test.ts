import { describe, expect, it } from 'vitest';
import { CROSSINGS, ROADS, SITES, siteBeside, toTown } from '../src/model/city';
import { gapTo, SIZES, Traffic, Turns, type Car, type Someone } from '../src/life/traffic';
import { blocked, buildWays, layBays, onFoot, onLane, onTurn, seeded, zebraAt, type Drive } from '../src/life/ways';
import { busy, layBenches, Walkers, type Person } from '../src/life/walkers';
import lines from '../src/content/hello.json';

/** A driveway from every lot. */
const drives: Drive[] = SITES.map((s) => { const [x, z] = toTown({ x: s.at[0], z: s.at[1], yaw: s.yaw }, [9, 25.6]); return { x, z, dx: Math.cos(s.yaw), dz: -Math.sin(s.yaw), width: 3.4 }; });
const me = {};
const nobody = { me: null as Someone | null, hidden: () => true, range: 90 };
const corners = (c: Car, grow = 0) => { const { length, width } = SIZES[c.kind]; const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)]; return [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]].map(([a, b]) => { const [u, v] = [a! * (width / 2 + grow), b! * (length / 2 + grow)]; return [c.x + k * u + s * v, c.z - s * u + k * v] as const; }); };
const touching = (a: Car, b: Car) => Math.hypot(a.x - b.x, a.z - b.z) < 8 && (corners(a).some(([x, z]) => gapTo(b, SIZES[b.kind], x, z) === 0) || corners(b).some(([x, z]) => gapTo(a, SIZES[a.kind], x, z) === 0));

describe('ways through the city', () => {
  const w = buildWays();
  it('joins every road at a crossing', () => {
    expect(w.crossings.every((c) => (c.round ? c.legs.length === 1 : c.legs.length > 2 && new Set(c.legs).size === c.legs.length))).toBe(true);
    expect(w.zebras.length).toBe(2 * ROADS.length - CROSSINGS.filter((c) => c.round).length);
    expect(w.lanes.length).toBe(2 * ROADS.length);
    expect(w.at.every((a) => a.length > 1)).toBe(true);
  });
  it('lets every lane be reached from every other, and every corner on foot', () => {
    const seen = new Set([0]);
    for (const l of seen) for (const t of w.lanes[l]!.turns) seen.add(t.to.id);
    expect(seen.size).toBe(w.lanes.length);
    const feet = new Set([0]);
    for (const n of feet) for (const k of w.at[n]!) feet.add(k.a === n ? k.b : k.a);
    expect(feet.size).toBe(w.corners.length);
  });
  it('keeps to the right, and turns end where the next lane begins', () => {
    const east = w.lanes.find((l) => l.street === 'maple' && l.path.at(0).dx > 0.9)!;
    expect(onLane(east, 50).z).toBeCloseTo(2);
    for (const l of w.lanes) for (const t of l.turns) {
      const [a, b, c, d] = [onLane(l, l.length), onTurn(t, 0), onTurn(t, t.length), onLane(t.to, 0)];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.01);
      expect(Math.hypot(c.x - d.x, c.z - d.z)).toBeLessThan(0.01);
      expect(Math.cos(c.yaw - d.yaw)).toBeCloseTo(1);
    }
  });
  it('parks where nobody has to get by', () => {
    const bays = layBays(w, drives, seeded(5));
    expect(bays.length).toBeGreaterThan(12);
    for (const b of bays) {
      expect(blocked(drives, b.x, b.z, 3)).toBe(false);
      for (const k of w.walks) if (k.zebra) { const m = k.path.at(k.length / 2); expect(Math.hypot(b.x - m.x, b.z - m.z)).toBeGreaterThan(8); }
      expect(onFoot(w, b.x, b.z)).toBe(false);
    }
  });
});

describe('streets that bend', () => {
  const w = buildWays();
  it('takes cars and people round every curve without a jerk', () => {
    const wrap = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    for (const l of w.lanes) for (const t of l.turns) {
      let was = onLane(l, 0);
      for (let s = 0.25; s <= l.length + t.length; s += 0.25) {
        const at = s <= l.length ? onLane(l, s) : onTurn(t, s - l.length);
        const step = Math.hypot(at.x - was.x, at.z - was.z);
        expect(step).toBeGreaterThan(0.22);
        expect(step).toBeLessThan(0.28);
        // The tightest thing a car drives is a right turn at a crossing.
        expect(wrap(at.yaw - was.yaw)).toBeLessThan(0.25 / 3.4);
        was = at;
      }
    }
    for (const k of w.walks) for (let s = 0.5; s < k.length; s += 0.5) {
      const [a, b] = [k.path.at(s - 0.5), k.path.at(s)];
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(0.5, 1);
      expect(a.dx * b.dx + a.dz * b.dz).toBeGreaterThan(0.96);
    }
  });
  it('puts lots beside a bend squarely to the road and clear of it', () => {
    const r = ROADS.find((q) => q.id === 'willow')!;
    for (const side of [1, -1] as const) for (let s = 40; s < 300; s += 33) {
      const { at, yaw } = siteBeside(r, side, s);
      const p = r.path.at(s);
      expect(Math.abs(Math.sin(yaw) * p.dx + Math.cos(yaw) * p.dz)).toBeLessThan(0.02);
      for (let x = -20; x <= 20; x += 4) expect(r.path.project(...toTown({ x: at[0], z: at[1], yaw }, [x, 22])).far).toBeGreaterThan(7.5);
    }
  });
});

/** Runs the city by itself and watches it. `me` may walk about in it. */
function run(seconds: number, hour: (t: number) => number, seed: number, walkMe?: (t: number) => Someone, from = { x: -100, z: 3 }) {
  const w = buildWays();
  const rnd = seeded(seed);
  const turns = new Turns();
  const cars = new Traffic(w, turns, rnd, 20);
  cars.park(layBays(w, drives, seeded(5)));
  const people = new Walkers(w, turns, rnd, 30);
  people.furnish(layBenches(w, drives, []));
  const dt = 1 / 20;
  const bad: string[] = [];
  const note = (s: string) => { if (bad.length < 12) bad.push(s); };
  const at = new Map<Car | Person, { x: number; z: number; t: number }>();
  let [longest, longestWalk, crossings, chats, sits, waits] = [0, 0, 0, 0, 0, 0];
  const start = walkMe?.(0) ?? { ...from, vx: 0, vz: 0 };
  for (let i = 0; i < 60; i++) cars.fill(20, () => true, start);
  people.scatter(30, [start.x, start.z], 90);
  for (let i = 0; i < seconds / dt; i++) {
    const t = i * dt;
    const env = { ...nobody, me: walkMe ? walkMe(t) : { ...start, x: 9999 } };
    const k = busy(hour(t));
    if (i % 5 === 0) { people.fill(Math.round(30 * k), { ...env, me: env.me!.x > 9000 ? start : env.me }); cars.fill(Math.round(20 * k), () => true, start); }
    turns.tick(dt);
    turns.hold(me, zebraAt(w, env.me!.x, env.me!.z)?.id ?? null);
    const before = cars.cars.map((c) => (env.me ? gapTo(c, SIZES[c.kind], env.me.x, env.me.z) : 9));
    cars.tick(dt, [...people.crossing(), env.me!]);
    const after = cars.cars.map((c) => gapTo(c, SIZES[c.kind], env.me!.x, env.me!.z));
    after.forEach((g, j) => { if (!cars.cars[j]!.off && g < 0.2 && g < before[j]! - 1e-6) note(`${t.toFixed(1)} a car drove at the player`); });
    people.tick(dt, env);
    const roll = cars.cars.filter((c) => !c.off);
    if (i % 4 === 0) roll.forEach((a, j) => {
      for (const b of [...roll.slice(j + 1), ...cars.parked]) if (touching(a, b)) note(`${t.toFixed(1)} cars touch: ${a.kind} ${b.kind} at ${a.x.toFixed(1)}, ${a.z.toFixed(1)}`);
      for (const p of people.people) if (!p.off && gapTo(a, SIZES[a.kind], p.x, p.z) < 0.15) note(`${t.toFixed(1)} a car touches a walker at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    });
    for (const p of people.people) {
      if (p.off) { at.delete(p); continue; }
      if (!onFoot(w, p.x, p.z, 0.06) && !p.bench && p.state !== 'rise') note(`${t.toFixed(1)} ${p.state} off the sidewalk at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
      if (p.state === 'chat') chats++;
      if (p.state === 'seated') sits++;
      if (p.state === 'wait') waits++;
      if (people.onRoad(p)) crossings++;
    }
    for (const q of [...roll, ...people.people.filter((p) => !p.off && (p.state === 'stroll' || p.state === 'wait'))]) {
      const last = at.get(q);
      if (!last || Math.hypot(q.x - last.x, q.z - last.z) > 1) at.set(q, { x: q.x, z: q.z, t });
      else if ('kind' in q) longest = Math.max(longest, t - last.t); else longestWalk = Math.max(longestWalk, t - last.t);
    }
    for (const p of people.people) if (!p.off && p.state !== 'stroll' && p.state !== 'wait') at.delete(p);
    for (const c of cars.cars) if (c.off) at.delete(c);
  }
  return { bad, longest, longestWalk, crossings: crossings * dt, chats: chats * dt, sits: sits * dt, waits: waits * dt, out: people.people.filter((p) => !p.off).length };
}

describe('an hour in the city', () => {
  it('keeps everybody moving, apart and where they belong', () => {
    const r = run(3600, () => 12, 11);
    expect(r.bad).toEqual([]);
    expect(r.longest).toBeLessThan(75);
    expect(r.longestWalk).toBeLessThan(60);
    expect(r.crossings).toBeGreaterThan(60);
    expect(r.chats).toBeGreaterThan(60);
    expect(r.sits).toBeGreaterThan(60);
  }, 120000);
  it.each([['Acorn Court', { x: -30, z: 520 }], ['River Walk', { x: 210, z: 170 }], ['Willow Lane', { x: -205, z: 70 }], ['the park', { x: 0, z: 440 }]])('goes just as well around %s', (_, from) => {
    const r = run(900, () => 12, 7, undefined, from);
    expect(r.bad).toEqual([]);
    expect(r.longest).toBeLessThan(75);
    expect(r.longestWalk).toBeLessThan(60);
    expect(r.out).toBeGreaterThan(20);
  }, 120000);
  it('minds a player who runs about in the road', () => {
    // Up and down the sidewalk, zigzag over the road, over the crosswalk, and round again.
    const path = (t: number): [number, number] => { const k = t % 60; return k < 20 ? [-104 + k * 3, Math.sin(k * 1.3) * 6.4] : k < 40 ? [-44 - (k - 20) * 3.1, -6.3] : [-106.5, -6.3 + Math.min(12.6, (k - 40) * 1.6)]; };
    const r = run(900, (t) => 8 + t / 60, 23, (t) => { const [a, b] = [path(t), path(t + 0.05)]; return { x: a[0], z: a[1], vx: (b[0] - a[0]) * 20, vz: (b[1] - a[1]) * 20 }; });
    expect(r.bad).toEqual([]);
    expect(r.longestWalk).toBeLessThan(60);
  }, 120000);
  it('thins out at night', () => {
    expect(busy(3)).toBeLessThan(0.2);
    expect(busy(13)).toBe(1);
    expect(run(400, () => 2, 5).out).toBeLessThan(8);
  }, 60000);
});

describe('what people say', () => {
  it('has plenty of short lines, none twice', () => {
    const all = Object.values(lines).flat();
    expect(all.length).toBeGreaterThanOrEqual(60);
    expect(new Set(all).size).toBe(all.length);
    for (const l of all) expect(l.length).toBeLessThan(62);
  });
});
