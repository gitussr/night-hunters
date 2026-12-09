// Render the film's sound offline and master it.
//   node trailer/tools/audio.mjs            mix + engine log + cue list, then mastering
//   node trailer/tools/audio.mjs --stems    also every bus as its own WAV (build/audio/stems/)
// Output: trailer/build/audio/mix.wav (raw float), master.wav (-14 LUFS, <= -1 dBTP),
//         trailer/build/engine-log.json (rpm + exhaust pops for the picture), audio/cues.json
import path from 'node:path';
import { startServer, BUILD } from './server.mjs';
import { openPage } from './browser.mjs';
import { master } from './master.mjs';

const stems = process.argv.includes('--stems');
const server = await startServer({ port: 8126 });
const { browser, page } = await openPage('http://localhost:8126/trailer/audio.html', { width: 400, height: 300 });
page.on('console', (m) => { if (m.text().startsWith('[sound]')) console.log(m.text()); });
const groups = [['mix']];
if (stems) {
  const all = await page.evaluate(() => window.STEMS);
  for (let i = 0; i < all.length; i += 5) groups.push(all.slice(i, i + 5));
}
for (const g of groups) {
  console.log('render:', g.join(', '));
  const r = await page.evaluate((g) => window.renderAudio(g), g);
  if (g.includes('mix')) console.log('engine pops logged:', r.pops);
  if (g !== groups[groups.length - 1]) await page.reload().then(() => page.waitForFunction('window.ready === true'));
}
await browser.close(); server.close();
await master(path.join(BUILD, 'audio', 'mix.wav'), path.join(BUILD, 'audio', 'master.wav'));
