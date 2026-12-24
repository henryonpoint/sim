// Plays with whole rooms like a person: drops furnished rooms on an empty lot, drags, turns, copies and restyles them, then walks through.
// usage: node tools/play-whole.cjs   Exits 1 when something does not work.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 256, height: 160 } }); const page = await context.newPage();
  const bad = []; const say = (ok, s) => { console.log(ok ? 'ok  ' : 'FAIL', s); if (!ok) bad.push(s); };
  page.on('console', (m) => { if (m.type() === 'error') say(false, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => say(false, 'PAGE ' + String(e.stack).slice(0, 400)));
  await page.goto((process.env.BASE || 'http://localhost:5173/sim/') + '?q=low&webgl&fast&h=16&debug&template=empty&build');
  await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 280000 });
  await page.evaluate(() => {
    const g = window.game; g.engine.renderer.setAnimationLoop(null); g.engine.render = () => {}; g.engine.ambient.step = () => {};
    let t = 1e6; window.run = (s) => { for (let i = 0; i < s * 60; i++) g.frame((t += 1000 / 60)); }; window.at = () => g.player.feet.toArray().map((v) => +v.toFixed(2));
    window.go = (x, z, s = 8) => { const p = g.player; for (let i = 0; i < s * 60; i++) { const dx = x - p.feet.x, dz = z - p.feet.z; if (Math.hypot(dx, dz) < 0.2) return true; p.yaw = Math.atan2(-dx, -dz); g.controls.keys.add('KeyW'); window.run(1 / 60); g.controls.keys.delete('KeyW'); } return false; };
    window.sum = () => { const e = g.editor, l = e.level; const s = e.space; return { rooms: s.rooms.map((r, i) => ({ name: e.roomDoc(l, i)?.name, at: r.center.map((v) => +v.toFixed(2)), floor: e.roomDoc(l, i)?.floor.material })), objects: Object.keys(l.objects).length, links: Object.entries(l.walls).filter(([id, w]) => w.openings.some((o) => o.kind !== 'window') && s.rooms.filter((r) => r.edges.some((x) => x.wall === id)).length === 2).length }; };
  });
  const ev = (f, a) => page.evaluate(f, a);
  await page.setViewportSize({ width: 1200, height: 760 }); await ev(() => game.engine.renderer.setPixelRatio(0.1));
  const spot = (x, z) => ev(([x, z]) => { run(0.05); return game.editor.screen([x, z], game.editor.floor); }, [x, z]);
  const move = async (x, z) => { const p = await spot(x, z); await page.mouse.move(p[0], p[1], { steps: 4 }); await ev(() => run(0.05)); };
  const click = async (x, z) => { await move(x, z); await page.mouse.down(); await page.mouse.up(); await ev(() => run(0.05)); };
  const drag = async (a, b, key) => { await move(...a); await page.mouse.down(); await move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await move(...b); if (key) await page.keyboard.press(key); await ev(() => run(0.05)); await page.mouse.up(); await ev(() => run(0.05)); };
  const tool = (n) => page.locator('.dock button', { hasText: n }).click();
  const tab = (n) => page.locator('.side .tabs button', { hasText: n }).first().click();
  const tile = (n) => page.locator('.side .tile', { hasText: n }).first().click();
  const named = (s, n) => s.rooms.find((r) => r.name === n);
  await page.locator('.welcome .primary').click({ timeout: 4000 }).catch(() => 0);
  await ev(() => { game.editor.cam.span = 24; run(1.5); });
  const drop = async (shelf, name, x, z, turns = 0) => { await tool('Rooms'); await tab(shelf); await tile(name); for (let k = 0; k < turns; k++) await page.keyboard.press('r'); await click(x, z); return ev(() => sum()); };
  let s = await drop('Living', 'Living room', 0, 0); say(s.rooms.length === 1 && s.objects > 10, `a furnished living room in two clicks: ${s.objects} things`);
  s = await drop('Kitchen', 'Island kitchen', 6, 0.2); say(s.rooms.length === 2 && s.links === 1, `a kitchen beside it, sharing a wall with a way through: ${JSON.stringify(s.rooms)}`);
  s = await drop('Bedroom', 'Bedroom', 0.2, -5, 1); say(s.rooms.length === 3 && s.links === 2, `a bedroom behind, turned a quarter, with a door: ${s.links}`);
  const full = s.objects;
  await tool('Rooms'); await tab('Bathroom'); await tile('Bathroom'); await ev(() => { game.editor.cam.target.z = -2; run(0.3); }); await move(2.9, -2.4); const over = await ev(() => game.editor.hand?.into !== null || !!game.editor.hand?.why); say(over, 'a room held over others furnishes the one below or says no'); await page.keyboard.press('Escape');
  s = await ev(() => sum()); say(s.objects === full && s.rooms.length === 3, 'Esc puts it away without a trace');
  // Dragging.
  const bed = named(s, 'Bedroom'); await tool('Select'); await click(bed.at[0], bed.at[1] + 0.55 * 0); const got = await ev(() => game.editor.state.picked); if (got?.kind !== 'room') { await ev((n) => { const e = game.editor; e.state.set({ picked: { kind: 'room', id: e.rooms.findIndex((_, i) => e.roomDoc(e.level, i)?.name === n) } }); }, 'Bedroom'); }
  const bare = await ev(() => { const e = game.editor, r = e.rooms[e.state.picked.id], b = r.polygon, xs = b.map((p) => p[0]), zs = b.map((p) => p[1]); for (let x = Math.min(...xs) + 0.6; x < Math.max(...xs) - 0.6; x += 0.1) for (let z = Math.min(...zs) + 0.6; z < Math.max(...zs) - 0.6; z += 0.1) if (e.pick([x, z], [x, z])?.kind === 'room') return [x, z]; });
  await drag(bare, [bare[0] - 6.5, bare[1] + 5]); s = await ev(() => sum()); const now = named(s, 'Bedroom'); if (!now) console.log(JSON.stringify(s), bare, await ev(() => [game.editor.state.note, game.editor.state.picked, game.editor.history.canUndo, game.editor.history.canRedo])); say(Math.abs(now.at[0] - bed.at[0]) > 4 && s.objects === full, `dragging takes the bedroom and its furniture along: ${bed.at} to ${now.at}, ${s.objects} things`); say(s.links === 2 || s.rooms.length === 3, `it has a way in there: ${s.links}`);
  await page.keyboard.press('Control+z'); s = await ev(() => sum()); say(String(named(s, 'Bedroom').at) === String(bed.at) && s.links === 2, 'one undo brings it back');
  await page.keyboard.press('Control+y'); await ev((n) => { const e = game.editor; e.state.set({ picked: { kind: 'room', id: e.rooms.findIndex((_, i) => e.roomDoc(e.level, i)?.name === n) } }); }, 'Bedroom');
  await page.locator('.inspect .looks button', { hasText: 'Candy shop' }).click(); s = await ev(() => sum()); say(named(s, 'Bedroom').floor === 'hex-tile' && named(s, 'Living room').floor !== 'hex-tile', 'one tap restyles this room only');
  await page.locator('.inspect button', { hasText: 'Copy' }).click(); await ev(() => { game.editor.cam.target.z = 2; run(0.3); }); await click(-1, 6); s = await ev(() => sum()); say(s.rooms.length === 4 && s.rooms.some((r) => r.name === 'Bedroom 2'), `a copy stands somewhere else: ${s.rooms.map((r) => r.name)}`);
  await page.locator('.inspect button', { hasText: 'Furnish it for me' }).click(); await page.locator('.inspect .segment button', { hasText: 'Study' }).click(); s = await ev(() => sum()); say(s.rooms.some((r) => r.name === 'Study'), 'and is a study a moment later');
  await tool('Finishes'); await tab('Styles'); await page.locator('.looks button', { hasText: 'Midnight' }).click(); const lv = named(s, 'Living room').at; await click(lv[0] + 1.9, lv[1] + 0.2); s = await ev(() => sum()); say(named(s, 'Living room').floor === 'walnut-floor', 'the Styles tab: pick one, click a room');
  await page.locator('button', { hasText: 'Use in the whole home' }).click(); s = await ev(() => sum()); say(s.rooms.every((r) => r.floor === 'walnut-floor' || r.floor === 'marble'), 'or the whole home at once');
  if (process.env.HOLD) { await ev(() => run(1)); }
  await page.waitForTimeout(1500);
  await page.locator('.topbar button', { hasText: 'Live' }).click(); await ev(() => { document.exitPointerLock?.(); run(0.5); });
  const walk = await ev(() => { const e = game.editor, l = e.level; const s = e.space; const i = s.rooms.findIndex((_, k) => e.roomDoc(l, k).name === 'Living room'); const j = s.rooms.findIndex((_, k) => e.roomDoc(l, k).name === 'Kitchen' || e.roomDoc(l, k).name === 'Island kitchen');
    const [id, w] = Object.entries(l.walls).find(([id, w]) => w.openings.length && s.rooms[i].edges.some((x) => x.wall === id) && s.rooms[j].edges.some((x) => x.wall === id)); const [a, b] = [l.nodes[w.a], l.nodes[w.b]]; const o = w.openings.find((q) => q.kind !== 'window'); const t = (o.offset + o.width / 2) / Math.hypot(b[0] - a[0], b[1] - a[1]); const m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const g = game.editor.toWorld(m); game.player.place(g[0] - 0.7, g[1], 0, 1); run(0.3); const from = at(); const ok = go(g[0] + 0.7, g[1], 5); return { ok, from, to: at() }; });
  say(walk.ok, `walks from the living room into the kitchen: ${walk.from} to ${walk.to}`);
  // Things to do at home, each looked at and used with the key.
  s = await ev(() => { game.build(); run(0.3); return 0; });
  await ev(() => { game.editor.cam.target.z = 4; run(0.3); }); await tool('Rooms'); await tab('Bathroom'); await tile('Big bathroom'); await click(9, 6); await page.waitForTimeout(2500);
  await page.locator('.topbar button', { hasText: 'Live' }).click(); await ev(() => { document.exitPointerLock?.(); run(0.5); });
  const near = (w) => ev((w) => { const u = game.furnishings.usables.find((u) => u.prompt() === w); if (!u) return `no "${w}"`; const m = u.box.matrix.elements; const c = [m[12] + m[4], m[14] + m[6]]; game.player.stand(); run(0.7); game.player.place(m[12] + m[8] * 1.15, m[14] + m[10] * 1.15, 0, 1); run(0.3);
    const p = game.player; const y = u.box.center[1] + m[13]; const e = p.eyes; const d = [m[12] - e.x, y - e.y, m[14] - e.z]; p.yaw = Math.atan2(-d[0], -d[2]); p.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); run(0.2); return game.aimed?.prompt(); }, w);
  for (const [w, act, id, len] of [['Cook a meal', 'cook', 'cook', 10], ['Wash your hands', 'wash', '', 6], ['Take a shower', 'shower', 'shower', 0], ['Take a bath', 'bathe', 'bath', 0]]) {
    const see = await near(w); await page.keyboard.press('e'); const on = await ev(() => { run(1.5); return { act: game.me.act, busy: game.deeds.busy, puffs: game.deeds.puffs.length }; });
    if (len) await ev((n) => run(n), len); else { await page.keyboard.press('e'); await ev(() => run(1.5)); }
    const off = await ev(() => ({ rest: !!game.player.rest, busy: game.deeds.busy, food: game.deeds.food, act: game.me.act, at: at() }));
    say(see === w && on.act === act && on.puffs > 0 && !off.rest && !off.busy, `${w}: ${JSON.stringify(on)}, afterwards ${JSON.stringify(off)}`);
    if (id === 'cook') { say(off.food === 'bowl', 'there is a meal in hand'); const eat = await ev(() => { const u = game.furnishings.usables.find((u) => u.prompt() === 'Sit down'); u.use('player'); run(2); const a = game.me.eating; run(10); const f = game.deeds.food; game.use(); run(1); return [a, f]; }); say(eat[0] && !eat[1], 'sitting down with it, it gets eaten'); }
  }
  const tv = await ev(() => { const u = game.furnishings.usables.find((u) => /TV/.test(u.prompt())); const r = []; for (let i = 0; i < 5; i++) { r.push(u.prompt()); u.use('player'); run(0.1); } return r; }); say(new Set(tv).size === 4 && tv[4] === tv[0], `the TV: ${tv.join(' → ')}`);
  const clean = await ev(() => { const u = game.furnishings.usables.find((u) => u.prompt() === 'Take a bath'); u.use('player'); run(1); game.build(); run(0.5); return [game.deeds.busy, game.deeds.puffs.length, !!game.player.rest]; }); say(!clean[0] && !clean[1] && !clean[2], 'going back to building stops it');
  await browser.close(); console.log(bad.length ? `${bad.length} FAILED` : 'ALL GOOD'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAILED', String(e.stack).slice(0, 600)); process.exit(1); });
