# Engine notes (Phase 3)

Owner: game-engine-upgrader. Read this before writing any builder module.
Backup of the original single-file game: `index_v1_backup.html` (never edit).

## Version pins

| Package | Version | Source |
|---|---|---|
| three.js (core + addons) | **0.187.0** | `https://cdn.jsdelivr.net/npm/three@0.187.0/` via importmap in `index.html` (`three`, `three/addons/`) |
| Draco decoder | three 0.187.0 `examples/jsm/libs/draco/gltf/` | jsDelivr |
| Basis/KTX2 transcoder | three 0.187.0 `examples/jsm/libs/basis/` | jsDelivr |
| Meshopt decoder | three 0.187.0 `examples/jsm/libs/meshopt_decoder.module.js` | jsDelivr |

r128 to r187 ports done: `outputEncoding` to `outputColorSpace`, `texture.encoding` to `colorSpace`, manual sRGB-to-linear colour pass removed (ColorManagement does it), `Sky` from `three/addons/objects/Sky.js`, legacy light units replaced by physical units (floodlights now in candela, `FLOOD=5200`), `PCFSoftShadowMap` (removed in r186) replaced by `PCFShadowMap` with `shadow.radius`, `RGBELoader` (deprecated r180) replaced by `HDRLoader`. No `Geometry` was used.

## File layout

```
index.html              shell: unchanged HUD/menus/CSS + #fade + #bGfx (phone) + importmap + <script type=module src=src/main.js>
src/main.js             game logic moved verbatim; ENGINE: comments mark every engine edit
src/render.js           engine singleton: renderer, tone mapping, sun + cascaded shadows, HDRI/PMREM per time of day,
                        sky dome, post stack per tier, adaptive resolution, accumulation (capture)
src/assets.js           shared asset loader (textures, PBR sets, world-space UVs, HDR, glTF with Draco/Meshopt/KTX2)
src/capture.js          deterministic clock, seeded RNG, virtual timers, window.__capture
src/world.js            STUB  game-environment-artist
src/characters.js       STUB  game-character-animator
src/cameras.js          STUB  game-cinematics-director
src/audio.js            STUB  game-audio-designer
src/interiors/index.js  interior manager (doors, triggers, fade, lazy import, layers, dispose)
src/interiors/_room.js  placeholder room shell used by the stubs
src/interiors/owner-office.js, suites.js, locker-room.js, media-center.js   STUBS (one per interior builder)
tools/make_manifest.py  adds a flat "files" list to assets/manifest.json, keeps every other key
```

Only the integrator edits `index.html` and `src/main.js`. Each builder edits only its own module.

## Builder module contract (world, characters, cameras, audio)

Each module has a default export. Every hook is optional. main.js imports the modules with dynamic `import()`, so a module that fails to load or throws in a hook is logged with `console.warn` and skipped. The game keeps running.

```js
export default {
  name: 'world',
  async init(ctx) {},              // once, after the legacy scene exists, before the start button unlocks (all inits capped at 25 s total)
  update(dt, t, ctx) {},           // every frame; dt clamped to 0.05 s; t = seconds (virtual in capture)
  onEvent(type, data, ctx) {},     // see Events
  setQuality(tier, ctx) {},        // 'low'|'medium'|'high'|'cinematic'; also called once after init
  setTimeOfDay(tod, ctx) {},       // 'day'|'golden'|'dusk'|'night'; also called once after init
  // cameras.js only:
  override(c, ctx) { return false },   // return true if you placed ctx.camera this frame
  bookmarks: {}, shot(name, tShot, shot) { return null },   // capture integration
};
```

Rules: visual only. Never change `S`, `AREAS`, colliders, prices, text or panel markup. To hide a legacy object, set `obj.visible=false`. For objects the game toggles every frame (area markers, labels, roof panels, mission beacon), use `obj.layers.disable(0)` instead, or replace their geometry/material in place.

### ctx (module context)

| Field | What it is |
|---|---|
| `THREE` | the pinned three module |
| `engine` | render API (below) |
| `assets` | shared loader (below) |
| `scene`, `camera`, `renderer` | the one scene / PerspectiveCamera / WebGLRenderer |
| `bus` / `events` | `on(type, fn(data,type)) -> unsubscribe`, `emit(type, data)`; `on('*', ...)` gets everything |
| `refs` | legacy objects: `sun hemi ground plaza asphalt lot crowd crowdAll roof roofPanels upper sb player cart traffic fans squads allP ball spots ledM lampM WINM steel white seatT seatL markers flags beacon arrow PEOPLE`, read-only `colliders`, `areas` (id,name,cat,x,z), `parts(name)`, `stadium {RX0,RZ0,NP,superellipse(t,k),inGap(t)}`, `audioCtx()`, `audioMaster()` |
| `refs.parts(name)` | legacy objects tagged by section: `lights ground-roads city-blocks pitch stadium-bowl roof-panels stadium-towers stadium-gate crowd scoreboard district-buildings parked-cars palms traffic player cart area-markers area-labels fans floodlights match mission-markers lane-markings ad-boards flags street-lamps interior-door engine-sky` |
| `refs.PEOPLE` | every legacy person Group; `userData.role` = `player`, `fan`, `home`, `away`, `home-gk`, `away-gk`; `userData.legs/arms` are the swing pivots |
| `state()` | deep-frozen copy of the save `S` (read-only) |
| `lastMatch()` | frozen `{opp,gf,ga,dh,notes,hype,att,cap,net,match}` from the last played match, or null |
| `quality()` | current tier |
| `reducedMotion` | `prefers-reduced-motion` |
| `layers` | `{EXTERIOR:0, INTERIOR:1}` |
| `openPanel(name)` | opens an existing panel (see Interiors) |
| `playMatch({from})` | leaves any interior, then starts the next match exactly as the N key does |
| `characters`, `cameras`, `audio`, `world`, `interiors` | the other modules' exports (null if not loaded) |

### Events (bus)

`start {name}`, `panel {id}`, `kickoff {opp,gf,ga,att,cap,from}`, `goal {tm,score,min}` (tm 0 = home), `fulltime {score}`, `matchResult {...lastMatch}`, `matchEnd {...lastMatch}`, `night {on}`, `missionStart|missionPassed|missionFailed {title}`, `vehicleEnter {vehicle,isCart}`, `vehicleExit`, `sound {on}`, `quality {tier}`, `interiorEnter {id,room}`, `interiorExit {id}`, `interiorUse {id,trigger}`.
Note: `kickoff` fires at the start of the live match, and the goal times are already fixed by then (same as the original game).

### Camera hook

After the game's own rig (follow / drone / live broadcast / interior), main.js calls `cameras.override(c, ctx)` with
`c = {mode:'follow'|'drone'|'live'|'intro'|'interior', cam, camLook, dt, t, ob, yaw, ball, live, drone, driving, spd, interior}`.
Return true when you positioned `cam` yourself. In capture mode the shot list camera wins over both.

## Render API (`ctx.engine`, src/render.js)

| Call | Notes |
|---|---|
| `engine.tier`, `window.QUALITY` (get/set) | `low|medium|high|cinematic`; the choice persists in localStorage (Cinematic does not). URL `?q=high` overrides. Default: High, or Medium on 4 cores or fewer / touch devices |
| `engine.setQuality(tier)` | rebuilds composer and shadow maps |
| `engine.setTimeOfDay(tod)` -> Promise | `day`, `golden` (roam default), `dusk`, `night` (matches). URL `?tod=` changes the roam preset. `engine.pending` is the in-flight swap |
| `engine.TOD` | presets (sun el/az, colour, intensity, env intensity, exposure, FogExp2, hemi, bloom threshold, grade); tweak, then call `setTimeOfDay` again |
| `engine.onTimeOfDay(fn)`, `onQuality(fn)`, `onBeforeRender(fn)` | listeners |
| `engine.setExposure(mul)` | multiplier on the preset exposure |
| `engine.setDOF({enabled, target:Vector3, focus, aperture, maxblur, auto})` | High: off until a cutscene enables it. Cinematic: always on, auto-focus on `target`, else on the game's look point. Aperture scales by 20/focus |
| `engine.setPost({vignette, grain, ca, bloom})`, `engine.setGrade({sat,contrast,lift:[r,g,b],gain:[r,g,b]})` | finishing pass overrides (`setGrade(null)` returns to the preset) |
| `engine.setInterior({windowView, envIntensity, environment, exposure})` / `setInterior(null)` | used by the interior manager |
| `engine.sun` | `SunLight` (three r187 addon): built-in 2-cascade shadow atlas, no per-material setup. Direction = `sun.position` (normalised). `engine.fill` = weak opposite fill |
| `engine.info()` | `{tier,tod,fps,pixelRatio,calls,tris,geometries,textures,programs}`. Calls/tris include the shadow, AO and post passes |
| `engine.LAYERS` | `EXTERIOR 0`, `INTERIOR 1` |

Pipeline: AgX tone mapping, sRGB output, HalfFloat HDR composer. Order: RenderPass, GTAO, Bokeh (DOF), UnrealBloom, OutputPass (tone map + sRGB), SMAA, Finish (grade, vignette, grain, chromatic aberration). GTAO skips transparent, depthWrite=false, sprite, unlit-shader and `userData.noAO` objects, so put `noAO` on glass, decals and particles.

Sky: a dome samples the HDRI with the HDRI's own sun rotated to the key-light azimuth (found automatically from the brightest pixel), and it fades into the fog colour at the horizon. Golden hour shows the procedural `Sky` with clouds as the visible background (venice_sunset has nearby buildings in frame), and venice_sunset still lights the scene through PMREM. Dusk is procedural only. HDRI resolution: 2k on Low, Medium and High; 4k on Cinematic. At most 2 HDRIs stay resident.

### Tiers

| | Low | Medium | High | Cinematic |
|---|---|---|---|---|
| Pixel ratio | 1 | 1 | min(dpr,1.5) | 2 |
| Adaptive res (fps<50 lowers PR by 0.1, fps>58 for 6 s raises it 0.05) | to 0.6 | to 0.65 | to 0.7 | off |
| Shadows | 2×1024 cascades, hard (Basic) | 2×2048 PCF r1.5 | 2×2048 PCF r2.5 | 2×4096 PCF r3 |
| Shadow distance | 110 | 160 | 240 | 320 |
| Post | none (direct render, tone mapped) | bloom .35, SMAA, vignette .2, grain | GTAO half-res, bloom .45, SMAA, vignette .25, grain, DOF in cutscenes | GTAO full, bloom .5, SMAA, DOF always, vignette .3, grain, CA .35 |
| Reduced motion (all tiers) | static grain, no CA, no DOF, no capture motion blur | | | |

## Asset loader (`ctx.assets`, src/assets.js)

All loads are cached. A missing file resolves to `null`/`{}` without a network request (and so without a 404 in the console), because the loader reads `assets/manifest.json` first. It accepts the coordinator's structured manifest (`hdri`, `textures:{Name:[maps]}`, `models`, `characters`, `animations`) and a flat `files` list. After adding or removing assets, update the manifest (`python3 tools/make_manifest.py` adds a `files` list and keeps the other keys).

| Call | Returns |
|---|---|
| `assets.pbr(name, {color, roughness, metalness, worldUV, macro, normalScale, aoIntensity, physical, repeat, ...props})` | a material **immediately** (fallback colour), and the maps fill in when `textures/<name>/{color,normal,roughness,ao}.jpg` arrive. `material.userData.ready` -> true/false. Missing maps (some sets have no ao) are skipped |
| `assets.textureSet(name, {repeat, maps})` | `{map, normalMap, roughnessMap, aoMap, metalnessMap?}` with only the maps that exist |
| `assets.texture(path, {srgb, repeat, anisotropy, flipY})` | Texture or null |
| `assets.worldMaterial(mat, {scale, macro:{scale, strength}})` | patches a Standard/Physical material: UVs from world space (box projection on the dominant normal axis, works with InstancedMesh, normal/roughness/ao/metalness maps); `scale` = world units per tile. `macro` adds large-scale colour and roughness noise so tiling never reads |
| `assets.boxUV(geometry, scale, matrix?)` | CPU box-projected UVs written into the geometry |
| `assets.loadHDR([paths])` | equirect HalfFloat DataTexture or null |
| `assets.gltf(path)` | shared parsed glTF (Draco, Meshopt, KTX2 decoders registered) or null |
| `assets.model(path, {shadows})` | fresh clone (SkeletonUtils, so skinned meshes work); `userData.animations` holds the clips |
| `assets.polyhaven(id)` | `model('models/<id>.glb')` |
| `assets.animations(path)` | clips (e.g. `animations/UAL1_Standard.glb`) |
| `assets.has(path)`, `first([paths])`, `SkeletonUtils` | helpers |

Example (environment artist):
```js
const road = ctx.assets.pbr('Asphalt025C', { color: 0x3b3d42, roughness: .85, worldUV: 6, macro: { scale: 50, strength: .15 } });
ctx.refs.parts('ground-roads').forEach(m => { if (m.material === ctx.refs.asphalt) m.material = road; });
const tree = await ctx.assets.polyhaven('island_tree_01');
```

## Interiors (src/interiors/)

Doors (world x,z, trigger radius 3.2; the player presses E): Owner's office (-14, 53), Locker room (5, 46, in the south gate passage), Media center (29, 49), VIP suites (72, 9, west of the VIP pavilion). Each is outside the bowl's collision ring and more than 7 u from every area marker. Placeholder door frames are tagged `userData.part='interior-door'` for the environment artist to restyle.

Flow: E near a door. The screen fades to black over 0.4 s (`#fade`). The manager calls `import('./<id>.js')` lazily, then `load(ctx)`. It puts the room group on layer 1, places the player at `spawn`, and sets the camera to 24 mm (vFOV 53.13°, 3.5 u back, 2 u up, kept inside the room bounds; when a wall shortens the boom the camera rises toward the ceiling). With `windowView:false` the camera renders layer 1 only, so the exterior, sun, sky and fog are hidden. With `windowView:true` it renders layers 0 and 1, so the exterior shows through the windows and the fog is kept. The screen then fades back in. Inside, E uses the nearest trigger or exit. Exiting fades, calls `room.dispose()`, removes the group and puts the player back at the door. Starting a match or fast travel leaves the room instantly (`exitNow`).

```js
// src/interiors/<id>.js
export async function load(ctx) {          // ctx = module ctx + {door, exit()}
  return {
    group,                                 // THREE.Group in world space (manager sets layer 1 on every child)
    spawn: {x, y, z, yaw},                 // y = floor height
    exits: [{x, z, r, label}],             // E -> back outside
    triggers: [{id, x, z, r, label, panel: 'vip'} | {id, x, z, r, label, onUse(ctx){}}],
    cameras: {name: {pos:[x,y,z], look:[x,y,z], fov}},   // for cameras.js / capture shot lists
    bounds: [{minX, maxX, minZ, maxZ}],    // walkable rectangles (world space)
    colliders: [{x, z, hw, hd}],           // furniture blockers
    ceiling,                               // world y; the camera stays below it
    windowView: false, envIntensity: .3, environment: null /* PMREM texture */, exposure: null, fov: 53.13,
    camBack: 3.5, camUp: 2,
    update(dt, t, ctx) {},                 // optional per-frame
    dispose() {},                          // free geometry/materials/textures you created
  };
}
```

Stub placements (each builder may move its room; the door stays): office at (0, 37, 42), above the south roof with a north window. Suites at (50, 33, -8), above the east roof with a west glass front. Locker room at (0, -40, 40) and media center at (30, -40, 44), both in underground pockets with no window.

`ctx.openPanel(name)` mapping: area ids `stadium tickets food store mkt spons vip park train plaza`; aliases `finance` (last match report, or stadium before the first match), `season` -> stadium, `suites` -> vip, `concessions` -> food, `marketing` -> mkt, `sponsorship` -> spons, `parking` -> park, `training` -> train, plus `phone`, `map`, `report`.

## Capture (`window.__capture`, src/capture.js)

Load `index.html?capture=<seed>` for runs that must match frame for frame. With that flag the RNG is seeded and the clock is frozen from the first line of code, so NPC, fan and traffic placement is identical every run. Then:

```js
await page.click('#bStart');
await __capture.setup({width:1920, height:1080, quality:'cinematic', seed:7, samples:8, shutter:.5, motionBlur:true, hideUI:true});
__capture.play({seed:7, tod:'golden', shots:[
  {dur:5, events:[{at:0, do:'skipIntro'}], cam:{type:'path', ease:'smooth', keys:[{t:0,pos:[..],look:[..],fov:40},{t:1,pos:[..],look:[..],fov:35}]}},
  {dur:4, cam:{type:'bookmark', name:'pitch-broadcast'}, events:[{at:0, do:'playMatch'}], dof:{aperture:.0002}},
  {dur:6, cam:{type:'orbit', center:[0,4,0], radius:125, height:70, speed:.08}, tod:'night'},
  {dur:3, cam:{type:'module', name:'replay'}},      // cameras.js shot()
  {dur:3, cam:{type:'game'}} ]});                   // leave the game camera alone
const png = await __capture.step(1/60, {grab:true});  // async: one output frame, PNG data URL
__capture.done();
```

- `step` advances exactly `dt` of game time. With `samples>1` it renders N sub-frames into a HalfFloat accumulator (Halton sub-pixel jitter = supersampling). With motion blur on, the sub-frames are spread across the shutter fraction of the frame (0.5 = 180°). Motion blur is off under reduced motion.
- `step` waits for any pending time-of-day or HDRI swap, so lighting changes land on the same frame every run.
- In capture mode, `setTimeout`/`clearTimeout` run on the virtual clock and `Math.random` is seeded. `done()` restores both, plus the tier, the size and the UI.
- Events: `playMatch skipLive skipIntro setNight tod:<name> teleport [x,z,ry] enterInterior:<id> exitInterior drone startGame closeAll emit:<type>`.
- Bookmarks: `drone-day street-plaza stadium-exterior stadium-gate pitch-broadcast behind-goal skyline-night marketing-tower ring-road`, plus `cameras.bookmarks`. Use `__capture.goto(name)` / `setCamera({pos,look,fov})` for stills.
- Verified: two fresh runs gave identical PNG hashes for frames 0, 30 and 59. A 1280×720 Cinematic frame at 4 samples took ~55 ms.

## Measurements (Playwright Chromium, GPU flags, 1440×900, DPR 1, this Mac; the display caps at ~75 Hz)

| Tier | Walk fps | Drone fps | Match fps | Draw calls* | Triangles* |
|---|---|---|---|---|---|
| Low | 72.0 | 72.6 | (not run) | 726 | 145K |
| Medium | 76.8 | 72.0 | 75.0 | 777 | 145K |
| High | 72.8 | 73.7 | 73.1 | 1698 | 293K |
| Cinematic | 23.8 | 27.9 | (not run) | 2482 | 435K |

*All passes counted: main view + 2 shadow cascades (+ GTAO G-buffer on High/Cinematic). On the legacy scene, the main view alone is roughly 300 calls. Worst frame on Low/Medium/High was about 27 ms. Baseline r128 build: 67–75 fps.

Smoke test (High, final code): boot to the start button in 0.8 s with a warm cache; walk 70.9 fps, drone 69.7, live match 69.7. Walk, drone, phone (3 jobs, mission accept/abandon), map fast travel, all 4 interiors (enter, walk, exit, layers restored), a full match to the report ("Match 1 of 20 · Win"), and the return to golden hour all passed with 0 console errors and 0 warnings.
Screenshots: `shots/engine/`.

## Known limits / next owners

- Draw calls are above the brief's budgets because of the legacy scene (hundreds of separate boxes) multiplied by the shadow and AO passes. The world builder should merge or instance geometry. The engine cannot do this without touching game objects.
- Motion blur exists only in capture (accumulation). No real-time motion-blur pass.
- No `.cube` LUT files yet. The finishing pass does per-time-of-day grading (sat, contrast, lift, gain). `LUTPass` from the same pinned addons can be added if LUT files are delivered.
- The Draco/Basis decoders load from jsDelivr. Vendor them under `assets/libs/` if offline play is needed.
- Floodlight glare: the four `SpotLight`s sit just above the roof ring, so the roof shows hot spots at night. The world builder should add flood mast props and may move `refs.spots`. Keep the intensity in candela.
