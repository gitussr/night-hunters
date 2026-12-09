// Render still frames for review: node trailer/tools/stills.mjs <out-dir> <t1> <t2> ...  [--sub N]
// Times are seconds; "all-shots" renders the middle of every shot.
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { startServer } from './server.mjs';
import { openPage } from './browser.mjs';

const args = process.argv.slice(2);
const subI = args.indexOf('--sub'); const sub = subI >= 0 ? +args.splice(subI, 2)[1] : 2;
const out = path.resolve(args.shift() ?? 'stills');
await mkdir(out, { recursive: true });
const server = await startServer({ port: 8125 });
const { browser, page } = await openPage(`http://localhost:8125/trailer/render.html?sub=${sub}&clean`);
let times = args.map(Number);
if (args[0] === 'all-shots') {
  const shots = await page.evaluate(async () => (await import('./src/timeline.js')).SHOTS.map((s) => [s.id, (s.start + s.end) / 2]));
  times = shots.map((s) => s[1]);
}
for (const t of times) {
  const f = Math.round(t * 60);
  const a = Date.now();
  const url = await page.evaluate((f) => window.trailer.jpeg(f), f);
  const id = await page.evaluate((f) => window.trailer.shot(f), f);
  const name = `${t.toFixed(2).padStart(6, '0')}_${id}.jpg`;
  await writeFile(path.join(out, name), Buffer.from(url.split(',')[1], 'base64'));
  console.log(name, `${Date.now() - a} ms`);
}
await browser.close(); server.close();
