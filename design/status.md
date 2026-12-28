# Status

| Phase | State |
|---|---|
| 0 Audit | done (fps 67–74, no errors) |
| 1 Brief | approved by user |
| 2 Assets | done: 189 MB optimized (hdri 91 incl. 4K cinematic, textures 44, models 43, people+anims 10); CREDITS.md + manifest.json |
| 3 Engine | done: three.js 0.187, AgX, HDRI IBL, shadows, GTAO, bloom, SMAA, DOF, tiers; High 70–74 fps; smoke test pass |
| 4 Build | done 12-13: all 8 modules present + parse OK (notes missing: environment, owner-office, suites) |
| 5 Integrate | done 12-13: all 8 modules live, smoke test pass, 0 console errors (backup index_v2_backup.html) |
| 6 QA | done 12-13: fixlist-visual-1.md, fixlist-perf-1.md (office 27–31, suites 24 fps headed High) |
| 7 Fix loop | loop 2 done 12-15: all P1 of both lists, most P2 (see changelog); smoke + smoke2 pass, 0 console errors; headed High 60 fps (vsync) in walk/drive/drone/match/all pinned room views except office window 46 @pr1.5; after-shots shots/fix2/, perf shots/fix2/perf/ (backup src_backup_pre_fix2/, index_v3_backup.html). loop 1 done 12-13 (shots/fix1/, src_backup_pre_fix1/) |
| 8 Video | DONE 12-16: video/trailer.mp4 (72.6 s, 1080p60, 95 MB, seed 10, Cinematic). Match fix: auto-start, frozen clock during room loads, reseed at kickoff, crowdFill. Stills in shots/video/. Known: close crowd shots thin (1 fan/4 seats), shot 07 has no players |
| 9 Publish | not requested |

## Changelog

### 2026-12-28 Movie pass integrate: cartoon grade, smoother controls (game-integrator)
Backups: `index_v10_backup.html`, `src_backup_pre_movie_integrate/`. Not pushed.
- main.js (cinematics TODO 1): mouse-drag fling inertia (velocity from the last 90 ms, cap 6 rad/s, coast tau 0.16 s, off under reduced motion); auto-recenter is held for 0.8 s after a drag and eases back over 0.7 s; walk/drive recenter rates are now frame-rate independent (`1-exp(-dt*k)`).
- main.js (characters TODO 1): owner start/stop ramp, tau 0.12 s, top speeds 7.5/14 unchanged. Menus, cinematics, live matches and room transitions still stop him at once. The unstuck hop only counts while input is held (a coasting stop cannot trigger it). Measured: 90 % walk speed in 265 ms, stop coast 0.73 u over 0.54 s.
- main.js (characters TODO 3): the legacy `swing()` calls are not fully dead (they animate the box people when characters.js is missing), so `swing` now returns early for wrapped people (`userData.rig`). The fallback is kept.
- index.html (cinematics TODO 2): intro bars match 2.39:1 (`max(0px,calc((100vh - 100vw / 2.39) / 2))`), transition .6 s cubic-bezier(.45,0,.2,1).
- render.js (cinematics TODO 3): the stylized animated-film FinishShader (same uniform names plus depth/normal/fog/ink) and `STYLE` (sat x1.06, lift +lavender, warmth .6, exposure x0.92). Tiers: bloom .30/.65 Medium, .38/.72 High, .42/.75 Cinematic; vignette 0/.10/.12/.14; grain and CA 0 on every tier; ink outline .85 High, 1 Cinematic (x.6 in rooms). Aerial depth fog on High/Cinematic (fogAmt .5 from 40 u, night .35 from 60 u, off in rooms without a window). High keeps `pr: DPR()`, `minPr 1`.
  - Tone mapping: NeutralToneMapping. AgX vs Neutral compared on 5 poses (shots/movie/final/grade_tests/neutral_vs_agx_*.jpg): AgX greys the teal/coral/stucco paint; Neutral keeps it.
  - Bloom threshold: the TODO's 0.85 clipped 12-24 % of the frame in no-sun daylight and halved saturation (varC), 1.3 still glared (varD). The TOD thresholds stay (no-sun 40, night 2.5): bloom stays on emissives and floods, which also keeps the no-glare rule.
  - Ink and the G-buffer: (a) the TODO's first-derivative depth Sobel inked grazing floors (lavender band over the plaza), so it was replaced with a near-side second difference (planes are about 0). (b) Alpha-cut cards (tree leaves, rails, nets, seat cards) entered the GTAO override G-buffer as solid quads, drawing boxes of AO and ink around every tree. They now draw with a cutout normal material. (c) People are deformed in characters.js shaders that the override cannot reproduce, so the post line sat about 3 px outside their bodies, doubling their hull ink. People now enter the G-buffer with ink mask 0 (normal alpha). Result: architecture gets the post ink, people only their own hull ink, foliage none, and there are no double lines. Before/after crops: grade_tests/outline_tree_fix_steps.png, outline_people_offset_before_fix.png.
- tools/smoke.py (environment TODO 1): the locker room is visited last. All 4 rooms are entered.
- Conflict check: `_toon.js` skips people (they keep their own cel shading), the post ink skips people (they keep their hull ink at 4.5-18 u, High/Cinematic) and the night haze cone is transparent (not in the G-buffer, no ink). Golf cart, no-sun default, gameplay, text and economy are unchanged.
Tests (headless Chromium, Metal, 1440x900): smoke.py passes boot, phone + job, 4/4 rooms, walk-out kickoff, full match (2-0 report), press panel, suites and office kickoffs, season end; smoke2.py passes all room cameras and office low/medium/high. 0 console errors, 0 warnings in both runs and in every harness run.
Perf (High; the environment harness, same 22 poses as environment-notes, pr 1): mean 90.6 -> 89.3 fps, mean calls 232 -> 235, min 80.9 (media booth). smoke.py walk: Low 79.9, Medium 90.2, High 85.9, Cinematic 29.1 @pr2 (pre-pass logs 26-30); match High 84.1 fps / 444 calls; drone night 90.7. At DPR 2 (High pr = DPR) the ink + fog pass costs about 1.1 fps (66.7 vs 67.9, 60.9 vs 62.0), about 0.3 ms.
Shots: shots/movie/final/ (plaza, stadium_facade, street, media_center_outside, media-center_inside/press-wide/podium-close, owner-office_inside/desk/window, match_broadcast, goal_replay, goal_replay_2), compare_sheet_1.jpg and compare_sheet_2.jpg vs shots/movie/env/before (match and replay vs shots/movie/cameras/before), perf.json, perf_env_harness_high.json, grade_tests/.
Seen, not changed: an office NPC walks into the owner-office window camera (owner-office_window.png; _life.js routine). smoke frame 31_press_room_after_match is blocked by the owner's hair, the same in the pre-pass base copy (the test pose puts the camera in his head).

### 2026-12-17 Build 4: people you can talk to, living interiors (stadium agent)
- Data-driven NPC roster (src/npc-roster.js) and dialogue panel (src/dialogue.js). Press E near anyone to talk: district fans, concourse fans, visitors, counter staff, and the office, locker-room, media and suite people. Choices are 1/2/3, Esc or touch.
- Interiors are populated (src/interiors/_life.js). There are 11 named people: an assistant and finance director in the office, captain, striker, defender and physio in the locker room, 2 reporters in the media center, and 3 VIP guests in the suites.
- Office: eye-level camera, the pitch visible through the window, a meeting table, bar cart, TV wall, lamp, desk phone and papers.
- New gesture clips: wave, nod, phone, selfie. No economy change; replies open existing panels only.
- Backups: src_backup_pre_build4/, index_v7_backup.html. Shots: shots/build4/.

### 2026-12-16 Build 3: internal stadium (stadium agent)
- Upper tiers 1-3 are walkable: rows, aisles with half steps, one jump = one row, sit in any built seat, and lift landings T1-T3. Map entries added for Owner's office, Elevator (nearest) and Escalators.
- Added 3 outer glass lifts with bridges (4 in total) and 4 escalator pairs with animated steps. The owner and NPCs both ride them. Lit balustrades and wayfinding signs are in place.
- Living crowd (src/stadium-people.js). Fans stroll, queue and buy, use the restrooms, use the stairs and escalators, and go to their seats. Staff serve. Seated fans react. Everyone looks at the owner, gives way, stumbles when bumped and dodges the cart. Positions are on a real-dt clock and animation is synced to speed.
- Rooms: walk-in restrooms, procedural 3D food, cups, fan-bar stools (credited GLB, instanced), polished concrete and precast wall panels.
- Fixes: menu price spacing, a wide lift-car camera, the gate name sign readable at golden hour, the stairs-stuck hotfix ffd89f8 ported with footFree and stair balustrades, the unstuck hop no longer drops more than one step, and landing rails 0.16 m deep.
- No assets were downloaded. The requested list is in design/environment-notes.md.
- Shots: shots/build3/{before,after}/ and shots/build3/compare_sheet.jpg.

### 2026-12-16 Walk-in stadium (stadium agent)
- New src/stadium-layout.js (shared bowl math + air-column walk model) and src/stadium-interior.js (module 'stadium-interior': 3 gates with turnstiles, ground + upper concourse, 6 kiosks with priced menus, 4 restrooms, 2 stair flights, 4-stop glass lift linked to owner-office/suites, wayfinding, staff/fans).
- world.js: lower bowl rebuilt with rows/risers, aisles with half steps + handrails, front/mid vomitories and tunnels, facade gate openings. main.js: per-foot height physics (step 0.45 m, jump onto rows), lift keys 1-4, stand seats in SIT, crowd hidden in aisles. cameras.js: air-column occlusion + shorter boom under ceilings.
- Tests: scratchpad ctl/t_stadium.py 14/14 PASS; t.py, t_sit.py, smoke.py, smoke2.py 0 console errors. High fps: plaza 74.4, concourse 73.3, stands 77.0, upper concourse 73.2.
- Shots: shots/stadium/before|after, shots/stadium/compare_sheet.jpg; notes in design/environment-notes.md.

### 2026-12-13 Phase 5 integrate (game-integrator)
- main.js already loaded world/characters/cameras/audio through the engine contract (init/update/onEvent/setQuality/setTimeOfDay/override) and the interior manager lazy-loads the 4 rooms; verified all hooks fire, no rewiring needed.
- main.js: added `refs.audioLegacy {crowdG, engG}` so audio.js mutes the legacy noise crowd/engine layers (audio-notes hook 1).
- main.js: area-marker beacons hidden while inside an interior (they showed through the office and suite glass).
- index.html: unchanged (no new UI text).
- Interiors per GAME_PIPELINE "Added scope": office desk -> finance/report panel, trophies -> season (stadium) panel, window -> kickoff from:'owner-office'; suites counter -> VIP panel, balcony -> kickoff from:'suites'; locker room tactics/tunnel -> walk-out -> kickoff from:'locker-room'; media-center podium -> last-match report (result + fan-rating change) plus projector screen. All verified in Playwright.
- Missing notes files (environment, owner-office, suites): modules read directly, complete, no stubs.
- Smoke test: tools/smoke.py, tools/smoke2.py; logs + stills in shots/integrate/.

### 2026-12-13 Phase 7 fix loop 1 (game-integrator)
Perf P1
- render.js: shadow maps render once per frame (`shadowMap.autoUpdate=false`, armed before composer/accumAdd); Low refreshes every 2nd frame at 60 u, Medium 120 u. New layer WINDOW (2), `setWindowVisible`, `resetAdaptive`, `rampExposure`.
- interiors/index.js: window rooms render the room (layer 1) plus a stadium "window set" (layer 2: bowl, stands, pitch, roof, crowd, floods, sky) that casts no sun shadow; the window set is drawn only while a glass box is in the frustum (or the camera is outside the shell). Exterior lights join layer 1 so programs keep one light set. Rooms are compiled with `compileAsync` and textures uploaded behind the fade (no frozen frame; first frames <= 30 ms). `loading`, `ready()`, `posePlayer()` added.
- suites.js: one movable light rig (area/point + counter + balcony) follows the current suite, other suites' boxes are hidden unless seen from the balcony; corridor 2 points (-40 %).
- characters.js: parked cars built low-poly (1-seg boxes, 10-sided wheels), 2 cullable chunks, castShadow off, one baked contact-shadow decal mesh; `om-wheels` frustum culled. `release/despawn` dispose rigs (skeleton bone textures, shoes, mixer); spawned people not attached to a scene are cleaned up.
- Texture leak: per visit +2/+3 textures (was +59 media centre, +17-21 suites).
- assets.js + assets/textures/*/*_1k.jpg, *_512.jpg (made locally with sips from the same CC0 sources; manifest refreshed): Low 512, Medium 1K, High 2K only for 6 ground/facade sets, no baked AO on High. KTX2 deferred (no encoder installed, nothing downloaded).
- main.js: the 8 floods are only in the light list while lit (switch waits for a background `compileAsync`); window rooms at night use 4 floods at double intensity.
- render.js `_adapt`: +0.1 pr per 2 s above 58.5 fps, drop below 55, 20 s cap after a drop; High floor 0.85; reset on room enter/exit and full time.
- world.js: benches, bins, hydrants, barriers, pots, planters no longer cast.
Visual P1
- Night pitch: grass roughness >= .93, normalScale .35, no stripe gloss; 8 spots (2 per mast, cross-thrown onto x +-12/+-28, z +-9, angle .95, penumbra .9, 1400 each); cones .012 with a 4-25 u distance fade; night bloom threshold 2.5, strength x.667.
- Beacons, rings, arrows and area labels hidden in capture, photo mode and scripted shots (`cleanView()` in main.js, `cameras.shotActive`).
- Capture: room enter/exit settles on the virtual clock before the shot clock moves; `enterInterior` leaves the current room first, `exitInterior` is instant; trailer.json gets exit events before shots 10 and 13, shot 13 keys raised (+12 u first key, mid key y 26).
- Golden grade per list (sun 0xFFC08A 2.6, fog .0011, sky turbidity 3.5); fog height falloff.
- Characters: cloth regions use a smoothed copy of the body (Laplacian + volume give-back) and sit looser; builds (athletic / average / heavy) for owner, staff, guests and fans; players stay athletic.
- Media centre: spawned people turned into the room's frame (reporters seated facing the podium, spokesperson facing the room, commentators at the desk); mic flags renamed TIDEWATER TV, BAYSIDE 98, COAST 24, PIER NEWS, HARBOUR FM.
- Suites: guests seated on the cushions by the posed pelvis height, facing the pitch.
P2
- Podium: owner steps behind the lectern facing the room while the panel is open (and in capture); podium-close camera re-aimed.
- Bookmarks: office-window, suite-balcony, tunnel-walkout, skyline-night, main-gantry/pitch-broadcast, plaza-tele moved; crowd-north and tight-gantry marked matchOnly.
- Night sky: forest horizon faded into haze up to ~27 deg. Night windows 18 % residential / 28 % office lit with colour and intensity variation. LED ribbon x1.15, legacy ads x1.2, ledM 1.6 at night.
- Tunnel: exposure adapts down to 0.7 over 1.2 s near the mouth and during the walk-out; backdrop card clamped 1.7 -> 1.25.
- Office: window/kickoff cameras offset 0.5 u and look 2 u lower, trophies camera square to the cabinet, glass envMapIntensity 1.
- index.html: empty favicon link (no 404 noise).
Results (headed Chromium, Metal, 1440x900 DPR 2, High; before -> after): walk 60/381 calls/2.03M tris -> 60/267/0.86M; match 59.8 (worst 116 ms, pr 1.0) -> 58.7 (worst 67 ms, pr 1.3); office window 51 @pr 0.8 -> 56.2 @pr 1.2, desk/trophies/lounge 60 @pr 0.7-0.75 -> 60 @pr 0.9-1.1; suites spawn 56.8 @pr 0.7 (1067 calls) -> 57.6 @pr 1.4 (526), lounge 55.3 -> 60; entry 14.3/12.8 s -> 1.8/1.8 s. Texture estimate High 991 -> 842 MB, Low 601 MB, Medium 815 MB (still over budget: GLB/HDRI textures, KTX2 deferred). smoke.py + smoke2.py pass, 0 console errors/warnings. Stills: shots/fix1/ (same names as shots/qa1/), perf JSON shots/fix1/perf_high_headed_dpr2.json.
Deferred: KTX2/ORM packing and GLB texture resizing (no encoder, no downloads); Bokeh depth layer mask and replay pre-warm (perf P2-9); GTAO visibility cache (P3-13); tree shadow proxies; car panel-gap detail (visual P2-8); interior-mapped night rooms; 2 shadow-casting floods; SunLight cascade count is fixed at 2 in three r187 (Low uses 60 u + every 2nd frame instead of one map).

### 2026-12-15 Phase 7 fix loop 2 (game-integrator)
Visual P1
- N2 bystanders on pitch: FIXED. main.js hides all roam fans while a match is live, culls fans within 6 u of capture cameras, and re-picks wander targets whose segment crosses the bowl box (|x|<48, |z|<36).
- N1 golden grade: FIXED. render.js TOD.golden per list (el 13, 3.3, env .32, exposure 1.0, fog D9BFA4/.0009, hemi .14), gain nudged to 1.045/.935. drone-day R-B -2.4 -> +11, sat 33 -> 48 (measured before the last gain nudge).
- N3 night flood shadows: FIXED. Spots 0 and 2 cast on High (1024) / Cinematic (2048), bias -.0005, normalBias .02, near 8, far 90; shadowed floods carry 2x light, others .67x (same total). Outer floods aim 3 u lower; night hemi .06. Blob shadow decals under every player (opacity .55 Low/Medium, .28 High+). Players cast within 95 u on High+. While floods cast, the moon cascade is off (same shadow budget; see perf).
- Hero cameras: FIXED. office-window [1.2,21.5,42] (old one sat inside the roof slab), 2 terrace posts removed; suite-balcony at seat-eye height [48.95,21.65,9], 70 mm; plaza-tele [-3,2,126] -> [-1,7.5,48] 135 mm; tunnel-walkout has no pedestrians (capture cull). Live match in trailer 07/08: SKIPPED, because rooms and live matches cannot both run (frozen gameplay).
Visual P2
- P1-5 characters: FIXED (partial on lapels). The claw hands came from the build shoulder shift reaching the hands; the shift now fades along the upper arm, so no finger-curl layer is needed (a finger layer is present but off). Average/heavy builds narrowed. The jacket back hem is draped straight over the seat (the crotch is excluded). The painted lapel/V stripe was removed and there is no geometry lapel flap.
- N4 ball: FIXED. Visual-only sphere r .15 (32x24) with a procedural panel map and bump; physics anchor unchanged.
- P2-1 press shot: FIXED. podium-close camera at a 16 deg fov with eye contact; lectern and mic flags in the lower third.
- P2-5 tunnel mouth: FIXED. The real bowl is rendered once at room load into a 2048x1024 (Low 1024x512) half-float RT from the tunnel axis, replacing the posterised card.
- P2-4 office: FIXED. New lounge camera (sofa and wall art, window behind); pendants <=1.2 and lamp bulbs <=2; the owner rig is hidden for the entry camera; heritage silverware fills the empty trophy bays; trophy spot moved off the back panel (smaller hot spot remains top right).
- N5 trailer content: SKIPPED. trailer.json/capture are Phase 8 (video is paused by the user).
- P2-7 night windows: PARTIAL. Facade window frames darken at night (x .3), but the marketing tower outlines still read white (a different source, not found).
- P2-3 night horizon: FIXED. Dome haze to 35 deg.
- N7 bowl gap: NOT FIXED (time).
Visual P3
- N6 replay focus: NOT FIXED. P3-6 chromatic aberration: FIXED (.12, radial mask). P3-4 locker floor: FIXED (Tiles101 toned to one warm grey, roughness .8). P3-5 office pendants: FIXED (clamp only, no opal gradient). P3-2 roofs, P3-3 street contact shadows and P2-8 car panel gaps: NOT FIXED. P3-7 palms: SKIPPED, no palm asset in CREDITS.md (request: a CC0 palm GLB). N8 suites floor stair-step and black shoe spike: NOT FIXED (still visible in int_golden_suites_counter). N10 night plaza: FIXED. Cart and car headlight lens emissive 9 -> 1.5, tail 3 -> 1.2 (flares unchanged), wet-plaza roughness floor .3.
Orchestrator extras
- Locker room: floor Tiles101 and tunnel walls Concrete042A; High = 3 actors.
- Golf cart rebuilt in characters.js style: extruded bevelled body with wheel arches, chrome sills, fender flares, mat, dash, raked column and 3-spoke wheel, two-tone piped bench with armrests, teal roof with drip edge on 4 struts, framed windscreen, nose bar, grille, inset headlamps, tail lamps, bumper, rack and plate. Tyres and rims are 0.34 wide.
- Plaza and roads: basalt setts on rings and spokes, granite running-bond rings, hex pavers, per-slab tint, grime, gum and damp patches, macro variation; a swept bevelled granite kerb on the plaza ellipse (gate gaps) and lawn kerbs; sidewalk slab tint and worn edges; roads get gutter strips, manhole covers and tyre-path polish; lawns get mower stripes and patchiness.
Perf
- P1-1 rooms: FIXED. engine.setInterior turns the sun shadow off in every room. The office key spot updates every 3rd frame on High (live on Cinematic). Window-room half-floods do not cast. Suites guests are frustum culled.
- P1-2 night hitch: PARTIAL. The night HDRI and the night light set (8 floods, 2 shadowed, moon cascade off) compile at boot behind the start screen (boot 3.1-3.2 s). The sun shadow flips only when the floods appear, so no unprewarmed light set is ever drawn (one intermediate state cost 8 s before this). Night on 484 -> 396 ms (1 frame), off 203 -> 164 ms; the rest is the HDRI/PMREM swap.
- P1-3 textures: PARTIAL. assets.js downscales embedded GLB images at load (Low 256, Medium 512, High 1024 or 512 under 2 m; Cinematic untouched). High 842 -> 699.5 MB counted. Low/Medium were not re-measured. KTX2 is still deferred.
- P2-4 Low casting: FIXED in code. Low: no LOD/tree casting and no om-wheels casting; Medium: near LOD only. Not re-measured on Low.
- P2-5 room entry idle precompile: NOT FIXED. High entry 1.2-2.0 s; Medium/Low not re-measured.
- P2-6 match spikes: IMPROVED. Pinned pr 1.5 match 60 fps, worst 18.7 ms, 0 frames >33 ms (was 6-9). Bokeh layer mask and replay pre-warm not done.
- P2-7 locker texture growth: PARTIAL. Bowl RT owned and disposed; first visit +13-14, 3rd cycle +5.
- P3 8-13: not addressed beyond the above.
Results (headed Chromium, Metal, 1440x900, High; perf2 -> fix2): walk 58.5 -> 60; match 59.4 -> 60 (pinned pr 1.5: 60.4 -> 60, worst 90 -> 18.7 ms); drone night pinned 60 -> 60 at 1.23M tris; office pinned window 37 -> 46.2, desk 47 -> 60, lounge 44 -> 60, trophies 60; suites spawn 50 -> 60 (342 calls), lounge 43 -> 60 (360 calls); media and locker 60. smoke.py and smoke2.py pass (boot, phone, job, rooms, kickoff from 3 rooms, full match report, press, season end), 0 console errors/warnings. Logs/JSON: shots/fix2/perf/. Stills: shots/fix2/ (qa2 names).


- 12-16 Controls: camera-relative WASD, Space jump with jump/land animation, mouse-drag camera (main.js, characters.js, index.html help text). Backup src_backup_pre_controls/. smoke.py: 0 errors.

### 2026-12-16 Rocketbox people, sitting, visible driver (game-character-animator)
- Backups: `src_backup_pre_rocketbox/`, `index_v4_backup.html`.
- characters.js: Quaternius people replaced by 17 Microsoft Rocketbox avatars (MIT, user-approved exception; 10 MB in
  `assets/characters/rocketbox/`, CREDITS.md + manifest.json + LICENSE.md): owner, 22 players + GKs + referee (kit
  recolour + back/chest numbers), stewards, suits/press/guests, pedestrians (4 men, 4 women), crowd impostor bake.
  Runtime retarget of UAL1 clips, per-tier texture caps, LODs, pooling unchanged. synth() pose accumulation fixed.
- SIT system (user request): `<kbd>E</kbd>Sit down` within 2.1 u of a seat (office desk chair, sofa, 2 armchairs;
  suites balcony seats + sofa; free locker benches; free media chairs; 20 plaza benches; 6 north-stand seats).
  E or any movement key stands up (`<kbd>E</kbd>Stand up` prompt while seated). No jump/cart while seated; camera drag
  works. Existing E priorities first. main.js + interiors return `seats:[{id,x,y,z,yaw,floor}]`.
- owner-office.js: the owner's chair was built facing the window with its back to the desk; turned to face the desk.
- Driving (user request): the owner now rides visibly in the cart / any borrowed car, seated with hands on the wheel;
  F exit and exit position logic unchanged; cart handling unchanged.
- Tests: tools/smoke.py + smoke2.py 0 console errors; controls test (ctl/t.py) pass; extended controls test adds sit
  (E sit, Space blocked, drag, W stands) and drive (rig in cart, Sitting_Idle_Loop, walk weight 0, F exit, walk).
- High headless 1440x900: plaza walk 77.7 fps / 301 calls / 817K tris (before 71-75 / 276-283 / 841-865K), match
  74.5 fps / 362 calls / 862K tris (before 76.9 / 341 / 960K).
- Shots: shots/rocketbox/{before,after,compare}/, compare_sheet.jpg.
