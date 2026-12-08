// Oil refinery at night in a storm: the pursuit level.
//
//   const level = buildRefinery(scene, { bounds: 200 });
//   level.pillars        // round obstacles [{x, z, r}] for physics and police sight lines
//   level.update(dt, camera, flash)   // every frame: rain, flare flame, blinking lights
//
// Layout: asphalt roads on a 70 m grid; between them, concrete pads with tank
// farms (tanks in concrete bund walls), distillation columns, pipe racks and a
// flare stack. Lit by orange sodium lamps, the flare and lightning.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// small seeded random, so the refinery is the same every run
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function canvasTex(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const speckle = (g, w, h, n, alpha, size = 2) => {
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
};

export function buildRefinery(scene, { bounds = 200, seed = 7 } = {}) {
  const R = rng(seed), rand = (a, b) => a + R() * (b - a);
  const pillars = [];
  const blinkers = [];
  const group = new THREE.Group(); group.name = 'Refinery'; scene.add(group);
  const CELL = 70, ROAD_W = 14;
  const roads = []; for (let c = -bounds + 25; c < bounds; c += CELL) roads.push(c);   // road centre lines (both axes)

  // ---------------- ground: weathered concrete everywhere ----------------
  // One texture tile covers 8 x 8 slabs (48 m) with faint saw-cut joints, per-slab
  // shade, repairs, cracks, tyre marks and oil. A second, much larger blotch layer
  // darkens it unevenly across the whole site so no repeating grid shows.
  {
    const SLABS = 8, TILE_M = 48;
    const map = canvasTex(2048, 2048, (g, w, h) => {
      const s = w / SLABS;
      g.fillStyle = '#6a6b6c'; g.fillRect(0, 0, w, h);
      // each slab poured a little differently
      for (let i = 0; i < SLABS; i++) for (let j = 0; j < SLABS; j++) {
        const v = Math.random() * 18 - 9;
        g.fillStyle = `rgb(${106 + v},${107 + v},${108 + v})`; g.fillRect(i * s, j * s, s, s);
        // trowel / weathering mottling inside the slab
        for (let k = 0; k < 14; k++) {
          const x = i * s + Math.random() * s, y = j * s + Math.random() * s, r = 20 + Math.random() * 90;
          const gr = g.createRadialGradient(x, y, 0, x, y, r);
          const d = Math.random() < 0.5 ? '0,0,0' : '255,255,255';
          gr.addColorStop(0, `rgba(${d},${Math.random() * 0.07})`); gr.addColorStop(1, `rgba(${d},0)`);
          g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
        }
      }
      speckle(g, w, h, 160000, 0.1, 2);
      speckle(g, w, h, 30000, 0.18, 1);
      // patched repairs
      for (let k = 0; k < 5; k++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,40,40' : '150,150,150'},0.18)`; g.fillRect(Math.random() * w, Math.random() * h, 60 + Math.random() * 200, 40 + Math.random() * 160); }
      // hairline cracks
      g.strokeStyle = 'rgba(25,25,25,0.45)'; g.lineWidth = 1.2;
      for (let k = 0; k < 40; k++) {
        let x = Math.random() * w, y = Math.random() * h, a = Math.random() * Math.PI * 2;
        g.beginPath(); g.moveTo(x, y);
        for (let n = 0; n < 6 + Math.random() * 14; n++) { a += (Math.random() - 0.5) * 1.2; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); }
        g.stroke();
      }
      // tyre marks and oil
      for (let k = 0; k < 10; k++) {
        g.strokeStyle = `rgba(10,10,10,${0.08 + Math.random() * 0.12})`; g.lineWidth = 14 + Math.random() * 8;
        const x = Math.random() * w, y = Math.random() * h, r = 150 + Math.random() * 500, a = Math.random() * 6;
        g.beginPath(); g.arc(x, y, r, a, a + 0.4 + Math.random() * 0.8); g.stroke();
      }
      for (let k = 0; k < 9; k++) {
        const x = Math.random() * w, y = Math.random() * h, r = 20 + Math.random() * 70;
        const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(12,10,8,0.5)'); gr.addColorStop(1, 'rgba(12,10,8,0)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * (0.4 + Math.random() * 0.6), Math.random() * 3, 0, Math.PI * 2); g.fill();
      }
      // saw-cut joints: thin, soft, slightly dirty (not drawn lines on a grid)
      for (let i = 1; i <= SLABS; i++) {
        const p = i * s;
        for (const [x0, y0, x1, y1] of [[p, 0, p, h], [0, p, w, p]]) {
          g.strokeStyle = 'rgba(30,30,30,0.35)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
          g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = 9; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        }
      }
    });
    const roughnessMap = canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 16; k++) {     // puddles: smoother, so they reflect the lights
        const x = Math.random() * w, y = Math.random() * h, r = 30 + Math.random() * 110;
        const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(60,60,60,0.85)'); gr.addColorStop(0.7, 'rgba(60,60,60,0.5)'); gr.addColorStop(1, 'rgba(60,60,60,0)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * (0.4 + Math.random() * 0.5), Math.random() * 3, 0, Math.PI * 2); g.fill();
      }
      speckle(g, w, h, 30000, 0.2);
    }, { srgb: false });
    const size = bounds * 2 + 80;
    map.repeat.set(size / TILE_M, size / TILE_M);
    roughnessMap.repeat.set(size / 71, size / 71);          // a different period than the colour, so they don't line up
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ map, roughnessMap, roughness: 0.85, metalness: 0.08, color: 0xa4a7aa }));
    ground.rotation.x = -Math.PI / 2; group.add(ground);
    // site-wide grime: big soft blotches, stretched once over everything
    const grime = canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 260; k++) {
        const x = Math.random() * w, y = Math.random() * h, r = 10 + Math.random() * 70;
        const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${0.1 + Math.random() * 0.35})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }, { srgb: false });
    grime.wrapS = grime.wrapT = THREE.ClampToEdgeWrapping;
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ color: 0x050403, alphaMap: grime, transparent: true, opacity: 0.6, depthWrite: false }));
    dirt.rotation.x = -Math.PI / 2; dirt.position.y = 0.004; group.add(dirt);
  }

  // ---------------- asphalt roads with markings ----------------
  {
    const map = canvasTex(256, 1024, (g, w, h) => {
      g.fillStyle = '#1b1c1e'; g.fillRect(0, 0, w, h);
      speckle(g, w, h, 20000, 0.18, 1.5);
      for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(0,0,0,${0.15 + Math.random() * 0.2})`; g.fillRect(w * (0.25 + Math.random() * 0.5) - 14, Math.random() * h, 28, 120 + Math.random() * 300); } // tyre-worn tracks
      g.fillStyle = 'rgba(225,225,215,0.75)'; g.fillRect(10, 0, 6, h); g.fillRect(w - 16, 0, 6, h);          // edge lines
      g.fillStyle = 'rgba(230,180,40,0.8)'; for (let y = 0; y < h; y += 128) g.fillRect(w / 2 - 4, y, 8, 70); // dashed centre line
    }, { repeat: [1, 1] });
    const roughnessMap = canvasTex(128, 512, (g, w, h) => { g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, w, h); for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(10,10,10,${0.5 + Math.random() * 0.4})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 30, 20 + Math.random() * 60, 0, 0, Math.PI * 2); g.fill(); } }, { srgb: false });
    const len = bounds * 2;
    const mat = new THREE.MeshStandardMaterial({ map, roughnessMap, roughness: 0.6, metalness: 0.2 });
    map.repeat.set(1, len / 56); roughnessMap.repeat.set(1, len / 40);
    for (const c of roads) for (const along of ['x', 'z']) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, len), mat);
      m.rotation.x = -Math.PI / 2; if (along === 'x') m.rotation.z = Math.PI / 2;
      if (along === 'x') m.position.set(0, 0.014, c); else m.position.set(c, 0.012, 0);
      group.add(m);
    }
  }

  // ---------------- materials ----------------
  const steelTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#b9bcbf'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 64) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, 0, 2, h); }                // panel seams
    for (let y = 0; y < h; y += 85) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, y, w, 3); }               // weld rings
    for (let k = 0; k < 40; k++) {                                                                              // rust streaks from the top
      const x = Math.random() * w, l = 60 + Math.random() * 300;
      const gr = g.createLinearGradient(0, 0, 0, l); gr.addColorStop(0, 'rgba(110,55,20,0.45)'); gr.addColorStop(1, 'rgba(110,55,20,0)');
      g.fillStyle = gr; g.fillRect(x, 0, 2 + Math.random() * 5, l);
    }
    for (let k = 0; k < 25; k++) { g.fillStyle = 'rgba(20,20,20,0.15)'; g.fillRect(Math.random() * w, h - 40 - Math.random() * 80, 3, 40 + Math.random() * 80); } // grime at the base
    speckle(g, w, h, 9000, 0.08);
  }, { repeat: [3, 1] });
  const steel = new THREE.MeshStandardMaterial({ map: steelTex, roughness: 0.55, metalness: 0.55 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x3c4046, roughness: 0.5, metalness: 0.75 });
  const yellowSteel = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.6, metalness: 0.4 });
  const concreteTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#8d8e8f'; g.fillRect(0, 0, w, h); speckle(g, w, h, 9000, 0.15); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, h - 40, w, 40); }, { repeat: [12, 1] });
  const concrete = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.9, metalness: 0.05 });
  const redLight = new THREE.MeshBasicMaterial({ color: 0xff1a10 });
  const sodium = new THREE.MeshBasicMaterial({ color: 0xffb060 });

  // geometry collectors: many small parts merged into a few meshes
  const parts = new Map();   // material -> [geometry]
  const put = (geo, mat, x = 0, y = 0, z = 0, ry = 0) => {
    geo.rotateY(ry); geo.translate(x, y, z);
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(geo.index ? geo.toNonIndexed() : geo);
  };
  const keepUV = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; };

  // ---------------- tank farm: tank + bund wall + stairs ----------------
  const tank = (x, z, r, h) => {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48, 1, true), steel); t.position.set(x, h / 2, z); group.add(t);
    put(keepUV(new THREE.ConeGeometry(r * 1.02, r * 0.22, 48)), steel, x, h + r * 0.11, z);              // shallow cone roof
    put(keepUV(new THREE.TorusGeometry(r, 0.12, 6, 48).rotateX(Math.PI / 2)), darkSteel, x, h + 0.05, z); // roof rim / handrail
    // spiral stair up the side: steps on a helix
    const turns = 0.55, steps = Math.round(h * 2.2);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * turns * Math.PI * 2, y = (i / steps) * h;
      const sx = x + Math.cos(a) * (r + 0.55), sz = z + Math.sin(a) * (r + 0.55);
      put(keepUV(new THREE.BoxGeometry(1.0, 0.06, 0.32)), yellowSteel, sx, y + 0.3, sz, -a);
    }
    // bund wall: low concrete ring a few metres out
    const br = r + 3.2;
    put(keepUV(new THREE.CylinderGeometry(br, br, 1.0, 64, 1, true)), concrete, x, 0.5, z);
    put(keepUV(new THREE.CylinderGeometry(br - 0.3, br - 0.3, 1.0, 64, 1, true)), concrete, x, 0.5, z);
    put(keepUV(new THREE.RingGeometry(br - 0.3, br, 64).rotateX(-Math.PI / 2)), concrete, x, 1.0, z);
    pillars.push({ x, z, r: br });
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), redLight); l.position.set(x, h + r * 0.22 + 0.3, z); group.add(l); blinkers.push(l);
  };

  // ---------------- distillation column with platforms and a ladder ----------------
  const column = (x, z, r, h) => {
    put(keepUV(new THREE.CylinderGeometry(r, r, h, 28)), steel, x, h / 2, z);
    put(keepUV(new THREE.SphereGeometry(r, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2)), steel, x, h, z);
    for (let y = 6; y < h - 2; y += 7) {
      put(keepUV(new THREE.RingGeometry(r, r + 1.2, 28).rotateX(-Math.PI / 2)), darkSteel, x, y, z);      // grating
      put(keepUV(new THREE.TorusGeometry(r + 1.2, 0.05, 4, 28).rotateX(Math.PI / 2)), yellowSteel, x, y + 1.05, z); // handrail
    }
    put(keepUV(new THREE.BoxGeometry(0.5, h, 0.08)), yellowSteel, x + r + 0.3, h / 2, z);                 // ladder
    // pipes running down the column
    put(keepUV(new THREE.CylinderGeometry(0.22, 0.22, h, 8)), darkSteel, x - r - 0.35, h / 2, z + 0.3);
    put(keepUV(new THREE.CylinderGeometry(0.16, 0.16, h * 0.8, 8)), darkSteel, x, h * 0.4, z - r - 0.3);
    pillars.push({ x, z, r: r + 1.3 });
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), redLight); l.position.set(x, h + r + 0.3, z); group.add(l); blinkers.push(l);
  };

  // horizontal pressure vessel on two saddles
  const vessel = (x, z, r, len, ry) => {
    put(keepUV(new THREE.CapsuleGeometry(r, len, 8, 20).rotateZ(Math.PI / 2)), steel, x, r + 0.8, z, ry);
    for (const s of [-1, 1]) put(keepUV(new THREE.BoxGeometry(0.6, r + 0.8, r * 1.6)), concrete, x + Math.cos(ry) * s * len * 0.35, (r + 0.8) / 2, z - Math.sin(ry) * s * len * 0.35, ry);
    for (const s of [-1, 0, 1]) pillars.push({ x: x + Math.cos(ry) * s * len * 0.4, z: z - Math.sin(ry) * s * len * 0.4, r: r + 0.4 });
  };

  // pipe rack: steel frames every 8 m carrying a bundle of pipes, along a line
  const rack = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0), n = Math.floor(len / 8);
    const nx = Math.sin(ry), nz = Math.cos(ry);            // across the rack
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      for (const s of [-1, 1]) { put(keepUV(new THREE.BoxGeometry(0.3, 6.5, 0.3)), darkSteel, x + nx * s * 2.2, 3.25, z + nz * s * 2.2); pillars.push({ x: x + nx * s * 2.2, z: z + nz * s * 2.2, r: 0.3 }); }
      put(keepUV(new THREE.BoxGeometry(0.25, 0.3, 4.8)), darkSteel, x, 6.4, z, ry);
      put(keepUV(new THREE.BoxGeometry(0.25, 0.3, 4.8)), darkSteel, x, 4.4, z, ry);
    }
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    [[-1.6, 6.8, 0.35], [-0.7, 6.85, 0.4], [0.3, 6.8, 0.3], [1.3, 6.9, 0.5], [-1.2, 4.8, 0.3], [0.6, 4.85, 0.35]].forEach(([o, y, r]) =>
      put(keepUV(new THREE.CylinderGeometry(r, r, len, 10).rotateZ(Math.PI / 2)), o === 1.3 ? yellowSteel : steel, mx + nx * o, y, mz + nz * o, ry));
  };

  // ---------------- lay out the pads ----------------
  const pads = [];
  for (let gx = -2; gx <= 2; gx++) for (let gz = -2; gz <= 2; gz++) pads.push([gx * CELL, gz * CELL, gx, gz]);   // pad centres sit between the roads
  let flarePos = null;
  for (const [cx, cz, gx, gz] of pads) {
    if (gx === 0 && gz === 0) continue;                              // the open loading yard: start area
    const kind = (gx === 2 && gz === -2) ? 'flare' : (Math.abs(gx) + Math.abs(gz)) % 3 === 0 ? 'process' : R() < 0.75 ? 'tanks' : 'process';
    if (kind === 'tanks') {
      if (R() < 0.4) tank(cx, cz, rand(11, 13), rand(12, 16));
      else for (const [ox, oz] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) if (R() < 0.85) tank(cx + ox, cz + oz, rand(5, 6.5), rand(8, 12));
    } else if (kind === 'process') {
      column(cx - 8, cz - 6, rand(1.6, 2.2), rand(30, 42));
      column(cx + 6, cz - 10, rand(1.2, 1.7), rand(22, 30));
      if (R() < 0.7) column(cx + 9, cz + 8, rand(1.4, 2), rand(26, 36));
      vessel(cx - 6, cz + 12, 1.3, 9, 0);
      rack(cx - 22, cz + 4, cx + 22, cz + 4);
    } else {
      flarePos = { x: cx, z: cz };
    }
  }
  // pipe racks alongside two of the main roads
  rack(roads[1] + 11, -bounds + 30, roads[1] + 11, bounds - 30);
  rack(-bounds + 30, roads[3] - 11, bounds - 30, roads[3] - 11);

  // ---------------- flare stack: tall tower with a burning flame on top ----------------
  let flame = null, flareLight = null;
  if (flarePos) {
    const H = 58, { x, z } = flarePos;
    put(keepUV(new THREE.CylinderGeometry(0.7, 1.1, H, 14)), darkSteel, x, H / 2, z);
    for (let y = 10; y < H; y += 12) put(keepUV(new THREE.TorusGeometry(1.4, 0.06, 4, 16).rotateX(Math.PI / 2)), yellowSteel, x, y, z);
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; put(keepUV(new THREE.CylinderGeometry(0.05, 0.05, 40, 4).rotateZ(0.5).rotateY(a)), darkSteel, x + Math.cos(a) * 10, 18, z + Math.sin(a) * 10); } // guy wires
    pillars.push({ x, z, r: 1.6 });
    const ftex = canvasTex(128, 256, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h * 0.75, 2, w / 2, h * 0.6, h * 0.55);
      gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,190,70,0.9)'); gr.addColorStop(0.6, 'rgba(255,90,10,0.5)'); gr.addColorStop(1, 'rgba(120,20,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }, { repeat: [1, 1] });
    flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: ftex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    flame.position.set(x, H + 5, z); flame.scale.set(7, 14, 1); group.add(flame);
    flareLight = new THREE.PointLight(0xff8a30, 900, 260, 1.6); flareLight.position.set(x, H + 4, z); group.add(flareLight);
  }

  // ---------------- sodium street lamps along the roads ----------------
  {
    let lights = 0;
    for (const c of roads) for (let p = -bounds + 25 + CELL / 2; p < bounds; p += CELL) {
      for (const [x, z] of [[c + ROAD_W / 2 + 1, p], [p, c - ROAD_W / 2 - 1]]) {
        if (pillars.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 1.5)) continue;
        put(keepUV(new THREE.CylinderGeometry(0.1, 0.16, 10, 8)), darkSteel, x, 5, z);
        const ax = x === c + ROAD_W / 2 + 1 ? -1 : 0, az = ax ? 0 : 1;
        put(keepUV(new THREE.BoxGeometry(ax ? 2.2 : 0.12, 0.12, az ? 2.2 : 0.12)), darkSteel, x + ax * 1.1, 10, z + az * 1.1);
        put(keepUV(new THREE.BoxGeometry(0.7, 0.16, 0.35)), sodium, x + ax * 2.1, 9.9, z + az * 2.1);
        pillars.push({ x, z, r: 0.3 });
        if (lights < 10 && Math.abs(x) < 120 && Math.abs(z) < 120 && R() < 0.6) {
          const l = new THREE.PointLight(0xff9a40, 110, 45, 1.5); l.position.set(x + ax * 2.1, 9.4, z + az * 2.1); group.add(l); lights++;
        }
      }
    }
  }

  // ---------------- perimeter: concrete jersey barrier with a chain-link fence ----------------
  {
    const shape = new THREE.Shape([new THREE.Vector2(-0.4, 0), new THREE.Vector2(0.4, 0), new THREE.Vector2(0.15, 0.3), new THREE.Vector2(0.12, 1.0), new THREE.Vector2(-0.12, 1.0), new THREE.Vector2(-0.15, 0.3)]);
    const fenceTex = canvasTex(128, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(170,175,180,0.9)'; g.lineWidth = 2;
      for (let i = -h; i < w; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.moveTo(i + h, 0); g.lineTo(i, h); g.stroke(); }
    }, { repeat: [bounds, 1.5] });
    const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 });
    const L = bounds * 2;
    for (const [x, z, ry] of [[bounds + 0.4, 0, Math.PI / 2], [-bounds - 0.4, 0, Math.PI / 2], [0, bounds + 0.4, 0], [0, -bounds - 0.4, 0]]) {
      const g = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false }); g.translate(0, 0, -L / 2);
      g.rotateY(Math.PI / 2);   // run along X
      put(keepUV(g), concrete, x, 0, z, ry);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(L, 3), fenceMat); f.position.set(x, 2.5, z); f.rotation.y = ry; group.add(f);
      for (let p = -bounds; p <= bounds; p += 6) put(keepUV(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6)), darkSteel, ry ? x : p, 2.5, ry ? p : z);
    }
  }

  // merge everything collected into one mesh per material
  for (const [mat, geos] of parts) group.add(new THREE.Mesh(mergeGeometries(geos, false), mat));

  // ---------------- rain: streaks falling around the camera ----------------
  const RAIN = 5000, BOX = { x: 70, y: 36, z: 70 };
  const rainPos = new Float32Array(RAIN * 6), drops = new Float32Array(RAIN * 3);
  for (let i = 0; i < RAIN; i++) { drops[i * 3] = (R() - 0.5) * BOX.x; drops[i * 3 + 1] = R() * BOX.y; drops[i * 3 + 2] = (R() - 0.5) * BOX.z; }
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0x9aa8bc, transparent: true, opacity: 0.22, depthWrite: false });
  const rain = new THREE.LineSegments(rainGeo, rainMat); rain.frustumCulled = false; group.add(rain);
  const WIND = { x: 3.5, z: 1.5 }, FALL = 26, STREAK = 0.045;

  let t = 0;
  function update(dt, camera, flash = 0) {
    t += dt;
    // rain: drops live in a box that follows the camera
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    for (let i = 0; i < RAIN; i++) {
      let x = drops[i * 3] + WIND.x * dt, y = drops[i * 3 + 1] - FALL * dt, z = drops[i * 3 + 2] + WIND.z * dt;
      if (y < 0) { y += BOX.y; x = (R() - 0.5) * BOX.x; z = (R() - 0.5) * BOX.z; }
      if (x > BOX.x / 2) x -= BOX.x; if (z > BOX.z / 2) z -= BOX.z;
      drops[i * 3] = x; drops[i * 3 + 1] = y; drops[i * 3 + 2] = z;
      const wx = Math.floor((cx - x) / BOX.x + 0.5) * BOX.x + x, wz = Math.floor((cz - z) / BOX.z + 0.5) * BOX.z + z;  // nearest copy of this drop to the camera
      const wy = y + cy - BOX.y * 0.35;
      const o = i * 6;
      rainPos[o] = wx; rainPos[o + 1] = wy; rainPos[o + 2] = wz;
      rainPos[o + 3] = wx - WIND.x * STREAK; rainPos[o + 4] = wy + FALL * STREAK; rainPos[o + 5] = wz - WIND.z * STREAK;
    }
    rainGeo.attributes.position.needsUpdate = true;
    rainMat.opacity = 0.2 + flash * 0.4;
    // flare flicker
    if (flame) {
      const f = 0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 5.3) + 0.08 * Math.sin(t * 41);
      flame.scale.set(6.5 * f, 13 * (0.9 + 0.2 * Math.sin(t * 9.1)), 1);
      flame.material.rotation = Math.sin(t * 1.3) * 0.12 - 0.15;   // leaning in the wind
      flareLight.intensity = 900 * f;
    }
    // aviation lights blink
    const on = (t % 1.6) < 0.25;
    for (const b of blinkers) b.visible = on;
  }

  return { pillars, update, group, roads };
}
