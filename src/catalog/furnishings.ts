import type { BufferGeometry } from 'three/webgpu';
import type { Engine } from '../engine/engine';
import type { Usable } from '../live/things';
import type { LotDoc } from '../model/types';
import type { Bus } from '../sim/bus';

export class Furnishings {
  readonly usables: Usable[] = [];
  constructor(readonly engine: Engine, readonly bus: Bus) {}
  async load(_lot: LotDoc, _progress: (f: number) => void): Promise<void> {}
  colliders(): BufferGeometry[] { return []; }
  setLamps(_on: boolean): void {}
  tick(_dt: number): boolean { return false; }
}
