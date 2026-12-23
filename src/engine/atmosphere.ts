/**
 * A physical sky on the CPU, used for the sun's color and the total light the
 * sky and ground give. `sky.ts` draws the same model on the GPU.
 *
 * Light in this game is measured in kilolux. Full sun is about 100, a bright
 * room about 0.5, a lamp-lit room at night about 0.1.
 */
export const RAYLEIGH = [5.802e-3, 13.558e-3, 33.1e-3] as const;
export const MIE = 4.6e-3;
export const MIE_ABSORB = 0.5e-3;
export const OZONE = [0.65e-3, 1.881e-3, 0.085e-3] as const;
export const EARTH = 6360;
export const TOP = 6460;
export const SUN_TOP = [128, 126, 122] as const;
export const MIE_G = 0.78;
export const VIEW_HEIGHT = 0.2;

export type RGB = [number, number, number];

const exitDistance = (r: number, mu: number, radius: number) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + radius * radius));

function extinctionAt(h: number): RGB {
  const dr = Math.exp(-h / 8);
  const dm = Math.exp(-h / 1.2);
  const oz = Math.max(0, 1 - Math.abs(h - 25) / 15);
  return [0, 1, 2].map((i) => RAYLEIGH[i]! * dr + (MIE + MIE_ABSORB) * dm + OZONE[i]! * oz) as RGB;
}

/** Share of sunlight that reaches height h with the sun at elevation sine mu. */
export function transmittance(h: number, mu: number, steps = 24): RGB {
  const r = EARTH + h;
  if (mu < 0 && r * Math.sqrt(1 - mu * mu) < EARTH) return [0, 0, 0];
  const len = exitDistance(r, mu, TOP);
  const depth: RGB = [0, 0, 0];
  let prev = 0;
  for (let i = 1; i <= steps; i++) {
    const t = len * (i / steps) ** 2;
    const m = (t + prev) / 2;
    const hh = Math.sqrt(r * r + m * m + 2 * r * mu * m) - EARTH;
    const e = extinctionAt(hh);
    for (let k = 0; k < 3; k++) depth[k]! += e[k]! * (t - prev);
    prev = t;
  }
  return depth.map((d) => Math.exp(-d)) as RGB;
}

/** Radiance of the clear sky in direction d for a sun at s. */
export function skyRadiance(d: RGB, s: RGB, steps = 16): RGB {
  const mu = Math.max(0.0, d[1]);
  const r = EARTH + VIEW_HEIGHT;
  const len = exitDistance(r, mu, TOP);
  const cos = d[0] * s[0] + d[1] * s[1] + d[2] * s[2];
  const pr = (3 / (16 * Math.PI)) * (1 + cos * cos);
  const g = MIE_G;
  const pm = ((3 / (8 * Math.PI)) * (1 - g * g) * (1 + cos * cos)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * cos, 1.5));
  const L: RGB = [0, 0, 0];
  const depth: RGB = [0, 0, 0];
  let prev = 0;
  for (let i = 1; i <= steps; i++) {
    const t = len * (i / steps) ** 2;
    const dt = t - prev;
    const m = (t + prev) / 2;
    prev = t;
    const rr = Math.sqrt(r * r + m * m + 2 * r * mu * m);
    const h = rr - EARTH;
    const up = (r * s[1] + m * cos) / rr;
    const e = extinctionAt(h);
    const T = transmittance(h, up, 8);
    const Tm = transmittance(h, Math.max(0.03, up + 0.12), 8);
    const night = Math.min(1, Math.max(0, (up + 0.3) / 0.3));
    for (let k = 0; k < 3; k++) {
      depth[k]! += e[k]! * dt * 0.5;
      const A = Math.exp(-depth[k]!);
      const sr = RAYLEIGH[k]! * Math.exp(-h / 8);
      const sm = MIE * Math.exp(-h / 1.2);
      L[k]! += A * dt * SUN_TOP[k]! * (T[k]! * (sr * pr + sm * pm) + Tm[k]! * (sr + sm) * MULTI * night ** 3);
      depth[k]! += e[k]! * dt * 0.5;
    }
  }
  return L;
}
/** Light scattered more than once, folded into one even term. */
export const MULTI = 0.1;

export interface Daylight {
  /** Direct sun on a surface facing it. */
  sun: RGB;
  /** Sky light on flat ground. */
  sky: RGB;
  /** Everything reaching flat ground. */
  total: RGB;
  horizon: RGB;
}

export function daylight(s: RGB): Daylight {
  const up = s[1];
  const T = transmittance(VIEW_HEIGHT, up, 40);
  // The disc sinks gradually rather than switching off.
  const disc = Math.min(1, Math.max(0, (up + 0.005) / 0.012));
  const sun = T.map((t, i) => t * SUN_TOP[i]! * disc) as RGB;
  const sky: RGB = [0, 0, 0];
  const horizon: RGB = [0, 0, 0];
  const rows = 6;
  const cols = 10;
  for (let i = 0; i < rows; i++) {
    const y = (i + 0.5) / rows;
    const c = Math.sqrt(1 - y * y);
    for (let j = 0; j < cols; j++) {
      const a = ((j + 0.5) / cols) * Math.PI * 2;
      const L = skyRadiance([c * Math.cos(a), y, c * Math.sin(a)], s, 10);
      for (let k = 0; k < 3; k++) {
        sky[k]! += (L[k]! * y * 2 * Math.PI) / (rows * cols);
        if (i === 0) horizon[k]! += L[k]! / cols;
      }
    }
  }
  return { sun, sky, total: [0, 1, 2].map((k) => sky[k]! + sun[k]! * Math.max(0, up)) as RGB, horizon };
}
