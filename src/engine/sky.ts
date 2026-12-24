import {
  Color, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, NodeMaterial, PMREMGenerator, QuadMesh,
  RenderTarget, RepeatWrapping, Vector3, type CubeRenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import t, { type N } from './tsl';
import { EARTH, MIE, MIE_ABSORB, MIE_G, MULTI, OZONE, RAYLEIGH, SUN_TOP, TOP, VIEW_HEIGHT, daylight, type Daylight, type RGB } from './atmosphere';

const {
  Fn, Loop, cos, dot, equirectUV, exp, float, hash, max, mix, mx_fractal_noise_float, normalize,
  positionWorldDirection, pow, sin, smoothstep, sqrt, texture, uniform, uv, vec2, vec3, vec4,
} = t;

const TAU = Math.PI * 2;

const extinction = Fn(([h]: N[]) => {
  const dr = exp(h.div(-8));
  const dm = exp(h.div(-1.2));
  const oz = max(0, float(1).sub(h.sub(25).abs().div(15)));
  return vec3(...RAYLEIGH).mul(dr).add(float(MIE + MIE_ABSORB).mul(dm)).add(vec3(...OZONE).mul(oz));
});

const sunThrough = Fn(([h, mu]: N[]) => {
  const r = float(EARTH).add(h).toVar();
  const len = r.negate().mul(mu).add(sqrt(max(0, r.mul(r).mul(mu.mul(mu).sub(1)).add(TOP * TOP)))).toVar();
  const depth = vec3(0).toVar();
  const prev = float(0).toVar();
  Loop(8, ({ i }: N) => {
    const f = float(i).add(1).div(8);
    const t = len.mul(f.mul(f)).toVar();
    const m = t.add(prev).mul(0.5).toVar();
    const hh = sqrt(r.mul(r).add(m.mul(m)).add(r.mul(mu).mul(m).mul(2))).sub(EARTH);
    depth.addAssign(extinction(hh).mul(t.sub(prev)));
    prev.assign(t);
  });
  // The planet itself blocks a sun that is well below the horizon.
  const shadow = mu.lessThan(0).and(r.mul(sqrt(max(0, float(1).sub(mu.mul(mu))))).lessThan(EARTH));
  return shadow.select(vec3(0), exp(depth.negate()));
});

/** Everything about the sky: what you see, what it lights, and how it changes with the clock. */
export class Sky {
  readonly sunDir = uniform(new Vector3(0, 1, 0));
  readonly cover = uniform(0.42);
  readonly drift = uniform(0);
  private readonly sunLight = uniform(new Vector3());
  private readonly skyLight = uniform(new Vector3());
  private readonly groundLight = uniform(new Vector3());
  private readonly night = uniform(0);
  private readonly air = new RenderTarget(384, 192, { type: HalfFloatType, depthBuffer: false });
  private readonly dome: RenderTarget;
  private readonly quad = new QuadMesh(undefined as never);
  private readonly airMaterial = new NodeMaterial();
  private readonly domeMaterial = new NodeMaterial();
  private readonly pmrem: PMREMGenerator;
  private pmremTarget: CubeRenderTarget | null = null;
  light: Daylight = { sun: [0, 0, 0], sky: [0, 0, 0], total: [0, 0, 0], horizon: [0, 0, 0] };
  readonly horizon = new Color();
  readonly backgroundNode: N;

  constructor(private readonly renderer: WebGPURenderer, width = 2048) {
    this.pmrem = new PMREMGenerator(renderer);
    this.dome = new RenderTarget(width, width / 2, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.dome.texture.mapping = EquirectangularReflectionMapping;
    this.dome.texture.wrapS = RepeatWrapping;
    this.air.texture.wrapS = RepeatWrapping;
    this.airMaterial.outputNode = this.airNode();
    this.domeMaterial.outputNode = this.domeNode();
    for (const m of [this.airMaterial, this.domeMaterial]) m.depthTest = m.depthWrite = false;

    const dir = positionWorldDirection;
    // From a tall building one sees over the hills. What lies behind them is haze, not the ground's reflected light.
    const seen = vec3(dir.x, max(dir.y, 0.012), dir.z).normalize();
    const base = texture(this.dome.texture, equirectUV(seen)).level(0).rgb;
    const c = dot(dir, this.sunDir);
    // The disc is far brighter than the display can show; this is enough for a natural glare.
    const disc = smoothstep(0.99996, 0.999972, c).mul(smoothstep(-0.01, 0.0, dir.y));
    const glow = pow(max(c, 0), 1800).mul(0.35).add(pow(max(c, 0), 180).mul(0.02));
    // Hold the haze back near the horizon where ground fog takes over.
    this.backgroundNode = base.add(vec3(this.sunLight).mul(disc.mul(60).add(glow)).mul(smoothstep(-0.02, 0.02, dir.y)));
  }

  /** Direction for a pixel of the panorama, matching three's equirect layout. */
  private direction(): N {
    const p = uv();
    const phi = p.x.sub(0.5).mul(TAU);
    const lat = p.y.sub(0.5).mul(Math.PI);
    return vec3(cos(phi).mul(cos(lat)), sin(lat), sin(phi).mul(cos(lat)));
  }

  private airNode(): N {
    return Fn(() => {
      const d = this.direction().toVar();
      const s = this.sunDir;
      const mu = max(0.0, d.y).toVar();
      const dd = normalize(vec3(d.x, mu, d.z)).toVar();
      const r = float(EARTH + VIEW_HEIGHT);
      const len = r.negate().mul(mu).add(sqrt(r.mul(r).mul(mu.mul(mu).sub(1)).add(TOP * TOP))).toVar();
      const c = dot(dd, s).toVar();
      const pr = c.mul(c).add(1).mul(3 / (16 * Math.PI));
      const g = MIE_G;
      const pm = c.mul(c).add(1).mul(((3 / (8 * Math.PI)) * (1 - g * g)) / (2 + g * g)).div(pow(max(1e-3, float(1 + g * g).sub(c.mul(2 * g))), 1.5));
      const L = vec3(0).toVar();
      const depth = vec3(0).toVar();
      const prev = float(0).toVar();
      Loop(20, ({ i }: N) => {
        const f = float(i).add(1).div(20);
        const t = len.mul(f.mul(f)).toVar();
        const dt = t.sub(prev).toVar();
        const m = t.add(prev).mul(0.5).toVar();
        const rr = sqrt(r.mul(r).add(m.mul(m)).add(r.mul(mu).mul(m).mul(2))).toVar();
        const h = rr.sub(EARTH).toVar();
        const up = r.mul(s.y).add(m.mul(c)).div(rr).toVar();
        const step = extinction(h).mul(dt).mul(0.5).toVar();
        depth.addAssign(step);
        const sr = vec3(...RAYLEIGH).mul(exp(h.div(-8)));
        const sm = float(MIE).mul(exp(h.div(-1.2)));
        const dusk = up.add(0.3).div(0.3).clamp(0, 1);
        const single = sunThrough(h, up).mul(sr.mul(pr).add(sm.mul(pm)));
        const many = sunThrough(h, max(0.03, up.add(0.12))).mul(sr.add(sm)).mul(MULTI).mul(dusk.mul(dusk).mul(dusk));
        L.addAssign(exp(depth.negate()).mul(dt).mul(vec3(...SUN_TOP)).mul(single.add(many)));
        depth.addAssign(step);
        prev.assign(t);
      });
      return vec4(L, 1);
    })();
  }

  private domeNode(): N {
    return Fn(() => {
      const d = this.direction().toVar();
      const sky = texture(this.air.texture, uv()).level(0).rgb.toVar();
      const nightSky = mix(vec3(0.00042, 0.00055, 0.00105), vec3(0.00016, 0.00024, 0.0006), max(d.y, 0)).mul(this.night);
      sky.addAssign(nightSky);
      // Stars.
      const cell = d.mul(210).floor();
      const star = hash(dot(cell, vec3(1, 157, 113)).add(5000));
      sky.addAssign(vec3(0.8, 0.9, 1).mul(smoothstep(0.9985, 1, star).mul(0.03).mul(this.night).mul(smoothstep(0.05, 0.4, d.y))));

      // Two sheets of cloud: fair-weather cumulus and high thin cirrus.
      const p = vec2(d.x, d.z).div(max(d.y, 0.02).add(0.09)).toVar();
      const q = p.mul(1.15).add(vec2(this.drift, this.drift.mul(0.4)));
      const shape = mx_fractal_noise_float(vec3(q, this.drift.mul(0.5)), 6, 2.1, 0.52, 1).mul(0.5).add(0.5).toVar();
      const toSun = normalize(vec2(this.sunDir.x, this.sunDir.z).add(1e-4)).mul(0.09);
      const lee = mx_fractal_noise_float(vec3(q.add(toSun), this.drift.mul(0.5)), 4, 2.1, 0.52, 1).mul(0.5).add(0.5).toVar();
      const edge = float(1).sub(this.cover).toVar();
      const thick = smoothstep(edge, edge.add(0.3), shape).toVar();
      const alpha = smoothstep(0, 0.4, thick).mul(0.94);
      const lit = exp(smoothstep(edge, edge.add(0.4), lee).mul(-1.9)).toVar();
      const near = max(dot(d, this.sunDir), 0);
      const silver = pow(near, 12).mul(float(1).sub(thick)).mul(1.6);
      const cumulus = vec3(this.sunLight).mul(lit.mul(0.24).add(silver.mul(0.24)).add(0.015)).add(vec3(this.skyLight).mul(0.3))
        .add(vec3(this.groundLight).mul(0.02)).add(vec3(0.0004, 0.0005, 0.0008).mul(this.night));
      const wisps = mx_fractal_noise_float(vec3(p.x.mul(0.35), p.y.mul(1.3), 3.7), 5, 2.2, 0.55, 1).mul(0.5).add(0.5);
      const cirrus = smoothstep(0.5, 0.95, wisps).mul(0.35);
      const cirrusColor = vec3(this.sunLight).mul(pow(near, 6).mul(0.25).add(0.13)).add(vec3(this.skyLight).mul(0.24));
      const reach = smoothstep(0.015, 0.16, d.y);
      sky.assign(mix(sky, cirrusColor, cirrus.mul(reach)));
      sky.assign(mix(sky, cumulus, alpha.mul(reach)));

      // Below the horizon: lit ground, so walls get true upward bounce from grass.
      const ground = vec3(this.groundLight).mul(vec3(0.118, 0.121, 0.098)).div(Math.PI);
      sky.assign(mix(sky, ground, smoothstep(0.0, -0.06, d.y)));
      return vec4(sky, 1);
    })();
  }

  /** Redraws the sky for a sun position. Cheap enough to run many times a second while time moves. */
  update(sun: RGB): void {
    this.sunDir.value.set(...sun);
    this.light = daylight(sun);
    this.sunLight.value.set(...this.light.sun);
    this.skyLight.value.set(...this.light.sky).divideScalar(Math.PI);
    this.groundLight.value.set(...this.light.total);
    this.night.value = 1 - Math.min(1, Math.max(0, (sun[1] + 0.22) / 0.22));
    this.horizon.setRGB(...(this.light.horizon.map((v) => v + 0.0004) as RGB));
    const { renderer, quad } = this;
    const target = renderer.getRenderTarget();
    quad.material = this.airMaterial;
    renderer.setRenderTarget(this.air);
    quad.render(renderer);
    quad.material = this.domeMaterial;
    renderer.setRenderTarget(this.dome);
    quad.render(renderer);
    renderer.setRenderTarget(target);
    this.pmremTarget = this.pmrem.fromEquirectangular(this.dome.texture, this.pmremTarget);
  }

  get environment() {
    return this.pmremTarget!.texture;
  }

  dispose(): void {
    this.air.dispose();
    this.dome.dispose();
    this.pmremTarget?.dispose();
    this.pmrem.dispose();
    this.airMaterial.dispose();
    this.domeMaterial.dispose();
  }
}

