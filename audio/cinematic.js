// Movie-style stingers, all synthesized (no files):
//
//   const fx = new Cinematic(bus);
//   fx.pursuit();   // a rising whoosh into a deep hit: the chase starts
//   fx.resolve();   // a low, warm chord that fades: the chase is over
//   fx.hit();       // just the hit
//
// Everything goes through a shared hall-like echo so it sits behind the scene.
export class Cinematic {
  constructor(bus, { volume = 0.9 } = {}) {
    this.bus = bus;
    this._volume = volume;
  }

  setVolume(v) { this._volume = v; if (this._out) this._out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  get ctx() { return this.bus.ctx; }

  get out() {
    if (!this._out) {
      const ctx = this.ctx;
      this._out = ctx.createGain(); this._out.gain.value = this._volume;
      this._out.connect(this.bus.input);
      // a cheap hall: three damped feedback delays in parallel
      this._hall = ctx.createGain(); this._hall.gain.value = 0.5;
      for (const [d, fb] of [[0.083, 0.55], [0.127, 0.5], [0.191, 0.45]]) {
        const dl = ctx.createDelay(1); dl.delayTime.value = d;
        const g = ctx.createGain(); g.gain.value = fb;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
        this._hall.connect(dl).connect(lp).connect(g).connect(dl);
        lp.connect(this._out);
      }
    }
    return this._out;
  }

  _send(node, dry = 1, wet = 0.6) {
    const ctx = this.ctx, a = ctx.createGain(), b = ctx.createGain();
    a.gain.value = dry; b.gain.value = wet;
    node.connect(a).connect(this.out); node.connect(b).connect(this._hall);
  }

  _noise(dur) {
    const ctx = this.ctx, n = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    return src;
  }

  /** Rising whoosh over `dur` seconds, ending at time t + dur. */
  riser(dur = 1.1, t = this.ctx.currentTime + 0.02) {
    const ctx = this.ctx; this.out;
    const src = this._noise(dur);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.5;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(5000, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + dur * 0.95); g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(bp).connect(g); this._send(g, 0.8, 0.5);
    // a rising tone under it
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(80, t); o.frequency.exponentialRampToValueAtTime(320, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.08, t + dur * 0.95); og.gain.linearRampToValueAtTime(0, t + dur);
    const olp = ctx.createBiquadFilter(); olp.type = 'lowpass'; olp.frequency.value = 900;
    o.connect(olp).connect(og); this._send(og, 1, 0.4);
    src.start(t); o.start(t); o.stop(t + dur + 0.05);
    return t + dur;
  }

  /** Deep cinematic hit: sub drop, a body thump and a burst of air. */
  hit(t = this.ctx.currentTime + 0.02) {
    const ctx = this.ctx; this.out;
    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(110, t); sub.frequency.exponentialRampToValueAtTime(32, t + 1.4);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.9, t); sg.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    sub.connect(sg); this._send(sg, 1, 0.25);
    const air = this._noise(1.2);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3000, t); lp.frequency.exponentialRampToValueAtTime(200, t + 1);
    const ag = ctx.createGain();
    ag.gain.setValueAtTime(0.6, t); ag.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    air.connect(lp).connect(ag); this._send(ag, 0.7, 0.9);
    sub.start(t); sub.stop(t + 2.3); air.start(t);
  }

  /** Riser into hit: the chase starts. */
  pursuit() { this.hit(this.riser(1.1)); }

  /** A low, warm minor chord that swells and fades: the chase is over. */
  resolve(t = this.ctx.currentTime + 0.05) {
    const ctx = this.ctx; this.out;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    lp.connect(g); this._send(g, 0.8, 0.9);
    for (const f of [73.4, 110, 146.8, 174.6, 220]) {   // D minor, spread wide
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
        o.connect(lp); o.start(t); o.stop(t + 5.1);
      }
    }
  }
}
