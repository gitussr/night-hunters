// Storm ambience module: gusting wind, heavy surf and thunder.
// Independent of the car and of any visual scene, so any level can use it.
//
//   const amb = new StormAmbience(bus, { surf: 0 });   // e.g. an inland level: no sea
//   amb.start();                                       // fades in (after audio unlock)
//   amb.thunder(delaySec, strength0to1);               // from your own lightning, or:
//   amb.startAutoThunder({ onStrike: (strength, delay) => flashSky(strength) });
//   amb.setLevel('wind', 0.5); amb.stop(3); amb.dispose();
//
// Layers: wind (band-passed gusts + whistle), surf (low swelling roar), rain
// (hiss of heavy rain on hard ground, off unless asked for), thunder.
export class StormAmbience {
  constructor(bus, { volume = 1, wind = 1, surf = 1, thunder = 1, rain = 0, destination = null } = {}) {
    this.bus = bus; this._dest = destination;
    this.volume = volume; this.levels = { wind, surf, thunder, rain };
    this.ctx = null; this.out = null; this.bed = null; this._auto = null;
  }

  _graph() {
    if (this.out) return;
    const ctx = this.ctx = this.bus.ctx;
    this.out = ctx.createGain(); this.out.gain.value = this.volume;
    this.out.connect(this._dest ?? this.bus.input);
    this.thunderBus = ctx.createGain(); this.thunderBus.gain.value = this.levels.thunder;
    this.thunderBus.connect(this.out);
  }

  /** Fade the wind + surf bed in over `fade` seconds. */
  start(fade = 2) {
    this._graph();
    if (!this.bed) this._buildBed();
    this.bed.out.gain.setTargetAtTime(1, this.ctx.currentTime, fade);
  }
  /** Fade the bed out (thunder already scheduled still plays). */
  stop(fade = 2) { if (this.bed) this.bed.out.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3); this.stopAutoThunder(); }

  _buildBed() {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const buf = ctx.createBuffer(2, sr * 6, sr); // looping brown-ish noise
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let b = 0; for (let i = 0; i < d.length; i++) { b = b * 0.985 + (Math.random() * 2 - 1) * 0.15; d[i] = b; } }
    const nodes = [];
    const src = (rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random() * 5); nodes.push(s); return s; };
    const osc = (f) => { const o = ctx.createOscillator(); o.frequency.value = f; o.start(); nodes.push(o); return o; };
    const out = ctx.createGain(); out.gain.value = 0; out.connect(this.out);
    // wind: band-passed noise with slow gusts + a faint whistle
    const windLvl = ctx.createGain(); windLvl.gain.value = this.levels.wind; windLvl.connect(out);
    const wind = ctx.createBiquadFilter(); wind.type = 'bandpass'; wind.frequency.value = 420; wind.Q.value = 0.6;
    const wg = ctx.createGain(); wg.gain.value = 0.35;
    src(1.6).connect(wind).connect(wg).connect(windLvl);
    const gust = osc(0.09); const gd = ctx.createGain(); gd.gain.value = 0.22;
    gust.connect(gd).connect(wg.gain);
    const gust2 = osc(0.13); const gd2 = ctx.createGain(); gd2.gain.value = 260;
    gust2.connect(gd2).connect(wind.frequency);
    const wh = ctx.createBiquadFilter(); wh.type = 'bandpass'; wh.frequency.value = 1150; wh.Q.value = 9;
    const whg = ctx.createGain(); whg.gain.value = 0.05; src(1.9).connect(wh).connect(whg).connect(windLvl);
    gust.connect(gd).connect(whg.gain);
    // surf: low roar swelling with the waves
    const surfLvl = ctx.createGain(); surfLvl.gain.value = this.levels.surf; surfLvl.connect(out);
    const surf = ctx.createBiquadFilter(); surf.type = 'lowpass'; surf.frequency.value = 520;
    const sg = ctx.createGain(); sg.gain.value = 0.55;
    src(0.8).connect(surf).connect(sg).connect(surfLvl);
    const swell = osc(0.11); const sd = ctx.createGain(); sd.gain.value = 0.4;
    swell.connect(sd).connect(sg.gain);
    // rain: bright white-noise hiss with a slow swell, plus random close drops
    const rainLvl = ctx.createGain(); rainLvl.gain.value = this.levels.rain; rainLvl.connect(out);
    const wbuf = ctx.createBuffer(2, sr * 3, sr);
    for (let c = 0; c < 2; c++) { const d = wbuf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.0015 ? 3 : 0.5); }
    const rs = ctx.createBufferSource(); rs.buffer = wbuf; rs.loop = true; rs.start(0, Math.random() * 2); nodes.push(rs);
    const rhp = ctx.createBiquadFilter(); rhp.type = 'highpass'; rhp.frequency.value = 900;
    const rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 7000;
    const rg = ctx.createGain(); rg.gain.value = 0.22;
    rs.connect(rhp).connect(rlp).connect(rg).connect(rainLvl);
    const rsw = osc(0.07); const rsd = ctx.createGain(); rsd.gain.value = 0.06; rsw.connect(rsd).connect(rg.gain);
    this.bed = { out, nodes, wind: windLvl, surf: surfLvl, rain: rainLvl };
  }

  setVolume(v) { this.volume = v; if (this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }
  /** Lower wind, surf and thunder under a voice: true = down to `level`, false = back. */
  duck(on, level = 0.35) { if (this.out) this.out.gain.setTargetAtTime(this.volume * (on ? level : 1), this.ctx.currentTime, on ? 0.1 : 0.5); }
  /** layer: 'wind' | 'surf' | 'thunder', level 0..1+ */
  setLevel(layer, v) {
    this.levels[layer] = v;
    const node = layer === 'thunder' ? this.thunderBus : this.bed?.[layer];
    if (node) node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.3);
  }

  /** Thunder: a crack for close strikes, then a long rolling rumble. delay = distance / 343. */
  thunder(delay = 0, strength = 0.6) {
    this._graph();
    const ctx = this.ctx, sr = ctx.sampleRate, dur = 4 + 4 * strength;
    const buf = ctx.createBuffer(2, Math.round(sr * dur), sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c); let b = 0, env = 0;
      const bursts = []; for (let k = 0; k < 7; k++) bursts.push([Math.random() * dur * 0.7, 0.3 + Math.random() * 0.9]);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        b = b * 0.97 + (Math.random() * 2 - 1) * 0.2;
        env = 0;
        for (const [t0, a] of bursts) if (t > t0) env += a * Math.exp(-(t - t0) / 0.9) * Math.min(1, (t - t0) / 0.15);
        env *= Math.min(1, t / 0.05) * Math.exp(-t / (dur * 0.45));
        const crack = t < 0.35 ? (Math.random() * 2 - 1) * Math.exp(-t / 0.06) * strength * strength * 1.6 : 0;
        d[i] = b * env * 0.9 + crack;
      }
    }
    const s = ctx.createBufferSource(); s.buffer = buf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 250 + 1600 * strength * strength;
    const g = ctx.createGain(); g.gain.value = 0.45 + 0.9 * strength;
    s.connect(lp).connect(g).connect(this.thunderBus);
    s.onended = () => g.disconnect();
    s.start(ctx.currentTime + Math.max(0.05, delay));
  }

  /** Random thunder for levels without their own lightning. onStrike(strength, delay) fires at the flash. */
  startAutoThunder({ min = 3, max = 9.5, onStrike = null } = {}) {
    this.stopAutoThunder();
    const next = () => {
      this._auto = setTimeout(() => {
        const bolt = Math.random() < 0.7, dist = 180 + Math.random() * 420;
        const strength = bolt ? 1 - (dist - 180) / 520 : 0.35, delay = dist / 343;
        onStrike?.(strength, delay);
        this.thunder(delay, strength);
        next();
      }, (min + Math.random() * (max - min)) * 1000);
    };
    next();
  }
  stopAutoThunder() { clearTimeout(this._auto); this._auto = null; }

  dispose() {
    this.stopAutoThunder();
    if (this.bed) for (const n of this.bed.nodes) n.stop();
    this.out?.disconnect();
    this.out = this.bed = null;
  }
}
