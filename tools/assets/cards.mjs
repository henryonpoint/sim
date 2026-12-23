// Packs leaf sprays: color bled past the leaf edges (no dark rims) with transparency, and a normal map.
// usage: node cards.mjs FOLDER
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp'; import { encodeToKTX2 } from 'ktx2-encoder';
const OUT = path.resolve(import.meta.dirname, '../../public/assets/textures'); const dir = process.argv[2];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.png'))) {
  const srgb = f.includes('-c'); const { data, info } = await sharp(path.join(dir, f)).ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true }); const { width: w, height: h } = info;
  const px = new Float32Array(data); let open = new Uint8Array(w * h).map((_, i) => (data[i * 4 + 3] > 200 ? 1 : 0)); const mean = [0, 0, 0]; let n = 0;
  for (let i = 0; i < w * h; i++) if (open[i]) { n++; for (let k = 0; k < 3; k++) mean[k] += data[i * 4 + k]; }
  for (let pass = 0; pass < 12; pass++) { const next = open.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (open[i]) continue; let c = 0; const s = [0, 0, 0]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = ((y + dy + h) % h) * w + ((x + dx + w) % w); if (open[j]) { c++; for (let k = 0; k < 3; k++) s[k] += px[j * 4 + k]; } } if (c) { next[i] = 1; for (let k = 0; k < 3; k++) px[i * 4 + k] = s[k] / c; } } open = next; }
  for (let i = 0; i < w * h; i++) if (!open[i]) for (let k = 0; k < 3; k++) px[i * 4 + k] = srgb ? mean[k] / n : k === 2 ? 255 : 128;
  const rgba = new Uint8Array(px); if (!srgb) for (let i = 0; i < w * h; i++) rgba[i * 4 + 3] = 255;
  const out = await encodeToKTX2(new Uint8Array(1), { type: 'raw', isKTX2File: true, generateMipmap: true, needSupercompression: true, isUASTC: srgb, uastcLDRQualityLevel: 2, qualityLevel: 200, compressionLevel: 2, isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb, imageDecoder: async () => ({ width: w, height: h, data: rgba }) });
  fs.writeFileSync(path.join(OUT, `leaves-${f.replace('.png', '.ktx2')}`), out); console.error(f, out.length >> 10, 'KB');
}
