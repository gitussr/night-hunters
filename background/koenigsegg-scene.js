// Storm-night bridge scene: a two-lane bridge deck with steel W-beam guardrails
// and lamp posts over a high-tide ocean, under churning storm clouds with
// frequent lightning (bolts, cloud flashes, thunder cue for the audio side).
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const FOG = new THREE.Color(0x0b1016);
const DECK_Z = 1.8;          // bridge centre line (the car sits in the right lane at z = 0)
const HALF_W = 4.6;          // half width of the carriageway
const WATER_Y = -7.5;

const NOISE = /* glsl */`
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  return t;
}

export function buildStormScene(renderer, scene, camera) {
  scene.background = FOG.clone();
  scene.fog = new THREE.FogExp2(FOG, 0.011);
  const U = { uTime: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector3(0.3, 0.5, -0.8).normalize() } };

  // ---------- environment (dark sky for reflections; brightened during flashes) ----------
  {
    const envScene = new THREE.Scene();
    const tex = canvasTex(64, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#3a4452'); g.addColorStop(0.45, '#1a2028'); g.addColorStop(0.55, '#0c1016'); g.addColorStop(1, '#020304');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide })));
    for (const [x, z] of [[6, 3], [-7, 4], [3, -6]]) { // distant lamp glints
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.8, 0.8) }));
      m.position.set(x, 2.5, z); m.lookAt(0, 0, 0); envScene.add(m);
    }
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(envScene, 0.02).texture;
    scene.environmentIntensity = 0.8;
  }

  // ---------- storm sky dome ----------
  const skyMat = new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: /* glsl */`varying vec3 vDir; void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: NOISE + /* glsl */`
      uniform float uTime, uFlash; uniform vec3 uFlashDir; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float hgt = d.y;
        vec2 uv = d.xz / (max(hgt, 0.0) + 0.12);
        float c1 = fbm(uv * 0.9 + vec2(uTime * 0.018, uTime * 0.006));
        float c2 = fbm(uv * 2.3 - vec2(uTime * 0.03, 0.0) + c1 * 1.6);
        float cloud = smoothstep(0.32, 0.85, c1 * 0.6 + c2 * 0.55);
        vec3 col = mix(vec3(0.012, 0.016, 0.022), vec3(0.055, 0.065, 0.08), cloud);
        // lightning lighting the cloud deck from inside, strongest around the strike
        float near = pow(max(dot(normalize(d * vec3(1.0, 0.6, 1.0)), normalize(uFlashDir * vec3(1.0, 0.6, 1.0))), 0.0), 6.0);
        col += vec3(0.55, 0.6, 0.78) * uFlash * (0.15 + 1.6 * near) * (0.35 + cloud);
        // fade into the fog at the horizon
        col = mix(vec3(0.043, 0.063, 0.086) * (1.0 + uFlash * 2.0), col, smoothstep(-0.02, 0.22, hgt));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);

  // ---------- high-tide ocean (Gerstner waves, foam at crests and around piers) ----------
  const WAVES = [ // dir angle, wavelength, amplitude, steepness
    [0.35, 64, 1.35, 0.55], [0.9, 33, 0.8, 0.6], [-0.4, 19, 0.5, 0.6], [1.6, 11, 0.28, 0.55], [0.1, 6.5, 0.16, 0.5], [2.4, 4.2, 0.08, 0.4],
  ];
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uFog: { value: FOG }, uFogD: { value: 0.011 } },
    vertexShader: /* glsl */`
      uniform float uTime; varying vec3 vW; varying vec3 vN; varying float vH;
      const int NW = ${WAVES.length};
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 q = p; vec3 tx = vec3(1, 0, 0), tz = vec3(0, 0, 1);
        float aw[${WAVES.length}]; float lw[${WAVES.length}]; float am[${WAVES.length}]; float st[${WAVES.length}];
        ${WAVES.map((w, i) => `aw[${i}] = ${w[0].toFixed(3)}; lw[${i}] = ${w[1].toFixed(2)}; am[${i}] = ${w[2].toFixed(3)}; st[${i}] = ${w[3].toFixed(2)};`).join('\n        ')}
        for (int i = 0; i < NW; i++) {
          vec2 D = vec2(cos(aw[i]), sin(aw[i]));
          float k = 6.28318 / lw[i], c = sqrt(9.8 / k), f = k * (dot(D, p.xz) - c * uTime);
          float A = am[i], Q = st[i] / (k * A * float(NW));
          q.x += Q * A * D.x * cos(f); q.z += Q * A * D.y * cos(f); q.y += A * sin(f);
          tx += vec3(-Q * A * D.x * D.x * k * sin(f), A * D.x * k * cos(f), -Q * A * D.x * D.y * k * sin(f));
          tz += vec3(-Q * A * D.x * D.y * k * sin(f), A * D.y * k * cos(f), -Q * A * D.y * D.y * k * sin(f));
        }
        vW = q; vH = q.y - p.y; vN = normalize(cross(tz, tx));
        gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
      }`,
    fragmentShader: NOISE + /* glsl */`
      uniform float uTime, uFlash, uFogD; uniform vec3 uFlashDir, uFog;
      varying vec3 vW; varying vec3 vN; varying float vH;
      void main() {
        vec3 n = normalize(vN);
        // small chop
        float e = 0.6;
        vec2 cp = vW.xz * 0.35 + uTime * vec2(0.5, 0.2);
        n = normalize(n + vec3(vnoise(cp) - 0.5, 0.0, vnoise(cp + 9.0) - 0.5) * e);
        vec3 v = normalize(cameraPosition - vW);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 skyC = mix(vec3(0.03, 0.04, 0.05), vec3(0.08, 0.1, 0.13), clamp(reflect(-v, n).y, 0.0, 1.0)) + vec3(0.5, 0.55, 0.7) * uFlash * 0.6;
        vec3 deep = vec3(0.003, 0.014, 0.018);
        vec3 col = mix(deep, skyC, fres);
        col += vec3(0.0, 0.07, 0.065) * smoothstep(0.2, 1.6, vH) * (0.6 + uFlash);   // light through wave crests
        float spec = pow(max(dot(reflect(-v, n), normalize(uFlashDir)), 0.0), 80.0);
        col += vec3(0.9, 0.95, 1.0) * spec * uFlash * 3.0;
        // foam on breaking crests and around the bridge piers
        float fn = fbm(vW.xz * 0.25 + uTime * 0.15);
        float foam = smoothstep(1.05, 1.75, vH + fn * 0.8);
        float dx = mod(vW.x + 18.0, 36.0) - 18.0;
        float dz = min(abs(vW.z - ${(DECK_Z - 3.2).toFixed(2)}), abs(vW.z - ${(DECK_Z + 3.2).toFixed(2)}));
        float dp = length(vec2(dx, dz)) - 1.3;
        foam = max(foam, smoothstep(3.5, 0.0, dp) * smoothstep(0.35, 0.75, fbm(vW.xz * 0.9 - uTime * 0.6)));
        col = mix(col, vec3(0.32, 0.36, 0.4) * (1.0 + uFlash * 2.5), foam * 0.75);
        float d = length(cameraPosition - vW);
        float fog = 1.0 - exp(-pow(uFogD * d, 2.0));
        col = mix(col, uFog * (1.0 + uFlash * 1.5), fog);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(700, 700, 240, 240).rotateX(-Math.PI / 2), oceanMat);
  ocean.position.y = WATER_Y; ocean.frustumCulled = false;
  scene.add(ocean);

  // ---------- bridge ----------
  const bridge = new THREE.Group(); scene.add(bridge);
  const LEN = 420;
  const concrete = new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.9,
    map: canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#7d8084'; c.fillRect(0, 0, w, h); for (let i = 0; i < 3000; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '40,40,44' : '160,160,164'},0.08)`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); } for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(20,24,26,0.12)'; c.fillRect(Math.random() * w, 0, 1 + Math.random() * 3, h); } }) });
  concrete.map.wrapS = concrete.map.wrapT = THREE.RepeatWrapping; concrete.map.repeat.set(40, 1);

  // wet road: a dim mirror under a partly transparent asphalt layer (puddles show more mirror)
  const mirror = new Reflector(new THREE.PlaneGeometry(LEN, HALF_W * 2), {
    textureWidth: Math.round(window.innerWidth * 0.45), textureHeight: Math.round(window.innerHeight * 0.45), color: 0x4a4f58, clipBias: 0.003,
  });
  mirror.rotation.x = -Math.PI / 2; mirror.position.set(0, -0.004, DECK_Z);
  bridge.add(mirror);
  const RW = 2048, RH = 256; // texture spans 40 m of road, repeated
  const roadMap = canvasTex(RW, RH, (c, w, h) => {
    c.fillStyle = '#2a2c2f'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { const g = 20 + Math.random() * 40; c.fillStyle = `rgba(${g},${g},${g + 2},0.5)`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    // tyre-polished wheel tracks
    for (const y of [0.18, 0.32, 0.68, 0.82]) { c.fillStyle = 'rgba(15,15,17,0.35)'; c.fillRect(0, y * h - 9, w, 18); }
    c.fillStyle = '#d8d8d2';
    const px = w / 40; // px per metre
    c.fillRect(0, h * 0.06, w, 4); c.fillRect(0, h * 0.94 - 4, w, 4);         // edge lines
    for (let m = 0; m < 40; m += 6) c.fillRect(m * px, h * 0.5 - 3, 3 * px, 6); // centre dashes
  });
  roadMap.wrapS = THREE.RepeatWrapping; roadMap.repeat.set(LEN / 40, 1);
  const puddles = canvasTex(1024, 256, (c, w, h) => {
    c.fillStyle = 'rgb(205,205,205)'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * w, y = h * (0.12 + Math.random() * 0.76), r = 10 + Math.random() * 46;
      const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(70,70,70,0.9)'); g.addColorStop(1, 'rgba(70,70,70,0)');
      c.fillStyle = g; c.beginPath(); c.ellipse(x, y, r * 2.2, r, 0, 0, 7); c.fill();
    }
    c.fillStyle = 'rgb(255,255,255)';
    c.fillRect(0, h * 0.06, w, 4); c.fillRect(0, h * 0.94 - 4, w, 4);
  }, false);
  puddles.wrapS = THREE.RepeatWrapping; puddles.repeat.set(LEN / 40, 1);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(LEN, HALF_W * 2).rotateX(-Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ map: roadMap, alphaMap: puddles, transparent: true, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.15, depthWrite: true }));
  road.position.set(0, 0, DECK_Z); road.receiveShadow = true;
  bridge.add(road);

  // deck slab, kerbs, girders, piers
  const slab = new THREE.Mesh(new THREE.BoxGeometry(LEN, 1.1, HALF_W * 2 + 1.6), concrete);
  slab.position.set(0, -0.56, DECK_Z); slab.receiveShadow = true; bridge.add(slab);
  for (const s of [-1, 1]) {
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.18, 0.8), concrete);
    kerb.position.set(0, 0.09, DECK_Z + s * (HALF_W + 0.4)); kerb.receiveShadow = kerb.castShadow = true; bridge.add(kerb);
    const girder = new THREE.Mesh(new THREE.BoxGeometry(LEN, 1.4, 0.6), concrete);
    girder.position.set(0, -1.6, DECK_Z + s * 3.2); bridge.add(girder);
  }
  const pierGeo = new THREE.CylinderGeometry(1.15, 1.35, 14, 20);
  const capGeo = new THREE.BoxGeometry(2.4, 0.9, HALF_W * 2 + 1.2);
  for (let x = -LEN / 2 + 6; x < LEN / 2; x += 36) {
    for (const s of [-1, 1]) { const p = new THREE.Mesh(pierGeo, concrete); p.position.set(x, -9.3, DECK_Z + s * 3.2); bridge.add(p); }
    const cap = new THREE.Mesh(capGeo, concrete); cap.position.set(x, -2.5, DECK_Z); bridge.add(cap);
  }

  // steel W-beam guardrails on both edges
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.9 });
  const beam = new THREE.Shape();
  const BP = [[0, -0.155], [0.02, -0.155], [0.045, -0.1], [0.025, -0.04], [0.02, 0], [0.025, 0.04], [0.045, 0.1], [0.02, 0.155], [0, 0.155],
    [0.004, 0.15], [0.039, 0.1], [0.019, 0.04], [0.014, 0], [0.019, -0.04], [0.039, -0.1], [0.004, -0.15]];
  BP.forEach(([z, y], i) => (i ? beam.lineTo(z, y) : beam.moveTo(z, y)));
  const beamGeo = new THREE.ExtrudeGeometry(beam, { depth: LEN, bevelEnabled: false, steps: 1 });
  beamGeo.rotateY(Math.PI / 2); beamGeo.translate(-LEN / 2, 0, 0);
  const postGeo = new THREE.BoxGeometry(0.1, 0.9, 0.15);
  const NPOST = Math.floor(LEN / 2);
  for (const s of [-1, 1]) {
    const zr = DECK_Z + s * (HALF_W + 0.55);
    const rail = new THREE.Mesh(beamGeo, steel);
    rail.position.set(0, 0.72, zr - s * 0.12); if (s > 0) rail.scale.z = -1;
    rail.castShadow = true; bridge.add(rail);
    const top = new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.06, 0.06), steel); top.position.set(0, 1.12, zr + s * 0.25); bridge.add(top);
    const posts = new THREE.InstancedMesh(postGeo, steel, NPOST);
    const posts2 = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.95, 0.06), steel, NPOST);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < NPOST; i++) {
      m4.makeTranslation(-LEN / 2 + i * 2, 0.63, zr); posts.setMatrixAt(i, m4);
      m4.makeTranslation(-LEN / 2 + i * 2, 0.65, zr + s * 0.25); posts2.setMatrixAt(i, m4);
    }
    posts.castShadow = true; bridge.add(posts, posts2);
  }

  // street lights: warm incandescent (~2700 K) lanterns on every post. Each has a
  // glowing globe, a halo, a soft light cone through the damp air and a warm pool
  // on the wet road; the four nearest the car are real shadowless spot lights.
  const WARM = new THREE.Color(1.0, 0.6, 0.28);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.45, metalness: 0.8 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xffe2b8, emissive: 0xffb060, emissiveIntensity: 12 });
  const radialTex = (stops) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const c = cv.getContext('2d'), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, a] of stops) g.addColorStop(o, `rgba(255,255,255,${a})`);
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  };
  const haloTex = radialTex([[0, 1], [0.1, 0.8], [0.35, 0.22], [1, 0]]);
  const poolTex = radialTex([[0, 1], [0.4, 0.55], [0.75, 0.15], [1, 0]]);
  const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: WARM.clone().multiplyScalar(1.15), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: WARM.clone().multiplyScalar(0.55), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -4 });
  // light cone: additive, bright at the lantern, fading toward the road and at the rim
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: WARM.clone().multiplyScalar(0.045) }, uK: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */`varying float vH; varying vec3 vN; varying vec3 vV;
      void main() { vH = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`uniform vec3 uCol; uniform float uK; varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        // keep pow() bases strictly positive: some GPU drivers return NaN for pow(0, y),
        // which bloom then smears into big white blobs
        float f = clamp(abs(dot(normalize(vN), normalize(vV))), 1e-3, 1.0);
        float h = clamp(vH, 1e-3, 1.0);
        gl_FragColor = vec4(uCol * uK * f * sqrt(f) * h * h, 1.0); }`,
  });
  const lamps = [];
  for (let x = -LEN / 2 + 10, k = 0; x < LEN / 2; x += 32, k++) {
    const s = k % 2 ? 1 : -1, zr = DECK_Z + s * (HALF_W + 0.9), zl = zr - s * 2.1;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 8.5, 12), poleMat); pole.position.set(x, 4.25, zr); bridge.add(pole);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.2, 8), poleMat);
    arm.rotation.x = Math.PI / 2; arm.position.set(x, 8.4, zr - s * 1.05); bridge.add(arm);
    // lantern: dark cap, glass globe holding the glowing filament bulb
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.22, 16), poleMat); cap.position.set(x, 8.42, zl); bridge.add(cap);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), bulbMat.clone()); bulb.position.set(x, 8.2, zl); bridge.add(bulb);
    const halo = new THREE.Sprite(haloMat.clone()); halo.scale.set(2.6, 2.6, 1); halo.position.set(x, 8.2, zl); bridge.add(halo);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 3.6, 8.1, 28, 1, true), coneMat.clone());
    cone.position.set(x, 8.15 - 4.05, zl); bridge.add(cone);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(4.6, 40), poolMat.clone());
    pool.rotation.x = -Math.PI / 2; pool.position.set(x, 0.02, zl); bridge.add(pool);
    lamps.push({ x, z: zl, bulb, halo, cone, pool });
  }
  const realLamps = lamps.slice().sort((a, b) => Math.abs(a.x) - Math.abs(b.x)).slice(0, 4).map((L, i) => {
    const sp = new THREE.SpotLight(0xffb86b, 160, 30, 0.95, 0.75, 1.5);
    sp.position.set(L.x, 8.1, L.z); sp.target.position.set(L.x, 0, L.z); scene.add(sp, sp.target);
    return { L, sp, base: 160, flicker: i === 3 };
  });

  // ---------- lights: dim storm ambience + the lightning flash ----------
  const hemi = new THREE.HemisphereLight(0x3a4c68, 0x0a0d12, 0.9);
  scene.add(hemi);
  const flash = new THREE.DirectionalLight(0xd2dcff, 0);
  flash.castShadow = true; flash.shadow.mapSize.set(2048, 2048);
  Object.assign(flash.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 120 });
  flash.shadow.bias = -0.0005;
  scene.add(flash, flash.target);

  // ---------- lightning ----------
  const boltMat = new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: /* glsl */`attribute float aSide; attribute float aW; varying float vS; varying float vW; void main() { vS = aSide; vW = aW; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`uniform float uI; varying float vS; varying float vW;
      void main() { float a = 1.0 - abs(vS); float core = pow(a, 6.0), glow = pow(a, 1.5) * 0.25;
        vec3 c = vec3(0.75, 0.82, 1.0) * glow + vec3(1.0) * core * 1.4; gl_FragColor = vec4(c * uI * vW * 9.0, 1.0); }`,
  });
  let bolt = null;
  function makeBolt(dir, dist) {
    const top = new THREE.Vector3(dir.x * dist, 140, dir.z * dist);
    const bottom = new THREE.Vector3(dir.x * dist + (Math.random() - 0.5) * 60, WATER_Y, dir.z * dist + (Math.random() - 0.5) * 60);
    const segs = [];
    const walk = (a, b, depth, w) => {
      let pts = [a.clone(), b.clone()]; let disp = a.distanceTo(b) * 0.22;
      for (let it = 0; it < 7; it++) {
        const nx = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const m = pts[i].clone().lerp(pts[i + 1], 0.5);
          m.x += (Math.random() - 0.5) * disp; m.z += (Math.random() - 0.5) * disp; m.y += (Math.random() - 0.5) * disp * 0.3;
          nx.push(m, pts[i + 1]);
        }
        pts = nx; disp *= 0.52;
      }
      for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1], w]);
      if (depth < 2) for (let k = 0; k < 3 - depth; k++) {
        const i = Math.floor(pts.length * (0.15 + Math.random() * 0.6)), s = pts[i];
        const e = s.clone().add(new THREE.Vector3((Math.random() - 0.5) * 70, -(20 + Math.random() * 50), (Math.random() - 0.5) * 70));
        walk(s, e, depth + 1, w * 0.45);
      }
    };
    walk(top, bottom, 0, 1);
    const view = camera.position.clone();
    const pos = [], side = [], wa = [], idx = [];
    for (const [a, b, w] of segs) {
      const d = b.clone().sub(a).normalize(), toCam = view.clone().sub(a).normalize();
      const n = d.clone().cross(toCam).normalize().multiplyScalar(2.4 * w + 0.6);
      const o = pos.length / 3;
      for (const [p, sgn] of [[a, -1], [a, 1], [b, 1], [b, -1]]) { pos.push(p.x + n.x * sgn, p.y + n.y * sgn, p.z + n.z * sgn); side.push(sgn); wa.push(w); }
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(wa, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, boltMat); m.frustumCulled = false; m.renderOrder = -5;
    return m;
  }

  const L = { next: 2.5, t: -1, pulses: [], bolt: false, dist: 0 };
  // auto = false: no random strikes (a director calls strike() itself); dist in metres (default random)
  const api = { onThunder: null, flash: 0, strike, auto: true, lamps, realLamps, hemi, uniforms: U };
  function strike(forceBolt, azimuth, dist) {
    const az = azimuth ?? Math.random() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    L.bolt = forceBolt || Math.random() < 0.7;
    L.dist = dist ?? 180 + Math.random() * 420;
    L.t = 0;
    L.pulses = [[0, 1]]; let tt = 0;
    for (let k = 0, n = 1 + Math.floor(Math.random() * 4); k < n; k++) { tt += 0.06 + Math.random() * 0.16; L.pulses.push([tt, 0.45 + Math.random() * 0.6]); }
    U.uFlashDir.value.set(dir.x, 0.35, dir.z).normalize();
    api.dir = dir; api.dist = L.dist;
    flash.position.set(dir.x * 40, 55, dir.z * 40); flash.target.position.set(0, 0, 0);
    if (bolt) { scene.remove(bolt); bolt.geometry.dispose(); bolt = null; }
    if (L.bolt) { bolt = makeBolt(dir, L.dist); scene.add(bolt); }
    const strength = L.bolt ? 1 - (L.dist - 180) / 520 : 0.35;
    if (api.onThunder) api.onThunder(L.dist / 343, strength);
  }

  api.update = (dt) => {
    U.uTime.value += dt;
    // lightning schedule: frequent strikes and cloud flashes
    L.next -= dt;
    if (api.auto && L.next <= 0) { strike(); L.next = 3 + Math.random() * 6.5; }
    let f = 0;
    if (L.t >= 0) {
      L.t += dt;
      for (const [t0, a] of L.pulses) if (L.t >= t0) f += a * Math.exp(-(L.t - t0) / 0.055);
      if (L.t > 1.4) { L.t = -1; if (bolt) { scene.remove(bolt); bolt.geometry.dispose(); bolt = null; } }
    }
    const near = L.bolt ? 1.2 - (L.dist - 180) / 600 : 0.45;
    f *= near;
    api.flash = f;
    U.uFlash.value = f;
    boltMat.uniforms.uI.value = Math.min(1.5, f * 1.4) + (L.t >= 0 && L.t < 0.5 ? 0.15 : 0);
    flash.intensity = 7 * f;
    hemi.intensity = 0.9 + 2.2 * f;
    scene.environmentIntensity = 0.8 + 3.5 * f;
    scene.fog.color.copy(FOG).multiplyScalar(1 + f * 2.2);
    // one failing incandescent lamp
    for (const R of realLamps) {
      let k = 1;
      if (R.flicker) k = Math.random() < 0.06 ? 0.1 : (Math.sin(U.uTime.value * 31) > 0.97 ? 0.3 : 1);
      R.sp.intensity = R.base * k;
      R.L.bulb.material.emissiveIntensity = 12 * k;
      R.L.halo.material.opacity = k; R.L.cone.material.uniforms.uK.value = k; R.L.pool.material.opacity = k;
    }
    sky.position.copy(camera.position);
  };
  return api;
}
