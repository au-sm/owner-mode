# Visual fix list, QA loop 2 (Phase 7 re-QA, game-visual-critic)

Date 2026-12-13. Read-only review; no game files edited.
Renders: `shots/qa2/` (289 PNG, same names as `shots/qa1/`). Same scripts as round 1 with OUT changed (scratch q2/qa_render.py, qa_video.py, qa_video_x.py):
- 1440x900: all 23 bookmarks x golden/day/night, all interior cameras (golden + night), full night and golden match flow, post-match media center, 10 trailer + 5 flyover stills (cinematic, `__capture`).
- 1920x1080: bookmarks, interiors, 10 trailer + 5 flyover stills.
- Source mtimes: last change 19:15:16 (cameras.js); all qa2 renders are 19:17-19:27, so they show the current build. Note: `src_backup_pre_fix2/` already exists (19:16) and is identical to `src/`.
- Console: 0 game errors. The 1920 interior run logged `net::ERR_CONNECTION_RESET` from the Python test server under two parallel runs; no missing assets were visible in the frames.
- Probes (scratch q2/probe3.py, probe4.py) list every visible rig and instance on the pitch during a live match.

Score key as in round 1: L lighting, M materials, C characters, Cam camera, A atmosphere, P polish (1-5).

## Verdict
Fix loop 1 removed the 3 defects that broke every frame: the night veil, the gameplay beacons and the black trailer shots. Night match frames went from "snowfall" to readable broadcast frames (behind-goal-east: clipped pixels 6.7 % -> 0.0 %, 200 mm replay 10.3 % -> 0.0 %). The press room now reads as a press room. The build is still not trailer-ready, for these reasons: (1) golden hour now has no golden in it (the drone shot is cooler than day), (2) roam pedestrians walk across the pitch during live play and into broadcast cameras, (3) night has no floodlight shadows, so players float on a flat, overcast-looking pitch, (4) several hero cameras still frame a slab, a tree or an empty pitch, and (5) characters are better but still read as stylized action figures.

---------------------------------------------------------------------------------------------------

## Round-1 items: status

| # | Item | Status | Evidence (shots/qa2/) | Note |
|---|---|---|---|---|
| P1-1 | Night pitch veil + hot spots | FIXED (shadows still missing) | 1440_match_night_kickoff_0, _force_behind, _force_establish, _replay_2, 1440_bm_night_behind-goal-east | Clipped >245: behind 2.4 %->0.1 %, establish 2.3 %->0 %, replay_2 10.3 %->0 %. Pitch is matte and even, lines crisp. The 2 shadow-casting floods were deferred, so players have no shadows (see N3). |
| P1-2 | Beacons and labels in captures | FIXED | 1440_bm_golden_drone-day, _main-gantry, _stadium-exterior, 1920_video_flyover_f5-dusk-plaza, 1920_video_trailer_05 | None in any bookmark or video still. |
| P1-3 | Black trailer shots | FIXED | 1920_video_trailer_08, _12, _x_07, _x_09 | All 13 shots now render. The content of 07 and 08 is weak (N5). |
| P1-4 | Sepia golden grade | OVERCORRECTED -> now grey | 1440_bm_golden_drone-day, _skyline-night, _concessions-street, 1920_video_trailer_01, 1920_video_flyover_f1 | Mean R-B drone-day: qa1 +30, qa2 -2, day +2. Saturation 67 -> 31 (day is 35). The golden frame is cooler and darker than day. See N1. |
| P1-5 | Bodybuilder body suits | PARTIAL | 1440_int_golden_owner-office_spawn, _suites_spawn, _suites_counter, 1920_bm_golden_press-podium, 1440_match_night_post_podium-close | Muscle definition is smoothed and jackets sit looser. The delt/lat V is still too wide (shoulder width about 2.4 head widths), the buttocks still show through jackets (suites counter), the lapels are a painted jagged white V with no collar or roll, and the hands are claws (spread, hooked fingers in every pose). |
| P1-6 | Media center seating/facing | FIXED | 1440_int_golden_media-center_press-wide, _booth, 1440_match_night_post_press-wide | Rows face the stage in varied suits, commentators sit at the desk, and the spokesperson faces the room. |
| P2-1 | Podium-close blocked | PARTIAL | 1440_match_night_post_podium-close, 1920_video_trailer_12, 1440_int_golden_media-center_podium-close | No longer blocked. The owner is in profile looking off-frame left, with no lectern in frame. Without the owner (room camera) the frame is empty backdrop with the mic flags clipped at the bottom edge. |
| P2-2 | Broken bookmarks | PARTIAL | see rows below | skyline-night, tunnel-walkout (lower half), main-gantry/pitch-broadcast and night-pullback are fixed. office-window, suite-balcony and plaza-tele are not. |
|  | office-window | NOT FIXED | 1440_bm_golden_office-window, 1920_bm_golden_office-window | White sill slab in the lower 25 % plus a grey block in the left 10 %. |
|  | suite-balcony | NOT FIXED | 1440_bm_golden_suite-balcony, 1920_bm_golden_suite-balcony | Parapet/rail band across the middle third, camera looks straight down at grass, no bowl or crowd. |
|  | plaza-tele | NOT FIXED (new cause) | 1440_bm_golden_plaza-tele, 1920_bm_night_plaza-tele | The beacon is gone, but an olive tree canopy now covers 60 % of the frame, and at night a gate lamp blooms over the sign. |
|  | tunnel-walkout | PARTIAL | 1440_bm_golden_tunnel-walkout, 1920_bm_day_tunnel-walkout | The black lip is gone, but a roam pedestrian walks through the lens (40 % of the frame at golden). |
| P2-3 | Night HDRI forest | PARTIAL | 1440_bm_night_marketing-tower (tree crowns right of the tower), 1920_video_trailer_x_13 (top-left) | Gone in skyline-night and flyover f6, still visible at low camera angles. |
| P2-4 | Office/suite cameras | PARTIAL | owner-office: _lounge (black pane is still 60 % of the frame, plus 2 blown lamp flares), _entry (head fills the frame, NOT FIXED), _trophies (framing FIXED, but the cabinet is empty: black plinths, no trophies, hot spot top right), _window (mullion moved to the right third, but 2 thin black posts still cross the pitch). suites: _balcony (guest gone; parapet band + grey wash), _corridor (ceiling hot spot -40 %, still clipped) | |
| P2-5 | Tunnel white-out | PARTIAL | 1440_match_night_walkout_2, 1440_int_night_locker-room_walkout-end, 1920_video_trailer_x_09 | Clipped pixels 9.8 % -> 0.4 %. The mouth now shows a flat, low-res, posterized backdrop card (a teal band, a grey band and speckle), not the bowl. 1440_bm_*_tunnel-locker still glows white. |
| P2-6 | LED boards clip | FIXED | 1440_match_night_kickoff_0, _force_tight | Board text is readable at night. |
| P2-7 | Night windows grid | PARTIAL | 1440_bm_night_marketing-tower, 1920_video_flyover_f6 | Fewer windows are lit, but the window frames themselves still glow as white outlines on every floor. |
| P2-8 | Soap-bar cars | NOT FIXED (deferred) | 1920_video_trailer_x_04-car-track-ring-road | Identical to qa1. |
| P3-1 | Replay glitter | FIXED | 1440_match_night_replay_2 | But the 200 mm replay is now out of focus everywhere (N6). |
| P3-2 | Flat roof slabs | NOT FIXED | 1920_video_flyover_f4-stadium-roof-orbit | |
| P3-3 | Contact shadows | NOT FIXED | 1440_bm_day_stadium-gate, all night match frames | |
| P3-4 | Checkerboard locker floor | NOT FIXED | 1440_int_golden_locker-room_spawn, _physio, 1440_bm_golden_tunnel-locker | |
| P3-5 | Office pendants / pillars | PARTIAL | 1440_int_golden_owner-office_desk | Pillars are out of the view; the pendants are still blown white spheres. |
| P3-6 | Chromatic aberration | NOT FIXED | 1920_video_flyover_f4 (red/cyan fringes on slats and floodlight pole, frame centre) | |
| P3-7 | Palms | NOT FIXED | 1440_bm_golden_street-plaza | |
| P3-8 | Empty roam stadium bookmarks | PARTIAL | 1440_bm_*_crowd-north, _tight-gantry, _player-cam | matchOnly is set for 2 of them, but player-cam is still grass plus empty seats. |
| P3-9 | Radio brand on mic flags | FIXED | 1920_int_golden_media-center_podium-close (TIDEWATER TV, BAYSIDE 98, COAST 24, PIER NEWS) | |

## New issues and regressions found in round 2

- N1 Golden hour reads as an overcast afternoon (overcorrection of P1-4). Measured above. With the sun at 9 deg, most facades are in shadow, the cool hemi (#9FB6D6) and the venice_sunset env fill them, and the neutral grade gives back no warmth.
- N2 Roam pedestrians cross the pitch during live play and walk into broadcast cameras. Probe: the 32 main.js `fans` (updNPC wander, radius 58-106) stay visible while `__game.live`. They walk straight lines between random targets, so the segments cross the bowl (seen at (-6.6, 0, 22.7) inside the touchline). Evidence: 1440_match_night_force_tight (a woman in a white top and olive trousers next to the ball), _force_player (a figure in a grey long-sleeve top fills 60 % of the lens), _replay_0/_replay_1 (2-3 civilians among the players), 1440_match_golden_live_main, 1920_bm_day_tunnel-walkout. Players cannot be told apart from bystanders. This was hidden under the veil in qa1.
- N3 Night match lighting is flat, with no flood shadows. Players have no shadow at all and float on the grass (1440_match_night_replay_2, _force_tight). Combined with a bright, uniform stand and no visible night sky, the match reads as an overcast day and not as a floodlit night.
- N4 The ball is about 2.6x real size. main.js:402 uses `SphereGeometry(.38,12,10)` (diameter 0.76 u, against a 2.4 u person = 1.8 m, which makes the ball 0.57 m; a real ball is 0.22 m). It is also untextured and faceted. 1440_match_night_force_tight shows the ball as wide as a player's torso.
- N5 Weak trailer content. 07-suite-balcony is empty grass and a centre circle only (1920_video_trailer_x_07). 08-office-window is an empty pitch behind 2 black posts (1920_video_trailer_08). 10-night-match-director shows 2 players on blurred grass. 11-crowd-reaction shows mostly empty teal seats with sparse fans (1920_video_trailer_x_11).
- N6 The 200 mm replay is defocused across the whole frame (1440_match_night_replay_2: no plane is sharp, so the focus distance is wrong for the replay camera).
- N7 Bowl gap at the main gate: from above, the south stand is cut open the full height, and the plaza, kiosks and gate arch show inside the bowl (1920_video_flyover_f4, crop of the bowl interior). This is pre-existing and was missed in round 1.
- N8 Suites counter floor shows a blocky, stair-stepped artifact under the guest (1920_int_golden_suites_counter, lower left of the guest), probably a low-res lightmap/AO or shadow acne on the terrazzo. The guest's shoes render as a black spike.
- N9 The office trophy cabinet is empty (1440_int_golden_owner-office_trophies): shelves with black plinths and 2 framed kits, no trophies, and a hot spot on the back panel.
- N10 Night exterior ground haze. In street-plaza, stadium-exterior and stadium-gate at night, the sky is milky grey, the plaza is wet-speckled grey, and the golf-cart headlights bloom into 2 white discs (1440_bm_night_street-plaza, _stadium-gate).

## Imitation check
No new IP risk. Crest, sponsors (Volt Motors, Plaza Brewing Co., Bevande, Gelato), mic flags and the press backdrop are original or generic. No view imitates an existing game.

---------------------------------------------------------------------------------------------------

## What remains, prioritized

### P1 (blocks the trailer)
1. N2 Bystanders on the pitch during matches. main.js `updNPC`: skip the update and set `f.visible=false` for all `fans` while `live` (restore on full time). Also reject wander targets whose segment passes through the bowl ellipse (|x|<48, |z|<36, the same test as `blocked`), or route them around it. characters.js must follow the wrapper visibility. Expected: only 22 players and 3 officials on the grass in every match frame. Shots: 1440_match_night_force_tight, _force_player, _replay_1.
2. N1 Golden grade. render.js TOD.golden: `el 13`, `intensity 3.3`, `exposure 1.0`, `hemi [0xC4C8CF, 0x6a5440, .14]`, `env .32`, `fog [0xD9BFA4, .0009]` (keep the height falloff), `grade {sat 1.08, contrast 1.06, lift [0,0,.004], gain [1.03,1,.95]}`. Target: drone-day mean R-B +12 to +18 (qa1 +30, qa2 -2), saturation 45-55, sunlit facades visibly orange against blue-grey shadows. Shots: 1440_bm_golden_drone-day, 1920_video_trailer_01.
3. N3 Night flood shadows. main.js/world.js floods: enable castShadow on 2 of the 8 spots on High+/Cinematic (1024, bias -.0005, normalBias .02, shadow camera far 90), cut stand-side spill by aiming the outer spots 3 u lower, and drop the night hemi to .06 so the stands sit 1-1.5 stops under the pitch. Add a soft blob shadow decal under each player on Low/Medium. Expected: every player has 2 soft shadow fans and the stands are darker than the pitch. Shots: 1440_match_night_force_tight, _replay_2.
4. Hero cameras that still fail (cameras.js BM, capture.js BOOKMARKS, video/shots/trailer.json):
   - plaza-tele: hide trees within 15 u of capture cameras (near-occluder cull: test each tree instance's distance to the camera position in capture mode), or move to [-14,2.2,66] looking at [-6,8,48].
   - office-window and trailer 08: raise the camera 0.8 u and push it 0.6 u toward the glass so the sill sits below the frame. Remove or thin the 2 black posts in owner-office.js, or set them on thirds. Start a match (or kickoff from:'owner-office') before shot 08 so the pitch has players.
   - suite-balcony and trailer 07: camera at seat-eye height (y +1.15 above the balcony floor), look at [0,2,0] with the rail on the bottom fifth, a guest's shoulder out of focus in the lower left, and a live match.
   - tunnel-walkout: cull roam pedestrians within 6 u of a capture camera (the same occluder cull as plaza-tele).
   Shots: 1440_bm_golden_plaza-tele, _office-window, _suite-balcony, _tunnel-walkout, 1920_video_trailer_x_07, _08.

### P2 (fix before video capture)
5. P1-5 Characters (characters.js). Narrow the "average" build further: clavicle x .85, upperarm x/z .8, spine_03 x .92. Give suit jackets a straight hem (no shell vertices below the hip bone except a 4 cm flare), so the buttocks no longer read through. Model lapels as a geometry flap on the shell, or use a normal decal with a collar roll and a tie mesh instead of the painted red stripe. For hands, add a relaxed-hand pose layer: curl index-pinky proximal joints 25-35 deg and the thumb 15 deg, applied after every clip. Shots: 1920_bm_golden_press-podium, 1440_int_golden_suites_counter, 1440_match_night_post_podium-close.
6. N4 Ball. main.js:402: keep the physics radius and scale only the mesh to .38 -> .15 (`ball.scale.setScalar(.39)`, or a separate visual mesh). Use a 32x24 sphere with a panel albedo/normal (procedural canvas OK). Shot: 1440_match_night_force_tight.
7. P2-1 Press conference shot. media-center.js podium-close / cameras.js `press-podium`: turn the owner to face the camera axis (yaw toward the lens within 20 deg), frame head-to-chest at 85 mm with the lectern top and mic flags in the lower third. The room camera without the owner should drop 0.35 u so the lectern is in frame. Shots: 1440_match_night_post_podium-close, 1440_int_golden_media-center_podium-close.
8. P2-5 Tunnel mouth. locker-room.js: replace the posterized backdrop card with the real window set (layer 2: bowl, pitch, floods) visible through the mouth, or a 2K render-to-texture of the bowl from the tunnel axis taken at room load. Keep the clamp at 1.25. Shots: 1440_match_night_walkout_2, 1920_video_trailer_x_09.
9. P2-4 Office lounge/entry/trophies. owner-office.js: aim `lounge` 90 deg away from the window (at the sofa and wall art), and give the glass an interior reflection (envMap from a room cubecam, or roughness .05 with a 0.15 reflectivity tint) so it is never a black void. Clamp the 2 wall lamps to emissive 2. For `entry`, hide the player layer for fixed room cameras. Fill the trophy cabinet with 5-7 trophy meshes (cup, plate, star; procedural lathe OK, brass roughness .25 metal 1) and move the hot-spot light off the back panel. Shots: 1440_int_golden_owner-office_lounge, _entry, _trophies.
10. N5 Trailer content. video/shots/trailer.json (cinematics): shot 11, start a crowd pulse and use the cinematic tier crowd density 1.0 with seats >85 % filled near the camera (characters.js `tier.crowd` and pool 28). Shot 10, use a 35 mm low tracking angle with 4+ players in frame. Shots: 1920_video_trailer_10, _x_11.
11. P2-7 Night windows. world.js facade shader: mask the emissive by glass only (multiply by the glass mask before adding the frame) so frames stay dark. Shot: 1440_bm_night_marketing-tower.
12. P2-3 Night horizon. render.js: raise the horizon haze cutoff from about 27 deg to 35 deg at low camera elevations, or clamp the dome to vDir.y > .2. Shot: 1440_bm_night_marketing-tower.
13. N7 Bowl gap. world.js stand builder: close the south gate opening above 6 u with a stand section/concourse wall (or a solid fascia with the club crest), so the bowl reads continuous from above. Shot: 1920_video_flyover_f4.

### P3 (polish)
14. N6 Replay focus. cameras.js replay: set the DOF focus to the ball/scorer distance each frame (Bokeh `focus = camera.position.distanceTo(target)`). Shot: 1440_match_night_replay_2.
15. P3-6 Chromatic aberration. render.js cinematic: .35 -> .12, radial mask beyond 0.7 r. Shot: 1920_video_flyover_f4.
16. P3-2 Roof cushions and slat shadows (world.js). P3-3 contact shadows/GTAO at street level (render.js). P3-4 locker floor to a single warm grey tile (locker-room.js). P3-5 office pendants with an opal gradient, emissive ≤ 2 (owner-office.js). P2-8 car panel gaps (characters.js, deferred). P3-7 palms (needs a CREDITS-listed asset; request it). N8 suites floor artifact (suites.js: check the floor's AO/lightmap resolution and shadow normalBias). N10 night plaza: golf-cart headlight emissive ≤ 1.5 and a wet-plaza roughness floor of .3 so the speckle does not glitter.

## Scores (qa2, 1440; per round-1 tables, changed rows only)
| View | qa1 L,M,C,Cam,A,P | qa2 L,M,C,Cam,A,P | What I see |
|---|---|---|---|
| bm golden drone-day | 2,3,2,2,1,2 | 2,3,2,3,2,3 | clean, no beacons; grey, flat, no golden-hour light |
| bm night behind-goal(-east) | 1,3,2,3,1,1 | 3,3,2,3,3,3 | even pitch, flood heads not blown; no sky, stands bright |
| bm golden main-gantry / pitch-broadcast | 2,3,1,1,2,1 | 2,3,1,2,2,3 | stands now in frame; no roof/sky, empty pitch in roam |
| bm golden stadium-exterior | 2,3,2,1,2,1 | 3,3,2,3,3,3 | label gone; best golden exterior (fins catch the sun) |
| bm skyline-night (night) | 2,3,1,1,1,1 | 3,3,1,3,3,3 | no slab, no trees; frames glow |
| bm plaza-tele | 2,3,1,1,2,1 | 2,3,1,1,2,1 | tree canopy fills the frame |
| bm office-window (golden) | 2,3,1,1,2,1 | 2,3,1,1,2,2 | sill slab |
| bm suite-balcony (golden) | 2,2,1,1,2,1 | 2,2,1,1,2,1 | parapet band, empty grass |
| bm press-podium | 3,3,1,2,3,2 | 3,3,2,3,3,3 | spokesperson faces the room; claw hands, broad shoulders |
| match night kickoff | 1,3,3,3,1,1 | 3,3,3,3,3,3 | clean; no flood shadows |
| match night replay_2 | 1,2,3,2,1,1 | 2,3,2,2,2,2 | no glitter; defocused, bystanders on the pitch |
| match night force_player | 2,3,3,3,2,2 | 2,3,1,1,2,1 | bystander fills 60 % of the lens |
| match night walkout_2 | 2,3,3,3,2,2 | 3,3,3,3,2,2 | no white-out; posterized backdrop card |
| int media-center press-wide | 3,3,1,3,3,2 | 3,3,3,4,3,3 | seated varied press facing the stage |
| int media-center booth | 3,3,1,2,2,2 | 3,3,3,3,3,3 | commentators at the desk |
| int owner-office trophies | 1,2,1,1,1,1 | 3,3,-,3,2,2 | correct framing, empty cabinet |
| int owner-office lounge | 1,2,1,1,1,1 | 2,2,2,1,2,1 | dark pane 60 %, lamp flares |
| trailer 08 / 12 / x07 / x09 | 1,1,1,1,1,1 | 3,3,-,2,2,2 / 3,3,2,2,3,3 / 2,3,-,1,2,2 / 3,3,-,3,2,2 | all render; content weak |
| trailer x13 night-pullback | 2,3,1,1,2,1 | 4,3,2,4,4,3 | best frame in the build: lit bowl, plaza lamps, wet ground |
| flyover f5 dusk-plaza | 2,2,-,1,2,1 | 3,3,-,2,3,3 | beacon gone; fan-zone screen and lamp, dark lower half |
