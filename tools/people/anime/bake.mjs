/**
 * Bakes everybody: node tools/people/anime/bake.mjs <folder with the .vrm files>
 * Out come `people.bin` (bodies, faces, hair, clothes) and `people.webp` (what is drawn on them).
 */
import { writeFileSync } from 'node:fs';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { Ray, Vector3 } from 'three';
import { bodies, face, KIND, SLOT, vrm, wear } from './bodies.mjs';
import { wardrobe } from './clothes.mjs';
import { extras } from './extras.mjs';
import { hairs } from './hair.mjs';
import { box, clamp, GROWN, J, JOINTS, join, mark, N, smoothNormals, ss, surface } from './kit.mjs';
import { atlas } from './atlas.mjs';

const dir = process.argv[2], out = process.argv[3] ?? 'public/assets';
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;

const both = bodies(dir), cells = await atlas(dir, both, `${out}/people.webp`, sharp);
const STRIDE = 28, MOVE = 0.03, chunks = []; let size = 0;
const add = (bytes) => { const at = size; chunks.push(bytes); size += bytes.length; while (size % 4) { chunks.push(new Uint8Array(1)); size++; } return [at, bytes.length]; };
const r = (x) => Math.round(x), byte = (x) => Math.max(-127, Math.min(127, r(x * 127)));

/** Fewer triangles, keeping the outline. */
function fewer(p, share, error) {
  const target = Math.floor((p.f.length * share) / 3) * 3;
  const [f] = MeshoptSimplifier.simplify(new Uint32Array(p.f), new Float32Array(p.v), 3, target, error, []);
  return f.length ? f : new Uint32Array(p.f);
}
/** Several surfaces of one piece as a single list of points. */
function pack(parts, { near = 1, far = 0.3, error = 0.004, farError = 0.03, whole = false, moves = false } = {}) {
  const rows = [], shift = [], nearF = [], farF = []; let at = 0;
  for (const p of parts) {
    const cell = cells[p.cell] ?? cells.paper, n = p.v.length / 3;
    for (let i = 0; i < n; i++) {
      const row = new Uint8Array(STRIDE), d = new DataView(row.buffer);
      for (let a = 0; a < 3; a++) d.setInt16(a * 2, r(p.v[i * 3 + a] * 16000), true);
      for (let a = 0; a < 3; a++) d.setInt8(8 + a, byte(p.n[i * 3 + a]));
      const [u, v] = p.cell === 'paper' || !cells[p.cell] ? [0.5, 0.5] : [p.uv[i * 2], p.uv[i * 2 + 1]];
      d.setUint16(12, r(clamp(cell.x + clamp(u) * cell.w) * 65535), true); d.setUint16(14, r(clamp(cell.y + clamp(v) * cell.h) * 65535), true);
      if (p.w) {
        const top = Array.from({ length: N }, (_, j) => [j, p.w[i * N + j]]).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, x) => s + x[1], 0) || 1; let left = 255;
        top.forEach(([j, w], k) => { const q = k === 3 ? 0 : r((w / sum) * 255); row[16 + k] = j; row[20 + k] = q; left -= q; }); row[20] += left;
        d.setUint8(27, r(clamp(p.w[i * N + J.arm0] + p.w[i * N + J.fore0] + p.w[i * N + J.hand0] + p.w[i * N + J.arm1] + p.w[i * N + J.fore1] + p.w[i * N + J.hand1]) * 255));
      } else row[27] = r(clamp(p.uv[i * 2 + 1]) * 255);
      row[24] = p.a[i]; row[25] = p.b[i]; row[26] = p.kind[i];
      rows.push(row);
      if (moves) { const m = new Int8Array(12); ['shut', 'talk', 'smile'].forEach((k, q) => { for (let a = 0; a < 3; a++) m[q * 4 + a] = byte((p[k]?.[i * 3 + a] ?? 0) / MOVE); }); shift.push(new Uint8Array(m.buffer)); }
    }
    const f = near < 1 ? fewer(p, near, error) : Uint32Array.from(p.f);
    for (const i of f) nearF.push(i + at);
    if (!whole) for (const i of fewer(p, far, farError)) farF.push(i + at);
    at += n;
  }
  // Points nobody uses any more are left out.
  const to = new Map(), order = []; for (const i of [...nearF, ...farF]) if (!to.has(i)) { to.set(i, order.length); order.push(i); }
  const flat = (list, w) => { const b = new Uint8Array(order.length * w); order.forEach((i, o) => b.set(list[i], o * w)); return b; };
  const index = (f) => { const b = new Uint32Array(f.map((i) => to.get(i))); return [b.length, ...add(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(b.buffer), b.length, 4))]; };
  const doc = { n: order.length, v: add(MeshoptEncoder.encodeVertexBuffer(flat(rows, STRIDE), order.length, STRIDE)), near: index(nearF), far: index(farF.length ? farF : nearF) };
  if (moves) doc.moves = add(MeshoptEncoder.encodeVertexBuffer(flat(shift, 12), order.length, 12));
  const b = parts.map(box); doc.low = +Math.min(...b.map((x) => x.lo[1])).toFixed(3); doc.high = +Math.max(...b.map((x) => x.hi[1])).toFixed(3);
  return doc;
}

const doc = { stride: STRIDE, move: MOVE, joints: JOINTS, kinds: {}, fringe: {}, back: {}, extras: {}, cells: { skin: 0 } };
const hair = hairs(dir), headless = (p, k) => { const { size: s, head } = GROWN[k]; return { ...p, v: Float64Array.from(p.v, (x) => x * s * head) }; };
const tri = (parts) => parts.reduce((s, p) => s + p.f.length / 3, 0);
for (const group of ['fringe', 'back']) for (const [id, parts] of Object.entries(hair[group])) {
  if (!parts.length) { doc[group][id] = null; continue; }
  const n = tri(parts), want = group === 'back' ? 6400 : 2000;
  doc[group][id] = pack(parts.map((p) => headless(p, 'her')), { near: Math.min(1, want / n), far: Math.min(1, (group === 'back' ? 620 : 300) / n), error: 0.008, farError: 0.12 });
}
for (const [id, x] of Object.entries(extras(dir))) doc.extras[id] = { group: x.group, ...pack(x.parts.map((p) => headless(p, 'her')), { far: 0.35, farError: 0.05 }) };

const FACES = {
  her: { gentle: ['base_female', { MTH_Fun: 0.3 }], bright: ['avatarsample_g', { MTH_Fun: 0.15 }], calm: ['sendagaya_shino', { MTH_Fun: 0.25 }], lively: ['avatarsample_f', {}], sweet: ['avatarsample_e', { MTH_Fun: 0.2 }], cool: ['hairsample_female', { EYE_Angry: 0.35, BRW_Angry: 0.25, MTH_Fun: 0.2 }] },
  his: { easy: ['base_male', { MTH_Fun: 0.35 }], keen: ['hairsample_male', { BRW_Angry: 0.35, MTH_Fun: 0.2 }], kind: ['sakurada_fumiriya', { MTH_Fun: 0.45, BRW_Joy: 0.3, EYE_Joy: 0.12 }], dreamy: ['base_male', { EYE_Sorrow: 0.4, BRW_Sorrow: 0.35, MTH_Fun: 0.25 }] },
};
for (const [k, body] of Object.entries(both)) {
  const other = both[k === 'her' ? 'his' : 'her'], K = (doc.kinds[k] = { at: Object.fromEntries(Object.entries(body.joints).map(([n, p]) => [n, p.map((x) => +x.toFixed(4))])), faces: {}, clothes: {} });
  const skin = wear({ ...body.skin, cell: `skin_${k}` }, SLOT.skin, SLOT.white, KIND.skin);
  // The skin loses points first, so that what clothes cover can be told triangle by triangle.
  const lean = { ...skin, f: Array.from(fewer(skin, 0.85, 0.0012)) };
  const [leanFar] = MeshoptSimplifier.simplify(new Uint32Array(lean.f), new Float32Array(lean.v), 3, 2100, 0.02, []);
  K.skin = packSkin(lean, leanFar);
  for (const [id, [file, base]] of Object.entries(FACES[k])) K.faces[id] = pack(face(dir, body, file, base).map((p) => ({ ...p, cell: `${p.cell}_${p.cell === 'iris' || p.cell === 'spark' ? file : k}` })), { moves: true, far: 0.45, farError: 0.03 });
  const cap = vrm(dir, k === 'her' ? 'base_female' : 'base_male').pieces.find((p) => /HairBack/.test(p.name)), h = body.at.head;
  const scalp = wear({ v: Float64Array.from(cap.v, (x, i) => (x - h[i % 3]) * GROWN[k].size * GROWN[k].head + body.joints.head[i % 3] * (i % 3 ? 1 : 0)), n: cap.n, uv: cap.uv, f: cap.f, w: (() => { const w = new Float64Array((cap.v.length / 3) * N); for (let i = 0; i < cap.v.length / 3; i++) w[i * N + J.head] = 1; return w; })(), cell: `cap_${k}` }, SLOT.hair, SLOT.hair, KIND.cap);
  K.cap = pack([scalp], { far: 0.7 });
  const closet = wardrobe(dir, body, other);
  for (const [id, x] of Object.entries(closet)) {
    if (x.only && x.only !== k) continue;
    const n = tri(x.parts), p = pack(x.parts, { near: Math.min(1, 4200 / n), far: Math.min(1, 560 / n), error: 0.0022, farError: 0.06 });
    // Under an open coat it is the shirt that ends over the trousers.
    if (['zipHoodie', 'cardigan', 'jacket'].includes(id)) p.hem = p.low, p.low = +box(x.parts.at(-1)).lo[1].toFixed(3);
    K.clothes[id] = { group: x.group, ...p, hides: [covers(lean.f, skin, x.parts, x, body), covers(leanFar, skin, x.parts, x, body)] };
  }
}
function packSkin(p, far) {
  const doc2 = pack([p], { whole: true }), again = pack([{ ...p, f: Array.from(far) }], { whole: true });
  return { near: doc2, far: again };
}
/** Which triangles of the skin nobody will see under this. */
function covers(f, skin, parts, { group, sleeve }, body) {
  // Under a shirt nothing shows between its hem and its cuffs, however the arms are held.
  const at = body.joints, low = Math.min(...parts.map((p) => box(p).lo[1])), inside = (i) => { const [x, y] = [Math.abs(skin.v[i * 3]), skin.v[i * 3 + 1]]; return sleeve !== undefined && y > low + 0.03 && x < Math.abs(sleeve) - 0.03 && (x > Math.abs(at.arm0[0]) - 0.01 || y < at.chest[1] + 0.155); };
  // A foot is in its shoe, whatever a ray says.
  const foot = group === 'shoes' ? Math.max(...parts.map((p) => box(p).hi[1])) - 0.05 : -1;
  const all = surface(join(...parts.map((p) => ({ v: p.v, n: p.n, f: p.f })))), n = skin.v.length / 3, hid = new Int8Array(n).fill(-1), ray = new Ray();
  const hidden = (i) => {
    if (hid[i] >= 0) return hid[i];
    if (skin.v[i * 3 + 1] < foot || inside(i)) return (hid[i] = 1);
    const d = new Vector3(skin.n[i * 3], skin.n[i * 3 + 1], skin.n[i * 3 + 2]); let hits = 0, k = 0;
    for (const turn of [[0, 0, 0], [0, 0.5, 0], [0, -0.5, 0], [0.4, 0, 0.4], [-0.4, 0, -0.4]]) {
      ray.direction.set(d.x + turn[0], d.y + turn[1], d.z + turn[2]).normalize(); ray.origin.set(skin.v[i * 3], skin.v[i * 3 + 1], skin.v[i * 3 + 2]).addScaledVector(d, -0.012);
      const hit = all.bvh.raycastFirst(ray, 2); if (!hit || hit.distance > 0.085) { if (!k) break; } else hits++; k++;
    }
    return (hid[i] = hits >= 3 ? 1 : 0);
  };
  const bits = new Uint8Array(Math.ceil(f.length / 24)); for (let t = 0; t < f.length / 3; t++) if (hidden(f[t * 3]) && hidden(f[t * 3 + 1]) && hidden(f[t * 3 + 2])) bits[t >> 3] |= 1 << (t & 7);
  return add(bits);
}
const head = new TextEncoder().encode(JSON.stringify(doc)), pad = (4 - (head.length % 4)) % 4, first = new Uint8Array(4); new DataView(first.buffer).setUint32(0, head.length + pad, true);
writeFileSync(`${out}/people.bin`, Buffer.concat([first, head, Buffer.alloc(pad, 32), ...chunks]));
console.log('people.bin', r((size + head.length) / 1024), 'KB');
const T = (x) => `${r(x.near[0] / 3)}/${r(x.far[0] / 3)}`;
for (const g of ['fringe', 'back', 'extras']) console.log(g, Object.entries(doc[g]).map(([k, x]) => `${k} ${x ? T(x) : '-'}`).join('  '));
for (const [k, x] of Object.entries(doc.kinds)) console.log(k, 'skin', T({ near: x.skin.near.near, far: x.skin.far.near }), 'faces', Object.values(x.faces).map(T).join(' '), 'clothes', Object.entries(x.clothes).map(([n, c]) => `${n} ${T(c)}`).join('  '));
void mark; void smoothNormals; void ss;
