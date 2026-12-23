// Walks through a ready-made home like a person: up the steps, in, through every door, upstairs, onto the balcony, and around the pool.
// usage: node tools/play-homes.cjs villa|modern   Exits 1 when something does not work.
const { chromium } = require('playwright');
const HOME = process.argv[2] || 'villa';
const ROUTES = {
  villa: { front: [[0, 11], [0, 7.4], [0.7, 5], [0.7, 2.5]], ground: [[-1, 2.7], [-2.7, 2.7], [-1, 2.7], [0.2, 2.4], [1.8, 1.9], [3, 1.9], [3.35, 0.4], [3.35, -1.4], [3.35, 0.4], [3, 1.9], [0.1, 2], [-0.3, -3.9], [-3.3, -3.8], [-0.2, -3.9], [0.7, -4.2], [0.7, -5.9], [0, -6.8], [0, -10], [0, -6.8], [0.7, -5.9], [0.7, -3.9], [-0.3, -3.6], [-0.3, 1.8]], up: [[-1.72, 1.9], [-1.72, -3.4]], upper: [[-0.4, -3.6], [-0.4, 2.4], [-3.3, 2.4], [-0.4, 2.4], [0.4, 3.2], [0.4, 5.4], [0.4, 3.2], [1, 2.2], [3.3, 2.2]], pool: [[0, -9.8], [0, -16], -11.4] },
  modern: { front: [[3, 11], [3, 7], [3, 5.2], [3, 3.1]], ground: [[0.6, 3.1], [-0.6, 3.6], [-4.3, 3.6], [-4.4, -2.8], [-6.0, -3.6], [-5.6, -5.2], [-4, -6.4], [-4, -10], [-4, -6.4], [-5.6, -5.2], [-6.0, -3.6], [-4.4, -2.8], [-4.3, 3.6], [-0.6, 3.6], [0.6, 3.1], [2.6, 3.1], [2.6, 0.3], [2.6, -1.4], [2.6, 0.3], [4, 4]], up: [[5.25, 4.05], [5.25, -0.75]], upper: [[4, -0.6], [2.6, -0.75], [4, -0.6], [4, 5.2], [2.4, 5.2], [-1.2, 3.8], [-1.9, 1.75], [-3.4, 1.75], [-4.2, 0.2]], pool: [[-4, -9.9], [-4, -15], -11.2] },
};
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 256, height: 160 } }); let page = await context.newPage();
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + `?q=low&webgl&fast&h=16&debug&template=${HOME}`);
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
  await page.getByRole('button', { name: /Step inside/ }).click({ timeout: 45000 }).catch(() => say(false, 'welcome button')); 
  // PART=live or PART=build plays one half, so both can run side by side. Without it everything is played.
  const R = ROUTES[HOME];
  await ev(() => { game.player.place(0, 14, 0, 1); });
  const walk = async (list, what) => { for (const [x, z] of list) { const r = await ev(([x, z]) => ({ ok: go(x, z, 6), at: at() }), [x, z]); if (!r.ok) { say(false, `${what}: stuck at ${r.at} on the way to ${x}, ${z}`); await ev(([x, z]) => { const y = game.player.feet.y; game.player.place(x, z, 0, 1); game.player.feet.y = y; }, [x, z]); } } return ev(() => at()); };
  await ev(([x, z]) => { const p = game.player; p.place(x, z, 0, 1); p.feet.y = 0; run(0.3); }, R.front[0]);
  say((await walk(R.front, 'front door'))[1] > 0.4, 'from the walk, up the steps and through the front door');
  say((await walk(R.ground, 'ground floor'))[1] > 0.4, 'through every room and door downstairs, out the back and in again');
  const top = await walk(R.up, 'stairs'); say(top[1] > 3, `up the stairs to ${top}`);
  const end = await walk(R.upper, 'upstairs'); say(end[1] > 3, `through the rooms upstairs and outside, ending at ${end}`);
  const dip = await ev(([a, b]) => { const p = game.player; p.place(...a, 0, 1); p.feet.y = 0; run(0.3); go(...b, 5); return at(); }, R.pool);
  say(dip[2] > R.pool[2], `the pool stops you at its edge: ${dip}`);
  const n = await ev(() => game.house.doors.length); say(n > 5, `${n} doors`);
  await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0);
})();
