// audio.js  (owner: game-audio-designer)
// Layered, spatial, fully procedural sound for Owner Mode. No audio files: every bed and one-shot is synthesised
// from seeded noise, oscillators, formant filters and procedural impulse responses (see design/audio-notes.md).
//
// Architecture
//   Director (pure JS, runs every frame, needs no AudioContext): reads the camera, ball, player, vehicles and
//   game events, decides crowd excitement, ambience, engines, footsteps, chants. It emits *cues*.
//   Synth (Web Audio graph, builds on any BaseAudioContext): turns cues into sound. The live game uses the
//   legacy AudioContext (ctx.refs.audioCtx()) routed into the legacy master gain, so the Sound on/off toggle mutes
//   it. During __capture the cues are logged with virtual-clock timestamps; renderOffline()/renderWAV() replay the
//   log through the same Synth on an OfflineAudioContext, so the trailer WAV matches the frames exactly.
//
// Legacy triggers stay: main.js still calls cheer/groan/ding/boom/fail and updAudio. This module adds the
// realistic layers on top and responds to the same moments (kickoff, goal, fulltime, missions, vehicles).
import { clock } from './capture.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, k) => a + (b - a) * k;
const r3 = v => Math.round(v * 1000) / 1000;
function mulberry32(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// vowel formants (Hz) used for crowd voices
const V = { a: [760, 1150, 2500], ah: [820, 1250, 2650], o: [560, 860, 2450], u: [330, 840, 2250], e: [530, 1800, 2500], i: [320, 2150, 2900], ei: [470, 1950, 2600] };
// original chant patterns: beats; v = sung syllable [beat, vowel, semitone, length], c = clap, d = drum
const CHANTS = [
  { bpm: 116, len: 8, reps: 3, ev: [['v', 0, 'o', 0, .9], ['v', 1, 'e', 0, .7], ['v', 2, 'ah', 4, 1.6], ['c', 4], ['c', 4.5], ['c', 5], ['d', 0], ['d', 2], ['d', 4], ['d', 5]] },
  { bpm: 132, len: 8, reps: 2, ev: [['d', 0], ['c', 0], ['d', 1], ['c', 1], ['d', 2], ['c', 2], ['d', 3], ['c', 3], ['v', 4, 'o', 0, 3.2], ['v', 7.3, 'ei', 5, .6]] },
  { bpm: 124, len: 8, reps: 2, ev: [['v', 0, 'a', 0, .45], ['v', .5, 'a', 2, .45], ['v', 1, 'a', 4, .45], ['v', 1.5, 'a', 5, .9], ['v', 2.5, 'a', 4, .45], ['v', 3, 'a', 2, .45], ['v', 3.5, 'o', 0, 1.4], ['d', 0], ['d', 2], ['c', 5.5], ['c', 6], ['c', 6.5], ['d', 6]] },
  // celebration: fast stomp + rising shout
  { bpm: 140, len: 4, reps: 4, ev: [['d', 0], ['d', 1], ['c', 1.5], ['d', 2], ['d', 3], ['c', 3.5], ['v', 0, 'ei', 0, 1.6], ['v', 2, 'o', 3, 1.6]] },
];
const AMB = { // ambience weights per time of day
  day: { trf: .9, city: .55, wind: .5, sea: .75, crk: 0, birds: 1, gulls: .55, horn: .6, siren: 0, plaza: 1 },
  golden: { trf: 1, city: .7, wind: .6, sea: .85, crk: .12, birds: .6, gulls: .7, horn: .7, siren: .2, plaza: 1 },
  dusk: { trf: .75, city: .75, wind: .45, sea: .9, crk: .6, birds: .18, gulls: .2, horn: .4, siren: .5, plaza: .7 },
  night: { trf: .4, city: .55, wind: .6, sea: 1, crk: 1, birds: 0, gulls: 0, horn: .15, siren: .6, plaza: .4 },
};
const ROOMS = { // interior room tone, occlusion of the outside, reverb, footstep surface
  'owner-office': { lp: 900, occ: .32, hvac: .05, hvacF: 260, hiss: .004, hum: .002, babble: 0, buzz: 0, rev: [.7, 5.5, 5200], step: 'carpet', amb: 'beep' },
  'suites': { lp: 1300, occ: .42, hvac: .035, hvacF: 300, hiss: .003, hum: .0015, babble: .03, buzz: 0, rev: [.9, 4.5, 6000], step: 'wood', amb: 'glass' },
  'locker-room': { lp: 220, occ: .55, hvac: .04, hvacF: 220, hiss: .002, hum: .003, babble: 0, buzz: .006, rev: [1.9, 2.6, 7500], step: 'tile', amb: 'drip' },
  'media-center': { lp: 320, occ: .22, hvac: .045, hvacF: 240, hiss: .004, hum: .0025, babble: .018, buzz: .002, rev: [.8, 5, 5500], step: 'carpet', amb: 'shutter' },
};
const STEP = { stone: [1900, .9, 95, .018, 1], tile: [3300, 1.6, 150, .012, 1.15], wood: [950, 1.3, 115, .028, .9], carpet: [480, .6, 80, .035, .55], grass: [2600, .35, 70, .05, .5] };

/* ======================================================================================================
   Deterministic buffers (seeded noise beds, applause, crickets, sea, modulators). Cached per context.
   ====================================================================================================== */
const BUFS = new WeakMap();
function seamless(chs, n) { // crossfade tail into head so loops have no click; returns arrays shortened by n
  return chs.map(d => { const L = d.length - n, o = new Float32Array(L); o.set(d.subarray(0, L)); for (let i = 0; i < n; i++) { const k = i / n; o[i] = d[i] * k + d[L + i] * (1 - k); } return o; });
}
function toBuffer(ac, chs, sr) { const b = ac.createBuffer(chs.length, chs[0].length, sr || ac.sampleRate); chs.forEach((d, i) => b.copyToChannel(d, i)); return b; }
function makeBuffers(ac) {
  if (BUFS.has(ac)) return BUFS.get(ac);
  const sr = ac.sampleRate, R = mulberry32(0xA0D10), N = Math.round(sr * 4), X = Math.round(sr * .05);
  const gen = (fn, sec = 4, ch = 2) => { const out = []; for (let c = 0; c < ch; c++) { const d = new Float32Array(Math.round(sr * sec) + X); fn(d, c); out.push(d); } return toBuffer(ac, seamless(out, X)); };
  const white = gen(d => { for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1; });
  const pink = gen(d => { let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0; for (let i = 0; i < d.length; i++) { const w = R() * 2 - 1; b0 = .99886 * b0 + w * .0555179; b1 = .99332 * b1 + w * .0750759; b2 = .969 * b2 + w * .153852; b3 = .8665 * b3 + w * .3104856; b4 = .55 * b4 + w * .5329522; b5 = -.7616 * b5 - w * .016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * .5362) * .11; b6 = w * .115926; } });
  const brown = gen(d => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + .02 * (R() * 2 - 1)) / 1.02; d[i] = l * 3.2; } let m = 0; for (let i = 0; i < d.length; i++) m += d[i]; m /= d.length; for (let i = 0; i < d.length; i++) d[i] -= m; });
  // slow modulators at 8 kHz: integer cycles per loop -> seamless
  const modGen = (sec, k0, k1) => { const msr = 8000, L = sec * msr, d = new Float32Array(L), parts = []; for (let k = k0; k <= k1; k++) parts.push([k / sec, R() * 6.283, 1 / Math.sqrt(k)]); let mx = 0; for (let i = 0; i < L; i++) { let s = 0; const t = i / msr; for (const [f, p, a] of parts) s += a * Math.sin(6.283 * f * t + p); d[i] = s; mx = Math.max(mx, Math.abs(s)); } for (let i = 0; i < L; i++) d[i] /= mx; return toBuffer(ac, [d], msr); };
  const mod = modGen(8, 6, 40), slow = modGen(32, 1, 8);
  // applause: thousands of resonant clap grains
  const applause = gen((d, c) => { const L = d.length; for (let g = 0; g < 4600; g++) { const at = (R() * L) | 0, f = 900 + R() * 1900, r = .93 + R() * .04, w = 6.283 * f / sr, c1 = 2 * r * Math.cos(w), c2 = -r * r, amp = Math.exp((R() - .5) * 1.6) * .05, dec = sr * (.003 + R() * .004); let y1 = 0, y2 = 0; for (let i = 0; i < 520; i++) { const x = (R() * 2 - 1) * Math.exp(-i / dec) * amp, y = x + c1 * y1 + c2 * y2; y2 = y1; y1 = y; d[(at + i) % L] += y; } } });
  // crickets: pulse trains around 4.4-5.2 kHz, loop-aligned periods
  const crickets = gen((d, c) => { const sec = d.length / sr; for (let k = 0; k < 7; k++) { const f = 4300 + R() * 900, per = 4 / Math.round(4 / (.42 + R() * .3)), ph = R() * per, amp = (.15 + R() * .35) * (c ? R() * .8 + .2 : R() * .8 + .2), pulses = 3 + ((R() * 2) | 0); for (let g = ph; g < sec; g += per) for (let p = 0; p < pulses; p++) { const s0 = Math.round((g + p * .028) * sr), pl = Math.round(.014 * sr); for (let i = 0; i < pl; i++) { const j = (s0 + i) % d.length; d[j] += Math.sin(6.283 * f * (s0 + i) / sr) * Math.sin(Math.PI * i / pl) * amp; } } } });
  // sea: two wave cycles per 16 s, time-varying low-pass noise (rumble -> crash hiss -> wash)
  const sea = gen((d, c) => { const L = d.length, sec = L / sr, waves = c ? [[0, 7.4], [7.4, 8.6]] : [[1.3, 8.3], [9.6, 7.7]]; let y = 0, y2 = 0; for (let i = 0; i < L; i++) { const t = i / sr; let amp = .18; for (const [s, T] of waves) { let ph = ((t - s) % sec + sec) % sec / T; if (ph < 1) amp += ph < .38 ? Math.pow(ph / .38, 2) * .9 : .9 * Math.exp(-(ph - .38) * 4.2); } const cut = 180 + 2600 * amp * amp, a = 1 - Math.exp(-6.283 * cut / sr); y += a * ((R() * 2 - 1) - y); y2 += .02 * (y - y2); d[i] = (y * amp * 1.6 + y2 * 2.5) * .7; } }, 16);
  const B = { white, pink, brown, mod, slow, applause, crickets, sea };
  BUFS.set(ac, B); return B;
}
// procedural impulse response: early reflections + damped diffuse tail
function makeIR(ac, dur, decay, damp, seed) {
  const sr = ac.sampleRate, L = Math.round(sr * dur), R = mulberry32(seed), chs = [0, 1].map(() => new Float32Array(L));
  chs.forEach(d => { let y = 0; for (let i = 0; i < L; i++) { const t = i / sr, cut = lerp(11000, damp, Math.min(1, t / dur * 1.5)), a = 1 - Math.exp(-6.283 * cut / sr); y += a * ((R() * 2 - 1) - y); d[i] = y * Math.exp(-t * decay) * (t < .004 ? t / .004 : 1); }
    for (let k = 0; k < 8; k++) { const j = Math.round(sr * (.006 + R() * .05)); if (j < L) d[j] += (R() - .5) * .9 * Math.exp(-k * .25); } });
  let e = 0; chs.forEach(d => { for (let i = 0; i < L; i++) e += d[i] * d[i]; }); const n = 1 / Math.sqrt(e / 2 + 1e-9) * .9; chs.forEach(d => { for (let i = 0; i < L; i++) d[i] *= n; });
  return toBuffer(ac, chs);
}

/* ======================================================================================================
   Synth: the Web Audio graph. Works on a live AudioContext or an OfflineAudioContext.
   ====================================================================================================== */
class Synth {
  constructor(ac, dest, o) {
    this.ac = ac; this.o = o; this.t0 = ac.currentTime; this.B = makeBuffers(ac); this.last = new Map(); this.srcs = []; this.hiP = []; this.IR = {};
    this.tier = o.tier || 'high';
    const g = this.G.bind(this);
    this.out = g(o.volume == null ? 1 : o.volume);
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .22;
    const trim = g(.85), lim = ac.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .08;
    this.out.connect(comp); comp.connect(trim); trim.connect(lim); lim.connect(dest); this.comp = comp;
    this.ui = g(1); this.ui.connect(this.out);
    // exterior bus -> occlusion low-pass -> occlusion gain -> out ; plus outdoor/stadium reverb send
    this.ext = g(1); this.extLP = this.F('lowpass', 20000, .5); this.extOcc = g(1);
    this.ext.connect(this.extLP); this.extLP.connect(this.extOcc); this.extOcc.connect(this.out);
    this.extVerb = ac.createConvolver(); this.extVerb.buffer = makeIR(ac, 2.4, 2.6, 2400, 77); this.extSend = g(.12);
    this.ext.connect(this.extSend); this.extSend.connect(this.extVerb); this.extVerb.connect(this.extLP);
    // interior bus (room tone, footsteps, room one-shots) -> dry + room reverb
    this.int = g(1); this.intVerb = ac.createConvolver(); this.intSend = g(.4);
    this.int.connect(this.out); this.int.connect(this.intSend); this.intSend.connect(this.intVerb); this.intVerb.connect(this.out);
    this.room = null; this.roomNodes = [];
    this.buildCrowd(); this.buildAmbience(); this.buildCars(); this.buildVehicle();
    this.setTier(this.tier);
  }
  // ---- helpers
  G(v = 1) { const n = this.ac.createGain(); n.gain.value = v; return n; }
  F(type, f, Q = .7, gain = 0) { const n = this.ac.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = Q; n.gain.value = gain; return n; }
  ch(...n) { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; }
  loop(buf, off = 0, rate = 1) { const s = this.ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(this.t0, off % buf.duration); this.srcs.push(s); return s; }
  src(buf, when, dur, off = 0, rate = 1) { const s = this.ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; s.start(when, off % Math.max(.01, buf.duration - dur * rate - .05)); s.stop(when + dur + .05); return s; }
  O(type, f, when, dur) { const o = this.ac.createOscillator(); o.type = type; o.frequency.value = f; o.start(when); o.stop(when + dur + .05); return o; }
  pan(p, ref = 10, roll = 1, hi = false) { const n = this.ac.createPanner(); n.panningModel = hi && this.hrtf ? 'HRTF' : 'equalpower'; n.distanceModel = 'inverse'; n.refDistance = ref; n.rolloffFactor = roll; n.maxDistance = 10000; if (p) { n.positionX.value = p[0]; n.positionY.value = p[1]; n.positionZ.value = p[2]; } if (hi) this.hiP.push(n); return n; }
  env(param, when, a, peak, hold, rel) { param.setValueAtTime(0, when); param.linearRampToValueAtTime(peak, when + a); param.setTargetAtTime(0, when + a + hold, Math.max(.005, rel / 4)); return when + a + hold + rel; }
  set(key, param, v, when, tc) { const o = this.last.get(key); if (o !== undefined && Math.abs(o - v) <= 1e-4 + Math.abs(v) * .004) return; this.last.set(key, v); param.setTargetAtTime(v, when, tc); }
  setTier(t) { this.tier = t; this.hrtf = t === 'high' || t === 'cinematic'; this.hiP = this.hiP.filter(p => { try { p.panningModel = this.hrtf ? 'HRTF' : 'equalpower'; return true; } catch (e) { return false; } }); if (this.hiP.length > 64) this.hiP = this.hiP.slice(-32); this.extSend.gain.value = t === 'low' ? 0 : .12; this.intSend.gain.value = t === 'low' ? .15 : .4; }
  setVolume(v, when) { this.out.gain.setTargetAtTime(v, when, .05); }
  // ---- persistent beds
  buildCrowd() {
    const { RX, RZ } = this.o.stadium, B = this.B, g = this.G.bind(this);
    const pos = [[0, 11, -(RZ + 12)], [0, 11, RZ + 12], [-(RX + 14), 11, 0], [RX + 14, 11, 0]];
    this.stands = pos.map((p, i) => {
      const pn = this.pan(p, 35, 1), bus = g(1); bus.connect(pn); pn.connect(this.ext);
      const murG = g(0), roarG = g(0), applG = g(0);
      // murmur: pink noise in the speech band, amplitude-modulated like many conversations
      const am = g(.62), amd = g(.38); this.ch(this.loop(B.mod, i * 1.93), amd, am.gain);
      this.ch(this.loop(B.pink, i * .83), this.F('bandpass', 470 + i * 25, .7), this.F('peaking', 1100, 1, 4), am, murG, bus);
      // roar: shouted "ah" colour
      const am2 = g(.7), am2d = g(.3); this.ch(this.loop(B.mod, 4.1 + i * 2.7, 1.6), am2d, am2.gain);
      const rn = this.loop(B.white, i * .61); const rb = this.F('bandpass', 980, .8), rp = this.F('peaking', 2600, 1.2, 6);
      this.ch(rn, rb, rp, am2, roarG, bus);
      this.ch(this.loop(B.applause, i * .91), this.F('highshelf', 3000, .7, -3), applG, bus);
      const fx = g(1), dl = this.ac.createDelay(.1); dl.delayTime.value = .006 + i * .011; this.ch(fx, dl, bus);
      return { p, pn, murG, roarG, applG, fx };
    });
    const ap = [RX * .78 + 8, 11, -(RZ * .78 + 8)]; const apn = this.pan(ap, 30, 1); apn.connect(this.ext); this.awayFx = g(1); this.awayFx.connect(apn);
    // plaza / concourse murmur (roam)
    const pp = this.o.plaza; const ppn = this.pan([pp[0], 2, pp[1]], 22, 1); ppn.connect(this.ext); this.plazaG = g(0);
    const pam = g(.6), pamd = g(.4); this.ch(this.loop(B.mod, 2.2, .8), pamd, pam.gain);
    this.ch(this.loop(B.pink, 1.7), this.F('bandpass', 520, .8), this.F('peaking', 1300, 1, 3), pam, this.plazaG, ppn);
  }
  buildAmbience() {
    const B = this.B, g = this.G.bind(this);
    this.trfG = g(0); this.ch(this.loop(B.brown, .3), this.F('lowpass', 320, .6), this.F('highpass', 35, .7), this.trfG, this.ext);
    this.trfHiG = g(0); this.ch(this.loop(B.pink, 2.9), this.F('bandpass', 900, .5), this.trfHiG, this.ext); // distant tyre hiss
    this.cityG = g(0); this.ch(this.loop(B.brown, 1.3, .7), this.F('lowpass', 140, .7), this.cityG, this.ext);
    const hum = this.O('sine', 49, this.t0, 1e6); const humG = g(.08); this.ch(hum, humG, this.cityG); this.srcs.push(hum);
    // wind: band-pass sweeping with a slow modulator
    const wb = this.F('bandpass', 380, .6), wm = g(160); this.ch(this.loop(B.slow, 3), wm, wb.frequency);
    const wam = g(.55), wamd = g(.45); this.ch(this.loop(B.slow, 17, 1.3), wamd, wam.gain);
    this.windG = g(0); this.ch(this.loop(B.pink, 2.1), wb, wam, this.windG, this.ext);
    // sea: placed on the nearest point of the coast line (south harbour), updated with the listener
    this.seaPn = this.pan([0, 0, this.o.seaZ], 70, 1); this.seaG = g(0); this.ch(this.loop(B.sea, 0), this.F('highshelf', 5000, .7, -4), this.seaG, this.seaPn, this.ext);
    this.crkG = g(0); this.ch(this.loop(B.crickets, 0), this.F('highpass', 2500, .7), this.crkG, this.ext);
  }
  carVoice(hi) {
    const B = this.B, g = this.G.bind(this), t0 = this.t0, pn = this.pan(null, 7, 1.1, hi); pn.connect(this.ext);
    const o1 = this.O('sawtooth', 60, t0, 1e6), o2 = this.O('sawtooth', 120, t0, 1e6), o3 = this.O('sine', 30, t0, 1e6); o2.detune.value = 9; this.srcs.push(o1, o2, o3);
    const lp = this.F('lowpass', 500, 1.2), engG = g(0), m2 = g(.35), m3 = g(.6);
    o1.connect(lp); this.ch(o2, m2, lp); this.ch(o3, m3, lp); this.ch(lp, engG, pn);
    const tireG = g(0); this.ch(this.loop(B.white, this.srcs.length * .37), this.F('bandpass', 650, .7), tireG, pn);
    return { pn, o1, o2, o3, lp, engG, tireG };
  }
  buildCars() { this.cars = []; for (let i = 0; i < 9; i++) this.cars.push(this.carVoice(false)); }
  buildVehicle() {
    const v = this.carVoice(true), g = this.G.bind(this), t0 = this.t0;
    // electric cart: motor whine + gear hum
    const w1 = this.O('sine', 300, t0, 1e6), w2 = this.O('triangle', 600, t0, 1e6); this.srcs.push(w1, w2);
    const wg = g(0), w2g = g(.25); w1.connect(wg); this.ch(w2, w2g, wg); wg.connect(v.pn);
    // growl under load: noise at the firing frequency band
    const gr = this.F('bandpass', 200, 2), grG = g(0); this.ch(this.loop(this.B.pink, 3.3), gr, grG, v.pn);
    this.veh = { ...v, w1, w2, wg, gr, grG };
  }
  // ---- continuous cue application
  listener(c, when, tc) {
    const L = this.ac.listener, [p, f, u] = [c.p, c.f, c.u];
    if (L.positionX) { const s = (k, prm, v) => this.set(k, prm, v, when, tc); s('lx', L.positionX, p[0]); s('ly', L.positionY, p[1]); s('lz', L.positionZ, p[2]); s('fx', L.forwardX, f[0]); s('fy', L.forwardY, f[1]); s('fz', L.forwardZ, f[2]); s('ux', L.upX, u[0]); s('uy', L.upY, u[1]); s('uz', L.upZ, u[2]); }
    else { L.setPosition(...p); L.setOrientation(...f, ...u); }
    const sp = this.seaPn; this.set('sx', sp.positionX, p[0], when, .5);
  }
  mix(m, when, tc) {
    const SW = [1, 1, 1.12, .9];
    this.stands.forEach((s, i) => { this.set('m' + i, s.murG.gain, m.mur * SW[i] * .5, when, tc); this.set('r' + i, s.roarG.gain, m.roar * SW[i] * .55, when, tc); this.set('a' + i, s.applG.gain, m.appl * SW[i] * .9, when, tc); });
    this.set('pl', this.plazaG.gain, m.plaza * .22, when, tc);
    this.set('trf', this.trfG.gain, m.trf * .1, when, tc); this.set('trh', this.trfHiG.gain, m.trf * .02, when, tc);
    this.set('city', this.cityG.gain, m.city * .07, when, tc); this.set('wind', this.windG.gain, m.wind * .07, when, tc);
    this.set('sea', this.seaG.gain, m.sea * .3, when, tc); this.set('crk', this.crkG.gain, m.crk * .05, when, tc);
    this.set('occ', this.extOcc.gain, m.occ, when, .12); this.set('lp', this.extLP.frequency, m.lp, when, .12);
    if (this.tier !== 'low') this.set('vs', this.extSend.gain, m.verb, when, .3);
  }
  carsCue(c, when, tc) {
    c.v.forEach((a, i) => { const v = this.cars[i]; if (!v) return; const [x, y, z, f, gn, tire] = a;
      if (gn > .001) { this.set('cx' + i, v.pn.positionX, x, when, tc); this.set('cy' + i, v.pn.positionY, y, when, tc); this.set('cz' + i, v.pn.positionZ, z, when, tc); this.engineF(v, 'c' + i, f, 0, when, tc); }
      this.set('cg' + i, v.engG.gain, gn * .14, when, tc); this.set('ct' + i, v.tireG.gain, gn * tire * .1, when, tc); });
  }
  engineF(v, k, f, load, when, tc) { this.set(k + 'f1', v.o1.frequency, f, when, tc); this.set(k + 'f2', v.o2.frequency, f * 2, when, tc); this.set(k + 'f3', v.o3.frequency, f * .5, when, tc); this.set(k + 'lp', v.lp.frequency, 160 + f * 3.5 + load * 1700, when, tc); }
  vehCue(c, when, tc) {
    const v = this.veh, [x, y, z] = c.p || [0, 0, 0];
    this.set('vx', v.pn.positionX, x, when, tc); this.set('vy', v.pn.positionY, y, when, tc); this.set('vz', v.pn.positionZ, z, when, tc);
    const car = c.kind === 'car', on = c.gain;
    this.engineF(v, 'v', c.f || 30, c.load || 0, when, tc);
    this.set('vg', v.engG.gain, car ? on * (.16 + c.load * .12) : 0, when, tc);
    this.set('vgr', v.grG.gain, car ? on * c.load * .08 : 0, when, tc); this.set('vgf', v.gr.frequency, (c.f || 30) * 3, when, tc);
    this.set('vt', v.tireG.gain, on * Math.min(1, c.speed / 30) * .12, when, tc);
    const cs = c.speed || 0; this.set('vw1', v.w1.frequency, 190 + cs * 42, when, tc); this.set('vw2', v.w2.frequency, (190 + cs * 42) * 2.01, when, tc);
    this.set('vw', v.wg.gain, car ? 0 : on * (.012 + Math.min(1, cs / 30) * .05), when, tc);
  }
  setRoom(id, when) {
    const old = this.roomNodes; this.roomNodes = []; old.forEach(n => { try { n.g.gain.setTargetAtTime(0, when, .15); n.s.forEach(s => s.stop(when + 1.2)); } catch (e) {} });
    this.room = id; const cfg = ROOMS[id]; if (!cfg) return;
    if (!this.IR[id]) this.IR[id] = makeIR(this.ac, cfg.rev[0], cfg.rev[1], cfg.rev[2], id.length * 131);
    try { this.intVerb.buffer = this.IR[id]; } catch (e) {}
    const g = this.G.bind(this), B = this.B, s = [], rg = g(0); rg.gain.setTargetAtTime(1, when + .2, .3); rg.connect(this.int);
    const lp = (src, f, gain) => { const n = g(gain); s.push(src); this.ch(src, this.F('lowpass', f, .7), n, rg); };
    lp(this.loopAt(B.brown, when, id.length * .7), cfg.hvacF, cfg.hvac);
    const hs = this.loopAt(B.pink, when, 1.1); s.push(hs); this.ch(hs, this.F('highpass', 5000, .7), g(cfg.hiss), rg);
    const h1 = this.O('sine', 60, when, 1e6), h2 = this.O('sine', 180, when, 1e6); s.push(h1, h2); this.ch(h1, g(cfg.hum), rg); this.ch(h2, g(cfg.hum * .4), rg);
    if (cfg.buzz) { const bz = this.O('sawtooth', 120, when, 1e6); s.push(bz); this.ch(bz, this.F('bandpass', 2400, 4), g(cfg.buzz), rg); this.ch(bz, this.F('bandpass', 240, 3), g(cfg.buzz * .8), rg); }
    if (cfg.babble) { const am = g(.6), amd = g(.4), m = this.loopAt(B.mod, when, 3.3, .9), p = this.loopAt(B.pink, when, 2.6); s.push(m, p); this.ch(m, amd, am.gain); this.ch(p, this.F('bandpass', 460, .9), this.F('peaking', 1200, 1, 3), am, g(cfg.babble), rg); }
    this.roomNodes.push({ g: rg, s });
  }
  loopAt(buf, when, off = 0, rate = 1) { const s = this.ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(when, off % buf.duration); return s; }
  apply(c, when, tc = .06) {
    switch (c.name) {
      case 'listener': return this.listener(c, when, Math.min(tc, .03));
      case 'mix': return this.mix(c.m, when, tc);
      case 'cars': return this.carsCue(c, when, tc);
      case 'veh': return this.vehCue(c, when, tc);
      case 'room': return this.setRoom(c.room, when);
      default: { const fn = SFX[c.name]; if (fn) try { fn(this, when, c.gain, c.p, mulberry32(c.seed || 1), c.a || {}); } catch (e) { console.warn('[audio] sfx', c.name, e); } }
    }
  }
  // destination for a one-shot: spatial panner into the right bus, or the UI bus
  dest(p, o = {}) {
    if (!p) return o.ui ? this.ui : this.room && o.room ? this.int : this.ext;
    const pn = this.pan(p, o.ref || 10, o.roll || 1, !!o.hi); pn.connect(this.room && o.room ? this.int : this.ext); return pn;
  }
  stands_(o) { // connect node to stand fx inputs with weights [N,S,W,E]
    const w = o || [1, 1, 1, 1], gs = []; this.stands.forEach((s, i) => { if (w[i] > 0) { const n = this.G(w[i]); n.connect(s.fx); gs.push(n); } }); const m = this.G(1); gs.forEach(n => m.connect(n)); return m;
  }
  // crowd voices: detuned sawtooth chorus + breath noise through a vowel formant bank
  voices(when, dest, R, o) {
    const n = this.tier === 'low' ? Math.max(4, o.n >> 1) : o.n, dur = o.dur, out = this.G(0); out.connect(dest);
    const end = o.envSkip ? when + dur : this.env(out.gain, when, o.a, o.peak, o.hold, o.rel);
    const vw = V[o.vowel], fbs = vw.map((f, k) => { const bp = this.F('bandpass', f, [3.2, 4.5, 6][k]); const gk = this.G([1, .55, .28][k]); this.ch(bp, gk, out); if (o.vowel2) bp.frequency.setTargetAtTime(V[o.vowel2][k], when + (o.vt || .4), .3); return bp; });
    const sum = this.G((o.tone == null ? .5 : o.tone) / Math.sqrt(n)); fbs.forEach(b => sum.connect(b));
    const lfo = this.O('sine', 4.8 + R() * 1.6, when, dur), lg = this.G(o.vib || 22); lfo.connect(lg);
    const oscs = []; for (let i = 0; i < n; i++) { const f = o.lo * Math.pow(o.hi / o.lo, R()), os = this.O('sawtooth', f, when, dur), d0 = (R() - .5) * (o.spread || 45); os.detune.value = d0; lg.connect(os.detune);
      (o.glide || []).forEach(([dt, st]) => os.detune.setTargetAtTime(d0 + st * 100, when + dt, o.gtc || .25)); os.connect(sum); oscs.push({ os, f }); }
    const ns = this.src(this.B.white, when, dur, R() * 3), ng = this.G(o.noise == null ? 1 : o.noise); this.ch(ns, ng); fbs.forEach(b => ng.connect(b));
    const bb = this.F('bandpass', 1500, .5), bg = this.G((o.noise == null ? 1 : o.noise) * .25); this.ch(ng, bb, bg, out);
    return { out, oscs, fbs, end };
  }
}

/* ======================================================================================================
   One-shot sounds. Signature: (synth, when, gain, pos|null, rng, args)
   ====================================================================================================== */
const SFX = {
  whistle(S, w, gain, p, R, a) { // referee pea whistle
    const d = S.dest(p, { ref: 18, hi: true }), blasts = a.blasts || [[0, .35]];
    blasts.forEach(([dt, len]) => { const t = w + dt, f0 = 2950 + R() * 300, o = S.O('sine', f0, t, len + .1), o2 = S.O('sine', f0 * 2, t, len + .1), lfo = S.O('sine', 34 + R() * 10, t, len + .1);
      const fm = S.G(140), am = S.G(.62), amd = S.G(.38); S.ch(lfo, fm); fm.connect(o.frequency); fm.connect(o2.detune); S.ch(lfo, amd, am.gain);
      const eg = S.G(0); S.env(eg.gain, t, .012, gain * .5, len, .06); const g2 = S.G(.12); o.connect(am); S.ch(o2, g2, am); S.ch(am, eg, d);
      const br = S.src(S.B.white, t, len + .1, R() * 3); const bg = S.G(0); S.env(bg.gain, t, .01, gain * .05, len, .05); S.ch(br, S.F('bandpass', f0, 5), bg, d); });
  },
  kick(S, w, gain, p) {
    const d = S.dest(p, { ref: 12, hi: true }), o = S.O('sine', 125, w, .2); o.frequency.exponentialRampToValueAtTime(52, w + .09);
    const g = S.G(0); S.env(g.gain, w, .002, gain * .8, .01, .12); S.ch(o, g, d);
    const n = S.src(S.B.white, w, .06, (w * 7.3) % 3); const ng = S.G(0); S.env(ng.gain, w, .001, gain * .45, .004, .03); S.ch(n, S.F('bandpass', 1500 + gain * 600, .9), ng, d);
  },
  bounce(S, w, gain, p) {
    const d = S.dest(p, { ref: 12 }), o = S.O('sine', 90, w, .15); o.frequency.exponentialRampToValueAtTime(60, w + .08); const g = S.G(0); S.env(g.gain, w, .003, gain * .5, .01, .1); S.ch(o, g, d);
    const n = S.src(S.B.white, w, .08, (w * 3.1) % 3); const ng = S.G(0); S.env(ng.gain, w, .002, gain * .3, .01, .05); S.ch(n, S.F('bandpass', 420, 1.4), ng, d);
  },
  net(S, w, gain, p) {
    const d = S.dest(p, { ref: 14, hi: true }), n = S.src(S.B.white, w, .7, (w * 5.7) % 3); const g = S.G(0); S.env(g.gain, w, .015, gain * .35, .05, .45);
    const am = S.G(.6), lfo = S.O('square', 28, w, .7), ld = S.G(.4); S.ch(lfo, ld, am.gain); S.ch(n, S.F('highpass', 1400, .7), S.F('peaking', 4000, .8, 4), am, g, d);
  },
  firework(S, w, gain, p, R) {
    const d = S.dest(p, { ref: 40, roll: .8 }), o = S.O('sine', 70, w, 1.8); o.frequency.exponentialRampToValueAtTime(28, w + .5); const g = S.G(0); S.env(g.gain, w, .004, gain * .9, .02, 1.3); S.ch(o, g, d);
    const n = S.src(S.B.brown, w, 1.5, R() * 3); const ng = S.G(0); S.env(ng.gain, w, .003, gain * .9, .05, 1.2); S.ch(n, S.F('lowpass', 260, .7), ng, d);
    // crackle tail: sparse impulses
    const sr = S.ac.sampleRate, L = Math.round(sr * 1.6), b = S.ac.createBuffer(1, L, sr), x = b.getChannelData(0);
    for (let k = 0; k < 260; k++) { const t = Math.pow(R(), 1.6) * 1.5, j = Math.round((t + .12) * sr), amp = (R() * .8 + .2) * Math.exp(-t * 1.4); for (let i = 0; i < 24 && j + i < L; i++) x[j + i] += (R() * 2 - 1) * amp * Math.exp(-i / 5); }
    const cs = S.ac.createBufferSource(); cs.buffer = b; cs.start(w); const cg = S.G(gain * .55); S.ch(cs, S.F('highpass', 1800, .7), cg, d);
  },
  step(S, w, gain, p, R, a) {
    const [f, q, th, dec, br] = STEP[a.s || 'stone'], vf = .85 + R() * .3, d = S.dest(p, { ref: 4, hi: true, room: true });
    const n = S.src(S.B.white, w, .15, R() * 3); const ng = S.G(0); S.env(ng.gain, w, .002, gain * .5 * br, .004, dec * 4); S.ch(n, S.F('bandpass', f * vf, q), ng, d);
    const o = S.O('sine', th * vf, w, .1); o.frequency.exponentialRampToValueAtTime(th * .6, w + .05); const og = S.G(0); S.env(og.gain, w, .003, gain * .45, .005, .06); S.ch(o, og, d);
    if (a.s === 'tile') { const c = S.O('sine', 2100 * vf, w + .012, .06); const cg = S.G(0); S.env(cg.gain, w + .012, .001, gain * .05, .002, .04); S.ch(c, cg, d); }
  },
  // ---- crowd
  roar(S, w, gain, p, R, a) { // big goal roar across all stands
    const big = a.big !== false, rm = a.rm;
    S.voices(w, S.stands_(), R, { n: big ? 18 : 10, lo: 165, hi: 400, vowel: 'ah', vowel2: 'a', vt: 1.2, glide: [[0, 3], [1.6, 1], [4, -2]], dur: big ? 8 : 5, a: rm ? .6 : .22, peak: gain * .55, hold: big ? 2.2 : 1, rel: big ? 4 : 2.5, tone: .45, noise: .9 });
    if (big) for (let k = 0; k < 6; k++) { const t = w + .4 + R() * 2.5, f = 2200 + R() * 1400, o = S.O('sine', f, t, .9); o.frequency.setTargetAtTime(f * (R() > .5 ? 1.15 : .85), t + .2, .2); const g = S.G(0); S.env(g.gain, t, .04, gain * .035, .25 + R() * .3, .2); S.ch(o, g, S.stands[(k % 4)].fx); }
  },
  groan(S, w, gain, p, R) { S.voices(w, S.stands_(), R, { n: 14, lo: 120, hi: 290, vowel: 'o', vowel2: 'u', vt: .5, glide: [[0, 1], [.35, -5]], gtc: .4, dur: 3.4, a: .12, peak: gain * .5, hold: .6, rel: 2.2, tone: .55, noise: .7 }); },
  ooh(S, w, gain, p, R, a) { S.voices(w, S.stands_(a.home ? [.8, .8, 1.2, .5] : [.8, .8, .5, 1.2]), R, { n: 12, lo: 140, hi: 320, vowel: 'o', vowel2: 'u', vt: .7, glide: [[0, 2], [.5, 4], [.9, -3]], dur: 2.6, a: .3, peak: gain * .45, hold: .5, rel: 1.4, tone: .55, noise: .7 }); },
  boo(S, w, gain, p, R) { const v = S.voices(w, S.stands_(), R, { n: 14, lo: 95, hi: 175, vowel: 'u', dur: 4.6, a: .5, peak: gain * .45, hold: 2.2, rel: 1.6, tone: .7, noise: .5, vib: 35 }); },
  awayCheer(S, w, gain, p, R) { S.voices(w, S.awayFx, R, { n: 8, lo: 170, hi: 380, vowel: 'ah', glide: [[0, 3], [1, 0]], dur: 4, a: .2, peak: gain * .5, hold: 1, rel: 2, tone: .45, noise: .9 }); },
  applause(S, w, gain, p, R) { // short burst on top of the applause bed (kickoff/full time)
    const g = S.G(0); S.env(g.gain, w, .25, gain * .5, 1.5, 2.5); const m = S.stands_(); S.ch(S.src(S.B.applause, w, 4.5, R() * 3), g, m);
  },
  chant(S, w, gain, p, R, a) {
    const pat = CHANTS[a.pat % CHANTS.length], beat = 60 / pat.bpm, total = pat.len * beat * pat.reps, dest = S.stands_(a.away ? [0, 0, 0, 0] : [.45, .45, 1, .2]);
    const vv = S.voices(w, dest, R, { n: 14, lo: 118, hi: 150, vowel: 'o', dur: total + .6, envSkip: true, tone: .7, noise: .45, spread: 30, vib: 12 });
    vv.out.gain.value = 0; vv.oscs.forEach((o, i) => { if (i % 3 === 2) o.f *= 2; o.os.frequency.value = o.f; });
    const g = vv.out.gain;
    for (let r = 0; r < pat.reps; r++) for (const e of pat.ev) { const tb = w + (r * pat.len + e[1]) * beat;
      if (e[0] === 'v') { const [, , vw, st, ln] = e; g.setTargetAtTime(gain * .5, tb, .035); g.setTargetAtTime(0, tb + ln * beat * .92, .07);
        vv.oscs.forEach(o => o.os.frequency.setTargetAtTime(o.f * Math.pow(2, st / 12), tb - .02, .03)); vv.fbs.forEach((b, k) => b.frequency.setTargetAtTime(V[vw][k], tb, .04)); }
      else if (e[0] === 'c') SFX.clap(S, tb, gain, null, R, { dest });
      else if (e[0] === 'd') SFX.drum(S, tb, gain, null, R, { dest: S.stands[2].fx }); }
  },
  clap(S, w, gain, p, R, a) { // a few thousand hands, loosely together
    for (let k = 0; k < 3; k++) { const t = w + k * .009 + R() * .012, n = S.src(S.B.white, t, .14, R() * 3), g = S.G(0); S.env(g.gain, t, .004, gain * .22, .006, .09); S.ch(n, S.F('bandpass', 1050 + R() * 700, 1), g, a.dest || S.ext); }
  },
  drum(S, w, gain, p, R, a) {
    const d = a.dest || S.ext, o = S.O('sine', 96, w, .4); o.frequency.exponentialRampToValueAtTime(46, w + .14); const g = S.G(0); S.env(g.gain, w, .002, gain * .7, .02, .32); S.ch(o, g, d);
    const n = S.src(S.B.white, w, .05, R() * 3), ng = S.G(0); S.env(ng.gain, w, .001, gain * .12, .003, .03); S.ch(n, S.F('lowpass', 1200, .7), ng, d);
  },
  // ---- ambience one-shots
  bird(S, w, gain, p, R, a) {
    const d = S.dest(p, { ref: 7 }), sp = a.sp || 0;
    if (sp === 0) { const n = 4 + ((R() * 6) | 0); for (let k = 0; k < n; k++) { const t = w + k * (.07 + R() * .05), f = 3400 + R() * 2400, o = S.O('sine', f, t, .1); o.frequency.exponentialRampToValueAtTime(f * (R() > .5 ? 1.45 : .62), t + .055); const g = S.G(0); S.env(g.gain, t, .006, gain * .16, .03, .03); S.ch(o, g, d); } }
    else if (sp === 1) { const n = 2 + ((R() * 3) | 0); for (let k = 0; k < n; k++) { const t = w + k * (.14 + R() * .06), o = S.O('sine', 6200, t, .09), h = S.O('sine', 12400, t, .09); o.frequency.exponentialRampToValueAtTime(3400, t + .06); h.frequency.exponentialRampToValueAtTime(6800, t + .06); const g = S.G(0); S.env(g.gain, t, .004, gain * .14, .02, .04); S.ch(o, g, d); const hg = S.G(.15); S.ch(h, hg, g); } }
    else { const pat = [[0, .45], [.62, .28], [1.0, .6]]; pat.forEach(([dt, ln]) => { const t = w + dt, o = S.O('sine', 540, t, ln + .1); o.frequency.setValueAtTime(560, t); o.frequency.linearRampToValueAtTime(470, t + ln); const g = S.G(0); S.env(g.gain, t, .06, gain * .1, ln * .6, .12); S.ch(o, S.F('lowpass', 900, .7), g, d); }); }
  },
  gull(S, w, gain, p, R) {
    const d = S.dest(p, { ref: 25 }), n = 2 + ((R() * 3) | 0);
    for (let k = 0; k < n; k++) { const t = w + k * (.32 + R() * .12), o = S.O('sawtooth', 1250, t, .4); o.frequency.setValueAtTime(1150, t); o.frequency.linearRampToValueAtTime(1650, t + .05); o.frequency.exponentialRampToValueAtTime(820, t + .3); const g = S.G(0); S.env(g.gain, t, .02, gain * .08, .12, .12); S.ch(o, S.F('bandpass', 1500, 2), S.F('peaking', 2900, 2, 6), g, d); }
  },
  horn(S, w, gain, p, R) {
    const d = S.dest(p, { ref: 15 }), len = .18 + R() * .35, two = R() > .6; [392, 494].forEach(f => { const o = S.O('square', f, w, len + .5), g = S.G(0); S.env(g.gain, w, .01, gain * .05, len, .05); if (two) S.env(g.gain, w + len + .12, .01, gain * .05, .15, .05); S.ch(o, S.F('lowpass', 2200, .7), g, d); });
  },
  pass(S, w, gain, p, R) { // distant car pass, swept across the stereo field
    const dur = 4 + R() * 2, n = S.src(S.B.pink, w, dur, R() * 3), bp = S.F('bandpass', 500, .7), sp = S.ac.createStereoPanner(), g = S.G(0), dir = R() > .5 ? 1 : -1;
    bp.frequency.setValueAtTime(450, w); bp.frequency.linearRampToValueAtTime(900, w + dur * .5); bp.frequency.linearRampToValueAtTime(420, w + dur);
    sp.pan.setValueAtTime(-.9 * dir, w); sp.pan.linearRampToValueAtTime(.9 * dir, w + dur);
    g.gain.setValueAtTime(0, w); g.gain.linearRampToValueAtTime(gain * .1, w + dur * .5); g.gain.linearRampToValueAtTime(0, w + dur); S.ch(n, bp, g, sp, S.ext);
  },
  siren(S, w, gain, p, R) { // far-off emergency vehicle, heavily filtered
    const dur = 7 + R() * 3, o = S.O('sine', 700, w, dur), g = S.G(0); for (let t = 0; t < dur; t += 3) { o.frequency.setTargetAtTime(1250, w + t, .5); o.frequency.setTargetAtTime(680, w + t + 1.5, .5); }
    g.gain.setValueAtTime(0, w); g.gain.linearRampToValueAtTime(gain * .02, w + dur * .4); g.gain.linearRampToValueAtTime(0, w + dur); S.ch(o, S.F('lowpass', 1400, .7), g, S.ext);
  },
  // ---- vehicles
  carDoor(S, w, gain, p, R) {
    const d = S.dest(p, { ref: 6, hi: true }); [0, .55].forEach((dt, k) => { const t = w + dt, n = S.src(S.B.white, t, .2, R() * 3), g = S.G(0); S.env(g.gain, t, .002, gain * (k ? .55 : .25), .01, .12); S.ch(n, S.F('lowpass', k ? 380 : 2500, .8), g, d);
      const o = S.O('sine', k ? 85 : 220, t, .15), og = S.G(0); S.env(og.gain, t, .002, gain * (k ? .5 : .12), .01, .1); S.ch(o, og, d); });
  },
  carStart(S, w, gain, p, R) {
    const d = S.dest(p, { ref: 6, hi: true }), o = S.O('sawtooth', 160, w + .7, .7), am = S.G(0), lfo = S.O('square', 11, w + .7, .7), ld = S.G(.5); S.ch(lfo, ld, am.gain);
    const g = S.G(0); S.env(g.gain, w + .7, .03, gain * .12, .45, .1); S.ch(o, S.F('lowpass', 700, .7), am, g, d);
  },
  cartOn(S, w, gain, p) { const d = S.dest(p, { ref: 6, hi: true }); [[0, 1320], [.12, 1760]].forEach(([dt, f]) => { const o = S.O('sine', f, w + dt, .12), g = S.G(0); S.env(g.gain, w + dt, .005, gain * .06, .05, .04); S.ch(o, g, d); });
    const n = S.src(S.B.white, w, .05, 1), ng = S.G(0); S.env(ng.gain, w, .001, gain * .15, .003, .02); S.ch(n, S.F('bandpass', 2500, 2), ng, d); },
  // ---- interiors
  doorInt(S, w, gain, p, R) { const d = S.ui, n = S.src(S.B.white, w, .08, R() * 3), g = S.G(0); S.env(g.gain, w, .001, gain * .2, .005, .04); S.ch(n, S.F('bandpass', 2600, 2), g, d);
    const a = S.src(S.B.pink, w + .05, .9, R() * 3), ag = S.G(0); S.env(ag.gain, w + .05, .25, gain * .12, .1, .5); S.ch(a, S.F('lowpass', 500, .7), ag, d); },
  glass(S, w, gain, p, R) { const d = S.dest(p, { room: true, ref: 5 }), f0 = 2200 + R() * 600; [1, 1.73, 2.61, 3.9].forEach((m, k) => { const o = S.O('sine', f0 * m, w, 1.2), g = S.G(0); S.env(g.gain, w, .001, gain * .05 / (k + 1), .005, .9 / (k + 1)); S.ch(o, g, d); }); },
  drip(S, w, gain, p, R) { const d = S.dest(p, { room: true, ref: 5 }), f = 900 + R() * 900, o = S.O('sine', f, w, .1); o.frequency.exponentialRampToValueAtTime(f * 1.9, w + .03); const g = S.G(0); S.env(g.gain, w, .001, gain * .12, .005, .05); S.ch(o, g, d); },
  shutter(S, w, gain, p, R, a) { const d = S.dest(p, { room: true, ref: 6 }), n = a.n || 1 + ((R() * 4) | 0); for (let k = 0; k < n; k++) { const t = w + k * (.11 + R() * .08);
      [0, .045].forEach((dt, j) => { const s = S.src(S.B.white, t + dt, .04, R() * 3), g = S.G(0); S.env(g.gain, t + dt, .001, gain * (j ? .12 : .2), .002, .02); S.ch(s, S.F('bandpass', j ? 900 : 3200, 1.5), g, d); }); } },
  locker(S, w, gain, p, R) { const d = S.dest(p, { room: true, ref: 5 }); [320, 547, 911, 1380, 2210].forEach((f, k) => { const o = S.O('sine', f * (.97 + R() * .06), w, 1), g = S.G(0); S.env(g.gain, w, .001, gain * .1 / (1 + k * .5), .005, .5 / (1 + k * .3)); S.ch(o, g, d); });
    const n = S.src(S.B.white, w, .08, R() * 3), ng = S.G(0); S.env(ng.gain, w, .001, gain * .25, .005, .05); S.ch(n, S.F('bandpass', 1800, 1), ng, d); },
  beep(S, w, gain, p) { const d = S.dest(p, { room: true, ref: 5 }); [0, .09].forEach((dt, k) => { const o = S.O('sine', k ? 1560 : 1170, w + dt, .07), g = S.G(0); S.env(g.gain, w + dt, .003, gain * .05, .04, .02); S.ch(o, g, d); }); },
  // ---- UI
  uiOpen(S, w, gain) { const o = S.O('sine', 1650, w, .06), o2 = S.O('sine', 2480, w, .05), g = S.G(0); S.env(g.gain, w, .002, gain * .07, .01, .04); o.connect(g); S.ch(o2, S.G(.4), g); g.connect(S.ui);
    const n = S.src(S.B.pink, w, .12, 1), ng = S.G(0); S.env(ng.gain, w, .03, gain * .05, .01, .06); S.ch(n, S.F('bandpass', 3000, .8), ng, S.ui); },
  uiSuccess(S, w, gain) { [[0, 659.3], [.11, 830.6], [.22, 987.8], [.36, 1318.5]].forEach(([dt, f]) => { const t = w + dt, c = S.O('sine', f, t, 1.4), m = S.O('sine', f * 3.5, t, 1.4), mg = S.G(f * 1.2), g = S.G(0); S.ch(m, mg); mg.connect(c.frequency); mg.gain.setTargetAtTime(0, t, .15); S.env(g.gain, t, .004, gain * .09, .02, 1.1); S.ch(c, g, S.ui); }); },
  uiStart(S, w, gain) { const n = S.src(S.B.pink, w, .7, 2), f = S.F('bandpass', 300, 1.2), g = S.G(0); f.frequency.exponentialRampToValueAtTime(2400, w + .45); S.env(g.gain, w, .35, gain * .08, .05, .2); S.ch(n, f, g, S.ui); },
  uiFail(S, w, gain) { const o = S.O('sine', 90, w, .5); o.frequency.exponentialRampToValueAtTime(45, w + .4); const g = S.G(0); S.env(g.gain, w, .005, gain * .18, .05, .4); S.ch(o, g, S.ui); },
};

/* ======================================================================================================
   Director: deterministic state machine that produces cues. Runs with or without an AudioContext.
   ====================================================================================================== */
const D = {};
let CTX = null, LIVE = null, LOG = [], LIVE_ERR = false;
const SEED = 0x50C3;
function resetDirector() {
  Object.assign(D, { t: 0, R: mulberry32(SEED), inMatch: false, fill: .8, hype: 45, roof: false, excite: 0, exTarget: 0, hold: 0, appl: 0, antic: 0, awayAntic: 0, dip: 0,
    tod: D.tod || 'golden', room: null, veh: null, vehKind: null, vehSpd: 0, vehAcc: 0, vehOn: 0, vehPrev: null, vehStart: 0,
    pPrev: null, stepPh: 0, ballPrev: null, ballV: null, kickCd: 0, timers: [], next: {}, chantAt: 1e9, hypeAt: 0, carPrev: [], carDist: [], lastCont: {} });
  LOG = [];
}
resetDirector();
D.tier = 'high'; D.rm = false; D.muted = true;
const QS = new URLSearchParams(location.search);
let VOLUME = clamp(+(QS.get('vol') ?? (() => { try { return localStorage.getItem('ownerMode.audio.volume'); } catch (e) { return null; } })() ?? .85) || 0, 0, 1);
if (QS.get('vol') === '0') VOLUME = 0;

const later = (dt, fn) => D.timers.push({ at: D.t + dt, fn });
function shot(name, gain, p, a) {
  const c = { t: r3(D.t), name, gain: r3(gain), p: p ? p.map(r3) : null, seed: (D.R() * 4294967295) >>> 0, a: a || null };
  if (clock.capture) LOG.push(c);
  else if (LIVE && !D.muted) LIVE.apply(c, LIVE.ac.currentTime + .005);
}
function cont(name, data, hz) {
  const c = { t: r3(D.t), name, gain: data.gain == null ? 1 : data.gain, ...data };
  if (clock.capture) { const due = D.lastCont[name]; if (due === undefined || D.t >= due) { D.lastCont[name] = D.t + 1 / hz - 1e-6; LOG.push(c); } }
  else if (LIVE && !D.muted) LIVE.apply(c, LIVE.ac.currentTime, name === 'mix' ? .08 : .05);
}
const exprnd = mean => -Math.log(1 - D.R() * .999) * mean;

function tryBuildLive() {
  if (LIVE || LIVE_ERR || !CTX) return;
  const ac = CTX.refs.audioCtx && CTX.refs.audioCtx(), master = CTX.refs.audioMaster && CTX.refs.audioMaster();
  if (!ac || !master) return;
  try {
    LIVE = new Synth(ac, master, synthOpts(D.tier, VOLUME));
    LIVE.setRoom(D.room, ac.currentTime);
    const leg = CTX.refs.audioLegacy; // optional integrator hook: {crowdG, engG} -> replaced by this module
    if (leg) [leg.crowdG, leg.engG].forEach(n => { try { n && n.disconnect(); } catch (e) {} });
  } catch (e) { console.warn('[audio] live graph failed', e); LIVE = null; LIVE_ERR = true; }
}
function synthOpts(tier, volume) {
  const st = CTX && CTX.refs.stadium || { RX0: 42, RZ0: 30 }, pl = CTX && (CTX.refs.areas || []).find(a => a.id === 'plaza');
  return { tier, volume, stadium: { RX: st.RX0, RZ: st.RZ0 }, plaza: pl ? [pl.x, pl.z] : [0, 70], seaZ: 250 };
}

// ---- per-frame
function updateDirector(dt, t, ctx) {
  if (t + .5 < D.t) { const tod = D.tod, room = D.room; resetDirector(); D.tod = tod; D.room = room; } // clock reset (capture setup)
  D.t = t; if (dt <= 0) dt = 1e-4;
  for (let i = D.timers.length - 1; i >= 0; i--) if (D.timers[i].at <= t) { const f = D.timers[i].fn; D.timers.splice(i, 1); try { f(); } catch (e) { console.warn('[audio] timer', e); } }
  if (t >= D.hypeAt) { D.hypeAt = t + 1; try { const s = ctx.state && ctx.state(); if (s) { D.hype = s.hype; D.roof = !!s.roof; } } catch (e) {} }
  const refs = ctx.refs, cam = ctx.camera;
  // listener = camera
  const q = cam.quaternion, lp = cam.position;
  const fx = -2 * (q.x * q.z + q.w * q.y), fy = -2 * (q.y * q.z - q.w * q.x), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  const ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x);
  cont('listener', { p: [r3(lp.x), r3(lp.y), r3(lp.z)], f: [r3(fx), r3(fy), r3(fz)], u: [r3(ux), r3(uy), r3(uz)] }, 30);
  const st = refs.stadium || { RX0: 42, RZ0: 30 }, inBowl = Math.pow(lp.x / (st.RX0 + 34), 2) + Math.pow(lp.z / (st.RZ0 + 28), 2) < 1 && lp.y > -5;
  const outdoors = !D.room;

  // ---- ball: kicks, bounces, near misses, attack anticipation
  const ball = refs.ball; D.kickCd -= dt;
  if (D.inMatch && ball && ball.visible) {
    const p = ball.position;
    if (D.ballPrev) { const dx = p.x - D.ballPrev.x, dz = p.z - D.ballPrev.z, jump = Math.hypot(dx, dz) > 3, vx = dx / dt, vz = dz / dt;
      if (jump) { // teleport: centre restart (whistle) or attack launch (kick next frame)
        if (Math.hypot(p.x, p.z) < .5) later(.25, () => shot('whistle', .8, [0, 1.6, 0], { blasts: [[0, .32]] }));
        D.ballV = null; D.launch = Math.abs(p.x) > 5; }
      else { const sp = Math.hypot(vx, vz);
        if (D.launch) { D.launch = false; if (sp > 5) { shot('kick', 1, [p.x, .4, p.z]); D.kickCd = .12; } }
        else if (D.ballV) { const dv = Math.hypot(vx - D.ballV.x, vz - D.ballV.z);
          if (dv > 5 && D.kickCd <= 0) { D.kickCd = .12; const wall = Math.abs(p.x) >= 32.6 || Math.abs(p.z) >= 21.6;
            if (wall) { shot('bounce', clamp(dv / 30, .2, .8), [p.x, .4, p.z]); if (Math.abs(p.x) >= 32.6 && Math.abs(p.z) < 6 && D.t > (D.next.ooh || 0)) { D.next.ooh = D.t + 6; shot('ooh', .7 + .3 * D.fill, null, { home: p.x > 0 }); D.dip = .15; } }
            else shot('kick', clamp(dv / 22, .25, 1), [p.x, .4, p.z]); } }
        const toward = sp > 12 && Math.sign(vx) === Math.sign(p.x) && Math.abs(p.x) > 8, k = toward ? clamp((Math.abs(p.x) - 8) / 26, 0, 1) : 0;
        D.antic = vx > 0 ? k : 0; D.awayAntic = vx < 0 ? k : 0;
        D.ballV = { x: vx, z: vz }; } }
    D.ballPrev = { x: p.x, z: p.z };
  } else { D.ballPrev = null; D.ballV = null; D.antic = D.awayAntic = 0; }

  // ---- crowd excitement model
  const h = D.hype / 100;
  let mur, roar, plaza;
  if (D.inMatch) {
    const base = .22 + .45 * D.fill * (.45 + .55 * h);
    D.hold = Math.max(0, D.hold - dt); D.dip = Math.max(0, D.dip - dt * .25);
    D.exTarget = D.hold > 0 ? 1 : clamp(base + .5 * D.antic - .12 * D.awayAntic - D.dip * 2, .04, 1);
    D.excite += (D.exTarget - D.excite) * (1 - Math.exp(-dt / (D.exTarget > D.excite ? .35 : 2.2)));
    mur = (.55 + .45 * D.fill) * (1 - .4 * D.excite) * (D.roof ? 1.15 : 1); roar = Math.pow(D.excite, 1.6) * (.7 + .3 * D.fill);
    // chants
    if (t >= D.chantAt) { const gap = lerp(17, 7, h) * (1.25 - .45 * D.fill); D.chantAt = t + gap + D.R() * 5; if (D.hold <= 0 && D.dip < .2) shot('chant', .5 + .4 * D.fill * (.5 + h * .5), null, { pat: (D.R() * 3) | 0 }); }
  } else {
    D.excite += (0 - D.excite) * (1 - Math.exp(-dt / 3)); mur = .1 + D.excite; roar = D.excite * .5;
  }
  D.appl *= Math.exp(-dt / 2.4);
  const W = AMB[D.tod] || AMB.golden;
  plaza = D.inMatch ? 0 : W.plaza * (.55 + .45 * h);

  // ---- ambience mix (ducked in the bowl and during matches; occluded indoors)
  const amb = (D.inMatch ? .3 : 1) * (inBowl ? .55 : 1);
  const ring = Math.min(Math.abs(130 - Math.abs(lp.x)), Math.abs(130 - Math.abs(lp.z))), trfNear = .35 + .65 * Math.exp(-ring / 45);
  const cfg = D.room ? ROOMS[D.room] : null;
  cont('mix', { m: { mur: r3(mur), roar: r3(roar), appl: r3(D.appl), plaza: r3(plaza), trf: r3(W.trf * trfNear * amb), city: r3(W.city * amb), wind: r3(W.wind * amb * (inBowl ? .6 : 1)), sea: r3(W.sea * amb), crk: r3(W.crk * amb * (inBowl ? .5 : 1)),
    occ: cfg ? cfg.occ : 1, lp: cfg ? cfg.lp : 20000, verb: inBowl ? (D.roof ? .3 : .2) : .1 } }, 20);

  // ---- ambience one-shots (outdoors, not in a live match)
  const sch = (k, rate, fn) => { if (rate <= 0) { D.next[k] = undefined; return; } if (D.next[k] === undefined) D.next[k] = t + exprnd(1 / rate); if (t >= D.next[k]) { D.next[k] = t + exprnd(1 / rate); fn(); } };
  const aRate = outdoors && !D.inMatch ? 1 : 0, rmK = D.rm ? .6 : 1;
  const around = (r0, r1, y0, y1) => { const a = D.R() * 6.283, r = lerp(r0, r1, D.R()); return [lp.x + Math.cos(a) * r, lerp(y0, y1, D.R()), lp.z + Math.sin(a) * r]; };
  sch('bird', aRate * W.birds * .45 * (inBowl ? .2 : 1), () => { const sp = D.tod === 'day' ? (D.R() < .6 ? 0 : 1) : D.tod === 'golden' ? (D.R() < .5 ? 0 : D.R() < .5 ? 1 : 2) : 2; shot('bird', .5 + D.R() * .5, around(8, 34, 3, 12), { sp }); });
  sch('gull', aRate * W.gulls * .05, () => shot('gull', .7, [lp.x + (D.R() - .5) * 120, 28 + D.R() * 20, Math.min(lp.z + 90 + D.R() * 60, 260)]));
  sch('horn', aRate * W.horn * .025 * trfNear, () => { const a = D.R() * 6.283; shot('horn', .7 * rmK, [Math.cos(a) * 130, 1, Math.sin(a) * 130]); });
  sch('pass', aRate * W.trf * .1, () => shot('pass', .4 + .6 * trfNear, null));
  sch('siren', aRate * W.siren * .008, () => shot('siren', 1, null));
  // interior room one-shots
  if (cfg) { const rate = { beep: .05, glass: .12, drip: .45, shutter: D.rm ? .03 : .08 }[cfg.amb] || 0; const pl = refs.player.position;
    sch('room', rate, () => shot(cfg.amb, .8, [pl.x + (D.R() - .5) * 8, pl.y + 1 + D.R() * 1.5, pl.z + (D.R() - .5) * 8])); } else D.next.room = undefined;

  // ---- footsteps (player on foot)
  const pl = refs.player;
  if (pl && pl.visible && !D.veh && !D.inMatch) { const pp = pl.position;
    if (D.pPrev) { const d = Math.hypot(pp.x - D.pPrev.x, pp.z - D.pPrev.z), sp = d / dt;
      if (d < 3 && sp > 1) { const run = sp > 10, per = run ? .2 : .315; D.stepPh += dt / per; if (D.stepPh >= 1) { D.stepPh -= 1; shot('step', run ? .85 : .6, [pp.x, pp.y + .1, pp.z], { s: cfg ? cfg.step : 'stone' }); } } else D.stepPh = .7; }
    D.pPrev = { x: pp.x, y: pp.y, z: pp.z }; } else D.pPrev = null;

  // ---- player vehicle
  if (D.veh) { const vp = D.veh.position;
    if (D.vehPrev) { const d = Math.hypot(vp.x - D.vehPrev.x, vp.z - D.vehPrev.z); const sp = d < 6 ? d / dt : D.vehSpd; const ns = D.vehSpd + (sp - D.vehSpd) * (1 - Math.exp(-dt / .12)); D.vehAcc += ((ns - D.vehSpd) / dt - D.vehAcc) * (1 - Math.exp(-dt / .25)); D.vehSpd = ns; }
    D.vehPrev = { x: vp.x, z: vp.z }; D.vehOn = Math.min(1, D.vehOn + dt / (D.vehKind === 'car' ? .9 : .3));
    const on = t < D.vehStart ? 0 : D.vehOn * (D.inMatch ? 0 : 1) * (D.room ? 0 : 1), s = D.vehSpd, load = clamp(.15 + D.vehAcc / 12, 0, 1);
    let f = 30; if (D.vehKind === 'car') { const tops = [0, 9, 18, 28, 40, 54]; let g = 1; while (g < tops.length - 1 && s > tops[g]) g++; const fr = clamp((s - tops[g - 1]) / (tops[g] - tops[g - 1]), 0, 1); const rpm = s < .6 ? 850 : 1150 + fr * 4200 * (g === 1 ? .8 : 1); f = rpm / 30; }
    cont('veh', { gain: r3(on), kind: D.vehKind, p: [r3(vp.x), 1, r3(vp.z)], f: r3(f), load: r3(load), speed: r3(s) }, 20);
  } else if (D.vehOn > 0) { D.vehOn = 0; cont('veh', { gain: 0, kind: D.vehKind, p: null, f: 30, load: 0, speed: 0 }, 1000); }

  // ---- traffic voices with Doppler (nearest N audible by tier)
  const tr = refs.traffic || [], N = { low: 3, medium: 5, high: 9, cinematic: 9 }[D.tier] || 9;
  const ds = tr.map((g, i) => { const dx = g.position.x - lp.x, dy = 1 - lp.y, dz = g.position.z - lp.z; return [Math.sqrt(dx * dx + dy * dy + dz * dz), i]; }).sort((a, b) => a[0] - b[0]);
  const rank = []; ds.forEach(([, i], k) => rank[i] = k);
  const v = tr.map((g, i) => { const d = ds.find(x => x[1] === i)[0], prev = D.carDist[i]; D.carDist[i] = d; const vr = prev == null || Math.abs(d - prev) > 8 ? 0 : (d - prev) / dt;
    const stolen = g.userData.stolen, live = !stolen && g !== D.veh && !D.room; const sp = live ? g.userData.v || 15 : 0;
    const dop = clamp(457 / (457 + vr), .9, 1.1), f = (1700 + (sp - 14) * 70 + i * 41) / 30 * dop;
    return [r3(g.position.x), 1, r3(g.position.z), r3(f), live && rank[i] < N ? 1 : 0, r3(clamp(sp / 20, 0, 1))]; });
  cont('cars', { v }, 20);

  if (LIVE) { if (clock.capture) LIVE.out.gain.value = 0; else if (!D.muted) LIVE.out.gain.value !== VOLUME && LIVE.setVolume(VOLUME, LIVE.ac.currentTime); }
}

// ---- events
function onEvent(type, d, ctx) {
  d = d || {};
  switch (type) {
    case 'sound': D.muted = !d.on; if (d.on) { tryBuildLive(); const ac = ctx.refs.audioCtx && ctx.refs.audioCtx(); if (ac && ac.state === 'suspended') ac.resume(); } break;
    case 'kickoff': {
      D.inMatch = true; D.fill = d.cap ? clamp(d.att / d.cap, 0, 1) : .8; D.excite = .3; D.hold = 0; D.dip = 0; D.appl = .7 + .3 * D.fill; D.chantAt = D.t + 6 + D.R() * 4; D.ballPrev = null;
      shot('whistle', .9, [0, 1.6, 0], { blasts: [[0, .9]] }); shot('roar', .55 + .35 * D.fill, null, { big: false, rm: D.rm }); shot('applause', .6 + .4 * D.fill, null); break; }
    case 'goal': {
      const bp = ctx.refs.ball ? ctx.refs.ball.position : { x: d.tm ? -36 : 36, z: 0 }, np = [Math.sign(bp.x || (d.tm ? -1 : 1)) * 37, 1.2, bp.z || 0];
      shot('net', 1, np);
      if (d.tm === 0) { D.hold = 3.6; D.excite = Math.max(D.excite, .8); D.appl = 1; shot('roar', 1, null, { big: true, rm: D.rm });
        [0, .26, .52, .78].forEach((dt, i) => later(dt, () => shot('firework', D.rm ? .45 : .8, [(D.R() - .5) * 50, 20 + D.R() * 8, (D.R() - .5) * 30]))); // matches the four legacy bursts
        later(1.9, () => shot('whistle', .7, [0, 1.6, 0], { blasts: [[0, .3]] }));
        D.chantAt = D.t + 4.2; later(4, () => { if (D.inMatch) shot('chant', .9, null, { pat: 3 }); }); }
      else { D.dip = .5; D.excite *= .4; shot('groan', .9, null); later(.35, () => shot('awayCheer', .8, null)); later(1.9, () => shot('whistle', .7, [0, 1.6, 0], { blasts: [[0, .3]] })); D.chantAt = D.t + 9 + D.R() * 3; }
      break; }
    case 'fulltime': {
      const sc = d.score || [0, 0]; shot('whistle', 1, [0, 1.6, 0], { blasts: [[0, .38], [.55, .38], [1.1, 1.3]] });
      if (sc[0] > sc[1]) { later(1.2, () => { D.hold = 2.4; D.appl = 1; shot('roar', .9, null, { big: true, rm: D.rm }); shot('firework', D.rm ? .45 : .8, [0, 24, 0]); }); later(3.4, () => D.inMatch && shot('chant', .85, null, { pat: 3 })); }
      else if (sc[0] === sc[1]) later(1.2, () => { D.appl = .7; shot('applause', .6, null); });
      else later(1.1, () => { D.dip = .4; shot('boo', .7, null); D.appl = .25; });
      D.chantAt = 1e9; break; }
    case 'matchEnd': D.inMatch = false; D.chantAt = 1e9; D.hold = 0; D.antic = D.awayAntic = 0; break;
    case 'vehicleEnter': D.veh = d.vehicle || null; D.vehKind = d.isCart ? 'cart' : 'car'; D.vehSpd = 0; D.vehAcc = 0; D.vehOn = 0; D.vehPrev = null; D.vehStart = D.t + (d.isCart ? .2 : .9);
      if (D.veh) { const p = [D.veh.position.x, 1, D.veh.position.z]; if (d.isCart) shot('cartOn', .9, p); else { shot('carDoor', .9, p); shot('carStart', .9, p); } } break;
    case 'vehicleExit': if (D.veh) { const p = [D.veh.position.x, 1, D.veh.position.z]; if (D.vehKind === 'car') shot('carDoor', .8, p); else shot('cartOn', .5, p); } D.veh = null; break;
    case 'interiorEnter': D.room = d.id || null; shot('doorInt', .9, null); roomCue(); break;
    case 'interiorExit': D.room = null; shot('doorInt', .8, null); roomCue(); break;
    case 'interiorUse': { const a = ROOMS[d.id] && ROOMS[d.id].amb, pp = ctx.refs.player.position, p = [pp.x, pp.y + 1.2, pp.z];
      if (d.id === 'media-center') shot('shutter', 1, p, { n: D.rm ? 2 : 5 }); else if (d.id === 'locker-room') shot('locker', 1, p); else if (a) shot(a, 1, p); shot('uiOpen', .7, null); break; }
    case 'panel': shot('uiOpen', 1, null); break;
    case 'missionStart': shot('uiStart', 1, null); break;
    case 'missionPassed': shot('uiSuccess', 1, null); break;
    case 'missionFailed': shot('uiFail', 1, null); break;
    case 'volume': setVolume(d.v); break;
  }
}
function roomCue() { const c = { t: r3(D.t), name: 'room', gain: 1, room: D.room }; if (clock.capture) LOG.push(c); else if (LIVE) LIVE.apply(c, LIVE.ac.currentTime); }
function setVolume(v) { VOLUME = clamp(+v || 0, 0, 1); try { localStorage.setItem('ownerMode.audio.volume', String(VOLUME)); } catch (e) {} if (LIVE) LIVE.setVolume(VOLUME, LIVE.ac.currentTime); }

/* ======================================================================================================
   Offline rendering of the capture cue log (for /game-capture-video)
   ====================================================================================================== */
async function renderOffline(o = {}) {
  const sr = o.sampleRate || 48000, cues = o.cues || LOG, from = o.from || 0, last = cues.length ? cues[cues.length - 1].t : 0, to = o.to != null ? o.to : last + 4;
  const dur = Math.max(.1, to - from), oc = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
  const S = new Synth(oc, oc.destination, synthOpts(o.tier || 'cinematic', o.volume == null ? 1 : o.volume));
  S.setRoom(null, 0);
  const contN = { listener: 1, mix: 1, cars: 1, veh: 1, room: 1 }, pre = {};
  for (const c of cues) { if (c.t >= from) break; if (contN[c.name]) pre[c.name] = c; }
  Object.values(pre).forEach(c => S.apply(c, 0, .001));
  for (const c of cues) { if (c.t < from) continue; if (c.t >= to) break; S.apply(c, c.t - from, contN[c.name] ? .04 : 0); }
  return oc.startRendering();
}
function wavBytes(buf) {
  const n = buf.length, ch = buf.numberOfChannels, sr = buf.sampleRate, out = new DataView(new ArrayBuffer(44 + n * ch * 2)), w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c)); let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = clamp(data[c][i], -1, 1); out.setInt16(o, s < 0 ? s * 32768 : s * 32767, true); o += 2; }
  return new Uint8Array(out.buffer);
}
async function renderWAV(o = {}) { // -> base64 WAV string (easy to return from page.evaluate)
  const b = wavBytes(await renderOffline(o)); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s);
}
function stats(buf, step = 1) { // peak/RMS per `step` seconds (QA helper)
  const sr = buf.sampleRate, L = buf.getChannelData(0), Rr = buf.getChannelData(buf.numberOfChannels - 1), n = Math.round(sr * step), out = [];
  for (let s = 0; s < buf.length; s += n) { let pk = 0, e = 0; const m = Math.min(buf.length, s + n); for (let i = s; i < m; i++) { const a = Math.max(Math.abs(L[i]), Math.abs(Rr[i])); pk = Math.max(pk, a); e += (L[i] * L[i] + Rr[i] * Rr[i]) / 2; } out.push({ t: r3(s / sr), peakDb: r3(20 * Math.log10(pk + 1e-9)), rmsDb: r3(10 * Math.log10(e / (m - s) + 1e-12)) }); }
  return out;
}

const audio = {
  name: 'audio',
  async init(ctx) { CTX = ctx; D.rm = !!ctx.reducedMotion; D.tier = ctx.quality ? ctx.quality() : 'high'; window.__audio = audio; },
  update(dt, t, ctx) { CTX = ctx; if (!LIVE && !D.muted && !clock.capture) tryBuildLive(); updateDirector(dt, t, ctx); },
  onEvent(type, data, ctx) { CTX = ctx; onEvent(type, data, ctx); },
  setQuality(tier, ctx) { D.tier = tier; if (LIVE) LIVE.setTier(tier); },
  setTimeOfDay(tod, ctx) { D.tod = AMB[tod] ? tod : 'golden'; },
  // ---- public API (integrator / capture)
  setVolume, getVolume: () => VOLUME,
  cues: () => LOG, cueReset: () => { LOG = []; D.lastCont = {}; },
  renderOffline, renderWAV, wavBytes, stats,
  get live() { return !!LIVE; },
  debug: () => ({ live: !!LIVE, muted: D.muted, tier: D.tier, tod: D.tod, room: D.room, inMatch: D.inMatch, excite: r3(D.excite), appl: r3(D.appl), hype: D.hype, fill: r3(D.fill), veh: D.vehKind && D.veh ? { kind: D.vehKind, speed: r3(D.vehSpd) } : null, cues: LOG.length, volume: VOLUME, ctxState: LIVE && LIVE.ac.state }),
};
export default audio;
