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

## Movie pass (2026-12-28, user: "like a real movie", "moving and directions more smooth")
Only `src/cameras.js` changed. Backup: `src_backup_pre_movie/cameras.js`. Stills: `shots/movie/cameras/{before,after}/`, shot types in `shots/movie/cameras/after/types/`.

Follow cam (rewritten)
- Pivot spring: horizontal 0.15 s (drive 0.08 s), vertical 0.30 s (drive 0.20 s), so jumps, stairs and kerbs do not bob the frame. The boom hangs rigidly off the smoothed pivot, so turns swing the camera on an arc around the owner.
- Separate springs for azimuth (walk 0.50 s, drive 0.45 s; mouse drag 0.07 s, easing back to soft over 0.6 s after release), pitch (0.20 s, drag 0.06 s), look (0.12 s horizontal, 0.16 s vertical), FOV (0.45 s).
- Look-ahead uses the measured, smoothed velocity (0.35 s walk, 0.30 s drive): x0.14 walk (max 2.2 u), x0.42 drive (max 9 u). When walking or reversing toward the lens, only 30% of the lead is kept, so pressing S no longer swings the view.
- FOV: walk 28 mm, easing to 24 mm between 8.5 and 13.5 u/s; drive 24 mm plus up to 6 deg at top speed (curve ^1.3).
- Every spring is sub-stepped at 1/90 s or less, so low fps follows the same curve.
- Collision: a hard ray (r 0.4) clamps, and a soft ray (r 0.8) starts the pull-in early (0.10 s spring). Release waits 0.35 s, then runs on a 0.6 s spring.
- Foliage is no longer a collider: alpha-tested materials or names matching tree/palm/shrub/plant/grass/leaf/hedge are skipped. The plaza olive-tree canopy AABB (10 x 7.4 x 10 u) used to collapse the drive cam onto the cart roof. Before/after: `drive_fast.png`, `drive_turn.png`.
- Handheld micro-sway: at most 0.1 deg; walk 0.05 deg, rising with speed; drive 0.035 deg. It runs on sim time (deterministic) and is off under reduced motion.
- Mouse-drag inertia and the recenter delay need main.js; see TODO 1.

Movie language
- Letterbox 2.39:1, eased on a 0.45 s spring. It comes in for the game intro, the match intro and openers, every replay angle, the player cam, the crowd cam and the press-podium hold, and goes out for follow, drone, interiors, main, tight and lowTrack. It is drawn in-frame (overlay pass), so it sits under the HUD. Low tier has no composer, so there is no letterbox there. Reduced motion snaps it.
- Match intro (`matchIntro`, default kickoff): night aerial over the district, then over the open roof, a top-down view of the pitch, down to pitch level at the tunnel mouth, then an eased 1.4 s crane into the gantry.
  - Duration = time to the first scripted attack minus 0.7 s, clamped to 2.4–7.5 s. If less than 3.1 s is free, the old 3 s establish runs instead.
  - An attack during the intro blends to main in 0.9 s. Any key or click skips it (0.8 s blend). Room openers (walkout, window, suite) are unchanged but now blend out (1.0 s).
- Broadcast: main pans are unchanged (0.5 s). Main adds a slow operator push-in of up to 5% while play stays on it.
  - Quiet-play cutaways alternate between tight 200 mm (2.4 s) and the new `lowTrack`: a pitch-level dolly on the near touchline (z 24.4, y 1.1) that trucks with the ball on a 0.9 s spring and pushes 35 to 42 mm over 3.4 s.
- Goal replay, 3 angles when at least 8 s is free after the 0.6 s hold:
  - Behind the goal at 0.5x, pushing in from 35 to 45 mm.
  - New `replayLow`: reverse angle at pitch level from the far touchline, 50 mm f/2, 0.35x, trucking with the play.
  - Tight 200 mm f/2.8 at 0.25x.
  - With less room it falls back to the old 2-angle or deferred package. The teal/gold wipe is unchanged.
- Rack focus: a new shot starts focused at `rackFrom` x the subject distance, then pulls focus onto the subject on a critically damped spring. This drives the existing `engine.setDOF` and BokehPass, so it works on High (cut-scene DOF) and Cinematic.
  - Player cam: 2.2x, 0.4 s, measured 17.0 -> 9.3 u.
  - replayTight: 0.7x, 0.35 s.
  - replayLow: 0.45x, 0.3 s.
  - Other shots ease from the previous focus.
- Player cam has a 0.08 deg handheld drift.
- Test hook: `__cams.debug` returns simT, box, focus, coll, hit, az, drag and seg. `__cams.segHit(a, b, r)` is also exposed.

## INTEGRATOR TODO (movie pass)

### 1. main.js: mouse-drag inertia + delayed auto-recenter (cameras.js cannot write camYaw without desyncing WASD)
Replace the 3 CONTROLS drag lines (334-336):
```js
let camYawVel=0,lastDragT=-9,dragHist=[];const ss01=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
addEventListener('pointerdown',e=>{if(e.target.tagName==='CANVAS'&&!open()&&e.button===0){mdrag={x:e.clientX,y:e.clientY};camYawVel=0;dragHist=[]}});
addEventListener('pointermove',e=>{if(!mdrag)return;const d=-(e.clientX-mdrag.x)*.006;camYaw+=d;camPitch=clamp(camPitch+(e.clientY-mdrag.y)*.005,-.35,1.1);mdrag.x=e.clientX;mdrag.y=e.clientY;const n=performance.now();dragHist.push([n,d]);while(dragHist.length&&n-dragHist[0][0]>90)dragHist.shift()});
['pointerup','pointercancel','blur'].forEach(t=>addEventListener(t,()=>{if(mdrag){const n=performance.now(),h=dragHist.filter(q=>n-q[0]<90);camYawVel=reduce||h.length<2?0:clamp(h.reduce((a,q)=>a+q[1],0)/Math.max(.016,(n-h[0][0])/1000),-6,6);lastDragT=clock.now()/1000}mdrag=null}));
```
In `tick()`, right after `let busy=...` line:
```js
 if(!mdrag&&camYawVel){camYaw+=camYawVel*dt;camYawVel*=Math.exp(-dt/.16);if(Math.abs(camYawVel)<.02)camYawVel=0}   // fling coasts ~0.16 s
 const rc=ss01((t-lastDragT-.8)/.7);   // no auto-recenter for 0.8 s after a drag, then eases back in over 0.7 s
```
Then make the recenter rates dt-exact and gated by `rc`:
- driving: `camYaw+=e*(1-Math.exp(-dt*(Math.abs(spd)>1?2.2:.4)*rc));camPitch-=camPitch*(1-Math.exp(-dt*(Math.abs(spd)>1?1.5:.3)*rc))`
- walking: `camYaw+=e*(1-Math.exp(-dt*(f>0?1.6:.5)*rc))`
(`reduce` is declared later in the file; move `const reduce=matchMedia(...)` above the CONTROLS block or read `matchMedia` inline.)

### 2. index.html: make the game-intro CSS bars match the 2.39:1 in-frame letterbox
`body.cine::before,body.cine::after{height:max(0px,calc((100vh - 100vw / 2.39) / 2))}` (was 11vh). Transition `.7s` -> `.6s cubic-bezier(.45,0,.2,1)`.

### 3. render.js: stylized animated-film grade (ORIGINAL CARTOON direction, replaces the photoreal grain/CA/teal plan)
Clean, bright and gently warm. Soft bloom and a light vignette. No grain and no chromatic aberration. Optional thin tinted outline from depth and normals (High/Cinematic), plus soft atmospheric depth fog.

Tier settings (`TIER_SETTINGS`):
```js
low:       { ..., vignette: 0,   grain: 0, ca: 0, outline: 0 },
medium:    { ..., bloom: { strength: .30, radius: .65 }, vignette: .10, grain: 0, ca: 0, outline: 0 },
high:      { ..., bloom: { strength: .38, radius: .72 }, vignette: .12, grain: 0, ca: 0, outline: .85 },
cinematic: { ..., bloom: { strength: .42, radius: .75 }, vignette: .14, grain: 0, ca: 0, outline: 1 },
```
Bloom threshold 0.85 (soft glow on bright paint/LEDs, not only emissives). Tone mapping: `THREE.NeutralToneMapping` (keeps saturated cartoon hues; AgX greys them), exposure as per TOD.

Replace `FinishShader` (same uniform names for `_applyGrade`, plus new ones):
```js
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, tNormal: { value: null }, hasDepth: { value: 0 },
    res: { value: new THREE.Vector2(1, 1) }, time: { value: 0 }, cameraNear: { value: .1 }, cameraFar: { value: 2000 },
    vignette: { value: 0 }, grain: { value: 0 }, ca: { value: 0 },
    sat: { value: 1.12 }, contrast: { value: 1.04 }, warmth: { value: .6 },
    lift: { value: new THREE.Vector3(.012, .010, .028) }, gain: { value: new THREE.Vector3(1, 1, 1) },
    outline: { value: 0 }, outlineW: { value: 1 }, ink: { value: new THREE.Vector3(.36, .33, .48) },   // multiply tint: dark plum-navy, never black
    fogColor: { value: new THREE.Vector3(.80, .86, .95) }, fogDensity: { value: .0045 }, fogStart: { value: 40 }, fogAmt: { value: .5 },
  },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: `#include <packing>
uniform sampler2D tDiffuse,tDepth,tNormal;uniform vec2 res;uniform float hasDepth,cameraNear,cameraFar,vignette,sat,contrast,warmth,outline,outlineW,fogDensity,fogStart,fogAmt,time,grain,ca;
uniform vec3 lift,gain,ink,fogColor;varying vec2 vUv;
float vz(vec2 uv){return -perspectiveDepthToViewZ(texture2D(tDepth,uv).x,cameraNear,cameraFar);}
vec3 nr(vec2 uv){return texture2D(tNormal,uv).xyz*2.-1.;}
void main(){
 vec3 c=texture2D(tDiffuse,vUv).rgb;
 if(hasDepth>.5&&texture2D(tDepth,vUv).x<1.){
  float z=vz(vUv);
  // soft atmospheric depth: distant blocks fade toward the sky tint (aerial perspective, display space)
  c=mix(c,fogColor,fogAmt*(1.-exp(-max(z-fogStart,0.)*fogDensity)));
  if(outline>0.){
   vec2 px=outlineW/res;float Z[9];vec3 N[9];
   for(int j=0;j<3;j++)for(int i=0;i<3;i++){vec2 o=vec2(float(i-1),float(j-1))*px;Z[j*3+i]=vz(vUv+o);N[j*3+i]=nr(vUv+o);}
   float gx=-Z[0]-2.*Z[3]-Z[6]+Z[2]+2.*Z[5]+Z[8],gy=-Z[0]-2.*Z[1]-Z[2]+Z[6]+2.*Z[7]+Z[8];
   float ed=smoothstep(.03,.09,length(vec2(gx,gy))/max(z,.5));                 // relative depth step: silhouettes
   vec3 nx=-N[0]-2.*N[3]-N[6]+N[2]+2.*N[5]+N[8],ny=-N[0]-2.*N[1]-N[2]+N[6]+2.*N[7]+N[8];
   float en=smoothstep(.9,1.8,length(nx)+length(ny));                          // crease lines (box edges, cornices)
   float e=max(ed,en*.7)*outline*(1.-smoothstep(70.,180.,z));                  // fade out with distance: clean skyline
   c=mix(c,c*ink,e);
  }
 }
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(vec3(l),c,sat);c=(c-.5)*contrast+.5;
 c*=mix(vec3(1.),vec3(1.045,1.0,.93),warmth);                                    // gentle warm white balance
 c=c*gain+lift*(1.-c);                                                           // lavender-lifted shadows, no crushed blacks
 c+=smoothstep(.75,1.,l)*vec3(.02,.015,0.);                                      // creamy highlights
 vec2 d=vUv-.5;c*=1.-vignette*smoothstep(.25,1.,dot(d,d)*2.);
 gl_FragColor=vec4(clamp(c,0.,1.),1.);}`,
};
```
Wiring in `buildComposer()` (after `P.finish = new ShaderPass(FinishShader); c.addPass(P.finish);`):
```js
const U = P.finish.uniforms; U.vignette.value = T.vignette; U.grain.value = 0; U.ca.value = 0;
U.cameraNear.value = this.camera.near; U.cameraFar.value = this.camera.far;
if (P.gtao && T.outline) {                       // reuse GTAO's normal+depth G-buffer: no extra scene render
  const nrt = P.gtao.normalRenderTarget;
  U.tDepth.value = nrt.depthTexture; U.tNormal.value = nrt.texture; U.hasDepth.value = 1; U.outline.value = T.outline;
  U.outlineW.value = T.ao.half ? .5 : 1;         // half-res G-buffer on High: sample at full-res pixel steps
}
```
In `resize()`, set `this.passes.finish.uniforms.res.value.set(w * pr, h * pr)`. In `_setTOD()`, set the sky tint in display space: `const f = new THREE.Color().setHex(P.fog[0], THREE.LinearSRGBColorSpace); U.fogColor.value.set(f.r, f.g, f.b)`. Night uses fogAmt .35 and fogStart 60, so the floodlit bowl stays crisp.

Caveats:
- GTAO excludes transparent, sprite and noAO meshes from the G-buffer, so glass and crowd impostors get no ink line. That is intended.
- Inside rooms, GTAO still runs on High. Lower the outline to .6 there (`setInterior`).
- Measure the cost: 9 taps x 2 textures at full res is about 0.3–0.5 ms at 1440x900.

### 4. Night floodlight haze, stylized (world.js owner, flood cones)
A soft additive cone with a rim and length falloff. It fades out near the lens, so the gantry and behind-goal cams no longer get a glare blob:
```js
const hazeMat = new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(0xfff1d6) }, opacity: { value: .16 }, camPos: { value: new THREE.Vector3() } },
  vertexShader: 'varying float vV;varying vec3 vN,vW;void main(){vV=uv.y;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}',
  fragmentShader: 'uniform vec3 color,camPos;uniform float opacity;varying float vV;varying vec3 vN,vW;void main(){vec3 v=normalize(camPos-vW);float rim=pow(abs(dot(normalize(vN),v)),1.5);float near=smoothstep(4.,20.,length(camPos-vW));float a=opacity*rim*pow(vV,1.6)*near;gl_FragColor=vec4(color*a,a);}',
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false });
// per frame (onBeforeRender): hazeMat.uniforms.camPos.value.copy(camera.position)
```
`vV` should be 1 at the lamp and 0 at the far end. For a ConeGeometry with its apex at the lamp, use `pow(vV,1.6)`; if the cone is built the other way, flip it to `pow(1.-vV,1.6)`. Enable it on High and Cinematic at night only.

### 5. Motion blur
Not recommended for the cartoon look in real time. For video, the existing accumulation blur in capture is the cheap camera-plus-object blur; use `shutter: .35` for a crisper animated-film cadence.

### 6. DOF
No change needed. Rack focus goes through `engine.setDOF`. Optional perf item, unchanged from before: the Bokeh depth layer mask.
