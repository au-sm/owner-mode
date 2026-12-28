# Characters, crowd and cars (Phase 4, game-character-animator)

Module: `src/characters.js` (default export, engine-notes contract). Visual only: legacy Groups keep their game logic,
positions, speeds, colliders, interaction radii and labels. The module hides each Group's primitive children and adds
its own child (`om-rig` for people, `om-car` for vehicles). Everything it adds to the scene is named `om-*`.

## People
- Base: `characters/male.glb` / `female.glb` (Quaternius, CC0), 65-bone skeleton, hair GLBs re-bound to the same
  skeleton (`Hair_SimpleParted`, `Hair_Buzzed`, `Hair_Beard`, `Hair_Long`, `Hair_Buns`, `Hair_BuzzedFemale`),
  built-in eyes and eyebrows (tinted to hair colour).
- Clothing is painted and shaped in the body shader from bind-pose landmarks read off the skeleton (shoulder, wrist,
  neck, waist, knee, ankle): shirt/jacket, sleeves (short/long), trousers or shorts, socks, collar/cuff accents, GK
  gloves, hi-vis bands, back and chest numbers (canvas digit atlas). Cloth regions are inflated along the normal
  (silhouette), lose the skin normal map, and get cloth roughness/sheen. Shoes are a real modelled mesh (rounded
  last + sole) skinned to foot (heel) and ball (toe) bones, one draw for both feet.
- Owner (player avatar): male, MeshPhysicalMaterial with skin/cloth sheen, navy suit jacket that hangs below the
  waist with lapels, buttons, back vent and hem, white shirt collar and cuffs, coral tie, dark trousers, brown leather
  shoes, parted dark hair. Head and neck turn toward the camera's view direction (clamped +-50 degrees, reduced while
  running).
- Pedestrians (32 legacy `fan` Groups): seeded random sex, 5 skin tones, 4-5 hair styles, 6 hair colours, brief
  palette tops/bottoms (linen, sand, denim, olive, terracotta...), short/long sleeves and legs.
- Match players (22): 0.85 scale (2.04 u). Home teal / gold collar+cuffs / white shorts / teal socks; home GK gold
  shirt, navy shorts, white gloves; away coral / navy shorts+socks; away GK purple #7B5CD6. Numbers 1-11.
- Referee + 2 assistants (new, decorative, visible only while the live match is on; follow the ball, never touch it).
- Staff (decor): 3 vendors at the kiosks (navy, teal trim; talk/serve), 2 hi-vis stewards at the south gate.
- LOD: meshopt-simplified body index buffers (12.6K / 3.8K / 1.3K tris), eyes/brows off at LOD2, shadow casting only
  within the tier's shadow distance, animation update rate reduced with distance, rigs culled beyond the tier distance.

## Animation
Clips from `animations/UAL1_Standard.glb`; translation tracks stripped except pelvis (rescaled to each body), leaf
bones dropped. Synthesized at load on the same skeleton (world-space bone aiming): `cheer`, `clap`, `groan`,
`dejected`, `celebrate` (jog legs, arms out), `gk_ready` (idle/crouch blend), `kick` (right foot, strike at 0.15 s).
Locomotion: idle / walk / jog / sprint weights from the Group's measured speed, one shared gait phase for all
locomotion clips (feet stay in sync while blending), and playback rate = speed / foot-plant speed. Foot-plant
speeds are measured from the clips at load (regression over the lowest quarter of each foot's height curve):
walk 0.99, jog 4.98, sprint 5.28 m/s in model units. No root motion; facing turns smoothly toward the game's yaw.
Match mapping (no new sim events): kick = the ball's velocity jumps while a player is within 2.2 u; goal =
scorers cheer (celebrate-run while moving), conceders dejected; keeper dives (procedural roll + arms) when the ball
is fired at his goal; full time = winners cheer, losers dejected, draw claps.

## Crowd
- 4,256 legacy seats -> one InstancedMesh of camera-facing impostors. Atlas baked at load from the real skinned
  characters: 4 body variants x 8 view angles x 16 frames (idle 4, cheer 8, groan 2, clap 2), plus a mask atlas
  (shirt / skin / trousers) so every fan is tinted per instance: 60 % teal/white, away corner coral/navy, neutrals.
- Visibility mirrors the legacy crowd matrices (attendance and upper tiers), so fill levels are unchanged.
  Density by tier: low 40 %, medium 70 %, high/cinematic 100 %.
- Near-camera LOD: the nearest visible seats within 30 u in view are swapped for real skinned fans
  (pool: low 0, medium 6, high 12, cinematic 28).
- Reactions: base excitement rises when the ball nears a goal; kickoff, goal (cheer home / groan away or the reverse),
  full time. Hook for other modules: `ctx.characters.crowd.excite(level, seconds, 'home'|'away')`,
  `crowd.groan(level, seconds, side)`, `crowd.level`. Reduced motion: no jumping cheer frames (clap instead).

## Cars (procedural, no kit)
Six body styles built from extruded side profiles with bevels, tumblehome taper and plan-view rounding: sedan,
hatch, SUV, van (gold livery stripe), taxi (roof sign), team bus (teal, gold stripe, parked at x 104, z 87, decor
only, no collider, same as the legacy parked cars), plus the hero golf cart (keeps the UI text "golf cart").
Materials: MeshPhysical clearcoat paint with metallic-flake normal noise (vertex-colour paint), tinted transparent
glass with env reflections and simple cabin interiors, a 16-cell trim atlas (rubber, plastic, chrome, rims, brake
discs, plates, lenses), emissive headlights/taillights with brake lights on the driven car (decelerating or S/Down).
Wheels: tyre lathe + 5-spoke rim + disc, one InstancedMesh for all moving vehicles, spinning from measured ground
speed, front wheels steer from yaw rate. Night/dusk: light flares (1 draw) and headlight pools on the road (1 draw).
Parked lot (26 legacy spots) merged into 3 draws (paint, glass, trim).

## Hooks for the integrator
- `ctx.characters.spawn(kind, opts)` -> Object3D for interiors. kinds: `home away home-gk away-gk referee owner
  reporter steward vendor staff fan pedestrian`; opts `{pose: idle|talk|sit|sitTalk|type|cheer|clap|dejected|drive|
  serve|ready, number, seed, scale, speed}`. The returned object has `userData.setPose(name)`, `userData.setSpeed(u/s)`;
  it is animated while it has a parent and disposed 2 s after removal.
- `ctx.characters.crowd.*` (above). No edits to main.js are required.

## Not done / requests
- No real referee or save events exist in the sim; dives are cosmetic.
- The base bodies are a stylized athletic build; clothing is shader-painted plus inflation, not separate cloth meshes.
  Asset request (optional, CC0): Quaternius "Universal Base Characters" outfit/clothing add-ons if a clothed pack is
  available, for true jacket/trouser silhouettes.

## Rocketbox avatars (2026-12-16, user-approved MIT exception)
People seen up close now use 17 Microsoft Rocketbox avatars (`assets/characters/rocketbox/*.glb`, 10 MB, MIT; licence
in `assets/CREDITS.md` and `characters/rocketbox/LICENSE.md`). The Quaternius bodies are still loaded as the animation
source (T.m) and as the fallback if any Rocketbox file fails to load (then the old path runs unchanged).
- Sets (`RB_SETS` in characters.js): owner `Business_Male_02` (hero: head 2K, body/hair 1K, MeshPhysical with sheen);
  players/referee `Sports_Male_02/03` (kit recolour); suits/press/guests `Business_Male_01/03`, `Business_Female_01/04`;
  stewards `Security_Male_01`; physio/medical kinds `Medical_Male_01` (no interior spawns that kind yet); pedestrians
  `Male_Adult_01/06/08/12`, `Female_Adult_01/05/08/12`; crowd impostor atlas baked from `Male_Adult_06/12`,
  `Female_Adult_01/08`.
- Conversion (scratch tooling, not shipped): FBX+TGA -> glTF in headless Chromium (FBXLoader/TGALoader/GLTFExporter),
  Bip01 bones renamed to the UE/Quaternius names (pelvis, spine_01..03, neck_01, Head, clavicle/upperarm/lowerarm/hand,
  thigh/calf/foot/ball, fingers; the rest rb_*), 9 interleaved material groups re-indexed to 2-3 (one draw each),
  spec -> roughness, then glTF-Transform weld, WebP (mask lossless), meshopt. Positions stay in the FBX Z-up cm frame
  inside the skin bind; `t.a2s` = bone.matrixWorld x boneInverse maps attribute space to scene space for the numbers.
- Wardrobe mask in the body emissive slot (cleared at load): kits R shirt / G shorts / B socks, casual R top / G bottom.
  Built per triangle by dominant bone, UV-island vote for pelvis triangles, forced regions by bind height (Z, cm:
  thigh > 66 = shorts, inner arm > 112 = shirt), skin colour test, 3 px dilation. Shader: flat colour x knit term,
  smoothstep(.25,.6) mask, back number + small chest number from the NUMTEX atlas, `uMaskMode` 1/2 debug views.
  Kit avatars: the dark occlusion baked on the upper thighs under the original black shorts is lifted in the colour map.
- Retarget (lazy per clip): target A-pose limbs aimed onto the source rest directions (palm roll for hands), per frame
  T_world = S_world x K, K = inv(S_rest) x T_aligned_rest; pelvis translation scaled by hip-height ratio; 30 fps bake.
- Texture caps (own GLTFLoader, not assets.js): low 256 (hero 1024), medium 512 (hero 1024), high/cinematic full.
  LODs: meshopt simplifier body [.35,.12], head [.45,.16]; hair hidden at LOD2 except the hero. Pool/release unchanged.
- synth() fix: rest pose restored before each sample (the synthesized kick/celebrate clips used to fold the torso ~70
  degrees through accumulated rotations; this also fixed the old Quaternius players).
- Sitting (main.js SIT system): bus `playerSit` / `playerStand` / `playerStood`; the owner rig root is offset so the
  Sitting_Idle_Loop pelvis lands 12 cm above the seat top, Sitting_Enter / Sitting_Exit play once (fit to 1.05 / .95 s);
  stand seats hide the crowd instance under the owner.
- Driving (user request): on `vehicleEnter` the owner rig root is re-parented to the vehicle group at a per-style
  driver seat (`driverSeat`: cart x -.42 y 1.2 z .45, wheel at the modelled column; cars x -W/2*.42, y min(belt-.45,
  roof-1.33), z green[0]+1.28), held in Sitting_Idle_Loop at speed 0 (no walk cycle from vehicle motion), hands on the
  rim via a 2-bone arm IK within 30 u of the camera. `vehicleExit` re-parents it to the player group at main.js's
  unchanged exit position. main.js still hides the player group while driving; only the rig moved.
- Known: GTAO (render.js, radius 1.6) darkens the gaps between kit and skin (shorts hems, waist, armpits) on High;
  with GTAO off the kits are clean. Hard flood/sun shadows inside the match make overlapping players read very dark.

## Movie pass 2026-12-28: cartoon people, variety, smooth motion (game-character-animator)
Backup of my files before this pass: `src_backup_pre_movie_chars/` (characters.js, stadium-people.js, npc-roster.js,
stadium-interior.js, interiors/). Shots: `shots/movie/characters/` (before/after, variety_*, closeup_*, crowd_*).

### Style switch
- Default `STYLE = 'cartoon'`: Quaternius Universal Base Characters (CC0, already on disk) + UAL1 clips. The Rocketbox GLBs
  are not loaded. `?people=real` or `window.PEOPLE_STYLE = 'real'` (set before main.js loads) restores the Rocketbox path unchanged.
- Toon shading on body, hair, shoes and accessories: MeshStandard/Physical are kept (IBL, point, spot and area lights
  still work). Only the direct diffuse term goes through a soft 3-step ramp (`omToon`). Specular and sheen keep the physical
  dotNL, so grazing GGX cannot blow up. A rim term is added (`omRimK` = .55), and normal maps run at 30 %.
- Inverted-hull outline (body only, shares the body uniforms and cloth deformation, polygon offset 5/10). It is on for
  High/Cinematic, LOD0, 4.5–18 u from the camera (7–18 u for the owner) and never in the crowd bake.
- Female base mesh fix: the tiptoe foot is collapsed into the ankle, and the female wears the male shoe re-based onto her
  foot/ball bones (`shoesFrom`). This removes the old heel spike (fix list N8).

### Variety (deterministic per seed)
- Height .92–1.08 (players .95–1.05), width .95–1.06 (root x, sqrt on z), head scale 1.08–1.20 (players 1.06–1.14) on the Head bone.
- 8 skin tones (`SKIN8`), 11 hair colours (black to grey), 10 male and 8 female hair sets. GLB hair is combined with code-built
  `curly`, `pony` and `cap` meshes.
- Accessories built in code and attached rigidly to bones (Head / spine_03): glasses (24 %), backpack (20 %, public only),
  lanyard (staff, stewards, vendors, half the media), headset (the other half of the media).
- Clothes: 21 tops and 12 bottoms (realistic plus a few brights), 8 shoe colours. Outfits from interiors keep the designer
  jacket ~45 % of the time and otherwise use an HSL-shifted variant. Pants, hair and hair colour are re-rolled 40–60 %.
- `distinct()`: every person is the least similar of up to 7 seeded candidates against the last 14 people made.
  So neighbours and everyone in one room differ (media centre: 17 seated people, all different).
- Players: the same kit per team, with different skin, hair, hair colour, height, width and head per player.
- Crowd impostors: 6 baked variants (was 4), with neighbouring seats always on different variants. The per-instance
  shirt/skin/trousers tint now includes skin (8 tones).

### Motion (visual layer, game Groups untouched)
- `follow()` per wrapped person:
  - Velocity is low-passed (owner tau .09 s, fans .2 s, players .12 s) with position correction. The rig offset is
    clamped (owner .5 u, fans .55 u, players .38 u) and is 0 while seated.
  - Heading is critically damped and rate limited by speed (owner 11 to 6 rad/s, fans 6.5 to 4.5 rad/s).
  - The owner faces his real travel direction.
  - Lean into turns (max 7.5 deg), and pitch on acceleration and braking.
  - Animation speed (blend weights and playback rate) uses the filtered speed. reduced-motion: no lean.
- `avoid()`: district pedestrians use anticipatory separation (closest approach within 1.2 s, radius .9 u) from each other
  and from the owner. They step around each other visually and do not walk through.
- `npcHead()`: heads and necks of NPCs, interior people and concourse people turn toward the owner within 5.5 u and
  +-115 deg. When idle, they glance around now and then. LOD0 only.
- Vehicles: traffic bodies turn through the 90-degree loop corners (critically damped, about .6 s). Bodies pitch on
  acceleration/braking and roll in turns. Wheels, flares and headlight pools follow the smoothed body. The driven car is not smoothed or tilted.
- stadium-people.js: rate-limited turns (curved corners), slow down in sharp turns, per-person pace drift, and idle
  neighbours turn to face each other and chat.

### Numbers (headless Chromium, Metal, 1440x900, same session, real -> cartoon; shots/movie/characters/perf_real_vs_cartoon.json)
- fps (calls / tris): walk High 89.7 -> 90.8 (253 -> 276 / 820K -> 955K); walk Cinematic 32.1 -> 31.5 (390 -> 524 / 1.62M -> 2.12M);
  walk Low 85.8 -> 92.5 (112 -> 109); Medium 91.7 -> 91.2 (132 -> 143); match High 86.0 -> 84.8 (454 -> 432 / 3.33M -> 3.39M). Boot 3.6 -> 3.8 s, characters init 1.36 -> 1.49 s.
- Owner (W, S reverse, A, stop, Shift+W, D): max body yaw rate 1683 -> 472 deg/s, max per-frame yaw-rate jump 893 -> 241,
  p95 visual acceleration 742 -> 100 u/s2, max blend-weight rate 30.5 -> 17.6 /s, lean up to 7.2 deg.
- Pedestrians (8 s, 32 fans): max yaw rate 2676 -> 385 deg/s, pairs closer than .55 u 0 -> 0 frames (anticipatory), gait phase sync .24 -> .08.
- Match players: p99 yaw rate 3054 -> 489 deg/s. All 32 district fans have distinct looks (20 tops, 16 hair sets); 22/22 players distinct.

### INTEGRATOR TODO (movie pass)
Nothing in main.js is required. The visual layer works from the Groups' positions. Optional items, in order of value:
1. Owner start/stop ramp (gameplay feel, top speeds unchanged). In main.js `tick()`, the walk branch sets
   `spd=((keys.ShiftLeft||keys.ShiftRight)?14:7.5)` / `else spd=0`. Replace it with a target, `const tgt=f||sx?(shift?14:7.5):0;
   spd+=(tgt-spd)*(1-Math.exp(-dt/.12));` and keep `if(Math.abs(spd)<.05)spd=0`. Also make the move use `spd` as it does now.
   Ask the user first, because this changes how input feels (about 0.25 s to full speed).
2. `ctx.characters.setOwnerMotion({vx,vz,speed,dt})` exists (it stores the intent only). It is not needed today. If item 1
   is done, nothing else is required.
3. Remove the legacy `swing(player.userData, sw)` / `swing(u, s)` calls for wrapped people (they animate hidden boxes; tiny CPU).
4. Traffic `g.rotation.y=[...][side]` snaps at the corners. characters.js now turns the body visually. A true curved
   corner path in `loopPos` would also round the position (gameplay-neutral). Optional.
5. Default style is cartoon. If the art direction changes back, add `?people=real` or set `window.PEOPLE_STYLE='real'` in index.html before main.js.
