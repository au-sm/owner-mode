// stadium-layout.js  (walk-in stadium, 2026-12-16)
// Single source of truth for the enterable bowl: the same numbers drive the visuals (world.js lower bowl,
// stadium-interior.js concourse) and the on-foot physics / camera collision (main.js, cameras.js).
// Pure math, no three.js. Coordinates: world units (1 u = 1 m). Superellipse parameter space (t, k) exactly as main.js:
//   sp(t,k) = (sgn(cos t)|cos t|^.5 (42 + 18k), sgn(sin t)|sin t|^.5 (30 + 15k)); k = 0 bowl front, 1.12 glass facade.
// The walkable model is a list of open "air" intervals [lo, hi] per (x, z): the lowest point of an interval is a floor,
// the top is a ceiling. The owner stands on the floor of the interval his feet are in, steps up <= STEP, needs a jump for
// anything taller, falls off edges.

export const RX0 = 42, RZ0 = 30, KXA = 18, KZB = 15, GAP = Math.PI / 2, GW = .15;
const TAU = Math.PI * 2, INF = 1e9;
export const TA = GAP + GW, TB = GAP - GW + TAU;           // lower bowl runs TA -> TB (counter-clockwise through west, north, east)
export const sp = (t, k) => { const c = Math.cos(t), s = Math.sin(t); return [Math.sign(c) * Math.abs(c) ** .5 * (RX0 + k * KXA), Math.sign(s) * Math.abs(s) ** .5 * (RZ0 + k * KZB)]; };

// rows: 16 raked treads. Row i spans k [K0 + i DK, K0 + (i+1) DK) at y = Y0 + i DY (row 0 also covers the front wall k 0..K0)
export const K0 = .02625, DK = .0625, Y0 = .875, DY = .525, NROW = 16, KTOP = K0 + NROW * DK, DECK = 9.9;
export const KI = .62;          // concourse inner wall (back face of the stand block)
export const KM = .85;          // upper concourse (mezzanine) inner edge
export const KF = 1.12;         // glass facade
export const KOUT = 1.2;        // outer edge of the facade band (fins); the plaza starts here
export const MEZZ = 4.55, MEZZ_UNDER = 4.25, BALH = 1.2, KBAL = .012;
export const GATE_H = 4.0;
export const FV_CEIL = Y0 + 3 * DY;            // 2.45: front vomitory tunnel ceiling (= row 3 tread, rows 0..3 cut)
export const KPF = K0 + 4 * DK;                // .27625: front vomitory portal
export const KPM = K0 + 13 * DK;               // .83875: mid vomitory portal (rows 8..12 cut, floor = row 7 = MEZZ)
export const KMV0 = K0 + 7 * DK;               // .46375: mid vomitory trench front edge (row 7)
export const STEP = .45, BODY = 1.75, RAD = .38;
export const soffit = k => 4.9 + (k - KI) / (KF - KI) * 4.3;   // underside of the rake over the concourse
export const rowIdx = k => k < K0 ? 0 : Math.min(NROW - 1, Math.floor((k - K0) / DK));
export const rowY = i => Y0 + i * DY;
export const aisleY = k => k < K0 ? Y0 : Y0 + Math.min(2 * NROW - 1, Math.floor((k - K0) / (DK / 2))) * DY / 2;
export const kTA = 0;

/* ---------- superellipse inverse ---------- */
export function kOf(x, z) {
  const ax = Math.abs(x), az = Math.abs(z), f = k => (ax / (RX0 + k * KXA)) ** 4 + (az / (RZ0 + k * KZB)) ** 4;
  let lo = -1.95, hi = 8; if (f(lo) < 1) return -2; if (f(hi) > 1) return hi;
  for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (f(m) > 1) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
export function tOf(x, z, k) {
  const a = RX0 + k * KXA, b = RZ0 + k * KZB, u = Math.sign(x) * (x / a) ** 2, v = Math.sign(z) * (z / b) ** 2;
  let t = Math.atan2(v, u); if (t < 0) t += TAU; return t;
}
export const tnorm = t => { t = ((t % TAU) + TAU) % TAU; return t < TA ? t + TAU : t; };
export const inBowlT = tn => tn >= TA && tn <= TB;
/** unit tangent (+t) and outward (+k) directions at (t, k) */
export function frame(t, k) {
  const e = 1e-4, a = sp(t - e, k), b = sp(t + e, k), c = sp(t, k + e), p = sp(t, k);
  let tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz); tx /= l; tz /= l;
  let nx = c[0] - p[0], nz = c[1] - p[1]; l = Math.hypot(nx, nz); nx /= l; nz /= l;
  return { x: p[0], z: p[1], tx, tz, nx, nz };
}

/* ---------- arc length tables (feature placement) ---------- */
const ARC = new Map();
function arcTable(k) {
  let T = ARC.get(k); if (T) return T;
  const n = 8192, ts = new Float64Array(n + 1), s = new Float64Array(n + 1); let prev = sp(TA, k);
  for (let i = 0; i <= n; i++) { const t = TA + (TB - TA) * i / n, q = sp(t, k); ts[i] = t; if (i) s[i] = s[i - 1] + Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  T = { ts, s, L: s[n], n }; ARC.set(k, T); return T;
}
export function arcLen(k) { return arcTable(k).L; }
export function tAtArc(sv, k) {
  const T = arcTable(k); sv = Math.max(0, Math.min(T.L, sv)); let lo = 0, hi = T.n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T.s[m] <= sv) lo = m; else hi = m; }
  const w = (sv - T.s[lo]) / Math.max(1e-9, T.s[hi] - T.s[lo]); return T.ts[lo] + (T.ts[hi] - T.ts[lo]) * w;
}
export function arcAtT(tn, k) {
  const T = arcTable(k), f = (tn - TA) / (TB - TA) * T.n; const i = Math.max(0, Math.min(T.n - 1, Math.floor(f))), w = f - i;
  return T.s[i] + (T.s[i + 1] - T.s[i]) * w;
}
const rng = (f, w, k) => { const L = arcLen(k), c = f * L; return [tAtArc(c - w / 2, k), tAtArc(c + w / 2, k)]; };
const inR = (tn, R) => { for (const r of R) if (tn >= r[0] && tn <= r[1]) return r; return null; };
export { inR as inRanges };

/* ---------- features (fractions of the bowl arc, south-west end = 0, south-east end = 1) ---------- */
export const FV = [.1, .3, .5, .7, .9].map((f, i) => ({ id: 'fv' + i, f, r: rng(f, 2.8, .2), sec: 101 + i * 2 }));
export const MV = [.2, .4, .6, .8].map((f, i) => ({ id: 'mv' + i, f, r: rng(f, 2.6, .6), sec: 102 + i * 2 }));
export const FV_R = FV.map(v => v.r), MV_R = MV.map(v => v.r);
// aisles: one on each side of every vomitory (touching it, with a rail), then filled so seat runs stay under ~15 m
export const AISLES = (() => {
  const k = .5, L = arcLen(k), w = 1.15, out = [];
  const edges = [...FV_R, ...MV_R].flatMap(r => [arcAtT(r[0], k) - w / 2 - .01, arcAtT(r[1], k) + w / 2 + .01]);
  edges.push(2.6, L - 2.6); edges.sort((a, b) => a - b);
  const centres = []; for (const c of edges) if (!centres.length || c - centres[centres.length - 1] > 2.5) centres.push(c);
  const all = []; for (let i = 0; i < centres.length; i++) { all.push(centres[i]); if (i < centres.length - 1) { const gap = centres[i + 1] - centres[i], n = Math.floor(gap / 15); for (let j = 1; j <= n; j++) all.push(centres[i] + gap * j / (n + 1)); } }
  for (const c of all) { const r = [tAtArc(c - w / 2, k), tAtArc(c + w / 2, k)]; if (!inR((r[0] + r[1]) / 2, FV_R) && !inR((r[0] + r[1]) / 2, MV_R)) out.push(r); }
  return out;
})();
export const KIOSKS = [
  { id: 'grill', f: .17, w: 10, name: 'HARBOUR GRILL', kind: 'grill' },
  { id: 'tap', f: .235, w: 7, name: 'TIDE TAP BAR', kind: 'bar' },
  { id: 'pizza', f: .37, w: 9, name: 'PIER PIZZA', kind: 'pizza' },
  { id: 'street', f: .63, w: 10, name: 'STREET KITCHEN', kind: 'street' },
  { id: 'gelato', f: .765, w: 8, name: 'GELATO & COFFEE', kind: 'cafe' },
  { id: 'snack', f: .83, w: 7, name: 'HALF TIME SNACKS', kind: 'snack' },
].map(o => ({ ...o, r: rng(o.f, o.w, KI) }));
export const WC_D = .115;            // restroom depth in k (about 2 m under the lower stand)
export const RESTROOMS = [.045, .445, .555, .955].map((f, i) => ({ id: 'wc' + i, f, r: rng(f, 5.2, KI) }));
export const GATES = [{ id: 'A', f: .25 }, { id: 'B', f: .5 }, { id: 'C', f: .75 }].map(g => ({ ...g, r: rng(g.f, 8.6, KF) }));
export const GATE_R = GATES.map(g => g.r);
// stairs ground -> upper concourse: straight flights along the ring in the mezzanine band, 26 risers of .175
export const STAIR_K0 = .862, STAIR_K1 = .975, STAIR_N = 26, STAIR_RUN = .29;
export const STAIRS = [{ id: 'sw', s0: .055, dir: 1 }, { id: 'se', s0: .945, dir: -1 }].map(o => {
  const k = (STAIR_K0 + STAIR_K1) / 2, L = arcLen(k), sb = o.s0 * L, se = sb + o.dir * STAIR_N * STAIR_RUN, top = se + o.dir * 1.2;
  const r = [tAtArc(Math.min(sb, top), k), tAtArc(Math.max(sb, top), k)];
  return { ...o, k, sb, se, r };
});
export function stairY(st, tn) { const s = arcAtT(tn, st.k), u = (s - st.sb) * st.dir; if (u < 0) return null; const i = Math.floor(u / STAIR_RUN); return Math.min(STAIR_N, i + 1) * MEZZ / STAIR_N; }

/* ---------- lift (south gap, just off the east end of the concourse) ---------- */
export const LIFT = (() => {
  const k = .9, f = frame(TB, k), gap = { x: f.tx, z: f.tz };              // +t at the east end points into the south gap
  const hu = 1.35, hv = 1.35, cx = f.x + gap.x * (hu + .45), cz = f.z + gap.z * (hu + .45);
  // local axes: u = toward the concourse end (door side), v = across
  const ux = -gap.x, uz = -gap.z, vx = -uz, vz = ux;
  return { k, cx, cz, ux, uz, vx, vz, hu, hv, cu: .98, cv: 1.02, doorW: .58, doorH: 2.3, top: 21.5, endX: f.x, endZ: f.z,
    floors: [{ id: 'ground', label: 'Ground concourse', y: 0 }, { id: 'upper', label: 'Upper concourse', y: MEZZ },
      { id: 'office', label: "Owner's office", y: 18, room: 'owner-office' }, { id: 'suites', label: 'VIP suites', y: 19.6, room: 'suites' }],
    // live state (stadium-interior.js drives it)
    y: 0, target: 0, doorOpen: 0 };
})();
export function liftLocal(x, z, LF = LIFT) { const dx = x - LF.cx, dz = z - LF.cz; return [dx * LF.ux + dz * LF.uz, dx * LF.vx + dz * LF.vz]; }
// extra glass lifts: towers just outside the facade beside gates A, B and C. Ground = plaza, a bridge through the
// facade at the upper concourse, and the owner's office / VIP suites stops (those open the interiors)
export const XLIFT_F = [.205, .545, .795];
function makeOuterLift(f, i) {
  const t = tAtArc(f * arcLen(KOUT), KOUT), fr = frame(t, KOUT), hu = 1.35, hv = 1.35, cx = fr.x + fr.nx * (hu + .5), cz = fr.z + fr.nz * (hu + .5);
  const ux = -fr.nx, uz = -fr.nz, vx = -uz, vz = ux, dw = .58 + .2;
  return { id: 'x' + i, outer: true, t, k: KOUT, cx, cz, ux, uz, vx, vz, hu, hv, cu: .98, cv: 1.02, doorW: .58, doorH: 2.3, top: 21.5, endX: fr.x, endZ: fr.z,
    bridge: [tAtArc(f * arcLen(KOUT) - dw, KOUT), tAtArc(f * arcLen(KOUT) + dw, KOUT)],
    floors: [{ id: 'ground', label: 'Plaza / ground', y: 0 }, { id: 'upper', label: 'Upper concourse', y: MEZZ },
      { id: 'office', label: "Owner's office", y: 18, room: 'owner-office' }, { id: 'suites', label: 'VIP suites', y: 19.6, room: 'suites' }],
    y: 0, target: 0, doorOpen: 0 };
}
export const LIFTS = [LIFT, ...XLIFT_F.map(makeOuterLift)];
export const XBRIDGE_R = LIFTS.filter(l => l.outer).map(l => l.bridge);
/* ---------- escalators: up/down pairs in the mezzanine band, ramp physics + carry ---------- */
export const ESC_RUN = 7.9, ESC_FLAT = 1.0, ESC_LEN = ESC_RUN + 2 * ESC_FLAT, ESC_V = .75;
export const ESC_LANES = [[.866, .914], [.923, .971]];      // [up lane, down lane]; divider balustrade between
export const ESCS = [{ id: 'e1', f: .12, dir: 1 }, { id: 'e2', f: .29, dir: -1 }, { id: 'e3', f: .71, dir: 1 }, { id: 'e4', f: .88, dir: -1 }].map(o => {
  const k = (STAIR_K0 + STAIR_K1) / 2, Lk = arcLen(k), sb = o.f * Lk - o.dir * ESC_LEN / 2, se = sb + o.dir * ESC_LEN;
  return { ...o, k, sb, se, r: [tAtArc(Math.min(sb, se), k), tAtArc(Math.max(sb, se), k)] };
});
export const ESC_R = ESCS.map(e => e.r);
export function escY(u) { return u <= ESC_FLAT ? 0 : u >= ESC_FLAT + ESC_RUN ? MEZZ : (u - ESC_FLAT) / ESC_RUN * MEZZ; }
/** escalator carry velocity at feet (x,z,y) or null: up lane moves toward the top, down lane toward the bottom */
export function escalatorAt(x, z, y) {
  const k = kOf(x, z); if (k < STAIR_K0 || k > STAIR_K1) return null; const tn = tnorm(tOf(x, z, k));
  for (const e of ESCS) { const u = (arcAtT(tn, e.k) - e.sb) * e.dir; if (u < 0 || u > ESC_LEN) continue;
    const lane = k <= ESC_LANES[0][1] ? 0 : k >= ESC_LANES[1][0] ? 1 : -1; if (lane < 0 || Math.abs(y - escY(u)) > .25) return null;
    const f = frame(tn, k), sgn = e.dir * (lane === 0 ? 1 : -1), dl = Math.hypot(1, 0);
    const slope = u > ESC_FLAT && u < ESC_FLAT + ESC_RUN ? Math.cos(Math.atan(MEZZ / ESC_RUN)) : 1;
    return [f.tx * sgn * ESC_V * slope / dl, f.tz * sgn * ESC_V * slope / dl, lane, e]; }
  return null;
}

/* ---------- upper tiers (built by the game: STATE.upper = number built) ---------- */
// mirrors world.js: tier L sits at kL = .55 + .15L, 4 rows .0375 k deep rising .8 m, front parapet 1.05 m above row 0, back wall kb..kb+.03
export const UTIERS = [1, 2, 3].map(L => {
  const kL = .55 + .15 * L, top = [12, 15.2, 18.4][L - 1], kf = kL - .075, kb = kL + .075, uf = top - 2.8;
  const ranges = L === 3 ? [[TA, Math.PI * 1.5 - .3], [Math.PI * 1.5 + .3, TB]] : [[TA, TB]];
  // aisles: 1.1 m wide every ~16 m of arc, each with a half step per row (two .4 m steps)
  const Lk = arcLen(kL), n = Math.max(4, Math.round(Lk / 16)), aisles = [];
  for (let i = 0; i < n; i++) { const c = (i + .5) * Lk / n, a = [tAtArc(c - .55, kL), tAtArc(c + .55, kL)]; if (ranges.some(r => a[0] > r[0] + .01 && a[1] < r[1] - .01)) aisles.push(a); }
  return { L, kL, top, kf, kb, uf, ranges, aisles, row0: top - 1.2, row3: top + 1.2 };
});
export function uRowY(T, r) { return T.top + (r - 1.5) * .8; }
const uSoffit = (T, k) => T.uf + (k - T.kf) / (T.kb + .03 - T.kf) * 3.2;
const uSight = (T, k) => (T.top - .15) + (k - T.kf) / (T.kb + .03 - T.kf) * 2.45;
// lift landings: a slab in the gap from the car door to the end of row 4 of each tier
export const ULAND = UTIERS.map(T => {
  const k3 = T.kb - .0375, a = liftLocal(...sp(TB, k3)), b = liftLocal(...sp(TB, T.kb));
  const end = liftLocal(LIFT.endX, LIFT.endZ)[0];
  return { L: T.L, y: T.row3, u0: LIFT.hu + .04, u1: Math.max(end, a[0], b[0]) + .15, v0: Math.min(-LIFT.doorW - .25, a[1] - .05, b[1] - .05), v1: Math.max(LIFT.doorW + .25, a[1] + .05, b[1] + .05) };
});
for (const T of UTIERS) LIFT.floors.push({ id: 'tier' + T.L, label: 'Upper tier ' + T.L, y: T.row3, tier: T.L });
function upperCols(L, x, z, k, tn) {
  const n = STATE.upper | 0; if (!n) return L;
  for (const T of UTIERS) {
    if (T.L > n || k < T.kf || k > T.kb + .03 || !inR(tn, T.ranges)) continue;
    let top;
    if (k < T.kf + .012) top = T.top - .15;
    else if (k >= T.kb) { top = T.top + 2.3; const N2 = UTIERS[T.L]; if (N2 && N2.L <= n && k >= N2.kf) top = Math.min(top, N2.row0); }
    else { const r = Math.min(3, Math.floor((k - T.kf) / .0375)), y = uRowY(T, r); top = inR(tn, T.aisles) && k >= T.kf + (r + .5) * .0375 ? y + .4 : y; }
    // end walls (the TB end is open on row 4 for the lift landing)
    const endA = tn < T.ranges[0][0] + .003, endB = tn > T.ranges[T.ranges.length - 1][1] - .003;
    const inner = T.ranges.length > 1 && ((tn > T.ranges[0][1] - .003 && tn < T.ranges[0][1] + .01) || (tn < T.ranges[1][0] + .003 && tn > T.ranges[1][0] - .01));
    if ((endA || inner || (endB && k < T.kb - .0375)) && k < T.kb) top = Math.max(top, uSight(T, k));
    L = sub(L, uSoffit(T, k) - .3, top);
  }
  return L;
}
function landCols(L, x, z) {
  const n = STATE.upper | 0; if (!n) return L;
  const [lu, lv] = liftLocal(x, z);
  for (const D of ULAND) {
    if (D.L > n || lu < D.u0 || lu > D.u1 || lv < D.v0 || lv > D.v1) continue;
    L = sub(L, D.y - .3, D.y);
    if (lv < D.v0 + .16 || lv > D.v1 - .16 || lu < D.u0 + .16 && Math.abs(lv) > LIFT.doorW) L = sub(L, D.y, D.y + 1.1);   // glass rails (.16 deep so a running body sample cannot tunnel through)
  }
  return L;
}

/* ---------- static solids (props): oriented boxes, carved out of the air columns ---------- */
const PROPS = [], GRID = new Map(), CELL = 6;
const gkey = (i, j) => i * 8192 + j;
/** add an oriented box solid: centre (x,z), half sizes (hx along dir, hz across), yaw dir as unit (dx,dz), y range */
export function addSolid(o) {
  const p = { x: o.x, z: o.z, hx: o.hx, hz: o.hz, dx: o.dx ?? 1, dz: o.dz ?? 0, y0: o.y0 ?? 0, y1: o.y1 ?? 3, cyl: o.cyl || 0, tag: o.tag || '' };
  const r = p.cyl || Math.hypot(p.hx, p.hz); PROPS.push(p);
  for (let i = Math.floor((p.x - r) / CELL); i <= Math.floor((p.x + r) / CELL); i++) for (let j = Math.floor((p.z - r) / CELL); j <= Math.floor((p.z + r) / CELL); j++) { const kk = gkey(i, j); let l = GRID.get(kk); if (!l) GRID.set(kk, l = []); l.push(p); }
  return p;
}
export function clearSolids(tag) { for (let i = PROPS.length - 1; i >= 0; i--) if (!tag || PROPS[i].tag === tag) PROPS.splice(i, 1); GRID.clear(); const keep = PROPS.splice(0); keep.forEach(addSolid); }
export const solidCount = () => PROPS.length;
function propHit(p, x, z) {
  const ddx = x - p.x, ddz = z - p.z;
  if (p.cyl) return ddx * ddx + ddz * ddz < p.cyl * p.cyl;
  const u = ddx * p.dx + ddz * p.dz, v = -ddx * p.dz + ddz * p.dx; return Math.abs(u) < p.hx && Math.abs(v) < p.hz;
}
function sub(L, y0, y1) {
  const out = [];
  for (const [lo, hi] of L) { if (y1 <= lo || y0 >= hi) { out.push([lo, hi]); continue; } if (y0 > lo) out.push([lo, y0]); if (y1 < hi) out.push([y1, hi]); }
  return out;
}
// curved solids that follow the bowl (counters, kiosk fronts, rails): t-range (normalised), k-range, y-range
const RSOL = [];
export function addRingSolid(o) { const r = { t0: Math.min(o.t0, o.t1), t1: Math.max(o.t0, o.t1), k0: Math.min(o.k0, o.k1), k1: Math.max(o.k0, o.k1), y0: o.y0 ?? 0, y1: o.y1 ?? 1.1, tag: o.tag || '' }; RSOL.push(r); return r; }
export const ringSolidCount = () => RSOL.length;
// corner stair towers (glass drums) block walking inside the bowl band; outside the facade the legacy box colliders apply
export const TOWERS = [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4].map(t => { const [x, z] = sp(t, 1.32); return { x, z, r: 5 }; });

/* ---------- air columns ---------- */
export const STATE = { upper: 0 };
export function columns(x, z) {
  const k = kOf(x, z); let L;
  if (k < 0 || k >= KOUT) L = [[0, INF]];
  else {
    const tn = tnorm(tOf(x, z, k));
    if (!inBowlT(tn)) L = [[0, INF]];
    else if (k >= KF) L = inR(tn, GATE_R) ? [[0, GATE_H], [30, INF]] : inR(tn, XBRIDGE_R) ? [[MEZZ, MEZZ + 2.5], [30, INF]] : [[30, INF]];
    else {
      const ais = inR(tn, AISLES), tr = k >= KTOP ? DECK : ais ? aisleY(k) : rowY(rowIdx(k));
      if (k < KI) {
        if (inR(tn, FV_R)) L = k < KPF ? [[0, INF]] : [[0, FV_CEIL], [tr, INF]];
        else if (k >= KI - WC_D && inR(tn, RESTROOMS.map(w => w.r))) L = [[0, 2.7], [Math.max(tr, 3), INF]];   // walk-in restrooms under the stand
        else if (inR(tn, MV_R) && k >= KMV0) L = [[MEZZ, INF]];
        else L = [[tr, INF]];
      } else {
        const mv = inR(tn, MV_R), sof = soffit(k);
        if (k < KM) {
          if (mv) L = k < KPM ? [[0, MEZZ_UNDER], [MEZZ, INF]] : [[0, MEZZ_UNDER], [MEZZ, sof], [tr, INF]];
          else L = [[0, sof], [tr, INF]];
        } else {
          // stair voids: flight + rails on the open mezzanine edges (outer side and the far end)
          let st = null, u = 0, esc = null, RUN = STAIR_N * STAIR_RUN;
          if (k <= STAIR_K1 + KBAL) for (const s of STAIRS) { const uu = (arcAtT(tn, s.k) - s.sb) * s.dir; if (uu >= -.22 && uu <= RUN + 1.2) { st = s; u = uu; break; } }
          if (!st && k <= STAIR_K1 + KBAL) for (const s of ESCS) { const uu = (arcAtT(tn, s.k) - s.sb) * s.dir; if (uu >= -.22 && uu <= ESC_LEN) { st = esc = s; u = uu; RUN = ESC_LEN - ESC_FLAT; break; } }
          const inFlight = st && u >= 0 && k >= STAIR_K0 && k <= STAIR_K1;
          const rail = st && !inFlight && ((k > STAIR_K1 && u < RUN - .25) || (u < 0 && k >= STAIR_K0 - .002));
          if (inFlight && esc) { const ey = escY(u), div = k > ESC_LANES[0][1] && k < ESC_LANES[1][0], edge = k < ESC_LANES[0][0] || k > ESC_LANES[1][1];
            L = [[div || edge ? Math.min(ey + 1.05, MEZZ + BALH) : ey, sof], [tr, INF]]; }
          else if (inFlight) L = [[stairY(st, tn), sof], [tr, INF]];
          else if (st && !esc && k < STAIR_K0 && k >= STAIR_K0 - .014 && u > .3 && u < RUN) L = [[Math.min(MEZZ, stairY(st, tn) + 1.0), sof], [tr, INF]];   // inner balustrade of the flight
          else if (st && !esc && k > STAIR_K1 && k <= STAIR_K1 + .014 && u > .3 && u < RUN) L = [[Math.min(MEZZ_UNDER - .01, stairY(st, tn) + 1.0), MEZZ_UNDER], [MEZZ + BALH, sof], [tr, INF]];   // outer balustrade below the slab
          else L = [[0, MEZZ_UNDER], [rail || (!mv && k < KM + KBAL) ? MEZZ + BALH : MEZZ, sof], [tr, INF]];
        }
      }
    }
    if (inBowlT(tnorm(tOf(x, z, k)))) { const tn = tnorm(tOf(x, z, k)); for (const r of RSOL) if (k >= r.k0 && k <= r.k1 && tn >= r.t0 && tn <= r.t1) L = sub(L, r.y0, r.y1); }
    for (const T of TOWERS) { const dx = x - T.x, dz = z - T.z; if (dx * dx + dz * dz < T.r * T.r && k < KOUT) { L = sub(L, -1, 40); } }
  }
  // upper tiers + lift landings
  if (k >= 0 && k < KOUT) { const tn2 = tnorm(tOf(x, z, k)); if (inBowlT(tn2)) L = upperCols(L, x, z, k, tn2); }
  L = landCols(L, x, z);
  // props
  const l = GRID.get(gkey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (l) for (const p of l) if (propHit(p, x, z)) L = sub(L, p.y0, p.y1);
  // lift: the shaft is solid except the car (moves) and the open landing door
  for (const LF of LIFTS) { const [lu, lv] = liftLocal(x, z, LF);
    if (LF.outer && lu > LF.hu - .05 && lu < LF.hu + .62 && Math.abs(lv) < LF.doorW + .25) {           // bridge slab + side rails from the door to the facade
      L = sub(L, MEZZ - .3, MEZZ); if (Math.abs(lv) > LF.doorW + .14) L = sub(L, MEZZ, MEZZ + 1.1); }
    if (Math.abs(lu) < LF.hu + .05 && Math.abs(lv) < LF.hv + .05) {
      L = sub(L, -1, LF.top);
      if (Math.abs(lu) < LF.cu && Math.abs(lv) < LF.cv) L.push([LF.y, LF.y + 2.6]);
      else if (lu > 0 && Math.abs(lv) < LF.doorW && LF.doorOpen > .85) L.push([LF.y, LF.y + LF.doorH]);
      L.sort((a, b) => a[0] - b[0]);
    } }
  return L;
}
/** floor under the feet: the floor of the interval the probe height is in (null = inside a solid) */
export function floorAt(x, z, y) {
  const L = columns(x, z); let best = null;
  for (const [lo, hi] of L) if (lo <= y + 1e-4 && hi > lo + .05 && (best === null || lo > best)) best = lo;
  return best;
}
/** can a body stand / pass at (x,z) with feet at y (stepping up at most tol)? returns the floor or null */
export function standAt(x, z, y, tol) {
  const L = columns(x, z); let pick = null;
  for (const iv of L) if (iv[0] <= y + tol + 1e-4 && (pick === null || iv[0] > pick[0])) pick = iv;
  if (!pick) return null;
  if (pick[1] < Math.max(pick[0], y) + BODY) return null;
  return pick[0];
}
/** body circle test (centre + 8 points at RAD) */
const OFF = Array.from({ length: 8 }, (_, i) => [Math.cos(i / 8 * TAU) * RAD, Math.sin(i / 8 * TAU) * RAD]);
export function bodyBlocked(x, z, y, tol) {
  if (standAt(x, z, y, tol) === null) return true;
  // upper-tier rows are only .6 m deep: use a slimmer body ring there so the owner fits on a row
  let sc = 1; if (y > 9 && STATE.upper) { const k = kOf(x, z); if (k > .6 && k < 1.11) sc = .62; }
  for (const [ox, oz] of OFF) if (standAt(x + ox * sc, z + oz * sc, y, tol) === null) return true;
  return false;
}
/** inside the stadium structure (k in the bowl band and t in the bowl) */
export function inStructure(x, z) { const k = kOf(x, z); if (k < -.05 || k >= KOUT + .02) return false; return inBowlT(tnorm(tOf(x, z, k))); }
/** camera: is the point inside solid (with a small margin)? */
export function camSolid(x, y, z) {
  const L = columns(x, z); for (const [lo, hi] of L) if (y > lo + .25 && y < hi - .3) return false;
  return true;
}
/** ceiling right above the feet (for the follow camera boom) */
export function ceilingAt(x, z, y) { const L = columns(x, z); for (const [lo, hi] of L) if (y >= lo - .05 && y < hi) return hi; return INF; }
export { INF };
