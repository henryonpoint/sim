// Loads the real game in a browser and saves pictures. Usage: node tools/shot.cjs name=query ...
const { chromium } = require('playwright');
(async () => {
  const base = process.env.BASE || 'http://localhost:5173/';
  const size = (process.env.SIZE || '960x600').split('x').map(Number);
  const frames = Number(process.env.FRAMES || 24);
  const gpu = ['--disable-gpu-watchdog', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface', '--ignore-gpu-blocklist'];
  const gl = ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  await Promise.all(process.argv.slice(2).map(async (arg) => {
    const [name, query = ''] = arg.split(/=(.*)/s);
    const browser = await chromium.launch({ args: query.includes('webgl') ? gl : gpu });
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    const seen = new Set();
    page.on('console', (m) => { const s = `[${m.type()}] ${m.text()}`.slice(0, 700); if (m.type() !== 'debug' && m.type() !== 'info' && !m.text().includes('GPU stall') && !seen.has(s) && seen.size < 12) { seen.add(s); console.log(name, s); } });
    page.on('pageerror', (e) => { const s = String(e.stack || e.message).slice(0, 500); if (!seen.has(s) && seen.size < 6) { seen.add(s); console.log(name, 'PAGEERROR', s); } });
    const t = Date.now();
    await page.goto(base + '?' + query);
    if (process.env.EVAL) { await page.waitForFunction(() => window.__frames >= 2, null, { timeout: 80000 }).catch(() => {}); console.log(name, await page.evaluate(process.env.EVAL)); }
    await page.waitForFunction((n) => window.__failed || window.__frames >= n, frames, { timeout: Number(process.env.TIMEOUT || 100000) }).catch(() => console.log(name, 'gave up waiting'));
    await page.addStyleTag({ content: '.veil-gone{transition:none!important;display:none}' });
    await page.screenshot({ path: `shots/${name}.png` });
    console.log(name, `${((Date.now() - t) / 1000).toFixed(1)}s`);
    await browser.close();
  }));
})();
