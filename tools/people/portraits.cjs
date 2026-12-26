// Little pictures of every face and outfit for the "You" panel. Needs the dev server: BASE=http://localhost:5190 node portraits.cjs
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage({ viewport: { width: 144, height: 144 } });
  await p.goto(`${process.env.BASE ?? 'http://localhost:5190'}/tools/people/view.html?plain`); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  const n = await p.evaluate(() => window.count); const shots = [];
  for (const o of [{ from: [0, 1.5, -3.6], to: [0, 1.46, 0], fov: 11.5 }, { from: [0, 0.66, -5], to: [0, 0.57, 0], fov: 13.5 }]) for (let i = 0; i < n; i++) { await p.evaluate(([i, o]) => window.show({ only: [i], yaw: o.fov < 12 ? 0.25 : 0.3, time: 0, bare: true, ...o }), [i, o]); shots.push((await p.screenshot({ type: 'png' })).toString('base64')); }
  const url = await p.evaluate(async ([shots]) => { const c = document.createElement('canvas'); c.width = 144 * 8; c.height = 144 * Math.ceil(shots.length / 8); const x = c.getContext('2d'); for (const [i, s] of shots.entries()) { const m = new Image(); m.src = `data:image/png;base64,${s}`; await m.decode(); x.drawImage(m, (i % 8) * 144, Math.floor(i / 8) * 144); } return c.toDataURL('image/webp', 0.86); }, [shots]);
  const to = path.join(__dirname, '../../public/assets/portraits.webp'); fs.writeFileSync(to, Buffer.from(url.split(',')[1], 'base64')); console.log(shots.length, (fs.statSync(to).size / 1024).toFixed(0), 'KB'); await b.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 600)); process.exit(1); });
