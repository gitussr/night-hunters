// Generates the police voice clips with Sarvam text-to-speech (bulbul:v3).
//
//   node tools/gen-police-voice.mjs          # record only lines that are new or changed
//   node tools/gen-police-voice.mjs --all    # fetch every clip again
//
// Reads SARVAM_API_KEY from .env.local (or the environment). The key is used
// here only; the game plays the saved .wav files and never sees it.
import { readFile, writeFile, mkdir, access, readdir, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LINES, VOICES } from '../audio/police-lines.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'audio', 'voice');
const all = process.argv.includes('--all');

async function loadKey() {
  if (process.env.SARVAM_API_KEY) return process.env.SARVAM_API_KEY.trim();
  try {
    const env = await readFile(path.join(root, '.env.local'), 'utf8');
    const m = env.match(/^\s*SARVAM_API_KEY\s*=\s*["']?([^"'\r\n]+)["']?/m);
    if (m) return m[1].trim();
  } catch {}
  throw new Error('SARVAM_API_KEY not found in .env.local or the environment');
}

const exists = (p) => access(p).then(() => true, () => false);

async function tts(key, line) {
  const v = VOICES[line.who];
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: line.text, language_code: 'en-IN', model: 'bulbul:v3',
      speaker: v.speaker, pace: v.pace, pitch: v.pitch,
      speech_sample_rate: 24000, output_audio_codec: 'wav',
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${body?.error?.message ?? JSON.stringify(body).slice(0, 300)}`);
  return Buffer.from(body.audios.join(''), 'base64');
}

// voice/manifest.json remembers what each clip was recorded from, so editing a
// line's text or its character's voice records that line again.
const sig = (l) => { const v = VOICES[l.who]; return `${v.speaker}|${v.pace}|${v.pitch}|${l.text}`; };
const manifestFile = path.join(outDir, 'manifest.json');

const key = await loadKey();
await mkdir(outDir, { recursive: true });
const manifest = JSON.parse(await readFile(manifestFile, 'utf8').catch(() => '{}'));
const save = () => writeFile(manifestFile, JSON.stringify(manifest, null, 1));
let made = 0, failed = 0;
for (const line of LINES) {
  const file = path.join(outDir, `${line.id}.wav`);
  const has = await exists(file);
  if (has && !(line.id in manifest)) manifest[line.id] = sig(line);   // clip from before the manifest
  if (!all && has && manifest[line.id] === sig(line)) continue;
  try {
    const wav = await tts(key, line);
    await writeFile(file, wav);
    manifest[line.id] = sig(line); await save();
    made++; console.log(`ok   ${line.id}  (${(wav.length / 1024).toFixed(0)} KB)`);
  } catch (e) {
    failed++; console.log(`FAIL ${line.id}: ${e.message}`);
    if (/^40[13]/.test(e.message)) break; // bad key: stop early
  }
}
// clips for lines that were removed from the script
const ids = new Set(LINES.map((l) => l.id));
for (const f of await readdir(outDir)) {
  if (f.endsWith('.wav') && !ids.has(f.slice(0, -4))) { await unlink(path.join(outDir, f)); console.log(`del  ${f}`); }
}
for (const k of Object.keys(manifest)) if (!ids.has(k)) delete manifest[k];
await save();
console.log(`\n${made} made, ${failed} failed, ${LINES.length} lines in the script.`);
process.exitCode = failed ? 1 : 0;
