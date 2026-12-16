// Deterministic capture for offline video (/game-capture-video).
// window.__capture.setup({width,height,quality:'cinematic',seed,samples,shutter,motionBlur,hideUI})
//                .play(shotList) -> {frames, duration}
//                .step(dt=1/60, {grab}) -> renders exactly one output frame; with grab:true returns a PNG data URL
//                .done()
// In capture mode only: the game clock is virtual (no wall time), Math.random is a seeded PRNG,
// setTimeout/clearTimeout run on the virtual clock, rAF stops driving the game, UI is hidden.
// Every run with the same seed + shot list + save state produces identical frames.
import * as THREE from 'three';

/** Shared clock. main.js reads clock.now() everywhere it used performance.now(). */
export const clock = { capture: false, vnow: 0, now() { return this.capture ? this.vnow : performance.now(); } };

// Boot-time capture mode: index.html?capture=<seed> seeds Math.random and freezes the clock before any game code
// runs (this module is evaluated before main.js's body), so NPC/fan/traffic placement is identical on every run.
const _nativeRandom = Math.random;
const _qp = new URLSearchParams(location.search);
export const BOOT_CAPTURE = _qp.has('capture') ? (+_qp.get('capture') || 1) : null;
const _origTimers = { setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window) };
const _vt = { list: [], id: 1 };
let _busyProbe = () => false;   // set by installCapture: timers created while a room is entering/exiting are tagged
function vSetTimeout(fn, ms = 0, ...args) {
  // Phase 8 fix: short timers created while a room is entering/exiting are polls/yields (three.js compileAsync polls
  // shader status every 10 ms). They run on the real clock so they never advance the virtual clock.
  if ((+ms || 0) <= 50 && _busyProbe()) return _origTimers.setTimeout(fn, ms, ...args) + 1e9;
  const id = _vt.id++; _vt.list.push({ id, at: clock.vnow + (+ms || 0), room: _busyProbe() && (+ms || 0) <= 1000 && (+ms || 0) > 50, fn: typeof fn === 'function' ? () => fn(...args) : () => {} }); return id; }
function vClearTimeout(id) { if (id > 1e9) { _origTimers.clearTimeout(id - 1e9); return; } _vt.list = _vt.list.filter(t => t.id !== id); }
function runTimers() { for (;;) { _vt.list.sort((a, b) => a.at - b.at || a.id - b.id); const t = _vt.list[0]; if (!t || t.at > clock.vnow) break; _vt.list.shift(); try { t.fn(); } catch (e) { console.warn('[capture] timer', e); } } }

export function mulberry32(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Default camera bookmarks (world units; north = -z). cameras.js may add more via `bookmarks` export.
export const BOOKMARKS = {
  'drone-day': { pos: [118, 72, 104], look: [0, 4, 0], fov: 45 },
  'street-plaza': { pos: [6, 3.2, 128], look: [0, 6, 40], fov: 53 },
  'stadium-exterior': { pos: [-38, 9, 96], look: [0, 14, 30], fov: 40 },
  'stadium-gate': { pos: [0, 2.4, 78], look: [0, 10, 46], fov: 53 },
  'pitch-broadcast': { pos: [0, 22, 36], look: [0, 4, -8], fov: 34 },
  'behind-goal': { pos: [-44, 8, 0], look: [0, 1, 0], fov: 53 },
  'skyline-night': { pos: [-215, 75, 225], look: [0, 12, 0], fov: 35 },
  'marketing-tower': { pos: [-60, 20, 70], look: [-92, 30, 24], fov: 45 },
  'ring-road': { pos: [140, 2.2, 140], look: [100, 3, 127], fov: 40 },
};

const ease = { linear: x => x, smooth: x => x * x * (3 - 2 * x), inout: x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 };
const HALTON = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

if (BOOT_CAPTURE !== null) { Math.random = mulberry32(BOOT_CAPTURE); clock.capture = true; clock.vnow = 0; window.setTimeout = vSetTimeout; window.clearTimeout = vClearTimeout; }

export function installCapture(api) {
  const { engine, cam, bus, tick, resetClock, actions, getState, modules, roomBusy } = api;
  if (roomBusy) _busyProbe = () => { try { return !!roomBusy(); } catch (e) { return false; } };
  const orig = { random: _nativeRandom, setTimeout: _origTimers.setTimeout, clearTimeout: _origTimers.clearTimeout, tier: null, size: null };
  let cfg = null, shots = null, tShot = 0, shotIdx = 0, firedEvents = new Set(), frame = 0, camOverride = null;
  const v3 = a => new THREE.Vector3(a[0], a[1], a[2]);


  function advance(dt, render) { clock.vnow += dt * 1000; runTimers(); tick(clock.vnow, { render: false }); applyShotCamera(); if (render) engine.render(dt); }

  function poseFromBookmark(name) { const all = Object.assign({}, BOOKMARKS, modules.cameras && modules.cameras.bookmarks || {}); return all[name] || null; }

  function applyShotCamera() {
    let pose = camOverride;
    const shot = shots && shots.shots[shotIdx];
    if (!pose && shot && shot.cam) {
      const c = shot.cam, u = Math.min(1, tShot / Math.max(1e-6, shot.dur));
      if (c.type === 'bookmark') pose = poseFromBookmark(c.name);
      else if (c.type === 'path' && c.keys && c.keys.length) {
        const ks = c.keys, e = ease[c.ease || 'smooth'] || ease.smooth;
        let i = 0; while (i < ks.length - 2 && u > ks[i + 1].t) i++;
        const a = ks[i], b = ks[Math.min(i + 1, ks.length - 1)], span = Math.max(1e-6, b.t - a.t), w = ks.length === 1 ? 0 : e(Math.min(1, Math.max(0, (u - a.t) / span)));
        pose = { pos: v3(a.pos).lerp(v3(b.pos), w).toArray(), look: v3(a.look).lerp(v3(b.look), w).toArray(), fov: (a.fov || 45) + ((b.fov || a.fov || 45) - (a.fov || 45)) * w };
      } else if (c.type === 'orbit') {
        const ang = (c.start || 0) + (c.speed || .1) * tShot; const ctr = c.center || [0, 4, 0];
        pose = { pos: [ctr[0] + Math.sin(ang) * c.radius, c.height, ctr[2] + Math.cos(ang) * c.radius], look: ctr, fov: c.fov || 40 };
      } else if (c.type === 'module' && modules.cameras && modules.cameras.shot) {
        pose = modules.cameras.shot(c.name, tShot, shot) || null;
      } // type 'game' -> leave the game camera as tick() set it
    }
    if (pose) {
      cam.position.fromArray(pose.pos); cam.lookAt(v3(pose.look)); if (pose.fov && cam.fov !== pose.fov) { cam.fov = pose.fov; cam.updateProjectionMatrix(); }
      if (engine.settings.dof === 'always' || (shot && shot.dof)) engine.setDOF({ enabled: true, target: v3(pose.look), ...(shot && shot.dof || {}) });
    }
  }

  // fix loop 1 (visual P1-3): a room enter/exit runs on the virtual clock; let it finish (fade, import, precompile)
  // before the shot clock moves on, so no frame is captured from a half-built or still-black room
  // Phase 8 fix: the old loop advanced one virtual frame (and a full game tick) per real event-loop turn, so the
  // number of ticks spent here depended on how fast the room's import()/compileAsync finished in wall time. That
  // shifted Math.random and the clock, and the same seed gave different kickoffs and goals run to run. Now virtual
  // frames advance only toward short timers that the room itself scheduled (fades, <= 1 s); while the room waits on
  // real async work (module import, shader compile) we wait in real time with the virtual clock frozen.
  async function settleRooms() {
    if (!roomBusy) return; let n = 0, idle = 0;
    while (roomBusy() && n < 1200) {
      const due = _vt.list.some(t => t.room);
      if (due || idle > 4000) {   // idle cap (~20 s real): fall back to the old behaviour rather than hang
        if (!due && idle === 4001) console.warn('[capture] room settle: real-time wait cap hit, advancing virtual clock (non-deterministic)');
        n++; clock.vnow += 1000 / 60; runTimers(); tick(clock.vnow, { render: false }); await new Promise(r => orig.setTimeout(r, 0));
        if (!due) idle++;
      } else { idle++; await new Promise(r => orig.setTimeout(r, 5)); }
    }
    if (n || idle) applyShotCamera();
  }

  function runEvents() {
    const shot = shots && shots.shots[shotIdx]; if (!shot || !shot.events) return;
    shot.events.forEach((ev, i) => {
      const k = shotIdx + ':' + i; if (firedEvents.has(k) || tShot < (ev.at || 0)) return; firedEvents.add(k);
      const [name, arg] = String(ev.do).split(':');
      try {
        if (name === 'tod') actions.tod(arg || ev.value);
        else if (name === 'teleport') actions.teleport(...ev.value);
        else if (name === 'enterInterior') actions.enterInterior(arg || ev.value);
        else if (name === 'emit') bus.emit(arg, ev.value);
        else if (name === 'playMatch') { if (!getState().live) { api2.reseed(1); actions.playMatch(); } }
        else if (actions[name]) actions[name](ev.value);
        else console.warn('[capture] unknown event', ev.do);
      } catch (e) { console.warn('[capture] event', ev.do, e); }
    });
  }

  let lastSeed = null;
  const api2 = {
    bookmarks: BOOKMARKS,
    get seed() { return lastSeed; },
    /** Reseed the capture PRNG from the run seed + a salt. Used right before kickoff so the match (goal minutes are drawn
     *  at kickoff) is identical at every quality tier and sample count; per-tick Math.random use differs between tiers. */
    reseed(salt = 0) { if (!clock.capture) return; Math.random = mulberry32(((lastSeed || 1) * 2654435761 + salt * 40503) >>> 0); },
    get frame() { return frame; },
    get active() { return clock.capture; },
    setup(o = {}) {
      cfg = { width: 1920, height: 1080, quality: 'cinematic', seed: 1, samples: 8, shutter: .5, motionBlur: true, hideUI: true, ...o };
      if (engine.reducedMotion) cfg.motionBlur = false;
      orig.tier = engine.tier;
      if (BOOT_CAPTURE === null) { clock.vnow = 0; resetClock(0); } clock.capture = true; frame = 0;
      Math.random = mulberry32(cfg.seed);
      window.setTimeout = vSetTimeout; window.clearTimeout = vClearTimeout;
      engine.capture = true;
      if (engine.tier !== cfg.quality) engine.setQuality(cfg.quality, { silent: true });
      engine.setFixedSize(cfg.width, cfg.height);
      if (cfg.hideUI) document.body.classList.add('capture');
      return { width: cfg.width, height: cfg.height, quality: engine.tier, samples: cfg.samples };
    },
    /** shotList: {seed, tod, shots:[{dur, tod?, cam:{type:'path'|'bookmark'|'orbit'|'game'|'module', ...}, dof?, events:[{at, do, value}]}]} */
    play(list) {
      if (!cfg) this.setup();
      shots = typeof list === 'string' ? { shots: [{ dur: 5, cam: { type: 'bookmark', name: list } }] } : list;
      if (shots.seed !== undefined) Math.random = mulberry32(shots.seed);
      lastSeed = shots.seed !== undefined ? shots.seed : cfg.seed;
      shotIdx = 0; tShot = 0; firedEvents = new Set(); camOverride = null;
      // Phase 8 fix: a fresh profile boots with the #intro modal open, which blocks playMatch (open() guard), so no
      // kickoff ever happened in capture. Start the game (same as the Start button) before shot 0 and skip the intro crane.
      if (document.querySelector('#intro.on') && actions.startGame) { try { actions.startGame(); actions.skipIntro && actions.skipIntro(); } catch (e) { console.warn('[capture] startGame', e); } }
      if (shots.tod) actions.tod(shots.tod);
      const duration = shots.shots.reduce((a, s) => a + (s.dur || 0), 0);
      if (shots.shots[0] && shots.shots[0].tod) actions.tod(shots.shots[0].tod);
      return { frames: Math.round(duration * 60), duration };
    },
    /** Hold the camera at a pose until cleared: setCamera({pos,look,fov}) / setCamera(null). */
    setCamera(p) { camOverride = p; },
    goto(name) { const p = poseFromBookmark(name); camOverride = p; return !!p; },
    /** Advance exactly dt seconds of game time and render one output frame. Returns a Promise (await it). */
    async step(dt = 1 / 60, o = {}) {
      if (!cfg) this.setup();
      while (engine.pending) await engine.pending; // lighting/HDRI swaps land on a fixed frame regardless of load speed
      if (shots) {
        runEvents();
        const s = shots.shots[shotIdx];
        if (s && tShot >= s.dur && shotIdx < shots.shots.length - 1) { shotIdx++; tShot = 0; const ns = shots.shots[shotIdx]; if (ns.tod) actions.tod(ns.tod); runEvents(); }
        await settleRooms(); while (engine.pending) await engine.pending;
      }
      const N = Math.max(1, cfg.samples | 0), mb = cfg.motionBlur && N > 1;
      if (N === 1) { advance(dt, true); }
      else {
        // shutter-open sub-steps rendered into the accumulator (motion blur + jittered supersampling)
        engine.accumBegin();
        const open = mb ? dt * cfg.shutter : 0, sub = open / N;
        for (let k = 0; k < N; k++) {
          if (mb) { clock.vnow += sub * 1000; runTimers(); tick(clock.vnow, { render: false }); applyShotCamera(); }
          else if (k === 0) { advance(dt, false); }
          else applyShotCamera();
          const i = frame * N + k + 1; engine.accumAdd(N, HALTON(i, 2) - .5, HALTON(i, 3) - .5);
        }
        if (mb) { clock.vnow += (dt - open) * 1000; runTimers(); tick(clock.vnow, { render: false }); }
        engine.accumEnd();
      }
      tShot += dt; frame++;
      if (o.grab) return engine.renderer.domElement.toDataURL('image/png');
    },
    state() { return { frame, vnow: clock.vnow, shot: shotIdx, tShot, ...getState() }; },
    done() {
      clock.capture = false; engine.capture = false; resetClock(performance.now());
      Math.random = orig.random; window.setTimeout = orig.setTimeout; window.clearTimeout = orig.clearTimeout;
      _vt.list.forEach(t => orig.setTimeout(t.fn, 0)); _vt.list = [];
      engine.setFixedSize(null); if (orig.tier && orig.tier !== engine.tier) engine.setQuality(orig.tier, { silent: true });
      engine.setDOF({ enabled: false, target: null });
      document.body.classList.remove('capture'); cfg = null; shots = null; camOverride = null;
      return { frames: frame };
    },
  };
  window.__capture = api2;
  return api2;
}
