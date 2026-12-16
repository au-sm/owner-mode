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
