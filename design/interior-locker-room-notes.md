# Locker room + tunnel (game-interior-locker-room)

Module: `src/interiors/locker-room.js` (replaces the stub; same `load(ctx)` contract). Room group at world (0, -40, 40), no window view.

## Layout (local units, 1 m = 1.35 u)
- Locker room x -10..10, z -7..7, ceiling 4.6. 24 oak lockers (12 west wall, 12 south wall), each with a navy back panel, top cabinet, teal LED, rail, hanger, boots, a canvas nameplate (number, name, position, captain C, gold star for signed stars) and a draped home shirt showing name and number on the back. GK shirts use the GK kit.
- Benches in front of both locker rows (oak on steel, teal under-glow), folded towels; crest carpet in the centre; physio table + taping trolley; glass-front drinks fridge; kit hamper; wall clock; club-name sign over the tunnel door.
- Tactics board: Poly Haven `standing_chalkboard_01` scaled 1.9, board face re-UV'd and chalked with the formation from `refs.squads[0][i].userData.home` (renders "4-4-2" from the game's FORM).
- Showers through the east doorway: Marble012 walls, Tiles074 floor, 4 steel shower columns, glass partitions, drain channel, bench, hooks.
- Tunnel 33 u north from the door: Concrete034 walls, Concrete049 terrazzo floor, exposed beams, downlights, gold LED coves, steel handrail, backlit crest wall, concrete portal; pitch backdrop (canvas, floodlit night stands) with light shafts and a floodlight SpotLight spilling in.

## Data shown (display only)
- Kit colours read from the live squad meshes (torso and shorts of `refs.squads[0]`), with the brief colours as fallback.
- The game stores 11 positioned slots but no player names. Names come from a built-in list of common surnames, shuffled deterministically by club name, so the same club gets the same names every visit. Numbers: XI by line (GK 1, DF 2/5/4/3, MF 7/6/8/11, FW 9/10), subs 12-24 (13 and 23 GK). `room.squad` exposes this for other modules.

## Interaction
- Tactics board "Team talk and kick off", tunnel door "Lead the team out", tunnel mouth "Walk out onto the pitch": all run the walk-out pre-roll, then `ctx.playMatch({from:'locker-room'})` (kickoff then carries `from:'locker-room'`).
- Physio table "Squad and training" -> `ctx.openPanel('training')`. No economy changes.
- Walk-out pre-roll (3.6 s; reduced motion 1.1 s with two cuts, no handheld): camera path starts at the locker room side of the tunnel door (`room.walkout.keys`, also `cameras['walkout-start'|'walkout-end']`), dollies to the mouth, exposure ramps x1.25, standing players walk into the tunnel. If cameras.js exports `lockerWalkout({path, duration, actors, done})` it takes over and must call `done()`.
- For game-cinematics-director: room cameras `lockers-wide`, `lockers-35`, `tactics`, `physio`, `showers`, `tunnel`, `walkout-start`, `walkout-end` (world space). cameras.js `hl-locker-tunnel` uses `tunnel`.

## Characters
Uses `ctx.characters.spawn('home'|'home-gk', {number, name, pose:'sit'|'idle', seed})`; rigs face -z, so the module adds pi to yaw; sitting rigs raised 0.1 u to sit on the 0.64 u bench. Walk-out uses `userData.setSpeed(3.4)`. Count per tier: low 2, medium 3, high 4, cinematic 10 (about 18K tris per rig). Removing the rig from the group on dispose lets characters.js free it after 2 s.

## Lighting
Hemisphere fill + PMREM env map baked from a simplified emissive light rig (envIntensity .45, exposure 1.0). High: 3 ceiling RectAreaLights + tunnel-mouth RectAreaLight; Cinematic adds 2 locker-row wash RectAreaLights and 5 tunnel downlights. Medium/Low: point lights instead. Key SpotLight with shadows over the benches (Medium+, 1024; Cinematic 2048), floodlight spill shadows Cinematic only. Contact shadows are baked-looking gradient decals along wall bases, locker fronts and under furniture (plus GTAO on High+).

## Measurements (Playwright Chromium, GPU flags, 1440x900, golden roam, other agents' Chromium sessions running at the same time)
- Room geometry: 37 meshes (draws), 19.6K tris, without characters. High with 4 players: 59 meshes, 92.5K tris (the rigs take it over the 80K room budget; drop High to 3 rigs if QA wants it strict).
- engine.info (all passes: main + shadow + GTAO): High 129-191 calls / 194K-395K tris; Medium (pre-character) 50-65 calls; Low (pre-character) 19-34 calls.
- fps High: 57-91 (lockers-wide 57, lockers-35 81, tactics 91, tunnel 84) with adaptive PR at 0.7-0.8. Medium 84-100, Low 60 (vsync) without characters.
- Walk-out: E at the tunnel door -> pre-roll -> match live, interior disposed (verified `live=true`, `interior=false`). No page errors. Console noise: favicon 404, and occasional ERR_CONNECTION_RESET on textures under parallel load from the single python http.server.

## Shots (shots/interiors/locker-room/)
high_lockers-wide, high_lockers-35, high_tactics, high_tunnel (the 4 stills), plus high_showers, high_physio, high_walkout_mid, high_gameplay_spawn.

## Known issues / requests
- Tiles074 is a black/beige checker; a plain light porcelain or rubber floor set would read more like a modern dressing room. Request (not downloaded): ambientCG Tiles101 or Rubber004, CC0.
- Concrete034 tunnel walls show plaster-like swirls in the normal map; a board-formed concrete set (ambientCG Concrete042A, CC0) would suit better.
- Physio table, fridge and towels are procedural boxes; a scanned massage table or towel model would lift close-ups.
- The pitch at the tunnel end is a canvas backdrop, not the real stadium.
- Stadium noise bed: filtered noise to `refs.audioMaster()`, muffled in the room, louder and brighter toward the mouth; only starts if the game's AudioContext exists (sound on). audio.js also runs a locker-room room tone; the two mix without conflict.
