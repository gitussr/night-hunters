// Game sound effects, all synthesized: crashes, tyre screech and the nitro hiss.
//
//   const sfx = new Sfx(bus);
//   sfx.impact(0.8);        // crash, 0..1 strength (metal crunch + thump + glass for big ones)
//   sfx.screech(0.5);       // every frame: tyre squeal level 0..1 (0 = silent)
//   sfx.nitro(true);        // nitro burning on/off (hiss + whoosh on ignition)
export class Sfx {
  constructor(bus, { volume = 1 } = {}) { this.bus = bus; this._volume = volume; }

  get ctx() { return this.bus.ctx; }
  get out() {
    if (!this._out) {
      this._out = this.ctx.createGain(); this._out.gain.value = this._volume;
      this._out.connect(this.bus.input);
    }
    return this._out;
  }
  setVolume(v) { this._volume = v; if (this._out) this._out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  _noiseBuf() {
    if (!this._nb) {
      const n = this.ctx.sampleRate * 2, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this._nb = b;
    }
    return this._nb;
  }
  _noise(loop = false) { const s = this.ctx.createBufferSource(); s.buffer = this._noiseBuf(); s.loop = loop; return s; }
  _bq(type, f, Q = 0.7) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; return b; }

  /** A crash. strength 0..1. */
  impact(strength = 0.5) {
    const s = Math.max(0.05, Math.min(1, strength)), ctx = this.ctx, t = ctx.currentTime + 0.005; this.out;
    // body thump
    const th = ctx.createOscillator(); th.frequency.setValueAtTime(90 + 40 * s, t); th.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const tg = ctx.createGain(); tg.gain.setValueAtTime(0.9 * s, t); tg.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    th.connect(tg).connect(this._out); th.start(t); th.stop(t + 0.4);
    // crunch: noise through a falling band-pass
    const n = this._noise(); const bp = this._bq('bandpass', 1800, 0.8);
    bp.frequency.setValueAtTime(2600, t); bp.frequency.exponentialRampToValueAtTime(400, t + 0.3 + 0.2 * s);
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.9 * s, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.35 + 0.3 * s);
    n.connect(bp).connect(ng).connect(this._out); n.start(t, Math.random()); n.stop(t + 0.8);
    // metal ring: a few inharmonic partials
    for (const f of [420, 663, 1130, 1790]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f * (0.9 + Math.random() * 0.2);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.05 * s, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.4 + 0.5 * s);
      o.connect(g).connect(this._out); o.start(t); o.stop(t + 1);
    }
    // big hits also break glass: bright tinkles after the crunch
    if (s > 0.55) for (let i = 0; i < 9; i++) {
      const tt = t + 0.04 + Math.random() * 0.35;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 3000 + Math.random() * 4000;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.04 * s, tt); g.gain.exponentialRampToValueAtTime(0.0005, tt + 0.12);
      o.connect(g).connect(this._out); o.start(tt); o.stop(tt + 0.15);
    }
  }

  /** Tyre squeal, call every frame with 0..1. */
  screech(level) {
    const ctx = this.ctx; this.out;
    if (!this._sq) {
      const n = this._noise(true), bp = this._bq('bandpass', 1500, 9), bp2 = this._bq('bandpass', 2300, 12);
      const g = ctx.createGain(); g.gain.value = 0;
      const wob = ctx.createOscillator(); wob.frequency.value = 7; const wd = ctx.createGain(); wd.gain.value = 90;
      wob.connect(wd); wd.connect(bp.frequency); wd.connect(bp2.frequency);
      n.connect(bp).connect(g); n.connect(bp2).connect(g); g.connect(this._out);
      n.start(); wob.start();
      this._sq = g;
    }
    this._sq.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.5, ctx.currentTime, 0.06);
  }

  /** Nitro burning on or off. */
  nitro(on) {
    if (on === this._nitroOn) return;
    this._nitroOn = on;
    const ctx = this.ctx, t = ctx.currentTime; this.out;
    if (!this._nh) {
      const n = this._noise(true), hp = this._bq('highpass', 2500), lp = this._bq('lowpass', 9000);
      const g = ctx.createGain(); g.gain.value = 0;
      n.connect(hp).connect(lp).connect(g).connect(this._out); n.start();
      this._nh = g;
    }
    this._nh.gain.setTargetAtTime(on ? 0.16 : 0, t, on ? 0.05 : 0.15);
    if (on) { // ignition whoosh
      const n = this._noise(), bp = this._bq('bandpass', 400, 1.5);
      bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(3500, t + 0.35);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.08); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      n.connect(bp).connect(g).connect(this._out); n.start(t, Math.random()); n.stop(t + 0.6);
    }
  }
}
