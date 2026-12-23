// Packs models for the web: compressed geometry (Meshopt) and GPU textures (KTX2).
// usage: node tools/assets/models.mjs OUT_NAME=INPUT[:keep-ratio] ...
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, flatten, join, listTextureSlots, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { encodeToKTX2 } from 'ktx2-encoder';

const OUT = path.resolve(import.meta.dirname, '../../public/assets/models');
const log = console.log;
if (!isMainThread) console.log = () => {};

/** A rough, tiny stand-in used only when bouncing light around: a few triangles and one average color per part. */
async function proxy(name, doc) {
  const parts = [];
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh()) continue;
    const m = node.getWorldMatrix();
    for (const p of node.getMesh().listPrimitives()) {
      const mat = p.getMaterial();
      const id = mat.getName();
      if (id === 'bulb' || id.startsWith('shade')) continue;
      const src = p.getAttribute('POSITION');
      const pos = new Float32Array(src.getCount() * 3);
      const e = [];
      for (let i = 0; i < src.getCount(); i++) {
        src.getElement(i, e);
        for (let k = 0; k < 3; k++) pos[i * 3 + k] = m[k] * e[0] + m[4 + k] * e[1] + m[8 + k] * e[2] + m[12 + k];
      }
      const idx = new Uint32Array(p.getIndices().getArray());
      const want = Math.min(idx.length, 160 * 3);
      let [out] = MeshoptSimplifier.simplify(idx, pos, 3, want, 0.08, ['Permissive']);
      if (out.length > want * 2) [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, want, 0.2);
      const map = new Map();
      const flat = [];
      const index = [...out].map((i) => { if (!map.has(i)) { map.set(i, map.size); flat.push(...[0, 1, 2].map((k) => +pos[i * 3 + k].toFixed(3))); } return map.get(i); });
      let color = mat.getBaseColorFactor().slice(0, 3);
      const tex = mat.getBaseColorTexture();
      if (tex) {
        const { data, info } = await sharp(tex.getImage()).resize(64, 64).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const sum = [0, 0, 0]; let n = 0;
        for (let i = 0; i < data.length; i += info.channels) if (data[i + 3] > 128) { n++; for (let k = 0; k < 3; k++) sum[k] += (data[i + k] / 255) ** 2.2; }
        color = color.map((c, k) => c * sum[k] / Math.max(1, n));
      }
      parts.push({ material: id, color: color.map((c) => +c.toFixed(3)), position: flat, index });
    }
  }
  fs.mkdirSync(path.join(OUT, 'proxies'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'proxies', `${name}.json`), JSON.stringify(parts));
}

async function run(job) {
  const [name, rest] = job.split('=');
  const [file, keep] = rest.split(':');
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(file);
  await doc.transform(dedup({ keepUniqueNames: true }), prune({ keepAttributes: true }), flatten(), join(), weld());
  if (keep) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Number(keep), error: 0.002 }));
  const textures = doc.getRoot().listTextures();
  if (textures.length) doc.createExtension(KHRTextureBasisu).setRequired(true);
  await proxy(name, doc);
  for (const t of textures) {
    const slots = listTextureSlots(t).join();
    const normal = slots.includes('normal');
    const srgb = slots.includes('baseColor') || slots.includes('emissive');
    const px = normal ? 512 : 1024;
    const { data } = await sharp(t.getImage()).resize(px, px).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const image = await encodeToKTX2(new Uint8Array(1), {
      type: 'raw', isKTX2File: true, generateMipmap: true, needSupercompression: true, isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb,
      ...(normal ? { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: true, rdoQualityLevel: 0.8 } : { isUASTC: false, qualityLevel: srgb ? 220 : 160, compressionLevel: 2 }),
      imageDecoder: async () => ({ width: px, height: px, data: new Uint8Array(data) }),
    });
    t.setImage(image).setMimeType('image/ktx2').setURI(`${t.getName() || slots}.ktx2`);
  }
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(OUT, { recursive: true });
  const out = path.join(OUT, `${name}.glb`);
  await io.write(out, doc);
  const tris = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
  log(name, Math.round(tris), 'triangles', fs.statSync(out).size >> 10, 'KB', doc.getRoot().listMaterials().map((m) => m.getName()).join(' '));
}

if (isMainThread) {
  const queue = process.argv.slice(2);
  const next = () => { const job = queue.shift(); if (job) new Worker(new URL(import.meta.url), { workerData: job }).on('error', (e) => { console.error(job, e); process.exitCode = 1; }).on('exit', next); };
  for (let i = 0; i < 4; i++) next();
} else await run(workerData);
