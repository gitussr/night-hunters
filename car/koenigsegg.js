// Procedural Koenigsegg One:1 style hypercar for Three.js.
// Built from the reference photos in "Koenigsegg One/":
//   white body, carbon centre stripe over hood and roof spine, carbon side
//   swoosh, blade-shaped side intake, red accents, swan-neck rear wing,
//   5-spoke carbon wheels, honeycomb rear grille, titanium centre exhaust.
//
// Dimensions follow the factory spec sheet (Koenigsegg One/specs): 4500 x 2060 x 1150 mm,
// wheelbase 2662, tracks 1700/1650, overhangs 944/900, tyres 265/35 R19 + 345/30 R20.
//
// Units are metres. +X = front of the car, +Y = up, +Z = car's right side.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';

/* ------------------------------------------------------------------ *
 * Body stations (cross-sections along the length).
 * Each row: x, W (half width), yb (floor), ym (mid side), ysh (shoulder),
 *           Wd/yd (fender top inner), Wc/ycb (cabin base / hood side),
 *           Wr (roof edge), yt (roof / hood centre), cab (0 hood .. 1 cabin)
 * ------------------------------------------------------------------ */
const ST = [
  // x      W     yb    ym    ysh   Wd    yd    Wc    ycb   Wr    yt    cab
  [-2.13, 0.95, 0.22, 0.55, 0.86, 0.60, 0.88, 0.30, 0.89, 0.15, 0.89, 0.0],
  [-2.00, 1.00, 0.15, 0.53, 0.89, 0.64, 0.91, 0.30, 0.92, 0.15, 0.93, 0.0],
  [-1.80, 1.02, 0.11, 0.50, 0.90, 0.66, 0.92, 0.30, 0.93, 0.15, 0.95, 0.0],
  [-1.45, 1.022, 0.09, 0.48, 0.90, 0.68, 0.92, 0.35, 0.94, 0.20, 0.98, 0.3],
  [-1.10, 1.022, 0.09, 0.48, 0.88, 0.70, 0.90, 0.45, 0.92, 0.32, 1.02, 0.6],
  [-0.75, 1.02, 0.10, 0.47, 0.84, 0.72, 0.86, 0.56, 0.88, 0.42, 1.07, 1.0],
  [-0.40, 0.98, 0.10, 0.46, 0.78, 0.74, 0.80, 0.64, 0.84, 0.48, 1.105, 1.0],
  [-0.05, 0.95, 0.10, 0.45, 0.74, 0.73, 0.77, 0.67, 0.82, 0.50, 1.115, 1.0],
  [ 0.25, 0.95, 0.10, 0.45, 0.73, 0.72, 0.76, 0.66, 0.81, 0.48, 1.07, 1.0],
  [ 0.55, 0.97, 0.10, 0.45, 0.74, 0.70, 0.76, 0.62, 0.80, 0.40, 0.96, 1.0],
  [ 0.85, 0.99, 0.10, 0.45, 0.76, 0.66, 0.77, 0.45, 0.78, 0.25, 0.80, 0.5],
  [ 1.15, 1.00, 0.10, 0.44, 0.78, 0.66, 0.78, 0.32, 0.72, 0.14, 0.69, 0.0],
  [ 1.45, 1.00, 0.10, 0.42, 0.76, 0.68, 0.76, 0.30, 0.66, 0.12, 0.63, 0.0],
  [ 1.80, 0.98, 0.10, 0.38, 0.66, 0.66, 0.67, 0.30, 0.60, 0.12, 0.58, 0.0],
  [ 2.03, 0.92, 0.11, 0.30, 0.52, 0.62, 0.54, 0.30, 0.50, 0.12, 0.49, 0.0],
  [ 2.14, 0.84, 0.12, 0.25, 0.40, 0.55, 0.43, 0.30, 0.40, 0.12, 0.38, 0.0],
  [ 2.20, 0.74, 0.13, 0.22, 0.32, 0.50, 0.34, 0.25, 0.32, 0.10, 0.31, 0.0],
];
const XMIN = ST[0][0], XMAX = ST[ST.length - 1][0], LEN = XMAX - XMIN;
const XS = ST.map((r) => r[0]);

export const WHEELS = [
  // Spec: wheelbase 2662 mm, overhangs 944 / 900 mm, track 1700 / 1650 mm,
  // tyres 265/35 R19 front and 345/30 R20 rear, discs Ø397 / Ø380 mm.
  { x: 1.326, y: 0.334, R: 0.334, w: 0.265, z: 0.85, well: 0.62, arch: 0.379, rim: 0.2413, disc: 0.1985 },
  { x: -1.336, y: 0.3575, R: 0.3575, w: 0.345, z: 0.825, well: 0.58, arch: 0.4025, rim: 0.254, disc: 0.19 },
];

/* ---------------------------- math helpers ---------------------------- */
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ss = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const frac = (v) => v - Math.floor(v);
const EW_S = 0.012, EW_X = 0.0035;
const bandS = (v, a, b) => ss(a - EW_S, a + EW_S, v) * (1 - ss(b - EW_S, b + EW_S, v));
const bandX = (v, a, b) => ss(a - EW_X, a + EW_X, v) * (1 - ss(b - EW_X, b + EW_X, v));

function slope(i, k) {
  const n = ST.length;
  if (i === 0) return (ST[1][k] - ST[0][k]) / (XS[1] - XS[0]);
  if (i === n - 1) return (ST[n - 1][k] - ST[n - 2][k]) / (XS[n - 1] - XS[n - 2]);
  return (ST[i + 1][k] - ST[i - 1][k]) / (XS[i + 1] - XS[i - 1]);
}
// Cubic Hermite interpolation of every station parameter at x.
function stationAt(x) {
  x = Math.min(XMAX, Math.max(XMIN, x));
  let i = 0;
  while (i < ST.length - 2 && x > XS[i + 1]) i++;
  const h = XS[i + 1] - XS[i], t = (x - XS[i]) / h;
  const t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  const o = [x];
  for (let k = 1; k < 12; k++) {
    o[k] = h00 * ST[i][k] + h10 * h * slope(i, k) + h01 * ST[i + 1][k] + h11 * h * slope(i + 1, k);
  }
  return o;
}
// Right-half control points of the cross-section (z, y), bottom centre to roof centre.
function controlPoints(p) {
  const [, W, yb, ym, ysh, Wd, yd, Wc, ycb, Wr, yt, cab] = p;
  return [
    [0, yb], [W - 0.1, yb], [W - 0.005, yb + 0.17], [W, ym], [W - 0.05, ysh],
    [Wd, yd], [Wc, ycb], [Wr, yt - 0.005 - 0.03 * cab], [0, yt],
  ];
}
// Centripetal Catmull-Rom (Barry-Goldman form).
function cr(p0, p1, p2, p3, t, out) {
  const d = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-5, 0.5);
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const tt = t1 + (t2 - t1) * t;
  for (let k = 0; k < 2; k++) {
    const A1 = ((t1 - tt) * p0[k] + (tt - t0) * p1[k]) / (t1 - t0);
    const A2 = ((t2 - tt) * p1[k] + (tt - t1) * p2[k]) / (t2 - t1);
    const A3 = ((t3 - tt) * p2[k] + (tt - t2) * p3[k]) / (t3 - t2);
    const B1 = ((t2 - tt) * A1 + (tt - t0) * A2) / (t2 - t0);
    const B2 = ((t3 - tt) * A2 + (tt - t1) * A3) / (t3 - t1);
    out[k] = ((t2 - tt) * B1 + (tt - t1) * B2) / (t2 - t1);
  }
  return out;
}

/* ---------------------- outlines in the (z, y) plane ------------------- */
export const octPts = (hw, y0, y1, c) => [[-hw + c, y0], [hw - c, y0], [hw, y0 + c], [hw, y1 - c], [hw - c, y1], [-hw + c, y1], [-hw, y1 - c], [-hw, y0 + c]];
export const rrPts = (cz, cy, w, h, r, n = 6) => {
  const p = [], hx = w / 2 - r, hy = h / 2 - r;
  for (const [ox, oy, a0] of [[hx, -hy, -Math.PI / 2], [hx, hy, 0], [-hx, hy, Math.PI / 2], [-hx, -hy, Math.PI]]) {
    for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * (Math.PI / 2); p.push([cz + ox + Math.cos(a) * r, cy + oy + Math.sin(a) * r]); }
  }
  return p;
};
const inPoly = (pts, z, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [zi, yi] = pts[i], [zj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && z < ((zj - zi) * (y - yi)) / (yj - yi) + zi) inside = !inside;
  }
  return inside;
};
// Openings cut through the rounded end shells; 3D frames, housings and
// grilles are fitted into them in buildCar (their lips overlap the cut edge).
const REAR_HOLES = [octPts(0.499, 0.425, 0.735, 0.086), rrPts(0.6, 0.78, 0.33, 0.105, 0.05), rrPts(-0.6, 0.78, 0.33, 0.105, 0.05)];
const FRONT_HOLES = [rrPts(0.32, 0.21, 0.4, 0.0975, 0.027), rrPts(-0.32, 0.21, 0.4, 0.0975, 0.027)];
// Rear bumper bulges out below the carbon band, except a notch for the exhaust.
const rearBumper = (z, y) => 0.03 * ss(0.25, 0.31, y) * (1 - ss(0.41, 0.45, y)) *
  (1 - (1 - ss(0.2, 0.26, Math.abs(z))) * (1 - ss(0.39, 0.43, y)));

/* ------------------------- side intake shape -------------------------- */
function intake(x) {
  const q = clamp01((-0.1 - x) / 0.75);
  return { q, b: 2.2 - 0.45 * q, tp: 2.38 + 1.0 * Math.pow(q, 0.8) };
}

/* ----------------------------- livery -------------------------------- */
// Material vector: r, g, b, roughness, metalness, clearcoat, er, eg, eb (linear)
const M = (r, g, b, ro, me, cc, er = 0, eg = 0, eb = 0) => [r, g, b, ro, me, cc, er, eg, eb];
const BLACK = M(0.012, 0.012, 0.014, 0.6, 0, 0);
const SEAM = M(0.12, 0.12, 0.13, 0.6, 0, 0.4);
const GLASS = M(0.006, 0.007, 0.01, 0.02, 0, 1);
const LENS = M(0.03, 0.03, 0.035, 0.05, 0.3, 1);
const LED = M(0.9, 0.95, 1, 0.1, 0, 1, 1, 1, 1);
const LEDW = M(0.9, 0.95, 1, 0.1, 0, 1, 0.8, 0.88, 1); // DRL white core
const LEDB = M(0.05, 0.3, 1, 0.1, 0, 1, 0.01, 0.075, 0.3); // kept dim in the map so tone-mapping leaves it saturated blue // electric-blue DRL halo
const CHROME = M(0.85, 0.85, 0.87, 0.12, 1, 1);
const TAIL = M(0.5, 0.0, 0.0, 0.2, 0, 1, 1, 0.04, 0.02);
const CARB = M(0.05, 0.05, 0.055, 0.35, 0.0, 0.35);

function mix(o, m, a) {
  if (a <= 0) return;
  if (a > 1) a = 1;
  for (let k = 0; k < 9; k++) o[k] += (m[k] - o[k]) * a;
}

function paintBody(x, s, c, r, PAINT, RED, o) {
  for (let k = 0; k < 9; k++) o[k] = PAINT[k];
  // carbon twill per texel
  const cw = ((((c >> 2) + (r >> 2)) & 3) < 2) ? 0.045 : 0.085;
  CARB[0] = CARB[1] = cw; CARB[2] = cw * 1.1;
  let a;

  // underside & sill
  mix(o, BLACK, 1 - ss(0.96, 1.0, s));
  mix(o, CARB, bandS(s, 1.0, 1.45));
  mix(o, RED, bandS(s, 1.45, 1.52) * bandX(x, -0.9, 0.93));

  // carbon swoosh rising from front arch to rear shoulder
  if (x > -1.35 && x < 1.0) {
    const t = (0.97 - x) / 2.27;
    const cc = 2.8 + 1.25 * t;
    const hw = 0.26 * ss(0, 0.28, t) * (1 - 0.9 * ss(0.7, 1, t)) + 0.01;
    mix(o, CARB, bandS(s, cc - hw, cc + hw) * bandX(x, -1.3, 0.97));
    mix(o, RED, bandS(s, cc - hw - 0.08, cc - hw - 0.035) * ss(0.03, 0.1, t) * (1 - ss(0.5, 0.62, t)));
  }

  // blade side intake
  if (x > -0.9 && x < -0.05) {
    const { b, tp } = intake(x);
    a = bandS(s, b, tp) * bandX(x, -0.85, -0.1);
    if (a > 0) {
      const fin = frac((s - b) / 0.22) < 0.12 ? 0.03 : 0.0;
      BLACK[0] += fin; BLACK[1] += fin; BLACK[2] += fin;
      mix(o, BLACK, a);
      BLACK[0] -= fin; BLACK[1] -= fin; BLACK[2] -= fin;
    }
    mix(o, RED, bandS(s, b - 0.09, b - 0.035) * bandX(x, -0.85, -0.02));
  }

  // door seams
  mix(o, SEAM, bandX(x, 0.912, 0.92) * bandS(s, 1.5, 5.9) * 0.8);
  const xr = -0.1 + (s - 2.3) * 0.06;
  mix(o, SEAM, bandX(x, xr - 0.004, xr + 0.004) * bandS(s, 2.38, 5.95) * 0.8);

  // greenhouse
  if (x < 0.9 && x > -1.0 && s > 5.85) {
    const pillarX = 0.8 - (s - 6) * 0.68;
    const xrw = -0.85 + (s - 6) * 0.42;
    mix(o, CARB, bandS(s, 5.97, 8.2) * bandX(x, -0.92, 0.835));
    mix(o, PAINT, bandS(s, 7.08, 8.2) * bandX(x, -0.86, -0.36));
    let ws = bandX(x, 0.14, 0.8) * ss(6.04, 6.08, s);
    if (s < 7.1) ws *= ss(pillarX + 0.03, pillarX + 0.045, x);
    mix(o, GLASS, ws);
    mix(o, GLASS, bandS(s, 6.07, 6.93) * ss(xrw, xrw + 0.01, x) * (1 - ss(pillarX - 0.045, pillarX - 0.03, x)));
  }

  // rear roof spine (carbon) with accent pinstripe
  if (x < -0.86) {
    mix(o, CARB, ss(6.69, 6.72, s));
    mix(o, RED, bandS(s, 6.58, 6.65) * ss(-1.0, -1.1, x));
  }

  // hood: carbon centre stripe, pinstripes, vents, headlights, intakes
  if (x > 0.78) {
    const on = ss(0.78, 0.8, x);
    mix(o, CARB, ss(6.2, 6.23, s) * on);
    mix(o, RED, bandS(s, 6.07, 6.15) * on);

    const sm = 5.55 + (x - 1.42) * 0.9;
    a = bandS(s, sm - 0.25, sm + 0.25) * bandX(x, 1.22, 1.62);
    if (a > 0) mix(o, frac(x / 0.028) < 0.5 ? BLACK : CARB, a);
    mix(o, BLACK, bandS(s, 7.25, 7.7) * bandX(x, 1.0, 1.17));
    a = bandS(s, 4.3, 4.95) * bandX(x, 1.05, 1.42);
    if (a > 0) mix(o, frac(x / 0.03) < 0.5 ? BLACK : CARB, a);

    if (x > 1.68) {
      const u1 = (x - 1.68) / 0.56;
      if (u1 <= 1) {
        const sc = 4.3 - 0.9 * u1;
        const hw = 0.45 * Math.sqrt(Math.max(0, Math.sin(Math.PI * u1))) * (0.65 + 0.35 * (1 - u1));
        a = bandS(s, sc - hw, sc + hw);
        if (a > 0) {
          mix(o, LENS, a);
          const strip = bandX(x, 1.775, 2.185) * a;
          mix(o, LEDB, bandS(s, sc + hw - 0.12, sc + hw - 0.004) * strip);    // blue outside
          mix(o, LEDW, bandS(s, sc + hw - 0.066, sc + hw - 0.05) * bandX(x, 1.795, 2.165) * a); // white inside
          // dark recessed pockets behind the 3D projector modules
          for (const [px, ps] of [[2.06, 3.69], [1.925, 3.9]]) {
            const d = Math.hypot((x - px) / 0.072, (s - ps) / 0.25);
            if (d < 1) mix(o, BLACK, ss(1, 0.75, d) * a);
          }
        }
      }
    }
    mix(o, BLACK, bandS(s, 1.6, 2.8) * bandX(x, 1.97, 2.4));
    mix(o, RED, bandS(s, 1.52, 1.6) * bandX(x, 1.97, 2.4));
  }

  // rear: deck louvres, clamshell intakes, carbon band, side markers
  if (x < -0.9) {
    a = bandS(s, 4.7, 5.6) * bandX(x, -1.95, -1.55);
    if (a > 0) mix(o, frac(x / 0.03) < 0.5 ? BLACK : CARB, a);
    mix(o, BLACK, bandS(s, 5.0, 5.65) * bandX(x, -1.25, -0.95));
    mix(o, CARB, bandS(s, 2.55, 3.25) * ss(-1.86 - (s - 2.55) * 0.1, -1.89 - (s - 2.55) * 0.1, x));
    a = bandS(s, 3.75, 4.35) * bandX(x, -2.06, -1.78);
    if (a > 0) mix(o, frac(s / 0.12) < 0.5 ? BLACK : CARB, a);
    mix(o, TAIL, bandS(s, 3.95, 4.3) * ss(-2.07, -2.1, x));
  }
  return o;
}

const toSRGB = (v) => Math.round(Math.pow(clamp01(v), 1 / 2.2) * 255);
const hexToLin = (hex) => {
  const c = new THREE.Color(hex); // three converts sRGB hex -> linear working space
  return [c.r, c.g, c.b];
};

/* ---------------------- cap (front / rear face) ---------------------- */
function drawCap(ctx, Wpx, Hpx, which, pass, P) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = pass === 'emis' ? '#000' : pass === 'orm' ? 'rgb(255,90,0)' : P.paintHex;
  ctx.fillRect(0, 0, Wpx, Hpx);
  // metres -> pixels: z in [-1.1, 1.1], y in [0, 1.1]
  ctx.setTransform(Wpx / 2.2, 0, 0, -Hpx / 1.1, Wpx / 2, Hpx);
  const style = {
    paint: { color: P.paintHex, orm: 'rgb(255,90,0)', emis: '#000' },
    carbon: { color: '#141518', orm: 'rgb(255,70,60)', emis: '#000' },
    black: { color: '#050505', orm: 'rgb(0,170,0)', emis: '#000' },
    accent: { color: P.accentHex, orm: 'rgb(255,80,0)', emis: '#000' },
    lens: { color: '#1a0204', orm: 'rgb(255,12,0)', emis: '#000' },
    lit: { color: '#ff2a1a', orm: 'rgb(255,30,0)', emis: '#ff1408' },
    hex: { color: '#2b2b2e', orm: 'rgb(0,120,120)', emis: '#000' },
    plate: { color: '#f4f4f2', orm: 'rgb(255,60,0)', emis: '#000' },
    bar: { color: '#b8b8bc', orm: 'rgb(255,20,200)', emis: '#2a0606' },
  };
  const fill = (k) => { ctx.fillStyle = style[k][pass]; };
  const rr = (k, x, y, w, h, r) => { fill(k); ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };
  const honey = (x, y, w, h, size) => {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.strokeStyle = style.hex[pass]; ctx.lineWidth = size * 0.28;
    const dx = size * 1.732, dy = size * 1.5;
    for (let j = 0, yy = y; yy < y + h + dy; j++, yy += dy) {
      for (let xx = x - dx + (j % 2) * dx * 0.5; xx < x + w + dx; xx += dx) {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = Math.PI / 6 + (k * Math.PI) / 3;
          ctx.lineTo(xx + Math.cos(ang) * size, yy + Math.sin(ang) * size);
        }
        ctx.closePath(); ctx.stroke();
      }
    }
    ctx.restore();
  };

  if (which === 'rear') {
    const poly = (k, pts) => { fill(k); ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); };
    const oct = (hw, y0, y1, c) => [[-hw + c, y0], [hw - c, y0], [hw, y0 + c], [hw, y1 - c], [hw - c, y1], [-hw + c, y1], [-hw, y1 - c], [-hw, y0 + c]];
    // diffuser cavity and the white bumper corners beside it
    rr('black', -1.1, 0, 2.2, 0.31, 0);
    rr('black', -0.2, 0.3, 0.4, 0.06, 0.02);
    // full-width carbon band at grille height
    rr('carbon', -1.1, 0.44, 2.2, 0.19, 0);
    // octagonal honeycomb grille with accent outline, reaching up into the white
    poly('accent', oct(0.5, 0.425, 0.735, 0.085));
    poly('black', oct(0.483, 0.442, 0.718, 0.077));
    ctx.save(); ctx.beginPath(); oct(0.483, 0.442, 0.718, 0.077).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.clip();
    honey(-0.5, 0.44, 1.0, 0.3, 0.014); ctx.restore();
  } else {
    rr('black', -1.1, 0, 2.2, 0.15, 0);
    rr('carbon', -0.07, 0, 0.14, 0.6, 0);
  }
}

/* ------------------------------ body ---------------------------------- */
// Finished body textures per paint|accent pair, so a second car in the same colours
// (another police unit) skips the per-pixel paint pass. Keeps the last 4 pairs.
const PAINT_CACHE = new Map();
// Where the nose / tail shell surface is (x) at (z, y). The shell shape never changes
// between cars, so every car shares these raycast results.
const SURF_CACHE = new Map();
// Police livery decal geometry, projected onto the (identical) body once.
const DECAL_CACHE = new Map();

export function buildBody(opts = {}) {
  const SEG = 14, NSEG = 16, NR = SEG * NSEG, NX = 320;
  const pos = new Float32Array(NX * (NR + 1) * 3);
  const uv = new Float32Array(NX * (NR + 1) * 2);
  const col = new Float32Array(NX * (NR + 1) * 3).fill(1);
  const tmp = [0, 0];
  const SNAP = 0.032;
  const rings = [];

  for (let i = 0; i < NX; i++) {
    const x = XMIN + (LEN * i) / (NX - 1);
    const cp = controlPoints(stationAt(x));
    const loop = [];
    for (let k = 0; k <= 8; k++) loop.push(cp[k]);
    for (let k = 7; k >= 1; k--) loop.push([-cp[k][0], cp[k][1]]);
    const ring = [];
    for (let j = 0; j <= NR; j++) {
      const seg = Math.min(NSEG - 1, Math.floor(j / SEG));
      const t = j === NR ? 1 : (j - seg * SEG) / SEG;
      const L = loop.length;
      cr(loop[(seg - 1 + L) % L], loop[seg % L], loop[(seg + 1) % L], loop[(seg + 2) % L], t, tmp);
      let z = tmp[0], y = tmp[1];
      const v = j / NR;
      const s = v <= 0.5 ? v * 16 : 16 - v * 16;
      const idx = i * (NR + 1) + j;

      // blade intake dent
      if (x > -0.9 && x < -0.05) {
        const { q, b, tp } = intake(x);
        const m = ss(b - 0.02, b + 0.1, s) * (1 - ss(tp - 0.1, tp + 0.02, s)) *
                  ss(-0.1, -0.22, x) * (1 - ss(-0.74, -0.86, x));
        z -= Math.sign(z) * (0.04 + 0.08 * q) * m;
      }
      // wheel wells
      let px = x;
      for (const w of WHEELS) {
        const d = Math.hypot(x - w.x, y - w.y);
        if (Math.abs(z) <= w.well || d >= w.arch + SNAP) continue;
        const ax = (px - w.x) / d, ay = (y - w.y) / d;
        if (d < w.arch) {
          if (d > w.arch - 2.2 * SNAP) { px = w.x + ax * (w.arch - 0.002); y = w.y + ay * (w.arch - 0.002); }
          z = Math.sign(z) * w.well;
          col[idx * 3] = col[idx * 3 + 1] = col[idx * 3 + 2] = 0.04;
        } else {
          px = w.x + ax * w.arch; y = w.y + ay * w.arch;
        }
      }
      pos[idx * 3] = px; pos[idx * 3 + 1] = y; pos[idx * 3 + 2] = z;
      uv[idx * 2] = (x - XMIN) / LEN; uv[idx * 2 + 1] = v;
      ring.push([px, y, z]);
    }
    rings.push(ring);
  }
  const index = [];
  for (let i = 0; i < NX - 1; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * (NR + 1) + j, b = a + NR + 1, c = b + 1, d = a + 1;
      index.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();

  // Rounded end shells. Each continues the last body ring and rolls it in
  // towards a centre point along a superellipse (flat-ish face, rounded edge),
  // so the tail and nose curve round instead of ending in a flat wall.
  const bodyN = geo.attributes.normal;
  const buildEnd = (ringIdx, dir, depth, cy, holes, disp) => {
    const pts = rings[ringIdx].slice(0, NR), e = 2 / 3;
    const steps = [];
    for (let k = 0; k < 16; k++) steps.push(((k / 16) * 40 * Math.PI) / 180);      // rolled edge
    const sc40 = Math.pow(Math.cos((40 * Math.PI) / 180), e);
    for (let k = 0; k <= 56; k++) steps.push(Math.acos(Math.pow(sc40 * (1 - k / 56), 1 / e))); // face
    const K = steps.length - 1;
    const P = new Float32Array((K + 1) * NR * 3), U = new Float32Array((K + 1) * NR * 2);
    steps.forEach((th, k) => {
      const off = depth * Math.pow(Math.sin(th), e);
      const sc = k === K ? 0 : Math.pow(Math.cos(th), e);
      const wd = ss(0.98, 0.85, sc);
      for (let j = 0; j < NR; j++) {
        const [px, py, pz] = pts[j];
        const y = cy + (py - cy) * sc, z = pz * sc;
        const x = px + dir * (off + (disp ? wd * disp(z, y) : 0));
        const q = k * NR + j;
        P[q * 3] = x; P[q * 3 + 1] = y; P[q * 3 + 2] = z;
        U[q * 2] = (dir < 0 ? z : -z) / 2.2 + 0.5; U[q * 2 + 1] = y / 1.1;
      }
    });
    const full = [], cut = [];
    for (let k = 0; k < K; k++) {
      for (let j = 0; j < NR; j++) {
        const a = k * NR + j, b = (k + 1) * NR + j, c = (k + 1) * NR + ((j + 1) % NR), d = k * NR + ((j + 1) % NR);
        for (const t of dir < 0 ? [[a, d, b], [b, d, c]] : [[a, b, d], [b, c, d]]) {
          full.push(...t);
          const cz = (P[t[0] * 3 + 2] + P[t[1] * 3 + 2] + P[t[2] * 3 + 2]) / 3;
          const cyy = (P[t[0] * 3 + 1] + P[t[1] * 3 + 1] + P[t[2] * 3 + 1]) / 3;
          if (!(k >= 2 && holes.some((h) => inPoly(h, cz, cyy)))) cut.push(...t);
        }
      }
    }
    const make = (idx) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P.slice(), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      g.setIndex(idx); g.computeVertexNormals();
      const n = g.attributes.normal; // match the body's normals along the seam
      for (let j = 0; j < NR; j++) n.setXYZ(j, bodyN.getX(ringIdx * (NR + 1) + j), bodyN.getY(ringIdx * (NR + 1) + j), bodyN.getZ(ringIdx * (NR + 1) + j));
      return g;
    };
    return { shell: make(cut), surface: make(full) };
  };
  const rearEnd = buildEnd(0, -1, 0.065, 0.56, REAR_HOLES, rearBumper);
  const frontEnd = buildEnd(NX - 1, 1, 0.05, 0.235, FRONT_HOLES, null);

  // textures
  const TW = 2048, TH = 1024;
  const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
  const cvC = mk(TW, TH), cvO = mk(TW, TH), cvE = mk(TW, TH);
  const capCv = { front: [mk(1024, 512), mk(1024, 512), mk(1024, 512)], rear: [mk(1024, 512), mk(1024, 512), mk(1024, 512)] };
  const tex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: tex(cvC, true), roughnessMap: tex(cvO, false), metalnessMap: tex(cvO, false),
    clearcoatMap: tex(cvO, false), emissiveMap: tex(cvE, true), emissive: 0xffffff, emissiveIntensity: 0,
    roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.03, vertexColors: true,
  });
  const capMat = (k) => new THREE.MeshPhysicalMaterial({
    map: tex(capCv[k][0], true), roughnessMap: tex(capCv[k][1], false), metalnessMap: tex(capCv[k][1], false),
    clearcoatMap: tex(capCv[k][1], false), emissiveMap: tex(capCv[k][2], true), emissive: 0xffffff, emissiveIntensity: 0,
    roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.03,
  });
  const frontMat = capMat('front'), rearMat = capMat('rear');

  function paint(paintHex, accentHex) {
    const key = `${paintHex}|${accentHex}`, hit = PAINT_CACHE.get(key);
    if (hit) {   // same colours as a car built before: copy its finished textures instead of repainting every pixel
      cvC.getContext('2d').putImageData(hit.iC, 0, 0);
      cvO.getContext('2d').putImageData(hit.iO, 0, 0);
      cvE.getContext('2d').putImageData(hit.iE, 0, 0);
      for (const k of ['front', 'rear']) capCv[k].forEach((cv, n) => { const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height); c.drawImage(hit.caps[k][n], 0, 0); });
      for (const m of [bodyMat, frontMat, rearMat]) {
        for (const key of ['map', 'roughnessMap', 'metalnessMap', 'clearcoatMap', 'emissiveMap']) m[key].needsUpdate = true;
      }
      return;
    }
    const pl = hexToLin(paintHex), al = hexToLin(accentHex);
    const metallic = (pl[0] + pl[1] + pl[2]) / 3 < 0.5 ? 0.6 : 0.05;
    const PAINT = M(pl[0], pl[1], pl[2], 0.32, metallic, 1);
    const RED = M(al[0], al[1], al[2], 0.3, 0, 1);
    const iC = cvC.getContext('2d').createImageData(TW, TH);
    const iO = cvO.getContext('2d').createImageData(TW, TH);
    const iE = cvE.getContext('2d').createImageData(TW, TH);
    const o = new Array(9);
    for (let r = TH / 2; r < TH; r++) {
      const v = 1 - (r + 0.5) / TH; // 0..0.5  -> right half
      const s = v * 16;
      const rm = TH - 1 - r;
      for (let c = 0; c < TW; c++) {
        const x = XMIN + ((c + 0.5) / TW) * LEN;
        paintBody(x, s, c, r, PAINT, RED, o);
        for (const row of [r, rm]) {
          const p = (row * TW + c) * 4;
          iC.data[p] = toSRGB(o[0]); iC.data[p + 1] = toSRGB(o[1]); iC.data[p + 2] = toSRGB(o[2]); iC.data[p + 3] = 255;
          iO.data[p] = Math.round(o[5] * 255); iO.data[p + 1] = Math.round(o[3] * 255); iO.data[p + 2] = Math.round(o[4] * 255); iO.data[p + 3] = 255;
          iE.data[p] = toSRGB(o[6]); iE.data[p + 1] = toSRGB(o[7]); iE.data[p + 2] = toSRGB(o[8]); iE.data[p + 3] = 255;
        }
      }
    }
    cvC.getContext('2d').putImageData(iC, 0, 0);
    cvO.getContext('2d').putImageData(iO, 0, 0);
    cvE.getContext('2d').putImageData(iE, 0, 0);
    const P = { paintHex, accentHex };
    for (const k of ['front', 'rear']) {
      ['color', 'orm', 'emis'].forEach((pass, n) => drawCap(capCv[k][n].getContext('2d'), 1024, 512, k, pass, P));
    }
    for (const m of [bodyMat, frontMat, rearMat]) {
      for (const key of ['map', 'roughnessMap', 'metalnessMap', 'clearcoatMap', 'emissiveMap']) m[key].needsUpdate = true;
    }
    if (PAINT_CACHE.size >= 4) PAINT_CACHE.delete(PAINT_CACHE.keys().next().value);
    const copy = (cv) => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(cv, 0, 0); return c; };
    PAINT_CACHE.set(key, { iC, iO, iE, caps: { front: capCv.front.map(copy), rear: capCv.rear.map(copy) } });
  }
  paint(opts.paint ?? '#f2f2f0', opts.accent ?? '#d0101a');

  const group = new THREE.Group();
  const body = new THREE.Mesh(geo, bodyMat);
  const front = new THREE.Mesh(frontEnd.shell, frontMat);
  const rear = new THREE.Mesh(rearEnd.shell, rearMat);
  for (const m of [body, front, rear]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  // un-cut copies of the end shells, used only to fit parts onto the surface
  const surfMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const rearSurf = new THREE.Mesh(rearEnd.surface, surfMat), frontSurf = new THREE.Mesh(frontEnd.surface, surfMat);
  return { group, body, paint, materials: [bodyMat, frontMat, rearMat], rearSurf, frontSurf, grid: { NX, NR } };
}

/* ------------------------------ wheels -------------------------------- */
// Built from the close-up wheel photos: gloss twill-weave carbon 5-spoke wheel
// (dished, rounded spokes), black serrated centre-lock ring with a brushed cap,
// drilled carbon-ceramic disc on five silver floating-disc bobbins, black
// monoblock caliper, and a tyre with raised sidewall lettering.
let WM = null;
function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  return t;
}
function wheelMats() {
  if (WM) return WM;
  // 2x2 twill weave: tows alternate direction; each tow gets a lengthwise sheen
  const weave = (c, w, h, base) => {
    const n = 16, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const horiz = ((i + j) >> 1) % 2 === 0;
      const g = c.createLinearGradient(i * s, j * s, horiz ? i * s : (i + 1) * s, horiz ? (j + 1) * s : j * s);
      g.addColorStop(0, base[0]); g.addColorStop(0.5, base[1]); g.addColorStop(1, base[0]);
      c.fillStyle = g; c.fillRect(i * s, j * s, s, s);
      c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1; c.strokeRect(i * s + 0.5, j * s + 0.5, s - 1, s - 1);
    }
  };
  const carbonMap = canvasTex(256, 256, (c, w, h) => weave(c, w, h, ['#08090b', '#3b3832']));
  carbonMap.wrapS = carbonMap.wrapT = THREE.RepeatWrapping;
  const carbonRough = canvasTex(256, 256, (c, w, h) => weave(c, w, h, ['#5a5a5a', '#2a2a2a']), false);
  carbonRough.wrapS = carbonRough.wrapT = THREE.RepeatWrapping;
  const carbon = (rx, ry) => {
    const m = carbonMap.clone(), r = carbonRough.clone(); m.repeat.set(rx, ry); r.repeat.set(rx, ry);
    m.needsUpdate = r.needsUpdate = true;
    return new THREE.MeshPhysicalMaterial({ map: m, roughnessMap: r, roughness: 1, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide });
  };
  // drilled carbon-ceramic disc face (planar UVs of a cylinder cap)
  const discMap = canvasTex(512, 512, (c, w) => {
    const R = w / 2;
    c.fillStyle = '#4a4b4d'; c.fillRect(0, 0, w, w);
    for (let i = 0; i < 2500; i++) { // mottled ceramic matrix
      const a = Math.random() * Math.PI * 2, r = R * (0.62 + Math.random() * 0.38);
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '20,20,22' : '120,120,124'},${0.08 + Math.random() * 0.12})`;
      c.beginPath(); c.arc(R + Math.cos(a) * r, R + Math.sin(a) * r, 2 + Math.random() * 6, 0, 7); c.fill();
    }
    c.fillStyle = '#0c0c0d'; // three staggered rings of drill holes
    for (const [rr, n, off] of [[0.7, 30, 0], [0.8, 30, 0.5], [0.9, 30, 0.25]]) {
      for (let k = 0; k < n; k++) {
        const a = ((k + off) / n) * Math.PI * 2;
        c.beginPath(); c.arc(R + Math.cos(a) * R * rr, R + Math.sin(a) * R * rr, 5, 0, 7); c.fill();
      }
    }
    c.fillStyle = '#2a2a2c'; c.beginPath(); c.arc(R, R, R * 0.6, 0, 7); c.fill(); // inner (hat sits here)
  });
  // raised sidewall lettering on a ring (generic markings, no brand names)
  const sideMap = canvasTex(1024, 1024, (c, w) => {
    const R = w / 2;
    c.clearRect(0, 0, w, w);
    const arcText = (txt, r, a0, size) => {
      c.font = `italic 900 ${size}px "Arial Black", Arial, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      let a = a0;
      const total = c.measureText(txt).width / r;
      a -= total / 2;
      for (const ch of txt) {
        const cw = c.measureText(ch).width / r;
        c.save(); c.translate(R + Math.cos(a + cw / 2) * r, R + Math.sin(a + cw / 2) * r); c.rotate(a + cw / 2 + Math.PI / 2);
        c.fillText(ch, 0, 0); c.restore(); a += cw;
      }
    };
    c.fillStyle = 'rgba(205,205,205,1)';
    arcText('PURSUIT  CUP  R', R * 0.86, -Math.PI / 2, 52);
    arcText('PURSUIT  CUP  R', R * 0.86, Math.PI / 2, 52);
    c.fillStyle = 'rgba(160,160,160,1)';
    arcText('RADIAL  ·  TUBELESS  ·  ZR19  ·  98Y', R * 0.86, 0, 26);
    arcText('ZR  ·  DOT  ·  TREADWEAR 180', R * 0.86, Math.PI, 26);
    // checkered race marks either side of the name
    for (const base of [-Math.PI / 2, Math.PI / 2]) for (const sgn of [-1, 1]) {
      for (let q = 0; q < 4; q++) for (let r2 = 0; r2 < 2; r2++) {
        if ((q + r2) % 2) continue;
        const a = base + sgn * (0.56 + q * 0.028), rr = R * (0.83 + r2 * 0.055);
        c.save(); c.translate(R + Math.cos(a) * rr, R + Math.sin(a) * rr); c.rotate(a + Math.PI / 2);
        c.fillRect(-12, -12, 24, 24); c.restore();
      }
    }
  });
  WM = {
    tyre: new THREE.MeshStandardMaterial({ color: 0x121213, roughness: 0.86 }),
    sidewall: new THREE.MeshStandardMaterial({ map: sideMap, transparent: true, color: 0x5a5a5c, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }),
    spoke: carbon(1.5, 4), barrel: carbon(10, 1), lip: carbon(24, 1),
    disc: new THREE.MeshStandardMaterial({ map: discMap, roughness: 0.7, metalness: 0.25 }),
    discEdge: new THREE.MeshStandardMaterial({ color: 0x3c3d40, roughness: 0.8, metalness: 0.2 }),
    alloy: new THREE.MeshStandardMaterial({ color: 0xc9c9cc, roughness: 0.28, metalness: 1 }),
    capMetal: new THREE.MeshPhysicalMaterial({ color: 0xd8d6d0, roughness: 0.18, metalness: 1, clearcoat: 0.6 }),
    ring: new THREE.MeshPhysicalMaterial({ color: 0x0d0e10, roughness: 0.35, metalness: 0.6, clearcoat: 1 }),
    caliper: new THREE.MeshPhysicalMaterial({ color: 0x0b0c0e, roughness: 0.4, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }),
    calText: new THREE.MeshBasicMaterial({ transparent: true, polygonOffset: true, polygonOffsetFactor: -2,
      map: canvasTex(512, 128, (c) => { c.font = '900 64px "Arial Black", Arial, sans-serif'; c.fillStyle = '#f2f2f2'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('NIGHTFANG', 256, 66, 490); }) }),
  };
  return WM;
}

// one dished spoke: rounded (superellipse) cross-section, hub → rim
function spokeGeometry(r0, r1, z0, z1) {
  const NT = 28, NS = 18, pos = [], uv = [], idx = [];
  for (let i = 0; i <= NT; i++) {
    const t = i / NT, r = r0 + (r1 - r0) * t;
    const hw = 0.027 + 0.006 * t + 0.014 * Math.pow(t, 6);          // flares where it meets the rim
    const th = 0.02 - 0.004 * t;                                     // depth of the section
    const zc = z0 + (z1 - z0) * (1 - Math.cos(t * Math.PI * 0.5));    // concave dish
    const sweep = 0.06 * t * t;                                       // slight trailing sweep
    for (let j = 0; j <= NS; j++) {
      const a = (j / NS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const e = 0.55, sx = Math.sign(ca) * Math.pow(Math.abs(ca), e), sy = Math.sign(sa) * Math.pow(Math.abs(sa), e);
      const lat = sx * hw, dep = sy > 0 ? sy * th : sy * th * 0.6;
      pos.push(r * Math.cos(sweep) - lat * Math.sin(sweep), r * Math.sin(sweep) + lat * Math.cos(sweep), zc + dep);
      uv.push(j / NS, t);
    }
  }
  for (let i = 0; i < NT; i++) for (let j = 0; j < NS; j++) {
    const a = i * (NS + 1) + j, b = a + NS + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function makeWheel(w, _mats, side) {
  const M = wheelMats();
  const g = new THREE.Group();
  const { R, rim } = w, W = w.w, face = W / 2;
  // tyre
  const prof = [];
  const sh = 0.035;
  prof.push(new THREE.Vector2(rim - 0.01, -W / 2 + 0.02));
  prof.push(new THREE.Vector2(rim + 0.01, -W / 2));
  prof.push(new THREE.Vector2(R - sh, -W / 2 - 0.004));
  for (let k = 0; k <= 6; k++) { const a = -Math.PI / 2 + (k / 6) * (Math.PI / 2); prof.push(new THREE.Vector2(R - sh + Math.cos(a) * sh, -W / 2 + sh + Math.sin(a) * sh)); }
  for (let k = 0; k <= 6; k++) { const a = (k / 6) * (Math.PI / 2); prof.push(new THREE.Vector2(R - sh + Math.cos(a) * sh, W / 2 - sh + Math.sin(a) * sh)); }
  prof.push(new THREE.Vector2(R - sh, W / 2 + 0.004));
  prof.push(new THREE.Vector2(rim + 0.01, W / 2));
  prof.push(new THREE.Vector2(rim - 0.01, W / 2 - 0.02));
  const tyreGeo = new THREE.LatheGeometry(prof, 120);
  tyreGeo.rotateX(Math.PI / 2);
  const tyre = new THREE.Mesh(tyreGeo, M.tyre); tyre.castShadow = true; g.add(tyre);
  // sidewall lettering ring (planar UVs: the canvas is drawn in polar layout)
  const ringR0 = rim + 0.012, ringR1 = R - sh * 0.6;
  const swGeo = new THREE.RingGeometry(ringR0, ringR1, 128, 1);
  const uvA = swGeo.attributes.uv, pA = swGeo.attributes.position;
  for (let i = 0; i < uvA.count; i++) uvA.setXY(i, 0.5 + pA.getX(i) / (2 * ringR1), 0.5 + pA.getY(i) / (2 * ringR1));
  const sw = new THREE.Mesh(swGeo, M.sidewall); sw.position.z = W / 2 + 0.0045; g.add(sw);

  // carbon barrel, outer lip
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rim - 0.005, rim - 0.005, W - 0.03, 72, 1, true), M.barrel);
  barrel.rotation.x = Math.PI / 2; g.add(barrel);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rim - 0.002, 0.012, 14, 120), M.lip);
  lip.position.z = face - 0.012; g.add(lip);

  // drilled carbon-ceramic disc + five floating-disc bobbins
  const dz = face - 0.13;
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(w.disc, w.disc, 0.034, 72, 1, false), [M.discEdge, M.disc, M.disc]);
  disc.rotation.x = Math.PI / 2; disc.rotation.y = 0.3; disc.position.z = dz; g.add(disc);
  const hat = new THREE.Shape();
  for (let k = 0; k <= 60; k++) { // five-lobed alloy bell
    const a = (k / 60) * Math.PI * 2, rr = w.disc * (0.5 + 0.12 * Math.max(0, Math.cos(5 * a)) ** 3);
    k ? hat.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : hat.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  hat.holes.push(new THREE.Path().absarc(0, 0, 0.055, 0, Math.PI * 2, true));
  const hatM = new THREE.Mesh(new THREE.ExtrudeGeometry(hat, { depth: 0.012, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, curveSegments: 4 }), M.alloy);
  hatM.position.z = dz + 0.018; g.add(hatM);
  const boltGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.012, 6);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    for (const rr of [w.disc * 0.6]) {
      const b = new THREE.Mesh(boltGeo, M.alloy); b.rotation.x = Math.PI / 2;
      b.position.set(Math.cos(a) * rr, Math.sin(a) * rr, dz + 0.036); g.add(b);
    }
  }
  // monoblock caliper: curved body following the disc + name in white
  const cal = new THREE.Group();
  const ca0 = 2.0, span = 0.75, cr = w.disc - 0.03;
  const calShape = new THREE.Shape();
  calShape.absarc(0, 0, cr + 0.05, ca0 - span / 2, ca0 + span / 2, false);
  calShape.absarc(0, 0, cr - 0.045, ca0 + span / 2, ca0 - span / 2, true);
  const calGeo = new THREE.ExtrudeGeometry(calShape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 24 });
  const calM = new THREE.Mesh(calGeo, M.caliper); calM.position.z = dz - 0.012; cal.add(calM);
  const lbl = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.036), M.calText);
  lbl.position.set(Math.cos(ca0) * cr, Math.sin(ca0) * cr, dz + 0.051); lbl.rotation.z = ca0 - Math.PI / 2;
  cal.add(lbl);
  g.add(cal);

  // five dished carbon spokes
  const spGeo = spokeGeometry(0.05, rim - 0.004, face - 0.035, face - 0.075);
  const spokes = new THREE.Group();
  for (let k = 0; k < 5; k++) {
    const m = new THREE.Mesh(spGeo, M.spoke);
    m.rotation.z = (k * Math.PI * 2) / 5 + Math.PI / 2;
    m.castShadow = true; spokes.add(m);
  }
  // hub boss
  const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.07, 0.04, 40), M.spoke);
  boss.rotation.x = Math.PI / 2; boss.position.z = face - 0.045; spokes.add(boss);
  // serrated centre-lock ring + brushed cap
  const ring = new THREE.Shape();
  for (let k = 0; k <= 144; k++) {
    const a = (k / 144) * Math.PI * 2, rr = 0.05 + 0.006 * (Math.cos(16 * a) > 0.3 ? 1 : 0);
    k ? ring.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ring.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ring.holes.push(new THREE.Path().absarc(0, 0, 0.034, 0, Math.PI * 2, true));
  const ringM = new THREE.Mesh(new THREE.ExtrudeGeometry(ring, { depth: 0.016, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, curveSegments: 2 }), M.ring);
  ringM.position.z = face - 0.03; spokes.add(ringM);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.035, 0.02, 48), M.capMetal);
  cap.rotation.x = Math.PI / 2; cap.position.z = face - 0.016; spokes.add(cap);
  g.add(spokes);

  g.position.set(w.x, w.y, side * w.z);
  if (side < 0) g.rotation.y = Math.PI;
  g.userData.spin = [tyre, sw, barrel, lip, disc, hatM, spokes]; // parts that rotate when rolling
  Object.assign(g.userData, { caliper: cal, radius: R, front: w.x > 0, side }); // used by car.js to roll and steer
  return g;
}

/* ------------------------------ assembly ------------------------------ */
export function buildCar(opts = {}) {
  const car = new THREE.Group();
  const bodyParts = buildBody(opts);
  car.add(bodyParts.group);
  car.updateMatrixWorld(true);

  const accent = new THREE.MeshPhysicalMaterial({ color: opts.accent ?? '#d0101a', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 });
  const carbonTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    for (let y = 0; y < 64; y += 4) for (let x = 0; x < 64; x += 4) {
      c.fillStyle = ((((x >> 2) + (y >> 2)) & 3) < 2) ? '#3a3b40' : '#202124';
      c.fillRect(x, y, 4, 4);
    }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6);
    t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const carbon = new THREE.MeshPhysicalMaterial({ color: 0x4a4a4a, map: carbonTex, roughness: 0.4, metalness: 0.1, clearcoat: 0.5, clearcoatRoughness: 0.08 });
  const mats = {
    tyre: new THREE.MeshStandardMaterial({ color: 0x111112, roughness: 0.88 }),
    rim: new THREE.MeshPhysicalMaterial({ color: 0x2a2b2e, roughness: 0.3, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 }),
    rimInner: new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide }),
    disc: new THREE.MeshStandardMaterial({ color: 0x5a5a5e, roughness: 0.45, metalness: 0.9 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.15, metalness: 1 }),
    accent,
  };
  const black = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.6 });
  const glassMirror = new THREE.MeshStandardMaterial({ color: 0x8090a0, roughness: 0.02, metalness: 1 });
  const titanium = new THREE.MeshPhysicalMaterial({
    color: 0x8a90e8, metalness: 1, roughness: 0.2, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [300, 700],
  });

  const wheels = [];
  for (const w of WHEELS) for (const side of [1, -1]) { const m = makeWheel(w, mats, side); car.add(m); wheels.push(m); }

  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; car.add(m); return m;
  };

  // raycast helpers onto the body
  // The body mesh is dense and the builder casts thousands of rays (the wheel arches
  // alone cast ~3 000), so testing every triangle took over 30 s per car. The
  // triangles are binned once into a grid of small chunks; a ray only tests the chunk
  // under it. Same hits as casting against the whole body.
  const ray = new THREE.Raycaster();
  const bodyInv = new THREE.Matrix4().copy(bodyParts.body.matrixWorld).invert();
  const chunker = (ax, bx, cell) => {
    const src = bodyParts.body, g = src.geometry, pos = g.attributes.position, uv = g.attributes.uv, index = g.index;
    const n = index ? index.count : pos.count, vid = (i) => (index ? index.getX(i) : i);
    const bins = new Map();
    for (let t = 0; t < n; t += 3) {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (let k = 0; k < 3; k++) {
        const v = vid(t + k), a = pos.getComponent(v, ax), b = pos.getComponent(v, bx);
        if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
      }
      for (let i = Math.floor(a0 / cell); i <= Math.floor(a1 / cell); i++)
        for (let j = Math.floor(b0 / cell); j <= Math.floor(b1 / cell); j++) {
          const key = i * 100003 + j; let list = bins.get(key);
          if (!list) bins.set(key, (list = [])); list.push(t);
        }
    }
    const meshes = new Map(), v3 = new THREE.Vector3();
    return (x, y, z) => {
      v3.set(x, y, z).applyMatrix4(bodyInv);
      const key = Math.floor(v3.getComponent(ax) / cell) * 100003 + Math.floor(v3.getComponent(bx) / cell);
      if (meshes.has(key)) return meshes.get(key);
      const list = bins.get(key);
      let m = null;
      if (list) {
        const P = new Float32Array(list.length * 9), U = uv ? new Float32Array(list.length * 6) : null;
        list.forEach((t, i) => {
          for (let k = 0; k < 3; k++) {
            const v = vid(t + k), o = i * 3 + k;
            P[o * 3] = pos.getX(v); P[o * 3 + 1] = pos.getY(v); P[o * 3 + 2] = pos.getZ(v);
            if (U) { U[o * 2] = uv.getX(v); U[o * 2 + 1] = uv.getY(v); }
          }
        });
        const cg = new THREE.BufferGeometry();
        cg.setAttribute('position', new THREE.BufferAttribute(P, 3));
        if (U) cg.setAttribute('uv', new THREE.BufferAttribute(U, 2));
        m = new THREE.Mesh(cg, src.material);
        m.matrixAutoUpdate = false; m.matrixWorld.copy(src.matrixWorld);
      }
      meshes.set(key, m);
      return m;
    };
  };
  const sideChunk = chunker(0, 1, 0.08), topChunk = chunker(0, 2, 0.08);
  const hitSide = (x, y, side) => {
    const m = sideChunk(x, y, 0); if (!m) return undefined;
    ray.set(new THREE.Vector3(x, y, side * 3), new THREE.Vector3(0, 0, -side));
    return ray.intersectObject(m)[0];
  };
  const hitTop = (x, z) => {
    const m = topChunk(x, 0, z); if (!m) return undefined;
    ray.set(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0));
    return ray.intersectObject(m)[0];
  };

  // front splitter
  const spl = new THREE.Shape();
  spl.moveTo(1.85, -0.9); spl.lineTo(2.16, -0.92); spl.quadraticCurveTo(2.25, -0.9, 2.255, -0.75);
  spl.quadraticCurveTo(2.27, 0, 2.255, 0.75); spl.quadraticCurveTo(2.25, 0.9, 2.16, 0.92); spl.lineTo(1.85, 0.9); spl.closePath();
  const splGeo = new THREE.ExtrudeGeometry(spl, { depth: 0.022, bevelEnabled: false });
  splGeo.rotateX(Math.PI / 2);
  add(splGeo, carbon, 0, 0.1, 0);
  for (const sd of [1, -1]) {
    add(new THREE.BoxGeometry(0.2, 0.06, 0.012), accent, 2.14, 0.125, sd * 0.89);
    // canards
    add(new THREE.BoxGeometry(0.16, 0.012, 0.14), carbon, 2.08, 0.24, sd * 0.87, sd * 0.25, 0, 0.18);
    add(new THREE.BoxGeometry(0.13, 0.012, 0.12), carbon, 2.02, 0.31, sd * 0.86, sd * 0.25, 0, 0.2);
    add(new THREE.BoxGeometry(0.05, 0.03, 0.01), accent, 2.02, 0.25, sd * 0.945);
  }

  // ---- parts fitted onto the curved end shells ----
  // Shapes are drawn in the (z, y) plane; every vertex is projected onto the
  // shell, then pushed `proud` outward (front face) or `depth` inward (back).
  const surfCache = SURF_CACHE;
  const surfX = (which, z, y) => {
    const key = `${which}${z.toFixed(4)},${y.toFixed(4)}`;
    if (surfCache.has(key)) return surfCache.get(key);
    const dir = which === 'rear' ? -1 : 1;
    ray.set(new THREE.Vector3(dir * 5, y, z), new THREE.Vector3(-dir, 0, 0));
    const h = ray.intersectObject(which === 'rear' ? bodyParts.rearSurf : bodyParts.frontSurf)[0];
    const x = h ? h.point.x : dir < 0 ? -2.21 : 2.25;
    surfCache.set(key, x);
    return x;
  };
  const toShape = (pts, holes = []) => {
    const sh = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
    for (const h of holes) sh.holes.push(new THREE.Path(h.map(([a, b]) => new THREE.Vector2(a, b))));
    return sh;
  };
  const fit = (which, shape, proud, depth, mat, uvRect = null) => {
    const dir = which === 'rear' ? -1 : 1;
    const solid = depth !== null;
    const geo = solid ? new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 6 }) : new THREE.ShapeGeometry(shape, 6);
    const pa = geo.attributes.position, ua = geo.attributes.uv;
    for (let i = 0; i < pa.count; i++) {
      const X = pa.getX(i), Y = pa.getY(i), t = solid ? pa.getZ(i) : 0;
      pa.setXYZ(i, surfX(which, X, Y) + dir * (proud - t * (proud + (depth ?? 0))), Y, X);
      if (uvRect) ua.setXY(i, (X - uvRect[0]) / uvRect[2], (Y - uvRect[1]) / uvRect[3]);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; car.add(m);
    return m;
  };
  accent.side = THREE.DoubleSide; black.side = THREE.DoubleSide; titanium.side = THREE.DoubleSide;

  // honeycomb mesh (see-through cut-outs over a dark back panel)
  const honeyTex = (() => {
    const a = 64, W = Math.sqrt(3) * a, H = 3 * a;
    const cv = document.createElement('canvas'); cv.width = Math.round(W); cv.height = Math.round(H);
    const c = cv.getContext('2d');
    c.strokeStyle = '#fff'; c.lineWidth = a * 0.3;
    for (const [hx, hy] of [[0, 0], [W, 0], [W / 2, 1.5 * a], [-W / 2, 1.5 * a], [1.5 * W, 1.5 * a], [0, 3 * a], [W, 3 * a]]) {
      c.beginPath();
      for (let k = 0; k <= 6; k++) { const an = Math.PI / 6 + (k * Math.PI) / 3; c.lineTo(hx + Math.cos(an) * a, hy + Math.sin(an) * a); }
      c.stroke();
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const am = 0.017; t.repeat.set(1 / (Math.sqrt(3) * am), 1 / (3 * am));
    return t;
  })();
  const honeyMat = new THREE.MeshStandardMaterial({ color: 0x6a6b72, map: honeyTex, alphaTest: 0.5, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide });

  // tail-lamp face: dark lamp with a lit ring and three LED bars
  const lampCv = [0, 1].map(() => { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 136; return cv; });
  [['#160204', '#ff2a1a', '#a6a6ac'], ['#000000', '#ff1408', '#3a0606']].forEach(([bg, ring, bar], n) => {
    const c = lampCv[n].getContext('2d');
    c.fillStyle = bg; c.fillRect(0, 0, 512, 136);
    c.strokeStyle = ring; c.lineWidth = 16; c.beginPath(); c.roundRect(22, 22, 468, 92, 46); c.stroke();
    c.fillStyle = bar; for (let i = -1; i <= 1; i++) { c.beginPath(); c.roundRect(110, 62 + i * 22, 292, 10, 5); c.fill(); }
  });
  const lampTex = lampCv.map((cv) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; });
  const lampMat = new THREE.MeshStandardMaterial({ map: lampTex[0], emissiveMap: lampTex[1], emissive: 0xffffff, emissiveIntensity: 3, roughness: 0.3, side: THREE.DoubleSide });
  const lampMats = { [-1]: lampMat, 1: lampMat.clone() }; // per side, so they can flash alternately
  const lensMat = new THREE.MeshPhysicalMaterial({ color: 0x300404, transparent: true, opacity: 0.22, roughness: 0.02, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });

  // licence plate
  const plateCv = document.createElement('canvas'); plateCv.width = 512; plateCv.height = 160;
  const plateTex = new THREE.CanvasTexture(plateCv); plateTex.colorSpace = THREE.SRGBColorSpace; plateTex.anisotropy = 8;
  const drawPlate = (accentHex) => {
    const c = plateCv.getContext('2d');
    c.fillStyle = '#f4f4f2'; c.fillRect(0, 0, 512, 160);
    c.strokeStyle = '#111'; c.lineWidth = 6; c.strokeRect(8, 8, 496, 144);
    const txt = 'HOWDY 07';
    c.font = 'bold 112px "Arial Narrow", "Segoe UI", Arial, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'center';
    const tw = c.measureText(txt).width, sx = Math.min(1, 452 / tw);
    c.save(); c.translate(256, 84); c.scale(sx, 1);
    c.fillStyle = '#111'; c.fillText(txt, 0, 0);
    c.restore();
    plateTex.needsUpdate = true;
  };
  drawPlate(opts.accent ?? '#d0101a');
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35, side: THREE.DoubleSide });

  // REAR: octagonal grille, recessed behind a raised accent lip
  fit('rear', toShape(octPts(0.512, 0.41, 0.75, 0.091), [octPts(0.476, 0.448, 0.712, 0.078)]), 0.012, 0.02, accent);
  fit('rear', toShape(octPts(0.482, 0.442, 0.718, 0.08), [octPts(0.476, 0.448, 0.712, 0.078)]), 0.0, 0.075, black);
  fit('rear', toShape(octPts(0.478, 0.446, 0.714, 0.078)), -0.035, null, honeyMat, [0, 0, 1, 1]);
  fit('rear', toShape(octPts(0.48, 0.444, 0.716, 0.079)), -0.072, null, black);
  fit('rear', toShape(rrPts(0, 0.592, 0.24, 0.075, 0.008)), -0.022, null, plateMat, [-0.12, 0.5545, 0.24, 0.075]);
  // REAR: tail lamps sunk into housings behind accent surrounds
  for (const sx of [-1, 1]) {
    const cz = sx * 0.6, cy = 0.78;
    fit('rear', toShape(rrPts(cz, cy, 0.375, 0.14, 0.07), [rrPts(cz, cy, 0.29, 0.075, 0.0375)]), 0.015, 0.02, accent);
    fit('rear', toShape(rrPts(cz, cy, 0.3, 0.085, 0.042), [rrPts(cz, cy, 0.29, 0.075, 0.0375)]), 0.0, 0.05, black);
    fit('rear', toShape(rrPts(cz, cy, 0.292, 0.077, 0.038)), -0.04, null, lampMats[sx], [cz - 0.146, cy - 0.0385, 0.292, 0.077]);
    fit('rear', toShape(rrPts(cz, cy, 0.29, 0.075, 0.0375)), -0.006, null, lensMat);
  }
  // REAR: LED running lamps (the former reflector "pills"): gloss-black bezel,
  // dark reflector, six light-guide segments that sweep on, smoked lens.
  const drlMats = Array.from({ length: 6 }, () => new THREE.MeshStandardMaterial({
    color: 0x111318, emissive: 0xeaf4ff, emissiveIntensity: 0, roughness: 0.25, side: THREE.DoubleSide,
  }));
  const drlBack = new THREE.MeshStandardMaterial({ color: 0x0a0c12, emissive: 0x1e6bff, emissiveIntensity: 0, metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide });
  const drlLens = new THREE.MeshPhysicalMaterial({ color: 0x111111, transparent: true, opacity: 0.15, roughness: 0.03, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const bezelMat = new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.15, clearcoat: 1, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) {
    const cz = sx * 0.66, cy = 0.372;
    fit('rear', toShape(rrPts(cz, cy, 0.172, 0.058, 0.02), [rrPts(cz, cy, 0.144, 0.032, 0.012)]), 0.016, 0.02, bezelMat);
    fit('rear', toShape(rrPts(cz, cy, 0.146, 0.034, 0.013)), 0.004, null, drlBack);
    for (let i = 0; i < 6; i++) { // segment 0 is the inboard one
      const zc = cz - sx * (0.0575 - i * 0.023);
      fit('rear', toShape(rrPts(zc, cy, 0.019, 0.012, 0.005)), 0.008, 0.003, drlMats[i]);
    }
    fit('rear', toShape(rrPts(cz, cy, 0.144, 0.032, 0.012)), 0.012, null, drlLens);
  }
  // DRL glow: electric-blue halo over each lamp and blue light spilling onto the bumper
  const drlGlow = [];
  {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const c = cv.getContext('2d'), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.3, 'rgba(255,255,255,0.3)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    for (const sx of [-1, 1]) {
      const x = surfX('rear', sx * 0.66, 0.372) - 0.03;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(0x1e6bff).multiplyScalar(2.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      halo.scale.set(0.62, 0.22, 1); halo.position.set(x, 0.372, sx * 0.66); car.add(halo);
      const light = new THREE.PointLight(0x1e6bff, 0, 2.6, 2); light.position.set(x - 0.12, 0.37, sx * 0.66); car.add(light);
      drlGlow.push({ halo, light });
    }
  }
  const exhaustX = surfX('rear', 0, 0.335) - 0.05;
  // REAR: U-shaped titanium exhaust through the bumper notch
  const exOut = [[-0.15, 0.39], [0.15, 0.39], [0.1, 0.28], [-0.1, 0.28]];
  const exIn = [[-0.115, 0.372], [0.115, 0.372], [0.083, 0.298], [-0.083, 0.298]];
  fit('rear', toShape(exOut, [exIn]), 0.05, 0.1, titanium);
  fit('rear', toShape(exIn), -0.04, null, black);
  // REAR: diffuser strakes under the up-swept floor
  const fin = new THREE.Shape();
  fin.moveTo(-1.85, 0.1); fin.lineTo(-2.17, 0.105); fin.lineTo(-2.17, 0.215); fin.lineTo(-2.0, 0.15); fin.lineTo(-1.85, 0.115); fin.closePath();
  const finGeo = new THREE.ExtrudeGeometry(fin, { depth: 0.012, bevelEnabled: false });
  for (const fz of [-0.74, -0.58, -0.42, -0.26, 0.26, 0.42, 0.58, 0.74]) add(finGeo, carbon, 0, 0, fz - 0.006);

  // FRONT: two recessed honeycomb intakes with accent lips
  for (const sx of [-1, 1]) {
    const cz = sx * 0.32, cy = 0.21;
    fit('front', toShape(rrPts(cz, cy, 0.43, 0.125, 0.035), [rrPts(cz, cy, 0.37, 0.07, 0.02)]), 0.012, 0.02, accent);
    fit('front', toShape(rrPts(cz, cy, 0.376, 0.076, 0.022), [rrPts(cz, cy, 0.37, 0.07, 0.02)]), 0.0, 0.055, black);
    fit('front', toShape(rrPts(cz, cy, 0.372, 0.072, 0.02)), -0.025, null, honeyMat, [0, 0, 1, 1]);
    fit('front', toShape(rrPts(cz, cy, 0.375, 0.075, 0.02)), -0.052, null, black);
  }
  // FRONT: carbon centre nose between the intakes
  const beak = new THREE.Shape();
  beak.moveTo(2.1, 0.115); beak.lineTo(2.25, 0.115); beak.lineTo(2.255, 0.17); beak.lineTo(2.2, 0.3); beak.lineTo(2.1, 0.31); beak.closePath();
  const beakGeo = new THREE.ExtrudeGeometry(beak, { depth: 0.05, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
  add(beakGeo, carbon, 0, 0, -0.025);

  // rear wing
  const foil = new THREE.Shape();
  const chord = 0.33, thick = 0.12, camber = -0.06, aoa = -0.16, N = 30;
  const up = [], lo = [];
  for (let i = 0; i <= N; i++) {
    const xc = (1 - Math.cos((Math.PI * i) / N)) / 2;
    const yt = 5 * thick * (0.2969 * Math.sqrt(xc) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
    const yc = camber * 4 * xc * (1 - xc);
    up.push([-xc * chord, (yc + yt) * chord]); lo.push([-xc * chord, (yc - yt) * chord]);
  }
  const rot = ([X, Y]) => [X * Math.cos(aoa) - Y * Math.sin(aoa), X * Math.sin(aoa) + Y * Math.cos(aoa)];
  const pts = [...up.map(rot), ...lo.slice(1, -1).reverse().map(rot)];
  foil.moveTo(...pts[0]); pts.slice(1).forEach((p) => foil.lineTo(...p)); foil.closePath();
  const span = 1.9, WING_X = -1.89, WING_Y = 1.0;
  const wingLift = (z) => 0.07 * Math.pow(Math.min(1, Math.abs(z) / (span / 2)), 3);
  const foilGeo = new THREE.ExtrudeGeometry(foil, { depth: span, steps: 48, bevelEnabled: false, curveSegments: 1 });
  foilGeo.translate(0, 0, -span / 2);
  { // sweep the tips upward like the real swan wing
    const pa = foilGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) pa.setY(i, pa.getY(i) + wingLift(pa.getZ(i)));
    foilGeo.computeVertexNormals();
  }
  add(foilGeo, carbon, WING_X, WING_Y, 0);
  const ep = new THREE.Shape();
  ep.moveTo(0.02, -0.03); ep.lineTo(-0.28, -0.02); ep.quadraticCurveTo(-0.335, 0.01, -0.33, 0.05);
  ep.lineTo(-0.2, 0.05); ep.quadraticCurveTo(-0.08, 0.03, 0.02, -0.03);
  const epGeo = new THREE.ExtrudeGeometry(ep, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
  for (const sd of [1, -1]) add(epGeo, accent, WING_X, WING_Y + wingLift(span / 2), sd * (span / 2) - 0.006);
  // swan-neck pylons
  const root = hitTop(-1.0, 0.18);
  const ry = root ? root.point.y - 0.03 : 1.0;
  const P0 = [-1.0, ry], P1 = [-1.75, 1.175], P2 = [-2.0, 1.04];
  const pyl = new THREE.Shape();
  const top = [], bot = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, it = 1 - t;
    const p = [it * it * P0[0] + 2 * it * t * P1[0] + t * t * P2[0], it * it * P0[1] + 2 * it * t * P1[1] + t * t * P2[1]];
    const d = [2 * it * (P1[0] - P0[0]) + 2 * t * (P2[0] - P1[0]), 2 * it * (P1[1] - P0[1]) + 2 * t * (P2[1] - P1[1])];
    const l = Math.hypot(d[0], d[1]); const n = [-d[1] / l, d[0] / l];
    const hw = (0.11 - 0.06 * t) / 2;
    top.push([p[0] + n[0] * hw, p[1] + n[1] * hw]); bot.push([p[0] - n[0] * hw, p[1] - n[1] * hw]);
  }
  pyl.moveTo(...top[0]); top.slice(1).forEach((p) => pyl.lineTo(...p)); bot.reverse().forEach((p) => pyl.lineTo(...p)); pyl.closePath();
  const pylGeo = new THREE.ExtrudeGeometry(pyl, { depth: 0.024, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2 });
  for (const sd of [1, -1]) add(pylGeo, carbon, 0, 0, sd * 0.2 - 0.012);

  // roof scoop
  const rh = hitTop(-0.2, 0);
  const roofY = rh ? rh.point.y : 1.13;
  add(new RoundedBoxGeometry(0.34, 0.05, 0.24, 3, 0.02), carbon, -0.2, roofY - 0.004, 0, 0, 0, 0.04);
  add(new RoundedBoxGeometry(0.02, 0.03, 0.19, 2, 0.01), black, -0.032, roofY + 0.004, 0, 0, 0, 0.04);

  // mirrors
  for (const sd of [1, -1]) {
    add(new THREE.BoxGeometry(0.06, 0.025, 0.34), carbon, 0.52, 0.87, sd * 0.84, sd * -0.3, 0, 0).userData.mirror = true;
    const pod = add(new THREE.SphereGeometry(1, 32, 16), carbon, 0.5, 0.935, sd * 1.0);
    pod.userData.mirror = true;
    pod.scale.set(0.13, 0.055, 0.1);
    const mg = add(new THREE.CircleGeometry(1, 32), glassMirror, 0.384, 0.935, sd * 1.0, 0, -Math.PI / 2, 0);
    mg.userData.mirror = true;
    mg.scale.set(0.07, 0.048, 1);
  }

  // POLICE livery: decals projected onto the curved body (they wrap the surface)
  const policeCv = document.createElement('canvas'); policeCv.width = 1024; policeCv.height = 220;
  const policeTex = new THREE.CanvasTexture(policeCv); policeTex.colorSpace = THREE.SRGBColorSpace; policeTex.anisotropy = 8;
  // dark paint → white letters with an electric-blue edge; light paint → navy on white
  const drawPolice = (paintHex = opts.paint ?? '#f2f2f0') => {
    const col = new THREE.Color(paintHex), dark = col.r + col.g + col.b < 1.2;
    const c = policeCv.getContext('2d');
    c.clearRect(0, 0, 1024, 220);
    c.font = '900 170px "Arial Black", "Segoe UI Black", Arial, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round'; c.lineWidth = 22; c.strokeStyle = dark ? '#1e5bff' : '#ffffff'; c.strokeText('POLICE', 512, 116);
    c.fillStyle = dark ? '#f6f8ff' : '#0a2a8c'; c.fillText('POLICE', 512, 116);
    policeTex.needsUpdate = true;
  };
  drawPolice();
  const policeMat = new THREE.MeshPhysicalMaterial({
    map: policeTex, transparent: true, alphaTest: 0.02, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03,
    polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false,
  });
  const decal = (pos, rot, size) => {
    // the body shape is the same on every car, so a decal is projected once and copied after that
    const key = [pos.x, pos.y, pos.z, rot.x, rot.y, rot.z, size.x, size.y, size.z].map((v) => v.toFixed(4)).join();
    if (!DECAL_CACHE.has(key)) DECAL_CACHE.set(key, new DecalGeometry(bodyParts.body, pos, rot, size));
    const m = new THREE.Mesh(new THREE.BufferGeometry().copy(DECAL_CACHE.get(key)), policeMat);
    m.renderOrder = 2; car.add(m); return m;
  };
  const isPolice = opts.police !== false;   // police: false = a civilian car (no livery, no light bar)
  for (const sd of isPolice ? [1, -1] : []) {
    const h = hitSide(0.12, 0.6, sd);
    if (h) decal(h.point, new THREE.Euler(0, sd > 0 ? 0 : Math.PI, 0), new THREE.Vector3(1.05, 0.23, 0.35));
  }
  if (isPolice) { // across the nose, readable from the front
    const h = hitTop(1.62, 0);
    if (h) decal(h.point, new THREE.Euler(-Math.PI / 2, 0, Math.PI / 2, 'YXZ'), new THREE.Vector3(0.62, 0.135, 0.4));
  }

  // WHEEL ARCHES: the body grid can only approximate the arch circle (it steps
  // where the grid rows cross it), so each arch gets a true-circle rolled fender
  // lip, painted with the body's own texture, and a wheelhouse liner behind it.
  {
    const bodyMat = bodyParts.materials[0];
    const linerMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.92, side: THREE.DoubleSide });
    // lip cross-section: [radial offset from the arch, offset out of the surface]
    const PROF = [[0.058, -0.005], [0.046, 0.0], [0.034, 0.0035], [0.023, 0.0055], [0.013, 0.0062], [0.005, 0.0052],
      [0.0005, 0.002], [-0.003, -0.004], [-0.005, -0.014], [-0.006, -0.03], [-0.006, -0.06]];
    const RA = 0.037, RB = 0.058; // sample the untouched body just outside the snapped band, extrapolate inward
    for (const w of WHEELS) for (const sd of [1, -1]) {
      const samp = [];
      for (let deg = -60; deg <= 240; deg += 0.75) {
        const th = (deg * Math.PI) / 180, cx = Math.cos(th), cy = Math.sin(th);
        const ya = w.y + cy * (w.arch + RA), yb = w.y + cy * (w.arch + RB);
        const ha = ya > 0.07 ? hitSide(w.x + cx * (w.arch + RA), ya, sd) : null;
        const hb = yb > 0.07 ? hitSide(w.x + cx * (w.arch + RB), yb, sd) : null;
        const good = (h) => h && Math.abs(h.point.z) > w.well + 0.08 && Math.abs(h.face.normal.z) > 0.2;
        samp.push(good(ha) && good(hb) ? { cx, cy, za: ha.point.z, zb: hb.point.z, uv: hb.uv.clone() } : null);
      }
      // split into continuous runs, smooth the sampled surface depth
      const runs = []; let cur = [];
      for (const q of samp) { if (q) cur.push(q); else { if (cur.length > 4) runs.push(cur); cur = []; } }
      if (cur.length > 4) runs.push(cur);
      if (0) (globalThis.__arch ||= []).push({ wx: w.x, sd, runs: runs.map((r) => [Math.round(Math.atan2(r[0].cy, r[0].cx) * 57.3), Math.round(Math.atan2(r[r.length - 1].cy, r[r.length - 1].cx) * 57.3), r.length]), miss: samp.map((q, i) => q ? '' : i * 0.75 - 60).filter((v) => v !== '').length });
      for (const run of runs) {
        const sm = (key) => run.map((_, i) => { let a = 0, n = 0; for (let k = -4; k <= 4; k++) { const q = run[i + k]; if (q) { a += q[key]; n++; } } return a / n; });
        const zA = sm('za'), zB = sm('zb');
        const zAt = (i, r) => zA[i] + (Math.max(0, r) - RA) * (zB[i] - zA[i]) / (RB - RA); // surface depth at radial offset r
        const zs = run.map((_, i) => zAt(i, 0));
        const N = run.length, M = PROF.length;
        const P = new Float32Array(N * M * 3), UV = new Float32Array(N * M * 2), C = new Float32Array(N * M * 3).fill(1);
        const LP = new Float32Array(N * 2 * 3);
        run.forEach((q, i) => {
          PROF.forEach(([dr, dz], k) => {
            const o = (i * M + k);
            P[o * 3] = w.x + q.cx * (w.arch + dr); P[o * 3 + 1] = w.y + q.cy * (w.arch + dr); P[o * 3 + 2] = zAt(i, dr) + sd * dz;
            UV[o * 2] = q.uv.x; UV[o * 2 + 1] = q.uv.y;
          });
          const rl = w.arch - 0.006;
          for (const [k, zz] of [[0, zs[i] - sd * 0.06], [1, sd * (w.well - 0.005)]]) {
            const o = i * 2 + k;
            LP[o * 3] = w.x + q.cx * rl; LP[o * 3 + 1] = w.y + q.cy * rl; LP[o * 3 + 2] = zz;
          }
        });
        const idx = [], lidx = [];
        for (let i = 0; i < N - 1; i++) {
          for (let k = 0; k < M - 1; k++) {
            const a0 = i * M + k, b0 = (i + 1) * M + k;
            if (sd > 0) idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1); else idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1);
          }
          lidx.push(i * 2, (i + 1) * 2, i * 2 + 1, (i + 1) * 2, (i + 1) * 2 + 1, i * 2 + 1);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(P, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
        g.setAttribute('color', new THREE.BufferAttribute(C, 3));
        g.setIndex(idx); g.computeVertexNormals();
        const lip = new THREE.Mesh(g, bodyMat); lip.castShadow = true; car.add(lip);
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.BufferAttribute(LP, 3)); lg.setIndex(lidx); lg.computeVertexNormals();
        car.add(new THREE.Mesh(lg, linerMat));
      }
    }
  }

  // POLICE LIGHT BAR on the front of the roof: clear lens over blue (left) and
  // red (right) LED modules, a lit POLICE panel in the middle, two strobing lights.
  const beacon = { on: false, t: 0, mods: [], lights: [] };
  {
    const bar = new THREE.Group();
    const h = hitTop(0.2, 0);
    const by = (h ? h.point.y : 1.07);
    bar.position.set(0.2, by, 0);
    const ledTex = canvasTex(256, 64, (c, w, hh) => {
      c.fillStyle = '#101012'; c.fillRect(0, 0, w, hh);
      for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) {
        const g = c.createRadialGradient(8 + i * 16, 8 + j * 16, 0, 8 + i * 16, 8 + j * 16, 7);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#d8d8d8'); g.addColorStop(1, '#202022');
        c.fillStyle = g; c.beginPath(); c.arc(8 + i * 16, 8 + j * 16, 6, 0, 7); c.fill();
      }
    });
    const blk = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.5, metalness: 0.4 });
    const chromeTrim = new THREE.MeshStandardMaterial({ color: 0xd0d0d4, roughness: 0.2, metalness: 1 });
    const base = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.022, 0.96, 3, 0.008), blk); base.position.y = 0.03; bar.add(base);
    const trim = new THREE.Mesh(new RoundedBoxGeometry(0.152, 0.006, 0.962, 2, 0.003), chromeTrim); trim.position.y = 0.043; bar.add(trim);
    for (const z of [-0.36, 0.36]) {
      const foot = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.03, 0.05, 2, 0.008), blk); foot.position.set(0, 0.012, z); bar.add(foot);
    }
    const mods = [[-0.38, 0x1a5cff], [-0.2, 0x1a5cff], [0.2, 0xff1a1a], [0.38, 0xff1a1a]];
    for (const [z, col] of mods) {
      const m = new THREE.MeshStandardMaterial({ color: 0x222226, map: ledTex, emissive: col, emissiveMap: ledTex, emissiveIntensity: 0, roughness: 0.3 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.165), m); mesh.position.set(0, 0.068, z); bar.add(mesh);
      beacon.mods.push({ m, z, blue: col === 0x1a5cff });
    }
    const panelTex = canvasTex(512, 128, (c, w, hh) => {
      c.fillStyle = '#f4f4f4'; c.fillRect(0, 0, w, hh);
      c.font = '900 88px "Arial Black", Arial, sans-serif'; c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('POLICE', w / 2, hh / 2 + 4);
    });
    panelTex.rotation = 0;
    const panelMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: panelTex, emissive: 0xffffff, emissiveMap: panelTex, emissiveIntensity: 0.35, roughness: 0.4 });
    // panel faces forward and back; the text runs along z
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.045, 0.22), [blk, blk, blk, blk, blk, blk]); panel.position.y = 0.068; bar.add(panel);
    for (const sx of [1, -1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.04), panelMat);
      p.position.set(sx * 0.0565, 0.068, 0); p.rotation.y = sx * Math.PI / 2; bar.add(p);
    }
    const lens = new THREE.Mesh(new RoundedBoxGeometry(0.135, 0.062, 0.95, 4, 0.025),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, roughness: 0.02, clearcoat: 1, depthWrite: false }));
    lens.position.y = 0.072; bar.add(lens);
    // strobes: lights sit just above the lens so they wash the roof, the body
    // and the road around the car, plus soft glow halos over each module
    for (const [z, col] of [[-0.3, 0x2a62ff], [0.3, 0xff2020]]) {
      const l = new THREE.PointLight(col, 0, 18, 1.25); l.position.set(0, 0.2, z); bar.add(l); beacon.lights.push(l);
    }
    const haloTex = canvasTex(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,255,255,0.75)');
      g.addColorStop(0.4, 'rgba(255,255,255,0.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    });
    for (const md of beacon.mods) {
      const c = md.blue ? new THREE.Color(0.25, 0.5, 3.0) : new THREE.Color(3.0, 0.22, 0.18);
      const sm = new THREE.SpriteMaterial({ map: haloTex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
      const sp = new THREE.Sprite(sm); sp.position.set(0, 0.075, md.z); sp.scale.set(0.9, 0.55, 1);
      bar.add(sp); md.halo = sp;
    }
    bar.traverse((o) => { if (o.isMesh) { o.userData.noMeasure = true; o.castShadow = true; } });
    bar.visible = isPolice;
    car.add(bar);
  }
  // ---- light-bar patterns ----
  // Modules left to right: 0 blue outer, 1 blue inner, 2 red inner, 3 red outer.
  // Each pattern returns the brightness (0..1) of the four modules at time t.
  const flashes = (T, starts, len) => starts.some((t0) => T > t0 && T < t0 + len);
  const PATTERNS = {
    off: () => [0, 0, 0, 0],
    // parked / patrolling: steady low glow, nothing flashes
    cruise: () => [0.18, 0.18, 0.18, 0.18],
    // blue double-burst, red double-burst, outer/inner pairs take turns
    quad: (t) => {
      const T = t % 0.9, alt = Math.floor(t / 1.8) % 2 === 0;
      const b = flashes(T, [0, 0.12], 0.07), r = flashes(T, [0.45, 0.57], 0.07), both = T % 0.45 < 0.07;
      return [0, 1, 2, 3].map((i) => {
        const outer = i === 0 || i === 3, on = (i < 2 ? b : r) && (outer === alt || both);
        return on ? 1 : 0;
      });
    },
    // whole blue side, then whole red side, with a short dark gap
    alternate: (t) => { const T = t % 0.6; const b = T < 0.26, r = T > 0.3 && T < 0.56; return [b, b, r, r].map(Number); },
    // a light chasing left -> right -> left across the bar
    sweep: (t) => { const seq = [0, 1, 2, 3, 2, 1], k = seq[Math.floor(t / 0.075) % seq.length]; return [0, 1, 2, 3].map((i) => (i === k ? 1 : Math.abs(i - k) === 1 ? 0.15 : 0)); },
    // very fast triple strobes, side to side
    strobe: (t) => { const T = t % 0.36; const b = flashes(T, [0, 0.05, 0.1], 0.028), r = flashes(T, [0.18, 0.23, 0.28], 0.028); return [b, b, r, r].map(Number); },
  };
  const FLASHING = new Set(['quad', 'alternate', 'sweep', 'strobe']);
  beacon.mode = 'off'; beacon.wigwag = 'auto';
  function beaconUpdate(dt) {
    beacon.t = beacon.freeze ?? beacon.t + dt;   // freeze: debug/photo hold
    const lv = PATTERNS[beacon.mode](beacon.t);
    const lit = beacon.mode !== 'off';
    beacon.mods.forEach((md, i) => {
      const v = lv[i];
      md.m.emissiveIntensity = lit ? 0.3 + 17.7 * v : 0;
      md.halo.material.opacity = v > 0.5 ? v : 0;
      md.halo.scale.set(0.9 + 0.2 * v, 0.5 + 0.1 * v, 1);
    });
    // the two strobe lights wash the car and road in the colour of their side
    beacon.lights[0].intensity = 55 * (beacon.mode === 'cruise' ? 0.05 : Math.max(lv[0], lv[1]));
    beacon.lights[1].intensity = 55 * (beacon.mode === 'cruise' ? 0.05 : Math.max(lv[2], lv[3]));

    // wig-wag: headlights flash left / right, tail lamps flash opposite (double pulse each side)
    const wig = beacon.wigwag === 'auto' ? FLASHING.has(beacon.mode) : beacon.wigwag;
    if (wig) {
      const T = beacon.t % 0.5, left = T < 0.25, u = T % 0.25, pulse = u < 0.08 || (u > 0.12 && u < 0.2);
      const L = left && pulse ? 1 : 0, R = !left && pulse ? 1 : 0;
      const base = lightsOn ? 0.15 : 0;  // the dark side dips instead of going black when lights are on
      applyLamps({ [-1]: Math.max(base, L), 1: Math.max(base, R) }, { [-1]: R ? 7 : 0.4, 1: L ? 7 : 0.4 });
      beacon.wigOn = true;
    } else if (beacon.wigOn) { beacon.wigOn = false; setLights(lightsOn); }
  }
  /** mode: 'off' | 'cruise' | 'quad' | 'alternate' | 'sweep' | 'strobe' (true = 'quad', false = 'off') */
  function setBeacons(mode, freezeAt) {
    if (mode === true) mode = 'quad'; if (!mode) mode = 'off';
    if (!PATTERNS[mode]) throw new Error(`unknown light-bar mode "${mode}"`);
    beacon.mode = mode; beacon.on = mode !== 'off'; beacon.t = 0; beacon.freeze = freezeAt;
  }
  /** Wig-wag headlights/tail lamps: true, false, or 'auto' (on with the flashing patterns). */
  function setWigWag(v) { beacon.wigwag = v; }
  const beaconModes = Object.keys(PATTERNS);

  // ---------- HEADLIGHT INTERNALS ----------
  // Point on the body skin for paint coords (x, s) on one side, plus its outward normal.
  const { NX, NR } = bodyParts.grid;
  const bpos = bodyParts.body.geometry.attributes.position;
  const skin = (x, sv, side) => {
    const fi = ((x - XMIN) / LEN) * (NX - 1), v = side > 0 ? sv / 16 : 1 - sv / 16, fj = v * NR;
    const at = (fi, fj) => {
      const i0 = Math.floor(fi), j0 = Math.floor(fj), ti = fi - i0, tj = fj - j0, P = new THREE.Vector3();
      for (const [di, dj, w] of [[0, 0, (1 - ti) * (1 - tj)], [1, 0, ti * (1 - tj)], [0, 1, (1 - ti) * tj], [1, 1, ti * tj]]) {
        const k = (i0 + di) * (NR + 1) + (j0 + dj);
        P.x += bpos.getX(k) * w; P.y += bpos.getY(k) * w; P.z += bpos.getZ(k) * w;
      }
      return P;
    };
    const p = at(fi, fj);
    const n = new THREE.Vector3().crossVectors(at(fi + 1, fj).sub(at(fi - 1, fj)), at(fi, fj + 1).sub(at(fi, fj - 1))).normalize();
    if (n.dot(new THREE.Vector3(0.6, 0.3, side * 0.7)) < 0) n.negate();
    return { p, n };
  };
  const headMats = [];
  {
    const chromeM = new THREE.MeshStandardMaterial({ color: 0xd8dde6, metalness: 1, roughness: 0.12 });
    const blackM = new THREE.MeshStandardMaterial({ color: 0x050608, metalness: 0.5, roughness: 0.35 });
    const reflM = new THREE.MeshStandardMaterial({ color: 0x9aa2b0, metalness: 1, roughness: 0.18, side: THREE.DoubleSide });
    // one set per side so the headlights can wig-wag (flash left / right alternately)
    const HM = {};
    for (const sd of [1, -1]) {
      // projector lens: clear-coated glass, crisp cool-white when lit (low bloom, sharp)
      const lensM = new THREE.MeshPhysicalMaterial({ color: 0x0b0e14, metalness: 0, roughness: 0.02, clearcoat: 1, clearcoatRoughness: 0.02,
        emissive: 0xb8d8ff, emissiveIntensity: 0, ior: 1.5, specularIntensity: 1 });
      // thin electric-blue halo ring around each projector
      const ringM = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x1e6bff, emissiveIntensity: 0 });
      // upper LED high-beam cubes
      const cubeM = new THREE.MeshStandardMaterial({ color: 0x111317, emissive: 0xf2f7ff, emissiveIntensity: 0, roughness: 0.2 });
      HM[sd] = { lensM, ringM, cubeM };
      headMats.push({ side: sd, on: (v) => { lensM.emissiveIntensity = 1.3 * v; ringM.emissiveIntensity = 9 * v; cubeM.emissiveIntensity = 5 * v; } });
    }

    const fwd = new THREE.Vector3(1, -0.03, 0).normalize();
    const place = (obj, p, n, axisMix, side, sink) => {
      // aim each module between the skin normal and straight ahead, sunk into the skin
      const ax = n.clone().multiplyScalar(1 - axisMix).add(fwd.clone().setZ(side * 0.06).multiplyScalar(axisMix)).normalize();
      obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ax);
      obj.position.copy(p).addScaledVector(n, -sink);
      obj.traverse((o) => { if (o.isMesh) { o.userData.noMeasure = true; o.castShadow = false; } });
      car.add(obj);
    };
    for (const side of [1, -1]) {
      const { lensM, ringM, cubeM } = HM[side];
      // twin projectors in their dark pockets (local +z = optical axis)
      for (const [px, ps, r] of [[2.06, 3.69, 0.044], [1.925, 3.9, 0.04]]) {
        const { p, n } = skin(px, ps, side);
        const g = new THREE.Group();
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.45, r * 1.15, 0.05, 32, 1, true), reflM);
        bowl.rotation.x = Math.PI / 2; bowl.position.z = -0.02; g.add(bowl);
        const back = new THREE.Mesh(new THREE.CircleGeometry(r * 1.15, 32), blackM); back.position.z = -0.045; g.add(back);
        const bezel = new THREE.Mesh(new THREE.TorusGeometry(r * 1.12, r * 0.16, 12, 40), chromeM); bezel.position.z = 0.002; g.add(bezel);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.38, r * 0.07, 8, 48), ringM); ring.position.z = 0.0; g.add(ring);
        const lens = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.42), lensM);
        lens.rotation.x = Math.PI / 2; lens.position.z = -r * 0.62; g.add(lens);
        place(g, p, n, 0.4, side, 0.004);
      }
      // upper rear of the lamp: three stepped LED high-beam cubes following the lens line
      for (const [cx, k] of [[1.835, 0], [1.775, 1], [1.72, 2]]) {
        const u1 = (cx - 1.68) / 0.56, { p, n } = skin(cx, 4.3 - 0.9 * u1, side);
        const g = new THREE.Group();
        const sz = 0.04 - k * 0.005;
        const pod = new THREE.Mesh(new RoundedBoxGeometry(sz + 0.012, sz * 0.7 + 0.01, 0.03, 3, 0.005), blackM); pod.position.z = -0.01; g.add(pod);
        const trim = new THREE.Mesh(new RoundedBoxGeometry(sz + 0.016, sz * 0.7 + 0.014, 0.012, 3, 0.006), chromeM); trim.position.z = -0.008; g.add(trim);
        const led = new THREE.Mesh(new RoundedBoxGeometry(sz, sz * 0.7, 0.012, 2, 0.003), cubeM); led.position.z = 0.002; g.add(led);
        place(g, p, n, 0.35, side, 0.004);
      }
    }
  }
  // sharp visible beams: hard-edged additive cones that fade with distance (no soft rim haze)
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    vertexShader: /* glsl */`varying float vT; varying float vD; varying float vF;
      void main() { vT = 1.0 + position.y / 16.0;   // 1 at the lamp, 0 at the far end
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z;
        vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`uniform float uI; varying float vT; varying float vD; varying float vF;
      void main() { float t = clamp(vT, 0.0, 1.0);
        // denser through the middle of the shaft, crisp outline, and no flat slab when the camera is right next to it
        float k = uI * t * t * t * (0.35 + 0.65 * sqrt(clamp(vF, 0.0, 1.0))) * smoothstep(1.5, 5.0, vD) * (1.0 - smoothstep(9.0, 22.0, vD)); // fades when zoomed out so it never reads as smoke
        gl_FragColor = vec4(vec3(0.5, 0.72, 1.0) * k, 1.0); }  // blue-white`,
  });
  const beams = [];
  for (const sd of [1, -1]) {
    const L = 16;
    const mat = sd === 1 ? beamMat : beamMat.clone();
    headMats.push({ side: sd, on: (v) => { mat.uniforms.uI.value = 0.09 * v; } });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.03, L * Math.tan(0.11), L, 40, 1, true), mat);
    cone.geometry.translate(0, -L / 2, 0);              // apex at the origin, opening along -y
    cone.position.set(2.13, 0.56, sd * 0.72);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(14 - 2.13, -0.35 - 0.56, sd * 0.38).normalize());
    cone.userData.noMeasure = true; cone.renderOrder = 2; car.add(cone); beams.push(cone);
  }

  // headlight beams (real lights)
  const lights = [];
  for (const sd of [1, -1]) {
    const l = new THREE.SpotLight(0x9cc6ff, 0, 48, 0.32, 0.12, 1.1); // white mixed with electric blue
    l.position.set(2.12, 0.56, sd * 0.72); l.target.position.set(14, -0.35, sd * 1.1);
    car.add(l); car.add(l.target); lights.push(l);
    headMats.push({ side: sd, on: (v) => { l.intensity = 170 * v; } });
  }

  function setColors(paintHex, accentHex) {
    bodyParts.paint(paintHex, accentHex);
    accent.color.set(accentHex);
    drawPlate(accentHex);
    drawPolice(paintHex);
  }
  function setLights(on) {
    bodyParts.materials.forEach((m, i) => { m.emissiveIntensity = on ? (i === 0 ? 9 : 3) : 0; }); // body carries the front DRL
    drl.on = on;
    lightsOn = on;
    applyLamps({ 1: on ? 1 : 0, [-1]: on ? 1 : 0 }, { 1: on ? 3 : 0.15, [-1]: on ? 3 : 0.15 });
  }
  // headlight level (0..1) and tail-lamp glow per side; skips unchanged values
  let lightsOn = true;
  const lampState = {};
  function applyLamps(head, tail) {
    for (const sd of [1, -1]) {
      if (lampState['h' + sd] !== head[sd]) { lampState['h' + sd] = head[sd]; for (const m of headMats) if (m.side === sd) m.on(head[sd]); }
      if (lampState['t' + sd] !== tail[sd]) { lampState['t' + sd] = tail[sd]; lampMats[sd].emissiveIntensity = tail[sd]; }
    }
  }
  // DRL animation: welcome sweep (inboard → outboard), brief flash, then steady
  const drl = { on: true, t: 99, color: new THREE.Color(0x1e6bff) };
  function welcome() { drl.t = 0; }
  function setDRLColor(hex) {
    drl.color.set(hex);
    // segments stay white-hot; the chosen colour is the glow around them
    drlBack.emissive.copy(drl.color);
    for (const d of drlGlow) { d.light.color.copy(drl.color); d.halo.material.color.copy(drl.color).multiplyScalar(2.4); }
  }
  function update(dt) {
    beaconUpdate(dt);
    drl.t += dt;
    drlMats.forEach((m, i) => {
      const ti = drl.t - 0.07 * i;
      let v = ti < 0 ? 0 : drl.t < 0.75 ? 26 : drl.t < 0.95 ? 26 - (drl.t - 0.75) * 40 : 18;
      if (!drl.on && drl.t > 1) v = 0;
      m.emissiveIntensity += (v - m.emissiveIntensity) * Math.min(1, dt * 30);
    });
    const g = drlMats[5].emissiveIntensity / 18;
    drlBack.emissiveIntensity = 1.5 * drlMats[5].emissiveIntensity;
    for (const d of drlGlow) { d.light.intensity = 2.5 * g; d.halo.material.opacity = Math.min(1, g); }
  }
  setLights(true);
  // Measured overall dimensions (mirrors excluded, as manufacturers quote width)
  function measure() {
    const box = new THREE.Box3();
    car.updateMatrixWorld(true);
    car.traverse((o) => { if (o.isMesh && !o.userData.mirror && !o.userData.noMeasure) box.expandByObject(o); });
    const mm = (v) => Math.round(v * 1000);
    const [f, r] = WHEELS;
    return {
      length: mm(box.max.x - box.min.x), width: mm(box.max.z - box.min.z), height: mm(box.max.y),
      wheelbase: mm(f.x - r.x), frontTrack: mm(2 * f.z), rearTrack: mm(2 * r.z),
      frontOverhang: mm(box.max.x - f.x), rearOverhang: mm(r.x - box.min.x),
    };
  }
  return { car, wheels, setColors, setLights, setDRLColor, setBeacons, setWigWag, beaconModes, getBeaconMode: () => beacon.mode, welcome, update, measure,
    exhaustOrigin: new THREE.Vector3(exhaustX, 0.335, 0) };
}
