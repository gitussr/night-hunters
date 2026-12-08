// AI police voice: lines made with Sarvam text-to-speech (tools/gen-police-voice.mjs),
// played through a radio, the roof loudspeaker, or close and clean inside the car.
//
//   const police = new PoliceVoice(bus);
//   police.say('weasley.backup');                    // a random line from a group (see audio/police-lines.js)
//   police.say('speaker');                           // ...or from every group that starts with 'speaker.'
//   police.say('speaker-pullover-1');                // ...or one line by id
//   police.chat('mcgregor.backup', 'weasley.backup'); // an exchange, one after the other
//   police.onLine = (line) => showSubtitle(VOICES[line.who].name, line.text);
//
// Clips load from audio/voice/<id>.wav. A missing clip falls back to the
// browser's own speech voice (without the effect), so new lines can be tried
// before the generator is run again.
import { LINES } from './police-lines.js';

const BASE = new URL('./voice/', import.meta.url);
// two queues: 'talk' (radio and in-car conversation, one line at a time) and 'speaker' (roof loudspeaker)
const SLOT = (line) => (line.channel === 'speaker' ? 'speaker' : 'talk');

export class PoliceVoice {
  constructor(bus, { volume = 1.4 } = {}) {
    this.bus = bus;
    this._volume = volume;
    this._buffers = new Map();   // id -> Promise<AudioBuffer | null>
    this._last = new Map();      // group -> last id, to avoid repeats
    this._busy = { talk: null, speaker: null };
    this._queue = { talk: [], speaker: [] };
    this._scene = null;          // name of the chit-chat scene playing, or null
    this.onLine = null;          // (line) => {} when a line starts
    this.onEnd = null;           // (line) => {} when it ends
  }

  /** True while a line plays or more lines are waiting in an exchange. */
  get speaking() { return !!(this._busy.talk || this._busy.speaker || this._queue.talk.length || this._queue.speaker.length); }
  /** True while the talk channel (radio or in-car) is in use. */
  get talking() { return !!(this._busy.talk || this._queue.talk.length); }
  /** Name of the chit-chat scene playing, or null. */
  get scene() { return this._scene; }
  setVolume(v) { this._volume = v; if (this._out) this._out.gain.setTargetAtTime(v, this.bus.ctx.currentTime, 0.05); }

  /** Start loading every clip (call after the first click so decoding has a context). */
  preload() { for (const l of LINES) this._load(l.id); }

  /** Say a line from a group, or a line by id. Returns the line, or null. */
  say(groupOrId) {
    const line = this._pick(groupOrId);
    if (!line) return null;
    const ch = SLOT(line);
    if (this._busy[ch]) {
      if (ch === 'speaker') this._stop(ch);          // the officer cuts himself off
      else { if (this._queue[ch].length < 4) this._queue[ch].push(line); return line; }  // the radio waits its turn
    }
    this._play(line);
    return line;
  }

  /** Say several lines in turn (a radio exchange). Each item is a group or an id. */
  chat(...keys) {
    const lines = keys.map((k) => this._pick(k)).filter(Boolean);
    if (!lines.length) return [];
    if (lines.some((l) => SLOT(l) === 'talk') && this.talking) return [];  // channel busy: skip, don't pile up
    const [first, ...rest] = lines;
    this.say(first.id);
    this._queue[SLOT(first)].push(...rest);
    return lines;
  }

  /** Play a whole chit-chat scene (see SCENES in police-lines.js). False if the channel is busy. */
  playScene(name) {
    if (this.talking) return false;
    const ids = LINES.filter((l) => l.group === `scene.${name}`).map((l) => l.id);
    if (!ids.length) return false;
    this.chat(...ids);
    this._scene = name;
    return true;
  }

  /** Place the roof loudspeaker relative to the listener: metres away, pan -1..1. ({} = right here) */
  speakerPosition({ distance = 0, pan = 0 } = {}) {
    if (!this._spkGain) this.out;
    const t = this.bus.ctx.currentTime;
    this._spkGain.gain.setTargetAtTime(Math.min(1, 10 / Math.max(10, distance)), t, 0.05);
    this._spkPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
  }

  /** Cut whatever is on the talk channel right now (a scene, an exchange). */
  interrupt() { this._queue.talk = []; this._stop('talk'); }

  stop() { this._queue.talk = []; this._queue.speaker = []; this._stop('talk'); this._stop('speaker'); }

  // ---------------------------------------------------------------------------

  _pick(key) {
    const byId = LINES.find((l) => l.id === key);
    if (byId) return byId;
    const pool = LINES.filter((l) => l.group === key || l.group.startsWith(key + '.'));
    if (!pool.length) return null;
    const last = this._last.get(key);
    const choices = pool.length > 1 ? pool.filter((l) => l.id !== last) : pool;
    const line = choices[Math.floor(Math.random() * choices.length)];
    this._last.set(key, line.id);
    return line;
  }

  _load(id) {
    if (!this._buffers.has(id)) {
      const ctx = this.bus.ctx;
      this._buffers.set(id, fetch(new URL(`${id}.wav`, BASE))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => this._level(buf))
        .catch(() => null));
    }
    return this._buffers.get(id);
  }

  // Bring every clip to the same speech loudness (the recordings vary by ~6 dB,
  // McGregor's run quieter), measured over the voiced parts only.
  _level(buf, targetDb = -16) {
    let sum = 0, n = 0, peak = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; if (a > 0.02) { sum += d[i] * d[i]; n++; } }
    }
    if (!n) return buf;
    const rmsDb = 10 * Math.log10(sum / n);
    const g = Math.min(10 ** ((targetDb - rmsDb) / 20), 4);   // float buffers: peaks over 1 are fine, the effect chain clips them
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= g; }
    return buf;
  }

  get out() {
    if (!this._out) {
      const ctx = this.bus.ctx;
      this._out = ctx.createGain(); this._out.gain.value = this._volume;
      this._out.connect(this.bus.input);
      this._radioIn = this._buildRadio(ctx);
      this._cabinIn = this._buildCabin(ctx);
      this._speakerIn = this._buildSpeaker(ctx);
      // call tones (dialling, alert, connect, hang-up) sound like they come through the radio too
      this._sfxIn = ctx.createGain(); this._sfxIn.gain.value = 2.5;
      this._sfxIn.connect(this._filter(ctx, 'highpass', 300)).connect(this._filter(ctx, 'lowpass', 3400)).connect(this._out);
    }
    return this._out;
  }

  async _play(line) {
    const ch = SLOT(line);
    const token = {}; this._busy[ch] = token;
    const buf = await this._load(line.id);
    if (this._busy[ch] !== token) return;            // stopped while loading
    this.onLine?.(line);
    if (!buf) return this._speakFallback(line, token);

    const ctx = this.bus.ctx; this.out;
    const t = ctx.currentTime + 0.02;
    const src = ctx.createBufferSource(); src.buffer = buf;
    let start = t, end = t + buf.duration;
    const extras = [];
    if (line.channel === 'radio') {
      // first line of an exchange opens the call: dialling (McGregor) or an alert (Weasley), then a connect beep
      let s = t;
      if (!this._call) { this._call = this._openCall(line.who, t); s = this._call.ready; }
      extras.push(this._squelch(s, 0.13));
      start = s + 0.11; end = start + buf.duration;
      extras.push(this._beep(end + 0.03), this._squelch(end + 0.16, 0.09));
      end += 0.3;
    }
    src.connect({ radio: this._radioIn, cabin: this._cabinIn, speaker: this._speakerIn }[line.channel]);
    src.start(start);
    token.nodes = [src, ...extras];
    setTimeout(() => this._finish(ch, token, line), (end - ctx.currentTime) * 1000 + 60);
  }

  _finish(ch, token, line) {
    if (this._busy[ch] !== token) return;
    this._busy[ch] = null;
    this.onEnd?.(line);
    const next = this._queue[ch].shift();
    if (next) setTimeout(() => this._play(next), 350);
    else if (ch === 'talk') { this._closeCall(); this._scene = null; }   // exchange over: hang-up beep, static stops
  }

  _stop(ch) {
    const token = this._busy[ch];
    if (!token) return;
    this._busy[ch] = null;
    for (const n of token.nodes ?? []) { try { n.stop(); } catch {} }
    if (token.utterance) speechSynthesis.cancel();
    if (ch === 'talk') { this._closeCall(true); this._scene = null; }
  }

  // ---- the radio call: open channel static, dialling / alert, connect and hang-up beeps ----

  _openCall(who, t) {
    const ctx = this.bus.ctx, nodes = [];
    // open-channel static with a slow flutter, for the whole exchange
    const bed = ctx.createBufferSource(); bed.buffer = this._noiseBuffer(); bed.loop = true;
    const bedGain = ctx.createGain(); bedGain.gain.value = 0;
    bedGain.gain.setTargetAtTime(0.09, t, 0.05);
    const flutter = ctx.createOscillator(); flutter.frequency.value = 5.3;
    const fDepth = ctx.createGain(); fDepth.gain.value = 0.03;
    flutter.connect(fDepth).connect(bedGain.gain);
    bed.connect(this._filter(ctx, 'bandpass', 2600, 0.5)).connect(bedGain).connect(this._out);
    bed.start(t, Math.random()); flutter.start(t);
    nodes.push(bed, flutter);

    let at = t + 0.05;
    if (who === 'mcgregor') {
      // McGregor calls control: dials a number (DTMF), one ring-back, then connect
      const ROW = [697, 770, 852, 941], COL = [1209, 1336, 1477];
      for (let i = 0; i < 7; i++) {
        const d = i === 0 ? 9 : Math.floor(Math.random() * 12);
        nodes.push(...this._tone(at, [ROW[Math.floor(d / 3)], COL[d % 3]], 0.085, 0.09));
        at += 0.085 + 0.055 + (i === 2 ? 0.12 : 0);
      }
      at += 0.15;
      nodes.push(...this._tone(at, [440, 480], 0.55, 0.06));   // ring-back
      at += 0.75;
    } else {
      // control calls the car: three-beep priority alert, then connect
      for (let i = 0; i < 3; i++) { nodes.push(...this._tone(at, [1050], 0.14, 0.1, 'square')); at += 0.22; }
      at += 0.12;
    }
    // connect beep: quick rising pair + a burst of squelch
    nodes.push(...this._tone(at, [880], 0.07, 0.09), ...this._tone(at + 0.08, [1320], 0.09, 0.09));
    at += 0.2;
    nodes.push(this._squelch(at, 0.1));
    return { nodes, bedGain, ready: at + 0.1 };
  }

  _closeCall(now = false) {
    const call = this._call;
    if (!call) return;
    this._call = null;
    const ctx = this.bus.ctx, t = ctx.currentTime + 0.02;
    if (now) { for (const n of call.nodes) { try { n.stop(); } catch {} } return; }
    // hang-up: falling pair, a click of squelch, static fades away
    this._tone(t + 0.05, [1320], 0.07, 0.08); this._tone(t + 0.13, [660], 0.12, 0.08);
    this._squelch(t + 0.27, 0.06);
    call.bedGain.gain.setTargetAtTime(0, t + 0.3, 0.05);
    for (const n of call.nodes) { try { n.stop(t + 0.7); } catch {} }
  }

  /** A short beep made of one or more sine (or square) tones, through the radio band. */
  _tone(t, freqs, dur, level, type = 'sine') {
    const ctx = this.bus.ctx, g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.005);
    g.gain.setValueAtTime(level, t + dur - 0.008);
    g.gain.linearRampToValueAtTime(0, t + dur);
    g.connect(this._sfxIn);
    return freqs.map((f) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      o.connect(g); o.start(t); o.stop(t + dur + 0.01);
      return o;
    });
  }

  _speakFallback(line, token) {
    if (!('speechSynthesis' in window)) return this._finish(SLOT(line), token, line);
    const u = new SpeechSynthesisUtterance(line.text);
    u.rate = 1.05; u.pitch = line.who === 'weasley' ? 1.2 : 0.8;
    u.onend = u.onerror = () => this._finish(SLOT(line), token, line);
    token.utterance = u;
    speechSynthesis.speak(u);
  }

  // ---- effect chains ----

  _shaper(ctx, k) {
    const s = ctx.createWaveShaper(), c = new Float32Array(2049);
    for (let i = 0; i < c.length; i++) { const x = i / 1024 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    s.curve = c; s.oversample = '2x'; return s;
  }
  _filter(ctx, type, f, Q = 0.7, gain = 0) {
    const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.gain.value = gain; return b;
  }

  // inside the car: full voice, a touch of low cut and a short cabin reflection
  _buildCabin(ctx) {
    const input = ctx.createGain(); input.gain.value = 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    const body = input.connect(this._filter(ctx, 'highpass', 140, 0.7))
      .connect(this._filter(ctx, 'lowpass', 7500, 0.7))
      .connect(this._filter(ctx, 'peaking', 2500, 1.0, 3))
      .connect(comp);
    const dry = ctx.createGain(); dry.gain.value = 2.8;
    const refl = ctx.createDelay(0.1); refl.delayTime.value = 0.017;
    const reflGain = ctx.createGain(); reflGain.gain.value = 0.45;
    body.connect(dry).connect(this._out);
    body.connect(refl).connect(this._filter(ctx, 'lowpass', 3000)).connect(reflGain).connect(this._out);
    return input;
  }

  // car radio: narrow band, a bit of grit, steady level
  _buildRadio(ctx) {
    const input = ctx.createGain(); input.gain.value = 1.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -28; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.12;
    const out = ctx.createGain(); out.gain.value = 1.5;
    input.connect(this._filter(ctx, 'highpass', 420, 0.9))
      .connect(this._filter(ctx, 'lowpass', 2900, 0.9))
      .connect(this._filter(ctx, 'peaking', 1700, 1.2, 7))
      .connect(this._shaper(ctx, 3.5))
      .connect(comp).connect(out).connect(this._out);
    return input;
  }

  // roof loudspeaker: horn-like mids, hard clipping, slap echo off the bridge
  _buildSpeaker(ctx) {
    const input = ctx.createGain(); input.gain.value = 2.2;
    const horn = input.connect(this._filter(ctx, 'highpass', 600, 0.8))
      .connect(this._filter(ctx, 'lowpass', 3600, 1.1))
      .connect(this._filter(ctx, 'peaking', 1400, 1.0, 9))
      .connect(this._shaper(ctx, 6));
    const dry = ctx.createGain(); dry.gain.value = 0.9;
    const delay = ctx.createDelay(1); delay.delayTime.value = 0.13;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const wet = ctx.createGain(); wet.gain.value = 0.6;
    const damp = this._filter(ctx, 'lowpass', 2200);
    // where the loudspeaker is (speakerPosition): distance gain, then left/right
    this._spkGain = ctx.createGain(); this._spkPan = ctx.createStereoPanner();
    this._spkGain.connect(this._spkPan).connect(this._out);
    horn.connect(dry).connect(this._spkGain);
    horn.connect(delay).connect(damp).connect(fb).connect(delay);
    damp.connect(wet).connect(this._spkGain);
    return input;
  }

  _noiseBuffer() {
    if (!this._noiseBuf) {
      const ctx = this.bus.ctx, n = ctx.sampleRate * 2;
      this._noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    return this._noiseBuf;
  }
  _noise(t, dur, level, f, Q) {
    const ctx = this.bus.ctx;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(); src.loop = true;
    const g = ctx.createGain(); g.gain.value = level;
    src.connect(this._filter(ctx, 'bandpass', f, Q)).connect(g).connect(this._out);
    src.start(t, Math.random()); src.stop(t + dur);
    return src;
  }
  _squelch(t, dur) { return this._noise(t, dur, 0.5, 2200, 0.6); }
  _beep(t) {
    const ctx = this.bus.ctx;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(1250, t); o.frequency.setValueAtTime(1650, t + 0.06);
    const g = ctx.createGain(); g.gain.value = 0.06;
    o.connect(this._filter(ctx, 'lowpass', 3000)).connect(g).connect(this._out);
    o.start(t); o.stop(t + 0.12);
    return o;
  }
}
