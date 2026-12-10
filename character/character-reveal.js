// Animated character profile: a film-trailer style reveal cut from the
// character's pose sheets (left profile, right profile, front), then the
// profile card with name, team and stats, all timed to their theme music.
//
//   import { CharacterReveal } from './character/character-reveal.js';
//   const reveal = new CharacterReveal(document.getElementById('profile'), { character: 'vera-aloe', bus });
//   await reveal.ready;
//   button.onclick = () => reveal.play();     // start from a click: browsers block audio before one
//   reveal.onTitle = () => {};  reveal.onDone = () => {};
//   reveal.skip();  reveal.stop();  await reveal.setCharacter('someone-else');  reveal.dispose();
//
// It builds its own DOM inside the container (fills it) and its own WebGL
// canvas, and runs its own animation loop. Pass { autoUpdate: false } and call
// reveal.update(dt) yourself to drive it from a game loop instead.
//
// The opening plays big in the middle of the screen, letterboxed like a film
// (2.39:1), as a series of shots: each shot plays a run of poses from one angle
// while a virtual camera pushes, pulls or tracks across the frame. Shots are cut
// on the music's hits with a flash or a whip pan. On the hero shot the
// letterbox opens, the picture settles into the card and the profile comes in.
// The poses are cross-faded on every screen refresh, so motion stays smooth
// at 60 fps even though each angle has only 20 drawings.
//
// Characters (sheets, shots, captions, music timing, stats) live in character/roster.js.
import * as THREE from 'three';
import { getCharacter } from './roster.js';
import { AudioBus } from '../audio/audio-bus.js';
import { Cinematic } from '../audio/cinematic.js';

const FONT_URL = 'https://fonts.googleapis.com/css2?family=Saira:ital,wdth,wght@0,50..125,100..900;1,50..125,100..900&display=swap';
const GLYPHS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789/#%&*<>';
const SCOPE = 2.39;        // letterbox aspect during the opening

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- shaders

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform vec2 uGrid;        // cols, rows of the atlas
uniform vec2 uFrameSize;   // one frame in texels
uniform float uFrameA, uFrameB, uMix;
uniform vec3 uCam;         // look-at point (uv, y up) and zoom
uniform vec2 uPan;         // pointer parallax
uniform float uTime, uReveal, uGlitch, uSweep, uFlash, uSharpen, uBeat, uScan;
uniform float uBlur, uBars, uStreak, uGrade;
uniform vec3 uAccent;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec3 tap(float idx, vec2 uv) {
  vec2 hm = 0.75 / uFrameSize;                   // stay off the neighbouring frame
  uv = clamp(uv, hm, 1.0 - hm);
  float col = mod(idx, uGrid.x), row = floor(idx / uGrid.x);
  vec2 st = vec2((col + uv.x) / uGrid.x, 1.0 - (row + 1.0 - uv.y) / uGrid.y);
  return texture2D(uMap, st).rgb;
}
vec3 sharp(float idx, vec2 uv) {               // light unsharp mask; stronger when zoomed in
  vec2 d = 1.0 / uFrameSize;
  vec3 c = tap(idx, uv);
  vec3 n = tap(idx, uv + vec2(d.x, 0.0)) + tap(idx, uv - vec2(d.x, 0.0)) + tap(idx, uv + vec2(0.0, d.y)) + tap(idx, uv - vec2(0.0, d.y));
  return c + uSharpen * (4.0 * c - n);
}
vec3 pose(vec2 uv) { return mix(sharp(uFrameA, uv), sharp(uFrameB, uv), uMix); }
vec3 poseFast(vec2 uv) { return mix(tap(uFrameA, uv), tap(uFrameB, uv), uMix); }

void main() {
  vec2 uv = (vUv - 0.5) / uCam.z + uCam.xy + uPan;

  // horizontal tearing: random bands jump sideways while glitching
  float tstep = floor(uTime * 22.0);
  float band = floor(vUv.y * 38.0);
  float tear = step(0.72, hash(vec2(band, tstep))) * (hash(vec2(tstep, band)) - 0.5);
  float bigBand = floor(vUv.y * 7.0);
  tear += step(0.86, hash(vec2(bigBand, tstep + 3.0))) * (hash(vec2(bigBand, tstep)) - 0.5) * 2.0;
  uv.x += tear * 0.09 * uGlitch / uCam.z;

  vec3 col;
  if (uBlur > 0.002) {
    // whip pan: smear along x
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 12; i++) acc += poseFast(uv + vec2((float(i) / 11.0 - 0.5) * uBlur, 0.0));
    col = acc / 12.0;
  } else {
    float split = (0.0016 + 0.016 * uGlitch) / uCam.z;
    vec3 mid = pose(uv);                         // sharpened; the split channels use the cheap taps
    col = vec3(poseFast(uv + vec2(split, 0.0)).r, mid.g, poseFast(uv - vec2(split, split * 0.3)).b);
    col.rb += (mid.rb - poseFast(uv).rb);         // keep the sharpening on red and blue too
  }

  // film grade: deeper blacks, cool shadows, warm highlights
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 graded = pow(col, vec3(1.18)) * 1.08;
  graded += vec3(-0.012, 0.004, 0.03) * (1.0 - lum) + vec3(0.03, 0.01, -0.02) * lum;
  col = mix(col, graded, uGrade);

  // block-noise dissolve: each block switches on at its own moment
  vec2 blk = floor(vUv * vec2(26.0, 16.0));
  float n = hash(blk) * 0.75 + hash(floor(vUv * vec2(6.0, 4.0))) * 0.25;
  float on = step(n, uReveal * 1.08 - 0.04);
  float edge = step(n, uReveal * 1.08 + 0.05) - on;          // blocks about to appear
  float flick = step(0.5, hash(blk + tstep));                   // and flickering
  vec3 c = col * on;
  c += uAccent * edge * (0.55 + 0.6 * flick);
  c += vec3(0.9) * edge * flick * 0.25 * uGlitch;

  // scanlines + grain
  c *= 1.0 - uScan * (0.5 + 0.5 * sin(gl_FragCoord.y * 2.2));
  c += (hash(vUv * 900.0 + uTime) - 0.5) * (0.04 + 0.08 * uGlitch + 0.03 * uGrade);

  // red rim-light sweep (a slanted band moving left to right)
  float s = vUv.x + (1.0 - vUv.y) * 0.35 - uSweep;
  float sweep = exp(-s * s / 0.004);
  c += (uAccent * 1.1 + vec3(1.0) * sweep * sweep * 0.5) * sweep * on;

  // anamorphic lens flare: a thin horizontal streak with a hot core
  float sy = vUv.y - 0.58;
  float streak = exp(-sy * sy * 9000.0) * (0.35 + 0.65 * exp(-pow((vUv.x - 0.47) * 2.2, 2.0)));
  float halo = exp(-sy * sy * 300.0) * exp(-pow((vUv.x - 0.47) * 3.5, 2.0));
  c += (mix(uAccent, vec3(1.0, 0.85, 0.8), 0.35) * streak * 1.6 + uAccent * halo * 0.35) * uStreak;

  // beat pulse: a red glow creeping in from the edges, and a lift in brightness
  vec2 q = vUv - 0.5;
  float rim = smoothstep(0.25, 0.5, max(abs(q.x), abs(q.y) * 1.25));
  c += uAccent * rim * uBeat * 0.35;
  c *= 1.0 + uBeat * 0.06;

  // vignette and flash
  c *= 1.0 - dot(q, q) * (0.9 + 0.6 * uGrade);
  c += uFlash;

  float a = max(on, edge * 0.9);
  // letterbox bars (opaque black)
  float bar = step(0.5 - uBars, abs(q.y));
  c *= 1.0 - bar; a = max(a, bar);
  gl_FragColor = vec4(c * a, a);
}`;

const EMBER_VERT = /* glsl */`
attribute vec4 aSeed;
uniform float uTime, uAspect, uPx;
varying float vA;
void main() {
  float life = fract(aSeed.y + uTime * (0.05 + aSeed.z * 0.09));
  vec3 p = vec3((aSeed.x * 2.0 - 1.0) * uAspect, life * 2.4 - 1.2, 0.5);
  p.x += sin(uTime * (0.6 + aSeed.w) + aSeed.x * 40.0) * 0.06;
  vA = smoothstep(0.0, 0.15, life) * smoothstep(1.0, 0.6, life) * (0.35 + aSeed.w * 0.65);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = (1.5 + aSeed.z * 3.5) * uPx;
}`;

const EMBER_FRAG = /* glsl */`
precision mediump float;
uniform vec3 uAccent;
uniform float uOpacity;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float g = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(mix(uAccent, vec3(1.0, 0.75, 0.45), g * g) * g * vA * uOpacity, 0.0);
}`;

// ---------------------------------------------------------------- styles

const CSS = `
.cr-root { --accent: #e0141c; position: relative; box-sizing: border-box; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
  gap: clamp(24px, 4vw, 64px); padding: 32px; color: #cfd6e4; font-family: "Saira", system-ui, sans-serif; perspective: 1400px; overflow: hidden; user-select: none; }
.cr-root *, .cr-root *::before, .cr-root *::after { box-sizing: border-box; }
.cr-root.cr-shake { animation: cr-shake 0.32s linear; }
@keyframes cr-shake { 0%,100% { transform: none; } 15% { transform: translate(-7px, 3px); } 30% { transform: translate(6px, -4px); } 45% { transform: translate(-4px, -2px); } 60% { transform: translate(3px, 3px); } 80% { transform: translate(-1px, 1px); } }

/* the stage carries the card; during the opening it is moved to the middle and enlarged */
.cr-stage { position: relative; flex: 0 0 auto; z-index: 1; transform-origin: 50% 50%; transition: transform 1.05s cubic-bezier(.7,0,.18,1); }
.cr-root.cr-cine .cr-stage { transform: translate(var(--cx, 0px), var(--cy, 0px)) scale(var(--cs, 1)); }
.cr-root.cr-snap .cr-stage, .cr-root.cr-snap .cr-info { transition: none !important; }
.cr-card { position: relative; width: min(700px, 54vw); transform-style: preserve-3d; transition: transform 0.35s ease-out; will-change: transform; }
.cr-frame { position: relative; width: 100%; aspect-ratio: var(--ar, 1.6); background:
    repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 4px), radial-gradient(ellipse at 50% 40%, #0d1016, #05070a 70%);
  clip-path: polygon(0 0, calc(100% - 26px) 0, 100% 26px, 100% 100%, 26px 100%, 0 calc(100% - 26px)); transition: clip-path 0.6s; }
.cr-root.cr-cine .cr-frame { clip-path: polygon(0 0, 100% 0, 100% 0, 100% 100%, 0 100%, 0 100%); background: #000; }
.cr-frame canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.cr-glow { position: absolute; inset: -2px; pointer-events: none; opacity: 0; transition: opacity 0.6s;
  box-shadow: 0 0 60px -6px color-mix(in srgb, var(--accent) 55%, transparent), 0 30px 80px -30px #000; }
.cr-root.cr-lit .cr-glow { opacity: 1; }
.cr-br { position: absolute; width: 26px; height: 26px; border: 2px solid var(--accent); opacity: 0; transition: opacity 0.25s, transform 0.45s cubic-bezier(.2,1.6,.4,1); pointer-events: none; }
.cr-br.tl { left: -10px; top: -10px; border-right: 0; border-bottom: 0; transform: translate(-14px, -14px); }
.cr-br.tr { right: -10px; top: -10px; border-left: 0; border-bottom: 0; transform: translate(14px, -14px); }
.cr-br.bl { left: -10px; bottom: -10px; border-right: 0; border-top: 0; transform: translate(-14px, 14px); }
.cr-br.brr { right: -10px; bottom: -10px; border-left: 0; border-top: 0; transform: translate(14px, 14px); }
.cr-root.cr-framed .cr-br { opacity: 1; transform: none; }
.cr-hud { position: absolute; pointer-events: none; font: 600 10px/1 "Saira", system-ui; font-stretch: 112%; letter-spacing: 0.24em; color: rgba(225,232,245,0.75); opacity: 0; transition: opacity 0.4s; }
.cr-hud.top { right: 34px; top: 12px; } .cr-hud.bottom { left: 34px; bottom: 12px; }
.cr-hud .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); margin-right: 7px; vertical-align: -1px; animation: cr-blink 1.1s steps(2) infinite; }
@keyframes cr-blink { 50% { opacity: 0.15; } }
.cr-root.cr-framed .cr-hud { opacity: 1; }
.cr-acq { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); font: 600 10px/1 "Saira", system-ui; letter-spacing: 0.4em; color: var(--accent); opacity: 0.8; transition: opacity 0.3s; pointer-events: none; }
.cr-root.cr-playing .cr-acq { opacity: 0; }

/* trailer captions, over the picture in the opening */
.cr-caps { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.cr-cap { position: absolute; left: 0; right: 0; bottom: 21%; text-align: center; pointer-events: none; white-space: nowrap;
  font-weight: 300; font-stretch: 125%; font-size: clamp(9px, 1.25vw, 15px); letter-spacing: 0.5em; color: #f1f3f8; text-shadow: 0 0 14px rgba(0,0,0,0.9);
  opacity: 0; transition: opacity 0.45s, letter-spacing 2.4s cubic-bezier(.2,.8,.2,1); }
.cr-cap.on { opacity: 1; letter-spacing: 0.72em; }
.cr-cap.off { opacity: 0; letter-spacing: 0.8em; transition: opacity 0.3s, letter-spacing 0.3s; }

.cr-info { position: relative; flex: 0 1 auto; width: min(400px, 34vw); transition: opacity 0.6s 0.35s; }
.cr-root.cr-cine .cr-info { opacity: 0; transition: opacity 0.2s; }
.cr-num { position: absolute; right: -10px; top: -78px; font: italic 900 170px/1 "Saira", system-ui; font-stretch: 125%; color: transparent;
  -webkit-text-stroke: 1px rgba(255,255,255,0.07); opacity: 0; transform: translateX(30px); transition: opacity 0.8s, transform 1.2s cubic-bezier(.2,.8,.2,1); pointer-events: none; }
.cr-kicker { font-weight: 600; font-size: 11px; font-stretch: 115%; letter-spacing: 0.38em; color: var(--accent); min-height: 1.2em; white-space: pre; }
.cr-name { margin: 8px 0 4px; font-style: italic; font-weight: 900; font-stretch: 112%; font-size: clamp(44px, 5.6vw, 84px); line-height: 0.92; letter-spacing: 0.01em;
  opacity: 0; transform: scale(1.9) skewX(-8deg); filter: blur(10px); transform-origin: 0% 60%; white-space: nowrap; }
.cr-name span { display: inline-block; padding-right: 0.08em; }
.cr-steel { --base: linear-gradient(180deg, #ffffff 0%, #eef1f5 18%, #cfd5de 42%, #a7afbc 66%, #8a93a1 84%, #b9c0cb 100%);
  background-image: linear-gradient(105deg, transparent 38%, rgba(255,255,255,0.85) 50%, transparent 62%), var(--base);
  background-size: 260% 100%, 100% 100%; background-repeat: no-repeat; background-position: 160% 0, 0 0;
  -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 2px 0 rgba(0,0,0,0.85)) drop-shadow(0 0 16px rgba(150,170,210,0.3)); }
.cr-hot { --base: linear-gradient(180deg, #ffe2dd 0%, #ffaaa0 16%, #ff5a4c 40%, #e0141c 64%, #a80d13 86%, #c8262a 100%);
  filter: drop-shadow(0 2px 0 rgba(0,0,0,0.85)) drop-shadow(0 0 18px color-mix(in srgb, var(--accent) 60%, transparent)); }
.cr-root.cr-titled .cr-steel { animation: cr-sheen 4.4s cubic-bezier(.45,0,.25,1) 0.5s infinite; }
.cr-root.cr-titled .cr-hot { animation-delay: 0.68s; }
@keyframes cr-sheen { 0% { background-position: 160% 0, 0 0; } 45%, 100% { background-position: -60% 0, 0 0; } }
.cr-root.cr-titled .cr-name { opacity: 1; transform: none; filter: none; transition: transform 0.2s cubic-bezier(.3,1.5,.5,1), opacity 0.08s, filter 0.18s; }
.cr-root.cr-titled .cr-num { opacity: 1; transform: none; }
.cr-rule { height: 2px; margin: 12px 0 10px; background: linear-gradient(90deg, var(--accent), rgba(255,255,255,0.25) 40%, transparent); transform: scaleX(0); transform-origin: 0 50%; transition: transform 0.5s cubic-bezier(.2,.8,.2,1); }
.cr-root.cr-titled .cr-rule { transform: none; }
.cr-team { font-weight: 600; font-size: 13px; font-stretch: 112%; letter-spacing: 0.22em; color: #e6ebf5; min-height: 1.3em; white-space: pre; }
.cr-team b { color: var(--accent); font-weight: 700; }
.cr-stats { margin-top: 22px; display: grid; gap: 12px; }
.cr-stat { display: grid; grid-template-columns: 92px 1fr 34px; align-items: center; gap: 12px; opacity: 0; transform: translateX(-16px); transition: opacity 0.2s, transform 0.3s cubic-bezier(.2,.8,.2,1); }
.cr-stat.on { opacity: 1; transform: none; }
.cr-stat .l { font-weight: 600; font-size: 11px; font-stretch: 112%; letter-spacing: 0.24em; color: #8d97ab; }
.cr-stat .v { font-weight: 800; font-style: italic; font-size: 17px; font-stretch: 112%; color: #fff; text-align: right; font-variant-numeric: tabular-nums; }
.cr-bar { position: relative; height: 9px; transform: skewX(-24deg); background: rgba(255,255,255,0.07); overflow: hidden; }
.cr-bar::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 calc(10% - 2px), #05070a calc(10% - 2px) 10%); }
.cr-bar i { --pulse: 0; position: absolute; inset: 0 auto 0 0; width: 0; overflow: hidden;
  background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 70%, #000), var(--accent) 60%, #ff8a7a);
  box-shadow: 0 0 calc(10px + 14px * var(--pulse)) var(--accent); filter: brightness(calc(1 + 0.35 * var(--pulse)));
  transition: width 0.55s cubic-bezier(.2,.8,.2,1); }
.cr-stat.live .cr-bar i { transition: none; }
/* a light running along each bar, and a hot tip at its end */
.cr-bar i::before { content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 35%;
  background: linear-gradient(90deg, transparent, rgba(255,255,255,0.6), transparent); transform: translateX(-110%); }
.cr-stat.live .cr-bar i::before { animation: cr-run 1.9s cubic-bezier(.5,0,.3,1) var(--d, 0s) infinite; }
@keyframes cr-run { 0% { transform: translateX(-110%); } 60%, 100% { transform: translateX(300%); } }
.cr-bar i::after { content: ""; position: absolute; top: 0; bottom: 0; right: 0; width: 3px; background: #fff; box-shadow: 0 0 8px #fff; opacity: 0.5; }
.cr-stat.live .cr-bar i::after { animation: cr-tip 0.5s steps(2) infinite; }
@keyframes cr-tip { 50% { opacity: 1; } }
.cr-stat.live .v { text-shadow: 0 0 calc(12px * var(--pulse)) var(--accent); }

@media (max-width: 860px) {
  .cr-root { flex-direction: column; gap: 22px; padding: 18px; }
  .cr-card { width: min(92vw, 620px); } .cr-info { width: min(92vw, 620px); }
  .cr-num { font-size: 120px; top: -50px; }
  .cr-team { white-space: pre-wrap; font-size: 12px; letter-spacing: 0.16em; }
  .cr-hud { font-size: 8px; } .cr-hud.top { right: 26px; top: 8px; } .cr-hud.bottom { left: 26px; bottom: 8px; }
  .cr-cap { letter-spacing: 0.3em; } .cr-cap.on { letter-spacing: 0.42em; }
}`;

function injectStyle(fonts) {
  if (!document.getElementById('cr-style')) {
    const st = document.createElement('style'); st.id = 'cr-style'; st.textContent = CSS;
    document.head.appendChild(st);
  }
  if (fonts && ![...document.querySelectorAll('link')].some((l) => l.href.includes('family=Saira'))) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONT_URL;
    document.head.appendChild(l);
  }
}

// ---------------------------------------------------------------- module

export class CharacterReveal {
  /**
   * @param {HTMLElement} container  filled by the card and profile
   * @param {object} opts
   *   character   roster id or a roster-style object (default 'vera-aloe')
   *   bus         AudioBus to play through; one is made if left out. sound: false = silent
   *   autoUpdate  run its own animation loop (default true)
   *   tilt        card leans towards the pointer (default true)
   *   fonts       load Saira from Google Fonts (default true)
   *   loopMusic   keep the theme playing after the reveal (default true)
   *   cinemaScale how much bigger than the card the opening plays (default 1.6; it is also kept inside the screen)
   */
  constructor(container, { character = 'vera-aloe', bus = null, sound = true, autoUpdate = true, tilt = true, fonts = true, loopMusic = true, cinemaScale = 1.6 } = {}) {
    injectStyle(fonts);
    this.container = container;
    this.bus = sound ? (bus ?? new AudioBus()) : null;
    this.fx = this.bus ? new Cinematic(this.bus, { volume: 0.55 }) : null;
    this.loopMusic = loopMusic;
    this.cinemaScale = cinemaScale;
    this.onTitle = null; this.onDone = null; this.onEvent = null;
    this.state = 'loading';          // 'loading' | 'ready' | 'playing' | 'idle'
    this.t = 0;                       // seconds since play()
    this._clock = 0;
    this._scrambles = [];
    this._fired = new Set();

    this._buildDom();
    this._buildGL();
    if (tilt) this._bindTilt();
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.el.frame); this._ro.observe(this.el.root);

    if (autoUpdate) {
      let last = performance.now();
      const loop = (now) => {
        this._raf = requestAnimationFrame(loop);
        this.update(Math.min(0.1, (now - last) / 1000)); last = now;
      };
      this._raf = requestAnimationFrame(loop);
    }
    this.ready = this.setCharacter(character);
  }

  // ------------------------------------------------------------ public

  /** Load another character (and its music) and show the blank screen, ready to play(). */
  async setCharacter(idOrDef) {
    const c = getCharacter(idOrDef);
    this.state = 'loading';
    this._stopMusic(0.2);
    const tex = await new THREE.TextureLoader().loadAsync(c.sheet);
    tex.colorSpace = THREE.NoColorSpace;        // the shader works in sRGB directly
    tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    const img = tex.image;
    this.mat.uniforms.uMap.value?.dispose();
    this.mat.uniforms.uMap.value = tex;
    this.mat.uniforms.uGrid.value.set(c.cols, c.rows);
    this.mat.uniforms.uFrameSize.value.set(img.width / c.cols, img.height / c.rows);
    const accent = new THREE.Color(c.accent ?? '#e0141c');
    this.mat.uniforms.uAccent.value.copy(accent);
    this.embers.material.uniforms.uAccent.value.copy(accent);
    this.c = c;
    this._buffer = null;
    if (this.bus && c.bgm) {
      try {
        const data = await (await fetch(c.bgm)).arrayBuffer();
        this._buffer = await this.bus.ctx.decodeAudioData(data);
      } catch (e) { console.warn('CharacterReveal: could not load music', e); }
    }
    this._fillDom();
    this.reset();
    this._resize();
    return this;
  }

  /** Play the reveal from the start. Call it from a click or key press so the music may start. */
  play() {
    if (this.state === 'loading') { this.ready.then(() => this.play()); return; }
    this.reset();
    this.state = 'playing';
    this.el.root.classList.add('cr-playing');
    if (this.bus) {
      this.bus.resume();
      const ctx = this.bus.ctx, t0 = ctx.currentTime + 0.03, T = this._T;
      this._startMusic(t0);
      this._glitchClicks(t0, 1.0, 9);
      for (const s of this.c.shots ?? []) {
        if (s.cut === 'flash') this._glitchClicks(t0 + s.at - 0.02, 0.12, 3);
        if (s.cut === 'whip') this.fx.riser(0.26, t0 + s.at - 0.26);
      }
      const prev = (this.c.shots ?? []).filter((s) => s.at < T.title).pop();
      const from = Math.max(0, prev?.at ?? 0);
      this.fx.riser(Math.max(0.4, T.title - from - 0.04), t0 + from);   // build into the hero shot
      this.fx.hit(t0 + T.title);
    }
  }

  /** Jump straight to the finished card (no sounds). */
  skip() {
    if (this.state === 'loading') return;
    if (this.state !== 'playing') this.play();
    this._skipping = true;
    for (const sc of this._scrambles) this._setText(sc.el, sc.text, sc.team);
    this._scrambles = [];
    this.t = this._T.done;
    this._snap();
    this.update(0);
    this._skipping = false;
  }

  /** Back to the blank (letterboxed) screen, music off. */
  reset() {
    this._stopMusic(0.25);
    this.t = 0; this.state = this.c ? 'ready' : 'loading';
    this._fired = new Set();
    this._scrambles = [];
    const r = this.el.root;
    r.classList.remove('cr-playing', 'cr-framed', 'cr-titled', 'cr-lit', 'cr-shake');
    this._snap(() => r.classList.add('cr-cine'));
    this.el.kicker.textContent = ''; this.el.team.textContent = '';
    for (const s of this.el.stats) { s.row.classList.remove('on', 'live'); s.bar.style.width = '0'; s.val.textContent = '0'; s.start = null; }
    for (const cap of this.el.caps) cap.className = 'cr-cap';
    this._setUniforms(0);
  }

  /** Fade the music out (the card stays). */
  stop(fade = 0.8) { this._stopMusic(fade); }

  setVolume(v) { this._vol = v; if (this._musicGain) this._musicGain.gain.setTargetAtTime(v * (this.c?.bgmVolume ?? 1), this.bus.ctx.currentTime, 0.05); }

  dispose() {
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
    this._stopMusic(0.1);
    this._unbindTilt?.();
    this.mat.uniforms.uMap.value?.dispose();
    this.mat.dispose(); this.plane.geometry.dispose();
    this.embers.material.dispose(); this.embers.geometry.dispose();
    this.renderer.dispose();
    this.el.root.remove();
  }

  // ------------------------------------------------------------ timeline

  /** Times (s) of every step, from the music's hero hit and beat. */
  get _T() {
    const c = this.c, title = c.title ?? 2.2, b = c.beat ?? 0.55, e = b / 2;
    const name = title + b;                       // the name slams one beat after the hero cut
    return {
      title, beat: b, bar: b * 4, name,
      sweep: [title - 0.05, title + 0.75],
      kicker: title + 0.35,
      team: name + e,
      stats: c.stats.map((_, i) => name + b + i * e),
      done: name + b + c.stats.length * e + 0.6,
    };
  }

  update(dt) {
    this._clock += dt;
    if (!this.c) return;
    const live = this.state === 'playing' || this.state === 'idle';
    if (live) this.t += dt;
    const t = this.t, T = this._T;

    if (live) {
      this.c.captions?.forEach((cap, i) => {
        this._cue('cap' + i, cap.at, () => { if (!this._skipping) this.el.caps[i].className = 'cr-cap on'; });
        this._cue('capoff' + i, cap.out, () => { this.el.caps[i].className = 'cr-cap off'; });
      });
      this._cue('hero', T.title, () => {
        const r = this.el.root;
        r.classList.remove('cr-cine');               // the stage glides into the card's place
        r.classList.add('cr-lit');
        for (const cap of this.el.caps) cap.className = 'cr-cap off';
      });
      this._cue('framed', T.title + 0.6, () => this.el.root.classList.add('cr-framed'));
      this._cue('kicker', T.kicker, () => this._scramble(this.el.kicker, `DRIVER PROFILE  //  ${this.c.number ?? ''}`, 0.6));
      this._cue('title', T.name, () => {
        const r = this.el.root;
        r.classList.add('cr-titled');
        if (!this._skipping) { r.classList.remove('cr-shake'); void r.offsetWidth; r.classList.add('cr-shake'); }
        this.onTitle?.(this.c);
      });
      this._cue('team', T.team, () => this._scramble(this.el.team, `${this.c.team}  //  ${this.c.role}`, 0.55, true));
      T.stats.forEach((ts, i) => this._cue('stat' + i, ts, () => {
        const s = this.el.stats[i];
        s.row.classList.add('on'); s.bar.style.width = s.value + '%'; s.start = ts;
        if (!this._skipping) this._tick(i);
      }));
      this._cue('done', T.done, () => { this.state = 'idle'; this.onDone?.(this.c); });
      this._animateStats(t);
    }
    this._runScrambles();
    this._setUniforms(t);
    this.renderer.render(this.scene, this.camera);
  }

  /** Stat bars: count up while they fill, then stay alive like a gauge (wobble, beat pulse). */
  _animateStats(t) {
    const T = this._T, after = t - T.title;
    const beat = after > 0 ? Math.exp(-(after % T.beat) * 7) : 0;
    this.el.stats.forEach((s, i) => {
      if (s.start == null) return;
      const k = this._skipping ? 1 : easeOut((t - s.start) / 0.55);
      if (k < 1) { s.val.textContent = Math.round(s.value * k); return; }
      if (!s.row.classList.contains('live')) { s.row.classList.add('live'); s.row.style.setProperty('--d', `${(i * 0.22).toFixed(2)}s`); }
      const c = this._clock;
      const wob = 1.8 * Math.sin(c * 1.3 + i * 1.9) + 0.9 * Math.sin(c * 3.7 + i * 0.7) + 2.2 * beat;
      const v = Math.max(0, Math.min(100, s.value + wob));
      s.bar.style.width = v.toFixed(2) + '%';
      s.bar.style.setProperty('--pulse', beat.toFixed(3));
      s.row.style.setProperty('--pulse', beat.toFixed(3));
      s.val.textContent = Math.round(v);
    });
  }

  _cue(name, at, fn) {
    if (this.t >= at && !this._fired.has(name)) { this._fired.add(name); fn(); this.onEvent?.(name, this.c); }
  }

  /** The shot playing at time t, its index and how far through it is. */
  _shotAt(t) {
    const shots = this.c.shots ?? [];
    let i = shots.length - 1;
    while (i > 0 && shots[i].at > t) i--;
    const s = shots[i];
    const end = s.dur != null ? s.at + s.dur : (shots[i + 1]?.at ?? s.at + 1);
    return { s, i, u: clamp01((t - s.at) / (end - s.at)), end };
  }

  _setUniforms(t) {
    const u = this.mat.uniforms, c = this.c;
    u.uTime.value = this._clock;
    const live = this.state === 'playing' || this.state === 'idle';
    const barH = 0.5 - 0.5 * ((c?.aspect ?? 1.6) / SCOPE);
    if (!c || !live) {
      u.uReveal.value = 0; u.uGlitch.value = 0; u.uSweep.value = -1; u.uFlash.value = 0; u.uBeat.value = 0;
      u.uBlur.value = 0; u.uStreak.value = 0; u.uGrade.value = 1; u.uBars.value = Math.max(0, barH);
      this.embers.material.uniforms.uOpacity.value = 0;
      return;
    }
    const T = this._T, shots = c.shots ?? [];
    const { s, u: su, end } = this._shotAt(t);
    const seq = c.sequences?.[s.seq] ?? 0;
    const after = t - T.title;

    // ---- which pose
    let pos;
    if (t < end) pos = seq + lerp(s.frames[0], s.frames[1], su);
    else {
      // idle: front poses back and forth, starting from the last one
      const [i0, i1] = c.idle, f0 = c.sequences?.front ?? 0;
      const span = Math.max(1, i1 - i0), k = (t - end) * (c.idleFps ?? 3.5);
      pos = f0 + i1 - (span - Math.abs(span - (k % (2 * span))));
    }
    // Hold each drawing, then cross-fade quickly to the next. The drawings don't
    // line up exactly, so a long 50/50 blend would show a double image.
    const a = Math.floor(pos), frac = pos - a, w = c.blend ?? 0.25;
    u.uFrameA.value = a; u.uFrameB.value = frac > 0.001 ? a + 1 : a; u.uMix.value = smooth(0.5 - w / 2, 0.5 + w / 2, frac);

    // ---- camera: ease from cam[0] to cam[1] over the shot, plus a slow drift
    const e = s.cut === 'title' ? easeInOut(su) : su * 0.35 + easeInOut(su) * 0.65;
    let [cx, cy, z] = [0, 1, 2].map((k) => lerp(s.cam[0][k], s.cam[1][k], e));
    z *= 1 + 0.006 * Math.sin(this._clock * 0.9);
    const half = 0.5 / z;
    cx = Math.min(1 - half, Math.max(half, cx)); cy = Math.min(1 - half, Math.max(half, cy));
    // whip pans: the camera flies sideways through the cut
    let blur = 0;
    for (const w of shots) {
      if (w.cut !== 'whip') continue;
      const d = t - w.at;
      if (Math.abs(d) < 0.3) {
        const env = Math.exp(-((d / 0.1) ** 2));
        cx += (d < 0 ? 1 : -1) * 0.3 * env;
        blur = Math.max(blur, 0.22 * env);
      }
    }
    u.uCam.value.set(cx, 1 - cy, z);
    u.uBlur.value = blur;
    u.uSharpen.value = 0.22 + 0.12 * Math.min(1, (z - 1) / 1.2);

    // ---- glitch, flashes and flares
    u.uReveal.value = easeOut((t - 0.1) / 0.9);
    let g = 1 - smooth(0.35, 1.0, t);
    let flash = 0, streak = 0;
    for (const w of shots) {
      const d = t - w.at;
      if (d < 0 || w.at === 0) continue;
      if (w.cut === 'flash') { flash = Math.max(flash, 0.55 * Math.exp(-d * 11)); g = Math.max(g, 0.55 * Math.exp(-d * 12)); streak = Math.max(streak, 0.7 * Math.exp(-d * 5)); }
      if (w.cut === 'whip') g = Math.max(g, 0.25 * Math.exp(-d * 14));
      if (w.cut === 'title') { flash = Math.max(flash, 0.7 * Math.exp(-d * 8)); g = Math.max(g, 0.6 * Math.exp(-d * 14)); streak = Math.max(streak, 1.2 * Math.exp(-d * 2.2)); }
    }
    const dn = t - T.name;                 // the name slam kicks the picture too
    if (dn >= 0) { g = Math.max(g, 0.5 * Math.exp(-dn * 14)); flash = Math.max(flash, 0.25 * Math.exp(-dn * 12)); }
    // after the reveal: a short glitch on every second downbeat, and a pulse on each beat
    if (after > T.bar * 1.5) {
      const ph = (after - T.bar * 1.5) % (T.bar * 2);
      g = Math.max(g, ph < 0.14 ? 0.4 * (1 - ph / 0.14) : 0);
    }
    u.uGlitch.value = g;
    u.uFlash.value = flash;
    u.uStreak.value = streak;
    u.uBeat.value = after > 0 ? Math.exp(-(after % T.beat) * 7) * (this._musicOn ? 1 : 0.4) * smooth(0, 1.5, after) : 0;
    u.uSweep.value = lerp(-0.4, 1.5, smooth(T.sweep[0], T.sweep[1], t));
    u.uScan.value = 0.05 + 0.15 * g;

    // ---- the film look gives way to the card on the hero shot
    const open = smooth(T.title, T.title + 0.8, t);
    u.uBars.value = Math.max(0, barH) * (1 - open);
    u.uGrade.value = 1 - 0.75 * open;
    this.embers.material.uniforms.uOpacity.value = 0.45 + 0.55 * open;
    this.embers.material.uniforms.uTime.value = this._clock;
  }

  // ------------------------------------------------------------ text effects

  _scramble(el, text, dur, team = false) {
    if (this._skipping) { this._setText(el, text, team); return; }
    this._scrambles.push({ el, text, dur, team, t0: this._clock });
  }

  _runScrambles() {
    if (!this._scrambles.length) return;
    this._scrambles = this._scrambles.filter((s) => {
      const p = clamp01((this._clock - s.t0) / s.dur);
      const n = Math.floor(p * s.text.length);
      let out = s.text.slice(0, n);
      for (let i = n; i < s.text.length; i++) out += s.text[i] === ' ' ? ' ' : (Math.random() < 0.35 && i > n + 4 ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0]);
      if (p >= 1) { this._setText(s.el, s.text, s.team); return false; }
      s.el.textContent = out;
      return true;
    });
  }

  _setText(el, text, team) {
    if (!team) { el.textContent = text; return; }
    el.textContent = '';
    text.split('//').forEach((part, i) => {
      if (i) { const b = document.createElement('b'); b.textContent = '//'; el.append(b); }
      el.append(part);
    });
  }

  // ------------------------------------------------------------ sound

  _startMusic(at) {
    if (!this._buffer) return;
    const ctx = this.bus.ctx;
    const src = ctx.createBufferSource(); src.buffer = this._buffer; src.loop = this.loopMusic;
    const g = ctx.createGain(); g.gain.value = (this.c.bgmVolume ?? 1) * (this._vol ?? 1);
    src.connect(g).connect(this.bus.input);
    src.start(at);
    src.onended = () => { if (this._music === src) this._musicOn = false; };
    this._music = src; this._musicGain = g; this._musicOn = true;
  }

  _stopMusic(fade) {
    const src = this._music, g = this._musicGain;
    if (!src) return;
    const ctx = this.bus.ctx, now = ctx.currentTime;
    g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); g.gain.linearRampToValueAtTime(0, now + fade);
    src.stop(now + fade + 0.05);
    this._music = null; this._musicGain = null; this._musicOn = false;
  }

  /** Short digital crackles (bit-crushed noise) at random moments in [t0, t0 + dur]. */
  _glitchClicks(t0, dur, count) {
    const ctx = this.bus.ctx, sr = ctx.sampleRate;
    const out = ctx.createGain(); out.gain.value = 0.16; out.connect(this.bus.input);
    for (let i = 0; i < count; i++) {
      const at = t0 + Math.random() * dur, len = 0.015 + Math.random() * 0.05;
      const buf = ctx.createBuffer(1, Math.ceil(sr * len), sr), d = buf.getChannelData(0);
      const hold = 4 + ((Math.random() * 30) | 0);
      let v = 0;
      for (let j = 0; j < d.length; j++) { if (j % hold === 0) v = Math.random() * 2 - 1; d[j] = v * (1 - j / d.length); }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1200 + Math.random() * 4000; bp.Q.value = 1.2;
      src.connect(bp).connect(out); src.start(at);
    }
  }

  /** A clean high tick as a stat bar fills (each one a little higher). */
  _tick(i) {
    if (!this.bus) return;
    const ctx = this.bus.ctx, t = ctx.currentTime + 0.005;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1500 + i * 220;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    o.connect(hp).connect(g).connect(this.bus.input); o.start(t); o.stop(t + 0.08);
  }

  // ------------------------------------------------------------ DOM / GL setup

  _buildDom() {
    const root = document.createElement('div'); root.className = 'cr-root cr-cine';
    root.innerHTML = `
      <div class="cr-stage">
        <div class="cr-card">
          <div class="cr-frame"><div class="cr-acq">STANDBY</div></div>
          <div class="cr-caps"></div>
          <div class="cr-glow"></div>
          <i class="cr-br tl"></i><i class="cr-br tr"></i><i class="cr-br bl"></i><i class="cr-br brr"></i>
          <div class="cr-hud top"><span class="dot"></span><span class="cr-hud-id"></span></div>
          <div class="cr-hud bottom">TURBOBREAK // DRIVER FILE</div>
        </div>
      </div>
      <div class="cr-info">
        <div class="cr-num"></div>
        <div class="cr-kicker"></div>
        <h1 class="cr-name"></h1>
        <div class="cr-rule"></div>
        <div class="cr-team"></div>
        <div class="cr-stats"></div>
      </div>`;
    this.container.appendChild(root);
    const $ = (s) => root.querySelector(s);
    this.el = { root, stage: $('.cr-stage'), card: $('.cr-card'), frame: $('.cr-frame'), caps: [], capsBox: $('.cr-caps'), num: $('.cr-num'),
      kicker: $('.cr-kicker'), name: $('.cr-name'), team: $('.cr-team'), statsBox: $('.cr-stats'), hudId: $('.cr-hud-id'), stats: [] };
  }

  _fillDom() {
    const c = this.c, el = this.el;
    el.root.style.setProperty('--accent', c.accent ?? '#e0141c');
    el.frame.style.setProperty('--ar', c.aspect ?? 1.6);
    el.num.textContent = c.number ?? '';
    el.hudId.textContent = `LIVE · ${c.id.toUpperCase()}`;
    el.name.innerHTML = '';
    const first = document.createElement('span'); first.className = 'cr-steel'; first.textContent = c.first;
    const last = document.createElement('span'); last.className = 'cr-steel cr-hot'; last.textContent = ' ' + c.last;
    el.name.append(first, last);
    el.name.setAttribute('aria-label', `${c.first} ${c.last}`);
    el.capsBox.innerHTML = '';
    el.caps = (c.captions ?? []).map((cap) => {
      const d = document.createElement('div'); d.className = 'cr-cap'; d.textContent = cap.text;
      el.capsBox.appendChild(d); return d;
    });
    el.statsBox.innerHTML = '';
    el.stats = c.stats.map(([label, value]) => {
      const row = document.createElement('div'); row.className = 'cr-stat';
      row.innerHTML = '<span class="l"></span><div class="cr-bar"><i></i></div><span class="v">0</span>';
      row.querySelector('.l').textContent = label;
      el.statsBox.appendChild(row);
      return { row, bar: row.querySelector('i'), val: row.querySelector('.v'), value: Math.max(0, Math.min(100, value)), start: null };
    });
  }

  _buildGL() {
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, premultipliedAlpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.el.frame.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10); this.camera.position.z = 5;

    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        uMap: { value: null }, uGrid: { value: new THREE.Vector2(1, 1) }, uFrameSize: { value: new THREE.Vector2(1, 1) },
        uFrameA: { value: 0 }, uFrameB: { value: 0 }, uMix: { value: 0 },
        uCam: { value: new THREE.Vector3(0.5, 0.5, 1) }, uPan: { value: new THREE.Vector2() },
        uTime: { value: 0 }, uReveal: { value: 0 }, uGlitch: { value: 0 }, uSweep: { value: -1 }, uFlash: { value: 0 },
        uSharpen: { value: 0.3 }, uBeat: { value: 0 }, uScan: { value: 0.05 },
        uBlur: { value: 0 }, uBars: { value: 0 }, uStreak: { value: 0 }, uGrade: { value: 1 },
        uAccent: { value: new THREE.Color('#e0141c') },
      },
    });
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.scene.add(this.plane);

    const N = 70, seed = new Float32Array(N * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.embers = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAspect: { value: 1.6 }, uPx: { value: 1 }, uOpacity: { value: 0 }, uAccent: { value: new THREE.Color('#e0141c') } },
    }));
    this.embers.frustumCulled = false;
    this.scene.add(this.embers);
  }

  /** Apply class changes to the stage without its glide (for reset / skip). */
  _snap(fn) {
    const r = this.el.root;
    r.classList.add('cr-snap');
    if (fn) fn(); else r.classList.remove('cr-cine');
    void r.offsetWidth;
    r.classList.remove('cr-snap');
  }

  _resize() {
    const root = this.el.root, stage = this.el.stage;
    const w = this.el.frame.clientWidth, h = this.el.frame.clientHeight;
    if (!w || !h) return;
    // where the opening plays: the middle of the container, as big as fits
    const rw = root.clientWidth, rh = root.clientHeight;
    const cs = Math.min(this.cinemaScale, (0.96 * rw) / stage.offsetWidth, (0.9 * rh) / stage.offsetHeight);
    root.style.setProperty('--cs', cs.toFixed(4));
    root.style.setProperty('--cx', `${(rw / 2 - (stage.offsetLeft + stage.offsetWidth / 2)).toFixed(1)}px`);
    root.style.setProperty('--cy', `${(rh / 2 - (stage.offsetTop + stage.offsetHeight / 2)).toFixed(1)}px`);
    // render at the enlarged size so the opening stays crisp
    const dpr = Math.min(2, window.devicePixelRatio || 1) * Math.max(1, cs);
    this.renderer.setPixelRatio(Math.min(dpr, 2.5, 2400 / w));
    this.renderer.setSize(w, h, false);
    const a = w / h;
    this.camera.left = -a; this.camera.right = a; this.camera.updateProjectionMatrix();
    this.plane.scale.set(a, 1, 1);
    this.embers.material.uniforms.uAspect.value = a;
    this.embers.material.uniforms.uPx.value = this.renderer.getPixelRatio() * Math.max(0.8, w / 700);
  }

  _bindTilt() {
    const root = this.el.root, card = this.el.card, pan = this.mat.uniforms.uPan.value;
    const move = (e) => {
      if (root.classList.contains('cr-cine')) return;
      const r = card.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width - 0.5), y = ((e.clientY - r.top) / r.height - 0.5);
      const k = Math.min(1, 1.6 / Math.max(1, Math.hypot(x, y) * 2));      // softer far away from the card
      card.style.transform = `rotateY(${(x * 9 * k).toFixed(2)}deg) rotateX(${(-y * 7 * k).toFixed(2)}deg)`;
      pan.set(-x * 0.012 * k, y * 0.012 * k);
    };
    const leave = () => { card.style.transform = ''; pan.set(0, 0); };
    root.addEventListener('pointermove', move); root.addEventListener('pointerleave', leave);
    this._unbindTilt = () => { root.removeEventListener('pointermove', move); root.removeEventListener('pointerleave', leave); };
  }
}
