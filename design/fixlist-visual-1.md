# Visual fix list, QA loop 1 (Phase 6, game-visual-critic)

Date 2026-12-13. Read-only review; no game files were edited.
Renders: `shots/qa1/` (335 PNG). Prefix `1440_` = 1440x900, `1920_` = 1920x1080. Every view was rendered at both sizes; the framing is the same, so the scores below apply to both.
- `*_bm_{golden,day,night}_<bookmark>`: all 23 bookmarks (9 in capture.js plus 14 in cameras.js), High tier. Interior bookmarks were rendered with their room loaded.
- `*_int_{golden,night}_<room>_<camera>`: every room camera in all 4 interiors, plus the spawn view.
- `*_match_{night,golden}_*`: locker-room walk-out, kickoff, live main, forced tight/behind/player/crowd/establish, 3 real goal replays, report, and the post-match media center (podium, press panel). playMatch always switches to night, so the "golden" set is also a night match.
- `*_video_{trailer,flyover}_*`: 5 stills per shot list rendered through `__capture` (cinematic tier, ?capture=seed, samples 1). `*_video_trailer_x_*` holds 5 more trailer shots.
- `1440_ablate_*`: an A/B test of the night pitch haze (cones off, spots off, bloom off).
Scripts (scratch, not in the project): qa_render.py, qa_video.py, qa_ablate.py. They reuse the pose hook and door flow from tools/smoke2.py.
Console: 0 errors in every run. Baseline used for comparison: `shots/baseline/`.

Score key: L lighting, M materials, C characters, Cam camera/composition, A atmosphere, P polish. 1 = broken, 3 = solid indie, 5 = trailer-ready.

## Verdict
The build is clearly ahead of the baseline in structure: real PBR, a bowl with fins and roof, skinned players, kit numbers, and interiors with props. It is still not at trailer level. Four defects ruin most hero shots: (1) a milky white veil plus two hot white blobs over every night-match frame, (2) a peach/sepia golden-hour grade that turns the city one colour, (3) gameplay beacons and floating labels in every capture and bookmark, (4) 4 of the 13 trailer shots render pure black. The characters read as bodybuilders in painted body suits, and the media-center reporters sit on the floor facing away from the stage.

---------------------------------------------------------------------------------------------------

## P1 (blocks any trailer or video capture)

### P1-1 Night pitch white veil and twin hot spots. Root cause is bloom on grass glitter from 4 hot spotlights, not the cones.
- Evidence: `1440_match_night_kickoff_0/1`, `_force_behind`, `_force_establish`, `_replay_0`, `_replay_2` (the 200 mm replay is a field of white snow), `1440_bm_night_behind-goal-east`, `1920_match_night_replay_1`.
- Ablation (`1440_ablate_base/nocone/nocone_nospot/nobloom`): hiding `world-flood-cone` changes almost nothing. With bloom at 0 the veil disappears, and the frame shows the source: a dense white specular speckle on the grass inside two elliptical pools. With spots at 0 the pitch goes black, because the spots are the only pitch light.
- Measured state: spots are 4 x SpotLight, intensity 5200 (main.js FLOOD), decay 2, angle .8, penumbra .55, castShadow false, at (+-36.6, 23.4, +-26.4), aimed at (+-15, 0, +-10). The pitch is Grass004 with normalScale 1,1, a roughness map, roughness 1 x .85 on alternate stripes, anisotropy 8. Night bloomThreshold is 1.1 (render.js TOD.night), and bloom strength is .45 (High) or .5 (Cinematic).
- Fixes:
  1. world.js `pitchMat()`: set `normalScale (.35,.35)`. Inject `roughnessFactor = max(roughnessFactor, .93);` after `roughnessmap_fragment`. Build the pitch on MeshPhysicalMaterial with `specularIntensity .25` (grass is a near-Lambertian surface). Drop the stripe roughness modulation and keep only the albedo stripes.
  2. main.js and world.js floods: replace the 4 corner spots aimed at 4 points with 8 broadcast-style spots, 2 per mast. Aim them at a 2x4 grid (x +-12/+-28, z +-9), angle .95, penumbra .9, intensity about 1400 each. Target uniform illuminance over the pitch (max/min under 1.5) instead of two pools per end. Enable castShadow on 2 of them (High+, 1024) so players get floodlight shadows.
  3. render.js TOD.night: set `bloomThreshold` 1.1 -> 2.5 and bloom strength .45 -> .3 for night, so only the flood heads and LEDs bloom.
  4. world.js cones: keep them, but fade by view distance (`a *= smoothstep(4., 25., length(cameraPosition - w.xyz))`) and cut the base alpha from .028 to .012, so a camera inside a cone (walk-out, behind-goal) does not fog the frame.
- Expected: dark night sky and stands, an evenly lit, saturated green pitch, crisp lines, players with 4 soft shadow fans. This should match the brief's "floodlit wet night" and not look like snowfall.

### P1-2 Gameplay beacons and area labels in every bookmark, capture and trailer frame.
- Evidence: yellow 60 u cylinders and rings, plus "REVENUE Concessions / Ticket office" label cards. See `1440_bm_golden_drone-day`, `_main-gantry` (beam through the centre circle), `_plaza-tele` (beam fills 25 % of the frame), `_stadium-exterior` (label covers the lower third), `1920_video_flyover_f1`/`f5`, `1920_video_trailer_01`/`05`.
- File: main.js line 525. Markers are hidden only when `live || interiors.active`. The area labels (CSS2D or sprites) follow the same rule.
- Fix: hide markers, rings, area labels, the mission beacon and the arrow when `clock.capture || document.body.classList.contains('capture') || MODS.cameras.photo || a cameras.js shot is active`. Expose `refs.hideGameplayMarkers(bool)` so capture.js setup() and done() can toggle it. Gameplay is untouched because they still show in normal play.
- Expected: clean establishing shots. This alone takes Cam/Polish from 2 to 3 on 70 % of the exterior views.

### P1-3 Four of 13 trailer shots render black, and the interior order is broken.
- Evidence: `1920_video_trailer_08-owner-office-window` and `_12-media-center-podium` are fully black. So are `1920_video_trailer_x_07-suite-balcony` and `_x_09-locker-walkout`. Capture state at those frames: shot 07 (t=29.4 s) `interior:null`, shot 08 and 09 `interior:'suites'`, shot 13 `interior:'media-center'`.
- Causes:
  1. capture.js `step()` only waits for `engine.pending`. The lazy room import resolves on wall-clock time, so the suites finish loading after shot 07 has ended. The `room` camera holds its fade at 1 (black) until the room is ready.
  2. interiors `enter()` returns false while another room is active, and the shot list never exits. So office, locker room and media center never load.
- Fix (capture.js and main.js actions):
  - `actions.enterInterior = async id => { if (interiors.active) interiors.exitNow(); return interiors.enter(id); }`
  - In `step()`: `while (engine.pending || interiors.busy() || interiors.loading) await (engine.pending || interiors.ready());`. This freezes the virtual clock until the room is in.
  - Add `actions.exitInterior` and an `exitInterior` event before shot 10 in video/shots/trailer.json (cinematics owns that file). Also clear the interior before shot 13 `night-pullback`.
- Expected: all 13 shots produce frames, and runs are deterministic.

### P1-4 Golden-hour grade is a sepia/peach wash.
- Evidence: `1440_bm_golden_drone-day` and `_skyline-night` show a peach sky that equals the fog colour, every building as one orange-brown value, and the teal bowl reading cocoa. See also `1920_video_flyover_f1`, `f4` and `1920_video_trailer_01`. Compare `1440_bm_day_drone-day` (neutral, readable, blue sky) and the baseline `shots/baseline/drone-day.png` (low-poly, but its colour separation is better).
- Causes (render.js TOD.golden):
  - fog #E9A77F at .0020 is a saturated peach FogExp2 with no height falloff, and `dome.fogColor` is set to the same value, so sky and city merge.
  - The key light #FFB36B is at 2.4, and the hemi is warm/warm (#ffd9b0 over #4a3c34), so the shadow side has no cool fill.
  - The grade lifts red and cuts blue (lift .01/.004/0, gain 1.02/1/.97). The procedural Sky at turbidity 6 and mie .008 adds more orange.
- Fixes:
  1. Fog: change colour to #C8B9AC and density to .0011. Add height falloff in the fog chunk: `fogFactor *= exp(-max(vWorldY, 0.) * .015)`, so only low streets get haze and the tops of towers and the sky stay clean.
  2. Hemi sky: #9FB6D6 (cool skylight) over ground #5a4a3c at .2, which gives complementary blue in the shadows.
  3. Key light: #FFC08A at 2.6.
  4. Grade: lift 0/0/.006, gain 1/1/1, sat 1.0. Keep the warmth in the light, not in the LUT.
  5. Sky: turbidity 3.5, mie .004, rayleigh 2.0, so the zenith stays blue and only the horizon toward az 255 turns orange.
- Expected: warm key against cool shadows, teal and terracotta read as different hues, and the depth gradient comes back.

### P1-5 Characters read as bodybuilders in painted body suits (owner, reporters, suite guests, fans).
- Evidence: `1440_int_golden_owner-office_spawn` and `_suites_spawn` (owner seen from behind: bulging delts and lats, the buttocks modelled through "trousers"), `1440_match_night_post_podium-close` (the owner's backside fills the frame), `1440_int_golden_suites_counter` and `_balcony` (guest in a skin-tight white top and leggings with visible pecs and abs), `1440_match_night_force_crowd`, `1920_video_trailer_10`.
- Cause (characters.js): clothing is shader-painted onto the bare athletic Quaternius body. REGION_GLSL plus a small normal inflation keeps every muscle in the silhouette. All builds use the same athletic base, although the brief §4 asks for 3 builds.
- Fixes (characters.js):
  1. Build garment shells at load. Copy the body geometry, keep only the vertices in each cloth region (top, bottom, jacket hem), and run 8-12 Laplacian smoothing passes on positions to erase muscle definition. Inflate by 1.5 cm (shirt), 2.5 cm (trousers) and 3.5 cm (suit jacket, with the hem flared 4 cm). Skin the shell to the same skeleton. In the body shader, discard body fragments under opaque cloth to avoid z-fighting.
  2. Add 3 builds through bone scale. For "average", scale `upperarm_*`, `lowerarm_*` and `thigh_*` x/z by 0.86 and `clavicle_*` x by 0.92. For "heavy", scale `spine_01/02` x/z by 1.12. Use average for the owner, reporters, guests and most fans; keep athletic for players only.
  3. Cloth material: roughness .75-.9, sheen .4, a woven micro-normal (tiling 40x) instead of the skin normal map. On suits, a hemline seam and a darker lapel value.
- Expected: the owner reads as a man in a tailored suit and fans read as people in clothes. This is the single biggest "realism" jump for interiors and crowd close-ups.

### P1-6 Media center: reporters sit on the floor and everyone faces the wrong way.
- Evidence: `1440_int_golden_media-center_press-wide` and `1920_int_golden_media-center_press-wide` (the press-wide camera is behind the rows looking at the stage, yet we see every reporter's face; they kneel on the carpet in front of their chairs), `1440_bm_golden_press-podium` (the spokesperson shows the back of her head to the audience), `1440_int_golden_media-center_booth` (commentators sit on the floor facing the room, not the window).
- Causes:
  1. media-center.js `seatPerson()` reads the pelvis bone right after `characters.spawn()`. The sitting clip has not been evaluated yet (bind pose, standing pelvis height), so the root is lowered by about 0.45 u.
  2. Facing: characters.spawn rigs face the opposite way from the "+z forward, -z = backrest" assumption in seatPerson, so everyone is rotated 180 degrees.
  3. characters.js `spawn()` ignores `opts.female`, `opts.outfit` and `opts.clip`, and the kinds 'spokesperson', 'commentator' and 'guest' fall back to a random look. Every reporter therefore wears the same charcoal #3a3d42 top.
- Fixes:
  - characters.js `spawn()`: honour `female -> look.sex`, `outfit {jacket, shirt, pants, skin, hair, hairColor} -> suit:true, top, shirt, bottom`, and `clip`. Evaluate the pose immediately (`rig.mixer.update(0); rig.root.updateMatrixWorld(true)`) before returning. Document the forward axis.
  - media-center.js `spawnPerson()` (external path): wrap the returned object in a holder with `rotation.y = Math.PI` (or use the documented forward axis). Call `seatPerson` only after the pose is evaluated.
  - suites.js: same `C.spawn('guest', …)` call, so pass outfit and sex there as well.
- Expected: seated press rows facing the podium with varied suits and shirts, a spokesperson facing the room, and commentators facing the pitch window.

---------------------------------------------------------------------------------------------------

## P2 (visible in most shots; fix before video capture)

### P2-1 Podium-close blocked by the owner's body (confirmed).
- Evidence: `1440_match_night_post_podium-close`, `shots/integrate/12_media-center_podium-close.png` (an empty lectern when the owner is elsewhere).
- Geometry: the camera is at local (-2.95, 1.62, -0.9) looking at the podium (PX -4.1, PZ -4.35). The podium trigger is at (PX+.2, -3.0), about 0.25 u from the sightline at that depth. The owner therefore stands exactly between lens and lectern when "Hold the press conference" fires.
- Fix (media-center.js podium `onUse`): snap the player to (PX, STAGE_H, PZ - .5), facing +z (behind the lectern, toward the room). Play `podium talk` (characters pose `talk`). Keep the camera on the audience side and shift it 0.6 u right (local x -2.35) for a 3/4 angle. Restore the player to the trigger position when the panel closes. cameras.js `press-podium` and `room/podium` shots should frame head and chest at 85 mm with the lectern in the lower third.
- Expected: a real press-conference shot of the owner at the lectern with flashes behind the camera.

### P2-2 Broken bookmarks (camera inside or behind geometry, or bad framing). Owner: cameras.js BM and capture.js BOOKMARKS.
- `office-window` [-2.5,38.7,44]: the white sill or ledge fills the lower 35 % (`1440_bm_golden_office-window`). Move to [-2.5,39.6,45.2] and look at [0,0,-4], or use the office room camera `window`.
- `suite-balcony` [47,34.5,-6]: the camera is inside the parapet, and 70 % of the frame is grey wall (`1440_bm_golden_suite-balcony`, `_night_`). Raise to y 35.6, pull back 1.2 u into the suite, and look at [0,1,0].
- `tunnel-walkout` [-2,1.3,28]: the lower 45 % of the frame is black (`1440_bm_golden_tunnel-walkout`). Move to [-2,1.6,25.5] (out of the tunnel lip) or z 30.5 inside the tunnel looking out.
- `skyline-night` [-200,60,210]: a tower clips the left 15 % as a black slab at all 3 TODs (`1440_bm_*_skyline-night`). Move to [-215,75,225] or add a near-plane building-cull radius for capture cameras.
- `main-gantry` and `pitch-broadcast` (50 mm or fov 30 from 22 u up looking at 0,0,0): only grass and the centre circle, no stands or sky. Use look [0,4,-8] and fov 34 so the far stand and roof edge are in frame.
- `crowd-north` [2,1.7,-20.5]: looks up into empty seats with a flat navy "sky" (`1440_bm_day_crowd-north`). It is only valid during a match, so mark it match-only in BM.
- `plaza-tele` 135 mm: a beacon and the fan-zone screen edge fill the frame. Retarget to the stadium gate [-6,8,48].
- trailer `13-night-pullback`: the path passes behind a building, giving a black band across a third of the frame (`1920_video_trailer_x_13-night-pullback`). Raise the first key by 12 u.

### P2-3 Night HDRI shows forest silhouettes above a coastal city.
- Evidence: tree canopy on the horizon in `1440_bm_night_marketing-tower`, `_skyline-night`, `1920_bm_night_behind-goal` (above the roof), `1920_video_flyover_f6-skyline-night`.
- File: render.js. The dikhololo_night dome is drawn as background, and its horizon is trees.
- Fix: for night, use the HDRI only for `scene.environment`. Draw the background with the procedural Sky (rayleigh .2) plus a starfield, with dome horizonFog 1.0 below 8 degrees in fog colour #10142A. Or clamp dome rendering to vDir.y > .12 and blend to a gradient below.
- Expected: a clean night sky with a sea-haze horizon behind the skyline.

### P2-4 Office and suite room cameras aimed at dark glass or blocked by people. Owners: owner-office.js, suites.js.
- `1440_int_golden_owner-office_lounge` and `_trophies`: 60-90 % of the frame is a black window pane. The trophy shelf is not in frame. Aim `trophies` at the backlit shelf (the camera should face away from the pitch window). Give the office window glass env reflections (envMapIntensity 1, roughness .05) so it never reads as a black void.
- `_owner-office_window` and `_kickoff`: a mullion splits the frame centre and the transom bar crosses the pitch. Offset the camera 0.5 u so the mullion sits on a third, and lower the look target 2 u.
- `_owner-office_entry`: the owner's head fills the frame. Hide the player layer for fixed room cameras, or place the camera ahead of the spawn point.
- `1440_int_golden_suites_balcony`: the guest's torso fills 100 % of the frame. The camera is at an occupied balcony seat, so move it to the aisle or skip seating a guest there.
- `_suites_spawn` and `_corridor`: blown white ceiling and floor glare sprites. Lower the corridor ceiling light intensity by about 40 % and remove floor-level flare sprites.

### P2-5 Tunnel mouth and walk-out blow out to a white card.
- Evidence: `1440_match_night_walkout_2`, `1440_int_night_locker-room_walkout-end` (the end of the tunnel is a flat white rectangle with no stadium visible), `1440_bm_night_tunnel-locker`.
- Files: locker-room.js and render.js. Interior exposure plus bloom on the exterior window view.
- Fix: when the walk-out begins, cross-fade exposure from interior to exterior over 1.2 s (`engine.setExposure` ramp). Clamp the tunnel-mouth emissive card at 1.5. Render the real exterior (stands, floodlit pitch) through the mouth with interior bloom threshold 2.5.
- Expected: the "walk into floodlight bloom" beat from brief shot 8, with the stands readable through the glow.

### P2-6 LED ad boards and flood heads clip to white at night.
- Evidence: `1440_match_night_force_player` ("SEASON TICKETS" board is pure white with the text unreadable), `1440_match_night_kickoff_1`.
- File: world.js `applyTod` (ad board emissive ×3 at night per brief) and main.js `ledM.emissiveIntensity = 2.5`.
- Fix: cap the night ad emissive at 1.4 on light-background tiles, use dark board backgrounds with emissive text only, and set ledM to 1.6.

### P2-7 Night windows look like a uniform grid of white frames.
- Evidence: `1440_bm_night_drone-day`, `_marketing-tower`, `1920_video_flyover_f6-skyline-night`. Nearly every window reads lit, the frames glow, and the pattern repeats per block.
- File: world.js facade shaders (lines ~136-145, ~253-258). Lit fraction mix(.04/.05, .34/.42, uNight).
- Fix: set the lit fraction to .18 for residential and .28 for office. Emissive only inside the glass mask, not on frames. Add per-floor and per-building hash variation in colour temperature (2700-4000 K) and intensity (.4-1.2). Implement the brief §12 interior-mapped rooms (a parallax room cubemap in the glass mask). Set unlit glass to the env reflection.

### P2-8 Cars and golf cart are smooth soap bars.
- Evidence: `1920_video_trailer_x_04-car-track-ring-road` (white sedan with no panel gaps, door handles as glowing pills, a blobby mirror, low-segment tyre), `1440_bm_golden_street-plaza` (golf cart is boxes).
- File: characters.js cars.
- Fix: add panel-gap lines through a decal/normal atlas (doors, bonnet, boot), a darker lower sill and bumper plastic, a chrome window surround, tyre lathe with 32+ segments and a sidewall normal, a visible brake disc and calliper, number plates, and roughness .15 clearcoat with a flake normal at 8x tiling. Car paint should also pick up IBL (envMapIntensity 1.2). For the cart: canopy struts, a seat cushion bevel and a windshield.

---------------------------------------------------------------------------------------------------

## P3 (polish)

- P3-1 Grass glitter at telephoto even after P1-1 (`1440_match_night_replay_2`). In world.js, pick a pitch normal-map mip bias of +1 and enable TAA in replays on High.
- P3-2 The stadium roof reads as flat white slabs with black slats (`1920_video_flyover_f4-stadium-roof-orbit`). world.js ETFE: add a cushion-pillow normal per panel, a 5 % albedo panel variation, dirt streaks at the gutters, and contact shadows under the slats (enable castShadow on the slat batch, High+).
- P3-3 Weak contact shadows. The gate, kiosks and bowl have no grounded shadow at day/golden (`1440_bm_day_stadium-gate`, `_stadium-exterior`). render.js: High shadowDist 240 spreads 2x2048 too thin. Use 3 cascades on High (splits 30/90/240) and normalBias .02. GTAO intensity 1.5 with radius 1.2 at street level.
- P3-4 Locker room: the black/cream checkerboard floor reads as a diner, and floor flare sprites glint on the tiles (`1440_int_golden_locker-room_spawn`, `_physio`). Use Tiles074 in a single warm grey and remove the floor flares. This is otherwise the strongest room (locker nameplates, hung kits, tactics board).
- P3-5 Office pendants are blown white spheres and the pillars are flat white boxes (`1440_int_golden_owner-office_desk`). Use pendant emissive ≤ 2 with an opal shade gradient, and give the pillars travertine or plaster PBR with a base trim.
- P3-6 Cinematic tier chromatic aberration (.35) fringes every edge in the trailer stills. Set it to .12, applied only in the outer 30 % of the frame radius.
- P3-7 The brief calls for palms, but the plaza and streets only have olive trees (`1440_bm_golden_street-plaza`). world.js should mix in 30 % palms (a CREDITS-listed asset, otherwise request one).
- P3-8 Empty roam stadium. Bookmarks `tight-gantry`, `crowd-north` and `player-cam` show bare grass or empty seats outside matches. capture.js should mark them match-only, or the shot list should start a match.
- P3-9 Mic flag text "RADIO 5" and "TV1" in media-center.js (`1440_int_golden_media-center_podium-close`) echoes a real broadcaster brand. Rename to fictional outlets (for example "HARBOUR FM", "COAST 24"). This is a brand issue, not a game imitation.

---------------------------------------------------------------------------------------------------

## Imitation check
No view imitates an existing game's name, logo, characters, map, UI or music. The club crest (HTF shield with waves), sponsors (Volt Motors, Plaza Brewing Co.), kits and teal/gold replay wipe are original. The press backdrop is a generic step-and-repeat. Only P3-9 (real-sounding radio names) needs a rename.

---------------------------------------------------------------------------------------------------

## Scores (1-5: L, M, C, Cam, A, P). Variants are per TOD where they differ.

### Bookmarks
| Bookmark | Golden | Day | Night | Notes (shots/qa1/1440_bm_<tod>_<name>.png) |
|---|---|---|---|---|
| drone-day | 2,3,2,2,1,2 | 3,3,2,2,3,2 | 3,3,2,2,3,2 | golden: peach fog swallows the city and the sky equals the fog. Beacons in every frame. Night: uniform lit windows. |
| street-plaza | 2,3,2,3,2,2 | 3,3,2,3,3,2 | 3,3,2,3,3,2 | gate and bowl read well; the golf cart is boxes; 4 beacons plus labels. |
| stadium-exterior | 2,3,2,1,2,1 | 3,3,2,1,3,1 | 2,3,2,1,2,1 | a "Concessions" label card covers the lower third. |
| stadium-gate | 3,3,2,2,2,2 | 3,3,2,2,3,2 | 3,3,2,2,3,2 | symmetric gate is nice; no contact shadow under the gate posts. |
| stadium-approach | 3,3,2,2,2,2 | 3,3,2,2,3,2 | 3,3,2,2,3,2 | olive trees good; label cards. |
| pitch-broadcast | 2,3,1,1,2,1 | 3,3,1,1,2,1 | 1,3,1,1,1,1 | grass-only framing with a beacon in the centre. Night: white veil. |
| main-gantry | 2,3,1,1,2,1 | 3,3,1,1,2,1 | 1,3,1,1,1,1 | same as pitch-broadcast. |
| tight-gantry | 2,3,1,1,1,1 | 2,3,1,1,1,1 | 2,3,1,1,1,1 | empty grass in roam (match-only). |
| behind-goal / -east / -west | 2,3,2,3,2,2 | 3,3,2,3,3,2 | 1,3,2,3,1,1 | day/golden: grass glitter sheen. Night: 2 white blobs plus veil. |
| player-cam | 2,3,1,2,2,2 | 2,3,1,2,2,2 | 2,3,1,2,1,1 | night ad board clips white. |
| crowd-north | 2,3,1,1,1,1 | 2,3,1,1,1,1 | 2,3,1,1,1,1 | empty seats, flat backdrop (match-only). |
| tunnel-walkout | 2,3,1,1,2,1 | 2,3,1,1,2,1 | 2,3,1,1,2,1 | lower 45 % black. |
| skyline-night | 2,3,1,1,1,1 | 3,3,1,1,2,1 | 2,3,1,1,1,1 | building clips the left edge; night trees on the horizon. |
| marketing-tower | 2,3,1,3,2,2 | 3,3,1,3,3,2 | 2,3,1,3,2,2 | label card on top; night tree silhouettes. |
| ring-road | 2,3,2,3,1,2 | 3,3,2,3,3,2 | 3,3,2,3,3,2 | golden: sun glare washes out the left half; cars dated. Night: OK, wet road missing. |
| plaza-tele | 2,3,1,1,2,1 | 2,3,1,1,2,1 | 2,3,1,1,2,1 | beacon plus screen edge. |
| concessions-street | 3,3,2,2,3,2 | 3,3,2,2,3,2 | 3,3,2,2,3,2 | the "Concessions" label covers the top. |
| office-window | 2,3,1,1,2,1 | - | 2,3,1,1,1,1 | sill fills the lower third; night veil. |
| suite-balcony | 2,2,1,1,2,1 | - | 2,2,1,1,1,1 | inside the parapet. |
| tunnel-locker | 3,3,1,3,3,3 | - | 2,3,1,3,2,2 | strong symmetric frame; mouth blows out at night. |
| press-podium | 3,3,1,2,3,2 | - | 3,3,1,2,3,2 | spokesperson faces the wall. |

### Interiors (1440_int_<tod>_<room>_<cam>.png; night and golden near identical except window views)
| Room / camera | L,M,C,Cam,A,P | What I see |
|---|---|---|
| owner-office spawn / entry | 3,3,1,1,2,2 | the owner's back or head fills the frame; muscle suit |
| owner-office desk | 3,3,2,3,3,3 | best office view: walnut desk, finance screen, framed kits; pendants blown out, pillars plain |
| owner-office window / kickoff | 2,3,2,2,2,2 | mullion and transom cut the pitch; night veil |
| owner-office lounge / trophies | 1,2,1,1,1,1 | black glass fills 60-90 % of the frame |
| suites spawn / corridor | 2,3,1,2,2,2 | overexposed ceiling, floor glare sprite |
| suites balcony-wide | 3,3,2,3,3,2 | good reveal over the bowl; guest arm intrudes; flood glare |
| suites balcony | 1,2,1,1,1,1 | guest torso fills the frame |
| suites counter / lounge | 3,3,1,3,3,2 | good props (bottles, chafing dishes, leather chair); guests in leggings |
| locker-room lockers-wide / lockers-35 | 3,4,3,4,3,3 | strongest interior: nameplates, hung kits, seated player |
| locker-room tactics | 3,3,3,3,3,3 | 4-4-2 board, players in kit |
| locker-room physio / showers | 3,3,-,3,2,2 | checkerboard diner floor, floor flares |
| locker-room tunnel / walkout | 2,3,2,4,2,2 | strong vanishing-point composition; mouth is a white card |
| media-center press-wide | 3,3,1,3,3,2 | rich backdrop and stage; reporters on the floor facing the camera |
| media-center podium-close | 3,3,-,2,3,2 | empty lectern, or (match flow) the owner's back fills the frame |
| media-center booth | 3,3,1,2,2,2 | commentators on the floor, window view grey |

### Match (1440_match_*)
| Shot | L,M,C,Cam,A,P | What I see |
|---|---|---|
| walkout_0..2 | 2,3,3,3,2,2 | player 9 in teal/gold kit reads well; tunnel end blows out |
| kickoff_0/1 | 1,3,3,3,1,1 | veil plus speckle; stands are grey mush |
| live_main | 3,3,3,3,3,3 | the cleanest match frame (bloom pools out of frame) |
| force_tight / establish / behind | 1,3,3,3,1,1 | twin white pools centre-frame |
| force_player | 2,3,3,3,2,2 | nice DOF on player 2; ad board clips white |
| force_crowd | 2,2,2,2,2,2 | skinned fans read OK at mid-distance but are bodybuilders; seat field half empty near camera |
| replay_0..2 | 1,2,3,2,1,1 | 200 mm replay is white glitter snow |

### Video stills (1920_video_*)
| Still | L,M,C,Cam,A,P | Notes |
|---|---|---|
| trailer 01 golden-crane | 2,3,2,3,2,2 | sepia, beacons |
| trailer 04 car track | 3,2,-,3,3,2 | soap-bar sedan |
| trailer 05 dusk orbit | 3,3,-,3,3,2 | best exterior: purple dusk with floods; beacons, flood glare |
| trailer 07/08/09/12 rooms | 1,1,1,1,1,1 | black frames (P1-3) |
| trailer 10 match director | 2,2,2,2,2,2 | crowd close-up, bodybuilder fans |
| trailer 11 crowd reaction | 2,2,2,3,2,2 | cheering fans; flood board glare |
| trailer 13 night pullback | 2,3,1,1,2,1 | black band from a building |
| flyover f1 / f2 | 2,3,-,3,2,2 | haze and beacons; f2 tower rise is a good shot |
| flyover f4 roof orbit | 2,2,-,3,2,2 | flat roof slabs |
| flyover f5 dusk plaza | 2,2,-,1,2,1 | beacon is the subject |
| flyover f6 skyline night | 2,2,-,3,1,2 | forest horizon, uniform windows |

## Top-10 order by visual impact
1 P1-1 night pitch veil · 2 P1-3 black trailer shots · 3 P1-2 beacons in capture · 4 P1-4 golden grade · 5 P1-5 body-suit characters · 6 P1-6 reporters on floor and backwards · 7 P2-1 podium-close · 8 P2-2 broken bookmarks · 9 P2-3 night HDRI forest · 10 P2-5 tunnel white-out
