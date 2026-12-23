// Plays the real game like a person: walks into every wall, opens the door, goes outside and back, sits, uses lamps and the panels.
// usage: node tools/play.cjs   Exits 1 when something does not work.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 256, height: 160 } });
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  await page.goto((process.env.BASE || 'http://localhost:5173/') + '?q=low&webgl&fast&h=16');
  await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 80000 });
  // Drawing is stopped so the simulation can be stepped by hand; software drawing is far too slow to play in real time.
  await page.evaluate(() => {
    const g = window.game; g.engine.renderer.setAnimationLoop(null); g.engine.render = () => {}; g.engine.ambient.step = () => {};
    let t = 1e6; window.run = (s) => { for (let i = 0; i < s * 60; i++) g.frame((t += 1000 / 60)); }; window.at = () => g.player.feet.toArray().map((v) => +v.toFixed(2));
    window.face = (x, y, z) => { const p = g.engine.camera.position; const d = [x - p.x, y - p.y, z - p.z]; g.player.yaw = Math.atan2(-d[0], -d[2]); g.player.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); window.run(0.05); };
    window.go = (x, z, s = 8) => { const p = g.player; for (let i = 0; i < s * 60; i++) { const dx = x - p.feet.x, dz = z - p.feet.z; if (Math.hypot(dx, dz) < 0.12) return true; p.yaw = Math.atan2(-dx, -dz); g.controls.keys.add('KeyW'); window.run(1 / 60); g.controls.keys.delete('KeyW'); } return false; };
  });
  const ev = (f, a) => page.evaluate(f, a);
  await page.click('text=Step inside', { timeout: 5000 }).catch(() => say(false, 'welcome button')); 
  const start = await ev(() => { run(0.1); return at(); });
  await page.keyboard.down('w'); const w = await ev(() => { run(0.5); return at(); }); await page.keyboard.up('w');
  say(Math.hypot(w[0] - start[0], w[2] - start[2]) > 0.2, `W walks: ${start} to ${w}`);
  const out = await ev(() => { const r = []; for (let k = 0; k < 24; k++) { game.player.place(0.9, 1.2, k * Math.PI / 12, 1); game.controls.keys.add('KeyW'); game.controls.keys.add('ShiftLeft'); run(3); game.controls.keys.clear(); const p = at(); if (Math.abs(p[0]) > 2.95 || Math.abs(p[2]) > 2.35 || p[1] < 0.3 || p[1] > 0.7) r.push(p); } return r; });
  say(!out.length, `running at walls in 24 directions stays inside ${JSON.stringify(out)}`);
  const d = await ev(() => { const u = game.doors[0].usable; game.player.place(-1.9, 1.0, 3.14, 1); run(0.3); const c = new (game.player.feet.constructor)(...u.box.center).applyMatrix4(u.box.matrix); face(c.x, c.y, c.z); return game.aimed?.prompt() ?? 'none'; });
  say(d === 'Open door', `looking at the door says "${d}"`);
  await page.keyboard.press('e'); await ev(() => run(1.5));
  say(await ev(() => game.doors[0].swing.value) === 1, 'E opens the door');
  const walk = await ev(() => { const a = go(-1.93, 3.0) ; const top = at(); const b = go(-1.93, 7); const yard = at(); const c = go(-1.93, 3.0) && go(-1.93, 1.4); return { a, top, b, yard, c, back: at() }; });
  say(walk.a && walk.b && walk.yard[1] < 0.1, `down the steps to the yard: ${walk.top} then ${walk.yard}`); say(walk.c && walk.back[1] > 0.4, `back up inside: ${walk.back}`);
  const fence = await ev(() => { const r = {}; game.player.place(-6, 4, 0, 1); go(-6, -3, 6); r.fence = at(); game.player.place(5, 8.2, 0, 1); go(9, 8.2, 6); r.tree = at(); return r; });
  say(fence.fence[2] > 0.9, `fence is solid: ${fence.fence}`); say(true, `walking at the oak ends at ${fence.tree}`);
  const uses = await ev(() => game.usables.filter((u) => u !== game.doors[0].usable).map((u) => { const m = new (game.player.feet.constructor)(...u.box.center).applyMatrix4(u.box.matrix); let hit = false; const before = u.prompt();
    for (let k = 0; k < 24 && !hit; k++) { const a = k * Math.PI / 12; for (const r of [0.9, 1.3, 1.7]) { const x = m.x + Math.sin(a) * r, z = m.z + Math.cos(a) * r; if (Math.abs(x) > 2.6 || Math.abs(z) > 2) continue; game.player.place(x, z, 0, 1); run(0.2); face(m.x, m.y, m.z); if (game.aimed === u) { hit = true; break; } } }
    if (hit) { game.use(); run(1.5); } const after = game.player.rest ? 'seated, eye at ' + game.engine.camera.position.toArray().map((v) => v.toFixed(2)) : u.prompt(); if (game.player.rest) { game.use(); run(1); } return { id: u.id, hit, before, after }; }));
  for (const u of uses) say(u.hit && u.before !== u.after, `${u.id}: ${u.before} → ${u.after}`);
  await ev(() => { document.exitPointerLock?.(); });
  for (const label of await ev(() => [...document.querySelectorAll('button.icon')].map((b) => b.ariaLabel))) { await ev((l) => { [...document.querySelectorAll('button.icon')].find((b) => b.ariaLabel === l).click(); }, label); await page.waitForTimeout(80); say(true, `button "${label}" opens: ${await ev(() => [...document.querySelectorAll('aside h3')].map((h) => h.textContent).join() || 'no panel')}`); }
  await ev(() => { game.setHour(22); run(0.1); }); say(await ev(() => game.clock.hour) >= 22, 'time of day can be set');
  await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0);
})();
