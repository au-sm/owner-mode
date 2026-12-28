// stadium-people.js — living crowd for the walk-in stadium concourse (build 3).
// Agents are simulated every frame (real dt, smooth steering, no teleports) and only the nearest ones get a
// Rocketbox rig (tier caps low 4 / medium 8 / high 14 / cinematic 20). Rig walk cycles are driven by the
// agent's real speed so feet stay planted. Agents stroll, queue and buy at the stands, use the restrooms,
// take the stairs and walk through the vomitories to their seats; staff serve behind the counters; seated
// fans near the owner turn to look and stand to cheer. Everyone reacts to the owner (look, gesture, give way,
// stumble on a bump, dodge the cart).
import * as L from './stadium-layout.js';
import { archetype } from './npc-roster.js';
import * as Dlg from './dialogue.js';

const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[(Math.random() * a.length) | 0];
const CAP = { low: 4, medium: 8, high: 14, cinematic: 20 }, SIMN = { low: 12, medium: 18, high: 28, cinematic: 36 };
const P = { agents: [], staff: [], seated: [], tier: 'high', root: null, ctx: null, spots: null, t: 0, jumpT: -9, driving: false, cartV: 0, lastCart: null, frame: 0 };
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const LANES0 = [.7, .76, .8, .93, .98, 1.03], LANESM = [1.0, 1.04, 1.07];
const at = (t, k) => L.sp(t, k);
// movie pass: heading changes are rate limited (rad/s, slower when walking fast) so corners and waypoint switches curve
const turnTo = (a, want, dt, k = 5) => { const e = angDiff(want, a.h), mx = (a.v > .8 ? 3.2 : 4.5) * dt; a.h += Math.max(-mx, Math.min(mx, e * Math.min(1, dt * k))); };
const tAt = (s, k) => L.tAtArc(s, k);
const sAt = (t, k) => L.arcAtT(t, k);
const clampT = (s, k) => Math.max(sAt(L.TA, k) + 2, Math.min(sAt(L.TB, k) - 2, s));

/* ---------------- agents ---------------- */
function newAgent(i) {
  const lvl = Math.random() < .3 ? 1 : 0, k = lvl ? pick(LANESM) : pick(LANES0), Ln = L.arcLen(k), s = rnd(.04, .96) * Ln, p = at(tAt(s, k), k);
  const a = { id: i, x: p[0], z: p[1], y: lvl ? L.MEZZ : 0, h: rnd(0, TAU), v: 0, vmax: rnd(1.05, 1.45), k, task: null, wps: [], wait: 0, pose: 'Idle_Loop',
    kind: Math.random() < .55 ? 'fan' : 'pedestrian', seed: 900 + i * 7, obj: null, hidden: false, look: 0, gestT: -9, bumpT: -9, dodge: null, side: 0, acc: 0, d2: 1e9 };
  plan(a); return a;
}
// path along the ring on one level from the agent to (t2,k2), waypoints every ~5 m
function ringPath(a, t2, k2, y) {
  const k = a.k, s0 = sAt(L.tOf(a.x, a.z, L.kOf(a.x, a.z)), k), s1 = sAt(t2, k), n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / 5)), w = [];
  for (let i = 1; i <= n; i++) { const p = at(tAt(s0 + (s1 - s0) * i / n, k), k); w.push({ x: p[0], z: p[1] }); }
  const q = at(t2, k2); w.push({ x: q[0], z: q[1] }); return w;
}
function plan(a) {
  const r = Math.random(), lvl = a.y > 2 ? 1 : 0, S = P.spots;
  a.wps = []; a.task = null; a.wait = 0; a.hidden = false;
  if (lvl === 1) {                                         // upper concourse: stroll, or head down the stairs
    if (r < .22 && L.ESCS) { escPath(a, false); return; }
    if (r < .42) { const st = pick(L.STAIRS), d = st.dir, top = at(tAt(st.se + d * 1.6, st.k), st.k), mid = at(tAt(st.se - d * .2, st.k), st.k), bot = at(tAt(st.sb - d * 1.4, st.k), st.k);
      a.k = 1.04; a.wps = [...ringPath(a, L.tOf(top[0], top[1], L.kOf(top[0], top[1])), 1.0, L.MEZZ), { x: top[0], z: top[1] }, { x: mid[0], z: mid[1] }, { x: bot[0], z: bot[1] }]; a.task = { kind: 'down' }; return; }
    const k = pick(LANESM), s = clampT(sAt(L.tOf(a.x, a.z, L.kOf(a.x, a.z)), k) + rnd(-30, 30), k); a.k = k; a.wps = ringPath(a, tAt(s, k), k, L.MEZZ); a.task = { kind: 'stroll', idle: rnd(1, 5) }; return;
  }
  if (r < .32 && S.kiosks.length) {                        // buy food: walk to the queue of a nearby stand
    const ks = S.kiosks.slice().sort((p, q) => Math.hypot(at(p.tc, L.KI)[0] - a.x, at(p.tc, L.KI)[1] - a.z) - Math.hypot(at(q.tc, L.KI)[0] - a.x, at(q.tc, L.KI)[1] - a.z)).slice(0, 2), kq = pick(ks);
    const i = kq.q.length; kq.q.push(a); a.task = { kind: 'queue', kq }; a.k = .78; const sp = queueSpot(kq, i); a.wps = [...ringPath(a, kq.tc, .78, 0), sp]; return;
  }
  if (r < .44) { const w = pick(L.RESTROOMS), tc = (w.r[0] + w.r[1]) / 2, door = at(tc, L.KI + .03), inside = at(tc, L.KI - .045);   // restroom
    a.k = .78; a.wps = [...ringPath(a, tc, .74, 0), { x: door[0], z: door[1] }, { x: inside[0], z: inside[1] }]; a.task = { kind: 'wc', tIn: rnd(5, 10) }; return; }
  if (r < .56) { const v = pick(L.FV), tc = (v.r[0] + v.r[1]) / 2, door = at(tc, L.KI + .02), tun = at(tc, .4);   // to the seats through a vomitory
    a.k = .76; a.wps = [...ringPath(a, tc, .72, 0), { x: door[0], z: door[1] }, { x: tun[0], z: tun[1] }]; a.task = { kind: 'seat' }; return; }
  if (r < .64 && L.ESCS) { escPath(a, true); return; }
  if (r < .72) { const st = pick(L.STAIRS), d = st.dir, foot = at(tAt(st.sb - d * 1.6, st.k), st.k), b1 = at(tAt(st.sb + d * .2, st.k), st.k), top = at(tAt(st.se + d * 1.0, st.k), st.k), off = at(tAt(st.se + d * 3, 1.03), 1.03);
    a.k = .93; a.wps = [...ringPath(a, L.tOf(foot[0], foot[1], st.k), .93, 0), { x: foot[0], z: foot[1] }, { x: b1[0], z: b1[1] }, { x: top[0], z: top[1] }, { x: off[0], z: off[1] }]; a.task = { kind: 'up' }; return; }
  const k = pick(LANES0), s = clampT(sAt(L.tOf(a.x, a.z, L.kOf(a.x, a.z)), k) + rnd(-35, 35), k); a.k = k; a.wps = ringPath(a, tAt(s, k), k, 0); a.task = { kind: 'stroll', idle: rnd(1, 6) };
}
function escPt(e, u, k) { return at(tAt(e.sb + e.dir * u, e.k), k); }   // point u metres along escalator e on ring k
function escPath(a, up) {                                   // ride an escalator: up lane from the ground, down lane from the concourse
  const E0 = L.ESC_LEN, e = pick(L.ESCS.slice().sort((p, q) => { const d = o => { const c = escPt(o, up ? 0 : E0, o.k); return Math.hypot(c[0] - a.x, c[1] - a.z); }; return d(p) - d(q); }).slice(0, 2)), lk = (L.ESC_LANES[up ? 0 : 1][0] + L.ESC_LANES[up ? 0 : 1][1]) / 2, E = L.ESC_LEN;
  const us = up ? [-1.6, .3, E - .2, E + 1.4] : [E + 1.6, E - .3, .2, -1.4], p = us.map(u => escPt(e, u, lk));
  const t0 = L.tOf(p[0][0], p[0][1], lk), y = up ? 0 : L.MEZZ;
  a.k = up ? .93 : 1.0; a.wps = [...ringPath(a, t0, up ? .93 : 1.0, y), ...p.map(q => ({ x: q[0], z: q[1] }))];
  a.task = { kind: up ? 'escup' : 'escdn', stand: Math.random() < .6 };
}
function queueSpot(kq, i) { const p = at(kq.tc, L.KI + .07 + i * .05); return { x: p[0], z: p[1], q: true }; }
function respawnAtGate(a) {                                // fans who went to their seats come back in through a gate later
  const g = pick(L.GATES), tc = (g.r[0] + g.r[1]) / 2, o = at(tc, 1.32), i = at(tc, .95);
  a.x = o[0]; a.z = o[1]; a.y = 0; a.hidden = false; a.k = .95; a.wps = [{ x: i[0], z: i[1] }]; a.task = { kind: 'stroll', idle: rnd(1, 3) };
}

/* ---------------- motion ---------------- */
function okAt(x, z, y) { const f = L.floorAt(x, z, y + .45); return f !== null && Math.abs(f - y) < .5 && L.standAt(x, z, y, .45) !== null; }
function step(a, dt, pl) {
  if (a.hidden) { a.wait -= dt; if (a.wait <= 0) { if (a.task && a.task.kind === 'wc') { a.hidden = false; a.task = null; plan(a); } else { respawnAtGate(a); } } a.v = 0; return; }
  // reactions to the owner
  const dx = pl.x - a.x, dz = pl.z - a.z, dpl = Math.hypot(dx, dz), sameLvl = Math.abs(pl.y - a.y) < 1.4, toPl = Math.atan2(dx, dz);
  if (P.driving && dpl < 6 && P.cartV > 2 && !a.dodge) { const sx = -P.cartDir[1], sz = P.cartDir[0], sgn = (dx * sx + dz * sz) > 0 ? -1 : 1; a.dodge = { x: sx * sgn, z: sz * sgn, t: .7 }; play(a, 'Jump_Loop', .6); }
  if (a.dodge) { const sp = 3.6; mv(a, a.dodge.x * sp * dt, a.dodge.z * sp * dt); a.v = sp; a.h = Math.atan2(a.dodge.x, a.dodge.z); if ((a.dodge.t -= dt) <= 0) a.dodge = null; return; }
  if (sameLvl && dpl < .62 && P.t - a.bumpT > 2.5 && pl.spd > .5) { a.bumpT = P.t; play(a, 'groan', .9); const ux = -dx / (dpl || 1), uz = -dz / (dpl || 1); a.push = { x: ux, z: uz, t: .35 }; }
  if (a.push) { mv(a, a.push.x * 1.6 * dt, a.push.z * 1.6 * dt); if ((a.push.t -= dt) <= 0) a.push = null; }
  const es = L.escalatorAt(a.x, a.z, a.y); a.onEsc = !!es;  // escalator steps carry people (walking adds to it)
  if (es) mv(a, es[0] * dt, es[1] * dt);
  const near = sameLvl && dpl < 2.5;
  // tasks with waits
  if (a.wait > 0) {
    if (a.talkT > 0) { a.talkT -= dt; a.wait = Math.max(a.wait, .2); a.h += angDiff(toPl, a.h) * Math.min(1, dt * 6); setPose(a, 'Idle_Talking_Loop'); return; }   // build 4: in conversation with the owner
    a.wait -= dt; a.v = Math.max(0, a.v - dt * 4);
    if (near && pl.spd < .5 && (a.linger || 0) < 4 && !(a.task && a.task.kind === 'queue')) { a.linger = (a.linger || 0) + dt; a.wait = Math.max(a.wait, .3); } else if (!near) a.linger = 0;   // pause a moment to look at the owner
    if (!near && !(a.task && a.task.kind === 'queue')) { const m = mate(a); if (m) { turnTo(a, Math.atan2(m.x - a.x, m.z - a.z), dt, 2.5); if (a.pose === 'Idle_Loop' && (a.chatRoll ?? (a.chatRoll = Math.random())) < .7) a.pose = 'Idle_Talking_Loop'; } }   // movie pass: idle neighbours chat face to face
    if (near) { a.h += angDiff(toPl, a.h) * Math.min(1, dt * 3); if (P.t - a.gestT > 12 && Math.random() < dt * 1.5) { a.gestT = P.t; play(a, Math.random() < .5 ? 'clap' : 'cheer', 1.1); } }
    if (a.task && a.task.kind === 'queue') { const kq = a.task.kq, i = kq.q.indexOf(a); if (i > 0) { const sp = queueSpot(kq, i); if (Math.hypot(sp.x - a.x, sp.z - a.z) > .25) { a.wps = [sp]; a.wait = 0; } else a.wait = .5; }
      else if (i === 0 && !a.task.served) { a.task.served = true; a.wait = rnd(4, 7); kq.serving = a; } else if (i === 0 && a.task.served && a.wait <= 0) { kq.q.shift(); kq.serving = null; a.task = null; plan(a); } }
    if (!near && a.obj && Math.random() < dt * .12 && P.t - a.gestT > 6) { a.gestT = P.t; play(a, 'phone', 3); }   // build 4: checking the phone while waiting
    setPose(a, near ? 'Idle_Talking_Loop' : a.pose); return;
  }
  const w = a.wps[0];
  if (!w) {                                                // arrived at the end of the path
    const tk = a.task ? a.task.kind : '';
    if (tk === 'queue') { a.wait = .5; a.h = Math.atan2(at(a.task.kq.tc, L.KI)[0] - a.x, at(a.task.kq.tc, L.KI)[1] - a.z); return; }
    if (tk === 'wc') { a.hidden = true; a.wait = a.task.tIn; return; }
    if (tk === 'seat') { a.hidden = true; a.wait = rnd(20, 45); return; }
    if (tk === 'stroll' && a.task.idle > 0) { a.wait = a.task.idle; a.task.idle = 0; a.pose = Math.random() < .4 ? 'Idle_Talking_Loop' : 'Idle_Loop'; return; }
    plan(a); return;
  }
  // steer toward the waypoint, separate from neighbours, give way to the owner
  let gx = w.x - a.x, gz = w.z - a.z; const gd = Math.hypot(gx, gz);
  if (gd < (w.q ? .12 : .45)) { a.wps.shift(); if (!a.wps.length && w.q) { a.x += gx; a.z += gz; } return; }
  gx /= gd; gz /= gd;
  let ax = 0, az = 0;
  for (const b of P.agents) { if (b === a || b.hidden || Math.abs(b.y - a.y) > 1) continue; const ex = a.x - b.x, ez = a.z - b.z, e = ex * ex + ez * ez; if (e < .64 && e > 1e-6) { const s = (.8 - Math.sqrt(e)) / .8; ax += ex * s * 2; az += ez * s * 2; } }
  let slow = 1;
  if (sameLvl && dpl < 2.2 && !P.driving) {               // the owner is close: step aside if he is in our path
    const ahead = (dx * gx + dz * gz); if (ahead > 0 && ahead < 2.2) { const lat = dx * -gz + dz * gx, side = lat > 0 ? -1 : 1; ax += -gz * side * 1.6; az += gx * side * 1.6; slow = .65; a.side = side; }
    a.look = toPl;
  }
  let vx = gx + ax, vz = gz + az; const vl = Math.hypot(vx, vz) || 1; vx /= vl; vz /= vl;
  const want = Math.atan2(vx, vz); turnTo(a, want, dt);
  const sway = 1 + .06 * Math.sin(P.t * (.31 + a.id % 7 * .05) + a.id);   // movie pass: small per-person pace drift
  const target = (a.onEsc && a.task && a.task.stand ? 0 : a.vmax * sway) * slow * (w.q && gd < 1 ? .6 : 1) * (Math.abs(angDiff(want, a.h)) > 1.2 ? .55 : 1); a.v += (target - a.v) * Math.min(1, dt * 3);
  const sx = Math.sin(a.h) * a.v * dt, sz = Math.cos(a.h) * a.v * dt;
  if (!mv(a, sx, sz)) {                                    // blocked: try turning, else re-plan
    let ok = false; for (const r of [.5, -.5, 1.1, -1.1]) { const c = Math.cos(r), s = Math.sin(r); if (mv(a, sx * c + sz * s, -sx * s + sz * c)) { ok = true; break; } }
    if (!ok) { a.v = 0; a.stuck = (a.stuck || 0) + dt; if (a.stuck > 2) { a.stuck = 0; if (a.task && a.task.kind === 'queue') { const kq = a.task.kq, i = kq.q.indexOf(a); if (i >= 0) kq.q.splice(i, 1); } plan(a); } }
  } else a.stuck = 0;
  setPose(a, 'Idle_Loop');
}
function mate(a) { let b = null, bd = 2.3; for (const q of P.agents) { if (q === a || q.hidden || !(q.wait > 0) || Math.abs(q.y - a.y) > 1) continue; const d = Math.hypot(q.x - a.x, q.z - a.z); if (d < bd && d > .5) { bd = d; b = q; } } return b; }
function mv(a, dx, dz) { const nx = a.x + dx, nz = a.z + dz; if (!okAt(nx, nz, a.y)) return false; a.x = nx; a.z = nz; const f = L.floorAt(nx, nz, a.y + .45); if (f !== null) a.y += (f - a.y) * .5; return true; }
function setPose(a, n) { a.pose = n; if (a.obj && a.obj.userData.rig && a.obj.userData.rig.state !== n) a.obj.userData.setPose(n); }
function play(a, n, d) { const r = a.obj && a.obj.userData.rig; if (r && r.T && r.T.clips[n]) r.play(n, d, .12); }

/* ---------------- staff behind the counters ---------------- */
function staffStep(s, dt, pl) {
  if (s.talkT > 0) { s.talkT -= dt; s.v = 0; s.h += angDiff(Math.atan2(pl.x - s.x, pl.z - s.z), s.h) * Math.min(1, dt * 6); setPoseS(s, 'Interact'); return; }   // build 4: serving the owner
  const kq = s.kq, front = at(kq.tc, L.KI + .05), dpl = Math.hypot(pl.x - front[0], pl.z - front[1]), plStill = pl.spd < .4 && Math.abs(pl.y) < .5;
  const cust = kq.serving, wantServe = (s.main && cust) || (s.main && plStill && dpl < 2.4);
  let tx = s.home[0], tz = s.home[1];
  if (!wantServe) { s.timer -= dt; if (s.timer <= 0) { s.timer = rnd(4, 9); s.alt = !s.alt; } if (s.alt) { tx = s.away[0]; tz = s.away[1]; } }
  const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
  if (d > .08) { const v = Math.min(1.1, d * 2); s.x += dx / d * v * dt; s.z += dz / d * v * dt; s.h += angDiff(Math.atan2(dx, dz), s.h) * Math.min(1, dt * 6); s.v = v; setPoseS(s, 'Idle_Loop'); return; }
  s.v = 0;
  const face = wantServe ? (cust && !(plStill && dpl < 2.4) ? Math.atan2(cust.x - s.x, cust.z - s.z) : Math.atan2(pl.x - s.x, pl.z - s.z)) : s.face;
  s.h += angDiff(face, s.h) * Math.min(1, dt * 4);
  setPoseS(s, wantServe ? 'Interact' : s.alt ? 'Idle_Talking_Loop' : 'Idle_Loop');
}
function setPoseS(s, n) { if (s.obj && s.obj.userData.rig && s.obj.userData.rig.state !== n && s.obj.userData.rig.T.clips[n]) s.obj.userData.setPose(n); }

/* ---------------- seated fans near the owner (lower stand) ---------------- */
function seatedRefresh(pl, ctx) {
  const ws = ctx.refs && ctx.refs.worldSeatsFn ? ctx.refs.worldSeatsFn() : null; if (!ws) return;
  const k = L.kOf(pl.x, pl.z); if (k > L.KTOP + .05 || pl.y < .5) { P.seated.forEach(f => f.want = false); return; }
  if (P.seatedAt && Math.hypot(P.seatedAt[0] - pl.x, P.seatedAt[1] - pl.z) < 6) return; P.seatedAt = [pl.x, pl.z];
  const cand = ws.filter(q => !(q.tier > 0) && Math.hypot(q.x - pl.x, q.z - pl.z) < 11 && Math.hypot(q.x - pl.x, q.z - pl.z) > 1.4).sort(() => Math.random() - .5).slice(0, 6);
  P.seated.forEach(f => f.want = false);
  cand.forEach((q, i) => { let f = P.seated.find(s => s.q === q); if (!f) { f = { q, obj: null, h: q.yaw + Math.PI, seed: 1300 + ((q.x * 13 + q.z * 7) | 0), cheerT: -9, want: true, pose: Math.random() < .5 ? 'Sitting_Idle_Loop' : 'Sitting_Talking_Loop' }; P.seated.push(f); } f.want = true; });
}

/* ---------------- rigs: nearest within the tier cap get a Rocketbox body ---------------- */
function attach(o, kind, opts) { try { const g = P.ctx.characters.spawn(kind, opts); g.name = 'si-person'; P.root.add(g); return g; } catch (e) { return null; } }
function detach(o) { try { P.ctx.characters.release(o); } catch (e) { if (o.parent) o.parent.remove(o); } }
function syncRigs(cam, live) {
  const cap = live ? 0 : (CAP[P.tier] || 14), all = [];
  for (const a of P.agents) if (!a.hidden) all.push({ o: a, d: Math.hypot(a.x - cam.x, a.z - cam.z) + Math.abs(a.y - cam.y) * .5, kind: a.kind });
  for (const s of P.staff) all.push({ o: s, d: Math.hypot(s.x - cam.x, s.z - cam.z) - 3, kind: 'vendor' });   // staff slightly preferred
  for (const f of P.seated) if (f.want) all.push({ o: f, d: Math.hypot(f.q.x - cam.x, f.q.z - cam.z) - 2, kind: 'fan', seat: true });
  all.sort((p, q) => p.d - q.d);
  const keep = new Set(all.slice(0, cap).filter(r => r.d < 45).map(r => r.o));
  for (const r of all) { const o = r.o; if (keep.has(o) && !o.obj) { o.obj = attach(o, r.kind, r.seat ? { pose: 'sit', seed: o.seed } : { pose: 'idle', seed: o.seed }); if (o.obj && r.seat) o.obj.userData.setPose(o.pose); } }
  const drop = o => { if (o.obj && !keep.has(o)) { detach(o.obj); o.obj = null; } };
  P.agents.forEach(drop); P.staff.forEach(drop); P.seated.forEach(drop);
  for (let i = P.seated.length - 1; i >= 0; i--) if (!P.seated[i].want && !P.seated[i].obj) P.seated.splice(i, 1);
}

export function build(ctx, root, spots) {
  P.ctx = ctx; P.root = root; P.tier = ctx.quality ? ctx.quality() : 'high';
  P.spots = { kiosks: (spots.kiosks || []).map(k => ({ ...k, tc: (k.t0 + k.t1) / 2, q: [], serving: null })) };
  P.agents = []; const n = SIMN[P.tier] || 28; for (let i = 0; i < n; i++) P.agents.push(newAgent(i));
  P.staff = [];
  for (const kq of P.spots.kiosks) for (let j = 0; j < 2; j++) { const t = j ? L.tAtArc(sAt(kq.tc, L.KI) + 1.8, L.KI) : kq.tc, home = at(t, L.KI - .045), away = at(L.tAtArc(sAt(t, L.KI) + (j ? -1.2 : 1.3), L.KI), L.KI - .06);
    const f = L.frame(t, L.KI), face = Math.atan2(f.nx, f.nz);
    P.staff.push({ kq, main: j === 0, x: home[0], z: home[1], y: 0, home, away, h: face, face, v: 0, timer: rnd(1, 6), alt: false, obj: null, seed: 300 + P.staff.length * 5 }); }
  ctx.bus && ctx.bus.on && ctx.bus.on('playerJump', () => { P.jumpT = P.t; });
  ctx.bus && ctx.bus.on && ctx.bus.on('vehicleEnter', () => { P.driving = true; });
  ctx.bus && ctx.bus.on && ctx.bus.on('vehicleExit', () => { P.driving = false; });
}
export function setTier(t) { P.tier = t; }
export function update(dt, ctx, live, rootVisible) {
  if (!P.root || !ctx.characters || typeof ctx.characters.spawn !== 'function') return;
  P.t += dt; P.frame++; dt = Math.min(dt, .1);
  const pp = ctx.refs.player.position, cam = ctx.camera.position;
  const pl = { x: pp.x, z: pp.z, y: pp.y, spd: P.lastP ? Math.hypot(pp.x - P.lastP[0], pp.z - P.lastP[1]) / Math.max(dt, 1e-3) : 0 }; P.lastP = [pp.x, pp.z];
  const cart = ctx.refs.cart; if (cart) { if (P.lastCart) { const vx = cart.position.x - P.lastCart[0], vz = cart.position.z - P.lastCart[1], v = Math.hypot(vx, vz) / Math.max(dt, 1e-3); P.cartV = v; if (v > .1) P.cartDir = [vx * dt / (v * dt), vz * dt / (v * dt)]; } P.lastCart = [cart.position.x, cart.position.z]; if (P.driving) { pl.x = cart.position.x; pl.z = cart.position.z; } }
  if (!P.cartDir) P.cartDir = [1, 0];
  if (!live) {
    const slowFar = P.tier === 'low' || P.tier === 'medium';
    for (const a of P.agents) {                             // far agents tick at a lower rate on Low/Medium (dt accumulates, motion stays continuous in time)
      a.acc += dt; const far = Math.hypot(a.x - pl.x, a.z - pl.z) > 15; if (far && slowFar && (P.frame + a.id) % 3) continue;
      step(a, a.acc, pl); a.acc = 0;
    }
    for (const s of P.staff) staffStep(s, dt, pl);
    if (P.frame % 20 === 0) seatedRefresh(pl, ctx);
  }
  if (P.frame % 10 === 0 || live !== P.wasLive) syncRigs(rootVisible ? cam : { x: 1e6, y: 0, z: 1e6 }, live); P.wasLive = live;
  // write transforms (spawned people face local -z: rotation.y = heading + PI)
  for (const a of P.agents) if (a.obj) { a.obj.visible = !a.hidden; a.obj.position.set(a.x, a.y, a.z); a.obj.rotation.y = a.h + Math.PI; a.obj.userData.setSpeed(a.v); }
  for (const s of P.staff) if (s.obj) { s.obj.position.set(s.x, 0, s.z); s.obj.rotation.y = s.h + Math.PI; s.obj.userData.setSpeed(s.v); }
  for (const f of P.seated) if (f.obj) {
    const q = f.q, d = Math.hypot(pl.x - q.x, pl.z - q.z), base = q.yaw + Math.PI;   // seat yaw is player-convention; +PI = facing the pitch in heading convention
    let want = base; if (d < 6 && Math.abs(pl.y - q.floor) < 2.5) { const to = Math.atan2(pl.x - q.x, pl.z - q.z); want = base + Math.max(-.7, Math.min(.7, angDiff(to, base))); }
    f.h += angDiff(want, f.h) * Math.min(1, dt * 3);
    if (P.t - P.jumpT < .3 && d < 6 && P.t - f.cheerT > 3) { f.cheerT = P.t; const r = f.obj.userData.rig; if (r && r.T.clips.cheer) r.play('cheer', 2.2, .2); }
    f.obj.position.set(q.x, q.floor, q.z); f.obj.rotation.y = f.h + Math.PI;
  }
}
export function stats() { return { agents: P.agents.length, rigs: P.agents.filter(a => a.obj).length + P.staff.filter(s => s.obj).length + P.seated.filter(f => f.obj).length, staff: P.staff.length, seated: P.seated.filter(f => f.want).length }; }
/* build 4: talk. Nearest visible person (agent or kiosk staff) within 2.2 m on the owner's level */
export function talkTarget(p) {
  if (!P.agents) return null; let b = null, bd = 2.2;
  for (const a of P.agents) { if (a.hidden || !a.obj || Math.abs(a.y - p.y) > 1.2) continue; const d = Math.hypot(a.x - p.x, a.z - p.z); if (d < bd) { bd = d; b = { a, label: a.kind === 'fan' ? 'the fan' : 'this visitor' }; } }
  for (const s of P.staff || []) { if (!s.obj || p.y > 1.2) continue; const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bd) { bd = d; b = { s, label: 'the server' }; } }
  return b;
}
export function talk(p) {
  const t = talkTarget(p); if (!t) return false;
  const ctx = P.ctx; let S0 = null; try { S0 = ctx && ctx.state && ctx.state(); } catch (e) { S0 = null; }
  const who = t.a || t.s, entry = archetype(t.s ? 'server' : t.a.kind === 'fan' ? 'fan' : 'visitor'); if (!entry) return false;
  who.talkT = 1e9; who.h = Math.atan2(p.x - who.x, p.z - who.z); if (t.a) { t.a.wait = Math.max(t.a.wait, 1); t.a.v = 0; }
  const gest = n => { if (t.a) play(t.a, n, n === 'selfie' ? 2.4 : 1.5); else { const r = t.s.obj && t.s.obj.userData.rig; if (r && r.T && r.T.clips[n]) r.play(n, 1.6, .15); } };
  gest(t.s ? 'Interact' : 'nod');
  Dlg.open({ entry, vars: Dlg.clubVars(S0), anchor: () => who,
    onReact: rc => { if (rc === 'leave') { who.talkT = 0; if (t.a) t.a.wait = 0; return; } gest(rc === 'serve' ? 'Interact' : rc); },
    onAction: a => { if (a && a.panel && ctx && ctx.openPanel) ctx.openPanel(a.panel); },
    onClose: () => { if (who.talkT > 0) who.talkT = .8; } });
  return true;
}
export function debug() { return P; }
