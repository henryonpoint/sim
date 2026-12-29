import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, FloatType, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, MeshLambertNodeMaterial, NearestFilter, NoColorSpace, RGBAFormat, type Texture, TextureLoader } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import t, { type N } from '../engine/tsl';
import { type Dye, dyes, isDress, type Kind, type Look, PRINTS } from './looks';
export type { Look } from './looks';

type Packed = [count: number, at: number, bytes: number];
interface PartDoc { n: number; v: [number, number]; near: Packed; far: Packed; moves?: [number, number]; low: number; /** Where an open coat ends; `low` is its shirt. */ hem?: number; high: number; group?: string; hides?: [[number, number], [number, number]] }
interface KindDoc { at: Record<string, [number, number, number]>; skin: { near: PartDoc; far: PartDoc }; cap: PartDoc; faces: Record<string, PartDoc>; clothes: Record<string, PartDoc> }
interface Doc { stride: number; move: number; joints: string[]; kinds: Record<Kind, KindDoc>; fringe: Record<string, PartDoc | null>; back: Record<string, PartDoc | null>; extras: Record<string, PartDoc> }
interface Shape { n: number; data: DataView; moves: Int8Array | null; near: Uint32Array; far: Uint32Array }
let all: { doc: Doc; data: ArrayBuffer; at: number; sheet: Texture; shapes: Map<PartDoc, Shape> } | null = null;
let once: Promise<void> | null = null;

/** The bodies, faces, hair and clothes everyone is put together from. `small` is for devices that are short of memory. */
export function loadPeople(small = false): Promise<void> {
  return (once ??= (async () => {
    const base = `${import.meta.env.BASE_URL}assets/`;
    const [data, sheet] = await Promise.all([
      fetch(`${base}people.bin`).then((r) => { if (!r.ok) throw new Error(`people.bin: ${r.status}`); return r.arrayBuffer(); }),
      new TextureLoader().loadAsync(`${base}people${small ? '-small' : ''}.webp`),
      MeshoptDecoder.ready,
    ]);
    sheet.colorSpace = NoColorSpace;
    sheet.flipY = false;
    sheet.wrapS = sheet.wrapT = ClampToEdgeWrapping;
    sheet.magFilter = LinearFilter;
    sheet.minFilter = LinearMipmapLinearFilter;
    sheet.anisotropy = 4;
    sheet.needsUpdate = true;
    const n = new DataView(data).getUint32(0, true);
    all = { doc: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as Doc, data, at: 4 + n, sheet, shapes: new Map() };
  })().catch((e: unknown) => { once = null; throw e; }));
}
export const doc = (): Doc => { if (!all) throw new Error('People are not loaded'); return all.doc; };
export const jointsOf = (kind: Kind): KindDoc['at'] => doc().kinds[kind].at;

const bytes = ([at, n]: readonly [number, number]) => new Uint8Array(all!.data, all!.at + at, n);
function shape(p: PartDoc): Shape {
  let s = all!.shapes.get(p);
  if (s) return s;
  const { stride } = all!.doc, data = new Uint8Array(p.n * stride);
  MeshoptDecoder.decodeVertexBuffer(data, p.n, stride, bytes(p.v));
  const index = ([n, at, size]: Packed) => { const out = new Uint32Array(n); MeshoptDecoder.decodeIndexBuffer(new Uint8Array(out.buffer), n, 4, bytes([at, size])); return out; };
  const moves = p.moves ? new Uint8Array(p.n * 12) : null;
  if (moves) MeshoptDecoder.decodeVertexBuffer(moves, p.n, 12, bytes(p.moves!));
  all!.shapes.set(p, (s = { n: p.n, data: new DataView(data.buffer), moves: moves && new Int8Array(moves.buffer), near: index(p.near), far: index(p.far) }));
  return s;
}

const { min, max, abs, hypot } = Math;
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));
const ss = (a: number, b: number, x: number) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const bump = (d: number) => { const k = clamp(1 - d); return k * k * (3 - 2 * k); };
type P3 = [number, number, number];
/** How far his head sits from hers, seen from the joint both turn on: hair is kept once, for her. */
const HIS: P3 = [0, -0.0068, -0.006];

/** The face as someone wants it. Distances are from the head joint, in meters. */
function molded(p: P3, eye: P3, s: NonNullable<Look['shape']>): void {
  const [x, y, z] = p, side = x < 0 ? -1 : 1, front = ss(0.02, -0.04, z);
  if (!front) return;
  const ex = side * abs(eye[0]), dx = x - ex, dy = y - eye[1], near = bump(hypot(dx / 0.046, dy / 0.042)) * front;
  const big = (s.eyes ?? 0) * 0.17 * near, tilt = (s.eyeTilt ?? 0) * 0.16 * near;
  p[0] += dx * big + side * (s.eyeSet ?? 0) * 0.0035 * near - dy * tilt * side;
  p[1] += dy * big + dx * tilt * side;
  p[1] += (s.brow ?? 0) * 0.0048 * bump(hypot((abs(x) - 0.035) / 0.05, (y - eye[1] - 0.03) / 0.016)) * front;
  const nose = bump(hypot(x / 0.022, (y - eye[1] + 0.03) / 0.03)) * front * (s.nose ?? 0);
  p[2] -= nose * 0.0042; p[0] += x * nose * 0.22;
  const mouth = bump(hypot(x / 0.034, (y - eye[1] + 0.056) / 0.018)) * front;
  p[0] += x * mouth * (s.mouth ?? 0) * 0.24;
  const low = ss(eye[1] - 0.02, eye[1] - 0.085, y) * ss(eye[1] - 0.17, eye[1] - 0.115, y) * front;
  p[1] -= low * (s.chin ?? 0) * 0.0065;
  p[0] += x * bump(abs(y - eye[1] + 0.066) / 0.034) * front * (s.jaw ?? 0) * 0.13;
  p[0] += x * bump(abs(y - eye[1] + 0.036) / 0.034) * front * (s.cheeks ?? 0) * 0.075;
}

const SWEET = { eyes: -0.5, eyeSet: -0.55, chin: -1.1, jaw: 0.35, cheeks: 0.45, mouth: 0.1, eyeTilt: -0.1 }, STRONG = { eyes: -0.55, eyeSet: -0.4, chin: 0.45, jaw: 0.8, cheeks: 0.35, mouth: 0.2, eyeTilt: 0, nose: 0.3 };
/** Everything of someone as one mesh. `far` is the simple figure, for the crowd's shader. */
export function figureOf(look: Look, far: true): InstancedBufferGeometry;
export function figureOf(look: Look, far: false): BufferGeometry;
export function figureOf(look: Look, far: boolean): BufferGeometry {
  const { doc: d } = all!, K = d.kinds[look.kind], J = (n: string) => d.joints.indexOf(n);
  const dress = isDress(look.top), top = K.clothes[look.top] ?? K.clothes.tee!, bottom = dress ? null : K.clothes[look.bottom] ?? K.clothes.jeans!, shoes = K.clothes[look.shoes] ?? K.clothes.sneakers!;
  const socks = !far && look.socks !== false && look.shoes !== 'boots' ? K.clothes.socks! : null;
  const head = K.at.head!, his = look.kind === 'his' ? HIS : [0, 0, 0], eye: P3 = [0.0208, K.at.eyes![1] - head[1], 0];
  const hat = look.hat ? d.extras[look.hat] : undefined, dome = hat && look.hat !== 'headphones';

  const from: { s: Shape; i: number; to: 0 | 1 | 2 | 3 }[] = [], index: number[] = [];
  const add = (p: PartDoc | null | undefined, to: 0 | 1 | 2 | 3, keep?: (s: Shape, tri: number, f: Uint32Array) => boolean, only?: 'near') => {
    if (!p) return;
    const s = shape(p), f = far && only !== 'near' ? s.far : s.near, seen = new Map<number, number>();
    for (let i = 0; i < f.length; i += 3) {
      if (keep && !keep(s, i / 3, f)) continue;
      for (let c = 0; c < 3; c++) { const v = f[i + c]!; let k = seen.get(v); if (k === undefined) { k = from.length; seen.set(v, k); from.push({ s, i: v, to }); } index.push(k); }
    }
  };
  // Skin that clothes cover is left out: nothing can poke through, and it costs nothing.
  const masks = [top, bottom, shoes, socks].filter((p) => p?.hides).map((p) => bytes(p!.hides![far ? 1 : 0]));
  add(far ? K.skin.far : K.skin.near, 0, (_, i) => !masks.some((m) => (m[i >> 3]! >> (i & 7)) & 1), 'near');
  add(K.faces[look.face] ?? Object.values(K.faces)[0], 1);
  add(K.cap, 0);
  add(d.back[look.back], 2);
  if (look.fringe) add(d.fringe[look.fringe], 2);
  for (const x of [look.hat, look.glasses, look.earrings]) if (x) add(d.extras[x], 3);
  add(top, 0);
  const Y = (s: Shape, i: number) => s.data.getInt16(i * d.stride + 2, true) / 16000;
  // What hangs over the waist hides the waistband below it.
  add(bottom, 0, top.low < (bottom?.high ?? 0) - 0.03 ? (s, i, f) => min(Y(s, f[i * 3]!), Y(s, f[i * 3 + 1]!), Y(s, f[i * 3 + 2]!)) < top.low + 0.035 : undefined);
  // Long trousers go over boots.
  const cuff = bottom && bottom.low < 0.12 ? bottom.low + 0.03 : 9;
  add(shoes, 0, shoes.high > cuff ? (s, i, f) => min(Y(s, f[i * 3]!), Y(s, f[i * 3 + 1]!), Y(s, f[i * 3 + 2]!)) < cuff : undefined);
  // Of a sock only what the shoe leaves free.
  if (socks) add(socks, 0, look.shoes === 'loafers' ? undefined : (s, i, f) => min(Y(s, f[i * 3]!), Y(s, f[i * 3 + 1]!), Y(s, f[i * 3 + 2]!)) > shoes.high - 0.035);

  // Under a shirt the waist of trousers and skirts lies close, so the shirt hangs over it.
  const under = bottom && top.low < bottom.high - 0.03 ? shape(bottom) : null, middle = K.at.hips!;
  const throat = shape(far ? K.skin.far : K.skin.near), n = from.length, build = look.build ?? 0, molds = { ...look.shape } as NonNullable<Look['shape']>;
  // Short and round makes a face sweet; a long chin and a square jaw make it strong.
  for (const [k, x] of Object.entries(look.kind === 'her' ? SWEET : STRONG)) molds[k as keyof typeof STRONG] = (molds[k as keyof typeof STRONG] ?? 0) + x;
  const [pos, nor, uv, joint, weight, who, moves] = [new Float32Array(n * 3), new Int8Array(n * 4), new Uint16Array(n * 2), new Uint8Array(n * 4), new Uint8Array(n * 4), new Uint8Array(n * 4), new Int8Array(n * 12)];
  const [H, T] = [J('head'), J('tail')], axis = d.joints.map((j) => K.at[j]!), wide = d.joints.map((j) => (/arm|fore|thigh|shin/.test(j) ? 0.12 : /hips|torso|chest|hem/.test(j) ? 0.075 : 0) * build);
  from.forEach(({ s, i, to }, o) => {
    const { data: v, moves: m } = s;
    const a = i * d.stride, p: P3 = [v.getInt16(a, true) / 16000, v.getInt16(a + 2, true) / 16000, v.getInt16(a + 4, true) / 16000];
    if (s === under) { const k = 1 - 0.15 * Math.min(1, Math.max(0, (p[1] - top.low + 0.035) / 0.04)) - (top.hem === undefined ? 0 : 0.085 * Math.min(1, Math.max(0, (p[1] - top.hem + 0.045) / 0.05))); p[0] *= k; p[2] = middle[2] + (p[2] - middle[2]) * k; }
    for (let q = 0; q < 3; q++) nor[o * 4 + q] = v.getInt8(a + 8 + q);
    for (let q = 0; q < 2; q++) uv[o * 2 + q] = v.getUint16(a + 12 + q * 2, true);
    for (let q = 0; q < 4; q++) { joint[o * 4 + q] = v.getUint8(a + 16 + q); weight[o * 4 + q] = v.getUint8(a + 20 + q); who[o * 4 + q] = v.getUint8(a + 24 + q); }
    if (to >= 2) {
      // Under a hat the hair lies flat.
      if (to === 2 && dome) { const c: P3 = [0, 0.086, -0.015], q: P3 = [p[0], p[1] - c[1], p[2] - c[2]], l = hypot(q[0] / 0.105, q[1] / 0.111, q[2] / 0.11), k = ss(0.085, 0.125, p[1] - p[2] * 0.12); if (l > 1) for (let e = 0; e < 3; e++) p[e] = c[e]! + q[e]! * (1 + (1 / l - 1) * k); }
      // A hat has room for a head and its hair.
      if (dome && s === shape(hat!)) { p[0] *= 1.07; p[1] = 0.06 + (p[1] - 0.06) * 1.09; p[2] = (p[2] + 0.01) * 1.07 - 0.008; }
      for (let q = 0; q < 3; q++) p[q] += head[q]! + (q ? his[q]! : 0);
      // Long hair hangs from the head but lies on the back.
      const low = to === 2 ? ss(0.0, -0.13, p[1] - head[1]) * 0.85 : 0;
      joint[o * 4] = H; joint[o * 4 + 1] = T; weight[o * 4 + 1] = Math.round(low * 255); weight[o * 4] = 255 - weight[o * 4 + 1]!;
    }
    // The throat follows the jaw, so that no gap opens under it.
    if (to === 1 || (s === throat && p[1] > head[1] - 0.09 && abs(p[0]) < 0.09)) { const q: P3 = [p[0], p[1] - head[1], p[2] - head[2]]; molded(q, eye, molds); p[0] = q[0]; p[1] = q[1] + head[1]; p[2] = q[2] + head[2]; }
    if (to === 0 && build) {
      const add3: P3 = [0, 0, 0];
      for (let c = 0; c < 4; c++) { const w = weight[o * 4 + c]! / 255, j = joint[o * 4 + c]!, k = wide[j]! * w; if (!k) continue; const arm = /arm|fore/.test(d.joints[j]!); if (arm) add3[1] += (p[1] - axis[j]![1]) * k; else add3[0] += (p[0] - axis[j]![0]) * k; add3[2] += (p[2] - axis[j]![2]) * k; }
      for (let q = 0; q < 3; q++) p[q] += add3[q]!;
    }
    if (m) for (let q = 0; q < 12; q++) moves[o * 12 + q] = m[i * 12 + q]!;
    pos.set(p, o * 3);
  });
  const g = far ? new InstancedBufferGeometry() : new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 4, true));
  g.setAttribute('uv', new BufferAttribute(uv, 2, true));
  g.setAttribute(far ? 'joint' : 'skinIndex', far ? new BufferAttribute(joint, 4, true) : new BufferAttribute(new Uint16Array(joint), 4));
  g.setAttribute(far ? 'weight' : 'skinWeight', new BufferAttribute(weight, 4, true));
  g.setAttribute('who', new BufferAttribute(who, 4, true));
  // Three small shifts in twelve bytes: one buffer, as there is only room for eight.
  g.setAttribute('moves', new BufferAttribute(new Uint32Array(moves.buffer), 3));
  g.setIndex(index);
  return g;
}

/** The colors of someone, in the order the shapes ask for them; see SLOT in tools/people/anime/bodies.mjs. */
const ORDER: (Dye | string)[] = ['skin', 'hair', 'tips', 'brows', 'eyes', 'lips', 'top', 'top2', 'bottom', 'bottom2', 'shoes', 'shoes2', 'glasses', 'hat2', '#ffffff', '#33211f'];
const BROW = ORDER.indexOf('brows');
/** One more place, for what is measured rather than colored. */
export const COLORS = ORDER.length + 1;
export function writePalette(to: DataTexture, row: number, look: Look): void {
  const out = to.image.data as Float32Array, { width } = to.image, c = new Color(), mine = dyes(look);
  // Hats and glasses share their colors with one another.
  if (look.hat) mine.glasses = mine.hat;
  const print = (p: string | undefined) => max(0, PRINTS.findIndex((x) => x.id === p));
  ORDER.forEach((name, i) => { const v = c.set(name.startsWith('#') ? name : mine[name as Dye]).getHex(); out.set([(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, name === 'top' ? print(look.prints?.top) : name === 'bottom' ? print(look.prints?.bottom) : 0], (row * width + i) * 4); });
  const at = jointsOf(look.kind);
  out.set([at.chest![1], at.hips![1], at.arm0![1], 1], (row * width + ORDER.length) * 4);
  to.needsUpdate = true;
}
export function table(width: number, height: number): DataTexture {
  const x = new DataTexture(new Float32Array(width * height * 4), width, height, RGBAFormat, FloatType);
  x.minFilter = x.magFilter = NearestFilter;
  x.needsUpdate = true;
  return x;
}

const { Discard, Fn, If, attribute, cameraPosition, dFdx, dFdy, float, floor, fract, frontFacing, int, ivec2, length, mix, normalWorld, positionWorld, smoothstep, step, texture, textureLoad, varyingProperty, vec2, vec3, vec4 } = t;

/**
 * The paint of a person. `color` looks up one of their colors, `mood` how far the eyes are shut, the mouth
 * open and the lips smiling. Returns what to run for each point; it gives back how far the point moved.
 */
export function paintOf(m: MeshLambertNodeMaterial, color: (slot: N) => N, mood: () => N): () => N {
  const { doc: d, sheet } = all!;
  const [vA, vB, vRest, vWho, vUv] = [varyingProperty('vec4', 'vWearA'), varyingProperty('vec3', 'vWearB'), varyingProperty('vec4', 'vWearRest'), varyingProperty('vec3', 'vWearWho'), varyingProperty('vec2', 'vWearUv')];
  const vertex = (): N => {
    const who = attribute('who', 'vec4'), p = attribute('position', 'vec3');
    vA.assign(color(int(who.x.mul(255).add(0.5))));
    vB.assign(color(int(who.y.mul(255).add(0.5))).xyz);
    const own = color(int(COLORS - 1));
    vRest.assign(vec4(p.x.negate(), p.y.sub(own.x), p.z.negate(), who.w));
    vWho.assign(vec3(who.z.mul(255), who.x.mul(255), own.y.sub(own.x)));
    vUv.assign(attribute('uv', 'vec2'));
    const packed = attribute('moves', 'uvec3'), feel = mood().toVar();
    const part = (w: N): N => { const u = (k: number) => { const b = float(w.shiftRight(k).bitAnd(255)); return b.sub(step(127.5, b).mul(256)); }; return vec3(u(0), u(8), u(16)).mul(d.move / 127); };
    return part(packed.x).mul(feel.x).add(part(packed.y).mul(feel.y)).add(part(packed.z).mul(feel.z));
  };
  const hash = (p: N) => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));
  const bell = (x: N) => x.mul(x).negate().exp();
  m.colorNode = Fn(() => {
    const r = vRest.xyz.toVar(), kind = floor(vWho.x.add(0.5)).toVar();
    const tex = texture(sheet, vUv).toVar();
    const W = length(dFdx(r)).max(length(dFdy(r))).toVar();
    const c = vA.xyz.mul(tex.xyz).toVar();
    const view = cameraPosition.sub(positionWorld).normalize();
    const turned = normalWorld.dot(view).abs().oneMinus().pow(3).toVar();
    If(kind.equal(3), () => {
      // Lashes, brows and the lines around the eyes: thin drawings that lie a hair in front of the face.
      // They are brushed in grays: dark where the brush was full, a warm shade of the skin where it ran dry.
      Discard(tex.w.lessThan(0.42));
      const dry = vB.mul(vec3(0.64, 0.54, 0.5));
      // Brows are drawn fuller than the lines around the eyes.
      const brow = step(vWho.y.sub(BROW).abs(), 0.4);
      const stroke = mix(vA.xyz, dry, smoothstep(0.1, 0.95, tex.x).mul(mix(0.85, 0.35, brow)));
      c.assign(mix(mix(dry, vB, 0.6), stroke, smoothstep(0.42, 0.9, tex.w)));
      c.assign(vA.xyz.dot(vec3(1)).greaterThan(2.9).select(vec3(1), c));
    }).ElseIf(kind.equal(4), () => {
      Discard(tex.w.lessThan(0.45));
      // Dark above, glowing below, in whatever color was chosen.
      const glow = vA.xyz.div(vA.xyz.x.max(vA.xyz.y).max(vA.xyz.z).max(0.2)).mul(vA.xyz.dot(vec3(0.33)).mul(0.5).add(0.5));
      c.assign(mix(mix(vec3(0.62, 0.55, 0.68), vA.xyz, 0.45), glow, tex.y).mul(tex.x).add(vec3(0.03, 0.02, 0.03)));
    }).ElseIf(kind.equal(8), () => {
      // The hairline: hair grows out of the skin, it does not begin at an edge.
      Discard(tex.w.lessThan(0.16));
      c.assign(mix(vB.mul(0.95), vA.xyz.mul(tex.x.mul(0.5).add(0.42)), smoothstep(0.14, 0.66, tex.w)));
    }).ElseIf(kind.equal(1), () => {
      // Skin blushes where it was drawn in shade, and goes a little lighter at the edge.
      const deep = smoothstep(0.62, 0.3, vA.xyz.dot(vec3(0.3, 0.59, 0.11))).toVar();
      const shade = mix(tex.xyz, tex.xyz.dot(vec3(0.33)).mul(vec3(1.02, 1, 0.98)), 0.3).mul(1.075).min(1.03);
      c.assign(vA.xyz.mul(shade));
      // Lips are where the sheet is a little clear.
      c.assign(mix(c, vB.mul(mix(vec3(1), vA.xyz, 0.7)).mul(shade), smoothstep(0.98, 0.42, tex.w).mul(0.85)));
      c.mulAssign(turned.mul(mix(0.08, 0.3, deep)).add(1));
    }).ElseIf(kind.equal(2), () => {
      // From root to tip, with a ring of light around the head broken up by the strands.
      const along = vRest.w, strand = tex.x.toVar();
      const base = mix(vA.xyz, vB, smoothstep(0.42, 0.95, along)).toVar();
      const up = normalWorld.y, wave = strand.sub(0.8);
      const ring = bell(up.sub(0.52).sub(wave.mul(0.35)).mul(5.5)).toVar();
      // Underneath it lies in its own shade.
      c.assign(base.mul(strand.mul(0.3).add(0.7)).mul(frontFacing.select(vec3(1), vec3(0.66, 0.6, 0.62))));
      const pale = base.dot(vec3(0.3, 0.59, 0.11));
      c.addAssign(mix(vec3(0.3, 0.29, 0.34), base, 0.5).mul(ring).mul(mix(0.36, 0.16, pale)));
      c.addAssign(base.mul(0.25).add(0.025).mul(turned));
      // Fine strands along each lock, gone before they are too small to see.
      const across = vUv.x.mul(1900), fine = smoothstep(0.35, 1.6, length(vec2(dFdx(across), dFdy(across)))).oneMinus();
      const hairs = across.add(along.mul(5)).sin().mul(0.45).add(across.mul(2.63).add(along.mul(-7)).sin().mul(0.35)).add(across.mul(0.41).add(along.mul(3)).sin().mul(0.5));
      c.mulAssign(hairs.mul(fine).mul(0.16).add(1));
    }).ElseIf(kind.equal(6), () => {
      const s = normalWorld.dot(view.add(vec3(0, 0.8, 0)).normalize()).max(0);
      c.assign(mix(vec3(0.62, 0.45, 0.2), vec3(1, 0.93, 0.66), s.pow(4)));
    }).ElseIf(kind.equal(7), () => {
      const s = normalWorld.dot(view.add(vec3(0.3, 0.9, 0)).normalize()).max(0);
      c.assign(mix(vec3(0.07, 0.075, 0.1), vec3(0.55, 0.62, 0.7), s.pow(18).mul(0.7).add(r.y.add(r.x).mul(60).sin().mul(0.5).add(0.5).pow(8).mul(0.12))));
    }).ElseIf(kind.equal(0), () => {
      const print = floor(vA.w.add(0.5)).toVar(), arm = vRest.w;
      // On sleeves the pattern follows the arm.
      const v = mix(r.y, r.x.abs(), step(0.5, arm)).toVar(), u = mix(r.x, r.z, step(0.5, arm)).toVar();
      const line = (x: N, w: number, n: number) => { const f = W.mul(n).add(1e-4); return smoothstep(f.negate().add(w), f.add(w), fract(x).sub(0.5).abs().mul(2)).oneMinus(); };
      const calm = (n: number) => smoothstep(0.25, 0.8, W.mul(n)).oneMinus();
      const a = vA.xyz, b = vB, front = step(0, r.z);
      const k = float(0).toVar(), lum = float(1).toVar();
      If(print.equal(1), () => { k.assign(line(v.mul(17), 0.42, 17)); })
        .ElseIf(print.equal(2), () => { k.assign(line(u.mul(38), 0.12, 38).mul(0.8)); })
        .ElseIf(print.equal(3), () => { k.assign(line(u.mul(18), 0.5, 18).add(line(v.mul(18), 0.5, 18)).mul(0.5)); })
        .ElseIf(print.equal(4), () => { k.assign(line(u.mul(9), 0.36, 9).mul(0.45).add(line(v.mul(9), 0.36, 9).mul(0.45)).add(line(u.mul(9).add(0.5), 0.05, 9).max(line(v.mul(9).add(0.5), 0.05, 9)).mul(0.5)).min(1)); })
        .ElseIf(print.equal(5), () => { const g = vec2(u, v).mul(24).toVar(); g.x.addAssign(floor(g.y).mod(2).mul(0.5)); const f = W.mul(24); k.assign(smoothstep(float(0.22).sub(f), float(0.22).add(f), length(fract(g).sub(0.5))).oneMinus()); })
        .ElseIf(print.equal(6), () => {
          const g = vec2(u, v).mul(13).toVar(); g.x.addAssign(floor(g.y).mod(2).mul(0.5)); const h = hash(floor(g)), f = fract(g).sub(0.5).add(vec2(h.sub(0.5), fract(h.mul(17)).sub(0.5)).mul(0.3)), l = length(f), w = W.mul(12);
          const R = t.atan(f.x, f.y).add(h.mul(6)).mul(5).cos().mul(0.26).add(0.74).mul(0.24); k.assign(smoothstep(R.sub(w), R.add(w), l).oneMinus().sub(smoothstep(float(0.07).sub(w), float(0.07).add(w), l).oneMinus().mul(0.6)));
        })
        .ElseIf(print.equal(7), () => { lum.assign(u.add(v).mul(420).sin().mul(0.05).mul(calm(420)).add(hash(floor(vec2(u, v.mul(0.25)).mul(300))).sub(0.5).mul(0.1).mul(calm(300))).add(1).mul(smoothstep(0.05, 0.0, r.x.abs().sub(0.075).abs()).mul(step(vWho.z.sub(0.08), r.y).oneMinus()).mul(0.14).add(0.98))); })
        .ElseIf(print.equal(8), () => { const x = u.mul(110); lum.assign(x.sin().abs().mul(0.5).add(v.mul(170).add(x.mul(0.5).sin().mul(2)).sin().mul(0.25)).mul(0.22).mul(calm(110)).add(0.9)); })
        .ElseIf(print.equal(9), () => { const q = vec2(r.x, r.y.add(0.02)), l = length(q).mul(34).add(t.atan(q.x, q.y).mul(2)); k.assign(l.sin().mul(0.5).add(0.5).mul(q.x.mul(60).sin().mul(q.y.mul(47).sin()).mul(0.3).add(0.8)).clamp(0, 1)); })
        .ElseIf(print.equal(10), () => { const q = vec2(u, v), n1 = q.x.mul(31).add(q.y.mul(17).sin().mul(2)).sin().add(q.y.mul(43).add(q.x.mul(23).sin().mul(1.7)).sin()); k.assign(smoothstep(0.35, 0.45, n1)); lum.assign(smoothstep(-0.7, -0.6, n1).mul(0.28).add(0.72)); })
        .ElseIf(print.equal(11), () => { const q = vec2(r.x.abs(), r.y.sub(0.045)).mul(19).toVar(); const e = q.x.mul(q.x).add(q.y.sub(q.x.pow(0.67).mul(0.75)).pow(2)); k.assign(smoothstep(1.06, 0.94, e).mul(front).mul(step(arm, 0.4))); })
        .ElseIf(print.equal(12), () => { const q = vec2(r.x, r.y.sub(0.05)), A = t.atan(q.x, q.y), s = float(1.2566), x = A.div(s).add(0.5), h = fract(x).sub(0.5).abs().mul(2), R = mix(0.055, 0.024, h); k.assign(smoothstep(R.add(0.0016), R.sub(0.0016), length(q)).mul(front).mul(step(arm, 0.4))); })
        .ElseIf(print.equal(13), () => { k.assign(smoothstep(-0.001, 0.001, r.y.sub(0.0)).oneMinus().mul(step(arm, 0.5))); });
      // A few drawn folds on cloth that came without: from under the arms, across the waist, and in the bend of the elbows.
      If(tex.w.lessThan(0.75), () => {
        const limb = step(0.5, arm), lean = r.x.sign().mul(0.011).add(r.z.sign().mul(0.007));
        const at = mix(vec2(r.x.abs(), r.y.add(lean)), vec2(r.x.abs().add(lean.mul(0.4)), r.z), limb).toVar(), ink = float(0).toVar();
        const stroke = (x0: number, y0: number, x1: number, y1: number, wide: number, bow: number) => {
          const d = vec2(x1 - x0, y1 - y0), n = Math.hypot(x1 - x0, y1 - y0), q = at.sub(vec2(x0, y0)), u = q.dot(d).div(n * n), v2 = u.clamp(0, 1), off = q.x.mul(y1 - y0).sub(q.y.mul(x1 - x0)).div(n).sub(v2.mul(v2.oneMinus()).mul(bow));
          const w = v2.oneMinus().pow(0.7).mul(smoothstep(0, 0.12, v2)).mul(wide).max(1e-4);
          return smoothstep(1, 0.25, off.abs().div(w)).mul(step(0, u)).mul(step(u, 1));
        };
        const body: [number, number, number, number, number, number][] = [[0.125, 0.075, 0.045, 0.045, 0.0075, 0.03], [0.122, 0.045, 0.07, -0.005, 0.006, 0.02], [0.115, -0.085, 0.04, -0.118, 0.0075, -0.04], [0.118, -0.115, 0.02, -0.16, 0.009, -0.05], [0.12, -0.165, 0.06, -0.2, 0.006, 0.03]];
        const sleeve: [number, number, number, number, number, number][] = [[0.36 - 0.035, -0.045, 0.36 - 0.02, 0.03, 0.007, 0.05], [0.36, -0.05, 0.36 + 0.004, 0.035, 0.008, -0.03], [0.36 + 0.03, -0.045, 0.36 + 0.02, 0.02, 0.006, -0.05]];
        If(limb.lessThan(0.5), () => { for (const x of body) ink.assign(ink.max(stroke(...x))); }).Else(() => { for (const x of sleeve) ink.assign(ink.max(stroke(...x))); });
        lum.mulAssign(ink.mul(calm(90)).mul(0.1).oneMinus());
      });
      c.assign(mix(a, b, k).mul(tex.xyz).mul(lum));
      // Folds of dark cloth would be lost without a little light on them.
      const dark = c.dot(vec3(0.3, 0.59, 0.11));
      c.addAssign(vec3(0.05, 0.05, 0.065).mul(smoothstep(0.75, 1, tex.x)).mul(smoothstep(0.35, 0.05, dark)));
      c.mulAssign(turned.mul(0.14).add(1));
      // The inside of a sleeve or a skirt lies in shade.
      c.mulAssign(frontFacing.select(float(1), float(0.55)));
    });
    // The camera out here mutes strong light: colors go in a little richer, so they come out as they were chosen.
    const lit = c.max(0).pow(vec3(2.2)).toVar(), gray = lit.dot(vec3(0.3, 0.59, 0.11));
    return mix(vec3(gray), lit, kind.equal(2).or(kind.equal(8)).select(float(0.86), kind.equal(1).select(float(0.93), float(1.22)))).mul(kind.equal(2).or(kind.equal(8)).select(float(0.8), kind.equal(1).select(mix(float(0.7), float(0.46), smoothstep(0.15, 0.75, gray)), float(1)))).max(0).add(vec3(0.004, 0.0035, 0.004));
  })();
  return vertex;
}
export const lookUp = (palette: DataTexture, row: N) => (slot: N): N => textureLoad(palette, ivec2(slot, row));
