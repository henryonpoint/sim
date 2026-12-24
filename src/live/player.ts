import type { Act } from './body';
import { Box3, DoubleSide, Euler, Line3, Matrix4, PerspectiveCamera, Ray, Vector3, type BufferGeometry, type Side } from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';
import { hitBox } from './things';

export interface Input {
  forward: number;
  right: number;
  up: number;
  run: boolean;
  crouch: boolean;
  jump: boolean;
}

/** A box that moves, such as a door leaf. */
export interface MovingBox {
  matrix: Matrix4;
  center: [number, number, number];
  size: [number, number, number];
  /** False while it can be passed, such as an open door. */
  solid?: () => boolean;
  /** Too slight to push the camera forward, such as a passer-by. */
  thin?: boolean;
}

/** Meters per second. Brisk, like a game: real walking pace feels like wading. */
const WALK = 3.1;
const RUN = 6.2;
const RADIUS = 0.23;
/** Anything lower than this is a step, not a wall. */
const STEP = 0.34;
const _v = new Vector3();
const _w = new Vector3();
const _inv = new Matrix4();

/**
 * Walking. The body is a capsule held above step height, so thresholds and
 * stairs never catch it; the feet follow the ground separately.
 */
export class Player {
  readonly feet = new Vector3(0, 0, 0);
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  eyeHeight = 1.68;
  flying = false;
  grounded = true;
  private bvh: MeshBVH | null = null;
  /** Solid things outside the open lot, which come and go as the player walks. */
  around: MeshBVH[] = [];
  private eye = 1.68;
  private smoothY = 0;
  private bobPhase = 0;
  private bobSize = 0;
  headBob = true;
  /** Which way the body points, apart from where the camera looks. */
  facing = 0;
  /** How far the camera hangs behind, meters. 0 looks through the player's own eyes. */
  boom = 0;
  private reach = 0;
  /** How far it has moved over to the right, where there is no room behind. */
  private over = 0;
  /** Height of the ground underfoot, smoothed over steps. */
  get ground(): number { return this.smoothY; }
  /** The body shows only when the camera is far enough back to see it. */
  get outside(): boolean { return this.reach > 0.55; }
  /** Set by seats and beds; the camera eases here instead of standing. */
  rest: { position: Vector3; yaw: number; pitch: number; act?: Act; floor?: number } | null = null;
  private restBlend = 0;
  boxes: MovingBox[] = [];
  /** Floors that move, such as an elevator's. */
  decks: MovingBox[] = [];
  /** Sends a spot beyond the edge of the world back inside; null if it is fine where it is. */
  within: ((at: [number, number]) => [number, number] | null) | null = null;
  readonly bounds = new Box3(new Vector3(-60, -5, -60), new Vector3(60, 80, 60));

  setWorld(geometry: BufferGeometry): void {
    this.bvh = new MeshBVH(geometry);
  }

  /** The first thing a ray meets, on the open lot or around it. */
  private meet(ray: Ray, side: Side, near?: number, far?: number) {
    let best = this.bvh?.raycastFirst(ray, side, near, far) ?? null;
    for (const b of this.around) { const hit = b.raycastFirst(ray, side, near, best ? Math.min(best.distance, far ?? Infinity) : far); if (hit && (!best || hit.distance < best.distance)) best = hit; }
    return best;
  }

  /** Whether a box standing here, turned by `yaw`, runs into something solid on the open lot. */
  hits(x: number, z: number, yaw: number, y: number, size: { width: number; height: number; length: number }): boolean {
    const [w, l] = [size.width / 2 - 0.08, size.length / 2 - 0.08];
    return !!this.bvh?.intersectsBox(new Box3(new Vector3(-w, 0.42, -l), new Vector3(w, size.height - 0.1, l)), new Matrix4().makeRotationY(yaw).setPosition(x, y, z));
  }
  /** The solid shape of the open lot. */
  get solid(): BufferGeometry | null { return this.bvh?.geometry ?? null; }

  place(x: number, z: number, yaw: number, y = 2): void {
    this.feet.set(x, y, z);
    this.yaw = this.facing = yaw;
    this.pitch = 0;
    this.velocity.set(0, 0, 0);
    this.feet.y = this.groundBelow(y + 0.5) ?? 0;
    this.smoothY = this.feet.y;
  }

  look(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy));
  }

  /** True when nothing stands between this spot and the light. */
  clear(from: Vector3, toward: Vector3): boolean {
    return !this.meet(new Ray(from, toward), DoubleSide);
  }

  /** Whether a wall stands between here and there. What is looked at may have a solid shape of its own. */
  sees(from: Vector3, to: Vector3): boolean {
    const d = to.clone().sub(from);
    const far = d.length();
    return !this.meet(new Ray(from, d.normalize()), DoubleSide, 0, Math.max(0.01, far - 0.35));
  }

  /** Moves up or down with whatever the feet stand on. */
  carry(by: number): void { this.feet.y += by; this.smoothY += by; }

  private groundBelow(fromY: number): number | null {
    if (!this.bvh) return null;
    let best: number | null = null;
    for (const d of this.decks) {
      const p = _v.set(this.feet.x, fromY, this.feet.z).applyMatrix4(_inv.copy(d.matrix).invert());
      const top = d.center[1] + d.size[1] / 2;
      if (Math.abs(p.x - d.center[0]) < d.size[0] / 2 && Math.abs(p.z - d.center[2]) < d.size[2] / 2 && p.y >= top) best = Math.max(best ?? -1e9, fromY - (p.y - top));
    }
    // Five feelers so the edge of a step is noticed before the middle of the foot is over it.
    for (const [ox, oz] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]] as const) {
      const hit = this.meet(new Ray(new Vector3(this.feet.x + ox, fromY, this.feet.z + oz), new Vector3(0, -1, 0)), 2);
      if (hit && (best === null || hit.point.y > best)) best = hit.point.y;
    }
    return best;
  }

  private pushOut(height: number): void {
    const seg = new Line3();
    const box = new Box3();
    const lo = this.flying ? RADIUS : STEP + RADIUS;
    for (let pass = 0; pass < 3; pass++) {
      seg.start.set(this.feet.x, this.feet.y + lo, this.feet.z);
      seg.end.set(this.feet.x, this.feet.y + Math.max(lo + 0.05, height - RADIUS + 0.1), this.feet.z);
      box.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end).expandByScalar(RADIUS);
      const start = seg.start.clone();
      for (const world of this.bvh ? [this.bvh, ...this.around] : this.around) world.shapecast({
        intersectsBounds: (b) => b.intersectsBox(box),
        intersectsTriangle: (tri) => {
          const d = tri.closestPointToSegment(seg, _v, _w);
          if (d < RADIUS) {
            const push = _w.clone().sub(_v);
            if (d < 1e-5) return false;
            push.multiplyScalar((RADIUS - d) / d);
            if (!this.flying) push.y = 0;
            seg.start.add(push);
            seg.end.add(push);
          }
          return false;
        },
      });
      const moved = seg.start.clone().sub(start);
      for (const b of this.boxes) {
        if (b.solid && !b.solid()) continue;
        // In the box's own frame the capsule is a circle against a rectangle.
        const p = new Vector3(this.feet.x + moved.x, this.feet.y + 1, this.feet.z + moved.z).applyMatrix4(_inv.copy(b.matrix).invert());
        p.sub(new Vector3(...b.center));
        if (Math.abs(p.y) > b.size[1] / 2 + 0.4) continue;
        const q = new Vector3(Math.max(-b.size[0] / 2, Math.min(b.size[0] / 2, p.x)), p.y, Math.max(-b.size[2] / 2, Math.min(b.size[2] / 2, p.z)));
        const gap = p.clone().sub(q);
        const d = gap.length();
        if (d < RADIUS && d > 1e-5) {
          gap.multiplyScalar((RADIUS - d) / d).transformDirection(b.matrix).multiplyScalar(RADIUS - d);
          moved.add(gap);
        }
      }
      if (moved.lengthSq() < 1e-10) break;
      this.feet.add(moved);
    }
  }

  update(dt: number, input: Input): void {
    dt = Math.min(dt, 0.05);
    const wants = Math.hypot(input.forward, input.right) > 0.05 || input.jump;
    if (this.rest) {
      if (wants) this.stand();
      else {
        this.restBlend = Math.min(1, this.restBlend + dt / 0.9);
        return;
      }
    }
    if (this.restBlend > 0) this.restBlend = Math.max(0, this.restBlend - dt / 0.6);

    const speed = this.flying ? (input.run ? 16 : 7) : input.crouch ? 1.4 : input.run ? RUN : WALK;
    const len = Math.max(1, Math.hypot(input.forward, input.right));
    const f = input.forward / len;
    const r = input.right / len;
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const tx = (-s * f + c * r) * speed;
    const tz = (-c * f - s * r) * speed;
    const grip = 1 - Math.exp(-dt * (this.grounded || this.flying ? 11 : 2));
    this.velocity.x += (tx - this.velocity.x) * grip;
    this.velocity.z += (tz - this.velocity.z) * grip;

    const height = (input.crouch && !this.flying ? 1.1 : this.eyeHeight) + 0.1;
    if (this.flying) {
      const lift = input.up + (f * Math.sin(this.pitch));
      this.velocity.y += (lift * speed - this.velocity.y) * grip;
    } else {
      this.velocity.y -= 9.81 * dt;
      if (input.jump && this.grounded) this.velocity.y = 3.9;
    }
    // Small moves, so running never passes through a thin wall.
    const steps = Math.max(1, Math.ceil((this.velocity.length() * dt) / 0.12));
    for (let i = 0; i < steps; i++) {
      this.feet.addScaledVector(this.velocity, dt / steps);
      this.pushOut(height);
    }
    this.feet.clamp(this.bounds.min, this.bounds.max);
    const back = this.within?.([this.feet.x, this.feet.z]);
    if (back) [this.feet.x, this.feet.z] = back;

    if (!this.flying) {
      const g = this.groundBelow(this.feet.y + STEP + 0.12);
      const drop = g === null ? Infinity : this.feet.y - g;
      if (drop <= 0.001 || (this.grounded && this.velocity.y <= 0 && drop < STEP)) {
        this.feet.y = g!;
        this.velocity.y = Math.max(0, this.velocity.y);
        this.grounded = this.velocity.y <= 0;
      } else this.grounded = false;
    } else this.grounded = false;

    this.smoothY += (this.feet.y - this.smoothY) * (this.flying || !this.grounded ? 1 : 1 - Math.exp(-dt * 14));
    const eye = input.crouch && !this.flying ? 1.0 : this.eyeHeight;
    this.eye += (eye - this.eye) * (1 - Math.exp(-dt * 10));
    const moving = this.grounded ? Math.hypot(this.velocity.x, this.velocity.z) : 0;
    this.bobPhase += moving * dt * 2.7;
    if (Math.hypot(tx, tz) > 0.1) {
      const d = Math.atan2(-tx, -tz) - this.facing;
      this.facing += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-dt * 12));
    }
    this.bobSize += ((this.headBob ? Math.min(1, moving / 1.5) : 0) - this.bobSize) * (1 - Math.exp(-dt * 6));
  }

  /** `act` is something done there other than sitting or lying, with the feet on `floor`; `look` turns the view apart from the body. */
  sit(position: Vector3, yaw: number, pitch = 0, more: { act?: Act; floor?: number; look?: number } = {}): void {
    this.rest = { position, yaw, pitch, act: more.act, floor: more.floor };
    this.facing = yaw;
    this.yaw = more.look ?? yaw;
    this.pitch = pitch;
    this.velocity.set(0, 0, 0);
  }

  stand(): void {
    this.rest = null;
  }

  private lastRest = new Vector3();
  private eyePosition(): Vector3 {
    const side = Math.cos(this.bobPhase * 0.5) * 0.006 * this.bobSize;
    return new Vector3(
      this.feet.x + Math.cos(this.yaw) * side,
      this.smoothY + this.eye + Math.sin(this.bobPhase) * 0.011 * this.bobSize,
      this.feet.z - Math.sin(this.yaw) * side,
    );
  }

  /** How far back the camera can go from here. */
  private room(p: Vector3, back: Vector3): number {
    let free = this.boom;
    const ray = new Ray(p, back);
    const hit = this.meet(ray, 2, 0, free + 0.25);
    if (hit) free = Math.max(0, hit.distance - 0.22);
    for (const b of this.boxes) {
      if (b.thin || (b.solid && !b.solid())) continue;
      const d = hitBox(ray, b);
      if (d !== null) free = Math.min(free, Math.max(0, d - 0.2));
    }
    return free;
  }
  /** While the player is being looked at, the camera stays right in front. */
  posing = false;
  /** Turns the view to where the camera has the most room, if it has too little here. */
  pose(): void {
    this.boom = Math.max(this.boom, 2.6);
    const p = this.eyePosition();
    const of = (yaw: number) => this.room(p, new Vector3(0.12, 0.06, 1).normalize().applyEuler(new Euler(0, yaw, 0, 'YXZ')));
    let [best, most] = [this.yaw, of(this.yaw)];
    for (let i = 1; i < 12 && most < 2.4; i++) { const yaw = this.yaw + (i * Math.PI) / 6; const r = of(yaw); if (r > most + 0.1) { best = yaw; most = r; } }
    this.yaw = best;
    this.pitch = -0.06;
  }

  /** Where the player's eyes are, whatever the camera does. */
  readonly eyes = new Vector3();

  apply(camera: PerspectiveCamera, dt = 1): void {
    const p = this.eyePosition();
    if (this.rest) this.lastRest.copy(this.rest.position);
    if (this.restBlend > 0) {
      const k = this.restBlend * this.restBlend * (3 - 2 * this.restBlend);
      p.lerp(this.lastRest, k);
    }
    this.eyes.copy(p);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    if (this.boom <= 0 && this.reach < 0.02) { this.reach = this.over = 0; camera.position.copy(p); return; }
    // Behind and a touch to the right, pulled in where a wall or ceiling is in the way.
    const back = new Vector3(0.12, 0.06, 1).normalize().applyEuler(camera.rotation);
    const free = this.boom > 0 ? this.room(p, back) : 0;
    // In at once, so the camera never sits inside a wall; back out gently.
    this.reach = free < this.reach ? (this.boom > 0 ? free : this.reach + (free - this.reach) * (1 - Math.exp(-dt * 14))) : this.reach + (free - this.reach) * (1 - Math.exp(-dt * 5));
    camera.position.copy(p).addScaledVector(back, this.reach);
    // With a wall close behind, it looks over the shoulder instead of at the back of the head.
    let over = this.boom > 0 && !this.posing ? 0.46 * Math.min(1, camera.aspect * 0.9) * Math.min(1, Math.max(0, (2 - this.reach) / 1.1)) * Math.min(1, this.reach / 0.5) : 0;
    if (over > 0.01) {
      const ray = new Ray(camera.position, new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)));
      const hit = this.meet(ray, 2, 0, over + 0.25);
      if (hit) over = Math.max(0, hit.distance - 0.24);
      for (const b of this.boxes) {
        if (b.thin || (b.solid && !b.solid())) continue;
        const d = hitBox(ray, b);
        if (d !== null) over = Math.min(over, Math.max(0, d - 0.2));
      }
    }
    this.over = over < this.over ? over : this.over + (over - this.over) * (1 - Math.exp(-dt * 5));
    camera.position.x += Math.cos(this.yaw) * this.over;
    camera.position.z -= Math.sin(this.yaw) * this.over;
    camera.position.y += this.over * 0.2;
  }
}
