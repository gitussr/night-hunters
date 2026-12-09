// The picture renderer: builds the game's storm bridge and police car, adds the
// trailer effects, and renders any frame of the film deterministically.
// Each shot re-seeds every random source and pre-simulates 1.5 s, so a frame
// looks the same whether the film is rendered start to finish or one frame alone.
import * as THREE from 'three';
import { Car } from '../../car/car.js';
import { buildStormScene } from '../../background/koenigsegg-scene.js';
import { evaluate, cameraVelocity, carPose, suspectPose } from './director.js';
import { FPS, W, H, LETTERBOX, K, LIGHTNING, BEACONS, HEADLIGHTS, PARK, CAR, exposureAt, SHOTS } from './timeline.js';
import { Rain, Particles, CarLightFX, rainBeads, SuspectFX, coastline, filmEnvironment, patchOcean } from './fx.js';
import { FilmPost } from './post.js';
import { drawTitles, FONTS } from './titles.js';
import { mulberry32 } from './rng.js';
import { storyTime } from './director.js';

const storyStart = (shot) => storyTime(shot, shot.start);

const PRE = 1.5;            // seconds simulated before each shot starts
const SIM_DT = 1 / 120;     // pre-simulation step

export async function createPicture({ subframes = 4, shutter = 0.5, engineLog = null } = {}) {
  await Promise.all(FONTS.map((f) => document.fonts.load(f)));
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);
  const gl = renderer.getContext();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, W / H, 0.03, 2500);
  const storm = buildStormScene(renderer, scene, camera);
  storm.auto = false;
  scene.environment = filmEnvironment(renderer);
  patchOcean(scene);
  // cold rim light from behind the subject (follows the camera), set per shot
  const rimLight = new THREE.DirectionalLight(0x9db4ff, 0);
  scene.add(rimLight, rimLight.target);

  const car = new Car({ paint: '#0d0e10', accent: '#d0101a' });
  const lightsFX = new CarLightFX(car);
  scene.add(car.root);
  rainBeads(car);
  const fake = { rpm: 0, state: 'off' };
  car.sound = fake;

  const rain = new Rain(scene);
  const parts = new Particles(scene, 12000);
  const sus = new SuspectFX(scene);
  coastline(scene);
  const post = new FilmPost(renderer, scene, camera, W, H, { letterbox: LETTERBOX });
  const tctx = post.textCanvas.getContext('2d');

  // engine log from the audio render: pops (for flames) and rpm (body vibration)
  const pops = engineLog?.pops ?? [];
  const rpmLog = engineLog?.rpm ?? null, rpmRate = engineLog?.rate ?? 100;
  const rpmAt = (t) => {
    if (!rpmLog) return t > K.catch ? 1200 : 0;
    const f = Math.max(0, Math.min(rpmLog.length - 1.001, t * rpmRate)), i = Math.floor(f);
    return rpmLog[i] * (1 - (f - i)) + rpmLog[i + 1] * (f - i);
  };

  const modeAt = (list, T) => { let m = list[0][1]; for (const [t, v] of list) if (T >= t) m = v; return m; };
  const S = { shot: -1, T: 0, beacon: null, lights: null, emitAcc: new Float32Array(8) };
  const tmp = new THREE.Vector3();

  function setCamera(st) {
    camera.position.copy(st.cam.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(st.cam.look);
    if (st.cam.roll) camera.rotateZ(st.cam.roll);
    camera.fov = st.cam.fov; camera.near = st.cam.mm >= 85 ? 0.02 : 0.05;
    camera.updateProjectionMatrix();
  }

  function applyCar(shot, T) {
    const p = carPose(shot, T);
    car.root.position.set(p.x, 0, p.z);
    car.root.rotation.y = p.heading;
    car.speed = p.v; car.steer = p.steer;
    const running = T >= K.catch - 1.6;
    fake.rpm = rpmAt(T); fake.state = running ? 'running' : 'off';
    return p;
  }

  // light seen by a particle at (x,y,z): ambient + lamps + red/blue bar + tail lamps + lightning
  const lightState = { flash: 0, barPos: new THREE.Vector3(), barB: 0, barR: 0, tailPos: new THREE.Vector3(), tail: 0,
    headPos: new THREE.Vector3(), headDir: new THREE.Vector3(1, 0, 0), head: 0, susPos: new THREE.Vector3(0, -100, 0), sus: 0 };
  const plight = (x, y, z, kind) => {
    const L = lightState;
    let r = 0.05, g = 0.058, b = 0.072;
    const f = L.flash * 0.6; r += f; g += f; b += f * 1.15;
    const lx = ((x + 200) % 32 + 32) % 32 - 10, lamp = 0.22 * Math.exp(-(lx * lx) / 40) * Math.exp(-((z - 1.8) ** 2) / 40);
    r += lamp; g += lamp * 0.6; b += lamp * 0.3;
    const db = (x - L.barPos.x) ** 2 + (y - L.barPos.y) ** 2 + (z - L.barPos.z) ** 2, kb = 6 / (1 + db);
    r += (0.25 * L.barB + 1.7 * L.barR) * kb; g += (0.45 * L.barB + 0.12 * L.barR) * kb; b += (1.6 * L.barB + 0.1 * L.barR) * kb;
    const dt2 = (x - L.tailPos.x) ** 2 + (y - L.tailPos.y) ** 2 + (z - L.tailPos.z) ** 2, kt = L.tail * 2.2 / (1 + dt2 * 1.5);
    r += 0.9 * kt; g += 0.03 * kt; b += 0.02 * kt;
    const ds = (x - L.susPos.x) ** 2 + (y - L.susPos.y) ** 2 + (z - L.susPos.z) ** 2, ks = L.sus * 2.5 / (1 + ds * 0.12);
    r += ks; g += ks; b += ks;
    const hx = x - L.headPos.x, hy = y - L.headPos.y, hz = z - L.headPos.z, hd = Math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-3;
    const ha = (hx * L.headDir.x + hy * L.headDir.y + hz * L.headDir.z) / hd;
    if (ha > 0.85) { const kh = L.head * 14 * (ha - 0.85) / (1 + hd * hd * 0.08); r += 0.75 * kh; g += 0.85 * kh; b += kh; }
    if (kind === 2) { r *= 1.3; g *= 1.3; b *= 1.3; }      // steam is denser
    return [r, g, b];
  };

  function updateLightState(p, T) {
    car.root.updateMatrixWorld(true);
    lightState.flash = storm.flash;
    lightState.barPos.set(CAR.bar[0], CAR.bar[1] + 0.1, 0).applyMatrix4(car.body.matrixWorld);
    lightState.barB = lightsFX.barB; lightState.barR = lightsFX.barR;
    lightState.tailPos.set(CAR.rear - 0.1, 0.55, 0).applyMatrix4(car.body.matrixWorld);
    lightState.tail = S.lights ? 1 : 0.1;
    lightState.headPos.set(CAR.head[0] + 0.2, CAR.head[1], 0).applyMatrix4(car.body.matrixWorld);
    lightState.headDir.set(Math.cos(p.heading), -0.04, -Math.sin(p.heading)).normalize();
    lightState.head = lightsFX.head;
  }

  // ---- particle emitters
  const R = () => S.rnd();
  function emit(shot, T, dt, p, st) {
    const fx = shot.fx || {};
    const c = Math.cos(p.heading), s = Math.sin(p.heading);
    const wpos = (lx, ly, lz) => [p.x + lx * c + lz * s, ly, p.z - lx * s + lz * c];
    if (p.v > 3) {
      // tyre spray: rear wheels heavy, fronts light; plus a lingering mist
      const rate = [[CAR.whR, 0.825, 3.2], [CAR.whR, -0.825, 3.2], [CAR.whF, 0.85, 0.9], [CAR.whF, -0.85, 0.9]];
      rate.forEach(([lx, lz, k], i) => {
        S.emitAcc[i] += p.v * k * dt;
        while (S.emitAcc[i] >= 1) {
          S.emitAcc[i] -= 1;
          const [x, y, z] = wpos(lx - 0.35, 0.12, lz + Math.sign(lz) * 0.1);
          const side = Math.sign(lz) * (0.4 + 1.6 * R());
          const vx = p.vx * (0.5 + 0.2 * R()), vz = p.vz * (0.5 + 0.2 * R());
          const mist = R() < 0.35;
          parts.emit(x, y + 0.1 * R(), z, vx + side * s, (mist ? 0.6 : 1.2) + 2.4 * R(), vz + side * c,
            mist ? { life: 1.6 + 1.6 * R(), s0: 0.4, s1: 2.6 + 1.5 * R(), a: 0.03, drag: 2.6, grav: -0.4, kind: 1 }
                 : { life: 0.45 + 0.5 * R(), s0: 0.12, s1: 0.9 + 0.6 * R(), a: 0.07, drag: 1.6, grav: -7, kind: 0 });
        }
      });
    }
    if (fx.steam && T >= K.catch) {
      S.emitAcc[4] += dt * (16 + fake.rpm / 160);
      while (S.emitAcc[4] >= 1) {
        S.emitAcc[4] -= 1;
        const [x, y, z] = wpos(CAR.exhaust[0] - 0.05, CAR.exhaust[1], (R() - 0.5) * 0.25);
        parts.emit(x, y, z, -0.6 * c + 0.4 * (R() - 0.5), 0.25 + 0.3 * R(), 0.6 * s + 0.4 * (R() - 0.5),
          { life: 1.4 + 1.2 * R(), s0: 0.05, s1: 0.55 + 0.4 * R(), a: 0.05, drag: 0.9, grav: 0.35, kind: 2 });
      }
    }
    if (fx.heroMist) {
      S.emitAcc[5] += dt * 22;
      while (S.emitAcc[5] >= 1) {
        S.emitAcc[5] -= 1;
        const [x, y, z] = wpos(-1.9 + 1.4 * R(), 0.95, (R() - 0.5) * 1.4);
        parts.emit(x, y, z, 0.3 * (R() - 0.5), 0.35 + 0.3 * R(), 0.3 * (R() - 0.5), { life: 2.2 + R(), s0: 0.1, s1: 0.8, a: 0.022, drag: 0.6, grav: 0.2, kind: 2 });
      }
      S.emitAcc[6] += dt * 6;
      while (S.emitAcc[6] >= 1) {
        S.emitAcc[6] -= 1;
        const a = R() * Math.PI * 2, r = 2.5 + 6 * R();
        parts.emit(p.x + Math.cos(a) * r, 0.15 + 0.3 * R(), p.z + Math.sin(a) * r * 0.7, 0.4 + 0.3 * R(), 0.02, 0.15 * (R() - 0.5),
          { life: 4 + 2 * R(), s0: 2.0, s1: 4.5, a: 0.018, drag: 0.3, grav: 0, kind: 1 });
      }
    }
    if (fx.suspect) {
      const q = st.suspect, dx = Math.abs(q.x - st.car.x);
      if (dx < 160) {
        S.emitAcc[7] += dt * 520;
        while (S.emitAcc[7] >= 1) {
          S.emitAcc[7] -= 1;
          const z = q.z + (R() < 0.5 ? -0.8 : 0.8), mist = R() < 0.4;
          parts.emit(q.x - 1.6 - R(), 0.15, z, q.v * (0.45 + 0.2 * R()), (mist ? 0.8 : 1.6) + 2.5 * R(), (z - q.z) * (1 + 2 * R()),
            mist ? { life: 2 + 2 * R(), s0: 0.5, s1: 3.2 + 1.5 * R(), a: 0.035, drag: 2.8, grav: -0.3, kind: 1 }
                 : { life: 0.5 + 0.5 * R(), s0: 0.15, s1: 1.1, a: 0.08, drag: 1.5, grav: -7, kind: 0 });
        }
      }
    }
  }

  function seedLingering(st) {
    // spray left hanging over the road by the car ahead
    const x0 = st.shot.id.startsWith('S10c') ? -135 : st.car.x + 8;
    const x1 = st.shot.id.startsWith('S10c') ? -66 : st.car.x + 140;
    for (let i = 0; i < 700; i++) {
      parts.emit(x0 + (x1 - x0) * R(), 0.15 + 1.3 * R(), -0.5 + 4.5 * R(), 0.6 + 1.2 * R(), 0.05, 0.3 * (R() - 0.5),
        { life: 6 + 4 * R(), s0: 1.2, s1: 3.6, a: 0.03, drag: 0.4, grav: 0, kind: 1 });
      parts.age[parts.n - 1] = R() * 3;
    }
  }

  // ---- event playback between two story times (lightning, lights, pops)
  function events(T0, T1) {
    for (const [t, az, dist, bolt] of LIGHTNING) if (t > T0 && t <= T1) storm.strike(bolt, az, dist);
    const bm = modeAt(BEACONS, T1);
    if (bm !== S.beacon) { car.setBeacons(bm); S.beacon = bm; }
    const lo = modeAt(HEADLIGHTS, T1);
    if (lo !== S.lights) { car.setLights(lo); if (lo && T1 - K.catch < 0.5) car.welcome(); S.lights = lo; }
    for (const p of pops) if (p.t > T0 && p.t <= T1) car.flames.burst(p.a, p.b);
  }

  function advance(st, T0, T1) {
    const dt = T1 - T0;
    if (dt <= 0) return;
    events(T0, T1);
    storm.update(dt);
    scene.environmentIntensity = (0.8 + 3.5 * storm.flash) * (st.shot.env ?? 1);
    car.update(dt);
    parts.step(dt);
    const p = carPose(st.shot, T1);
    emit(st.shot, T1, dt, p, st);
  }

  function resetForShot(st) {
    // always from the same point (the shot's start minus PRE), so any frame is reproducible
    const shot = st.shot, T0 = storyStart(shot) - PRE;
    Math.random = mulberry32(1000 + st.index * 7919);
    S.rnd = mulberry32(5000 + st.index);
    parts.reset(st.index);
    S.emitAcc.fill(0);
    S.beacon = null; S.lights = null;
    car.flames.amp = 0; car.flames.len = 0; car.flames.lenTarget = 0;
    storm.uniforms.uTime.value = T0 + 40;
    if (st.cam) setCamera(st);
    // start state
    events(T0 - 2, T0);
    let T = T0;
    applyCar(shot, T);
    if (shot.fx?.lingering) seedLingering(st);
    while (T < st.T - 1e-9) {
      const T1 = Math.min(st.T, T + SIM_DT);
      applyCar(shot, T1);
      advance(st, T, T1);
      T = T1;
    }
    S.shot = st.index; S.T = st.T;
  }

  // ---- one sub-frame at film time t
  function simulateTo(t) {
    const st = evaluate(t);
    if (st.index !== S.shot) resetForShot(st);
    else if (st.T > S.T) {
      let T = S.T;
      while (T < st.T - 1e-9) { const T1 = Math.min(st.T, T + SIM_DT); applyCar(st.shot, T1); advance(st, T, T1); T = T1; }
      S.T = st.T;
    }
    const p = applyCar(st.shot, st.T);
    car.update(0);
    car.body.rotation.z = p.pitch;
    car.body.rotation.x += p.roll;
    return { st, p };
  }

  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

  function renderFrame(frame) {
    const t = frame / FPS;
    const base = evaluate(t);
    post.beginFrame();
    if (base.cam) {
      const shotEnd = base.shot.end - 1e-4;
      for (let k = 0; k < subframes; k++) {
        const ts = Math.min(shotEnd, t + (k / subframes) * (shutter / FPS));
        const { st, p } = simulateTo(ts);
        setCamera(st);
        scene.environmentIntensity = (0.8 + 3.5 * storm.flash) * (st.shot.env ?? 1);
        // rim: behind the car as seen from the camera, high
        const back = tmp.copy(p.x !== undefined ? car.root.position : st.cam.look).sub(st.cam.pos).setY(0).normalize();
        rimLight.position.copy(car.root.position).addScaledVector(back, 12).add(new THREE.Vector3(0, 7, 0));
        rimLight.target.position.copy(car.root.position);
        rimLight.intensity = st.shot.rim ?? 1.2;
        updateLightState(p, st.T);
        lightsFX.update(S.lights, 1);
        const cv = cameraVelocity(ts);
        rain.update(st.T, st.cam.pos, cv, { flash: storm.flash, barPos: lightState.barPos, barB: lightState.barB, barR: lightState.barR,
          headPos: lightState.headPos, headDir: lightState.headDir, head: lightState.head,
          susPos: st.shot.fx?.suspect ? tmp.set(st.suspect.x + 2.5, 0.7, st.suspect.z) : tmp.set(0, -100, 0), sus: st.shot.fx?.suspect ? 1 : 0 });
        if (st.shot.fx?.suspect) { sus.update(st.suspect.x, st.suspect.z, st.cam.pos, { mode: 'pass' }); lightState.susPos.set(st.suspect.x + 2.5, 0.7, st.suspect.z); lightState.sus = 1; }
        else if (st.shot.fx?.ghost) { sus.update(st.suspect.x, st.suspect.z, st.cam.pos, { mode: 'ghost', near: !!st.shot.fx.ghostNear }); lightState.sus = 0; }
        else { sus.hide(); lightState.sus = 0; }
        parts.upload(plight);
        post.setDof(st.cam.dof);
        const jx = (halton(k + 1 + frame * subframes % 64, 2) - 0.5) * 0.9, jy = (halton(k + 1 + frame * subframes % 64, 3) - 0.5) * 0.9;
        camera.setViewOffset(W, H, jx, jy, W, H);
        post.addSubframe(1 / subframes);
        camera.clearViewOffset();
      }
    } else {
      S.shot = -1;
    }
    const text = drawTitles(tctx, t, W, H);
    const white = 0.45 * Math.exp(-(((t - 2.99) / 0.05) ** 2));
    post.finish({ exposure: exposureAt(t), pic: base.cam ? (base.shot.grade?.exp ?? 1) : 0, white, seed: frame % 977, text: text ? 1 : 0, sat: base.shot.grade?.sat ?? 0.78 });
    return base;
  }

  const pixels = new Uint8Array(W * H * 4);
  function readPixels() { gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels); return pixels; }

  return { renderer, scene, camera, car, storm, post, renderFrame, readPixels, evaluate, SHOTS };
}
