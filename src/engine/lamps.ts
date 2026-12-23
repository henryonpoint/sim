import { Color, PointLight, Vector3, type Scene } from 'three/webgpu';
import type { AmbientField } from './ambient';
import { VIEW_MASK, showIn } from './engine';
import t, { type N } from './tsl';

const { float, normalWorld, positionWorld, renderGroup, uniform, vec3 } = t;

/** A lamp somewhere in the world. Its owner changes `value`; the rig decides how it is drawn. */
export interface Glow { position: Vector3; color: Color; full: number; value: number }

interface Slot { light: PointLight; color: { value: Color }; room: { value: number }; shadow: boolean; glow: Glow | null }

/**
 * A fixed set of lights that the nearest lamps take turns using. A house can
 * hold any number of lamps without a shader ever being rebuilt. The closest
 * cast shadows; the rest are kept to their own room by the room map.
 */
export class LampRig {
  private readonly slots: Slot[] = [];
  readonly glows = new Set<Glow>();
  private saved: { glow: Glow | null; color: Color; position: Vector3; room: number }[] = [];

  constructor(scene: Scene, private readonly field: AmbientField, count: number, private readonly shadows: number, low: boolean) {
    for (let i = 0; i < count; i++) {
      const shadow = i < shadows;
      const light = new PointLight(0xffffff, 1, 0, 2);
      const color = uniform(new Color(0, 0, 0)).setGroup(renderGroup) as { value: Color };
      const room = uniform(0).setGroup(renderGroup) as { value: number };
      const mask: N = shadow ? float(1) : field.roomAt(positionWorld.add(normalWorld.mul(0.09))).sub(room).abs().lessThan(0.5).select(1, 0);
      (light as unknown as { colorNode: N }).colorNode = vec3(color as N).mul(mask);
      light.castShadow = shadow;
      if (shadow) {
        const s = light.shadow;
        s.mapSize.setScalar(low ? 256 : 512);
        s.camera.near = 0.03;
        s.camera.far = 9;
        s.bias = -0.002;
        s.normalBias = 0.012;
        s.radius = 3;
        s.camera.layers.mask = VIEW_MASK;
        s.autoUpdate = false;
        s.needsUpdate = true;
      }
      showIn(light, 'both');
      scene.add(light);
      this.slots.push({ light, color, room, shadow, glow: null });
    }
    field.beforeBake = (id) => this.forRoom(id);
    field.afterBake = () => this.restore();
  }

  private put(s: Slot, g: Glow | null, gain = 1): void {
    if (!g) { s.color.value.setRGB(0, 0, 0); return; }
    s.color.value.copy(g.color).multiplyScalar(g.full * g.value * gain);
    if (!s.light.position.equals(g.position)) {
      s.light.position.copy(g.position);
      s.light.updateMatrixWorld();
      if (s.shadow) s.light.shadow.needsUpdate = true;
    }
    s.room.value = this.roomOf(g);
  }

  private roomOf(g: Glow): number { return this.field.roomIndexAt(g.position.x, g.position.y, g.position.z) + 1; }

  get burning(): boolean { return this.slots.some((s) => s.shadow && s.glow); }
  /** Where the lamps that cast shadows stand. */
  get casting(): Vector3[] { return this.slots.flatMap((s) => (s.shadow && s.glow ? [s.glow.position] : [])); }

  /** Something moved: lamp shadows need redrawing. */
  refreshShadows(): void { for (const s of this.slots) if (s.shadow) s.light.shadow.needsUpdate = true; }

  update(eye: Vector3): void {
    const held = new Set(this.slots.filter((s) => s.shadow).map((s) => s.glow));
    const ranked = [...this.glows].filter((g) => g.value > 0)
      .map((g) => ({ g, d: g.position.distanceTo(eye) * (held.has(g) ? 0.7 : 1) })).sort((a, b) => a.d - b.d).slice(0, this.slots.length).map((r) => r.g);
    const near = ranked.slice(0, this.shadows);
    const far = ranked.slice(this.shadows);
    for (const [list, slots] of [[near, this.slots.filter((s) => s.shadow)], [far, this.slots.filter((s) => !s.shadow)]] as const) {
      for (const s of slots) if (s.glow && !list.includes(s.glow)) s.glow = null;
      for (const g of list) if (!slots.some((s) => s.glow === g)) { const free = slots.find((s) => !s.glow); if (free) free.glow = g; }
      for (const s of slots) this.put(s, s.glow);
    }
  }

  /** While one room is measured, only its own lamps burn, without shadows. */
  private forRoom(id: number): void {
    this.saved = this.slots.map((s) => ({ glow: s.glow, color: s.color.value.clone(), position: s.light.position.clone(), room: s.room.value }));
    const own = [...this.glows].filter((g) => g.value > 0 && this.roomOf(g) === id).sort((a, b) => b.full * b.value - a.full * a.value);
    const soft = this.slots.filter((s) => !s.shadow);
    const all = own.reduce((n, g) => n + g.full * g.value, 0);
    const used = own.slice(0, soft.length).reduce((n, g) => n + g.full * g.value, 0);
    for (const s of this.slots) if (s.shadow) s.color.value.setRGB(0, 0, 0);
    soft.forEach((s, i) => this.put(s, own[i] ?? null, used ? all / used : 1));
  }

  private restore(): void {
    this.slots.forEach((s, i) => {
      const was = this.saved[i]!;
      s.color.value.copy(was.color);
      s.room.value = was.room;
      if (!s.light.position.equals(was.position)) { s.light.position.copy(was.position); s.light.updateMatrixWorld(); }
    });
  }
}
