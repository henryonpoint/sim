// Lays review renders out on one page. usage: node contact.cjs FOLDER|a.png,b.png OUT.png [columns]
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const [dir, out, cols = 6] = process.argv.slice(2);
  const files = dir.endsWith('.png') ? dir.split(',') : fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort().map((f) => path.join(dir, f));
  const html = `<body style="margin:0;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr)">` + files.map((f) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}"><b>${path.basename(f, '.png')}</b></figure>`).join('');
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: cols * Number(process.env.CELL || 240), height: 400 } });
  await p.setContent(html); await p.screenshot({ path: out, fullPage: true }); await b.close();
})();
