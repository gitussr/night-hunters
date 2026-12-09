# TURBOBREAK — THE NIGHT PATROL · production notes

**Film:** `TURBOBREAK_The_Night_Patrol.mp4`. It runs 120.000 s at 60 fps (7,200 frames), 1920 × 1080, H.264 High, yuv420p, Rec.709. Audio is AAC-LC, 320 kb/s, 48 kHz stereo, mastered to −14 LUFS integrated with true peak ≤ −1 dBTP. The file has fast-start enabled.

## How it is made

Everything is rendered offline and frame by frame from the game's own code. Nothing is screen-recorded.

| Part | Where |
|---|---|
| Editable timeline: shots, camera keys, lenses, speed ramps, car speed, lanes, gears, rpm, lights, siren, lightning, radio, titles | `trailer/src/timeline.js` |
| Camera director: deterministic state for any film time | `trailer/src/director.js` |
| Picture: the game's car (`car/car.js`) and storm bridge (`background/koenigsegg-scene.js`), rain, spray, beams, grade, motion blur | `trailer/src/picture.js`, `fx.js`, `post.js`, `titles.js`, `render.html` |
| Sound: 13 buses mixed offline from the game's audio modules | `trailer/src/sound.js`, `audio.html` |
| Music analysis (librosa): tempo, beats, downbeats, onsets, energy | `trailer/analysis/analyze_music.py` → `beatmap.json` |
| Scripts | `trailer/tools/` |

**To render again,** run these from the project folder in this order (the picture reads the exhaust pops logged by the sound render):

```
node trailer/tools/audio.mjs [--stems]   # sound → build/audio/master.wav, build/engine-log.json (~2 min; --stems adds ~3 min)
node trailer/tools/render.mjs            # picture → build/video/seg_*.mp4, then the MP4 in trailer/output/
node trailer/tools/docs.mjs              # shot manifest, cue sheet, beat map
node trailer/tools/stills.mjs <dir> all-shots   # review stills, one per shot
```

The render is resumable: finished 600-frame chunks are kept. Every shot re-seeds its random sources and pre-simulates 1.5 s, so any frame renders the same on its own as it does in sequence. Each frame averages 4 sub-frames over a 180° shutter (motion blur) with sub-pixel jitter (anti-aliasing).

## Departures from the brief, and why

- **The film is 120 s, not 90 s (7,200 frames, not 5,400).** You asked for the film to run the full length of the track. The 18 scenes keep their order and proportions, stretched onto the music's phrase structure (see `shot-manifest.md`).
  - The music cuts dead at track 95.0 s for the black screen and re-enters on the downbeat at 97.083 s.
  - The last 6 s of the track (114–120 s) are faded out rather than played, because of the 2.1 s skipped during the black.
- **1080p, not 4K.** The GPU is an integrated AMD Radeon Vega 8. 4K with 4-sub-frame motion blur would take about 4× longer to render (several hours), so the brief's 1080p fallback is used.
- **No TURBOBREAK logo exists in the project.** The game's own branding is NIGHTFANG, which is the car's name and appears on its decals and in the radio lines. The title is typeset in Saira, with restrained letter spacing and a thin red/blue rule.
- **No game URL is shown.** No verified URL was found in the project, so none was invented.
- **"PLAY IN YOUR BROWSER. FREE TO PLAY. NO ADS." is copied from the brief.** It runs in a browser; the other two claims are the brief's own wording, so please confirm both before publishing.
- **Radio dialogue is only from existing recordings** (`audio/voice/*.wav`, the game's Sarvam TTS clips), unaltered except for the game's own radio and loudspeaker chains:
  - 14.2 s: `weasley-speeding-1` "McGregor, a car just went past the camera at two hundred kilometres an hour."
  - 38.5 s: `mcgregor-pursuit-3` "Suspect is not stopping. Starting pursuit!" then `weasley-pursuit-2` "All units, Nightfang is in pursuit on the coastal bridge. Requesting backup."
  - 68.6 s: `mcgregor-update-1` "He is doing over two hundred! Still on him!" then `weasley-roadblock-1` "Roadblock in place at the north end of the bridge."
  - 90.0 s (roof loudspeaker): `speaker-pullover-1` "Police! Pull over to the left, now!"
  - 98.8 s, over black: `mcgregor-stopped-2` "Got him. Suspect is in custody." then `weasley-clear-3` "Good job, McGregor. Bring him in."
- **Sounds that have no asset in the project were synthesised in the trailer.** There are no gear-shift, tyre/road or rain-on-bodywork recordings, so gear-change clunks, wet tyre roar and spray, rain patter near the car, and wind from camera speed are made there.
  - The engine (cold start, idle, revs, limiter, pops and bangs, turbo whine, blow-off) is the game's engine synthesiser, driven by the timeline's gearbox. It now has an optional stem mode, so engine, pops and turbo come out as separate buses.
  - The siren is the game's siren graph. Thunder, wind, rain and surf come from the game's StormAmbience. Risers and hits come from the game's Cinematic module.
- **The audio is stereo, not surround.** Each source is panned, attenuated and low-passed from the camera's position and direction every 10 ms. Behind the car the exhaust is emphasised; in front it is darker.
  - The unseen car has real Doppler (a variable delay of distance / 343 m/s) and a long echo.
  - The siren has Doppler on the roadside passes.
  - The police engine has no Doppler. Camera cuts would make a delay line jump, so it changes level, filter and pan only.
- **No cockpit, dashboard or tachometer shots.** The car model has no detailed interior or instruments, so hood, light-bar and macro shots are used instead.
- **The suspect is never modelled.** It exists only as light, spray, reflections and sound.

## Changes to shared game files (backwards compatible)

- `audio/one1-engine-worklet.js`:
  - an optional 3-output stem mode (engine / pops / turbo)
  - script entries may carry message objects (e.g. `{rpmTarget}`)
  - the rpm and pop messages now include the audio time

  The game creates the node with one output and sends plain messages, so its behaviour is unchanged.
- `background/koenigsegg-scene.js`: `auto` (off = no random lightning; a director calls `strike()`), plus `strike(bolt, azimuth, distance)` arguments and the exported `uniforms`. The defaults behave as before.

## Mix

There are 13 buses: music, engine, pops, turbo, gears, siren, radio, tyres, rain & wind, ocean, thunder, impacts, and the unseen car. Stems can be exported with `--stems` to `trailer/build/audio/stems/`.

- **Ducking:** the music drops 7.5 dB under every radio line; the engine, siren and ambience duck as well.
- **Subjective moment:** from 70.1 to 76.1 s, the music and the world go muffled. A hit at the back-in opens them again.
- **Slow motion:** the slow-motion shots dull the world sound.
- **Black screen (98–103 s):** the music is removed instantly. The engine, siren and road decay in about 1.5 s, and the arrest call plays over near-silence.
