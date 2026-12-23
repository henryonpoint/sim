// Builds two rooms a little apart on an empty lot, puts a door between them and walks through.
// usage: node tools/play-rooms.cjs   Exits 1 when something does not work.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 256, height: 160 } }); let page = await context.newPage();
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + '?q=low&webgl&fast&h=16&debug&template=empty&build');
  await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 280000 });
  // Drawing is stopped so the simulation can be stepped by hand; software drawing is far too slow to play in real time.
  await page.evaluate(() => {
    const g = window.game; g.engine.renderer.setAnimationLoop(null); g.engine.render = () => {}; g.engine.ambient.step = () => {};
    let t = 1e6; window.run = (s) => { for (let i = 0; i < s * 60; i++) g.frame((t += 1000 / 60)); }; window.at = () => g.player.feet.toArray().map((v) => +v.toFixed(2));
    window.face = (x, y, z) => { const p = g.player.eyes; const d = [x - p.x, y - p.y, z - p.z]; g.player.yaw = Math.atan2(-d[0], -d[2]); g.player.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); window.run(0.05); };
    window.go = (x, z, s = 8) => { const p = g.player; for (let i = 0; i < s * 60; i++) { const dx = x - p.feet.x, dz = z - p.feet.z; if (Math.hypot(dx, dz) < 0.12) return true; p.yaw = Math.atan2(-dx, -dz); g.controls.keys.add('KeyW'); window.run(1 / 60); g.controls.keys.delete('KeyW'); } return false; };
  });
  const ev = (f, a) => page.evaluate(f, a);
  await page.setViewportSize({ width: 1200, height: 760 }); await ev(() => game.engine.renderer.setPixelRatio(0.1));
  const spot = (x, z, low) => ev(([x, z, low]) => { run(0.05); return game.editor.screen([x, z], low ? game.editor.floor : undefined); }, [x, z, low]);
  const move = async (x, z, low) => { const p = await spot(x, z, low); await page.mouse.move(p[0], p[1], { steps: 3 }); await ev(() => run(0.05)); };
  const click = async (x, z, low) => { await move(x, z, low); await page.mouse.down(); await page.mouse.up(); await ev(() => run(0.05)); };
  const tool = (n) => page.locator('.dock button', { hasText: n }).click();
  await page.locator('.welcome .primary').click({ timeout: 4000 }).catch(() => 0);
  const rooms = () => ev(() => game.editor.rooms.length);
  const draw = async (a, b) => { await tool('Room'); await move(...a); await page.mouse.down(); await move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await move(...b); await page.mouse.up(); await ev(() => run(0.05)); };
  await ev(() => { game.editor.cam.span = 19; run(1.5); });
  await draw([-5, -2], [-0.5, 2]); await draw([0.1, -2], [4.5, 1.5]); say((await rooms()) === 2, 'two rooms, 60 cm apart');
  await tool('Doors'); await page.locator('.tile', { hasText: 'Panel door' }).click(); await click(-0.5, 0);
  const made = await ev(() => { const l = game.editor.level; const w = Object.entries(l.walls).filter(([, w]) => w.openings.length); return { doors: w.length, shared: game.editor.rooms.filter((r) => r.edges.some((e) => e.wall === w[0]?.[0])).length }; });
  say(made.doors === 1 && made.shared === 2, `the door stands in a wall both rooms share: ${JSON.stringify(made)}`);
  await draw([-5, 2.3], [-1, 5]); const near = await ev(() => Object.values(game.editor.level.nodes).filter((n) => n[1] > 2.05 && n[1] < 2.6).length); say((await rooms()) === 3 && near === 0, 'a room drawn close to another shares its wall');
  await tool('Doors'); await page.locator('.tile', { hasText: 'Open doorway' }).click(); await click(-3, 2); await page.waitForTimeout(900);
  await page.locator('button', { hasText: 'Live' }).first().click(); await ev(() => { document.exitPointerLock?.(); run(0.3); });
  const walk = await ev(() => { game.player.place(-3, 0, 0, 1); run(0.3); const a = go(2, 0); const there = at(); const b = go(-3, 0) && go(-3, 3.6); return { a, there, b, end: at() }; });
  say(walk.a, `walks through the door into the next room: ${walk.there}`); say(walk.b, `and back, then through the doorway: ${walk.end}`);
  if (process.env.SHOT) { await ev(() => { game.player.place(-3.6, 0.8, -1.2, 1); run(1); }); }
  await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0);
})();
