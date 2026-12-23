import emptyLot from '../src/content/empty-lot.json';
import { addLevel, addOpening, addRoom, editLevel, project, wallLength } from '../src/edit/plan';
import { loadLot } from '../src/model/lot';
import { detectRooms } from '../src/model/rooms';
import type { LotDoc, Vec2 } from '../src/model/types';

const WINDOW = { kind: 'window' as const, style: 'double-hung', width: 1.1, height: 1.5, sill: 0.8, finishes: { frame: { material: 'trim-paint', color: '#efece4' } } };
const DOOR = { kind: 'door' as const, style: 'panel', width: 0.81, height: 2.05, sill: 0, finishes: { leaf: { material: 'trim-paint', color: '#efece4' }, frame: { material: 'trim-paint', color: '#efece4' } } };

/** A very large house for stress checks: `cols` by `rows` rooms on every floor, a window and a door each, two lamps a room. */
export function mansion(cols = 6, rows = 3, floors = 3, size = 4.5): LotDoc {
  const lot = structuredClone(loadLot(emptyLot));
  const b = lot.buildings[0]!;
  const [w, d] = [cols * size, rows * size];
  for (let f = 0; f < floors; f++) {
    if (f) addLevel(b, false);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const at: Vec2 = [i * size - w / 2, j * size - d / 2];
      editLevel(b, f, (l) => addRoom(l, at, [at[0] + size, at[1] + size]));
    }
    editLevel(b, f, (l) => {
      const rooms = detectRooms(l);
      const inside = new Set(rooms.flatMap((r) => r.edges).map((e) => e.wall + e.side));
      for (const [id, wall] of Object.entries(l.walls)) {
        const shared = inside.has(`${id}left`) && inside.has(`${id}right`);
        // Walls that run past several rooms get one opening for each.
        const n = Math.round(wallLength(l, wall) / size);
        for (let k = 0; k < n; k++) addOpening(l, id, (k + 0.5) * size, structuredClone(shared ? DOOR : WINDOW));
      }
      rooms.forEach((r, i) => {
        l.objects[`lamp-${f}-${i}-a`] = { item: 'lamp-floor', position: [r.center[0] - 1.6, 0, r.center[1] - 1.6], rotation: 0 };
        l.objects[`lamp-${f}-${i}-b`] = { item: 'lamp-floor', position: [r.center[0] + 1.6, 0, r.center[1] + 1.6], rotation: 0 };
        l.objects[`sofa-${f}-${i}`] = { item: 'sofa', position: [r.center[0], 0, r.center[1] - 1.7], rotation: 0 };
      });
    });
    const front = b.levels[f]!;
    if (!f) for (const [id, wall] of Object.entries(front.walls)) {
      const p = project(front, wall, [0.5 * size * (cols % 2 ? 0 : 1), d / 2]);
      if (p.off < 0.05) { front.walls[id]!.openings = wall.openings.filter((o) => Math.abs(o.offset + o.width / 2 - p.along) > 1); addOpening(front, id, p.along, { ...structuredClone(DOOR), style: 'craftsman', width: 0.95 }); break; }
    }
  }
  return lot;
}
