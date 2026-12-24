import {
  AnalyticLightNode, Box3, Color, DataArrayTexture, DataTexture, EquirectangularReflectionMapping, FloatType, HalfFloatType, Light, LinearFilter, NearestFilter, NodeUpdateType, PMREMGenerator,
  RedFormat, RenderTarget3D, RGBAFormat, UnsignedByteType, Vector3, Vector4, type CubeRenderTarget, type Scene, type Texture, type WebGPURenderer,
} from 'three/webgpu';
import { STYLE } from '../config';
import t, { type N } from './tsl';
import { LightProbeGrid } from 'three/addons/lighting/LightProbeGrid.js';
import type { RoomVolume, Storey } from '../build/building';
import { contains, interiorPoint, segmentDistance } from '../model/rooms';
import type { Vec2 } from '../model/types';
import { drawRoomMap } from './roommap';

const {
  Fn, If, cameraWorldMatrix, clearcoatNormalView, clearcoatRoughness, float, floor, getParallaxCorrectNormal, int, ivec2, mix,
  normalView, normalWorld, pmremTexture, positionViewDirection, positionWorld, pow4, renderGroup, roughness, smoothstep,
  texture, texture3D, uniform, uniformArray, vec3, vec4,
} = t;

const calm = (c: N): N => mix(vec3(c.dot(vec3(0.2126, 0.7152, 0.0722))), c, STYLE.bounceColor);

/** A surface belongs to the space it faces: look this far off it to find which one. */
const FACING = 0.09;
const MAX_ROOMS = 96;
const STRIP = 256;
const ATLAS: [number, number, number] = [160, 64, 7 * 26];
const MAX_PROBES = 700;

/** A probe grid that keeps every probe inside the room, whatever the room's shape. */
class RoomGrid extends LightProbeGrid {
  constructor(size: Vector3, n: [number, number, number], private readonly at: Vector3[]) { super(size.x, size.y, size.z, ...n); }
  override getProbePosition(ix: number, iy: number, iz: number, target: Vector3): Vector3 {
    const r = this.resolution;
    return target.copy(this.at[ix + iz * r.x + iy * r.x * r.z]!);
  }
  /** The field supplies earlier bounces itself. Adding a grid light here would recompile every material. */
  _updateBounceGrid(): void {}
}

/** Bounced light for one room, rebaked a few probes at a time and faded in, so light never pops. */
class RoomLight {
  readonly grid: RoomGrid;
  readonly count: number;
  readonly n: [number, number, number];
  readonly min: Vector3;
  readonly size: Vector3;
  readonly probeAt: Vector3;
  slot: [number, number] | null = null;
  blend = 0;
  ready = 0;
  target = 0;
  cursor = 0;
  /** Whole passes still to run. Each pass adds one more bounce. */
  pending = 0;
  passes = 0;

  constructor(readonly room: RoomVolume, spacing: number) {
    this.min = new Vector3(...room.min);
    this.size = new Vector3(...room.max).sub(this.min);
    const s = this.size;
    const fit = () => [s.x, s.y, s.z].map((v, i) => Math.max(2, Math.min(i === 2 ? 24 : 40, Math.round(v / (i === 1 ? Math.min(spacing, 0.9) : spacing))))) as [number, number, number];
    while (fit().reduce((p, q) => p * q) > MAX_PROBES) spacing *= 1.12;
    this.n = fit();
    const n = this.n;
    this.count = n[0] * n[1] * n[2];
    const middle = interiorPoint({ polygon: room.polygon, holes: room.holes, center: center(room.polygon) });
    const spots: Vec2[] = [];
    for (let k = 0; k < n[2]; k++) for (let i = 0; i < n[0]; i++) spots.push(inside(room, [this.min.x + ((i + 0.5) * s.x) / n[0], this.min.z + ((k + 0.5) * s.z) / n[2]], middle));
    const at: Vector3[] = [];
    for (let j = 0; j < n[1]; j++) for (const p of spots) at.push(new Vector3(p[0], this.min.y + ((j + 0.5) * s.y) / n[1], p[1]));
    this.grid = new RoomGrid(s, n, at);
    this.probeAt = new Vector3(middle[0], this.min.y + 1.45, middle[1]);
  }

  get left(): number { return Math.max(0, this.pending * this.count - this.cursor); }
  get key(): string { return keyOf(this.room); }
}

const keyOf = (r: RoomVolume) => JSON.stringify([r.min, r.max, r.polygon, r.holes].flat(4).map((v) => Math.round((v as number) * 500)));
const center = (p: Vec2[]): Vec2 => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];

function inside(room: RoomVolume, p: Vec2, fallback: Vec2): Vec2 {
  const loops = [room.polygon, ...room.holes];
  const ok = (q: Vec2, gap: number) => contains(room.polygon, q) && !room.holes.some((h) => contains(h, q)) && loops.every((l) => l.every((a, i) => segmentDistance(q, a, l[(i + 1) % l.length]!) > gap));
  if (ok(p, 0.12)) return p;
  for (let r = 0.1; r < 6; r += 0.12) for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const q: Vec2 = [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r];
    if (ok(q, 0.14)) return q;
  }
  return fallback;
}

/** Sharp reflections exist for the room you are in and the one you just left; other rooms use their soft light. */
interface Mirror { room: RoomLight | null; target: CubeRenderTarget | null; node: N; id: N; at: N; size: N; used: number }

/**
 * All indirect light in one place: the sky outside, and each room's own bounced
 * light and reflections inside. A small map says which room every spot belongs
 * to, so any number of rooms costs the same and light never leaks through walls.
 */
export class AmbientField extends Light {
  readonly isAmbientField = true;
  rooms: RoomLight[] = [];
  /** 1 while the roof is off in build mode: everything is lit like outdoors. */
  readonly open = uniform(0).setGroup(renderGroup);
  /** Light in a room nobody has measured yet. */
  readonly guess = uniform(new Color(0, 0, 0)).setGroup(renderGroup);
  readonly indoorGain = uniform(1).setGroup(renderGroup);
  private readonly pmrem: PMREMGenerator;
  private readonly data: Vector4[] = Array.from({ length: MAX_ROOMS * 3 }, () => new Vector4());
  private readonly dataNode = uniformArray(this.data, 'vec4').setGroup(renderGroup);
  private readonly strip: number[] = new Array(STRIP).fill(0);
  private readonly stripNode = uniformArray(this.strip, 'float').setGroup(renderGroup);
  /** Bottom of the lowest storey, strip steps per meter. */
  private readonly rise = uniform(new Vector3(0, 1, 0)).setGroup(renderGroup);
  /** Map corner x, z, and cells per meter. */
  private readonly place = uniform(new Vector4(0, 0, 1, 0)).setGroup(renderGroup);
  private readonly dims = uniform(new Vector3(1, 1, 1)).setGroup(renderGroup);
  private map: DataArrayTexture;
  private readonly mapNode: N;
  private readonly atlas: [RenderTarget3D, RenderTarget3D];
  private readonly atlasNode: [N, N];
  private readonly mirrors: Mirror[];
  private current: RoomLight | null = null;
  private clock = 0;
  /** WebGL keeps rendered textures upside down and turns them over when reading. */
  private readonly flipped: boolean;
  /** Called around each capture so lamps can be set for the room being measured. */
  beforeBake: (room: number) => void = () => {};
  afterBake: () => void = () => {};
  /** Leaves out what a room cannot see while it is measured. */
  isolate: (room: number) => () => void = () => () => {};

  constructor(private readonly renderer: WebGPURenderer, private readonly sky: Texture) {
    super(0xffffff, 1);
    (this as { type: string }).type = 'AmbientField';
    this.pmrem = new PMREMGenerator(renderer);
    this.flipped = !(renderer.backend as N).isWebGPUBackend;
    this.map = this.emptyMap(1, 1, 1, new Uint8Array(1));
    this.mapNode = texture(this.map);
    const make = () => {
      const r = new RenderTarget3D(...ATLAS, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false });
      renderer.initRenderTarget(r);
      return r;
    };
    this.atlas = [make(), make()];
    this.atlasNode = [texture3D(this.atlas[0].texture), texture3D(this.atlas[1].texture)];
    this.mirrors = [0, 1].map(() => {
      const target = this.pmrem.fromEquirectangular(blackPanorama());
      return { room: null, target, node: target.texture, id: uniform(-1).setGroup(renderGroup), at: uniform(new Vector3()).setGroup(renderGroup), size: uniform(new Vector3(1, 1, 1)).setGroup(renderGroup), used: 0 };
    });
  }

  private emptyMap(w: number, h: number, d: number, data: Uint8Array): DataArrayTexture {
    const m = new DataArrayTexture(data as Uint8Array<ArrayBuffer>, w, h, d);
    m.format = RedFormat;
    m.type = UnsignedByteType;
    m.minFilter = m.magFilter = NearestFilter;
    m.unpackAlignment = 1;
    m.needsUpdate = true;
    return m;
  }

  private readonly worn: DataArrayTexture[] = [];
  /** Takes a new floor plan. Rooms that did not change keep their light. */
  setRooms(storeys: Storey[], spacing: number): void {
    // The tops of moldings look just past the ceiling; that still counts as the room.
    storeys = storeys.map((s, i) => (i === storeys.length - 1 ? { ...s, y1: s.y1 + 0.25 } : s));
    const known = new Map(this.rooms.map((r) => [r.key, r]));
    const rooms = storeys.flatMap((s) => s.rooms).slice(0, MAX_ROOMS);
    const next = rooms.map((r) => {
      const old = known.get(keyOf(r));
      if (!old) return new RoomLight(r, spacing);
      known.delete(keyOf(r));
      (old as { room: RoomVolume }).room = r;
      return old;
    });
    for (const r of known.values()) r.grid.dispose();
    this.rooms = next;
    if (this.current && !next.includes(this.current)) this.current = null;
    for (const m of this.mirrors) if (m.room && !next.includes(m.room)) m.room = null;
    this.pack();
    const id = new Map(rooms.map((r, i) => [r, i + 1]));
    const map = drawRoomMap(storeys.map((s) => ({ y0: s.y0, y1: s.y1, outline: s.outline, rooms: s.rooms.filter((r) => id.has(r)).map((r) => ({ id: id.get(r)!, polygon: r.polygon })) })));
    const image = this.map.image as { width: number; height: number; depth: number; data: Uint8Array };
    if (image.width === map.width && image.height === map.height && image.depth === map.layers) { image.data.set(map.data); this.map.needsUpdate = true; } else {
      const old = this.map;
      this.map = this.emptyMap(map.width, map.height, map.layers, map.data);
      this.mapNode.value = this.map;
      // Frames already on their way may still read the old one, so it goes a few changes later.
      this.worn.push(old);
      if (this.worn.length > 3) this.worn.shift()!.dispose();
    }
    this.place.value.set(map.origin[0], map.origin[1], 1 / map.cell, 0);
    this.dims.value.set(map.width, map.height, map.layers);
    const y0 = storeys[0]?.y0 ?? 0;
    const top = storeys[storeys.length - 1]?.y1 ?? 1;
    this.rise.value.set(y0, STRIP / (top - y0), 0);
    for (let i = 0; i < STRIP; i++) {
      const y = y0 + ((i + 0.5) * (top - y0)) / STRIP;
      this.strip[i] = Math.max(0, storeys.findIndex((s) => y < s.y1));
    }
    this.write();
  }

  private pack(): void {
    const [W, H] = ATLAS;
    const taken = new Uint8Array(W * H);
    const mark = (r: RoomLight, x: number, y: number) => { for (let j = 0; j < r.n[1]; j++) taken.fill(1, (y + j) * W + x, (y + j) * W + x + r.n[0]); };
    for (const r of this.rooms) if (r.slot) mark(r, ...r.slot);
    for (const r of this.rooms) {
      if (r.slot) continue;
      search: for (let y = 0; y + r.n[1] <= H; y++) for (let x = 0; x + r.n[0] <= W; x++) {
        let free = true;
        for (let j = 0; j < r.n[1] && free; j++) for (let i = 0; i < r.n[0]; i++) if (taken[(y + j) * W + x + i]) { free = false; x += i; break; }
        if (free) { r.slot = [x, y]; mark(r, x, y); break search; }
      }
    }
  }

  private write(): void {
    this.rooms.forEach((r, i) => {
      this.data[i * 3]!.set(r.min.x, r.min.y, r.min.z, r.ready);
      this.data[i * 3 + 1]!.set(r.size.x, r.size.y, r.size.z, r.blend + (r.slot ? r.slot[1] * 2 : 0));
      this.data[i * 3 + 2]!.set(...r.n, r.slot?.[0] ?? 0);
    });
    for (const m of this.mirrors) m.id.value = m.room ? this.rooms.indexOf(m.room) + 1 : -1;
  }

  /** Something changed: bring bounced light up to date over the next moments, everywhere or only in some rooms. */
  invalidate(passes = 3, only?: Set<number>): void {
    for (const [i, r] of this.rooms.entries()) { if (only && !only.has(i)) continue; if (!r.pending) r.passes = 0; r.pending = Math.max(r.pending, passes); }
  }
  invalidateNew(passes = 4): void {
    for (const r of this.rooms) if (!r.ready) { r.passes = 0; r.pending = Math.max(r.pending, passes); }
  }

  get settled(): boolean { return this.rooms.every((r) => r.pending === 0 && r.blend === r.target); }
  get remaining(): number { return this.rooms.reduce((n, r) => n + r.left, 0); }

  roomIndexAt(x: number, y: number, z: number): number {
    return this.rooms.findIndex((r) => y > r.room.min[1] - 0.15 && y < r.room.max[1] + 0.1 && contains(r.room.polygon, [x, z]) && !r.room.holes.some((h) => contains(h, [x, z])));
  }

  /** Measurements still missing before these rooms have been gone over this many times. */
  lacking(rooms: Set<number>, passes: number): number {
    return this.rooms.reduce((n, r, i) => (rooms.has(i) && r.pending ? n + Math.max(0, (passes - r.passes) * r.count - r.cursor) : n), 0);
  }

  /** With `only`, no other room is measured for now. */
  step(scene: Scene, budget: number, dt: number, eye: Vector3, only?: Set<number>): void {
    this.clock++;
    const here = this.rooms[this.roomIndexAt(eye.x, eye.y, eye.z)] ?? null;
    let busy = false;
    for (const r of this.rooms) {
      if (r.blend !== r.target) {
        const d = r.target - r.blend;
        r.blend += Math.sign(d) * Math.min(Math.abs(d), dt / 0.35);
        if (r.ready < 1) { r.ready = Math.min(1, r.ready + dt / 0.35); if (r.blend === r.target) r.ready = 1; }
        busy = true;
      }
    }
    if (busy) this.write();
    if (here && here !== this.current) { this.current = here; if (here.ready) this.reflect(scene, here); }
    // One room at a time: yours first, then the nearest, and every room once before any gets its second bounce.
    const far = (r: RoomLight) => r.passes * 1000 + (r === here ? 0 : r.probeAt.distanceTo(eye)) - (r.cursor ? 1e6 : 0);
    const r = this.rooms.filter((q, i) => (!only || only.has(i)) && q.pending > 0 && q.blend === q.target).sort((p, q) => far(p) - far(q))[0];
    if (!r || !r.slot) { if (r) r.pending = 0; return; }
    const n = Math.min(budget, r.count - r.cursor);
    this.capture(scene, r, n);
    r.cursor += n;
    if (r.cursor < r.count) return;
    r.cursor = 0;
    r.pending--;
    r.passes++;
    const next = 1 - r.target;
    const src = r.grid.texture!;
    this.renderer.copyTextureToTexture(src, this.atlas[next]!.texture, new Box3(new Vector3(), new Vector3(r.n[0], r.n[1], 7 * (r.n[2] + 2))), new Vector3(r.slot[0], this.flipped ? ATLAS[1] - r.n[1] - r.slot[1] : r.slot[1], 0));
    r.target = next;
    if (dt > 1) { r.blend = r.target; r.ready = 1; this.write(); }
    if (r === this.current || !this.current) this.reflect(scene, r);
  }

  private baking<T>(scene: Scene, r: RoomLight, fn: () => T): T {
    const open = this.open.value;
    this.open.value = 0;
    const back = this.isolate(this.rooms.indexOf(r));
    this.beforeBake(this.rooms.indexOf(r) + 1);
    // The capture would redraw every lamp's shadows on every call; ours are already right.
    const own = scene as unknown as { traverse?: unknown };
    own.traverse = () => {};
    try { return fn(); } finally {
      delete own.traverse;
      this.open.value = open;
      this.afterBake();
      back();
    }
  }

  private capture(scene: Scene, r: RoomLight, n: number): void {
    this.baking(scene, r, () => r.grid.bake(this.renderer, scene, { cubemapSize: 16, near: 0.04, far: 60, start: r.cursor, count: n }));
  }

  private reflect(scene: Scene, r: RoomLight): void {
    const m = this.mirrors.find((q) => q.room === r) ?? this.mirrors.reduce((p, q) => (p.used <= q.used ? p : q));
    m.used = this.clock;
    m.room = r;
    m.at.value.copy(r.probeAt);
    m.size.value.copy(r.size);
    m.target = this.baking(scene, r, () => this.pmrem.fromScene(scene, 0, 0.05, 80, { size: 256, position: r.probeAt, renderTarget: m.target }));
    this.write();
  }

  /** The number of the room a spot belongs to, 0 for outdoors. */
  roomAt(p: N): N {
    return Fn(() => {
      const c = p.xz.sub(this.place.xy).mul(this.place.z).toVar();
      const h = p.y.sub(this.rise.x).mul(this.rise.y).toVar();
      const id = float(0).toVar();
      If(c.x.greaterThan(0).and(c.y.greaterThan(0)).and(c.x.lessThan(this.dims.x)).and(c.y.lessThan(this.dims.y)).and(h.greaterThan(0)).and(h.lessThan(STRIP)), () => {
        const layer = int(this.stripNode.element(int(h)));
        id.assign(floor(this.mapNode.load(ivec2(c)).depth(layer).x.mul(255).add(0.5)));
      });
      return id;
    })();
  }

  private irradiance(id: N, p: N, n: N): N {
    const k = int(id).sub(1).mul(3).toVar();
    const a = this.dataNode.element(k).toVar();
    const b = this.dataNode.element(k.add(1)).toVar();
    const c = this.dataNode.element(k.add(2)).toVar();
    const res = c.xyz;
    const row = floor(b.w.div(2).add(0.001)).toVar();
    // Rows are packed as twice their number so the blend (0 to 1) fits beside them.
    const blend = b.w.sub(row.mul(2)).clamp(0, 1);
    const half = vec3(0.5).div(res);
    const uvw = p.add(n.mul(b.xyz.div(res)).mul(0.5)).sub(a.xyz).div(b.xyz).clamp(half, half.oneMinus()).toVar();
    const deep = res.z.add(2).toVar();
    const x = c.w.add(uvw.x.mul(res.x)).div(ATLAS[0]);
    const y = row.add(uvw.y.mul(res.y)).div(ATLAS[1]);
    const z = uvw.z.mul(res.z).add(1).toVar();
    const slice = (i: number): N => {
      const at = vec3(x, y, z.add(deep.mul(i)).div(ATLAS[2]));
      // Two measurements exist only while one fades into the next; the rest of the time a single read is enough.
      const out = vec4(0).toVar();
      If(blend.lessThan(0.001), () => { out.assign(this.atlasNode[0].sample(at).level(0)); })
        .ElseIf(blend.greaterThan(0.999), () => { out.assign(this.atlasNode[1].sample(at).level(0)); })
        .Else(() => { out.assign(mix(this.atlasNode[0].sample(at).level(0), this.atlasNode[1].sample(at).level(0), blend)); });
      return out;
    };
    // The soft part of the light only: which side is brighter. Finer detail is invisible on matte walls and costs twice as much.
    const [s0, s1, s2] = [0, 1, 2].map(slice) as [N, N, N];
    const soft = s0.xyz.mul(0.886227).add(vec3(s0.w, s1.xy).mul(n.y).add(vec3(s1.zw, s2.x).mul(n.z)).add(s2.yzw.mul(n.x)).mul(1.023328));
    return calm(mix(vec3(this.guess), soft.max(vec3(0)), a.w)).mul(this.indoorGain);
  }

  irradianceAt(p: N, n: N): N {
    return Fn(() => {
      const id = this.roomAt(p.add(n.mul(FACING))).mul(this.open.oneMinus()).toVar();
      const out = vec3(0).toVar();
      If(id.greaterThan(0.5), () => { out.assign(this.irradiance(id, p, n)); })
        .Else(() => { out.assign(pmremTexture(this.sky, n, float(1)).mul(Math.PI)); });
      return out;
    })();
  }

  radianceAt(p: N, dir: N, rough: N, n: N = normalWorld): N {
    return Fn(() => {
      const id = this.roomAt(p.add(n.mul(FACING))).mul(this.open.oneMinus()).toVar();
      const out = vec3(0).toVar();
      const mirror = (m: Mirror) => {
        const d = getParallaxCorrectNormal(dir, m.size, m.at);
        // Rough reflections see a wide area, so correcting them by position would only distort them.
        const e = mix(d.normalize(), dir, smoothstep(0.35, 0.9, rough)).normalize();
        const seen = pmremTexture(m.node, e, rough).toVar();
        // Clear mirrors keep true colors; soft reflections are part of the room's light.
        out.assign(mix(seen.rgb, calm(seen.rgb), smoothstep(0.1, 0.5, rough)));
      };
      If(id.lessThan(0.5), () => { out.assign(pmremTexture(this.sky, dir, rough)); })
        .ElseIf(id.equal(this.mirrors[0]!.id), () => mirror(this.mirrors[0]!))
        .ElseIf(id.equal(this.mirrors[1]!.id), () => mirror(this.mirrors[1]!))
        .Else(() => { out.assign(this.irradiance(id, p, dir).div(Math.PI)); });
      return out;
    })();
  }

  override dispose(): void {
    super.dispose();
    this.rooms.forEach((r) => r.grid.dispose());
    this.atlas.forEach((a) => a.dispose());
    this.map.dispose();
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

/** The same light for a second scene; a light can only be in one. */
export class FieldLight extends Light {
  constructor(readonly field: AmbientField) { super(0xffffff, 1); (this as { type: string }).type = 'FieldLight'; }
}

class AmbientFieldNode extends AnalyticLightNode<Light> {
  static get type() { return 'AmbientFieldNode'; }

  constructor(light: Light | null = null) {
    super(light as Light);
    this.updateType = NodeUpdateType.NONE;
  }

  override setup(builder: N): null {
    const field = this.light instanceof FieldLight ? this.light.field : this.light as AmbientField;
    if (builder.material.isMeshLambertNodeMaterial) { builder.context.irradiance.addAssign(field.irradianceAt(positionWorld, normalWorld)); return null; }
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
(FieldLight as N).registerNode(AmbientFieldNode);
