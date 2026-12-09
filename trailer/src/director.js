// Cinematic camera director: turns the timeline into an exact state for any film
// time — which shot, the story time (after speed ramps), where the police car is
// and how its body moves, where the camera is and what lens it uses, and where
// the unseen car is. Pure maths: deterministic, no rendering, shared by the
// picture and the sound renderers.
import * as THREE from 'three';
import { SHOTS, shotAt, story, CAR, PARK, SUSPECT_LANE, K } from './timeline.js';
import { vnoise1 } from './rng.js';

const Y = new THREE.Vector3(0, 1, 0);
const EASE = {
  linear: (x) => x,
  inOut: (x) => x * x * (3 - 2 * x),
  out: (x) => 1 - (1 - x) * (1 - x),
  in: (x) => x * x,
  smoother: (x) => x * x * x * (x * (x * 6 - 15) + 10),
};

/** 35 mm-equivalent focal length -> vertical fov (deg) for a 16:9 frame */
export function lensFov(mm, aspect = 16 / 9) {
  const hf = 2 * Math.atan(18 / mm);
  return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hf / 2) / aspect));
}

/** story time inside a shot after its speed ramp: s = shot.start + integral(rate) */
export function storyTime(shot, t) {
  const dur = shot.end - shot.start, u = (t - shot.start) / dur;
  const ramp = shot.ramp;
  if (!ramp) return t;
  // piecewise-linear rate(u); integrate exactly
  const pts = ramp[0][0] > 0 ? [[0, ramp[0][1]], ...ramp] : ramp.slice();
  if (pts[pts.length - 1][0] < 1) pts.push([1, pts[pts.length - 1][1]]);
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [u0, r0] = pts[i], [u1, r1] = pts[i + 1];
    if (u <= u0) break;
    const ue = Math.min(u, u1), f = (ue - u0) / (u1 - u0 || 1);
    const re = r0 + (r1 - r0) * f;
    s += (ue - u0) * (r0 + re) / 2;
  }
  return shot.start + s * dur;
}

/** car pose at story time T for a shot anchored at carX (car x at the shot's start) */
export function carPose(shot, T) {
  const T0 = shot.start;
  const x = (shot.car?.x ?? PARK.x) + (story.x(T) - story.x(T0));
  const z = shot.car?.z ?? story.z(T);
  const v = story.v(T);
  const heading = shot.car?.z != null ? 0 : story.heading(T);
  const dh = shot.car?.z != null ? 0 : (story.heading(T + 0.02) - story.heading(T - 0.02)) / 0.04;
  const steer = v > 1 ? Math.atan((2.662 * dh) / v) : 0;
  const pitch = THREE.MathUtils.clamp(story.a(T) * 0.0032, -0.05, 0.045);
  const lat = shot.car?.z != null ? 0 : story.ddz(T);
  const roll = THREE.MathUtils.clamp(-lat * 0.0045, -0.05, 0.05);
  return { x, y: 0, z, heading, v, steer, pitch, roll,
    vx: v * Math.cos(heading), vz: -v * Math.sin(heading) };
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler();
function toWorld(space, p, car, anchor) {
  const v = new THREE.Vector3(p[0], p[1], p[2]);
  if (space === 'world') return v;
  if (space === 'anchor') return v.add(new THREE.Vector3(anchor.x, 0, anchor.z));
  if (space === 'body') {
    _e.set(car.roll, 0, car.pitch, 'XZY'); v.applyEuler(_e);   // body pitch/roll about the car origin
  }
  v.applyAxisAngle(Y, car.heading);
  return v.add(new THREE.Vector3(car.x, car.y, car.z));
}

function slerpDir(a, b, f) {
  const d = THREE.MathUtils.clamp(a.dot(b), -1, 1), th = Math.acos(d);
  if (th < 1e-4) return a.clone().lerp(b, f).normalize();
  const s = Math.sin(th);
  return a.clone().multiplyScalar(Math.sin((1 - f) * th) / s).add(b.clone().multiplyScalar(Math.sin(f * th) / s)).normalize();
}

/** suspect (never shown): distance ahead of the interceptor during the chase */
const GAP = [[36, 900], [42, 420], [46, 240], [52, 200], [60, 170], [68, 150], [76, 140], [84, 120], [92, 90], [96, 70], [98, 60], [99, 55]];
function gapAt(t) {
  if (t <= GAP[0][0]) return GAP[0][1];
  for (let i = 0; i < GAP.length - 1; i++) {
    const [t0, g0] = GAP[i], [t1, g1] = GAP[i + 1];
    if (t <= t1) return g0 + (g1 - g0) * EASE.inOut((t - t0) / (t1 - t0));
  }
  return GAP[GAP.length - 1][1];
}
export const SUSPECT_V = 85;  // m/s when it passes
/** suspect state in the shot's world frame (x relative to this shot's anchoring of the police car) */
export function suspectPose(shot, T, car) {
  if (T < K.launch) {
    const x = PARK.x - 4.4 + SUSPECT_V * (T - K.passBy);
    return { x, z: SUSPECT_LANE, v: SUSPECT_V };
  }
  const g = gapAt(T), gv = (gapAt(T + 0.05) - gapAt(T - 0.05)) / 0.1;
  return { x: car.x + g, z: SUSPECT_LANE + 0.8 * Math.sin(T * 0.7), v: car.v + gv };
}

/** Full state for film time t. */
export function evaluate(t) {
  const { shot, index } = shotAt(t);
  const dur = shot.end - shot.start;
  const u = THREE.MathUtils.clamp((t - shot.start) / dur, 0, 1);
  const T = storyTime(shot, t);
  const car = carPose(shot, T);
  const anchor = carPose(shot, shot.start);
  const st = { t, shot, index, u, T, car, anchor, suspect: suspectPose(shot, T, car) };
  if (shot.black || !shot.cam) { st.cam = null; return st; }

  const cam = shot.cam, keys = cam.keys;
  let i = 0; while (i < keys.length - 2 && u > keys[i + 1].u) i++;
  const k0 = keys[i], k1 = keys[Math.min(i + 1, keys.length - 1)];
  const span = k1.u - k0.u;
  const ease = EASE[k1.e || cam.ease || 'inOut'];
  const f = span > 0 ? ease(THREE.MathUtils.clamp((u - k0.u) / span, 0, 1)) : 0;
  const rig = cam.rig, ls = cam.ls || (rig === 'anchor' ? 'car' : rig);

  const pLocal = k0.p.map((v, j) => v + (k1.p[j] - v) * f);
  const pos = toWorld(rig, pLocal, car, anchor);
  // look direction: from each key's look point, slerped (handles whip-pans)
  const p0 = toWorld(rig, k0.p, car, anchor), p1 = toWorld(rig, k1.p, car, anchor);
  const d0 = toWorld(ls, k0.l, car, anchor).sub(p0).normalize();
  const d1 = toWorld(ls, k1.l, car, anchor).sub(p1).normalize();
  let dir = slerpDir(d0, d1, f);
  // tracking a moving car from a fixed spot: aim at the car itself
  if (ls === 'car' && rig !== 'car') {
    const lp = k0.l.map((v, j) => v + (k1.l[j] - v) * f);
    dir = toWorld('car', lp, car, anchor).sub(pos).normalize();
  }
  const lookDist = toWorld(ls, k0.l, car, anchor).distanceTo(p0) * (1 - f) + toWorld(ls, k1.l, car, anchor).distanceTo(p1) * f;
  const mm = k0.mm + (k1.mm - k0.mm) * f;
  const roll = (k0.roll ?? 0) + ((k1.roll ?? 0) - (k0.roll ?? 0)) * f;

  // camera vibration: subtle, from the tracking vehicle at speed, plus scripted jolts
  const tracking = rig === 'car' || rig === 'body';
  let amp = tracking ? 0.0035 * Math.min(1, car.v / 70) : 0.0006;
  if (shot.shake) { const s = shot.shake, x = (u - s.at) * dur / s.dur; if (x > 0 && x < 1) amp += s.amp * Math.exp(-x * 4); }
  const n = (o) => (vnoise1(t * 9 + o) - 0.5) * 2;
  const jitter = new THREE.Vector3(n(1.3), n(7.1), n(3.7)).multiplyScalar(amp);
  pos.add(jitter);
  dir.add(new THREE.Vector3(n(11.2), n(5.9), n(2.4)).multiplyScalar(amp * 0.25)).normalize();

  st.cam = { pos, dir, look: pos.clone().add(dir.clone().multiplyScalar(lookDist)), mm, fov: lensFov(mm), roll, focus: lookDist };
  if (shot.dof) st.cam.dof = { ...shot.dof, focus: shot.dof.f === 'look' ? lookDist : shot.dof.f };
  return st;
}

/** Camera velocity (m/s) by finite difference, for rain streaks, wind noise and Doppler. */
export function cameraVelocity(t, h = 1 / 240) {
  const a = evaluate(t - h), b = evaluate(t + h);
  if (!a.cam || !b.cam || a.shot !== b.shot) return new THREE.Vector3();
  return b.cam.pos.clone().sub(a.cam.pos).divideScalar(2 * h);
}

export { SHOTS, CAR };
