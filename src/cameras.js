// cameras.js  (owner: game-cinematics-director)
// Camera language from design/brief.md section 6 (full-frame focal lengths, vFOV = 2*atan(12/f)).
//  - Follow cam: critically damped springs (pos 0.12 s, look 0.08 s), shoulder offset, building collision,
//    look-ahead on vehicles, sprint / speed FOV kick, smooth blend between modes.
//  - Intro: crane from the aerial view down onto the player while the game's 4.5 s intro runs.
//  - Live match: auto-director (main high gantry, tight 200 mm on the ball carrier, behind-goal, player cam,
//    crowd reaction) driven only by existing bus events (kickoff, goal, fulltime) and read-only match state.
//    Goals: hold 0.6 s, teal/gold wipe, replay behind-goal 0.5x, tight 0.25x f/2.8, wipe, player cam, crowd.
//    Replay = 8 s ring buffer at 30 Hz of the ball + match players (+ anything registered), applied only for
//    the rendered frame and restored before the game updates again (gameplay never sees replay poses).
//  - Photo mode (K): orbit (drag), dolly (wheel), focal length (Shift+wheel or - / =), f-stop ([ / ]),
//    click to focus. HUD hidden. Game keeps running.
//  - Capture: module shots 'spline' (CatmullRom + eased timing, focal length + focus per key), 'track',
//    'room', 'crowd', 'director', 'orbit'; overlay letterbox / fades / wipes rendered inside the frame.
// Everything is driven by the dt / t the game passes in, so it is deterministic under __capture.step.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const V3 = THREE.Vector3;
const D2R = Math.PI / 180;
export const mm2fov = mm => 2 * Math.atan(12 / mm) / D2R;
export const fov2mm = fov => 12 / Math.tan(fov * D2R / 2);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, w) => a + (b - a) * w;
const wrapPI = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
const EASE = {
  linear: x => x,
  smooth: x => x * x * (3 - 2 * x),
  inout: x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2,
  in: x => x * x * x,
  out: x => 1 - Math.pow(1 - x, 3),
  sine: x => -(Math.cos(Math.PI * x) - 1) / 2,
};
const ease = (name, x) => (EASE[name] || EASE.inout)(clamp(x, 0, 1));
const arr = v => (v && v.isVector3) ? v : new V3(v[0], v[1], v[2]);

/* ---------- critically damped springs (smooth-damp closed form) ---------- */
function sd(cur, tgt, vel, st, dt) {
  if (dt <= 0) return [cur, vel];
  st = Math.max(1e-4, st); const w = 2 / st, x = w * dt, e = 1 / (1 + x + .48 * x * x + .235 * x * x * x);
  const ch = cur - tgt, tmp = (vel + w * ch) * dt; vel = (vel - w * tmp) * e; return [tgt + (ch + tmp) * e, vel];
}
class S1 { constructor(v = 0) { this.x = v; this.v = 0; } set(v) { this.x = v; this.v = 0; return this; } step(t, st, dt) { [this.x, this.v] = sd(this.x, t, this.v, st, dt); return this.x; } }
class S3 {
  constructor() { this.x = new V3(); this.v = new V3(); }
  set(p) { this.x.copy(p); this.v.set(0, 0, 0); return this; }
  step(t, st, dt) { for (const k of ['x', 'y', 'z']) [this.x[k], this.v[k]] = sd(this.x[k], t[k], this.v[k], st, dt); return this.x; }
  stepXZY(t, stH, stV, dt) { [this.x.x, this.v.x] = sd(this.x.x, t.x, this.v.x, stH, dt); [this.x.z, this.v.z] = sd(this.x.z, t.z, this.v.z, stH, dt); [this.x.y, this.v.y] = sd(this.x.y, t.y, this.v.y, stV, dt); return this.x; }
}

/* ---------- module state ---------- */
let C = null, E = null, CAM = null;
let tier = 'high', RM = false;
let simT = 0, tickN = 0;
const DOF0 = {};
let dofMine = false;
const lastSet = { pos: new V3(1e9, 0, 0), quat: new THREE.Quaternion() };
const want = { dof: null, overlay: { wipe: 0, fade: 0, box: 0 }, replay: false };   // what this frame asked for
let shotTick = -1, shotOverlay = { wipe: 0, fade: 0, box: 0 }, shotDof = null, shotIsDirector = false;

// mode blend (cut-free transitions between rigs)
const blend = { mode: null, t: 1, dur: 0, pos: new V3(), look: new V3(), fov: 50 };
const lastPose = { pos: new V3(), look: new V3(0, 4, 0), fov: 50 };

/* ---------- collision (building AABBs in a 2D grid + analytic stadium bowl) ---------- */
const COL = { boxes: [], grid: new Map(), cell: 16, built: false, stamp: 0, next: 1.5 };
function buildColliders() {
  const R = C.refs, dyn = new Set([R.player, R.cart, R.ball, R.crowd, R.roof, R.arrow, R.beacon, ...(R.traffic || []), ...(R.PEOPLE || []), ...(R.roofPanels || []), ...(R.markers || []), ...(R.flags || [])].filter(Boolean));
  const isDyn = o => { for (let p = o; p; p = p.parent) { if (dyn.has(p)) return true; if (p.userData && p.userData.camCollide === false) return true; } return false; };
  const boxes = [], tmp = new THREE.Box3(), m = new THREE.Matrix4();
  C.scene.updateMatrixWorld();
  const add = (b, forced) => {
    const sx = b.max.x - b.min.x, sy = b.max.y - b.min.y, sz = b.max.z - b.min.z;
    if (!forced && !(sx >= 1.2 && sz >= 1.2 && sy >= 2.2 && sx <= 70 && sz <= 70)) return;
    boxes.push([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]);
  };
  C.scene.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry || !(o.layers.mask & 1) || !o.visible) return;
    const forced = o.userData.camCollide === true;
    if (!forced && isDyn(o)) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!forced && mat && mat.transparent && mat.opacity < .5) return;
    // movie pass: foliage (instanced tree/shrub LODs, alpha-tested leaves) is not a camera blocker. Its canopy AABB
    // (10 x 7 x 10 u) used to collapse the drive cam onto the cart roof under the plaza olive trees.
    if (!forced && ((mat && mat.alphaTest > 0) || /tree|palm|shrub|bush|plant|grass|leaf|foliage|hedge/i.test(o.name || ''))) return;
    const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); if (!g.boundingBox) return;
    if (o.isInstancedMesh) { if (o.count > 4000) return; for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); tmp.copy(g.boundingBox).applyMatrix4(m); add(tmp, forced); } }
    else { tmp.copy(g.boundingBox).applyMatrix4(o.matrixWorld); add(tmp, forced); }
  });
  const grid = new Map(), cs = COL.cell;
  boxes.forEach((b, i) => { for (let gx = Math.floor(b[0] / cs); gx <= Math.floor(b[3] / cs); gx++) for (let gz = Math.floor(b[2] / cs); gz <= Math.floor(b[5] / cs); gz++) { const k = gx * 4096 + gz; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i); } });
  COL.boxes = boxes; COL.grid = grid; COL.built = true; COL.seen = new Uint32Array(boxes.length);
}
// first hit fraction (0..1) of the segment a->b against boxes inflated by r; 1 = clear
function segHit(a, b, r) {
  let best = 1;
  if (COL.built) {
    const cs = COL.cell, x0 = Math.floor((Math.min(a.x, b.x) - r) / cs), x1 = Math.floor((Math.max(a.x, b.x) + r) / cs), z0 = Math.floor((Math.min(a.z, b.z) - r) / cs), z1 = Math.floor((Math.max(a.z, b.z) + r) / cs);
    const st = ++COL.stamp, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const l = COL.grid.get(gx * 4096 + gz); if (!l) continue;
      for (const i of l) {
        if (COL.seen[i] === st) continue; COL.seen[i] = st; const B = COL.boxes[i];
        const mn = [B[0] - r, B[1] - r, B[2] - r], mx = [B[3] + r, B[4] + r, B[5] + r];
        if (a.x > mn[0] && a.x < mx[0] && a.y > mn[1] && a.y < mx[1] && a.z > mn[2] && a.z < mx[2]) continue; // pivot inside (canopy etc.)
        let t0 = 0, t1 = 1, ok = true; const o = [a.x, a.y, a.z], d = [dx, dy, dz];
        for (let k = 0; k < 3 && ok; k++) {
          if (Math.abs(d[k]) < 1e-9) { if (o[k] < mn[k] || o[k] > mx[k]) ok = false; continue; }
          let ta = (mn[k] - o[k]) / d[k], tb = (mx[k] - o[k]) / d[k]; if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) ok = false;
        }
        if (ok && t0 < best) best = t0;
      }
    }
  }
  // stadium bowl band (same shape the game uses for walking collision), solid up to the roof line
  const st = C.refs.stadium;
  // WALK-IN STADIUM (2026-12-16): the bowl is hollow now (concourse, stands, vomitories). March the boom through the
  // layout's air columns (src/stadium-layout.js) so the camera stays out of slabs, rakes, walls and the facade.
  if (st && st.layout) {
    const SLy = st.layout, n = 14;
    for (let i = 1; i <= n; i++) { const w = i / n * best; const x = lerp(a.x, b.x, w), y = lerp(a.y, b.y, w), z = lerp(a.z, b.z, w);
      if (y < 26 && SLy.kOf(x, z) < SLy.KOUT + .1 && SLy.camSolid(x, y, z)) { best = Math.max(0, w - 1.2 / n); break; } }
  }
  return best;
}

/* ---------- follow cam (movie pass 2026-12-28) ----------
   Pivot = the owner (or vehicle) on a critically damped spring: horizontal 0.15 s (drive 0.08 s), vertical 0.30 s so
   jumps, stairs and kerbs do not bob the frame. The boom hangs rigidly off the smoothed pivot, so a yaw change swings
   the camera on an arc around the owner instead of cutting a chord. Azimuth and pitch have their own springs (walk
   0.50 s, drive 0.45 s, mouse drag 0.07 s, eased back over 0.6 s after release). Look-ahead uses the measured,
   smoothed velocity, so it follows where the owner actually moves and never pops when Shift or a key is pressed.
   All springs are sub-stepped at <= 1/90 s, so 15 fps and 144 fps follow the same curve. Collision: a hard ray
   (r 0.4) clamps the boom, a soft ray (r 0.8) starts the pull-in early; pull-in on a 0.10 s spring, release after a
   0.35 s hold on a 0.6 s spring (no pops, no pumping past pillars). FOV: walk 28 mm -> 24 mm with speed, drive 24 mm
   + up to 6 deg at top speed. Handheld micro-sway <= 0.1 deg (none under reduced motion). */
const ST_MAX = 1 / 90;
const smoothstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const F = { init: false, az: new S1(), pt: new S1(), piv: new S3(), look: new S3(), vel: new S3(), fov: new S1(46), coll: new S1(1), prevP: new V3(), prevOb: null,
  collHold: -9, drag: false, relT: -9, indoor: 0, swayT: 0, raw: new V3(), lastF: 1 };
function followPose(c, dt) {
  const ob = c.ob, drv = !!c.driving, R = C.refs;
  const isCart = drv && ob === R.cart, vmax = drv ? (ob.userData.max || 20) : 14;
  const p = ob.position;
  // WALK-IN STADIUM: under a ceiling (concourse, tunnels, lift car) the boom shortens and drops, eased by F.indoor
  const SLy = R.stadium && R.stadium.layout; let ceil = 1e9; if (!drv && SLy) { try { ceil = SLy.ceilingAt(p.x, p.z, p.y + .1) - p.y; } catch (e) { ceil = 1e9; } }
  F.indoor += ((ceil < 12 ? 1 : 0) - F.indoor) * (1 - Math.exp(-dt * 2.5)); const ind = F.indoor;
  const back = drv ? (isCart ? 7.5 : 9) : 6.5 - 2.3 * ind, up = drv ? 3.2 : 2.6 - .7 * ind, sh = drv ? 0 : .6 * (1 - .5 * ind);
  const pitchIn = clamp(c.pitch || 0, -.35, 1.1);
  if (!F.init || F.prevOb !== ob || F.piv.x.distanceTo(p) > 40) {           // spawn, vehicle swap, fast travel: snap
    F.az.set(c.yaw); F.pt.set(pitchIn); F.piv.set(p); F.vel.set(new V3()); F.prevP.copy(p); F.coll.set(1); F.init = true; F.prevOb = ob; F.snap = true;
  }
  // measured velocity of the target (teleports and dt=0 sub-steps give no velocity)
  if (dt > 1e-5) { F.raw.subVectors(p, F.prevP).divideScalar(dt); F.raw.y = 0; if (F.raw.lengthSq() > 3600) F.raw.set(0, 0, 0); }
  F.prevP.copy(p);
  const azSt = F.drag ? .07 : lerp(.07, drv ? .45 : .5, smoothstep(0, .6, simT - F.relT)), ptSt = F.drag ? .06 : .2;
  const pivH = drv ? .08 : .15, pivV = drv ? .2 : .3;
  const n = Math.max(1, Math.ceil(dt / ST_MAX - 1e-6)), h = dt / n;
  const pv = new V3(p.x, p.y, p.z);
  for (let i = 0; i < n; i++) {
    F.vel.step(F.raw, drv ? .3 : .35, h);
    F.az.step(F.az.x + wrapPI(c.yaw - F.az.x), azSt, h);
    F.pt.step(pitchIn, ptSt, h);
    F.piv.stepXZY(pv, pivH, pivV, h);
  }
  const az = F.az.x, pt = F.pt.x, spd = Math.hypot(F.vel.x.x, F.vel.x.z);
  const bx = Math.sin(az), bz = Math.cos(az), rx = Math.cos(az), rz = -Math.sin(az);
  // look-ahead along the smoothed velocity (driving keeps a minimum lead along the vehicle nose when reversing slowly)
  const lead = drv ? .42 : .14, maxLead = drv ? 9 : 2.2; let ax = F.vel.x.x * lead, az_ = F.vel.x.z * lead; const al = Math.hypot(ax, az_); if (al > maxLead) { ax *= maxLead / al; az_ *= maxLead / al; }
  { const fwd = -(ax * bx + az_ * bz); if (fwd < 0) { const k = fwd * .7; ax += -bx * -k; az_ += -bz * -k; } }   // walking/reversing toward the lens: keep only 30% of that lead (no yaw swing)
  const lookT = new V3(p.x + ax + rx * sh * .5, p.y + (drv ? 1.4 : 1.75), p.z + az_ + rz * sh * .5);
  // CONTROLS: mouse up/down tilts the boom (pitch 0 = default framing)
  const hb = back * Math.cos(pt), vb = up + back * Math.sin(pt);
  if (pt < 0) lookT.y += -pt * 4;
  let mm = drv ? 24 : lerp(28, 24, smoothstep(8.5, 13.5, spd)); let fov = mm2fov(mm);
  if (drv && !RM) fov += 6 * Math.pow(clamp(spd / vmax, 0, 1), 1.3);
  if (F.snap) { F.look.set(lookT); F.fov.set(fov); F.snap = false; }
  for (let i = 0; i < n; i++) { F.look.stepXZY(lookT, .12, .16, h); F.fov.step(fov, .45, h); }
  const P = F.piv.x, out = new V3(P.x + bx * hb + rx * sh, P.y + vb, P.z + bz * hb + rz * sh);
  // WALK-IN STADIUM: inside the lift car use a wide fixed corner camera (the 2 m car is too small for the boom)
  const SM = R.stadium && R.stadium.mod; const CLF = !drv && SM && SM.carLift ? SM.carLift(p) : null; if (CLF) { const LF = CLF, cy = LF.y;
    const cp = new V3(LF.cx - LF.ux * .78 + LF.vx * .78, cy + 2.05, LF.cz - LF.uz * .78 + LF.vz * .78), lk = new V3(LF.cx + LF.ux * 1.4 - LF.vx * .3, cy + 1.05, LF.cz + LF.uz * 1.4 - LF.vz * .3);
    F.look.set(lk); F.coll.set(1); return { pos: cp, look: lk, fov: mm2fov(16) }; }
  // collision: hard ray clamps, soft ray eases in early, release after a short hold
  const pivot = new V3(p.x, p.y + (drv ? 2.2 : 2.0), p.z);
  const fh = segHit(pivot, out, .4), fs = segHit(pivot, out, .8), tgt = Math.min(fh, fs + .15); F.lastF = fh;
  if (tgt < F.coll.x - .01) { F.collHold = simT; for (let i = 0; i < n; i++) F.coll.step(tgt, .1, h); }
  else if (simT - F.collHold > .35) for (let i = 0; i < n; i++) F.coll.step(tgt, .6, h);
  if (F.coll.x > fh) F.coll.set(fh);
  const cpos = pivot.clone().lerp(out, F.coll.x); cpos.y += (1 - F.coll.x) * .8;
  cpos.y = Math.max(cpos.y, p.y + .6);
  if (ceil < 12) cpos.y = Math.min(cpos.y, p.y + Math.max(1.2, ceil - .35));   // WALK-IN STADIUM: never above a low ceiling
  // handheld micro-sway (operator breathing): <= 0.1 deg, scales a little with speed, none under reduced motion
  const look = F.look.x.clone();
  if (!RM && !(window.__capture && window.__capture.active && !CAMOPT.captureSway)) {
    F.swayT += dt; const amp = drv ? .035 : .05 + .05 * smoothstep(2, 14, spd);
    const [sx, sy] = shake(F.swayT * .8, amp), d = cpos.distanceTo(look);
    look.x += rx * sx * d * D2R; look.z += rz * sx * d * D2R; look.y += sy * d * D2R;
  }
  return { pos: cpos, look, fov: F.fov.x };
}
const CAMOPT = { captureSway: true };

/* ---------- intro crane (game intro, 4.5 s) ---------- */
const INTRO = { t: -1, curve: null, look: null, fov: null, dur: 4.5 };
function introPose(c, dt) {
  if (INTRO.t < 0) {
    const p = c.ob.position, bx = Math.sin(c.yaw), bz = Math.cos(c.yaw);
    const end = new V3(p.x + bx * 6.5 + Math.cos(c.yaw) * .6, p.y + 2.6, p.z + bz * 6.5 - Math.sin(c.yaw) * .6);
    INTRO.curve = new THREE.CatmullRomCurve3([new V3(110, 74, 132), new V3(p.x + bx * 40 + 30, 30, p.z + bz * 40 + 18), new V3(p.x + bx * 14, 7, p.z + bz * 14), end], false, 'centripetal');
    INTRO.look = new THREE.CatmullRomCurve3([new V3(0, 6, 0), new V3(p.x * .6, 5, p.z * .6), new V3(p.x, 2.4, p.z), new V3(p.x, p.y + 1.75, p.z)], false, 'centripetal');
    INTRO.fov = [mm2fov(35), mm2fov(28)]; INTRO.t = 0;
  }
  INTRO.t += dt; const u = ease('inout', INTRO.t / (INTRO.dur - .15));
  return { pos: INTRO.curve.getPoint(u), look: INTRO.look.getPoint(u), fov: lerp(INTRO.fov[0], INTRO.fov[1], u) };
}

/* ---------- replay buffer ---------- */
const RP = { hz: 30, len: 240, frames: [], acc: 0, targets: [], extra: new Set(), applied: false, saved: null, active: false, rate: 1, srcT: 0 };
function replayTargets() {
  const R = C.refs; const list = [R.ball, ...(R.allP || [])].filter(Boolean);
  RP.extra.forEach(o => list.push(o)); return list;
}
function recordFrame() {
  const T = RP.targets = replayTargets(); const n = T.length, d = new Float32Array(n * 9);
  T.forEach((o, i) => { const k = i * 9, u = o.userData || {}; d[k] = o.position.x; d[k + 1] = o.position.y; d[k + 2] = o.position.z; d[k + 3] = o.rotation.x; d[k + 4] = o.rotation.y; d[k + 5] = o.rotation.z;
    d[k + 6] = u.legs ? u.legs[0].rotation.x : 0; d[k + 7] = u.arms ? u.arms[0].rotation.x : 0; d[k + 8] = o.visible ? 1 : 0; });
  RP.frames.push({ t: simT, d }); if (RP.frames.length > RP.len) RP.frames.shift();
}
function sampleReplay(t, frames) {
  const F_ = frames || RP.frames; if (!F_.length) return null;
  if (t <= F_[0].t) return F_[0].d; if (t >= F_[F_.length - 1].t) return F_[F_.length - 1].d;
  let lo = 0, hi = F_.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F_[m].t <= t) lo = m; else hi = m; }
  const a = F_[lo], b = F_[hi], w = (t - a.t) / Math.max(1e-6, b.t - a.t), out = new Float32Array(a.d.length);
  for (let i = 0; i < out.length; i++) out[i] = (i % 9 === 4) ? a.d[i] + wrapPI(b.d[i] - a.d[i]) * w : (i % 9 === 8 ? a.d[i] : lerp(a.d[i], b.d[i], w));
  return out;
}
const rpBall = d => d ? new V3(d[0], d[1], d[2]) : C.refs.ball.position.clone();
const rpObj = (d, i) => d ? new V3(d[(i + 1) * 9], d[(i + 1) * 9 + 1], d[(i + 1) * 9 + 2]) : C.refs.allP[i].position.clone();
function applyReplayPose() {
  if (!RP.active) return; const d = sampleReplay(RP.srcT, RP.curFrames); if (!d) return; const T = RP.targets;
  if (!RP.applied) RP.saved = T.map(o => { const u = o.userData || {}; return [o.position.clone(), o.rotation.clone(), u.legs ? u.legs[0].rotation.x : 0, u.arms ? u.arms[0].rotation.x : 0, o.visible]; });
  T.forEach((o, i) => { const k = i * 9, u = o.userData || {}; if (k + 8 >= d.length) return; o.position.set(d[k], d[k + 1], d[k + 2]); o.rotation.set(d[k + 3], d[k + 4], d[k + 5]);
    if (u.legs) { u.legs[0].rotation.x = d[k + 6]; u.legs[1].rotation.x = -d[k + 6]; } if (u.arms) { u.arms[0].rotation.x = d[k + 7]; u.arms[1].rotation.x = -d[k + 7]; } });
  RP.applied = true;
}
function restoreReplayPose() {
  if (!RP.applied) return; const T = RP.targets;
  T.forEach((o, i) => { const s = RP.saved[i]; if (!s) return; const u = o.userData || {}; o.position.copy(s[0]); o.rotation.copy(s[1]); if (u.legs) { u.legs[0].rotation.x = s[2]; u.legs[1].rotation.x = -s[2]; } if (u.arms) { u.arms[0].rotation.x = s[3]; u.arms[1].rotation.x = -s[3]; } });
  RP.applied = false; RP.saved = null;
}

/* ---------- live director ---------- */
const GANTRY = new V3(0, 22, 37);
const DIR = { plan: [], cur: null, segT: 0, mainT: 0, look: new S3(), fov: new S1(mm2fov(50)), tlook: new S3(), wipe: -1, wipeCut: false, kick: null, scorer: -1, goalT: 0, goalTm: 0, log: null, lastAtt: null, init: false, crowdTgt: null };
const LOGKEY = 'om.cams.lastMatchLog';
// movie pass: cut-scene segments (letterbox in) and the skippable intro segments
const INTRO_SEGS = new Set(['matchIntro', 'establish', 'walkout', 'window', 'suite']);
const CINE_SEGS = new Set([...INTRO_SEGS, 'replayWide', 'replayTight', 'replayLow', 'player', 'crowd']);
// match intro: slow aerial over the night district -> over the open roof -> down into the bowl -> pitch level at the
// tunnel mouth (walk-out angle) -> eased crane up into the broadcast gantry (blend). Centripetal CatmullRom, monotone time.
const MATCH_INTRO = { ease: 'inout', keys: [
  { t: 0, pos: [-175, 74, 196], look: [-10, 8, 20], mm: 24, fstop: 8 },
  { t: .3, pos: [-92, 52, 112], look: [0, 10, 8], mm: 28, fstop: 8 },
  { t: .56, pos: [-12, 42, 5], look: [0, 0, 6], mm: 24, fstop: 5.6 },
  { t: .8, pos: [-7, 4.5, 21], look: [0, 1.8, 0], mm: 24, fstop: 4 },
  { t: 1, pos: [-2, 1.7, 23.4], look: [0, 2.6, 0], mm: 24, fstop: 2.8, focus: 18 } ] };
function nearestPlayers(bp, n, team) {
  const P = C.refs.allP || []; const L = [];
  P.forEach((p, i) => { if (team !== undefined && (i < 11 ? 0 : 1) !== team) return; L.push([p.position.distanceTo(bp), i]); });
  return L.sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
}
function crowdTarget() {
  if (DIR.crowdTgt) return DIR.crowdTgt;
  const pts = (C.refs.crowdAll || []).filter(p => p[2] < -C.refs.stadium.RZ0 - 2 && Math.abs(p[0] - 6) < 10);
  let y = 6, z = -38; if (pts.length) { const lo = pts.filter(p => p[1] < 9); const s = lo.length ? lo : pts; y = s.reduce((a, p) => a + p[1], 0) / s.length; z = s.reduce((a, p) => a + p[2], 0) / s.length; }
  return (DIR.crowdTgt = new V3(6, y + 1, z));
}
function startPlan(list) { DIR.plan = list.slice(); DIR.cur = null; DIR.segT = 0; nextSeg(); }
function nextSeg() {
  DIR.cur = DIR.plan.shift() || null; DIR.segT = 0;
  if (DIR.cur && DIR.cur.wipeIn && !RM && E.composer) { DIR.wipe = 0; DIR.wipeCut = false; DIR.pending = DIR.cur; DIR.cur = DIR.prevSeg || { type: 'main' }; }
  else if (DIR.cur) DIR.prevSeg = DIR.cur;
  if (!DIR.cur || DIR.cur.type === 'main') DIR.mainT = 0;
}
function liveSnap() { DIR.init = false; }
function livePose(c, dt) {
  const L = c.live, R = C.refs, ball = R.ball.position;
  if (!DIR.init) { DIR.look.set(ball); DIR.fov.set(mm2fov(50)); DIR.tlook.set(ball); DIR.init = true; DIR.mainT = 0; }
  // interrupts: a new attack while a goal package is running -> straight back to the live main camera
  if (L.att !== null && DIR.lastAtt === null) {
    if (DIR.cur && DIR.cur.type === 'matchIntro') startPlan([{ type: 'main', blendIn: .9 }]);          // long intro: crane straight into the gantry
    else if (RP.active || (DIR.cur && DIR.cur.type !== 'main' && !INTRO_SEGS.has(DIR.cur.type))) startPlan([{ type: 'main', dur: 0, wipeIn: RP.active }]);
  }
  DIR.lastAtt = L.att;
  if (DIR.skip) { DIR.skip = false; if (DIR.cur && INTRO_SEGS.has(DIR.cur.type)) startPlan([{ type: 'main', blendIn: RM ? 0 : .8 }]); }
  // wipe in progress: run it, swap the shot underneath when the screen is fully covered
  if (DIR.wipe >= 0) { DIR.wipe += dt / .2; if (!DIR.wipeCut && DIR.wipe >= .5) { DIR.wipeCut = true; DIR.cur = DIR.pending; DIR.prevSeg = DIR.cur; DIR.segT = 0; DIR.pending = null; } if (DIR.wipe >= 1) DIR.wipe = -1; }
  if (!DIR.cur) DIR.cur = { type: 'main' };
  const seg = DIR.cur; DIR.segT += dt * (DIR.wipe >= 0 && !DIR.wipeCut ? 0 : 1);
  if (seg.dur !== undefined && DIR.segT >= seg.dur && DIR.wipe < 0) { nextSeg(); return livePose(c, 0); }
  // auto cutaways in quiet open play: main >= 6.5 s -> tight on the ball carrier for 2.4 s
  if (seg.type === 'main' && seg.dur === undefined) {
    DIR.mainT += dt;
    const quiet = L.att === null && L.cd <= 0 && !L.end && !RP.active;
    if (quiet && DIR.deferred && DIR.deferred.frames && timeToNextAttack(L) > 6.6 && DIR.mainT > 1.2) { const q = DIR.deferred; DIR.deferred = null; startPlan(replayPackage(q, 1).concat([{ type: 'main', dur: 0, wipeIn: true }])); }
    else if (quiet && DIR.mainT > 6.5) { DIR.cutN = (DIR.cutN || 0) + 1;                                   // alternate: tight 200 mm / low pitch-level tracking
      startPlan(DIR.cutN % 2 && !RM ? [{ type: 'tight', dur: 2.4 }, { type: 'main' }] : [{ type: 'lowTrack', dur: 3.4 }, { type: 'main' }]); }
  }
  RP.active = seg.type === 'replayWide' || seg.type === 'replayTight' || seg.type === 'replayLow';
  let d = null; RP.curFrames = seg.frames || null; if (RP.active) { RP.rate = seg.rate; RP.srcT = seg.src + DIR.segT * seg.rate; d = sampleReplay(RP.srcT, RP.curFrames); }
  const first = !seg._i; seg._i = true;
  const bp = RP.active ? rpBall(d) : ball.clone();
  const pose = { pos: new V3(), look: new V3(), fov: 50, dof: null, dofKey: seg };
  const tstep = DIR.wipe >= 0 && !DIR.wipeCut ? dt : dt; // springs keep running under the wipe
  switch (seg.type) {
    case 'tight': case 'replayTight': {
      const pick = RP.active ? (seg.carrier !== undefined ? seg.carrier : 0) : nearestPlayers(bp, 1)[0];
      const pp = RP.active ? rpObj(d, pick) : (R.allP[pick] ? R.allP[pick].position : bp);
      const tgt = bp.clone().lerp(new V3(pp.x, 1.3, pp.z), .55); tgt.y = Math.max(tgt.y, .9);
      if (first) DIR.tlook.set(tgt);
      pose.pos.copy(GANTRY); pose.look.copy(DIR.tlook.step(tgt, RP.active ? .3 : .22, tstep)); pose.fov = mm2fov(200);
      if (seg.type === 'replayTight') pose.dof = { mm: 200, fstop: 2.8, rackFrom: .7, rackT: .35 };
      break;
    }
    case 'replayWide': case 'behind': {
      const sx = seg.side || 1; pose.pos.set(sx * 47, 8, bp.z * .15); const tgt = bp.clone(); tgt.y = 1;
      if (first) DIR.tlook.set(tgt);
      pose.look.copy(DIR.tlook.step(tgt, .2, tstep));
      const pu = seg.type === 'replayWide' && !RM ? ease('sine', DIR.segT / (seg.dur || 3)) : 0;   // slow push-in 35 -> 45 mm
      pose.fov = mm2fov(35 + 10 * pu);
      if (seg.type === 'replayWide') pose.dof = { mm: 35 + 10 * pu, fstop: 2.8 };
      break;
    }
    case 'replayLow': {   // reverse angle at pitch level from the far touchline, trucking with the play, 50 mm, rack focus in
      const sx = seg.side || 1, pick = seg.carrier !== undefined ? seg.carrier : 0, pp = rpObj(d, pick);
      const tgt = bp.clone().lerp(new V3(pp.x, 1.2, pp.z), .5); tgt.y = Math.max(tgt.y, .9);
      if (first) { DIR.tlook.set(tgt); DIR.trk = new S1(bp.x - sx * 9); }
      const tx = DIR.trk.step(clamp(bp.x - sx * 9, -30, 30), .6, tstep);
      pose.pos.set(tx, 1.05, -24.3); pose.look.copy(DIR.tlook.step(tgt, .22, tstep)); pose.fov = mm2fov(50);
      pose.dof = { mm: 50, fstop: 2, rackFrom: .45, rackT: .3 };
      break;
    }
    case 'lowTrack': {    // live: low pitch-level dolly along the near touchline, slow push 35 -> 42 mm
      if (first) { DIR.trk = new S1(clamp(bp.x + 6, -30, 30)); DIR.tlook.set(bp.clone().setY(.9)); }
      const tx = DIR.trk.step(clamp(bp.x + 6, -30, 30), .9, dt), u = RM ? 0 : ease('sine', DIR.segT / (seg.dur || 3));
      pose.pos.set(tx, 1.1, 24.4); pose.look.copy(DIR.tlook.step(bp.clone().setY(1), .3, dt)); pose.fov = mm2fov(35 + 7 * u);
      break;
    }
    case 'matchIntro': {
      let K = seg._K; if (!K) K = seg._K = compileSpline(MATCH_INTRO);
      const n = K.P.length, pp = K.map(ease('inout', DIR.segT / (seg.dur || 6))), w = pp / Math.max(1, n - 1);
      pose.pos.copy(K.pc.getPoint(clamp(w, 0, 1))); pose.look.copy(K.lc.getPoint(clamp(w, 0, 1)));
      const mm = crScalar(K.mm, pp); pose.fov = mm2fov(mm); const fo = crScalar(K.fo, pp);
      pose.dof = { mm, fstop: crScalar(K.fs, pp), focus: fo > 0 ? fo : 0 };
      DIR.look.set(ball); DIR.fov.set(mm2fov(50)); break;
    }
    case 'player': {
      const p = R.allP[seg.who] || R.allP[1]; const pp = p.position;
      const ox = clamp(pp.x * .1, -3, 3), oz = 9; pose.pos.set(pp.x + ox, 1.6, clamp(pp.z + oz, -30, 30));
      const tgt = new V3(pp.x, 1.5, pp.z); if (first) DIR.tlook.set(tgt);
      pose.look.copy(DIR.tlook.step(tgt, .16, tstep)); pose.fov = mm2fov(85); pose.dof = { mm: 85, fstop: 2.8, rackFrom: 2.2, rackT: .4 };
      if (!RM) { const [hx, hy] = shake(DIR.segT, .08), dd = pose.pos.distanceTo(pose.look); pose.look.x += hx * dd * D2R; pose.look.y += hy * dd * D2R; }   // handheld
      break;
    }
    case 'crowd': return crowdPose(DIR.segT, seg.dur || 2);
    case 'walkout': {
      const u = ease('out', DIR.segT / (seg.dur || 3)); pose.pos.set(lerp(-3, 0, u), lerp(1.2, 1.8, u), lerp(29, 23.5, u)); pose.look.set(0, lerp(4.5, 2.4, u), 0); pose.fov = mm2fov(24); pose.dof = { mm: 24, fstop: 2.8, focus: 18 };
      DIR.look.set(ball); DIR.fov.set(mm2fov(50)); break;
    }
    case 'window': case 'suite': {
      const cp = DIR.kick || {}; const base = seg.type === 'window' ? (cp.window || BM['office-window']) : (cp.balcony || BM['suite-balcony']);
      const u = ease('inout', DIR.segT / (seg.dur || 3)); pose.pos.copy(arr(base.pos)); pose.look.copy(arr(base.look)); pose.fov = lerp(base.fov, base.fov * .82, u);
      pose.dof = { mm: fov2mm(pose.fov), fstop: 4 }; DIR.look.set(ball); DIR.fov.set(mm2fov(50)); break;
    }
    case 'establish': {
      const u = ease('inout', DIR.segT / (seg.dur || 3));
      pose.pos.set(lerp(-30, GANTRY.x, u), lerp(7, GANTRY.y, u), lerp(-6, GANTRY.z, u) + Math.sin(u * Math.PI) * 6); pose.look.set(lerp(6, 0, u), lerp(2.5, 1, u), 0); pose.fov = lerp(mm2fov(24), mm2fov(50), u);
      DIR.look.set(ball); DIR.fov.set(mm2fov(50)); break;
    }
    default: { // main: high halfway gantry, ball + 4 nearest players, zoom 50-135 mm to frame the group
      const ids = nearestPlayers(bp, 4); const ctr = bp.clone().multiplyScalar(2); let rad = 6;
      ids.forEach(i => { const q = R.allP[i].position; ctr.add(q); rad = Math.max(rad, Math.hypot(q.x - bp.x, q.z - bp.z)); }); ctr.multiplyScalar(1 / (2 + ids.length)); ctr.y = 1;
      if (L.att !== null) ctr.x += (L.att ? -1 : 1) * 4;                          // lead the attack
      const look = DIR.look.step(ctr, .5, dt);
      const dist = GANTRY.distanceTo(look), width = clamp(rad * 2.2 + 12, 18, 60), asp = CAM.aspect || 1.6;
      const vf = 2 * Math.atan(Math.tan(Math.atan(width / 2 / dist)) / asp) / D2R;
      pose.pos.set(GANTRY.x + clamp(look.x * .12, -5, 5), GANTRY.y, GANTRY.z); pose.look.copy(look); pose.fov = DIR.fov.step(clamp(vf, mm2fov(135), mm2fov(50)), .9, dt);
      if (!RM) pose.fov *= 1 - .05 * ease('sine', clamp(DIR.mainT / 9, 0, 1));   // slow operator push-in while play stays on main
    }
  }
  if (seg.type !== 'main') DIR.look.step(ball, .5, dt);
  // eased hand-off between segments that ask for it (intro -> gantry, skip); everything else is a broadcast cut
  if (seg !== DIR.blSeg) { DIR.blSeg = seg; DIR.bl = seg.blendIn && !RM ? { t: 0, dur: seg.blendIn, pos: lastPose.pos.clone(), look: lastPose.look.clone(), fov: lastPose.fov } : null; }
  if (DIR.bl) { const B = DIR.bl; B.t += dt; const w = ease('inout', B.t / B.dur);
    pose.pos.lerpVectors(B.pos, pose.pos, w); pose.look.lerpVectors(B.look, pose.look, w); pose.fov = lerp(B.fov, pose.fov, w); if (B.t >= B.dur) DIR.bl = null; }
  return pose;
}
function crowdPose(t, dur) {
  const tg = crowdTarget(); const u = RM ? 0 : t / Math.max(.1, dur);
  const pos = new V3(lerp(1, 3.5, u), 1.7, -20.5), look = tg.clone(); look.x += lerp(-2.5, 2.5, u);
  return { pos, look, fov: mm2fov(85), dof: { mm: 85, fstop: 2.8 } };
}
function onGoal(data) {
  const L = C.refs; const tm = data.tm, bp = L.ball.position;
  DIR.goalT = simT; DIR.goalTm = tm;
  const sc = nearestPlayers(bp, 1, tm)[0]; DIR.scorer = sc === undefined ? (tm ? 12 : 1) : sc;
  const carrier = DIR.scorer;
  const side = tm === 0 ? 1 : -1;
  const g = window.__game, LV = g && g.live, avail = LV ? timeToNextAttack(LV) : 99;
  const q = { goalT: simT, side, carrier, frames: null, room: avail - .6 };
  if (RM) startPlan([{ type: 'main', dur: .6 }, ...replayPackage(q, 0), { type: 'main', dur: 0 }]);
  else if (avail >= 7.2) startPlan([{ type: 'main', dur: .6 }, ...replayPackage(q, 0), { type: 'player', dur: 2.2, wipeIn: true, who: DIR.scorer }, { type: 'crowd', dur: 1.8 }, { type: 'main' }]);
  else if (avail >= 3.2) {            // next attack is close: short wide replay now, the tight slow-motion later
    const dur = Math.min(3.4, avail - 1.0);
    startPlan([{ type: 'main', dur: .5 }, { type: 'replayWide', dur, wipeIn: true, src: simT + .2 - dur * .5, rate: .5, side }, { type: 'main', dur: 0, wipeIn: true }]);
    DIR.deferred = { ...q, only: 'tight' };
  } else { startPlan([{ type: 'main', dur: .6 }, { type: 'main' }]); DIR.deferred = q; }
  if (DIR.log) DIR.log.goals.push({ tm, min: +(data.min || 0).toFixed(1), score: data.score, t: +(simT - DIR.log.t0).toFixed(2) });
}

// seconds of live match time until the next scripted attack starts (read-only look at the game's event queue)
function timeToNextAttack(L) {
  if (!L || !L.ev || !L.ev.length) return 99; const now = L.t, start = Math.max(L.ev[0].m / 90 * L.dur, now + Math.max(0, L.cd));
  return start - now;
}
// replay package for a goal: behind-goal 0.5x, then tight 0.25x f/2.8. Deferred packages carry their own frame copy.
function replayPackage(q, deferred) {
  const out = [], fr = q.frames || null, three = q.only !== 'tight' && q.room !== undefined && q.room >= 8 && !RM;   // room = s free after the 0.6 s hold
  // angle 1 behind the goal 0.5x (push-in), angle 2 reverse low angle 0.35x (rack focus), angle 3 tight 200 mm 0.25x f/2.8
  if (q.only !== 'tight') out.push({ type: 'replayWide', dur: three ? 3 : 3.4, wipeIn: true, src: q.goalT - (three ? 1.4 : 1.5), rate: .5, side: q.side, frames: fr });
  if (three) out.push({ type: 'replayLow', dur: 2.4, src: q.goalT - .95, rate: .35, side: q.side, carrier: q.carrier, frames: fr });
  out.push({ type: 'replayTight', dur: three ? 2.6 : 2.8, wipeIn: q.only === 'tight', src: q.goalT - .5, rate: .25, carrier: q.carrier, frames: fr });
  return out;
}

/* ---------- photo mode ---------- */
const PH = { on: false, az: 0, el: .25, dist: 6, mm: 50, fstop: 2.8, focusLock: null, drag: null, target: new V3() };
let styleEl = null;
function photoToggle(on) {
  if (on === PH.on) return; PH.on = on;
  document.body.classList.toggle('om-photo', on);
  if (on) {
    const tg = photoTarget(); const d = CAM.position.clone().sub(tg); PH.dist = clamp(d.length(), 2, 40); PH.az = Math.atan2(d.x, d.z); PH.el = Math.asin(clamp(d.y / PH.dist, -.2, 1.3)); PH.mm = clamp(fov2mm(CAM.fov), 18, 200); PH.focusLock = null;
  }
}
function photoTarget() { const R = C.refs, g = C.state && window.__game; const live = g && g.live; if (live) return R.ball.position.clone().setY(1); const ob = R.player.visible ? R.player : (R.cart && F.prevOb) || R.player; return (F.prevOb || ob).position.clone().add(new V3(0, 1.6, 0)); }
function photoPose() {
  const tg = photoTarget(); PH.target.copy(tg);
  const pos = new V3(tg.x + Math.sin(PH.az) * Math.cos(PH.el) * PH.dist, tg.y + Math.sin(PH.el) * PH.dist, tg.z + Math.cos(PH.az) * Math.cos(PH.el) * PH.dist);
  pos.y = Math.max(pos.y, .3);
  const focus = PH.focusLock || pos.distanceTo(tg);
  return { pos, look: tg, fov: mm2fov(PH.mm), dof: { mm: PH.mm, fstop: PH.fstop, focus } };
}
function bindInput() {
  styleEl = document.createElement('style');
  styleEl.textContent = 'body.om-photo .hud,body.om-photo #br,body.om-photo #toast,body.om-photo #big,body.om-photo #pad,body.om-photo #pad2,body.om-photo #prompt,body.om-photo #mini,body.om-photo #mtimer{visibility:hidden!important}';
  document.head.appendChild(styleEl);
  addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (window.__capture && window.__capture.active) return;
    if (e.code === 'KeyK') { photoToggle(!PH.on); return; }
    if (!PH.on) return;
    if (e.code === 'Escape') photoToggle(false);
    else if (e.code === 'BracketLeft') PH.fstop = clamp(PH.fstop / 1.4142, 1.4, 22);
    else if (e.code === 'BracketRight') PH.fstop = clamp(PH.fstop * 1.4142, 1.4, 22);
    else if (e.code === 'Minus') PH.mm = clamp(PH.mm / 1.15, 16, 300);
    else if (e.code === 'Equal') PH.mm = clamp(PH.mm * 1.15, 16, 300);
  });
  const el = C.renderer.domElement;
  // follow cam: mouse drag makes the azimuth spring stiff, release eases it back to the soft follow over 0.6 s
  el.addEventListener('pointerdown', e => { if (!PH.on && e.button === 0) F.drag = true; });
  ['pointerup', 'pointercancel', 'blur'].forEach(t => addEventListener(t, () => { if (F.drag) { F.drag = false; F.relT = simT; } }));
  // match intro cut-scene: any key or click skips to the live broadcast camera
  const skip = () => { if (window.__capture && window.__capture.active) return; if (DIR.cur && INTRO_SEGS.has(DIR.cur.type) && window.__game && window.__game.live) DIR.skip = true; };
  addEventListener('keydown', skip); el.addEventListener('pointerdown', skip);
  el.addEventListener('pointerdown', e => { if (!PH.on) return; PH.drag = { x: e.clientX, y: e.clientY, az: PH.az, el: PH.el, moved: false }; });
  addEventListener('pointermove', e => { if (!PH.on || !PH.drag) return; const dx = e.clientX - PH.drag.x, dy = e.clientY - PH.drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) PH.drag.moved = true; PH.az = PH.drag.az - dx * .006; PH.el = clamp(PH.drag.el + dy * .005, -.15, 1.35); });
  addEventListener('pointerup', e => {
    if (!PH.on || !PH.drag) return; const moved = PH.drag.moved; PH.drag = null; if (moved) return;
    const r = el.getBoundingClientRect(), rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), CAM);
    const hit = rc.intersectObjects(C.scene.children, true).find(h => h.object.visible && h.object.isMesh); PH.focusLock = hit ? hit.distance : null;
  });
  el.addEventListener('wheel', e => { if (!PH.on) return; e.preventDefault(); if (e.shiftKey) PH.mm = clamp(PH.mm * (e.deltaY > 0 ? 1 / 1.08 : 1.08), 16, 300); else PH.dist = clamp(PH.dist * (e.deltaY > 0 ? 1.08 : 1 / 1.08), 1.5, 80); PH.focusLock = null; }, { passive: false });
}

/* ---------- interior holds (press conference) ---------- */
const HOLD = { pose: null, t: 0, dur: 0, anchor: null };
const ROOMCAM = {};   // cached room cameras by interior id (rooms are disposed on exit)

/* ---------- overlay pass: letterbox, dip-to-black, teal/gold replay wipe (inside the rendered frame) ---------- */
const OverlayShader = {
  uniforms: { tDiffuse: { value: null }, wipe: { value: 0 }, fade: { value: 0 }, box: { value: 0 },
    cA: { value: new THREE.Vector3(.090, .765, .698) }, cB: { value: new THREE.Vector3(1, .784, .341) }, cC: { value: new THREE.Vector3(.106, .145, .251) } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float wipe,fade,box;uniform vec3 cA,cB,cC;varying vec2 vUv;
void main(){vec4 c=texture2D(tDiffuse,vUv);
 if(wipe>0.&&wipe<1.){float x=vUv.x+(vUv.y-.5)*.28;float lead=-.2+2.8*wipe,trail=lead-1.6;
  if(x<lead&&x>trail){float d=min(lead-x,x-trail);vec3 col=mix(cC,cA,.35+.65*smoothstep(.0,.9,vUv.y+.25*sin(x*3.)));
   col=d<.045?cB:(d<.06?vec3(1.):col);c.rgb=col;}}
 c.rgb*=1.-clamp(fade,0.,1.);
 if(vUv.y<box||vUv.y>1.-box)c.rgb=vec3(0.);
 gl_FragColor=c;}`,
};
const OV = { pass: null, comp: null };
function applyOverlay(o) {
  const need = (o.wipe > 0 && o.wipe < 1) || o.fade > .001 || o.box > 0;
  const comp = E.composer;
  if (need && comp && OV.comp !== comp) { OV.pass = new ShaderPass(OverlayShader); comp.addPass(OV.pass); OV.comp = comp; }
  if (OV.pass && OV.comp === comp) { OV.pass.enabled = need; if (need) { const u = OV.pass.uniforms; u.wipe.value = o.wipe; u.fade.value = o.fade; u.box.value = o.box; } }
}
function letterbox(aspect) { if (!aspect) return 0; const a = CAM.aspect || 16 / 9; return a < aspect ? (1 - a / aspect) / 2 : 0; }

/* ---------- letterbox easing + rack focus (movie pass) ---------- */
const LB = new S1(0);
function stepLetterbox(target, dt) { if (RM) { LB.set(target); return; } const n = Math.max(1, Math.ceil(dt / ST_MAX - 1e-6)); for (let i = 0; i < n; i++) LB.step(target, .45, dt / n); if (Math.abs(LB.x - target) < 2e-4 && Math.abs(LB.v) < 1e-3) LB.set(target); }
// rack focus: when a new shot (dofKey) starts, focus begins at rackFrom x the subject distance (or where it was) and
// pulls onto the subject on a critically damped spring (rackT s). Drives the engine's BokehPass focus (High / Cinematic).
const FOC = { key: null, v: new S1(20) };
function rackFocus(pose, dt) {
  const q = pose.dof; if (!q) { FOC.key = null; return null; }
  const tgt = q.focus || pose.pos.distanceTo(pose.look), key = pose.dofKey || q;
  if (FOC.key !== key) { const had = FOC.key !== null; FOC.key = key; FOC.v.set(q.rackFrom ? tgt * q.rackFrom : (had ? FOC.v.x : tgt)); }
  const n = Math.max(1, Math.ceil(dt / ST_MAX - 1e-6)); for (let i = 0; i < n; i++) FOC.v.step(tgt, q.rackT || .15, dt / n);
  return { ...q, focus: Math.max(.5, FOC.v.x) };
}

/* ---------- DOF ---------- */
// physical-ish circle of confusion: 1 u = 0.75 m; blur(uv) = (depth - focus) * aperture in the bokeh shader
function dofParams(mm, fstop, focus) {
  focus = Math.max(.5, focus); const F_mm = focus * 750;
  const coc2F = mm * mm / (fstop * Math.max(F_mm - mm, 1)) * .5 / 36;      // CoC at 2x the focus distance, fraction of frame width
  let ap = 1.6 * coc2F / focus; ap /= Math.min(1, 20 / focus);            // undo the engine's 20/focus scaling
  return { enabled: true, auto: false, focus, aperture: ap, maxblur: mm >= 85 ? .014 : .01 };
}
function applyDOF(req, pos, look) {
  if (RM) return;
  const always = E.settings && E.settings.dof === 'always';
  if (!req && always) req = { mm: fov2mm(CAM.fov), fstop: 8 };
  if (req) {
    const focus = req.focus || pos.distanceTo(look);
    E.setDOF(dofParams(req.mm || fov2mm(CAM.fov), req.fstop || 4, focus)); dofMine = true;
  } else if (dofMine) { E.setDOF({ ...DOF0, enabled: false }); dofMine = false; }
}

/* ---------- pose output ---------- */
function place(pose, c) {
  CAM.position.copy(pose.pos); CAM.lookAt(pose.look);
  if (pose.roll) CAM.rotateZ(pose.roll);
  if (Math.abs(CAM.fov - pose.fov) > 1e-4) { CAM.fov = pose.fov; CAM.updateProjectionMatrix(); }
  if (c && c.camLook) c.camLook.copy(pose.look);
  lastPose.pos.copy(pose.pos); lastPose.look.copy(pose.look); lastPose.fov = pose.fov;
  lastSet.pos.copy(CAM.position); lastSet.quat.copy(CAM.quaternion);
}
function blendTo(mode, dur) { if (blend.mode === mode) return; blend.mode = mode; blend.t = 0; blend.dur = RM ? 0 : dur; blend.pos.copy(CAM.position); blend.look.copy(lastPose.look.lengthSq() ? lastPose.look : new V3(0, 4, 0)); blend.fov = CAM.fov; }
function blended(pose, dt) {
  if (blend.dur <= 0 || blend.t >= blend.dur) return pose; blend.t += dt; const w = ease('inout', blend.t / blend.dur);
  return { ...pose, pos: blend.pos.clone().lerp(pose.pos, w), look: blend.look.clone().lerp(pose.look, w), fov: lerp(blend.fov, pose.fov, w) };
}

/* ---------- capture shots ---------- */
const SHOTC = new WeakMap(), FIRED = new WeakMap();
function monotoneMap(ts) { // Fritsch-Carlson: normalised time -> key index, smooth velocity through keys
  const n = ts.length; if (n < 2) return () => 0;
  const dl = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) dl.push(1 / Math.max(1e-6, ts[i + 1] - ts[i]));
  m[0] = dl[0]; m[n - 1] = dl[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = (dl[i - 1] + dl[i]) / 2;
  return u => { u = clamp(u, ts[0], ts[n - 1]); let i = 0; while (i < n - 2 && u > ts[i + 1]) i++; const h = ts[i + 1] - ts[i], s = (u - ts[i]) / Math.max(1e-6, h);
    const h00 = 2 * s ** 3 - 3 * s * s + 1, h10 = s ** 3 - 2 * s * s + s, h01 = -2 * s ** 3 + 3 * s * s, h11 = s ** 3 - s * s;
    return h00 * i + h10 * h * m[i] + h01 * (i + 1) + h11 * h * m[i + 1]; };
}
function crScalar(vals, p) { const n = vals.length; if (n === 1) return vals[0]; const i = clamp(Math.floor(p), 0, n - 2), w = p - i; const g = k => vals[clamp(k, 0, n - 1)];
  const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2); return .5 * ((2 * p1) + (-p0 + p2) * w + (2 * p0 - 5 * p1 + 4 * p2 - p3) * w * w + (-p0 + 3 * p1 - 3 * p2 + p3) * w * w * w); }
function compileSpline(cam) {
  const ks = cam.keys; const ts = ks.map((k, i) => k.t !== undefined ? k.t : i / Math.max(1, ks.length - 1));
  const P = ks.map(k => arr(k.pos)), Lk = ks.map(k => arr(k.look));
  const mk = c => c.length > 1 ? new THREE.CatmullRomCurve3(c, false, 'centripetal') : null;
  return { ts, map: monotoneMap(ts), pc: mk(P), lc: mk(Lk), P, Lk, mm: ks.map(k => k.mm || (k.fov ? fov2mm(k.fov) : 35)), fs: ks.map(k => k.fstop || 4), fo: ks.map(k => k.focus || 0), roll: ks.map(k => (k.roll || 0) * D2R) };
}
function shake(t, amp) { if (RM || !amp) return [0, 0]; return [amp * (Math.sin(t * 1.7) * .6 + Math.sin(t * 3.9 + 1.3) * .3 + Math.sin(t * 7.3 + .4) * .1), amp * (Math.sin(t * 1.3 + 2.1) * .6 + Math.sin(t * 4.7 + .7) * .3 + Math.sin(t * 8.9) * .1)]; }
function resolveTarget(name) {
  const R = C.refs; if (!name || name === 'player') return R.player; if (name === 'ball') return R.ball; if (name === 'cart') return R.cart;
  const [k, i] = String(name).split(':'); if (k === 'traffic') return (R.traffic || [])[+i || 0] || R.cart; if (k === 'person') return (R.PEOPLE || [])[+i || 0]; if (k === 'match') return (R.allP || [])[+i || 0];
  return R.player;
}
function roomPose(roomId, view) {
  const I = C.interiors, a = I && I.active; let cams = null;
  if (a && a.id === roomId && a.cameras) { cams = a.cameras; ROOMCAM[roomId] = cams; }
  else cams = ROOMCAM[roomId];
  const p = cams && (cams[view] || Object.values(cams)[0]);
  return { pose: p || BM[{ 'owner-office': 'office-window', suites: 'suite-balcony', 'locker-room': 'tunnel-locker', 'media-center': 'press-podium' }[roomId]], ready: !!(a && a.id === roomId) };
}
function runShotActions(shot, cam, tShot) {
  if (!cam.actions) return; let s = FIRED.get(shot); if (!s) FIRED.set(shot, s = new Set());
  cam.actions.forEach((a, i) => { if (s.has(i) || tShot < (a.at || 0)) return;
    // playMatch is retried on the virtual clock (every 0.25 s) until the match is live: a room exit/fade or a modal
    // can swallow the first call, and a trailer without its kickoff is useless. Gives up (with a warning) after 6 s.
    if (a.do === 'playMatch') { const g = window.__game; if (g && g.live) { s.add(i); return; }
      const k = 'pm' + i; if (s[k] !== undefined && tShot - s[k] < .25) return;
      if (s[k + 'n'] === undefined) s[k + 'n'] = tShot; if (tShot - s[k + 'n'] > 6) { s.add(i); console.warn('[cameras] playMatch never kicked off'); return; }
      s[k] = tShot;
      const cap = window.__capture && window.__capture.active ? window.__capture : null, from = a.from || null;
      try {
        if (cap && C.interiors && C.interiors.active) {   // capture: leave the room (fade) first, then reseed + kick off in the same task
          if (!s[k + 'x']) { s[k + 'x'] = 1; C.interiors.exit().then(() => { try { cap.reseed(1); C.playMatch({ from }); } catch (e) { console.warn('[cameras] action', a, e); } }); }
        } else { if (cap) cap.reseed(1); C.playMatch({ from }); }
      } catch (e) { console.warn('[cameras] action', a, e); } return; }
    s.add(i);
    try { if (false) ; else if (a.do === 'photo') photoToggle(!!a.value); else if (a.do === 'openPanel') C.openPanel(a.value); } catch (e) { console.warn('[cameras] action', a, e); } });
}
// Phase 8: capture-only cosmetic seat fill. A shot may set cam.crowdFill (0..1): seats of the visible tiers are
// filled with a fixed hash (deterministic) on top of whatever the match attendance shows. Gameplay state (attendance,
// economy, scoreboard) is untouched; only the legacy crowd instance matrices that the crowd renderer mirrors change.
// Re-applied if the game rewrites the matrices (kickoff setCrowd). The next refreshStadium/setCrowd restores them.
const CFILL = { ver: -1, fill: -1 };
function applyCrowdFill(fill) {
  const R = C.refs, M = R.crowd, P = R.crowdAll; if (!M || !P || !(fill > 0)) return;
  if (M.instanceMatrix.version === CFILL.ver && CFILL.fill === fill) return;
  const up = R.upper || [], a = M.instanceMatrix.array, m4 = new THREE.Matrix4();   // seat rows: base y < 12, upper tiers y ~12.4 / 15.6 / 18.8
  for (let i = 0; i < P.length; i++) {
    const p = P[i], L = p[1] > 18 ? 3 : p[1] > 15 ? 2 : p[1] > 12 ? 1 : 0; if (L && !(up[L - 1] && up[L - 1].visible)) continue; if (a[i * 16] > .01) continue;
    const h = Math.sin(i * 91.7 + 3.1) * 43758.5453, r = h - Math.floor(h); if (r >= fill) continue;
    M.setMatrixAt(i, m4.makeTranslation(p[0], p[1], p[2]));
  }
  M.instanceMatrix.needsUpdate = true; CFILL.ver = M.instanceMatrix.version; CFILL.fill = fill;
}
function shotPose(name, tShot, shot) {
  const cam = (shot && shot.cam) || {}, dur = Math.max(1e-3, (shot && shot.dur) || 1), u = tShot / dur;
  runShotActions(shot, cam, tShot);
  if (cam.crowdFill && window.__capture && window.__capture.active) try { applyCrowdFill(cam.crowdFill); } catch (e) { console.warn('[cameras] crowdFill', e); }
  let pose = null, ready = true;
  if (name === 'spline') {
    let K = SHOTC.get(cam); if (!K) SHOTC.set(cam, K = compileSpline(cam));
    const n = K.P.length, p = K.map(ease(cam.ease || 'inout', u)), w = p / Math.max(1, n - 1);
    const pos = K.pc ? K.pc.getPoint(clamp(w, 0, 1)) : K.P[0].clone(), look = K.lc ? K.lc.getPoint(clamp(w, 0, 1)) : K.Lk[0].clone();
    const mm = crScalar(K.mm, p), fs = crScalar(K.fs, p), fo = crScalar(K.fo, p);
    pose = { pos, look, fov: mm2fov(mm), roll: crScalar(K.roll, p), dof: { mm, fstop: fs, focus: fo > 0 ? fo : 0 } };
  } else if (name === 'track') {
    const ob = resolveTarget(cam.target); const a = cam.from || { offset: [3, 1.2, 4], look: [0, 1, -4] }, b = cam.to || a, w = ease(cam.ease || 'inout', u);
    const off = arr(a.offset).lerp(arr(b.offset), w), lo = arr(a.look).lerp(arr(b.look), w), q = ob.getWorldQuaternion(new THREE.Quaternion()), o = ob.getWorldPosition(new V3());
    const mm = lerp(a.mm || cam.mm || 35, b.mm || cam.mm || 35, w);
    pose = { pos: off.applyQuaternion(q).add(o), look: lo.applyQuaternion(q).add(o), fov: mm2fov(mm), dof: { mm, fstop: cam.fstop || 2.8 } };
  } else if (name === 'room') {
    const I = C.interiors, act = I && I.active;
    if (cam.path && act && act.id === cam.room && act[cam.path] && act[cam.path].keys) {   // room-authored spline, e.g. locker-room walkout
      const keys = act[cam.path].keys.map(k => ({ t: k.t, pos: k.pos, look: k.look, mm: fov2mm(k.fov || 50), fstop: cam.fstop || 2.8 }));
      let K = SHOTC.get(act[cam.path]); if (!K) SHOTC.set(act[cam.path], K = compileSpline({ keys }));
      const p = K.map(ease(cam.ease || 'inout', u)), w = p / Math.max(1, K.P.length - 1), mm = crScalar(K.mm, p);
      pose = { pos: K.pc.getPoint(clamp(w, 0, 1)), look: K.lc.getPoint(clamp(w, 0, 1)), fov: mm2fov(mm), dof: { mm, fstop: cam.fstop || 2.8 } };
      ready = true;
    } else {
    const r = roomPose(cam.room, cam.view); ready = r.ready; const b = r.pose || { pos: [0, 2, 0], look: [0, 2, -5], fov: 50 };
    const pos = arr(b.pos).clone(), look = arr(b.look).clone(), dir = look.clone().sub(pos).normalize(), w = ease(cam.ease || 'inout', u);
    if (cam.offset) pos.add(arr(cam.offset));
    if (cam.push) pos.addScaledVector(dir, cam.push * w);
    if (cam.rise) pos.y += cam.rise * w;
    const mm = cam.mm ? lerp(cam.mm, cam.mmEnd || cam.mm, w) : fov2mm(b.fov || 50);
    pose = { pos, look, fov: mm2fov(mm), dof: { mm, fstop: cam.fstop || 2.8, focus: cam.focus || 0 } };
    }
  } else if (name === 'crowd') pose = crowdPose(tShot, dur);
  else if (name === 'orbit') {
    const ctr = arr(cam.center || [0, 6, 0]), w = ease(cam.ease || 'linear', u), ang = (cam.start || 0) * D2R + (cam.sweep || 40) * D2R * w;
    const rad = lerp(cam.radius || 120, cam.radiusEnd || cam.radius || 120, w), h = lerp(cam.height || 60, cam.heightEnd || cam.height || 60, w);
    const mm = lerp(cam.mm || 35, cam.mmEnd || cam.mm || 35, w);
    pose = { pos: new V3(ctr.x + Math.sin(ang) * rad, h, ctr.z + Math.cos(ang) * rad), look: ctr, fov: mm2fov(mm), dof: { mm, fstop: cam.fstop || 5.6 } };
  } else if (name === 'director' || name === 'replay' || name === 'game') {
    shotIsDirector = true; pose = null;                                       // override() already placed the camera this tick
  } else if (BM[name]) { const b = BM[name]; pose = { pos: arr(b.pos), look: arr(b.look), fov: b.fov, dof: null }; }
  // finishing: handheld shake, overlay
  if (pose && cam.shake) { const [sx, sy] = shake(tShot, cam.shake); const d = pose.pos.distanceTo(pose.look); const right = new V3().subVectors(pose.look, pose.pos).cross(new V3(0, 1, 0)).normalize(); pose.look.addScaledVector(right, sx * d * D2R).add(new V3(0, sy * d * D2R, 0)); }
  const fi = shot.fadeIn || 0, fo = shot.fadeOut || 0;
  let fade = 0; if (fi > 0 && tShot < fi) fade = 1 - tShot / fi; if (fo > 0 && tShot > dur - fo) fade = Math.max(fade, (tShot - (dur - fo)) / fo);
  if (!ready) { fade = 1; shot._readyAt = undefined; } else if (cam.name === 'room' || name === 'room') { if (shot._readyAt === undefined) shot._readyAt = tShot; fade = Math.max(fade, 1 - (tShot - shot._readyAt) / .5); }
  shotOverlay = { wipe: shot.wipe ? clamp(tShot / .2, 0, 1) : 0, fade: clamp(fade, 0, 1), box: letterbox(shot.letterbox) };
  if (name === 'director') shotOverlay = null;   // director overlay (wipes) stays in charge, plus letterbox
  shotTick = tickN; shotDof = pose ? pose.dof : null; shotBox = letterbox(shot.letterbox);
  if (pose) { place(pose); want.replay = false; }
  return pose ? { pos: pose.pos.toArray(), look: pose.look.toArray(), fov: pose.fov } : null;
}
let shotBox = 0;

/* ---------- bookmarks (capture stills / static shots) ---------- */
const BM = {
  'main-gantry': { pos: [0, 22, 37], look: [0, 4, -8], fov: 34 },   // fix loop 1 (P2-2): far stand and roof edge in frame
  'tight-gantry': { pos: [0, 22, 37], look: [10, 1.2, -4], fov: +mm2fov(200).toFixed(2), matchOnly: true },
  'behind-goal-east': { pos: [47, 8, 0], look: [20, 1, 0], fov: +mm2fov(35).toFixed(2) },
  'behind-goal-west': { pos: [-47, 8, 0], look: [-20, 1, 0], fov: +mm2fov(35).toFixed(2) },
  'player-cam': { pos: [8, 1.6, 9], look: [8, 1.5, 0], fov: +mm2fov(85).toFixed(2) },
  'crowd-north': { pos: [2, 1.7, -20.5], look: [6, 7, -38], fov: +mm2fov(85).toFixed(2), matchOnly: true },
  'tunnel-walkout': { pos: [-2, 1.6, 25.5], look: [0, 3.5, 0], fov: +mm2fov(24).toFixed(2) },
  // fix loop 2 (visual P1-4): the office now sits at y 18 (glass z 41.5); the old pose was above its roof slab
  'office-window': { pos: [1.2, 21.5, 42.0], look: [-1, 10.5, 4], fov: +mm2fov(50).toFixed(2) },
  'suite-balcony': { pos: [48.95, 21.65, 9.0], look: [0, 2, 0], fov: +mm2fov(70).toFixed(2) },   // fix loop 2: standing eye at the rail, rail on the bottom fifth
  'tunnel-locker': { pos: [0, -38.4, 37], look: [0, -38.6, 28], fov: +mm2fov(24).toFixed(2) },
  'press-podium': { pos: [31, -38.4, 45], look: [30, -38.4, 39], fov: +mm2fov(85).toFixed(2) },
  'plaza-tele': { pos: [-3, 2.0, 126], look: [-1, 7.5, 48], fov: +mm2fov(135).toFixed(2) },   // fix loop 2 (P1-4): clear of the olive canopies
  'concessions-street': { pos: [-12, 1.8, 82], look: [-28, 2, 70], fov: +mm2fov(35).toFixed(2) },
  'stadium-approach': { pos: [4, 1.7, 96], look: [0, 9, 46], fov: +mm2fov(35).toFixed(2) },
};

/* ---------- highlights generator (from the last match log) ---------- */
export function buildHighlights(log, opt = {}) {
  log = log || DIR.log || (() => { try { return JSON.parse(localStorage.getItem(LOGKEY)); } catch (e) { return null; } })();
  const seed = opt.seed !== undefined ? opt.seed : (log && log.seed) || 7;
  const shots = [];
  shots.push({ name: 'hl-exterior-night', dur: 4, events: [{ at: 0, do: 'skipIntro' }, { at: 0, do: 'drone', value: false }, { at: 0, do: 'setNight', value: true }], letterbox: 2.39, fadeIn: .8,
    cam: { type: 'module', name: 'spline', ease: 'inout', keys: [{ t: 0, pos: [-150, 46, 175], look: [0, 12, 10], mm: 35, fstop: 5.6 }, { t: 1, pos: [-70, 24, 105], look: [0, 14, 20], mm: 50, fstop: 4 }] } });
  shots.push({ name: 'hl-locker-tunnel', dur: 3.2, events: [{ at: 0, do: 'teleport', value: [5, 46, 0] }, { at: 0, do: 'enterInterior:locker-room' }], letterbox: 2.39,
    cam: { type: 'module', name: 'room', room: 'locker-room', view: 'tunnel', push: 2.5, mm: 35, fstop: 2.8, shake: .25, actions: [{ at: 2.4, do: 'playMatch', from: 'locker-room' }] } });
  const exact = !!(log && log.capture && log.seed === seed);
  const end = log && log.end ? log.end : 37;
  // keep: kickoff, each goal (build-up, replay package), full time; skip quiet stretches (record:false)
  let keep = [[0, 5]]; if (log) (log.goals || []).forEach(g => keep.push([g.t - 4, g.t + 11])); keep.push([(log && log.ft) ? log.ft - 1 : end - 3.4, end + .4]);
  keep = keep.map(([a, b]) => [Math.max(0, a), Math.min(end + .4, b)]).sort((a, b) => a[0] - b[0]);
  const merged = []; keep.forEach(k => { const l = merged[merged.length - 1]; if (l && k[0] <= l[1] + 1) l[1] = Math.max(l[1], k[1]); else merged.push(k.slice()); });
  let t = 0; const lead = .8;   // the match starts ~0.8 s into the walk-out shot's action
  merged.forEach(([a, b], i) => {
    const sa = Math.max(0, a - (i === 0 ? lead : 0));
    if (exact && sa > t + .5) { shots.push({ name: 'hl-skip-' + i, dur: +(sa - t).toFixed(2), record: false, cam: { type: 'module', name: 'director' } }); t = sa; }
    shots.push({ name: 'hl-match-' + i, dur: +(b - t).toFixed(2), letterbox: 2.39, cam: { type: 'module', name: 'director' } }); t = b;
  });
  if (!exact) { shots.splice(2); shots.push({ name: 'hl-match-full', dur: +(end + .8).toFixed(2), letterbox: 2.39, cam: { type: 'module', name: 'director' } }); }
  shots.push({ name: 'hl-press', dur: 4.5, events: [{ at: .1, do: 'teleport', value: [29, 49, 0] }, { at: .15, do: 'enterInterior:media-center' }], letterbox: 2.39, fadeOut: .8,
    cam: { type: 'module', name: 'room', room: 'media-center', view: 'podium', mm: 85, mmEnd: 100, fstop: 2.8 } });
  return { name: 'highlights', seed, tod: 'golden', fps: 60, width: 1920, height: 1080, note: exact ? 'timed from a capture-mode match log with the same seed: record:false shots are stepped but not written' : 'no capture log for this seed: the full match is kept', log: log || null, shots };
}

/* ---------- module ---------- */
function liveEventKick(data) {
  const from = data && data.from; DIR.kick = { window: ROOMCAM['owner-office'] && (ROOMCAM['owner-office'].window || Object.values(ROOMCAM['owner-office'])[0]), balcony: ROOMCAM.suites && (ROOMCAM.suites.balcony || Object.values(ROOMCAM.suites)[0]) };
  DIR.init = false; RP.frames = []; RP.active = false; DIR.lastAtt = null; DIR.deferred = null;
  // movie pass: the default opener is the full match intro (aerial -> roof -> bowl -> tunnel mouth), timed to end ~0.7 s
  // before the first scripted attack (2.4..7.5 s). Room openers keep their own short shots. All hand off on an eased crane.
  const g = window.__game, avail = g && g.live ? timeToNextAttack(g.live) : 99;
  const first = from === 'locker-room' ? { type: 'walkout', dur: 3.2 } : from === 'owner-office' ? { type: 'window', dur: 3 } : from === 'suites' ? { type: 'suite', dur: 3 }
    : avail >= 3.1 ? { type: 'matchIntro', dur: clamp(avail - .7, 2.4, 7.5) } : { type: 'establish', dur: 3 };
  startPlan(RM ? [{ type: 'main' }] : [first, { type: 'main', blendIn: first.type === 'matchIntro' ? 1.4 : 1.0 }]);
  DIR.log = { opp: data && data.opp, from: from || null, t0: simT, goals: [], capture: !!(window.__capture && window.__capture.active), seed: (window.__capture && window.__capture.active && +new URLSearchParams(location.search).get('capture')) || null, end: null, ft: null };
}

export default {
  name: 'cameras',
  get bookmarks() { return BM; },
  mm2fov, fov2mm, buildHighlights,
  /** replay state for other modules (characters may scale animation by rate while active) */
  get replay() { return { active: RP.active, rate: RP.rate, sourceTime: RP.srcT }; },
  /** add an Object3D whose transform is recorded/replayed with the match (e.g. a skinned stand-in that is not a child of a legacy player) */
  registerReplayTarget(o) { if (o) RP.extra.add(o); },
  unregisterReplayTarget(o) { RP.extra.delete(o); },
  get matchLog() { return DIR.log; },
  get director() { return { seg: DIR.cur ? DIR.cur.type : null, wipe: DIR.wipe, replay: RP.active, frames: RP.frames.length }; },
  get photo() { return PH.on; },
  /** test hook: follow/letterbox/focus internals (read-only numbers) */
  get debug() { return { simT, box: LB.x, focus: FOC.v.x, coll: F.coll.x, hit: F.lastF, az: F.az.x, drag: F.drag, boxes: COL.boxes.length, seg: DIR.cur && DIR.cur.type, segDur: DIR.cur && DIR.cur.dur }; },
  segHit(a, b, r = .4) { return segHit(arr(a), arr(b), r); },
  get _col() { return COL; },
  /** a scripted camera shot (shot list / bookmark) placed the camera within the last tick */
  get shotActive() { return shotTick >= tickN - 1 && shotTick > 0; },
  setPhoto(on) { photoToggle(!!on); },
  /** live director: force a shot type for N seconds (tests / stills): main tight behind player crowd walkout establish */
  force(type, dur = 3, extra = {}) { startPlan([{ type, dur, side: 1, who: 1, ...extra }, { type: 'main' }]); },
  rebuildCollision() { buildColliders(); },

  async init(ctx) {
    C = ctx; E = ctx.engine; CAM = ctx.camera; RM = !!ctx.reducedMotion; tier = ctx.quality();
    Object.assign(DOF0, { aperture: E.dof ? E.dof.aperture : .0001, maxblur: E.dof ? E.dof.maxblur : .005, auto: true, focus: E.dof ? E.dof.focus : 20 });
    try { const I = ctx.interiors; if (I && I.DOORS) I.DOORS.forEach(d => d.module().catch(() => {})); } catch (e) {}
    bindInput();
    E.onBeforeRender(() => {
      try {
        const mine = CAM.position.distanceToSquared(lastSet.pos) < 1e-8 && CAM.quaternion.angleTo(lastSet.quat) < 1e-6;
        const shotNow = shotTick === tickN;
        if (mine) {
          applyDOF(shotNow && !shotIsDirector ? shotDof : want.dof, lastPose.pos, lastPose.look);
          let ov = want.overlay; if (shotNow && shotOverlay) ov = shotOverlay; else if (shotNow) ov = { ...want.overlay, box: Math.max(want.overlay.box, shotBox) };
          applyOverlay(ov);
          if (want.replay && (!shotNow || shotIsDirector)) applyReplayPose();
        } else {
          if (dofMine) { E.setDOF({ auto: true, aperture: DOF0.aperture, maxblur: DOF0.maxblur }); dofMine = false; }
          applyOverlay({ wipe: 0, fade: 0, box: 0 });
        }
      } catch (e) { console.warn('[cameras] beforeRender', e); }
    });
    window.__cams = this;
  },

  update(dt, t, ctx) {
    simT += dt;
    if (!COL.built || (COL.next > 0 && simT > COL.next)) { buildColliders(); COL.next = COL.next < 5 ? 10 : -1; }
    const g = window.__game, live = g && g.live;
    if (live) { RP.acc += dt; while (RP.acc >= 1 / RP.hz) { RP.acc -= 1 / RP.hz; recordFrame(); } }
    if (DIR.deferred && !DIR.deferred.frames && simT >= DIR.deferred.goalT + .4) DIR.deferred.frames = RP.frames.slice();
    if (HOLD.pose) { HOLD.t += dt; const pl = C.refs.player.position; if (HOLD.t > HOLD.dur || (HOLD.anchor && pl.distanceTo(HOLD.anchor) > .6)) HOLD.pose = null; }
  },

  onEvent(type, data, ctx) {
    if (type === 'kickoff') liveEventKick(data || {});
    else if (type === 'goal') onGoal(data || {});
    else if (type === 'fulltime') {
      const g = window.__game, L = g && g.live, win = L && L.sc[0] > L.sc[1];
      if (DIR.log) DIR.log.ft = +(simT - DIR.log.t0).toFixed(2);
      if (!RM && DIR.deferred && DIR.deferred.frames) { const q = DIR.deferred; DIR.deferred = null; startPlan([{ type: 'replayTight', dur: 2.3, wipeIn: true, src: q.goalT - .45, rate: .25, carrier: q.carrier, frames: q.frames }]); }
      else if (!RM) startPlan(win ? [{ type: 'player', dur: 1.3, who: DIR.scorer > 0 && DIR.scorer < 11 ? DIR.scorer : 9, wipeIn: RP.active }, { type: 'crowd', dur: 1.4 }] : [{ type: 'main', dur: .1, wipeIn: RP.active }, { type: 'crowd', dur: 2.6 }]);
    } else if (type === 'matchEnd') {
      RP.active = false; restoreReplayPose();
      if (DIR.log) { DIR.log.end = +(simT - DIR.log.t0).toFixed(2); DIR.log.result = data ? { gf: data.gf, ga: data.ga, opp: data.opp } : null; try { localStorage.setItem(LOGKEY, JSON.stringify(DIR.log)); } catch (e) {} }
    } else if (type === 'interiorEnter') { if (data && data.room && data.room.cameras) ROOMCAM[data.id] = data.room.cameras; }
    else if (type === 'interiorExit') { HOLD.pose = null; COL.next = simT + .5; }
    else if (type === 'interiorUse') {
      const cams = ROOMCAM[data.id]; const p = cams && (data.id === 'media-center' ? (cams['podium-close'] || cams.podium) : null);
      if (p) { HOLD.pose = { pos: arr(p.pos), look: arr(p.look), fov: p.fov || mm2fov(85), dof: { mm: fov2mm(p.fov || mm2fov(85)), fstop: 2.8 } }; HOLD.t = 0; HOLD.dur = 8; HOLD.anchor = C.refs.player.position.clone(); }
    } else if (type === 'start') { INTRO.t = -1; F.init = false; }
    else if (type === 'quality') { tier = data && data.tier; }
  },

  setQuality(t) { tier = t; },
  setTimeOfDay() {},

  override(c, ctx) {
    tickN++; restoreReplayPose();
    want.dof = null; want.overlay = { wipe: 0, fade: 0, box: 0 }; want.replay = false; shotIsDirector = false;
    const dt = c.dt || 0; let pose = null;
    if (PH.on && !(window.__capture && window.__capture.active)) { blendTo('photo', 0); pose = photoPose(); }
    else if (c.mode === 'live' && c.live) {
      blendTo('live', 0); pose = livePose(c, dt);
      want.replay = RP.active; if (DIR.wipe >= 0) want.overlay.wipe = DIR.wipe;
    } else {
      if (RP.active) RP.active = false; if (DIR.init) liveSnap();
      if (c.mode === 'follow') { const p = followPose(c, dt); blendTo('follow', blend.mode === 'intro' ? 0 : 1.1); pose = blended(p, dt); }
      else if (c.mode === 'intro') { if (RM) return false; blendTo('intro', 0); pose = introPose(c, dt); }
      else if (c.mode === 'drone') { stepLetterbox(0, dt); want.overlay.box = LB.x > 1e-3 ? LB.x : 0; blendTo('drone', 0); F.init = false; const f = mm2fov(35); if (Math.abs(CAM.fov - f) > 1e-3) { CAM.fov = f; CAM.updateProjectionMatrix(); } lastPose.look.copy(c.camLook); return false; }
      else if (c.mode === 'interior') { F.init = false; blendTo('interior', 0); if (HOLD.pose) pose = HOLD.pose; else { stepLetterbox(0, dt); want.overlay.box = LB.x > 1e-3 ? LB.x : 0; lastPose.look.copy(c.camLook); return false; } }
      else return false;
    }
    if (!pose) { stepLetterbox(0, dt); return false; }
    // letterbox: 2.39:1 eases in for cut-scenes (game intro, match intro, replays, player/crowd cams, press hold), out for play
    const seg = c.mode === 'live' && c.live ? (DIR.pending || DIR.cur) : null;
    const cine = c.mode === 'intro' || (seg && CINE_SEGS.has(seg.type)) || (c.mode === 'interior' && HOLD.pose);
    stepLetterbox(cine && !PH.on ? letterbox(2.39) : 0, dt);
    want.overlay.box = LB.x > 1e-3 ? LB.x : 0;
    want.dof = rackFocus(pose, dt);
    place(pose, c);
    return true;
  },

  shot(name, tShot, shot) { try { return shotPose(name, tShot, shot || {}); } catch (e) { console.warn('[cameras] shot', name, e); return null; } },
};
