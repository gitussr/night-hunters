// Police helicopter overhead, synthesized: the "wop-wop" of the main rotor, the
// buzz of the tail rotor, the turbine whine and the downwash roar. Never seen,
// only heard (and its searchlight seen), so the player believes it is up there.
//
//   const heli = new HelicopterSound(bus);
//   heli.start();                                  // fades in
//   heli.setPosition({ distance, pan, approach }); // every frame (metres, -1..1, m/s towards you)
//   heli.stop();                                   // fades out
export class HelicopterSound {
  constructor(bus, { volume = 0.9, rotorHz = 9.5 } = {}) {
    this.bus = bus; this._volume = volume; this.rotorHz = rotorHz;
    this.on = false;
  }

  get ctx() { return this.bus.ctx; }

  _build() {
    if (this.out) return;
    const ctx = this.ctx;
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(0, Math.random() * 2); return s; };
    const bq = (type, f, Q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; return b; };

    // output: presence (fade) -> distance -> air absorption -> pan -> bus
    this.out = ctx.createGain(); this.out.gain.value = 0;
    this.dist = ctx.createGain(); this.dist.gain.value = 0.2;
    this.air = bq('lowpass', 6000);
    this.pan = ctx.createStereoPanner();
    this.out.connect(this.dist).connect(this.air).connect(this.pan).connect(this.bus.input);

    // main rotor: sharp pulses (a sine LFO through a "peaks only" curve) gate a thump and a slap
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = this.rotorHz;
    const peaks = ctx.createWaveShaper(), curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = i / 511.5 - 1; curve[i] = Math.pow(Math.max(0, x), 7); }
    peaks.curve = curve;
    this.lfo.connect(peaks);
    // the thump: low body
    const thumpGate = ctx.createGain(); thumpGate.gain.value = 0;
    peaks.connect(thumpGate.gain);
    const thump = ctx.createOscillator(); thump.type = 'sine'; thump.frequency.value = 58;
    const thumpNoise = noise(), tlp = bq('lowpass', 220);
    const tg = ctx.createGain(); tg.gain.value = 1.4;
    thump.connect(tg); thumpNoise.connect(tlp).connect(tg);
    tg.connect(thumpGate).connect(this.out);
    // the blade slap: mid-band crack on each pass
    const slapGate = ctx.createGain(); slapGate.gain.value = 0;
    peaks.connect(slapGate.gain);
    const slap = noise(), sbp = bq('bandpass', 650, 0.9);
    const sg = ctx.createGain(); sg.gain.value = 0.7;
    slap.connect(sbp).connect(sg).connect(slapGate).connect(this.out);
    // tail rotor: fast buzzy pulses
    this.tail = ctx.createOscillator(); this.tail.type = 'square'; this.tail.frequency.value = 52;
    const tailBp = bq('bandpass', 420, 2), tailG = ctx.createGain(); tailG.gain.value = 0.05;
    this.tail.connect(tailBp).connect(tailG).connect(this.out);
    // turbine whine
    this.whine = ctx.createOscillator(); this.whine.type = 'sine'; this.whine.frequency.value = 1180;
    this.whine2 = ctx.createOscillator(); this.whine2.type = 'sine'; this.whine2.frequency.value = 2365;
    const wg = ctx.createGain(); wg.gain.value = 0.018; const wg2 = ctx.createGain(); wg2.gain.value = 0.008;
    this.whine.connect(wg).connect(this.out); this.whine2.connect(wg2).connect(this.out);
    // downwash roar: steady broadband wind, swelling with the rotor
    const wash = noise(), wlp = bq('lowpass', 900), whp = bq('highpass', 80);
    this.washG = ctx.createGain(); this.washG.gain.value = 0.22;
    wash.connect(whp).connect(wlp).connect(this.washG).connect(this.out);

    for (const o of [this.lfo, thump, this.tail, this.whine, this.whine2]) o.start();
  }

  start(fade = 3) { this._build(); this.on = true; this.out.gain.setTargetAtTime(this._volume, this.ctx.currentTime, fade / 3); }
  stop(fade = 4) { if (!this.out) return; this.on = false; this.out.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3); }
  setVolume(v) { this._volume = v; if (this.on && this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }

  /** Where it is: distance in metres (include its height), pan -1..1, approach m/s (+ = closing). */
  setPosition({ distance = 60, pan = 0, approach = 0 } = {}) {
    if (!this.out) return;
    const t = this.ctx.currentTime, k = 0.1;
    this.dist.gain.setTargetAtTime(Math.min(1.2, 30 / Math.max(15, distance)), t, k);
    this.air.frequency.setTargetAtTime(Math.max(700, 9000 * Math.min(1, 40 / Math.max(40, distance))), t, k);
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)) * 0.8, t, k);
    const dop = 343 / (343 - Math.max(-60, Math.min(60, approach)));
    this.lfo.frequency.setTargetAtTime(this.rotorHz * dop, t, k);
    this.whine.frequency.setTargetAtTime(1180 * dop, t, k);
    this.whine2.frequency.setTargetAtTime(2365 * dop, t, k);
    this.tail.frequency.setTargetAtTime(52 * dop, t, k);
    // close overhead the downwash takes over
    this.washG.gain.setTargetAtTime(0.18 + 0.5 * Math.max(0, 1 - distance / 70), t, k);
  }
}
