# Reusable modules

Three self-contained ES modules (three.js r170 + Web Audio). Copy the folders into another game and import what you need.

| Need | Copy | Import |
|---|---|---|
| The car (3D model, wheels, lights, exhaust flames) | `car/` | `import { Car } from './car/car.js'` |
| Car sound (V8 engine, siren, air horn) | `audio/audio-bus.js`, `audio/car-sound.js`, `audio/one1-engine-worklet.js` | `import { CarSound } from './audio/car-sound.js'` |
| AI police voice (dispatcher radio, officer loudspeaker) | `audio/audio-bus.js`, `audio/police-voice.js`, `audio/police-lines.js`, `audio/voice/` | `import { PoliceVoice } from './audio/police-voice.js'` |
| Movie stingers (chase start / end) | `audio/audio-bus.js`, `audio/cinematic.js` | `import { Cinematic } from './audio/cinematic.js'` |
| Driving: arcade physics, nitro, ramming and damage | `car/vehicle-physics.js` | `import { Vehicle, GETAWAY, INTERCEPTOR, collideVehicles, collideStatic } from './car/vehicle-physics.js'` |
| Police driver AI (patrol, spot, chase, ram, search) | `car/police-ai.js` + `car/vehicle-physics.js` | `import { PoliceAI } from './car/police-ai.js'` |
| Police teamwork (shared sightings, backup, ram / flank / block roles) | `car/police-dispatch.js` + `car/police-ai.js` | `import { Dispatch } from './car/police-dispatch.js'` |
| Game sounds (crash, tyre screech, nitro) | `audio/audio-bus.js`, `audio/sfx.js` | `import { Sfx } from './audio/sfx.js'` |
| Police helicopter sound (rotor wop-wop, turbine, downwash; never shown) | `audio/helicopter-sound.js` | `import { HelicopterSound } from './audio/helicopter-sound.js'` |
| Helicopter searchlight (blue-white spot + beam in the rain) | `background/heli-searchlight.js` | `import { HeliSearchlight } from './background/heli-searchlight.js'` |
| Crash effects (spark streaks, flash, grinding smoke) | `car/impact-fx.js` | `import { ImpactFX } from './car/impact-fx.js'` |
| Oil refinery level (concrete pads, asphalt roads, tanks, columns, pipe racks, flare, rain) | `background/refinery.js` | `import { buildRefinery } from './background/refinery.js'` |
| Storm ambience (wind, surf, thunder, rain) | `audio/audio-bus.js`, `audio/storm-ambience.js` | `import { StormAmbience } from './audio/storm-ambience.js'` |
| Character profile reveal (animated driver card, name, stats, theme music) | `character/`, `audio/audio-bus.js`, `audio/cinematic.js` | `import { CharacterReveal } from './character/character-reveal.js'` |

`background/koenigsegg-scene.js` is the bridge level from `koenigsegg.html`. It is not needed by the modules above.

Pages must be served over http (not opened as a file), because the engine uses an AudioWorklet. Use `node tools/serve.mjs` (localhost only, never serves `.env.local`).

## Minimal setup

```js
import { Car } from './car/car.js';
import { AudioBus } from './audio/audio-bus.js';
import { CarSound } from './audio/car-sound.js';
import { StormAmbience } from './audio/storm-ambience.js';

const bus = new AudioBus();                 // one per game: master volume + soft clipper
const engine = new CarSound(bus);
const car = new Car({ paint: '#0d0e10', accent: '#d0101a' });
car.attachSound(engine);                    // exhaust pops -> flames, rpm -> body shake
scene.add(car.root);

const ambience = new StormAmbience(bus, { surf: 0 });  // per level; surf 0 = no sea
bus.unlockOnGesture(() => ambience.start());           // audio may only start after a click/key

// on a click / key: await engine.start(); car.welcome();

// every frame
engine.throttle(gas);            // 0..1
engine.setRpm(gearboxRpm);       // rpm from your wheels; null = parked / free-rev
car.root.position.copy(pos);     // your physics moves car.root
car.root.rotation.y = heading;
car.speed = speedMps;            // rolls the wheels
car.steer = steerRad;            // turns the front wheels (+ = left)
car.update(dt);
```

## Car (`car/car.js`)

- `car.root`: the group you move. The car faces +X, ground at y = 0, metres.
- `car.speed`, `car.steer`, `car.update(dt)`
- `setColors(paint, accent)`, `setLights(on)`, `setDRLColor(hex)`, `welcome()`
- `setBeacons(mode)`: light bar `'off' | 'cruise' | 'quad' | 'alternate' | 'sweep' | 'strobe'` (`BEACON_MODES`); `car.beaconMode` reads it back
- `setWigWag(true | false | 'auto')`: headlights flash left/right and tail lamps flash opposite; `'auto'` (default) turns it on with the flashing modes
- `car.flames.burst(amp, bang)` fires the exhaust by hand
- `attachSound(carSound)`, `dispose()`
- Options: `{ paint, accent, contactShadow: true, police: true }`. `police: false` gives a civilian car with no livery and no light bar.
- Building a car takes about 3–5 s (it used to take about 40 s, before the body raycasts were split into chunks). Another car in the same colours takes under 1 s: the body textures, the shell fitting raycasts and the POLICE decals are cached and reused.
- The paint looks best with `scene.environment` set (any HDR or `RoomEnvironment`).

## CarSound (`audio/car-sound.js`)

- `start()`, `stop()`, `running`, `throttle(0..1)`, `setRpm(rpm | null)`
- Read back for a HUD: `rpm`, `boost` (0..1), `state` ('off' | 'cranking' | 'running' | 'stopping'), `cut` (on the limiter)
- `duckSiren(true | false, level = 0.18)`: lowers the siren while a voice talks
- `setPosition({ distance, pan, approach })`: places the car relative to the listener (metres, -1..1, m/s towards you). The siren and horn get the Doppler pitch drop, and the whole car gets quieter and duller with distance. `setPosition({})` puts it back. `setDoppler(cents)` sets the pitch shift alone.
- `setSiren('off' | 'wail' | 'yelp' | 'phaser' | 'hilo')` (`SIREN_MODES`), `airHorn(on)`, `revShow()`, `setPops(0..1)`, `setVolume(v)`, `dispose()`
- `onPop = (amp, bang) => {}` (set for you by `car.attachSound`)
- Option `destination`: route the car into a `PannerNode` for 3D positional sound.

## PoliceVoice (`audio/police-voice.js`)

- Lines live in `audio/police-lines.js`, grouped by situation (`weasley.backup`, `mcgregor.pursuit`, `speaker.arrest`, ...): 82 lines. Each line has who, channel (`'radio'` or `'speaker'`) and text. Clips are made with Sarvam text-to-speech: put `SARVAM_API_KEY=...` in `.env.local`, then run `node tools/gen-police-voice.mjs` (only new or edited lines, tracked in `audio/voice/manifest.json`; `--all` redoes every clip). Clips are saved to `audio/voice/<id>.wav`.
- `say(group | id)`: `'weasley.backup'` picks from one group, `'speaker'` from every `speaker.*` group
- `speakerPosition({ distance, pan })`: where the roof loudspeaker is, for a police car that isn't the listener's
- `chat(...groupsOrIds)`: a radio exchange, e.g. `chat('mcgregor.backup', 'weasley.backup')`
- `stop()`, `preload()`, `speaking`, `setVolume(v)`
- `onLine = (line) => {}` / `onEnd = (line) => {}` for subtitles
- Every radio exchange is a call: open-channel static throughout. When McGregor calls, it starts with him dialling a number plus one ring-back tone. When Weasley calls, it starts with a three-beep alert. Then a connect beep, a squelch and roger beep around each line, and a hang-up beep at the end.
- Clips are levelled to the same loudness when they load. While anyone talks, the page lowers the siren (`audio.duckSiren`), the whole car (`audio.duckEngine`) and the storm (`ambience.duck`).
- The radio plays one line at a time and queues the rest of an exchange. The loudspeaker cuts off its current line. A missing clip falls back to the browser's own voice.
- Characters (names in `VOICES`): Weasley, the female dispatcher (radio); McGregor, the male officer (radio, loudspeaker, in the car); Khabib, his partner in the car (male).
- Channels: `radio` (crackly), `speaker` (roof megaphone), `cabin` (McGregor and Khabib talking inside the car, clean and close).
- Scenes (`SCENES`: tea, pakora, rain, samosa, chaistall, monkey, ghost) are whole chit-chat conversations: `playScene(name)`. `scene` gives the one playing, `talking` says the talk channel is busy, and `interrupt()` cuts it.
- In `koenigsegg.html`: engine start, siren on and siren off each start an exchange, R = a random exchange, V = McGregor on the loudspeaker, C = a chit-chat scene. A scene also starts by itself after 25–60 s of quiet patrol. Siren on during a scene: McGregor and Khabib react ("Hold my chai, Khabib!") before Weasley clears the pursuit. The siren drops while either talks. A (or the STORM button) turns the wind, surf and thunder sound on and off.

## Cinematic (`audio/cinematic.js`)

- `pursuit()`: a rising whoosh into a deep hit. `resolve()`: a low chord that fades. `hit()`, `riser(sec)`, `setVolume(v)`. All synthesized.

## StormAmbience (`audio/storm-ambience.js`)

- `start(fadeSec)`, `stop(fadeSec)`, `setVolume(v)`, `setLevel('wind' | 'surf' | 'thunder', v)`, `dispose()`
- `thunder(delaySec, strength0to1)`: call it from your own lightning (delay = distance / 343)
- `startAutoThunder({ min, max, onStrike(strength, delay) })`: random thunder for a level without visual lightning. Use `onStrike` to flash the sky.
- Options: `{ volume, wind, surf, thunder, rain }` to make each level sound different. `rain` (hiss of heavy rain) is 0 unless set.

## Vehicle (`car/vehicle-physics.js`)

- `new Vehicle(spec, { x, z, heading })`. Specs: `GETAWAY` (the player's car: bigger nitro tank), `INTERCEPTOR` (police: faster flat out, armoured, rams 1.6× harder), `SUSPECT` (AI car with no nitro).
- Every frame: set `input = { throttle, brake, steer, handbrake, nitro, reverse }`, then `step(dt)`. Read back `x, z, heading, vx, vz, forward, speed, steer, rpm, gear, slip, health, nitro, boosting, disabled`.
- `collideVehicles(a, b)` separates and bounces two cars and deals damage. `collideStatic(v, pillars, bounds)` handles round obstacles and a square arena. Both return the impact speed and point.

## PoliceAI (`car/police-ai.js`)

- `new PoliceAI(copVehicle, { pillars, bounds, roads, others })`, then `update(dt, playerVehicle)` before `cop.step(dt)`. `roads` = road centre lines (the refinery's `level.roads`); `others` = the other police vehicles, to steer around.
- `state`: `'idle' | 'patrol' | 'respond' | 'chase' | 'search' | 'wrecked'`. It spots you within 95 m in line of sight, leads its aim, rams up close, uses nitro on straights and backs out when stuck (stuck three times: it drives out to the nearest road crossing). After 6 s without anyone seeing you it searches around where you were last seen.
- `patrol()`: drive the road grid at half throttle. `respond(x, z)`: called in by radio, flat out to that point (along the roads when the way is blocked), then search there.
- `role` in a chase: `'ram'` (straight at you), `'flank'` (comes alongside, then hits your side), `'block'` (races ahead along your line and stops across the road).
- Callbacks `onSpot`, `onLost`, `onWrecked`. `canSee(x, z)`.

## Dispatch (`car/police-dispatch.js`)

- `new Dispatch([ai1, ai2, ...], { backupDelay })`, then `update(dt, player)` every frame before the units' `update`.
- Shares what any unit sees with every unit (`lastSeen`). Once a unit is chasing, it calls the others in one by one (`backupDelay` seconds into the pursuit, quicker with each new pursuit), and every 2 s deals roles by distance: nearest rams, next flanks, third blocks.
- `state`: `'quiet' | 'pursuit' | 'search'`. `heat` (pursuits this run), `alive`, `chasing`, `nearest(x, z, filter)`, `reset()`.
- Callbacks `onPursuit(ai)`, `onLost()`, `onBackup(ai)`.

## HelicopterSound (`audio/helicopter-sound.js`)

- `start(fade)`, `stop(fade)`, `setVolume(v)`, `setPosition({ distance, pan, approach })` every frame (distance includes its height; approach adds Doppler).

## HeliSearchlight (`background/heli-searchlight.js`)

- `update(dt, { heli: {x,y,z}, aim: {x,z}, on, flash })` every frame; `locked(x, z)` is true when that ground point is in the spot. The helicopter itself is never drawn.

## ImpactFX (`car/impact-fx.js`)

- `burst(x, z, strength, { dirX, dirZ })`: a short shower of motion-blurred spark streaks (white-hot head, orange tail, gone in under half a second), fanned along the slide direction. It adds an orange flash that lights the cars and the wet ground, plus dark grinding smoke on big hits. Call `update(dt)` every frame.

## Refinery level (`background/refinery.js`)

- `buildRefinery(scene, { bounds, seed })` returns `{ pillars, update(dt, camera, flash), group, roads }`. The layout is the same every run (seeded).
- Concrete slab floor with joints, oil stains and shiny wet puddles. Asphalt roads on a 70 m grid. Tank farms (tanks with rust streaks, spiral stairs and concrete bund walls), distillation columns with platforms, pressure vessels, pipe racks, a burning flare stack that lights the area, orange sodium lamps, blinking aviation lights, a jersey barrier and chain-link fence round the edge, and rain that follows the camera.

## Sfx (`audio/sfx.js`)

- `impact(0..1)` (crunch, thump, metal ring, glass on big hits), `screech(0..1)` every frame, `nitro(on)`.

## CharacterReveal (`character/character-reveal.js`)

- `new CharacterReveal(container, { character: 'vera-aloe', bus })` fills `container` with the profile screen: an animated card (a WebGL canvas showing the character's pose sheet) and the profile beside it (name in steel, team // role, stat bars). Below 860 px wide the profile goes under the card.
- `await reveal.ready`, then `play()` from a click or key (browsers block the music before one). `skip()` jumps to the finished card, `reset()` blanks it, `stop(fade)` fades the music, `setVolume(v)`, `setCharacter(id)` (returns a promise), `dispose()`.
- `state`: `'loading' | 'ready' | 'playing' | 'idle'`. Callbacks `onTitle(c)`, `onDone(c)`, `onEvent(name, c)` (`framed`, `kicker`, `title`, `team`, `stat0`.., `done`).
- The reveal is cut like a film trailer, on the theme music. It opens big in the middle of the screen, letterboxed (2.39:1) with a film grade: a glitch dissolve into a slow push-in on her left profile ("TURBOBREAK RACING PRESENTS"), a flash cut to her right profile with a lens-flare streak ("NO COP HAS EVER CAUGHT HER"), a whip pan into an extreme close-up of her face that pulls back fast, then the hero cut. On the hero cut (the music's third bar, `Cinematic` riser into a hit) the letterbox opens and the picture glides into the card. A beat later the name slams in (flash, shake), then the team line and each stat bar follow on the off-beats, with a tick each. Afterwards the card loops the idle poses, pulses on every beat and glitches briefly every two bars. The card leans towards the pointer (`tilt: false` turns that off).
- Each shot plays a run of poses from one angle while a virtual camera pushes, pulls or tracks across the frame. The camera and effects move on every screen refresh (60 fps); the 20 drawings per angle are held and quickly cross-faded into the next (`blend`), because they don't line up exactly.
- Options: `{ character, bus, sound: true, autoUpdate: true, tilt: true, fonts: true, loopMusic: true, cinemaScale: 1.6 }`. `cinemaScale`: how much bigger than the card the opening plays (it is kept inside the container). `bus` left out = it makes its own `AudioBus`. `autoUpdate: false` = call `update(dt)` from your loop. `fonts` loads Saira from Google Fonts.
- Characters are in `character/roster.js`: names, number, team, role, accent colour, stats (0..100), the atlas (`cols`, `rows`, `sequences` = first frame of each angle), the `shots` (angle, frame range, camera start/end, cut type), `captions`, the `idle` range, and the music (`bgm`, `title` = time of the hero cut in seconds, `beat` = one beat). The profile timing comes from `title` and `beat`.
- A pose sheet straight from an image generator (frames in a grid with dark gutters and frame numbers in the corners) is packed with `python tools/pack-character-sheet.py front.png left.png right.png character/<id>/sheet.jpg --cols 5 --rows 4 --erase-labels`: it cuts the frames to one size, removes the gutters, paints out the numbers and stacks the angles into one atlas.

## Examples

- `pursuit.html`: **the game**. You drive the getaway car and three NIGHTFANG police units hunt you as a team (unit 7 waits near the start; units 9 and 12 patrol and are radioed in as backup). A radar shows units within 150 m. They chase you through an oil refinery at night in a rainstorm. Each siren comes from where its car is, with Doppler. The police radio plays on your scanner, McGregor shouts from unit 7's loudspeaker as it closes in, and there's ramming, sparks and smoke. You get BUSTED if wrecked or pinned by any unit for 3 s, and ESCAPED once every unit has lost you long enough or all three are wrecked. `window.__game.tick(dt, n)` steps it by hand for testing.

- `examples/character-reveal.html`: Vera Aloe's driver profile. Click to reveal; R replays, S skips, M turns the music on and off.
- `koenigsegg.html`: the original showroom on the storm bridge, now built from these modules.
- `examples/drive-demo.html`: a different level (an empty car park, no bridge or sea) with a drivable car, gearbox-driven engine sound and auto-thunder. W/S gas and brake, A/D steer, E engine.
