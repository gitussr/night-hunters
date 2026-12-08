// Dispatch: makes several PoliceAI units work as a team.
//  - whatever one unit sees, every unit knows (shared last-seen position)
//  - once a unit is chasing, the others are called in as backup, one after another
//    (sooner the higher the heat)
//  - units in the chase get roles by distance: the nearest rams, the next comes
//    alongside (flank), the third races ahead to cut the player off (block)
//
//   const dispatch = new Dispatch([ai1, ai2, ai3]);
//   dispatch.onPursuit = (ai) => {};   dispatch.onLost = () => {};
//   dispatch.onBackup = (ai) => {};    // a waiting unit was sent in
//   dispatch.update(dt, player);       // every frame, before each ai.update
//   dispatch.state                     // 'quiet' | 'pursuit' | 'search'
export const ROLES = ['ram', 'flank', 'block'];

export class Dispatch {
  constructor(units, { backupDelay = [0, 3, 14, 26] } = {}) {
    this.units = units;
    this.backupDelay = backupDelay;    // seconds into a pursuit before unit k is called in (heat 1)
    this.state = 'quiet';
    this.lastSeen = null;
    this.heat = 0;                     // pursuits started this run
    this.pursuitTime = 0;              // seconds of the current pursuit
    this.called = new Set();           // units already sent as backup in this pursuit
    this.onPursuit = null; this.onLost = null; this.onBackup = null;
  }

  reset() {
    this.state = 'quiet'; this.lastSeen = null; this.heat = 0; this.pursuitTime = 0; this.called.clear();
    for (const ai of this.units) ai.teamSees = false;
  }

  get alive() { return this.units.filter((u) => u.state !== 'wrecked'); }
  get chasing() { return this.units.filter((u) => u.state === 'chase'); }
  /** The unit nearest to (x, z) that is still running, or null. */
  nearest(x, z, filter = () => true) {
    let best = null, bd = Infinity;
    for (const u of this.alive) { if (!filter(u)) continue; const d = Math.hypot(u.v.x - x, u.v.z - z); if (d < bd) { bd = d; best = u; } }
    return best;
  }

  update(dt, player) {
    // what the team knows: if any unit saw the player last frame, everybody gets the position
    const seer = this.units.find((u) => u.sees && u.state !== 'wrecked');
    if (seer) this.lastSeen = { x: player.x, z: player.z };
    for (const u of this.units) {
      u.teamSees = !!seer && !u.sees;
      if (seer && (u.state === 'chase' || u.state === 'respond' || u.state === 'search')) u.lastSeen = { ...this.lastSeen };
    }

    const chasing = this.chasing;
    const prev = this.state;
    if (chasing.length) this.state = 'pursuit';
    else if (this.state === 'pursuit') this.state = 'search';
    if (this.state === 'search' && !this.units.some((u) => u.state === 'search' || u.state === 'respond')) this.state = 'quiet';

    if (this.state === 'pursuit' && prev !== 'pursuit') {
      this.heat++; this.pursuitTime = 0; this.called.clear();
      for (const u of chasing) this.called.add(u);
      this.onPursuit?.(chasing[0]);
    }
    if (prev === 'pursuit' && this.state !== 'pursuit') this.onLost?.();

    if (this.state === 'pursuit') {
      this.pursuitTime += dt;
      // backup: the waiting units, nearest first, each after its delay (quicker with more heat)
      const waiting = this.alive.filter((u) => !this.called.has(u) && u.state !== 'chase')
        .sort((a, b) => Math.hypot(a.v.x - player.x, a.v.z - player.z) - Math.hypot(b.v.x - player.x, b.v.z - player.z));
      const k = this.called.size;
      const delay = (this.backupDelay[Math.min(k, this.backupDelay.length - 1)] ?? 20) / Math.min(2.5, 1 + 0.5 * (this.heat - 1));
      if (waiting.length && this.pursuitTime > delay && this.lastSeen) {
        const u = waiting[0];
        this.called.add(u); u.respond(this.lastSeen.x, this.lastSeen.z);
        this.onBackup?.(u);
      }
      // roles: nearest rams, next flanks, next blocks, then ram again
      // (re-dealt every 2 s, not every frame, so two cars at similar range don't keep swapping jobs)
      this._roleT = (this._roleT ?? 0) - dt;
      if (this._roleT <= 0 || chasing.length !== this._roleN) {
        this._roleT = 2; this._roleN = chasing.length;
        const order = chasing.slice().sort((a, b) => Math.hypot(a.v.x - player.x, a.v.z - player.z) - Math.hypot(b.v.x - player.x, b.v.z - player.z));
        order.forEach((u, i) => { u.role = i < ROLES.length ? ROLES[i] : 'ram'; });
      }
    }
  }
}
