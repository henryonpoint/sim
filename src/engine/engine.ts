import {
  AgXToneMapping, Box3, DirectionalLight, Matrix4, GPUTimer, HalfFloatType, NearestFilter, PCFShadowMap, PerspectiveCamera, QuadMesh, NodeMaterial, RGFormat, RenderPipeline,
  MeshLambertNodeMaterial, RenderTarget, Scene, UnsignedByteType, Vector3, DataUtils, WebGPURenderer, type EventDispatcher, type Mesh, type Object3D,
} from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { AmbientField, FieldLight } from './ambient';
import { LampRig } from './lamps';
import { Materials } from './materials';
import { QUALITY, isLight, type Quality, type QualityName } from './quality';
import { Sky } from './sky';
import { Textures } from './textures';
import t, { type N } from './tsl';
import { STYLE } from '../config';

const { Fn, Loop, builtinAOContext, float, log2, max, mix, mrt, normalView, packNormalToRGB, pass, sample, screenUV, texture, unpackRGBToNormal, uv, renderOutput, vec2, vec3, vec4, velocity, uniform } = t;

export const VIEW_LAYER = 1;
/** Whatever darkens the sun and the lamps. Kept apart from VIEW, so furniture out of sight still casts when shadows are drawn again. */
const CAST_LAYER = 2;
/** People move, so they are left out of the shadows, which are drawn once and kept. */
export const PEOPLE_LAYER = 3;
/** Plain solids that only hold back light. */
const BLOCK_LAYER = 4;
export const CAST_MASK = (1 << CAST_LAYER) | (1 << BLOCK_LAYER);
/** Takes a mesh away for good. The renderer keeps what it knows about a mesh until the mesh itself says it is gone. */
export function drop(m: Mesh): void {
  m.removeFromParent();
  (m as unknown as EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' });
  m.geometry.dispose();
}
/** Marks something as part of the picture the player sees, and as something that casts if it does. */
export function inView(o: Object3D): void {
  o.layers.set(VIEW_LAYER);
  if (o.castShadow) o.layers.enable(CAST_LAYER);
}
/** Leaves something out of the picture and out of the shadows, because it is drawn as part of something else. */
export function stepAside(o: Object3D, aside: boolean): void {
  if (aside) { o.layers.disable(VIEW_LAYER); o.layers.disable(CAST_LAYER); return; }
  o.layers.enable(VIEW_LAYER);
  if (o.castShadow) o.layers.enable(CAST_LAYER);
}
export const blockOnly = (o: Object3D) => o.layers.set(BLOCK_LAYER);

/** How bright an average scene should look. Homes are mostly pale walls, which should read as pale. */
const KEY = 0.36;
/** Indoors nearly everything in view is pale, so the average has to sit higher for white to look white. */
const KEY_INDOORS = 0.56;
/** By lamplight a room should feel like evening, not like a shop. */
const KEY_EVENING = 0.3;

const STEP = Math.cos((0.3 * Math.PI) / 180);
const STEP_LIGHT = Math.cos((0.6 * Math.PI) / 180);
const _dir = new Vector3();

/**
 * Compiling a shader takes far longer than using it. The renderer throws one away
 * the moment nothing on screen needs it, which made every visit to another home,
 * and every undo, compile the same ones again. Here the latest few hundred stay.
 */
function keepShaders(renderer: WebGPURenderer, most = 400): void {
  const p = (renderer as unknown as { _pipelines?: Record<string, (x: { usedTimes: number }) => void> })._pipelines;
  if (!p?._releasePipeline || !p._releaseProgram) return;
  for (const name of ['_releasePipeline', '_releaseProgram']) {
    const release = p[name]!.bind(p);
    const idle = new Set<{ usedTimes: number }>();
    p[name] = (x) => {
      idle.delete(x);
      idle.add(x);
      if (idle.size <= most) return;
      const [oldest] = idle;
      idle.delete(oldest!);
      if (!oldest!.usedTimes) release(oldest!);
    };
  }
}

export class Engine {
  readonly scene = new Scene();
  /**
   * A second, much simpler world, used only to measure bounced light: plain colored
   * shapes for each floor, blocks for furniture, and the same sun, sky and lamps.
   * Measuring looks at it from hundreds of places, so it has to be a handful of draws.
   */
  readonly rough = new Scene();
  readonly roughMaterial = new MeshLambertNodeMaterial({ vertexColors: true });
  readonly camera = new PerspectiveCamera(62, 1, 0.06, 900);
  readonly renderer: WebGPURenderer;
  readonly materials = new Materials();
  /** Its shadows cover the whole lot in one drawing, which is kept until something moves. */
  readonly sun = new DirectionalLight(0xffffff, 1);
  /** The same sun, for light captures only: it sees the rough stand-ins the captures see. */
  readonly bakeSun = new DirectionalLight(0xffffff, 1);
  sky!: Sky;
  ambient!: AmbientField;
  lamps!: LampRig;
  quality: Quality;
  timer: GPUTimer | null = null;

  private pipeline!: RenderPipeline;
  private scenePass: N = null;
  private meter = new RenderTarget(16, 10, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  private meterQuad = new QuadMesh(undefined as never);
  private metering = false;
  private frame = 0;
  /** Average scene brightness as an eye would judge it, in log2. */
  private seen = 0;
  private hasSeen = false;
  readonly exposure = uniform(1);
  /** Player's own brightness preference, in stops. */
  exposureBias = 0;
  private key = Math.log2(KEY);
  private readonly sunAt = new Vector3();
  private aoNode: N = null;
  private disposables: { dispose(): void }[] = [];

  constructor(canvas: HTMLCanvasElement, name: QualityName, forceWebGL: boolean) {
    this.quality = QUALITY[name];
    this.renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL, powerPreference: 'high-performance' });
  }

  get backend(): 'WebGPU' | 'WebGL 2' {
    return (this.renderer.backend as N).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  }

  async init(): Promise<void> {
    const r = this.renderer;
    await r.init();
    keepShaders(r);
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    r.toneMapping = AgXToneMapping;
    this.materials.textures = new Textures(r, isLight(this.quality) ? 4 : 12);
    this.sky = new Sky(r, this.quality.sky);
    this.sky.update([0.5, 0.6, 0.6]);
    this.ambient = new AmbientField(r, this.sky.environment);
    this.lamps = new LampRig(this.scene, this.rough, this.ambient, ...this.quality.lamps, isLight(this.quality));
    this.scene.backgroundNode = this.sky.backgroundNode;
    this.scene.add(this.ambient, this.sun, this.sun.target);
    inView(this.ambient);
    inView(this.sun);
    this.rough.backgroundNode = this.sky.backgroundNode;
    this.rough.add(new FieldLight(this.ambient), this.bakeSun, this.bakeSun.target);
    const b = this.bakeSun.shadow;
    this.bakeSun.castShadow = true;
    b.autoUpdate = false;
    b.needsUpdate = true;
    Object.assign(b.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 120 });
    b.camera.layers.enable(BLOCK_LAYER);
    b.mapSize.setScalar(this.quality.bakeShadow);
    b.bias = -0.0004;
    b.normalBias = 0.02;
    this.camera.layers.set(VIEW_LAYER);
    this.camera.layers.enable(PEOPLE_LAYER);
    const s = this.sun.shadow;
    this.sun.castShadow = true;
    s.autoUpdate = false;
    s.camera.layers.mask = CAST_MASK;
    s.normalBias = 0.02;
    s.bias = -0.0003;
    s.radius = 1.4;
    s.mapSize.setScalar(this.quality.shadow);
    this.buildPipeline();
    this.resize();
    try { this.timer = new GPUTimer(r); } catch { this.timer = null; }
  }

  setQuality(name: QualityName): void {
    this.quality = QUALITY[name];
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.sun.shadow.mapSize.setScalar(this.quality.shadow);
    this.fitSun();
    this.buildPipeline();
    this.resize();
  }

  private buildPipeline(): void {
    const q = this.quality;
    const { scene, camera } = this;
    this.pipeline?.dispose();
    this.pipeline = new RenderPipeline(this.renderer);
    const scenePass = pass(scene, camera);
    this.scenePass = scenePass;
    this.disposables.push(scenePass);
    let color: N = scenePass;

    if (q.ao) {
      const pre = pass(scene, camera, { type: UnsignedByteType });
      pre.transparent = false;
      pre.setMRT(mrt({ output: packNormalToRGB(normalView), velocity }));
      const v = pre.getTexture('velocity');
      v.type = HalfFloatType;
      v.format = RGFormat;
      const depth = pre.getTextureNode('depth');
      const normal = sample((at: N) => unpackRGBToNormal(pre.getTextureNode().sample(at)));
      const occ = ao(depth, normal, camera) as N;
      occ.resolutionScale = q.aoScale;
      occ.samples.value = q.aoSamples;
      occ.radius.value = 0.55;
      occ.scale.value = 1.25;
      occ.thickness.value = 0.6;
      occ.useTemporalFiltering = true;
      this.aoNode = occ;
      scenePass.contextNode = builtinAOContext(occ.getTextureNode().sample(screenUV).r);
      color = traa(scenePass, depth, pre.getTextureNode('velocity'), camera) as N;
      this.disposables.push(pre, occ, color);
    } else {
      scenePass.options.samples = q.samples;
      this.aoNode = null;
    }

    // Exposure must not touch alpha, or the output step would undo it before tone mapping.
    const exposed = vec4(color.rgb.mul(this.exposure), 1);
    const glare = q.bloom ? bloom(exposed, 0.12, 0.5, 2.2) as N : null;
    if (glare) this.disposables.push(glare);
    // Film look: tone mapping first, then a touch of contrast and color, as a photographer would.
    this.pipeline.outputColorTransform = false;
    const shown = renderOutput(glare ? vec4(exposed.rgb.add(glare.rgb), 1) : exposed).toVar();
    const curve = mix(shown.rgb, shown.rgb.mul(shown.rgb).mul(float(3).sub(shown.rgb.mul(2))), STYLE.contrast).toVar();
    const gray = curve.dot(vec3(0.2126, 0.7152, 0.0722));
    this.pipeline.outputNode = vec4(mix(vec3(gray), curve, STYLE.saturation).clamp(0, 1), 1);

    // A tiny picture of the scene's brightness, read back a few times a second.
    const src = scenePass.getTextureNode();
    const m = new NodeMaterial();
    m.depthTest = m.depthWrite = false;
    m.outputNode = Fn(() => {
      const sum = float(0).toVar();
      Loop(4, 4, ({ i, j }: N) => {
        const o = vec2(float(i).add(0.5).div(4).sub(0.5).div(16), float(j).add(0.5).div(4).sub(0.5).div(10));
        const c = texture(src.value, uv().add(o)).level(0).rgb;
        sum.addAssign(log2(max(c.dot(vec3(0.2126, 0.7152, 0.0722)), 1e-6)));
      });
      return vec4(sum.div(16), 0, 0, 1);
    })();
    (this.meterQuad.material as NodeMaterial | null)?.dispose?.();
    this.meterQuad.material = m;
  }

  /** Share of full resolution in use; lowered when the computer cannot keep up. */
  detail = 1;
  resize(): void {
    const c = this.renderer.domElement;
    const w = c.clientWidth || innerWidth;
    const h = c.clientHeight || innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, Math.max(this.quality.maxPixelRatio, Math.sqrt(this.quality.pixels / (w * h)))) * this.quality.scale * this.detail);
    this.renderer.setSize(w, h, false);
  }

  /** Points the sun and repaints the sky. Returns true when the light really changed. */
  setSun(dir: [number, number, number]): boolean {
    // While time runs the sun moves in small steps the eye cannot follow; each one repaints the sky and redraws every shadow.
    if (this.sunAt.dot(_dir.set(...dir)) > (isLight(this.quality) ? STEP_LIGHT : STEP)) return false;
    this.sunAt.copy(_dir);
    this.sky.update(dir);
    const { sun } = this.sky.light;
    const peak = Math.max(...sun);
    const moon = peak < 0.02;
    // After dusk the same light stands in for the moon, high in the south-east.
    const d = moon ? new Vector3(0.45, 0.75, 0.5).normalize() : new Vector3(...dir);
    this.sunFrom.copy(d);
    if (moon) {
      this.sun.color.setRGB(0.62, 0.75, 1);
      this.sun.intensity = 0.012 * (this.sky as N).night.value;
    } else {
      // Low sun is softened toward white, so evenings glow without turning grass to straw.
      const soft = (v: number) => v / peak + (1 - v / peak) * STYLE.softSun;
      this.sun.color.setRGB(soft(sun[0]), soft(sun[1]), soft(sun[2]));
      this.sun.intensity = peak;
    }
    const total = this.sky.light.total;
    this.ambient.guess.value.setRGB(total[0] * 0.045, total[1] * 0.043, total[2] * 0.04);
    this.bakeSun.position.copy(this.bakeSun.target.position).addScaledVector(d, 60);
    this.bakeSun.updateMatrixWorld();
    this.bakeSun.shadow.needsUpdate = true;
    this.bakeSun.color.copy(this.sun.color);
    this.bakeSun.intensity = this.sun.intensity;
    this.fitSun();
    return true;
  }

  /** Aims the light-capture shadows at the house, whatever its size. */
  fitBake(center: [number, number, number], radius: number): void {
    const move = new Vector3(...center).sub(this.bakeSun.target.position);
    this.bakeSun.target.position.add(move);
    this.bakeSun.position.add(move);
    this.bakeSun.target.updateMatrixWorld();
    this.bakeSun.updateMatrixWorld();
    const c = this.bakeSun.shadow.camera;
    const r = Math.max(8, Math.ceil(radius));
    c.left = c.bottom = -r;
    c.right = c.top = r;
    c.updateProjectionMatrix();
    this.bakeSun.shadow.needsUpdate = true;
  }

  indoors = false;
  /** Dark walls around the player, in stops: the picture is not brightened to make them pale. */
  shade = 0;

  /** The part of the world the sun's shadows have to cover. */
  private readonly lit = new Box3(new Vector3(-20, 0, -20), new Vector3(20, 9, 20));
  coverSun(x: number, z: number, top: number, low = -0.5): void {
    this.lit.min.set(-x, low, -z);
    this.lit.max.set(x, top, z);
    this.fitSun();
  }
  /** Wraps the shadow map as tightly around the lot as the sun's direction allows. */
  private fitSun(): void {
    const { sun, lit } = this;
    const c = sun.shadow.camera;
    lit.getCenter(sun.target.position);
    sun.position.copy(sun.target.position).addScaledVector(this.sunFrom, 80);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    const look = new Matrix4().lookAt(sun.position, sun.target.position, c.up).setPosition(sun.position).invert();
    const box = new Box3();
    const p = new Vector3();
    for (const x of [lit.min.x, lit.max.x]) for (const y of [lit.min.y, lit.max.y]) for (const z of [lit.min.z, lit.max.z]) box.expandByPoint(p.set(x, y, z).applyMatrix4(look));
    Object.assign(c, { left: box.min.x, right: box.max.x, bottom: box.min.y, top: box.max.y, near: Math.max(0.1, -box.max.z - 1), far: -box.min.z + 1 });
    c.updateProjectionMatrix();
    // One dot of the map covers this many meters. Surfaces the sun only grazes need about that much slack, or they shade themselves in stripes.
    sun.shadow.normalBias = (1.9 * Math.max(c.right - c.left, c.top - c.bottom)) / this.quality.shadow;
    this.sunStale = true;
  }
  /** Points at the sun. */
  readonly sunFrom = new Vector3(0, 1, 0);
  private sunStale = true;
  private sunAge = 99;
  /** Something that holds back the sun has moved. */
  refreshSun(): void { this.sunStale = true; }

  render(dt: number): void {
    this.frame++;
    // Drawing the sun's shadows is a second drawing of the whole lot. While a door swings or time runs, every few frames is enough.
    if (this.sunStale && ++this.sunAge > (isLight(this.quality) ? 5 : 3)) { this.sun.shadow.needsUpdate = true; this.sunStale = false; this.sunAge = 0; }
    this.adapt(dt);
    this.pipeline.render();
    if (this.frame % 12 === 0 && !this.metering) void this.measure();
  }

  private async measure(): Promise<void> {
    this.metering = true;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.meter);
    this.meterQuad.render(r);
    r.setRenderTarget(prev);
    try {
      const px = (await r.readRenderTargetPixelsAsync(this.meter, 0, 0, 16, 10)) as Uint16Array | Float32Array;
      const values: [number, number][] = [];
      for (let y = 0; y < 10; y++) for (let x = 0; x < 16; x++) {
        const raw = px[(y * 16 + x) * 4]!;
        const v = px instanceof Uint16Array ? DataUtils.fromHalfFloat(raw) : raw;
        const dx = (x - 7.5) / 8;
        const dy = (y - 4.5) / 5;
        if (Number.isFinite(v)) values.push([v, Math.exp(-(dx * dx + dy * dy) * 1.1)]);
      }
      values.sort((a, b) => a[0] - b[0]);
      // Ignore the darkest corners and the brightest glare, like an eye does.
      const keep = values.slice(Math.floor(values.length * 0.12), Math.ceil(values.length * 0.94));
      const w = keep.reduce((s, v) => s + v[1], 0);
      if (w > 0) {
        const target = keep.reduce((s, v) => s + v[0] * v[1], 0) / w;
        if (!this.hasSeen) this.seen = target;
        this.hasSeen = true;
        this.target = target;
      }
    } finally {
      this.metering = false;
    }
  }
  private target = 0;

  private adapt(dt: number): void {
    // Eyes adjust to brightness faster than to darkness.
    const rate = this.target > this.seen ? 2.6 : 1.3;
    this.seen += (this.target - this.seen) * (1 - Math.exp(-dt * rate));
    this.key += (this.wantKey() - this.key) * (1 - Math.exp(-dt * 2));
    const avg = Math.max(-10.5, Math.min(5.5, this.seen));
    // Night should still read as night: hold back as the scene gets darker.
    const ease = 0.3 * Math.max(0, -3.2 - avg);
    this.exposure.value = 2 ** (this.key - avg - ease + this.exposureBias);
  }

  /** Draws once unseen and reads the brightness, so the first visible frame is already exposed correctly. */
  async firstLook(): Promise<void> {
    this.render(0);
    while (this.metering) await new Promise((r) => setTimeout(r, 4));
    await this.measure();
    this.settleExposure();
  }

  private wantKey(): number {
    if (!this.indoors) return Math.log2(KEY);
    const day = Math.min(1, this.sky.light.total[1] / 3);
    return Math.log2(KEY_EVENING + (KEY_INDOORS - KEY_EVENING) * day) - this.shade;
  }

  /** Jumps straight to the right exposure, for loading and photos. */
  settleExposure(): void {
    this.key = this.wantKey();
    this.seen = this.target;
  }

  /** Average brightness the eye is adapted to, in the same units as light. */
  get seenLight(): number {
    return 2 ** this.seen;
  }

  /** Compiles every material before the first frame so nothing hitches later. */
  async warm(): Promise<void> {
    // Exactly the way the picture is drawn; anything else would only be compiled a second time.
    await this.scenePass.compileAsync(this.renderer);
  }

  get exposureValue(): number {
    return this.exposure.value as number;
  }

  get aoStrength(): N {
    return this.aoNode;
  }
}
