import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, MeshBasicNodeMaterial, MeshLambertNodeMaterial, Group, PlaneGeometry, Quaternion, SphereGeometry, Vector2, Vector3, AdditiveBlending, Euler, type Frustum, Sphere } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PEOPLE_LAYER } from '../engine/engine';
import t, { type N } from '../engine/tsl';
import { SIZES, type Car, type CarKind } from './traffic';

const { attribute, float, smoothstep, step, uniform, vec3 } = t;

/** What a part is made of, besides its color. */
const [PLAIN, PAINT, HEAD, TAIL, PANE, SIGN] = [0, 1, 2, 3, 4, 5];
type Piece = [BufferGeometry, string, number?];
const GLASS = '#33444e';
const DARK = '#2b2f33';
const CREAM = '#efe6d3';
const CHROME = '#c9ccc8';

/** Set while the simple shapes are made that stand in for cars far away. */
let simple = false;
/** Cars closer than this many meters have round edges and wheels that turn. */
const CLOSE = 42;

/** A soft-edged block standing on `y`, its top drawn in by `top` (across, along) and moved back by `lean`. */
function block(w: number, h: number, d: number, r: number, x: number, y: number, z: number, top: [number, number] = [1, 1], lean = 0): BufferGeometry {
  const g: BufferGeometry = simple ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.05, h / 2.05, d / 2.05));
  // Slopes tilt the light by little enough that the normals can stay.
  if (top[0] !== 1 || top[1] !== 1 || lean) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const k = p.getY(i) / h + 0.5; p.setXYZ(i, p.getX(i) * (1 + (top[0] - 1) * k), p.getY(i), p.getZ(i) * (1 + (top[1] - 1) * k) + lean * k); }
  }
  return g.translate(x, y + h / 2, z);
}
const ball = (r: number, x: number, y: number, z: number, flat = 1) => new SphereGeometry(r, simple ? 5 : 14, simple ? 3 : 9).scale(1, 1, flat).translate(x, y, z);
const pair = (f: (s: number) => Piece): Piece[] => [f(-1), f(1)];

/** Lamps, bumpers, arches and plates: a friendly face for every car. */
function trim(kind: CarKind, eye: number, r = 0.15): Piece[] {
  const { length: L, width: W, wheel, axles } = SIZES[kind];
  const [f, b] = [-L / 2, L / 2];
  return [
    ...axles.map((z): Piece => [new CylinderGeometry(wheel + 0.075, wheel + 0.075, W + 0.012, simple ? 5 : 18, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, wheel, z), DARK]),
    [block(W * 0.96, 0.17, 0.2, 0.08, 0, 0.27, f + 0.07), CHROME], [block(W * 0.96, 0.17, 0.2, 0.08, 0, 0.27, b - 0.07), CHROME],
    ...pair((s) => [ball(r + 0.035, s * W * 0.33, eye, f + 0.1, 0.55), CREAM]), ...pair((s) => [ball(r, s * W * 0.33, eye, f + 0.055, 0.6), '#fff3d0', HEAD]),
    ...pair((s) => [block(0.2, 0.17, 0.08, 0.035, s * W * 0.36, eye - 0.06, b - 0.015), '#a8322c', TAIL]),
    [block(W * 0.3, 0.075, 0.05, 0.03, 0, eye - 0.1, f + 0.01), DARK], [block(0.4, 0.12, 0.04, 0.015, 0, 0.47, b - 0.005), CREAM],
    [block(W * 0.9, 0.12, L * 0.86, 0.05, 0, 0.2, 0), DARK],
  ];
}
/** A cabin of glass with painted posts and roof. */
function cabin(W: number, z0: number, z1: number, y: number, h: number, posts: number[], roof: string, kind = PAINT, lean = 0.06): Piece[] {
  const [d, z] = [z1 - z0, (z0 + z1) / 2];
  const top: [number, number] = [0.8, 0.74];
  const at = (k: number) => z + (k - 0.5) * d;
  return [
    [block(W * 0.88, h, d, 0.17, 0, y, z, top, lean), GLASS, PANE],
    [block(W * 0.755, 0.12, d * 0.8, 0.055, 0, y + h - 0.075, z + lean), roof, kind],
    ...posts.map((k): Piece => [block(W * 0.895, h - 0.01, 0.1, 0.03, 0, y, at(k), [0.8, 1], lean - (k - 0.5) * d * 0.26), roof, kind]),
  ];
}
function doors(W: number, zs: number[], y: number, h: number): Piece[] {
  return zs.flatMap((z) => [[block(W + 0.008, h, 0.018, 0.004, 0, y, z), DARK] as Piece, ...pair((s) => [block(0.035, 0.04, 0.15, 0.015, s * (W / 2 + 0.008), y + h * 0.78, z + 0.17), CHROME])]);
}
const mirrors = (W: number, z: number, y: number): Piece[] => pair((s) => [ball(0.085, s * (W / 2 + 0.015), y, z, 0.7), '#ffffff', PAINT]);

const SHAPES: Record<CarKind, () => Piece[]> = {
  pip: () => { const { length: L, width: W } = SIZES.pip; return [
    [block(W, 0.6, L, 0.27, 0, 0.28, 0), '#ffffff', PAINT], ...cabin(W, -0.78, 1.32, 0.8, 0.68, [0.52], '#ffffff'), ...doors(W, [-0.42], 0.4, 0.42), ...mirrors(W, -0.55, 0.92), ...trim('pip', 0.64, 0.17),
  ]; },
  wagon: () => { const { length: L, width: W } = SIZES.wagon; return [
    [block(W, 0.56, L, 0.22, 0, 0.28, 0), '#ffffff', PAINT], ...cabin(W, -0.85, 2.02, 0.78, 0.62, [0.36, 0.68], '#ffffff', PAINT, 0.04), ...doors(W, [-0.5, 0.42], 0.4, 0.4), ...mirrors(W, -0.62, 0.88), ...trim('wagon', 0.62, 0.13),
    [block(W + 0.014, 0.17, L * 0.8, 0.05, 0, 0.44, 0.05), '#a9794f'],
    ...pair((s) => [block(0.04, 0.04, 1.7, 0.015, s * 0.5, 1.46, 0.62), CHROME]), [block(0.72, 0.2, 0.5, 0.06, -0.08, 1.47, 0.4), '#b9674a'], [block(0.5, 0.17, 0.62, 0.06, 0.1, 1.47, 1.02), '#4f7f86'],
  ]; },
  van: () => { const { length: L, width: W } = SIZES.van; return [
    [block(W, 0.75, L, 0.24, 0, 0.28, 0), '#ffffff', PAINT], [block(W * 0.985, 1.0, L * 0.965, 0.26, 0, 0.88, 0.05, [0.9, 0.93], 0.05), CREAM], [block(W * 0.8, 0.09, L * 0.8, 0.04, 0, 1.85, 0.12), '#ffffff', PAINT],
    [block(W * 0.86, 0.56, 0.2, 0.09, 0, 1.13, -L / 2 + 0.2, [0.93, 1], 0.07), GLASS, PANE],
    ...[-1.2, -0.12, 0.92].map((z): Piece => [block(W * 0.99, 0.44, 0.82, 0.12, 0, 1.17, z, [0.945, 0.97]), GLASS, PANE]), [block(W * 0.7, 0.42, 0.12, 0.06, 0, 1.2, L / 2 - 0.11, [0.95, 1], -0.03), GLASS, PANE],
    ...doors(W, [-0.68, 0.4], 0.4, 0.56), ...mirrors(W, -1.62, 1.1), ...trim('van', 0.7, 0.17), [ball(0.13, 0, 0.8, -L / 2 + 0.03, 0.35), CREAM],
  ]; },
  pickup: () => { const { length: L, width: W } = SIZES.pickup; return [
    [block(W, 0.56, L, 0.2, 0, 0.32, 0), '#ffffff', PAINT], ...cabin(W, -1.0, 0.52, 0.82, 0.68, [0.92], '#ffffff', PAINT, 0.07), ...doors(W, [-0.62, 0.4], 0.44, 0.42), ...mirrors(W, -0.72, 0.94), ...trim('pickup', 0.68, 0.14),
    ...pair((s) => [block(0.12, 0.26, 1.7, 0.05, s * (W / 2 - 0.065), 0.8, 1.36), '#ffffff', PAINT]), [block(W * 0.94, 0.26, 0.12, 0.05, 0, 0.8, L / 2 - 0.08), '#ffffff', PAINT],
    [block(W * 0.8, 0.03, 1.55, 0.01, 0, 0.875, 1.34), DARK], [block(0.5, 0.3, 0.5, 0.03, -0.35, 0.88, 0.95), '#b98a5a'], [ball(0.27, -0.35, 1.28, 0.95), '#6f9a58'], [ball(0.21, 0.28, 1.06, 1.05), '#d98a3f'], [ball(0.18, 0.42, 1.03, 1.45), '#d98a3f'], [ball(0.19, 0.02, 1.04, 1.5), '#cf7a35'],
  ]; },
  cab: () => { const { length: L, width: W } = SIZES.cab; return [
    [block(W, 0.58, L, 0.24, 0, 0.28, 0), '#ffffff', PAINT], ...cabin(W, -0.82, 1.36, 0.8, 0.66, [0.5], CREAM, PLAIN), ...doors(W, [-0.45, 0.42], 0.4, 0.42), ...mirrors(W, -0.58, 0.9), ...trim('cab', 0.64, 0.145),
    [block(W + 0.012, 0.13, L * 0.84, 0.03, 0, 0.6, 0), '#e8795a'], ...Array.from({ length: 9 }, (_, i): Piece => [block(W + 0.018, 0.065, 0.16, 0.01, 0, 0.6 + (i % 2) * 0.065, -1.4 + i * 0.35), CREAM]),
    [block(0.56, 0.17, 0.2, 0.07, 0, 1.45, 0.24), '#ffb48a', SIGN],
  ]; },
  bus: () => { const { length: L, width: W } = SIZES.bus; return [
    [block(W, 1.05, L, 0.26, 0, 0.32, 0), '#ffffff', PAINT], [block(W * 0.985, 1.35, L * 0.985, 0.3, 0, 1.18, 0, [0.95, 0.98]), CREAM], [block(W * 0.8, 0.12, L * 0.82, 0.05, 0, 2.48, 0), '#ffffff', PAINT],
    [block(W + 0.014, 0.12, L * 0.93, 0.04, 0, 1.24, 0), '#4f8f8a'],
    [block(W * 0.86, 0.78, 0.2, 0.1, 0, 1.36, -L / 2 + 0.085, [0.98, 1], 0.03), GLASS, PANE], [block(W * 0.7, 0.55, 0.14, 0.08, 0, 1.5, L / 2 - 0.05), GLASS, PANE], [block(W * 0.62, 0.17, 0.12, 0.05, 0, 2.2, -L / 2 + 0.07), '#ffd58a', SIGN],
    ...Array.from({ length: 6 }, (_, i): Piece => [block(W * 0.992, 0.62, 0.84, 0.13, 0, 1.46, -2.55 + i * 1.02, [0.965, 0.98]), GLASS, PANE]),
    [block(0.03, 1.5, 0.78, 0.01, W / 2 - 0.004, 0.42, -2.55), '#4f8f8a'], [block(0.03, 1.15, 0.6, 0.01, W / 2 + 0.006, 0.66, -2.55), GLASS, PANE],
    ...trim('bus', 0.78, 0.17),
  ]; },
};

function shape(pieces: Piece[]): BufferGeometry {
  const c = new Color();
  return mergeGeometries(pieces.map(([g, color, kind = PLAIN]) => {
    const f = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(f.attributes)) if (k !== 'position' && k !== 'normal') f.deleteAttribute(k);
    c.set(color);
    const n = f.getAttribute('position').count;
    const all = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) all.set([c.r, c.g, c.b, kind], i * 4);
    return f.setAttribute('color', new BufferAttribute(all, 4));
  }));
}
function wheel(): BufferGeometry {
  const tire = new LatheGeometry([[0.5, -0.5], [0.88, -0.5], [1, -0.32], [1, 0.32], [0.88, 0.5], [0.5, 0.5]].map(([x, y]) => new Vector2(x, y)), 20).rotateZ(Math.PI / 2);
  const hub = new CylinderGeometry(0.62, 0.62, 0.84, 16).rotateZ(Math.PI / 2);
  const spokes = [0, 1, 2].map((i): Piece => [new RoundedBoxGeometry(0.92, 1.0, 0.2, 1, 0.05).rotateX((i * Math.PI) / 3), '#9da3a3']);
  return shape([[tire, '#26282b'], [hub, '#e4e2da'], ...spokes, [new CylinderGeometry(0.2, 0.2, 0.98, 10).rotateZ(Math.PI / 2), CREAM]]);
}

/** The same car for far away: straight edges, and wheels that belong to it. */
function plain(kind: CarKind): BufferGeometry {
  simple = true;
  try {
    const { axles, wheel: r, width } = SIZES[kind];
    return shape([...SHAPES[kind](), ...axles.map((z): Piece => [new CylinderGeometry(r, r, width + 0.04, 9).rotateZ(Math.PI / 2).translate(0, r, z), '#3d3f41'])]);
  } finally { simple = false; }
}

/** Draws every car in town with one call per kind and distance, one for all wheels and one for the shade beneath. */
export class CarView {
  readonly group = new Group();
  private readonly glow = uniform(0);
  private readonly bright = uniform(1);
  private readonly shadeOf = uniform(0.4);
  private readonly bodies = new Map<string, { mesh: InstancedMesh; paint: InstancedBufferAttribute }>();
  private readonly wheels: InstancedMesh;
  private readonly shade: InstancedMesh;
  private readonly beams: InstancedMesh;

  constructor(most: number) {
    const m = new MeshLambertNodeMaterial();
    const [c, paint] = [attribute('color', 'vec4'), attribute('paint', 'vec4')];
    const is = (k: number): N => step(c.a.sub(k).abs(), 0.25);
    m.colorNode = t.mix(c.rgb, paint.rgb.mul(c.rgb), is(PAINT));
    // Parked cars (less than 0) are dark.
    m.emissiveNode = vec3(1, 0.86, 0.62).mul(is(HEAD)).mul(this.glow).mul(2.6)
      .add(vec3(1, 0.09, 0.05).mul(is(TAIL)).mul(this.glow.mul(0.7).add(paint.a.mul(this.bright).mul(0.55))))
      .add(vec3(1, 0.7, 0.42).mul(is(PANE)).mul(this.glow).mul(0.035))
      .add(c.rgb.mul(is(SIGN)).mul(this.glow).mul(1.1)).mul(step(-0.5, paint.a));
    for (const kind of Object.keys(SHAPES) as CarKind[]) for (const far of [false, true]) {
      const paints = new InstancedBufferAttribute(new Float32Array(most * 4), 4);
      const mesh = this.many((far ? plain(kind) : shape(SHAPES[kind]())).setAttribute('paint', paints), m, most);
      this.bodies.set(kind + (far ? ' far' : ''), { mesh, paint: paints });
    }
    this.wheels = this.many(wheel(), new MeshLambertNodeMaterial({ vertexColors: true }), most * 4);
    const dark = new MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    const at = attribute('uv', 'vec2').sub(0.5).abs().mul(2);
    dark.opacityNode = smoothstep(1, 0.55, at.x).mul(smoothstep(1, 0.72, at.y)).mul(this.shadeOf);
    this.shade = this.many(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), dark, most);
    const light = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    const u = attribute('uv', 'vec2');
    // Two soft cones that melt into one a little way ahead.
    const off = u.x.sub(0.5).abs();
    const cone = smoothstep(float(0.12).add(u.y.mul(0.36)), 0, off).mul(smoothstep(0, 0.12, u.y)).mul(smoothstep(1, 0.2, u.y));
    light.colorNode = vec3(1, 0.84, 0.58).mul(cone).mul(this.glow).mul(0.26);
    this.beams = this.many(new PlaneGeometry(3.4, 7.5).rotateX(-Math.PI / 2).translate(0, 0, -3.75), light, most);
  }
  private many(g: BufferGeometry, m: MeshLambertNodeMaterial | MeshBasicNodeMaterial, n: number): InstancedMesh {
    const mesh = new InstancedMesh(g, m, n);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.receiveShadow = m instanceof MeshLambertNodeMaterial;
    mesh.layers.set(PEOPLE_LAYER);
    this.group.add(mesh);
    return mesh;
  }

  private readonly m = new Matrix4();
  private readonly k = new Matrix4();
  private readonly w = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly v = new Vector3();
  private readonly s = new Vector3();
  private readonly ball = new Sphere();
  private readonly color = new Color();

  /** `sun` points at the sun, in town terms. `dusk` runs from 0 by day to 1 at night. */
  draw(lists: Car[][], view: Frustum, eye: Vector3, sun: Vector3, dusk: number, exposure: number): void {
    const { m, k, q, e, v, s } = this;
    this.glow.value = dusk / exposure;
    this.bright.value = 1 / exposure;
    this.shadeOf.value = 0.5 * (1 - dusk * 0.4);
    for (const b of this.bodies.values()) b.mesh.count = 0;
    this.wheels.count = this.shade.count = this.beams.count = 0;
    const cast = Math.min(0.55, (0.3 * Math.hypot(sun.x, sun.z)) / Math.max(0.15, sun.y)) * (1 - dusk);
    const flat = Math.hypot(sun.x, sun.z) || 1;
    for (const list of lists) for (const c of list) {
      if (c.off) continue;
      const size = SIZES[c.kind];
      this.ball.center.set(c.x, 1, c.z);
      this.ball.radius = size.length / 2 + (dusk > 0.05 ? 7 : 0.8);
      if (!view.intersectsSphere(this.ball)) continue;
      const far = (c.x - eye.x) ** 2 + (c.z - eye.z) ** 2;
      if (far > 260 ** 2) continue;
      const b = this.bodies.get(c.kind + (far > CLOSE ** 2 ? ' far' : ''))!;
      // A little bounce when it brakes or pulls away.
      m.compose(v.set(c.x, 0.05 + (c.y ?? 0), c.z), q.setFromEuler(e.set(c.pitch, c.yaw, c.lean ?? 0)), s.set(1, 1, 1));
      const i = b.mesh.count++;
      b.mesh.setMatrixAt(i, m);
      this.color.set(c.color);
      b.paint.setXYZW(i, this.color.r, this.color.g, this.color.b, c.id >= 1000 ? -1 : +c.braking);
      const own = c.y !== undefined;
      m.compose(v, q.setFromEuler(own ? e : e.set(0, c.yaw, 0)), s);
      if (far <= CLOSE ** 2) for (const z of size.axles) for (const x of [-1, 1]) {
        k.makeRotationX(-c.roll);
        // Front wheels turn with the steering.
        if (c.steer && z < 0) k.premultiply(this.w.makeRotationY(-c.steer));
        k.scale(this.v.set(0.2, size.wheel, size.wheel)).setPosition(x * (size.width / 2 - 0.06), size.wheel, z).premultiply(m);
        this.wheels.setMatrixAt(this.wheels.count++, k);
      }
      if (far < 150 ** 2) {
        k.compose(v.set(c.x - (sun.x / flat) * cast, 0.066 + (c.y ?? 0), c.z - (sun.z / flat) * cast), q, s.set(size.width + 0.55 + cast, 1, size.length + 0.5 + cast));
        this.shade.setMatrixAt(this.shade.count++, k);
        s.set(1, 1, 1);
        if (dusk > 0.05 && c.id < 1000) { k.makeTranslation(0, 0.02, -size.length / 2 + 0.2).premultiply(m); this.beams.setMatrixAt(this.beams.count++, k); }
      }
    }
    for (const x of [...[...this.bodies.values()].map((b) => b.mesh), this.wheels, this.shade, this.beams]) {
      x.visible = x.count > 0;
      if (!x.visible) continue;
      x.instanceMatrix.needsUpdate = true;
      const p = x.geometry.getAttribute('paint');
      if (p) p.needsUpdate = true;
    }
  }
  dispose(): void { this.group.removeFromParent(); for (const x of this.group.children as InstancedMesh[]) { x.geometry.dispose(); (x.material as MeshBasicNodeMaterial).dispose(); x.dispose(); } }
}
