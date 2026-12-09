// The sound renderer: mixes the whole film offline (OfflineAudioContext, 48 kHz)
// from the game's own sound modules, driven by the same timeline and camera
// director as the picture, so every sound sits where the camera hears it.
//
// Buses (stems), each also summed into the stereo mix:
//   music, engine, pops, turbo, gears, siren, radio, tyres, rainwind, ocean,
//   thunder, impacts, suspect
// Game modules used: audio/one1-engine-worklet.js (police engine, run in its
// 3-output stem mode, and the unseen car), CarSound.voice (engine voicing) and
// CarSound._buildSiren (siren), StormAmbience (wind, rain, surf, thunder),
// PoliceVoice (recorded radio lines and its radio / loudspeaker chains),
// Cinematic (risers and hits), Sfx (tyre squeal).
//
// Everything is scheduled before rendering starts (no suspend/resume), so the
// render is exact and repeatable. The engine is steered by a sample-accurate
// script inside the worklet.
import * as THREE from 'three';
import { CarSound } from '../../audio/car-sound.js';
import { StormAmbience } from '../../audio/storm-ambience.js';
import { PoliceVoice } from '../../audio/police-voice.js';
import { Cinematic } from '../../audio/cinematic.js';
import { Sfx } from '../../audio/sfx.js';
import { evaluate, cameraVelocity } from './director.js';
import { DURATION, MUSIC, K, REVS, LIFTS, SIREN, LIGHTNING, RADIO, BRAKES, gearbox, story, SHOTS, CAR, PARK, SUSPECT_LANE } from './timeline.js';

export const SR = 48000;
export const STEMS = ['music', 'engine', 'pops', 'turbo', 'gears', 'siren', 'radio', 'tyres', 'rainwind', 'ocean', 'thunder', 'impacts', 'suspect'];
// mix levels (linear) per bus
export const LEVEL = {
  music: 0.85, engine: 0.63, pops: 0.6, turbo: 2.5, gears: 1.5, siren: 0.6, radio: 0.35,
  tyres: 0.18, rainwind: 0.4, ocean: 0.3, thunder: 0.25, impacts: 0.8, suspect: 0.6,
};

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const STEP = 0.01;                 // automation resolution (s)
const NT = Math.round(DURATION / STEP) + 1;

// ---------------------------------------------------------------- what the camera hears
/** Per 10 ms: where the police car is relative to the camera (distance, pan, front/back),
 *  how fast the camera moves, and where the unseen car is. */
function listenerTrack() {
  const up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3(), rel = new THREE.Vector3();
  const T = { d: new Float32Array(NT), pan: new Float32Array(NT), front: new Float32Array(NT), cam: new Float32Array(NT),
    shot: new Int16Array(NT), v: new Float32Array(NT), roofD: new Float32Array(NT), roofPan: new Float32Array(NT),
    sd: new Float32Array(NT), span: new Float32Array(NT), wide: new Float32Array(NT), height: new Float32Array(NT) };
  let last = null;
  for (let i = 0; i < NT; i++) {
    const t = Math.min(DURATION - 1e-4, i * STEP);
    const st = evaluate(t);
    T.v[i] = st.car.v; T.shot[i] = st.index;
    // the unseen car: distance from the police car (continuous, for Doppler) and its pan
    const g = Math.hypot(st.suspect.x - st.car.x, st.suspect.z - st.car.z);
    T.sd[i] = g;
    if (!st.cam) { if (last) for (const k of ['d', 'pan', 'front', 'cam', 'roofD', 'roofPan', 'span', 'wide', 'height']) T[k][i] = T[k][i - 1]; continue; }
    last = st;
    const cam = st.cam, c = Math.cos(st.car.heading), s = Math.sin(st.car.heading);
    right.crossVectors(cam.dir, up).normalize();
    const hear = (x, y, z) => {
      rel.set(x, y, z).sub(cam.pos);
      const d = rel.length(), px = rel.dot(right), pf = rel.dot(cam.dir);
      return [d, clamp(px / Math.max(1.2, Math.hypot(px, pf)), -1, 1) * 0.85];
    };
    const [d, pan] = hear(st.car.x, 0.6, st.car.z);
    T.d[i] = d; T.pan[i] = pan;
    const [rd, rp] = hear(st.car.x + CAR.bar[0] * c, CAR.bar[1], st.car.z - CAR.bar[0] * s);
    T.roofD[i] = rd; T.roofPan[i] = rp;
    // +1: camera in front of the car (intake, siren), -1: behind it (exhaust)
    const fx = cam.pos.x - st.car.x, fz = cam.pos.z - st.car.z, fl = Math.hypot(fx, fz) || 1;
    T.front[i] = (fx * c - fz * s) / fl;
    T.cam[i] = cameraVelocity(t).length();
    T.height[i] = cam.pos.y;
    T.wide[i] = clamp((cam.pos.y - 3) / 15, 0, 1) * 0.7 + (cam.mm <= 24 && d > 15 ? 0.3 : 0);
    if (t < K.launch) {
      // parked: heard from beside the car, facing the road (approach from the left)
      const sx = st.suspect.x - (PARK.x - 4.4), sz = st.suspect.z - (PARK.z - 1.9);
      T.span[i] = clamp(sx / Math.max(3, Math.hypot(sx, sz)), -1, 1) * 0.9;
    } else {
      const [, sp] = hear(st.suspect.x, 0.7, st.suspect.z);
      T.span[i] = sp;
    }
  }
  // approach speed (for siren Doppler): change of distance inside one shot
  T.approach = new Float32Array(NT);
  for (let i = 1; i < NT - 1; i++) if (T.shot[i - 1] === T.shot[i + 1]) T.approach[i] = -(T.roofD[i + 1] - T.roofD[i - 1]) / (2 * STEP);
  return T;
}

/** Write fn(t) into an AudioParam as linear ramps every `step` seconds over [t0, t1]. */
function automate(param, fn, t0 = 0, t1 = DURATION, step = STEP) {
  param.cancelScheduledValues(0);
  param.setValueAtTime(fn(t0), t0);
  for (let t = t0 + step; t <= t1 + 1e-9; t += step) param.linearRampToValueAtTime(fn(t), t);
}
const sample = (arr) => (t) => { const f = clamp(t / STEP, 0, NT - 1.001), i = Math.floor(f), u = f - i; return arr[i] * (1 - u) + arr[i + 1] * u; };
/** envelope: 1 outside the windows, `low` inside, with attack before and release after */
function windows(list, low, att = 0.12, rel = 0.5) {
  return (t) => {
    let k = 1;
    for (const [a, b] of list) {
      if (t > a - att && t < b + rel) {
        const e = t < a ? smooth((t - (a - att)) / att) : t > b ? 1 - smooth((t - b) / rel) : 1;
        k = Math.min(k, 1 - (1 - low) * e);
      }
    }
    return k;
  };
}

function noiseBuffer(ctx, sec, color = 'white', ch = 2) {
  const n = Math.round(ctx.sampleRate * sec), buf = ctx.createBuffer(ch, n, ctx.sampleRate);
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c); let b = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (color === 'brown') { b = b * 0.985 + w * 0.15; d[i] = b; }
      else if (color === 'drops') d[i] = Math.random() < 0.004 ? w * 3 : w * 0.08;
      else d[i] = w;
    }
  }
  return buf;
}
const bq = (ctx, type, f, Q = 0.7, gain = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.gain.value = gain; return b; };
const gainNode = (ctx, v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
function stereoBus(ctx, v = 1) { const g = gainNode(ctx, v); g.channelCount = 2; g.channelCountMode = 'explicit'; g.channelInterpretation = 'speakers'; return g; }

// ---------------------------------------------------------------- the render
/**
 * Render the film's sound. `outputs`: which buses to return ('mix' and/or stem names).
 * Returns { channels: { name: [L, R] }, log: { rate, rpm, pops }, cues }.
 */
export async function renderSound({ outputs = ['mix'], log = () => {} } = {}) {
  const nOut = outputs.length * 2;
  const ctx = new OfflineAudioContext(nOut, Math.round(DURATION * SR), SR);
  const merger = ctx.createChannelMerger(nOut);
  merger.connect(ctx.destination);
  const mix = stereoBus(ctx);
  const route = (node, name) => {
    const k = outputs.indexOf(name);
    if (k < 0) return;
    const sp = ctx.createChannelSplitter(2);
    node.connect(sp); sp.connect(merger, 0, 2 * k); sp.connect(merger, 1, 2 * k + 1);
  };
  route(mix, 'mix');
  const stem = {};
  for (const name of STEMS) { stem[name] = stereoBus(ctx, LEVEL[name]); stem[name].connect(mix); route(stem[name], name); }

  log('listener track');
  const L = listenerTrack();
  const dA = sample(L.d), panA = sample(L.pan), frontA = sample(L.front), camA = sample(L.cam), vA = sample(L.v);
  const roofDA = sample(L.roofD), roofPanA = sample(L.roofPan), apprA = sample(L.approach), sdA = sample(L.sd), spanA = sample(L.span), wideA = sample(L.wide);

  // ---- global envelopes
  const cues = [];
  const BLACK = [K.black, K.heroIn];
  // the world (everything physical) decays into the smash cut, returns with the hero shot
  const world = (t) => {
    if (t < K.black) return 1;
    if (t < K.heroIn - 0.25) return 0.03 + 0.97 * Math.exp(-(t - K.black) / 0.45);
    return 0.03 + 0.97 * smooth((t - (K.heroIn - 0.25)) / 0.6);
  };
  // slow-motion shots: the world goes dull and distant (rate < 0.6)
  const slow = [];
  for (const s of SHOTS) if (s.ramp && s.ramp.some(([, r]) => r < 0.6)) {
    const endU = s.ramp.filter(([, r]) => r < 0.6).map(([u]) => u).pop();
    const fullEnd = s.ramp.find(([u, r]) => u > endU && r >= 0.6)?.[0] ?? 1;
    slow.push([s.start, s.start + (s.end - s.start) * Math.min(1, Math.max(endU, fullEnd - 0.05))]);
  }
  const MUFFLE = [K.breakdown + 2.0, K.backIn - 0.05];     // the subjective moment, opened by the hit at backIn
  const muffleWorld = (t) => {
    let f = 20000;
    for (const [a, b] of slow) if (t > a - 0.05 && t < b + 0.15) f = Math.min(f, 1500 + 18500 * (t < a ? 1 - smooth((t - a + 0.05) / 0.05) : t > b ? smooth((t - b) / 0.15) : 0));
    if (t > MUFFLE[0] && t < MUFFLE[1] + 0.02) f = Math.min(f, 20000 - 19200 * smooth((t - MUFFLE[0]) / 0.8) * (t > MUFFLE[1] ? 0 : 1));
    return f;
  };
  const muffleMusic = (t) => (t > MUFFLE[0] && t < MUFFLE[1] + 0.02 ? 20000 - 19300 * smooth((t - MUFFLE[0]) / 1.2) * (t > MUFFLE[1] ? 0 : 1) : 20000);

  // ---- radio: the recorded lines (scheduled first: everything else ducks under them)
  log('radio');
  const radioBus = gainNode(ctx, 1);
  radioBus.connect(stem.radio);
  const voice = new PoliceVoice({ ctx, input: radioBus }, { volume: 1.4 });
  voice.out;
  const talk = [];
  for (const cue of RADIO) {
    const bufs = await Promise.all(cue.lines.map((id) => voice._load(id)));
    if (bufs.some((b) => !b)) throw new Error(`missing radio clip in ${cue.lines}`);
    if (cue.who === 'speaker') {
      const src = ctx.createBufferSource(); src.buffer = bufs[0]; src.connect(voice._speakerIn); src.start(cue.t);
      talk.push([cue.t, cue.t + bufs[0].duration]);
      cues.push({ t: cue.t, end: cue.t + bufs[0].duration, bus: 'radio', what: `loudspeaker: ${cue.lines[0]}`, file: `audio/voice/${cue.lines[0]}.wav` });
      continue;
    }
    // open the channel: control's priority alert (Weasley) or the officer keying his mic
    let at, call;
    if (cue.who === 'weasley') { call = voice._openCall('weasley', cue.t); at = call.ready; }
    else {
      const bed = ctx.createBufferSource(); bed.buffer = voice._noiseBuffer(); bed.loop = true;
      const bedGain = gainNode(ctx, 0); bedGain.gain.setTargetAtTime(0.09, cue.t, 0.03);
      bed.connect(voice._filter(ctx, 'bandpass', 2600, 0.5)).connect(bedGain).connect(voice._out);
      bed.start(cue.t, Math.random());
      call = { nodes: [bed], bedGain };
      at = cue.t + 0.04;
    }
    const t0 = at;
    cue.lines.forEach((id, i) => {
      voice._squelch(at, 0.13);
      const s = at + 0.11, buf = bufs[i];
      const src = ctx.createBufferSource(); src.buffer = buf; src.connect(voice._radioIn); src.start(s);
      cues.push({ t: s, end: s + buf.duration, bus: 'radio', what: `radio: ${id}`, file: `audio/voice/${id}.wav` });
      const end = s + buf.duration;
      voice._beep(end + 0.03); voice._squelch(end + 0.16, 0.09);
      at = end + 0.3 + (i < cue.lines.length - 1 ? 0.35 : 0);
    });
    // hang up: falling pair, a click, the static fades
    voice._tone(at + 0.05, [1320], 0.07, 0.08); voice._tone(at + 0.13, [660], 0.12, 0.08);
    voice._squelch(at + 0.27, 0.06);
    call.bedGain.gain.setTargetAtTime(0, at + 0.3, 0.05);
    for (const n of call.nodes) { try { n.stop(at + 0.8); } catch {} }
    talk.push([t0, at]);
    cues.push({ t: cue.t, end: at + 0.4, bus: 'radio', what: `radio call (${cue.who} opens): static, tones, squelch` });
  }
  // the loudspeaker is on the roof: heard from where the car is
  automate(voice._spkGain.gain, (t) => clamp(Math.pow(6 / Math.max(3, roofDA(t)), 0.8), 0.05, 1.3) * world(t), 85, 95);
  automate(voice._spkPan.pan, (t) => roofPanA(t), 85, 95);
  // the last sound: a radio click as the picture fades
  voice._squelch(DURATION - 0.62, 0.05);
  const duck = (low) => windows(talk, low);

  // ---- music
  log('music');
  const mres = await fetch(new URL(MUSIC.file, location.href));
  const mbuf = await ctx.decodeAudioData(await mres.arrayBuffer());
  const mDuck = gainNode(ctx), mLp = bq(ctx, 'lowpass', 20000, 0.6);
  mDuck.connect(mLp).connect(stem.music);
  for (const [k, seg] of MUSIC.segments.entries()) {
    const dur = Math.min(seg.to - seg.from, DURATION - seg.film);
    const src = ctx.createBufferSource(); src.buffer = mbuf;
    const g = gainNode(ctx, 0);
    g.gain.setValueAtTime(0, seg.film); g.gain.linearRampToValueAtTime(1, seg.film + 0.006);
    const end = seg.film + dur;
    if (k === MUSIC.segments.length - 1) { g.gain.setValueAtTime(1, DURATION - 1.6); g.gain.linearRampToValueAtTime(0, DURATION - 0.02); }
    else { g.gain.setValueAtTime(1, end - 0.008); g.gain.linearRampToValueAtTime(0, end); }   // the smash cut
    src.connect(g).connect(mDuck); src.start(seg.film, seg.from, dur);
    cues.push({ t: seg.film, end, bus: 'music', what: `music ${seg.from.toFixed(3)}–${(seg.from + dur).toFixed(3)} s of the track` });
  }
  const mDuckFn = duck(0.42);
  automate(mDuck.gain, (t) => mDuckFn(t));
  automate(mLp.frequency, muffleMusic);

  // ---- spatial chain for anything on the police car
  function carChain(dest, { shelf = true, gainLaw = (d) => clamp(Math.pow(5 / Math.max(2, d), 0.7), 0.03, 1.1), duckLow = 0.55, roof = false } = {}) {
    const input = gainNode(ctx), tone = bq(ctx, 'highshelf', 2500, 0.7, 0), air = bq(ctx, 'lowpass', 20000, 0.5);
    const dist = gainNode(ctx), pan = ctx.createStereoPanner(), dk = gainNode(ctx), muf = bq(ctx, 'lowpass', 20000, 0.6);
    input.connect(tone).connect(air).connect(dist).connect(pan).connect(dk).connect(muf).connect(dest);
    const D = roof ? roofDA : dA, P = roof ? roofPanA : panA, dkf = duck(duckLow);
    if (shelf) automate(tone.gain, (t) => { const f = frontA(t); return f < 0 ? -f * 4.5 : -f * 3.5; });
    automate(air.frequency, (t) => Math.max(700, 19000 * Math.min(1, Math.pow(22 / Math.max(22, D(t)), 1.1))));
    automate(dist.gain, (t) => gainLaw(D(t)) * world(t));
    automate(pan.pan, P);
    automate(dk.gain, dkf);
    automate(muf.frequency, muffleWorld);
    return input;
  }

  // ---- the police engine (game worklet, stems mode: engine | pops | turbo)
  log('engine');
  await ctx.audioWorklet.addModule(new URL('../../audio/one1-engine-worklet.js', import.meta.url));
  const script = engineScript();
  const eng = new AudioWorkletNode(ctx, 'one1-engine', { numberOfOutputs: 3, outputChannelCount: [1, 1, 1], processorOptions: { script } });
  const engLog = { rpm: [], pops: [] };
  eng.port.onmessage = (e) => {
    const d = e.data;
    if ('rpm' in d) engLog.rpm.push([d.t, d.rpm]);
    if ('pop' in d) engLog.pops.push({ t: +d.t.toFixed(4), a: +d.pop.toFixed(3), b: !!d.bang });
  };
  ['engine', 'pops', 'turbo'].forEach((name, i) => {
    const tap = gainNode(ctx), voiced = gainNode(ctx), trim = gainNode(ctx);
    eng.connect(tap, i);
    CarSound.voice(ctx, tap, voiced);
    // scene trim: parked revs and the hero idle sit under the music, the chase is full
    if (name === 'engine') automate(trim.gain, (t) => (t < K.launch - 0.3 ? 0.35 : t < 99.5 ? 1 : t < K.title - 0.6 ? 0.2 : t < K.title + 0.8 ? 0.35 : 0.15), 0, DURATION, 0.05);
    voiced.connect(trim);
    trim.connect(carChain(stem[name], { duckLow: name === 'engine' ? 0.5 : 0.6 }));
  });
  cues.push({ t: K.crank, end: K.catch, bus: 'engine', what: 'starter cranks, engine catches (game engine synth, cold start)' });
  cues.push({ t: REVS[0][0], end: K.launch, bus: 'engine', what: 'parked rev sequence: blips, limiter, pops (throttle script)' });
  cues.push({ t: K.launch, end: 99.6, bus: 'engine', what: 'drive: rpm from the 7-speed gearbox model, throttle lifts on musical accents' });

  // ---- siren (the game's siren graph on its own bus; modes switched by LFO banks)
  log('siren');
  const sirenHost = { ctx, output: carChain(stem.siren, { shelf: false, roof: true, duckLow: 0.28, gainLaw: (d) => clamp(Math.pow(7 / Math.max(2.5, d), 0.75), 0.04, 1.3) }) };
  CarSound.prototype._buildSiren.call(sirenHost);
  const S = sirenHost.siren;
  S.depth.gain.value = 0;   // the module's single LFO is replaced by one per mode (OscillatorNode.type cannot be scheduled)
  const SIRENCFG = { wail: ['sine', 0.22, 1050, 430], yelp: ['triangle', 3.6, 1050, 420], phaser: ['sawtooth', 11, 1250, 330], hilo: ['square', 0.75, 800, 160] };
  const lfos = {};
  for (const [mode, [type, hz]] of Object.entries(SIRENCFG)) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz;
    const g = gainNode(ctx, 0); o.connect(g); g.connect(S.o1.frequency); g.connect(S.o2.frequency); o.start(0);
    lfos[mode] = g;
  }
  for (const [t, mode] of SIREN) {
    const cfg = SIRENCFG[mode];
    for (const [m, g] of Object.entries(lfos)) g.gain.setValueAtTime(m === mode ? cfg[3] : 0, t);
    if (!cfg) { S.out.gain.setTargetAtTime(0, t, 0.08); continue; }
    for (const o of [S.o1, S.o2]) o.frequency.setValueAtTime(cfg[2], t);
    S.out.gain.setTargetAtTime(0.32, t, 0.05);
    cues.push({ t, bus: 'siren', what: `siren ${mode}` });
  }
  // Doppler on the siren (camera-relative approach speed)
  const cents = (t) => 1200 * Math.log2(343 / (343 - clamp(apprA(t), -70, 70)));
  S.oscs.forEach((o, i) => { if (i !== 2) automate(o.detune, (t) => (i === 1 ? 9 : 0) + cents(t), K.sirenOn - 0.5, DURATION); });

  // ---- gear shifts: a mechanical clunk at each shift, heard from the car
  log('gears');
  const gearIn = carChain(stem.gears, { shelf: false, duckLow: 0.7 });
  const clunkBuf = noiseBuffer(ctx, 0.08, 'white', 1);
  for (const s of gearbox.shifts) {
    if (s.t > K.black) continue;
    const n = ctx.createBufferSource(); n.buffer = clunkBuf;
    const bp = bq(ctx, 'bandpass', s.type === 'up' ? 1900 : 1500, 1.2), g = gainNode(ctx, 0);
    g.gain.setValueAtTime(0.0001, s.t); g.gain.exponentialRampToValueAtTime(0.5, s.t + 0.003); g.gain.exponentialRampToValueAtTime(0.0005, s.t + 0.06);
    n.connect(bp).connect(g).connect(gearIn); n.start(s.t); n.stop(s.t + 0.08);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(95, s.t); o.frequency.exponentialRampToValueAtTime(45, s.t + 0.09);
    const og = gainNode(ctx, 0); og.gain.setValueAtTime(0.0001, s.t); og.gain.exponentialRampToValueAtTime(0.6, s.t + 0.004); og.gain.exponentialRampToValueAtTime(0.0005, s.t + 0.12);
    o.connect(og).connect(gearIn); o.start(s.t); o.stop(s.t + 0.13);
    cues.push({ t: +s.t.toFixed(3), bus: 'gears', what: `${s.type}shift ${s.from + 1}→${s.to + 1}` });
  }

  // ---- tyres and road: wet roar + spray hiss with speed, squeal on braking and swerves
  log('tyres');
  const tyreIn = carChain(stem.tyres, { shelf: false, duckLow: 0.6 });
  const road = ctx.createBufferSource(); road.buffer = noiseBuffer(ctx, 4, 'white', 2); road.loop = true; road.start(0);
  const roar = bq(ctx, 'bandpass', 550, 0.5), rg = gainNode(ctx, 0);
  const hiss = bq(ctx, 'highpass', 2800, 0.7), hg = gainNode(ctx, 0);
  const rumble = ctx.createBufferSource(); rumble.buffer = noiseBuffer(ctx, 4, 'brown', 2); rumble.loop = true; rumble.start(0);
  const rug = gainNode(ctx, 0);
  road.connect(roar).connect(rg).connect(tyreIn); road.connect(hiss).connect(hg).connect(tyreIn); rumble.connect(bq(ctx, 'lowpass', 180)).connect(rug).connect(tyreIn);
  automate(rg.gain, (t) => 0.22 * Math.pow(vA(t) / 80, 1.2));
  automate(hg.gain, (t) => 0.12 * Math.pow(vA(t) / 80, 1.4));
  automate(rug.gain, (t) => 0.9 * Math.pow(vA(t) / 80, 1.1));
  const sfx = new Sfx({ ctx, input: tyreIn }); sfx.screech(0);
  const squeal = (t) => {
    let k = 0;
    for (const [s, e] of BRAKES) if (t > s - 0.05 && t < e + 0.2) k = Math.max(k, 0.55 * smooth((t - s + 0.05) / 0.08) * (t > e ? 1 - smooth((t - e) / 0.2) : 1));
    if (t > K.launch && t < K.launch + 1.1) k = Math.max(k, 0.7 * (1 - smooth((t - K.launch - 0.4) / 0.7)));
    if (t > K.launch && t < 99) k = Math.max(k, clamp((Math.abs(story.ddz(t)) - 2.5) / 6, 0, 0.35));
    return k;
  };
  automate(sfx._sq.gain, (t) => squeal(t) * 0.5, 0, 100);
  cues.push({ t: K.launch, end: K.launch + 1.1, bus: 'tyres', what: 'launch wheelspin on wet asphalt' });
  for (const [s, e] of BRAKES) cues.push({ t: s, end: e, bus: 'tyres', what: 'corner entry: braking squeal' });

  // ---- rain and wind: the game's storm bed + rain on the car (close) + wind from camera speed
  log('ambience');
  const rwIn = gainNode(ctx); rwIn.connect(stem.rainwind);
  const amb = new StormAmbience({ ctx, input: rwIn }, { wind: 1, surf: 0, thunder: 0, rain: 1 });
  amb.start(0.4);
  automate(amb.out.gain, (t) => {
    const b = t >= K.black && t < K.heroIn - 0.3 ? 0.25 + 0.75 * Math.exp(-(t - K.black) / 0.5) : t >= K.heroIn - 0.3 && t < K.heroIn + 0.3 ? 0.25 + 0.75 * smooth((t - K.heroIn + 0.3) / 0.6) : 1;
    return b * (1 - 0.35 * (1 - duck(0.6)(t)));
  });
  const drops = ctx.createBufferSource(); drops.buffer = noiseBuffer(ctx, 3, 'drops', 2); drops.loop = true; drops.start(0);
  const dg = gainNode(ctx, 0); drops.connect(bq(ctx, 'highpass', 2400, 0.6)).connect(bq(ctx, 'peaking', 4200, 1, 4)).connect(dg).connect(rwIn);
  automate(dg.gain, (t) => 0.2 * clamp(Math.pow(3 / Math.max(1.2, dA(t)), 1.4), 0, 1.6) * world(t));
  const windN = ctx.createBufferSource(); windN.buffer = noiseBuffer(ctx, 5, 'brown', 2); windN.loop = true; windN.start(0);
  const wlp = bq(ctx, 'lowpass', 900, 0.6), wg = gainNode(ctx, 0);
  windN.connect(wlp).connect(wg).connect(rwIn);
  automate(wg.gain, (t) => 0.35 * Math.pow(clamp(camA(t) / 80, 0, 1.3), 1.4) * world(t) * duck(0.6)(t));
  automate(wlp.frequency, (t) => 500 + 900 * clamp(camA(t) / 80, 0, 1));

  // ---- ocean: the game's surf, bigger in the wide shots
  const ocean = new StormAmbience({ ctx, input: stem.ocean }, { wind: 0, surf: 1, thunder: 0, rain: 0 });
  ocean.start(0.3);
  automate(ocean.out.gain, (t) => (0.55 + 0.75 * wideA(t)) * (t < K.launch ? 1 : 0.7) * (t >= K.black && t < K.heroIn ? 0.35 : 1) * duck(0.7)(t), 0, DURATION, 0.05);

  // ---- thunder: one roll per lightning strike, delayed by distance / 343 m/s
  log('thunder');
  const thunder = new StormAmbience({ ctx, input: stem.thunder }, { thunder: 1 });
  for (const [t, , dist, bolt] of LIGHTNING) {
    const strength = bolt ? clamp(1 - (dist - 180) / 520, 0.3, 1) : 0.32;
    const delay = dist / 343;
    thunder.thunder(t + delay, strength);
    cues.push({ t: +(t + delay).toFixed(3), bus: 'thunder', what: `thunder from the strike at ${t.toFixed(2)} s, ${dist} m away (${delay.toFixed(2)} s later)` });
  }

  // ---- the unseen car: a second engine, heard only through distance, Doppler and echo
  log('suspect');
  const susScript = [[0.2, 'start'], [2.0, { rpmTarget: 7350 }], [2.0, 1]];
  for (let t = 2.1; t < DURATION; t += 0.05) susScript.push([+t.toFixed(3), { rpmTarget: 7000 + 650 * Math.sin(t * 0.83) + 250 * Math.sin(t * 2.9) }]);
  const sus = new AudioWorkletNode(ctx, 'one1-engine', { outputChannelCount: [2], processorOptions: { script: susScript } });
  const susV = gainNode(ctx); CarSound.voice(ctx, sus, susV);
  const sDelay = ctx.createDelay(2.0), sAir = bq(ctx, 'lowpass', 20000, 0.5), sDist = gainNode(ctx, 0), sPan = ctx.createStereoPanner();
  susV.connect(sDelay).connect(sAir).connect(sDist).connect(sPan).connect(stem.suspect);
  // spray and wind of the pass, riding on the same path
  const sSpray = ctx.createBufferSource(); sSpray.buffer = noiseBuffer(ctx, 3, 'white', 1); sSpray.loop = true; sSpray.start(0);
  const sSprayG = gainNode(ctx, 0.0); sSpray.connect(bq(ctx, 'bandpass', 1800, 0.5)).connect(sSprayG).connect(sDelay);
  automate(sSprayG.gain, (t) => (t < K.launch ? 0.5 : 0.25));
  // a long echo off the bridge and the sea: far away it is mostly echo
  const ir = ctx.createBuffer(2, SR * 3, SR);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) { const t = i / SR; d[i] = (Math.random() * 2 - 1) * Math.exp(-t / 0.75) * (t < 0.03 ? 0 : 1); } }
  const verb = ctx.createConvolver(); verb.buffer = ir;
  const sWet = gainNode(ctx, 0);
  sAir.connect(sWet).connect(verb).connect(bq(ctx, 'lowpass', 2500)).connect(stem.suspect);
  const fine = (t) => (t > 11.5 && t < 14.5 ? 0.002 : STEP);
  const autoFine = (param, fn) => {
    param.setValueAtTime(fn(0), 0);
    for (let t = 0; t < DURATION;) { t += fine(t); param.linearRampToValueAtTime(fn(Math.min(t, DURATION)), Math.min(t, DURATION)); }
  };
  const sD = (t) => { if (t < K.launch) { const x = PARK.x - 4.4 + 85 * (t - K.passBy) - (PARK.x - 4.4); return Math.hypot(x, PARK.z - 1.9 - SUSPECT_LANE); } return sdA(t); };
  autoFine(sDelay.delayTime, (t) => Math.min(sD(t), 600) / 343);
  autoFine(sDist.gain, (t) => clamp(14 / Math.max(3.5, sD(t)), 0, 1.6) * (t > K.launch - 1 && t < K.launch + 3 ? 0.2 : 1) * world(t) * duck(0.6)(t));
  autoFine(sAir.frequency, (t) => Math.max(450, 19000 * Math.min(1, Math.pow(25 / Math.max(25, sD(t)), 1.25))));
  autoFine(sPan.pan, (t) => (t < K.launch ? spanA(t) : spanA(t) * 0.6));
  automate(sWet.gain, (t) => (t < K.launch ? 0.06 : 0.22) * world(t));
  cues.push({ t: K.passBy - 1.5, end: K.passBy + 2.5, bus: 'suspect', what: 'unseen car passes at 85 m/s: Doppler (variable delay), left to right, spray' });
  cues.push({ t: K.launch, end: K.black, bus: 'suspect', what: 'unseen car ahead: distant engine, mostly echo, never shown' });

  // ---- impacts and transitions (the game's Cinematic stingers)
  log('impacts');
  const full = new Cinematic({ ctx, input: stem.impacts }, { volume: 0.9 });
  const soft = new Cinematic({ ctx, input: stem.impacts }, { volume: 0.4 });
  const hit = (c, t, what) => { c.hit(t); cues.push({ t, bus: 'impacts', what }); };
  hit(soft, 2.99, 'soft hit: lightning bridges the studio card to the coastline');
  hit(full, K.lightsOn, 'hit: red and blue');
  hit(soft, K.catch, 'soft hit: the engine catches');
  full.riser(1.1, K.launch - 1.1); hit(full, K.launch, 'riser into hit: launch');
  hit(full, K.drop, 'hit: the drop');
  hit(full, K.peak, 'hit: the big lightning');
  hit(full, K.backIn, 'hit: back in after the muffled breakdown');
  full.riser(1.2, K.climax - 1.2); hit(full, K.climax, 'riser into hit: the final pursuit');
  full.riser(1.6, K.black - 1.6); cues.push({ t: K.black - 1.6, end: K.black, bus: 'impacts', what: 'riser cut dead by the smash cut to black' });
  hit(soft, K.heroIn, 'soft hit: back from black');
  hit(full, K.title, 'deep bass impact: title');
  hit(soft, K.cta, 'soft hit: call to action');
  // the pass-by: air displacement, sweeping left to right with the unseen car
  {
    const t = K.passBy, n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 1.2, 'white', 1);
    const bp = bq(ctx, 'bandpass', 500, 0.9), g = gainNode(ctx, 0), p = ctx.createStereoPanner();
    bp.frequency.setValueAtTime(350, t - 0.45); bp.frequency.exponentialRampToValueAtTime(2400, t); bp.frequency.exponentialRampToValueAtTime(420, t + 0.6);
    g.gain.setValueAtTime(0.0001, t - 0.45); g.gain.exponentialRampToValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    p.pan.setValueAtTime(-0.9, t - 0.45); p.pan.linearRampToValueAtTime(0.9, t + 0.25);
    n.connect(bp).connect(g).connect(p).connect(stem.impacts); n.start(t - 0.45);
    cues.push({ t: t - 0.45, end: t + 0.7, bus: 'impacts', what: 'pass-by air whoosh, left to right (whip-pan)' });
  }

  // ---- render
  log('rendering');
  const a = performance.now();
  const buf = await ctx.startRendering();
  await new Promise((r) => setTimeout(r, 400));   // let the last worklet messages arrive
  log(`rendered in ${((performance.now() - a) / 1000).toFixed(1)} s`);
  const channels = {};
  outputs.forEach((name, k) => { channels[name] = [buf.getChannelData(2 * k), buf.getChannelData(2 * k + 1)]; });

  // engine log for the picture: rpm at 100 Hz, pops (flames)
  const rate = 100, rpm = new Float32Array(DURATION * rate + 1);
  engLog.rpm.sort((x, y) => x[0] - y[0]);
  let j = 0;
  for (let i = 0; i < rpm.length; i++) {
    const t = i / rate;
    while (j < engLog.rpm.length - 1 && engLog.rpm[j + 1][0] <= t) j++;
    rpm[i] = engLog.rpm[j]?.[1] ?? 0;
  }
  cues.sort((x, y) => x.t - y.t);
  return { channels, log: { rate, rpm: Array.from(rpm, (v) => Math.round(v)), pops: engLog.pops }, cues };
}

// ---------------------------------------------------------------- the engine's script
/** [time, action] for the police engine worklet: start, parked revs, then drive mode. */
export function engineScript() {
  const s = [[K.crank, 'start']];
  for (const [t, th] of REVS) s.push([t, th]);
  // rev on the title impact: a blip and pops at the deep hit
  const thr = [[K.launch, 1]];
  for (const L of LIFTS) thr.push([L, 0], [L + 0.3, 1]);
  for (const [a, b] of BRAKES) thr.push([a, 0], [b + 0.25, 1]);
  for (const sh of gearbox.shifts) if (sh.type === 'up') thr.push([sh.t, 0], [sh.t + 0.07, 1]);
  thr.sort((x, y) => x[0] - y[0]);
  for (let t = K.launch; t < 99.6; t += 0.01) s.push([+t.toFixed(3), { rpmTarget: Math.round(gearbox.rpm(t)) }]);
  for (const [t, v] of thr) if (t < 99.6) s.push([t, v]);
  s.push([99.6, { rpmTarget: null }], [99.6, 0]);
  s.push([K.title - 0.42, 0.85], [K.title - 0.12, 0]);
  s.sort((x, y) => x[0] - y[0]);
  return s;
}
