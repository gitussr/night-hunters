// Render the picture frame by frame and encode it, then mux with the mastered sound.
//   node trailer/tools/render.mjs [--sub 4] [--from 0] [--to 7200] [--draft]
// Frames are rendered in chunks of 600 (build/video/seg_XXX.mp4); finished chunks are
// kept, so an interrupted render resumes where it stopped. Needs build/engine-log.json
// and build/audio/master.wav from tools/audio.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, stat, rename } from 'node:fs/promises';
import path from 'node:path';
import { startServer, BUILD, TRAILER } from './server.mjs';
import { openPage } from './browser.mjs';
import { FFMPEG, measure } from './master.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const SUB = +arg('--sub', 4), FROM = +arg('--from', 0);
const W = 1920, H = 1080, FPS = 60, CHUNK = 600;
const VDIR = path.join(BUILD, 'video'), OUT = path.join(TRAILER, 'output');
await mkdir(VDIR, { recursive: true }); await mkdir(OUT, { recursive: true });
const exists = (f) => stat(f).then((s) => s.size > 0, () => false);

let enc = null, expect = 0;
const server = await startServer({ port: 8127, onFrame: async (buf, f) => {
  if (f !== expect) throw new Error(`frame ${f} arrived, expected ${expect}`);
  expect++;
  if (!enc.stdin.write(buf)) await new Promise((r) => enc.stdin.once('drain', r));
} });
const { browser, page } = await openPage(`http://localhost:8127/trailer/render.html?sub=${SUB}&clean`);
const total = await page.evaluate(() => window.trailer.frames);
const TO = +arg('--to', total);
if (!(await page.evaluate(() => window.trailer.engineLog))) console.warn('warning: no build/engine-log.json: exhaust flames will be missing (run tools/audio.mjs first)');

const t0 = Date.now();
for (let a = Math.floor(FROM / CHUNK) * CHUNK; a < TO; a += CHUNK) {
  const b = Math.min(a + CHUNK, TO), seg = path.join(VDIR, `seg_${String(a / CHUNK).padStart(3, '0')}.mp4`);
  if (await exists(seg)) { console.log(`${path.basename(seg)} exists, skipped`); continue; }
  const tmp = seg.replace('.mp4', '.part.mp4');
  enc = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-vf', 'vflip,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-tune', 'film',
    '-x264-params', 'aq-mode=3:aq-strength=0.9:deblock=-1,-1', '-g', '120',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-r', String(FPS), tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, no) => enc.on('close', (c) => (c === 0 ? ok() : no(new Error(`encoder exited ${c}`)))));
  expect = a;
  const c0 = Date.now();
  await page.evaluate(([a, b]) => window.trailer.stream(a, b), [a, b]);
  enc.stdin.end(); await done;
  await rename(tmp, seg);
  const per = (Date.now() - c0) / (b - a), left = ((TO - b) * per) / 60000;
  console.log(`frames ${a}–${b - 1} done: ${per.toFixed(0)} ms/frame, ~${left.toFixed(0)} min left (${((Date.now() - t0) / 60000).toFixed(1)} min so far)`);
}
await browser.close(); server.close();

// ---- mux: concatenate the chunks, add the mastered stereo mix (AAC 320 kb/s), fast start
const list = path.join(VDIR, 'list.txt');
const segs = []; for (let a = 0; a < total; a += CHUNK) segs.push(`file 'seg_${String(a / CHUNK).padStart(3, '0')}.mp4'`);
await writeFile(list, segs.join('\n') + '\n');
const final = path.join(OUT, 'TURBOBREAK_The_Night_Patrol.mp4');
const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
  '-i', path.join(BUILD, 'audio', 'master.wav'), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
  '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2', '-frames:v', String(total), '-t', String(total / FPS),
  '-movflags', '+faststart', final], { stdio: 'inherit' });
if (r.status !== 0) throw new Error('mux failed');
console.log('wrote', final);
const m = measure(final);
console.log(`final audio: ${m.I} LUFS, true peak ${m.TP} dBTP`);
