// stadium-interior.js  (walk-in stadium, 2026-12-16)
// The enterable bowl: ground concourse + upper concourse (mezzanine) under the stands, gates with turnstiles, concession
// stands, restrooms, wayfinding, stairs, a glass lift (ground / upper concourse / owner's office / VIP suites) and staff
// and fans. Geometry follows src/stadium-layout.js, which is also the physics/camera model, so what you see is what you
// walk on. Visual only: no economy, panel or match changes. Notes: design/environment-notes.md ("Walk-in stadium").
import { toonifyTree } from './interiors/_toon.js';   // movie pass 2026-12-28 (brief section 13)
import * as PPL from './stadium-people.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as L from './stadium-layout.js';

let T = null, C = null, A = null;
const TAU = Math.PI * 2;
const S = { built: false, root: null, mats: {}, lights: [], bakeU: { value: 1 }, people: [], tripods: null, lanes: [], lift: null, tier: 'high',
  night: 0, near: false, ind: null, pendingRoom: null, t: 0 };

/* ------------------------------------------------------------------ helpers */
const F = (t, k) => L.frame(t, k);
function basis(t, k, y) {             // X along -t (right-handed), Z outward (perpendicular to the curve), Y up
  const f = F(t, k); let zx = f.tz, zz = -f.tx; if (zx * f.nx + zz * f.nz < 0) { zx = -zx; zz = -zz; }
  return new T.Matrix4().makeBasis(new T.Vector3(-f.tx, 0, -f.tz), new T.Vector3(0, 1, 0), new T.Vector3(zx, 0, zz)).setPosition(f.x, y, f.z);
}
const off = (m, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => m.clone().multiply(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, ry, 0)), new T.Vector3(sx, sy, sz)));
const tAt = (f, k) => L.tAtArc(f * L.arcLen(k), k);
const arcT = (t, k) => L.arcAtT(t, k);
const tPlus = (t, k, m) => L.tAtArc(arcT(t, k) + m, k);   // move m metres along the ring
const subR = (R, cuts) => { let out = R.map(r => r.slice()); for (const c of cuts) { const nx = []; for (const r of out) { if (c[1] <= r[0] || c[0] >= r[1]) { nx.push(r); continue; } if (c[0] > r[0]) nx.push([r[0], c[0]]); if (c[1] < r[1]) nx.push([c[1], r[1]]); } out = nx; } return out.filter(r => r[1] - r[0] > 1e-5); };
const segs = (r, k, per = 1.2) => Math.max(2, Math.ceil((arcT(r[1], k) - arcT(r[0], k)) / per));
function canvas(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; }

class Batch {
  constructor() { this.l = []; }
  add(g, m, col) {
    let q = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    if (!q.attributes.normal) q.computeVertexNormals();
    const n = q.attributes.position.count; if (!q.attributes.uv) q.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2));
    if (m) q.applyMatrix4(m);
    const c = new T.Color(col ?? 0xffffff), ca = new Float32Array(n * 3); for (let i = 0; i < n; i++) ca.set([c.r, c.g, c.b], i * 3);
    q.setAttribute('color', new T.BufferAttribute(ca, 3)); q.morphAttributes = {}; q.clearGroups(); this.l.push(q); return q;
  }
  box(w, h, d, m, col) { return this.add(new T.BoxGeometry(w, h, d), m, col); }
  mesh(mat, { cast = true, recv = true, name = '', bake = true, lights = null } = {}) {
    if (!this.l.length) return null;
    const g = mergeGeometries(this.l, false); this.l = []; g.computeBoundingSphere();
    if (bake) bakeInto(g, lights || S.lights);
    const me = new T.Mesh(g, mat); me.castShadow = cast; me.receiveShadow = recv; me.name = 'si-' + name; me.userData.part = 'stadium-interior'; me.userData.camCollide = false;
    return me;
  }
}
// quad strip / grid in bowl parameter space: (k0,y0) -> (k1,y1) across, t0 -> t1 along; m subdivisions across
function sweep(B, t0, t1, n, k0, y0, k1, y1, o = {}) {
  const m = o.m || 1, pos = [], nor = [], uv = [], idx = [], e = 1e-4;
  for (let i = 0; i <= n; i++) {
    const t = t0 + (t1 - t0) * i / n, a = L.sp(t, k0), b = L.sp(t, k1);
    const ta = L.sp(t + e, (k0 + k1) / 2), tb = L.sp(t - e, (k0 + k1) / 2); const dt = new T.Vector3(ta[0] - tb[0], 0, ta[1] - tb[1]).normalize();
    const ds = new T.Vector3(b[0] - a[0], y1 - y0, b[1] - a[1]); if (ds.lengthSq() < 1e-12) ds.set(0, 1, 0); ds.normalize(); const nn = new T.Vector3().crossVectors(dt, ds).normalize();
    for (let j = 0; j <= m; j++) { const w = j / m; pos.push(a[0] + (b[0] - a[0]) * w, y0 + (y1 - y0) * w, a[1] + (b[1] - a[1]) * w); nor.push(nn.x, nn.y, nn.z); uv.push(i / n, w); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = (i + 1) * (m + 1) + j; idx.push(a, b, b + 1, a, b + 1, a + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return B.add(g, null, o.col);
}
// flat polygon in the (k, y) plane at fixed t; side = +1 faces +t, -1 faces -t, 0 both
function capAt(B, t, pts, side = 0, col) {
  const sh = new T.Shape(pts.map(p => new T.Vector2(p[0], p[1])));
  const f = F(t, .8), dir = new T.Vector3(f.tx, 0, f.tz);
  for (const flip of side === 0 ? [false, true] : [side < 0]) {
    const g = new T.ShapeGeometry(sh), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = p.getX(i), y = p.getY(i), q = L.sp(t, k); p.setXYZ(i, q[0], y, q[1]); }
    g.computeVertexNormals(); const n0 = new T.Vector3().fromBufferAttribute(g.attributes.normal, 0);
    if ((n0.dot(dir) < 0) !== flip) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const q = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = q; } g.computeVertexNormals(); }
    B.add(g, null, col);
  }
}
// curved box following the ring
function ringBox(B, t0, t1, k0, k1, y0, y1, col, o = {}) {
  const n = o.n || segs([t0, t1], (k0 + k1) / 2, o.per || 1.2), m = o.m || 1;
  if (!o.noTop) sweep(B, t0, t1, n, k0, y1, k1, y1, { col, m });
  if (o.bottom) sweep(B, t0, t1, n, k1, y0, k0, y0, { col });
  if (!o.noIn) sweep(B, t0, t1, n, k0, y0, k0, y1, { col, m });
  if (!o.noOut) sweep(B, t0, t1, n, k1, y1, k1, y0, { col, m });
  if (!o.noEnds) { capAt(B, t0, [[k0, y0], [k1, y0], [k1, y1], [k0, y1]], -1, col); capAt(B, t1, [[k0, y0], [k1, y0], [k1, y1], [k0, y1]], 1, col); }
}

/* ------------------------------------------------------------------ baked lighting (per vertex, static) */
function bakeInto(g, lights) {
  const p = g.attributes.position, n = g.attributes.normal, N = p.count, out = new Float32Array(N * 3);
  if (lights.length) {
    const cell = 10, grid = new Map(); lights.forEach(l => { const k = Math.floor(l.x / cell) * 4096 + Math.floor(l.z / cell); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(l); });
    for (let i = 0; i < N; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i); let r = 0, gg = 0, b = 0;
      const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const ls = grid.get((cx + a) * 4096 + cz + c); if (!ls) continue;
        for (const l of ls) { const dx = l.x - x, dy = l.y - y, dz = l.z - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > l.r * l.r) continue; const d = Math.sqrt(d2) + 1e-4;
          let nd = (dx * nx + dy * ny + dz * nz) / d; nd = nd > 0 ? nd * .85 + .15 : (l.wrap || 0) * .15; if (nd <= 0) continue;
          let sp = 1; if (l.down) { const c2 = -dy / d; sp = c2 <= 0 ? .12 : .12 + .88 * Math.pow(c2, l.down); }
          const fall = (1 - Math.min(1, d / l.r)) ** 2, v = l.i * nd * sp * fall / (d2 * .35 + 1);
          r += v * l.c[0]; gg += v * l.c[1]; b += v * l.c[2]; } }
      out[i * 3] = r; out[i * 3 + 1] = gg; out[i * 3 + 2] = b;
    }
  }
  g.setAttribute('aLight', new T.BufferAttribute(out, 3));
}
const WARM = [1, .82, .62], NEUTRAL = [1, .92, .8], COOL = [.85, .93, 1];
const light = (x, y, z, i, r, o = {}) => S.lights.push({ x, y, z, i, r, c: o.c || NEUTRAL, down: o.down ?? 1.2, wrap: o.wrap || 0 });
function bakedMat(m, key) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { if (prev) prev.call(m, sh, r); sh.uniforms.uBake = S.bakeU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLight; varying vec3 vBakeL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBakeL = aLight;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBake; varying vec3 vBakeL;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vBakeL * uBake;'); };
  const pk = m.customProgramCacheKey.bind(m); m.customProgramCacheKey = () => pk() + '|siBake' + key; m.needsUpdate = true; return m;
}

/* ------------------------------------------------------------------ atlas (menus, signs, screens, fridges) */
class Atlas {
  constructor(W, H) { this.W = W; this.H = H; this.c = canvas(W, H, g => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }); this.g = this.c.getContext('2d'); this.x = 0; this.y = 0; this.rowH = 0; this.tiles = {}; }
  tile(name, w, h, draw) {
    if (this.x + w > this.W) { this.x = 0; this.y += this.rowH + 2; this.rowH = 0; }
    const r = { x: this.x, y: this.y, w, h }; this.x += w + 2; this.rowH = Math.max(this.rowH, h);
    if (this.y + h > this.H) { console.warn('[stadium-interior] atlas full', name); }
    const g = this.g; g.save(); g.beginPath(); g.rect(r.x, r.y, w, h); g.clip(); g.translate(r.x, r.y); draw(g, w, h); g.restore();
    r.u0 = r.x / this.W; r.u1 = (r.x + w) / this.W; r.v0 = 1 - (r.y + h) / this.H; r.v1 = 1 - r.y / this.H; this.tiles[name] = r; return r;
  }
}
const FONT = (w, s) => `${w} ${s}px Barlow, "Helvetica Neue", Arial, sans-serif`;
const NAVY = '#13213a', TEAL = '#17c3b2', GOLD = '#ffc857', CORAL = '#ff5d5d';
function quadUV(w, h, r) { const g = new T.PlaneGeometry(w, h); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, r.u0 + (r.u1 - r.u0) * uv.getX(i), r.v0 + (r.v1 - r.v0) * uv.getY(i)); return g; }
function arrow(g, x, y, s, dir) { g.save(); g.translate(x, y); g.rotate(dir); g.beginPath(); g.moveTo(-s * .5, -s * .12); g.lineTo(s * .1, -s * .12); g.lineTo(s * .1, -s * .38); g.lineTo(s * .55, 0); g.lineTo(s * .1, s * .38); g.lineTo(s * .1, s * .12); g.lineTo(-s * .5, s * .12); g.closePath(); g.fill(); g.restore(); }
function wcIcon(g, x, y, s, female) { g.beginPath(); g.arc(x, y - s * .42, s * .1, 0, TAU); g.fill(); if (female) { g.beginPath(); g.moveTo(x, y - s * .3); g.lineTo(x + s * .2, y + s * .12); g.lineTo(x - s * .2, y + s * .12); g.closePath(); g.fill(); g.fillRect(x - s * .1, y + s * .1, s * .07, s * .32); g.fillRect(x + s * .03, y + s * .1, s * .07, s * .32); } else { g.fillRect(x - s * .13, y - s * .3, s * .26, s * .38); g.fillRect(x - s * .12, y + s * .06, s * .1, s * .38); g.fillRect(x + s * .02, y + s * .06, s * .1, s * .38); } }
const MENUS = {
  grill: [['Classic Dog', '7.50'], ['Chili Cheese Dog', '8.75'], ['Smash Burger', '11.00'], ['Chicken Tenders', '10.00'], ['Fries', '5.00'], ['Loaded Fries', '7.50']],
  bar: [['Harbour Lager', '9.00'], ['Pale Ale', '10.00'], ['Cider', '9.50'], ['Hard Seltzer', '9.50'], ['Soft Drink', '4.50'], ['Water', '3.50']],
  pizza: [['Margherita Slice', '6.50'], ['Pepperoni Slice', '7.00'], ['Veggie Slice', '7.00'], ['Whole Pie', '24.00'], ['Garlic Knots', '5.00'], ['Soft Drink', '4.50']],
  street: [['Fish Tacos (2)', '9.00'], ['Carnitas Bowl', '11.50'], ['Nachos', '8.00'], ['Bao Buns (3)', '9.50'], ['Churros', '5.50'], ['Agua Fresca', '4.75']],
  cafe: [['Espresso', '3.25'], ['Flat White', '4.75'], ['Hot Chocolate', '4.25'], ['Gelato Cup', '5.50'], ['Waffle Cone', '6.50'], ['Pastry', '4.00']],
  snack: [['Popcorn', '6.00'], ['Soft Pretzel', '5.50'], ['Nachos', '8.00'], ['Candy', '4.00'], ['Peanuts', '4.50'], ['Soft Drink', '4.50']],
};
const KCOL = { grill: '#c8452f', bar: '#1b6fa8', pizza: '#d9822b', street: '#2f9e6b', cafe: '#7a4b2a', snack: '#d4a017' };
function buildAtlas() {
  const At = new Atlas(2048, 2048), As = new Atlas(2048, 2560); As.page = 1; At.page = 0; S.atlas2 = As;
  At.tile('fridge', 256, 512, drawFridge);
  const poster = (name, top, l1, l2, col) => At.tile(name, 256, 384, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, col); gr.addColorStop(1, '#0b1626'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.15)'; g.lineWidth = 2; for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(W * .5, H * .38, 30 + i * 16, 0, TAU); g.stroke(); }
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(W / 2, 70); g.lineTo(W / 2 + 46, 92); g.lineTo(W / 2 + 40, 160); g.quadraticCurveTo(W / 2, 200, W / 2, 200); g.quadraticCurveTo(W / 2, 200, W / 2 - 40, 160); g.lineTo(W / 2 - 46, 92); g.closePath(); g.fill();
    g.fillStyle = col; g.beginPath(); g.moveTo(W / 2, 84); g.lineTo(W / 2 + 34, 100); g.lineTo(W / 2 + 30, 154); g.quadraticCurveTo(W / 2, 186, W / 2, 186); g.quadraticCurveTo(W / 2, 186, W / 2 - 30, 154); g.lineTo(W / 2 - 34, 100); g.closePath(); g.fill();
    g.fillStyle = GOLD; g.font = FONT(800, 24); g.textAlign = 'center'; g.fillText(top, W / 2, 245); g.fillStyle = '#fff'; g.font = FONT(800, 38); g.fillText(l1, W / 2, 292); g.font = FONT(500, 22); g.fillStyle = '#d6deea'; g.fillText(l2, W / 2, 330); });
  poster('p0', 'MEMBERS', 'SEASON', 'TICKETS ON SALE', '#0f6e66'); poster('p1', 'CLUB STORE', 'NEW HOME', 'KIT · OUT NOW', '#1b2b55'); poster('p2', 'THIS SUNDAY', 'FAMILY', 'DAY AT THE BOWL', '#8a2e3b'); poster('p3', 'HARBOUR', 'TOGETHER', 'SINCE 1924', '#20435f');
  for (const k of L.KIOSKS) {
    At.tile('name-' + k.id, 1020, 96, (g, w, h) => { g.fillStyle = '#0c0f14'; g.fillRect(0, 0, w, h); g.fillStyle = KCOL[k.kind]; g.fillRect(0, h - 8, w, 8); g.fillStyle = '#fff'; g.font = FONT(800, 64); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(k.name, w / 2, h / 2 - 2); });
    At.tile('menu-' + k.id, 1020, 200, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#1a1d23'); gr.addColorStop(1, '#0d0f13'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = KCOL[k.kind]; g.fillRect(0, 0, 300, h); g.fillStyle = 'rgba(255,255,255,.12)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(70 + (i % 3) * 80, 60 + Math.floor(i / 3) * 80, 30, 0, TAU); g.fill(); }
      g.fillStyle = '#fff'; g.font = FONT(700, 26); g.textAlign = 'left'; g.fillText('TODAY', 24, h - 24); g.fillStyle = GOLD; g.fillText('MATCH DAY MENU', 110, h - 24);
      const it = MENUS[k.kind]; g.textBaseline = 'middle';
      it.forEach(([n, p], i) => { const col = i < 3 ? 0 : 1, row = i % 3, x = 362 + col * 340, y = 40 + row * 58; g.fillStyle = '#f4f1ea'; g.font = FONT(600, 27); g.textAlign = 'left'; g.fillText(n, x, y, 190); g.fillStyle = GOLD; g.font = FONT(700, 27); g.textAlign = 'right'; g.fillText('$' + p, x + 296, y);
        g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(x, y + 26); g.lineTo(x + 296, y + 26); g.stroke(); });
    });
  }
  buildAtlas2(At, As); S.atlas = At; return At;
}
function drawFridge(g, w, h) {
  {
    g.fillStyle = '#dfe9f2'; g.fillRect(0, 0, w, h); const cols = ['#c0392b', '#1e5aa8', '#f2c94c', '#27ae60', '#e67e22', '#8e44ad', '#ecf0f1', '#16a085'];
    for (let s = 0; s < 5; s++) { const y = 20 + s * 98; g.fillStyle = '#9aa7b2'; g.fillRect(0, y + 84, w, 6);
      for (let i = 0; i < 9; i++) { const x = 8 + i * 27, c = cols[(i * 3 + s * 5) % cols.length], tall = (s + i) % 3 === 0; g.fillStyle = c; if (tall) { g.fillRect(x + 4, y + 18, 16, 66); g.fillRect(x + 9, y + 4, 6, 16); } else { g.fillRect(x + 2, y + 36, 20, 48); }
        g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x + (tall ? 6 : 4), y + (tall ? 26 : 42), 3, tall ? 50 : 34); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(x + (tall ? 4 : 2), y + (tall ? 46 : 58), tall ? 16 : 20, 10); } }
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(255,255,255,.25)'); gr.addColorStop(.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,.18)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b3138'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10); g.fillRect(0, 0, 8, h); g.fillRect(w - 8, 0, 8, h);
  }
}
function buildAtlas2(At, As) {
  const food = (name, draw) => At.tile(name, 512, 128, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fff2d0'); gr.addColorStop(1, '#c58a4a'); g.fillStyle = gr; g.fillRect(0, 0, w, h); draw(g, w, h); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, w, 18); });
  food('food-grill', (g, w, h) => { for (let i = 0; i < 10; i++) { const x = 20 + i * 48; g.fillStyle = '#e8c07a'; g.beginPath(); g.ellipse(x + 20, 80, 22, 12, 0, 0, TAU); g.fill(); g.fillStyle = '#8a3b1e'; g.beginPath(); g.ellipse(x + 20, 76, 20, 6, 0, 0, TAU); g.fill(); } g.fillStyle = '#b8860b'; for (let i = 0; i < 6; i++) g.fillRect(30 + i * 80, 100, 60, 18); });
  food('food-pizza', (g, w, h) => { for (let i = 0; i < 4; i++) { const x = 64 + i * 124; g.fillStyle = '#d9a556'; g.beginPath(); g.arc(x, 76, 50, 0, TAU); g.fill(); g.fillStyle = '#c0392b'; g.beginPath(); g.arc(x, 76, 42, 0, TAU); g.fill(); g.fillStyle = '#f5e6b0'; for (let j = 0; j < 9; j++) { g.beginPath(); g.arc(x + Math.cos(j * 1.7) * 26, 76 + Math.sin(j * 1.7) * 22, 7, 0, TAU); g.fill(); } g.strokeStyle = '#7a4a1a'; g.lineWidth = 2; for (let j = 0; j < 4; j++) { g.beginPath(); g.moveTo(x, 76); g.lineTo(x + Math.cos(j * Math.PI / 2) * 50, 76 + Math.sin(j * Math.PI / 2) * 50); g.stroke(); } } });
  food('food-cafe', (g, w, h) => { const cs = ['#f7d6e0', '#c8e6c9', '#fff3b0', '#d7b899', '#f4a6a6', '#e0c3fc', '#b3e5fc', '#ffffff']; for (let i = 0; i < 8; i++) { g.fillStyle = '#9fb3bf'; g.fillRect(8 + i * 63, 40, 56, 80); g.fillStyle = cs[i]; g.beginPath(); g.ellipse(36 + i * 63, 64, 26, 16, 0, 0, TAU); g.fill(); g.fillRect(10 + i * 63, 64, 52, 50); } });
  food('food-snack', (g, w, h) => { g.fillStyle = '#ffe9a0'; g.fillRect(0, 30, w, 98); for (let i = 0; i < 400; i++) { g.fillStyle = Math.random() < .5 ? '#fff7d6' : '#f3d27a'; g.beginPath(); g.arc(Math.random() * w, 40 + Math.random() * 88, 5 + Math.random() * 4, 0, TAU); g.fill(); } });
  At.tile('pos', 128, 96, (g, w, h) => { g.fillStyle = '#0d1520'; g.fillRect(0, 0, w, h); g.fillStyle = TEAL; g.fillRect(6, 6, w - 12, 14); const c = ['#2d6cdf', '#27ae60', '#f39c12', '#8e44ad', '#16a085', '#c0392b']; for (let i = 0; i < 6; i++) { g.fillStyle = c[i]; g.fillRect(8 + (i % 3) * 39, 28 + Math.floor(i / 3) * 30, 34, 24); } g.fillStyle = '#fff'; g.fillRect(8, 88, 70, 4); });
  At.tile('scan', 64, 64, (g, w, h) => { g.fillStyle = '#04150c'; g.fillRect(0, 0, w, h); g.fillStyle = '#2ee87a'; g.beginPath(); g.arc(32, 26, 14, 0, TAU); g.fill(); g.fillStyle = '#04150c'; g.font = FONT(800, 20); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('✓', 32, 27); g.fillStyle = '#2ee87a'; g.font = FONT(700, 11); g.fillText('SCAN TICKET', 32, 54); });
  At.tile('lightpanel', 64, 64, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); });
  At.tile('grillglow', 256, 64, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ff9a3c'); gr.addColorStop(1, '#5a1a08'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#2a1208'; for (let x = 0; x < w; x += 14) g.fillRect(x, 0, 4, h); });
  At.tile('ovenmouth', 128, 64, (g, w, h) => { g.fillStyle = '#1a0c06'; g.fillRect(0, 0, w, h); const gr = g.createRadialGradient(64, 56, 4, 64, 56, 60); gr.addColorStop(0, '#ffd27a'); gr.addColorStop(.4, '#ff6a1a'); gr.addColorStop(1, '#2a0d04'); g.fillStyle = gr; g.beginPath(); g.ellipse(64, 64, 56, 44, 0, Math.PI, TAU); g.fill(); });
  At.tile('bottles', 512, 128, (g, w, h) => { g.fillStyle = '#20150d'; g.fillRect(0, 0, w, h); const c = ['#3f6b2a', '#7a2b1e', '#c9a54a', '#2a4f7a', '#d9d2c0', '#5a2a4a']; for (let s = 0; s < 2; s++) for (let i = 0; i < 22; i++) { const x = 8 + i * 23, y = 10 + s * 60; g.fillStyle = c[(i + s * 3) % c.length]; g.fillRect(x + 5, y + 16, 12, 38); g.fillRect(x + 8, y + 2, 6, 16); g.fillStyle = '#f2ead8'; g.fillRect(x + 5, y + 30, 12, 10); } g.fillStyle = '#ffcf87'; g.fillRect(0, 56, w, 4); g.fillRect(0, h - 6, w, 6); });
  // wayfinding, sections, gates, restrooms, lift, stairs, posters
  const sign = (name, draw, w = 680, h = 128, bg = NAVY) => As.tile(name, w, h, (g, W, H) => { g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(0, 0, W, 4); g.fillStyle = '#fff'; g.textBaseline = 'middle'; draw(g, W, H); });
  for (const v of L.FV) sign('sec-' + v.id, (g, W, H) => { g.fillStyle = TEAL; g.fillRect(0, 0, 150, H); g.fillStyle = '#fff'; g.font = FONT(800, 66); g.textAlign = 'center'; g.fillText(String(v.sec), 75, H / 2 + 2); g.textAlign = 'left'; g.font = FONT(700, 44); g.fillText(`SECTIONS ${v.sec} · ${v.sec + 1}`, 175, H / 2 - 16); g.font = FONT(500, 28); g.fillStyle = '#b8c4d6'; g.fillText('LOWER TIER · PITCH ACCESS', 175, H / 2 + 30); });
  for (const v of L.MV) sign('msec-' + v.id, (g, W, H) => { g.fillStyle = GOLD; g.fillRect(0, 0, 150, H); g.fillStyle = NAVY; g.font = FONT(800, 66); g.textAlign = 'center'; g.fillText(String(v.sec), 75, H / 2 + 2); g.fillStyle = '#fff'; g.textAlign = 'left'; g.font = FONT(700, 44); g.fillText(`SECTION ${v.sec}`, 175, H / 2 - 16); g.font = FONT(500, 28); g.fillStyle = '#b8c4d6'; g.fillText('MID TIER · ROWS 8–16', 175, H / 2 + 30); });
  for (const gt of L.GATES) {
    sign('gate-' + gt.id, (g, W, H) => { g.fillStyle = '#0b0e12'; g.fillRect(0, 0, W, H); g.fillStyle = TEAL; g.fillRect(0, H - 10, W, 10); g.fillStyle = '#fff'; g.font = FONT(800, 92); g.textAlign = 'center'; g.fillText('GATE ' + gt.id, W / 2, H / 2 - 4); }, 1020, 160, '#0b0e12');
    sign('gatein-' + gt.id, (g, W, H) => { g.font = FONT(800, 50); g.textAlign = 'left'; g.fillStyle = GOLD; g.fillText('GATE ' + gt.id, 30, H / 2); g.fillStyle = '#fff'; g.font = FONT(600, 40); g.fillText('EXIT · PLAZA', 270, H / 2); arrow(g, W - 70, H / 2, 70, 0); });
    sign('gatescan-' + gt.id, (g, W, H) => { g.font = FONT(700, 42); g.textAlign = 'center'; g.fillText('TICKETS · SCAN YOUR PHONE HERE', W / 2, H / 2); }, 680, 96);
  }
  sign('wc', (g, W, H) => { g.fillStyle = '#fff'; wcIcon(g, 70, H / 2 + 10, 90, false); wcIcon(g, 150, H / 2 + 10, 90, true); g.font = FONT(700, 50); g.textAlign = 'left'; g.fillText('RESTROOMS', 220, H / 2); });
  sign('lift', (g, W, H) => { g.fillStyle = GOLD; g.fillRect(0, 0, 120, H); g.fillStyle = NAVY; arrow(g, 60, H / 2, 70, -Math.PI / 2); g.fillStyle = '#fff'; g.textAlign = 'left'; g.font = FONT(800, 46); g.fillText('LIFT', 145, H / 2 - 20); g.font = FONT(500, 28); g.fillStyle = '#d6deea'; g.fillText("UPPER CONCOURSE · OWNER'S OFFICE · VIP SUITES", 145, H / 2 + 28); }, 1020, 128);
  sign('stairs', (g, W, H) => { g.fillStyle = GOLD; arrow(g, 60, H / 2, 70, -Math.PI / 2); g.fillStyle = '#fff'; g.textAlign = 'left'; g.font = FONT(700, 46); g.fillText('UPPER CONCOURSE', 120, H / 2 - 14); g.font = FONT(500, 28); g.fillStyle = '#b8c4d6'; g.fillText('MID-TIER SECTIONS · FAN BAR', 120, H / 2 + 30); });
  sign('esc', (g, W, H) => { g.fillStyle = TEAL; g.fillRect(0, 0, 120, H); g.fillStyle = '#fff'; arrow(g, 60, H / 2, 70, -Math.PI / 2); g.textAlign = 'left'; g.font = FONT(800, 46); g.fillText('ESCALATORS', 140, H / 2 - 16); g.font = FONT(500, 30); g.fillStyle = '#c9d3e2'; g.fillText('UPPER CONCOURSE · FAN BAR', 140, H / 2 + 28); });
  sign('escdn', (g, W, H) => { g.fillStyle = TEAL; g.fillRect(0, 0, 120, H); g.fillStyle = '#fff'; arrow(g, 60, H / 2, 70, Math.PI / 2); g.textAlign = 'left'; g.font = FONT(800, 46); g.fillText('ESCALATORS', 140, H / 2 - 16); g.font = FONT(500, 30); g.fillStyle = '#c9d3e2'; g.fillText('GROUND · GATES · FOOD', 140, H / 2 + 28); });
  sign('fanbar', (g, W, H) => { g.fillStyle = '#0b0e12'; g.fillRect(0, 0, W, H); g.fillStyle = GOLD; g.font = FONT(800, 70); g.textAlign = 'center'; g.fillText('THE HARBOUR BAR', W / 2, H / 2); g.fillStyle = TEAL; g.fillRect(40, H - 14, W - 80, 6); }, 680, 128, '#0b0e12');
}

/* ------------------------------------------------------------------ materials */
function makeMats() {
  const M = S.mats, P = (n, o) => A.pbr(n, o);
  M.floor = bakedMat(P('Concrete034', { color: 0x7d7a75, roughness: .22, normalScale: .12, worldUV: 3.2, macro: { scale: 14, strength: .14 }, envMapIntensity: .9 }), 'floor');   // polished, sealed concrete
  M.tile = bakedMat(P('Marble012', { color: 0xc9c6c0, roughness: .28, worldUV: 2.6, macro: { scale: 10, strength: .08 }, envMapIntensity: .6 }), 'tile');
  M.wall = bakedMat(P('Concrete034', { color: 0xd3d1cc, roughness: .78, normalScale: .35, worldUV: 2.4, macro: { scale: 6, strength: .14 }, envMapIntensity: .45, vertexColors: true }), 'wall');   // precast concrete panels
  M.conc = bakedMat(P('Concrete034', { color: 0xb5b0a8, roughness: .85, worldUV: 4.5, macro: { scale: 12, strength: .14 }, envMapIntensity: .45, vertexColors: true }), 'conc');
  // kitchen / restroom wall: white subway tiles (generated), world-space UVs
  const sub = canvas(256, 256, (g, w, h) => { g.fillStyle = '#cbbfa9'; g.fillRect(0, 0, w, h); for (let r = 0; r < 8; r++) for (let c = -1; c < 4; c++) { const x = c * 64 + (r % 2) * 32, y = r * 32; const v = 238 + Math.floor(Math.random() * 10); g.fillStyle = `rgb(${v},${v - 7},${v - 20})`; g.fillRect(x + 2, y + 2, 60, 28); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x + 4, y + 4, 56, 4); } });
  const st = new T.CanvasTexture(sub); st.colorSpace = T.SRGBColorSpace; st.wrapS = st.wrapT = T.RepeatWrapping; st.anisotropy = 8;
  M.kitchen = bakedMat(A.worldMaterial(new T.MeshStandardMaterial({ map: st, roughness: .18, envMapIntensity: .7 }), { scale: .6 }), 'kitchen');
  M.metal = bakedMat(P('Metal032', { color: 0xc8ccd0, metalness: 1, roughness: .32, worldUV: 1.2, envMapIntensity: .8, vertexColors: true }), 'metal');
  M.dark = bakedMat(new T.MeshStandardMaterial({ color: 0xffffff, roughness: .55, metalness: .3, vertexColors: true, envMapIntensity: .6 }), 'dark');
  M.lam = bakedMat(new T.MeshStandardMaterial({ color: 0xffffff, roughness: .38, metalness: 0, vertexColors: true, envMapIntensity: .7 }), 'lam');
  M.glass = new T.MeshPhysicalMaterial({ color: 0xcfe0e6, roughness: .04, metalness: 0, transparent: true, opacity: .16, clearcoat: 1, depthWrite: false, side: T.DoubleSide, envMapIntensity: 1 });
  M.sign = bakedMat(new T.MeshStandardMaterial({ color: 0xffffff, map: null, emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 1.1, roughness: .35, toneMapped: true }), 'sign');
  M.sign2 = bakedMat(new T.MeshStandardMaterial({ color: 0xffffff, map: null, emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 1.1, roughness: .35, toneMapped: true }), 'sign2');
  M.fix = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1dc, emissiveIntensity: 5, roughness: .4 });
  M.paint = bakedMat(new T.MeshStandardMaterial({ color: 0xffffff, roughness: .6, vertexColors: true }), 'paint');
  return M;
}

/* ------------------------------------------------------------------ build */
const DADO = 0x3d5f66, WALLC = 0xe4e2de, RISE = 0xd2cdc3;
function build(ctx) {
  const M = S.mats, At = buildAtlas(); const atex = new T.CanvasTexture(At.c); atex.colorSpace = T.SRGBColorSpace; atex.anisotropy = 8; M.sign.map = atex; M.sign.emissiveMap = atex; M.sign.needsUpdate = true; S.atex = atex;
  const atex2 = new T.CanvasTexture(S.atlas2.c); atex2.colorSpace = T.SRGBColorSpace; atex2.anisotropy = 8; M.sign2.map = atex2; M.sign2.emissiveMap = atex2; M.sign2.needsUpdate = true; S.atex2 = atex2;
  const root = new T.Group(); root.name = 'stadium-interior'; root.userData.part = 'stadium-interior'; S.root = root;
  const B = { floor: new Batch(), tile: new Batch(), wall: new Batch(), conc: new Batch(), kitchen: new Batch(), metal: new Batch(), dark: new Batch(), lam: new Batch(), glass: new Batch(), sign: new Batch(), sign2: new Batch(), fix: new Batch(), paint: new Batch() };
  const full = [[L.TA, L.TB]], KC = (L.KI + L.KF) / 2;
  const SIGN = (m, w, h, name, dbl) => { let r = At.tiles[name], bb = B.sign; if (!r) { r = S.atlas2.tiles[name]; bb = B.sign2; } if (!r) { console.warn('[stadium-interior] missing tile', name); return; } bb.add(quadUV(w, h, r), m); if (dbl) bb.add(quadUV(w, h, r), off(m, 0, 0, 0, Math.PI)); };
  const stairR = [...L.STAIRS.map(s => s.r), ...L.ESC_R];
  const liftT = [L.TB - .03, L.TB];

  /* ---- lights first (they are baked into every batch) ---- */
  const lineLights = (k, yf, step, i, r, skip) => { const Ln = arcT(L.TB, k); for (let s = 3; s < Ln - 2; s += step) { const t = L.tAtArc(s, k); if (skip && skip(t)) continue; const p = L.sp(t, k); light(p[0], yf(k) - .15, p[1], i, r, { down: 1.1 }); S.fixtures.push({ t, k, y: yf(k) }); } };
  S.fixtures = [];
  lineLights(.74, k => L.soffit(k) - .05, 6.5, 2.6, 9, t => !!L.inRanges(t, L.MV_R));
  lineLights(.74, () => L.MEZZ_UNDER - .02, 6.5, 0, 0, t => !L.inRanges(t, L.MV_R));     // under the mid-vomitory bridges
  lineLights(.985, () => L.MEZZ_UNDER - .02, 6, 2.4, 8, t => !!L.inRanges(t, stairR));
  lineLights(.99, k => L.soffit(k) - .05, 6, 2.2, 8);
  for (const kq of L.KIOSKS) { const n = Math.max(2, Math.round(kq.w / 3.3)); for (let i = 0; i < n; i++) { const t = kq.r[0] + (kq.r[1] - kq.r[0]) * (i + .5) / n, p = L.sp(t, L.KI + .012); light(p[0], 3.0, p[1], 3.2, 6, { c: WARM, down: 1.6 }); const q = L.sp(t, L.KI - .05); light(q[0], 2.9, q[1], 2.2, 4, { c: NEUTRAL }); } }
  for (const w of L.RESTROOMS) { const t = (w.r[0] + w.r[1]) / 2, p = L.sp(t, L.KI - .02); light(p[0], 2.5, p[1], 1.6, 5, { c: COOL }); }
  for (const g of L.GATES) { for (const u of [.3, .7]) { const t = g.r[0] + (g.r[1] - g.r[0]) * u, p = L.sp(t, 1.26), q = L.sp(t, 1.06); light(p[0], 4.3, p[1], 3, 8, { c: NEUTRAL }); light(q[0], 3.6, q[1], 2.4, 7); } }
  for (const s of L.STAIRS) for (const u of [.25, .75]) { const t = s.r[0] + (s.r[1] - s.r[0]) * u, p = L.sp(t, s.k); light(p[0], L.soffit(s.k) - .3, p[1], 2.4, 9, { down: .8 }); }
  for (const v of L.FV) { const t = (v.r[0] + v.r[1]) / 2; for (const k of [.32, .5]) { const p = L.sp(t, k); light(p[0], L.FV_CEIL - .08, p[1], 1.4, 4); } }

  /* ---- ground concourse floor (+ thresholds at the gates and the ends) ---- */
  sweep(B.floor, L.TA, L.TB, 520, L.KI, .026, L.KF, .026, { m: 8 });
  for (const g of L.GATES) sweep(B.dark, g.r[0], g.r[1], 6, L.KF - .01, .009, L.KOUT + .04, .009, { col: 0x24272b, m: 2 });
  // painted walk-lane edge lines and a teal guide stripe along the wall
  for (const r of subR(full, [...L.KIOSKS.map(k => k.r), ...L.RESTROOMS.map(w => w.r), ...L.FV_R])) sweep(B.paint, r[0], r[1], segs(r, L.KI), L.KI + .012, .03, L.KI + .016, .03, { col: 0x17c3b2 });
  /* ---- upper concourse slab ---- */
  const mezzR = subR(full, stairR);
  for (const r of mezzR) { sweep(B.tile, r[0], r[1], segs(r, .98), L.KM, L.MEZZ + .003, L.KF, L.MEZZ + .003, { m: 4 }); sweep(B.wall, r[0], r[1], segs(r, .98), L.KF, L.MEZZ_UNDER, L.KM, L.MEZZ_UNDER, { m: 4, col: 0xe9e6df }); }
  for (const r of stairR) { for (const [a, b] of [[L.KM, L.STAIR_K0], [L.STAIR_K1, L.KF]]) { sweep(B.tile, r[0], r[1], segs(r, .98), a, L.MEZZ + .003, b, L.MEZZ + .003, { m: 1 }); sweep(B.wall, r[0], r[1], segs(r, .98), b, L.MEZZ_UNDER, a, L.MEZZ_UNDER, { col: 0xe9e6df }); }
    sweep(B.conc, r[0], r[1], segs(r, .98), L.STAIR_K0, L.MEZZ, L.STAIR_K0, L.MEZZ_UNDER, {}); sweep(B.conc, r[0], r[1], segs(r, .98), L.STAIR_K1, L.MEZZ_UNDER, L.STAIR_K1, L.MEZZ, {}); }
  sweep(B.conc, L.TA, L.TB, 520, L.KM, L.MEZZ_UNDER, L.KM, L.MEZZ + .003, { col: 0xd8d4cc });                      // slab edge
  for (const [t, side] of [[L.TA, -1], [L.TB, 1]]) capAt(B.conc, t, [[L.KM, L.MEZZ_UNDER], [L.KF, L.MEZZ_UNDER], [L.KF, L.MEZZ], [L.KM, L.MEZZ]], side);
  /* ---- rake soffit (ceiling) ---- */
  for (const r of full) sweep(B.conc, r[0], r[1], 520, L.KF, L.soffit(L.KF), L.KPM, L.soffit(L.KPM), { m: 2, col: 0xc9c5bd });
  for (const r of subR(full, L.MV_R)) sweep(B.conc, r[0], r[1], segs(r, .7), L.KPM, L.soffit(L.KPM), L.KI, L.soffit(L.KI), { m: 4, col: 0xc9c5bd });
  // downstand beams under the rake every ~9 m (structure read)
  { const Ln = arcT(L.TB, .9); for (let s = 4; s < Ln - 3; s += 9) { const t = L.tAtArc(s, .9); if (L.inRanges(t, L.MV_R) || L.inRanges(t, stairR)) continue; const t2 = tPlus(t, .9, .45);
    const pts = []; for (const k of [L.KI, L.KF]) pts.push([k, L.soffit(k)]); sweep(B.conc, t, t2, 1, L.KF, L.soffit(L.KF) - .45, L.KM, L.soffit(L.KM) - .45, { col: 0xc9c5bd });
    capAt(B.conc, t, [[L.KM, L.soffit(L.KM) - .45], [L.KF, L.soffit(L.KF) - .45], [L.KF, L.soffit(L.KF)], [L.KM, L.soffit(L.KM)]], -1, 0xc9c5bd); capAt(B.conc, t2, [[L.KM, L.soffit(L.KM) - .45], [L.KF, L.soffit(L.KF) - .45], [L.KF, L.soffit(L.KF)], [L.KM, L.soffit(L.KM)]], 1, 0xc9c5bd); } }
  /* ---- inner wall (back of the lower stand) with openings ---- */
  const OPEN = [...L.FV.map(v => ({ r: v.r, top: L.FV_CEIL })), ...L.KIOSKS.map(k => ({ r: k.r, top: 3.1 })), ...L.RESTROOMS.map(w => ({ r: w.r, top: 2.7 }))];
  const wallTop = L.soffit(L.KI);
  const plain = subR(full, [...OPEN.map(o => o.r), ...L.MV_R]);
  const wallSeg = (r, y0, y1) => { if (y1 <= y0) return; if (y0 < 1.25) { sweep(B.wall, r[0], r[1], segs(r, L.KI), L.KI, Math.min(1.25, y1), L.KI, Math.max(y0, .14), { col: DADO, m: 2 }); } if (y1 > 1.25) sweep(B.wall, r[0], r[1], segs(r, L.KI), L.KI, y1, L.KI, Math.max(1.25, y0), { col: WALLC, m: 3 }); };
  for (const r of plain) { wallSeg(r, 0, wallTop); sweep(B.dark, r[0], r[1], segs(r, L.KI), L.KI + .002, .14, L.KI + .002, 0, { col: 0x1a1c20 }); }
  for (const r of L.MV_R) { const q = subR([r], OPEN.map(o => o.r)); for (const z of q) { wallSeg(z, 0, L.MEZZ_UNDER); sweep(B.dark, z[0], z[1], 2, L.KI + .002, .14, L.KI + .002, 0, { col: 0x1a1c20 }); } }
  for (const o of OPEN) { const top = L.inRanges((o.r[0] + o.r[1]) / 2, L.MV_R) ? L.MEZZ_UNDER : wallTop; sweep(B.wall, o.r[0], o.r[1], segs(o.r, L.KI), L.KI, top, L.KI, o.top, { col: WALLC, m: 2 }); sweep(B.dark, o.r[0], o.r[1], segs(o.r, L.KI), L.KI + .004, o.top - .12, L.KI + .004, o.top, { col: 0x23272d }); }
  // precast panel joints on the inner wall (vertical every 2.4 m, horizontal at 1.25 and 2.65)
  for (const r of plain) { const a0 = arcT(r[0], L.KI), a1 = arcT(r[1], L.KI); for (let a = a0 + 2.4; a < a1 - .3; a += 2.4) { const t = L.tAtArc(a, L.KI); sweep(B.dark, t, tPlus(t, L.KI, .018), 1, L.KI + .0012, Math.min(wallTop, 4.6), L.KI + .0012, 1.25, { col: 0x8f8c86 }); }
    for (const y of [2.65]) sweep(B.dark, r[0], r[1], segs(r, L.KI), L.KI + .0012, y + .009, L.KI + .0012, y - .009, { col: 0x8f8c86 }); }
  // front-vomitory portals: steel frames + section signs; tunnel lights
  for (const v of L.FV) { const tc = (v.r[0] + v.r[1]) / 2, m = basis(tc, L.KI + .006, 0);
    for (const t of v.r) ringBox(B.dark, t, t + (t === v.r[0] ? .0012 : -.0012), L.KI, L.KI + .008, 0, L.FV_CEIL, 0x2a2e34, { n: 1 });
    SIGN(off(m, 0, L.FV_CEIL + .55, .02), 2.9, .48, 'sec-' + v.id); B.dark.box(3.0, .56, .06, off(m, 0, L.FV_CEIL + .55, -.015), 0x0e1116);
    for (const k of [.32, .5]) { const mm = basis(tc, k, L.FV_CEIL - .03); B.fix.box(1.4, .04, .18, mm); } }
  /* ---- kiosks: recess kitchen, counter, menu boards, fridges, equipment, queue rails ---- */
  const KR = L.KI - .085;
  for (const kq of L.KIOSKS) {
    const [t0, t1] = kq.r, tc = (t0 + t1) / 2, n = segs(kq.r, L.KI, .6), col = new T.Color(KCOL[kq.kind]).getHex();
    sweep(B.kitchen, t0, t1, n, KR, 3.1, KR, 0, { m: 3 });                                          // back wall
    sweep(B.wall, t0, t1, n, L.KI, 3.1, KR, 3.1, { col: 0xf0efea, m: 2 });                          // recess ceiling
    sweep(B.dark, t0, t1, n, KR, .006, L.KI, .006, { col: 0x3a3835 });                              // kitchen floor
    capAt(B.kitchen, t0, [[KR, 0], [L.KI, 0], [L.KI, 3.1], [KR, 3.1]], 1); capAt(B.kitchen, t1, [[KR, 0], [L.KI, 0], [L.KI, 3.1], [KR, 3.1]], -1);
    const ti0 = tPlus(t0, L.KI, .15), ti1 = tPlus(t1, L.KI, -.15);
    ringBox(B.lam, ti0, ti1, L.KI - .006, L.KI + .028, .1, 1.02, col, { per: .6 });                 // counter front (brand colour)
    ringBox(B.dark, ti0, ti1, L.KI - .004, L.KI + .024, 0, .1, 0x2a3040, { per: .6, noTop: true });   // toe kick (ink navy, never black)
    ringBox(B.metal, ti0, ti1, L.KI - .008, L.KI + .033, 1.02, 1.07, 0xe6e8ea, { per: .6 });          // stainless top
    sweep(B.metal, ti0, ti1, segs([ti0, ti1], L.KI, .6), L.KI + .0285, .55, L.KI + .0285, .5, { col: 0xd0d3d6 });  // kick rail
    L.addRingSolid({ t0: ti0, t1: ti1, k0: L.KI - .02, k1: L.KI + .036, y0: 0, y1: 1.1, tag: 'kiosk' });
    // menu boards + lit name band on the lintel (3 straight panels following the curve)
    const panels = 3; for (let i = 0; i < panels; i++) { const a = t0 + (t1 - t0) * i / panels, b = t0 + (t1 - t0) * (i + 1) / panels, tm = (a + b) / 2, w = arcT(b, L.KI) - arcT(a, L.KI);
      const m = basis(tm, L.KI + .004, 0), r = At.tiles['menu-' + kq.id]; const ii = panels - 1 - i, sub = { u0: r.u0 + (r.u1 - r.u0) * ii / panels, u1: r.u0 + (r.u1 - r.u0) * (ii + 1) / panels, v0: r.v0, v1: r.v1 };
      B.sign.add(quadUV(w - .02, 1.05, sub), off(m, 0, 3.78, .02)); const rn = At.tiles['name-' + kq.id]; B.sign.add(quadUV(w - .02, .42, { u0: rn.u0 + (rn.u1 - rn.u0) * ii / panels, u1: rn.u0 + (rn.u1 - rn.u0) * (ii + 1) / panels, v0: rn.v0, v1: rn.v1 }), off(m, 0, 4.5, .02)); }
    ringBox(B.dark, t0, t1, L.KI, L.KI + .0025, 3.2, 4.78, 0x1b2540, { per: .6, noTop: true });
    // interiors pass 2026-12-28 (brief 13): sophisticated stylized concession fronts. Fluted counter front in a deeper
    // brand tone, an oak lip under the stainless top, a projecting brand canopy with a warm soffit strip over the counter,
    // and an inlaid queue mat on the floor. All overhead or flush: the counter solid and queue rails are unchanged.
    { const cd = new T.Color(col).multiplyScalar(.78).getHex(), ns = Math.max(8, Math.round((arcT(ti1, L.KI) - arcT(ti0, L.KI)) / .17));
      for (let i = 0; i < ns; i++) { const t = ti0 + (ti1 - ti0) * (i + .5) / ns; B.lam.add(new T.CylinderGeometry(.038, .038, .8, 8), off(basis(t, L.KI + .028, 0), 0, .55, .005), cd); }
      ringBox(B.lam, ti0, ti1, L.KI + .0272, L.KI + .0318, .93, 1.005, 0xc49a6c, { per: .6 });
      ringBox(B.lam, t0, t1, L.KI - .002, L.KI + .052, 3.1, 3.2, col, { per: .6, bottom: true });
      ringBox(B.lam, t0, t1, L.KI + .049, L.KI + .053, 3.04, 3.2, 0xf1e4cb, { per: .6, noTop: true, bottom: true });
      ringBox(B.fix, tPlus(t0, L.KI, .3), tPlus(t1, L.KI, -.3), L.KI + .04, L.KI + .044, 3.092, 3.098, 0xffffff, { per: .6, noTop: true, bottom: true });
      sweep(B.paint, ti0, ti1, ns, L.KI + .038, .031, L.KI + .17, .031, { col: 0xe9dcc4 });
      sweep(B.paint, tPlus(ti0, L.KI, .12), tPlus(ti1, L.KI, -.12), ns, L.KI + .046, .033, L.KI + .162, .033, { col: new T.Color(col).lerp(new T.Color(0x34445c), .6).getHex() }); }
    // back counter + equipment
    const kb0 = tPlus(t0, KR, .25), kb1 = tPlus(t1, KR, -.25);
    ringBox(B.metal, kb0, kb1, KR, KR + .033, 0, .92, 0xd8dbde, { per: .6 });
    const items = Math.max(3, Math.round(kq.w / 1.6));
    for (let i = 0; i < items; i++) {
      const t = kb0 + (kb1 - kb0) * (i + .5) / items, m = basis(t, KR + .002, 0), kind = kq.kind, j = i % 4;
      if (j === 0 || (kind === 'bar' && j === 2)) { B.dark.box(.78, 2.05, .66, off(m, 0, 1.025, .34), 0x202428); SIGN(off(m, 0, 1.1, .675), .64, 1.7, 'fridge'); B.fix.box(.6, .03, .05, off(m, 0, 1.97, .66)); }
      else if (kind === 'grill' && j === 1) { B.metal.box(1.3, .5, .6, off(m, 0, 1.2, .32)); SIGN(off(m, 0, .97, .64, 0, 1, 1, 1).multiply(new T.Matrix4().makeRotationX(-1.2)), 1.2, .5, 'grillglow'); B.metal.box(1.6, .5, .9, off(m, 0, 2.8, .46), 0xb9bdc1); }
      else if (kind === 'pizza' && j === 1) { B.dark.box(1.4, 1.1, .8, off(m, 0, 1.47, .42), 0x3a2418); SIGN(off(m, 0, 1.4, .825), .7, .35, 'ovenmouth'); B.metal.box(.4, .9, .4, off(m, 0, 2.47, .42), 0x8a8f94); }
      else if (kind === 'bar' && j === 1) { SIGN(off(m, 0, 2.2, .02), 1.5, .38, 'bottles'); SIGN(off(m, 0, 1.6, .02), 1.5, .38, 'bottles'); B.dark.box(1.6, .03, .2, off(m, 0, 1.4, .1), 0x3b2a1c); B.dark.box(1.6, .03, .2, off(m, 0, 2.0, .1), 0x3b2a1c); }
      else if (kind === 'cafe' && j === 1) { B.metal.box(.9, .55, .55, off(m, 0, 1.2, .3)); B.dark.box(.9, .12, .5, off(m, 0, 1.52, .3), 0x111111); for (const x of [-.25, .25]) B.metal.add(new T.CylinderGeometry(.03, .03, .16, 8), off(m, x, 1.05, .52)); }
      else if (kind === 'snack' && j === 1) { B.dark.box(.8, .1, .6, off(m, 0, .97, .3), 0xb21f1f); B.glass.box(.75, .75, .55, off(m, 0, 1.4, .3)); SIGN(off(m, 0, 1.25, .58), .7, .4, 'food-snack'); B.dark.box(.8, .12, .6, off(m, 0, 1.83, .3), 0xb21f1f); }
      else { B.metal.box(.5, .32, .4, off(m, 0, 1.08, .22), 0xb5babe); B.dark.box(.12, .3, .12, off(m, .3, 1.07, .2), 0x141414); }
    }
    // hot food display on the counter, POS screens
    const fk = { grill: 'food-grill', pizza: 'food-pizza', street: 'food-grill', cafe: 'food-cafe', snack: 'food-snack', bar: null }[kq.kind];
    const npos = Math.max(2, Math.round(kq.w / 3.4));
    for (let i = 0; i < npos; i++) { const t = ti0 + (ti1 - ti0) * (i + .5) / npos, m = basis(t, L.KI + .012, 0);
      B.dark.box(.06, .22, .06, off(m, -.5, 1.18, 0), 0x16181b); const sm = off(m, -.5, 1.36, .04).multiply(new T.Matrix4().makeRotationX(-.35)); B.dark.box(.36, .26, .04, sm, 0x0c0d0f); SIGN(off(sm, 0, 0, .022), .32, .22, 'pos');
      if (kq.kind === 'bar') { for (let q = 0; q < 4; q++) { B.metal.add(new T.CylinderGeometry(.025, .025, .42, 8), off(m, .25 + q * .16, 1.28, -.05)); B.dark.box(.04, .12, .04, off(m, .25 + q * .16, 1.52, -.05), [0x1b6fa8, 0xd9b23a, 0xc0392b, 0x2f9e6b][q]); } }
      else if (fk && i % 2 === 0) { B.glass.box(1.0, .42, .44, off(m, .55, 1.28, -.08)); B.metal.box(.96, .015, .4, off(m, .55, 1.08, -.08), 0xd8dbde); food3D(B, m, kq.kind, .55, 1.088, -.08); B.metal.box(1.02, .03, .46, off(m, .55, 1.5, -.08)); B.fix.box(.9, .01, .05, off(m, .55, 1.48, -.08)); }
      if (kq.kind === 'bar' || kq.kind === 'cafe' || i % 2 === 1) cups(B, m, -.05, 1.075, .12, kq.kind); }
    // pendants over the counter
    for (let i = 0; i < 3; i++) { const t = ti0 + (ti1 - ti0) * (i + .5) / 3, m = basis(t, L.KI + .012, 0); B.dark.add(new T.CylinderGeometry(.008, .008, .5, 4), off(m, 0, 2.85, 0)); B.dark.add(new T.CylinderGeometry(.09, .2, .22, 16, 1, true), off(m, 0, 2.5, 0), 0xc9a25a); B.fix.add(new T.CircleGeometry(.17, 16), off(m, 0, 2.395, 0).multiply(new T.Matrix4().makeRotationX(Math.PI / 2))); }
    // queue rails: 2 lanes of stanchions + belts in front of the counter
    const lanes = kq.w > 8 ? 2 : 1;
    for (let q = 0; q < lanes; q++) { const tq = t0 + (t1 - t0) * (lanes === 1 ? .5 : q ? .72 : .28);
      for (const side of [-.55, .55]) { const ts = tPlus(tq, L.KI, side); const a = L.sp(ts, L.KI + .045), b = L.sp(ts, L.KI + .16);
        for (const p of [a, b]) { B.metal.add(new T.CylinderGeometry(.028, .028, .98, 10), new T.Matrix4().makeTranslation(p[0], .49, p[1])); B.dark.add(new T.CylinderGeometry(.16, .17, .03, 16), new T.Matrix4().makeTranslation(p[0], .015, p[1]), 0x2a2c30); }
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[0] - a[0], b[1] - a[1]); B.dark.box(.012, .055, len, new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, .93, (a[1] + b[1]) / 2), new T.Quaternion().setFromEuler(new T.Euler(0, ang, 0)), new T.Vector3(1, 1, 1)), 0x1b2a4a);
        L.addSolid({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, hx: .06, hz: len / 2 + .05, dx: Math.cos(ang), dz: -Math.sin(ang), y0: 0, y1: 1.0, tag: 'queue' }); } }
    S.kioskSpots = S.kioskSpots || []; S.kioskSpots.push({ id: kq.id, t0: ti0, t1: ti1, lanes });
  }
  /* ---- restrooms: tiled vestibule with a privacy baffle ---- */
  for (const w of L.RESTROOMS) { const [t0, t1] = w.r, n = segs(w.r, L.KI, .6), KW = L.KI - L.WC_D, tc = (t0 + t1) / 2;
    sweep(B.kitchen, t0, t1, n, KW, 2.7, KW, 0, { m: 2 }); sweep(B.wall, t0, t1, n, L.KI, 2.7, KW, 2.7, { col: 0xf2f2ee });
    sweep(B.tile, t0, t1, n, KW, .006, L.KI, .006, {}); capAt(B.kitchen, t0, [[KW, 0], [L.KI, 0], [L.KI, 2.7], [KW, 2.7]], 1); capAt(B.kitchen, t1, [[KW, 0], [L.KI, 0], [L.KI, 2.7], [KW, 2.7]], -1);
    const bt0 = tPlus(t0, L.KI, 1.15), bt1 = tPlus(t1, L.KI, -1.15);
    ringBox(B.kitchen, bt0, bt1, L.KI - .028, L.KI - .02, 0, 2.2, 0xffffff, { per: .5 }); L.addRingSolid({ t0: bt0, t1: bt1, k0: L.KI - .03, k1: L.KI - .018, y0: 0, y1: 2.2, tag: 'wc' });
    for (const k of [L.KI - .045, L.KI - .09]) light(...(() => { const p = L.sp(tc, k); return [p[0], 2.55, p[1]]; })(), 1.6, 5, { down: .9 });
    // vanity: solid-surface counter with 3 basins + mirror, on the back wall (first 40 %)
    const v0 = tPlus(t0, KW, .25), v1 = tPlus(t0, KW, 2.0); ringBox(B.lam, v0, v1, KW, KW + .022, .78, .86, 0xe9e6e0, { per: .4 }); ringBox(B.dark, v0, v1, KW, KW + .018, .2, .78, 0x2b2f35, { per: .4 });
    L.addRingSolid({ t0: v0, t1: v1, k0: KW - .01, k1: KW + .024, y0: 0, y1: .9, tag: 'wc' });
    sweep(B.glass, v0, v1, 6, KW + .002, 1.0, KW + .002, 2.0, {}); ringBox(B.metal, v0, v1, KW + .001, KW + .003, 1.98, 2.02, 0xd8dbde, { per: .5 });
    for (let q = 0; q < 3; q++) { const m = basis(tPlus(v0, KW, .3 + q * .58), KW + .011, 0); B.paint.add(new T.CylinderGeometry(.17, .13, .06, 20), off(m, 0, .86, 0), 0xf7f7f5); B.metal.add(new T.CylinderGeometry(.012, .012, .2, 8), off(m, 0, .98, -.12).multiply(new T.Matrix4().makeRotationX(.5)), 0xd8dbde); }
    // three stalls (laminate partitions raised off the floor, doors, wall-hung WCs); the last door stands ajar
    const s0 = tPlus(t0, KW, 2.35), sw = 1.0, sk = .07;
    for (let q = 0; q <= 3; q++) { const tq = tPlus(s0, KW, q * sw); ringBox(B.lam, tq, tPlus(tq, KW, .03), KW, KW + sk, .15, 1.95, 0x3d5f66, { n: 1 }); L.addRingSolid({ t0: tq, t1: tPlus(tq, KW, .03), k0: KW, k1: KW + sk, y0: 0, y1: 1.95, tag: 'wc' }); }
    for (let q = 0; q < 3; q++) { const ta = tPlus(s0, KW, q * sw + .04), tb = tPlus(s0, KW, (q + 1) * sw - .01), m = basis(tPlus(s0, KW, q * sw + .5), KW + .012, 0);
      B.paint.add(new T.BoxGeometry(.38, .32, .5), off(m, 0, .42, .05), 0xf7f7f5); B.paint.add(new T.BoxGeometry(.36, .05, .44), off(m, 0, .6, .06), 0xfafafa); B.paint.add(new T.BoxGeometry(.4, .5, .12), off(m, 0, .9, -.18), 0xf0f0ee);
      if (q < 2) { ringBox(B.lam, ta, tb, KW + sk - .004, KW + sk, .15, 1.95, 0x3d5f66, { n: 1 }); L.addRingSolid({ t0: ta, t1: tb, k0: KW + sk - .006, k1: KW + sk + .002, y0: 0, y1: 1.95, tag: 'wc' }); }
      else { const dm = basis(ta, KW + sk, 0); B.lam.box(.9, 1.8, .03, off(dm, -.45 * Math.cos(.9), 1.05, .45 * Math.sin(.9), -.9), 0x3d5f66); } }
    // hand dryer + bin by the vanity, sign outside
    { const m = basis(tPlus(t0, KW, .12), KW + .03, 0); B.metal.box(.12, .55, .3, off(m, 0, .28, 0), 0xb8bcc0); }
    const m = basis(tc, L.KI + .006, 0); SIGN(off(m, 0, 3.05, .02), 2.8, .46, 'wc'); B.dark.box(2.9, .54, .05, off(m, 0, 3.05, -.01), 0x0e1116); }
  /* ---- posters (lit light boxes) on the plain wall between features ---- */
  { const Ln = arcT(L.TB, L.KI); let pi = 0; for (let s = 9; s < Ln - 9; s += 23) { const t = L.tAtArc(s, L.KI); if (L.inRanges(t, OPEN.map(o => [o.r[0] - .02, o.r[1] + .02])) || L.inRanges(t, L.MV_R)) continue; const m = basis(t, L.KI + .006, 0);
      B.dark.box(1.32, 1.92, .1, off(m, 0, 2.0, .03), 0x111315); SIGN(off(m, 0, 2.0, .085), 1.2, 1.8, 'p' + (pi++ % 4)); } }
  /* ---- columns under the upper concourse edge ---- */
  { const k = L.KM + .016, Ln = arcT(L.TB, k); for (let s = 5; s < Ln - 4; s += 8.4) { const t = L.tAtArc(s, k); if (L.inRanges(t, L.MV_R.map(r => [r[0] - .012, r[1] + .012])) || L.inRanges(t, stairR.map(r => [r[0] - .01, r[1] + .01]))) continue; const p = L.sp(t, k);
      B.conc.add(new T.CylinderGeometry(.3, .3, L.MEZZ_UNDER, 24, 3), new T.Matrix4().makeTranslation(p[0], L.MEZZ_UNDER / 2, p[1]), 0xdad6ce); B.dark.add(new T.CylinderGeometry(.31, .31, .12, 24), new T.Matrix4().makeTranslation(p[0], .06, p[1]), 0x1a1c20);
      L.addSolid({ x: p[0], z: p[1], cyl: .34, y0: 0, y1: L.MEZZ_UNDER, tag: 'col' }); } }
  /* ---- architecture pass 2026-12-28: exposed structure, lit bulkheads, floor joints, wayfinding (all overhead or flush) ---- */
  { const k = L.KM + .016, Ln = arcT(L.TB, k);
    for (let s = 5; s < Ln - 4; s += 8.4) { const t = L.tAtArc(s, k); if (L.inRanges(t, L.MV_R.map(r => [r[0] - .012, r[1] + .012])) || L.inRanges(t, stairR.map(r => [r[0] - .01, r[1] + .01]))) continue; const p = L.sp(t, k);
      B.conc.add(new T.CylinderGeometry(.56, .3, .5, 16, 1, true), new T.Matrix4().makeTranslation(p[0], L.MEZZ_UNDER - .25, p[1]), 0xf1e4cb);          // flared capital
      B.lam.add(new T.CylinderGeometry(.335, .335, .34, 16, 1, true), new T.Matrix4().makeTranslation(p[0], .29, p[1]), 0x17c3b2);                    // teal base (inside the collider)
      B.lam.add(new T.TorusGeometry(.305, .03, 5, 20), new T.Matrix4().makeTranslation(p[0], 2.35, p[1]).multiply(new T.Matrix4().makeRotationX(Math.PI / 2)), 0xffc857);
      // downstand beam from the column head to the facade under the upper concourse slab (bottom 3.95 > camera clamp)
      const t2 = tPlus(t, k, .36); sweep(B.conc, t, t2, 1, L.KF, L.MEZZ_UNDER - .3, k, L.MEZZ_UNDER - .3, { col: 0xe9e2d6 });
      capAt(B.conc, t, [[k, L.MEZZ_UNDER - .3], [L.KF, L.MEZZ_UNDER - .3], [L.KF, L.MEZZ_UNDER], [k, L.MEZZ_UNDER]], -1, 0xe9e2d6); capAt(B.conc, t2, [[k, L.MEZZ_UNDER - .3], [L.KF, L.MEZZ_UNDER - .3], [L.KF, L.MEZZ_UNDER], [k, L.MEZZ_UNDER]], 1, 0xe9e2d6); } }
  // continuous lit bulkhead along the ground-concourse light line (k .74), skipping the mid-vomitory bridges
  for (const r of subR(full, L.MV_R.map(q => [q[0] - .01, q[1] + .01]))) { const n = segs(r, .74, 1.5), y0 = L.soffit(.728) - .2;
    ringBox(B.wall, r[0], r[1], .728, .752, y0, L.soffit(.752) + .02, 0xf4efe6, { n, noTop: true, bottom: true });
    sweep(B.fix, r[0], r[1], n, .746, y0 - .006, .734, y0 - .006, {}); }
  // floor: radial expansion joints every 4.5 m and a cream inlay band with a teal walking stripe
  { const Ln = arcT(L.TB, KC); for (let s = 2.25; s < Ln - 1; s += 4.5) { const t = L.tAtArc(s, KC); sweep(B.paint, t, tPlus(t, KC, .035), 1, L.KI + .004, .029, L.KF - .006, .029, { col: 0x8f9aa6 }); }
    for (const r of subR(full, L.GATE_R)) { sweep(B.paint, r[0], r[1], segs(r, .81, 1.5), .802, .0295, .818, .0295, { col: 0xf1e4cb }); sweep(B.paint, r[0], r[1], segs(r, .81, 1.5), .808, .031, .812, .031, { col: 0x17c3b2 }); } }
  // wayfinding: lit section panels on the inner wall either side of every front vomitory, with an arrow toward it
  for (const v of L.FV) { const tc = (v.r[0] + v.r[1]) / 2;
    for (const d of [-1, 1]) { const t = tPlus(tc, L.KI, d * 4.2); if (L.inRanges(t, OPEN.map(o => [o.r[0] - .01, o.r[1] + .01])) || L.inRanges(t, L.MV_R)) continue; const m = basis(t, L.KI + .006, 0);
      B.dark.box(2.3, .5, .05, off(m, 0, 2.05, .02), 0x1b2540); SIGN(off(m, -d * .16, 2.05, .05), 1.85, .31, 'sec-' + v.id);
      const ag = new T.BufferGeometry(); ag.setAttribute('position', new T.Float32BufferAttribute([0, .15, 0, 0, -.15, 0, .2, 0, 0], 3)); ag.computeVertexNormals();
      B.lam.add(ag, off(m, d > 0 ? .95 : -.95, 2.05, .055).multiply(new T.Matrix4().makeRotationZ(d > 0 ? 0 : Math.PI)), 0xffc857); } }
  /* ---- glass balustrades: mezzanine edge, stair voids, mezzanine ends ---- */
  const bal = (t0, t1, k) => { const n = segs([t0, t1], k, 1.3); sweep(B.glass, t0, t1, n, k, L.MEZZ + .08, k, L.MEZZ + 1.12, {}); ringBox(B.metal, t0, t1, k - .002, k + .004, L.MEZZ + 1.1, L.MEZZ + 1.16, 0xd8dbde, { n });
    ringBox(B.dark, t0, t1, k - .002, k + .004, L.MEZZ, L.MEZZ + .08, 0x2a2d31, { n }); for (let i = 0; i <= n; i++) { const p = L.sp(t0 + (t1 - t0) * i / n, k); B.metal.box(.05, 1.12, .05, new T.Matrix4().makeTranslation(p[0], L.MEZZ + .56, p[1])); } };
  for (const r of subR(full, L.MV_R)) bal(r[0], r[1], L.KM + .006);
  for (const s of [...L.STAIRS, ...L.ESCS]) { const RUN = s.f !== undefined ? L.ESC_LEN - L.ESC_FLAT : L.STAIR_N * L.STAIR_RUN, tEnd = L.tAtArc(s.sb + s.dir * (RUN - .25), s.k); bal(Math.min(s.r[0], s.r[1], tEnd), s.dir > 0 ? tEnd : s.r[1], L.STAIR_K1 + .006);
    const tb = L.tAtArc(s.sb - s.dir * .1, s.k); const n = 3; sweep(B.glass, tb, tb + 1e-5, 1, L.STAIR_K0, L.MEZZ + .08, L.STAIR_K1, L.MEZZ + 1.12);
    const a = L.sp(tb, L.STAIR_K0), b = L.sp(tb, L.STAIR_K1); const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[0] - a[0], b[1] - a[1]);
    B.glass.box(.02, 1.04, len, new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, L.MEZZ + .6, (a[1] + b[1]) / 2), new T.Quaternion().setFromEuler(new T.Euler(0, ang, 0)), new T.Vector3(1, 1, 1)));
    B.metal.box(.06, .06, len, new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, L.MEZZ + 1.13, (a[1] + b[1]) / 2), new T.Quaternion().setFromEuler(new T.Euler(0, ang, 0)), new T.Vector3(1, 1, 1))); }
  // mezzanine ends (south gap): glass + rail; the east end leaves the lift door open
  const endBal = (t, k0, k1) => { const a = L.sp(t, k0), b = L.sp(t, k1), len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[0] - a[0], b[1] - a[1]), q = new T.Quaternion().setFromEuler(new T.Euler(0, ang, 0)), c = new T.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
    B.glass.box(.02, 1.04, len, new T.Matrix4().compose(c.clone().setY(L.MEZZ + .6), q, new T.Vector3(1, 1, 1))); B.metal.box(.06, .06, len, new T.Matrix4().compose(c.clone().setY(L.MEZZ + 1.13), q, new T.Vector3(1, 1, 1))); };
  const tAin = tPlus(L.TA, .95, .15), tBin = tPlus(L.TB, .95, -.15);
  endBal(tAin, L.KM, L.KF); L.addRingSolid({ t0: L.TA, t1: tPlus(L.TA, .95, .3), k0: L.KM, k1: L.KF, y0: L.MEZZ, y1: L.MEZZ + L.BALH, tag: 'endrail' });
  const dk = (L.LIFT.doorW + .12) / 15; endBal(tBin, L.KM, L.LIFT.k - dk); endBal(tBin, L.LIFT.k + dk, L.KF);
  L.addRingSolid({ t0: tPlus(L.TB, .95, -.3), t1: L.TB, k0: L.KM, k1: L.LIFT.k - dk, y0: L.MEZZ, y1: L.MEZZ + L.BALH, tag: 'endrail' });
  L.addRingSolid({ t0: tPlus(L.TB, .95, -.3), t1: L.TB, k0: L.LIFT.k + dk, k1: L.KF, y0: L.MEZZ, y1: L.MEZZ + L.BALH, tag: 'endrail' });
  /* ---- facade from inside: faint glass skin + mullions + transoms ---- */
  for (const r of subR(full, L.GATE_R)) sweep(B.glass, r[0], r[1], segs(r, L.KF, 3), L.KF - .004, 0, L.KF - .004, L.DECK, {});
  for (const r of L.GATE_R) sweep(B.glass, r[0], r[1], 6, L.KF - .004, L.GATE_H + .35, L.KF - .004, L.DECK, {});
  { const k = L.KF - .006, Ln = arcT(L.TB, k); for (let s = .9; s < Ln; s += 1.8) { const t = L.tAtArc(s, k), p = L.sp(t, k), f = F(t, k), ang = Math.atan2(f.tx, f.tz); const gate = L.inRanges(t, L.GATE_R); const y0 = gate ? L.GATE_H + .35 : 0;
      B.dark.box(.07, L.DECK - y0, .16, new T.Matrix4().compose(new T.Vector3(p[0], (y0 + L.DECK) / 2, p[1]), new T.Quaternion().setFromEuler(new T.Euler(0, ang, 0)), new T.Vector3(1, 1, 1)), 0x2a2e33); }
    for (const y of [2.6, 7.3]) for (const r of subR(full, y < L.GATE_H + .4 ? L.GATE_R : [])) ringBox(B.dark, r[0], r[1], L.KF - .012, L.KF - .004, y, y + .1, 0x2a2e33, { per: 3, noEnds: true }); }
  /* ---- gates: portal, turnstiles + scanners, canopy, signs ---- */
  S.lanes = []; const tri = [];
  for (const g of L.GATES) {
    const [g0, g1] = g.r, gc = (g0 + g1) / 2, kc = (L.KF + L.KOUT) / 2;
    ringBox(B.dark, g0, g1, L.KF - .012, L.KOUT, L.GATE_H, L.GATE_H + .35, 0x1d2126, { per: 1 });
    for (const [t, d] of [[g0, -1], [g1, 1]]) { const t2 = tPlus(t, L.KF, d * .35); ringBox(B.dark, Math.min(t, t2), Math.max(t, t2), L.KF - .012, L.KOUT, 0, L.GATE_H + .35, 0x1d2126, { n: 1 }); }
    // canopy outside
    const c0 = tPlus(g0, 1.27, -.6), c1 = tPlus(g1, 1.27, .6);
    ringBox(B.dark, c0, c1, L.KOUT - .005, 1.34, L.GATE_H + .5, L.GATE_H + .72, 0x2b3036, { per: 1 });
    sweep(B.fix, c0, c1, segs([c0, c1], 1.27, 1), 1.31, L.GATE_H + .495, L.KOUT + .01, L.GATE_H + .495, { m: 1 });
    for (const t of [tPlus(c0, 1.33, .2), tPlus(c1, 1.33, -.2)]) { const p = L.sp(t, 1.33); B.dark.add(new T.CylinderGeometry(.1, .1, L.GATE_H + .5, 12), new T.Matrix4().makeTranslation(p[0], (L.GATE_H + .5) / 2, p[1]), 0x2b3036); L.addSolid({ x: p[0], z: p[1], cyl: .2, y0: 0, y1: 6, tag: 'gate' }); }
    // signs: big lit GATE letters on the glass above the canopy, scan banner over the portal, exit sign inside
    const mo = basis(gc, L.KF + .004, 0); SIGN(off(mo, 0, 7.15, .03), 6.4, 1.33, 'gate-' + g.id); B.dark.box(6.7, 1.5, .03, off(mo, 0, 7.15, .012), 0x0b0d10);   // above the canopy line of sight, dark backing so low sun glare on the glass cannot wash it out SIGN(off(mo, 0, L.GATE_H + .175, .32), 5.2, .32, 'gatescan-' + g.id);
    const mi = basis(gc, 1.06, 0); SIGN(off(mi, 0, 3.55, 0, Math.PI), 3.0, .5, 'gatein-' + g.id); B.dark.box(3.08, .56, .04, off(mi, 0, 3.55, .025), 0x0e1116); for (const x of [-1.2, 1.2]) B.metal.add(new T.CylinderGeometry(.01, .01, .45, 4), off(mi, x, 4.03, .02));
    // turnstiles: housings every ~1.25 m, lanes between them
    const w = arcT(g1, kc) - arcT(g0, kc) - .8, nh = Math.floor(w / 1.25) + 1, step = w / (nh - 1);
    for (let i = 0; i < nh; i++) { const t = L.tAtArc(arcT(g0, kc) + .4 + i * step, kc), m = basis(t, kc, 0), f = F(t, kc);
      B.metal.box(.3, .98, 1.15, off(m, 0, .49, 0), 0xd7dadd); B.dark.box(.32, .05, 1.17, off(m, 0, 1.0, 0), 0x16181b);
      B.dark.box(.22, .22, .2, off(m, 0, 1.13, .38).multiply(new T.Matrix4().makeRotationX(.5)), 0x101114); SIGN(off(m, 0, 1.14, .38).multiply(new T.Matrix4().makeRotationX(.5)).multiply(new T.Matrix4().makeTranslation(0, .111, 0)).multiply(new T.Matrix4().makeRotationX(-Math.PI / 2)), .17, .17, 'scan');
      L.addSolid({ x: m.elements[12], z: m.elements[14], hx: .17, hz: .62, dx: f.tx, dz: f.tz, y0: 0, y1: 1.05, tag: 'turnstile' });
      if (i < nh - 1) { const tl = L.tAtArc(arcT(g0, kc) + .4 + (i + .5) * step, kc), ml = basis(t, kc, 0); tri.push(off(ml, .16, .92, 0)); S.lanes.push({ t: tl, k: kc, idx: tri.length - 1, spin: 0, ang: 0 }); } }
    // queue barriers outside (two rows guiding into the lanes)
    for (const u of [-.5, .5]) { const t = L.tAtArc(arcT(gc, 1.36) + u * 3.6, 1.36); const a = L.sp(t, 1.3), b = L.sp(t, 1.5); for (const p of [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]) { B.metal.add(new T.CylinderGeometry(.03, .03, 1, 8), new T.Matrix4().makeTranslation(p[0], .5, p[1])); B.dark.add(new T.CylinderGeometry(.17, .18, .03, 14), new T.Matrix4().makeTranslation(p[0], .015, p[1]), 0x2a2c30); }
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[0] - a[0], b[1] - a[1]); B.dark.box(.012, .06, len, new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, .94, (a[1] + b[1]) / 2), new T.Quaternion().setFromEuler(new T.Euler(0, ang, 0)), new T.Vector3(1, 1, 1)), 0x17c3b2);
      L.addSolid({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, hx: .06, hz: len / 2 + .05, dx: Math.cos(ang), dz: -Math.sin(ang), y0: 0, y1: 1.0, tag: 'queue' }); }
  }
  /* ---- escalators: up/down pairs, stainless truss, lit glass balustrades, moving steps (instanced, animated) ---- */
  buildEscalators(B, SIGN);
  /* ---- stairs ground -> upper concourse ---- */
  for (const s of L.STAIRS) {
    const RUN = L.STAIR_N * L.STAIR_RUN, h = L.MEZZ / L.STAIR_N, tAt_ = u => L.tAtArc(s.sb + s.dir * u, s.k), lo = (a, b) => [Math.min(a, b), Math.max(a, b)];
    for (let i = 0; i < L.STAIR_N; i++) { const [ta, tb] = lo(tAt_(i * L.STAIR_RUN), tAt_((i + 1) * L.STAIR_RUN)), y = (i + 1) * h;
      sweep(B.tile, ta, tb, 1, L.STAIR_K0, y, L.STAIR_K1, y, {}); const tr = tAt_(i * L.STAIR_RUN); capAt(B.conc, tr, [[L.STAIR_K0, y - h], [L.STAIR_K1, y - h], [L.STAIR_K1, y], [L.STAIR_K0, y]], -s.dir, 0xd8d4cc);
      sweep(B.paint, s.dir > 0 ? ta : tb - .0006, s.dir > 0 ? ta + .0006 : tb, 1, L.STAIR_K0, y + .003, L.STAIR_K1, y + .003, { col: 0xd9b23a });
      sweep(B.conc, ta, tb, 1, L.STAIR_K0, y, L.STAIR_K0, 0, { col: 0xd8d4cc }); sweep(B.conc, ta, tb, 1, L.STAIR_K1, 0, L.STAIR_K1, y, { col: 0xd8d4cc }); }
    const [la, lb] = lo(tAt_(RUN), tAt_(RUN + 1.2)); sweep(B.tile, la, lb, 2, L.STAIR_K0, L.MEZZ + .003, L.STAIR_K1, L.MEZZ + .003, {});
    // handrails on both sides (sloped straight segments)
    for (const k of [L.STAIR_K0 + .006, L.STAIR_K1 - .006]) for (let i = 0; i < L.STAIR_N; i += 4) { const j = Math.min(L.STAIR_N, i + 4), a = L.sp(tAt_(i * L.STAIR_RUN), k), b = L.sp(tAt_(j * L.STAIR_RUN), k), ya = i * h + .95, yb = j * h + .95;
      const v = new T.Vector3(b[0] - a[0], yb - ya, b[1] - a[1]), len = v.length(); B.metal.add(new T.CylinderGeometry(.025, .025, len, 8), new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, (ya + yb) / 2, (a[1] + b[1]) / 2), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize()), new T.Vector3(1, 1, 1)));
      B.metal.add(new T.CylinderGeometry(.02, .02, .95, 6), new T.Matrix4().makeTranslation(a[0], i * h + .48, a[1])); }
    const mb = basis(tAt_(-.6), s.k, 0); SIGN(off(mb, .026, 3.3, 0, Math.PI / 2), 2.6, .43, 'stairs'); SIGN(off(mb, -.026, 3.3, 0, -Math.PI / 2), 2.6, .43, 'stairs'); B.dark.box(.04, .5, 2.68, off(mb, 0, 3.3, 0), 0x0e1116);
    for (const x of [-1, 1]) B.metal.add(new T.CylinderGeometry(.01, .01, .7, 4), off(mb, 0, 3.9, x * 1.1));
  }
  /* ---- wayfinding: hanging double-sided signs across the concourse ---- */
  { const k = .74, Ln = arcT(L.TB, k); let n = 0;
    const ahead = (s, dir) => { const feats = [...L.FV.map(v => ({ s: arcT((v.r[0] + v.r[1]) / 2, k), txt: `SECTIONS ${v.sec}–${v.sec + 1}` })), ...L.GATES.map(g => ({ s: arcT((g.r[0] + g.r[1]) / 2, k), txt: 'GATE ' + g.id })), ...L.KIOSKS.map(q => ({ s: arcT((q.r[0] + q.r[1]) / 2, k), txt: 'FOOD & DRINK' })), ...L.RESTROOMS.map(w => ({ s: arcT((w.r[0] + w.r[1]) / 2, k), txt: 'RESTROOMS' })), ...L.ESCS.map(e => ({ s: arcT((e.r[0] + e.r[1]) / 2, k), txt: 'ESCALATORS' })), ...L.LIFTS.filter(l => l.outer).map(l => ({ s: arcT(l.t, k), txt: "LIFT · OWNER'S OFFICE" }))]
        .filter(f => (f.s - s) * dir > 3).sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s)); const out = []; for (const f of feats) if (!out.includes(f.txt) && out.length < 2) out.push(f.txt); if (dir > 0 && s > Ln * .8) out.unshift("LIFT · OWNER'S OFFICE"); if (dir < 0 && s < Ln * .2) out.unshift('EXIT · SOUTH PLAZA'); return out.slice(0, 2); };
    for (let s = 14; s < Ln - 10; s += 26) { const t = L.tAtArc(s, k); if (L.inRanges(t, L.MV_R.map(r => [r[0] - .02, r[1] + .02]))) continue;
      for (const dir of [1, -1]) S.atlas2.tile(`way${n}${dir}`, 680, 128, (g, W, H) => { g.fillStyle = NAVY; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(0, 0, W, 4); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left';
        const l = ahead(s, dir); g.fillStyle = GOLD; arrow(g, 62, H / 2, 74, Math.PI); g.fillStyle = '#fff'; g.font = FONT(700, 44); g.fillText(l[0] || 'CONCOURSE', 120, H / 2 - (l[1] ? 22 : 0)); if (l[1]) { g.font = FONT(500, 32); g.fillStyle = '#c9d3e2'; g.fillText(l[1], 120, H / 2 + 26); } });
      const m = basis(t, k, 0); SIGN(off(m, .036, 3.35, 0, Math.PI / 2), 2.7, .45, `way${n}1`); SIGN(off(m, -.036, 3.35, 0, -Math.PI / 2), 2.7, .45, `way${n}-1`); B.dark.box(.06, .53, 2.78, off(m, 0, 3.35, 0), 0x0e1116);
      for (const x of [-1.1, 1.1]) B.metal.add(new T.CylinderGeometry(.01, .01, L.soffit(k) - 3.62, 4), off(m, 0, (L.soffit(k) + 3.62) / 2, x)); n++; }
    // mid-tier section signs over the mezzanine vomitories, lift sign, fan bar
    for (const v of L.MV) { const m = basis((v.r[0] + v.r[1]) / 2, L.KM + .03, 0); SIGN(off(m, 0, L.MEZZ + 1.95, .026), 2.6, .43, 'msec-' + v.id); SIGN(off(m, 0, L.MEZZ + 1.95, -.026, Math.PI), 2.6, .43, 'msec-' + v.id); B.dark.box(2.68, .5, .04, off(m, 0, L.MEZZ + 1.95, 0), 0x0e1116); for (const x of [-1.1, 1.1]) B.metal.add(new T.CylinderGeometry(.01, .01, L.soffit(L.KM + .03) - L.MEZZ - 2.2, 4), off(m, x, (L.soffit(L.KM + .03) + L.MEZZ + 2.2) / 2, 0)); }
  }
  At.c.getContext('2d'); atex.needsUpdate = true;
  /* ---- fan bar on the upper concourse + high tables ---- */
  S.barSpots = []; S.barRuns = [];
  for (const f of [.36, .64]) { const k = 1.075, t = tAt(f, k), t0 = tPlus(t, k, -3.2), t1 = tPlus(t, k, 3.2); S.barRuns.push({ t0, t1 });
    ringBox(B.lam, t0, t1, 1.062, 1.09, L.MEZZ, L.MEZZ + 1.05, 0x1b2540, { per: .6 }); ringBox(B.metal, t0, t1, 1.058, 1.094, L.MEZZ + 1.05, L.MEZZ + 1.1, 0xe6e8ea, { per: .6 });
    L.addRingSolid({ t0, t1, k0: 1.058, k1: 1.096, y0: L.MEZZ, y1: L.MEZZ + 1.15, tag: 'bar' });
    const m = basis(t, 1.1, 0); SIGN(off(m, 0, L.MEZZ + 2.6, -.02, Math.PI), 3.6, .6, 'fanbar'); B.dark.box(3.7, .68, .05, off(m, 0, L.MEZZ + 2.6, .01), 0x0e1116);
    for (let i = 0; i < 4; i++) { const tt = tPlus(t, .985, -4.5 + i * 3), p = L.sp(tt, .985); B.metal.add(new T.CylinderGeometry(.04, .04, 1.05, 10), new T.Matrix4().makeTranslation(p[0], L.MEZZ + .52, p[1])); B.dark.add(new T.CylinderGeometry(.28, .28, .04, 20), new T.Matrix4().makeTranslation(p[0], L.MEZZ + .02, p[1]), 0x222); B.lam.add(new T.CylinderGeometry(.42, .42, .04, 24), new T.Matrix4().makeTranslation(p[0], L.MEZZ + 1.06, p[1]), 0x9a7a52);
      L.addSolid({ x: p[0], z: p[1], cyl: .45, y0: L.MEZZ, y1: L.MEZZ + 1.1, tag: 'table' }); S.barSpots.push({ x: p[0], z: p[1] }); }
    for (let i = 0; i < 5; i++) { const tt = t0 + (t1 - t0) * (i + .5) / 5; S.stools = S.stools || []; S.stools.push({ t: tt }); }
  }
  /* ---- lift: glass shaft, landings, car ---- */
  S.lifts = L.LIFTS.map(LF => ({ LF, li: buildLift(B, LF) }));
  /* ---- assemble ---- */
  const add = (b, mat, o) => { const me = b.mesh(mat, o); if (me) root.add(me); return me; };
  add(B.floor, M.floor, { name: 'floor' }); add(B.tile, M.tile, { name: 'tile' }); add(B.wall, M.wall, { name: 'wall' }); add(B.conc, M.conc, { name: 'conc' }); add(B.kitchen, M.kitchen, { name: 'kitchen' });
  add(B.metal, M.metal, { name: 'metal' }); add(B.dark, M.dark, { name: 'dark' }); add(B.lam, M.lam, { name: 'lam' }); add(B.paint, M.paint, { name: 'paint', cast: false });
  const gl = add(B.glass, M.glass, { name: 'glass', cast: false, bake: false }); if (gl) { gl.userData.noAO = true; gl.renderOrder = 2; }
  const sg = add(B.sign, M.sign, { name: 'signs', cast: false }); if (sg) sg.userData.noAO = true;
  const sg2 = add(B.sign2, M.sign2, { name: 'signs2', cast: false }); if (sg2) sg2.userData.noAO = true;
  const fx = add(B.fix, M.fix, { name: 'fixtures', cast: false, bake: false }); if (fx) fx.userData.noAO = true;
  // light fixtures under the rake/slab (instanced: 1 draw)
  { const g = new T.BoxGeometry(2.2, .06, .22), im = new T.InstancedMesh(g, M.fix, S.fixtures.length), o = new T.Object3D();
    S.fixtures.forEach((f, i) => { const m = basis(f.t, f.k, f.y - .03); o.matrix.copy(m); im.setMatrixAt(i, m); }); im.name = 'si-led-fixtures'; im.userData.noAO = true; im.castShadow = false; root.add(im); }
  if (S.esc) root.add(S.esc.im);
  // turnstile tripods (animated, 1 draw)
  { const B3 = new Batch(); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; B3.add(new T.CylinderGeometry(.022, .022, .5, 8), new T.Matrix4().makeRotationX(a).multiply(new T.Matrix4().makeTranslation(0, .25, 0)).premultiply(new T.Matrix4().makeRotationZ(Math.PI / 2)).premultiply(new T.Matrix4().makeRotationY(Math.PI / 2))); }
    B3.add(new T.CylinderGeometry(.06, .06, .1, 12), new T.Matrix4().makeRotationZ(Math.PI / 2).premultiply(new T.Matrix4().makeRotationY(Math.PI / 2)));
    const g = mergeGeometries(B3.l); g.setAttribute('aLight', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(.6), 3));
    const im = new T.InstancedMesh(g, M.metal, tri.length); tri.forEach((m, i) => im.setMatrixAt(i, m)); im.name = 'si-tripods'; im.castShadow = true; root.add(im); S.tripods = { im, base: tri }; }
  S.lifts.forEach(c => root.add(c.li.group));
  ctx.scene.add(root);
  S.built = true;
}

/* ------------------------------------------------------------------ lift */
/* 3D food props (procedural, original): hot dogs, burgers, pizza, popcorn, cups, gelato, pretzels */
const FOODC = { bun: 0xd9a05b, bunT: 0xb8772f, dog: 0x8e3a22, mustard: 0xe0b31b, patty: 0x4a2a1a, cheese: 0xf2b52a, lettuce: 0x4f9a35, tomato: 0xc63a2a, crust: 0xd8a252, sauce: 0xb83224, mozz: 0xf3e2b0, pep: 0x9e2a20 };
function food3D(B, m, kind, x0, y0, z0) {
  const P = (x, y, z, ry = 0) => off(m, x0 + x, y0 + y, z0 + z, ry);
  const cyl = (rt, rb, h, seg = 16) => new T.CylinderGeometry(rt, rb, h, seg);
  const items = kind === 'pizza' ? 3 : 5;
  for (let i = 0; i < items; i++) { const x = -.36 + i * (.72 / (items - 1)), z = (i % 2 ? .07 : -.05);
    if (kind === 'grill' || kind === 'street') {
      if (i % 2 === 0) { const b = new T.CapsuleGeometry(.03, .14, 4, 10); b.rotateZ(Math.PI / 2); B.paint.add(b, P(x, .03, z, .3), FOODC.bun); const d = new T.CapsuleGeometry(.017, .17, 4, 8); d.rotateZ(Math.PI / 2); B.paint.add(d, P(x, .052, z, .3), FOODC.dog);
        const mu = new T.CapsuleGeometry(.005, .13, 2, 6); mu.rotateZ(Math.PI / 2); B.paint.add(mu, P(x, .071, z, .3), FOODC.mustard); }
      else { let y = 0; for (const [r, h, c] of [[.055, .025, FOODC.bun], [.058, .018, FOODC.patty], [.06, .006, FOODC.cheese], [.062, .008, FOODC.lettuce], [.05, .007, FOODC.tomato]]) { B.paint.add(cyl(r, r, h, 18), P(x, y + h / 2, z), c); y += h; }
        const top = new T.SphereGeometry(.056, 18, 8, 0, TAU, 0, Math.PI / 2); top.scale(1, .7, 1); B.paint.add(top, P(x, y, z), FOODC.bunT); }
    } else if (kind === 'pizza') {
      B.paint.add(cyl(.16, .16, .018, 28), P(x, .009, 0), FOODC.crust); B.paint.add(cyl(.145, .145, .006, 28), P(x, .02, 0), FOODC.sauce); B.paint.add(cyl(.14, .14, .005, 28), P(x, .025, 0), FOODC.mozz);
      for (let q = 0; q < 7; q++) { const a = q / 7 * TAU, r = .03 + (q % 3) * .035; B.paint.add(cyl(.018, .018, .006, 10), P(x + Math.cos(a) * r, .029, Math.sin(a) * r), FOODC.pep); }
    } else if (kind === 'snack') {
      const bk = cyl(.07, .05, .16, 16); B.paint.add(bk, P(x, .08, z), i % 2 ? 0xd12c2c : 0xf4f1ea); for (let q = 0; q < 9; q++) B.paint.add(new T.IcosahedronGeometry(.018, 0), P(x + Math.cos(q * 2.4) * .04, .165 + (q % 3) * .012, z + Math.sin(q * 2.4) * .04), 0xfff0b3);
    } else if (kind === 'cafe') {
      B.metal.add(cyl(.075, .075, .08, 16), P(x, .04, z), 0xb8bcc0); B.paint.add(new T.SphereGeometry(.07, 14, 8, 0, TAU, 0, Math.PI / 2), P(x, .08, z), [0xf7d6e0, 0xc8e6c9, 0xfff3b0, 0xd7b899, 0xf4a6a6][i]);
    }
  }
}
function cups(B, m, x, y, z, kind) {     // stacked cups and two filled drinks on the counter
  const cyl = (rt, rb, h) => new T.CylinderGeometry(rt, rb, h, 14);
  for (let i = 0; i < 4; i++) B.paint.add(cyl(.042, .032, .11), off(m, x - .18, y + .055 + i * .02, z), 0xf4f4f0);
  for (const [dx, c] of [[.0, kind === 'bar' ? 0xe0a526 : 0x5a2f1c], [.11, kind === 'bar' ? 0xd99a1f : 0xf4f4f0]]) { B.glass.add(cyl(.04, .032, .13), off(m, x + dx, y + .065, z)); B.paint.add(cyl(.037, .03, .1), off(m, x + dx, y + .05, z), c);
    if (kind === 'bar') B.paint.add(cyl(.039, .039, .02), off(m, x + dx, y + .115, z), 0xfbf6e6); else B.dark.add(cyl(.043, .043, .012), off(m, x + dx, y + .136, z), 0xf4f4f0); }
}
/* fan bar stools: the credited bar_chair_round_01 GLB, instanced (one draw per sub-mesh) */
async function barStools(root) {
  const spots = []; for (const b of S.barSpots || []) for (let q = 0; q < 3; q++) { const a = q / 3 * TAU + .4; spots.push([b.x + Math.cos(a) * .72, b.z + Math.sin(a) * .72, -a + Math.PI / 2]); }
  for (const bar of S.barRuns || []) for (let q = 0; q < 6; q++) { const t = bar.t0 + (bar.t1 - bar.t0) * (q + .5) / 6, p = L.sp(t, 1.045), f = L.frame(t, 1.045); spots.push([p[0], p[1], Math.atan2(f.nx, f.nz)]); }
  if (!spots.length || !A) return;
  const g = await A.gltf('models/bar_chair_round_01.glb'); if (!g) { console.warn('[stadium-interior] bar stools: model missing'); return; }
  g.scene.updateMatrixWorld(true); const parts = []; g.scene.traverse(o => { if (o.isMesh) parts.push(o); });
  const o = new T.Object3D(), box = new T.Box3().setFromObject(g.scene), sc = .78 / Math.max(.01, box.max.y - box.min.y);   // ~78 cm bar stool
  for (const pm of parts) { const im = new T.InstancedMesh(pm.geometry, pm.material, spots.length); im.name = 'si-bar-stools'; im.castShadow = true; im.receiveShadow = true;
    spots.forEach(([x, z, ry], i) => { o.position.set(x, L.MEZZ - box.min.y * sc, z); o.rotation.set(0, ry, 0); o.scale.setScalar(sc); o.updateMatrix(); im.setMatrixAt(i, o.matrix.clone().multiply(pm.matrixWorld)); });
    root.add(im); }
}
function quadG(pts) {          // pts: 4 [x,y,z] corners (a,b,c,d) -> 2 triangles, both windings so it reads from either side
  const P = []; for (const [i, j, k] of [[0, 1, 2], [0, 2, 3], [0, 2, 1], [0, 3, 2]]) P.push(...pts[i], ...pts[j], ...pts[k]);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g;
}
function buildEscalators(B, SIGN) {
  const lanesK = L.ESC_LANES, Y = u => L.escY(u), n = 22, steps = [];
  for (const e of L.ESCS) {
    const P = (u, k, y) => { const p = L.sp(L.tAtArc(e.sb + e.dir * u, e.k), k); return [p[0], y, p[1]]; };
    for (let i = 0; i < n; i++) { const u0 = L.ESC_LEN * i / n, u1 = L.ESC_LEN * (i + 1) / n, y0 = Y(u0), y1 = Y(u1);
      // truss soffit + side cladding (stainless), skirt, balustrade glass, LED strip, black handrail
      B.metal.add(quadG([P(u0, L.STAIR_K0, y0 - .55), P(u1, L.STAIR_K0, y1 - .55), P(u1, L.STAIR_K1, y1 - .55), P(u0, L.STAIR_K1, y0 - .55)]), null, 0xb8bcc0);
      for (const k of [L.STAIR_K0, L.STAIR_K1]) B.metal.add(quadG([P(u0, k, y0 - .55), P(u1, k, y1 - .55), P(u1, k, y1 + .12), P(u0, k, y0 + .12)]), null, 0xd5d8db);
      for (const k of [lanesK[0][0], lanesK[0][1], lanesK[1][0], lanesK[1][1]]) {
        B.glass.add(quadG([P(u0, k, y0 + .14), P(u1, k, y1 + .14), P(u1, k, y1 + .96), P(u0, k, y0 + .96)]));
        B.fix.add(quadG([P(u0, k, y0 + .965), P(u1, k, y1 + .965), P(u1, k, y1 + .985), P(u0, k, y0 + .985)]));          // lit strip under the rail
        B.dark.add(quadG([P(u0, k - .0025, y0 + 1.0), P(u1, k - .0025, y1 + 1.0), P(u1, k + .0025, y1 + 1.0), P(u0, k + .0025, y0 + 1.0)]), null, 0x111214); }
      B.dark.add(quadG([P(u0, lanesK[0][1], y0 + .02), P(u1, lanesK[0][1], y1 + .02), P(u1, lanesK[1][0], y1 + .02), P(u0, lanesK[1][0], y0 + .02)]), null, 0x2a2d31);   // divider deck
    }
    // comb plates at both ends + yellow safety edge
    for (const [u, y] of [[-.15, 0], [L.ESC_LEN - .7, L.MEZZ]]) for (const lk of lanesK) { B.metal.add(quadG([P(u, lk[0], y + .012), P(u + .85, lk[0], y + .012), P(u + .85, lk[1], y + .012), P(u, lk[1], y + .012)]), null, 0xc9ccd0);
      B.paint.add(quadG([P(u + (y ? 0 : .78), lk[0], y + .015), P(u + (y ? .07 : .85), lk[0], y + .015), P(u + (y ? .07 : .85), lk[1], y + .015), P(u + (y ? 0 : .78), lk[1], y + .015)]), null, 0xf2c230); }
    // overhead sign at the foot of the pair (both faces)
    const mb = basis(L.tAtArc(e.sb - e.dir * 1.4, e.k), e.k, 0); SIGN(off(mb, .026, 3.2, 0, Math.PI / 2), 2.4, .4, 'esc'); SIGN(off(mb, -.026, 3.2, 0, -Math.PI / 2), 2.4, .4, 'esc'); B.dark.box(.04, .47, 2.48, off(mb, 0, 3.2, 0), 0x0e1116);
    const mt = basis(L.tAtArc(e.sb + e.dir * (L.ESC_LEN + .9), e.k), e.k, 0); SIGN(off(mt, .026, L.MEZZ + 2.7, 0, Math.PI / 2), 2.4, .4, 'escdn'); SIGN(off(mt, -.026, L.MEZZ + 2.7, 0, -Math.PI / 2), 2.4, .4, 'escdn'); B.dark.box(.04, .47, 2.48, off(mt, 0, L.MEZZ + 2.7, 0), 0x0e1116);
    for (let li = 0; li < 2; li++) { const kc = (lanesK[li][0] + lanesK[li][1]) / 2, w = (lanesK[li][1] - lanesK[li][0]) * 15.5; steps.push({ e, kc, w, sgn: li === 0 ? 1 : -1, off: Math.random() * .4 });
      light(...(() => { const p = P(L.ESC_LEN / 2, kc, 0); return [p[0], L.soffit(e.k) - .3, p[2]]; })(), 2.2, 9, { down: .8 }); }
  }
  // moving steps: one InstancedMesh, positions rewritten every frame
  const pitch = .4, per = Math.ceil(L.ESC_LEN / pitch), g = new T.BoxGeometry(1, .2, pitch - .02); g.translate(0, -.1, 0);
  g.setAttribute('aLight', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(.55), 3));
  const mat = new T.MeshStandardMaterial({ color: 0x5a5e63, metalness: .7, roughness: .45 });
  const im = new T.InstancedMesh(g, mat, steps.length * per); im.name = 'si-esc-steps'; im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false;
  S.esc = { im, steps, per, pitch, t: 0 };
}
function escUpdate(dt) {
  const E = S.esc; if (!E) return; if (!S.reduced) E.t += dt * L.ESC_V; const o = new T.Object3D(); let i = 0;
  for (const s of E.steps) { const e = s.e;
    for (let j = 0; j < E.per; j++) { let u = (j * E.pitch + s.off + s.sgn * E.t) % L.ESC_LEN; if (u < 0) u += L.ESC_LEN;
      const t = L.tAtArc(e.sb + e.dir * u, e.k), p = L.sp(t, s.kc), f = L.frame(t, s.kc), ys = L.escY(Math.floor(u / E.pitch) * E.pitch + E.pitch * .5);
      o.position.set(p[0], Math.min(L.escY(u), ys) + .005, p[1]); o.rotation.set(0, Math.atan2(f.tx, f.tz), 0); o.scale.set(s.w, 1, 1); o.updateMatrix(); E.im.setMatrixAt(i++, o.matrix); } }
  E.im.instanceMatrix.needsUpdate = true;
}
function buildLift(B, LF) {
  const M = S.mats, g = new T.Group(); g.name = 'si-lift-' + (LF.id || 'south');
  const W = new T.Matrix4().makeBasis(new T.Vector3(LF.ux, 0, LF.uz), new T.Vector3(0, 1, 0), new T.Vector3(LF.vx, 0, LF.vz)).setPosition(LF.cx, 0, LF.cz);   // local x = u (door side), z = v
  const at = (x, y, z) => W.clone().multiply(new T.Matrix4().makeTranslation(x, y, z));
  const hu = LF.hu, hv = LF.hv, top = LF.top;
  // shaft: corner posts, frame bands, glass on all sides (door face only between the landings), crown, pit
  for (const [x, z] of [[hu, hv], [hu, -hv], [-hu, hv], [-hu, -hv]]) B.metal.box(.14, top + .9, .14, at(x, (top + .9) / 2, z), 0xd0d3d6);
  for (let y = 0; y <= top; y += 3.05) { B.dark.box(2 * hu + .1, .12, .1, at(0, y + .06, hv), 0x24282d); B.dark.box(2 * hu + .1, .12, .1, at(0, y + .06, -hv), 0x24282d); B.dark.box(.1, .12, 2 * hv + .1, at(-hu, y + .06, 0), 0x24282d); B.dark.box(.1, .12, 2 * hv + .1, at(hu, y + .06, 0), 0x24282d); }
  B.glass.box(2 * hu, top, .02, at(0, top / 2, hv)); B.glass.box(2 * hu, top, .02, at(0, top / 2, -hv)); B.glass.box(.02, top, 2 * hv, at(-hu, top / 2, 0));
  const lands = LF.outer ? [0, L.MEZZ] : [0, L.MEZZ, ...L.UTIERS.map(T => T.row3)];
  // upper-tier landings: slab + glass rails from the car door to row 4 (shown once the tier is built)
  if (!LF.outer) S.landG = L.ULAND.map(D => { const lb = { tile: new Batch(), metal: new Batch(), glass: new Batch(), conc: new Batch() }, cu = (D.u0 + D.u1) / 2, cv = (D.v0 + D.v1) / 2, du = D.u1 - D.u0, dv = D.v1 - D.v0;
    lb.tile.box(du, .04, dv, at(cu, D.y - .02, cv)); lb.conc.box(du, .32, dv, at(cu, D.y - .2, cv), 0xb9b4ab);
    for (const v of [D.v0 + .03, D.v1 - .03]) { lb.glass.box(du, 1.0, .02, at(cu, D.y + .55, v)); lb.metal.box(du, .05, .06, at(cu, D.y + 1.08, v), 0xd0d3d6); }
    for (const [v0, v1] of [[D.v0, -LF.doorW - .1], [LF.doorW + .1, D.v1]]) if (v1 - v0 > .05) { lb.glass.box(.02, 1.0, v1 - v0, at(D.u0 + .03, D.y + .55, (v0 + v1) / 2)); lb.metal.box(.06, .05, v1 - v0, at(D.u0 + .03, D.y + 1.08, (v0 + v1) / 2), 0xd0d3d6); }
    const gg = new T.Group(); gg.name = 'si-landing-' + D.L; gg.visible = false;
    for (const [k, m] of [['tile', M.tile], ['conc', M.conc], ['metal', M.metal], ['glass', M.glass]]) { const me = lb[k].mesh(m, { name: 'landing', bake: false, cast: k !== 'glass' }); if (me) gg.add(me); }
    g.add(gg); return gg; });
  for (let i = 0; i < lands.length; i++) { const y0 = lands[i], y1 = i + 1 < lands.length ? lands[i + 1] : top; B.glass.box(.02, y1 - y0 - 2.6, 2 * hv, at(hu, (y0 + 2.6 + y1) / 2, 0));
    // landing portal: stainless frame, header with floor indicator
    B.metal.box(.12, 2.5, .14, at(hu + .02, y0 + 1.25, LF.doorW + .07)); B.metal.box(.12, 2.5, .14, at(hu + .02, y0 + 1.25, -LF.doorW - .07)); B.metal.box(.12, .2, 2 * LF.doorW + .28, at(hu + .02, y0 + 2.4, 0));
    B.dark.box(.06, 2.5, (hv - LF.doorW - .14), at(hu + .01, y0 + 1.25, (hv + LF.doorW + .14) / 2)); B.dark.box(.06, 2.5, (hv - LF.doorW - .14), at(hu + .01, y0 + 1.25, -(hv + LF.doorW + .14) / 2));
    // call button panel
    B.metal.box(.03, .22, .12, at(hu + .06, y0 + 1.15, LF.doorW + .32)); B.fix.add(new T.CircleGeometry(.025, 12), at(hu + .076, y0 + 1.15, LF.doorW + .32).multiply(new T.Matrix4().makeRotationY(Math.PI / 2))); }
  B.dark.box(2 * hu + .3, .9, 2 * hv + .3, at(0, top + .45, 0), 0x1d2126); B.dark.box(2 * hu + .2, .1, 2 * hv + .2, at(0, -.04, 0), 0x1d2126);
  // landing slab bridging the shaft and the upper-concourse end + its soffit; mezz landing rails
  const lp = new T.Vector3(LF.cx + LF.ux * (hu + .3), 0, LF.cz + LF.uz * (hu + .3)); const pad = .62;
  B.tile.box(pad, .3, 2 * LF.doorW + 1.2, at(hu + pad / 2, L.MEZZ - .15, 0)); L.addSolid({ x: lp.x + LF.ux * .01, z: lp.z + LF.uz * .01, hx: pad / 2 + .02, hz: LF.doorW + .6, dx: LF.ux, dz: LF.uz, y0: L.MEZZ_UNDER, y1: L.MEZZ, tag: 'liftpad' });
  if (LF.outer) {   // bridge through the facade to the upper concourse: slab, side glass, portal frame, soffit light
    const bl = 2.3, bw = 2 * LF.doorW + .5; B.tile.box(bl, .06, bw, at(hu + bl / 2, L.MEZZ - .03, 0)); B.conc.box(bl, .3, bw, at(hu + bl / 2, L.MEZZ - .2, 0), 0xb9b4ab);
    for (const z of [-1, 1]) { B.glass.box(.7, 1.0, .02, at(hu + .35, L.MEZZ + .55, z * (bw / 2 - .02))); B.metal.box(.7, .05, .06, at(hu + .35, L.MEZZ + 1.08, z * (bw / 2 - .02)), 0xd0d3d6);
      B.dark.box(.3, 2.9, .16, at(hu + .75, L.MEZZ + 1.3, z * (bw / 2 + .05)), 0x24282d); }
    B.dark.box(.3, .3, bw + .4, at(hu + .75, L.MEZZ + 2.75, 0), 0x24282d); B.fix.box(.8, .02, .5, at(hu + .9, L.MEZZ + 2.58, 0));
    light(LF.cx + LF.ux * (hu + 1), L.MEZZ + 2.5, LF.cz + LF.uz * (hu + 1), 1.8, 6, { down: .8 }); light(LF.cx + LF.ux * (hu + 1), 2.6, LF.cz + LF.uz * (hu + 1), 1.4, 6, { down: .8 });
  }
  // lift sign at the concourse end (faces the concourse), above the ground door and the upper door
  for (const y of [3.35, L.MEZZ + 2.75]) { B.sign2.add(quadUV(2.9, .36, S.atlas2.tiles.lift), at(hu + .2, y, 0).multiply(new T.Matrix4().makeRotationY(Math.PI / 2))); B.dark.box(.04, .42, 2.98, at(hu + .18, y, 0), 0x0e1116); }
  // landing doors (animated): 2 stainless leaves per landing
  const leafG = new T.BoxGeometry(.05, 2.3, LF.doorW + .02), leafM = new T.Mesh(leafG, M.metal); leafG.setAttribute('aLight', new T.BufferAttribute(new Float32Array(leafG.attributes.position.count * 3).fill(.5), 3));
  leafG.setAttribute('color', new T.BufferAttribute(new Float32Array(leafG.attributes.position.count * 3).fill(.92), 3));
  const doors = []; for (const y of lands) { for (const s of [-1, 1]) { const d = leafM.clone(); d.castShadow = true; const p = new T.Vector3(hu + .04, y + 1.15, s * LF.doorW / 2).applyMatrix4(W); d.position.copy(p); d.quaternion.setFromRotationMatrix(W); d.userData = { y, s, base: p.clone() }; g.add(d); doors.push(d); } }
  // car: floor, back mirror wall, side glass, ceiling light, handrail, button panel, car doors
  const car = new T.Group(); car.name = 'si-lift-car'; const CB = { metal: new Batch(), dark: new Batch(), glass: new Batch(), fix: new Batch(), sign: new Batch(), tile: new Batch() };
  const cu = LF.cu, cv = LF.cv, ch = 2.6, cl = [{ x: 0, y: 2.4, z: 0, i: 3.5, r: 4, c: NEUTRAL, down: .8, wrap: 0 }];
  const lc = (x, y, z) => new T.Matrix4().makeTranslation(x, y, z);
  CB.tile.box(2 * cu, .12, 2 * cv, lc(0, -.06, 0)); CB.dark.box(2 * cu + .1, .05, 2 * cv + .1, lc(0, ch + .03, 0), 0x2a2d31); CB.fix.box(1.2, .02, 1.2, lc(0, ch - .01, 0));
  CB.metal.box(.04, ch, 2 * cv, lc(-cu, ch / 2, 0), 0xcfd3d6); CB.glass.box(2 * cu, ch - .1, .02, lc(0, ch / 2, cv)); CB.glass.box(2 * cu, ch - .1, .02, lc(0, ch / 2, -cv));
  for (const z of [-cv + .06, cv - .06]) CB.metal.add(new T.CylinderGeometry(.02, .02, 2 * cu - .3, 8), lc(0, .95, z).multiply(new T.Matrix4().makeRotationZ(Math.PI / 2)));
  CB.metal.box(.05, ch, cv - LF.doorW, lc(cu, ch / 2, (cv + LF.doorW) / 2)); CB.metal.box(.05, ch, cv - LF.doorW, lc(cu, ch / 2, -(cv + LF.doorW) / 2)); CB.metal.box(.05, ch - 2.32, 2 * LF.doorW, lc(cu, (ch + 2.32) / 2, 0));
  if (!S.atlas.tiles.liftpanel) S.atlas.tile('liftpanel', 64, 192, (gg, w, h) => { gg.fillStyle = '#1a1d21'; gg.fillRect(0, 0, w, h); ['4', '3', '2', '1'].forEach((n, i) => { gg.fillStyle = '#9fe9ff'; gg.beginPath(); gg.arc(32, 30 + i * 40, 13, 0, TAU); gg.fill(); gg.fillStyle = '#0d2530'; gg.font = FONT(800, 18); gg.textAlign = 'center'; gg.textBaseline = 'middle'; gg.fillText(n, 32, 31 + i * 40); }); });
  S.atex.needsUpdate = true;
  CB.sign.add(quadUV(.12, .36, S.atlas.tiles.liftpanel || S.atlas2.tiles.liftpanel), lc(cu - .03, 1.25, LF.doorW + .2).multiply(new T.Matrix4().makeRotationY(-Math.PI / 2)));
  const put = (b, mat, bake) => { const m = b.mesh(mat, { lights: cl, bake, cast: mat !== M.glass, name: 'lift-car' }); if (m) car.add(m); return m; };
  put(CB.tile, M.tile, true); put(CB.dark, M.dark, true); put(CB.metal, M.metal, true); put(CB.fix, M.fix, false); put(CB.sign, M.sign, true); const cgl = put(CB.glass, M.glass, false); if (cgl) cgl.renderOrder = 2;
  const cdoors = []; for (const s of [-1, 1]) { const d = leafM.clone(); d.position.set(cu + .01, 1.15, s * LF.doorW / 2); d.userData = { s }; car.add(d); cdoors.push(d); }
  car.matrixAutoUpdate = true; const carRoot = new T.Group(); carRoot.matrixAutoUpdate = false; carRoot.matrix.copy(W); carRoot.add(car); g.add(carRoot);
  // floor indicators above the landing doors (dynamic canvas)
  const ic = canvas(256, 64, () => {}), it = new T.CanvasTexture(ic); it.colorSpace = T.SRGBColorSpace; const im = new T.MeshBasicMaterial({ map: it, toneMapped: false });
  for (const y of lands) { const q = new T.Mesh(new T.PlaneGeometry(.62, .16), im); q.position.copy(new T.Vector3(hu + .085, y + 2.62, 0).applyMatrix4(W)); q.quaternion.setFromRotationMatrix(W.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 2))); g.add(q); }
  return { group: g, car, carRoot, doors, cdoors, W, ic, it, lastLabel: '', state: 'idle', timer: 0, queue: null, dir: 0 };
}
function drawIndicator() {
  const LF = CL.LF, li = CL.li, fl = LF.floors.reduce((b, f) => Math.abs(f.y - LF.y) < Math.abs(b.y - LF.y) ? f : b, LF.floors[0]), dir = li.state === 'moving' ? Math.sign(LF.target - LF.y) : 0;
  const label = fl.id + dir; if (label === li.lastLabel) return; li.lastLabel = label;
  const g = li.ic.getContext('2d'); g.fillStyle = '#05070a'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#ff9a3c'; g.font = FONT(700, 34); g.textAlign = 'center'; g.textBaseline = 'middle';
  const names = { ground: 'G', upper: 'U', office: 'O', suites: 'S', tier1: 'T1', tier2: 'T2', tier3: 'T3' }; g.fillText((dir > 0 ? '▲ ' : dir < 0 ? '▼ ' : '') + (names[fl.id] || '') + ' · ' + fl.label.split(' ')[0].toUpperCase(), 128, 34); li.it.needsUpdate = true;
}

/* ------------------------------------------------------------------ lift logic */
const LIFT_SPEED = 3.2;
let CL = null;                                  // the lift the logic below works on (S.lifts entry)
function inCar(p) { const [u, v] = L.liftLocal(p.x, p.z, CL.LF); return Math.abs(u) < CL.LF.cu && Math.abs(v) < CL.LF.cv && Math.abs(p.y - CL.LF.y) < .6; }
function carOf(p) { if (!S.lifts) return null; for (const c of S.lifts) { CL = c; if (inCar(p)) return c; } return null; }
function landingOf(p) { if (!S.lifts) return null; for (const c of S.lifts) { CL = c; const f = atLanding(p); if (f) return [c, f]; } return null; }
function atLanding(p) { const LF = CL.LF, [u, v] = L.liftLocal(p.x, p.z, LF); if (u < LF.hu - .1 || u > LF.hu + 2.6 || Math.abs(v) > 3) return null; return LF.floors.find(f => (f.y <= L.MEZZ + .01 && Math.abs(v) < 1.6 || f.tier && f.tier <= (L.STATE.upper | 0)) && Math.abs(p.y - f.y) < .7) || null; }
function sendTo(i) {
  const LF = CL.LF, li = CL.li, f = LF.floors[i]; if (!f || (f.tier && f.tier > (L.STATE.upper | 0))) return false;
  li.queue = i; if (Math.abs(LF.y - f.y) < .01 && li.state !== 'moving') { li.state = 'opening'; li.arrived = i; return true; }
  li.state = LF.doorOpen > .01 ? 'closing' : 'moving'; return true;
}
function liftUpdate(dt, ctx) {
  const LF = CL.LF, li = CL.li; if (!li) return;
  const p = ctx.refs.player.position, blockDoor = () => { const [u, v] = L.liftLocal(p.x, p.z, LF); return Math.abs(v) < LF.doorW + .1 && u > LF.cu - .2 && u < LF.hu + .5 && Math.abs(p.y - LF.y) < 1; };
  if (li.state === 'closing') { if (blockDoor()) { li.state = 'opening'; } else { LF.doorOpen = Math.max(0, LF.doorOpen - dt / .9); if (LF.doorOpen <= 0) li.state = li.queue !== null && Math.abs(LF.floors[li.queue].y - LF.y) > .01 ? 'moving' : 'idle'; } }
  else if (li.state === 'opening') { LF.doorOpen = Math.min(1, LF.doorOpen + dt / .9); if (LF.doorOpen >= 1) { li.state = 'open'; li.timer = 0; if (li.arrived !== undefined) { const f = LF.floors[li.arrived]; li.arrived = undefined; if (f.room) li.enterRoom = { room: f.room, t: .35 }; } } }
  else if (li.state === 'open') { li.timer += dt; if (li.timer > 7 && !inCar(p) && !blockDoor()) li.state = 'closing'; }
  else if (li.state === 'moving') {
    const tgt = LF.floors[li.queue].y; LF.target = tgt; const d = tgt - LF.y, carry = inCar(p);
    const v = Math.sign(d) * Math.min(LIFT_SPEED, Math.abs(d) * 2.2 + .35); const step = Math.abs(v * dt) >= Math.abs(d) ? d : v * dt; LF.y += step; if (carry) p.y = LF.y;
    if (Math.abs(tgt - LF.y) < 1e-3) { LF.y = tgt; if (carry) p.y = tgt; li.state = 'opening'; li.arrived = li.queue; ctx.bus && ctx.bus.emit('liftArrive', { floor: LF.floors[li.queue].id }); }
  }
  if (li.enterRoom) { li.enterRoom.t -= dt; if (li.enterRoom.t <= 0) { const r = li.enterRoom.room; li.enterRoom = null; if (inCar(p) && ctx.interiors && !ctx.interiors.active) { S.pendingRoom = r; S.pendingLift = CL; ctx.interiors.enter(r); } } }
  // animate: car height, car + landing doors
  li.car.position.y = LF.y; const o = LF.doorOpen, e = o * o * (3 - 2 * o);
  li.cdoors.forEach(d => { d.position.z = d.userData.s * (LF.doorW / 2 + e * (LF.doorW - .02)); });
  li.doors.forEach(d => { const here = Math.abs(d.userData.y - LF.y) < .02, oo = here ? e : 0; const dir = new T.Vector3(LF.vx, 0, LF.vz).multiplyScalar(d.userData.s * oo * (LF.doorW - .02)); d.position.copy(d.userData.base).add(dir); });
  drawIndicator();
}

/* ------------------------------------------------------------------ people (Rocketbox via characters.spawn) */
/* ------------------------------------------------------------------ turnstiles */
function tripodUpdate(dt, ctx) {
  const tr = S.tripods; if (!tr) return; const p = ctx.refs.player.position; let dirty = false; const m = new T.Matrix4();
  for (const ln of S.lanes) { const q = L.sp(ln.t, ln.k), d = Math.hypot(p.x - q[0], p.z - q[1]); if (d < .75 && p.y < 1 && !ln.busy) { ln.busy = true; ln.spin += TAU / 3; }
    if (d > 1.2) ln.busy = false; if (Math.abs(ln.spin - ln.ang) > 1e-3) { ln.ang += Math.sign(ln.spin - ln.ang) * Math.min(Math.abs(ln.spin - ln.ang), dt * 5); m.copy(tr.base[ln.idx]).multiply(new T.Matrix4().makeRotationZ(ln.ang)); tr.im.setMatrixAt(ln.idx, m); dirty = true; } }
  if (dirty) tr.im.instanceMatrix.needsUpdate = true;
}

/* ------------------------------------------------------------------ module */
const NIGHT = { day: 0, golden: .2, dusk: .7, night: 1 };
function applyTod() { const n = S.night; S.bakeU.value = .85 + .35 * n; if (S.mats.sign) S.mats.sign.emissiveIntensity = .9 + .6 * n; if (S.mats.fix) S.mats.fix.emissiveIntensity = 4 + 3 * n; }
export default {
  name: 'stadium-interior',
  get lift() { return L.LIFT; }, layout: L,
  async init(ctx) {
    T = ctx.THREE; C = ctx; A = ctx.assets;
    try { makeMats(); await Promise.race([Promise.all(Object.values(S.mats).map(m => m.userData && m.userData.ready).filter(Boolean)), new Promise(r => setTimeout(r, 10000))]);
      if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]);
      S.ctx = ctx; build(ctx); try { toonifyTree(S.root, { detail: .4, ao: .8, aoH: 1.8, spec: .75 }); } catch (e) { console.warn('[stadium-interior] toon', e); } barStools(S.root).catch(e => console.warn('[stadium-interior] stools', e)); PPL.build(ctx, S.root, { kiosks: S.kioskSpots || [] }); applyTod(); }
    catch (e) { console.warn('[stadium-interior] build failed', e); }
  },
  update(dt, t, ctx) {
    if (!S.built) return; S.t = t;
    if (S.lifts) for (const c of S.lifts) { CL = c; try { liftUpdate(dt, ctx); } catch (e) { console.warn('[stadium-interior] lift', e); c.li = null; } }
    escUpdate(dt); tripodUpdate(dt, ctx); PPL.update(dt, ctx, !!(ctx.refs && ctx.refs.ball && ctx.refs.ball.visible), S.root.visible);
    if (S.landG) S.landG.forEach((g, i) => g.visible = i < (L.STATE.upper | 0));
    // the interior is only drawn while the camera is near the bowl (it is inside the glass)
    const c = ctx.camera.position, k = L.kOf(c.x, c.z); S.root.visible = !(ctx.interiors && ctx.interiors.active) && k < 1.9;
  },
  onEvent(type, data, ctx) {
    if (!S.lifts) return;
    if (type === 'interiorExit' && S.pendingRoom && data && data.id === S.pendingRoom) { CL = S.pendingLift || S.lifts[0]; const LF = CL.LF, li = CL.li; S.pendingRoom = null; S.pendingLift = null; if (li) { LF.y = 0; LF.target = 0; li.queue = 0; li.state = 'open'; li.timer = 0; LF.doorOpen = 1; }
      const p = ctx.refs.player.position; p.set(LF.cx, 0, LF.cz); }
    if (type === 'kickoff') for (const c of S.lifts) { CL = c; const LF = c.LF, li = c.li; if (!li) continue; const p = ctx.refs.player.position, carry = inCar(p); if (li.state === 'moving' || LF.y > L.MEZZ + .01) { const fl = LF.y > L.MEZZ / 2 && LF.y <= L.MEZZ + .01 ? 1 : 0; LF.y = LF.floors[fl].y; li.queue = fl; li.state = 'open'; LF.doorOpen = 1; li.timer = 0; if (carry) p.y = LF.y; } li.enterRoom = null; }
  },
  setQuality(tier) { S.tier = tier; PPL.setTier(tier); },
  setTimeOfDay(tod) { S.night = NIGHT[tod] ?? 0; applyTod(); },
  /* --- API for main.js (on-foot interaction) --- */
  prompt(p) {
    const c = carOf(p); if (c && c.li) { const LF = c.LF, li = c.li; if (li.state === 'moving') return `<kbd>…</kbd>${LF.floors[li.queue].label}`; return LF.floors.map((f, i) => f.tier && f.tier > (L.STATE.upper | 0) ? '' : `<kbd>${i + 1}</kbd>${f.label}`).filter(Boolean).join(' &nbsp;'); }
    const h = landingOf(p); if (h && h[0].li) { const LF = h[0].LF; return Math.abs(LF.y - h[1].y) < .01 && LF.doorOpen > .5 ? '' : '<kbd>E</kbd>Call the lift'; }
    if (S.root && S.root.visible) { const t = PPL.talkTarget(p); if (t) return `<kbd>E</kbd>Talk to ${t.label}`; }   // build 4
    return '';
  },
  interact(p) {
    const c = carOf(p); if (c && c.li) { const LF = c.LF; const cur = LF.floors.findIndex(f => Math.abs(f.y - LF.y) < .02); let nx = cur < 0 ? 0 : cur; for (let j = 0; j < LF.floors.length; j++) { nx = (nx + 1) % LF.floors.length; if (sendTo(nx)) break; } return true; }
    const h = landingOf(p); if (h && h[0].li) { CL = h[0]; sendTo(h[0].LF.floors.indexOf(h[1])); return true; }
    if (S.root && S.root.visible && PPL.talk(p)) return true;   // build 4: talk to people on the concourse
    return false;
  },
  select(i, p) { const c = carOf(p); if (!c || !c.li) return false; return sendTo(i); },
  inCar: p => !!carOf(p),
  carLift: p => { const c = carOf(p); return c ? c.LF : null; },
  get state() { const p = S.ctx && S.ctx.refs.player.position, c = (p && carOf(p)) || (S.lifts && S.lifts[0]); return c && c.li ? { y: c.LF.y, door: c.LF.doorOpen, state: c.li.state, queue: c.li.queue, id: c.LF.id || 'south' } : null; },
  lifts: () => (S.lifts || []).map(c => ({ id: c.LF.id || 'south', y: c.LF.y, state: c.li && c.li.state })),
  people: PPL,
  stats() { let tris = 0, calls = 0; S.root && S.root.traverse(o => { if (o.isMesh) { calls++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); } }); return { calls, tris: Math.round(tris), lights: S.lights.length, people: PPL.stats(), solids: L.solidCount(), ringSolids: L.ringSolidCount() }; },
};
