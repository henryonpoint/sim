// Lightens the parts made by toon.py and packs them into one small file. usage: node pack.mjs PEOPLE.json
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier as S } from 'meshoptimizer';

const OUT = path.resolve(import.meta.dirname, '../../public/assets/people.bin');
const src = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
await S.ready;
/** Triangles kept up close and far away. */
const KEEP = (k) => (k.startsWith('hair') ? (/long|bob/.test(k) ? [5200, 560] : [4200, 460]) : k === 'head' ? [4200, 620] : k === 'face' ? [5600, 900] : k === 'hands' || k === 'arms' ? [3000, 260] : k === 'shoes' ? [2600, 300] : k === 'legs' || k === 'shins' ? [1100, 160] : k === 'top:jacket' || k === 'top:hoodie' ? [5400, 620] : k.startsWith('top') ? [4200, 560] : [2600, 560]);
const chunks = [];
let size = 0;
const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); const at = size; chunks.push(b); const pad = (4 - (b.length % 4)) % 4; if (pad) chunks.push(Buffer.alloc(pad)); size += b.length + pad; return [at, a.length]; };
const head = { slots: src.slots, joints: src.jointNames, people: {} };
let near = 0;
for (const [name, p] of Object.entries(src.people)) {
  const parts = {};
  for (const [k, m] of Object.entries(p.parts)) {
    const n = m.c.length;
    const pos = new Float32Array(m.v);
    const attr = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) { attr.set([m.n[i * 3], m.n[i * 3 + 1], m.n[i * 3 + 2], m.c[i], m.s[i]], i * 5); }
    /** Each shape by itself, with a share of the triangles that goes with its size. */
    const shapes = new Map();
    for (let i = 0; i < m.t.length; i += 3) { const k = m.k[m.t[i]]; if (!shapes.has(k)) shapes.set(k, []); shapes.get(k).push(m.t[i], m.t[i + 1], m.t[i + 2]); }
    const share = [...shapes.values()].map((t) => (t.length / 3) ** 0.8);
    const all = share.reduce((a, b) => a + b, 0);
    const cut = (want, error, flags) => [...shapes.values()].flatMap((t, i) => {
      const n = Math.round((want * share[i]) / all) * 3;
      return t.length <= n ? t : [...S.simplifyWithAttributes(new Uint32Array(t), pos, 3, attr, 5, [0.35, 0.35, 0.35, 3, 0.25], null, n, error, flags)[0]];
    });
    const lods = [cut(KEEP(k)[0], 0.05, []), cut(KEEP(k)[1], 0.25, ['Prune'])];
    const map = new Map();
    const index = lods.map((l) => Uint16Array.from(l, (i) => { if (!map.has(i)) map.set(i, map.size); return map.get(i); }));
    const c = map.size;
    const [P, N, J, W, C] = [new Int16Array(c * 3), new Int8Array(c * 3), new Uint8Array(c * 4), new Uint8Array(c * 4), new Uint8Array(c * 3)];
    for (const [i, o] of map) {
      for (let q = 0; q < 3; q++) { P[o * 3 + q] = Math.round(m.v[i * 3 + q] * 15000); N[o * 3 + q] = Math.round(m.n[i * 3 + q] * 127); }
      let left = 255;
      for (let q = 3; q >= 0; q--) { J[o * 4 + q] = m.j[i * 4 + q]; W[o * 4 + q] = q ? Math.round(m.w[i * 4 + q] * 255) : left; left -= W[o * 4 + q]; }
      C[o * 3] = m.c[i]; C[o * 3 + 1] = Math.round(Math.min(1.99, m.s[i]) * 127); C[o * 3 + 2] = Math.round(Math.min(1, m.b[i]) * 255);
    }
    parts[k] = { p: put(P), n: put(N), j: put(J), w: put(W), c: put(C), near: put(index[0]), far: put(index[1]) };
    if (name === 'man') { near += lods[0].length / 3; console.log(k, c, lods.map((l) => l.length / 3).join(' ')); }
  }
  head.people[name] = { joints: p.joints, height: p.height, parts };
}
const json = Buffer.from(JSON.stringify(head));
const lead = Buffer.alloc(4 + Math.ceil(json.length / 4) * 4, 32);
lead.writeUInt32LE(lead.length - 4, 0);
json.copy(lead, 4);
fs.writeFileSync(OUT, Buffer.concat([lead, ...chunks]));
console.log((fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
