import { Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { showIn } from '../engine/engine';
import t from '../engine/tsl';

const { attribute, length, max, smoothstep, uv, vec2 } = t;
const SOFT = 0.13;

export interface Contact { at: string; level: number; place: Matrix4; center: [number, number]; size: [number, number]; dark: number }

/** The soft dark patch where furniture meets the floor. One draw per storey; without it things seem to hover. */
export class Contacts {
  readonly group = new Group();
  private meshes: InstancedMesh[] = [];
  private spots = new Map<string, { mesh: InstancedMesh; i: number; local: Matrix4 }>();
  private readonly material = this.shade();

  private shade(): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const half = attribute('footprint', 'vec3');
    const p = uv().sub(0.5).abs().mul(2).mul(half.xy.add(SOFT));
    const q = p.sub(half.xy.sub(SOFT)).toVar();
    const off = length(max(q, vec2(0))).div(SOFT * 2);
    m.opacityNode = smoothstep(0, 1, off).oneMinus().mul(half.z);
    return m;
  }

  set(list: Contact[]): void {
    for (const m of this.meshes) { m.removeFromParent(); m.geometry.dispose(); m.dispose(); }
    this.meshes = [];
    this.spots.clear();
    for (const level of new Set(list.map((c) => c.level))) {
      const own = list.filter((c) => c.level === level);
      const g = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      g.setAttribute('footprint', new InstancedBufferAttribute(new Float32Array(own.flatMap((c) => [c.size[0] / 2, c.size[1] / 2, c.dark])), 3));
      const mesh = new InstancedMesh(g, this.material, own.length);
      own.forEach((c, i) => {
        const local = new Matrix4().makeScale(c.size[0] + 2 * SOFT, 1, c.size[1] + 2 * SOFT).setPosition(new Vector3(c.center[0], 0.02, c.center[1]));
        this.spots.set(c.at, { mesh, i, local });
        mesh.setMatrixAt(i, c.place.clone().multiply(local));
      });
      mesh.computeBoundingSphere();
      mesh.userData.level = level;
      mesh.renderOrder = 1;
      showIn(mesh, 'view');
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
  }

  /** Slides one patch along while its piece is dragged. */
  move(at: string, place: Matrix4): void {
    const s = this.spots.get(at);
    if (!s) return;
    s.mesh.setMatrixAt(s.i, place.clone().multiply(s.local));
    s.mesh.instanceMatrix.needsUpdate = true;
    s.mesh.computeBoundingSphere();
  }

  setCut(level: number | null): void { for (const m of this.meshes) m.visible = level === null || (m.userData.level as number) <= level; }
}
