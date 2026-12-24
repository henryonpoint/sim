// Plays in a downtown tower like a person: in from the sidewalk, up and down in the elevator, then builds tall in the editor.
// usage: node tools/play-tower.cjs [seed]   Exits 1 when something does not work.
const { chromium } = require('playwright');
(async () => {
  const seed = process.argv[2] || '0';
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 256, height: 160 } })).newPage();
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('response', (r) => { if (r.status() >= 400) console.log('missing', r.url()); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  const ev = (f, a) => page.evaluate(f, a);
  await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + `?q=lite&webgl&fast&debug&dark&template=downtown-${seed}`);
  await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 200000 });
  await ev(() => {
    const g = window.game; g.engine.renderer.setAnimationLoop(null); g.engine.render = () => {}; g.engine.ambient.step = () => {}; g.engine.warm = async () => {};
    let t = 1e6; const one = () => g.frame((t += 1000 / 60));
    window.run = (s) => { for (let i = 0; i < s * 60; i++) one(); };
    window.go = (x, z, s = 12) => { const p = g.player; for (let i = 0; i < s * 60; i++) { const dx = x - p.feet.x, dz = z - p.feet.z; if (Math.hypot(dx, dz) < 0.2) { g.controls.keys.clear(); run(0.2); return true; } p.yaw = Math.atan2(-dx, -dz); p.pitch = 0; g.controls.keys.add('KeyW'); one(); } g.controls.keys.clear(); return false; };
    window.look = (x, y, z) => { const p = g.player, e = g.engine.camera.position; p.yaw = Math.atan2(-(x - p.feet.x), -(z - p.feet.z)); p.pitch = Math.atan2(y - e.y, Math.hypot(x - e.x, z - e.z)); run(0.1); };
    // Floors are set up between frames, so the ride needs real time to pass as well.
    window.until = async (f, s = 25) => { for (let i = 0; i < s * 60; i++) { one(); if (f()) return i / 60; if (i % 3 === 0) await new Promise((r) => setTimeout(r)); } return null; };
    // How long setting up a floor takes, from start to end.
    const around = g.around.bind(g); window.took = []; g.around = async (...a) => { const t0 = performance.now(); const was = g.house.floors.join(); await around(...a); if (g.house.floors.join() !== was) took.push(Math.round(performance.now() - t0)); };
    window.lift = () => g.house.lifts[0];
    window.spot = () => g.player.feet.toArray().map((v) => +v.toFixed(2));
    window.fix = () => { const e = g.lot.buildings[0].elevators.lift, b = g.lot.buildings[0]; return { z: e.position[1], front: Math.max(...Object.values(b.levels[0].nodes).map((n) => n[1])), n: b.levels.length }; };
  });
  await page.setViewportSize({ width: 1200, height: 760 }); await ev(() => game.engine.renderer.setPixelRatio(0.1));
  await page.locator('.welcome .primary').click({ timeout: 5000 }).catch(() => 0);
  await ev(() => { document.exitPointerLock?.(); run(0.5); });
  const text = () => page.locator('.prompt').textContent({ timeout: 1500 }).catch(() => '');
  const near = () => ev(() => [...game.house.floors]);

  const at = await ev(() => fix());
  console.log(`${at.n} floors, elevator at z ${at.z}`);
  await ev((a) => { game.player.place(0, a.front + 7, 0, 0); run(0.5); }, at);
  let ok = await ev((a) => [go(0, a.front - 1.5), go(0, a.z + 2), spot()], at);
  say(ok[0] && ok[1], `walks from the sidewalk through the lobby to the elevator: ${ok[2]}`);
  ok = await ev((a) => { const r = go(0, a.z, 2); return [r, spot()]; }, at);
  say(!ok[0] && ok[1][2] > at.z + 1, `the closed doors are solid: ${ok[1]}`);
  await ev((a) => { go(0, a.z + 1.9); look(0.3, 1.2, a.z + 1); }, at); await page.waitForTimeout(150);
  say(/elevator/i.test(await text()), `it says: ${await text()}`);
  await page.keyboard.press('e'); await ev(() => run(1.2));
  ok = await ev((a) => [go(0, a.z - 0.1, 4), spot()], at);
  say(ok[0], `steps in: ${ok[1]}`);
  await page.waitForTimeout(200);
  say(await page.locator('.lift').isVisible() && (await page.locator('.lift-floors button').count()) === at.n, `a panel with ${at.n} floors`);

  // Up to the top with the keyboard.
  const ride = async (to, press) => {
    const y = (await ev(() => spot()))[1];
    await press(); await ev(() => run(0.1));
    const r = await ev(async (f) => { let low = 1e9, high = 0; const s = await until(() => { const d = game.player.feet.y - lift().ride.y; low = Math.min(low, d); high = Math.max(high, d); return lift().ride.open(f); }); return [s, spot(), low, high, game.player.grounded ?? null]; }, to);
    const want = await ev((f) => lift().ride.stops[f], to);
    say(r[0] !== null && r[0] < 8.5 && Math.abs(r[1][1] - want) < 0.06, `rides from ${y} to floor ${to + 1} in ${r[0]?.toFixed(1)} s: ${r[1]}`);
    say(r[2] > -0.06 && r[3] < 0.2, `stands on the car's floor all the way: ${r[2].toFixed(3)} to ${r[3].toFixed(3)}`);
  };
  await ride(at.n - 1, async () => { for (const c of String(at.n)) await page.keyboard.press(c); await page.waitForTimeout(60); await page.keyboard.press('e'); });
  // Up to four floors a building is always whole.
  say(at.n <= 4 ? (await near()).length === at.n : (await near()).join() === String(at.n - 1), `the floors that are set up: ${await near()}`);
  ok = await ev((a) => { const y = game.player.feet.y; const r = go(0, a.z + 3.2, 5); return [r, spot(), Math.abs(game.player.feet.y - y) < 0.1, document.querySelector('.lift')]; }, at);
  say(ok[0] && ok[2], `walks out at the top: ${ok[1]}`);
  await page.waitForTimeout(150); say(!(await page.locator('.lift').count()), 'the panel is gone');
  // Leaves, waits, and calls it back.
  await ev(() => run(6));
  ok = await ev((a) => { const r = go(0, a.z, 2); return [r, spot(), lift().ride.gap(a.n - 1)]; }, at);
  say(!ok[0] && ok[2] === 0, `the doors have closed again: ${ok[1]}`);
  await ev((a) => { go(0, a.z + 1.9); look(0.3, game.player.feet.y + 1.2, a.z + 1); }, at); await page.waitForTimeout(100);
  await page.keyboard.press('e'); await ev(() => run(1)); await ev((a) => go(0, a.z - 0.1, 4), at); await page.waitForTimeout(150);
  // To a floor in the middle with a click, then down with the arrows.
  const mid = Math.floor(at.n / 2);
  await ride(mid, () => page.locator(`.lift-floors button[aria-label="Floor ${mid + 1}"]`).click());
  ok = await ev((a) => { const r = go(0, a.z + 2.3, 5); const y = game.player.feet.y; const back = go(0, a.z - 0.1, 5); return [r, back, y, spot()]; }, at);
  say(ok[0] && ok[1], `out and in again on floor ${mid + 1}: ${ok[3]}`);
  const steps = await ev(() => lift().pick);
  await ride(0, async () => { for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowDown'); await page.waitForTimeout(60); await page.keyboard.press('Enter'); });
  ok = await ev((a) => [go(0, a.z + 2.2), go(0, a.front - 1.2), go(0.45, a.front + 2), spot()], at);
  say(ok.slice(0, 3).every(Boolean) && Math.abs(ok[3][1]) < 0.3, `walks out to the sidewalk: ${ok[3]}`);

  console.log(`setting up another floor took ${await ev(() => took.join(', '))} ms, frames in between included`);
  // Building: an elevator can be deleted, brought back, and floors repeated.
  await page.locator('.topbar .modes button', { hasText: 'Build' }).click(); await ev(() => { document.exitPointerLock?.(); run(1.5); });
  const state = () => ev(() => ({ n: game.lot.buildings[0].levels.length, lifts: Object.keys(game.lot.buildings[0].elevators ?? {}).length, note: document.querySelector('.note, [role=status]')?.textContent }));
  await page.locator('.stack button', { hasText: 'Floor 3' }).first().click(); await ev(() => run(0.3));
  for (const n of [1, 2]) { void n; await page.locator('.repeat button[aria-label="More copies"]').click(); }
  let t = Date.now(); await page.locator('.repeat button', { hasText: 'Repeat this floor' }).click(); await ev(() => run(0.1)); t = Date.now() - t;
  let s = await state(); say(s.n === at.n + 3 && s.lifts === 1, `repeats a floor three times in ${t} ms: ${s.n} floors`);
  say((await ev(() => lift().ride.stops.length)) === at.n + 3, 'the elevator reaches them');
  t = Date.now(); await page.keyboard.press('Control+z'); await ev(() => run(0.1)); t = Date.now() - t;
  s = await state(); say(s.n === at.n, `one undo takes them away in ${t} ms`);
  t = Date.now(); await page.locator('.stack .add').click(); await ev(() => run(0.1)); t = Date.now() - t;
  s = await state(); say(s.n === at.n + 1, `adds a floor in ${t} ms`);
  await page.keyboard.press('Control+z'); await ev(() => run(0.1));
  await ev(() => { const e = game.editor; e.setLevel(1); e.state.set({ picked: { kind: 'elevator', id: 'lift' } }); run(0.2); }); await page.waitForTimeout(100);
  await page.locator('.inspect .danger').click(); await ev(() => run(0.2));
  s = await state(); say(s.lifts === 0 && (await ev(() => game.house.lifts.length)) === 0, 'the elevator can be removed');
  await page.keyboard.press('Control+z'); await ev(() => run(0.2)); s = await state(); say(s.lifts === 1, 'and brought back');
  // By hand: gone again, then a new one put in the same place with the tool, and one refused where a wall is.
  await page.keyboard.press('Control+Shift+z'); await ev(() => run(0.2)); s = await state(); say(s.lifts === 0, 'redo works too');
  const aim = async (x, z) => { await ev(([x, z]) => { game.editor.cam.target.set(x, game.editor.cam.target.y, z); game.editor.cam.span = 14; run(1.2); }, [x, z]); await page.mouse.move(600, 381); await page.mouse.move(600, 380); await ev(() => run(0.1)); };
  await page.keyboard.press('e');
  await aim(-6, at.z + 3.2); await page.mouse.down(); await page.mouse.up(); await ev(() => run(0.2)); s = await state();
  const why = await ev(() => game.editor.ghostLift?.why); say(s.lifts === 0 && !!why, `refused where it does not fit: ${why}`);
  await aim(0.05, at.z); await page.mouse.down(); await page.mouse.up(); await ev(() => run(0.2)); s = await state();
  const put = await ev(() => Object.values(game.lot.buildings[0].elevators ?? {})[0]); say(s.lifts === 1 && Math.abs(put.position[1] - at.z) < 0.05, `placed with the tool: ${JSON.stringify(put?.position)}`);
  await page.locator('.topbar .modes button', { hasText: 'Live' }).click(); await ev(() => { document.exitPointerLock?.(); run(2); });
  say(!(await ev(() => game.building)), 'back to living');
  console.log(bad.length ? `${bad.length} FAILED` : 'all good');
  await browser.close(); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
