// Makes the people of the city out of the characters of So Fashion (the owner's other game, github.com/henryonpoint/sofashion).
// In a copy of that project: export FIXED in src/view/wear.ts, copy bake.ts and an empty page that loads it into dev/, start its dev server, then
// PORT=5196 node bake.cjs OUT.json && node ../pack.mjs OUT.json
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERROR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 800)); });
  await p.goto(`http://localhost:${process.env.PORT ?? 5196}/dev/bake.html`); await p.waitForFunction('window.ready', null, { timeout: 60000 });
  const cast = JSON.parse(fs.readFileSync(path.join(__dirname, 'cast.json'), 'utf8'));
  fs.writeFileSync(process.argv[2], await p.evaluate(([c, n]) => window.bake(c, n), [cast, 256])); await b.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
