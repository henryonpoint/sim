import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, type Texture, type WebGPURenderer } from 'three/webgpu';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

/** Loads GPU-compressed textures once each. */
export class Textures {
  readonly ktx2: KTX2Loader;
  readonly noise = noiseTexture();
  private readonly cache = new Map<string, Promise<Texture>>();
  private readonly ready = new Map<string, Texture>();

  constructor(readonly renderer: WebGPURenderer, readonly anisotropy: number) {
    this.ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}assets/basis/`).setWorkerLimit(3);
    this.ktx2.detectSupport(renderer as never);
    this.noise.anisotropy = 1;
  }

  load(name: string): Promise<Texture> {
    let p = this.cache.get(name);
    if (!p) {
      p = this.ktx2.loadAsync(`${import.meta.env.BASE_URL}assets/textures/${name}.ktx2`).then((t) => {
        t.wrapS = t.wrapT = RepeatWrapping;
        t.anisotropy = this.anisotropy;
        this.ready.set(name, t);
        return t;
      });
      this.cache.set(name, p);
    }
    return p;
  }

  get(name: string): Texture {
    const t = this.ready.get(name);
    if (!t) throw new Error(`Texture ${name} was not loaded`);
    return t;
  }
}

/** Four channels of soft tileable noise, for wear and tone that never lines up with the pattern. */
function noiseTexture(): Texture {
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(S * S);
    for (const [cells, gain] of [[4, 1], [8, 0.55], [16, 0.3], [32, 0.18]] as const) {
      const g = Array.from({ length: cells * cells }, random);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const [fx, fy] = [(x / S) * cells, (y / S) * cells];
        const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
        const e = (v: number) => v * v * v * (v * (v * 6 - 15) + 10);
        const [u, v] = [e(fx - ix), e(fy - iy)];
        const at = (i: number, j: number) => g[(j % cells) * cells + (i % cells)]!;
        sum[y * S + x]! += gain * ((at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v);
      }
    }
    const lo = Math.min(...sum);
    const hi = Math.max(...sum);
    for (let i = 0; i < S * S; i++) data[i * 4 + c] = Math.round(((sum[i]! - lo) / (hi - lo)) * 255);
  }
  const t = new DataTexture(data, S, S, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
