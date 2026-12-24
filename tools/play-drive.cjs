// Gets into a parked car with the keyboard, drives round, bumps into things, and gets out again.
// usage: BASE=http://localhost:5173/sim/ node tools/play-drive.cjs [folder for pictures]   Exits 1 when something does not work.
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  const got = []; page.on('request', (r) => got.push(r.url()));
  const ev = (f, a) => page.evaluate(f, a);
  const start = async () => {
    await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + `?q=${process.env.Q || 'low'}&webgl&fast&debug&h=12`);
    await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 150000 });
    await ev(() => {
      const g = window.game; g.engine.renderer.setAnimationLoop(null); g.engine.ambient.step = () => {};
      const render = g.engine.render.bind(g.engine); g.engine.render = () => {};
      let t = 1e6; window.run = (s) => { for (let i = 0; i < s * 60; i++) g.frame((t += 1000 / 60)); };
      window.draw = async (n = 1) => { for (let i = 0; i < n; i++) { await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); g.engine.render = render; g.frame((t += 1000 / 60)); g.engine.render = () => {}; } };
      window.at = (x, z, yaw) => { const f = g.frameAt; const [c, s, a, b] = [Math.cos(f.yaw), Math.sin(f.yaw), x - f.x, z - f.z]; g.player.place(a * c - b * s, a * s + b * c, yaw - f.yaw, 1); };
    });
    await page.locator('.welcome .primary').click({ timeout: 5000 }).catch(() => 0);
    await ev(() => { document.exitPointerLock?.(); run(0.3); });
  };
  const pic = async (n) => { if (out) { await ev(() => draw(4)); await page.screenshot({ path: `${out}/${n}.png` }); } };
  const key = (k, down) => (down ? page.keyboard.down(k) : page.keyboard.up(k));
  const prompt = async () => { await page.waitForTimeout(80); return page.locator('.prompt').textContent({ timeout: 800 }).catch(() => ''); };
  await start();
  say(!got.some((u) => /rapier/.test(u)), 'nothing for driving is downloaded before it is needed');

  // Up to the nearest parked car on foot.
  let r = await ev(() => { const c = [...game.life.traffic.parked].filter((q) => Math.abs(q.z) < 5).sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0]; window.car = c; const s = c.z > 0 ? 1 : -1; at(c.x, c.z + s * 1.6, s > 0 ? 0 : Math.PI); run(0.3); return [c.kind, c.x, c.z]; });
  say(/Drive the /.test(await prompt()), `beside a parked car it says "${await prompt()}"`);
  await pic('beside');
  await page.keyboard.press('e');
  await page.waitForFunction(() => game.wheel.car, null, { timeout: 60000 });
  await ev(() => run(0.5)); await page.waitForTimeout(80);
  say(await page.locator('.dash').isVisible() && !(await ev(() => game.me.visible)), 'E gets in: the dashboard shows');
  say(await ev(() => Math.hypot(game.wheel.car.x - car.x, game.wheel.car.z - car.z) < 0.1 && game.wheel.car.kind === car.kind && !game.life.traffic.parked.some((q) => Math.hypot(q.x - car.x, q.z - car.z) < 2)), 'it is the very car that stood there');
  await pic('in');

  await ev(() => { game.life.traffic.cars.forEach((c) => { c.off = true; }); game.life.traffic.fill = () => {}; });
  await key('w', 1); await ev(() => run(0.4)); await key('a', 1); await ev(() => run(0.35)); await key('a', 0); await key('d', 1); await ev(() => run(0.3)); await key('d', 0); await ev(() => run(1.6)); await page.waitForTimeout(80);
  r = await ev(() => [game.wheel.car.speed, game.standing[0], game.standing[1], game.engine.camera.position.y]);
  const mph = Number(await page.locator('.dash-speed strong').textContent());
  say(r[0] > 9 && Math.abs(mph - r[0] * 2.237) < 3, `W drives: ${r[0].toFixed(1)} m/s, the dial says ${mph} mph, at ${r[1].toFixed(0)}, ${r[2].toFixed(1)}`);
  await pic('driving');
  await key('v', 1); await key('v', 0); await ev(() => run(0.2)); await pic('hood'); await key('v', 1); await key('v', 0);
  await key('w', 0); await key('s', 1); r = await ev(() => { const x = game.wheel.car.x; let n = 0; while (game.wheel.car.speed > 0.1 && n++ < 400) run(1 / 60); return [Math.abs(game.wheel.car.x - x), n / 60]; });
  say(r[1] < 2 && r[0] < 16, `S brakes to a stop in ${r[0].toFixed(1)} m and ${r[1].toFixed(1)} s`);
  await ev(() => run(1)); r = await ev(() => game.wheel.car.speed); await key('s', 0);
  say(r < -2, `and then backs up: ${r.toFixed(1)} m/s`);

  // Right at the houses, flat out, from many places: the car must never get inside anything.
  r = await ev(() => {
    const w = game.wheel; const c = w.car; let worst = 0; const through = [];
    for (const [x, z, yaw] of [[-40, 0, 0], [-12, 0, 0], [0, 0, 0], [20, 0, 0], [50, 0, 0.3], [-30, 0, Math.PI], [10, 0, Math.PI], [40, 0, Math.PI - 0.4], [-95, 206, 0], [-20, 206, 0], [30, 206, Math.PI], [60, 309, 0], [-60, 309, Math.PI], [0, 309, Math.PI], ...['willow', 'riverside-1', 'crescent-1', 'crescent-2', 'court'].flatMap((id) => game.life.ways.lanes.filter((l) => l.road.id === id).flatMap((l) => [0.3, 0.6].map((t) => { const q = l.path.at(l.length * t); return [q.x, q.z, Math.atan2(-q.dx, -q.dz) - Math.PI / 2]; })))]) {
      Object.assign(c, { x, z, yaw, speed: 0, y: 0 }); w.world.drive(c); w.surround(true); game.controls.keys.clear(); game.controls.keys.add('KeyW'); run(0.1); let hit = 0;
      for (let i = 0; i < 240; i++) { run(1 / 60); hit = Math.max(hit, w.world.bump); }
      const far = z > 480 || Math.abs(x) > 125 || (z > 320 && Math.abs(z - 309) > 1) ? 0 : Math.abs(c.z - z); worst = Math.max(worst, far);
      if (far > 45) through.push([x, z, c.x.toFixed(0), c.z.toFixed(0)]);
    }
    game.controls.keys.clear(); return [worst, JSON.stringify(through)];
  });
  say(r[1] === '[]', `flat out at the fronts of every street: the furthest got ${r[0].toFixed(0)} m from the middle of the road ${r[1]}`);
  await pic('front');

  // Round the bends of Willow Lane, steering like a person would: a little toward the middle, clear of parked cars.
  r = await ev(() => {
    const w = game.wheel; const c = w.car; const lane = game.life.ways.lanes.find((l) => l.road.id === 'willow' && l.side > 0) ?? game.life.ways.lanes.find((l) => l.road.id === 'willow'); const p = lane.path; let [off, s, low] = [0, 4, 99];
    const q = p.at(4); Object.assign(c, { x: q.x, z: q.z, yaw: Math.atan2(-q.dx, -q.dz), speed: 0, y: 0 }); w.world.drive(c); w.surround(true); const { keys } = game.controls;
    for (let i = 0; i < 60 * 60 && s < p.length - 6; i++) { const n = p.project(c.x, c.z); s = n.s; off = Math.max(off, n.far); const [ax, az] = p.beside(s + 7, -1); const turn = Math.atan2(-(ax - c.x), -(az - c.z)) - c.yaw; const e = Math.atan2(Math.sin(turn), Math.cos(turn)); keys.clear(); if (c.speed < 9) keys.add('KeyW'); if (e > 0.03) keys.add('KeyA'); if (e < -0.03) keys.add('KeyD'); run(1 / 60); if (i > 120) low = Math.min(low, c.speed); }
    keys.clear(); return [off, s, p.length, low];
  });
  say(r[1] > r[2] - 7 && r[0] < 2 && r[3] > 5, `the whole of Willow Lane, ${r[2].toFixed(0)} m, never more than ${r[0].toFixed(1)} m out of the lane and never slower than ${r[3].toFixed(1)} m/s`);

  // People on the sidewalk are never touched.
  r = await ev(() => {
    const w = game.wheel; const c = w.car; let touched = 0; let jumps = 0; let said = '';
    for (let k = 0; k < 4; k++) {
      Object.assign(c, { x: k % 2 ? 70 : -70, z: 6.4, yaw: k % 2 ? Math.PI / 2 : -Math.PI / 2, speed: 0, y: 0.1 }); w.world.drive(c); w.surround(true); game.controls.keys.add('KeyW');
      for (let i = 0; i < 480; i++) { run(1 / 60); for (const p of game.life.walkers.people) { if (p.off || p.state === 'seated' || p.state === 'rise') continue; if (p.state === 'dodge') jumps++; const [dx, dz, s, q] = [p.x - c.x, p.z - c.z, Math.sin(c.yaw), Math.cos(c.yaw)]; if (Math.abs(q * dx - s * dz) < 0.78 && Math.abs(s * dx + q * dz) < 1.55) touched++; } said ||= document.querySelector('.bubble-on')?.textContent ?? ''; }
    }
    game.controls.keys.clear(); return [touched, jumps, said];
  });
  say(!r[0], `down the sidewalk: nobody was touched, ${r[1] ? 'people jumped aside' : 'nobody was there'}${r[2] ? ` and said "${r[2]}"` : ''}`);

  // The paint shop.
  await ev(() => { const c = game.wheel.car; Object.assign(c, { x: 5, z: 2, yaw: -Math.PI / 2, y: 0 }); game.wheel.world.drive(c); game.wheel.world.halt(); run(0.5); }); await page.waitForTimeout(80);
  await page.locator('.dash button', { hasText: 'Your car' }).click(); await page.locator('[aria-label="Mint"]').click(); await page.locator('.kinds button', { hasText: 'Bus' }).click(); await ev(() => run(0.3)); await pic('bus');
  say(await ev(() => game.wheel.car.kind === 'bus' && game.wheel.car.color === '#7cc3b2'), 'the car can be painted and swapped for a bus');
  await page.locator('.kinds button', { hasText: 'Pickup' }).click(); await page.locator('.car .text').click();

  // The map, and back to the wheel.
  await page.keyboard.press('m'); await ev(() => run(0.5)); r = await ev(() => [game.wheel.car?.x, game.life.visible]); await page.waitForTimeout(80); await pic('map');
  await page.keyboard.press('m'); await ev(() => run(0.5)); say(await ev((x) => Math.abs(game.wheel.car?.x - x) < 0.3, r[0]), 'the map opens and closes at the wheel, and the car waits');

  // Out at speed: brakes first.
  await key('w', 1); await ev(() => run(1.5)); await key('w', 0); await page.keyboard.press('e'); await ev(() => run(0.1));
  say(await ev(() => !!game.wheel.car), 'at speed, E brakes first');
  await ev(() => run(2.5)); await page.waitForTimeout(80);
  r = await ev(() => { const c = game.life.traffic.own.at(-1); const [x, z] = game.standing; return [!game.wheel.car, Math.hypot(x - c.x, z - c.z), game.me.visible, c.speed]; });
  say(r[0] && r[1] > 1.1 && r[1] < 4 && r[2], `then lets you out ${r[1].toFixed(1)} m from it`);
  await pic('out');
  say(await page.locator('.dash').count() === 0 && /Drive the pickup/.test(await prompt()), 'and it says "Drive the pickup" again');
  r = await ev(() => { game.controls.keys.add('KeyW'); run(1.5); game.controls.keys.clear(); const c = game.life.traffic.own.at(-1); return game.life.traffic.own.length === 1 && [c.x, c.z, c.kind]; });
  say(!!r, 'walking works again');

  // It is still there tomorrow, and follows its owner across town.
  await start();
  const b = await ev(() => { const c = game.life.traffic.own.at(-1); return c && [c.x, c.z, c.kind, c.color]; });
  say(b && b[2] === 'pickup' && b[3] === '#7cc3b2' && Math.hypot(b[0] - r[0], b[1] - r[1]) < 12, `after a reload the mint pickup is still there (${b && Math.hypot(b[0] - r[0], b[1] - r[1]).toFixed(1)} m away)`);
  await ev(() => { at(car0().x, car0().z + 1.7, 0); function car0() { return game.life.traffic.own.at(-1); } run(0.3); game.use(); }); await page.waitForFunction(() => game.wheel.car, null, { timeout: 60000 }); await ev(() => run(0.2));
  await ev(() => { window.went = game.go(game.hood.town.plots.find((p) => p.home && Math.abs(p.at[1] - 309) < 40)); }); let done = false; ev(() => went).then(() => { done = true; }); for (let i = 0; i < 400 && !done; i++) { await ev(() => game.frame(performance.now() + 2e6)); await page.waitForTimeout(100); }
  r = await ev(() => { run(0.3); const c = game.life.traffic.own.at(-1); return [!game.wheel.car, Math.hypot(c.x - game.standing[0], c.z - game.standing[1]), game.life.traffic.own.length]; });
  say(r[0] && r[1] < 45 && r[2] === 1, `visiting another street: out of the car, which waits ${r[1].toFixed(0)} m away`);
  await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAILED', String(e.stack).slice(0, 600)); process.exit(1); });
