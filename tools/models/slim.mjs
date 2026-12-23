// Takes triangles out of models that have far more than anyone can see, and writes them back compressed.
// usage: node tools/models/slim.mjs            Safe to run again: a model already under its budget is left alone.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dequantize, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

/** Triangles allowed for each part, by model and material. */
const BUDGET = {
  sofa: { linen: 16000 }, 'plant-floor': { potted_plant_02_pot: 3000, potted_plant_02_leaves: 4200 }, rug: { rug: 5000 },
  'oak-a': { bark: 3600 }, 'oak-b': { bark: 3600 }, 'myrtle-a': { bark: 1800 },
  cabinet: { modern_wooden_cabinet: 3000 }, 'vase-a': { ceramic_vase_02: 3200 }, 'vase-b': { ceramic_vase_04: 3000 }, basket: { wicker_basket_02: 3600 },
  'lamp-table': { ceramic: 1600, linen: 1000 }, 'lamp-floor': { linen: 900, steel: 900 },
  armchair: { modern_arm_chair_01_legs: 2400, modern_arm_chair_01_pillow: 1500 }, 'curtain-a': { curtain: 2600, brass: 500 }, 'curtain-b': { curtain: 2200, brass: 400 },
  bowl: { wooden_bowl_01: 1100 }, 'coffee-table': { modern_coffee_table_01: 2200 }, 'pillow-a': { wool: 1100 }, 'pillow-b': { wool: 1000 },
};
/** Trees keep this share of their leaf clusters, each drawn larger. */
const LEAVES = { 'oak-a': [0.55, 1.3], 'oak-b': [0.55, 1.3] };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

function thin(prim, share, grow) {
  const P = prim.getAttribute('POSITION'); const I = prim.getIndices(); const n = P.getCount();
  const root = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < I.getCount(); i += 3) { const [a, b, c] = [0, 1, 2].map((k) => find(I.getScalar(i + k))); root[b] = a; root[find(c)] = a; }
  const mid = new Map(); const p = [0, 0, 0];
  for (let i = 0; i < n; i++) { const r = find(i); const m = mid.get(r) ?? mid.set(r, [0, 0, 0, 0]).get(r); P.getElement(i, p); for (let k = 0; k < 3; k++) m[k] += p[k]; m[3]++; }
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const keep = new Set([...mid.keys()].filter(() => rnd() < share));
  for (let i = 0; i < n; i++) { const m = mid.get(find(i)); P.getElement(i, p); P.setElement(i, p.map((v, k) => m[k] / m[3] + (v - m[k] / m[3]) * grow)); }
  const out = []; for (let i = 0; i < I.getCount(); i += 3) if (keep.has(find(I.getScalar(i)))) out.push(I.getScalar(i), I.getScalar(i + 1), I.getScalar(i + 2));
  I.setArray(new Uint32Array(out));
  return mid.size;
}

/** Fewer triangles, with bends in the shading and seams in the picture counted as shape, so rims and folds survive. */
function lighten(prim, want) {
  const P = prim.getAttribute('POSITION'); const N = prim.getAttribute('NORMAL'); const U = prim.getAttribute('TEXCOORD_0'); const n = P.getCount();
  const pos = new Float32Array(n * 3); const more = new Float32Array(n * 5); const [v, w] = [[0, 0, 0], [0, 0]];
  for (let i = 0; i < n; i++) { P.getElement(i, v); pos.set(v, i * 3); N.getElement(i, v); more.set(v, i * 5); if (U) { U.getElement(i, w); more.set(w, i * 5 + 3); } }
  const [out] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(prim.getIndices().getArray()), pos, 3, more, 5, [0.6, 0.6, 0.6, 0.4, 0.4], null, want * 3, 0.05);
  prim.getIndices().setArray(out);
}

for (const [name, parts] of Object.entries(BUDGET)) {
  const file = `public/assets/models/${name}.glb`;
  const doc = await io.read(file);
  const count = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
  const before = count();
  const over = (p) => { const m = p.getMaterial()?.getName().split('@')[0]; return parts[m] && p.getIndices().getCount() / 3 > parts[m] * 1.15 ? parts[m] : 0; };
  const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
  if (!prims.some(over)) { console.log(name, 'already light'); continue; }
  await doc.transform(dequantize(), weld());
  for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const leaf = LEAVES[name]; if (leaf && p.getMaterial().getName().startsWith('leaves')) { console.log('  clusters', thin(p, ...leaf)); continue; }
    const want = over(p); if (want) lighten(p, want);
  }
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizeColor: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await io.write(file, doc);
  console.log(name, before, '->', count());
}
