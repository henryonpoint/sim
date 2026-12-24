// Meets the people and cars about town: says hello, stands in front of a car, walks into one, and looks at what it all costs.
// usage: BASE=http://localhost:5173/sim/ node tools/play-life.cjs   Exits 1 when something does not work.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  const ev = (f, a) => page.evaluate(f, a);
  await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + `?q=${process.env.Q || 'low'}&webgl&fast&debug&dark&h=12`);
  await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 150000 });
  await ev(() => {
    const g = window.game; g.engine.renderer.setAnimationLoop(null); g.engine.ambient.step = () => {};
    const render = g.engine.render.bind(g.engine); g.engine.render = () => {};
    let t = 1e6; window.run = (s) => { for (let i = 0; i < s * 60; i++) g.frame((t += 1000 / 60)); };
    // Counted at the source: the renderer's own number starts over with every pass.
    let drawn = 0; const { backend } = g.engine.renderer; const one = backend.draw.bind(backend); backend.draw = (...a) => { drawn++; return one(...a); };
    // The renderer draws the scene once per turn of the browser.
    window.draw = async (n = 1) => { for (let i = 0; i < n; i++) { await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); drawn = 0; g.engine.render = render; g.frame((t += 1000 / 60)); g.engine.render = () => {}; } return drawn; };
    window.at = (x, z, yaw) => { const f = g.frameAt; const [c, s, a, b] = [Math.cos(f.yaw), Math.sin(f.yaw), x - f.x, z - f.z]; g.player.place(a * c - b * s, a * s + b * c, yaw - f.yaw, 1); };
  });
  await page.locator('.welcome .primary').click({ timeout: 5000 }).catch(() => 0);
  await ev(() => { document.exitPointerLock?.(); at(0, 6.4, 1.57); run(1); });
  let r = await ev(() => { const L = game.life; return [L.walkers.people.filter((p) => !p.off).length, L.traffic.cars.filter((c) => !c.off).length, L.traffic.parked.length, L.walkers.benches.length]; });
  say(r[0] >= 10 && r[1] >= 8 && r[2] > 10 && r[3] > 10, `${r[0]} people, ${r[1]} cars driving, ${r[2]} parked, ${r[3]} benches`);

  r = await ev(() => { const find = () => game.life.walkers.people.filter((q) => !q.off && q.state === 'stroll' && Math.abs(q.z) < 8 && Math.abs(q.x) < 24).sort((a, b) => a.x ** 2 - b.x ** 2)[0]; let p; for (let i = 0; i < 90 && !(p = find()); i++) run(1); const [x, z] = [-Math.sin(p.yaw), -Math.cos(p.yaw)]; at(p.x + x * 1.9, p.z + z * 1.9, p.yaw + Math.PI); run(0.15); window.who = game.life.near(game.standing); return !!who; });
  await page.waitForTimeout(100);
  say(r && (await page.locator('.prompt').textContent()).includes('Say hello'), 'close to a walker it says "Say hello"');
  await page.keyboard.press('e'); await ev(() => run(1));
  r = await ev(() => { const p = who; const [dx, dz] = [game.standing[0] - p.x, game.standing[1] - p.z]; const d = Math.hypot(dx, dz); return [p.doing, p.speed, (-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz) / d, document.querySelector('.bubble-on')?.textContent]; });
  say(r[0] === 'wave' && r[1] === 0 && r[2] > 0.95 && r[3], `they stop, turn, wave and say: ${r[3]}`);
  await ev(() => { game.player.place(0, 0, 0, 1); run(6); });
  say(await ev(() => who.hail <= 0 && !document.querySelector('.bubble-on')), 'and then go their way');

  r = await ev(() => { const L = game.life; const c = L.traffic.cars.find((q) => !q.off); const lane = L.ways.lanes[0]; L.traffic.cars.forEach((q) => { if (q !== c && q.lane === lane) q.off = true; }); Object.assign(c, { lane, next: lane.turns[0], s: 90, goes: false, speed: 7 }); L.turns.done(c); const s = 112; const q = lane.path.at(s); at(q.x, q.z, 0); L.traffic.fill = () => {}; run(9); const me = game.standing; return [c.speed, Math.hypot(c.x - me[0], c.z - me[1]), me]; });
  say(r[0] < 0.05 && r[1] > 2 && r[1] < 9, `a car waits ${r[1].toFixed(1)} m away while you stand in the road`);
  r = await ev(() => { const L = game.life; const c = L.traffic.parked.find((q) => Math.abs(q.z) < 5); at(c.x, 0, c.z > 0 ? Math.PI : 0); game.controls.keys.add('KeyW'); run(2.5); game.controls.keys.clear(); return [game.standing[1], c.z]; });
  say(Math.abs(r[0]) < Math.abs(r[1]) - 0.6, `a parked car cannot be walked through: stopped at ${r[0].toFixed(2)}, car at ${r[1].toFixed(2)}`);

  // What it costs, from the sidewalk down the length of the street and from above.
  r = await ev(async () => { const L = game.life; const out = []; for (const [x, z, yaw] of [[-60, 6.4, -1.57], [40, 0, 1.57], [0, 6.4, 0]]) { at(x, z, yaw); run(0.5); await draw(2); const w = await draw(); const keep = L.group.visible; L.group.visible = false; Object.defineProperty(L, 'visible', { configurable: true, get: () => false, set() {} }); const n = await draw(); delete L.visible; L.group.visible = keep; out.push([w, n]); } const t0 = performance.now(); run(5); return [out, L.cost, (performance.now() - t0) / 300]; });
  console.log(`draw calls (all of the frame) with and without life: ${r[0].map((q) => `${q[0]} / ${q[1]}`).join(', ')}; life takes ${r[1].toFixed(2)} ms a frame`);
  say(r[0].every((q) => q[0] - q[1] < 45), 'fewer than 45 draws for everyone and everything');
  r = await ev(() => { game.build(); run(0.3); const a = game.life.visible; game.walk(); run(0.3); return [a, game.life.visible]; });
  say(!r[0] && r[1], 'nobody is about while building');
  await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAILED', String(e.stack).slice(0, 600)); process.exit(1); });
