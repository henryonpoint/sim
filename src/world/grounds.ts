import { BoxGeometry, Color, Mesh, MeshStandardNodeMaterial, PlaneGeometry, type BufferGeometry, type Vector3 } from 'three/webgpu';
import type { Engine } from '../engine/engine';
import type { LotDoc } from '../model/types';

export class Grounds {
  private solid: BufferGeometry[] = [];
  constructor(readonly engine: Engine, readonly lot: LotDoc) {}
  async load(): Promise<void> {
    const g = new PlaneGeometry(400, 400).rotateX(-Math.PI / 2);
    const m = new Mesh(g, new MeshStandardNodeMaterial({ color: new Color('#5d7038'), roughness: 1 }));
    m.receiveShadow = true;
    this.engine.scene.add(m);
    this.solid.push(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2));
    for (const [w, h, z] of [[1.6, 0.3, 3.1], [1.6, 0.15, 3.42]] as const) this.solid.push(new BoxGeometry(w, h, 1.2).translate(-2, h / 2, z));
  }
  colliders(): BufferGeometry[] { return this.solid; }
  tick(_dt: number, _eye: Vector3): void {}
}
