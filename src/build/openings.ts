import { Matrix4 } from 'three/webgpu';
import type { Finish, Opening } from '../model/types';
import { BOARD, CASING } from './profiles';
import { MeshSink } from './sink';
import { box, lathe, sweep } from './solids';

/**
 * Openings are built in a frame standing at the lower near corner of the hole:
 * X along the wall, Y up, Z toward the inside of the building. Zero depth is mid-wall.
 */
const fallback: Finish = { material: 'trim-paint', color: '#efece4' };
const BRASS: Finish = { material: 'brass' };
export const GLASS: Finish = { material: 'glass' };

const pick = (o: Opening, slot: string, or: string | null = null): Finish =>
  o.finishes[slot] ?? (or ? o.finishes[or] : undefined) ?? fallback;

/** One moving part: geometry in its own frame, hung at a pivot. */
export interface MovingPart {
  id: string;
  sink: MeshSink;
  /** Seals the leaf and its gaps against light. Only casts shadows. */
  blocker: MeshSink;
  matrix: Matrix4;
  /** Radians at fully open. */
  openAngle: number;
  size: [number, number, number];
  /** Box center in the part's own frame. */
  center: [number, number, number];
}

function sash(s: MeshSink, f: Finish, x: number, y: number, w: number, h: number, z: number, grid: [number, number], bottom: number, top: number): void {
  const stile = 0.045;
  const t = 0.036;
  box(s, f, [x + stile / 2, y + h / 2, z], [stile, h, t], 0.0025, 1);
  box(s, f, [x + w - stile / 2, y + h / 2, z], [stile, h, t], 0.0025, 1);
  box(s, f, [x + w / 2, y + bottom / 2, z], [w - 2 * stile, bottom, t], 0.0025, 0);
  box(s, f, [x + w / 2, y + h - top / 2, z], [w - 2 * stile, top, t], 0.0025, 0);
  const gx0 = x + stile;
  const gx1 = x + w - stile;
  const gy0 = y + bottom;
  const gy1 = y + h - top;
  // Glazing bead: a thin step so glass sits inside the wood rather than flush with it.
  for (const side of [1, -1]) {
    const bz = z + side * 0.0095;
    box(s, f, [gx0 + 0.004, (gy0 + gy1) / 2, bz], [0.008, gy1 - gy0, 0.009], 0.002, 1);
    box(s, f, [gx1 - 0.004, (gy0 + gy1) / 2, bz], [0.008, gy1 - gy0, 0.009], 0.002, 1);
    box(s, f, [(gx0 + gx1) / 2, gy0 + 0.004, bz], [gx1 - gx0, 0.008, 0.009], 0.002, 0);
    box(s, f, [(gx0 + gx1) / 2, gy1 - 0.004, bz], [gx1 - gx0, 0.008, 0.009], 0.002, 0);
  }
  for (let i = 1; i < grid[0]; i++) box(s, f, [gx0 + ((gx1 - gx0) * i) / grid[0], (gy0 + gy1) / 2, z], [0.021, gy1 - gy0, 0.03], 0.004, 1);
  for (let j = 1; j < grid[1]; j++) box(s, f, [(gx0 + gx1) / 2, gy0 + ((gy1 - gy0) * j) / grid[1], z], [gx1 - gx0, 0.021, 0.0296], 0.004, 0);
  s.quad(GLASS, [[gx0, gy0, z], [gx1, gy0, z], [gx1, gy1, z], [gx0, gy1, z]], [0, 0, 1],
    [[gx0, gy0], [gx1, gy0], [gx1, gy1], [gx0, gy1]]);
}

export function buildWindow(s: MeshSink, o: Opening, thickness: number, between = false): void {
  const { width: w, height: h } = o;
  const frame = pick(o, 'frame');
  const trim = pick(o, 'trim', 'frame');
  const outer = pick(o, 'exterior', 'frame');
  const T = thickness / 2;
  const j = 0.02;
  // Jamb liner through the full depth of the wall.
  box(s, frame, [j / 2, h / 2, 0], [j, h, thickness], 0.001, 1);
  box(s, frame, [w - j / 2, h / 2, 0], [j, h, thickness], 0.001, 1);
  box(s, frame, [w / 2, h - j / 2, 0], [w - 2 * j, j, thickness], 0.001, 0);
  box(s, outer, [w / 2, 0.012, -T / 2], [w - 2 * j, 0.034, thickness / 2], 0.002, 0);

  const cw = w - 2 * j;
  const mid = h * 0.5;
  const grid = o.grid ?? [1, 1];
  const zu = -T + 0.05;
  const zl = zu + 0.039;
  if (o.style === 'picture') {
    sash(s, frame, j, 0.029, cw, h - j - 0.029, zl, grid, 0.05, 0.05);
  } else if (o.style === 'casement') {
    const n = Math.max(1, Math.round(cw / 0.75));
    for (let i = 0; i < n; i++) {
      sash(s, frame, j + (cw * i) / n, 0.029, cw / n, h - j - 0.029, zl, grid, 0.05, 0.05);
      // Crank handle.
      box(s, BRASS, [j + (cw * (i + 0.5)) / n, 0.05, zl + 0.026], [0.05, 0.022, 0.02], 0.004, 0);
    }
  } else {
    sash(s, frame, j, mid - 0.019, cw, h - j - mid + 0.019, zu, grid, 0.036, 0.045);
    sash(s, frame, j, 0.029, cw, mid - 0.029 + 0.019, zl, grid, 0.07, 0.036);
    // Sash lock and lifts.
    box(s, BRASS, [w / 2, mid + 0.024, zl], [0.052, 0.01, 0.022], 0.003, 0);
    box(s, BRASS, [w / 2 + 0.012, mid + 0.033, zl + 0.002], [0.036, 0.01, 0.01], 0.003, 0);
    for (const k of [0.28, 0.72]) box(s, BRASS, [j + cw * k, 0.066, zl + 0.024], [0.07, 0.014, 0.014], 0.004, 0);
  }
  // Stops that hold the lower sash.
  for (const x of [j + 0.006, w - j - 0.006]) box(s, frame, [x, h / 2, zl + 0.027], [0.012, h - j, 0.014], 0.003, 1);
  box(s, frame, [w / 2, h - j - 0.006, zl + 0.027], [cw, 0.012, 0.014], 0.003, 0);

  // Inside: stool, apron, casing.
  const stool0 = zl + 0.019;
  const stool1 = T + 0.045;
  box(s, trim, [w / 2, 0.0145, (stool0 + T) / 2], [cw, 0.027, T - stool0], 0.001, 0);
  box(s, trim, [w / 2, 0.0145, (T + stool1) / 2], [w + 0.24, 0.027, stool1 - T], 0.007, 0);
  box(s, trim, [w / 2, -0.036, T + 0.008], [w + 0.18, 0.074, 0.016], 0.004, 0);
  sweep(s, trim, CASING, [[w, 0.028, T], [w, h, T], [0, h, T], [0, 0.028, T]], [0, 0, 1]);

  // Outside: board trim, drip cap, projecting sill.
  const back = new Matrix4().makeRotationY(Math.PI).setPosition(w, 0, 0);
  s.within(back, () => {
    if (between) return sweep(s, trim, CASING, [[w, 0, T], [w, h, T], [0, h, T], [0, 0, T]], [0, 0, 1], true);
    sweep(s, outer, BOARD, [[w, -0.005, T], [w, h, T], [0, h, T], [0, -0.005, T]], [0, 0, 1]);
    box(s, outer, [w / 2, h + 0.115, T + 0.022], [w + 0.26, 0.022, 0.044], 0.003, 0);
    box(s, outer, [w / 2, -0.012, T + 0.018], [w + 0.25, 0.042, 0.075], 0.004, 0);
  });
}

function hardware(s: MeshSink, x: number, y: number, z: number, side: 1 | -1): void {
  const m = new Matrix4().makeRotationX((Math.PI / 2) * side).setPosition(x, y, z);
  s.within(m, () => {
    lathe(s, BRASS, [[0, 0.007], [0.0, 0.007], [0.026, 0.0065], [0.031, 0.004], [0.032, 0]].reverse() as [number, number][], [0, 0, 0], 36);
    lathe(s, BRASS, [[0.011, 0.005], [0.0095, 0.02], [0.012, 0.03], [0.022, 0.036], [0.0275, 0.045], [0.0275, 0.053], [0.022, 0.061], [0.011, 0.065], [0, 0.066]], [0, 0, 0], 36);
  });
  const d = new Matrix4().makeRotationX((Math.PI / 2) * side).setPosition(x, y + 0.14, z);
  s.within(d, () => lathe(s, BRASS, [[0.029, 0], [0.028, 0.008], [0.024, 0.012], [0, 0.012]], [0, 0, 0], 36));
}

/** Trim on both faces of a doorway. Between rooms both sides are dressed as indoors. */
function surround(s: MeshSink, o: Opening, T: number, between: boolean): void {
  const { width: w, height: h } = o;
  const trim = pick(o, 'trim', 'frame');
  const outer = pick(o, 'exterior', 'frame');
  sweep(s, trim, CASING, [[w, 0, T], [w, h, T], [0, h, T], [0, 0, T]], [0, 0, 1]);
  s.within(new Matrix4().makeRotationY(Math.PI).setPosition(w, 0, 0), () => {
    if (between) return sweep(s, trim, CASING, [[w, 0, T], [w, h, T], [0, h, T], [0, 0, T]], [0, 0, 1]);
    sweep(s, outer, BOARD, [[w, 0, T], [w, h, T], [0, h, T], [0, 0, T]], [0, 0, 1]);
    box(s, outer, [w / 2, h + 0.115, T + 0.022], [w + 0.26, 0.022, 0.044], 0.003, 0);
  });
}

/** An open doorway: lined and trimmed, nothing hung in it. */
export function buildArch(s: MeshSink, o: Opening, thickness: number, between: boolean): void {
  const { width: w, height: h } = o;
  const frame = pick(o, 'frame');
  const j = 0.022;
  box(s, frame, [j / 2, h / 2, 0], [j, h, thickness], 0.001, 1);
  box(s, frame, [w - j / 2, h / 2, 0], [j, h, thickness], 0.001, 1);
  box(s, frame, [w / 2, h - j / 2, 0], [w - 2 * j, j, thickness], 0.001, 0);
  box(s, o.finishes.threshold ?? { material: 'oak-solid' }, [w / 2, 0.003, 0], [w - 2 * j, 0.008, thickness + 0.02], 0.002, 0);
  surround(s, o, thickness / 2, between);
}

/** Frame and trim go in `s`; each leaf comes back as a moving part so it can swing. Wide doors get two. */
export function buildDoor(s: MeshSink, o: Opening, thickness: number, place: Matrix4, between = false): MovingPart[] {
  const { width: w, height: h } = o;
  const frame = pick(o, 'frame');
  const T = thickness / 2;
  const j = 0.022;
  const t = 0.045;
  box(s, frame, [j / 2, h / 2, 0], [j, h, thickness], 0.001, 1);
  box(s, frame, [w - j / 2, h / 2, 0], [j, h, thickness], 0.001, 1);
  box(s, frame, [w / 2, h - j / 2, 0], [w - 2 * j, j, thickness], 0.001, 0);
  const zStop = T - t - 0.004 - 0.02;
  box(s, frame, [j + 0.006, h / 2, zStop], [0.012, h - j, 0.036], 0.002, 1);
  box(s, frame, [w - j - 0.006, h / 2, zStop], [0.012, h - j, 0.036], 0.002, 1);
  box(s, frame, [w / 2, h - j - 0.006, zStop], [w - 2 * j, 0.012, 0.036], 0.002, 0);
  box(s, o.finishes.threshold ?? { material: 'oak-solid' }, [w / 2, between ? 0.003 : 0.007, 0], [w - 2 * j, between ? 0.008 : 0.022, thickness + 0.03], between ? 0.002 : 0.006, 0);
  surround(s, o, T, between);
  const two = w > 1.3;
  const clear = w - 2 * j - 0.006;
  const lw = two ? clear / 2 - 0.0015 : clear;
  const sides = two ? [true, false] : [o.hinge !== 'end'];
  return sides.map((atStart, i) => {
    const { sink, blocker } = leafFor(o, lw, h - j - 0.022, t, atStart);
    const hingeX = atStart ? j + 0.003 : w - j - 0.003;
    return {
      id: i ? `${o.id}~2` : o.id,
      sink,
      blocker,
      matrix: place.clone().multiply(new Matrix4().makeTranslation(hingeX, 0.018, T - t / 2 - 0.002)),
      // Doors swing into the room (toward +Z).
      openAngle: atStart ? -1.9 : 1.9,
      size: [lw, h - j - 0.022, t],
      center: [(atStart ? 1 : -1) * (lw / 2), (h - j - 0.022) / 2, 0],
    } satisfies MovingPart;
  });
}

function leafFor(o: Opening, lw: number, lh: number, t: number, atStart: boolean): { sink: MeshSink; blocker: MeshSink } {
  const leaf = pick(o, 'leaf', 'frame');
  const p = new MeshSink();
  const sx = atStart ? 1 : -1;
  const X = (x: number) => sx * x;
  const board = (x0: number, x1: number, y0: number, y1: number, grain: 0 | 1, th = t, r = 0.003) =>
    box(p, leaf, [X((x0 + x1) / 2), (y0 + y1) / 2, 0], [x1 - x0, y1 - y0, th], r, grain);
  const pane = (x0: number, x1: number, y0: number, y1: number) => {
    const [l, r] = X(x0) < X(x1) ? [X(x0), X(x1)] : [X(x1), X(x0)];
    p.quad(GLASS, [[l, y0, 0], [r, y0, 0], [r, y1, 0], [l, y1, 0]], [0, 0, 1], [[l, 0], [r, 0], [r, 1], [l, 1]]);
  };
  /** A recessed panel with raised molding, on both faces. */
  const panel = (a: number, b: number, y0: number, y1: number) => {
    board(a, b, y0, y1, 1, 0.018, 0);
    for (const side of [1, -1]) {
      const q = new Matrix4();
      if (side < 0) q.makeRotationY(Math.PI);
      p.within(q, () => {
        const l = Math.min(X(a) * side, X(b) * side);
        const r = Math.max(X(a) * side, X(b) * side);
        sweep(p, leaf, [[0, 0.0215], [-0.004, 0.0215], [-0.011, 0.017], [-0.018, 0.0125], [-0.02, 0.009]],
          [[r, y0, 0], [r, y1, 0], [l, y1, 0], [l, y0, 0]], [0, 0, 1], true);
      });
    }
  };
  const st = Math.min(0.118, lw * 0.17);
  const blocker = new MeshSink();
  const seal: Finish = { material: 'collider' };
  const block = (x0: number, x1: number, y0: number, y1: number) => box(blocker, seal, [X((x0 + x1) / 2), (y0 + y1) / 2, 0], [x1 - x0, y1 - y0, 0.02], 0);
  const glazed = (y0: number, y1: number) => { block(-0.02, lw + 0.02, -0.03, y0); block(-0.02, lw + 0.02, y1, lh + 0.02); block(-0.02, st + 0.004, y0, y1); block(lw - st - 0.004, lw + 0.02, y0, y1); };

  if (o.style === 'flush') {
    board(0, lw, 0, lh, 1);
    block(-0.02, lw + 0.02, -0.03, lh + 0.02);
  } else if (o.style === 'glass') {
    board(0, st, 0, lh, 1);
    board(lw - st, lw, 0, lh, 1);
    board(st, lw - st, lh - 0.118, lh, 0);
    board(st, lw - st, 0, 0.235, 0);
    const [nx, ny] = o.grid ?? [2, 5];
    const [x0, x1, y0, y1] = [st, lw - st, 0.235, lh - 0.118];
    for (let i = 1; i < nx; i++) box(p, leaf, [X(x0 + ((x1 - x0) * i) / nx), (y0 + y1) / 2, 0], [0.024, y1 - y0, 0.034], 0.005, 1);
    for (let i = 1; i < ny; i++) box(p, leaf, [X(lw / 2), y0 + ((y1 - y0) * i) / ny, 0], [x1 - x0, 0.024, 0.0336], 0.005, 0);
    pane(x0, x1, y0, y1);
    glazed(y0, y1);
  } else if (o.style === 'panel') {
    board(0, st, 0, lh, 1);
    board(lw - st, lw, 0, lh, 1);
    board(st, lw - st, lh - 0.118, lh, 0);
    board(st, lw - st, 0.84, 0.98, 0);
    board(st, lw - st, 0, 0.235, 0);
    panel(st, lw - st, 0.98, lh - 0.118);
    panel(st, lw - st, 0.235, 0.84);
    block(-0.02, lw + 0.02, -0.03, lh + 0.02);
  } else {
    const lites = lh - 0.118 - 0.46;
    board(0, st, 0, lh, 1);
    board(lw - st, lw, 0, lh, 1);
    board(st, lw - st, lh - 0.118, lh, 0);
    board(st, lw - st, lites - 0.15, lites, 0);
    board(st, lw - st, 0, 0.235, 0);
    const n = 3;
    const m = 0.045;
    const each = (lw - 2 * st - (n - 1) * m) / n;
    for (let i = 0; i < n; i++) {
      const x0 = st + i * (each + m);
      if (i < n - 1) board(x0 + each, x0 + each + m, lites, lh - 0.118, 1);
      pane(x0, x0 + each, lites, lh - 0.118);
    }
    board(lw / 2 - 0.05, lw / 2 + 0.05, 0.235, lites - 0.15, 1);
    panel(st, lw / 2 - 0.05, 0.235, lites - 0.15);
    panel(lw / 2 + 0.05, lw - st, 0.235, lites - 0.15);
    // Outside shelf under the glass.
    box(p, leaf, [X(lw / 2), lites - 0.022, -t / 2 - 0.016], [lw - 0.12, 0.03, 0.034], 0.004, 0);
    glazed(lites, lh - 0.118);
  }
  hardware(p, X(lw - 0.062), 0.94, t / 2, 1);
  hardware(p, X(lw - 0.062), 0.94, -t / 2, -1);
  for (const y of [0.2, lh / 2, lh - 0.2]) p.within(new Matrix4().setPosition(X(-0.002), y, t / 2 + 0.003), () => lathe(p, BRASS, [[0, -0.048], [0.0065, -0.048], [0.0065, 0.048], [0, 0.048]], [0, 0, 0], 14));
  return { sink: p, blocker };
}
