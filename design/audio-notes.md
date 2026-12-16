# Audio notes (Phase 4, game-audio-designer)

Module: `src/audio.js`. Everything is procedural Web Audio: there are no audio files, so nothing needs adding to CREDITS.md. Original sound design only. The chants are original rhythms and vowel patterns with no words and no borrowed tunes. There is no music.

## How it works
- **Director**: plain JS that runs every frame and works without an AudioContext. It reads the camera (the listener), the ball, the player, the vehicles, the traffic and the bus events, and turns them into *cues*. Its RNG is its own seeded mulberry32, so it never calls `Math.random` and never shifts the game's seeded RNG in capture.
- **Synth**: the Web Audio graph. It builds on any BaseAudioContext. Live play uses the legacy `ctx.refs.audioCtx()` and routes into `ctx.refs.audioMaster()`, so the existing Sound on/off toggle mutes it. The graph is built on the first `sound {on:true}`. Chain: out (volume) -> compressor -> limiter. There is an exterior bus (occlusion low-pass plus gain, stadium/outdoor convolver send) and an interior bus (room tone plus a procedural room IR).
- **Spatial**: `PannerNode`s with the listener set from the camera each frame. Ball, whistle, net, footsteps, the player's vehicle and car doors use HRTF on High and Cinematic. Everything else uses equalpower.

## Layers
| Layer | What drives it |
|---|---|
| Crowd: 4 stand sources (murmur, shouted "ah" roar, applause grains) plus the away corner and the plaza murmur | excitement = f(attendance/capacity, hype from `ctx.state()`, ball heading for goal, goal hold, dips after conceding); a closed roof adds level and reverb |
| Chants: detuned vowel chorus with claps and drums, 4 original patterns | interval 17 s down to 7 s as hype rises; celebration chant after home goals and wins |
| Goal roar, groan, near-miss "ooh", away-corner cheer, boos, applause bursts | `goal`, wall bounces near the goal mouth, `fulltime` result |
| Referee pea whistle | `kickoff` (long), restart after a goal, `fulltime` (short, short, long) |
| Ball kick, board bounce, net swish | ball velocity changes and teleports (attack launches) |
| Fireworks: boom plus crackle tail | timed to the 4 legacy goal bursts and the win burst |
| Ambience by time of day: traffic bed and tyre hiss, distant passes, horns, city hum, wind, sea waves (coast line at z = +250, follows the listener's x), birds (3 species), gulls, crickets, distant siren | `setTimeOfDay`; ducked in the bowl and during matches; traffic louder near the ring road (±130) |
| Traffic engines with Doppler, 9 voices (Low 3, Medium 5 nearest audible) | `refs.traffic` positions, `userData.v` |
| Player vehicle: car with a 5-gear rpm model, throttle growl and starter; cart with an electric whine; tyres | `vehicleEnter/Exit`, speed and acceleration from position deltas |
| Footsteps: stone outdoors; carpet/wood/tile by room; walk vs run cadence | player position deltas |
| Interior room tone: HVAC, air hiss, mains hum, fluorescent buzz (locker), babble (suites, media), outside muffled per room, room reverb | `interiorEnter/Exit`; per-room one-shots (drips, glass clinks, shutters, screen beeps); `interiorUse` -> shutters / locker clank / clink / beep |
| UI: panel tick, mission start swell, mission passed bell arpeggio, mission failed thud, interior door | `panel`, `missionStart/Passed/Failed`, `interiorEnter/Exit` |

The legacy `cheer/groan/ding/boom/fail/updAudio` are untouched and still fire. This module adds layers on top of them.

## Tiers and accessibility
Low: equalpower only, no exterior reverb, light room reverb, half the crowd voices, 3 traffic voices. Medium: 5 traffic voices plus reverb. High and Cinematic: HRTF on the key sources and 9 traffic voices. Under `prefers-reduced-motion` the goal roar attacks more slowly, fireworks are quieter, and there are fewer camera-shutter bursts and horns.

## Integrator hooks (main.js / index.html are not mine)
1. **Legacy crowd and engine (recommended)**: add `audioLegacy:{get crowdG(){return crowdG},get engG(){return engG}}` to `refs`. When the live graph builds, the module disconnects those two crude noise/saw layers. Without this hook they keep playing under the new mix.
2. **Master volume**: `ctx.audio.setVolume(0..1)` / `getVolume()`, or `bus.emit('volume',{v})`. The value persists in `localStorage['ownerMode.audio.volume']`, and `?vol=0.5` overrides it. A slider in the phone next to Sound/Graphics would need new UI text, so it is left for the user to approve. Mute = the existing Sound toggle.
3. Nothing else is required. The module only listens to the existing bus events.

## Video (for /game-capture-video)
In capture mode (`clock.capture`) the live graph is silent and every cue is logged with virtual-clock seconds. That includes listener 30 Hz, mix/cars/vehicle 20 Hz, room changes and one-shots with their seeds.
```js
await __capture.play(list); const t0 = __capture.state().vnow / 1000;   // video time zero
// ... step all frames ...
const b64 = await __audio.renderWAV({ from: t0, to: t0 + duration, sampleRate: 48000 });  // 16-bit stereo WAV, base64
// also: __audio.cues() -> [{t,name,gain,...}], __audio.renderOffline(o) -> AudioBuffer, __audio.stats(buf, sec)
```
Mux with ffmpeg: `-i frames.mp4 -i audio.wav -c:v copy -c:a aac -b:a 256k -shortest out.mp4`.

## Test results (Playwright Chromium, GPU flags, 1440x900, 2026-12-13)
- Live, High tier, sound on: the graph builds on the toggle (`ctxState: running`). Walk, then a full match to the report: 0 console errors and 0 warnings in all runs.
- Main-thread cost of `audio.update`: 0.10 ms average, 0.6 ms max (match, High).
- FPS on a quiet machine: walk 71.8 (sound off) vs 70.0 (sound on); match 71.1 (off) vs 64.5 and 75.7 (on, two runs). Later runs overlapped other builders' browsers (load average 21) and swung from 13 to 55 fps either way, so they are not usable. **Perf QA should re-measure on a quiet machine.**
- Capture determinism: two fresh `?capture=7` runs (roam walk + full match, 46 s) gave identical cue logs (2808 cues). Rendering the same log twice differed by at most -127 dB (float rounding, below 16-bit). Runs that **enter an interior** diverge from the interior fade onward. That comes from the camera/interior lazy-load, not from audio: the first different cue is the listener pose at t = 6.77 s. That is an issue for the integrator and capture owner.
- Levels in the offline render: roam ambience about -24.5 dBFS RMS; live match -11 to -16 dBFS RMS; peak -0.8 dBFS after the limiter.
- QA spectrogram (scratch, not a deliverable) showed bird chirps at 3–7 kHz, whistle tones at about 3 kHz on kickoff/restarts/full time, and crowd swells after goals. Verified by inspecting the render, not by listening: nobody has listened to it yet.

## Asset requests (optional, CC0 only, user approval needed)
Real recorded beds would beat synthesis for the crowd. Candidates: a CC0 stadium crowd loop and a goal-roar one-shot (freesound.org, CC0 filter only), plus CC0 city/sea ambience loops. The Synth would play them in place of the procedural murmur/roar/sea if they are placed under `assets/audio/`. Nothing has been downloaded.

## Known limits
- Kicks are detected from ball physics. Player animations from characters.js are not used, so dribble touches are not heard.
- The sea position is an assumption (south harbour, z = +250). Change `seaZ` in `synthOpts` if world.js puts the coast elsewhere.
- Not tested: the reduced-motion path and the Low/Medium tiers (only High live and Low capture were run).
