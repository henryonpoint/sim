import type { Zone } from '../model/city';
import type { LotDoc } from '../model/types';
import { facade } from '../world/facade';
import { drawLot, type Drawn } from './draw';

/** What the street needs to know of a lot it does not have open. */
export type Yard = Pick<LotDoc, 'size' | 'paths' | 'plants'>;

/**
 * A lot seen from outside, packed small: a city of them has to fit in a phone.
 * Triangles run from the largest to the smallest, so the first few are the
 * house as seen from far away, and more of them come in as it gets closer.
 */
export interface Outline {
  name: string;
  yard: Yard;
  position: Float32Array;
  normal: Int8Array;
  /** Red, green, blue, and the glow of a facade divided by `GLOW`. */
  color: Int16Array;
  solid: Float32Array;
  /** How many corners to draw to leave out nothing larger than each of `SIZES`. */
  upTo: number[];
}
export const GLOW = 4;
/** Square meters. */
export const SIZES = [0, 0.004, 0.008, 0.015, 0.03, 0.05, 0.08, 0.12, 0.18];

/** The same number always gives the same lot. Should one number not work out, the next in line does. */
export function drawn(zone: Zone, seed: number): Drawn {
  for (let k = 0; ; k++) try { return drawLot(zone, seed + k * 1000); } catch (e) { if (k > 2) throw e; console.warn(`Number ${seed} of ${zone} can not be drawn`, e); }
}

export function pack(position: ArrayLike<number>, normal: ArrayLike<number>, color: ArrayLike<number>, bySize = false): Pick<Outline, 'position' | 'normal' | 'color' | 'upTo'> {
  const n = position.length / 9;
  const order = Uint32Array.from({ length: n }, (_, i) => i);
  const size = new Float32Array(n);
  if (bySize) {
    for (let i = 0; i < n; i++) {
      const at = (k: number) => position[i * 9 + k]!;
      const [ax, ay, az, bx, by, bz] = [at(3) - at(0), at(4) - at(1), at(5) - at(2), at(6) - at(0), at(7) - at(1), at(8) - at(2)];
      size[i] = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
    }
    order.sort((a, b) => size[b]! - size[a]!);
  }
  const out = { position: new Float32Array(n * 9), normal: new Int8Array(n * 12), color: new Int16Array(n * 12), upTo: SIZES.map((s) => size.reduce((t, v) => t + (v >= s ? 3 : 0), 0)) };
  const small = (v: number, most: number) => Math.round(Math.max(-1, Math.min(1, v)) * most);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
    const [from, to] = [order[i]! * 3 + c, i * 3 + c];
    for (let k = 0; k < 3; k++) { out.position[to * 3 + k] = position[from * 3 + k]!; out.normal[to * 4 + k] = small(normal[from * 3 + k]!, 127); out.color[to * 4 + k] = small(color[from * 4 + k]!, 32767); }
    out.color[to * 4 + 3] = small(color[from * 4 + 3]! / GLOW, 32767);
  }
  return out;
}

export function outline(lot: LotDoc, name = lot.name): Outline {
  const f = facade(lot);
  return { name, yard: { size: lot.size, paths: lot.paths, plants: lot.plants }, solid: f.solid, ...pack(f.position, f.normal, f.color, true) };
}
export function outlineOf(zone: Zone, seed: number): Outline { const { lot, name } = drawn(zone, seed); return outline(lot, name); }
