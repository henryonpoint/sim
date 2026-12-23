import { Matrix4, Ray, Vector3 } from 'three/webgpu';
import type { MovingBox } from './player';

/**
 * Something that can be used. The player calls `use` today; a neighbor could
 * call exactly the same thing later.
 */
export interface Usable {
  id: string;
  /** Where to look to use it. */
  box: MovingBox;
  reach: number;
  prompt(): string;
  use(actor: string): void;
}

/** A value that eases toward where it was told to go: a door angle, a dimmer. */
export class Eased {
  value: number;
  target: number;
  constructor(start: number, readonly seconds: number) {
    this.value = this.target = start;
  }
  get moving(): boolean {
    return this.value !== this.target;
  }
  tick(dt: number): boolean {
    if (!this.moving) return false;
    const step = dt / this.seconds;
    const d = this.target - this.value;
    this.value = Math.abs(d) <= step ? this.target : this.value + Math.sign(d) * step;
    return true;
  }
  get smooth(): number {
    return this.value * this.value * (3 - 2 * this.value);
  }
}

const _m = new Matrix4();
/** Distance along the ray to a box, or null. */
export function hitBox(ray: Ray, b: MovingBox, grow = 0): number | null {
  const local = ray.clone().applyMatrix4(_m.copy(b.matrix).invert());
  let near = -Infinity;
  let far = Infinity;
  for (const [k, axis] of (['x', 'y', 'z'] as const).entries()) {
    const o = local.origin[axis] - b.center[k]!;
    const d = local.direction[axis];
    const h = b.size[k]! / 2 + grow;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(o) > h) return null;
      continue;
    }
    const a = (-h - o) / d;
    const c = (h - o) / d;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
  }
  return near > far || far < 0 ? null : Math.max(0, near);
}

export const vec = (a: readonly [number, number, number]) => new Vector3(...a);
