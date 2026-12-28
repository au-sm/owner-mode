# Environment notes

## Walk-in stadium (2026-12-16)

The bowl is no longer a solid ring. The owner can walk in through three gates, cross the ground concourse, climb to the upper concourse, ride a lift, go down the vomitories to pitch level, and jump or climb row by row through the lower stand.

### Modules
- `src/stadium-layout.js`: pure math with no three.js. It holds every dimension, the feature placement (gates, vomitories, aisles, kiosks, restrooms, stairs, lift) and the walkable "air column" model used by physics and the camera. Both `world.js` and `stadium-interior.js` read it, so visuals and collision come from the same numbers.
- `src/stadium-interior.js`: the engine-contract module `stadium-interior`. It builds the concourse, kiosks, gates, stairs, lift, signage and staff/fans, and runs the lift state machine.
- `src/world.js`: `buildLowerBowl()` replaces the old solid lower-bowl block. It builds per-row treads and risers with cuts for aisles and vomitories, seats, aisle half-steps with nosings and handrails, vomitory trenches and tunnels, end caps, and facade glass openings at the gates.
- `src/main.js`: per-foot height physics (`blockedFoot`, `footVertical`), lift key handling (1-4), stand seats in the SIT system (spatial grid), lift prompts, and crowd hidden in aisles and vomitories. It exposes `__game.stadium` for tests.
- `src/cameras.js`: the occlusion test marches `layout.camSolid` in place of the old solid-ring test. Under a ceiling the boom shortens and drops, and the camera is clamped below the soffit.

### Bowl parameter space
`sp(t,k)` is the superellipse used everywhere. Use k = 0 for the bowl front, 0.62 for the concourse inner wall, 0.85 for the mezzanine edge, 1.12 for the facade and 1.2 for the outer band. The south gap is at t = pi/2 +/- 0.15. Lower-stand rows run 16 deep, each 0.0625 k deep with a 0.525 m rise, starting at 0.875 m. The front wall is 0.875 m high, so a standing jump (JUMP_V 6.9, GRAV 20, apex about 1.19 m) clears it. You can step up a riser of up to 0.45 m and must jump anything higher.

### Features (fractions of arc length)
- Gates: A at 0.25 (west-north), B at 0.5 (north), C at 0.75 (east-north). Each has turnstile housings with scanner screens, animated tripods, a canopy, signs and outside queue barriers.
- Front vomitories: sections 101-109 at 0.1, 0.3, 0.5, 0.7 and 0.9, each 2.8 m wide. Mid vomitories are at 0.2, 0.4, 0.6 and 0.8 and connect to the mezzanine.
- Kiosks: Harbour Grill, Tide Tap Bar, Pier Pizza, Street Kitchen, Gelato & Coffee and Half Time Snacks. Each has a counter, three menu panels with prices, a lit name band, fridges, equipment, POS screens, pendants and queue rails.
- Restrooms: tiled vestibules at 0.045, 0.445, 0.555 and 0.955.
- Stairs: SW and SE flights of 26 risers (0.175 m rise, 0.29 m run) from the ground to the upper concourse (4.55 m), with glass balustrades.
- Lift: a glass shaft just off the east end of the concourse in the south gap. Floors are 1 Ground, 2 Upper concourse, 3 Owner's office (`interiors.enter('owner-office')`) and 4 VIP suites (`interiors.enter('suites')`). On interior exit the player is returned to the car at ground level with the doors open.

### Hooks / budgets
- Visibility: the module root is hidden when the camera is outside k < 1.9 or an interior is active.
- People: the budget is 4/8/14/20 (low/medium/high/cinematic) within 48 m. All are hidden during live matches.
- Lighting: about 208 point lights are baked into the vertex light attribute `aLight`. There are no runtime lights, so the cost is 0 real lights.
- Draws: about 67 meshes (batched per material). Sign atlases are two canvas pages (2048x2048 and 2048x2560).
- Reduced motion: tripods and the lift still work. No camera bob was added.

### Requested assets (not downloaded; the rule says request only)
The launching agent said asset approval had been given and asked me to fetch CC0 props from Poly Haven/ambientCG. I did not download anything, because the shared rules allow only assets already listed in `assets/CREDITS.md`. Requested:
- CC0 scanned food props (hot dog, burger, pizza slice, cups, popcorn bucket) for the kiosk displays. Build 3 replaced the painted cards with procedural 3D food (`food3D`), but scans would read better up close.
- CC0 turnstile / ticket barrier model, plus a stainless commercial fridge and coffee machine.
- CC0 high bar tables for the fan bar. Build 3 now instances the credited `bar_chair_round_01` GLB as stools (36, one draw).
- A tiled restroom/kitchen PBR set (white subway tile with grout normal map). It is generated procedurally now.
- A polished concrete floor PBR with low normal detail (Concrete034 is used with normalScale 0.25).

## Build 3: internal stadium (2026-12-16)
- Upper tiers 1-3 are walkable: rows (one jump = one row, JUMP_V 6.35), aisles with half steps, lift landings (south lift, floors T1-T3), sit in any built seat.
- Lifts: the south lift plus 3 outer glass lifts (`LIFTS`, `makeOuterLift`) with bridges to the upper concourse. The lift-car camera is a fixed wide corner view.
- Escalators: 4 up/down pairs (`ESCS`), with animated steps (InstancedMesh `si-esc-steps`), carry physics for the owner (`escalatorAt`, in main.js) and for NPCs.
- Crowd: `src/stadium-people.js`. Simulated agents are 12/18/28/36 by tier; rigs only near the camera (4/8/14/20). Tasks are stroll, queue+buy, restroom, seat via vomitory, stairs, and escalators. Staff serve at kiosks. Seated fans react to the owner. Agents react to the owner (look, linger, give way, bump, dodge the cart). Far agents tick every 3rd frame on low/medium. All are hidden in live matches.
- Rooms: walk-in restrooms (subway tile, 3 basins, 3 stalls), procedural food in the display cases, counter cups, fan-bar stools, polished concrete floor and precast wall panels with joints.
- Fixes: the menu price column, the mirrored basis, the gate name sign (raised above the canopy sight line with a dark backing so golden-hour glare cannot wash it out), and landing rails 0.16 m deep (running no longer tunnels).
- Stairs: the coordinator hotfix ffd89f8 was ported (step-up snap, ledge guard, slide, unstuck hop). Added `footFree` (body test at the step-up height) and stair balustrade strips in `columns`.

## Build 4: people you can talk to (2026-12-17)
- Data: `src/npc-roster.js` (one entry per person or archetype). UI: `src/dialogue.js`, a panel with name, role, a line picked by club state and up to 3 replies. Keys are 1/2/3, Esc leaves, and the buttons work with mouse and touch. The panel closes if you walk more than 3.6 u away.
- Interiors: `src/interiors/_life.js` spawns the roster entries whose `home.room` matches the room. They walk their routine inside the room bounds (avoiding colliders), idle, check phones, chat in pairs, look at the owner and give way. They stop and face him while talking, then resume. Tier caps: low 1, medium 3, high and cinematic all.
- Concourse (`stadium-people.js`) and district fans (`main.js`) use the `fan`, `visitor` and `server` archetypes.
- New gesture clips in `characters.js`: wave, nod, phone, selfie (procedural, like cheer and clap).
- Owner's office:
  - The camera stays at eye level and looks past the owner. Before, it rose to the ceiling when the boom hit the back wall.
  - The window now shows the pitch. The facade ring that cut through the office is left out of the window view (`skipNames`).
  - Added a meeting table with 4 chairs, a bar cart, a TV wall with a pitch cam, a floor lamp, a desk phone and papers.
- Replies only play cosmetic reactions or open EXISTING panels through `ctx.openPanel`. Food or drink from servers is cosmetic ("on the house"). There is no economy change.

### How to add an employee
Add one object to `ROSTER` in `src/npc-roster.js`; no code changes are needed. People with `home.room` appear in that interior. Any `action.panel` must be an existing panel name (finance, season, tickets, concessions, store, marketing, sponsorship, parking, training, plaza, suites). Example:
```js
{ id: 'scout', name: 'Ivy Larsen', role: 'Chief scout', avatar: 'business', female: true,
  outfit: { jacket: 0x22303a, shirt: 0xf4f4f0, pants: 0x22252c }, home: { room: 'owner-office' }, routine: 'wander',
  idle: ['phone', 'Idle_Loop'],
  lines: { win: ['After {last}, two clubs called about our players.'], any: ['The record is {record}. I have three names for you.'] },
  choices: [{ label: 'Show me the squad', reaction: 'nod', reply: 'Here they are.', action: { panel: 'training' } },
            { label: 'Keep looking', reaction: 'nod' }, { label: 'Later', reaction: 'leave' }] },
```
Fields:
- Placeholders: {club} {cash} {fans} {record} {last} {next} {match} {season} {ticket} {food}.
- Line topics: win, draw, loss, rich, broke, happy, unhappy, first, any.
- Reactions: nod, wave, cheer, clap, selfie, phone, serve, leave.
- Avatars: business, guest, reporter, physio, staff, vendor, fan, pedestrian, home, away.

## Movie pass 2026-12-28: cartoon set, sophisticated architecture, real front doors (environment artist)
User direction: "make cartoon style, but make all the buildings and facilities to be sophisticated", "quality is too low", "there is no door in the front" (media center). The art rules are in design/brief.md section 13.
Backup: `src_backup_pre_movie_env/` (world.js, stadium-interior.js, stadium-layout.js, interiors/*, brief.md, environment-notes.md). Shots: `shots/movie/env/{before,after}/`.

### What changed
- **New `src/interiors/_toon.js`:** `toonify(mat, opts)` / `toonifyTree(root, opts, skip)`. It chains onto any MeshStandard/Physical material and keeps the earlier patches (world UVs, facades, baked `aLight`, wet roads).
  - Texture detail is mixed toward the texture's own top-mip average (`detail` 0.28 to 0.55).
  - Painted key ramp, contact AO above `uGround`, brush variation, normal maps at 30 %, softer specular, and an optional shader `tint` that survives map loads.
  - People (SkinnedMesh, or any ancestor with `userData.role`), emissive-mapped screens and signs, mirror metals and transparent glass are skipped.
- **world.js:**
  - The toon pass runs on all opaque world materials, LOD GLB props and trees, and the pitch. The stucco palette is richer (STUCCO / OFFICE_PAL).
  - Office towers, the marketing tower, the sponsorship office and the VIP pavilion use `M.curtain` (`CURTAIN_GLSL`), a painted curtain wall with 4 seeded bay styles: ribbon, full grid, deep punched and framed double bays. It has mullions, transoms, spandrels, painted sky-reflection glass, blinds and warm night rooms.
  - `officeDress()` adds rounded corner piers, floor ledges or vertical fins (by style), a bevelled crown with a lit reveal, a louvred plant screen and an optional spire. The photo facade sets Facade021A/022A/024A are no longer created.
  - Stadium facade (`facadeLayers`): a 2-step stone plinth inside the facade collision band (k 1.118–1.2), a projecting canopy at y 5.6–5.95 (k to 1.275) with a warm soffit strip and a teal nose line, and slab ledges at y 9.9 and 14.2. Gates, lift bridges, stair towers and door portals are skipped. The glazing gets 2.1 m mullions, slab transoms and a painted teal gradient (`glassMull`). Fins are removed within 4.4 m of a door portal.
  - Door portals (`buildPortals`, `doorSet`) sit at every `DOORS` entry: the same spot as the interior manager's marker, 1.6 u behind the trigger, facing the approach.
    - Each has bevelled stone jambs and head, a lit sign on the head (dressing atlas), a canopy with 3 downlights, tie rods and a teal nose, a double glass door with push bars, pull handles, transom and sidelights, lit-lobby glass, sconces, planters with clipped shrubs, and a 2-step granite threshold of 8 cm total.
    - The media center gets a clad entrance block in front of the stadium glass. The others get return walls and a roof cap.
    - The interior manager's placeholder slabs (`interior-doors` children) are hidden with `layers.disable(0)`. They and their triggers are untouched.
  - District:
    - Box office: rounded roof slab with a teal fascia, 4 service windows with counters, hoods, numbers and speakers, a lit TICKETS sign on posts, and the BOX OFFICE board on the side.
    - Kiosks: rounded roof cap, striped awnings, bevelled counters with light tops, menus on both sides, an A-frame chalkboard, pendants and a lit name sign.
    - Club store: rounded crown band, lit fascia, canopy with downlights, glass entrance doors, and 8 kit banners on brackets.
    - Corner piers and plinths (`dressBox`) on the ticket office, kiosks, store, VIP, parking and training buildings. The stadium gate has rounded columns and a beam with a soffit light.
  - Plaza: an inlaid compass medallion at (0, 82) and a cream border band at the lawn edge (shader only).
  - Night floods: the stylized haze cone from cinematics TODO 4 (rim-weighted, `pow(vL, 1.6)` from the lamp, near-lens fade).
- **Interiors (`interiors/index.js`):** every room is toonified on load (ground = spawn y, detail 0.5, ao 0.78). Opt out with `room.toon = false`, or tune with `room.toon = {...}`.
  - `media-center.js`: the inside of the entrance is now a proper door (walnut casing, vision panels, kick plates, a teal header strip, warm sconces and a mat).
- **stadium-interior.js:** the concourse is toonified after build (before the people and stools are added).

### Untouched
Collision, floors, stairs, lifts, `stadium-layout.js` (no edits), every trigger, door, seat and AREA position, the golf cart, and the ad text/canvas.
New solid-looking geometry is either inside existing footprints or inside the facade collision band, above head height (canopies at 4.95 m or higher), or flush (the thresholds are 8 cm).
The free-standing portals for the office, locker room and suites have no colliders, the same as the old door slabs. They are slim: 4.6 x 1.6 m.

### Requested assets (not downloaded)
- A stylized (painted, non-photo) CC0 tree/shrub set, such as a low-noise canopy with clustered leaf cards. The scanned island_tree / jacaranda GLBs are the remaining photoreal element in the cartoon set.
- A stylized CC0 bench, bin and street-lamp set (the current ones are photo-scanned).
- Optional: a CC0 hand-painted brush/grain texture (256 px tileable) to replace the procedural brush noise in `_toon.js`.

### INTEGRATOR TODO (movie pass, environment)
Nothing in main.js, index.html, render.js or cameras.js is required for the new look. The items are in order of value.
1. **tools/smoke.py: entered:false for media-center and suites is a test bug, not a game bug.** The interiors loop visits doors in the order office, locker-room, media-center, suites. For `locker-room` it `continue`s without exiting, so it can do the walk-out later. The player is still inside the locker room when the script teleports to (29, 49) and presses E. E then talks or uses the locker-room triggers and never reaches a door, so the media center and suites time out after 30 s. smoke2.py (which exits every room) and my harness enter both rooms every time. Fix: visit the locker room last.
   ```python
   DOORS = {'owner-office': (-14, 53), 'media-center': (29, 49), 'suites': (72, 9), 'locker-room': (5, 46)}
   ```
   Alternatively, keep the order and exit before the next door (`if __game.interiors.active: __game.interiors.exit()` plus a wait) everywhere except the last room.
2. **render.js, stylized grade (cameras TODO 3):** the world now relies on it for its final saturation and ink lines. Without the grade the cartoon set reads a little pale under AgX. With `outline` on, the painted building creases (piers, crowns, canopies) pick up the tinted ink line. No extra hook is needed.
3. **Optional, main.js:** the store door at (46, 72) and the box-office windows are visual only (not enterable). No trigger is wanted unless the user asks.

## Interiors + trees pass 2026-12-28: sophisticated stylized rooms, cartoon trees (environment artist)
User direction: "make cartoon style, but make all the buildings and facilities to be sophisticated". The previous pass did the exteriors; this one does the interiors and replaces the last photoreal elements (scanned trees, shrubs and street furniture). The art rules are in design/brief.md section 13.
Backup: `src_backup_pre_interiors_trees/` (the whole src folder). Shots: `shots/movie/interiors/{before,after}/` and `shots/movie/interiors/compare_*.jpg`.

### New shared modules
- **`src/interiors/_dress.js`: set-dresser kit.** `makeKit(THREE, group, o)` returns shared vertex-coloured materials: paint (matte), satin (lacquer, leather, fabric), metal (painted brass or steel), glass, glow (warm practicals), teal (club accent light) and shade (lit opal or fabric shades). It also has two canvas atlases: art (rugs, paintings, book spines; flagged `userData.toon` so their painted colours are kept) and lit (signage, emissive).
  - Everything is merged per material in `kit.flush()`, so a room's kit costs about 7 draws.
  - Builders, all in a local frame that faces +z: `sofa`, `armchair`, `chair`, `stool`, `coffeeTable`, `sideTable`, `execDesk`, `credenza`, `shelving` (lit shelves, book spines, objects), `plant` (fig, palm, snake, round), `rug` (painted; long runners are tiled seamlessly), `artwork` (framed painting with a picture light), `pendant` (drum, globe, cone, dome), `sconce`, `cove`, `counter`, `panelWall` (fluted boards, shadow gaps, lit cap) and `plate` (lit sign).
  - The kit adds no triggers and no colliders.
- **`src/interiors/_trees.js`: cartoon trees, shrubs and street furniture built in code.**
  - `treeGeometry(T, species, lod, seed)` builds 5 species plus a shrub: round (broadleaf), blossom (dusty rose), cone (scalloped conifer tiers), column (cypress or poplar) and palm (ringed curved trunk, continuous V-folded serrated frond ribbons, coconuts). Each has 2 LODs.
  - Canopy blob normals are blended 62 % toward the canopy ellipsoid, so the `_toon.js` key ramp shades the crown as one soft form. Vertex colours run from a cool navy-green underside to a warm sunlit crown, with jitter per blob.
  - `treeMaterial(T, U)` is one material for all species. It has a height-weighted wind sway, a leaf flutter on `aLeaf`, and a per-instance hue jitter from the instance position. It uses world.js `uTime` and `uWind`, and `uWind` is 0 under reduced motion.
  - `streetProps()` builds the bench (navy cast frames, oak slats), the bin (teal drum, gold band, navy lid), the street lamp (stone plinth, fluted navy pole, gold collars, lantern cage; glass = the shared `lampGlass`, lit at night), the wall lantern, the planter (stucco with a terracotta band) and the pot.

### What changed
- **Owner office** (`owner-office.js`): the scanned Poly Haven furniture is replaced by kit pieces on the same footprints. These are the desk, banker's lamp, desk plant, sofa, 2 armchairs, coffee table, credenza styling where the TV stood, the lit bookshelf (instanced books removed), 2 window plants, 2 drum pendants over the desk, and 4 upholstered meeting chairs.
  - New dressing: painted rugs (a navy medallion rug in the lounge, a cream lattice rug at the desk), a lounge ceiling coffer (walnut frame, oak slats, warm cove), and a walnut wainscot with a brass dado either side of the door.
  - Also new: sconces, a lit club-name sign over the door, a painting with a picture light over the bar cart, and a dome pendant over the coffee table.
  - Trophy cabinet: navy suede back, lit shelf edges, fluted walnut base, brass pulls.
  - Finishes are never black: ink navy replaces black, the leather is cognac, and the bronze is painted, not near black.
  - The kit practicals follow the room's time of day (`applyTOD`).
- **Office NPC fix:**
  - The fix is in `_life.js`. It reads a new `room.lifeAvoid` list of world boxes. People never spawn in, path through or stop in those boxes.
  - The office sets one box from x 1.9 to the east wall and from the glass to z -0.3 (local). That box is the window camera's sight line.
  - Measured with the scratch harness: 3 room loads x 60 samples x every NPC.
- **VIP suites** (`suites.js`): the scanned sofa, coffee table, lounge chair, ottoman, TV, bar chair, ceiling lamp and corridor plants are replaced by kit pieces on the same colliders. There is one kit per open suite inside its detail group, so the existing cull hides it with the suite.
  - Per-finish palettes: oak / sand, stone / sage, club teal / gold, navy / gold.
  - New dressing: rugs, a tufted ottoman, a globe or dome pendant, a credenza vase with stems, art on the corridor-side wall, sconces at the TV, an oak slatted ceiling raft and a fluted counter front.
  - Corridor: a seamless runner rug, oak beams with warm under-strips between the downlights, 4 sconces between the paintings and 2 plants.
- **Locker room + tunnel** (`locker-room.js`): segmented navy leather bench cushions with teal piping. The cushion top is .72; the SIT seat height stays .68.
  - Walls: a navy locker crown fascia with a gold reveal over both runs, fluted navy panelling behind the tactics board, oak slat panelling with a lit cap behind the physio corner, and acoustic felt panels on the east wall.
  - Ceiling: a round coffer ring with a warm reveal over the crest carpet.
  - Tunnel: a rubber runner with teal edge lines and 3 lit club-stripe panels above the handrail.
- **Media center** (`media-center.js`):
  - Finishes are never black: a painted navy ceiling deck, charcoal-navy metal, navy-blue upholstery.
  - Walls: 3 framed paintings with picture lights over the camera riser, sconces either side of the live TV, a felt band on the east wall, and oak fluted panels either side of the booth glass.
  - Room: plants at the stage corners (outside the walkable line), and a centre-aisle runner rug on the camera line.
  - Booth: a fluted oak desk front, oak frames round the felt panels, sconces, a desk plant and a warm under-desk strip.
- **Concourse concessions** (`stadium-interior.js`): fluted counter fronts in a deeper brand tone, an oak lip under the stainless top, and a projecting brand canopy with a cream nose and a warm soffit strip over each counter.
  - Also: a muted inlaid queue mat (cream border), brass pendant shades, ink-navy toe kicks and lintels (they were near black), and warm glazed back-wall tiles.
  - The counter solids and queue rails are unchanged.
- **Trees and street furniture** (`world.js` `buildVegetation`, `buildProps`):
  - All scanned trees (island_tree_01-03, jacaranda) are replaced by the code-built species. The previous random sequence is replayed, so every tree and tree pit keeps its exact position. The legacy palm colliders in main.js are untouched.
  - Species mix: plaza ring and avenues are round 42 %, palm 30 %, column 16 %, blossom 12 %. The boulevards are round 50 %, cone 30 %, blossom 20 %. The far street is cone 50 %, column 25 %, round 25 %.
  - Draw cost: one InstancedMesh per species and LOD, near radius 62 u with up to 18 near trees on High (12 on Medium, 6 on Low). Trees cast shadows.
  - Benches, bins, street lamps (near LOD), wall lanterns, pots and planters are code-built. Pots and planters use cartoon shrubs that sway with the trees.
  - World no longer loads island_tree_01-03, jacaranda_tree, street_lamp_01/02, modular_street_seating, metal_trash_can, potted_plant_01 or planter_box_01. The office and suites no longer load their scanned furniture (the locker-room chalkboard, the media-center projector screen and Camera_01 stay). Hydrants, manholes and road barriers stay (toonified, small).

### Untouched
- Every trigger, seat, collider, camera, bound, exit and NPC spot, and all walkable layouts. Dressing sits on existing collider footprints, in the 0.35 u wall bands outside the bounds, overhead, or flush with the floor (rugs are 3 cm).
- The golf cart, the no-sun default, gameplay, text, economy and the ad canvases.
- main.js, render.js, cameras.js, characters.js and index.html.

### Requested assets (not downloaded)
- Optional: a CC0 hand-painted foliage/brush texture (256 px tileable) to add leaf-cluster breakup inside the tree canopies and on the interior fabrics.
- Optional: a stylized CC0 hydrant/barrier set (these two scans are the last photo-scanned street props, small on screen).

### Verification (2026-12-28)
- Perf, High, DPR 2, GPU-bound, 20 matched poses: mean fps 58.5 before, 60.4 after. Worst pose is suites counter at 60.0 -> 56.4 (-6%). Plaza and street poses gain 3-11% fps with 1.35M -> 1.06M tris on plaza_trees_a. Calls range from -28 to +49 per pose (concourse_b 381 -> 430).
- Office NPC in the window camera: 17/360 samples before, 0/360 after (room.lifeAvoid).
- smoke.py PASS: 4/4 rooms, 0 console errors and 0 warnings. smoke2.py passed 3 of 5 runs with 0 errors. The other 2 runs timed out at a door because the KeyE press was ignored. The baseline build shows the same flake, so it is a pre-existing test issue. TODO for integrator: tools/smoke2.py should retry E or call interiors.enter directly.
- Known: tree shadows do not sway (no customDepthMaterial); the post-process ink draws faint crease lines between canopy blobs.

## Architecture pass 2026-12-28: structure for the venue and the buildings, cute toy treatment (environment artist)
User direction: "make sure better and sophisticated structure now in the buildings and inside the venue". Mid-pass, the coordinator relayed two more user orders. The outlines are gone (render.js), so no ink lines get added. The style moves to a cuter, toy-like world, kept original. The rules are in design/brief.md section 14 (new, updates section 13).
- Backup: `src_backup_pre_architecture/` (the whole src folder plus the previous environment-notes.md).
- Shots: `shots/movie/arch/{before,after}/` (matched poses, capture seed 7, High, 1440x900, tiers 3, TOD nosun; `bowl_night` = night) and `shots/movie/arch/compare_*.jpg`. Tier-0 checks are in `shots/movie/arch/{before,after}_tier0/` (`compare_5_tier0.jpg`).

### What changed
- **Roof (world.js `buildArch`, all in `world-roof`, so it rides with the tier offset):**
  - 50 primary cantilever trusses (52 minus the south-gap pair, kept clear of the broadcast gantry and intro crane). Each has cream chords (top under the skin; the bottom deepens from 0.3 m at the tip to 2.4 m at the facade bearing), gold verticals and alternating diagonals, and a rounded bearing knuckle on a new compression ring beam over the facade line.
  - Purlin rings at k .25/.49/.73/.97.
  - A translucent skylight band (painted polycarbonate, panel joints, soft day glow; inner ring k .14 to .5).
  - A chunky bevelled fascia with a gutter upstand, a teal underside line and an LED ribbon on its face.
  - A floodlight gantry: catwalk plus toe board under the fascia and 81 instanced lamp heads (lenses use `M.flood`, so they bloom at night with the existing flood switch).
  - Tension masts on the roof crown with stays to the inner edge and back span, gold finials and waving flags.
  - A back-span crown band (the facade's top layer) with porthole roundels and gold and teal lines.
  - The old 1.4 m plate beams are removed (replaced by the trusses); the top rafters stay.
- **Facade (exterior):**
  - 21 coral structural ribs with cream inlays, leaning from the ground (inside the facade collision band k 1.13–1.19) up into the crown, with cream plinth shoes. They skip the gates, lift bridges, door portals, corner stair towers and the south gap.
  - Fins within 1.3 m of a rib are hidden.
  - Pennant bunting (instanced, sways) under the canopy nose at y 4.8–5.5, above head and follow-camera height, skipped at gates and bridges.
- **Stands:**
  - A glazed hospitality band over the lower-tier deck: painted suite glazing (`CURTAIN_GLSL` full grid) from 10.0 to 13.1, a bevelled soffit ledge and an LED ribbon at 13.6–14.3. Everything is flush: the deck stays walkable.
  - A second suite band rides with the roof (18.2–20.9 relative), so it shows above the highest built tier at every tier count.
  - Press box on the north halfway line under the scoreboard: navy frame, raked glazing, a desk line with 14 warm lamps.
  - Upper tiers 2 and 3 get bevelled fascias with animated LED ribbons. Tier 1 keeps the ad canvas ribbon untouched.
  - Front vomitory mouths get teal headers, cream jambs and LED strips; the existing aisle handrails stay.
  - Two corner video screens (SW and SE) hang from the roof, showing animated club graphics with no text.
  - Waving corner flags.
  - The LED ribbons and screens are one ShaderMaterial each (`ledMaterial`): chevrons, colour waves and dot marquees in teal, gold, coral, sky and mint on navy. Night is brighter (bloom). Under reduced motion they are frozen.
- **Pitch level:**
  - Dugouts: bevelled curved teal canopy shells with cream ribs, a navy back wall, a gold header, and 9 coral/teal bucket seats each. The footprint is the same 7 x 2.2 m.
  - Players' tunnel: the old half-tube was rotated below the ground (never visible). It is replaced by a ribbed telescopic teal canopy behind the ad-board line (z 26.3 to 32, x within 2.5 of the centreline). The canopy has a framed cream and gold portal, a navy header with an LED strip, a lit ceiling strip, wall washers and a runner. It stays clear of `tunnel-walkout` (-2, 1.6, 25.5) and the intro end pose (-2, 1.7, 23.4).
- **Concourse (stadium-interior.js):**
  - Flared cream capitals, teal bases (inside the 0.34 collider) and gold rings on the columns.
  - Downstand beams from each column head to the facade under the upper concourse slab. The bottom is at 3.95, 0.30 under `MEZZ_UNDER`, matching the camera clamp.
  - A continuous lit bulkhead along the k .74 light line.
  - Radial floor expansion joints every 4.5 m, and a cream inlay band with a teal walking stripe.
  - Lit wall-mounted section panels with gold arrows either side of each front vomitory.
- **Office towers (world.js `building`, ring 1 with podiums, 20 lots):**
  - The podium street face is cut (`walls(..., {cut})`) for a glazed lobby: stone floor with joints, lit ceiling coves, 3 globe pendants, a coloured back wall with a lit logo plate, an oak reception desk with a stone top and kick light, 2 lift doors with bronze frames, planters with round bushes and 2 stools.
  - The lobby has see-through glass (`M.lobbyGlass`, the one new draw), navy mullions, a transom, a double door with push bars, and a bevelled cantilever canopy with a gold nose and 4 downlights.
  - Massing: the tower is set back 1.2–2.8 m from the podium (a podium roof terrace with a timber deck, glass rail, planters and striped umbrellas). Towers over 40 m have a 60 % chance of a second setback at 55–70 % height, with its own cornice and terrace.
  - Variety comes from a per-building RNG (`rngf(seed)`), separate from the lot RNG, so the lot sequence and every footprint are unchanged.
- **Cute toy treatment (brief section 14):**
  - Brighter STUCCO and OFFICE_PAL palettes (same array lengths, same RNG draws) and warmer facade fins.
  - `toonify` gets `sat` (1.14) and `gloss` (0.14, a soft toy-plastic highlight). The pitch opts out (`sat: 1, gloss: 0`).
- `world` now exposes `offices` (lot list) for tests and shot planning.

### Untouched
- Walkable floors, floor heights, collision, `stadium-layout.js` (no edits), stairs, lifts, escalators, seats, triggers, doors, NPC spots and cameras.js. The new solids are overhead, flush, inside existing solids, or inside the facade band; none are added to `layout` (no physics or camera-collider change).
- Camera paths, checked by render (tier 0 and tier 3): the broadcast gantry (0, 22, 37), both behind-goal cameras, the intro keys (-12, 42, 5), (-7, 4.5, 21) and (-2, 1.7, 23.4), crowd-north and tunnel-walkout all frame the same, with no new geometry near the lens. The white slab under the (-12, 42, 5) key is the legacy retractable roof panel, the same as before.
- Ad text and canvases, the golf cart, the no-sun default, gameplay, text and economy. The people files belong to the other agent; no NPC spots need moving.

### Budgets / verification (2026-12-28)
- **Perf, High, 1440x900:** 14 matched poses (the shot list). Before = the current src with only my 3 files reverted, because other agents changed characters/render/people during this pass. Both builds ran in one browser, interleaved pose by pose; each figure is the best of 3x20-frame batches over 3 rounds, GPU-synced (readPixels).
  - Mean **65.8 -> 61.4 fps (-6.7 %)**.
  - The per-pose spread is -17 % (roof_under) to +16 % (vomitory). Another agent's Chromium shared the GPU, so per-pose noise is about +-15 % and only the mean is meaningful.
  - Draw calls (all passes) range from -52 to +45 per pose. Triangles (all passes) rise +0.26M to +0.63M per pose, about +0.1M real (shadow cascades and GTAO count everything again).
  - Kept cheap: plain-box truss chords, open 6-sided webs that cast no shadow, seg-1 bevels on small parts, and merged batches. All static ribbons share one draw; roof truss, ledge and screen frames share one.
  - New draws: roof-truss, roof-webs, roof-cables, roof-ribbon, roof-skylight, roof-flags, suite-band-upper, gantry lamps and lenses (2 instanced), corner-screens, arch-ribbons, corner-flags, bunting (instanced), upper-ribbon x3 and lobbyGlass.
- smoke.py PASS: 4/4 rooms, full match to the report, 0 errors, 0 warnings. High walk 68.1 fps, drone 74.6, match 69.7.
- smoke2.py: run 1 entered 4/4 rooms with 1 REQFAIL (a connection reset on the test's own in-process server for a texture). Run 2 entered 4/4 rooms, then hit the known door-E flake in the tier loop. Run 3 PASS, with 0 errors and 0 warnings.
- Reduced motion: flags and pennants use `uWind` (0 under reduced motion), and the LED material freezes its clock (`uRM`).

### Requested assets (not downloaded)
- Optional: a CC0 stylized (toy) stadium seat model to replace the procedural seat card. It would add a rounded shell and visible armrests at close range.
- Optional: a CC0 painted LED-panel pixel mask (64 px tileable) for the ribbons and corner screens (the dot matrix is procedural now).

### INTEGRATOR TODO (architecture pass)
1. Nothing in main.js, cameras.js, render.js or index.html is required.
2. Optional: `tools/smoke2.py` tier loop (line 70). Press E twice or call `__game.interiors.enter('owner-office')` to remove the door-E flake.
3. Optional (pre-existing, not touched): the legacy retractable roof panels (`refs.roofPanels`) are the flat white slabs seen from the intro key (-12, 42, 5). The game drives them, so I left them as they are.
