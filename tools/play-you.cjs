// Plays the character creator as a player would: node tools/play-you.cjs [phone]
const { chromium } = require('playwright'); const phone = process.argv[2] === 'phone', OUT = process.env.OUT;
let bad = 0; const ok = (what, yes) => { console.log(yes ? 'ok  ' : 'FAIL', what); if (!yes) bad++; };
(async () => {
  const b = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const c = await b.newContext(phone ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : { viewport: { width: 900, height: 560 } }), p = await c.newPage(); let errors = 0;
  p.on('pageerror', (e) => { errors++; console.log('PAGE', e.message.slice(0, 200)); });
  const at = (process.env.BASE || 'http://localhost:5180/sim/') + '?q=low&webgl&fast&debug&h=10.5', start = async () => { await p.waitForFunction(() => window.__frames >= 1, null, { timeout: 60000 }); await p.locator('.welcome .primary').click(); await p.evaluate(() => document.exitPointerLock?.()); };
  // A save from before the creator: only a name.
  await p.addInitScript(() => { if (!localStorage.getItem('simulation.settings.v1')) localStorage.setItem('simulation.settings.v1', JSON.stringify({ me: { who: 'mei', outfit: 'x' } })); });
  await p.goto(at); await start();
  const look = () => p.evaluate(() => game.look), open = () => p.getByLabel('Choose who you are').click(), tab = (name) => p.getByRole('tab', { name }).click(), pick = (part, name) => p.locator(`section[aria-label="${part}"] button`, { hasText: name }).first().click();
  await open(); ok('an old save opens the panel', await p.locator('.panel.you').isVisible());
  await p.getByRole('button', { name: 'Feminine' }).click(); await tab('Hair'); await pick('Hairstyle', 'Beach waves'); await p.waitForFunction(() => game.look.back === 'waves', null, { timeout: 8000 }).catch(() => 0); ok('hair', (await look()).back === 'waves');
  if (OUT) { await p.waitForTimeout(2500); await p.screenshot({ path: `${OUT}/you-${phone ? 'p' : 'd'}.png` }); }
  await tab('Clothes'); await pick('Tops and dresses', 'Hoodie'); await p.waitForFunction(() => game.look.top === 'hoodie', null, { timeout: 8000 }).catch(() => 0); ok('clothes', (await look()).top === 'hoodie');
  const mesh = await p.evaluate(() => game.me.mesh.uuid); await p.locator('.you-dye[aria-label="Color"] button').nth(10).click(); await p.waitForTimeout(700);
  ok('a new color keeps the same body', (await p.evaluate(() => game.me.mesh.uuid)) === mesh && (await look()).colors.top === '#c4483f');
  await p.getByRole('button', { name: 'Build', exact: true }).first().click(); await p.waitForFunction(() => game.building && !game.engine.camera.view?.enabled, null, { timeout: 15000 }).catch(() => 0);
  ok('the view is straight again in build mode', await p.evaluate(() => game.building && !game.engine.camera.view?.enabled));
  await p.reload(); await start(); const after = await look(); ok('still there after a reload', after.back === 'waves' && after.top === 'hoodie' && after.colors.top === '#c4483f');
  ok('no errors', !errors); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });
