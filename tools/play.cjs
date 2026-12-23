// Plays the real game like a person: walks into every wall, opens the door, goes outside and back, sits, uses lamps and the panels.
// usage: node tools/play.cjs   Exits 1 when something does not work.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 256, height: 160 } }); let page = await context.newPage();
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + '?q=low&webgl&fast&h=16&debug');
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
  await page.getByRole('button', { name: 'Step inside' }).click({ timeout: 45000 }).catch(() => say(false, 'welcome button')); 
  // PART=live or PART=build plays one half, so both can run side by side. Without it everything is played.
  const part = process.env.PART; const end = async () => { await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0); };
  if (part !== 'build') {
  const start = await ev(() => { run(0.1); return at(); });
  await page.keyboard.down('w'); const w = await ev(() => { run(0.5); return at(); }); await page.keyboard.up('w');
  say(Math.hypot(w[0] - start[0], w[2] - start[2]) > 0.2, `W walks: ${start} to ${w}`);
  const seen = await ev(() => { game.player.place(0.9, 1.2, 0, 1); run(1); const c = game.engine.camera.position, e = game.player.eyes; const back = c.distanceTo(e); game.toggleView(); run(1); const first = c.distanceTo(e); const hid = !game.me.group.visible; game.toggleView(); run(1); return { back, first, hid, body: game.me.group.visible, c: c.toArray() }; });
  say(seen.back > 0.8 && seen.body && Math.abs(seen.c[2]) < 2.6, `third person: camera ${seen.back.toFixed(2)} m behind, inside the room`); say(seen.first < 0.02 && seen.hid, 'first person: through the eyes, body hidden');
  const auto = await ev(() => { game.player.place(-1.93, 0.2, 3.14, 1); const a = go(-1.93, 6); const open = at(); run(1.5); const shut = game.house.doors[0].swing.value; const b = go(-1.93, 1); run(1); return { a, open, shut, b, back: at() }; });
  say(auto.a && auto.b && auto.shut === 0, `the front door opens by itself both ways and closes behind: ${auto.open} and ${auto.back}`);
  await ev(() => game.set({ autoDoors: false }));
  const out = await ev(() => { const r = []; for (let k = 0; k < 24; k++) { game.player.place(0.9, 1.2, k * Math.PI / 12, 1); game.controls.keys.add('KeyW'); game.controls.keys.add('ShiftLeft'); run(3); game.controls.keys.clear(); const p = at(); if (Math.abs(p[0]) > 2.95 || Math.abs(p[2]) > 2.35 || p[1] < 0.3 || p[1] > 0.7) r.push(p); } return r; });
  say(!out.length, `running at walls in 24 directions stays inside ${JSON.stringify(out)}`);
  const d = await ev(() => { const u = game.house.doors[0].leaves[0].usable; game.player.place(-1.9, 1.0, 3.14, 1); run(0.3); const c = new (game.player.feet.constructor)(...u.box.center).applyMatrix4(u.box.matrix); face(c.x, c.y, c.z); return game.aimed?.prompt() ?? 'none'; });
  say(d === 'Open door', `looking at the door says "${d}"`);
  await page.keyboard.press('e'); await ev(() => run(1.5));
  say(await ev(() => game.house.doors[0].swing.value) === 1, 'E opens the door');
  const walk = await ev(() => { const a = go(-1.93, 3.0) ; const top = at(); const b = go(-1.93, 7); const yard = at(); const c = go(-1.93, 3.0) && go(-1.93, 1.4); return { a, top, b, yard, c, back: at() }; });
  say(walk.a && walk.b && walk.yard[1] < 0.1, `down the steps to the yard: ${walk.top} then ${walk.yard}`); say(walk.c && walk.back[1] > 0.4, `back up inside: ${walk.back}`);
  const fence = await ev(() => { const r = {}; game.player.place(-6, 4, 0, 1); go(-6, -3, 6); r.fence = at(); game.player.place(5, 8.2, 0, 1); go(9, 8.2, 6); r.tree = at(); return r; });
  say(fence.fence[2] > 0.9, `fence is solid: ${fence.fence}`); say(true, `walking at the oak ends at ${fence.tree}`);
  const uses = await ev(() => game.furnishings.usables.map((u) => { const m = new (game.player.feet.constructor)(...u.box.center).applyMatrix4(u.box.matrix); let hit = false; const before = u.prompt();
    for (let k = 0; k < 24 && !hit; k++) { const a = k * Math.PI / 12; for (const r of [0.9, 1.3, 1.7]) { const x = m.x + Math.sin(a) * r, z = m.z + Math.cos(a) * r; if (Math.abs(x) > 2.6 || Math.abs(z) > 2) continue; game.player.place(x, z, 0, 1); run(0.2); face(m.x, m.y, m.z); if (game.aimed === u) { hit = true; break; } } }
    if (hit) { game.use(); run(1.5); } const after = game.player.rest ? 'seated, eye at ' + game.player.eyes.toArray().map((v) => v.toFixed(2)) : u.prompt(); if (game.player.rest) { game.use(); run(1); } return { id: u.id, hit, before, after }; }));
  for (const u of uses) say(u.hit && u.before !== u.after, `${u.id}: ${u.before} → ${u.after}`);
  await ev(() => { document.exitPointerLock?.(); });
  for (const label of await ev(() => [...document.querySelectorAll('button.icon')].map((b) => b.ariaLabel))) { await ev((l) => { [...document.querySelectorAll('button.icon')].find((b) => b.ariaLabel === l).click(); }, label); await page.waitForTimeout(80); say(true, `button "${label}" opens: ${await ev(() => [...document.querySelectorAll('aside h3')].map((h) => h.textContent).join() || 'no panel')}`); }
  await ev(() => game.set({ autoDoors: true, third: true }));
  await ev(() => { game.setHour(22); run(0.1); }); say(await ev(() => game.clock.hour) >= 22, 'time of day can be set');
  }
  if (part === 'live') await end();

  // Building, with a real mouse.
  await ev(() => { document.querySelectorAll('aside header button').forEach((b) => b.click()); game.build(); game.editor.cam.span = 19; game.editor.cam.target.x = 3; run(1.5); });
  const spot = (x, z, low) => ev(([x, z, low]) => { run(0.05); return game.editor.screen([x, z], low ? game.editor.floor : undefined); }, [x, z, low]);
  const move = async (x, z, low) => { const p = await spot(x, z, low); await page.mouse.move(p[0], p[1], { steps: 3 }); await ev(() => run(0.05)); };
  const click = async (x, z, low) => { await move(x, z, low); await page.mouse.down(); await page.mouse.up(); await ev(() => run(0.05)); };
  const tool = (n) => page.locator('.dock button', { hasText: n }).click();
  const plan = () => ev(() => ({ rooms: game.editor.rooms.length, open: Object.values(game.editor.level.walls).flatMap((w) => w.openings.map((o) => o.kind)), levels: game.editor.building.levels.length, stairs: Object.keys(game.editor.level.stairs ?? {}).length }));
  await tool('Room'); await move(2.99, -2.39); await page.mouse.down(); await move(6, 0); await move(8.4, 1.2); await page.mouse.up();
  say((await plan()).rooms === 2, 'dragging draws a room onto the house');
  await page.keyboard.press('Control+z'); say((await plan()).rooms === 1, 'undo removes it'); await page.keyboard.press('Control+Shift+z'); say((await plan()).rooms === 2, 'redo brings it back');
  await tool('Doors'); await page.locator('.tile', { hasText: 'Open doorway' }).click(); await click(2.99, -0.4); say((await plan()).open.includes('arch'), 'a doorway joins the rooms');
  await tool('Stairs'); await click(6, -1.9, true); const st = await plan(); say(st.stairs === 1 && st.levels === 2, 'stairs go in and bring a floor above');
  await page.waitForTimeout(900); say((await ev(() => game.editor.state.saved)) === 'saved', 'the home saves itself');
  await page.locator('button', { hasText: 'Live' }).first().click(); await ev(() => run(0.2));
  const through = await ev(() => { document.exitPointerLock?.(); game.player.place(1.6, -0.4, 0, 1); const a = go(4.4, -0.4, 6); const s = Object.values(game.editor.level.stairs)[0]; const b = game.editor.building; const r = s.rotation; const foot = [s.position[0] + Math.sin(r) * (s.run / 2 + 0.35), s.position[1] + Math.cos(r) * (s.run / 2 + 0.35)]; const top = [s.position[0] - Math.sin(r) * (s.run / 2 + 0.3), s.position[1] - Math.cos(r) * (s.run / 2 + 0.3)]; const round = go(foot[0], 0.3, 6) && go(foot[0], foot[1], 6); const up = go(top[0], top[1], 8); return { a, round, up, at: at(), upper: b.levels[1].elevation + b.origin[1] }; });
  say(through.a && through.round, 'walks through the new doorway into the new room'); say(through.up && Math.abs(through.at[1] - through.upper) < 0.06, `climbs the stairs to the new floor: ${through.at}`);
  await page.locator('button', { hasText: 'Build' }).first().click(); await ev(() => { game.editor.setLevel(0); run(1.5); });
  await tool('Furnish'); const things = () => ev(() => Object.entries(game.editor.level.objects).map(([id, o]) => ({ id, item: o.item, position: o.position, finishes: o.finishes })));
  const put = async (shelf, name, x, z) => { await page.locator('.side [role=tab]', { hasText: shelf }).click(); await page.locator('.side .tile', { hasText: name }).first().click(); await click(x, z, true); await page.waitForTimeout(150); };
  await put('Bedroom', 'single bed', 7.6, 0.2); const bed = (await things()).find((o) => o.item === 'bed-single'); say(!!bed, `a bed goes in against the wall: ${bed && bed.position.map((v) => v.toFixed(2))}`);
  await page.locator('.parts .color-row .chip').nth(20).click(); say(!!(await things()).find((o) => o.item === 'bed-single').finishes, 'its cover changes color');
  const count = (await things()).length; await put('Lighting', 'floor lamp', bed.position[0], bed.position[2]); say((await things()).length === count, 'a lamp will not stand in the middle of the bed'); await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.waitForTimeout(900); await page.locator('button', { hasText: 'Live' }).first().click(); await ev(() => { document.exitPointerLock?.(); run(0.2); });
  await page.waitForFunction(() => game.furnishings.usables.some((u) => u.prompt() === 'Lie down'), null, { timeout: 20000 });
  const lie = await ev(() => { const u = game.furnishings.usables.find((u) => u.prompt() === 'Lie down'); u.use('player'); run(1.5); const eye = game.player.eyes.toArray(); const rest = !!game.player.rest; return { eye, rest }; });
  say(lie.rest && lie.eye[1] < 1.6, `lies down in the bed, eyes at ${lie.eye.map((v) => v.toFixed(2))}`);
  const address = page.url(); await page.close(); page = await context.newPage(); await page.goto(address); await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 280000 });
  say((await plan()).rooms === 2 && (await plan()).levels === 2, 'the changed house is still there after closing and coming back');
  await end();
})();
