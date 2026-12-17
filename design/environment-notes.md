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
