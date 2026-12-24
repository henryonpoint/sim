// Runs inside a copy of So Fashion (dev/bake.ts), served by its own dev server. See bake.cjs.
// Takes each person of cast.json apart into a head (face, hair, hat, glasses) and an outfit (body and clothes),
// on one skeleton, with a number for every color so the game can choose the colors itself.
import * as THREE from 'three';
import { files, palettes, START, type Look } from '../src/game/look';
import { garment, type Outfit, type Slot } from '../src/game/outfit';
import { shade } from '../src/view/girl';
import { Head } from '../src/view/head';
import { FACE, FacePainter } from '../src/view/paint';
import { FIXED, loadRig, sew } from '../src/view/wear';

const base = document.createElement('base'); base.href = '/'; document.head.append(base);
interface Cast { id: string; look: Partial<Look>; wear: Partial<Record<Slot, [string, number]>> }

const GROUP: Record<string, number> = { top: 0, dress: 0, bottom: 3, shoes: 6, coat: 9, bag: 12, jewelry: 15, hat: 18, glasses: 21, clip: 24 };
const SKIN = 27, NAIL = 28, FIX = 29, HAIR = 33, TIE = 35;
/** Kinds past the fabrics. */
const FACES = 20, BALD = 21, LOCKS = 22, BARE = 23;
/** A color that says its own number however much it is shaded. */
const sent = (k: number): string => '#' + [127, Math.round((127 * (k & 7)) / 7), Math.round((127 * (k >> 3)) / 7)].map((v) => v.toString(16).padStart(2, '0')).join('');
const read = (a: ArrayLike<number>, i: number): [number, number] => { const r = Math.max(1, a[i]!); return [Math.round((a[i + 1]! / r) * 7) + 8 * Math.round((a[i + 2]! / r) * 7), r / 127]; };

const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Longer legs and a longer body: grown people, not children. The game undoes this to draw the fabrics. */
const LEG = [0.1, 0.56, 1.3], BODY = [0.56, 1.05, 1.1];
const grow = (y: number) => y + Math.max(0, Math.min(y, LEG[1]!) - LEG[0]!) * (LEG[2]! - 1) + Math.max(0, Math.min(y, BODY[1]!) - BODY[0]!) * (BODY[2]! - 1);
const joints = ['hips', 'torso', 'chest', 'neck', 'head', 'clav0', 'arm0', 'fore0', 'hand0', 'thigh0', 'shin0', 'foot0', 'clav1', 'arm1', 'fore1', 'hand1', 'thigh1', 'shin1', 'foot1', 'tail', 'hem'];
const TAIL = 19, HEM = 20;

interface Part { v: number[]; n: number[]; j: number[]; w: number[]; c: number[]; e: number[]; t: number[]; k: number[] }
const part = (): Part => ({ v: [], n: [], j: [], w: [], c: [], e: [], t: [], k: [] });
let shape = 0;
/** Shade in the folds, as much as the game's own light leaves out. */
const dim = (ao: number, sh: number, skin: number) => ((0.6 * ((0.3 + 0.35 * skin) * (1 - sh) + sh) + 0.55 * (skin ? Math.sqrt(ao) : ao)) / 1.15) ** (1 / 2.2);
function add(p: Part, x: number, y: number, z: number, nx: number, ny: number, nz: number, w: [number, number][], c: [number, number, number, number], e: [number, number] = [0, 0]): void {
  p.v.push(-x, grow(y), -z); p.n.push(-nx, ny, -nz);
  const best = [...w].filter((q) => q[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4); while (best.length < 4) best.push([0, 0]);
  const all = best.reduce((s, q) => s + q[1], 0); p.j.push(...best.map((q) => q[0])); p.w.push(...best.map((q) => q[1] / all)); p.c.push(...c); p.e.push(...e);
}
/** Marks each connected piece, so that small ones are not lost when the figure is made lighter. */
function faces(p: Part, ix: ArrayLike<number>, from: number, split: boolean): void {
  for (let i = 0; i < ix.length; i++) p.t.push(ix[i]! + from);
  const n = p.v.length / 3 - from; const up = Array.from({ length: n }, (_, i) => i); const root = (a: number): number => { while (up[a] !== a) a = up[a] = up[up[a]!]!; return a; };
  if (split) for (let i = 0; i < ix.length; i += 3) { up[root(ix[i]!)] = root(ix[i + 1]!); up[root(ix[i + 1]!)] = root(ix[i + 2]!); }
  const ids = new Map<number, number>(); if (!split) shape++; for (let i = 0; i < n; i++) { if (!split) { p.k.push(shape); continue; } const r = root(i); if (!ids.has(r)) ids.set(r, ++shape); p.k.push(ids.get(r)!); }
}
function cloth(p: Part, geo: THREE.BufferGeometry): void {
  const a = (n: string) => geo.getAttribute(n).array; const [pos, nrm, A, B, d, si, sw] = ['position', 'normal', 'colA', 'colB', 'data', 'si', 'sw'].map(a) as ArrayLike<number>[]; const from = p.v.length / 3;
  const n = pos!.length / 3; for (let i = 0; i < n; i++) {
    const [sa, t] = read(A!, i * 4); const [sb] = read(B!, i * 4); const skin = d![i * 4 + 2]! / 255; const loose = Math.min(0.55, d![i * 4 + 3]! / 255);
    const w: [number, number][] = [0, 1, 2, 3].map((k) => [si![i * 4 + k]!, (sw![i * 4 + k]! / 255) * (1 - loose)]); w.push([HEM, loose]);
    add(p, pos![i * 3]!, pos![i * 3 + 1]!, pos![i * 3 + 2]!, nrm![i * 4]! / 127, nrm![i * 4 + 1]! / 127, nrm![i * 4 + 2]! / 127, w, [sa, sb, skin ? BARE : A![i * 4 + 3]!, t * dim(d![i * 4]! / 255, d![i * 4 + 1]! / 255, skin)]);
  }
  faces(p, geo.index!.array, from, true);
}

async function bake(cast: Cast[], cell: number): Promise<object> {
  const rig = await loadRig(); const J = rig.joints; const out: Record<string, unknown> = {}; const heads: Record<string, Part> = {}; const outfits: Record<string, Part> = {}; const people: object[] = [];
  const paint = new Map<string, string[][]>(); for (const g of garment.values()) { paint.set(g.id, g.cols.map((c) => [...c])); g.cols = g.cols.map((c) => c.map((_, i) => sent(GROUP[g.slot]! + Math.min(2, i)))); }
  const fixed = [...FIXED]; FIXED.forEach((_, i) => { FIXED[i] = sent(FIX + i); });
  const skins = [...palettes.skin]; const nails = [...palettes.nail];
  const cols = 9; const rows = Math.ceil((cast.length * 3) / cols); const atlas = document.createElement('canvas'); atlas.width = cols * cell; atlas.height = rows * cell; const ctx = atlas.getContext('2d')!; ctx.imageSmoothingQuality = 'high';
  const sewn = async (o: Outfit, look: Look, alone: boolean) => { palettes.skin[look.skin] = sent(SKIN); palettes.nail[look.nails] = sent(NAIL); const r = await sew(o, look, { alone }); palettes.skin[look.skin] = skins[look.skin]!; palettes.nail[look.nails] = nails[look.nails]!; return r; };
  for (const [at, c] of cast.entries()) {
    const look: Look = { ...START, ...c.look }; const on = Object.entries(c.wear).map(([s, [id, col]]) => [s as Slot, { id, col }] as const);
    const upper = (s: Slot, id: string) => s === 'hat' || s === 'glasses' || s === 'clip' || id.includes('earring');
    const top = Object.fromEntries(on.filter(([s, w]) => upper(s, w.id))) as Outfit; const rest = Object.fromEntries(on.filter(([s, w]) => !upper(s, w.id))) as Outfit;
    // the head
    const h = part(); const hd = await Head.load(false); await hd.look(look); const f = (hd as unknown as { face: THREE.Mesh }).face.geometry; const { center: C, scale: Z } = rig;
    const extra = Object.keys(top).length ? await sewn(top, look, true) : null; const hat = extra?.hat ?? null;
    { const P = f.getAttribute('position').array; const N = f.getAttribute('normal').array; const T = f.getAttribute('tint').array; const D = f.getAttribute('data').array;
      for (let i = 0; i < P.length / 3; i++) { const t = (T[i * 3]! + T[i * 3 + 1]! + T[i * 3 + 2]!) / 3; const y = P[i * 3 + 1]!;
        const low = ss(-0.15, -0.21, y); add(h, C[0] + Z * P[i * 3]!, C[1] + Z * y, C[2] + Z * P[i * 3 + 2]!, N[i * 3]!, N[i * 3 + 1]!, N[i * 3 + 2]!, [[4, 1 - low], [3, low]], [SKIN, SKIN, files.fringe[look.fringe] ? FACES : BALD, t * dim(D[i * 2]! / 255, D[i * 2 + 1]! / 255, 1)]); }
      faces(h, f.index!.array, 0, false); }
    { const g = hd.hair.geometry; const q = (n: string) => g.getAttribute(n).array; const [P, N, D, X, W] = ['position', 'normal', 'data', 'across', 'who'].map(q) as ArrayLike<number>[]; const from = h.v.length / 3;
      for (let i = 0; i < P!.length / 3; i++) { let [x, y, z] = [P![i * 3]!, P![i * 3 + 1]!, P![i * 3 + 2]!];
        z += 0.015 * Math.exp(-(((y - 0.052) / 0.07) ** 2) - (x / 0.13) ** 2) * ss(0, 0.08, z);
        if (hat) { const [hc, hr, hn] = [hat.c, hat.r, hat.n]; const far = x * hn[0]! + y * hn[1]! + z * hn[2]! - hn[3]!; const near = ss(-0.17, -0.01, far); const zx = (x - hc[0]!) / hr[0]!; const zz = (z - hc[2]!) / hr[2]!; const o = Math.hypot(zx, zz); if (o > 1) { const k = (1 + (o - 1) * (1 - 0.85 * near)) / o; x = hc[0]! + zx * k * hr[0]!; z = hc[2]! + zz * k * hr[2]!; }
          const under = ss(0, 0.035, far); const v = [(x - hc[0]!) / hr[0]!, (y - hc[1]!) / hr[1]!, (z - hc[2]!) / hr[2]!]; const l = Math.hypot(...v); if (l > 1) { x += (hc[0]! + (v[0]! / l) * hr[0]! - x) * under; y += (hc[1]! + (v[1]! / l) * hr[1]! - y) * under; z += (hc[2]! + (v[2]! / l) * hr[2]! - z) * under; } }
        const [m, u, ao, sh] = [0, 1, 2, 3].map((k) => D![i * 4 + k]! / 255) as [number, number, number, number]; const tie = W![i * 2]! > 127; const seed = W![i * 2 + 1]! / 255; const s = X![i]!; const k = ss(-0.12, -0.3, y);
        const edge = 0.72 + 0.28 * ss(1, 0.8, Math.abs(s));
        add(h, C[0] + Z * x, C[1] + Z * y, C[2] + Z * z, N![i * 3]!, N![i * 3 + 1]!, N![i * 3 + 2]!, [[4, 1 - k], [TAIL, k]], tie ? [TIE, TIE, 0, dim(ao, sh, 0)] : [HAIR, HAIR + 1, LOCKS, edge * dim(ao, sh, 0)], [Math.acos(Math.max(-1, Math.min(1, s))) * 5.2 + seed * 91 + Math.sin(u * 5 + seed * 40) * 0.35, m]); }
      faces(h, g.index!.array, from, true); }
    if (extra) cloth(h, extra.geo);
    heads[c.id] = h;
    // the outfit
    const b = part(); const o = await sewn(rest, look, false); cloth(b, o.geo); outfits[c.id] = b;
    // the face as it is, with closed eyes, and speaking
    const pen = new FacePainter(512); const put = (k: number, cv: HTMLCanvasElement) => { const i = at * 3 + k; ctx.drawImage(cv, (i % cols) * cell, Math.floor(i / cols) * cell, cell, cell); };
    pen.paint(look); put(0, pen.open); put(1, pen.shut); pen.paint({ ...look, mouth: look.mouth === 5 ? 2 : 5 }); put(2, pen.open);
    // its own colors
    const pal: Record<number, string> = { [SKIN]: skins[look.skin]!, [NAIL]: look.lash ? nails[look.nails]! : skins[look.skin]!, [TIE]: palettes.cloth[look.tie]! }; fixed.forEach((x, i) => { pal[FIX + i] = x; }); [pal[HAIR], pal[HAIR + 1]] = shade(palettes.hair[look.hairCol]!);
    for (const [s, w] of on) paint.get(w.id)![w.col]!.forEach((x, i) => { if (i < 3) pal[GROUP[s]! + i] = x; });
    people.push({ id: c.id, colors: pal, bulk: o.bulk, lashes: look.lash > 0, wears: Object.fromEntries(on.map(([s, w]) => [s, garment.get(w.id)!.name])) });
  }
  const arm = rig.arm; const inn = [arm[1], -arm[0], 0]; const at: Record<string, number[]> = {}; const put = (n: string, p: number[]) => { at[n] = [-p[0]! || 0, grow(p[1]!), -p[2]! || 0]; };
  const two = (n: string, from: string, dx = [0, 0, 0]) => { const p = J[from]!; put(`${n}0`, [p[0] + dx[0]!, p[1] + dx[1]!, p[2] + dx[2]!]); put(`${n}1`, [-(p[0] + dx[0]!), p[1] + dx[1]!, p[2] + dx[2]!]); };
  for (const [a, b] of [['hips', 'hips'], ['torso', 'spine'], ['chest', 'chest'], ['neck', 'neck'], ['head', 'head']] as const) put(a, J[b]!);
  for (const [a, b] of [['clav', 'clav'], ['arm', 'upper'], ['fore', 'fore'], ['hand', 'hand'], ['thigh', 'thigh'], ['shin', 'shin'], ['foot', 'foot']] as const) two(a, b);
  two('tip', 'hand', arm.map((v) => v * 0.14)); two('palm', 'hand', arm.map((v, i) => v * 0.062 + inn[i]! * 0.026)); put('tail', [0, rig.center[1], rig.center[2] - 0.05]); put('hem', J.hips!); put('eyes', [0, rig.center[1], rig.center[2] + 0.15]);
  Object.assign(out, { joints, at, cols, cell, face: { x: FACE.x, y: FACE.y, span: FACE.span, center: [rig.center[0], grow(rig.center[1]), rig.center[2]], scale: rig.scale }, legs: LEG, body: BODY, heads, outfits, people, faces: atlas.toDataURL('image/webp', 0.9) });
  return out;
}
Object.assign(window, { bake: async (cast: Cast[], cell: number) => JSON.stringify(await bake(cast, cell), (_, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v)), ready: true });
