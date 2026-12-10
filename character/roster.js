// Characters for CharacterReveal (character/character-reveal.js).
//
// Each entry is one character. To add one:
//   1. Pack their pose sheets (grids of frames with dark gutters and baked-in
//      frame numbers, the way image generators lay them out). Several angles
//      are stacked into one atlas, in the order given:
//        python tools/pack-character-sheet.py front.png left.png right.png character/<id>/sheet.jpg --cols 5 --rows 4 --erase-labels
//      It prints the frame size: aspect = width / height.
//   2. Copy an entry below and change the text, shots and stats.
//
// Frames are counted from 0 within each angle (sequence), left to right, top to bottom.
//   sequences   first atlas frame of each angle
//   shots       the opening, cut like a film trailer. Each shot plays `frames`
//               [first, last] of one angle at an even speed until the next shot
//               (neighbouring frames are cross-faded on every screen refresh).
//               cam: [[x, y, zoom] at the start, [x, y, zoom] at the end]; x, y is
//               the point in the frame the camera looks at (0..1 from the top left),
//               zoom 1 = the whole frame.
//               cut: how the shot starts: 'glitch' (dissolve in), 'flash', 'whip'
//               (whip pan), 'title' (the hero shot: the card opens, the profile comes in).
//   blend       part of each step spent cross-fading to the next drawing (default 0.25;
//               higher = softer but can show a double image when drawings don't line up)
//   idle        [first, last] of the front angle, played back and forth after the reveal
//   title       time (s) in the music of the hero shot; beat: one beat (s).
//               The name, team line and stats follow on the beats after it.

const here = (p) => new URL(p, import.meta.url).href;

export const ROSTER = {
  'vera-aloe': {
    id: 'vera-aloe',
    first: 'VERA',
    last: 'ALOE',
    number: '01',
    team: 'TURBOBREAK RACING',
    role: 'GETAWAY DRIVER',
    accent: '#e0141c',
    sheet: here('./vera-aloe/sheet.jpg'),
    cols: 5, rows: 12,
    aspect: 343 / 214,
    sequences: { front: 0, left: 20, right: 40 },
    // Theme music: 17.5 s = 8 bars at ~109.6 bpm, loops cleanly.
    // Cuts land on its strong hits: 2.21 (bar 2), 3.31, 4.40 (bar 3).
    bgm: here('./vera-aloe/bgm.mp3'),
    bgmVolume: 0.8,
    title: 4.40, beat: 0.547,
    shots: [
      { at: 0.00, seq: 'left',  frames: [0, 11],  cam: [[0.56, 0.50, 1.35], [0.64, 0.34, 1.95]], cut: 'glitch' },
      { at: 2.21, seq: 'right', frames: [5, 16],  cam: [[0.30, 0.42, 1.75], [0.46, 0.34, 1.6]],  cut: 'flash' },
      { at: 3.31, seq: 'front', frames: [2, 13],  cam: [[0.44, 0.27, 2.6],  [0.44, 0.36, 1.55]], cut: 'whip' },
      { at: 4.40, seq: 'front', frames: [13, 19], cam: [[0.45, 0.42, 1.18], [0.5, 0.5, 1.0]],    cut: 'title', dur: 1.4 },
    ],
    captions: [
      { at: 0.55, out: 1.95, text: 'TURBOBREAK RACING PRESENTS' },
      { at: 2.45, out: 3.2, text: 'NO COP HAS EVER CAUGHT HER' },
    ],
    idle: [13, 19], idleFps: 3.5,
    // placeholders: change freely (0..100)
    stats: [
      ['SPEED', 82],
      ['HANDLING', 74],
      ['NERVE', 91],
      ['HEAT', 63],
    ],
  },
};

export function getCharacter(idOrDef) {
  if (typeof idOrDef === 'object' && idOrDef) return idOrDef;
  const c = ROSTER[idOrDef];
  if (!c) throw new Error(`CharacterReveal: no character "${idOrDef}" in ROSTER`);
  return c;
}
