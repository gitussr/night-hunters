// Write the paperwork into trailer/output/: shot manifest, audio cue sheet, beat map.
//   node trailer/tools/docs.mjs   (after tools/audio.mjs, which writes build/audio/cues.json)
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { TRAILER, BUILD } from './server.mjs';
import { SHOTS, K, FPS, DURATION, BPM, BEATS, DOWNBEATS, gearbox } from '../src/timeline.js';

const OUT = path.join(TRAILER, 'output');
await mkdir(OUT, { recursive: true });
const ts = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`; };
const RIG = { car: 'car-mounted', body: 'car-mounted (with body roll)', anchor: 'fixed / roadside', world: 'fixed' };

let md = `# TURBOBREAK — THE NIGHT PATROL · shot manifest\n\n${SHOTS.length} shots, ${DURATION} s, ${FPS} fps (${DURATION * FPS} frames). Source of truth: \`trailer/src/timeline.js\`.\n\n`;
md += '| # | shot | scene | in | out | dur (s) | frames | camera | lens (mm) | speed ramp | notes |\n|---|---|---|---|---|---|---|---|---|---|---|\n';
SHOTS.forEach((s, i) => {
  const lens = s.cam ? [...new Set(s.cam.keys.map((k) => k.mm))].join('→') : '—';
  const notes = [s.black && 'black', s.dof && 'shallow focus', s.shake && 'pass-by jolt', ...Object.keys(s.fx ?? {}).filter((k) => s.fx[k]).map((k) => `fx:${k}`)].filter(Boolean).join(', ');
  md += `| ${i + 1} | ${s.id} | ${s.scene} | ${ts(s.start)} | ${ts(s.end)} | ${(s.end - s.start).toFixed(2)} | ${Math.round(s.end * FPS) - Math.round(s.start * FPS)} | ${s.cam ? RIG[s.cam.rig] : '—'} | ${lens} | ${s.ramp ? s.ramp.map(([u, r]) => `${r}×`).join(' ') : ''} | ${notes} |\n`;
});
md += `\n## Key moments (film time, snapped to the beat map)\n\n| moment | time |\n|---|---|\n`;
for (const [k, v] of Object.entries(K)) md += `| ${k} | ${ts(v)} |\n`;
md += `\n## Gear changes\n\n${gearbox.shifts.map((s) => `${ts(s.t)} ${s.type} ${s.from + 1}→${s.to + 1}`).join('  \n')}\n`;
await writeFile(path.join(OUT, 'shot-manifest.md'), md);

const cues = JSON.parse(await readFile(path.join(BUILD, 'audio', 'cues.json'), 'utf8'));
let cs = `# TURBOBREAK — THE NIGHT PATROL · audio cue sheet\n\nEvery scheduled sound event, by bus. Continuous layers (rain, wind, ocean, tyre roar, engine rpm, camera-relative pan/distance/filtering) are automated every 10 ms from the camera director and are not listed one by one.\n\n`;
cs += '| in | out | bus | cue | source |\n|---|---|---|---|---|\n';
for (const c of cues) cs += `| ${ts(c.t)} | ${c.end ? ts(c.end) : ''} | ${c.bus} | ${c.what} | ${c.file ? `\`${c.file}\`` : c.bus === 'music' ? '`teaser/glueman-asphalt_heist-508016.mp3`' : 'synthesised by the game\'s audio modules'} |\n`;
await writeFile(path.join(OUT, 'audio-cue-sheet.md'), cs);

await copyFile(path.join(TRAILER, 'analysis', 'beatmap.json'), path.join(OUT, 'beatmap.json'));
await writeFile(path.join(OUT, 'beats-in-film-time.json'), JSON.stringify({ tempo_bpm: BPM, beats: BEATS.map((b) => +b.toFixed(3)), downbeats: DOWNBEATS.map((b) => +b.toFixed(3)) }));
console.log('wrote shot-manifest.md, audio-cue-sheet.md, beatmap.json, beats-in-film-time.json to', OUT);
