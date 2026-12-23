// Runs one page on WebGPU and prints every message, for hunting device problems. node tools/probe.cjs "query" seconds
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--disable-gpu-watchdog', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface', '--ignore-gpu-blocklist', '--enable-logging=stderr'] });
  const p = await b.newPage({ viewport: { width: 640, height: 400 } });
  let n = 0;
  p.on('console', (m) => { if (n++ < 15) console.log(m.type(), m.text().slice(0, 1500)); });
  p.on('pageerror', (e) => { if (n++ < 15) console.log('ERR', String(e.message).slice(0, 600)); });
  await p.goto((process.env.BASE || 'http://localhost:5173/') + '?' + process.argv[2]);
  for (let i = 0; i < Number(process.argv[3] || 20); i += 4) { await new Promise((r) => setTimeout(r, 4000)); console.log('frames', await p.evaluate(() => window.__frames)); }
  await p.screenshot({ path: 'shots/probe.png' });
  await b.close();
})();
