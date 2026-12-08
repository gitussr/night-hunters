// Police driver AI for a Vehicle (car/vehicle-physics.js): patrols the roads,
// spots the player, chases and rams, loses them, searches where they were last
// seen. Several units work as a team through a Dispatch (car/police-dispatch.js),
// which shares what any unit sees, calls backup and hands out chase roles.
//
//   const ai = new PoliceAI(copVehicle, { pillars, bounds, roads });
//   ai.onSpot = () => {...}; ai.onLost = () => {...};
//   ai.patrol();                       // optional: drive the road grid instead of waiting
//   ai.update(dt, playerVehicle);      // every frame, before copVehicle.step(dt)
//   ai.state                           // 'idle' | 'patrol' | 'respond' | 'chase' | 'search' | 'wrecked'
//   ai.role                            // in a chase: 'ram' | 'flank' | 'block' (set by Dispatch)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class PoliceAI {
  constructor(vehicle, { pillars = [], bounds = Infinity, roads = null, others = [], spotRange = 95, loseRange = 150, loseTime = 6 } = {}) {
    this.v = vehicle;
    this.bounds = bounds;
    this.pillars = pillars;
    this.roads = roads;            // road centre lines (same on both axes), for patrols
    this.others = others;          // other police vehicles, to steer around
    this.spotRange = spotRange; this.loseRange = loseRange; this.loseTime = loseTime;
    this.state = 'idle';
    this.role = 'ram';
    this.lastSeen = null;          // {x, z} where the player was last seen (by this unit or the team)
    this.sees = false;             // this unit has the player in sight right now
    this.teamSees = false;         // another unit has the player in sight (set by Dispatch)
    this.unseen = 0;               // seconds without sight during a chase
    this.searchTime = 0;           // seconds spent searching
    this._wp = null;               // search / patrol waypoint
    this._prevNode = null;         // patrol: the crossing we came from
    this._blocking = false;        // 'block' role: parked across the road ahead of the player
    this._stuck = 0; this._reverse = 0; this._revSteer = 0;
    this._unsticks = 0; this._detour = null; this._detourT = 0;   // stuck again and again: drive out to the road grid
    this.onSpot = null; this.onLost = null; this.onWrecked = null;
  }

  /** Drive the road grid at a steady speed, looking out for the player. */
  patrol() { this.state = 'patrol'; this._wp = null; this._prevNode = null; }

  /** Ordered in by radio: drive flat out to (x, z), then search there if nothing is seen. */
  respond(x, z) {
    if (this.state === 'wrecked' || this.state === 'chase') return;
    this.state = 'respond'; this.lastSeen = { x, z }; this._wp = { x, z };
  }

  /** True if nothing round blocks the straight line from the cop to (x, z). */
  canSee(x, z) { return this._clear(this.v.x, this.v.z, x, z, 0.5); }

  _clear(ax, az, x, z, margin) {
    const dx = x - ax, dz = z - az, L2 = dx * dx + dz * dz;
    for (const p of this.pillars) {
      const t = clamp(((p.x - ax) * dx + (p.z - az) * dz) / (L2 || 1), 0, 1);
      if (Math.hypot(ax + dx * t - p.x, az + dz * t - p.z) < p.r + margin) return false;
    }
    return true;
  }

  // Where to steer for a far-off goal: straight at it if the way is clear, otherwise
  // along the road grid (to the nearest crossing, then crossing by crossing towards it).
  _route(gx, gz) {
    const v = this.v, R = this.roads;
    if (!R?.length || this._clear(v.x, v.z, gx, gz, 2.6)) return { x: gx, z: gz };
    const near = (c) => R.reduce((b, r, i) => (Math.abs(r - c) < Math.abs(R[b] - c) ? i : b), 0);
    let i = near(v.x), j = near(v.z);
    const ti = near(gx), tj = near(gz);
    const onRoadX = Math.abs(v.z - R[j]) < 6, onRoadZ = Math.abs(v.x - R[i]) < 6;   // driving along a road in x / in z
    if (!onRoadX && !onRoadZ) return { x: R[i], z: R[j] };                       // get onto the grid first
    const atNode = Math.hypot(v.x - R[i], v.z - R[j]) < 9;
    if (!atNode) {
      // on a road between crossings: head for whichever end of it is nearer the goal
      if (onRoadX) { const a = v.x < R[i] ? i - 1 : i + 1, b = i; i = [a, b].filter((n) => n >= 0 && n < R.length).sort((m, n) => Math.abs(m - ti) - Math.abs(n - ti))[0]; }
      else { const a = v.z < R[j] ? j - 1 : j + 1, b = j; j = [a, b].filter((n) => n >= 0 && n < R.length).sort((m, n) => Math.abs(m - tj) - Math.abs(n - tj))[0]; }
      return { x: R[i], z: R[j] };
    }
    if (i === ti && j === tj) return { x: gx, z: gz };
    // at a crossing: one step along the axis with further to go
    if (Math.abs(ti - i) >= Math.abs(tj - j)) i += Math.sign(ti - i); else j += Math.sign(tj - j);
    return { x: R[i], z: R[j] };
  }

  update(dt, player) {
    const v = this.v, inp = v.input;
    if (v.disabled) {
      if (this.state !== 'wrecked') { this.state = 'wrecked'; this.sees = false; this.onWrecked?.(); }
      Object.assign(inp, { throttle: 0, brake: 1, steer: 0, nitro: false, handbrake: false, reverse: false });
      return;
    }
    const dx = player.x - v.x, dz = player.z - v.z, dist = Math.hypot(dx, dz);
    const sees = this.sees = dist < this.loseRange && this.canSee(player.x, player.z);
    if (sees) this.lastSeen = { x: player.x, z: player.z };

    if (this.state === 'idle' || this.state === 'patrol' || this.state === 'search') {
      if (sees && dist < this.spotRange && player.speed > 4) this._startChase();
      else if (this.state === 'search' && this.teamSees) this.respond(this.lastSeen.x, this.lastSeen.z);
    } else if (this.state === 'respond') {
      // already called in: any sight of the player at all is enough
      if (sees && dist < this.spotRange) this._startChase();
      else if (Math.hypot(this._wp.x - v.x, this._wp.z - v.z) < 18 && !this.teamSees) { this.state = 'search'; this.searchTime = 0; this._wp = null; }
    } else if (this.state === 'chase') {
      this.unseen = sees || this.teamSees ? 0 : this.unseen + dt;
      if (dist > this.loseRange && !this.teamSees) this.unseen += dt;   // too far counts double
      if (this.unseen > this.loseTime) { this.state = 'search'; this.searchTime = 0; this._wp = this.lastSeen; this._blocking = false; this.onLost?.(); }
    }
    if (this.state === 'search') this.searchTime += dt;

    // ---- where to drive ----
    let tx, tz, throttle = 1, nitro = false, park = false;
    if (this.state === 'chase') {
      // a unit that can't see the player itself drives to where the team says they are
      const px = sees ? player.x : this.lastSeen.x, pz = sees ? player.z : this.lastSeen.z;
      const lead = dist < 16 ? 0.15 : clamp(dist / (v.speed + 10), 0, 1.3);
      tx = px + player.vx * lead; tz = pz + player.vz * lead;
      if (!sees) ({ x: tx, z: tz } = this._route(tx, tz));
      nitro = dist > 45;
      if (this.role === 'flank' && dist > 20) {
        // come alongside: aim beside the player, on the side this car is already on
        const side = Math.sign(-(dx * -player.fz + dz * player.fx)) || 1;  // + = cop on the player's right
        tx += -player.fz * 8 * side; tz += player.fx * 8 * side;           // (-fz, fx) is the player's right
      } else if (this.role === 'block' && player.speed > 8) {
        // cut them off: get well ahead along their line, then stop across the road
        const ahead = -(dx * player.fx + dz * player.fz);                  // how far the cop is in front of the player
        if (ahead > 6 && dist < 40) this._blocking = true;
        if (ahead < -4) this._blocking = false;                             // they got past: chase again
        if (this._blocking) park = true;
        else { const reach = clamp(dist * 0.9, 25, 70); tx = player.x + player.fx * reach; tz = player.z + player.fz * reach; nitro = true; }
      }
    } else if (this.state === 'respond') {
      if (this.teamSees) this._wp = { x: this.lastSeen.x, z: this.lastSeen.z };
      nitro = Math.hypot(this._wp.x - v.x, this._wp.z - v.z) > 60;
      ({ x: tx, z: tz } = this._route(this._wp.x, this._wp.z));
    } else if (this.state === 'search') {
      if (!this._wp || Math.hypot(this._wp.x - v.x, this._wp.z - v.z) < 14) this._wp = this._randomPoint(this.lastSeen ?? v, 90);
      ({ x: tx, z: tz } = this._route(this._wp.x, this._wp.z)); throttle = 0.55;
    } else if (this.state === 'patrol') {
      if (!this._wp || Math.hypot(this._wp.x - v.x, this._wp.z - v.z) < 10) this._wp = this._nextNode();
      if (!this._wp) { this.state = 'idle'; return this.update(dt, player); }
      tx = this._wp.x; tz = this._wp.z; throttle = 0.5;
    } else {
      Object.assign(inp, { throttle: 0, brake: 1, steer: 0, nitro: false, handbrake: false, reverse: false });
      return;
    }

    // detour: after getting stuck three times in a row, head for the nearest road crossing first
    this._unsticks = Math.max(0, this._unsticks - dt * 0.25);
    if (this._detourT > 0) {
      this._detourT -= dt;
      if (Math.hypot(this._detour.x - v.x, this._detour.z - v.z) < 8) this._detourT = 0;
      else { tx = this._detour.x; tz = this._detour.z; park = false; nitro = false; }
    }

    if (park) {   // roadblock: stand on the brakes and swing the tail across
      Object.assign(inp, { throttle: 0, brake: 1, steer: v.speed > 6 ? 1 : 0, nitro: false, handbrake: v.speed > 6, reverse: false });
      this._stuck = 0;
      return;
    }

    const want = Math.atan2(-(tz - v.z), tx - v.x);
    const err = wrap(want - v.heading);
    let steer = clamp(err * 2.4, -1, 1) + this._avoid(this.state === 'chase' && dist < 20);
    steer = clamp(steer, -1, 1);
    let brake = 0, handbrake = false;
    if (Math.abs(err) > 1.1 && v.forward > 22) { throttle = 0.2; brake = 0.6; }
    if (Math.abs(err) > 1.6 && v.forward > 12) handbrake = true;
    if (Math.abs(err) > 0.25) nitro = false;
    // patrol: slow down for the corners at the crossings
    if (this.state === 'patrol' && Math.abs(err) > 0.5 && v.forward > 9) { throttle = 0; brake = 0.4; }

    // stuck against something: back up for a second, steering the other way
    if (this._reverse > 0) {
      this._reverse -= dt;
      Object.assign(inp, { throttle: 0, brake: 1, steer: this._revSteer, nitro: false, handbrake: false, reverse: true });
      return;
    }
    if (throttle > 0.3 && Math.abs(v.forward) < 1.5) this._stuck += dt; else this._stuck = 0;
    if (this._stuck > 1.2) {
      this._stuck = 0; this._reverse = 1.1; this._revSteer = -Math.sign(steer || 1);
      if (++this._unsticks >= 3 && this.roads?.length) {
        const R = this.roads, near = (c) => R.reduce((b, r) => (Math.abs(r - c) < Math.abs(b - c) ? r : b), R[0]);
        this._detour = { x: near(v.x), z: near(v.z) }; this._detourT = 4; this._unsticks = 0;
      }
    }

    Object.assign(inp, { throttle, brake, steer, nitro, handbrake, reverse: false });
  }

  _startChase() {
    this.state = 'chase'; this.unseen = 0; this.searchTime = 0; this._blocking = false; this.onSpot?.();
  }

  // steer around pillars (and the other police cars) that sit on the road ahead
  _avoid(ramming) {
    const v = this.v, fx = v.fx, fz = v.fz, look = 10 + v.speed * 0.9;
    let push = 0;
    const one = (px, pz, r) => {
      const rx = px - v.x, rz = pz - v.z;
      const ahead = rx * fx + rz * fz;
      if (ahead < 0 || ahead > look + r) return;
      const side = rx * -fz + rz * fx;                           // + = obstacle on the right... (right vector)
      const room = r + 2.6;
      if (Math.abs(side) < room) push += (side > 0 ? 1 : -1) * (1 - Math.abs(side) / room) * (1 - ahead / (look + r)) * 2.2;
    };
    for (const p of this.pillars) one(p.x, p.z, p.r);
    if (!ramming) for (const o of this.others) if (o !== v) one(o.x, o.z, 1.6);
    return push;   // obstacle on the right -> positive steer = turn left
  }

  // patrol: the next road crossing, one step along the grid, never straight back
  _nextNode() {
    const R = this.roads; if (!R?.length) return null;
    const near = (c) => R.reduce((b, r, i) => (Math.abs(r - c) < Math.abs(R[b] - c) ? i : b), 0);
    const v = this.v, i = near(v.x), j = near(v.z);
    const here = { i, j };
    const opts = [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]
      .filter(([a, b]) => a >= 0 && b >= 0 && a < R.length && b < R.length)
      .filter(([a, b]) => !(this._prevNode && a === this._prevNode.i && b === this._prevNode.j));
    // prefer carrying on roughly the way the car points
    opts.sort((p, q) => this._score(q) - this._score(p));
    const pick = opts[Math.random() < 0.6 ? 0 : Math.floor(Math.random() * opts.length)];
    this._prevNode = here;
    return { x: R[pick[0]], z: R[pick[1]] };
  }
  _score([a, b]) {
    const R = this.roads, dx = R[a] - this.v.x, dz = R[b] - this.v.z, l = Math.hypot(dx, dz) || 1;
    return (dx * this.v.fx + dz * this.v.fz) / l;
  }

  _randomPoint(c, radius) {
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2, r = 20 + Math.random() * radius;
      const B = this.bounds - 15;
      const x = clamp(c.x + Math.cos(a) * r, -B, B), z = clamp(c.z + Math.sin(a) * r, -B, B);
      if (this.pillars.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + 5)) return { x, z };
    }
    return { x: c.x, z: c.z };
  }
}
