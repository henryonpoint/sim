// Original prints for picture frames, drawn in code and packed as GPU textures.
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp'; import { encodeToKTX2 } from 'ktx2-encoder';
const OUT = path.resolve(import.meta.dirname, '../../public/assets/textures');
let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const hill = (W, H, y, amp, n) => { const p = Array.from({ length: n + 1 }, (_, i) => [(W * i) / n, y + (rnd() - 0.5) * amp]); let d = `M0 ${H} L${p[0]}`; for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]]; const m = (a[0] + b[0]) / 2; d += ` C${m} ${a[1]} ${m} ${b[1]} ${b}`; } return `${d} L${W} ${H}Z`; };
const wrap = (W, H, body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="w" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="4" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="16" result="d"/><feTurbulence type="fractalNoise" baseFrequency="0.006" numOctaves="5" seed="8"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.35" result="m"/><feComposite in="d" in2="m" operator="in"/></filter><filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="3"/><feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.3  0 0 0 0 0.24  0 0 0 0.5 -0.17"/></filter></defs><rect width="100%" height="100%" fill="${bg}"/>${body}<rect width="100%" height="100%" filter="url(#g)" opacity="0.5"/></svg>`;
const layers = (W, H, specs) => specs.map(([y, amp, n, c, o]) => `<path d="${hill(W, H, y * H, amp * H, n)}" fill="${c}" opacity="${o}" filter="url(#w)"/>`).join('');
const B = wrap(1024, 660, `<circle cx="700" cy="205" r="62" fill="#c98f5c" opacity="0.85" filter="url(#w)"/>` + layers(1024, 660, [[0.42, 0.16, 5, '#b9c0b4', 0.9], [0.52, 0.18, 4, '#8fa096', 0.9], [0.63, 0.16, 5, '#66786f', 0.92], [0.74, 0.12, 4, '#c5ab84', 0.95], [0.86, 0.1, 5, '#3f4f4a', 0.95]]), '#ebe3d2');
const leaf = (x, y, l, a, c) => `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M0 0 C${l * 0.3} ${-l * 0.24} ${l * 0.75} ${-l * 0.2} ${l} 0 C${l * 0.7} ${l * 0.17} ${l * 0.3} ${l * 0.2} 0 0Z" fill="${c}"/><path d="M0 0 Q${l * 0.5} ${-l * 0.03} ${l * 0.96} 0" stroke="#e9e0cd" stroke-width="2" fill="none" opacity="0.6"/></g>`;
let stem = `<path d="M330 900 C345 700 300 420 345 130" stroke="#5a6a55" stroke-width="7" fill="none"/>`;
for (let i = 0; i < 13; i++) { const t = i / 12; const y = 780 - 610 * t; const x = 332 - 18 * Math.sin(t * 3.1); const s = i % 2 ? 1 : -1; stem += leaf(x, y, 235 - 125 * t, s > 0 ? -34 - 18 * t : -146 + 18 * t, ['#6b7d63', '#8a9a7c', '#54664f', '#a5a883'][i % 4]); }
const A = wrap(660, 960, `<g filter="url(#w)">${stem}</g>`, '#ece5d6');
for (const [name, svg] of [['art-a', A], ['art-b', B]]) {
  const px = 1024; const data = await sharp(Buffer.from(svg)).resize(px, px, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
  if (process.argv[2]) await sharp(Buffer.from(svg)).png().toFile(`${process.argv[2]}/${name}.png`);
  const out = await encodeToKTX2(new Uint8Array(1), { type: 'raw', isKTX2File: true, generateMipmap: true, isUASTC: false, qualityLevel: 230, compressionLevel: 2, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, imageDecoder: async () => ({ width: px, height: px, data: new Uint8Array(data) }) });
  fs.writeFileSync(`${OUT}/${name}-c.ktx2`, out); console.error(name, out.length >> 10, 'KB');
}
