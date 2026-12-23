import { BufferAttribute, BufferGeometry, Mesh, Vector3, type Material } from 'three/webgpu';
import { VIEW_LAYER, inView, type Engine } from '../engine/engine';

/** What the batches need to know about one placed thing. */
export interface Batchable { center: Vector3; size: number; meshes: Mesh[]; /** Parts that change by themselves and stay on their own. */ alone: Set<Mesh> }

interface Batch { mesh: Mesh; room: number; size: number; sphere: { center: Vector3; radius: number } }

/** Sizes in meters. Things are grouped with others of about their size, so all the parts of one thing come and go together. */
const CLASSES = [0.55, 1.1, 2.5];
export const sizeClass = (size: number) => CLASSES.find((c) => size <= c) ?? 4;
/** Garden things are grouped by the part of the garden they stand in. */
const PATCH = 9;

/**
 * Furniture drawn together. While someone walks around nothing in a room moves,
 * so everything of one material in one room becomes a single drawing.
 */
export class Batches {
  private list: Batch[] = [];

  constructor(private readonly engine: Engine) {}

  clear(): void {
    for (const b of this.list) { b.mesh.removeFromParent(); b.mesh.geometry.dispose(); }
    this.list = [];
  }

  build(pieces: Iterable<Batchable>, roomOf: (p: Vector3) => number): void {
    this.clear();
    const groups = new Map<string, { material: Material; room: number; size: number; cast: boolean; from: Mesh[] }>();
    for (const p of pieces) {
      const room = roomOf(p.center);
      const where = room >= 0 ? room : `${Math.floor(p.center.x / PATCH)},${Math.floor(p.center.z / PATCH)}`;
      for (const m of p.meshes) {
        if (p.alone.has(m)) continue;
        const material = m.material as Material;
        const a = m.geometry.attributes;
        const key = `${where}/${material.id}/${sizeClass(p.size)}/${m.castShadow}/${!!a.uv}/${!!a.color}`;
        let g = groups.get(key);
        if (!g) groups.set(key, (g = { material, room, size: sizeClass(p.size), cast: m.castShadow, from: [] }));
        g.from.push(m);
      }
    }
    for (const g of groups.values()) {
      const mesh = new Mesh(merged(g.from), g.material);
      mesh.castShadow = g.cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      inView(mesh);
      this.engine.scene.add(mesh);
      const { center, radius } = mesh.geometry.boundingSphere!;
      this.list.push({ mesh, room: g.room, size: g.size, sphere: { center, radius } });
    }
  }

  /** `worth`: how large something in this room must look, as size over distance, to be drawn at all. */
  show(eye: Vector3, seen: Set<number>, worth: (room: number) => number): void {
    for (const b of this.list) {
      const d = Math.max(0.1, b.sphere.center.distanceTo(eye) - b.sphere.radius);
      const on = seen.has(b.room) && b.size / d > worth(b.room);
      if (on) b.mesh.layers.enable(VIEW_LAYER); else b.mesh.layers.disable(VIEW_LAYER);
    }
  }
}

/** One geometry in world space. Models store their numbers packed in different ways, so all are read out plainly first. */
function merged(from: Mesh[]): BufferGeometry {
  const total = from.reduce((n, m) => n + m.geometry.attributes.position!.count, 0);
  const corners = from.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position!.count), 0);
  const first = from[0]!.geometry.attributes;
  const position = new Float32Array(total * 3);
  const normal = new Int8Array(total * 4);
  const uv = first.uv ? new Float32Array(total * 2) : null;
  const color = first.color ? new Uint8Array(total * 4).fill(255) : null;
  const index = total > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  const v = new Vector3();
  let [at, i] = [0, 0];
  for (const m of from) {
    const g = m.geometry;
    const { position: p, normal: n, uv: t, color: c } = g.attributes;
    const flip = m.matrixWorld.determinant() < 0;
    for (let k = 0; k < p!.count; k++) {
      v.fromBufferAttribute(p!, k).applyMatrix4(m.matrixWorld).toArray(position, (at + k) * 3);
      v.fromBufferAttribute(n!, k).transformDirection(m.matrixWorld);
      normal.set([Math.round(v.x * 127), Math.round(v.y * 127), Math.round(v.z * 127)], (at + k) * 4);
      if (uv) { uv[(at + k) * 2] = t!.getX(k); uv[(at + k) * 2 + 1] = t!.getY(k); }
      if (color) color.set([c!.getX(k) * 255, c!.getY(k) * 255, c!.getZ(k) * 255, c!.itemSize > 3 ? c!.getW(k) * 255 : 255], (at + k) * 4);
    }
    const count = g.index?.count ?? p!.count;
    for (let k = 0; k < count; k++) {
      const q = flip ? k - (k % 3) + [0, 2, 1][k % 3]! : k;
      index[i++] = at + (g.index ? g.index.getX(q) : q);
    }
    at += p!.count;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(position, 3));
  out.setAttribute('normal', new BufferAttribute(normal, 4, true));
  if (uv) out.setAttribute('uv', new BufferAttribute(uv, 2));
  if (color) out.setAttribute('color', new BufferAttribute(color, 4, true));
  out.setIndex(new BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}
