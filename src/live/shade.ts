import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Vector3 } from 'three/webgpu';
import { PEOPLE_LAYER } from '../engine/engine';
import t from '../engine/tsl';

const { length, mix, positionLocal, smoothstep, uniform, vec2 } = t;
const REACH = 3.2;

/**
 * The shadow at a person's feet. The world's shadows are drawn once and kept, so
 * someone who walks brings their own: a soft patch, and in the sun a figure lying
 * away from the light.
 */
export class Shade {
  readonly mesh: Mesh;
  private readonly sun = uniform(0);
  private readonly long = uniform(1);

  constructor() {
    const m = new MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    // Meters: x across, z along the shadow from the feet.
    const p = vec2(positionLocal.x, positionLocal.z);
    const under = smoothstep(0.08, 0.42, length(p)).oneMinus().mul(0.5);
    // Legs, shoulders and head: a slim figure, wider near the shoulders, softer toward the far end.
    const f = p.y.div(this.long);
    const wide = mix(0.13, 0.23, smoothstep(0.2, 0.62, f)).mul(smoothstep(0.8, 0.86, f).mul(0.5).oneMinus());
    const soft = mix(0.03, 0.1, f.clamp(0, 1));
    const body = smoothstep(wide.sub(soft), wide.add(soft), p.x.abs()).oneMinus().mul(smoothstep(-0.12, 0.04, p.y)).mul(smoothstep(0.92, 1.03, f).oneMinus());
    m.opacityNode = under.max(body.mul(this.sun).mul(0.55));
    this.mesh = new Mesh(new PlaneGeometry(1.1, REACH + 0.6).rotateX(-Math.PI / 2).translate(0, 0, REACH / 2 - 0.2), m);
    this.mesh.layers.set(PEOPLE_LAYER);
    this.mesh.renderOrder = 1;
  }

  /** `lit`: 0 to 1, how much sun reaches this person. */
  lay(x: number, y: number, z: number, from: Vector3, lit: number, dt: number): void {
    const flat = Math.hypot(from.x, from.z);
    this.long.value = Math.min(REACH, Math.max(0.35, (1.75 * flat) / Math.max(from.y, 0.05)));
    this.sun.value += (lit - this.sun.value) * (1 - Math.exp(-dt * 10));
    this.mesh.position.set(x, y + 0.022, z);
    this.mesh.rotation.y = Math.atan2(-from.x, -from.z);
  }
}
