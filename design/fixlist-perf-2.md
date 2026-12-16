# Phase 7 perf + regression re-QA, round 2 (game-perf-qa, 2026-12-15)

Read-only run. The only project file written is this one. Harness, raw JSON, logs and screenshots are in `shots/perf2/`: `perf.py`, `probe2.py` (pinned pixel ratio, room entry, per-visit leak, night switch), `regress.py`, `v1cmp.py`, `perf_<run>.json`, `probe2_high_headed*.json`, `regress*.json`, `log_*.txt`, `shots/`.

Machine and method are the same as round 1: Apple M4, Playwright Chromium 1208, ANGLE Metal, `--use-angle=metal --enable-gpu-rasterization --ignore-gpu-blocklist`. Pages were served over local HTTP from `owner-mode/`. Headed runs use 1440x900 at DPR 2. The headed rows are the real-world result. Headless rAF runs uncapped at 73-92 Hz, so headless 1%-low values of about 36 fps are mostly dropped-frame noise.

Contamination note: another QA agent's Playwright job (`qa_render.py`) shared the GPU during my first smoke run. That run showed an 11.6 s frame in drone-night and 10-16 s room entries, and none of its numbers are used here. Every reported run waited for the GPU to be idle first (`waitidle.sh`, `runall.log`). The headed rooms probe crashed twice for harness reasons: the browser closed, then a screenshot timed out waiting for fonts. The third attempt ran to the end.

"Pinned" means adaptive resolution was disabled and pixel ratio held at the High base of 1.5. This is the honest High cost. "Adaptive" means the game's own behaviour.

## 1. Numbers vs budgets (brief section 8)

### Load, download, memory
| Run | To start button | Start to first frame | Downloaded (budget) | Texture mem est. (budget) | renderer textures boot -> end | JS heap boot -> end |
|---|---|---|---|---|---|---|
| Low headless | 2.01 s | 0.08 s | **50.9 MB** (15) | **600 MB** (64) | 161 -> 372 | 234 -> 278 MB |
| Low 1280x720 CPU 4x | 4.19 s | 0.20 s | 50.9 MB | 600 MB | 164 -> 363 | 232 -> 277 MB |
| Medium headless | 1.83 s | 0.17 s | **61.2 MB** (35) | **815 MB** (192) | 202 -> 422 | 229 -> 278 MB |
| High headless | 1.88 s | 0.13 s | **65.7 MB** (60) | **842 MB** (400) | 238 -> 422 | 231 -> 286 MB |
| High headed DPR2 | 2.04 s | 0.22 s | 65.7 MB, 118 req | 842 MB | 232 -> 458 | 229 -> 277 MB |
Round 1: 75.1 MB and 954-991 MB on every tier. The High texture set (probe2) has 221 textures, 799 MB. Of that, **182 embedded GLB/canvas textures are 536 MB** (110 at 1024² = 583 MB, which includes a few file maps). The 39 file JPGs are 264 MB, and five 2048² hero maps are 107 MB of that. On High, 231 requests (59 MB) finish before the start button unlocks. The largest are UAL1_Standard.glb 7.0 MB, venice_sunset_2k.hdr 5.5 MB, jacaranda_tree.glb 4.3 MB and Ground037 color 4.0 MB.

### Exterior (fps avg / 1% low / worst ms / calls avg (peak) / tris avg (peak) / pr)
| Tier | Walk 20 s | Drive 20 s | Drone day | Drone night | Live match 30 s |
|---|---|---|---|---|---|
| **High headed, adaptive** | 58.5 / 24.7 / 83 / 253 (481) / 0.86M (1.78M) / 1.1-1.3 | 60 / 54.0 / 19 / 252 (516) / 1.32M (1.86M) / 1.2-1.3 | 60 / 53.9 / 19 / 456 / 1.18M (1.64M) / 1.4-1.5 | 60 / 53.9 / 19 / 446 / 1.45M (1.72M) / 1.3-1.4 | 59.4 / 29.6 / 83 / 378 (695) / 1.22M (1.98M) / 1.4-1.5 |
| **High headed, pinned 1.5** | plaza 60 / 56.9 / 18 / 421 (459) / 1.17M (1.69M) | - | 60 / 56.8 / 18 / 449 / 1.55M | 60 / 56.4 / 18 / 469 / 1.58M | 60.4 / 22.7 / **90** / 372 (**656**) / 1.06M (**2.31M**) |
| High headless | 90.7 / 36.7 / 27 / 275 (500) / 0.88M (1.82M) | 91.4 / 250 (501) / 1.28M | 92.5 / 423 / 1.13M | 88.6 / 438 / 1.45M | 89.1 / 33.8 / 44 / 342 (716) / 1.00M (2.01M) |
| Medium headless | 91.5 / 188 (266) / 0.60M (1.09M) | 89.9 / 170 (283) / 0.79M | 89.9 / 248 / 0.69M | 90.7 / 255 / 0.78M | 88.8 / 161 (292) / 0.63M (0.88M) |
| Low headless | 91.6 / 79 (**201**) / 0.23M (**0.76M**) | 89.8 / 130 (**239**) / **0.71M** | 91.1 / 145 (201) / 0.26M (0.59M) | 90.2 / **162** (213) / **0.38M** | 88.9 / **154** (230) / **0.51M** |
| Low 720p CPU 4x | 77.4 / 34.6 / 52 / 156 (218) / 0.54M | 76.2 / 56 (229) / 0.31M (0.75M) | 77.2 / 194 / 0.51M | 77.2 / 207 / 0.62M | 69.6 / 33.2 / 42 / 80 (231) / 0.23M (0.71M) / pr 0.7-1 |
Round 1 for comparison: High headed walk had 381 calls (peak 605) and 2.03M tris (peak 3.96M). The match peaked at 1038 calls / 6.51M tris with a 116 ms worst frame and pr down to 0.75. Low walk was 0.57M (1.29M peak).

### Interiors, High headed DPR2 (fps / 1% low / worst ms / calls / tris)
| Room, view | Round 1 adaptive | Round 2 adaptive (pr) | Round 1 **pinned 1.5** | Round 2 **pinned 1.5** | Budget |
|---|---|---|---|---|---|
| Office spawn | 48.1 / 10.6 / 119 / 737 / 4.77M | 60 / 53.9 / 19 / 165 / 0.28M (1.4) | - | 65.3 / 48.1 / 21 / 165 / 0.28M | 70 / 60K |
| Office window | 51.0 / 4.1 / 351 / 608 / 2.76M | 56.2 / 19.7 / 84 / 227 / 0.57M (1.2-1.3) | 27.4 | **37.3** / 32.2 / 31 / 237 / 0.58M | |
| Office desk | 60 @ pr 0.7 / 777 / 4.96M | 60 / 309 / 0.92M (1.1) | 31.2 | **46.6** / 32.5 / 31 / 296 / 0.91M | |
| Office trophies | 60 @ pr 0.7 / 789 / 5.41M | 60 / 154 / 0.26M (1.0-1.1) | 27.3 | 56.1 / 47.8 / 21 / 154 / 0.26M | |
| Office lounge | 60 @ pr 0.7 / 633 / 2.97M | 60 / 282 / 0.63M (0.9) | - | **43.7** / 32.4 / 31 / 270 / 0.59M | |
| Suites spawn | 56.8 / 9.4 / 267 / 1067 / 5.46M | 57.7 / 29.7 / 35 / 510 / 1.38M (1.4) | 23.9 | **50.2** / 29.6 / 41 / **562** / 1.51M | 50 / 45K |
| Suites lounge | 55.3 / 19.3 / 85 / 1058 / 3.88M | 60 / 587 / 1.16M (1.2) | - | **42.8** / 26.8 / 50 / **559** / 1.16M | |
| Suites balcony-wide | 60 @ 0.7 / 586 / 1.75M | 60 / 311 / 0.54M (1.3) | - | 70.7 / 47.8 / 21 / 255 / 0.49M | |
| Media press-wide | 60 @ 0.75 / 269 / 0.80M | 60 / 263 / 0.68M (1.3) | - | 65.6 / 33.1 / 31 / 263 / 0.68M | 60 / 55K |
| Media booth | 60 / 174 / 0.46M | 60 / 138 / 0.29M (1.2) | - | 71.5 / 26.5 / 50 / 138 / 0.29M | |
| Locker lockers-wide | 60 @ 0.7 / 149 / 0.22M | 60 / 128 / 0.18M (1.4) | - | 71.2 / 47.8 / 21 / 134 / 0.18M | 90 / 80K |
| Locker tunnel | 60 / 101 / 0.16M | 60 / 80 / 0.08M (1.3) | - | 72.5 / 48 / 21 / 80 / 0.08M | |
Pinned headed values above 60 fps come from the rooms probe window, which was not vsync-capped in that session. Compare the pinned rows by ratio, not against 60. The same office views pinned in the first (crashed) probe attempt gave window 37.1, desk 48.2, trophies 55.5 and lounge 47.3, which agrees within 2 fps.

Shadow cost inside rooms (pinned): the office still renders `shadow(SunLight+SpotLight)` at 87-125 calls / 0.19-0.34M tris per frame. The suites render `shadow(SunLight)` at 200-208 calls / 0.54-0.59M. The media center and locker room are on SpotLight only (21-38 calls).

Medium and Low rooms (headless): Medium suites spawn 374 calls / 0.98M and lounge 381 / 0.78M. **Low suites spawn 317 calls / 0.73M** against a Low budget of 150 / 250K. Every other Low room is 25-124 calls / 0.01-0.19M.

### Room entry, exit and night switch (High headed)
| | Round 1 | Round 2 |
|---|---|---|
| E to playable, High headed | 1.2-3.3 s warm; **8.6-14.5 s** on 7 of 13 late office/suites entries | **1.22-2.51 s** across 12 entries over 3 cycles, plus 4 in the perf run (1.41-1.72 s) |
| E to playable, Medium headless | - | office 2.55, media 5.0, locker 6.0, **suites 8.45 s** |
| E to playable, Low headless / 720p CPU 4x | - | 1.05-3.47 s, **media 7.26 s** / 1.38-2.33 s |
| First frame after fade | 1.54 s office, 0.68 s suites frozen | worst of the first 30 frames: 16-36 ms; suites **47-62 ms**, media 31-65 ms |
| Exit | - | 0.86-1.23 s; one **682 ms** frame after a suites exit (attempt 2 only, not repeated) |
| Programs | 104 -> 183 on office entry | 98 -> 202 on the first office entry; plateaus at **~410-460** after one 4-room cycle (round 1 plateau 265) |
| Night on (`setNight(true)`, drone, pinned) | not measured | **484 ms frame at +695 ms and 200 ms at +200 ms**, programs 102 -> 247 |
| Night off | not measured | **203 ms** frame at +203 ms |

### Texture leak per visit
Leak per visit is measured in `renderer.info.memory.textures` after exit, with 3 cycles of 4 rooms, headed High.
- Cycle 1 (warm-up): office +22, suites +27, media +20, locker +9.
- Cycle 2: +2, +3, +3, **+16 (locker)**.
- Cycle 3: -12, +1, +3, +6.
- End of each cycle: 323 -> 351 -> 353. Geometries flat at 214 from cycle 2. Heap stable at 281-314 MB.
- regress.py (headless): 363 -> 375 -> 385 over cycles 2-3, so +10-12 per cycle, mostly locker room (+8-10 per visit). Round 1 was +87-94 per cycle. The regression check `interior_no_gpu_leak` (threshold +5 over 2 cycles) still FAILS on +22.
- Outside rooms, renderer textures grow by about 73-97 across one live match (mem_after_interiors -> mem_end on every tier). This was not separated per match. See P3-12.

## 2. Round-1 items: status
| # | Item | Status | Evidence |
|---|---|---|---|
| P1-1 | Shadow maps once per frame | **FIXED** | High match: `shadow(SunLight)` 2.14 per frame, of which 1.14 are empty (skipped). The real render is once. High plaza shadow tris 0.65M / 105 calls (round 1: 2.13M). Walk avg 2.03M -> 0.86M tris. |
| P1-2 | Window rooms: no exterior / sun shadow behind the walls | **PARTIAL** | Office calls 608-789 -> 154-309 and tris 2.7-5.4M -> 0.26-0.92M. Pinned 1.5 still misses 55 fps: window 37, desk 47, lounge 44 (round 1: 27 / 31 / -). Two parts are not done: (a) `sun.castShadow` stays on inside rooms (87-125 shadow calls), and (d) the office key SpotLight still casts on High (`owner-office.js:489 lights.key.castShadow = H2`). The window set is drawn (screenshot `high_headed_dpr2_11_owner-office_window.png`). |
| P1-3 | Suites: only the active suite | **PARTIAL** | 1067 -> 510-562 calls and 5.46M -> 1.38-1.51M tris. That is still **11x the 50-call budget**, with 200-208 sun-shadow calls. Pinned spawn 50 fps and lounge 43 fps. Low suites 317 calls. `suites.js:415` sets `frustumCulled=false` on a model root. |
| P1-4 | Tiered and compressed textures | **PARTIAL** (KTX2 deferred, not re-flagged) | Low 954 -> 600 MB, Medium 991 -> 815, High 991 -> 842 (budgets 64 / 192 / 400). Download 75 -> 51 / 61 / 66 MB (budgets 15 / 35 / 60). Not done and not blocked by KTX2: (d) the embedded GLB textures (536 MB, 110 at 1024²) are not resized. (e) Low still downloads UAL1_Standard 7 MB and the full GLB set. |
| P1-5 | Parked cars cheap and cullable | **FIXED** | `om-parked` no longer appears in any top-18 breakdown. `om-wheels` is 32.5K tris and still casts (see P3-14). |
| P1-6 | Interior entry hitch and long loads | **FIXED on High, PARTIAL on Medium/Low** | High 1.2-2.5 s with first frames ≤36 ms (suites ≤62). Medium suites 8.45 s, locker 6.0 s and media 5.0 s. Low media 7.26 s. The 6 s `compileAsync` timeout in `interiors/index.js precompile` is the likely ceiling. Programs plateau about 60% higher than round 1. |
| P2-7 | Adaptive recovery | **FIXED** | pr is back at 1.4-1.5 in each room spawn after a heavy room. Match ends at 1.4-1.5 (round 1: 0.75). The floor is 0.85. |
| P2-8 | Vegetation/prop shadow casting | **PARTIAL** | Planters, pots and benches have `castTris 0`. `world-lod-island_tree` still casts 113K (High walk) and 52-92K (Low), with no proxy. `world-trim` 34K casts. |
| P2-9 | Match peaks / Bokeh depth / replay pre-warm | **PARTIAL** | Peak 1038 -> 656-716 calls and 6.51M -> 1.98-2.31M tris (over the 1.5M budget at peak). Worst frame 116 -> 83-90 ms with 6-9 frames >33 ms per 30 s. Bokeh depth is still a full scene pass (0.14 per frame, 20 calls / 51K). The pre-warm was deferred by the integrator. |
| P2-10 | Low shadows | **PARTIAL** (engine limit noted) | Low shadow is one pass per frame at 31 calls / 0.15M (round 1: 0.47-0.87M). Low still exceeds 150 calls at peaks (201-239) and 250K tris in drive (0.71M), match (0.51M) and suites (0.73M). |
| P2-11 | Interior GPU leak | **PARTIAL** | +87-94 -> +2-12 per 4-room cycle after warm-up. The locker room is still +6-16 per visit. |
| P2-12 | Windowless rooms skip the sun shadow | **FIXED** | Media and locker pass list shows `shadow(SpotLight)` only. |
| P3-13 | GTAO visibility cache | NOT FIXED (deferred) | cpuRender 4-7 ms on High is not a bottleneck. |
| P3-14 | `om-wheels` culling | **PARTIAL** | Culled (per changelog). Still 32.5K tris, casting, in every exterior view including Low. |
| P3-15 | Favicon 404 | **FIXED** | 0 console errors in the headed runs. |
| P3-16 | smoke.py hygiene | not re-checked | |

## 3. Regression (High headless `regress.json`, reduced motion `regress_rm.json`, `v1cmp.json`)
| Flow | Result |
|---|---|
| New game, intro, HUD | PASS |
| Phone: open, 3 jobs, Sound toggle | PASS |
| All 7 job types pay their listed reward; abandon; timeout fail | PASS (both runs) |
| Map fast travel to all 10 areas, every panel | PASS |
| Golf cart (moved 41 u), borrowed car, drone | PASS |
| All 4 interiors: enter, every panel trigger, exit by E, camera layers restored | PASS |
| Full live match (kickoff, goals, fulltime, night on/off, report), back to golden | PASS |
| Skip button; media-center press conference ("Match 2 of 20 · Win 1-0") | PASS |
| Kickoff from office window / suite balcony / locker tunnel | PASS (`kickoff.from` correct) |
| Tier switching: phone button cycles Cinematic, Low, Medium, High; `window.QUALITY` set at runtime; persisted | PASS, no errors. From reading the code (not measured): `assets.js:85` reads the tier once at load, so a runtime tier switch keeps the boot tier's textures until reload. |
| Season end (Season 1 review) -> season 2 (match 0, record reset) | PASS |
| Save, reload, Continue | PASS ("season 2, match 1", cash identical) |
| Reduced motion: flag, grain frozen at 0, no DOF, every flow above | PASS |
| GPU growth across interior cycles | **FAIL** (+22 over 2 cycles, threshold +5; was +181) |
| v1 vs current UI text | Identical intro, HUD and panel IDs. Diffs are random only: sponsor offers, job picks, and the match result's fan-rating line |
| Console errors / warnings | **0 / 0** in every idle-GPU run (5 perf runs, both regressions, v1cmp, rooms probe). Only the contaminated smoke run logged `ERR_CONNECTION_RESET` on `Tiles074/normal_1k.jpg`, from the test server under load. |

No new functional regression. There is one new performance regression: the night on/off hitch from the flood light-list switch (below).

## 4. What remains, prioritized

### P1
1. **Office and suites below 55 fps at High's real pixel ratio.** Pinned 1.5: office window 37, desk 47, lounge 44. Suites spawn 50 and lounge 43 at 510-562 calls. The game only reaches 56-60 because adaptive drops pr to 0.9-1.3.
   - Likely cause: the sun still casts inside rooms (office 87-125 shadow calls / 0.19-0.34M tris, suites 200-208 / 0.54-0.59M), and the office key SpotLight casts on High.
   - Fix: in `engine.setInterior()`, set `sun.castShadow=false` for every room and restore it on exit. Fake the sun patch with an unshadowed spot. Set `owner-office.js:489` `lights.key.castShadow` to Cinematic only, or bake it once (`shadow.autoUpdate=false`).
   - Suites: merge static meshes by material, drop `frustumCulled=false` (`suites.js:415`) and cap casters. The target is ≤150 calls, against a budget of 50.
2. **Night on/off hitch: 484 ms + 200 ms (on), 203 ms (off), headed High.** This happens at every match kickoff and full time, because the match switches to night.
   - Likely cause: `setSpotsOn` in `main.js` compiles with `compileAsync(scene,cam)` while `setTimeOfDay('night')` swaps env/HDRI and the grade in the same frame. The override programs (GTAO `MeshNormalMaterial`, shadow depth, Bokeh depth) and the new environment are not covered by that compile. It also races a 4 s timeout and then applies anyway, so on a busy machine the compile runs synchronously. The contaminated smoke run hit an 11.6 s frame here.
   - Fix: pre-compile both light sets once at boot behind the loading screen (spots visible, `compileAsync`, then hide). Or keep the 8 spots in the light list at intensity 0 only on Medium+ outside rooms, and drop them only inside window rooms where the cost was measured. Also pre-load the night HDRI PMREM at boot.
3. **Texture memory and download still 3-9x over budget (KTX2 deferred, not re-flagged).** Low 600 MB / 51 MB, Medium 815 / 61, High 842 / 66 (budgets 64/15, 192/35, 400/60).
   - Cause: 182 embedded GLB textures = 536 MB, all at 1024², on every tier. Only the file JPGs were tiered.
   - Fix without an encoder: in `assets.js`, downscale the embedded GLB images at load (`createImageBitmap(img,{resizeWidth})` to 512 on Medium and 256 on Low, 512 for props under 2 m on High), then dispose the source. Pack roughness/AO into one map. On Low, skip `UAL1_Standard.glb` (7 MB) and jacaranda_tree (4.3 MB). The estimated gain is about 400 MB on Low and Medium.

### P2
4. **Low tier over its budget in places.** Peaks are 201-239 calls (budget 150). Tris are 0.71M driving, 0.51M in the match and 0.73M / 317 calls in the suites (budget 250K). Likely cause: island_tree LOD still casts 52-92K on Low, `om-wheels` 32.5K casts, `world-trim` 34K and `world-rail` 31K are single unculled meshes, and the full suites rig loads on Low. Fix: Low uses no tree or wheel casting, a low-poly wheel, and a stripped suites rig (no window set, ≤3 lights).
5. **Room entry 5-8.5 s on Medium and 7.3 s on Low (media center).** High is fixed at 1.2-2.5 s. Likely cause: the per-entry `compileAsync` of the full scene for the new light set, with a 6 s timeout, plus program count plateauing at about 410-460. Fix: compile each room's light set once during idle after boot (`requestIdleCallback`) and keep the exterior light count constant across enter and exit.
6. **Match spikes.** High headed has 6-9 frames over 33 ms per 30 s. Worst is 83-90 ms, and the pinned peak is 656 calls / 2.31M tris. Fix: give the Bokeh depth pass a layer mask (it is a full 20-call scene pass in replays), pre-warm the replay and player-cam programs at kickoff, and stop tree shadow proxies from feeding the match cascades.
7. **Locker-room texture growth of +6-16 per visit** keeps the leak check failing (+22 over 2 cycles). Fix: `track()` and dispose the per-visit textures in `locker-room.js` (canvas nameplates or kit maps are likely). Confirm with `renderer.info.memory.textures` returning to the same value each cycle.

### P3
8. Island_tree shadow proxy (113K cast tris on High walk), still deferred.
9. Headed High walk showed 13 frames over 33 ms (worst 83 ms) in the first 20 s after boot. Loop 1 had 0, and the pinned plaza probe was clean. This is probably streaming or first-upload after start. Pre-upload with `renderer.initTexture` behind the start fade and re-check.
10. Runtime tier switch keeps boot-tier textures until reload (from code, `assets.js:85`). Either reload textures on a tier change or note in the phone toast that it needs a restart (UI text is frozen, so this is the integrator's call).
11. Program count plateaus at about 410-460, against 265 in round 1. Watch it if GPU memory gets tight.
12. Renderer textures +73-97 across one live match. This was not isolated, so check whether replay buffers or match characters are disposed.
13. GTAO `_overrideVisibility` cache (P3-13) is still deferred; CPU render is 4-7 ms.

## 5. Screenshots (`shots/perf2/shots/`)
- `high_headed_dpr2_01_walk.png`, `_02_drive.png`, `_03_drone_day.png`, `_04_drone_night.png`, `_20_match.png`: exterior per run (same naming for `high_`, `medium_`, `low_`, `low_720_cpu4x_`).
- `high_headed_dpr2_11_owner-office_window.png`: the window set renders (bowl, pitch, ads) at 227 calls / 0.57M.
- `high_headed_dpr2_10_suites_spawn.png`, `_11_suites_lounge.png`: the views that miss 55 fps pinned.
- `probe2_high_headed_rooms_*`: pinned room views from the rooms probe.
- `regress_*.png`, `regress_rm_*.png`: every regression step.
