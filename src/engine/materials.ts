import { Color, DoubleSide, FrontSide, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, type Material } from 'three/webgpu';
import catalog from '../content/materials.json';
import type { Finish } from '../model/types';
import type { AmbientField } from './ambient';
import { ClothMaterial } from './cloth';
import type { Textures } from './textures';
import t, { type N } from './tsl';
import { STYLE } from '../config';

const {
  Fn, abs, attribute, color, float, floor, fract, fwidth, hash, max, min, mix, normalMap, positionWorld, select, sign, smoothstep, sqrt, texture, uv, vec2, vec3, dFdx, dFdy,
} = t;

export interface MaterialSpec {
  name: string;
  kind: 'paint' | 'siding' | 'shingles' | 'tint' | 'map' | 'planks' | 'wood' | 'fabric' | 'metal' | 'plain' | 'tiles';
  color: string;
  roughness: number;
  maps?: string;
  /** Real width of the texture, meters. */
  size?: number;
  bump?: number;
  sheen?: number;
  /** Share of light that passes through thin cloth. */
  through?: number;
  plank?: number[];
  /** Width, height, joint, and how far every other row shifts (0 to 1). */
  tile?: number[];
  /** How different neighbors are in color. */
  vary?: number;
  grout?: string;
  /** Strength of marble veins. */
  vein?: number;
  /** 0..1: how far sun and rain have bleached the wood's own color to gray. */
  fade?: number;
  /** The grain of the source runs across instead of up. */
  across?: boolean;
}

export const MATERIALS = catalog as Record<string, MaterialSpec>;
/** Materials whose color map is stored relative to its own average. */
const RELATIVE = new Set(['linen', 'wool', 'hessian', 'concrete']);
const NO_COLOR = new Set(['plaster']);

/** Turns finishes into shared materials. Same finish, same material, one shader. */
export class Materials {
  private readonly cache = new Map<string, Material>();
  ambient: AmbientField | null = null;
  textures!: Textures;
  glass: Material | null = null;
  private blocker: Material | null = null;

  get(f: Finish, soft = false): Material {
    if (f.material === 'glass' && this.glass) return this.glass;
    const key = JSON.stringify([f, soft]);
    let m = this.cache.get(key);
    if (!m) this.cache.set(key, (m = this.make(f, soft)));
    // Thin parts shade from both faces, so sun cannot graze through a molding.
    m.shadowSide = DoubleSide;
    return m;
  }

  has(material: string): boolean {
    return material in MATERIALS;
  }

  /** A copy of its own, for surfaces that change by themselves, such as a lit shade. */
  fresh(f: Finish, soft = false): Material {
    return this.make(f, soft);
  }

  shadowOnly(): Material {
    if (!this.blocker) {
      this.blocker = new MeshBasicNodeMaterial();
      this.blocker.colorWrite = false;
      this.blocker.depthWrite = false;
      // Cast from the sunny face. The default (far face) leaves a lit hairline in corners.
      this.blocker.shadowSide = FrontSide;
    }
    return this.blocker;
  }

  async preload(progress: (f: number) => void): Promise<void> {
    const names = new Set<string>();
    for (const m of Object.values(MATERIALS)) if (m.maps) {
      names.add(`${m.maps}-n`);
      if (!NO_COLOR.has(m.maps)) names.add(`${m.maps}-c`);
    }
    let done = 0;
    await Promise.all([...names].map((n) => this.textures.load(n).then(() => progress(++done / names.size))));
  }

  /** Soft: the mesh carries its own tint and baked shading in a vertex color. */
  private make(f: Finish, soft: boolean): Material {
    const spec = MATERIALS[f.material];
    if (!spec) throw new Error(`Unknown material: ${f.material}`);
    const tint = new Color(f.color ?? spec.color);
    const rough = f.roughness ?? spec.roughness;
    if (spec.kind === 'metal') {
      const m = new MeshStandardNodeMaterial({ color: tint, metalness: 1 });
      m.roughnessNode = this.wear(3).x.sub(0.5).mul(0.22).add(rough);
      if (soft) this.soften(m, color(tint));
      return m;
    }
    const m = spec.through ? new ClothMaterial() : new MeshPhysicalNodeMaterial();
    m.name = f.material;
    if (spec.kind === 'plain') {
      m.color = tint;
      m.roughnessNode = this.wear(2).y.sub(0.5).mul(0.08).add(rough);
      if (soft) this.soften(m, color(tint));
      return m;
    }
    this.surface(m, spec, f, tint, rough);
    if (soft) this.soften(m, m.colorNode);
    if (m instanceof ClothMaterial) {
      m.share = spec.through!;
      m.field = this.ambient;
      if (f.material !== 'shade') m.emissiveNode = m.ambientGlow(m.colorNode);
    }
    return m;
  }

  /** Models carry their own part colors (rgb) and baked soft shadow (alpha) per vertex. */
  private soften(m: MeshStandardNodeMaterial, base: N): void {
    const v = attribute('color', 'vec4');
    m.colorNode = base.mul(v.rgb);
    m.aoNode = mix(0.3, 1, v.a);
  }

  private wear(scale: number, at: N = null): N {
    const p = positionWorld;
    return mix(float(0.5), texture(this.textures.noise, at ?? vec2(p.x.add(p.z), p.y.add(p.z.mul(0.37))).mul(1 / scale)), STYLE.wear);
  }

  private surface(m: MeshPhysicalNodeMaterial, spec: MaterialSpec, f: Finish, tint: Color, rough: number): void {
    const size = spec.size! * (f.scale ?? 1);
    const base = color(tint);
    const place = (): N => {
      let p = uv();
      if (f.rotation) { const [c, s] = [Math.cos(f.rotation), Math.sin(f.rotation)]; p = vec2(p.x.mul(c).add(p.y.mul(s)), p.y.mul(c).sub(p.x.mul(s))); }
      if (f.offset) p = p.add(vec2(...f.offset));
      return p;
    };
    const nMap = this.textures.get(`${spec.maps}-n`);
    const cMap = NO_COLOR.has(spec.maps!) ? null : this.textures.get(`${spec.maps}-c`);
    const bump = (spec.bump ?? 1) * STYLE.relief;
    // Packed as slope x, slope y, roughness; the third direction is worked out here.
    const slope = (s: N, k: number | N = 1): N => s.xy.mul(2).sub(1).mul(bump).mul(k);
    const asNormal = (xy: N): N => normalMap(vec3(xy, sqrt(max(float(1).sub(xy.dot(xy)), 0.05))).mul(0.5).add(0.5));
    const relief = (s: N): N => s.z;

    if (spec.kind === 'paint') {
      const p = place().toVar();
      const s = texture(nMap, p.div(size));
      const w = this.wear(2.3);
      m.colorNode = base.mul(w.x.sub(0.5).mul(0.035).add(1));
      m.normalNode = asNormal(slope(s));
      m.roughnessNode = float(rough).add(w.y.sub(0.5).mul(0.14)).add(relief(s).sub(0.5).mul(0.06));
      return;
    }

    if (spec.kind === 'planks') {
      const [L, W] = spec.plank as [number, number];
      const layout = Fn(() => {
        const p = place().toVar();
        const row = floor(p.y.div(W)).toVar();
        const along = p.x.div(L).add(hash(row.add(513)).mul(7)).toVar();
        const i = floor(along).toVar();
        // Boards come in random lengths: every joint is nudged by its own amount.
        const nudge = (k: N): N => hash(row.mul(131).add(k).add(9000)).sub(0.5).mul(0.62);
        const start = i.add(nudge(i)).toVar();
        const end = i.add(1).add(nudge(i.add(1))).toVar();
        const board = select(along.lessThan(start), i.sub(1), select(along.greaterThan(end), i.add(1), i)).toVar();
        const ends = min(abs(along.sub(start)), abs(along.sub(end))).mul(L);
        const sides = min(fract(p.y.div(W)), fract(p.y.div(W)).oneMinus()).mul(W);
        return t.vec4!(row.mul(131).add(board).add(20000), ends, sides, select(fract(p.y.div(W)).lessThan(0.5), -1, 1));
      })().toVar();
      const id = layout.x;
      const p = place();
      const q = vec2(p.y, p.x).div(size);
      const jump = vec2(hash(id), hash(id.add(77)));
      const mirror = vec2(sign(hash(id.add(31)).sub(0.5)), 1);
      const at = q.mul(mirror).add(jump);
      const sampleAt = (map: N) => texture(map, at).grad(dFdx(q).mul(mirror), dFdy(q).mul(mirror));
      const c = sampleAt(cMap).rgb;
      const s = sampleAt(nMap);
      const fw = fwidth(p.y);
      // The seam is under a millimeter; farther away it fades to its true average instead of shimmering.
      const seam = (d: N, w: number): N => smoothstep(w, max(fw, w * 0.6).add(w), d).oneMinus().mul(min(float(w * 1.6).div(max(fw, 1e-5)), 1));
      const gap = max(seam(layout.z, 0.0009), seam(layout.y, 0.0008)).toVar();
      const tone = hash(id.add(5)).toVar();
      const warm = hash(id.add(11));
      const shade = mix(vec3(0.80, 0.77, 0.74), vec3(1.10, 1.09, 1.05), tone).mul(mix(vec3(1.02, 0.995, 0.96), vec3(0.985, 1.0, 1.03), warm));
      const traffic = this.wear(3.1, p.mul(1 / 3.1));
      m.colorNode = c.mul(base).mul(shade).mul(traffic.x.sub(0.5).mul(0.07).add(1)).mul(gap.mul(0.72).oneMinus());
      const xy = slope(s);
      const edge = smoothstep(0.0032, 0.0006, layout.z).mul(layout.w).mul(0.16).mul(smoothstep(0.004, 0.0012, fw));
      m.normalNode = asNormal(vec2(xy.y, xy.x.mul(mirror.x)).add(vec2(0, edge)));
      m.roughnessNode = float(rough).add(relief(s).sub(0.5).mul(0.25)).add(traffic.y.sub(0.5).mul(0.16)).add(tone.sub(0.5).mul(0.05)).add(gap.mul(0.4));
      m.specularIntensity = 0.9;
      return;
    }

    if (spec.kind === 'siding') {
      const p = place();
      const row = floor(p.y.add(0.3).div(0.127));
      const s = texture(nMap, vec2(p.y, p.x).div(size).add(vec2(hash(row.add(40)), hash(row.add(90)))));
      const w = this.wear(3.7);
      const xy = slope(s);
      const dirt = smoothstep(0.9, 0.1, positionWorld.y).mul(w.z).mul(0.22 * STYLE.wear);
      m.colorNode = mix(base.mul(hash(row.add(7)).sub(0.5).mul(0.05).add(1)).mul(w.x.sub(0.5).mul(0.12).add(1)), color(0x6f6553), dirt);
      m.normalNode = asNormal(vec2(xy.y, xy.x));
      m.roughnessNode = float(rough).add(w.y.sub(0.5).mul(0.2)).add(relief(s).sub(0.5).mul(0.15));
      return;
    }

    if (spec.kind === 'shingles') {
      const p = place().toVar();
      const row = floor(p.y.div(0.143).add(0.001)).toVar();
      const x = p.x.div(0.235).add(hash(row.add(300)).mul(9)).toVar();
      const i = floor(x);
      const cut = i.add(hash(row.mul(57).add(i).add(4000)).mul(0.45));
      const tab = select(x.lessThan(cut), i.sub(1), i).toVar();
      const id = row.mul(57).add(tab).add(12000).toVar();
      const s = texture(nMap, p.div(size).add(vec2(hash(row).mul(3), 0)));
      const c = texture(cMap!, p.div(size * 0.6)).g;
      const w = this.wear(6.5);
      const near = smoothstep(0.02, 0.004, fwidth(p.x));
      // Far off, single shingles are finer than a pixel: settle to their average instead of shimmering.
      const fine = smoothstep(0.2, 0.05, max(fwidth(p.x), fwidth(p.y))).toVar();
      const slit = smoothstep(0.0, 0.02, abs(x.sub(cut))).oneMinus().mul(near).mul(0.5);
      const rise = fract(p.y.div(0.143).add(0.001));
      m.colorNode = base.mul(mix(0.97, mix(0.68, 1.26, hash(id)), fine)).mul(mix(vec3(1.02, 1, 0.98), mix(vec3(1.05, 1, 0.94), vec3(0.96, 1, 1.05), hash(id.add(3))), fine))
        .mul(c.sub(0.12).mul(1.6).add(0.95).clamp(0.6, 1.5)).mul(w.x.sub(0.5).mul(0.25).add(1)).mul(slit.oneMinus()).mul(mix(0.05, smoothstep(0.82, 1.0, rise).mul(0.45), fine).oneMinus());
      m.normalNode = asNormal(slope(s));
      m.roughnessNode = float(rough);
      return;
    }

    if (spec.kind === 'tiles') {
      const [W, H, J, shift] = spec.tile as [number, number, number, number];
      const k = f.scale ?? 1;
      const p = place().toVar();
      const row = floor(p.y.div(H * k)).toVar();
      const x = p.x.div(W * k).add(row.mod(2).abs().mul(shift)).toVar();
      const col = floor(x).toVar();
      const id = row.mul(211).add(col).add(30000).toVar();
      const inX = min(fract(x), fract(x).oneMinus()).mul(W * k).toVar();
      const inY = min(fract(p.y.div(H * k)), fract(p.y.div(H * k)).oneMinus()).mul(H * k).toVar();
      const gap = min(inX, inY);
      const fw = max(fwidth(p.x), fwidth(p.y)).toVar();
      // Joints fade to their true share of the surface with distance, so walls never shimmer.
      const share = min(J / (W * k) + J / (H * k), 1);
      const line = mix(smoothstep(float(J / 2).add(fw.mul(0.7)), float(J / 2).sub(fw.mul(0.7)), gap), float(share), smoothstep(H * k * 0.18, H * k * 0.6, fw)).toVar();
      const jump = vec2(hash(id), hash(id.add(77))).mul(7);
      const q = p.div(size);
      const c = texture(cMap!, q.add(jump)).grad(dFdx(q), dFdy(q)).rgb.mul(2);
      const s = texture(nMap, q.add(jump)).grad(dFdx(q), dFdy(q));
      const w = this.wear(3.3);
      let face: N = base.mul(mix(float(1), c.x.mul(0.5).add(c.y.mul(0.5)), spec.vein ? 0.15 : 0.8)).mul(hash(id.add(5)).sub(0.5).mul(2 * spec.vary!).add(1)).mul(mix(vec3(1), mix(vec3(1.06, 1, 0.92), vec3(0.95, 1, 1.05), hash(id.add(9))), spec.vary! * 2));
      if (spec.vein) {
        const u = p.mul(0.42).add(jump).toVar();
        const warp = texture(this.textures.noise, u.mul(0.33)).xy.sub(0.5).mul(0.9);
        const v = texture(this.textures.noise, u.mul(vec2(0.7, 0.35)).add(warp)).x;
        const vein = smoothstep(0.055, 0.0, abs(v.sub(0.5))).mul(texture(this.textures.noise, u.mul(0.6)).y);
        face = mix(face, vec3(0.32, 0.33, 0.34), vein.mul(spec.vein));
      }
      m.colorNode = mix(face, color(new Color(spec.grout!)), line).mul(w.x.sub(0.5).mul(0.14).add(1));
      // Rounded edges catch the light on both sides of every joint.
      const soft = J * 0.9 + 0.0015;
      const lean = (d: N, at: N): N => smoothstep(float(J / 2 + soft), float(J / 2), d).mul(select(fract(at).lessThan(0.5), -1, 1)).mul(0.35).mul(smoothstep(0.006, 0.0015, fw));
      m.normalNode = asNormal(slope(s, line.mul(-0.5).add(1)).add(vec2(lean(inX, x), lean(inY, p.y.div(H * k)))));
      m.roughnessNode = mix(float(rough).add(relief(s).sub(0.5).mul(0.12)).add(w.y.sub(0.5).mul(0.1)), float(0.92), line);
      return;
    }

    const p = place().toVar();
    const q = spec.across ? vec2(p.y, p.x).div(size) : p.div(size);
    let c: N = texture(cMap!, q).rgb;
    if (spec.fade) {
      const gray = c.dot(vec3(0.2126, 0.7152, 0.0722)).mul(2.6);
      // Every board has weathered a little differently.
      const each = texture(this.textures.noise, p.mul(0.043)).x;
      c = mix(c, vec3(gray), spec.fade).mul(each.mul(0.9).add(0.55));
    }
    const s = texture(nMap, q);
    const w = this.wear(spec.kind === 'fabric' ? 0.9 : 2.7);
    const relative = RELATIVE.has(spec.maps!);
    const xy = slope(s);
    m.colorNode = (relative ? c.mul(2) : c).mul(base).mul(w.x.sub(0.5).mul(spec.kind === 'fabric' ? 0.06 : 0.14).add(1));
    m.normalNode = asNormal(spec.across ? vec2(xy.y, xy.x) : xy);
    m.roughnessNode = float(rough).add(relief(s).sub(0.5).mul(spec.kind === 'wood' ? 0.3 : 0.1)).add(w.y.sub(0.5).mul(0.1));
    if (spec.sheen) {
      m.sheenNode = base.mul(spec.sheen);
      m.sheenRoughness = 0.55;
    }
    if (spec.through) m.side = DoubleSide;
    if (spec.kind === 'fabric') m.specularIntensity = 0.4;
  }
}
