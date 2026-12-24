import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, type UniformNode } from 'three/webgpu';
import t, { type N } from '../engine/tsl';

const { abs, float, fract, length, mix, select, sin, smoothstep, step, time, uniform, uv, vec2, vec3, floor, max } = t as Record<string, N>;

/** What is on: number 0 is off. */
export const CHANNELS = ['', 'Sunset drive', 'Fish tank', 'Dance party'];
export interface Screen { mesh: Mesh; channel: UniformNode<'float', number> }

const disc = (p: N, c: N, r: number, soft = 0.006): N => smoothstep(r, r - soft, length(p.sub(c)));

/** A car rolling along the coast while the sun goes down. */
function drive(p: N): N {
  const y = p.y;
  let c = mix(vec3(1, 0.62, 0.3), vec3(0.36, 0.2, 0.55), smoothstep(0.35, 1, y));
  c = mix(c, vec3(1, 0.9, 0.5), disc(p, vec2(1.15, 0.56), 0.17));
  const far = sin(p.x.mul(3).add(time.mul(0.15))).mul(0.05).add(sin(p.x.mul(7.3).add(time.mul(0.35))).mul(0.025)).add(0.46);
  c = mix(c, vec3(0.45, 0.2, 0.42), smoothstep(far.add(0.004), far, y));
  const near = sin(p.x.mul(2.2).add(time.mul(0.8))).mul(0.05).add(0.31);
  c = mix(c, vec3(0.2, 0.36, 0.3), smoothstep(near.add(0.004), near, y));
  c = mix(c, vec3(0.16, 0.15, 0.2), step(y, 0.22));
  const dash = step(fract(p.x.mul(2.4).add(time.mul(2.6))), 0.5).mul(step(abs(y.sub(0.1)), 0.008));
  c = mix(c, vec3(1, 0.85, 0.4), dash);
  const hop = sin(time.mul(9)).mul(0.004);
  const q = p.sub(vec2(0.72, hop.add(0.2)));
  const body = step(abs(q.x), 0.19).mul(step(abs(q.y.sub(0.03)), 0.038));
  const cab = step(abs(q.x.add(0.02)), float(0.115).sub(q.y.sub(0.06).mul(0.5))).mul(step(abs(q.y.sub(0.1)), 0.036));
  c = mix(c, vec3(0.92, 0.22, 0.22), max(body, cab));
  c = mix(c, vec3(0.75, 0.92, 1), step(abs(abs(q.x.add(0.02)).sub(0.045)), 0.033).mul(step(abs(q.y.sub(0.098)), 0.022)));
  for (const x of [-0.11, 0.11]) { c = mix(c, vec3(0.05, 0.05, 0.07), disc(q, vec2(x, -0.012), 0.04)); c = mix(c, vec3(0.8, 0.8, 0.85), disc(q, vec2(x, -0.012), 0.017)); }
  return c;
}

/** Fat, happy fish going both ways. */
function tank(p: N): N {
  let c = mix(vec3(0.02, 0.16, 0.36), vec3(0.1, 0.62, 0.78), p.y);
  c = c.add(max(sin(p.x.mul(9).add(p.y.mul(4)).add(time.mul(0.7))), 0).mul(p.y).mul(0.09));
  c = mix(c, vec3(0.92, 0.8, 0.52), smoothstep(0.004, 0, p.y.sub(sin(p.x.mul(6)).mul(0.02)).sub(0.1)));
  for (const x of [0.2, 0.34, 1.38, 1.52]) { const w = p.x.sub(x).sub(sin(p.y.mul(12).add(time.mul(1.6)).add(x * 9)).mul(0.02)); c = mix(c, vec3(0.16, 0.6, 0.32), step(abs(w), 0.016).mul(step(p.y, 0.25 + ((x * 37) % 1) * 0.22)).mul(step(0.08, p.y))); }
  const fish: [number, number, number, number, number, number][] = [[0.13, 0.7, 0.09, 1, 0.55, 0.12], [-0.1, 0.45, 0.11, 0.98, 0.85, 0.2], [0.19, 0.3, 0.06, 1, 0.4, 0.62], [-0.16, 0.82, 0.05, 0.6, 0.45, 1]];
  fish.forEach(([v, y, r, R, G, B], i) => {
    const x = fract(time.mul(v / 2.2).add(i * 0.29)).mul(2.2).sub(0.22);
    const q = p.sub(vec2(x, sin(time.mul(1.3).add(i * 2)).mul(0.03).add(y))).mul(vec2(v > 0 ? 1 : -1, 1));
    const tail = step(q.x.add(r * 0.7).abs().mul(-1).add(r * 0.62), abs(q.y)).oneMinus().mul(step(q.x, -r * 0.7)).mul(step(-r * 1.6, q.x.add(sin(time.mul(9)).mul(r * 0.1))));
    c = mix(c, vec3(R * 0.8, G * 0.8, B * 0.8), tail);
    c = mix(c, vec3(R, G, B), smoothstep(r, r - 0.006, length(q.mul(vec2(0.78, 1.25)))));
    c = mix(c, vec3(1, 1, 1), step(abs(q.x.add(r * 0.1)), r * 0.13).mul(step(length(q.mul(vec2(0.78, 1.25))), r - 0.006)));
    c = mix(c, vec3(1, 1, 1), disc(q, vec2(r * 0.7, r * 0.2), r * 0.22)); c = mix(c, vec3(0.03, 0.03, 0.06), disc(q, vec2(r * 0.76, r * 0.2), r * 0.11));
  });
  for (let i = 0; i < 4; i++) c = mix(c, vec3(0.85, 0.97, 1), disc(p, vec2(sin(time.mul(2).add(i)).mul(0.02).add(0.45 + i * 0.25), fract(time.mul(0.22 + i * 0.04).add(i * 0.37)).mul(1.1)), 0.012 + i * 0.003).mul(0.7));
  return c;
}

/** Colored squares that jump to a beat. */
function party(p: N): N {
  const beat = floor(time.mul(2.2));
  const cell = floor(p.mul(vec2(5, 5)));
  const h = fract(sin(cell.x.mul(12.9).add(cell.y.mul(78.2)).add(beat.mul(3.7))).mul(4375.5));
  let c = vec3(sin(h.mul(6.28)).mul(0.5).add(0.5), sin(h.mul(6.28).add(2.1)).mul(0.5).add(0.5), sin(h.mul(6.28).add(4.2)).mul(0.5).add(0.5)).mul(0.75);
  const k = fract(p.mul(5));
  c = c.mul(step(0.05, k.x).mul(step(0.05, k.y)).mul(0.8).add(0.2));
  const hop = abs(sin(time.mul(6.9))).mul(0.07);
  const [sway, side] = [sin(time.mul(3.45)).mul(0.05), vec3(1, 1, 1)];
  const q = p.sub(vec2(sway.add(0.89), hop.add(0.5)));
  // A smiling face bouncing in the middle of it all.
  c = mix(c, vec3(1, 0.83, 0.2), disc(q, vec2(0, 0), 0.24));
  for (const x of [-0.08, 0.08]) c = mix(c, vec3(0.1, 0.08, 0.1), disc(q.mul(vec2(1, 0.6)), vec2(x, 0.035), 0.028));
  c = mix(c, vec3(0.1, 0.08, 0.1), disc(q, vec2(0, -0.04), 0.13).mul(step(q.y, -0.05)));
  c = mix(c, side, disc(q, vec2(0, -0.04), 0.125).mul(step(q.y, -0.055)).mul(step(-0.09, q.y)));
  return c;
}

/** The lit picture on a television. As bright on the screen by day as by night, so it can always be watched. */
export function makeScreen(exposure: N): Screen {
  const channel = uniform(0) as UniformNode<'float', number>;
  const m = new MeshBasicNodeMaterial();
  const p = uv().mul(vec2(1.777, 1));
  const c = channel as N;
  const edge = uv().sub(0.5).abs();
  m.colorNode = select(c.lessThan(1.5), drive(p), select(c.lessThan(2.5), tank(p), party(p))).pow(1.6).mul(smoothstep(0.75, 0.3, length(edge)).mul(0.35).add(0.65)).mul(0.85).div(exposure);
  const mesh = new Mesh(new PlaneGeometry(1.404, 0.79), m);
  mesh.position.set(0, 0.003, 0.0462);
  mesh.visible = false;
  return { mesh, channel };
}
