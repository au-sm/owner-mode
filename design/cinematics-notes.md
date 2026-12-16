# Cinematics notes (Phase 4, game-cinematics-director)

Files: `src/cameras.js` (module), `video/shots/trailer.json`, `video/shots/flyover.json`, `video/shots/highlights.json` (example output of the generator). Test renders: `shots/cameras/`.
Camera language follows design/brief.md section 6. Focal lengths are full frame, vFOV = 2·atan(12/f). Everything runs on the dt and t that main.js passes in, so it is deterministic under `__capture.step`. Under `prefers-reduced-motion` there is no shake, no wipe (hard cuts), no intro crane, no blends and no DOF.

## Rigs (via `override(c, ctx)`)

| Mode | What it does |
|---|---|
| follow (walk) | 28 mm, 6.5 u back, 2.6 up, 0.6 right shoulder. Critically damped springs: position 0.12 s, look 0.08 s, azimuth 0.2 s, FOV 0.35 s. Sprint (speed > 8) moves to 24 mm. Look-ahead is speed × 0.12 |
| follow (drive) | 24 mm, 9 u back (cart 7.5), 3.2 up. Look-ahead is speed × 0.45 (clamped −3..9). Speed FOV kick is up to +6° at max speed |
| collision | Building AABBs come from scene meshes (≥1.2 × 2.2 × 1.2, ≤70 u), stored in a 16 u grid. Rebuilt at 1.5 s, at 10 s, and after interior exit. The stadium bowl uses the game's superellipse band. The boom pulls in at once and lets out on a 0.45 s spring. Force an object in or out with `userData.camCollide = true/false` |
| intro | Crane from the aerial view onto the follow pose over the game's 4.5 s intro, so the hand-off to follow is seamless |
| drone | The legacy orbit, at 35 mm |
| interior | Uses the interior manager's rig. Exception: using the media-center `podium` trigger holds `podium-close` (85 mm, f/2.8) for up to 8 s, or until the player moves |
| transitions | 1.1 s eased blend from drone/interior back to follow. Teleports over 40 u snap |

## Live director (bus events only; never writes match state)
- Main: halfway gantry (0, 22, 37). Frames the ball plus the 4 nearest players. Pan spring 0.5 s. Zoom 50–135 mm fitted to the group spread. During attacks it leads 4 u toward goal.
- Quiet open play: after 6.5 s on main it cuts to tight (200 mm, same gantry) on the ball carrier for 2.4 s.
- Kickoff opener by `kickoff.from`: `locker-room` gives a pitch-level walk-out dolly (24 mm); `owner-office` uses the office window cam; `suites` uses the balcony cam (both are cached from the last room visit); otherwise an establishing crane runs under the roof to the gantry.
- Goal: hold 0.6 s, then a 12-frame teal/gold wipe with no text. Replay A is behind the scoring goal (35 mm, 0.5×). Replay B is tight (200 mm, 0.25×, f/2.8). Then a wipe to the player cam (85 mm touchline, 1.6 u high, scorer), then the crowd reaction (85 mm, north stand), then main.
- If the next scripted attack starts sooner, the package shrinks. With 3.2–7.2 s free it plays a short wide replay and defers the tight one. With less than 3.2 s it defers the whole package. A deferred replay keeps its own copy of the frames. It plays in the next quiet window of 6.6 s or more, or at full time.
- A new attack during a package interrupts it, with a wipe back to main.
- Replay buffer: 8 s at 30 Hz. It records the ball and the 22 match players (position, rotation, legacy limb swing), plus anything passed to `registerReplayTarget(obj)`. Replay poses are applied in `engine.onBeforeRender` and restored at the start of the next tick. Gameplay, the characters module's update and the minimap logic never see them.
- Full time: if a replay was deferred, it plays now. Otherwise a win gives player cam + crowd, and anything else gives a crowd shot.
- Match log: kickoff, goals (team, minute, seconds after kickoff), full time and end are kept in `cameras.matchLog`. When the match ends the log is also saved to `localStorage['om.cams.lastMatchLog']`.

## Photo mode (new, keyboard only, no new UI text)
K toggles photo mode. Esc also leaves it. Drag to orbit. The wheel dollies; Shift+wheel or `-` / `=` changes the focal length (16–300 mm). `[` and `]` change the f-stop (f/1.4–22). Click to lock focus on what is under the cursor. The HUD is hidden with an injected `body.om-photo` style. The game keeps running and WASD still moves the player. Disabled during capture.

## Overlay pass
A ShaderPass is appended to `engine.composer` only while it is needed (letterbox, dip to black, replay wipe). It is re-added when the composer is rebuilt, so it shows up in capture PNGs and accumulation. Low tier has no composer, so wipes become cuts and there is no letterbox there.

## DOF
Per shot: focal length mm, f-stop, and an optional focus distance (default is the distance to the look point). The aperture follows a thin-lens CoC with 1 u = 0.75 m, and the engine's 20/focus scaling is undone. High tier: DOF only in replays, player and crowd cams, photo mode and capture shots. Cinematic tier: always on (gameplay uses f/8). DOF state goes back to the engine defaults as soon as another rig (capture bookmark or path) owns the camera.

## Capture shot types (`cam:{type:'module', name}`)
| name | fields |
|---|---|
| `spline` | `keys:[{t 0..1, pos, look, mm, fstop, focus?, roll?}]`, `ease` (`inout` `sine` `smooth` `linear` `in` `out`). Position and look use centripetal CatmullRom. mm, fstop, focus and roll use scalar CatmullRom. Key times map through a monotone cubic, so velocity stays smooth through the keys |
| `track` | `target` (`player` `ball` `cart` `traffic:N` `person:N` `match:N`), `from/to:{offset, look}` in the target's local frame (−z forward), `mm`, `fstop` |
| `room` | `room` (interior id), `view` (room camera name), `push`, `rise`, `mm`, `mmEnd`, `fstop`, or `path:'walkout'` to fly the room's own spline (locker-room). Holds black until the room is loaded, then fades in over 0.5 s |
| `orbit` | `center radius radiusEnd height heightEnd start sweep(deg) mm mmEnd fstop ease` |
| `crowd` | crowd-reaction cam |
| `director` | leaves the live director in charge (match blocks) |
| any key of `cameras.bookmarks` | static pose |

Per-shot extras: `letterbox` (aspect, e.g. 2.39), `fadeIn`, `fadeOut` (s), `cam.shake` (deg, handheld), and `cam.actions:[{at, do:'playMatch', from}]`, fired once at a fixed tShot. Bookmarks added: main-gantry, tight-gantry, behind-goal-east/west, player-cam, crowd-north, tunnel-walkout, office-window, suite-balcony, tunnel-locker, press-podium, plaza-tele, concessions-street, stadium-approach.

## Shot lists
- `trailer.json`, 72.6 s: golden crane, plaza 135 mm, concessions steadicam, ring-road car track, dusk orbit with the lights coming on, stadium approach 85 mm, suite balcony, owner's office window at night, locker-room walk-out (`playMatch from:'locker-room'`), 20 s night match on the director (goals and replays), crowd, media-center podium, night pull-back.
  - Goal timing depends on the seed and on how much every module draws from `Math.random`.
  - Before rendering, do a dry run at Low with no grabs. Check that `__cams.matchLog.goals` has a goal with t < ~17 s, ideally a home goal (tm 0). If not, try the next seed.
  - Seed 5 gave home goals at 9.4 s and 18.5 s on the build of 2026-12-13; re-check after any module change.
- `flyover.json`, 40 s: district flyover, golden to dusk to night.
- Highlights: `__cams.buildHighlights(log?, {seed})` returns a shot list.
  - It needs a log made in capture mode with the same seed. Otherwise it keeps the whole match.
  - Steps: (1) Dry-run the match in capture with the seed: `playMatch` plus a `director` shot that runs to `matchEnd`. (2) Call `__cams.buildHighlights(null, {seed})`. (3) Reload with the same seed and render.
  - Shots marked `"record": false` must be stepped but not written. **/game-capture-video needs to honour this flag.** If it doesn't, those stretches are simply included.

## Hooks for the integrator and other owners
- No edits are needed in main.js or index.html. The module uses the existing `override`, `onEvent`, `update` and `shot` hooks, `engine.onBeforeRender` and `engine.composer`.
- characters.js: `ctx.cameras.replay` gives `{active, rate, sourceTime}`. During replays, scale mixer time by `rate` so limbs move in slow motion. Skinned stand-ins that are not children of the legacy player groups need `ctx.cameras.registerReplayTarget(obj)`.
- locker-room.js checks for `ctx.cameras.lockerWalkout`. It is intentionally not exported, so the room's own walk-out (actors and camera) runs. The kickoff opener then continues the walk-out at pitch level.
- world.js: the flood cones (`world-flood-cone`, additive) surround the main gantry and the behind-goal cameras, so broadcast shots get a large haze/glare blob. Please fade cone opacity by camera distance or when the camera is inside the cone. A thin dark beam crossed the gantry view in one build; it was gone in the next.
- `/game-capture-video`: honour `record:false`; use `letterbox` from the shot (it is rendered in-frame); the seed caveat above applies.

## Measurements
See the final report for fps and still paths.
