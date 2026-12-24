import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, IcosahedronGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A light tree for the distance and for streets: solid clumps of green dressed with a few big sprays of leaves. */
export interface LightTree { solid: BufferGeometry; leaves: BufferGeometry }
export type TreeShape = 'round' | 'tall' | 'bush';

const CLUMPS: Record<TreeShape, [number, number, number, number][]> = {
  round: [[0, 5.0, 0, 1.75], [1.55, 4.3, 0.5, 1.35], [-1.45, 4.45, 0.45, 1.4], [0.3, 4.2, -1.55, 1.4], [-0.2, 4.1, 1.5, 1.25], [0.5, 6.0, 0.2, 1.2]],
  tall: [[0, 4.2, 0, 1.45], [0.7, 5.4, 0.3, 1.25], [-0.6, 5.7, -0.3, 1.2], [0.1, 6.9, 0, 1.05], [-0.7, 4.3, 0.6, 1.05], [0.7, 4.1, -0.6, 1.05]],
  bush: [[0, 0.42, 0, 0.55], [0.5, 0.34, 0.12, 0.42], [-0.48, 0.36, -0.1, 0.44]],
};
const SPRAYS: Record<TreeShape, number> = { round: 26, tall: 22, bush: 10 };
const up = new Vector3(0, 1, 0);

/** Beyond some 120 m two balls on a stick look just the same. */
const DISTANT: Record<TreeShape, [number, number, number, number][]> = {
  round: [[-0.25, 4.6, 0.1, 2.05], [0.75, 5.7, -0.1, 1.5]],
  tall: [[0, 4.5, 0, 1.6], [0, 6.4, 0, 1.45]],
  bush: [[0, 0.4, 0, 0.8]],
};
/** `coarse` trees stand so far away that nobody can count their sides, and `distant` ones farther still. */
export function lightTree(shape: TreeShape, seed = 7, coarse = false, distant = false): LightTree {
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const clumps = distant ? DISTANT[shape] : CLUMPS[shape];
  const low = Math.min(...clumps.map((c) => c[1] - c[3]));
  const high = Math.max(...clumps.map((c) => c[1] + c[3]));
  /** Darker toward the underside, as if the crown shaded itself. */
  const shade = (y: number) => 0.5 + 0.5 * Math.min(1, Math.max(0, (y - low) / (high - low)) * 1.25);
  const solid: BufferGeometry[] = [];
  const paint = (g: BufferGeometry, color: (y: number) => Color) => {
    const p = g.attributes.position!;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) color(p.getY(i)).toArray(c, i * 3);
    g.deleteAttribute('uv');
    g.setAttribute('color', new BufferAttribute(c, 3));
    solid.push(g.index ? g.toNonIndexed() : g);
  };
  // Fewer corners cut into a ball, so it is drawn a little larger.
  const full = coarse ? 0.98 : 0.86;
  const green = new Color('#48752a');
  for (const [x, y, z, r] of clumps) {
    const g = new IcosahedronGeometry(r * 0.86, coarse ? 0 : 1);
    const [p, n] = [g.attributes.position!, g.attributes.normal!];
    for (let i = 0; i < p.count; i++) {
      const v = new Vector3().fromBufferAttribute(p, i);
      const lump = 1 + 0.09 * Math.sin(v.x * 5 / r + x * 3) * Math.cos(v.z * 5 / r + y);
      v.normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      p.setXYZ(i, v.x * r * full * lump + x, v.y * r * full * 0.907 * lump + y, v.z * r * full * lump + z);
    }
    paint(g, (h) => green.clone().multiplyScalar(shade(h)));
  }
  if (shape !== 'bush' && coarse) paint(new CylinderGeometry(0.15, 0.26, 3.6, distant ? 3 : 5, 1, true).translate(0, 1.8, 0), () => new Color('#6b5544'));
  else if (shape !== 'bush') {
    const wood = new Color('#6b5544');
    paint(new CylinderGeometry(0.15, 0.26, 3.6, 7, 1, true).translate(0, 1.8, 0), () => wood);
    for (const [x, y, z] of clumps.slice(1, 4)) {
      const to = new Vector3(x, y, z).sub(new Vector3(0, 2.3, 0));
      const g = new CylinderGeometry(0.06, 0.12, to.length(), 5, 1, true).translate(0, to.length() / 2, 0);
      const axis = new Vector3().crossVectors(up, to).normalize();
      const turn = up.angleTo(to);
      const [p, n] = [g.attributes.position!, g.attributes.normal!];
      for (const a of [p, n]) for (let i = 0; i < a.count; i++) { const v = new Vector3().fromBufferAttribute(a, i).applyAxisAngle(axis, turn); a.setXYZ(i, v.x, v.y, v.z); }
      paint(g.translate(0, 2.3, 0), () => wood);
    }
  }
  const [pos, nor, uvs, col]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (const [x, y, z, r] of clumps) for (let k = 0; k < SPRAYS[shape]; k++) {
    // Evenly round the clump, each spray lying nearly flat on it.
    const h = 1 - 2 * (k + 0.5) / SPRAYS[shape];
    if (h < -0.72) continue;
    const a = k * 2.39996 + x;
    const s = Math.sqrt(1 - h * h);
    const out = new Vector3(Math.cos(a) * s, h, Math.sin(a) * s);
    const lean = out.clone().add(new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.1)).normalize();
    const side = new Vector3().crossVectors(lean, Math.abs(lean.y) > 0.9 ? new Vector3(1, 0, 0) : up).normalize();
    const rise = new Vector3().crossVectors(side, lean).multiplyScalar(-1);
    const spin = rnd() * 6.3;
    const u = side.clone().multiplyScalar(Math.cos(spin)).addScaledVector(rise, Math.sin(spin));
    const v = rise.clone().multiplyScalar(Math.cos(spin)).addScaledVector(side, -Math.sin(spin));
    const half = r * (shape === 'bush' ? 0.5 : 0.52) * (0.85 + rnd() * 0.35);
    const mid = new Vector3(x, y, z).addScaledVector(out, r * 0.88);
    const tone = 0.86 + rnd() * 0.28;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
      const p = mid.clone().addScaledVector(u, i * half).addScaledVector(v, j * half);
      pos.push(p.x, p.y, p.z);
      nor.push(out.x, out.y, out.z);
      uvs.push((i + 1) / 2, (j + 1) / 2);
      const t = tone * shade(p.y);
      col.push(t, t, t, 1);
    }
  }
  const leaves = new BufferGeometry();
  leaves.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  leaves.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  leaves.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  leaves.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  return { solid: mergeGeometries(solid)!, leaves };
}
