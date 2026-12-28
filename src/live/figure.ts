import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, FloatType, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, MeshLambertNodeMaterial, NearestFilter, NoColorSpace, RGBAFormat, Texture, TextureLoader } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import t, { type N } from '../engine/tsl';

/** What someone looks like. Plain data, so a person can be saved, edited and made at random. */
export interface Look {
  /** Whose face, skin, hair, hat and glasses. */
  who: string;
  /** Whose clothes. Anybody can wear anything. */
  outfit: string;
  /** Other colors for the clothes than the ones they were made in. */
  paint?: Partial<Record<Piece, string>>;
  /** 1 is average height. */
  tall?: number;
}
export type Piece = 'top' | 'bottom' | 'shoes' | 'coat';
/** Where the colors of each piece begin in the list of colors. */
const FIRST: Record<Piece, number> = { top: 0, bottom: 3, shoes: 6, coat: 9 };
/** Colors from here on belong to the head: hat, glasses, clip, skin, nails, then the ones that never change, hair and its tie. */
const HEAD = 18, HAIR = 33;
export const COLORS = 36;
/** Kinds of surface past the fabrics. */
const FACE = 20, BALD = 21, LOCKS = 22;

type Packed = [count: number, at: number, bytes: number];
interface PartDoc { n: number; v: [number, number]; near: Packed; far: Packed }
interface Made { id: string; colors: Record<string, string>; bulk: number; lashes: boolean; wears: Record<string, string> }
interface Doc {
  joints: string[]; at: Record<string, [number, number, number]>; cols: number; cell: number;
  face: { x: number; y: number; span: number; long: [number, number, number]; center: [number, number, number]; scale: number; wide: number };
  legs: [number, number, number]; body: [number, number, number]; size: number;
  arm: { from: [number, number, number]; to: [number, number, number]; way: [number, number]; long: number; thick: number };
  people: Made[]; heads: Record<string, PartDoc>; outfits: Record<string, PartDoc>;
}
interface Shape { n: number; data: Uint8Array; near: Uint32Array; far: Uint32Array }
let all: { doc: Doc; data: ArrayBuffer; at: number; faces: Texture; shapes: Map<string, Shape> } | null = null;
let once: Promise<void> | null = null;

/** The heads and clothes everyone is put together from. */
export function loadPeople(): Promise<void> {
  return (once ??= (async () => {
    const base = `${import.meta.env.BASE_URL}assets/`;
    const [data, faces] = await Promise.all([
      fetch(`${base}people.bin`).then((r) => { if (!r.ok) throw new Error(`people.bin: ${r.status}`); return r.arrayBuffer(); }),
      new TextureLoader().loadAsync(`${base}faces.webp`),
      MeshoptDecoder.ready,
    ]);
    faces.colorSpace = NoColorSpace;
    faces.premultiplyAlpha = true;
    faces.wrapS = faces.wrapT = ClampToEdgeWrapping;
    faces.magFilter = LinearFilter;
    faces.minFilter = LinearMipmapLinearFilter;
    faces.anisotropy = 4;
    faces.needsUpdate = true;
    const n = new DataView(data).getUint32(0, true);
    all = { doc: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as Doc, data, at: 4 + n, faces, shapes: new Map() };
  })().catch((e: unknown) => { once = null; throw e; }));
}
export const doc = (): Doc => { if (!all) throw new Error('People are not loaded'); return all.doc; };
/** Everybody there is, by name. */
export const everyone = (): Made[] => doc().people;
export const made = (id: string): Made => everyone().find((p) => p.id === id) ?? everyone()[0]!;

const STRIDE = 28;
function shape(kind: 'heads' | 'outfits', id: string): Shape {
  const a = all!;
  const key = `${kind}/${id}`;
  let s = a.shapes.get(key);
  if (s) return s;
  const p = (Object.hasOwn(a.doc[kind], id) ? a.doc[kind][id] : undefined) ?? Object.values(a.doc[kind])[0]!;
  const bytes = (at: number, n: number) => new Uint8Array(a.data, a.at + at, n);
  const data = new Uint8Array(p.n * STRIDE);
  MeshoptDecoder.decodeVertexBuffer(data, p.n, STRIDE, bytes(...p.v));
  const index = ([n, at, size]: Packed) => { const out = new Uint32Array(n); MeshoptDecoder.decodeIndexBuffer(new Uint8Array(out.buffer), n, 4, bytes(at, size)); return out; };
  a.shapes.set(key, (s = { n: p.n, data, near: index(p.near), far: index(p.far) }));
  return s;
}

/** Head and clothes as one mesh. `far` is the simple figure, for the crowd's shader. */
export function figureOf(look: Look, far: true): InstancedBufferGeometry;
export function figureOf(look: Look, far: false): BufferGeometry;
export function figureOf(look: Look, far: boolean): BufferGeometry {
  const parts = [shape('heads', look.who), shape('outfits', look.outfit)];
  const index: number[] = [];
  const from: [Shape, number][] = [];
  for (const s of parts) {
    const seen = new Map<number, number>();
    for (const i of far ? s.far : s.near) { let k = seen.get(i); if (k === undefined) { k = from.length; seen.set(i, k); from.push([s, i]); } index.push(k); }
  }
  const n = from.length;
  const [pos, nor, joint, weight, who, more] = [new Float32Array(n * 3), new Int8Array(n * 4), new Uint8Array(n * 4), new Uint8Array(n * 4), new Uint8Array(n * 4), new Float32Array(n * 2)];
  from.forEach(([s, i], o) => {
    const v = new DataView(s.data.buffer, i * STRIDE, STRIDE);
    for (let q = 0; q < 3; q++) { pos[o * 3 + q] = v.getInt16(q * 2, true) / 13000; nor[o * 4 + q] = v.getInt8(8 + q); }
    for (let q = 0; q < 4; q++) { joint[o * 4 + q] = v.getUint8(12 + q); weight[o * 4 + q] = v.getUint8(16 + q); who[o * 4 + q] = v.getUint8(20 + q); }
    more[o * 2] = v.getInt16(24, true) / 250;
    more[o * 2 + 1] = v.getInt16(26, true) / 30000;
  });
  const g = far ? new InstancedBufferGeometry() : new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 4, true));
  g.setAttribute(far ? 'joint' : 'skinIndex', far ? new BufferAttribute(joint, 4, true) : new BufferAttribute(new Uint16Array(joint), 4));
  g.setAttribute(far ? 'weight' : 'skinWeight', new BufferAttribute(weight, 4, true));
  g.setAttribute('who', new BufferAttribute(who, 4, true));
  g.setAttribute('more', new BufferAttribute(more, 2));
  g.setIndex(index);
  return g;
}

/** Every color someone wears, in the order the shapes ask for them. */
export function paletteOf(look: Look): string[] {
  const [head, clothes] = [made(look.who).colors, made(look.outfit).colors];
  const out = Array.from({ length: COLORS }, (_, i) => (i >= HEAD ? head : clothes)[i] ?? '#ffffff');
  for (const [piece, hex] of Object.entries(look.paint ?? {}) as [Piece, string][]) {
    const i = FIRST[piece];
    if (!clothes[i]) continue;
    out[i] = hex;
  }
  return out;
}
export function writePalette(to: DataTexture, row: number, look: Look): void {
  const out = to.image.data as Float32Array;
  const width = to.image.width;
  const c = new Color();
  paletteOf(look).forEach((hex, i) => { const v = c.set(hex).getHex(); out.set([(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 1], (row * width + i) * 4); });
  to.needsUpdate = true;
}
export function table(width: number, height: number): DataTexture {
  const x = new DataTexture(new Float32Array(width * height * 4), width, height, RGBAFormat, FloatType);
  x.minFilter = x.magFilter = NearestFilter;
  x.needsUpdate = true;
  return x;
}
export const cellOf = (look: Look): number => Math.max(0, everyone().findIndex((p) => p.id === look.who));

const { Fn, If, attribute, cameraPosition, dFdx, dFdy, float, floor, fract, int, ivec2, length, mix, normalWorld, positionWorld, smoothstep, step, texture, textureLoad, varyingProperty, vec2, vec3 } = t;

/** The color of the ink line that goes with a paint. */
export const inked = new WeakMap<object, N>();

/**
 * The paint of a person: skin with a painted face, combed hair and printed cloth.
 * `color` looks up one of their colors, `face` is which face and `mood` whether the eyes are open (0),
 * shut (1) or the mouth is speaking (2). Returns what to run for each point and the color of each pixel.
 */
export function paintOf(m: MeshLambertNodeMaterial, color: (slot: N) => N, face: () => N, mood: () => N): () => void {
  const { doc: d, faces } = all!;
  const [vA, vB, vRest, vMore, vFace] = [varyingProperty('vec3', 'vWearA'), varyingProperty('vec3', 'vWearB'), varyingProperty('vec4', 'vWearRest'), varyingProperty('vec2', 'vWearMore'), varyingProperty('vec3', 'vWearFace')];
  const vertex = () => {
    const who = attribute('who', 'vec4');
    const shade = who.w.mul(2);
    vA.assign(color(int(who.x.mul(255).add(0.5))).mul(shade));
    vB.assign(color(int(who.y.mul(255).add(0.5))).mul(shade));
    const p = attribute('position', 'vec3');
    const more = attribute('more', 'vec2');
    // Sleeves are measured as they were before the arms were made longer, so that prints keep their size.
    const { from, to, way, long, thick } = d.arm;
    const side = p.x.sign(), off = vec3(p.x.abs(), p.y, p.z).div(d.size).sub(vec3(...to)).toVar();
    const down = off.xy.dot(vec2(...way));
    const sleeve = off.div(thick).add(vec3(way[0], way[1], 0).mul(down.mul(1 / long - 1 / thick))).add(vec3(...from)).mul(d.size);
    const q = mix(p, vec3(sleeve.x.mul(side), sleeve.y, sleeve.z), who.z.mul(255).lessThan(14).select(more.y, float(0)));
    vRest.assign(t.vec4(q.x.negate(), q.y, q.z.negate(), who.z.mul(255)));
    vMore.assign(more);
    vFace.assign(vec3(face(), mood(), shade));
  };
  const hash = (p: N) => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));
  const h1 = (x: N) => fract(x.mul(12.9898).sin().mul(4375.85));
  const strand = (x: N) => { const f = fract(x); return mix(h1(floor(x)), h1(floor(x).add(1)), f.mul(f).mul(f.mul(-2).add(3))); };
  const bell = (x: N) => x.mul(x).negate().exp();
  m.colorNode = Fn(() => {
    const r = vRest.xyz.toVar();
    const kind = floor(vRest.w.add(0.5)).toVar();
    // Everything that measures one pixel against the next comes first, outside of any choice.
    const W = length(dFdx(r)).max(length(dFdy(r))).toVar();
    const thin = dFdx(vMore.x).abs().add(dFdy(vMore.x).abs()).toVar();
    const { center, scale, x, y, span, wide } = d.face;
    const at = r.sub(vec3(center[0], center[1], -center[2])).div(vec3(scale * wide, scale, scale)).toVar();
    // The face was painted before it was drawn out below the eyes.
    const [l0, l1, lk] = d.face.long;
    at.y.assign(at.y.greaterThan(l0).select(at.y, at.y.greaterThan(l0 + (l1 - l0) * lk).select(at.y.sub(l0).div(lk).add(l0), at.y.sub((l1 - l0) * (lk - 1)))));
    const front = smoothstep(0.015, 0.05, at.z);
    const uv = vec2(at.x.sub(x).div(span), float(y).sub(at.y).div(span)).clamp(0.012, 0.988);
    const cell = floor(vFace.x.add(0.5)).mul(3).add(floor(vFace.y.add(0.5))).toVar();
    const rows = Math.ceil((d.people.length * 3) / d.cols);
    const row = floor(cell.add(0.5).div(d.cols));
    const skin = texture(faces, vec2(cell.sub(row.mul(d.cols)).add(uv.x).div(d.cols), float(1).sub(row.add(uv.y).div(rows)))).toVar();

    const c = vA.toVar();
    const neck = smoothstep(0.06, 0.05, at.z).mul(smoothstep(-0.14, -0.15, at.y)).mul(smoothstep(-0.283, -0.278, at.y.sub(at.x.abs().mul(0.5)))).mul(smoothstep(0.076, 0.07, at.x.abs())).toVar();
    const view = cameraPosition.sub(positionWorld).normalize();
    const rim = normalWorld.dot(view).max(0).oneMinus().pow(3);
    If(kind.greaterThan(FACE - 0.5).and(kind.lessThan(BALD + 0.5)), () => {
      const k = skin.mul(front);
      c.assign(c.mul(k.w.oneMinus()).add(k.xyz.mul(vFace.z)));
      // Under the hair the scalp is painted, so no skin shows between the locks.
      const bare = step(BALD - 0.5, kind);
      const st = t.atan(at.x.sub(0.02), at.z.add(0.02)).mul(30).add(at.y.mul(9)).sin().mul(0.1).add(0.5).toVar();
      const e = at.sub(vec3(0, -0.045, 0.13)).div(vec3(0.158, float(0.188).sub(bare.mul(0.022)), 0.16));
      const wave = st.sub(0.5);
      const low = mix(-0.11, -0.002, smoothstep(-0.03, 0.012, at.z));
      const cap = smoothstep(-0.004, 0.028, length(e).sub(1).add(wave.mul(0.06))).mul(smoothstep(-0.03, 0.022, at.y.add(wave.mul(0.012)).sub(low))).mul(smoothstep(0.045, 0.075, at.z.sub(at.y.max(0).mul(2))).oneMinus()).toVar();
      const ear = mix(smoothstep(0.17, 0.174, at.x.abs()), smoothstep(0.15, 0.156, at.x.abs()), step(length(at.yz.sub(vec2(-0.052, -0.007)).div(vec2(0.04, 0.027))), 1)).mul(step(at.y, 0.022));
      c.assign(mix(c, mix(color2(HAIR), color2(HAIR + 1), st).mul(0.9), cap.mul(ear.oneMinus())));
      // The head throws a clean shadow on the neck.
      c.mulAssign(mix(vec3(1), vec3(0.8, 0.7, 0.72), neck));
      // Light goes a little way into skin: what is turned from the sky stays warm instead of gray.
      const under = smoothstep(0.6, -0.8, normalWorld.y);
      c.mulAssign(rim.mul(0.16).add(1));
      const pale = smoothstep(0.35, 0.8, vA.dot(vec3(0.3, 0.59, 0.11)));
      c.mulAssign(mix(vec3(1), mix(vec3(0.93, 0.84, 0.815), vec3(0.97, 0.88, 0.87), under), pale));
      // A soft sheen high on brow, cheeks and the ball of the nose, as on real skin; more of it on deep skin, which would go flat without.
      const lit = normalWorld.dot(view.add(vec3(0, 0.75, 0)).normalize()).max(0);
      c.mulAssign(lit.pow(26).mul(mix(0.55, 0.2, pale)).add(mix(1.3, 1, pale)));
      // Deep skin is brown, not red.
      c.assign(mix(c, c.dot(vec3(0.3, 0.59, 0.11)).mul(vec3(1.36, 0.92, 0.7)), pale.oneMinus().mul(0.4)));
    }).ElseIf(kind.equal(LOCKS), () => {
      const x0 = vMore.x;
      const [k1, k2] = [smoothstep(0.35, 1.1, thin).oneMinus(), smoothstep(0.15, 0.5, thin).oneMinus()];
      const s1 = strand(x0.mul(1.3)).sub(0.5).mul(k1);
      const s = strand(x0).sub(0.5).mul(0.5).mul(k1).add(strand(x0.mul(3.1).add(7)).sub(0.5).mul(0.7).mul(k2));
      // Two soft bands of shine around the head, broken up by the strands.
      const up = normalWorld.y;
      const ring = bell(up.sub(0.52).sub(s1.mul(0.34)).mul(5)).add(bell(up.add(0.14).sub(s1.mul(0.4)).mul(6)).mul(0.6)).add(s1.mul(0.7)).toVar();
      const shine = float(0);
      c.assign(mix(vA, vB, vMore.y).mul(s.mul(0.22).add(1)).mul(shine.add(rim.mul(0.25)).add(0.98)));
      // Drawn hair: streaks of light with sharp ends in a ring around the head, and dark strands between the locks.
      const streak = smoothstep(0.76, 0.84, ring).mul(k1), dark = smoothstep(-0.13, -0.17, s).mul(k1);
      c.mulAssign(dark.mul(-0.26).add(1));
      c.assign(mix(c, mix(c.mul(1.5), vec3(1, 0.86, 0.78).mul(vFace.z), 0.2), streak.mul(0.85)));
      // Even black hair catches the light, or its locks would all run together.
      const gloss = normalWorld.dot(view.add(vec3(0, 1.1, 0)).normalize()).max(0).pow(14).mul(s.mul(0.7).add(1));
      c.addAssign(mix(vec3(0.62, 0.6, 0.66), c, 0.45).mul(gloss.mul(0.12).add(rim.mul(0.07))).mul(vFace.z));
    }).ElseIf(kind.greaterThan(0.5).and(kind.lessThan(14)), () => {
      // Where on the cloth: round (u) and along (v), for sleeves and body apart. The body is measured before it was made longer.
      r.divAssign(d.size);
      const [b0, b1, bk] = d.body, [l0, l1, lk] = d.legs;
      const legs = (l1 - l0) * (lk - 1), long = (b1 - b0) * bk;
      const y0 = l1 + legs;
      const y1 = mix(mix(r.y, r.y.sub(l0).div(lk).add(l0), step(l0, r.y)), mix(r.y.sub(y0).div(bk).add(b0), r.y.sub(y0 + long).add(b1), step(y0 + long, r.y)), step(y0, r.y));
      const Y = y1.sub(0.105).toVar();
      const q = vec3(r.x.abs(), Y, r.z).sub(vec3(0.12, 0.925, -0.006));
      const along = q.dot(vec3(0.64279, -0.76604, 0)).toVar(), out = q.dot(vec3(0.76604, 0.64279, 0)).toVar();
      const arm = r.x.abs().greaterThan(0.06).and(along.add(out.mul(0.35)).greaterThan(0.004)).and(Y.greaterThan(0.93).or(out.add(along.sub(0.02).mul(0.9).clamp(0, 0.068)).add(0.012).greaterThan(-0.014)));
      const an = arm.select(t.atan(out, q.z), t.atan(r.x, r.z)).toVar();
      const u = an.mul(arm.select(float(0.052), float(0.135))).toVar(), v = arm.select(along, y1).toVar();
      const calm = (freq: number) => smoothstep(0.25, 0.9, W.mul(freq)).oneMinus();
      const band = (x1: N, w: number, n: number) => { const f = W.mul(n * 0.75).add(1e-5); return smoothstep(f.mul(2).negate().add(w), f.mul(2).add(w), fract(x1).sub(0.5).abs().mul(2)).oneMinus(); };
      const spots = (n: number) => { const g = vec2(u, v).mul(n).toVar(); g.x.addAssign(floor(g.y).mod(2).mul(0.5)); return g; };
      const k = float(1).toVar();
      If(kind.equal(1), () => {
        const x1 = r.x.abs().sub(mix(0.094, 0.082, smoothstep(0.13, 0.47, Y)));
        const line = smoothstep(0.0016, 0.0034, r.z.sub(0.002).abs()).oneMinus().mul(step(0, Y.lessThan(0.47).select(x1, r.x.abs().sub(0.09))));
        k.assign(line.mul(-0.2).add(1).mul(u.add(v).mul(330).sin().mul(0.05).mul(calm(330)).add(1)));
      }).ElseIf(kind.equal(2), () => { k.assign(u.mul(300).add(fract(v.mul(36.8)).sub(0.5).abs().mul(1.6)).sin().mul(0.1).mul(calm(300)).add(1)); })
        .ElseIf(kind.equal(3), () => { k.assign(an.mul(arm.select(float(28), float(64))).cos().mul(0.13).mul(calm(240)).add(1)); })
        .ElseIf(kind.equal(4), () => { c.assign(mix(vA, vB, band(v.mul(24), 0.5, 24))); })
        .ElseIf(kind.equal(5), () => { const g = fract(spots(26)).sub(0.5); const w = W.mul(21); c.assign(mix(vA, vB, smoothstep(float(0.21).sub(w), float(0.21).add(w), length(g)).oneMinus())); })
        .ElseIf(kind.equal(6), () => { c.assign(mix(vA, vB, band(u.mul(24), 0.5, 24).add(band(v.mul(24), 0.5, 24)).mul(0.5))); })
        .ElseIf(kind.equal(7), () => {
          const g = spots(15); const h = hash(floor(g)); const f = fract(g).sub(0.5).add(h.sub(0.5).mul(0.25)); const l = length(f); const w = W.mul(12);
          const R = t.atan(f.x, f.y).add(h.mul(6)).mul(5).cos().mul(0.28).add(0.72).mul(0.22);
          c.assign(mix(vA, vB, smoothstep(R.sub(w), R.add(w), l).oneMinus()));
          c.assign(mix(c, vec3(1, 0.82, 0.4), smoothstep(float(0.065).sub(w), float(0.065).add(w), l).oneMinus()));
        }).ElseIf(kind.equal(8), () => { k.assign(hash(floor(vec2(u.add(v), v.sub(u)).mul(150))).sub(0.5).mul(0.12).mul(calm(200)).add(1)); })
        .ElseIf(kind.equal(9), () => { k.assign(hash(floor(vec2(u, v).mul(110))).mul(0.4).add(0.84)); })
        .ElseIf(kind.equal(10), () => { const a = u.mul(62.8); k.assign(a.cos().mul(0.6).add(v.mul(95).add(a.sin().mul(2.5)).sin().mul(0.4)).mul(0.13).mul(calm(95)).add(1)); })
        .ElseIf(kind.equal(11), () => {
          c.assign(mix(vA, vB, band(u.mul(13), 0.42, 13).mul(0.55).add(band(v.mul(13), 0.42, 13).mul(0.35))));
          c.assign(mix(c, vec3(1, 0.97, 0.92), band(u.mul(13).add(0.5), 0.07, 13).max(band(v.mul(13).add(0.5), 0.07, 13)).mul(0.55)));
        });
      c.mulAssign(k.mul(rim.mul(0.2).add(1)));
      // A soft sheen along the top of every fold; plain cloth has a little more of it than knits and prints.
      const sheen = normalWorld.dot(view.add(vec3(0, 0.9, 0)).normalize()).max(0);
      c.addAssign(mix(vec3(0.75), c, 0.6).mul(sheen.pow(9).mul(0.12).add(sheen.pow(40).mul(0.1))).mul(vFace.z));
    }).ElseIf(kind.equal(23), () => {
      // Arms, legs and neck, in the same tone as the face.
      c.mulAssign(mix(vec3(1), vec3(0.8, 0.7, 0.72), neck));
      const pale = smoothstep(0.35, 0.8, vA.dot(vec3(0.3, 0.59, 0.11)));
      c.mulAssign(mix(vec3(1.3), mix(vec3(0.93, 0.84, 0.815), vec3(0.97, 0.88, 0.87), smoothstep(0.6, -0.8, normalWorld.y)), pale));
      c.assign(mix(c, c.dot(vec3(0.3, 0.59, 0.11)).mul(vec3(1.36, 0.92, 0.7)), pale.oneMinus().mul(0.4)));
      c.mulAssign(rim.mul(0.16).add(1));
    }).Else(() => {
      c.mulAssign(rim.mul(0.18).add(1));
      const sheen = normalWorld.dot(view.add(vec3(0, 0.9, 0)).normalize()).max(0);
      c.addAssign(mix(vec3(0.75), c, 0.5).mul(sheen.pow(9).mul(0.14).add(sheen.pow(36).mul(0.24))).mul(vFace.z));
    });
    // Painted for a soft studio; out here the sun is stronger, so pale skin and cloth are held back to keep their color.
    const lit = c.max(0).pow(vec3(2.25)).toVar();
    const l = lit.dot(vec3(0.3, 0.59, 0.11)).toVar();
    return mix(vec3(l), lit, l.mul(0.7).add(0.95).min(1.4)).max(0).mul(mix(0.85, 0.46, l.min(1))).add(vec3(0.004, 0.0035, 0.003));
  })();
  // The hair's colors on the head's own skin travel with the face.
  const [vH0, vH1] = [varyingProperty('vec3', 'vWearHair0'), varyingProperty('vec3', 'vWearHair1')];
  function color2(i: number): N { return i === HAIR ? vH0 : vH1; }
  inked.set(m, vA.max(0).pow(vec3(2.2)).mul(vec3(0.05, 0.036, 0.042)).mul(vRest.w.sub(LOCKS).abs().lessThan(0.5).select(float(2.6), float(1))).add(vec3(0.0035, 0.002, 0.003)));
  return () => { vertex(); vH0.assign(color(int(HAIR))); vH1.assign(color(int(HAIR + 1))); };
}
export const lookUp = (palette: DataTexture, row: N) => (slot: N): N => textureLoad(palette, ivec2(slot, row)).xyz;
