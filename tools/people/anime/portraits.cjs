const { chromium } = require('playwright'); const sharp = require('sharp');
(async () => { const b = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage({ viewport: { width: 1440, height: 720 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
 await p.goto('http://localhost:5190/tools/people/anime/view.html'); await p.waitForFunction(() => window.ready, null, { timeout: 30000 });
 const n = await p.evaluate(() => window.PICS.length), shots = [];
 for (let i = 0; i < n; i += 72) { await p.evaluate((i) => window.sheet(i), i); shots.push(await p.screenshot()); }
 const rows = Math.ceil(n / 12), out = sharp({ create: { width: 1440, height: rows * 120, channels: 3, background: '#cfd9dc' } }), last = rows - (shots.length - 1) * 6;
 const parts = await Promise.all(shots.map(async (s, i) => ({ input: i === shots.length - 1 && last < 6 ? await sharp(s).extract({ left: 0, top: 0, width: 1440, height: last * 120 }).toBuffer() : s, left: 0, top: i * 720 })));
 await out.composite(parts).webp({ quality: 82 }).toFile(process.argv[2]); console.log(n, rows); await b.close(); })().catch((e) => { console.log('FAIL', e.message.slice(0, 700)); process.exit(1); });
