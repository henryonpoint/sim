// Draws the ready-made homes from tests/homes.ts and saves them: node tools/homes.mjs
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';
const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const homes = await vite.ssrLoadModule('/tests/homes.ts');
for (const name of ['villa', 'modern']) {
  const { lot, trouble } = homes[name]();
  for (const t of trouble) console.log(name, t);
  writeFileSync(`src/content/${name}.json`, `${JSON.stringify(lot)}\n`);
}
await vite.close();
