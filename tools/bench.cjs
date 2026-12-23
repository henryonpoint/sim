// Measures what a frame costs while walking through a home: script time, draw calls, triangles and drawing time.
// usage: node tools/bench.cjs villa medium ['&webgpu']   Drawing is in software, so times only compare one version with another.
const { chromium } = require('playwright');
const [home = 'villa', q = 'medium', more = '&webgl'] = process.argv.slice(2);
const SPOTS = {
  villa: [['front yard', 0, 14, 0, 1.2], ['living', -3.4, 2.2, 0.8, 1.2], ['garden', 2, -12, 3.1, 1.2]],
  modern: [['front yard', 2, 13, 0, 1.2], ['living', -4, 3.4, 0.6, 1.2], ['garden', -3, -17, 3.1, 1.2]],
  cottage: [['front yard', 0, 12, 0, 1.2], ['living', 0.9, 1.2, 0.5, 1.2]],
};
(async () => {
  const t0 = Date.now();
  const browser = await chromium.launch({ args: ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu'] });
  const page = await (await browser.newContext({ viewport: { width: 160, height: 100 } })).newPage();
  page.on('console', (m) => { if (m.text().startsWith('row')) console.log(m.text(), `${((Date.now() - t0) / 1000).toFixed(0)} s`); if (m.type() === 'error') console.log('ERR', m.text().slice(0, 200)); });
  page.on('pageerror', (e) => console.log('PAGE', String(e.stack).slice(0, 300)));
  await page.addInitScript(() => {
    window.steps = () => performance.getEntriesByType('mark').map((m) => `${(m.startTime / 1000).toFixed(1)} ${m.name}`).join(' | ');
    window.gl = { calls: 0, tris: 0 };
    const P = WebGL2RenderingContext.prototype;
    for (const [n, c, k] of [['drawElements', 1, 0], ['drawArrays', 2, 0], ['drawElementsInstanced', 1, 4], ['drawArraysInstanced', 2, 3]]) { const f = P[n]; P[n] = function (...a) { window.gl.calls++; window.gl.tris += (a[c] / 3) * (k ? a[k] : 1); window.gl.ctx = this; return f.apply(this, a); }; }
  });
  await page.goto(`${process.env.BASE || 'http://localhost:5173/sim/'}?q=${q}&fast&dark&h=16&debug&template=${home}${more}`);
  await page.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 280000 }).catch(async (e) => { console.log(await page.evaluate(() => window.steps())); throw e; });
  const load = Date.now() - t0;
  const cdp = await page.context().newCDPSession(page);
  if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
  const rows = await page.evaluate(async (spots) => {
    const g = window.game; const r = g.engine.renderer; r.setAnimationLoop(null); g.play();
    let t = 1e6; const run = (n, walk) => { for (let i = 0; i < n; i++) { if (walk) g.player.yaw += 0.01; r._nodes.nodeFrame.update(); r.info.frame = r._nodes.nodeFrame.frameId; g.frame((t += 1000 / 60)); } };
    const px = (v) => { r.setPixelRatio(1); r.setSize(Math.round(800 * v), Math.round(500 * v), false); };
    const done = async () => { const c = window.gl.ctx; if (c) { const b = new Uint8Array(4); const was = c.getParameter(c.READ_FRAMEBUFFER_BINDING); c.bindFramebuffer(c.READ_FRAMEBUFFER, null); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, b); c.bindFramebuffer(c.READ_FRAMEBUFFER, was); await new Promise((k) => setTimeout(k)); } else await r.backend.device.queue.onSubmittedWorkDone(); };
    const out = [];
    for (const [name, x, z, yaw, y] of spots) {
      px(0.05); g.player.place(x, z, yaw, y); for (let i = 0; i < 12; i++) { run(1, true); if (i % 4 === 0) await done(); }
      // Light that is still being measured would blur the numbers.
      for (const m of g.engine.ambient.rooms) { m.pending = 0; m.blend = m.target; }
      await done(); await new Promise((k) => setTimeout(k, 50));
      window.gl.calls = window.gl.tris = 0; let js = [];
      for (let i = 0; i < 18; i++) { const a = performance.now(); run(1, true); js.push(performance.now() - a); if (i % 3 === 2) await done(); }
      js.sort((a, b) => a - b);
      const [calls, tris] = [window.gl.calls / 18, window.gl.tris / 18];
      px(1); run(1, true); await done();
      const a = performance.now(); run(6, true); await done(); const draw = (performance.now() - a) / 6;
      console.info('row', name, js[9].toFixed(1), Math.round(calls), Math.round(tris / 1000), Math.round(draw)); out.push({ name, js: +js[9].toFixed(2), worst: +js[17].toFixed(1), calls: Math.round(calls), kTris: Math.round(tris / 1000), draw: Math.round(draw) });
    }
    return out;
  }, process.env.WHAT ? [] : SPOTS[home]);
  if (process.env.PROFILE) {
    const { profile } = await cdp.send('Profiler.stop'); const self = new Map(); const dt = profile.timeDeltas; const by = new Map(profile.nodes.map((n) => [n.id, n])); let all = 0;
    profile.samples.forEach((s, i) => { const n = by.get(s); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) || 0) + dt[i]); all += dt[i]; });
    console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([k, v]) => `${((v / all) * 100).toFixed(1)}% ${k}`).join('\n'));
  }
  console.log(`${home} ${q}${more}, loaded in ${(load / 1000).toFixed(1)} s`);
  console.table(rows);
  if (process.env.STEPS) console.log(await page.evaluate(() => window.steps()));
  // WHAT=1: every kind of thing drawn in one frame at each spot, heaviest first.
  if (process.env.WHAT) console.log(await page.evaluate((spots) => {
    const g = window.game; const r = g.engine.renderer; const b = r.backend; const draw = b.draw; let bag = {}; let text = '';
    const step = () => { r._nodes.nodeFrame.update(); r.info.frame = r._nodes.nodeFrame.frameId; g.frame(performance.now()); };
    b.draw = function (o, i) { const n = o.getDrawParameters(); const m = o.object; let p = m; while (p.parent && p.parent !== g.engine.scene) p = p.parent; const k = `${o.material.name || o.material.type.replace('NodeMaterial', '')} | ${m.isSkinnedMesh ? 'person' : p.isGroup ? (p.children.length > 20 ? 'level' : 'group') : 'scene'}${m.isInstancedMesh ? ' many' : ''} | ${o.context.sampleCount}x`; const e = bag[k] ??= [0, 0]; e[0]++; e[1] += n ? (n.vertexCount / 3) * n.instanceCount : 0; return draw.call(this, o, i); };
    for (const [name, x, z, yaw, y] of spots) { g.player.place(x, z, yaw, y); for (let i = 0; i < 8; i++) step(); bag = {}; step(); const l = Object.entries(bag).sort((a, b) => b[1][1] - a[1][1]); text += `\n${name}: ${l.reduce((n, e) => n + e[1][0], 0)} draws, ${Math.round(l.reduce((n, e) => n + e[1][1], 0) / 1000)}k\n` + l.slice(0, 26).map(([k, v]) => `  ${Math.round(v[1] / 1000)}k in ${v[0]}  ${k}`).join('\n'); }
    return text; }, SPOTS[home]));
  await browser.close();
})();
