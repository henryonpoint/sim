// Photographs the ready-made rooms for the Rooms panel, as little dollhouses. Needs the dev server.
// usage: node tools/rooms.cjs [id …]   Writes public/assets/thumbs/room-<id>.webp
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 864, height: 648 } })).newPage();
  p.on('pageerror', (e) => console.log('PAGE', String(e.stack).slice(0, 400)));
  await p.goto('http://localhost:5173/sim/?q=medium&webgl&fast&dark&h=11&debug&template=empty&build');
  await p.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 280000 });
  const all = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/content/rooms.json'), 'utf8'));
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : all.map((r) => r.id);
  await p.evaluate(() => { const g = game, r = g.engine.renderer; r.setAnimationLoop(null); g.clock.speed = 0; g.updateFilm = () => {};
    window.drawn = async () => { const x = r.backend.gl; const px = new Uint8Array(4), was = x.getParameter(x.READ_FRAMEBUFFER_BINDING); x.bindFramebuffer(x.READ_FRAMEBUFFER, null); x.readPixels(0, 0, 1, 1, x.RGBA, x.UNSIGNED_BYTE, px); x.bindFramebuffer(x.READ_FRAMEBUFFER, was); await new Promise((k) => setTimeout(k, 0)); };
    let t = 1e6; window.step = async (n) => { for (let i = 0; i < n; i++) { r._nodes.nodeFrame.update(); r.info.frame = r._nodes.nodeFrame.frameId; for (const m of g.engine.ambient.rooms) { m.pending = 0; m.blend = m.target; } g.frame((t += 30)); await drawn(); } }; });
  for (const id of ids) {
    const url = await p.evaluate(async ([id, size]) => {
      const g = game, e = g.editor, r = g.engine.renderer;
      while (e.history.canUndo) e.undo();
      r.setSize(64, 48, false);
      e.setPreset(id); e.hand.at = [0, 0]; e.hand.into = null; e.hand.why = null; e.placeHand(false);
      // The two near sides come down so you can look in.
      e.edit('open up', (l) => { for (const w of Object.values(l.walls)) { const [a, c] = [l.nodes[w.a], l.nodes[w.b]]; const near = (a[1] === c[1] && a[1] > 0) || (a[0] === c[0] && a[0] > 0); if (near && w.type === 'exterior') { w.openings = []; w.height = 0.14; } } for (const [k, o] of Object.entries(l.objects)) if (o.position[1] > 0.9 && o.position[1] < 2.2 && (o.position[0] > size[0] / 2 - 0.2 || o.position[2] > size[1] / 2 - 0.2)) delete l.objects[k]; });
      e.state.set({ picked: null, note: '' });
      await new Promise((k) => setTimeout(k, 2500));
      Object.assign(e.cam, { lean: 0.86, wantLean: 0.86, yaw: 0.62, wantYaw: 0.62, span: Math.max(size[0] * 0.98, size[1] * 1.12) + 1.7 }); e.cam.target.set(-0.35, 0, -0.35);
      await step(4);
      for (let k = 0; k < 60; k++) { g.engine.ambient.step(g.engine.rough, 32, 10, g.engine.camera.position); await drawn(); }
      r.setPixelRatio(1); r.setSize(864, 648, false); g.engine.camera.aspect = 4 / 3; g.engine.camera.updateProjectionMatrix();
      await step(6); await g.engine.measure(); g.engine.settleExposure(); await step(3);
      const o = document.createElement('canvas'); o.width = 324; o.height = 243; const x = o.getContext('2d'); x.imageSmoothingQuality = 'high';
      r._nodes.nodeFrame.update(); r.info.frame = r._nodes.nodeFrame.frameId; g.frame(performance.now() + 2e6); x.drawImage(r.domElement, 0, 0, 324, 243); return o.toDataURL('image/webp', 0.86);
    }, [id, all.find((r) => r.id === id).size]);
    fs.writeFileSync(path.join(__dirname, `../public/assets/thumbs/room-${id}.webp`), Buffer.from(url.split(',')[1], 'base64')); console.log(id, Buffer.from(url.split(',')[1], 'base64').length);
  }
  await b.close();
})().catch((e) => { console.log('FAILED', e.message); process.exit(1); });
