// Trailer-only visual effects layered on top of the game's storm bridge:
// rain that reacts to the lights, tyre spray and lingering mist, exhaust steam,
// headlight beams and red/blue haze, rain beads on the paint, the unseen car
// (only its light, spray and reflections), distant tail-light glints, and the
// dark coastline revealed by lightning. All deterministic (seeded).
import * as THREE from 'three';
import { mulberry32 } from './rng.js';

const BAR_BLUE = new THREE.Color(0.25, 0.45, 1.6), BAR_RED = new THREE.Color(1.7, 0.12, 0.1);

function softTex(stops = [[0, 1], [0.35, 0.5], [1, 0]]) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d'), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, a] of stops) g.addColorStop(o, `rgba(255,255,255,${a})`);
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

// ---------------------------------------------------------------- rain
// Streaks in a box around the camera. Each drop's position is a pure function of
// time, so no state. Streak length follows the drop's speed relative to the camera.
export class Rain {
  constructor(scene, { count = 14000, box = [56, 30, 56] } = {}) {
    const rnd = mulberry32(77);
    this.box = new THREE.Vector3(...box);
    const base = new Float32Array(count * 2 * 3), seed = new Float32Array(count * 2), end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = rnd() * box[0], y = rnd() * box[1], z = rnd() * box[2], s = rnd();
      for (let k = 0; k < 2; k++) { base.set([x, y, z], (i * 2 + k) * 3); seed[i * 2 + k] = s; end[i * 2 + k] = k; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(base, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.u = {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: this.box },
      uVel: { value: new THREE.Vector3(2.6, -10.5, 1.4) }, uCamVel: { value: new THREE.Vector3() }, uStreak: { value: 0.022 },
      uFlash: { value: 0 }, uBarPos: { value: new THREE.Vector3(0, -100, 0) }, uBarB: { value: 0 }, uBarR: { value: 0 },
      uHeadPos: { value: new THREE.Vector3(0, -100, 0) }, uHeadDir: { value: new THREE.Vector3(1, 0, 0) }, uHead: { value: 0 },
      uAmb: { value: 1 }, uSusPos: { value: new THREE.Vector3(0, -100, 0) }, uSus: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: /* glsl */`
        uniform float uTime, uStreak, uFlash, uBarB, uBarR, uHead, uAmb, uSus;
        uniform vec3 uCam, uBox, uVel, uCamVel, uBarPos, uHeadPos, uHeadDir, uSusPos;
        attribute float aSeed; attribute float aEnd;
        varying vec3 vCol; varying float vA;
        void main() {
          vec3 vel = uVel * (0.85 + 0.3 * aSeed);
          vec3 p = position + vel * uTime;
          p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;      // wrap around the camera
          vec3 rel = vel - uCamVel;
          p -= rel * uStreak * aEnd;                                      // streak tail
          // light picked up by the drop
          float lamp = 0.0;
          float lx = mod(p.x + 200.0, 32.0) - 10.0;                       // street lamps every 32 m
          lamp = 0.35 * exp(-(lx * lx) / 30.0) * smoothstep(-1.0, 8.0, p.y) * exp(-(p.z - 1.8) * (p.z - 1.8) / 50.0);
          vec3 c = vec3(0.16, 0.19, 0.24) * uAmb + vec3(1.0, 0.62, 0.3) * lamp + vec3(0.8, 0.85, 1.0) * uFlash * 1.4;
          float db = length(p - uBarPos);
          c += (vec3(0.25, 0.45, 1.6) * uBarB + vec3(1.7, 0.12, 0.1) * uBarR) * 9.0 / (1.0 + db * db);
          vec3 hp = p - uHeadPos; float ha = dot(normalize(hp), uHeadDir), hd = length(hp);
          c += vec3(0.75, 0.85, 1.0) * uHead * smoothstep(0.86, 0.97, ha) * 40.0 / (1.0 + hd * hd * 0.15);
          float ds = length(p - uSusPos);
          c += vec3(1.0, 0.95, 0.9) * uSus * 6.0 / (1.0 + ds * ds * 0.2);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = -mv.z;
          vA = (0.18 + 0.2 * aSeed) * smoothstep(0.15, 1.2, dist) * smoothstep(30.0, 12.0, dist);
          vCol = c;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`varying vec3 vCol; varying float vA; void main() { gl_FragColor = vec4(vCol * vA, 1.0); }`,
    });
    this.mesh = new THREE.LineSegments(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }
  update(time, camPos, camVel, s) {
    const u = this.u;
    u.uTime.value = time; u.uCam.value.copy(camPos); u.uCamVel.value.copy(camVel);
    u.uFlash.value = s.flash; u.uBarPos.value.copy(s.barPos); u.uBarB.value = s.barB; u.uBarR.value = s.barR;
    u.uHeadPos.value.copy(s.headPos); u.uHeadDir.value.copy(s.headDir); u.uHead.value = s.head;
    u.uSusPos.value.copy(s.susPos); u.uSus.value = s.sus;
  }
}

// ---------------------------------------------------------------- particles (spray, mist, steam)
const PVERT = /* glsl */`
  attribute float aSize; attribute float aAlpha; attribute vec3 aCol;
  varying float vAlpha; varying vec3 vCol;
  uniform float uScale;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.05, -mv.z);
    vAlpha = aAlpha; vCol = aCol;
    gl_Position = projectionMatrix * mv;
  }`;
const PFRAG = /* glsl */`
  uniform sampler2D uTex; varying float vAlpha; varying vec3 vCol;
  void main() { float a = texture2D(uTex, gl_PointCoord).a; gl_FragColor = vec4(vCol * a * vAlpha, 1.0); }`;

export class Particles {
  constructor(scene, max = 9000, { scale = 1 } = {}) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.age = new Float32Array(max); this.life = new Float32Array(max); this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max); this.kind = new Uint8Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr); g.setAttribute('aSize', this.sizeAttr); g.setAttribute('aAlpha', this.alphaAttr); g.setAttribute('aCol', this.colAttr);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: softTex([[0, 1], [0.3, 0.6], [0.7, 0.15], [1, 0]]) }, uScale: { value: 540 * scale } },
      vertexShader: PVERT, fragmentShader: PFRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6;
    scene.add(this.points);
    this.rnd = mulberry32(1);
  }
  reset(seed) { this.n = 0; this.rnd = mulberry32(seed); }
  emit(x, y, z, vx, vy, vz, { life = 1, s0 = 0.1, s1 = 0.6, a = 0.1, drag = 2, grav = -9.8, kind = 0 } = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a; this.drag[i] = drag; this.grav[i] = grav; this.kind[i] = kind;
  }
  step(dt) {
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) continue;
      const k = Math.exp(-this.drag[i] * dt);
      for (let c = 0; c < 3; c++) { this.v[i * 3 + c] *= k; }
      this.v[i * 3 + 1] += this.grav[i] * dt;
      for (let c = 0; c < 3; c++) this.p[i * 3 + c] += this.v[i * 3 + c] * dt;
      if (this.p[i * 3 + 1] < 0.02) { this.p[i * 3 + 1] = 0.02; this.v[i * 3 + 1] *= -0.1; }
      if (j !== i) {
        for (let c = 0; c < 3; c++) { this.p[j * 3 + c] = this.p[i * 3 + c]; this.v[j * 3 + c] = this.v[i * 3 + c]; }
        this.age[j] = this.age[i]; this.life[j] = this.life[i]; this.s0[j] = this.s0[i]; this.s1[j] = this.s1[i];
        this.a0[j] = this.a0[i]; this.drag[j] = this.drag[i]; this.grav[j] = this.grav[i]; this.kind[j] = this.kind[i];
      }
      j++;
    }
    this.n = j;
  }
  /** fill GPU buffers; light(x,y,z,kind) -> [r,g,b] */
  upload(light) {
    const P = this.posAttr.array, S = this.sizeAttr.array, A = this.alphaAttr.array, C = this.colAttr.array;
    for (let i = 0; i < this.n; i++) {
      const f = this.age[i] / this.life[i];
      P[i * 3] = this.p[i * 3]; P[i * 3 + 1] = this.p[i * 3 + 1]; P[i * 3 + 2] = this.p[i * 3 + 2];
      S[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(f);
      A[i] = this.a0[i] * Math.min(1, f * 8) * (1 - f) * (1 - f);
      const c = light(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], this.kind[i]);
      C[i * 3] = c[0]; C[i * 3 + 1] = c[1]; C[i * 3 + 2] = c[2];
    }
    this.geo.setDrawRange(0, this.n);
    for (const a of [this.posAttr, this.sizeAttr, this.alphaAttr, this.colAttr]) { a.needsUpdate = true; a.addUpdateRange?.(0, this.n * a.itemSize); }
  }
}

// ---------------------------------------------------------------- beams + haze on the car
export class CarLightFX {
  constructor(car) {
    this.car = car;
    const body = car.body;
    // the car's own lights: two headlight spots and the two light-bar strobes
    this.spots = []; this.bar = [];
    body.traverse((o) => {
      if (o.isSpotLight) this.spots.push(o);
      if (o.isPointLight && o.distance === 18) this.bar.push(o);
    });
    // visible headlight beams in the rain
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */`varying float vH; varying vec3 vN; varying vec3 vV;
        void main() { vH = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`uniform float uK; varying float vH; varying vec3 vN; varying vec3 vV;
        void main() { float f = clamp(abs(dot(normalize(vN), normalize(vV))), 1e-3, 1.0); float h = clamp(vH, 1e-3, 1.0);
          gl_FragColor = vec4(vec3(0.55, 0.68, 0.95) * uK * f * f * pow(h, 2.2) * 0.07, 1.0); }`,
    });
    this.beams = [];
    for (const sd of [1, -1]) {
      const len = 26;
      const geo = new THREE.CylinderGeometry(0.06, 4.2, len, 24, 1, true);
      geo.translate(0, -len / 2, 0);          // apex at the lamp
      const m = new THREE.Mesh(geo, beamMat.clone());
      m.position.set(2.05, 0.56, sd * 0.72);
      m.lookAt(new THREE.Vector3(14, -0.35, sd * 1.1));        // local: target like the spot
      m.rotateX(-Math.PI / 2);                                  // cylinder -Y axis -> forward
      m.frustumCulled = false; m.renderOrder = 7;
      body.add(m); this.beams.push(m);
    }
    // red / blue haze around the light bar (atmospheric scatter in the rain)
    const haze = softTex([[0, 1], [0.25, 0.45], [0.6, 0.1], [1, 0]]);
    this.haze = [BAR_BLUE, BAR_RED].map((col, i) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haze, color: col.clone(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      s.position.set(0.2, 1.2, i ? 0.35 : -0.35); s.scale.set(7, 5, 1); s.renderOrder = 8;
      body.add(s); return s;
    });
    // soft red glow behind the tail lamps
    this.tail = new THREE.Sprite(new THREE.SpriteMaterial({ map: haze, color: new THREE.Color(1.2, 0.05, 0.04), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0 }));
    this.tail.position.set(-2.3, 0.55, 0); this.tail.scale.set(3.4, 1.6, 1); body.add(this.tail);
  }
  get head() { return this.spots.length ? Math.max(...this.spots.map((s) => s.intensity)) / 170 : 0; }
  get barB() { return (this.bar[0]?.intensity ?? 0) / 55; }
  get barR() { return (this.bar[1]?.intensity ?? 0) / 55; }
  update(lightsOn, hazeK = 1) {
    this.spots.forEach((s, i) => { if (this.beams[i]) this.beams[i].material.uniforms.uK.value = s.intensity / 170; });
    this.haze[0].material.opacity = 0.16 * this.barB * hazeK;
    this.haze[1].material.opacity = 0.16 * this.barR * hazeK;
    this.tail.material.opacity = lightsOn ? 0.1 : 0;
  }
}

// ---------------------------------------------------------------- rain beads on the paint
export function rainBeads(car, count = 5200) {
  const rnd = mulberry32(5);
  const tris = []; let total = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  car.root.updateMatrixWorld(true);
  car.body.traverse((o) => {
    if (!o.isMesh || o.userData.noMeasure || !o.geometry?.attributes?.position) return;
    const m = o.material; if (Array.isArray(m) || m.transparent || m.isShaderMaterial) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, mw = o.matrixWorld;
    const nt = idx ? idx.count / 3 : pos.count / 3;
    if (nt > 200000) return;
    for (let t = 0; t < nt; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(mw); b.fromBufferAttribute(pos, i1).applyMatrix4(mw); c.fromBufferAttribute(pos, i2).applyMatrix4(mw);
      n.subVectors(c, b).cross(a.clone().sub(b));
      const area = n.length() / 2; if (area < 1e-7) continue;
      n.normalize(); if (n.y < 0) n.negate();
      if (n.y < 0.55 || Math.min(a.y, b.y, c.y) < 0.45) continue;
      total += area; tris.push([a.clone(), b.clone(), c.clone(), n.clone(), total]);
    }
  });
  const geo = new THREE.SphereGeometry(1, 8, 6);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.02, metalness: 0, clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 2.2 });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const inv = new THREE.Matrix4().copy(car.body.matrixWorld).invert();
  let k = 0;
  for (; k < count && tris.length; k++) {
    const r = rnd() * total; let lo = 0, hi = tris.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tris[mid][4] < r) lo = mid + 1; else hi = mid; }
    const [ta, tb, tc, tn] = tris[lo];
    let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    p.copy(ta).addScaledVector(tb.clone().sub(ta), u).addScaledVector(tc.clone().sub(ta), v).addScaledVector(tn, 0.0012);
    p.applyMatrix4(inv);
    const r0 = 0.0015 + 0.0042 * Math.pow(rnd(), 2.2);
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tn);
    s.set(r0, r0 * 0.45, r0);
    m4.compose(p, q, s); inst.setMatrixAt(k, m4);
  }
  inst.count = k;
  inst.frustumCulled = false;
  car.body.add(inst);
  return inst;
}

// ---------------------------------------------------------------- the unseen car: light only
export class SuspectFX {
  constructor(scene) {
    const tex = softTex([[0, 1], [0.12, 0.85], [0.35, 0.2], [1, 0]]);
    const mk = (col, sx, sy) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); s.scale.set(sx, sy, 1); s.renderOrder = 9; scene.add(s); return s; };
    this.heads = [mk(new THREE.Color(3, 3, 3.4), 1.3, 0.9), mk(new THREE.Color(3, 3, 3.4), 1.3, 0.9)];
    this.tails = [mk(new THREE.Color(3, 0.1, 0.06), 0.9, 0.6), mk(new THREE.Color(3, 0.1, 0.06), 0.9, 0.6)];
    // a long streak of light: stretched sprite along the road
    this.streak = mk(new THREE.Color(1.6, 1.5, 1.6), 30, 0.5);
    this.light = new THREE.PointLight(0xdfe6ff, 0, 45, 1.6); scene.add(this.light);
    this.redLight = new THREE.PointLight(0xff2010, 0, 25, 1.8); scene.add(this.redLight);
    this.hide();
  }
  hide() { for (const s of [...this.heads, ...this.tails, this.streak]) s.visible = false; this.light.intensity = 0; this.redLight.intensity = 0; }
  /** pass-by: x, z, v; cam = camera position (heads face -X approach, tails after) */
  update(x, z, cam, { mode = 'pass', near = false } = {}) {
    this.hide();
    if (mode === 'pass') {
      const front = x + 2.2, rear = x - 2.2;
      for (const [i, sd] of [[0, -0.7], [1, 0.7]]) {
        this.heads[i].position.set(front, 0.6, z + sd); this.heads[i].visible = true;
        const toCam = cam.x - front;          // headlights glare only while they face the camera
        this.heads[i].material.opacity = toCam > 0 ? 1 : Math.max(0, 1 + toCam / 6);
        this.tails[i].position.set(rear, 0.65, z + sd); this.tails[i].visible = true;
        this.tails[i].material.opacity = cam.x > rear ? 0.25 : 1;
      }
      this.streak.position.set(x - 9, 0.55, z); this.streak.visible = true;
      this.streak.material.opacity = 0.22 * Math.max(0, 1 - Math.abs(x - cam.x) / 70);
      this.light.position.set(front + 3, 1.0, z); this.light.intensity = 260;
      this.redLight.position.set(rear - 1, 0.7, z); this.redLight.intensity = 40;
    } else if (mode === 'ghost') {
      // only two red glints far ahead, in and out of the rain
      const k = near ? 1 : 0.45;
      for (const [i, sd] of [[0, -0.7], [1, 0.7]]) {
        this.tails[i].position.set(x - 2.2, 0.65, z + sd); this.tails[i].visible = true;
        this.tails[i].material.opacity = k;
        this.tails[i].scale.set(near ? 1.2 : 2.2, near ? 0.8 : 1.4, 1);
      }
    }
  }
}

// ---------------------------------------------------------------- the dark coastline
// Layered headlands far beyond the bridge: nearly black, a touch lighter with
// distance (aerial perspective), only really seen against lightning.
export function coastline(scene) {
  const rnd = mulberry32(9);
  const group = new THREE.Group();
  const ridge = (cx, cz, len, ang, h, shade, seed) => {
    const pts = [], N = 160, ph = [rnd() * 10, rnd() * 10, rnd() * 10];
    for (let i = 0; i <= N; i++) {
      const u = i / N, env = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u * 1.15 - 0.075))), 0.7);
      const n = 0.55 * Math.sin(u * 7.1 + ph[0]) + 0.3 * Math.sin(u * 17.3 + ph[1]) + 0.15 * Math.sin(u * 41.7 + ph[2]);
      pts.push([u * len - len / 2, h * env * (0.62 + 0.38 * n)]);
    }
    const shape = new THREE.Shape(); shape.moveTo(pts[0][0], -60);
    for (const [x, y] of pts) shape.lineTo(x, Math.max(-2, y));
    shape.lineTo(pts[pts.length - 1][0], -60); shape.closePath();
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(shade, shade * 1.25, shade * 1.6), fog: false });
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
    m.position.set(cx, -7.5, cz); m.lookAt(0, -7.5, 0); m.renderOrder = -6; group.add(m);
  };
  // far headland at the end of the bridge, the far shore across the water, and a low near point
  ridge(1150, -120, 900, 0, 120, 0.016, 1); ridge(980, 520, 1100, 0, 85, 0.02, 2);
  ridge(-200, 1200, 1500, 0, 135, 0.022, 3); ridge(-1150, 300, 1000, 0, 90, 0.02, 4);
  ridge(250, -1250, 1600, 0, 70, 0.024, 5); ridge(700, 150, 420, 0, 34, 0.011, 6);
  // a few distant lights on the far shore (a deserted coast: very few)
  const tex = softTex([[0, 1], [0.2, 0.5], [1, 0]]);
  for (let i = 0; i < 10; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(1.4, 0.8, 0.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0.45 }));
    const ang = 0.25 + rnd() * 0.5, r = 1050 + rnd() * 80;
    s.position.set(Math.cos(ang) * r, -3 + rnd() * 6, Math.sin(ang) * r); s.scale.setScalar(4 + rnd() * 3);
    group.add(s);
  }
  scene.add(group);
  return group;
}

// ---------------------------------------------------------------- automotive environment
// The game's dark storm environment plus two long, dim, cold soft-box strips
// overhead and warm lamp glints: what a car cinematographer would rig so the
// black paint's shape reads in the clear-coat, without lighting the night.
export function filmEnvironment(renderer) {
  const envScene = new THREE.Scene();
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const c = cv.getContext('2d'), g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#46505f'); g.addColorStop(0.45, '#1c222b'); g.addColorStop(0.55, '#0c1016'); g.addColorStop(1, '#020304');
  c.fillStyle = g; c.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide })));
  for (const [z, k] of [[-1.6, 1.0], [1.9, 0.7]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(16, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.66, 0.85).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(0, 6.5, z); m.rotation.x = Math.PI / 2; envScene.add(m);
  }
  const rim = new THREE.Mesh(new THREE.PlaneGeometry(3, 9), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.42, 0.6), side: THREE.DoubleSide }));
  rim.position.set(-8.5, 2.5, 0); rim.rotation.y = Math.PI / 2; envScene.add(rim);
  for (const [x, z] of [[6, 3], [-7, 4], [3, -6]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.8, 0.8) }));
    m.position.set(x, 2.5, z); m.lookAt(0, 0, 0); envScene.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  return pm.fromScene(envScene, 0.02).texture;
}

/** Trailer-only tweak of the game's ocean: break the foam into streaks and keep it darker in wide shots. */
export function patchOcean(scene) {
  scene.traverse((o) => {
    const m = o.material;
    if (!o.isMesh || !m?.isShaderMaterial || !m.uniforms?.uFogD) return;
    const from = 'col = mix(col, vec3(0.32, 0.36, 0.4) * (1.0 + uFlash * 2.5), foam * 0.75);';
    if (!m.fragmentShader.includes(from)) return;
    m.fragmentShader = m.fragmentShader.replace(from,
      'foam *= smoothstep(0.42, 0.78, fbm(vW.xz * 1.6 + vec2(uTime * 0.9, uTime * 0.2)) + 0.25 * fbm(vW.xz * 5.0 - uTime));\n' +
      '        col = mix(col, vec3(0.12, 0.14, 0.16) * (1.0 + uFlash * 4.0), foam * 0.7);');
    m.needsUpdate = true;
  });
}
