import {
  BufferAttribute, DataTexture, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, MeshLambertNodeMaterial, RedFormat, UnsignedByteType, Vector3, Vector4, type Texture,
} from 'three/webgpu';
import t, { type N } from '../engine/tsl';
import { inView } from '../engine/engine';
import type { Vec2 } from '../model/types';

const {
  Fn, attribute, cameraPosition, cos, distance, fract, mix, sin, smoothstep, texture, time, transformNormalToView, uniform, varying, vec2, vec3,
} = t;

const TILE = 1;
const MASK = 1024;
/** Tips and roots, shared by the blades and the ground under them so the two meet without a line. */
const TIP = vec3(0.105, 0.255, 0.035);
const ROOT = vec3(0.060, 0.150, 0.024);

/** Slow patches of lusher, drier and thinner lawn. */
export function lawnTone(noise: Texture, p: N): N {
  const a = texture(noise, p.mul(1 / 17)).x;
  const b = texture(noise, p.mul(1 / 3.7).add(0.37)).y;
  const dry = smoothstep(0.52, 0.95, a.mul(0.6).add(b.mul(0.5)));
  return mix(vec3(0.94, 1.0, 0.92), vec3(1.22, 1.12, 0.95), dry).mul(b.mul(0.34).add(0.83));
}
export const lawnGround = (noise: Texture, p: N): N => mix(ROOT, TIP, 0.52).mul(lawnTone(noise, p));

/** One square of grass. Every blade is real geometry with its own lean and length. */
function tuft(perMeter: number, segments: number, seed: number): { position: Float32Array; info: Float32Array; index: number[] } {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const position: number[] = [];
  const info: number[] = [];
  const index: number[] = [];
  const count = Math.round(perMeter * TILE * TILE);
  for (let i = 0; i < count; i++) {
    const x = rnd() * TILE;
    const z = rnd() * TILE;
    const a = rnd() * Math.PI * 2;
    const h = 0.034 + rnd() * 0.034;
    const w = (0.0034 + rnd() * 0.0026) * (segments === 1 ? 1.9 : 1);
    const lean = 0.012 + rnd() * 0.034;
    const base = position.length / 3;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const la = a + Math.PI / 2 + (rnd() - 0.5);
    for (let k = 0; k <= segments; k++) {
      const f = k / segments;
      const y = h * f * (1 - 0.18 * f * f);
      const out = lean * f * f;
      const half = k === segments ? 0 : w * (1 - 0.45 * f);
      const at = (side: number) => {
        position.push(x + cx * half * side + Math.cos(la) * out, y, z + cz * half * side + Math.sin(la) * out);
        info.push(f, rnd() * 0.15 + i / count * 0.85, x, z);
      };
      if (k === segments) at(0);
      else { at(-1); at(1); }
    }
    for (let k = 0; k < segments; k++) {
      const q = base + k * 2;
      if (k === segments - 1) index.push(q, q + 1, q + 2);
      else index.push(q, q + 1, q + 3, q, q + 3, q + 2);
    }
  }
  return { position: new Float32Array(position), info: new Float32Array(info), index };
}

interface Ring { mesh: Mesh<InstancedBufferGeometry>; offsets: InstancedBufferAttribute; inner: number; outer: number }

/** Grass around the player only: thick near your feet, thinner farther out, ground color beyond. */
export class Lawn {
  private rings: Ring[] = [];
  private cell = '';
  readonly meshes: Mesh[] = [];

  private readonly picture = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  private readonly mask: DataTexture;
  /** Square meters where at least one blade can stand. */
  private green = new Uint8Array(0);

  private readonly area = uniform(new Vector4());
  constructor(noise: Texture, private limit: { x: number; z0: number; z1: number }, density: number, radius: number) {
    const m = new DataTexture(new Uint8Array(MASK * MASK), MASK, MASK, RedFormat, UnsignedByteType);
    m.minFilter = m.magFilter = LinearFilter;
    m.unpackAlignment = 1;
    this.mask = m;
    this.picture.canvas.width = this.picture.canvas.height = MASK;
    if (density <= 0) return;
    const near = radius * 0.38;
    this.rings.push(this.ring(noise, tuft(2600 * density, 2, 11), 0, near, 1.4));
    this.rings.push(this.ring(noise, tuft(950 * density, 1, 23), near, radius, 5));
  }

  private ring(noise: Texture, src: ReturnType<typeof tuft>, inner: number, outer: number, fade: number): Ring {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(src.position, 3));
    g.setAttribute('info', new BufferAttribute(src.info, 4));
    g.setIndex(src.index);
    const cap = Math.ceil((outer * 2 + 3) ** 2);
    const offsets = new InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    g.setAttribute('tile', offsets);
    g.instanceCount = 0;
    const m = new MeshLambertNodeMaterial({ side: DoubleSide });
    const info = attribute('info', 'vec4');
    const tile = attribute('tile', 'vec2');
    const root = tile.add(info.zw).toVar();
    // Keep off walks, steps and the house, blade by blade.
    const spot = root.sub(this.area.xy).div(this.area.zw);
    const clear = smoothstep(0.55, 0.9, texture(this.mask, spot).level(0).x);
    const range = distance(root, cameraPosition.xz);
    // Blades drop out one at a time with distance, so there is no visible ring.
    const keep = smoothstep(outer, outer - fade, range.add(info.y.mul(fade * 0.8))).mul(inner > 0 ? smoothstep(inner - 1.4, inner - 0.2, range.add(info.y.mul(0.4))) : 1);
    const patch = texture(noise, root.mul(1 / 2.9)).level(0).z;
    const size = keep.mul(clear).mul(patch.mul(0.55).add(0.72));
    const gust = texture(noise, root.mul(1 / 11).add(vec2(time.mul(0.035), time.mul(0.021)))).level(0).x;
    const sway = gust.sub(0.42).mul(0.03).add(sin(time.mul(2.3).add(root.x.mul(5)).add(root.y.mul(3))).mul(0.0022)).mul(info.x.mul(info.x));
    m.positionNode = Fn(() => {
      const p = attribute('position', 'vec3');
      const local = p.xz.sub(info.zw).mul(size);
      return vec3(root.x.add(local.x).add(sway), p.y.mul(size).sub(size.oneMinus().mul(0.02)), root.y.add(local.y).add(sway.mul(0.6)));
    })();
    // Shaded like a soft surface rather than thousands of tiny mirrors.
    const turn = info.y.mul(6.283 * 37);
    m.normalNode = transformNormalToView(vec3(cos(turn).mul(0.34), 1, sin(turn).mul(0.34)).normalize());
    const tone = varying(lawnTone(noise, root).mul(fract(info.y.mul(91)).mul(0.42).add(0.79)));
    m.colorNode = mix(ROOT, TIP, info.x.pow(0.8)).mul(tone);
    m.aoNode = mix(0.45, 1, info.x);
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    inView(mesh);
    this.meshes.push(mesh);
    return { mesh, offsets, inner, outer };
  }

  update(eye: Vector3, forward: Vector3): void {
    const x = Math.floor(eye.x / TILE);
    const z = Math.floor(eye.z / TILE);
    const heading = Math.round(Math.atan2(forward.x, forward.z) / 0.3);
    const key = `${x},${z},${heading}`;
    if (key === this.cell) return;
    this.cell = key;
    const [fx, fz] = [Math.sin(heading * 0.3), Math.cos(heading * 0.3)];
    for (const r of this.rings) {
      let n = 0;
      const a = r.offsets.array as Float32Array;
      const R = Math.ceil(r.outer) + 1;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const [cx, cz] = [(x + i + 0.5) * TILE, (z + j + 0.5) * TILE];
        const [dx, dz] = [cx - eye.x, cz - eye.z];
        const d = Math.hypot(dx, dz);
        if (d > r.outer + 0.8 || d < r.inner - 2.2) continue;
        // Nothing behind the player's back is drawn.
        if (d > 2.2 && dx * fx + dz * fz < d * 0.38 - 0.8) continue;
        if (Math.abs(cx) > this.limit.x - 1 || cz < this.limit.z0 + 1 || cz > this.limit.z1 - 1) continue;
        if (!this.green[(z + j - this.z0) * this.wide + (x + i - this.x0)]) continue;
        a[n * 2] = (x + i) * TILE;
        a[n * 2 + 1] = (z + j) * TILE;
        n++;
      }
      r.mesh.geometry.instanceCount = n;
      r.mesh.visible = n > 0;
      r.offsets.needsUpdate = true;
    }
  }

  private x0 = 0;
  private z0 = 0;
  private wide = 0;

  /** Marks where the house, steps and walks stand, so nothing grows there. */
  setBare(bare: Vec2[][], limit = this.limit): void {
    this.limit = limit;
    const { x, z0, z1 } = limit;
    this.area.value.set(-x, z0, 2 * x, z1 - z0);
    const c = this.picture;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, MASK, MASK);
    c.fillStyle = '#000';
    for (const p of bare) {
      c.beginPath();
      for (const [px, pz] of p) c.lineTo(((px + x) / (2 * x)) * MASK, ((pz - z0) / (z1 - z0)) * MASK);
      c.fill();
    }
    const px = c.getImageData(0, 0, MASK, MASK).data;
    const to = this.mask.image.data as Uint8Array;
    this.x0 = Math.floor(-x);
    this.z0 = Math.floor(z0);
    this.wide = Math.ceil(2 * x) + 2;
    this.green = new Uint8Array(this.wide * (Math.ceil(z1 - z0) + 2));
    for (let j = 0; j < MASK; j++) {
      const row = (Math.floor(z0 + ((j + 0.5) / MASK) * (z1 - z0)) - this.z0) * this.wide;
      for (let i = 0; i < MASK; i++) {
        const v = px[(j * MASK + i) * 4]!;
        to[j * MASK + i] = v;
        if (v > 140) this.green[row + Math.floor(-x + ((i + 0.5) / MASK) * 2 * x) - this.x0] = 1;
      }
    }
    this.mask.needsUpdate = true;
    this.cell = '';
  }
}
