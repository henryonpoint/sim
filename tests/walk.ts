import { ITEMS, middle } from '../src/catalog/items';
import { isOpen, spaces } from '../src/model/outdoors';
import { contains } from '../src/model/rooms';
import type { Building, Level, LotDoc, Vec2 } from '../src/model/types';

/** Where a person fits on a floor, worked out from the document alone, and ways through it. */
const CELL = 0.1;
const BODY = 0.25;
interface Block { at: Vec2; turn: number; half: Vec2 }

function blocks(b: Building, i: number): Block[] {
  const l: Level = b.levels[i]!;
  const out: Block[] = [];
  for (const w of Object.values(l.walls)) {
    if (w.type === 'open') continue;
    const [p, q] = [l.nodes[w.a]!, l.nodes[w.b]!];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const turn = -Math.atan2(q[1] - p[1], q[0] - p[0]);
    const doors = w.openings.filter((o) => o.kind !== 'window').sort((x, y) => x.offset - y.offset);
    let from = 0;
    const solid = (a: number, z: number) => { if (z - a > 0.01) out.push({ at: [p[0] + ((q[0] - p[0]) * (a + z)) / 2 / len, p[1] + ((q[1] - p[1]) * (a + z)) / 2 / len], turn, half: [(z - a) / 2, isOpen(w) ? 0.05 : w.thickness / 2] }); };
    for (const o of doors) { solid(from, o.offset); from = o.offset + o.width; }
    solid(from, len);
  }
  for (const o of Object.values(l.objects)) {
    const s = ITEMS[o.item]!;
    if ((s.mount ?? 'floor') !== 'floor' || o.position[1] > 1.2) continue;
    const box = (c: Vec2, size: Vec2) => { const [n, m] = [Math.cos(o.rotation), Math.sin(o.rotation)]; out.push({ at: [o.position[0] + c[0] * n + c[1] * m, o.position[2] - c[0] * m + c[1] * n], turn: o.rotation, half: [size[0] / 2, size[1] / 2] }); };
    const m = middle(o.item);
    if (s.solid) box([m[0], m[2]], [s.size[0]!, s.size[2]!]);
    for (const [x, , z, w, , d] of s.blocks ?? []) box([x!, z!], [w!, d!]);
  }
  for (const s of [...Object.values(l.stairs ?? {}), ...Object.values(b.levels[i - 1]?.stairs ?? {})]) out.push({ at: s.position, turn: s.rotation, half: [s.width / 2, s.run / 2] });
  return out;
}

export interface Floor { free: (p: Vec2) => boolean; route: (a: Vec2, z: Vec2) => Vec2[] | null; reach: (a: Vec2) => (p: Vec2) => boolean }
export function floorOf(b: Building, i: number, half: Vec2 = [20, 23]): Floor {
  const [nx, nz] = [Math.round((half[0] * 2) / CELL), Math.round((half[1] * 2) / CELL)];
  const full = new Uint8Array(nx * nz);
  const spot = (k: number): Vec2 => [((k % nx) + 0.5) * CELL - half[0], (Math.floor(k / nx) + 0.5) * CELL - half[1]];
  const cell = (p: Vec2) => Math.floor((p[0] + half[0]) / CELL) + Math.floor((p[1] + half[1]) / CELL) * nx;
  for (const { at, turn, half: h } of blocks(b, i)) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const r = Math.hypot(h[0], h[1]) + BODY;
    for (let z = Math.floor((at[1] - r + half[1]) / CELL); z <= (at[1] + r + half[1]) / CELL; z++) for (let x = Math.floor((at[0] - r + half[0]) / CELL); x <= (at[0] + r + half[0]) / CELL; x++) {
      if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
      const [dx, dz] = [(x + 0.5) * CELL - half[0] - at[0], (z + 0.5) * CELL - half[1] - at[1]];
      const [u, v] = [Math.abs(dx * c - dz * s) - h[0], Math.abs(dx * s + dz * c) - h[1]];
      if (Math.hypot(Math.max(0, u), Math.max(0, v)) < BODY) full[x + z * nx] = 1;
    }
  }
  const flood = (a: Vec2): Int32Array => {
    const back = new Int32Array(nx * nz).fill(-1);
    const list = [cell(a)];
    back[list[0]!] = list[0]!;
    for (let n = 0; n < list.length; n++) for (const step of [1, -1, nx, -nx]) { const k = list[n]! + step; if (k < 0 || k >= full.length || back[k] !== -1 || full[k] || Math.abs((k % nx) - (list[n]! % nx)) > 1) continue; back[k] = list[n]!; list.push(k); }
    return back;
  };
  const clear = (p: Vec2, q: Vec2) => { const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.05); for (let t = 0; t <= n; t++) if (full[cell([p[0] + ((q[0] - p[0]) * t) / n, p[1] + ((q[1] - p[1]) * t) / n])]) return false; return true; };
  return {
    free: (p) => !full[cell(p)],
    reach: (a) => { const back = flood(a); return (p) => back[cell(p)] !== -1; },
    route: (a, z) => {
      const back = flood(a);
      if (back[cell(z)] === -1) return null;
      const all: Vec2[] = [];
      for (let k = cell(z); back[k] !== k; k = back[k]!) all.unshift(spot(k));
      // Straight lines where nothing is in the way.
      const out: Vec2[] = [];
      for (let from = a, n = 0; n < all.length;) { let m = all.length - 1; while (m > n && !clear(from, all[m]!)) m--; from = all[m]!; out.push(from); n = m + 1; }
      return out;
    },
  };
}
/** Foot and head of a flight, just clear of it. */
export function ends(s: { position: Vec2; rotation: number; run: number }, clear = 0.42): [Vec2, Vec2] {
  const d: Vec2 = [Math.sin(s.rotation), Math.cos(s.rotation)];
  const at = (k: number): Vec2 => [s.position[0] + d[0] * k, s.position[1] + d[1] * k];
  return [at(s.run / 2 + clear), at(-s.run / 2 - clear)];
}

/** Rooms, stairs and things to use that nobody can get to from the sidewalk. */
export function reachAll(lot: LotDoc): string[] {
  const b = lot.buildings[0]!;
  const lost: string[] = [];
  let starts: Vec2[] = [[0, 22.6]];
  b.levels.forEach((l, i) => {
    const f = floorOf(b, i);
    const to = starts.map((p) => f.reach(p));
    const got = (p: Vec2) => to.some((r) => r(p));
    const s = spaces(l);
    s.rooms.forEach((r, k) => {
      if (s.outdoor[k]) return;
      const xs = r.polygon.map((p) => p[0]);
      const zs = r.polygon.map((p) => p[1]);
      let free = 0;
      for (let x = Math.min(...xs); x < Math.max(...xs); x += 0.1) for (let z = Math.min(...zs); z < Math.max(...zs); z += 0.1) if (contains(r.polygon, [x, z]) && f.free([x, z]) && got([x, z])) free += 0.01;
      if (free < 0.7) lost.push(`floor ${i}: ${l.rooms.find((q) => contains(r.polygon, q.anchor))?.name} (${free.toFixed(1)} m2)`);
    });
    for (const o of Object.values(l.objects)) if (ITEMS[o.item]!.deed) {
      // Somewhere within an arm's length in front of it.
      const n: Vec2 = [Math.sin(o.rotation), Math.cos(o.rotation)];
      if (![0.1, 0.8, 1, 1.2, 1.4, 1.6, 2.2].some((d) => [-0.4, 0, 0.4].some((e) => got([o.position[0] + n[0] * d + n[1] * e, o.position[2] + n[1] * d - n[0] * e])))) lost.push(`floor ${i}: ${o.item} at ${o.position}`);
    }
    starts = [];
    for (const [id, st] of Object.entries(l.stairs ?? {})) { const [foot, head] = ends(st); if (got(foot)) starts.push(head); else lost.push(`floor ${i}: stairs ${id}`); }
  });
  return lost;
}
