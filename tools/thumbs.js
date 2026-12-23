// Runs in the page kept open by tools/page.sh. Photographs catalog pieces for the Furnish panel.
// `ids` (set before this) picks which; pictures land in shots/ as t-<id>.png and k-<id>.png (light and black backdrop), then tools/thumbs.py packs them.
await page.setViewportSize({ width: 416, height: 312 });
await page.addStyleTag({ content: 'body *:not(:has(canvas)):not(canvas), .topbar, .card, .welcome { display: none !important }' });
await page.evaluate(async () => {
  const g = game, e = g.engine;
  for (const c of document.querySelectorAll('canvas, svg')) if (c !== e.renderer.domElement) c.style.setProperty('display', 'none', 'important');
  if (window.__studio) return;
  window.__studio = true; e.quality.bloom = false; e.buildPipeline();
  if (!g.building) g.build();
  g.building; g.fixedCamera = true;
  e.renderer.setAnimationLoop(null);
  e.renderer.setPixelRatio(1); e.resize();
  g.setHour?.(10.2);
  const { Color } = await import('/node_modules/three/build/three.webgpu.js').catch(() => ({}));
  for (const o of e.scene.children) if (!o.isLight) o.visible = false;
  const t = (await import('/src/engine/tsl.ts')).default;
  e.settleExposure(); console.log(e.exposure.value);
  const fixed = window.__exposure ?? 0.027; Object.defineProperty(e.exposure, 'value', { get: () => fixed, set() {} });
  window.__back = t.uniform(17); e.scene.backgroundNode = t.vec3(window.__back, window.__back, window.__back);
});
for (const id of ids) {
  await page.evaluate(async (id) => {
    const g = game, e = g.engine;
    const { ITEMS, middle } = await import('/src/catalog/items.ts');
    window.__last?.removeFromParent();
    const o = await g.furnishings.ghost({ item: id, position: [0, 0, 0], rotation: 0 });
    window.__last = o;
    if (ITEMS[id].fire) o.traverse((m) => { m.visible = true; });
    o.matrix.setPosition(0, 40, 0); o.updateMatrixWorld(true);
    const s = ITEMS[id];
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    o.traverse((m) => { if (!m.isMesh) return; m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld); ['x', 'y', 'z'].forEach((k, i) => { lo[i] = Math.min(lo[i], b.min[k]); hi[i] = Math.max(hi[i], b.max[k]); }); });
    const [x, y, z] = lo.map((v, i) => (v + hi[i]) / 2 - (i === 1 ? 40 : 0)), [w, h, d] = lo.map((v, i) => hi[i] - v);
    const c = e.camera; c.fov = 24; c.near = 0.05; c.far = 60; 
    const turn = s.mount === 'wall' ? 0.45 : w < d ? 0.95 : 0.6; const up = ['mirror', 'television', 'fridge'].includes(id) ? -0.1 : s.mount === 'ceiling' ? -0.12 : h < 0.05 ? 0.95 : 0.36;
    const dir = [Math.sin(turn) * Math.cos(up), Math.sin(up), Math.cos(turn) * Math.cos(up)];
    // Far enough back that every corner fits.
    const half = Math.tan((c.fov * Math.PI) / 360) * 0.9, asp = 4 / 3;
    const right = [Math.cos(turn), 0, -Math.sin(turn)], over = [-Math.sin(turn) * Math.sin(up), Math.cos(up), -Math.cos(turn) * Math.sin(up)];
    let far = 0; const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) { const p = [(i * w) / 2, (j * h) / 2, (k * d) / 2]; far = Math.max(far, dot(p, dir) + Math.max(Math.abs(dot(p, right)) / (half * asp), Math.abs(dot(p, over)) / half)); }
    c.position.set(x + dir[0] * far, 40 + y + dir[1] * far, z + dir[2] * far); c.lookAt(x, 40 + y, z); c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    e.lamps.refreshShadows(); e.sun.shadow.needsUpdate = true; e.render(0.016); e.sun.shadow.needsUpdate = true; e.render(0.016);
  }, id);
  await shot('t-' + id);
  await page.evaluate(() => { window.__back.value = 0; game.engine.render(0.016); });
  await shot('k-' + id);
  await page.evaluate(() => { window.__back.value = 17; });
}
return ids.length;
