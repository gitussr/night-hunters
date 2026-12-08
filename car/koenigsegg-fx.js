// Electric-blue exhaust plume for the One:1, fired by the engine synth's pop events.
// Designed after the reference "flame.jpg" (a jet engine on afterburner): a
// blinding white-hot core right at the nozzle, flowing into a long, saturated
// cyan-to-electric-blue plume with streaky turbulent flow, soft billowing edges
// and a ragged fading tip. A strong blue light washes the bodywork and wet road.
import * as THREE from 'three';

// Each layer is a cylinder (y = 0 at the nozzle, y = 1 at the tip) that the vertex
// shader reshapes into the plume profile. Brightness comes from how directly a
// point faces the camera, which reads as a glowing volume rather than a skin.
const VERT = /* glsl */`
  uniform float uLen, uR0, uExp, uAspect, uShell, uDiamonds, uN, uTime;
  varying float vS; varying vec3 vN; varying vec3 vV; varying float vAng;
  void main() {
    float s = position.y;
    vS = s;
    float r = uR0 * (1.0 + uExp * s) * uShell;
    // the core pinches at each shock (diamond train), and closes towards its end
    if (uDiamonds > 0.5) {
      float c = abs(cos(3.14159 * s * uN));
      r *= (0.42 + 0.58 * c) * (1.0 - smoothstep(0.55, 1.0, s));
    }
    r *= 1.0 + 0.06 * sin(uTime * 47.0 + s * 21.0) * s;            // turbulent wobble
    vec3 p = vec3(-s * uLen, position.x * r, position.z * r * uAspect);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normalize(vec3(0.0, position.x, position.z / uAspect)));
    vV = normalize(-mv.xyz);
    vAng = atan(position.z, position.x);
    gl_Position = projectionMatrix * mv;
  }`;

const FRAG = /* glsl */`
  uniform float uTime, uAmp, uDiamonds, uN, uGain, uNormal, uFall;
  uniform vec3 uColA, uColB;
  varying float vS; varying vec3 vN; varying vec3 vV; varying float vAng;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    float s = vS;
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float vol = pow(facing, 1.6);                                   // thick through the middle
    // streaks: noise stretched along the flow, scrolling downstream
    float turb = n2(vec2(vAng * 7.0, s * 3.0 - uTime * 26.0)) * 0.55 + n2(vec2(vAng * 15.0, s * 7.0 - uTime * 48.0)) * 0.3
               + n2(vec2(vAng * 3.0, s * 14.0 - uTime * 70.0)) * 0.15;
    float along = smoothstep(0.0, 0.02, s) * pow(1.0 - s, uFall);   // attached at the nozzle, fades to a ragged tip
    along *= smoothstep(0.0, 0.25, (1.0 - s) + (turb - 0.5) * 0.5);
    float k = along * vol * (0.55 + 0.9 * turb);
    vec3 col = mix(uColA, uColB, s);
    if (uDiamonds > 0.5) {
      // bright Mach disks at the pinch points of the diamond train
      float shock = pow(1.0 - abs(cos(3.14159 * s * uN)), 10.0) * (1.0 - s);
      k = along * (0.3 + 0.25 * vol) * (0.85 + 0.3 * turb) + shock * 3.2 * vol;
      col = mix(uColA, uColB, smoothstep(0.0, 0.9, s));
    }
    k *= uAmp;
    // outer layers blend normally so the blue stays saturated over a bright
    // background; the core is additive (and bright enough to bloom)
    if (uNormal > 0.5) gl_FragColor = vec4(col * (0.9 + 1.4 * k), clamp(k * uGain, 0.0, 0.92));
    else gl_FragColor = vec4(col * k * uGain, 1.0);
  }`;

function layer(opts) {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 48, 96, true);
  geo.translate(0, 0.5, 0);
  const u = {
    uLen: { value: 0.8 }, uR0: { value: opts.r0 }, uExp: { value: opts.exp }, uAspect: { value: opts.aspect },
    uShell: { value: 1 }, uDiamonds: { value: opts.diamonds ? 1 : 0 }, uN: { value: opts.n || 5 },
    uTime: { value: 0 }, uAmp: { value: 0 }, uGain: { value: opts.gain }, uNormal: { value: opts.normal ? 1 : 0 }, uFall: { value: opts.fall ?? 1.3 },
    uColA: { value: new THREE.Color(...opts.colA) }, uColB: { value: new THREE.Color(...opts.colB) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, blending: opts.normal ? THREE.NormalBlending : THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false; m.renderOrder = 10;
  return { m, u, lenK: opts.lenK };
}

export class ExhaustFlames {
  // parent: the Object3D the flames ride on (the car body); origin in its local space
  constructor(parent, origin) {
    this.origin = origin.clone();
    this.group = new THREE.Group();
    this.group.position.copy(this.origin).add(new THREE.Vector3(-0.005, 0, 0));
    parent.add(this.group);
    // outer sheath (violet-blue), mantle (electric blue), core (white-cyan, diamonds)
    this.layers = [
      // soft electric-blue haze that billows outward
      layer({ r0: 0.065, exp: 1.9, aspect: 1.9, gain: 1.1, colA: [0.05, 0.35, 1.0], colB: [0.06, 0.12, 0.85], lenK: 1.0, fall: 1.1 }),
      // main cyan → electric-blue body with streaky flow
      layer({ r0: 0.05, exp: 0.9, aspect: 2.1, gain: 2.6, colA: [0.3, 0.85, 1.0], colB: [0.04, 0.35, 1.0], lenK: 0.85, fall: 1.2 }),
      // white-hot core at the nozzle
      layer({ r0: 0.04, exp: 0.25, aspect: 2.3, gain: 9.0, colA: [1.0, 1.0, 1.0], colB: [0.45, 0.85, 1.0], lenK: 0.32, fall: 1.6 }),
    ];
    for (const L of this.layers) this.group.add(L.m);

    // nozzle glow
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    const gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(150,210,255,0.85)');
    gr.addColorStop(0.5, 'rgba(40,110,255,0.3)'); gr.addColorStop(1, 'rgba(20,60,255,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    this.glowMat = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(0.5, 0.8, 2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
    this.glow = new THREE.Sprite(this.glowMat);
    this.glow.position.set(-0.03, 0, 0);
    this.glow.scale.set(0.42, 0.2, 1);
    this.group.add(this.glow);

    this.light = new THREE.PointLight(0x2f8bff, 0, 9, 1.4);
    this.light.position.set(-0.4, -0.04, 0);
    this.group.add(this.light);

    this.amp = 0; this.len = 0; this.lenTarget = 0; this.tau = 0.08; this.t = 0;
    this.group.traverse((o) => { o.userData.noMeasure = true; }); // not bodywork: keep out of car.measure()
  }

  // amp 0..1, bang = a big backfire (longer, fiercer plume)
  burst(amp = 0.6, bang = false) {
    this.amp = Math.min(1.5, Math.max(this.amp, bang ? 1.45 : 0.55 + 0.55 * amp));
    this.lenTarget = Math.max(this.lenTarget, bang ? 1.15 + Math.random() * 0.25 : 0.45 + 0.4 * amp);
    if (this.len < 0.12) this.len = 0.12; // ignites at the nozzle and shoots out
    this.tau = bang ? 0.17 : 0.085;
  }

  update(dt) {
    this.t += dt;
    this.len += (this.lenTarget - this.len) * Math.min(1, dt / 0.025);
    this.amp *= Math.exp(-dt / this.tau);
    this.lenTarget *= Math.exp(-dt / (this.tau * 1.6));
    const on = this.amp > 0.015;
    const flick = 0.92 + 0.16 * Math.random();
    for (const L of this.layers) {
      L.m.visible = on;
      L.u.uTime.value = this.t;
      L.u.uAmp.value = Math.min(1.2, this.amp) * flick;
      L.u.uLen.value = Math.max(0.05, this.len * L.lenK * (0.95 + 0.1 * Math.random()));
    }
    this.glowMat.opacity = Math.min(0.9, this.amp * 0.75);
    this.light.intensity = 9 * this.amp;
  }

  setPixelScale() {}

  dispose() {
    this.group.removeFromParent();
    for (const L of this.layers) { L.m.geometry.dispose(); L.m.material.dispose(); }
    this.glowMat.map.dispose(); this.glowMat.dispose(); this.light.dispose();
  }
}
