# Phase 6 perf + regression QA, loop 1 (game-perf-qa, 2026-12-13)

Read-only run. No project file was edited except this one. Harness, raw JSON and screenshots are in
`/private/tmp/claude-501/s/265529994116/scratchpad/perf/` (perf.py, probe.py, regress.py, v1cmp.py; `perf_<run>.json`, `probe*.json`, `regress*.json`, `shots/`). That is a session scratchpad, so copy anything worth keeping.

Machine: Apple M4, Chrome for Testing (Playwright chromium-1208), ANGLE Metal, GPU flags `--use-angle=metal --enable-gpu-rasterization --ignore-gpu-blocklist`, served over local HTTP from `owner-mode/`.

## How to read the numbers
- **Headless** runs (DPR 1) are not vsync-locked. rAF runs at about 73 to 90 Hz, and a single dropped frame shows up as 27.2 ms, so 1%-low values of about 36 fps are mostly dropped-frame noise. High's pixel ratio is min(dpr, 1.5) = 1.0 here.
- **Headed** runs (`headless=False`, 1440x900 window, DPR 2 like this Mac's Retina screen) are vsync-capped at 60 Hz. High renders at pixel ratio 1.5. **Read the headed rows as the real-world result.**
- Calls and tris come from `engine.info()`, the brief's metric, which counts every pass (main + GTAO normal pass + shadow cascades + post). Values in brackets are the per-run peak. A per-pass split came from wrapping `renderer.render` and `shadowMap.render` in the page.
- "pr" = pixel ratio during the sample. Adaptive resolution drops it to the tier floor (0.6 / 0.65 / 0.7) when fps < 50. A 60 fps result with pr 0.7 on High means the game rendered at 22% of the High pixel count to get there.
- Texture memory is an estimate: w x h x 4 bytes x 1.33 for mips, over every texture the scene references. WebGL does not report real GPU memory. JS heap is from `performance.memory` with precise memory info.
- Durations: walk 20 s (run + turns), drive 20 s (golf cart), drone day 20 s, drone night 20 s, live match 30 s, each interior 10 s at spawn plus 6 s per bookmark view.

## 1. Numbers vs budgets (brief section 8)

Budgets: Low ≤150 calls / 250K tris / 64 MB tex / 30 fps / ≤15 MB download. Medium ≤350 / 700K / 192 MB / 50 fps / ≤35 MB. High ≤600 / 1.5M / 400 MB / ≥55 fps at 1440x900 / ≤60 MB. Rooms (High): office 60K/70, suites 45K/50, locker 80K/90, media 55K/60.

### Load and memory (all tiers)
| Run | To start button | Start to first frame | Downloaded before start | Texture mem (est.) | JS heap boot → end | renderer textures boot → end |
|---|---|---|---|---|---|---|
| Low headless | 1.73 s | 0.23 s | 75.1 MB / 127 req | **954 MB** (budget 64) | 250 → 304 MB | 182 → 432 |
| Medium headless | 3.06 s | 0.18 s | 75.1 MB | **991 MB** (192) | 243 → 315 MB | 223 → 499 |
| High headless | 1.76 s | 0.23 s | 75.1 MB (budget 60) | **991 MB** (400) | 254 → 305 MB | 253 → 550 |
| Low 1280x720, CPU 4x | 4.29 s | 0.23 s | 75.1 MB | 954 MB | 233 → 298 MB | 189 → 432 |
| High headed DPR2 | 2.09 s | 0.20 s | 75.1 MB | 991 MB | 240 → 327 MB | 260 → 576 |
Every tier downloads and uploads the same assets. Boot pulls 240 files (68.4 MB) before the start button unlocks. The largest are UAL1_Standard.glb 7.0 MB, venice_sunset_2k.hdr 5.5 MB, jacaranda_tree.glb 4.3 MB, Ground037 color 4.0 MB and Concrete049 color 3.2 MB. Texture split: 127 colour maps 456 MB, 47 normal 206 MB, 37 roughness 187 MB, 9 AO 45 MB, 6 metalness 32 MB. By size: 112 textures at 1024² (594 MB, mostly embedded GLB textures) and 11 at 2048² (234 MB).

### Exterior (fps avg / 1% low / worst ms / calls (peak) / tris (peak) / pr)
| Tier | Walk | Drive | Drone day | Drone night | Live match 30 s |
|---|---|---|---|---|---|
| Low headless | 84.2 / 35.8 / 40 / 154 (238) / 0.57M (1.29M) / 1 | 84.0 / 36.7 / 27 / 163 (268) / 1.21M / 1 | 84.1 / 35.6 / 42 / 201 / 0.88M | 85.4 / 36.7 / 27 / 192 / 0.92M | 80.3 / 36.7 / 28 / 163 (235) / 0.94M (1.31M) |
| Low 720p CPU 4x | 77.0 / 32.1 / 63 / 155 (246) / 0.56M | 77.2 / 33.9 / 45 / 158 / 1.19M | 77.7 / 36.8 / 27 / 204 / 0.88M | 76.4 / 34.2 / 43 / 223 / 0.97M | 69.1 / 25.3 / 44 / 139 (253) / 0.54M (1.35M) |
| Low headed | 58.8 / 18.8 / **433** / 158 / 0.57M / 0.8-0.9 | 60 / 50.4 / 33 / 157 / 1.19M | 60 / 53.9 / 19 / 203 / 0.88M | 60 / 53.9 / 19 / 215 / 0.97M | 60 / 54.1 / 19 / 167 / 0.95M |
| Medium headless | 58.2 / 19.4 / 102 / 170 (293) / 0.59M (1.61M) / 0.7-1 | 62.6 / 22.1 / 53 / 200 / 1.39M / 0.65-0.7 | 68.4 / 26.0 / 63 / 260 / 1.23M | 66.1 / 23.8 / 53 / 250 / 1.42M | 88.2 / 36.6 / 27 / 216 (280) / 0.73M (1.49M) |
| Medium headed | 60 / 53.9 / 19 / 177 (299) / 0.59M (1.60M) | 60 / 53.9 / 19 / 190 / 1.35M | 60 / 54.0 / 19 / 257 / 1.22M | 60 / 53.7 / 19 / 236 / 1.40M | 60 / 53.7 / 19 / 181 (326) / 1.12M (1.58M) / 0.7-0.95 |
| High headless | 89.4 / 36.1 / 35 / 359 (611) / 1.93M (4.01M) | 88.4 / 36.7 / 28 / 409 (639) / 3.73M | 89.8 / 36.7 / 27 / 513 / 2.98M (4.45M) | 91.4 / 36.6 / 27 / 534 / 3.16M | 87.2 / 36.7 / 27 / 507 (613) / 2.69M (3.41M) |
| **High headed (pr 1.5)** | 60 / 54.1 / 19 / 381 (605) / 2.03M (3.96M) | 60 / 53.9 / 19 / 421 (635) / 3.72M | 60 / 53.9 / 19 / 499 / 2.95M (4.43M) | 60 / 54.1 / 19 / 530 / 3.15M | 59.8 / 41.5 / **116** / 729 (**1038**) / 3.48M (**6.51M**) / **0.75**-1 |
| Cinematic (capture only, from smoke run 1) | 14.9 fps, worst 873 ms, 1009 calls, 5.67M tris, pr 2 | | | | |

Verdict: High holds 60 fps outdoors with headroom on this M4, but tris run 1.3 to 2.5x over the 1.5M budget everywhere, and calls exceed 600 at peaks. The match is the weakest exterior case: 1038 calls and 6.5M tris at peak, a 116 ms spike, and pr forced down to 0.75. Low is 2 to 5x over its triangle budget and above 150 calls at peaks. Medium is about 2x over on tris. Texture memory and download are over budget on every tier.

### Interiors (fps / 1% low / worst ms / calls / tris / pr)
| Room, view | High headless | **High headed DPR2** | Medium headed | Low headless | Budget (High) |
|---|---|---|---|---|---|
| Office spawn | 58.5 / 28.3 / 35 / 725 / 4.70M / 1.0 | **48.1 / 10.6 / 119 / 737 / 4.77M / 1.0-1.4** | 60 / 54 / 19 / 315 / 1.64M | 73.2 / 27.3 / 44 / 247 / 1.24M | 70 / 60K |
| Office window | 55.0 / 19.7 / 80 / 585 / 2.68M | **51.0 / 4.1 / 351 / 608 / 2.76M / 0.8-1** | 57.3 / 9.4 / 217 / 250 / 0.83M | 66.5 / 36.8 / 27 / 205 / 0.65M | |
| Office desk | 54.4 / 28.3 / 36 / 738 / 4.75M | 60 at **pr 0.7** / 777 / 4.96M | 60 at pr 0.65-0.75 / 311 / 1.96M | 58.1 / 39.9 / 26 / 256 / 1.52M | |
| Office trophies | 55.5 / 18.0 / 92 / 772 / 5.38M | 60 at **pr 0.7** / 789 / 5.41M | 60 at pr 0.65 / 313 / 1.89M | 72.1 / 26.4 / 46 / 244 / 1.53M | |
| Suites spawn | 52.9 / 28.0 / 37 / 1069 / 5.46M | **56.8 / 9.4 / 267 / 1067 / 5.46M / 0.7** | 57.4 / 11.2 / 234 / 522 / 2.15M | 50.2 / 5.4 / 392 / 449 / 1.75M | 50 / 45K |
| Suites lounge | 52.6 / 15.7 / 77 / 1045 / 3.80M | 55.3 / 19.3 / 85 / 1058 / 3.88M / 0.7 | 60 / 511 / 1.88M | 74.5 / 28.4 / 36 / 451 / 1.52M | |
| Suites balcony-wide | 80.0 / 43.9 / 27 / 591 / 1.74M | 60 / 586 / 1.75M / 0.7 | 60 / 315 / 0.86M | 80.7 / 63 / 16 / 247 / 0.67M | |
| Media press-wide | 83.8 / 36.7 / 27 / 265 / 0.79M | 60 / 269 / 0.80M / 0.75 | 60 / 127 / 0.34M | 79.8 / 33.3 / 41 / 63 / 0.13M | 60 / 55K |
| Locker lockers-wide | 93.5 / 36.7 / 27 / 149 / 0.22M | 60 / 149 / 0.22M / 0.7 | 60 / 77 / 0.10M | 77.8 / 36.7 / 27 / 37 / 0.04M | 90 / 80K |
Locker room and media center are fine for fps. Their calls are over the room budget only on High, mostly because of shadow passes and the GTAO pass.

**Office and suites miss the High target at real resolution.** The headed probe reset the pixel ratio to 1.5 before sampling (`probe_headed.json`): office desk **31.2 fps** (1% low 7.5), window **27.4 fps**, trophies **27.3 fps**, suites spawn **23.9 fps**. The "60 fps" office rows above only hold because adaptive resolution had already dropped to 0.7.

Interior entry time (E press to playable): 1.2 to 3.3 s on a warm session, but **8.6 to 14.5 s** on 7 of 13 office/suites entries late in a long session (perf runs). The first frame after the fade freezes for **1.54 s (office)** and **0.68 s (suites)** in the headed probe. `R.info.programs` jumps from 104 to 183 on office entry, so the exterior shaders are recompiled for the new light set.

## 2. Diagnosis (measured, with what-if probes done by runtime toggles in the test page only)

1. **The sun shadow map renders twice per frame, three times when DOF is on.** WebGLRenderer re-runs `shadowMap.render` on every `renderer.render(scene)`. GTAOPass's normal pass and BokehPass's depth pass are full scene renders, so the 2 cascades get redrawn. Measured on High: `shadow(SunLight)` runs 2.0x per frame in walk, drone, office and suites, and 2.27-2.32x in the match (bokeh-depth pass 0.27-0.32x). Shadows are **66-99% of all triangles**: walk 1.80M of 1.93M, drive 2.87M of 3.73M, office desk 3.21M of 4.75M, suites 4.27M of 5.46M.
   What-if, `shadowMap.autoUpdate=false` + `needsUpdate=true` once per frame (High, plaza): calls 593 → 446, tris 3.07M → 2.02M, shadow tris 2.13M → 1.13M. Same result headed.
2. **Heavy shadow casters that cannot be culled.** `om-parked` (characters.js: every parked car + team bus merged into 3 meshes) is 347K tris and casts. World LOD trees (`world-lod-island_tree`) cast 113-187K, `world-lod-planters` cast 49-97K in one instanced draw, and `om-wheels` 33K has `frustumCulled=false`. What-if on top of fix 1: parked cars not casting → 1.71M; also trees/planters/pots/benches not casting → **1.33M tris (under the 1.5M High budget)**. Drone with all three: 0.83M tris / 403 calls.
3. **Office and suites render the whole exterior through `windowView:true`, including the sun shadow and every exterior mesh behind the walls.** Office desk view: the window is out of frame, yet `om-parked` (347K tris) and the rest of the district are drawn. Main view 0.79M tris, of which the room is 14K.
   - What-if, office desk, High headed pr 1.5: sun + key spot shadows off → **60 fps, 266 calls, 1.60M tris** (was 31 fps / 763 / 4.87M).
   - Office window or trophies, shadows off and district hidden (bowl, pitch, crowd, roof kept) → **186-198 calls, 0.54-0.57M tris, 52-60 fps headed** (was 27 fps / 590-790 / 2.7-5.5M). Screenshot `shots/probe_office_window_stadiumOnly.png`: the pitch and stands still read fine through the glass.
   - Office key SpotLight shadow alone: 117 calls and 0.65M tris per frame (2 renders). It catches the exterior roof meshes because those are merged into huge bounding volumes.
   - Suites: sun shadow off → 85 fps headless / 54.8 fps headed, 391-403 calls, 1.11-1.14M tris (was 1051-1060 / 5.4-5.5M). The suites build all 4 boxes: 186 meshes, 117 casters, 7 PointLights + 2 RectAreaLights, vs a budget of 50 calls / 45K per active suite.
4. **Windowless rooms still pay for the sun shadow.** Media center logs `shadow(SunLight)` 0.33x per frame at 528K tris, with exterior casters, while only layer 1 is visible.
5. **Interior entry hitch.** Light-count change → recompile of every lit program (+79 programs). 2K textures and GLBs upload on the first frame. Nothing is precompiled during the 0.4 s fade.
6. **Adaptive resolution recovers too slowly** (+0.05 every 6 s above 58 fps). After the office, pr sits at 0.65-0.75 in the media center and locker room even though they run at 60 with headroom. The match also ends at pr 0.75 on High headed. Going from 0.7 back to 1.5 takes about 96 s of good frames, so the image stays soft that whole time.
7. **Texture memory is not tiered.** Every tier, Low included, loads the same 2048² ground and facade maps and the 1024² embedded GLB textures as uncompressed RGBA8 (954-991 MB). There is no KTX2 even though the brief calls for it. Low and Medium also download the same 75 MB as High.
8. **Low tier still renders 2x1024 cascades** at 110 u. Shadows are 0.47-0.87M of Low's 0.57-1.21M tris; the brief says one hard 1024 map with blob shadows. The 154-268 calls on Low are mostly the ~140-call legacy-plus-world main pass with the cascades on top.
9. **Interior GPU leak.** Over 3 enter/exit cycles of all 4 rooms, `renderer.info.memory.textures` grew 309 → 448 → 542 → 629 while geometries stayed flat at 232. Per visit: media center **+59**, suites **+17-21**, locker room +6-9, office +5. JS heap grew 252 → 370 MB. The same growth appears under reduced motion (311 → 627).

## 3. Regression results (High headless; `regress.json`, `regress_rm.json`, `v1cmp.json`)
| Flow | Result |
|---|---|
| New game, intro, HUD | PASS ("Regress FC", $12.00M) |
| Phone: open, 3 jobs listed, Sound toggle, Graphics cycle | PASS. The phone button cycles Cinematic, Low, Medium, High; the tier persists in localStorage |
| All 7 job types (Sponsor meeting, Kit delivery, Food crisis, Scout report, VIP escort, Late for kickoff, TV interview) | PASS. Each pays its listed reward |
| Abandon job; timeout fail ("Sponsor meeting" failed at 0 s) | PASS |
| Map fast travel to all 10 areas, each panel opens with its controls | PASS |
| Drive golf cart (moved 41 u), borrow a traffic car, drone toggle | PASS |
| All 4 interiors: enter, every panel trigger (office desk/trophies, suites counter + locked suites, locker physio), exit by the E trigger, camera layers restored | PASS |
| Full live match: events kickoff, 3 goals, fulltime, night on/off, report; Skip button | PASS |
| Media center press conference after match ("Match 2 of 20 · Win 2-0") | PASS |
| Kickoff from office window / suite balcony / locker tunnel (`kickoff.from` = owner-office / suites / locker-room) | PASS |
| Runtime tier switch Low, Medium, Cinematic, High | PASS, no errors |
| Season end (Season 1 review, Grade C) → Start season 2 (season 2, match 0, record reset) | PASS |
| Save, reload, Continue ("Regress FC · season 2, match 1"; cash and season identical) | PASS |
| Reduced motion (`prefers-reduced-motion: reduce`): engine flag on, grain time frozen at 0, DOF off, all flows above | PASS |
| GPU resource growth across interior cycles | **FAIL** (see 2.9) |
| v1 pre-upgrade (`index_v1_backup.html`) vs current: intro text, HUD, all 10 panel texts, phone text, report rows | Identical. The only differences are random ones (sponsor offer amounts, match result). Note: `index_v2_backup.html` is byte-identical to `index.html`, so the v1 file is the real pre-upgrade baseline |
| Console errors | **0 errors and 0 warnings in every headless run.** Headed runs log one `404 (File not found)`: Chrome's automatic `/favicon.ico` request (headless never makes it). One Low headless perf run logged `ERR_CONNECTION_RESET` on `Tiles074/normal.jpg` and `roughness.jpg` from the single-process Python test server under load. It did not reproduce in 6 later runs |

Harness notes (not game bugs):
- The headed Low perf run timed out entering interiors (`perf_low_headed_dpr2.json`). A follow-up headed Low run entered the office and locker room fine, but the office took about 8 s and was still `busy` 8 s after E, which is consistent with the slow-entry issue above.
- `page.evaluate("...bus.on(...)")` makes Playwright call the returned unsubscribe function, so a listener registered that way is removed immediately. smoke.py avoids this with a `;true` suffix. Keep that suffix in future scripts.

## 4. Prioritized fix list

### P1 (blocks the High ≥55 fps target or a hard budget)
1. **render.js: render shadow maps once per frame.** Problem: GTAO normal pass and Bokeh depth pass re-render both cascades (2.0-2.3x per frame). Measured: High plaza 593 → 446 calls, 3.07M → 2.02M tris with the fix. Fix: in `createRenderer` set `r.shadowMap.autoUpdate=false`, and in `render()` set `r.shadowMap.needsUpdate=true` right before `composer.render`/`r.render`. The first scene render of the frame (RenderPass) consumes the flag, and GTAO and Bokeh reuse the maps. Do the same in `accumAdd`. Optional: on Low and Medium refresh the far cascade every 2nd frame.
2. **interiors/owner-office.js + suites.js (+ render.js `setInterior`): stop rendering the full exterior and its shadows in window rooms.** Measured: office desk 31 fps / 763 calls / 4.87M tris and suites 24 fps / 1051 / 5.5M at High pr 1.5 headed. With shadows off and the district hidden, both reach 52-60 fps at 186-266 calls / 0.54-1.6M tris. Fix:
   - (a) `engine.setInterior()`: set `sun.castShadow=false` for any interior. Fake the sun patch through the glass with a cheap unshadowed spot or a baked decal. Restore on `setInterior(null)`.
   - (b) Put a "window LOD" set on a third layer (bowl, pitch, roof, crowd impostor, players, scoreboard). The window camera enables layers 1+2 only, never layer 0. This is the brief's "pitch via exterior LOD2". The parked cars, traffic, city blocks, street props and trees stay off.
   - (c) Only enable the window layer when the window quad is in the camera frustum (`Frustum.intersectsBox` on the glass). Desk, trophy and lounge views then render the room alone (115 calls / 162K tris measured).
   - (d) Office key SpotLight: `castShadow` only on Cinematic, or set `shadow.autoUpdate=false` and update it once after load. It costs 117 calls / 0.65M tris per frame.
3. **interiors/suites.js: build only the active suite.** Problem: all 4 boxes, 186 meshes, 117 casters, 7 PointLights + 2 RectAreaLights. Measured 1045-1069 calls vs a 50-call budget. Fix: build the entered suite in full detail. Show the neighbours as one merged, unlit, non-casting shell behind closed doors (or skip them: their doors are already `locked-3/4`). Merge static geometry by material. Keep ≤3 lights, with the rest baked into an emissive/lightmap.
4. **assets.js + tools (asset pipeline): tier the textures and compress them.** Problem: 954-991 MB of estimated texture memory on every tier (budgets 64 / 192 / 400 MB) and 75 MB downloaded on every tier (budgets 15 / 35 / 60). Fix:
   - (a) `assets.texture/pbr`: load a tier-sized variant (Low 512, Medium 1024, High 2048 only for ground/facade hero sets). Generate `color_1k.jpg`/`_512` offline.
   - (b) Ship KTX2 (UASTC for normals, ETC1S for colour). The loader already registers KTX2Loader. This is about 4-6x less GPU memory.
   - (c) Pack roughness/AO(/metal) into one ORM texture. Drop AO maps on High, where GTAO runs.
   - (d) Resize embedded GLB textures (112 at 1024²) to 512 for props under 2 m and share them between models.
   - (e) Low: skip normal maps on props and skip UAL1_Standard (7 MB) in favour of the 2-3 clips Low uses.
5. **characters.js `buildVehicles` (parked cars): make them cullable and cheap.** Problem: `om-parked` is 347K tris in 3 merged meshes, casts shadows, and shows up in drone, match and office views. Fix: build parked cars from a low-poly variant (fewer rounded-box segments, 8-sided wheels instead of `WHEEL_GEO`). Split the lot into 4 merged chunks so frustum culling works. Set `castShadow=false`; a baked contact-shadow decal per bay is enough. Measured: casting off alone saved 0.31M tris per frame after fix 1.
6. **render.js + interiors/index.js: remove the interior entry hitch and long loads.** Problem: a 0.68-1.54 s frozen frame after the fade, programs 104 → 183, and entry 8.6-14.5 s on 7 of 13 office/suites entries. Fix:
   - Before `setFade(false)` in `enter()`, temporarily set the target camera layers and call `await renderer.compileAsync(scene, cam)`, then `renderer.initTexture()` for the room's textures.
   - Keep the light count stable: register the interior light rig once at boot with intensity 0 and visible, or keep exterior lights layer-matched, so exterior programs do not recompile.
   - Preload the room's GLBs during idle time after boot (`requestIdleCallback`) so E only instantiates.

### P2 (over budget but not blocking 60 fps on this Mac, or visible quality loss)
7. **render.js `_adapt`: adaptive resolution recovery.** Problem: pr stays at 0.65-0.75 for about 96 s after any heavy room or match. Light rooms and the plaza render soft. Fix: raise pr by 0.1 after 2 s above 58 fps, and reset `adaptive.pr` to the tier base on `interiorEnter`, `interiorExit` and `fulltime`. Give High a 0.85 floor and fix the scene cost instead.
8. **world.js LodSets: shadow casting for vegetation and props.** Problem: `island_tree` near LOD casts 113-187K tris; `planters` is one instanced draw of 49-97K tris (casts); pots and benches cast. Fix: set `cast:false` on planters, pots, benches and hydrants. Trees cast only from a ≤1K-tri shadow proxy (a separate InstancedMesh with `colorWrite:false` or a `customDepthMaterial` on a simplified mesh). Cut the planter plant LOD to ≤1.5K tris per instance. Measured: with parked cars, trees and props not casting, the plaza drops to 1.33M tris and the drone to 0.83M.
9. **cameras.js + render.js: match peaks.** Problem: High headed match peaks at 1038 calls / 6.51M tris with a 116 ms worst frame. The DOF Bokeh depth pass adds a third shadow render (0.32x per frame), and replay cuts trigger the spike. Fix 1 covers the shadow re-render. Also give BokehPass a depth-only layer mask (skip crowd and district) and pre-warm the replay and player-cam programs at kickoff (`compileAsync`).
10. **render.js tier table: Low shadows.** Problem: Low still runs 2x1024 cascades out to 110 u; shadows are 0.47-0.87M of Low's 0.57-1.21M tris. Fix: per the brief, Low uses one 1024 map within 60 u around the player, or no sun shadow plus the existing blob shadows. Medium uses a 120 u distance.
11. **Interiors dispose(): GPU texture leak.** Problem: textures +59 per media-center visit, +17-21 per suites visit, +5-9 for office and locker room; JS heap +about 20 MB per 4-room cycle. Fix: suites.js creates 5 `CanvasTexture`s (lines ~555-610) without `track()`, so they are never disposed. Add `track()`. In media-center.js check the reporter/character spawns and any per-visit GLB re-loads: if `assets.evict` is used, also dispose the evicted Textures (`texture.dispose()` on every map of the evicted glTF). Afterwards, confirm that `R.info.memory.textures` returns to the same value after every cycle.
12. **interiors/index.js: windowless rooms skip sun shadows.** Problem: media center still renders the sun shadow (0.33x per frame, 528K tris of exterior casters) while only layer 1 is visible. Fix: covered by 2(a). If not, set `sun.castShadow=false` when `windowView` is false.

### P3 (tidy-up)
13. **render.js GTAO `_overrideVisibility`**: the patched hook traverses the whole scene every frame (CPU). Cache the list of hidden objects and rebuild it only on `interiorEnter/Exit` or a quality change.
14. **characters.js `om-wheels`**: `frustumCulled=false` on a 33K-tri InstancedMesh that also casts. Compute the instance bounding sphere each frame (`computeBoundingSphere`) or cut the wheel to 12 segments.
15. **index.html: favicon**: add `<link rel="icon" href="data:,">` so headed Chrome stops logging the favicon 404. This is not UI text. The integrator decides.
16. **tools/smoke.py**: keep the `;true` suffix after `bus.on(...)` in evaluate strings, and write `smoke_results.json` per script. smoke2 currently overwrites smoke1's results.

## 5. Expected result if P1 1-3 and P2 7-8 land (from the what-if probes)
High plaza ≈ 1.33M tris / ≈ 430 calls. High drone ≈ 0.83M / ≈ 400. Office (window view, district hidden, no sun shadow) ≈ 0.55M / ≈ 190 at 52-60 fps with pr 1.5. Office desk ≈ 0.16M / ≈ 115 once the frustum gate is in. Room budgets still need the per-room merges to get under 70 calls. Re-measure with `perf.py <tier> [--headed --dsf 2]` and `probe.py --headed`.

## Screenshots (scratchpad, `/private/tmp/claude-501/s/265529994116/scratchpad/perf/shots/`)
- `high_headed_dpr2_11_owner-office_desk.png`: desk view with no window in frame, yet 777 calls / 4.96M tris are drawn.
- `probe_office_window_stadiumOnly.png`: the window view with the district hidden and no shadows still shows the full bowl and pitch.
- `<run>_01_walk.png`, `_02_drive.png`, `_03_drone_day.png`, `_04_drone_night.png`, `_20_match.png`, `_10_<room>_spawn.png`, `_11_<room>_<view>.png` for every run listed above.
- `regress_*.png`: each regression step (phone, job passed, cart, every interior, kickoffs from each room, tier stills, season review, continued save).
