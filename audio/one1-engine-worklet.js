// Koenigsegg One:1 engine synthesiser (AudioWorklet).
//
// Procedural model of the 5.0 L twin-turbo flat-plane V8, tuned against
// measurements of the reference recordings in "Koenigsegg One/sound":
//   cranking     starter tone ≈ 341 Hz, ≈ 19 dB below running level, ≈ 1.6 s
//   catch        flare to ≈ 2 200 rpm, settles to a cold idle of ≈ 1 550 rpm
//   warm-up      holds ≈ 1 575 rpm for ≈ 9 s, then eases to ≈ 1 140 rpm by ≈ 16 s
//   free revs    idle → 7 500 rpm in ≈ 0.25 s, back down in ≈ 0.6 s
//   limiter      8 250 rpm (spec), bounces 7 500–8 200 rpm (measured 480–545 Hz)
//   whine        narrow turbo tone ≈ 9.5 kHz with a partial at ×1.31 under boost
// Firing frequency of a flat-plane V8 = rpm / 60 × 4 (one event every 90° crank).
//
// Messages in:  {cmd:'start'|'stop'}, {throttle:0..1}, {pops:0..1}, {script:[[t, action], ...]}
//               (action: throttle number, 'start'/'stop', or a message object such as {rpmTarget})
//               {rpmTarget:number|null}  (drive mode: rpm comes from the game's wheels/gearbox)
// Messages out: {rpm, boost, state} at ~43 Hz, {pop:amp, bang:bool} on every exhaust pop.

const TAU = Math.PI * 2;

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  set(type, f, Q, sr) {
    const w = (TAU * Math.min(f, sr * 0.45)) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * Q);
    let b0, b1, b2;
    const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
    else { b0 = al; b1 = 0; b2 = -al; } // band-pass, 0 dB peak
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

// Idle: cold ≈ 1 575 rpm (measured), then — by request — it drops sooner and lower
// than the recording (≈ 980 rpm) so the warm idle is a deep, loping growl.
const IDLE_COLD = 1575, IDLE_WARM = 980, WARM_HOLD = 3.5, WARM_RAMP = 4.5, WARM_TAU = 8;
// "Growl" character that fades in after the cold start: sub-bass resonance,
// asymmetric saturation (rough even harmonics), stronger cylinder imbalance and
// a slow idle lope. 0 = recording-accurate tone, 1 = full growl.
const GROWL_MAX = 1.0;
const LIMIT = 8250, LIMIT_RESUME = 7550;
const DRIVE = 46000; // rpm/s at full throttle and peak torque (free revving)
// Per-cylinder strength (firing order around the 720° cycle). The spread is what
// produces the measured half/quarter orders (≈ −10…−14 dB) that give the rasp.
const CYL = [1.0, 0.8, 1.14, 0.88, 1.06, 0.84, 1.1, 0.92];

class One1Engine extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const sr = sampleRate;
    this.sr = sr;
    this.state = 'off';          // off | cranking | running | stopping
    this.rpm = 0; this.phase = 0; this.event = 0;
    this.thTarget = 0; this.th = 0; this.thPrev = 0; this.load = 0;
    this.boost = 0; this.tState = 0; this.tRun = 0;
    this.cut = false; this.lastLoadT = 99; this.peakRpmSinceLoad = 0;
    this.popLevel = 0.85;
    this.pulses = [];            // active firing pulses {t, d, a}
    this.popsActive = [];        // active pops {t, tau, a, bang}
    this.flutter = 0; this.flutterT = 9;
    this.whPh = 0; this.whPh2 = 0; this.stPh = 0;
    this.rnd = 12345;
    this.script = (options?.processorOptions?.script || []).slice();
    this.reportCount = 0;
    this.idleI = 0;
    this.growl = 0; this.lopePh = 0;

    // exhaust / body resonances
    this.r1 = new Biquad().set('bp', 95, 1.0, sr);
    this.r2 = new Biquad().set('bp', 255, 1.4, sr);
    this.r3 = new Biquad().set('bp', 640, 1.7, sr);
    this.r4 = new Biquad().set('bp', 1550, 2.0, sr);
    this.lpB = new Biquad().set('lp', 900, 0.707, sr);
    this.dc = new Biquad().set('hp', 28, 0.707, sr);
    this.rasp = new Biquad().set('bp', 2600, 0.7, sr);
    this.intake = new Biquad().set('bp', 800, 0.8, sr);
    this.hiss = new Biquad().set('hp', 6000, 0.707, sr);
    this.flut = new Biquad().set('bp', 1800, 1.1, sr);
    this.popLo = new Biquad().set('bp', 135, 2.2, sr);
    this.popMid = new Biquad().set('bp', 520, 1.2, sr);
    this.popHi = new Biquad().set('hp', 1800, 0.707, sr);
    this.chugF = new Biquad().set('bp', 95, 1.0, sr);
    this.mech = new Biquad().set('bp', 3400, 0.6, sr);
    this.camPh = 0;
    this.rSub = new Biquad().set('bp', 62, 1.3, sr);
    this.lpGrowl = new Biquad().set('lp', 170, 0.8, sr);
    this.hpGrowl = new Biquad().set('hp', 32, 0.707, sr);
    this.growlTone = new Biquad().set('lp', 900, 0.707, sr);
    this.debug = !!options?.processorOptions?.debug;
    this.envF = 0;

    this.port.onmessage = (e) => this.onMsg(e.data);
  }

  rand() { // fast deterministic PRNG (so offline renders are repeatable)
    this.rnd = (this.rnd * 1664525 + 1013904223) >>> 0;
    return this.rnd / 4294967296;
  }

  onMsg(m) {
    if (m.cmd === 'start' && (this.state === 'off' || this.state === 'stopping')) { this.state = 'cranking'; this.tState = 0; this.tRun = 0; }
    if (m.cmd === 'stop' && (this.state === 'running' || this.state === 'cranking')) { this.state = 'stopping'; this.tState = 0; }
    if (typeof m.throttle === 'number') this.thTarget = Math.max(0, Math.min(1, m.throttle));
    if (typeof m.pops === 'number') this.popLevel = m.pops;
    if (m.script) { const t0 = currentTime; this.script = m.script.map(([t, a]) => [t0 + t, a]); }
    // drive mode: a game sets the rpm from its gearbox (null = free-rev in neutral)
    if ('rpmTarget' in m) this.rpmTarget = typeof m.rpmTarget === 'number' ? m.rpmTarget : null;
  }

  drag(rpm) { return 2100 + 1.75 * rpm; } // friction + pumping, rpm/s

  torque(rpm) { // normalised free-rev torque: strong from 2 500 rpm, falling past 7 800
    const up = Math.min(1, 0.35 + rpm / 4200);
    const down = rpm > 7800 ? Math.max(0.2, 1 - (rpm - 7800) / 1400) : 1;
    return up * down;
  }

  // ---- control-rate physics (once per 128-sample block) ----
  physics(dt) {
    while (this.script.length && this.script[0][0] <= currentTime) {
      const a = this.script.shift()[1];
      if (typeof a === 'number') this.thTarget = a; else if (typeof a === 'object') this.onMsg(a); else this.onMsg({ cmd: a });
    }
    this.tState += dt;
    this.thPrev = this.th;
    this.th += (this.thTarget - this.th) * Math.min(1, dt / 0.03);

    let thEff = 0;
    if (this.state === 'cranking') {
      // starter spins the engine at ≈ 230 rpm with a compression "chug"
      const target = 230 * (1 + 0.12 * Math.sin(TAU * 3.7 * this.tState));
      this.rpm += (target - this.rpm) * Math.min(1, dt / 0.08);
      if (this.tState > 1.6) { this.state = 'running'; this.tState = 0; this.tRun = 0; }
    } else if (this.state === 'running') {
      this.tRun += dt;
      const k = Math.max(0, Math.min(1, (this.tRun - WARM_HOLD) / WARM_RAMP));
      const idleT = IDLE_COLD - (IDLE_COLD - IDLE_WARM) * k * k * (3 - 2 * k);
      // idle controller + catch flare (first 0.3 s overshoots to ≈ 2 200 rpm)
      const flare = this.tRun < 0.25 ? 0.12 : 0;
      // PI idle controller with feed-forward for the throttle that holds idleT
      const err = idleT - this.rpm;
      if (this.th < 0.05) this.idleI = Math.max(-0.1, Math.min(0.1, this.idleI + err * dt * 0.00006));
      const ff = this.drag(idleT) / (DRIVE * this.torque(idleT));
      const idleTh = Math.max(0, Math.min(0.4, ff + err / 2500 + this.idleI)) + flare;
      // slow, uneven idle lope (≈ 1.4 Hz) once the growl is in
      this.lopePh += dt * TAU * 1.4;
      const lope = this.growl * (1 - Math.min(1, this.th * 4)) * (Math.sin(this.lopePh) + 0.5 * Math.sin(this.lopePh * 2.3 + 1)) * 0.022;
      thEff = Math.max(this.th, Math.max(0, idleTh + lope));
      if (this.rpm >= LIMIT) this.cut = true;
      if (this.cut && this.rpm <= LIMIT_RESUME) this.cut = false;
      const drive = this.cut ? 0 : thEff * DRIVE * this.torque(this.rpm);
      const drag = this.drag(this.rpm);
      if (this.rpmTarget != null) { // wheels drive the crank: follow the game's rpm, still bounce off the limiter
        const tgt = this.cut ? Math.min(this.rpmTarget, LIMIT_RESUME) : Math.min(this.rpmTarget, LIMIT + 50);
        this.rpm += (Math.max(idleT, tgt) - this.rpm) * Math.min(1, dt / 0.06);
      } else this.rpm += (drive - drag) * dt;
      this.rpm = Math.max(600, this.rpm);
    } else if (this.state === 'stopping') {
      this.rpm -= (500 + 1.6 * this.rpm) * dt;
      if (this.rpm <= 30) { this.rpm = 0; this.state = 'off'; }
    }
    this.load += (thEff - this.load) * Math.min(1, dt / 0.05);
    const gT = this.state === 'running' ? GROWL_MAX * Math.max(0, Math.min(1, (this.tRun - 1.2) / 2.8)) : 0;
    this.growl += (gT - this.growl) * Math.min(1, dt / 0.3);

    // overrun window for pops: after real throttle use, when the pedal is lifted
    if (this.th > 0.45) { this.lastLoadT = 0; this.peakRpmSinceLoad = Math.max(this.peakRpmSinceLoad, this.rpm); }
    else { this.lastLoadT += dt; if (this.lastLoadT > 2) this.peakRpmSinceLoad = 0; }

    // turbo boost and blow-off flutter
    const bt = this.state === 'running' && thEff > 0.3 ? Math.max(0, Math.min(1, (this.rpm - 2200) / 3600)) * thEff : 0;
    this.boost += (bt - this.boost) * Math.min(1, dt / (bt > this.boost ? 0.42 : 0.14));
    if (this.thPrev - this.th > 0.012 && this.boost > 0.35 && this.flutterT > 0.4) { this.flutterT = 0; this.flutter = this.boost; }
    this.flutterT += dt;

    // filters that follow rpm / load
    const sr = this.sr;
    this.lpB.set('lp', 900 + 3800 * this.load + 0.45 * this.rpm, 0.75, sr);
    this.intake.set('bp', 600 + 0.12 * this.rpm, 0.8, sr);
    this.rasp.set('bp', 1400 + 0.15 * this.rpm, 0.55, sr);
  }

  fire(cyl) {
    const interval = 60 / (Math.max(this.rpm, 60) * 4);
    const d = Math.min(0.004, Math.max(0.0005, interval * 0.32));
    const st = this.state;
    if (st !== 'running') return;
    if (this.cut) { // limiter ignition cut: unburnt charge → frequent pops
      if (this.rand() < 0.07 * this.popLevel) this.pop(0.5 + 0.5 * this.rand(), this.rand() < 0.2);
      return;
    }
    // catch: first combustion events stumble
    if (this.tRun < 0.35 && this.rand() < 0.35) return;
    const overrun = this.th < 0.08 && this.lastLoadT < 1.6 && this.rpm > 2400 && this.peakRpmSinceLoad > 4000;
    if (overrun) {
      const p = this.popLevel * 0.11 * (1 - this.lastLoadT / 1.6);
      if (this.rand() < p) { this.pop(0.35 + 0.65 * this.rand(), this.rand() < 0.16); return; }
    }
    const cold = Math.exp(-this.tRun / WARM_TAU);
    const jitter = 1 + (this.rand() - 0.5) * (0.1 + 0.25 * cold * (1 - this.load));
    const imb = Math.pow(CYL[cyl], 1 + 2.2 * this.growl * (1 - 0.6 * this.load));
    const a = (overrun ? 0.22 : 0.3 + 0.7 * this.load) * imb * jitter;
    this.pulses.push({ t: 0, d, a });
  }

  pop(a, bang) {
    this.popsActive.push({ t: 0, tau: bang ? 0.014 : 0.0035 + 0.003 * this.rand(), a: bang ? a * 2.4 : a, bang });
    this.port.postMessage({ pop: a, bang, t: currentTime });
  }

  process(_, outputs) {
    const out = outputs[0][0];
    if (!out) return true;
    // stems mode (3 outputs, used by the trailer renderer): engine | pops | turbo, each saturated on its own
    const outP = outputs.length >= 3 ? outputs[1][0] : null, outT = outP ? outputs[2][0] : null;
    const sr = this.sr, dt = 1 / sr, n = out.length;
    this.physics(n / sr);

    const degPerSample = (this.rpm / 60) * 360 * dt;
    const starter = this.state === 'cranking';
    const cold = Math.exp(-this.tRun / WARM_TAU);
    for (let i = 0; i < n; i++) {
      // crank angle → firing events every 90°
      const prev = Math.floor(this.phase / 90);
      this.phase += degPerSample;
      if (this.phase >= 720) this.phase -= 720;
      const cur = Math.floor(this.phase / 90);
      if (cur !== prev) { this.fire(this.event % 8); this.event++; }

      // sum active exhaust pulses (half-sine + undershoot)
      let x = 0, env = 0;
      for (let k = this.pulses.length - 1; k >= 0; k--) {
        const p = this.pulses[k];
        const u = p.t / p.d;
        let v;
        if (u < 1) v = Math.sin(Math.PI * u);
        else if (u < 2.6) v = -0.32 * Math.sin((Math.PI * (u - 1)) / 1.6);
        else { this.pulses.splice(k, 1); continue; }
        x += p.a * v; env += p.a * Math.abs(v);
        p.t += dt;
      }
      const noise = this.rand() * 2 - 1;

      // exhaust system
      const rn = this.rpm / 8000;
      const g = this.growl, dark = 1 - 0.65 * g * (1 - rn);
      let eng = 1.0 * this.r1.run(x) + (2.0 + 1.5 * rn) * this.r2.run(x) + (1.5 + 3.0 * (1 - rn)) * dark * this.r3.run(x) +
        (1.4 + 2.4 * (1 - rn)) * dark * this.r4.run(x) + 0.7 * this.lpB.run(x);
      // growl: chest-deep sub resonance + asymmetric saturation of the low band
      if (g > 0.001) {
        const low = this.lpGrowl.run(x) * 2.2 + this.rSub.run(x) * 3.0;
        const sat = Math.tanh(2.6 * low + 0.45) - 0.4219;             // tanh(0.45) offset → rough even harmonics
        eng += g * (1.15 - 0.55 * rn) * (this.hpGrowl.run(this.growlTone.run(sat)) * 1.7 + low * 0.3);
      }
      // combustion rasp: noise riding on the pulses, grows with load and rpm
      this.envF += (env - this.envF) * 0.25;
      eng += this.rasp.run(noise * this.envF) * (0.8 + 0.4 * this.load) * (0.7 + 0.9 * this.rpm / 8000);
      // valvetrain / injector / ancillaries: broadband ticking that fills 2–8 kHz
      this.camPh += (this.rpm / 120) * dt * 8; if (this.camPh > 1) this.camPh -= 1;
      eng += this.mech.run(noise) * 0.17 * (1 - 0.6 * this.growl) * (0.5 + this.rpm / 8000) * (this.camPh < 0.25 ? 1 : 0.45) * (this.state === 'running' ? 1 : 0);
      // induction roar
      eng += this.intake.run(noise) * 0.05 * this.load * (this.rpm / 8000);

      // turbo whine (≈ 9.5 kHz at full boost, partial at ×1.31) + spool hiss
      const fw = 2600 + 6900 * this.boost;
      this.whPh += (TAU * fw) / sr; if (this.whPh > TAU) this.whPh -= TAU;
      this.whPh2 += (TAU * fw * 1.31) / sr; if (this.whPh2 > TAU) this.whPh2 -= TAU;
      const b15 = this.boost * Math.sqrt(this.boost);
      let s = (Math.sin(this.whPh) + 0.45 * Math.sin(this.whPh2)) * 0.012 * b15;
      s += this.hiss.run(noise) * 0.008 * this.boost;
      // blow-off flutter "stu-tu-tu": noise gated at a falling 22 → 12 Hz
      if (this.flutterT < 0.6) {
        const ft = this.flutterT + i * dt;
        const gate = Math.sin(TAU * (22 * ft - 8 * ft * ft)) > 0 ? 1 : 0.25;
        s += this.flut.run(noise) * 0.28 * this.flutter * Math.exp(-ft / 0.22) * gate;
      }
      const sTurbo = s;

      // starter motor: 341 Hz gear whine with compression load wobble
      if (starter) {
        const wob = 1 + 0.045 * Math.sin(TAU * 14.7 * this.tState);
        this.stPh += (TAU * 341 * wob) / sr;
        const st = Math.sin(this.stPh) + 0.18 * Math.sin(2 * this.stPh) + 0.1 * Math.sin(3 * this.stPh) + 0.12 * Math.sin(4 * this.stPh);
        const chug = 0.6 + 0.4 * Math.max(0, Math.sin(TAU * 14.7 * this.tState));
        s += st * 0.055 * chug * Math.min(1, this.tState / 0.05) + this.chugF.run(noise * 0.02 * chug);
      }

      // exhaust pops and bangs
      let pp = 0;
      for (let k = this.popsActive.length - 1; k >= 0; k--) {
        const p = this.popsActive[k];
        const e = Math.exp(-p.t / p.tau);
        if (p.t > p.tau * 9) { this.popsActive.splice(k, 1); continue; }
        const click = p.t < 0.0004 ? 1 - p.t / 0.0004 : 0;
        pp += p.a * (noise * e + 1.6 * click);
        p.t += dt;
      }
      const sPop = 3.2 * this.popLo.run(pp) + 1.4 * this.popMid.run(pp) + 0.18 * this.popHi.run(pp);
      s += sPop;
      if (outP) {
        const e = this.dc.run(eng * (0.5 + 0.15 * cold)) + (s - sTurbo - sPop);
        out[i] = Math.tanh(e * 1.4) / 1.4 * 0.85;
        outP[i] = Math.tanh(sPop * 1.4) / 1.4 * 0.85;
        outT[i] = Math.tanh(sTurbo * 1.4) / 1.4 * 0.85;
        continue;
      }

      let y = this.dc.run(eng * (0.5 + 0.15 * cold)) + s;
      // gentle saturation (exhaust/mic compression)
      y = Math.tanh(y * 1.4) / 1.4;
      out[i] = y * 0.85;
    }
    for (let c = 1; c < outputs[0].length; c++) {
      if (this.debug && c === 1) outputs[0][1].fill(this.rpm / 10000); // diagnostic: rpm track
      else outputs[0][c].set(out);
    }

    if (++this.reportCount >= 8) {
      this.reportCount = 0;
      this.port.postMessage({ rpm: this.rpm, boost: this.boost, state: this.state, cut: this.cut, t: currentTime });
    }
    return true;
  }
}

registerProcessor('one1-engine', One1Engine);
