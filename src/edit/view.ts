import { PerspectiveCamera, Plane, Ray, Vector3 } from 'three/webgpu';
import type { Vec2 } from '../model/types';

/** A long lens far above the lot, so walls stand almost straight up and the plan reads like a drawing. */
const TOP_FOV = 9;
const TILT_FOV = 32;
const UP = new Vector3(0, 1, 0);

/** The camera for building: looks straight down, or leans over for a look at the model. */
export class PlanCamera {
  target = new Vector3(0, 0, 0);
  /** Height of the piece of world that fills the screen, meters. */
  span = 14;
  yaw = 0;
  /** 0 is straight down. */
  lean = 0;
  wantLean = 0;
  wantYaw = 0;
  private readonly forward = new Vector3();
  constructor(private readonly widest = 90, private readonly beyond = 260) {}

  get tilted(): boolean { return this.wantLean > 0.02; }

  tick(dt: number): boolean {
    const k = 1 - Math.exp(-dt * 9);
    const [a, b] = [this.wantLean - this.lean, this.wantYaw - this.yaw];
    if (Math.abs(a) + Math.abs(b) < 1e-4) { this.lean = this.wantLean; this.yaw = this.wantYaw; return false; }
    this.lean += a * k;
    this.yaw += b * k;
    return true;
  }

  apply(camera: PerspectiveCamera): number {
    const t = Math.min(1, this.lean / 0.35);
    const fov = TOP_FOV + (TILT_FOV - TOP_FOV) * t * t * (3 - 2 * t);
    const dist = this.span / 2 / Math.tan((fov * Math.PI) / 360);
    this.forward.set(Math.sin(this.yaw) * Math.sin(this.lean), Math.cos(this.lean), Math.cos(this.yaw) * Math.sin(this.lean));
    camera.position.copy(this.target).addScaledVector(this.forward, dist);
    camera.up.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    if (this.lean > 0.02) camera.up.copy(UP);
    camera.lookAt(this.target);
    camera.up.copy(UP);
    camera.fov = fov;
    camera.near = Math.max(0.3, dist * 0.35);
    camera.far = dist + this.beyond;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return dist;
  }

  /** Where a screen point lands on a level plane at a given height. */
  ground(camera: PerspectiveCamera, w: number, h: number, x: number, y: number, height: number): Vec2 | null {
    const p = new Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(camera);
    const hit = new Ray(camera.position, p.sub(camera.position).normalize()).intersectPlane(new Plane(UP, -height), new Vector3());
    return hit ? [hit.x, hit.z] : null;
  }

  screen(camera: PerspectiveCamera, w: number, h: number, p: Vec2, height: number): Vec2 {
    const v = new Vector3(p[0], height, p[1]).project(camera);
    return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
  }

  zoom(f: number, at: Vec2 | null): void {
    const next = Math.max(2.5, Math.min(this.widest, this.span * f));
    const k = next / this.span;
    if (at) { this.target.x = at[0] + (this.target.x - at[0]) * k; this.target.z = at[1] + (this.target.z - at[1]) * k; }
    this.span = next;
  }
}
