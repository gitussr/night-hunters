// Shared audio output for every sound module (car engine, ambience, ...).
//
//   const bus = new AudioBus();          // one per game
//   bus.unlockOnGesture();               // browsers start audio only after a click / key
//   new CarSound(bus);  new StormAmbience(bus);
//
// Chain: input (master volume) -> drive -> soft clipper -> speakers.
// The soft clipper keeps loud moments (limiter, thunder) from hard-clipping.
// The AudioContext is created lazily, on first use, so constructing modules
// before the player has interacted does not trigger autoplay warnings.
export class AudioBus {
  constructor({ context = null, destination = null, volume = 1, drive = 3.2 } = {}) {
    this._ctx = context; this._dest = destination;
    this._volume = volume; this._drive = drive;
    this._input = null;
  }

  get ctx() { if (!this._ctx) this._ctx = new AudioContext({ latencyHint: 'interactive' }); this._build(); return this._ctx; }
  /** Node that sound modules connect to. */
  get input() { this.ctx; return this._input; }

  _build() {
    if (this._input) return;
    const ctx = this._ctx;
    const input = ctx.createGain(); input.gain.value = this._volume;
    const drive = ctx.createGain(); drive.gain.value = this._drive / 4;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) { const u = (i / 2048) - 1; curve[i] = Math.tanh(4 * u) * 0.88; }
    shaper.curve = curve; shaper.oversample = '4x';
    input.connect(drive).connect(shaper).connect(this._dest ?? ctx.destination);
    this._input = input;
  }

  resume() { return this.ctx.resume(); }
  suspend() { return this._ctx?.suspend(); }
  setVolume(v) { this._volume = v; if (this._input) this._input.gain.setTargetAtTime(v, this._ctx.currentTime, 0.05); }

  /** Resume audio on the first click / key / touch. Calls onUnlock once afterwards. */
  unlockOnGesture(onUnlock, target = window) {
    const evs = ['pointerdown', 'keydown', 'touchstart'];
    const go = async () => {
      for (const e of evs) target.removeEventListener(e, go, true);
      await this.resume();
      onUnlock?.(this);
    };
    for (const e of evs) target.addEventListener(e, go, true);
  }
}
