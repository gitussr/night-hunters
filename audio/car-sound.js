// Car sound module: One:1 twin-turbo V8 engine synth + police siren + air horn.
// Independent of the 3D car and of any level: give it an AudioBus and drive it.
//
//   const engine = new CarSound(bus);
//   await engine.start();                 // crank -> idle (call from a click/key)
//   engine.throttle(0.8);                 // every frame from the gas pedal, 0..1
//   engine.setRpm(gearboxRpm);            // optional drive mode: rpm from wheel speed
//   engine.setRpm(null);                  //   ...back to free-revving (neutral)
//   engine.rpm / .boost / .state / .cut   // read back for a tachometer
//   engine.onPop = (amp, bang) => {...}   // exhaust pops, e.g. car.flames.burst
//
// Option `destination` routes the car into any node instead of the bus input,
// e.g. a PannerNode so the car is heard from where it is in the level.
export const SIREN_MODES = ['off', 'wail', 'yelp', 'phaser', 'hilo'];

export class CarSound {
  constructor(bus, { volume = 1, pops = 0.85, destination = null } = {}) {
    this.bus = bus; this._dest = destination;
    this.ctx = null; this.node = null; this.output = null;
    this.rpm = 0; this.boost = 0; this.state = 'off'; this.cut = false;
    this.onPop = null;
    this.pops = pops; this.volume = volume;
    this._init = null;
  }

  init() { return (this._init ??= this._load()); }

  async _load() {
    const ctx = this.bus.ctx;
    await ctx.audioWorklet.addModule(new URL('./one1-engine-worklet.js', import.meta.url));
    const node = new AudioWorkletNode(ctx, 'one1-engine', { outputChannelCount: [2] });
    const output = ctx.createGain(); output.gain.value = this.volume;
    // where the car is relative to the listener: air absorption -> distance -> left/right (setPosition)
    const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 20000; air.Q.value = 0.5;
    const dist = ctx.createGain();
    const pan = ctx.createStereoPanner();
    output.connect(air).connect(dist).connect(pan).connect(this._dest ?? this.bus.input);
    this.space = { air, dist, pan };
    CarSound.voice(ctx, node, output);

    node.port.onmessage = (e) => {
      const d = e.data;
      if ('rpm' in d) { this.rpm = d.rpm; this.boost = d.boost; this.state = d.state; this.cut = d.cut; }
      if ('pop' in d && this.onPop) {
        // fire the visual when the sound actually leaves the speakers
        const lat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
        setTimeout(() => this.onPop?.(d.pop, d.bang), lat * 1000);
      }
    };
    node.port.postMessage({ pops: this.pops });
    this.ctx = ctx; this.node = node; this.output = output;
    this._buildSiren();
  }

  // worklet -> dry + short exterior reverb -> voicing EQ -> out
  static voice(ctx, node, out) {
    const len = Math.round(ctx.sampleRate * 0.9);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        d[i] = rnd() * Math.exp(-t / 0.16) * (t < 0.004 ? 0 : 1);
      }
      for (const [t, g] of [[0.011, 0.5], [0.019, 0.35], [0.031, 0.25]]) d[Math.round((t + c * 0.002) * ctx.sampleRate)] += g;
    }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const dry = ctx.createGain(); dry.gain.value = 0.75;   // trimmed to make room for the extra bass
    const wet = ctx.createGain(); wet.gain.value = 0.16;
    // voicing: deep low shelf, a sub peak, the raspy 'husky' band pulled down, and a dark top end
    const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 150; low.gain.value = 9;
    const sub = ctx.createBiquadFilter(); sub.type = 'peaking'; sub.frequency.value = 55; sub.Q.value = 1.0; sub.gain.value = 6;
    const rasp = ctx.createBiquadFilter(); rasp.type = 'peaking'; rasp.frequency.value = 1700; rasp.Q.value = 0.8; rasp.gain.value = -6;
    const top = ctx.createBiquadFilter(); top.type = 'highshelf'; top.frequency.value = 3000; top.gain.value = -8;
    node.connect(dry).connect(low);
    node.connect(verb).connect(wet).connect(low);
    low.connect(sub).connect(rasp).connect(top).connect(out);
  }

  // Police siren: two detuned oscillators swept by an LFO through a horn-speaker
  // band-pass. Modes: yelp / phaser. Plus an air horn of two dissonant tones.
  _buildSiren() {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    const horn = ctx.createBiquadFilter(); horn.type = 'bandpass'; horn.frequency.value = 1300; horn.Q.value = 0.8;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 380;
    const shaper = ctx.createWaveShaper();
    const cv = new Float32Array(1025); for (let i = 0; i < cv.length; i++) { const u = i / 512 - 1; cv[i] = Math.tanh(3 * u); }
    shaper.curve = cv;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square'; o2.detune.value = 9;
    const mix = ctx.createGain(); mix.gain.value = 0.35;
    o1.connect(mix); o2.connect(mix);
    const duck = ctx.createGain(); duck.gain.value = 1;   // lowered while someone talks (duckSiren)
    mix.connect(shaper).connect(horn).connect(hp).connect(out).connect(duck).connect(this.output);
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.connect(depth); depth.connect(o1.frequency); depth.connect(o2.frequency);
    const oscs = [o1, o2, lfo];
    const hornOut = ctx.createGain(); hornOut.gain.value = 0;
    const hf = ctx.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 520; hf.Q.value = 0.9;
    for (const f of [311, 370]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(hf); oscs.push(o); }
    hf.connect(hornOut).connect(this.output);
    for (const o of oscs) o.start();
    this.siren = { out, duck, o1, o2, lfo, depth, hornOut, oscs, mode: 'off' };
  }

  /** 'off' | 'wail' | 'yelp' | 'phaser' | 'hilo' (SIREN_MODES) */
  async setSiren(mode) {
    await this.init(); await this.ctx.resume();
    const S = this.siren, t = this.ctx.currentTime;
    S.mode = mode;
    // [lfo shape, lfo Hz, centre Hz, sweep Hz]
    const cfg = {
      wail:   ['sine', 0.22, 1050, 430],      // slow rise and fall, the classic long-distance siren
      yelp:   ['triangle', 3.6, 1050, 420],
      phaser: ['sawtooth', 11, 1250, 330],
      hilo:   ['square', 0.75, 800, 160],      // two-tone hi-lo, European style
    }[mode];
    if (!cfg) { S.out.gain.setTargetAtTime(0, t, 0.08); return; }
    S.lfo.type = cfg[0]; S.lfo.frequency.setValueAtTime(cfg[1], t);
    for (const o of [S.o1, S.o2]) o.frequency.setValueAtTime(cfg[2], t);
    S.depth.gain.setValueAtTime(cfg[3], t);
    S.out.gain.setTargetAtTime(0.32, t, 0.05);
  }
  /**
   * Place the car relative to the listener (drive-bys, AI police cars):
   * distance in metres, pan -1 (left) .. 1 (right), approach = speed towards the
   * listener in m/s (negative = moving away). The siren and horn get the Doppler
   * pitch shift; the whole car gets quieter and duller with distance.
   */
  setPosition({ distance = 0, pan = 0, approach = 0 } = {}) {
    if (!this.space) return;
    const t = this.ctx.currentTime, k = 0.025;
    this.space.dist.gain.setTargetAtTime(Math.min(1, 8 / Math.max(8, distance)), t, k);
    this.space.air.frequency.setTargetAtTime(Math.max(1200, 20000 * Math.min(1, 20 / Math.max(20, distance))), t, k);
    this.space.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, k);
    const v = Math.max(-150, Math.min(150, approach));
    this.setDoppler(1200 * Math.log2(343 / (343 - v)));
  }
  /** Shift siren and horn pitch by `cents` (Doppler). 0 = normal. */
  setDoppler(cents) {
    if (!this.siren) return;
    const t = this.ctx.currentTime;
    this.siren.oscs.forEach((o, i) => { if (i !== 2) o.detune.setTargetAtTime((i === 1 ? 9 : 0) + cents, t, 0.02); });  // skip the LFO
  }
  /** Lower the siren (e.g. while a voice talks): true = down to `level`, false = back to full. */
  duckSiren(on, level = 0.18) {
    if (!this.siren) return;
    this.siren.duck.gain.setTargetAtTime(on ? level : 1, this.ctx.currentTime, on ? 0.06 : 0.35);
  }
  async airHorn(on) { await this.init(); this.ctx.resume(); this.siren.hornOut.gain.setTargetAtTime(on ? 0.3 : 0, this.ctx.currentTime, 0.015); }

  async start() { await this.init(); await this.ctx.resume(); this.node.port.postMessage({ cmd: 'start' }); }
  stop() { this.node?.port.postMessage({ cmd: 'stop' }); }
  get running() { return this.state === 'running' || this.state === 'cranking'; }
  /** Gas pedal 0..1. */
  throttle(v) { this.node?.port.postMessage({ throttle: v }); }
  /** Drive mode: engine rpm from the game (wheel speed x gear ratio). null = free-rev. */
  setRpm(rpm) { this.node?.port.postMessage({ rpmTarget: rpm }); }
  setPops(v) { this.pops = v; this.node?.port.postMessage({ pops: v }); }
  setVolume(v) { this.volume = v; if (this.output) this.output.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Lower the whole car (engine, siren, horn) under a voice: true = down to `level`, false = back. */
  duckEngine(on, level = 0.4) {
    if (!this.output) return;
    this.output.gain.setTargetAtTime(this.volume * (on ? level : 1), this.ctx.currentTime, on ? 0.08 : 0.4);
  }

  // Rev sequence modelled on the reference video: sharp blips, a part-throttle
  // rev, a limiter hold, then two more blips (lift-offs give pops and flames).
  revShow() {
    this.node?.port.postMessage({ script: [
      [0, 1], [0.22, 0], [1.3, 1], [1.55, 0], [2.5, 1], [2.85, 0], [3.9, 0.6], [4.5, 0],
      [5.4, 1], [7.0, 0], [8.1, 1], [8.33, 0], [9.2, 1], [9.5, 0],
    ] });
  }

  /** Remove the car from the mix (e.g. when the level unloads). */
  dispose() {
    if (!this.node) return;
    for (const o of this.siren.oscs) o.stop();
    this.node.port.onmessage = null; this.node.port.close?.();
    this.node.disconnect(); this.output.disconnect();
    this.node = null; this.output = null; this._init = null; this.state = 'off';
  }
}
