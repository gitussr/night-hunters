// Arcade car physics for a pursuit game: grip and drift, nitro, a gearbox for the
// engine sound, car-to-car ramming with damage, and simple static obstacles.
// No three.js needed: positions are plain {x, z} on the ground plane.
//
//   const cop = new Vehicle(INTERCEPTOR, { x: 0, z: 0, heading: 0 });
//   cop.input = { throttle, brake, steer, handbrake, nitro };   // every frame, from keys or AI
//   cop.step(dt);
//   const hit = collideVehicles(cop, suspect);   // { impact, damageA, damageB, point } or null
//   collideStatic(cop, pillars, bounds);
//   car.root.position.set(cop.x, 0, cop.z); car.root.rotation.y = cop.heading;
//
// Heading 0 faces +X, and heading grows turning left (matches car.root.rotation.y).

export const INTERCEPTOR = {
  name: 'interceptor',
  mass: 1650,
  power: 13.5,       // m/s² of push at low speed
  topSpeed: 92,      // m/s (331 km/h)
  brake: 22,         // m/s²
  grip: 26,          // how hard the tyres can stop sideways sliding (m/s²)
  handbrakeGrip: 7,  // grip while the handbrake is held: the tail slides out
  steerMax: 0.5,     // front-wheel angle at low speed (rad)
  wheelbase: 2.662,
  drag: 0.0024,
  rolling: 0.35,
  nitroPush: 11,     // extra m/s² while nitro burns
  nitroTop: 18,      // extra top speed with nitro (m/s)
  nitroBurn: 0.22,   // tank used per second
  nitroRefill: 0.045,// tank refilled per second when not burning
  armor: 0.35,       // share of impact damage this car takes (police push bar + reinforced body)
  ram: 1.6,          // how much harder this car hits others
  gears: [3.1, 2.1, 1.55, 1.2, 0.97, 0.8, 0.66], final: 3.6, tyre: 0.3575,
};

// the player's getaway car: a touch slower than the interceptor flat out, but it
// has the bigger nitro tank, which is how you shake the police off
export const GETAWAY = {
  ...INTERCEPTOR,
  name: 'getaway',
  mass: 1450,
  power: 14,
  topSpeed: 86,
  grip: 24,
  armor: 1,
  ram: 1,
  nitroPush: 12, nitroTop: 22, nitroBurn: 0.2, nitroRefill: 0.05,
};

// an AI-driven civilian or suspect car with no nitro
export const SUSPECT = { ...GETAWAY, name: 'suspect', power: 11, topSpeed: 74, grip: 21, nitroPush: 0 };

// two circles per car (front and rear) make a good stand-in for its rectangle
const CIRCLE_R = 1.08, CIRCLE_OFF = 1.2;

export class Vehicle {
  constructor(spec, { x = 0, z = 0, heading = 0 } = {}) {
    this.spec = spec;
    this.x = x; this.z = z; this.heading = heading;
    this.vx = 0; this.vz = 0;          // world velocity
    this.yawRate = 0;
    this.steer = 0;                    // smoothed front-wheel angle (for the wheels you draw)
    this.health = 1;                   // 0 = wrecked
    this.nitro = 1;                    // tank 0..1
    this.boosting = false;
    this.gear = 0; this.rpm = 0;
    this.slip = 0;                     // sideways speed (m/s): use it for tyre smoke / screech
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, reverse: true };
    this.disabled = false;             // wrecked: no more power
  }

  get fx() { return Math.cos(this.heading); }
  get fz() { return -Math.sin(this.heading); }
  /** Speed along the car's nose (m/s, negative = reversing). */
  get forward() { return this.vx * this.fx + this.vz * this.fz; }
  get speed() { return Math.hypot(this.vx, this.vz); }

  /** Centres of the two collision circles. */
  circles() {
    const fx = this.fx, fz = this.fz;
    return [
      { x: this.x + fx * CIRCLE_OFF, z: this.z + fz * CIRCLE_OFF },
      { x: this.x - fx * CIRCLE_OFF, z: this.z - fz * CIRCLE_OFF },
    ];
  }

  step(dt) {
    this._time = (this._time ?? 0) + dt;
    const S = this.spec, inp = this.input;
    const fx = this.fx, fz = this.fz, rx = -fz, rz = fx;      // forward and right... (right = +90° clockwise)
    let vf = this.vx * fx + this.vz * fz;                      // along the nose
    let vl = this.vx * rx + this.vz * rz;                      // sideways
    const dmgFactor = 0.45 + 0.55 * this.health;               // a battered car is slower
    const throttle = this.disabled ? 0 : inp.throttle;

    // nitro
    this.boosting = !this.disabled && inp.nitro && this.nitro > 0.01 && throttle > 0 && S.nitroPush > 0;
    if (this.boosting) this.nitro = Math.max(0, this.nitro - S.nitroBurn * dt);
    else this.nitro = Math.min(1, this.nitro + S.nitroRefill * dt);
    const top = (S.topSpeed + (this.boosting ? S.nitroTop : 0)) * dmgFactor;

    // engine push fades towards top speed; brake, or reverse when stopped
    let a = 0;
    if (throttle > 0) a += throttle * S.power * Math.max(0, 1 - (vf / top) ** 2) * (1 + 0.6 * Math.max(0, 1 - vf / 25));
    if (this.boosting) a += S.nitroPush;
    // brake; once stopped, the brake pedal reverses (up to 12 m/s) unless input.reverse === false
    if (inp.brake > 0) a += vf > 0.5 ? -S.brake * inp.brake : (inp.reverse === false ? 0 : -6 * inp.brake * Math.max(0, 1 + vf / 12));
    a -= Math.sign(vf) * (S.rolling + S.drag * vf * vf);
    if (inp.handbrake) a -= Math.sign(vf) * 5;
    if (this.disabled) a -= Math.sign(vf) * 7;
    const vfNew = vf + a * dt;
    vf = (Math.sign(vfNew) !== Math.sign(vf) && throttle === 0 && !(inp.brake > 0 && vf <= 0.5 && inp.reverse !== false)) ? 0 : vfNew;

    // tyres kill the sideways slide, up to their grip
    const grip = (inp.handbrake ? S.handbrakeGrip : S.grip) * (0.6 + 0.4 * this.health);
    const kill = Math.min(Math.abs(vl), grip * dt);
    vl -= Math.sign(vl) * kill;
    this.slip = Math.abs(vl);

    // steering: less lock at speed; the handbrake lets the car rotate more
    const lock = S.steerMax / (1 + Math.abs(vf) / 38);
    const target = (this.disabled ? 0 : inp.steer) * lock;
    this.steer += (target - this.steer) * Math.min(1, dt * 9);
    let yaw = (vf * Math.tan(this.steer)) / S.wheelbase;
    if (inp.handbrake) yaw *= 1.45;
    this.yawRate += (yaw - this.yawRate) * Math.min(1, dt * (inp.handbrake ? 4 : 10));
    this.heading += this.yawRate * dt;

    // back to world velocity in the new heading: sliding sideways keeps its old direction
    const nfx = Math.cos(this.heading), nfz = -Math.sin(this.heading), nrx = -nfz, nrz = nfx;
    this.vx = nfx * vf + nrx * vl;
    this.vz = nfz * vf + nrz * vl;
    this.x += this.vx * dt; this.z += this.vz * dt;

    // gearbox, only for the engine sound
    const g = S.gears, wheelRpm = (Math.abs(vf) / (2 * Math.PI * S.tyre)) * 60;
    let rpm = wheelRpm * g[this.gear] * S.final;
    if (rpm > 7800 && this.gear < g.length - 1) this.gear++;
    if (rpm < 3500 && this.gear > 0) this.gear--;
    this.rpm = wheelRpm * g[this.gear] * S.final;
  }

  // one crash touches for several frames: within 0.4 s only a harder hit adds (the difference)
  damage(amount) {
    if (this.disabled || amount <= 0) return;
    const now = this._time ?? 0;
    if (now - (this._hitAt ?? -9) < 0.4) {
      if (amount <= this._hitAmt) return;
      const extra = amount - this._hitAmt; this._hitAmt = amount; amount = extra;
    } else { this._hitAt = now; this._hitAmt = amount; }
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) this.disabled = true;
  }

  /** Push the car by an impulse (kg·m/s) at a point: changes speed and spin. */
  _impulse(jx, jz, px, pz) {
    const m = this.spec.mass, I = m * 1.9;                    // rough yaw inertia
    this.vx += jx / m; this.vz += jz / m;
    const rx = px - this.x, rz = pz - this.z;
    this.yawRate += ((rz * jx - rx * jz) / I) * 1.0;          // torque about the vertical axis (left = +)
  }
}

/**
 * Car against car. Separates them, bounces them off each other and hands out damage.
 * Returns null when they don't touch, otherwise { impact (m/s), damageA, damageB, x, z }.
 */
export function collideVehicles(A, B, { restitution = 0.25, damagePerMs = 0.0026 } = {}) {
  let best = null;
  for (const ca of A.circles()) for (const cb of B.circles()) {
    const dx = cb.x - ca.x, dz = cb.z - ca.z, d = Math.hypot(dx, dz), pen = 2 * CIRCLE_R - d;
    if (pen > 0 && (!best || pen > best.pen)) best = { pen, nx: d ? dx / d : 1, nz: d ? dz / d : 0, x: (ca.x + cb.x) / 2, z: (ca.z + cb.z) / 2 };
  }
  if (!best) return null;
  const { nx, nz, pen } = best;
  const ma = A.spec.mass, mb = B.spec.mass;
  // push apart, heavier car moves less
  const sa = mb / (ma + mb), sb = ma / (ma + mb);
  A.x -= nx * pen * sa; A.z -= nz * pen * sa;
  B.x += nx * pen * sb; B.z += nz * pen * sb;
  // closing speed along the contact normal
  const closing = (A.vx - B.vx) * nx + (A.vz - B.vz) * nz;
  if (closing <= 0) return { impact: 0, damageA: 0, damageB: 0, x: best.x, z: best.z };
  const j = ((1 + restitution) * closing) / (1 / ma + 1 / mb);
  A._impulse(-j * nx, -j * nz, best.x, best.z);
  B._impulse(j * nx, j * nz, best.x, best.z);
  // who rammed whom: the car driving into the contact deals the hit
  const aInto = Math.max(0, A.vx * nx + A.vz * nz), bInto = Math.max(0, -(B.vx * nx + B.vz * nz));
  const share = aInto + bInto || 1;
  const hitByA = (aInto / share) * A.spec.ram + (bInto / share) * 1;
  const hitByB = (bInto / share) * B.spec.ram + (aInto / share) * 1;
  const base = closing * damagePerMs * (closing > 4 ? 1 : 0.2);
  const damageB = base * hitByA * B.spec.armor * (A.boosting ? 1.5 : 1);
  const damageA = base * hitByB * A.spec.armor * (B.boosting ? 1.5 : 1);
  A.damage(damageA); B.damage(damageB);
  return { impact: closing, damageA, damageB, x: best.x, z: best.z };
}

/**
 * Car against round pillars [{x, z, r}] and a square arena (half-size `bounds`).
 * Returns the hardest impact speed this frame (0 = no contact), with the point.
 */
export function collideStatic(V, pillars = [], bounds = Infinity, { restitution = 0.3, damagePerMs = 0.0016 } = {}) {
  let worst = { impact: 0, x: 0, z: 0 };
  const hit = (nx, nz, pen, px, pz) => {
    V.x += nx * pen; V.z += nz * pen;
    const vn = V.vx * nx + V.vz * nz;                       // < 0: moving into the wall
    if (vn >= 0) return;
    const j = -(1 + restitution) * vn * V.spec.mass;
    V._impulse(j * nx, j * nz, px, pz);
    V.vx *= 0.92; V.vz *= 0.92;                               // scrape
    if (-vn > worst.impact) worst = { impact: -vn, x: px, z: pz };
    if (-vn > 5) V.damage(-vn * damagePerMs * V.spec.armor * 2.2);
  };
  for (const c of V.circles()) {
    for (const p of pillars) {
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz), pen = CIRCLE_R + p.r - d;
      if (pen > 0) hit(d ? dx / d : 1, d ? dz / d : 0, pen, p.x + (dx / d) * p.r, p.z + (dz / d) * p.r);
    }
    if (c.x > bounds - CIRCLE_R) hit(-1, 0, c.x - (bounds - CIRCLE_R), bounds, c.z);
    if (c.x < -bounds + CIRCLE_R) hit(1, 0, -bounds + CIRCLE_R - c.x, -bounds, c.z);
    if (c.z > bounds - CIRCLE_R) hit(0, -1, c.z - (bounds - CIRCLE_R), c.x, bounds);
    if (c.z < -bounds + CIRCLE_R) hit(0, 1, -bounds + CIRCLE_R - c.z, c.x, -bounds);
  }
  return worst;
}
