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
import { box, clamp, GROWN, J, JOINTS, join, mark, N, nearest, smoothNormals, ss, surface } from './kit.mjs';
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
  const n = tri(parts), want = group === 'back' ? 9000 : 3000;
  doc[group][id] = pack(parts.map((p) => headless(p, 'her')), { near: Math.min(1, want / n), far: Math.min(1, (group === 'back' ? 620 : 300) / n), error: 0.008, farError: 0.12 });
}
for (const [id, x] of Object.entries(extras(dir))) doc.extras[id] = { group: x.group, ...pack(x.parts.map((p) => headless(p, 'her')), { far: 0.35, farError: 0.05 }) };

const FACES = {
  her: { gentle: ['base_female', { MTH_Fun: 0.3 }], bright: ['avatarsample_g', { EYE_Close: 0.16, MTH_Fun: 0.15 }], calm: ['sendagaya_shino', { EYE_Close: 0.1, MTH_Fun: 0.25 }], lively: ['avatarsample_f', {}], sweet: ['avatarsample_e', { EYE_Close: 0.12, MTH_Fun: 0.2 }], cool: ['hairsample_female', { EYE_Angry: 0.35, BRW_Angry: 0.25, MTH_Fun: 0.2 }] },
  his: { easy: ['base_male', { EYE_Close: 0.17, BRW_Angry: 0.3, MTH_Fun: 0.3 }], keen: ['hairsample_male', { EYE_Close: 0.18, EYE_Angry: 0.3, BRW_Angry: 0.55, MTH_Fun: 0.12 }], kind: ['sakurada_fumiriya', { EYE_Close: 0.15, BRW_Angry: 0.15, MTH_Fun: 0.4 }], dreamy: ['base_male', { EYE_Close: 0.3, EYE_Sorrow: 0.2, BRW_Angry: 0.15, MTH_Fun: 0.12 }] },
};
for (const [k, body] of Object.entries(both)) {
  const other = both[k === 'her' ? 'his' : 'her'], K = (doc.kinds[k] = { at: Object.fromEntries(Object.entries(body.joints).map(([n, p]) => [n, p.map((x) => +x.toFixed(4))])), faces: {}, clothes: {} });
  const frame = k === 'his' ? strong(body.joints) : null;
  if (frame) for (const p of Object.values(K.at)) frame(p).forEach((x, i) => { p[i] = +x.toFixed(4); });
  const skin = wear({ ...body.skin, cell: `skin_${k}` }, SLOT.skin, SLOT.white, KIND.skin);
  // The skin loses points first, so that what clothes cover can be told triangle by triangle.
  const lean = { ...skin, f: Array.from(fewer(skin, 0.85, 0.0012)) };
  const [leanFar] = MeshoptSimplifier.simplify(new Uint32Array(lean.f), new Float32Array(lean.v), 3, 2100, 0.02, []);
  const framed = (p) => { if (!frame) return p; const v = Float64Array.from(p.v); for (let i = 0; i < v.length; i += 3) v.set(frame([v[i], v[i + 1], v[i + 2]]), i); return { ...p, v }; };
  K.skin = packSkin(framed(lean), leanFar);
  for (const [id, [file, base]] of Object.entries(FACES[k])) K.faces[id] = pack(face(dir, body, file, base).map((p) => ({ ...p, cell: `${p.cell}_${p.cell === 'iris' || p.cell === 'spark' ? (file === 'avatarsample_f' ? 'base_female' : file) : k}` })), { moves: true, far: 0.45, farError: 0.03 });
  const cap = vrm(dir, k === 'her' ? 'base_female' : 'base_male').pieces.find((p) => /HairBack/.test(p.name)), h = body.at.head;
  const line = body.joints.head, on = surface(face(dir, body, FACES[k][k === 'her' ? 'gentle' : 'easy'][0]).find((p) => p.cell === 'face'));
  // Hair begins a little lower on the forehead than it was drawn.
  const lowered = (p) => { for (let i = 0; i < p.v.length; i += 3) { const q = [p.v[i], p.v[i + 1] - line[1] - 0.08, p.v[i + 2] - line[2] + 0.012], f = ss(0.0, -0.06, q[2]) * ss(-0.01, 0.03, q[1]) * ss(0.09, 0.055, q[1]); if (!f) continue; const a = -0.15 * f, [y, z] = [q[1] * Math.cos(a) - -q[2] * -Math.sin(a), -(-q[2] * Math.cos(a) + q[1] * -Math.sin(a))]; const at = [p.v[i], y + line[1] + 0.08, z + line[2] - 0.012], h = nearest(on, at); for (let c = 0; c < 3; c++) p.v[i + c] = h.point[c] + h.normal[c] * 0.0036 * f + (at[c] - h.point[c]) * (1 - f); } return p; };
  const scalp = wear({ v: Float64Array.from(cap.v, (x, i) => (x - h[i % 3]) * GROWN[k].size * GROWN[k].head + body.joints.head[i % 3] * (i % 3 ? 1 : 0) + cap.n[i] * 0.0034), n: cap.n, uv: cap.uv, f: cap.f, w: (() => { const w = new Float64Array((cap.v.length / 3) * N); for (let i = 0; i < cap.v.length / 3; i++) w[i * N + J.head] = 1; return w; })(), cell: `cap_${k}` }, SLOT.hair, SLOT.skin, KIND.cap);
  K.cap = pack([lowered(scalp)], { far: 0.7 });
  const closet = wardrobe(dir, body, other);
  for (const [id, x] of Object.entries(closet)) {
    if (x.only && x.only !== k) continue;
    const n = tri(x.parts), p = pack(x.parts.map(framed), { near: Math.min(1, (id === 'flare' || /dress/i.test(id) ? 7500 : 4200) / n), far: Math.min(1, 560 / n), error: id === 'flare' || /dress/i.test(id) ? 0.0009 : 0.0022, farError: 0.06 });
    // Under an open coat it is the shirt that ends over the trousers.
    if (['zipHoodie', 'cardigan', 'jacket'].includes(id)) p.hem = p.low, p.low = +box(x.parts.at(-1)).lo[1].toFixed(3);
    K.clothes[id] = { group: x.group, ...p, hides: [covers(lean.f, skin, x.parts, x, body), covers(leanFar, skin, x.parts, x, body)] };
  }
}
/** His frame: broad shoulders, a deeper chest, a solid neck and stronger arms. Body, clothes and joints all go through it, so they keep fitting. */
function strong(at) {
  const [neck, head, arm, hand, chest, waist] = [at.neck, at.head, at.arm0, at.hand0, at.chest, at.torso], a0 = Math.abs(arm[0]), a1 = Math.abs(hand[0]);
  return ([x, y, z]) => {
    const s = x < 0 ? -1 : 1, up = ss(waist[1], chest[1] + 0.1, y), out = Math.abs(x);
    const limb = ss(a0 - 0.01, a0 + 0.05, out) * (1 - 0.75 * ss(a1 - 0.12, a1, out)) * ss(chest[1] - 0.05, chest[1] + 0.05, y), t = clamp((out - a0) / (a1 - a0), 0, 1), k = 1 + 0.13 * limb;
    const throat = ss(neck[1] - 0.05, neck[1] + 0.0, y) * (1 - ss(head[1] - 0.025, head[1] + 0.03, y)) * ss(0.13, 0.08, out), mid = neck[2] + (head[2] - neck[2]) * clamp((y - neck[1]) / (head[1] - neck[1]), 0, 1), wide = 1 + 0.19 * throat;
    const body = up * (1 - ss(a0 - 0.02, a0 + 0.06, out)) * (1 - throat), deep = 1 + 0.08 * body * ss(neck[1] + 0.02, neck[1] - 0.06, y);
    const cy = arm[1] + (hand[1] - arm[1]) * t, cz = arm[2] + (hand[2] - arm[2]) * t;
    const slope = 0.007 * up * ss(0.03, 0.075, out) * ss(a0 + 0.03, a0 - 0.03, out) * ss(chest[1] + 0.1, arm[1] + 0.02, y);
    let X = out * wide + 0.021 * up * ss(0.045, a0, out), Y = y + slope, Z = mid + (z - mid) * wide; Z = chest[2] + (Z - chest[2]) * deep;
    Y = cy + (Y - cy) * (1 + (k - 1)); Z = cz + (Z - cz) * k;
    return [s * X, Y, Z];
  };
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
