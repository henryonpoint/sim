import { Matrix4 } from 'three/webgpu';
import { MeshSink } from '../build/sink';
import { box, lathe } from '../build/solids';
import type { Finish } from '../model/types';

type Params = Record<string, number>;
const BRASS: Finish = { material: 'brass', color: '#8f7447' };
const PLATE: Finish = { material: 'plastic', color: '#efece4' };
const DARK: Finish = { material: 'plastic', color: '#2b2926' };

/** Small parts made to measure. Backs sit on the wall at z = 0 and face +Z. */
export const BUILDERS: Record<string, (p: Params, f: Record<string, Finish>) => MeshSink> = {
  rod(p, f) {
    const s = new MeshSink();
    const w = p.width ?? 1.4;
    const m = f.metal ?? BRASS;
    const sideways = new Matrix4().makeTranslation(-w / 2, 0, 0).multiply(new Matrix4().makeRotationZ(-Math.PI / 2));
    s.within(sideways, () => lathe(s, m, [[0.0001, -0.052], [0.012, -0.05], [0.0195, -0.036], [0.0185, -0.02], [0.012, -0.008], [0.0095, -0.002], [0.0095, w + 0.002], [0.012, w + 0.008], [0.0185, w + 0.02], [0.0195, w + 0.036], [0.012, w + 0.05], [0.0001, w + 0.052]], [0, 0, 0], 20));
    for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) {
      box(s, m, [x, -0.004, -0.045], [0.009, 0.012, 0.09], 0.002, 2);
      box(s, m, [x, -0.004, -0.0965], [0.03, 0.062, 0.006], 0.002, 1);
    }
    return s;
  },
  switch() {
    const s = new MeshSink();
    box(s, PLATE, [0, 0, 0.0028], [0.07, 0.115, 0.0056], 0.0018, 1);
    box(s, PLATE, [0, 0, 0.0066], [0.033, 0.066, 0.0036], 0.0012, 1);
    box(s, DARK, [0, 0.0338, 0.0056], [0.034, 0.0009, 0.0006], 0, 0);
    box(s, DARK, [0, -0.0338, 0.0056], [0.034, 0.0009, 0.0006], 0, 0);
    return s;
  },
  outlet() {
    const s = new MeshSink();
    box(s, PLATE, [0, 0, 0.0028], [0.07, 0.115, 0.0056], 0.0018, 1);
    for (const y of [0.0195, -0.0195]) {
      box(s, PLATE, [0, y, 0.006], [0.034, 0.0285, 0.0022], 0.001, 1);
      box(s, DARK, [-0.0062, y + 0.003, 0.0072], [0.0019, 0.0085, 0.0004], 0, 1);
      box(s, DARK, [0.0062, y + 0.003, 0.0072], [0.0019, 0.007, 0.0004], 0, 1);
      box(s, DARK, [0, y - 0.0075, 0.0072], [0.0046, 0.0046, 0.0004], 0, 1);
    }
    return s;
  },
  vent() {
    const s = new MeshSink();
    const m: Finish = { material: 'brass', color: '#6d5a3c', roughness: 0.5 };
    for (const [x, z, w, d] of [[0, 0.052, 0.3, 0.016], [0, -0.052, 0.3, 0.016], [0.142, 0, 0.016, 0.088], [-0.142, 0, 0.016, 0.088]] as const) box(s, m, [x, 0.003, z], [w, 0.006, d], 0.001, 0);
    box(s, DARK, [0, 0.0004, 0], [0.27, 0.0006, 0.09], 0, 0);
    for (let i = -13; i <= 13; i++) box(s, m, [i * 0.0098, 0.0024, 0], [0.0036, 0.0044, 0.09], 0.0006, 2);
    box(s, m, [0, 0.0028, 0], [0.27, 0.005, 0.006], 0.001, 0);
    return s;
  },
};
