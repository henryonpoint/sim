// Opens the live site like a visitor: records errors, missing files and download size, clicks in, walks, opens the menu.
// usage: node tools/live.cjs name=query ...
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'https://henryonpoint.github.io/sim/';
const proxy = process.env.HTTPS_PROXY && BASE.startsWith('https') ? { server: process.env.HTTPS_PROXY } : undefined;
const gpu = ['--disable-gpu-watchdog', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface', '--ignore-gpu-blocklist'];
const gl = ['--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
Promise.all(process.argv.slice(2).map(async (a) => {
  const [name, q] = a.split(/=(.*)/s);
  const b = await chromium.launch({ proxy, args: q.includes('webgl') ? gl : gpu });
  const p = await b.newPage({ viewport: { width: 640, height: 400 } });
  const bad = new Set(); let bytes = 0; let files = 0;
  p.on('console', (m) => { if (m.type() === 'error') bad.add(m.text().slice(0, 200)); });
  p.on('pageerror', (e) => bad.add('PAGE ' + String(e.message).slice(0, 300)));
  p.on('requestfinished', async (r) => { files++; const s = await r.sizes().catch(() => null); if (s) bytes += s.responseBodySize; });
  p.on('response', (r) => { if (r.status() >= 400) bad.add(`${r.status()} ${r.url()}`); });
  const t = Date.now();
  await p.goto(BASE + '?' + q);
  const ok = await p.waitForFunction(() => window.__frames >= 1 || window.__failed, null, { timeout: 85000 }).then(() => true, () => false);
  const mb = (bytes / 1048576).toFixed(1);
  if (ok) { await p.getByText('Step inside').click({ timeout: 60000, force: true }).catch(() => bad.add('welcome button did not respond')); await p.waitForFunction(() => !document.body.textContent.includes('Step inside'), null, { timeout: 30000 }).catch(() => bad.add('welcome card stayed')); }
  await p.screenshot({ path: `shots/${name}.png`, timeout: 90000 }).catch(() => bad.add('no picture'));
  console.log(name, ok ? 'loaded' : 'DID NOT LOAD', `${((Date.now() - t) / 1000).toFixed(0)}s here, ${files} files, ${mb} MB,`, bad.size ? [...bad].join(' | ') : 'no errors');
  await b.close();
}));
