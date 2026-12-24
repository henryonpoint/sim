// Plays in the city like a person: walks to the neighbors, crosses the street, walks to the next street, uses the map, builds on an empty lot, comes back after a reload.
// usage: node tools/play-town.cjs   Exits 1 when something does not work.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 256, height: 160 } }); const page = await context.newPage();
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  const ev = (f, a) => page.evaluate(f, a);
  const open = async () => {
    await page.setViewportSize({ width: 256, height: 160 });
    await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + '?q=lite&webgl&fast&debug&dark');
    await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 200000 });
    await ev(() => {
      const g = window.game; g.engine.renderer.setAnimationLoop(null); g.engine.render = () => {}; g.engine.ambient.step = () => {}; g.engine.warm = async () => {};
      let t = 1e6; window.run = (s) => { for (let i = 0; i < s * 60; i++) g.frame((t += 1000 / 60)); };
      // Without pictures the game still has to move while it waits.
      setInterval(() => { if (g.busy && !g.veiled) g.frame((t += 1000 / 60)); }, 30);
      window.town = () => { const f = g.frameAt, p = g.player.feet; const [c, s] = [Math.cos(f.yaw), Math.sin(f.yaw)]; return [f.x + p.x * c + p.z * s, f.z - p.x * s + p.z * c].map((v) => +v.toFixed(2)); };
      window.lot = (x, z) => { const f = g.frameAt; const [c, s, a, b] = [Math.cos(f.yaw), Math.sin(f.yaw), x - f.x, z - f.z]; return [a * c - b * s, a * s + b * c]; };
      // Along the sidewalk of a road, `d` from its middle, from one spot to another.
      window.along = (road, d, from, to) => { const { path } = game.life.ways.lanes.find((l) => l.road.id === road).road; for (let k = 0; k <= 12; k++) if (!go(...path.beside(from + ((to - from) * k) / 12, d), 12)) return false; return true; };
      window.go = (x, z, s = 30) => { const p = g.player; const [a, b] = lot(x, z); for (let i = 0; i < s * 60; i++) { const dx = a - p.feet.x, dz = b - p.feet.z; if (Math.hypot(dx, dz) < 0.3) { g.controls.keys.clear(); run(0.3); return true; } p.yaw = Math.atan2(-dx, -dz); g.controls.keys.add('KeyW'); g.controls.keys.add('ShiftLeft'); g.frame((t += 1000 / 60)); } g.controls.keys.clear(); return false; };
      window.street = (id = 'maple') => g.hood.town.plots.filter((p) => (id === 'maple' ? !p.id.includes('-') : p.id.startsWith(id + '-'))).map((p) => (p.home ? g.hood.nameOf(p) : '-'));
      window.drawn = (...ids) => g.hood.town.plots.filter((p) => ids.some((i) => (i === 'maple' ? !p.id.includes('-') : p.id.startsWith(i)))).every((p) => p.id === g.hood.town.here || g.streets.shows(p, g.hood.look(p)) && !g.streets.fronts.get(p.id).waiting);
    });
    await page.setViewportSize({ width: 1200, height: 760 }); await ev(() => game.engine.renderer.setPixelRatio(0.1));
    await page.locator('.welcome .primary').click({ timeout: 5000 }).catch(() => 0);
    await page.waitForFunction(() => drawn('maple'), null, { timeout: 90000 });
    await ev(() => { document.exitPointerLock?.(); run(0.5); });
  };
  const there = async () => { await page.waitForFunction(() => !game.busy, null, { timeout: 60000 }); await ev(() => { document.exitPointerLock?.(); run(0.5); }); };
  const mode = async (n) => { await page.locator('.topbar .modes button', { hasText: n }).click(); await ev(() => { document.exitPointerLock?.(); run(1.5); }); };

  await open();
  let s = await ev(() => street()); say(s.filter((n) => n !== '-').length === 9 && s[2] === 'The Cottage' && s[3] === 'Italian villa', `a street with nine homes: ${s.join(', ')}`);
  await ev(() => { game.player.place(0.2, 13, 0, 1); run(0.2); });
  let ok = await ev(() => [go(0, -6.4), go(42, -6.4), town()]); say(ok[0] && ok[1], `walks down the sidewalk to the villa: ${ok[2]}`);
  await ev(() => { go(42, -12); run(0.2); }); await page.waitForTimeout(150);
  ok = await ev(() => { return [document.querySelector('.prompt')?.textContent, town()]; }); say(/Visit Italian villa/.test(ok[0] ?? ''), `on its lot it says: ${ok[0]}`);
  const was = ok[1];
  await page.keyboard.press('e'); await there();
  ok = await ev(() => [game.hood.here.id, document.querySelector('.home strong').textContent, town(), Object.values(game.lot.buildings[0].levels[0].objects).length]);
  say(ok[0] === 'n4' && ok[1] === 'Italian villa' && Math.hypot(ok[2][0] - was[0], ok[2][1] - was[1]) < 0.6 && ok[3] > 20, `one key later the villa is open, and you stand where you stood: ${was} and ${ok[2]}`);
  ok = await ev(() => { const g = game, d = g.house.doors.map((d) => d.mid).filter((m) => m.y < 3).sort((a, b) => b.z - a.z)[0]; const f = g.frameAt; go(42.5, -10.95); go(47.2, -10.95); go(47.2, f.z + 10.6); go(f.x, f.z + 10.6); go(f.x, f.z + 7.4); go(f.x + d.x, f.z + 5); const a = go(f.x + d.x, f.z + d.z - 1.6, 8); run(0.4); return [a, '', town()]; }); await page.waitForTimeout(150); ok[1] = await page.locator('.time span').textContent();
  say(ok[0] && ok[1] !== 'Outside' && ok[1] !== 'Italian villa', `walks in through its front door, into: ${ok[1]}`);
  // Across the street, where the homes face the other way.
  ok = await ev(() => { const d = game.house.doors.map((d) => d.mid).filter((m) => m.y < 3).sort((a, b) => b.z - a.z)[0]; const f = game.frameAt; go(f.x + d.x, f.z + 5, 8); go(f.x, f.z + 7.4); go(f.x, f.z + 10.6); go(47.2, f.z + 10.6); go(47.2, -10.95); go(42, -10.95); go(42, -7); go(42, 6.4); go(42, 12); run(0.2); }); await page.waitForTimeout(150);
  ok = await ev(() => { const sun = game.engine.sunFrom.toArray(); return [Math.abs(town()[1] - 12) < 1, document.querySelector('.prompt')?.textContent, town(), sun, game.player.yaw]; });
  say(ok[0] && /Visit/.test(ok[1] ?? ''), `crosses the street: ${ok[1]}`);
  await page.keyboard.press('e'); await there();
  s = await ev(() => [town(), game.engine.sunFrom.toArray(), game.player.yaw, game.hood.here.id]);
  say(s[3] === 's4' && Math.hypot(s[0][0] - ok[2][0], s[0][1] - ok[2][1]) < 0.6 && Math.abs(s[1][0] + ok[3][0]) < 0.02 && Math.abs(Math.cos(s[2] - ok[4]) + 1) < 0.02, `the sun and the view keep their place over the street`);
  ok = await ev(() => { go(42, 6.4); const a = go(0, 6.4), b = go(-3, 14); run(0.2); return [a, b, town()]; }); await page.waitForTimeout(150); ok[2] += ' ' + await page.locator('.time span').textContent(); say(ok[0] && ok[1] && /Fountain Green/.test(ok[2]), `strolls to the park: ${ok[2]}`);
  // Neighbors' walls and the river are solid.
  ok = await ev(() => { go(0, 9); go(0, 6.4); go(0, -6.4); go(-25, -6.4); go(-25, -45); const r = go(-25, -78, 8); return [r, town()]; }); say(!ok[0] && ok[1][1] > -72 && ok[1][1] < -60, `the river stops you: ${ok[1]}`);
  ok = await ev(() => { const r = go(-25, -60) && go(-63, -60) && go(-63, -85), t = town(); go(-63, -60); go(-25, -60); return [r, t]; }); say(ok[0], `the footbridge takes you over it: ${ok[1]}`);
  ok = await ev(() => { go(-25, -30); const r = go(-42, -30, 6); return [r, town()]; }); say(!ok[0] && ok[1][0] > -40, `a neighbor's wall stops you: ${ok[1]}`);
  // Round the corner to the next street.
  ok = await ev(() => { go(-25, -30, 2); return go(-25, -10) && go(-25, -6.4) && go(-10, -6.4) && go(-10, 6.4) && go(106.6, 6.4) && along('east-1', 6.375, 8, 60); }); await page.waitForTimeout(150);
  s = await page.locator('.time span').textContent(); say(ok && s === 'East Avenue', `down the avenue: ${s}`);
  await page.waitForFunction(() => drawn('elm-n5'), null, { timeout: 90000 });
  ok = await ev(() => { const r = along('east-1', 6.375, 60, 96) && go(84.5, 96.8) && go(84.5, 92); run(0.2); return [r, town()]; }); await page.waitForTimeout(150);
  s = await page.locator('.prompt').textContent().catch(() => ''); say(ok[0] && /Visit \w/.test(s), `onto a lot on Elm Street at ${ok[1]}: ${s}`);
  await page.keyboard.press('e'); await there();
  s = await ev(() => [game.hood.here.id, town(), Object.keys(game.lot.buildings[0].levels[0].walls).length, game.hood.on(game.hood.here).made]);
  say(s[0] === 'elm-n5' && Math.hypot(s[1][0] - ok[1][0], s[1][1] - ok[1][1]) < 0.7 && s[2] > 3 && s[3], `it opens where you stand: ${s.slice(0, 2).join(' ')}`);
  await page.waitForTimeout(300); say(await ev(async () => { const r = indexedDB.open('homes'); await new Promise((y) => (r.onsuccess = y)); const q = r.result.transaction('homes').objectStore('homes').getAllKeys(); await new Promise((y) => (q.onsuccess = y)); r.result.close(); return !q.result.some((k) => k.startsWith('draw:')); }), 'a lot you only visit is not stored');
  // Lots that stand askew, on streets that bend: arriving, standing still and walking on.
  for (const id of ['willow-6', 'riverside-3', 'riverside-8', 'crescent-7', 'court-3']) {
    await ev((id) => { const q = game.hood.plot(id); const f = game.frameAt; const [c, s] = [Math.cos(q.yaw), Math.sin(q.yaw)]; const [x, z] = [q.at[0] + 17 * c + 19 * s, q.at[1] - 17 * s + 19 * c]; const [a, b] = lot(x, z); game.player.place(a, b, -f.yaw + q.yaw, 1); }, id);
    await page.waitForFunction((id) => drawn(id), id, { timeout: 90000 }); await ev(() => run(0.3)); await page.waitForTimeout(150);
    const from = await ev(() => [town(), game.player.yaw + game.frameAt.yaw, game.engine.sunFrom.toArray()]); const says = await page.locator('.prompt').textContent().catch(() => '');
    await page.keyboard.press('e'); await there();
    s = await ev(([f]) => { const near = (a, b) => Math.abs(Math.sin((a - b) / 2)) < 0.02; const y = game.frameAt.yaw; const sun = game.engine.sunFrom; const at = town(); const yaw = near(game.player.yaw + y, f[1]); const way = game.lot.paths.flatMap((w) => w.points).filter((q) => q[1] > 21.8).sort((p, q) => q[0] - p[0])[0]; const to = (u, v) => { const q = game.frameAt; return go(q.x + u * Math.cos(q.yaw) + v * Math.sin(q.yaw), q.z - u * Math.sin(q.yaw) + v * Math.cos(q.yaw), 12); }; to(way[0], 19); const front = to(way[0], 27); return [game.hood.here.id, at, yaw, front, Math.hypot(sun.x, sun.z)]; }, [from]);
    say(/Visit/.test(says) && s[0] === id && Math.hypot(s[1][0] - from[0][0], s[1][1] - from[0][1]) < 0.7 && s[2] && s[3], `${says}: ${id} opens where you stand, facing the same way, and you can walk out to the street`);
  }
  // The map.
  await mode('Map'); await ev(() => run(1));
  say((await page.locator('.sign').count()) === 73, 'the map shows all 73 lots');
  await page.locator('.jumps button', { hasText: 'Main' }).click(); await ev(() => run(3)); await page.waitForTimeout(400);
  s = await ev(() => { const b = [...document.querySelectorAll('.sign:not(.sign-off), .sign-street:not(.sign-off)')].map((e) => e.getBoundingClientRect()); return [b.length, b.some((p, i) => b.some((q, j) => j > i && p.left < q.right && p.right > q.left && p.top < q.bottom && p.bottom > q.top)), document.querySelector('.jumps [aria-pressed=true]').textContent, [...document.querySelectorAll('.sign-street:not(.sign-off)')].map((e) => e.textContent)]; });
  say(s[0] > 5 && !s[1] && s[2] === 'Main' && s[3].includes('Main Street'), `flies to Main Street, ${s[0]} signs and none over another`);
  await page.waitForFunction(() => drawn('main-s3'), null, { timeout: 120000 }); await page.locator('.sign[data-plot=main-s3]').click(); await page.locator('.plot button', { hasText: 'Go there' }).click(); await there();
  s = await ev(() => [game.hood.here.id, town(), document.querySelector('.home strong').textContent]); say(s[0] === 'main-s3' && Math.abs(s[1][1] - 214) < 8, `Go there works two streets away: ${s.join(' ')}`);
  await mode('Map'); await page.locator('.jumps button', { hasText: 'Maple' }).click(); await ev(() => run(3)); await page.waitForTimeout(400);
  await page.locator('.sign[data-plot=s5]').click(); await page.locator('.plot button', { hasText: 'Surprise me' }).click();
  await page.waitForFunction(() => game.hood.plot('s5').home && drawn('s5'), null, { timeout: 60000 });
  s = await page.locator('.sign[data-plot=s5]').textContent(); say(true, `the empty lot now holds: ${s}`);
  await page.waitForTimeout(500);
  if (await page.locator('.plot').count()) await page.locator('.plot header button').click();
  const p = await ev(() => { run(0.1); const q = game.signs(innerWidth, innerHeight).n2; return [q[0], q[1] + 25]; });
  await page.mouse.click(p[0], p[1]); say((await page.locator('.plot h3').textContent()) === (await ev(() => game.hood.nameOf(game.hood.plot('n2')))), 'a tap on a house itself picks it too');
  await page.locator('.plot header button').click();
  await page.locator('.sign[data-plot=s5]').click(); await page.locator('.plot button', { hasText: 'Build here' }).click(); await there();
  say(await ev(() => game.building && game.hood.here.id === 's5'), 'Build here opens it in the editor');
  await page.locator('.dock button', { hasText: 'Finishes' }).click(); await page.locator('.side .tabs button', { hasText: 'Styles' }).click(); await page.locator('.looks button', { hasText: 'Midnight' }).click();
  await page.locator('button', { hasText: 'Use in the whole home' }).click(); await ev(() => run(0.2)); await page.waitForTimeout(1500);
  say(await ev(() => !game.hood.on(game.hood.here).made && game.editor.state.canUndo), 'a change makes it yours');
  const before = await ev(() => street().join());
  await open();
  s = await ev(() => [street().join(), game.hood.here.id, game.building]); say(s[0] === before && s[1] === 's5', 'after a reload the same street is there, with you at the same home');
  // Making room, and new neighbors.
  await mode('Map'); await page.locator('.sign[data-plot=n3]').click(); await page.locator('.plot button', { hasText: 'Put another home here' }).click(); await page.locator('.plot button', { hasText: 'Modern house' }).click();
  await page.waitForFunction(() => /Modern house/.test(document.querySelector('.sign[data-plot=n3]').textContent), null, { timeout: 60000 });
  say(true, 'another home stands where the cottage was'); await page.waitForTimeout(800);
  await page.locator('.home').click(); await page.locator('.homes .saved').first().waitFor({ timeout: 5000 }).catch(() => 0); say((await page.locator('.homes .saved', { hasText: 'The Cottage' }).count()) === 1, 'the cottage is safe in My homes');
  await page.locator('.homes .saved button', { hasText: 'The Cottage' }).first().click(); await page.waitForTimeout(400); await there();
  s = await ev(() => [street(), game.home.name, game.building]); say(s[1] === 'The Cottage' && s[0].includes('The Cottage') && s[2], `opening it gives it a place on the street again: ${s[0].join(', ')}`);
  await mode('Map'); if (await page.locator('.plot').count()) await page.locator('.plot header button').click();
  await ev(() => run(1)); const far = await ev(() => street('elm').join()); await page.locator('.town .fresh').click(); await page.waitForFunction(() => /New neighbors/.test(document.querySelector('.town .fresh')?.textContent), null, { timeout: 90000 });
  const own = await ev(() => game.hood.town.plots.filter((q) => game.hood.on(q) && !game.hood.on(q).made).map((q) => game.hood.on(q).name)); const next = await ev(() => street());
  say(own.includes('The Cottage') && own.length >= 2 && next.join() !== s[0].join() && !next.includes('-') && far === (await ev(() => street('elm').join())), `new neighbors, your own homes stay: ${next.join(', ')}`);
  await mode('Live'); say(await ev(() => !game.mapping && !game.building), 'and back to walking');
  s = await ev(() => { const g = game.engine.renderer.info.memory; return [g.geometries, g.textures]; }); console.log('memory', s.join(' geometries, '), 'textures');
  await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAILED', String(e.stack).slice(0, 600)); process.exit(1); });
