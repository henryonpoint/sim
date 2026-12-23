// Keeps the game open in a browser so checks don't wait for loading. Commands: POST a script to :9333; it runs with { page, shot }.
const { chromium } = require('playwright');
const http = require('http');
(async () => {
  const [query = '', port = '9333', size = '960x600'] = process.argv.slice(2);
  const gl = query.includes('webgl');
  const browser = await chromium.launch({ args: gl ? ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu-watchdog', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface', '--ignore-gpu-blocklist'] });
  const [width, height] = size.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width, height } });
  let log = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver|GPU stall/.test(m.text()) && log.length < 30) log.push(`[${m.type()}] ${m.text().slice(0, 600)}`); });
  page.on('pageerror', (e) => log.push('PAGEERROR ' + String(e.stack).slice(0, 700)));
  await page.goto((process.env.BASE || 'http://localhost:5173/') + '?' + query);
  const frames = (n) => page.evaluate((k) => new Promise((r) => { const to = (window.__frames || 0) + k; const t = setInterval(() => { if (window.__failed || (window.__frames || 0) >= to) { clearInterval(t); r(); } }, 30); }), n);
  const shot = async (name) => { await page.addStyleTag({ content: '.veil-gone{display:none!important}' }).catch(() => {}); await page.screenshot({ path: `shots/${name}.png`, timeout: 60000 }); };
  const AsyncFunction = (async () => {}).constructor;
  http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', async () => {
    let out; try { out = await new AsyncFunction('page', 'shot', 'frames', b)(page, shot, frames); } catch (e) { out = 'FAILED ' + (e.stack || e); }
    r.end(JSON.stringify(out ?? 'ok') + (log.length ? '\n' + log.join('\n') : '') + '\n'); log = [];
  }); }).listen(Number(port));
})();
