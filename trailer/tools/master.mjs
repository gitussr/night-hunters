// Mastering: bring the mix to -14 LUFS integrated with true peaks at or below -1 dBTP.
// Gain, then a brick-wall limiter run at 4x the sample rate (so inter-sample peaks
// are caught), repeated until the loudness lands within 0.1 LU of the target.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
export const FFMPEG = require('ffmpeg-static');
export const FFPROBE = require('ffprobe-static').path;

function ff(args) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(-2000)}`);
  return r.stderr;
}

/** integrated loudness (LUFS), loudness range (LU) and true peak (dBTP) of a file */
export function measure(file) {
  const out = ff(['-i', file, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-']);
  const sum = out.slice(out.lastIndexOf('Summary:'));
  const num = (re) => +(sum.match(re)?.[1] ?? NaN);
  return { I: num(/I:\s+(-?[\d.]+) LUFS/), LRA: num(/LRA:\s+(-?[\d.]+) LU/), TP: num(/Peak:\s+(-?[\d.]+) dBFS/) };
}

export async function master(inFile, outFile, { target = -14, ceiling = -1.5 } = {}) {
  const lim = Math.pow(10, ceiling / 20).toFixed(4);
  let m = measure(inFile);
  console.log(`mix:    ${m.I.toFixed(1)} LUFS, LRA ${m.LRA} LU, true peak ${m.TP.toFixed(1)} dBTP`);
  let gain = target - m.I;
  for (let k = 0; k < 4; k++) {
    ff(['-y', '-i', inFile, '-af',
      `volume=${gain.toFixed(3)}dB,aresample=192000,alimiter=limit=${lim}:level=disabled:attack=1:release=80:asc=1,aresample=48000`,
      '-c:a', 'pcm_s24le', outFile]);
    m = measure(outFile);
    console.log(`master: ${m.I.toFixed(2)} LUFS, LRA ${m.LRA} LU, true peak ${m.TP.toFixed(2)} dBTP (gain ${gain.toFixed(2)} dB)`);
    if (Math.abs(m.I - target) < 0.1) break;
    gain += target - m.I;
  }
  return m;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await master(path.resolve(process.argv[2]), path.resolve(process.argv[3]));
}
