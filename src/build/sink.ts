import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three/webgpu';
import type { Finish, Vec2 } from '../model/types';

type V3 = [number, number, number];

/** One growing piece of geometry for one finish. UVs are in meters so patterns are always true to size. */
class Bucket {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  index: number[] = [];
  constructor(readonly finish: Finish) {}
}

const _v = new Vector3();
const _n = new Vector3();

/**
 * Collects geometry by finish so a whole building becomes a handful of draw calls.
 * Everything is written in the current local frame (see `within`).
 */
export class MeshSink {
  readonly buckets = new Map<string, Bucket>();
  private matrix = new Matrix4();

  within(m: Matrix4, fn: () => void): void {
    const saved = this.matrix;
    this.matrix = saved.clone().multiply(m);
    fn();
    this.matrix = saved;
  }

  bucket(finish: Finish): Bucket {
    const key = JSON.stringify(finish);
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = new Bucket(finish)));
    return b;
  }

  vertex(b: Bucket, p: V3, n: V3, uv: Vec2): number {
    _v.set(...p).applyMatrix4(this.matrix);
    _n.set(...n).transformDirection(this.matrix);
    b.position.push(_v.x, _v.y, _v.z);
    b.normal.push(_n.x, _n.y, _n.z);
    b.uv.push(uv[0], uv[1]);
    return b.position.length / 3 - 1;
  }

  /** Corners counter-clockwise seen from the front. */
  quad(f: Finish, p: [V3, V3, V3, V3], n: V3 | [V3, V3, V3, V3], uv: [Vec2, Vec2, Vec2, Vec2]): void {
    const b = this.bucket(f);
    const ns = (Array.isArray(n[0]) ? n : [n, n, n, n]) as [V3, V3, V3, V3];
    const i = p.map((q, k) => this.vertex(b, q, ns[k]!, uv[k]!));
    b.index.push(i[0]!, i[1]!, i[2]!, i[0]!, i[2]!, i[3]!);
  }

  tri(f: Finish, p: [V3, V3, V3], n: V3 | [V3, V3, V3], uv: [Vec2, Vec2, Vec2]): void {
    const b = this.bucket(f);
    const ns = (Array.isArray(n[0]) ? n : [n, n, n]) as [V3, V3, V3];
    const i = p.map((q, k) => this.vertex(b, q, ns[k]!, uv[k]!));
    b.index.push(i[0]!, i[1]!, i[2]!);
  }

  /** Appends finished geometry, keeping its own UVs. */
  geometry(f: Finish, g: BufferGeometry): void {
    const b = this.bucket(f);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const t = g.getAttribute('uv');
    const base = b.position.length / 3;
    for (let i = 0; i < p.count; i++) {
      this.vertex(b, [p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], t ? [t.getX(i), t.getY(i)] : [0, 0]);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) b.index.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) b.index.push(base + i);
  }

  build(): { finish: Finish; geometry: BufferGeometry }[] {
    return [...this.buckets.values()].filter((b) => b.index.length).map((b) => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(b.position), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(b.normal), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(b.uv), 2));
      g.setIndex(b.index);
      g.computeBoundingSphere();
      return { finish: b.finish, geometry: g };
    });
  }
}
