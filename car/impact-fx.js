// Crash effects that read as real at night: a short, hot shower of grinding sparks
// drawn as motion-blurred streaks (white-yellow head, orange tail, gone in a
// fraction of a second), a brief orange flash lighting the cars and the wet
// ground, and a puff of dark grinding smoke on big hits.
//
//   const fx = new ImpactFX(scene);
//   fx.burst(x, z, strength, { dirX, dirZ });   // strength 0..1; dir = the way the sparks fly (optional)
//   fx.update(dt);                               // every frame
import * as THREE from 'three';

const MAX = 600;

export class ImpactFX {
  constructor(scene) {
    this.sparks = [];
    this.pos = new Float32Array(MAX * 6);
    this.col = new Float32Array(MAX * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.geo = g;
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    }));
    this.lines.frustumCulled = false;
    scene.add(this.lines);
    this.light = new THREE.PointLight(0xffa04a, 0, 18, 2);
    scene.add(this.light);
    this._flash = 0;
    // grinding smoke
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const cg = c.getContext('2d'), r = cg.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    cg.fillStyle = r; cg.fillRect(0, 0, 64, 64);
    this.smokeTex = new THREE.CanvasTexture(c);
    this.smoke = [];
    this.scene = scene;
  }

  burst(x, z, strength = 0.5, { dirX = 0, dirZ = 0, y = 0.45 } = {}) {
    const s = Math.max(0.05, Math.min(1, strength));
    const n = Math.round(14 + 70 * s);
    const hasDir = dirX || dirZ;
    for (let i = 0; i < n; i++) {
      let ax, az;
      if (hasDir) {                       // a fan along the scrape direction
        const a = Math.atan2(dirZ, dirX) + (Math.random() - 0.5) * 1.6;
        ax = Math.cos(a); az = Math.sin(a);
      } else { const a = Math.random() * Math.PI * 2; ax = Math.cos(a); az = Math.sin(a); }
      const sp = (8 + Math.random() * 22) * (0.5 + 0.5 * s);
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 0.4, y: y + Math.random() * 0.3, z: z + (Math.random() - 0.5) * 0.4,
        vx: ax * sp, vy: 1 + Math.random() * 5, vz: az * sp,
        life: 0, max: 0.12 + Math.random() * 0.33 * (0.6 + s),
      });
    }
    if (this.sparks.length > MAX) this.sparks.splice(0, this.sparks.length - MAX);
    this.light.position.set(x, y + 0.6, z);
    this._flash = Math.max(this._flash, 12 + 40 * s);
    if (s > 0.35) for (let k = 0; k < 2 + Math.round(3 * s); k++) this._puff(x, y, z, s);
  }

  _puff(x, y, z, s) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: 0x2b2b2d, transparent: true, opacity: 0.55, depthWrite: false }));
    m.position.set(x + (Math.random() - 0.5), y + Math.random() * 0.5, z + (Math.random() - 0.5));
    m.scale.setScalar(0.8 + s);
    this.scene.add(m);
    this.smoke.push({ m, life: 0, max: 0.9 + Math.random() * 0.6, size: 0.8 + s, vx: (Math.random() - 0.5) * 1.5, vz: (Math.random() - 0.5) * 1.5 });
  }

  update(dt) {
    const P = this.pos, C = this.col;
    let n = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life += dt;
      if (p.life >= p.max) { this.sparks.splice(i, 1); continue; }
      const drag = Math.exp(-dt * 2.5);
      p.vx *= drag; p.vz *= drag; p.vy -= 9.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02) { p.y = 0.02; p.vy = -p.vy * 0.25; p.vx *= 0.6; p.vz *= 0.6; }
    }
    for (const p of this.sparks) {
      const k = 1 - p.life / p.max;                       // 1 = just born
      const heat = k * k;
      // the streak is where the spark was ~1/30 s ago: long when fast, short when slowing
      const L = 0.03;
      const o = n * 6;
      P[o] = p.x; P[o + 1] = p.y; P[o + 2] = p.z;
      P[o + 3] = p.x - p.vx * L; P[o + 4] = p.y - p.vy * L; P[o + 5] = p.z - p.vz * L;
      // head: white-hot cooling to orange; tail: dim red
      C[o] = 1.6 * k; C[o + 1] = (0.55 + 0.75 * heat) * k; C[o + 2] = 0.35 * heat * k;
      C[o + 3] = 0.5 * k; C[o + 4] = 0.12 * k; C[o + 5] = 0;
      n++;
    }
    this.geo.setDrawRange(0, n * 2);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this._flash *= Math.exp(-dt / 0.06);
    this.light.intensity = this._flash < 0.2 ? 0 : this._flash;
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i]; s.life += dt;
      if (s.life >= s.max) { s.m.removeFromParent(); s.m.material.dispose(); this.smoke.splice(i, 1); continue; }
      const k = s.life / s.max;
      s.m.position.x += s.vx * dt; s.m.position.z += s.vz * dt; s.m.position.y += dt * 0.9;
      s.m.scale.setScalar(s.size * (1 + k * 2.5)); s.m.material.opacity = 0.5 * (1 - k);
    }
  }
}
