// TURBOBREAK — THE NIGHT PATROL: the editable cinematic timeline.
//
// Everything that happens in the film is data in this file: the music edit, the
// story of the police car (speed, lane, gears, rpm, lights, siren), lightning,
// radio cues, titles and the shot list. Both renderers read it:
//   render.html  (pictures)  and  audio.html  (sound),
// so a change here moves picture and sound together.
//
// Times are film seconds (0 .. DURATION). Music times are converted with
// musicToFilm(); shot cuts are snapped to the beats found in analysis/beatmap.json.
import beatmap from '../analysis/beatmap.json' with { type: 'json' };

export const FPS = 60;
export const DURATION = 120;              // the full length of the track (the brief allowed it)
export const FRAMES = FPS * DURATION;     // 7200
export const W = 1920, H = 1080;
export const LETTERBOX = 2.0;             // visible picture aspect (subtle bars, 60 px each)

// ---------------------------------------------------------------- music edit
// The track starts 3 s in (after the studio card), runs to music 95.0 s, hard-cuts
// to black for the capture radio call, then re-enters on the downbeat at music
// 97.083 s and plays its own ending.
export const MUSIC = {
  file: '../teaser/glueman-asphalt_heist-508016.mp3',
  segments: [
    { film: 3.0, from: 0.0, to: 95.0 },
    { film: 103.0, from: 97.083, to: 120.059 },
  ],
};
export function musicToFilm(m) { return m < 96 ? m + 3 : m - 97.083 + 103; }
const inEdit = (m) => !(m > 95.0 && m < 97.05);
export const BEATS = beatmap.beats.filter(inEdit).map(musicToFilm);
export const DOWNBEATS = beatmap.downbeats.filter(inEdit).map(musicToFilm);
export const BPM = beatmap.tempo_bpm;
/** nearest detected beat (film time) */
export function beat(t) {
  let best = t, d = 1e9;
  for (const b of BEATS) { const e = Math.abs(b - t); if (e < d) { d = e; best = b; } }
  return d < 0.3 ? best : t;
}
/** nearest half-beat (between two detected beats) */
export function halfBeat(t) {
  let best = t, d = 1e9;
  for (let i = 0; i < BEATS.length - 1; i++) {
    const h = (BEATS[i] + BEATS[i + 1]) / 2, e = Math.abs(h - t);
    if (e < d) { d = e; best = h; }
  }
  return d < 0.3 ? best : t;
}
const b = beat, hb = halfBeat;

// key moments (film time), from the beat map
export const K = {
  musicIn: 4.09,          // music 1.09: the track actually starts
  passBy: 12.95,          // the unseen car passes the parked interceptor
  radio1: 14.15,          // dispatch call
  lightsOn: b(20.09),     // phrase 2 downbeat: red and blue
  sirenOn: b(22.09),
  crank: 23.48,           // starter; the engine catches 1.6 s later on the hit at 25.08
  catch: b(25.08),
  launch: b(36.09),       // phrase 3 downbeat
  drop: b(54.11),         // music drop after the breakdown
  peak: b(66.11),         // music crescendo: the big lightning
  breakdown: b(68.11),
  backIn: b(76.10),
  dip: 82.0,              // bass drops out before the last phrase
  climax: b(84.08),
  black: 98.0,            // smash cut: music 95.0
  heroIn: 103.0,          // music returns (97.083)
  title: b(107.02),
  cta: 115.0,
  end: 120.0,
};

// ---------------------------------------------------------------- the world
// Bridge deck runs along X (-210..210 m), centre line z = 1.8, kerbs at z = -2.8 / 6.4.
// The interceptor parks on the right shoulder; the unseen car passes in the far lane.
export const PARK = { x: -62, z: 4.9 };
export const SUSPECT_LANE = 0.35;
export const CAR = { front: 2.2, rear: -2.15, whF: 1.326, whR: -1.336, track: 0.85, roof: 1.12,
  bar: [0.2, 1.13, 0], head: [2.02, 0.56, 0.72], exhaust: [-2.1, 0.335, 0], mirror: [0.45, 0.935, 1.0] };

// ---------------------------------------------------------------- story of the car
// speed (m/s), lane (z) and derived quantities, sampled every 2 ms.
const DT = 0.002, NS = Math.ceil(126 / DT);
export const BRAKES = [ // [start, end, slow to m/s]: corner entries, each followed by a downshift
  [57.02, 57.42, 56], [78.05, 78.45, 60], [88.55, 88.92, 62],
];
const LANES = [ // [start, end, z]: smooth lane changes (aggressive swerves are short)
  [36.5, 38.3, 3.3], [47.6, 48.4, 2.0], [57.1, 57.62, 0.9], [58.7, 59.3, 2.9], [64.0, 64.9, 1.4],
  [70.5, 71.6, 2.6], [77.15, 77.55, 3.7], [79.7, 80.15, 1.2], [86.1, 86.5, 3.5], [88.65, 89.05, 1.0],
  [91.15, 91.6, 3.1], [94.15, 94.6, 1.8], [96.2, 96.8, 2.6],
];
const smooth = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);

const V = new Float32Array(NS), X = new Float32Array(NS), Z = new Float32Array(NS), A = new Float32Array(NS);
{
  let v = 0, x = 0;
  for (let i = 0; i < NS; i++) {
    const t = i * DT;
    let acc = 0;
    if (t >= K.launch && t < 100) {
      const br = BRAKES.find(([s, e]) => t >= s && t < e);
      if (br) acc = v > br[2] ? -16 : 0;
      else {
        const top = t < 60 ? 78 : 84;
        acc = 12.5 * (1 - Math.pow(Math.min(1, v / top), 2.2));
      }
    }
    v = Math.max(0, v + acc * DT);
    if (t >= 100) v = 0;                 // the hero shot: stopped
    x += v * DT;
    V[i] = v; X[i] = x;
    let z = PARK.z;
    for (const [s, e, zt] of LANES) { if (t >= e) z = zt; else if (t > s) { z = z + (zt - z) * smooth((t - s) / (e - s)); break; } else break; }
    Z[i] = z;
  }
  // smoothed longitudinal acceleration (for squat / dive), 0.12 s window
  const w = Math.round(0.12 / DT);
  for (let i = 0; i < NS; i++) { const a0 = Math.max(0, i - w), a1 = Math.min(NS - 1, i + w); A[i] = (V[a1] - V[a0]) / ((a1 - a0) * DT); }
}
const at = (arr, t) => {
  const f = Math.max(0, Math.min(NS - 1.001, t / DT)), i = Math.floor(f), u = f - i;
  return arr[i] * (1 - u) + arr[i + 1] * u;
};
export const story = {
  v: (t) => at(V, t), x: (t) => at(X, t), z: (t) => at(Z, t), a: (t) => at(A, t),
  dz: (t) => (at(Z, t + 0.01) - at(Z, t - 0.01)) / 0.02,
  ddz: (t) => (at(Z, t + 0.03) - 2 * at(Z, t) + at(Z, t - 0.03)) / 0.0009,
  heading: (t) => { const v = at(V, t); return v < 0.5 ? 0 : Math.atan2(-story.dz(t), v); },
};

// gearbox: 7 speeds (m/s at 7 800 rpm). Up-shifts land on beats.
export const GEAR_TOP = [20, 32.8, 45, 56.9, 68, 78.6, 88.9];
export const gearbox = (() => {
  const k = GEAR_TOP.map((v) => v / 7800);
  const shifts = []; let g = 0, pending = false;
  const rpmSeries = new Float32Array(NS), gearSeries = new Uint8Array(NS);
  for (let i = 0; i < NS; i++) {
    const t = i * DT, v = V[i];
    if (t < K.launch) { rpmSeries[i] = 0; gearSeries[i] = 0; continue; }
    let rpm = v / k[g];
    if (!pending && rpm > 7250 && g < 6) pending = true;
    if (pending) {
      const nb = BEATS.find((x) => x >= t - DT / 2);
      if ((nb !== undefined && Math.abs(nb - t) < DT) || rpm > 8000) { shifts.push({ t, type: 'up', from: g, to: g + 1 }); g++; pending = false; rpm = v / k[g]; }
    }
    const braking = BRAKES.some(([s, e]) => t >= s && t < e + 0.25);
    if (braking && g > 2 && v / k[g - 1] < 7600 && (shifts.length === 0 || t - shifts[shifts.length - 1].t > 0.16)) {
      shifts.push({ t, type: 'down', from: g, to: g - 1 }); g--; rpm = v / k[g];
    }
    // launch: clutch slip holds ~4 300 rpm until the wheels catch up
    if (g === 0) rpm = Math.max(rpm, 4300 * (1 - smooth((t - K.launch - 0.9) / 0.6)) + rpm * smooth((t - K.launch - 0.9) / 0.6));
    rpmSeries[i] = Math.max(1000, Math.min(8150, rpm)); gearSeries[i] = g;
  }
  return { shifts, rpm: (t) => at(rpmSeries, t), gear: (t) => gearSeries[Math.max(0, Math.min(NS - 1, Math.round(t / DT)))] };
})();

// ---------------------------------------------------------------- lights, siren, engine script
export const BEACONS = [ // [time, mode]
  [0, 'off'], [K.lightsOn, 'quad'], [K.climax, 'strobe'], [b(92.1), 'quad'], [K.heroIn, 'quad'], [K.cta, 'cruise'],
];
export const HEADLIGHTS = [[0, false], [K.catch, true]];
export const SIREN = [ // [time, mode]
  [0, 'off'], [K.sirenOn, 'wail'], [24.95, 'off'], [K.launch + 0.5, 'wail'], [K.drop, 'yelp'], [b(62.07), 'wail'],
  [K.backIn, 'yelp'], [K.climax, 'phaser'], [b(86.08), 'yelp'], [b(92.1), 'phaser'], [b(94.09), 'wail'], [K.black + 2.2, 'off'],
];
// free revs while parked: [time, throttle]
export const REVS = [
  [b(26.08), 1], [b(26.08) + 0.2, 0], [b(27.08), 1], [b(27.08) + 0.26, 0], [29.55, 0.62], [30.0, 0],
  [b(32.58), 1], [b(32.58) + 0.36, 0], [b(33.58), 1], [b(33.58) + 0.55, 0], [35.55, 0.32], [K.launch - 0.02, 0.32],
];
// throttle lifts on musical accents during the chase (pops and bangs on the beat)
export const LIFTS = [b(46.1), b(50.09), hb(55.85), b(60.1), b(64.09), b(74.1), b(80.09), b(85.09), hb(87.58), b(90.07), b(93.09), b(96.09)];

// ---------------------------------------------------------------- weather
// lightning: [time, azimuth (rad, 0 = +X), distance m, bolt]. Thunder follows at distance / 343.
export const LIGHTNING = [
  [1.35, 0.9, 470, true], [2.93, 2.2, 260, false], [5.55, 1.15, 300, true], [9.7, -0.6, 520, false],
  [15.9, 2.6, 480, false], [23.55, 1.35, 250, true], [30.7, -2.0, 450, false], [43.45, 0.55, 330, true],
  [57.7, -1.2, 520, false], [62.85, 1.9, 390, true], [K.peak - 0.02, 1.2, 190, true], [71.6, -2.4, 560, false],
  [79.85, 0.4, 420, true], [87.0, 2.8, 360, true], [91.62, -0.8, 300, false], [95.15, 1.0, 260, true],
  [100.6, 2.0, 600, false], [104.85, 1.4, 280, true], [108.2, -0.5, 500, false], [117.9, 2.5, 640, false],
];

// ---------------------------------------------------------------- radio (existing recorded lines only)
// who calls: 'weasley' opens with the dispatch alert; 'mcgregor' keys his mic (squelch).
export const RADIO = [
  { t: K.radio1, who: 'weasley', lines: ['weasley-speeding-1'] },
  { t: 38.45, who: 'mcgregor', lines: ['mcgregor-pursuit-3', 'weasley-pursuit-2'] },
  { t: 68.55, who: 'mcgregor', lines: ['mcgregor-update-1', 'weasley-roadblock-1'] },
  { t: 89.95, who: 'speaker', lines: ['speaker-pullover-1'] },
  { t: 98.75, who: 'mcgregor', lines: ['mcgregor-stopped-2', 'weasley-clear-3'] },
];

// ---------------------------------------------------------------- titles
export const TITLES = [
  { type: 'studio', t0: 0.45, t1: 2.85 },                       // HOWDY / PRESENTS
  { type: 'tagline', t0: 104.35, t1: 106.75, text: 'THE NIGHT BELONGS TO THE HUNTER.' },
  { type: 'title', t0: K.title, t1: 111.0 },                     // TURBOBREAK / THE NIGHT PATROL
  { type: 'points', t0: b(111.0), t1: 114.75, lines: [[b(111.0), 'PLAY IN YOUR BROWSER.'], [b(112.0), 'FREE TO PLAY.'], [b(113.0), 'NO ADS.']] },
  { type: 'cta', t0: K.cta, t1: 120.0 },                         // PLAY TURBOBREAK / OWN THE NIGHT.
];

// ---------------------------------------------------------------- the shot list
// cam.rig: 'car' (car frame: x forward, y up, z right; follows yaw), 'body' (also pitch/roll),
//          'anchor' (world axes, relative to where the car is at the start of the shot),
//          'world' (absolute). cam.ls = space of the look-at point (default = rig).
// keys: [{u (0..1 of the shot), p: position, l: look-at, mm: lens (35 mm equiv), roll}]
// car: { x } = where the car is (world x) at the start of the shot.
// ramp: [[u, rate]] speed ramp (1 = real time). dof: { a: aperture, m: max blur, f: focus m | 'look' }
// grade: { exp, sat, black } per-shot tweaks.  fx: { ghost, suspect, steam, beams }.
const mm = (f) => f;
export const SHOTS = [];
let last = 0;
function shot(id, scene, end, spec) {
  SHOTS.push({ id, scene, start: last, end, ...spec });
  last = end;
}

// ===== ACT I — THE SILENCE
shot('S01-studio', 'S01 HOWDY presents', 3.0, {
  car: { x: PARK.x }, grade: { exp: 0.32, black: 0.0 },
  cam: { rig: 'world', keys: [{ u: 0, p: [-260, 16, -95], l: [-40, 2, 30], mm: 28 }, { u: 1, p: [-252, 15, -92], l: [-40, 2, 30], mm: 28 }] },
});
shot('S02-coastline', 'S02 The forgotten coastline', b(8.085), {
  car: { x: PARK.x }, grade: { exp: 0.9 },
  cam: { rig: 'anchor', ls: 'anchor', ease: 'out', keys: [
    { u: 0, p: [38, 34, -78], l: [-6, 0, 18], mm: 24 }, { u: 1, p: [24, 7.5, -36], l: [-2, 0.4, 6], mm: 24 }] },
});
shot('S03a-hood', 'S03 Sleeping predator', b(9.084), {
  car: { x: PARK.x }, grade: { exp: 1.9 }, dof: { a: 0.012, m: 0.018, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [1.05, 0.93, -0.15], l: [1.75, 0.6, -0.42], mm: 100 }, { u: 1, p: [1.12, 0.92, -0.22], l: [1.8, 0.6, -0.45], mm: 100 }] },
});
shot('S03b-lightbar', 'S03 Sleeping predator', b(10.082), {
  car: { x: PARK.x }, dof: { a: 0.01, m: 0.016, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [1.05, 1.2, -0.85], l: [0.2, 1.14, -0.22], mm: 100 }, { u: 1, p: [0.95, 1.19, -0.72], l: [0.2, 1.14, -0.18], mm: 100 }] },
});
shot('S03c-wheel', 'S03 Sleeping predator', b(11.081), {
  car: { x: PARK.x }, dof: { a: 0.008, m: 0.014, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [2.25, 0.42, -2.05], l: [1.33, 0.34, -0.9], mm: 85 }, { u: 1, p: [2.05, 0.38, -2.1], l: [1.3, 0.33, -0.9], mm: 85 }] },
});
shot('S03d-headlamp', 'S03 Sleeping predator', b(12.102), {
  car: { x: PARK.x }, grade: { exp: 1.5 }, dof: { a: 0.01, m: 0.016, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [3.05, 0.66, -1.45], l: [2.0, 0.55, -0.7], mm: 100 }, { u: 1, p: [2.85, 0.64, -1.5], l: [2.0, 0.55, -0.72], mm: 100 }] },
});
shot('S04-passby', 'S04 Something passes', 14.1, {
  car: { x: PARK.x }, fx: { suspect: true },
  cam: { rig: 'car', ls: 'car', keys: [
    { u: 0, p: [-4.4, 0.55, -1.9], l: [-60, 1.0, -4.6], mm: 28 },
    { u: 0.39, p: [-4.4, 0.55, -1.9], l: [-60, 1.0, -4.6], mm: 28, e: 'in' },
    { u: 0.43, p: [-4.4, 0.58, -1.9], l: [-2, 0.9, -40], mm: 28, e: 'linear' },
    { u: 0.47, p: [-4.4, 0.6, -1.9], l: [60, 0.9, -4.2], mm: 28, e: 'out' },
    { u: 1, p: [-4.2, 0.62, -1.9], l: [80, 1.0, -4.4], mm: 30 }] },
  shake: { at: 0.42, amp: 0.012, dur: 0.6 },
});

// ===== ACT II — THE AWAKENING
shot('S05a-front', 'S05 Control room', b(17.09), {
  car: { x: PARK.x },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [6.8, 0.5, -2.3], l: [1.4, 0.5, -0.1], mm: 50 }, { u: 1, p: [5.6, 0.48, -1.7], l: [1.5, 0.5, -0.1], mm: 50 }] },
});
shot('S05b-grille', 'S05 Control room', K.lightsOn - 0.035, {
  car: { x: PARK.x }, dof: { a: 0.004, m: 0.01, f: 'look' },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [4.6, 0.46, -0.55], l: [2.1, 0.4, 0], mm: 85 }, { u: 1, p: [3.55, 0.44, -0.35], l: [2.1, 0.4, 0], mm: 85 }] },
});
shot('S06a-bar', 'S06 Red and blue', b(21.08), {
  car: { x: PARK.x }, dof: { a: 0.006, m: 0.012, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [1.25, 1.22, -0.9], l: [0.2, 1.14, -0.1], mm: 85 }, { u: 1, p: [1.15, 1.21, -0.75], l: [0.2, 1.14, -0.1], mm: 85 }] },
});
shot('S06b-low', 'S06 Red and blue', b(22.087), {
  car: { x: PARK.x },
  cam: { rig: 'car', keys: [{ u: 0, p: [4.6, 0.22, -2.9], l: [0.3, 0.75, 0], mm: 20 }, { u: 1, p: [4.3, 0.22, -2.6], l: [0.3, 0.75, 0], mm: 20 }] },
});
shot('S06c-puddle', 'S06 Red and blue', b(23.081), {
  car: { x: PARK.x },
  cam: { rig: 'car', keys: [{ u: 0, p: [7.5, 0.07, -1.6], l: [2.2, 0.05, -0.6], mm: 35 }, { u: 1, p: [7.0, 0.07, -1.5], l: [2.2, 0.05, -0.6], mm: 35 }] },
});
shot('S06d-wide', 'S06 Red and blue', K.catch, {
  car: { x: PARK.x },
  cam: { rig: 'anchor', ls: 'anchor', ease: 'linear', keys: [{ u: 0, p: [-16, 2.0, -11.5], l: [0, 0.8, 0], mm: 35 }, { u: 1, p: [-14, 1.8, -11.8], l: [0, 0.8, 0], mm: 35 }] },
});
shot('S07a-lamps', 'S07 Mechanical heartbeat', b(26.08), {
  car: { x: PARK.x }, dof: { a: 0.006, m: 0.012, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [3.4, 0.64, -1.55], l: [2.0, 0.55, -0.72], mm: 85 }, { u: 1, p: [3.25, 0.63, -1.5], l: [2.0, 0.55, -0.72], mm: 85 }] },
});
shot('S07b-exhaust', 'S07 Mechanical heartbeat', b(27.08), {
  car: { x: PARK.x }, fx: { steam: true },
  cam: { rig: 'car', keys: [{ u: 0, p: [-3.55, 0.48, -0.95], l: [-2.1, 0.34, 0], mm: 85 }, { u: 1, p: [-3.45, 0.46, -0.9], l: [-2.1, 0.34, 0], mm: 85 }] },
});
shot('S07c-rear', 'S07 Mechanical heartbeat', b(28.078), {
  car: { x: PARK.x }, fx: { steam: true },
  cam: { rig: 'car', keys: [{ u: 0, p: [-6.0, 0.25, -2.4], l: [-0.8, 0.55, 0], mm: 24 }, { u: 1, p: [-5.7, 0.25, -2.25], l: [-0.8, 0.55, 0], mm: 24 }] },
});
shot('S07d-wheel', 'S07 Mechanical heartbeat', 29.55, {
  car: { x: PARK.x }, dof: { a: 0.006, m: 0.012, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [-0.4, 0.4, -2.2], l: [-1.34, 0.36, -0.85], mm: 85 }, { u: 1, p: [-0.55, 0.38, -2.15], l: [-1.34, 0.36, -0.85], mm: 85 }] },
});
shot('S07e-hood', 'S07 Mechanical heartbeat', b(31.092), {
  car: { x: PARK.x },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [5.2, 1.05, -1.2], l: [0.2, 0.9, 0], mm: 35 }, { u: 1, p: [4.6, 0.95, -1.0], l: [0.2, 0.9, 0], mm: 35 }] },
});
shot('S07f-profile', 'S07 Mechanical heartbeat', b(32.58), {
  car: { x: PARK.x },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [0.6, 0.62, -7.6], l: [0, 0.55, 0], mm: 50 }, { u: 1, p: [-0.4, 0.62, -7.6], l: [0, 0.55, 0], mm: 50 }] },
});
shot('S07g-bang', 'S07 Mechanical heartbeat', b(33.58), {
  car: { x: PARK.x }, fx: { steam: true },
  cam: { rig: 'car', keys: [{ u: 0, p: [-3.2, 0.36, 0.75], l: [-2.1, 0.34, 0], mm: 50 }, { u: 1, p: [-3.15, 0.36, 0.72], l: [-2.1, 0.34, 0], mm: 50 }] },
});
shot('S07h-limiter', 'S07 Mechanical heartbeat', b(34.598), {
  car: { x: PARK.x }, fx: { steam: true },
  cam: { rig: 'car', keys: [{ u: 0, p: [-4.6, 0.35, -2.4], l: [-1.2, 0.5, 0], mm: 28 }, { u: 1, p: [-4.5, 0.33, -2.3], l: [-1.2, 0.5, 0], mm: 28 }] },
});
shot('S07i-breath', 'S07 Mechanical heartbeat', K.launch, {
  car: { x: PARK.x }, fx: { steam: true },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [-8.2, 0.24, 0.1], l: [0, 0.62, 0], mm: 40 }, { u: 1, p: [-7.4, 0.22, 0.05], l: [0, 0.62, 0], mm: 40 }] },
});
shot('S08a-launch', 'S08 Launch', b(38.085), {
  car: { x: PARK.x }, ramp: [[0, 0.4], [0.22, 0.4], [0.42, 1]],
  cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [-7.4, 0.22, 0.05], l: [0, 0.62, 0], mm: 40 }, { u: 1, p: [-7.4, 0.3, -0.5], l: [0, 0.7, 0], mm: 40 }] },
});
shot('S08b-ground', 'S08 Launch', b(40.082), {
  car: { x: PARK.x + 18 },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [0.9, 0.28, -3.3], l: [0.2, 0.45, 0], mm: 24 }, { u: 1, p: [-1.4, 0.3, -3.4], l: [0.4, 0.45, 0], mm: 24 }] },
});

// ===== ACT III — THE HUNT
shot('S09a-bumper', 'S09 Into the darkness', b(41.08), {
  car: { x: -60 },
  cam: { rig: 'car', keys: [{ u: 0, p: [6.2, 0.38, -0.9], l: [0, 0.55, 0], mm: 28 }, { u: 1, p: [5.6, 0.36, -0.8], l: [0, 0.55, 0], mm: 28 }] },
});
shot('S09b-side', 'S09 Into the darkness', b(42.079), {
  car: { x: -40 },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [0.8, 0.85, -4.6], l: [0, 0.5, 0], mm: 35 }, { u: 1, p: [-0.6, 0.85, -4.6], l: [0, 0.5, 0], mm: 35 }] },
});
shot('S09c-rear34', 'S09 Into the darkness', b(43.08), {
  car: { x: -70 },
  cam: { rig: 'car', keys: [{ u: 0, p: [-7.5, 1.7, 3.4], l: [2.5, 0.6, 0], mm: 35 }, { u: 1, p: [-7.0, 1.6, 3.0], l: [2.5, 0.6, 0], mm: 35 }] },
});
shot('S09d-overhead', 'S09 Into the darkness', hb(44.84), {
  car: { x: -110 },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [-9, 23, -1], l: [10, 0, 0], mm: 28 }, { u: 1, p: [-4, 20, -0.6], l: [14, 0, 0], mm: 28 }] },
});
shot('S09e-roadside', 'S09 Into the darkness', b(46.096), {
  car: { x: -60 }, fx: { roadside: true },
  cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [52, 0.75, -5.6], l: [0, 0.6, 0], mm: 35 }, { u: 1, p: [52, 0.75, -5.6], l: [0, 0.6, 0], mm: 35 }] },
});
shot('S10a-hood', 'S10 The invisible enemy', 47.6, {
  car: { x: -120 }, fx: { ghost: true, lingering: true },
  cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [0.95, 1.08, -0.05], l: [40, 0.7, -0.4], mm: 24 }, { u: 1, p: [0.95, 1.08, -0.05], l: [40, 0.7, -0.6], mm: 24 }] },
});
shot('S10b-wheel', 'S10 The invisible enemy', b(49.09), {
  car: { x: -60 }, dof: { a: 0.004, m: 0.01, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [2.15, 0.36, -1.75], l: [1.33, 0.33, -0.9], mm: 50 }, { u: 1, p: [2.1, 0.36, -1.72], l: [1.33, 0.33, -0.9], mm: 50 }] },
});
shot('S10c-mist', 'S10 The invisible enemy', 50.62, {
  car: { x: -150 }, fx: { lingering: true },
  cam: { rig: 'world', ls: 'world', keys: [{ u: 0, p: [-62, 0.5, 4.3], l: [-140, 0.9, 3.5], mm: 28 }, { u: 1, p: [-62, 0.5, 4.3], l: [-140, 0.9, 3.3], mm: 28 }] },
});
shot('S10d-telephoto', 'S10 The invisible enemy', b(52.087), {
  car: { x: -150 }, fx: { ghost: true },
  cam: { rig: 'car', keys: [{ u: 0, p: [-16, 1.5, 0.6], l: [60, 0.9, 0], mm: 135 }, { u: 1, p: [-16, 1.45, 0.5], l: [60, 0.9, 0], mm: 135 }] },
});
shot('S11a-slowspray', 'S11 The machine unleashed', K.drop - 0.04, {
  car: { x: -40 }, ramp: [[0, 0.22], [0.85, 0.22], [1, 0.9]], dof: { a: 0.003, m: 0.008, f: 'look' },
  cam: { rig: 'car', keys: [{ u: 0, p: [-0.2, 0.28, -2.4], l: [-1.34, 0.34, -0.9], mm: 50 }, { u: 1, p: [-0.5, 0.27, -2.3], l: [-1.34, 0.34, -0.9], mm: 50 }] },
});
// montage on the drop
const M = [
  ['S11b-grille', b(55.103), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [3.4, 0.42, -0.55], l: [1.6, 0.48, 0], mm: 20 }, { u: 1, p: [3.2, 0.42, -0.5], l: [1.6, 0.48, 0], mm: 20 }] } }],
  ['S11c-bar', hb(55.85), { car: { x: -40 }, cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [0.95, 1.24, 0.75], l: [0.2, 1.14, 0.15], mm: 50 }, { u: 1, p: [0.95, 1.24, 0.72], l: [0.2, 1.14, 0.15], mm: 50 }] } }],
  ['S11d-tyre', b(56.104), { car: { x: -80 }, cam: { rig: 'car', keys: [{ u: 0, p: [1.7, 0.08, -1.55], l: [1.33, 0.15, -0.9], mm: 35 }, { u: 1, p: [1.6, 0.08, -1.55], l: [1.33, 0.15, -0.9], mm: 35 }] } }],
  ['S11e-exhaust', b(57.1), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [-3.3, 0.42, 0.7], l: [-2.1, 0.34, 0], mm: 35 }, { u: 1, p: [-3.2, 0.42, 0.68], l: [-2.1, 0.34, 0], mm: 35 }] } }],
  ['S11f-corner', b(58.101), { car: { x: -80 }, cam: { rig: 'car', keys: [{ u: 0, p: [-10, 2.6, -3.6], l: [4, 0.6, 0], mm: 30 }, { u: 1, p: [-9.5, 2.4, -3.2], l: [4, 0.6, 0], mm: 30 }] } }],
  ['S11g-pass', b(59.1), { car: { x: -40 }, fx: { roadside: true }, cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [46, 0.45, 6.0], l: [0, 0.6, 0], mm: 24 }, { u: 1, p: [46, 0.45, 6.0], l: [0, 0.6, 0], mm: 24 }] } }],
  ['S11h-front', hb(59.6), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [6.5, 0.5, 1.1], l: [0, 0.55, 0], mm: 30 }, { u: 1, p: [6.2, 0.5, 1.0], l: [0, 0.55, 0], mm: 30 }] } }],
  ['S11i-diffuser', b(60.098), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [-4.4, 0.34, -0.55], l: [-2, 0.36, 0], mm: 28 }, { u: 1, p: [-4.3, 0.34, -0.5], l: [-2, 0.36, 0], mm: 28 }] } }],
  ['S11j-frontwheel', b(61.1), { car: { x: -80 }, cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [2.3, 0.45, 2.1], l: [1.33, 0.34, 0.9], mm: 35 }, { u: 1, p: [1.9, 0.45, 2.1], l: [1.33, 0.34, 0.9], mm: 35 }] } }],
  ['S11k-telephoto', b(62.072), { car: { x: -80 }, cam: { rig: 'car', keys: [{ u: 0, p: [-32, 1.3, 1.0], l: [0, 0.6, 0], mm: 135 }, { u: 1, p: [-31, 1.3, 0.8], l: [0, 0.6, 0], mm: 135 }] } }],
];
for (const [id, end, spec] of M) shot(id, 'S11 The machine unleashed', end, spec);
shot('S12a-aerial', 'S12 The storm intensifies', b(64.092), {
  car: { x: -110 }, grade: { exp: 1.05 },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [-34, 24, -42], l: [14, 0, 0], mm: 28 }, { u: 1, p: [-22, 20, -36], l: [18, 0, 0], mm: 28 }] },
});
shot('S12b-longlens', 'S12 The storm intensifies', hb(65.6), {
  car: { x: -100 },
  cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [175, 1.4, 0.5], l: [0, 0.7, 0], mm: 200 }, { u: 1, p: [175, 1.4, 0.5], l: [0, 0.7, 0], mm: 200 }] },
});
shot('S12c-lowtrack', 'S12 The storm intensifies', K.peak - 0.03, {
  car: { x: -60 },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [2.6, 0.22, -2.6], l: [-0.5, 0.5, 0], mm: 20 }, { u: 1, p: [1.4, 0.22, -2.7], l: [-0.5, 0.5, 0], mm: 20 }] },
});
shot('S12d-lightning', 'S12 The storm intensifies', K.breakdown, {
  car: { x: -40 }, ramp: [[0, 0.35], [1, 0.35]], grade: { exp: 1.0 },
  cam: { rig: 'anchor', ls: 'anchor', keys: [{ u: 0, p: [10, 3.2, -26], l: [26, 2.5, 30], mm: 18 }, { u: 1, p: [12, 3.0, -25], l: [30, 2.5, 30], mm: 18 }] },
});
// the breakdown: the hunt goes quiet and inward (muffled), radio over it
shot('S13a-side', 'S13 No escape', b(70.106), {
  car: { x: -60 }, ramp: [[0, 0.5], [1, 0.5]],
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [0.9, 1.0, -2.35], l: [0.1, 0.9, 0], mm: 35 }, { u: 1, p: [0.3, 0.98, -2.3], l: [0.1, 0.9, 0], mm: 35 }] },
});
shot('S13b-ghost', 'S13 No escape', b(72.079), {
  car: { x: -120 }, fx: { ghost: true },
  cam: { rig: 'car', keys: [{ u: 0, p: [-22, 1.6, -0.6], l: [80, 0.9, 0], mm: 135 }, { u: 1, p: [-22, 1.6, -0.5], l: [80, 0.9, 0], mm: 135 }] },
});
shot('S13c-bar', 'S13 No escape', b(74.1), {
  car: { x: -60 }, ramp: [[0, 0.5], [1, 0.5]], dof: { a: 0.004, m: 0.01, f: 'look' },
  cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [-0.75, 1.22, -0.55], l: [0.2, 1.14, -0.1], mm: 85 }, { u: 1, p: [-0.65, 1.22, -0.5], l: [0.2, 1.14, -0.1], mm: 85 }] },
});
shot('S13d-forward', 'S13 No escape', K.backIn, {
  car: { x: -120 }, fx: { ghost: true },
  cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [2.6, 0.55, 0.0], l: [40, 0.7, 0], mm: 20 }, { u: 1, p: [2.6, 0.55, 0.0], l: [40, 0.7, 0], mm: 20 }] },
});
// back in: tight cuts
const N = [
  ['S13e-accel', b(77.093), { car: { x: -80 }, cam: { rig: 'car', keys: [{ u: 0, p: [-6.5, 0.6, -2.6], l: [1, 0.6, 0], mm: 24 }, { u: 1, p: [-6.2, 0.6, -2.4], l: [1, 0.6, 0], mm: 24 }] } }],
  ['S13f-road', hb(77.6), { car: { x: -90 }, cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [0.95, 1.08, -0.05], l: [40, 0.7, 0], mm: 20 }, { u: 1, p: [0.95, 1.08, -0.05], l: [40, 0.7, 0], mm: 20 }] } }],
  ['S13g-swerve', b(78.093), { car: { x: -90 }, cam: { rig: 'car', keys: [{ u: 0, p: [-8.5, 1.4, 2.8], l: [3, 0.6, 0], mm: 28 }, { u: 1, p: [-8, 1.3, 2.6], l: [3, 0.6, 0], mm: 28 }] } }],
  ['S13h-tyre', hb(78.6), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [1.8, 0.1, 1.6], l: [1.33, 0.15, 0.9], mm: 28 }, { u: 1, p: [1.75, 0.1, 1.6], l: [1.33, 0.15, 0.9], mm: 28 }] } }],
  ['S13i-pops', b(79.09), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [-3.6, 0.45, -1.1], l: [-2.1, 0.34, 0], mm: 35 }, { u: 1, p: [-3.5, 0.45, -1.05], l: [-2.1, 0.34, 0], mm: 35 }] } }],
  ['S13j-pass', b(80.09), { car: { x: -50 }, fx: { roadside: true }, cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [55, 0.9, -4.6], l: [0, 0.6, 0], mm: 30 }, { u: 1, p: [55, 0.9, -4.6], l: [0, 0.6, 0], mm: 30 }] } }],
  ['S13k-front', hb(80.6), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [5.8, 0.32, -1.6], l: [0, 0.6, 0], mm: 24 }, { u: 1, p: [5.5, 0.32, -1.5], l: [0, 0.6, 0], mm: 24 }] } }],
  ['S13l-sirenrefl', K.dip, { car: { x: -70 }, cam: { rig: 'car', keys: [{ u: 0, p: [3.2, 0.06, 3.4], l: [0.5, 0.05, 0.8], mm: 28 }, { u: 1, p: [2.6, 0.06, 3.3], l: [0.2, 0.05, 0.8], mm: 28 }] } }],
];
for (const [id, end, spec] of N) shot(id, 'S13 No escape', end, spec);
shot('S13m-float', 'S13 No escape', K.climax - 0.03, {
  car: { x: -50 }, ramp: [[0, 0.3], [0.8, 0.3], [1, 0.8]],
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [4.0, 1.0, 6.0], l: [0, 0.6, 0], mm: 35 }, { u: 1, p: [-2.0, 1.0, 6.4], l: [0, 0.6, 0], mm: 35 }] },
});
// ===== S14 the final pursuit: the fastest cutting of the film
const P = [
  ['S14a-low', b(85.101), { car: { x: -70 }, cam: { rig: 'car', keys: [{ u: 0, p: [-5.2, 0.16, -1.6], l: [1, 0.55, 0], mm: 18 }, { u: 1, p: [-5.0, 0.16, -1.4], l: [1, 0.55, 0], mm: 18 }] } }],
  ['S14b-road', hb(85.6), { car: { x: -90 }, fx: { ghost: true }, cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [2.6, 0.55, 0], l: [40, 0.7, 0], mm: 20 }, { u: 1, p: [2.6, 0.55, 0], l: [40, 0.7, 0], mm: 20 }] } }],
  ['S14c-orbit', b(87.075), { car: { x: -90 }, cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [5.0, 1.1, -3.6], l: [0, 0.6, 0], mm: 30 }, { u: 0.5, p: [0.0, 1.2, -6.0], l: [0, 0.6, 0], mm: 30 }, { u: 1, p: [-5.0, 1.1, -3.8], l: [0, 0.6, 0], mm: 30 }] } }],
  ['S14d-exhaust', hb(87.58), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [-3.1, 0.38, -0.7], l: [-2.1, 0.34, 0], mm: 35 }, { u: 1, p: [-3.05, 0.38, -0.68], l: [-2.1, 0.34, 0], mm: 35 }] } }],
  ['S14e-tele', b(88.101), { car: { x: -60 }, cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [150, 1.2, 2.4], l: [0, 0.7, 0], mm: 200 }, { u: 1, p: [150, 1.2, 2.4], l: [0, 0.7, 0], mm: 200 }] } }],
  ['S14f-wheel', hb(88.6), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [1.8, 0.3, -1.5], l: [1.33, 0.33, -0.9], mm: 35 }, { u: 1, p: [1.8, 0.3, -1.5], l: [1.33, 0.33, -0.9], mm: 35 }] } }],
  ['S14g-corner', b(89.09), { car: { x: -80 }, cam: { rig: 'car', keys: [{ u: 0, p: [-9, 2.2, 3.0], l: [3, 0.6, 0], mm: 28 }, { u: 1, p: [-8.6, 2.0, 2.8], l: [3, 0.6, 0], mm: 28 }] } }],
  ['S14h-hero', b(91.092), { car: { x: -80 }, cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [5.6, 0.42, -2.4], l: [0, 0.6, 0], mm: 24 }, { u: 1, p: [4.4, 0.42, -2.9], l: [-0.6, 0.6, 0], mm: 24 }] } }],
  ['S14i-pass', hb(91.6), { car: { x: -30 }, fx: { roadside: true }, cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [34, 0.35, 6.0], l: [0, 0.6, 0], mm: 20 }, { u: 1, p: [34, 0.35, 6.0], l: [0, 0.6, 0], mm: 20 }] } }],
  ['S14j-bar', b(92.095), { car: { x: -60 }, cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [1.0, 1.24, -0.8], l: [0.2, 1.14, -0.1], mm: 50 }, { u: 1, p: [1.0, 1.24, -0.78], l: [0.2, 1.14, -0.1], mm: 50 }] } }],
  ['S14k-overhead', b(93.093), { car: { x: -100 }, cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [-2, 14, 0], l: [6, 0, 0], mm: 24 }, { u: 1, p: [1, 12, 0], l: [9, 0, 0], mm: 24 }] } }],
  ['S14l-front', hb(93.6), { car: { x: -80 }, cam: { rig: 'car', keys: [{ u: 0, p: [6.8, 0.28, 0.4], l: [0, 0.55, 0], mm: 24 }, { u: 1, p: [6.6, 0.28, 0.4], l: [0, 0.55, 0], mm: 24 }] } }],
  ['S14m-rear', b(94.092), { car: { x: -80 }, cam: { rig: 'car', keys: [{ u: 0, p: [-7.2, 1.0, 0.3], l: [3, 0.6, 0], mm: 30 }, { u: 1, p: [-7.0, 1.0, 0.3], l: [3, 0.6, 0], mm: 30 }] } }],
  ['S14n-wheels', hb(94.6), { car: { x: -60 }, cam: { rig: 'car', keys: [{ u: 0, p: [-0.4, 0.3, 2.3], l: [-1.34, 0.36, 0.85], mm: 35 }, { u: 1, p: [-0.4, 0.3, 2.3], l: [-1.34, 0.36, 0.85], mm: 35 }] } }],
  ['S14o-pass', b(95.09), { car: { x: -40 }, fx: { roadside: true }, cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [40, 0.6, -3.9], l: [0, 0.6, 0], mm: 24 }, { u: 1, p: [40, 0.6, -3.9], l: [0, 0.6, 0], mm: 24 }] } }],
  ['S14p-hood', hb(95.6), { car: { x: -100 }, fx: { ghost: true, ghostNear: true }, cam: { rig: 'body', ls: 'body', keys: [{ u: 0, p: [0.95, 1.08, -0.05], l: [40, 0.7, 0], mm: 20 }, { u: 1, p: [0.95, 1.08, -0.05], l: [40, 0.7, 0], mm: 20 }] } }],
];
for (const [id, end, spec] of P) shot(id, 'S14 The final pursuit', end, spec);
shot('S14q-gone', 'S14 The final pursuit', K.black, {
  car: { x: 0 }, fx: { ghost: false },
  cam: { rig: 'anchor', ls: 'car', keys: [{ u: 0, p: [-14, 1.1, -1.4], l: [0, 0.7, 0], mm: 50 }, { u: 1, p: [-14, 1.1, -1.4], l: [0, 0.7, 0], mm: 50 }] },
});

// ===== ACT IV — THE CAPTURE
shot('S15-black', 'S15 Everything stops', K.heroIn, { black: true, car: { x: 0 } });
shot('S16-hero', 'S16 The interceptor', K.title, {
  car: { x: 8, z: 2.4 }, fx: { steam: true, heroMist: true },
  cam: { rig: 'car', ease: 'inOut', keys: [{ u: 0, p: [6.2, 0.36, -3.6], l: [0, 0.62, 0], mm: 50 }, { u: 1, p: [5.4, 0.42, -2.2], l: [0, 0.6, 0], mm: 50 }] },
});
shot('S17-title', 'S17 Title reveal', 111.0, {
  car: { x: 8, z: 2.4 }, fx: { heroMist: true }, grade: { exp: 0.55 }, dof: { a: 0.03, m: 0.02, f: 2.0 },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [7.6, 0.75, 0.0], l: [0, 0.75, 0], mm: 50 }, { u: 1, p: [7.0, 0.72, 0.0], l: [0, 0.75, 0], mm: 50 }] },
});
shot('S18-invitation', 'S18 The invitation', K.end, {
  car: { x: 8, z: 2.4 }, fx: { heroMist: true }, grade: { exp: 0.38 }, dof: { a: 0.05, m: 0.025, f: 1.2 },
  cam: { rig: 'car', ease: 'linear', keys: [{ u: 0, p: [9.0, 1.1, 2.4], l: [0, 0.8, 0], mm: 50 }, { u: 1, p: [8.6, 1.05, 2.2], l: [0, 0.8, 0], mm: 50 }] },
});

if (Math.abs(last - DURATION) > 1e-6) throw new Error(`shot list ends at ${last}, expected ${DURATION}`);
for (const s of SHOTS) if (!(s.end > s.start)) throw new Error(`shot ${s.id} has no length (${s.start}..${s.end})`);

export function shotAt(t) {
  for (let i = 0; i < SHOTS.length; i++) if (t < SHOTS[i].end) return { shot: SHOTS[i], index: i };
  return { shot: SHOTS[SHOTS.length - 1], index: SHOTS.length - 1 };
}

// global picture events: fades and flashes (multipliers applied in the grade)
export function exposureAt(t) {
  let k = 1;
  if (t < 0.9) k *= smooth(t / 0.9);                                   // up from black
  if (t > 2.6 && t < 3.0) k *= 1 - 0.85 * smooth((t - 2.6) / 0.3);      // the card fades, the flash bridges the cut
  if (t >= K.black && t < K.heroIn) k = 0;                              // smash cut
  if (t >= K.heroIn && t < K.heroIn + 0.5) k *= smooth((t - K.heroIn) / 0.5);
  if (t > 119.2) k *= 1 - smooth((t - 119.2) / 0.8);                    // to black at exactly 120 s
  return k;
}
