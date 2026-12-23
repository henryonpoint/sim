import type { Vec2 } from '../model/types';

/** One storey as light sees it: the outline of the building and the rooms inside it, in world coordinates. */
export interface MapLevel { y0: number; y1: number; outline: Vec2[][]; rooms: { id: number; polygon: Vec2[] }[] }

export interface RoomMap {
  width: number;
  height: number;
  layers: number;
  cell: number;
  origin: Vec2;
  /** Which room each spot belongs to; 0 is outdoors. */
  data: Uint8Array;
}

function fill(poly: Vec2[], m: Omit<RoomMap, 'data' | 'layers'>, set: (i: number) => void): void {
  const ys = poly.map((p) => p[1]);
  const j0 = Math.max(0, Math.floor((Math.min(...ys) - m.origin[1]) / m.cell - 0.5));
  const j1 = Math.min(m.height - 1, Math.ceil((Math.max(...ys) - m.origin[1]) / m.cell));
  for (let j = j0; j <= j1; j++) {
    const y = m.origin[1] + (j + 0.5) * m.cell;
    const xs: number[] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length]!;
      if (p[1] > y !== q[1] > y) xs.push(p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]));
    });
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil((xs[k]! - m.origin[0]) / m.cell - 0.5));
      const b = Math.min(m.width - 1, Math.floor((xs[k + 1]! - m.origin[0]) / m.cell - 0.5));
      for (let i = a; i <= b; i++) set(j * m.width + i);
    }
  }
}

/**
 * Draws every storey as a small picture of room numbers. Spots inside a wall
 * go to whichever side is nearer, so light changes hands in the middle of it.
 */
export function drawRoomMap(levels: MapLevel[], limit = 640): RoomMap {
  const all = levels.flatMap((l) => l.outline.flat());
  if (!all.length) return { width: 1, height: 1, layers: 1, cell: 1, origin: [0, 0], data: new Uint8Array(1) };
  const pad = 0.4;
  const x0 = Math.min(...all.map((p) => p[0])) - pad;
  const x1 = Math.max(...all.map((p) => p[0])) + pad;
  const y0 = Math.min(...all.map((p) => p[1])) - pad;
  const y1 = Math.max(...all.map((p) => p[1])) + pad;
  const cell = Math.max(0.03, Math.max(x1 - x0, y1 - y0) / limit);
  // Rounded up so small edits reuse the same texture.
  const width = Math.ceil((x1 - x0) / cell / 64) * 64;
  const height = Math.ceil((y1 - y0) / cell / 64) * 64;
  const m = { width, height, cell, origin: [x0, y0] as Vec2 };
  const size = width * height;
  const data = new Uint8Array(size * levels.length);
  const near = new Float32Array(size);
  levels.forEach((l, k) => {
    const out = data.subarray(k * size, (k + 1) * size);
    near.fill(0);
    for (const o of l.outline) fill(o, m, (i) => { near[i] = 1e9; });
    for (const r of l.rooms) fill(r.polygon, m, (i) => { near[i] = 0; out[i] = r.id; });
    const relax = (i: number, from: number, d: number) => { if (near[from]! + d < near[i]!) { near[i] = near[from]! + d; out[i] = out[from]!; } };
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const c = j * width + i;
      if (near[c] === 0) continue;
      if (i > 0) relax(c, c - 1, 1);
      if (j > 0) { relax(c, c - width, 1); if (i > 0) relax(c, c - width - 1, 1.414); if (i < width - 1) relax(c, c - width + 1, 1.414); }
    }
    for (let j = height - 1; j >= 0; j--) for (let i = width - 1; i >= 0; i--) {
      const c = j * width + i;
      if (near[c] === 0) continue;
      if (i < width - 1) relax(c, c + 1, 1);
      if (j < height - 1) { relax(c, c + width, 1); if (i < width - 1) relax(c, c + width + 1, 1.414); if (i > 0) relax(c, c + width - 1, 1.414); }
    }
  });
  return { ...m, layers: levels.length, data };
}
