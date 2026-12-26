// Paints public/assets/faces.webp. usage: node faces.cjs OUT.json (the file made by fashion/bake.cjs, for the colors)
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const { shapeOf, toneOf } = await import('./shape.mjs');
  const b = await chromium.launch(); const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERROR', e.message));
  await p.setContent(fs.readFileSync(path.join(__dirname, 'faces.html'), 'utf8')); await p.waitForFunction('window.ready');
  const src = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); for (const q of src.people) q.colors[27] = toneOf(q.colors[27]); const cast = JSON.parse(fs.readFileSync(path.join(__dirname, 'fashion/cast.json'), 'utf8'));
  const url = await p.evaluate(([c, q, n, s]) => window.make(c, q, n, s), [cast.map((c) => ({ ...c, f: shapeOf(c.id, c.look) })), src.people, src.cols, 320]);
  const to = path.resolve(__dirname, '../../public/assets/faces.webp'); fs.writeFileSync(to, Buffer.from(url.split(',')[1], 'base64')); console.log('faces.webp', (fs.statSync(to).size / 1024).toFixed(0), 'KB'); await b.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
