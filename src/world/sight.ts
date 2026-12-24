import type { Link, RoomVolume } from '../build/building';
import { contains } from '../model/rooms';
import type { Vec2, Vec3 } from '../model/types';

export const OUTDOORS = -1;

/** A slice of directions around the eye: from `lo` counter-clockwise to `hi`. Null is all the way round. */
type Slice = [lo: number, hi: number] | null;
const TURN = Math.PI * 2;
const NEAR = 0.6;

/**
 * Which rooms can be seen from where. Looks out through every opening, and
 * through the openings beyond those, narrowing the view each time. Depends
 * only on where the eye is, so turning around never costs anything.
 */
export class Sight {
  private readonly doors = new Map<number, { link: Link; to: number; side: number }[]>();
  /** The two rooms each door joins. */
  readonly joins = new Map<string, [number, number]>();

  constructor(private readonly rooms: RoomVolume[], private readonly links: Link[]) {
    for (const link of links) {
      const y = link.y0 + 0.05;
      let ends: [number, number];
      if (link.stairs) ends = [this.roomAt([link.a[0], y, link.a[1]]), this.roomAt([link.a[0], link.y1 + 0.05, link.a[1]])];
      else {
        const [mx, mz] = [(link.a[0] + link.b[0]) / 2, (link.a[1] + link.b[1]) / 2];
        const l = Math.hypot(link.b[0] - link.a[0], link.b[1] - link.a[1]);
        const [nx, nz] = [-(link.b[1] - link.a[1]) / l, (link.b[0] - link.a[0]) / l];
        const k = link.thickness / 2 + 0.03;
        ends = [this.roomAt([mx + nx * k, y, mz + nz * k]), this.roomAt([mx - nx * k, y, mz - nz * k])];
      }
      if (link.door) this.joins.set(link.door, ends);
      // Stairs to a floor that is not set up show nothing, least of all the sky.
      if (ends[0] === ends[1] || (link.stairs && ends.includes(OUTDOORS))) continue;
      for (const [from, to, side] of [[ends[0], ends[1], 1], [ends[1], ends[0], -1]] as const) {
        const list = this.doors.get(from) ?? [];
        this.doors.set(from, list);
        list.push({ link, to, side });
      }
    }
  }

  roomAt([x, y, z]: Vec3): number {
    return this.rooms.findIndex((r) => y > r.min[1] - 0.15 && y < r.max[1] + 0.1 && contains(r.polygon, [x, z]) && !r.holes.some((h) => contains(h, [x, z])));
  }

  /** Every room in sight, with OUTDOORS among them when the outside can be seen. */
  from(eye: Vec3, open: (door: string) => boolean): Set<number> {
    const p: Vec2 = [eye[0], eye[2]];
    const seen = new Map<number, Slice[]>();
    let steps = 0;
    const covered = (room: number, s: Slice) => (seen.get(room) ?? []).some((o) => {
      if (!o) return true;
      if (!s) return false;
      const k = Math.round((o[0] + o[1] - s[0] - s[1]) / 2 / TURN) * TURN;
      return s[0] + k >= o[0] - 1e-6 && s[1] + k <= o[1] + 1e-6;
    });
    const look = (room: number, view: Slice): void => {
      if (covered(room, view) || steps++ > 4000) return;
      const list = seen.get(room) ?? [];
      seen.set(room, list);
      list.push(view);
      for (const { link, to, side } of this.doors.get(room) ?? []) {
        if (link.stairs) { look(to, null); continue; }
        if (link.door && !link.clear && !open(link.door)) continue;
        const { a, b } = link;
        const d: Vec2 = [b[0] - a[0], b[1] - a[1]];
        const l = Math.hypot(...d);
        const u: Vec2 = [p[0] - a[0], p[1] - a[1]];
        const off = ((d[0] * u[1] - d[1] * u[0]) / l) * side;
        const t = Math.max(0, Math.min(1, (u[0] * d[0] + u[1] * d[1]) / (l * l)));
        if (Math.hypot(u[0] - d[0] * t, u[1] - d[1] * t) < NEAR) { look(to, view); continue; }
        if (off < 0) continue;
        const from = Math.atan2(a[1] - p[1], a[0] - p[0]);
        let turn = Math.atan2(b[1] - p[1], b[0] - p[0]) - from;
        turn -= Math.round(turn / TURN) * TURN;
        let s: [number, number] = turn > 0 ? [from, from + turn] : [from + turn, from];
        if (view) {
          const k = Math.round((view[0] + view[1] - s[0] - s[1]) / 2 / TURN) * TURN;
          s = [Math.max(view[0], s[0] + k), Math.min(view[1], s[1] + k)];
          if (s[1] <= s[0]) continue;
        }
        look(to, s);
      }
    };
    const here = this.roomAt(eye);
    if (here >= 0) look(here, null);
    else {
      // Standing in a doorway belongs to both sides of it.
      const way = this.links.filter((k) => !k.stairs && eye[1] > k.y0 && eye[1] < k.y1 + 0.3 && this.gap(p, k) < k.thickness / 2 + 0.15);
      for (const [room, list] of this.doors) if (list.some((e) => way.includes(e.link))) look(room, null);
      if (!way.length || !seen.size) look(OUTDOORS, null);
    }
    if (steps > 4000) return new Set([OUTDOORS, ...this.rooms.keys()]);
    return new Set(seen.keys());
  }

  private gap(p: Vec2, { a, b }: Link): number {
    const d: Vec2 = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
    return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t);
  }

  /** These rooms and every room next to them, whether the doors between stand open or not. */
  near(rooms: Iterable<number>): Set<number> {
    const out = new Set<number>();
    for (const r of rooms) { if (r === OUTDOORS) continue; out.add(r); for (const { to } of this.doors.get(r) ?? []) if (to !== OUTDOORS) out.add(to); }
    return out;
  }

  /** A room and those its light can reach through two openings at most. */
  around(room: number, open: (door: string) => boolean): Set<number> {
    const out = new Set([room]);
    for (let hop = 0; hop < 2; hop++) for (const r of [...out]) {
      if (r === OUTDOORS) continue;
      for (const { link, to } of this.doors.get(r) ?? []) if (!link.door || link.clear || open(link.door)) out.add(to);
    }
    return out;
  }
}
