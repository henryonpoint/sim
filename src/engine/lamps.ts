import { AnalyticLightNode, Color, Light, NodeUpdateType, PointLight, Vector3, Vector4, type Scene } from 'three/webgpu';
import type { AmbientField } from './ambient';
import { CAST_MASK, inView } from './engine';
import t, { type N } from './tsl';

const { Fn, If, Loop, floor, fract, int, max, normalWorld, positionWorld, renderGroup, smoothstep, uniform, uniformArray, vec3 } = t;

/** A lamp somewhere in the world. Its owner changes `value`; the rig decides how it is drawn. */
export interface Glow {
  position: Vector3; color: Color; full: number; value: number;
  /** Seen from the bulb, how steeply light has to go to clear the rim of the shade, as the sine of the angle: above, and below. */
  rims?: [number, number];
}

/** Bounced lamp light is turned up by this much, so the dark side of a lamplit room stays readable. */
const BOUNCE = 3;

/** `light` only for lamps that cast shadows; the others are entries in the shared field. */
interface Slot { light: PointLight | null; at: Vector3; color: Color; room: number; glow: Glow | null; rims?: [number, number] }

/**
 * Every lamp without shadows, added up in one go. The room map is asked once per
 * spot, not once per lamp, and with no lamp burning the whole sum is skipped.
 */
class LampField extends Light {
  readonly isLampField = true;
  readonly spots: Vector4[];
  readonly colors: Vector4[];
  readonly burning = uniform(0).setGroup(renderGroup);
  private readonly spotNode: N;
  private readonly colorNode: N;

  constructor(private readonly field: AmbientField, private readonly most: number) {
    super(0xffffff, 1);
    (this as { type: string }).type = 'LampField';
    this.spots = Array.from({ length: most }, () => new Vector4());
    this.colors = Array.from({ length: most }, () => new Vector4());
    this.spotNode = uniformArray(this.spots, 'vec4').setGroup(renderGroup);
    this.colorNode = uniformArray(this.colors, 'vec4').setGroup(renderGroup);
  }

  /** `shaded`: light leaves through the top and bottom of a shade, in cones. For bounced light every ray counts, cloth or not. */
  arriving(shaded = true): N {
    return Fn(() => {
      const sum = vec3(0).toVar();
      If(this.burning.greaterThan(0.5), () => {
        const p = vec3(positionWorld).toVar();
        const n = vec3(normalWorld).toVar();
        const here = this.field.roomAt(p.add(n.mul(0.09))).toVar();
        Loop({ start: int(0), end: int(this.most), type: 'int' }, ({ i }: N) => {
          const c = this.colorNode.element(i).toVar();
          If(c.w.sub(here).abs().lessThan(0.5), () => {
            const spot = this.spotNode.element(i).toVar();
            const to = spot.xyz.sub(p).toVar();
            const d2 = max(to.dot(to), 0.01).toVar();
            const far = d2.sqrt().toVar();
            const light = c.rgb.mul(max(n.dot(to), 0)).div(d2.mul(far)).toVar();
            if (shaded) If(spot.w.greaterThan(0), () => {
              const rise = to.y.negate().div(far).toVar();
              const [above, below] = [floor(spot.w).div(100), fract(spot.w)];
              light.mulAssign(smoothstep(above.sub(0.05), above.add(0.05), rise).add(smoothstep(below.sub(0.05), below.add(0.05), rise.negate())).min(1));
            });
            sum.addAssign(light);
          });
        });
      });
      return sum;
    })();
  }
}
/** The same lamps, in the simple world where light is measured. */
class LampLight extends Light {
  constructor(private readonly all: LampField) { super(0xffffff, 1); (this as { type: string }).type = 'LampLight'; }
  arriving(): N { return this.all.arriving(false); }
}
class LampFieldNode extends AnalyticLightNode<Light> {
  static get type() { return 'LampFieldNode'; }
  constructor(light: Light | null = null) { super(light as Light); this.updateType = NodeUpdateType.NONE; }
  override setup(builder: N): null {
    builder.context.irradiance.addAssign((this.light as LampField | LampLight).arriving());
    return null;
  }
}

/**
 * A fixed set of lights that the nearest lamps take turns using. A house can
 * hold any number of lamps without a shader ever being rebuilt. The closest
 * cast shadows; the rest are kept to their own room by the room map.
 */
export class LampRig {
  private readonly slots: Slot[] = [];
  private readonly all: LampField;
  readonly glows = new Set<Glow>();
  private saved: { glow: Glow | null; color: Color; position: Vector3; room: number; rims?: [number, number] }[] = [];

  constructor(scene: Scene, rough: Scene, private readonly field: AmbientField, count: number, private readonly shadows: number, low: boolean) {
    for (let i = 0; i < count; i++) {
      const slot: Slot = { light: null, at: new Vector3(), color: new Color(0, 0, 0), room: -1, glow: null };
      this.slots.push(slot);
      if (i >= shadows) continue;
      const light = new PointLight(0xffffff, 1, 0, 2);
      slot.color = light.color.setRGB(0, 0, 0);
      light.castShadow = true;
      const s = light.shadow;
      s.mapSize.setScalar(low ? 256 : 512);
      s.camera.near = 0.03;
      s.camera.far = 9;
      s.bias = -0.002;
      s.normalBias = 0.012;
      s.radius = 3;
      s.camera.layers.mask = CAST_MASK;
      s.autoUpdate = false;
      s.needsUpdate = true;
      inView(light);
      scene.add(light);
      slot.light = light;
    }
    this.all = new LampField(field, count - shadows);
    inView(this.all);
    scene.add(this.all);
    rough.add(new LampLight(this.all));
    field.beforeBake = (id) => this.forRoom(id);
    field.afterBake = () => this.restore();
  }

  private put(s: Slot, g: Glow | null, gain = 1): void {
    if (!g) { s.color.setRGB(0, 0, 0); s.room = -1; return; }
    s.color.copy(g.color).multiplyScalar(g.full * g.value * gain);
    if (!s.at.equals(g.position)) { this.move(s, g.position); if (s.light) s.light.shadow.needsUpdate = true; }
    s.room = this.roomOf(g);
    s.rims = g.rims;
  }
  private move(s: Slot, to: Vector3): void {
    s.at.copy(to);
    if (s.light) { s.light.position.copy(to); s.light.updateMatrixWorld(); }
  }

  /** Hands the lamps without shadows to the shader. */
  private send(): void {
    let on = 0;
    for (let i = this.shadows; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      this.all.spots[i - this.shadows]!.set(s.at.x, s.at.y, s.at.z, s.rims ? Math.round(s.rims[0] * 100) + Math.min(0.99, s.rims[1]) : 0);
      this.all.colors[i - this.shadows]!.set(s.color.r, s.color.g, s.color.b, s.room);
      if (s.room >= 0) on = 1;
    }
    this.all.burning.value = on;
  }

  private roomOf(g: Glow): number { return this.field.roomIndexAt(g.position.x, g.position.y, g.position.z) + 1; }

  get burning(): boolean { return this.slots.some((s) => s.light && s.glow); }
  /** Where the lamps that cast shadows stand. */
  get casting(): Vector3[] { return this.slots.flatMap((s) => (s.light && s.glow ? [s.glow.position] : [])); }

  /** Something moved: lamp shadows need redrawing. */
  refreshShadows(): void { for (const s of this.slots) if (s.light) s.light.shadow.needsUpdate = true; }

  update(eye: Vector3): void {
    const lit: { g: Glow; d: number }[] = [];
    for (const g of this.glows) {
      if (g.value <= 0) continue;
      let d = g.position.distanceTo(eye);
      for (const s of this.slots) if (s.light && s.glow === g) d *= 0.7;
      lit.push({ g, d });
    }
    if (!lit.length && !this.all.burning.value && !this.burning) return;
    lit.sort((a, b) => a.d - b.d);
    const ranked = lit.slice(0, this.slots.length).map((r) => r.g);
    const give = (list: Glow[], slots: Slot[]) => {
      for (const s of slots) if (s.glow && !list.includes(s.glow)) s.glow = null;
      for (const g of list) if (!slots.some((s) => s.glow === g)) { const free = slots.find((s) => !s.glow); if (free) free.glow = g; }
      for (const s of slots) this.put(s, s.glow);
    };
    give(ranked.slice(0, this.shadows), this.slots.slice(0, this.shadows));
    give(ranked.slice(this.shadows), this.slots.slice(this.shadows));
    this.send();
  }

  /** While one room is measured, only its own lamps burn, without shadows. */
  private forRoom(id: number): void {
    this.saved = this.slots.map((s) => ({ glow: s.glow, color: s.color.clone(), position: s.at.clone(), room: s.room, rims: s.rims }));
    const own = [...this.glows].filter((g) => g.value > 0 && this.roomOf(g) === id).sort((a, b) => b.full * b.value - a.full * a.value);
    const soft = this.slots.slice(this.shadows);
    const all = own.reduce((n, g) => n + g.full * g.value, 0);
    const used = own.slice(0, soft.length).reduce((n, g) => n + g.full * g.value, 0);
    soft.forEach((s, i) => this.put(s, own[i] ?? null, BOUNCE * (used ? all / used : 1)));
    this.send();
  }

  private restore(): void {
    this.slots.forEach((s, i) => {
      const was = this.saved[i]!;
      s.color.copy(was.color);
      s.room = was.room;
      s.rims = was.rims;
      if (!s.at.equals(was.position)) this.move(s, was.position);
    });
    this.send();
  }
}

(LampField as N).registerNode(LampFieldNode);
(LampLight as N).registerNode(LampFieldNode);
