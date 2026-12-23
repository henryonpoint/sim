// Packs source textures into two GPU-compressed files per material:
//   NAME-c.ktx2  color. "tint" materials are divided by their own average, so a chosen color comes out exactly.
//   NAME-n.ktx2  normal x, normal y, roughness.
// usage: node tools/assets/textures.mjs CACHE [name ...]
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

const OUT = path.resolve(import.meta.dirname, '../../public/assets/textures');
const LIST = {
  oak: { from: 'oak_veneer_01', px: 2048, normalPx: 1024, color: 'keep' },
  walnut: { from: 'walnut_veneer_02', px: 1024, color: 'keep' },
  linen: { from: 'rough_linen', px: 512, color: 'tint' },
  wool: { from: 'poly_wool_herringbone', px: 512, color: 'tint' },
  hessian: { from: 'hessian_230', px: 512, color: 'tint' },
  plaster: { from: 'plastered_wall', px: 1024, color: 'none' },
  concrete: { from: 'brushed_concrete', px: 1024, color: 'tint' },
  asphalt: { from: 'asphalt_02', px: 1024, color: 'keep' },
  soil: { from: 'forest_ground_06', px: 1024, color: 'keep' },
  lawn: { from: 'leafy_grass', px: 1024, color: 'keep' },
  bark: { from: 'bark_brown_02', px: 1024, color: 'keep' },
};

const common = { type: 'raw', isKTX2File: true, generateMipmap: true, needSupercompression: true, isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: true, rdoQualityLevel: 0.6 };
async function raster(file, px, space) {
  const { data } = await sharp(file).resize(px, px, { kernel: 'lanczos3' }).flip().toColourspace(space).removeAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  return data;
}
async function encode(rgba, px, file, srgb) {
  const out = await encodeToKTX2(new Uint8Array(1), { ...common, isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb, isNormalMap: false, imageDecoder: async () => ({ width: px, height: px, data: rgba }) });
  fs.writeFileSync(file, out);
  return out.length;
}

async function run(cache, name) {
  const spec = LIST[name];
  const dir = path.join(cache, spec.from);
  const n2 = spec.px * spec.px;
  fs.mkdirSync(OUT, { recursive: true });
  let report = name;
  if (spec.color !== 'none') {
    const src = await raster(path.join(dir, 'Diffuse.jpg'), spec.px, 'srgb');
    const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const enc = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    const rgba = new Uint8Array(n2 * 4);
    let mean = 0;
    const table = Array.from({ length: 256 }, (_, i) => lin(i / 255));
    for (let i = 0; i < n2; i++) mean += table[src[i * 3]] * 0.2126 + table[src[i * 3 + 1]] * 0.7152 + table[src[i * 3 + 2]] * 0.0722;
    mean /= n2;
    for (let i = 0; i < n2; i++) {
      if (spec.color === 'tint') {
        const y = table[src[i * 3]] * 0.2126 + table[src[i * 3 + 1]] * 0.7152 + table[src[i * 3 + 2]] * 0.0722;
        rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = Math.min(255, Math.round(enc((y / mean) * 0.5) * 255));
      } else for (let k = 0; k < 3; k++) rgba[i * 4 + k] = src[i * 3 + k];
      rgba[i * 4 + 3] = 255;
    }
    report += ` color ${(await encode(rgba, spec.px, path.join(OUT, `${name}-c.ktx2`), true)) >> 10} KB (average ${mean.toFixed(3)})`;
  }
  const np = spec.normalPx ?? spec.px;
  const nor = await raster(path.join(dir, 'nor_gl.jpg'), np, 'srgb');
  const rough = await raster(path.join(dir, 'Rough.jpg'), np, 'srgb');
  const rgba = new Uint8Array(np * np * 4);
  let r = 0;
  for (let i = 0; i < np * np; i++) {
    // Rows were flipped so v runs up; the stored slope already means "up".
    rgba[i * 4] = nor[i * 3];
    rgba[i * 4 + 1] = nor[i * 3 + 1];
    r += rgba[i * 4 + 2] = rough[i * 3];
    rgba[i * 4 + 3] = 255;
  }
  report += ` normal ${(await encode(rgba, np, path.join(OUT, `${name}-n.ktx2`), false)) >> 10} KB (roughness ${(r / np / np / 255).toFixed(2)})`;
  log(report);
}

// The encoder prints every step; keep only our own lines.
const log = console.log;
if (!isMainThread) console.log = () => {};
if (isMainThread) {
  const [cache, ...names] = process.argv.slice(2);
  const queue = names.length ? names : Object.keys(LIST);
  const next = () => { const name = queue.shift(); if (name) new Worker(new URL(import.meta.url), { workerData: { cache, name } }).on('error', (e) => { console.error(name, e); process.exitCode = 1; }).on('exit', next); };
  for (let i = 0; i < 4; i++) next();
} else await run(workerData.cache, workerData.name);
