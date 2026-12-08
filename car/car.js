// Car module: the procedural One:1 hypercar as a drop-in game object.
// Knows nothing about levels, cameras or audio; it only needs three.js.
//
//   const car = new Car({ paint: '#0d0e10', accent: '#d0101a' });
//   scene.add(car.root);                  // move/rotate car.root from your game
//   car.attachSound(engineSound);         // optional: pops -> flames, rpm -> body shake
//   car.speed = 22; car.steer = 0.2;      // m/s along +X, front-wheel angle in rad
//   car.update(dt);                       // every frame
//
// Units are metres. +X is the front of the car, +Y up, ground at y = 0.
import * as THREE from 'three';
import { buildCar } from './koenigsegg.js';
import { ExhaustFlames } from './koenigsegg-fx.js';

export const BEACON_MODES = ['off', 'cruise', 'quad', 'alternate', 'sweep', 'strobe'];
export const CAR_SPEC = { length: 4.5, width: 2.06, height: 1.15, wheelbase: 2.662, maxSteer: 0.6 };

let shadowTex = null;
function contactShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)'); grd.addColorStop(0.55, 'rgba(0,0,0,0.35)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  return (shadowTex = new THREE.CanvasTexture(c));
}

export class Car {
  constructor({ paint = '#0d0e10', accent = '#d0101a', contactShadow = true, police = true } = {}) {
    this.model = buildCar({ paint, accent, police });   // police: false = civilian (no livery or light bar)
    this.body = this.model.car;            // sprung body: engine shake is applied here
    this.root = new THREE.Group();         // the game moves this
    this.root.name = 'Car';
    this.root.add(this.body);

    if (contactShadow) {
      this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.9),
        new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false }));
      this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.002;
      this.root.add(this.shadow);
    }

    this.flames = new ExhaustFlames(this.body, this.model.exhaustOrigin);

    // split each wheel into a steering hub (with the caliper) and a rolling part
    this.wheels = this.model.wheels.map((hub) => {
      const roll = new THREE.Group();
      for (const ch of [...hub.children]) if (ch !== hub.userData.caliper) roll.add(ch);
      hub.add(roll);
      const { radius, front, side } = hub.userData;
      return { hub, roll, radius, front, side, baseYaw: hub.rotation.y };
    });

    this.speed = 0;     // m/s, + forwards
    this.steer = 0;     // rad, + turns left
    this.sound = null;
    this._t = 0;
  }

  /** Link a CarSound: exhaust pops fire the flames and the rpm shakes the body. */
  attachSound(sound) {
    this.sound = sound;
    if (sound) sound.onPop = (amp, bang) => this.flames.burst(amp, bang);
    return this;
  }

  setColors(paint, accent) { this.model.setColors(paint, accent); }
  setLights(on) { this.model.setLights(on); }
  setDRLColor(c) { this.model.setDRLColor(c); }
  /** Light bar: 'off' | 'cruise' | 'quad' | 'alternate' | 'sweep' | 'strobe' (true = 'quad'). */
  setBeacons(mode) { this.model.setBeacons(mode); }
  get beaconMode() { return this.model.getBeaconMode(); }
  /** Wig-wag headlights + tail lamps: true, false or 'auto' (on with flashing light-bar modes). */
  setWigWag(v) { this.model.setWigWag(v); }
  /** Light-up sequence of the daytime running lights (play it on engine start). */
  welcome() { this.model.welcome(); }
  measure() { return this.model.measure(); }

  update(dt) {
    this._t += dt;
    this.model.update(dt);
    this.flames.update(dt);
    const st = Math.max(-CAR_SPEC.maxSteer, Math.min(CAR_SPEC.maxSteer, this.steer));
    for (const w of this.wheels) {
      w.roll.rotation.z -= w.side * (this.speed * dt) / w.radius;
      if (w.front) w.hub.rotation.y = w.baseYaw + st;
    }
    // engine vibration through the chassis (sub-millimetre, rpm-locked)
    const s = this.sound, rpm = s?.rpm ?? 0, running = !!s && (s.state === 'running' || s.state === 'cranking');
    const t = this._t;
    this.body.position.y = running ? Math.sin(t * (rpm / 60) * Math.PI * 2 * 0.5) * 0.0006 * (1 - Math.min(1, rpm / 4000)) : 0;
    this.body.rotation.x = running ? Math.sin(t * 31) * 0.0004 * (rpm < 1800 ? 1 : 0.3) : 0;
  }

  dispose() {
    if (this.sound?.onPop) this.sound.onPop = null;
    this.flames.dispose();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material ?? [])) { for (const k in m) if (m[k]?.isTexture && m[k] !== shadowTex) m[k].dispose(); m.dispose(); }
    });
  }
}
