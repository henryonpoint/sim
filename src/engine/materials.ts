import { Color, DoubleSide, FrontSide, MeshBasicNodeMaterial, MeshLambertNodeMaterial, MeshStandardNodeMaterial, type Material } from 'three/webgpu';
import catalog from '../content/materials.json';
import type { Finish } from '../model/types';
import type { AmbientField } from './ambient';
import { ClothMaterial } from './cloth';
import type { Textures } from './textures';
import t, { type N } from './tsl';

const { cameraPosition, positionWorld, time, abs, attribute, color, float, floor, fract, fwidth, hash, max, min, mix, smoothstep, texture, uv, vec2, vec3, dFdx, dFdy } = t;

export interface MaterialSpec {
  name: string;
  kind: 'paint' | 'siding' | 'shingles' | 'barrel' | 'leafy' | 'water' | 'tint' | 'map' | 'planks' | 'wood' | 'fabric' | 'metal' | 'plain' | 'tiles';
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
/** Polished stone and concrete keep a reflection; everything else is matte. */
const SHINY = new Set(['tiles', 'tint']);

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
    for (const m of Object.values(MATERIALS)) if (m.maps && !NO_COLOR.has(m.maps)) names.add(`${m.maps}-c`);
    let done = 0;
    await Promise.all([...names].map((n) => this.textures.load(n).then(() => progress(++done / names.size))));
  }

  /** Soft: the mesh carries its own tint and baked shading in a vertex color. */
  private make(f: Finish, soft: boolean): Material {
    const spec = MATERIALS[f.material];
    if (!spec) throw new Error(`Unknown material: ${f.material}`);
    const tint = new Color(f.color ?? spec.color);
    const rough = f.roughness ?? spec.roughness;
    if (spec.kind === 'metal' || spec.kind === 'plain') {
      // The few things that should gleam: taps, porcelain, black glass.
      const m = new MeshStandardNodeMaterial({ color: tint, metalness: spec.kind === 'metal' ? 1 : 0, roughness: rough });
      if (soft) this.soften(m, color(tint));
      return m;
    }
    const m = spec.through ? new ClothMaterial() : SHINY.has(spec.kind) && rough < 0.35 ? new MeshStandardNodeMaterial({ roughness: Math.max(0.16, rough) }) : new MeshLambertNodeMaterial();
    m.name = f.material;
    this.surface(m, spec, f, tint);
    if (soft) this.soften(m, m.colorNode);
    if (m instanceof ClothMaterial) {
      m.roughness = rough;
      m.share = spec.through!;
      m.field = this.ambient;
      if (f.material !== 'shade') m.emissiveNode = m.ambientGlow(m.colorNode);
    }
    return m;
  }

  /** Models carry their own part colors (rgb) and baked soft shadow (alpha) per vertex. */
  private soften(m: N, base: N): void {
    const v = attribute('color', 'vec4');
    m.colorNode = base.mul(v.rgb);
    m.aoNode = mix(0.3, 1, v.a);
  }

  /**
   * Surfaces the way an illustrator would do them: clean color, the pattern that
   * tells you what it is (boards, tiles, shingles), and no stains, pores or bumps.
   * It is also what keeps the game fast: one or two texture reads instead of ten.
   */
  private surface(m: Material & N, spec: MaterialSpec, f: Finish, tint: Color): void {
    const size = spec.size! * (f.scale ?? 1);
    const base = color(tint);
    let p: N = uv();
    if (f.rotation && spec.kind !== 'water') { const [c, s] = [Math.cos(f.rotation), Math.sin(f.rotation)]; p = vec2(p.x.mul(c).add(p.y.mul(s)), p.y.mul(c).sub(p.x.mul(s))); }
    if (f.offset) p = p.add(vec2(...f.offset));
    p = p.toVar();
    const map = spec.maps && !NO_COLOR.has(spec.maps) ? this.textures.get(`${spec.maps}-c`) : null;
    /** The texture calmed toward its own average, which its smallest copy holds. */
    const calm = (at: N, keep: number, grad?: N): N => {
      const c = grad ? texture(map!, at).grad(dFdx(grad), dFdy(grad)) : texture(map!, at);
      return mix(texture(map!, vec2(0.5)).level(9).rgb, c.rgb, keep);
    };
    const line = (d: N, w: number, fw: N): N => smoothstep(float(w).add(fw.mul(0.7)), float(w).sub(fw.mul(0.7)), d).mul(min(float(w * 2).div(max(fw, 1e-5)), 1));

    if (spec.kind === 'paint') { m.colorNode = base; return; }

    // Leaves seen as soft dabs of light and dark.
    if (spec.kind === 'leafy') {
      const q = positionWorld;
      const at = vec2(q.x.add(q.z.mul(0.83)), q.y.mul(1.1).add(q.x.sub(q.z).mul(0.31)));
      const v = texture(this.textures.noise, at.mul(0.42)).x.sub(0.5).mul(0.9).add(texture(this.textures.noise, at.mul(1.55)).y.sub(0.5).mul(0.9));
      m.colorNode = base.mul(v.add(1).clamp(0.45, 1.5));
      return;
    }

    // Pool water: a tiled floor seen through ripples, with dancing light. `scale` and `rotation` carry the pool's size.
    if (spec.kind === 'water') {
      const [w, d] = [f.scale ?? 8, f.rotation ?? 4];
      const u = uv();
      const n = (at: N) => texture(this.textures.noise, at).xy.sub(0.5);
      const ripple = n(u.mul(0.13).add(vec2(time.mul(0.012), time.mul(0.008)))).add(n(u.mul(0.21).sub(vec2(time.mul(0.009), time.mul(0.014))))).toVar();
      const look = cameraPosition.sub(positionWorld).normalize().toVar();
      // How far the line of sight drifts before it reaches the floor or a wall.
      const deep = 1.35;
      const slide = look.xz.div(max(look.y, 0.12).add(0.35)).mul(deep).toVar();
      const at = u.sub(vec2(slide.x, slide.y.negate())).add(ripple.mul(0.55)).toVar();
      const hit = vec2(at.x.clamp(0, w), at.y.clamp(0, d)).toVar();
      const past = abs(at.x.sub(hit.x)).add(abs(at.y.sub(hit.y)));
      const wall = smoothstep(0.0, 0.05, past);
      const g = fract(hit.div(0.5)).sub(0.5).abs();
      const lineW = smoothstep(0.455, 0.485, max(g.x, g.y)).mul(wall.oneMinus());
      const net = smoothstep(0.1, 0.0, abs(n(hit.mul(0.19).add(ripple.mul(0.12)).add(vec2(time.mul(0.01), 0))).x.mul(2).add(n(hit.mul(0.31).sub(vec2(0, time.mul(0.013)))).y))).mul(0.45);
      const floorColor = base.mul(mix(float(1.12), float(0.78), wall)).mul(lineW.mul(0.16).oneMinus()).add(vec3(0.55, 0.8, 0.8).mul(net).mul(wall.mul(0.6).oneMinus()).mul(0.55));
      const glance = float(1).sub(max(look.y, 0)).pow(4).mul(0.55);
      m.colorNode = mix(floorColor, vec3(0.62, 0.8, 0.9), glance);
      return;
    }

    if (spec.kind === 'planks') {
      const [L, W] = spec.plank as [number, number];
      const row = floor(p.y.div(W)).toVar();
      const along = p.x.div(L).add(hash(row.add(513)).mul(7)).toVar();
      const id = row.mul(131).add(floor(along)).add(20000).toVar();
      const fw = max(fwidth(p.x), fwidth(p.y)).toVar();
      const ends = min(fract(along), fract(along).oneMinus()).mul(L);
      const sides = min(fract(p.y.div(W)), fract(p.y.div(W)).oneMinus()).mul(W);
      const gap = max(line(sides, 0.0018, fw), line(ends, 0.0016, fw));
      const q = vec2(p.y, p.x).div(size);
      const c = calm(q.add(vec2(hash(id), hash(id.add(77)))), 0.55, q);
      m.colorNode = c.mul(base).mul(mix(0.86, 1.1, hash(id.add(5)))).mul(gap.mul(0.5).oneMinus());
      return;
    }

    if (spec.kind === 'siding') { m.colorNode = base.mul(hash(floor(p.y.add(0.3).div(0.127)).add(7)).sub(0.5).mul(0.04).add(1)); return; }

    if (spec.kind === 'shingles') {
      const row = floor(p.y.div(0.2).add(0.001)).toVar();
      const x = p.x.div(0.3).add(row.mod(2).abs().mul(0.5)).toVar();
      const fine = smoothstep(0.22, 0.06, max(fwidth(p.x), fwidth(p.y))).toVar();
      const rise = fract(p.y.div(0.2).add(0.001));
      const slit = min(fract(x), fract(x).oneMinus()).lessThan(0.035).select(0.22, 0);
      const shade = hash(row.mul(57).add(floor(x)).add(12000)).sub(0.5).mul(0.26).add(1).sub(slit).sub(smoothstep(0.8, 1.0, rise).mul(0.3));
      m.colorNode = base.mul(mix(float(0.95), shade, fine));
      return;
    }

    // Rounded clay tiles: the shape is real, the overlap of each row and the color of each tile are painted on.
    if (spec.kind === 'barrel') {
      const row = floor(p.y.div(0.38)).toVar();
      const rise = fract(p.y.div(0.38));
      const fine = smoothstep(0.3, 0.08, max(fwidth(p.x), fwidth(p.y))).toVar();
      const id = row.mul(57).add(floor(p.x.div(0.24))).add(12000).toVar();
      const x = fract(p.x.div(0.24));
      const groove = smoothstep(0.2, 0.0, min(x, x.oneMinus())).mul(0.42);
      const shade = hash(id).sub(0.5).mul(0.34).add(1).sub(smoothstep(0.86, 1.0, rise).mul(0.38));
      m.colorNode = base.mul(mix(float(0.97), shade, fine)).mul(groove.oneMinus());
      return;
    }

    if (spec.kind === 'tiles') {
      const [W, H, J, shift] = spec.tile as [number, number, number, number];
      const k = f.scale ?? 1;
      const row = floor(p.y.div(H * k)).toVar();
      const x = p.x.div(W * k).add(row.mod(2).abs().mul(shift)).toVar();
      const id = row.mul(211).add(floor(x)).add(30000).toVar();
      const gap = min(min(fract(x), fract(x).oneMinus()).mul(W * k), min(fract(p.y.div(H * k)), fract(p.y.div(H * k)).oneMinus()).mul(H * k));
      const fw = max(fwidth(p.x), fwidth(p.y)).toVar();
      const share = min(J / (W * k) + J / (H * k), 1);
      const joint = mix(smoothstep(float(J / 2).add(fw.mul(0.7)), float(J / 2).sub(fw.mul(0.7)), gap), float(share), smoothstep(H * k * 0.18, H * k * 0.6, fw));
      let face: N = base.mul(hash(id.add(5)).sub(0.5).mul(2 * spec.vary!).add(1));
      if (spec.vein) {
        const u = p.mul(0.42).add(vec2(hash(id), hash(id.add(77))).mul(7)).toVar();
        const warp = texture(this.textures.noise, u.mul(0.33)).xy.sub(0.5).mul(0.9);
        const v = texture(this.textures.noise, u.mul(vec2(0.7, 0.35)).add(warp)).x;
        face = mix(face, vec3(0.45, 0.46, 0.48), smoothstep(0.045, 0.0, abs(v.sub(0.5))).mul(spec.vein * 0.6));
      }
      m.colorNode = mix(face, color(new Color(spec.grout!)), joint);
      return;
    }

    let c: N = map ? calm(spec.across ? vec2(p.y, p.x).div(size) : p.div(size), spec.kind === 'fabric' ? 0.3 : 0.55) : vec3(1);
    if (spec.fade) c = mix(c, vec3(c.dot(vec3(0.2126, 0.7152, 0.0722)).mul(2.6)), spec.fade).mul(0.95);
    m.colorNode = (RELATIVE.has(spec.maps!) ? c.mul(2) : c).mul(base);
    if (spec.through) m.side = DoubleSide;
  }
}
