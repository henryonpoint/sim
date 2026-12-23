import {
  AnalyticLightNode, Box3, DataTexture, EquirectangularReflectionMapping, FloatType, Light, RGBAFormat, NodeUpdateType, PMREMGenerator, Vector3, type CubeRenderTarget, type Scene, type Texture, type WebGPURenderer,
} from 'three/webgpu';
import t, { type N } from './tsl';
import { LightProbeGrid } from 'three/addons/lighting/LightProbeGrid.js';
import { evaluateGridIrradiance } from 'three/addons/tsl/lighting/LightProbeGridNode.js';
import type { RoomVolume } from '../build/building';

const {
  Fn, If, cameraWorldMatrix, clearcoatNormalView, clearcoatRoughness, float, getParallaxCorrectNormal, min, mix,
  normalView, normalWorld, pmremTexture, positionViewDirection, positionWorld, pow4, renderGroup, roughness, smoothstep,
  texture3D, uniform, vec3,
} = t;

/** Room light reaches this far into the wall, so window reveals belong to the room and siding does not. */
const WALL_REACH = 0.095;
/** A window sash gets room light on the face that looks into the room and sky light on the other. */
const FACING = 0.09;

/**
 * Bounced light for one room. A grid of probes is rebaked a few at a time in
 * the background; the finished result fades in, so light never pops.
 */
class RoomLight {
  readonly grid: LightProbeGrid;
  readonly shown: [LightProbeGrid, LightProbeGrid];
  readonly blend = uniform(0).setGroup(renderGroup);
  readonly min = uniform(new Vector3());
  readonly max = uniform(new Vector3());
  readonly res = uniform(new Vector3());
  readonly probeAt = uniform(new Vector3());
  readonly size = uniform(new Vector3());
  reflection: CubeRenderTarget | null = null;
  reflectionNode: N = null;
  private cursor = 0;
  private target = 0;
  private fading = false;
  /** Whole passes still to run. Each pass adds one more bounce. */
  pending = 0;
  readonly count: number;

  constructor(readonly room: RoomVolume, spacing: number) {
    const lo = new Vector3(...room.min);
    const hi = new Vector3(...room.max);
    const s = hi.clone().sub(lo);
    const n = [s.x, s.y, s.z].map((v) => Math.max(2, Math.round(v / spacing))) as [number, number, number];
    const make = () => {
      const g = new LightProbeGrid(s.x, s.y, s.z, ...n);
      g.position.copy(lo).add(hi).multiplyScalar(0.5);
      g.updateBoundingBox();
      return g;
    };
    this.grid = make();
    this.shown = [make(), make()];
    this.count = n[0] * n[1] * n[2];
    this.min.value.copy(lo);
    this.max.value.copy(hi);
    this.res.value.set(...n);
    this.size.value.copy(s);
    this.probeAt.value.copy(lo).add(hi).multiplyScalar(0.5);
    this.probeAt.value.y = lo.y + 1.45;
  }

  step(renderer: WebGPURenderer, scene: Scene, budget: number, dt: number): boolean {
    if (this.fading) {
      const to = this.target;
      const v = this.blend.value as number;
      const next = v + Math.sign(to - v) * Math.min(Math.abs(to - v), dt / 0.35);
      this.blend.value = next;
      if (next !== to) return false;
      this.fading = false;
    }
    if (this.pending <= 0) return false;
    const n = Math.min(budget, this.count - this.cursor);
    this.grid.bake(renderer, scene, { cubemapSize: 16, near: 0.04, far: 60, start: this.cursor, count: n });
    this.cursor += n;
    if (this.cursor < this.count) return false;
    this.cursor = 0;
    this.pending--;
    const next = 1 - this.target;
    const tex = this.grid.texture!;
    const region = new Box3(new Vector3(0, 0, 0), new Vector3(tex.image.width, tex.image.height, (tex.image as { depth: number }).depth));
    renderer.copyTextureToTexture(tex, this.shown[next]!.texture!, region);
    this.target = next;
    this.fading = true;
    return true;
  }

  get left(): number {
    return Math.max(0, this.pending * this.count - this.cursor);
  }

  finishFade(): void {
    this.blend.value = this.target;
    this.fading = false;
  }

  dispose(): void {
    this.grid.dispose();
    this.shown.forEach((g) => g.dispose());
    this.reflection?.dispose();
  }
}

/**
 * All indirect light in one place: the sky outside, and each room's own bounced
 * light and reflections inside. Outdoor light can never leak through a wall,
 * because what a surface receives depends on which side of the wall it is on.
 */
export class AmbientField extends Light {
  readonly isAmbientField = true;
  rooms: RoomLight[] = [];
  private readonly pmrem: PMREMGenerator;
  /** Adds light to rooms only, for tuning against reference renders. */
  readonly indoorGain = uniform(1).setGroup(renderGroup);

  constructor(private readonly renderer: WebGPURenderer, private readonly sky: Texture) {
    super(0xffffff, 1);
    (this as { type: string }).type = 'AmbientField';
    this.pmrem = new PMREMGenerator(renderer);
  }

  setRooms(rooms: RoomVolume[], spacing: number): void {
    this.rooms.forEach((r) => r.dispose());
    this.rooms = rooms.map((r) => new RoomLight(r, spacing));
    for (const r of this.rooms) {
      r.reflection = this.pmrem.fromEquirectangular(blackPanorama());
    }
  }

  /** Something changed: bring bounced light up to date over the next moments. */
  invalidate(passes = 4): void {
    for (const r of this.rooms) r.pending = Math.max(r.pending, passes);
  }

  get settled(): boolean {
    return this.rooms.every((r) => r.pending === 0);
  }

  /** Probe updates still to do, for the loading bar. */
  get remaining(): number {
    return this.rooms.reduce((n, r) => n + r.left, 0);
  }

  step(scene: Scene, budget: number, dt: number): void {
    for (const r of this.rooms) {
      const finished = r.step(this.renderer, scene, budget, dt);
      if (finished) {
        if (dt > 1) r.finishFade();
        this.reflect(scene, r);
      }
    }
  }

  private reflect(scene: Scene, r: RoomLight): void {
    r.reflection = this.pmrem.fromScene(scene, 0, 0.05, 80, { size: 256, position: r.probeAt.value, renderTarget: r.reflection });
  }

  /** 1 inside the room, 0 outdoors, easing across the thickness of the wall. */
  private static weight(r: RoomLight, p: N): N {
    const a = p.sub(r.min).add(WALL_REACH);
    const b = r.max.sub(p).add(WALL_REACH);
    return smoothstep(0, 0.07, min(min(a.x, a.y), min(a.z, min(b.x, min(b.y, b.z)))));
  }

  private static irradiance(r: RoomLight, p: N, n: N): N {
    const spacing = r.size.div(r.res);
    const half = vec3(0.5).div(r.res);
    const uvw = p.add(n.mul(spacing).mul(0.5)).sub(r.min).div(r.size).clamp(half, half.oneMinus());
    const [a, b] = r.shown.map((g) => (evaluateGridIrradiance as N)(texture3D(g.texture!), uvw, r.res, n));
    return mix(a, b, r.blend);
  }

  irradianceAt(p: N, n: N): N {
    return Fn(() => {
      const out = pmremTexture(this.sky, n, float(1)).mul(Math.PI).toVar();
      for (const r of this.rooms) {
        const w = AmbientField.weight(r, p.add(n.mul(FACING))).toVar();
        If(w.greaterThan(0), () => {
          out.assign(mix(out, AmbientField.irradiance(r, p, n).mul(this.indoorGain), w));
        });
      }
      return out;
    })();
  }

  radianceAt(p: N, dir: N, rough: N, n: N = normalWorld): N {
    return Fn(() => {
      const out = pmremTexture(this.sky, dir, rough).toVar();
      for (const r of this.rooms) {
        const w = AmbientField.weight(r, p.add(n.mul(FACING))).toVar();
        If(w.greaterThan(0), () => {
          const d = getParallaxCorrectNormal(dir, r.size, r.probeAt);
          // Rough reflections see a wide area, so correcting them by position would only distort them.
          const e = mix(d.normalize(), dir, smoothstep(0.35, 0.9, rough)).normalize();
          out.assign(mix(out, pmremTexture(r.reflection!.texture, e, rough), w));
        });
      }
      return out;
    })();
  }

  override dispose(): void {
    super.dispose();
    this.rooms.forEach((r) => r.dispose());
    this.pmrem.dispose();
  }
}


let _black: DataTexture | null = null;
function blackPanorama(): DataTexture {
  if (!_black) {
    _black = new DataTexture(new Float32Array(16 * 8 * 4), 16, 8, RGBAFormat, FloatType);
    _black.mapping = EquirectangularReflectionMapping;
    _black.needsUpdate = true;
  }
  return _black;
}

class AmbientFieldNode extends AnalyticLightNode<AmbientField> {
  static get type() { return 'AmbientFieldNode'; }

  constructor(light: AmbientField | null = null) {
    super(light as AmbientField);
    this.updateType = NodeUpdateType.NONE;
  }

  override setup(builder: N): null {
    const field = this.light as AmbientField;
    const reflectAt = (n: N, rough: N) => {
      const r = positionViewDirection.negate().reflect(n);
      return pow4(rough).mix(r, n).normalize().transformDirection(cameraWorldMatrix);
    };
    builder.context.irradiance.addAssign(field.irradianceAt(positionWorld, normalWorld));
    builder.context.radiance.addAssign(field.radianceAt(positionWorld, reflectAt(normalView, roughness), roughness));
    const coat = builder.context.lightingModel.clearcoatRadiance;
    if (coat) coat.addAssign(field.radianceAt(positionWorld, reflectAt(clearcoatNormalView, clearcoatRoughness), clearcoatRoughness));
    return null;
  }
}

(AmbientField as N).registerNode(AmbientFieldNode);
