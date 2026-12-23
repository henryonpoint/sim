import { Color, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, type Material } from 'three/webgpu';
import type { Finish } from '../model/types';
import type { AmbientField } from './ambient';

/** Turns finishes into shared materials. Same finish, same material, one shader. */
export class Materials {
  private readonly cache = new Map<string, Material>();
  ambient: AmbientField | null = null;
  glass: Material | null = null;
  private blocker: Material | null = null;

  get(f: Finish): Material {
    if (f.material === 'glass' && this.glass) return this.glass;
    const key = JSON.stringify(f);
    let m = this.cache.get(key);
    if (!m) this.cache.set(key, (m = this.make(f)));
    return m;
  }

  shadowOnly(): Material {
    if (!this.blocker) {
      this.blocker = new MeshBasicNodeMaterial();
      this.blocker.colorWrite = false;
      this.blocker.depthWrite = false;
    }
    return this.blocker;
  }

  async preload(_progress: (f: number) => void): Promise<void> {}

  private make(f: Finish): Material {
    if (f.material === 'brass') return new MeshStandardNodeMaterial({ color: new Color('#c9a25e'), metalness: 1, roughness: 0.28 });
    return new MeshPhysicalNodeMaterial({ color: new Color(f.color ?? '#b08d62'), roughness: f.roughness ?? 0.6 });
  }
}
