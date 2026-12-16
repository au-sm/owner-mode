# Media center: notes (game-interior-media-center, Phase 4)

Module: `src/interiors/media-center.js` (replaces the stub; same `load(ctx)` contract). Origin (30, -40, 44), underground, `windowView:false`.

## Layout (local metres, north = -z)
- Press room 16 x 13 x 4.6. North wall has a 10.2 x 3.6 step-and-repeat sponsor backdrop (canvas: original club crest + club name from `S.name`, the existing ad-board names PLAZA BREWING CO. and VOLT MOTORS, plus `S.sponsor.name` once one is signed). Timber slat acoustic panels sit either side of it.
- Stage 12 x 2.8 x 0.32 with a teal LED edge. It holds a walnut mic table (club-print skirt, 3 executive chairs, 3 procedural gooseneck mics, water and name cards) and a lectern on stage left (crest panel, 2 gooseneck mics, 5 handheld media mics with flags). It also holds the Poly Haven `projector_screen` (x2.3), which shows the last result and the fan-rating change from `ctx.lastMatch()`, or "Media center / Season N" before the first match.
- 4 rows x 4 reporter chairs, with a centre aisle. Back riser (8 x 2.25 x 0.5) with a rail, 2 procedural ENG cameras on tripods, and a `Camera_01` on a tripod. Photographer tripods sit at the front corners.
- Studio rig: two LED softboxes on stands, a box truss with 4 fresnels, 3 linear LED fixtures over the audience, a ceiling projector, and a 2 m wall TV.
- Glass broadcast booth (4.6 x 6.4 x 3.2) behind a glass partition on the west wall, with an ON AIR sign and a door gap. It has an angled pitch window, a gantry rail and a roof edge outside. The commentary desk has 2 positions, each with a live-feed monitor, a stats monitor, a talkback unit, a lip mic and an office chair. 2 commentators wear headsets.

## Live pitch feed
A HalfFloat render target from the broadcast gantry camera (world (0,23,50) looking at (0,0,-6), layer 0 only). While it renders, the exterior fog, env map, env intensity and sky-dome position are restored and then put back. The feed shows on the booth window backplate (36 x 20 plane, 11 m beyond the glass), the 2 booth feed monitors and the wall TV.
Refresh by tier: Low 512x288 rendered once; Medium 768x432 every 6th frame; High 1024x576 MSAA4 every 3rd frame; Cinematic 1600x900 every frame.

## Interaction (no state written)
- Trigger `podium` ("Hold the press conference") calls `ctx.openPanel('finance')`. That opens the existing last-match report (score and "Fan rating N/100 (+dh)"), or the stadium panel before the first match. It also starts an 8 s camera-flash burst.
- Exit by the south-east door ("Back outside").
- Camera bookmarks in `room.cameras`:
  - `press-wide`: 35 mm.
  - `podium-close`: 85 mm.
  - `booth`: 45 deg.
- `room.ceiling` switches to 3.2 while the player is in the booth.

## Flashes
1 pooled PointLight (140 cd peak, 90 ms) plus 2 additive flare sprites (`noAO`) and the emissive hot-shoe faces on the tripod cameras. They fire every 2.5–7 s after a match and every 0.12–0.57 s during a burst. Reduced motion turns flashes off entirely.

## People
`ctx.characters.spawn(kind, opts)` is used if characters.js exports it. Kinds are `reporter`, `commentator` and `spokesperson`, with opts `{female, pose:'sit', clip, seed, outfit}`. It may return an Object3D or `{object|root}`, and `release(obj)` is called on dispose if present.
characters.js is still a stub, so there is a fallback. It clones the shared `characters/male|female.glb` with hair GLBs rebound to the same skeleton, eyebrows tinted, and a procedural business outfit (a shader mask on bind-pose position). The clip is `Sitting_Idle_Loop` or `Sitting_Talking_Loop` from `UAL1_Standard.glb`. Each body is seated by measuring the pelvis bone. Reporters get notepads, and every third one a compact camera. **Integrator/character animator:** once `spawn()` exists, the fallback is bypassed automatically.
Count by tier:

| Tier | Reporters | Commentators | Spokesperson |
|---|---|---|---|
| Low | 5 | 1 | 0 |
| Medium | 8 | 2 | 0 |
| High | 12 | 2 | 1 |
| Cinematic | 16 | 2 | 1 |

## Lighting
- Hemisphere fill and 3 truss SpotLights. The podium key casts a 1024 shadow on Medium/High, and a second shadow is added on Cinematic. Shadow cameras have all layers enabled, because the room is on layer 1.
- Backdrop wash spot.
- High+: RectAreaLights for the 2 softboxes, the audience ceiling (8.5 x 6.4) and the booth. Low/Medium use spot and point fallbacks instead.
- RoomEnvironment PMREM is the interior env map (envIntensity .35).
- Instanced radial contact-shadow decals (1 draw) sit under every chair, table, tripod and riser. GTAO runs on top on High+.

## Measured (Playwright Chromium, GPU flags, 1440x900, golden, after a played match)
| Tier | Static room tris | Room meshes (draws) | Characters / tris | Main-view calls (all passes) | fps with feed / without |
|---|---|---|---|---|---|
| Low | 80K* | 55 | 6 / 101K | 69 | 66.3 / 74.1 |
| Medium | 42.7K | 50 | 10 / 170K | 133 | 64.2 / 50.5** |
| High | 65.5K | 57 | 15 / 252K | 326 | 64.0 / 66.3 |

\*Low was measured before the tri cuts. It now uses the same procedural cameras as Medium (about 43K).
\*\*Other agents' Playwright runs shared the GPU during these measurements, so fps varies by about ±15 between runs. The best High run was 72.6 fps with the feed on, at the ~75 Hz display cap.

- Load behind the fade takes 3.4–5.3 s on a cold cache (character GLBs and the 7 MB animation file).
- The first frames after the fade-in show one shader-compile hitch of 0.9–1.4 s.

Budget (55K / 60, High):
- **Over budget on tris: 65.5K on High.** The cause is the one requested `Camera_01` (22K, with its 4.7K strap dropped). Medium/Low use procedural DSLR bodies and come in at about 43K.
- **Over budget on draws.** The room geometry is merged to about 30 static meshes plus instancing, but characters add 3–4 draws each, multiplied by the GTAO and shadow passes.

## Stills (shots/interiors/media-center/)
- `wide.png`: press-wide bookmark.
- `podium.png`: podium-close bookmark.
- `booth.png`: booth bookmark.
- `flash.png`: three-quarter view during a flash burst.
- `stageright.png`: projector result and fan rating, wall TV feed, softbox, tripods.
- `_high-podium-panel.png`: the report panel opened from the podium.

## Known limits / requests
- Fallback outfits are painted onto the base mesh, so bodies still read as fitted bodysuits. This needs a clothed character variant from the character animator. No new asset download was requested.
- The flash is subtle on stills; it reads better in motion.
- The window backplate is a flat plane, so you see slight parallax error when you walk the whole booth.
- Debug handle: `window.__mediaCenter` holds `{stats, FEED, renderFeed, burst()}`. The integrator may delete it.
