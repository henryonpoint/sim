// Lightens the people made by fashion/bake.cjs and packs them into one small file, with their painted faces beside it. usage: node pack.mjs OUT.json
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptEncoder as E, MeshoptSimplifier as S } from 'meshoptimizer';
import { drape } from './drape.mjs';
import { dress } from './hair.mjs';
import { calm, toneOf } from './shape.mjs';
import { recast, recastDoc } from './recast.mjs';
import { sculpt } from './sculpt.mjs';

const TO = path.resolve(import.meta.dirname, '../../public/assets');
const src = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// The painted square covers only the features, so they are drawn sharper.
const FACE = { ...src.face, x: -0.15, y: 0.09, span: 0.3, wide: 0.82 };
const looks = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('fashion/cast.json', import.meta.url), 'utf8')).map((p) => [p.id, p.look]));
await S.ready; await E.ready;
/** Triangles kept up close and far away. */
const KEEP = { heads: [16000, 2300], outfits: [13000, 1700] };
const curly = new Set(JSON.parse(fs.readFileSync(new URL('fashion/cast.json', import.meta.url), 'utf8')).filter((p) => p.look.tex >= 3).map((p) => p.id));
const STRIDE = 28;
const chunks = [];
let size = 0;
const put = (b) => { const at = size; chunks.push(Buffer.from(b)); const pad = (4 - (b.length % 4)) % 4; if (pad) chunks.push(Buffer.alloc(pad)); size += b.length + pad; return [at, b.length]; };
const doc = { joints: src.joints, cols: src.cols, cell: 320, ...recastDoc(src, FACE), people: src.people.map((p) => ({ ...p, colors: { ...p.colors, 27: toneOf(p.colors[27]), 33: calm(p.colors[33]), 34: calm(p.colors[34]) } })), heads: {}, outfits: {} };
for (const kind of ['heads', 'outfits']) for (const [id, m] of Object.entries(src[kind])) {
  if (kind === 'heads') {
    sculpt(m, src.face, id, looks[id]);
    // Ears that lie under long hair are laid flat, or their tips would show through it.
    if (id === 'sofia') for (let i = 0; i < m.v.length; i += 3) { const x = m.v[i], y = (m.v[i + 1] - src.face.center[1]) / 1.2; if (m.c[(i / 3) * 4 + 2] === 21 && y > -0.12 && y < 0.06 && Math.abs(x) > 0.186) m.v[i] = Math.sign(x) * (0.186 + (Math.abs(x) - 0.186) * 0.1); }
    dress(m, src.face, id);
    // The whole head is a little narrower than it was made, hair, ears, hats and all. What hangs below the chin is not.
    for (let i = 0; i < m.v.length; i += 3) m.v[i] *= 1 + (FACE.wide - 1) * Math.max(0, Math.min(1, (m.v[i + 1] - 1.24) / 0.05));
  }
  if (kind === 'outfits' && id === 'nia') {
    // The frill at her waist stood off the shirt; without it the skirt is gathered and goes up under the hem.
    const top = new Map(); m.k.forEach((k, i) => top.set(k, Math.max(top.get(k) ?? 0, m.v[i * 3 + 1])));
    const skirt = (i) => m.c[i * 4] === 4, frill = (i) => m.c[i * 4] === 3 && top.get(m.k[i]) > 0.74;
    m.t = m.t.filter((_, q) => !frill(m.t[q - (q % 3)]));
    for (let i = 0; i < m.k.length; i++) if (skirt(i) && top.get(m.k[i]) > 0.7) { const t = Math.max(0, Math.min(1, (m.v[i * 3 + 1] - 0.62) / 0.108)), k = 1 - 0.3 * t * t; m.v[i * 3] *= k; m.v[i * 3 + 2] *= k; m.v[i * 3 + 1] += 0.05 * t * t; }
  }
  if (kind === 'outfits') drape(m, src.joints);
  if (kind === 'heads' && id === 'zadie') {
    // Reading glasses, not sunglasses: no dark panes over the eyes, and a full, rounded frame.
    const pane = (i) => m.c[i * 4] === 22 && m.c[i * 4 + 2] === 13, mid = new Map();
    m.t = m.t.filter((_, q) => !pane(m.t[q - (q % 3)]));
    m.k.forEach((k, i) => { if (m.c[i * 4] !== 21) return; const p = [0, 1, 2].map((q) => m.v[i * 3 + q]), o = mid.get(k) ?? { lo: [...p], hi: [...p] }; p.forEach((v, q) => { o.lo[q] = Math.min(o.lo[q], v); o.hi[q] = Math.max(o.hi[q], v); }); mid.set(k, o); });
    m.k.forEach((k, i) => {
      const o = mid.get(k); if (!o || m.c[i * 4] !== 21) return; const w = o.hi[0] - o.lo[0], h = o.hi[1] - o.lo[1]; if (w < 0.1 || h < 0.1) return;
      const c = [0, 1, 2].map((q) => (o.lo[q] + o.hi[q]) / 2), d = [m.v[i * 3] - c[0], m.v[i * 3 + 1] - c[1]], l = Math.hypot(...d), R = w / 2 - (o.hi[2] - o.lo[2]) * 0.2, k2 = (R + (l - R) * 1.9) / l;
      m.v[i * 3] = c[0] + d[0] * k2; m.v[i * 3 + 1] = c[1] + d[1] * k2; m.v[i * 3 + 2] = c[2] + (m.v[i * 3 + 2] - c[2]) * 1.25;
    });
  }
  recast(m, src.joints, kind, looks[id]?.lash > 0);
  const n = m.v.length / 3;
  const pos = new Float32Array(m.v);
  const attr = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) attr.set([m.n[i * 3], m.n[i * 3 + 1], m.n[i * 3 + 2], m.c[i * 4], m.c[i * 4 + 1], m.c[i * 4 + 2], m.c[i * 4 + 3], m.e[i * 2] / 6], i * 8);
  /** Each shape by itself, with a share of the triangles that goes with its size. */
  const shapes = new Map();
  for (let i = 0; i < m.t.length; i += 3) { const k = m.k[m.t[i]]; if (!shapes.has(k)) shapes.set(k, []); shapes.get(k).push(m.t[i], m.t[i + 1], m.t[i + 2]); }
  // The size on the body counts as well as the detail it was made with.
  const area = (t) => { let s = 0; for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3]; const u = [0, 1, 2].map((q) => m.v[b + q] - m.v[a + q]); const w = [0, 1, 2].map((q) => m.v[c + q] - m.v[a + q]); s += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; } return s; };
  const all = [...shapes.values()];
  const cut = (want, near) => {
    const share = all.map((t) => (t.length / 3) ** 0.6 * (area(t) + 0.0004) ** 0.4);
    const sum = share.reduce((a, b) => a + b, 0);
    // Curls too small to keep a shape of their own far away melt into one soft mass.
    const loose = [];
    let room = 0;
    const kept = all.flatMap((t, i) => {
      // The face is what everybody looks at: it keeps nearly every triangle.
      const face = near && kind === 'heads' && (m.c[t[0] * 4 + 2] === 20 || m.c[t[0] * 4 + 2] === 21);
      const small = near && m.small?.has(m.k[t[0]]);
      const n = face ? 7600 * 3 : small ? Math.max(90, Math.round(t.length / 3 * 0.8)) * 3 : Math.max(near ? (kind === 'outfits' ? 90 : 12) : kind === 'outfits' ? (m.c[t[0] * 4 + 2] === 23 && t.length > 450 ? Math.min(230, Math.round(60 + t.length / 18)) : m.small?.has(m.k[t[0]]) ? 40 : 24) : 6, Math.round((want * share[i]) / sum)) * 3;
      if (t.length <= n || (near && kind === 'heads' && id === 'zadie' && m.c[t[0] * 4] === 21)) return t;
      if (!near && curly.has(id) && kind === 'heads' && m.c[t[0] * 4 + 2] === 22 && n <= 24 * 3) { loose.push(...t); room += n; return []; }
      return [...S.simplifyWithAttributes(new Uint32Array(t), pos, 3, attr, 8, [0.3, 0.3, 0.3, 3, 3, 3, 0.35, 0.2], null, n, near ? (kind === 'outfits' ? 0.006 : 0.0034) : kind === 'outfits' ? 0.03 : 0.15, [])[0]];
    });
    if (loose.length) kept.push(...S.simplifySloppy(new Uint32Array(loose), pos, 3, null, Math.max(300, Math.round(room / 3)) * 3, 0.5)[0]);
    return kept;
  };
  const lods = [cut(KEEP[kind][0], true), cut(KEEP[kind][1], false)];
  const [map, c] = E.reorderMesh(new Uint32Array(lods.flat()), true, true);
  const b = Buffer.alloc(c * STRIDE);
  for (let i = 0; i < n; i++) {
    if (!(map[i] < c)) continue;
    const o = map[i] * STRIDE;
    for (let q = 0; q < 3; q++) { b.writeInt16LE(Math.round(m.v[i * 3 + q] * 13000), o + q * 2); b.writeInt8(Math.round(Math.max(-1, Math.min(1, m.n[i * 3 + q])) * 127), o + 8 + q); }
    let left = 255;
    for (let q = 3; q >= 0; q--) { b[o + 12 + q] = m.j[i * 4 + q]; const w = q ? Math.round(m.w[i * 4 + q] * 255) : left; b[o + 16 + q] = w; left -= w; }
    for (let q = 0; q < 3; q++) b[o + 20 + q] = m.c[i * 4 + q];
    b[o + 23] = Math.round(Math.min(2, m.c[i * 4 + 3]) * 127.5);
    b.writeInt16LE(Math.round(m.e[i * 2] * 250), o + 24); b.writeInt16LE(Math.round(m.e[i * 2 + 1] * 30000), o + 26);
  }
  const index = lods.map((l) => Uint32Array.from(l, (i) => map[i]));
  doc[kind][id] = { n: c, v: put(E.encodeVertexBuffer(b, c, STRIDE)), near: [index[0].length, ...put(E.encodeIndexBuffer(new Uint8Array(index[0].buffer), index[0].length, 4))], far: [index[1].length, ...put(E.encodeIndexBuffer(new Uint8Array(index[1].buffer), index[1].length, 4))] };
  if (process.env.SAY) console.log(kind, id, c, lods.map((l) => l.length / 3).join(' '));
}
const json = Buffer.from(JSON.stringify(doc));
const lead = Buffer.alloc(4 + Math.ceil(json.length / 4) * 4, 32);
lead.writeUInt32LE(lead.length - 4, 0);
json.copy(lead, 4);
fs.writeFileSync(path.join(TO, 'people.bin'), Buffer.concat([lead, ...chunks]));
for (const f of ['people.bin', 'faces.webp']) console.log(f, (fs.statSync(path.join(TO, f)).size / 1024).toFixed(0), 'KB');
