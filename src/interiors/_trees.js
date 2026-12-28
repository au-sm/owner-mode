// _trees.js  (interiors + trees pass 2026-12-28, environment artist): cartoon trees, shrubs and street furniture built in
// code for world.js (design/brief.md section 13). No downloads. Every builder returns a non-indexed BufferGeometry with
// position / normal / uv / color, ready for one InstancedMesh per species and LOD level:
//   - canopies are clusters of rounded blobs whose normals are blended toward the whole canopy's ellipsoid, so the
//     painted key ramp in _toon.js shades a tree as one soft form (animated-feature look), not as 10 separate balls
//   - vertex colours: cool shadow green at the underside, warm sunlit green at the crown, per-blob jitter
//   - aLeaf = canopy weight (0 trunk, 1 leaves) drives the leaf flutter in the wind shader (treeMaterial)
// Species: round (broadleaf), blossom (flowering round), cone (conifer tiers), column (cypress / poplar), palm.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const rngf = seed => { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const LEAF = {
  round: { lo: 0x34584e, mid: 0x5e8a52, hi: 0xa9c47c },
  blossom: { lo: 0x83606c, mid: 0xb58389, hi: 0xe2bfb4 },   // dusty rose, not candy
  cone: { lo: 0x2f5a52, mid: 0x4f7f5c, hi: 0x8db37a },
  column: { lo: 0x315a4c, mid: 0x55834f, hi: 0x98b872 },
  palm: { lo: 0x3a6248, mid: 0x62904e, hi: 0xaec878 },
  shrub: { lo: 0x3d6a4c, mid: 0x689a54, hi: 0xa9c97a },
};
const BARK = { lo: 0x5a3e30, hi: 0x8e6448 };

function finish(T, g, col, canopy) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
  const n = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aLeaf', new T.BufferAttribute(new Float32Array(n).fill(canopy), 1));
  if (col) { const c = new T.Color(col), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new T.BufferAttribute(a, 3)); }
  return g;
}
// soft canopy shading: blend each blob's normal toward the canopy ellipsoid, colour by height + facing
function paintCanopy(T, g, C, Rr, pal, R, blobC, jit = .08) {
  const p = g.attributes.position, nA = g.attributes.normal, n = p.count, col = new Float32Array(n * 3);
  const lo = new T.Color(pal.lo), mid = new T.Color(pal.mid), hi = new T.Color(pal.hi), c = new T.Color();
  const v = new T.Vector3(), nb = new T.Vector3(), nc = new T.Vector3();
  const j = 1 + (R() - .5) * jit * 2, jr = 1 + (R() - .5) * jit, jb = 1 + (R() - .5) * jit;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i); nb.fromBufferAttribute(nA, i);
    nc.set((v.x - C.x) / Rr.x, (v.y - C.y) / Rr.y, (v.z - C.z) / Rr.z).normalize();
    const nn = nb.multiplyScalar(.38).add(nc.multiplyScalar(.62)).normalize(); nA.setXYZ(i, nn.x, nn.y, nn.z);
    const h = sstep(-.9, .95, (v.y - C.y) / Rr.y), top = Math.max(0, nn.y), side = sstep(-.3, .9, nn.x * -.42 + nn.y * .78 + nn.z * .46);
    const t = Math.min(1, h * .55 + top * .25 + side * .35);
    c.copy(lo).lerp(mid, sstep(0, .55, t)).lerp(hi, sstep(.5, 1, t));
    // inner blobs (close to the canopy centre) read a touch deeper
    const inner = blobC ? 1 - .12 * (1 - Math.min(1, blobC.distanceTo(C) / Math.max(Rr.x, Rr.y))) : 1;
    col[i * 3] = c.r * j * inner; col[i * 3 + 1] = c.g * jr * inner; col[i * 3 + 2] = c.b * jb * inner;
  }
  g.setAttribute('color', new T.BufferAttribute(col, 3)); nA.needsUpdate = true;
}
function bark(T, g, y0, y1) {
  const p = g.attributes.position, n = p.count, col = new Float32Array(n * 3), lo = new T.Color(BARK.lo), hi = new T.Color(BARK.hi), c = new T.Color();
  for (let i = 0; i < n; i++) { const y = p.getY(i), t = sstep(y0, y1, y) * .7 + .3 * sstep(-.2, 1, (p.getX(i) * -.42 + p.getZ(i) * .46)); c.copy(lo).lerp(hi, t); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
}
function trunkG(T, h, r0, r1, bend, seg = 7) {
  const g = new T.CylinderGeometry(r1, r0, h, seg, 5, true); g.translate(0, h / 2, 0);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h; p.setX(i, p.getX(i) + Math.sin(y * 2.2) * bend); p.setZ(i, p.getZ(i) + Math.sin(y * 1.7 + 1) * bend * .5); }
  g.computeVertexNormals(); return g;
}
function limb(T, from, to, r0, r1) {   // branch cylinder between two points
  const a = new T.Vector3(...from), b = new T.Vector3(...to), L = a.distanceTo(b), g = new T.CylinderGeometry(r1, r0, L, 6, 1, true);
  g.translate(0, L / 2, 0); g.applyMatrix4(new T.Matrix4().compose(a, new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize()), new T.Vector3(1, 1, 1)));
  return g;
}
const blob = (T, r, det, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new T.IcosahedronGeometry(r, det); g.scale(sx, sy, sz); g.translate(x, y, z); return g; };

/** species geometry. lod 0 = near (rich), 1 = far (light). seed varies the shape. */
export function treeGeometry(T, species, lod = 0, seed = 1) {
  const R = rngf(seed * 977 + species.length * 31), det = lod ? 1 : 2, parts = [];
  const pushTrunk = (g, y0, y1) => { const q = finish(T, g, null, 0); bark(T, q, y0, y1); parts.push(q); };
  const canopy = (blobs, C, Rr, pal) => { for (const b of blobs) { const g = finish(T, blob(T, b.r, det, b.x, b.y, b.z, b.sx || 1, b.sy || 1, b.sz || 1), null, 1); paintCanopy(T, g, C, Rr, pal, R, new T.Vector3(b.x, b.y, b.z)); parts.push(g); } };
  if (species === 'round' || species === 'blossom') {
    const H = 5.2 + R() * 1.2, C = new T.Vector3(0, H + 2.2, 0), Rr = new T.Vector3(3.3, 2.7, 3.3);
    pushTrunk(trunkG(T, H + 1.2, .3, .19, .18), 0, H);
    if (!lod) for (let k = 0; k < 3; k++) { const a = k * 2.1 + R(); pushTrunk(limb(T, [0, H - .6 - k * .4, 0], [Math.cos(a) * 1.5, H + .9, Math.sin(a) * 1.5], .13, .07), H - 1, H + 1); }
    const n = lod ? 8 : 15, blobs = [{ x: 0, y: C.y + .2, z: 0, r: 2.5, sy: .92 }];
    for (let i = 1; i < n; i++) { const a = i * 2.39996 + R() * .4, el = (R() - .4) * 1.25, rr = 1.35 + R() * .6, d = 1.55 + R() * .55;
      blobs.push({ x: Math.cos(a) * Math.cos(el) * d * 1.1, y: C.y + Math.sin(el) * d * .75, z: Math.sin(a) * Math.cos(el) * d * 1.1, r: rr, sy: .9 }); }
    canopy(blobs, C, Rr, LEAF[species]);
  } else if (species === 'cone') {
    const H = 1.6 + R() * .4; pushTrunk(trunkG(T, H + 1, .3, .18, .04), 0, H);
    const tiers = lod ? 3 : 4, C = new T.Vector3(0, H + 4.2, 0), Rr = new T.Vector3(2.4, 4.6, 2.4);
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers, y0 = H + t * 6.6, r = 2.5 * (1 - t * .62), h = 3.4 - t * .9;
      const prof = [[0, h], [r * .18, h * .92], [r * .7, h * .38], [r, h * .1], [r * .92, 0], [r * .5, -.12], [0, .05]].map(([x, y]) => new T.Vector2(x, y));
      const g0 = new T.LatheGeometry(prof, lod ? 9 : 14).translate(0, y0, 0);
      // soft scalloped hem
      const p = g0.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), w = 1 + .07 * Math.sin(a * 7 + k); p.setX(i, x * w); p.setZ(i, z * w); }
      g0.computeVertexNormals(); const g = finish(T, g0, null, 1); paintCanopy(T, g, C, Rr, LEAF.cone, R, new T.Vector3(0, y0 + h * .4, 0)); parts.push(g);
    }
  } else if (species === 'column') {
    const H = 1.4; pushTrunk(trunkG(T, H + 1, .26, .16, .02), 0, H);
    const C = new T.Vector3(0, H + 4.4, 0), Rr = new T.Vector3(1.4, 4.8, 1.4), n = lod ? 4 : 7, blobs = [];
    for (let i = 0; i < n; i++) { const t = i / (n - 1), y = H + .9 + t * 7.2, r = 1.35 * (1 - Math.abs(t - .38) * .9) + .25; blobs.push({ x: (R() - .5) * .3, y, z: (R() - .5) * .3, r, sy: 1.35 }); }
    canopy(blobs, C, Rr, LEAF.column);
  } else if (species === 'palm') {
    const H = 8.2 + R() * 1.2, lean = (R() - .5) * 1.2, seg = lod ? 5 : 10, top = new T.Vector3();
    for (let i = 0; i < seg; i++) {   // ringed trunk, gently curving
      const t0 = i / seg, t1 = (i + 1) / seg, x0 = lean * t0 * t0, x1 = lean * t1 * t1, r0 = .32 - .12 * t0, r1 = .32 - .12 * t1;
      const g = limb(T, [x0, H * t0, 0], [x1, H * t1 + .02, 0], r0 * 1.06, r1 * .94);
      const q = finish(T, g, i % 2 ? 0x9a7a5a : 0x84654a, 0); parts.push(q); top.set(x1, H * t1, 0);
    }
    const pal = LEAF.palm, C = top.clone().add(new T.Vector3(0, .3, 0)), Rr = new T.Vector3(4, 1.6, 4);
    parts.push(finish(T, blob(T, .5, 1, top.x, top.y + .1, 0, 1, .8, 1), 0x6e8a4a, 1));
    const fronds = lod ? 8 : 11, leaflets = lod ? 5 : 9, m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
    for (let f = 0; f < fronds; f++) {
      const a = f / fronds * Math.PI * 2 + R() * .3, L = 4.2 + R() * 1.0, dir = new T.Vector3(Math.cos(a), 0, Math.sin(a)), droop = .5 + R() * .4;
      const P = t => top.clone().addScaledVector(dir, L * t).addScaledVector(up, Math.sin(t * 2.4) * L * .28 - t * t * L * droop);
      // continuous frond: a V-folded ribbon along the arch with a serrated (leaflet) edge, both windings
      const N = leaflets * 2, pos = [], nor = [], col = [], cLo = new T.Color(pal.lo), cMid = new T.Color(pal.mid), cHi = new T.Color(pal.hi), cc = new T.Color();
      const ring = [];
      for (let k = 0; k <= N; k++) {
        const t = k / N, p0 = P(t), tan = P(Math.min(1, t + .02)).sub(P(Math.max(0, t - .02))).normalize();
        const side = new T.Vector3().crossVectors(tan, up).normalize(), nrm = new T.Vector3().crossVectors(side, tan).normalize();
        const w = Math.sin(Math.PI * Math.pow(t, .6)) * 1.05 * (k % 2 ? 1 : .72) + .04, fold = w * .28;
        ring.push({ c: p0.clone().addScaledVector(nrm, fold * .35), l: p0.clone().addScaledVector(side, -w).addScaledVector(nrm, -fold), r: p0.clone().addScaledVector(side, w).addScaledVector(nrm, -fold), n: nrm, t });
      }
      const tri = (a, b, c2, n, t, flip) => { for (const v of flip ? [a, c2, b] : [a, b, c2]) { pos.push(v.x, v.y, v.z); nor.push(flip ? -n.x : n.x, flip ? -n.y : n.y, flip ? -n.z : n.z);
        cc.copy(cMid).lerp(cHi, sstep(.1, 1, t)).lerp(cLo, flip ? .45 : 0); col.push(cc.r, cc.g, cc.b); } };
      for (let k = 0; k < N; k++) { const A = ring[k], Bq = ring[k + 1], n = A.n.clone().add(Bq.n).normalize();
        for (const flip of [false, true]) { tri(A.c, A.l, Bq.l, n, A.t, flip); tri(A.c, Bq.l, Bq.c, n, A.t, flip); tri(A.c, Bq.r, A.r, n, A.t, flip); tri(A.c, Bq.c, Bq.r, n, A.t, flip); } }
      const fg = new T.BufferGeometry(); fg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); fg.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      const ff = finish(T, fg, null, 1); ff.setAttribute('color', new T.Float32BufferAttribute(col, 3)); parts.push(ff);
    }
    if (!lod) for (let k = 0; k < 3; k++) { const a = k * 2.1; parts.push(finish(T, blob(T, .2, 1, top.x + Math.cos(a) * .35, top.y - .3, Math.sin(a) * .35), 0x7a5a3a, 0)); }
  } else {   // shrub (planters / pots): low cluster
    const C = new T.Vector3(0, .55, 0), Rr = new T.Vector3(.8, .6, .8), n = lod ? 5 : 8, blobs = [{ x: 0, y: .7, z: 0, r: .55 }];
    for (let i = 1; i < n; i++) { const a = i * 2.39996; blobs.push({ x: Math.cos(a) * .45, y: .45 + R() * .25, z: Math.sin(a) * .45, r: .38 + R() * .12 }); }
    canopy(blobs, C, Rr, LEAF.shrub);
  }
  const g = mergeGeometries(parts, false); parts.forEach(x => x.dispose()); g.computeBoundingSphere(); return g;
}

/** tree material: vertex colours + wind sway (height-weighted) + leaf flutter (uv.x) + per-instance hue jitter.
 *  U = { uTime, uWind } shared uniforms from world.js (uWind = 0 under reduced motion). */
export function treeMaterial(T, U, o = {}) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: o.rough ?? .86, metalness: 0 });
  const amp = o.amp ?? 1;
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uWind = U.uWind;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWind; attribute float aLeaf; varying float vTreeH;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  { vec3 ip = vec3(0.);
    #ifdef USE_INSTANCING
      ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    #endif
    vTreeH = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);
    float h = max(0., transformed.y - 1.2), sw = uWind * ${(.0045 * amp).toFixed(4)} * h * h / (h + 3.);
    float ph = ip.x * .21 + ip.z * .13;
    transformed.x += (sin(uTime * 1.05 + ph) + .35 * sin(uTime * 2.3 + ph * 1.7)) * sw;
    transformed.z += cos(uTime * .85 + ph * 1.3) * sw * .7;
    transformed += objectNormal * sin(uTime * 3.6 + dot(position, vec3(1.7, .9, 1.3))) * aLeaf * uWind * ${(.035 * amp).toFixed(4)}; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTreeH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(.92, .97, .9), vec3(1.07, 1.03, .93), vTreeH);');
  };
  m.customProgramCacheKey = () => 'om-tree' + amp;
  return m;
}

/* ------------------------------------------------------------------ street furniture (painted, bevelled) */
// returned as [{ geo, mat }] parts: 'paint' (vertex colours) and optionally 'glow' (lantern glass, emissive at night)
export function streetProps(T, RoundedBox) {
  const rb = (w, h, d, r, x, y, z, col, ry = 0, rx = 0, rz = 0) => { const g = new RoundedBox(w, h, d, 2, Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001)); g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1))); return finish(T, g, col, 0); };
  const cy = (rt, rbt, h, x, y, z, col, seg = 14, rx = 0, rz = 0) => { const g = new T.CylinderGeometry(rt, rbt, h, seg); g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, 0, rz)), new T.Vector3(1, 1, 1))); return finish(T, g, col, 0); };
  const la = (pts, x, y, z, col, seg = 16) => finish(T, new T.LatheGeometry(pts.map(([a, b]) => new T.Vector2(a, b)), seg).translate(x, y, z), col, 0);
  const merge = l => { const g = mergeGeometries(l, false); l.forEach(x => x.dispose()); g.computeBoundingSphere(); return g; };
  const NAVY = 0x2c3a52, TEAL = 0x17a99a, OAK = 0xc8955e, OAKD = 0xa8774a, GOLD = 0xe2b45a, STONE = 0xd8c8ae, CREAM = 0xf1e4cb, TERRA = 0xc97f63;
  // bench (local: faces +z, 2.0 long, seat at .55): painted navy cast frames, oak slats with rounded edges
  const bench = [];
  for (const s of [-.78, .78]) { bench.push(rb(.09, .5, .58, .03, s, .27, 0, NAVY), rb(.09, .55, .07, .03, s, .78, -.27, NAVY, 0, -.18), rb(.08, .06, .5, .025, s, .72, .02, NAVY)); bench.push(rb(.12, .05, .62, .02, s, .02, 0, NAVY)); }
  for (let k = 0; k < 4; k++) bench.push(rb(1.95, .05, .12, .022, 0, .55, -.2 + k * .14, k % 2 ? OAK : OAKD));
  for (let k = 0; k < 3; k++) bench.push(rb(1.95, .1, .045, .02, 0, .72 + k * .13, -.29 - k * .025, k % 2 ? OAKD : OAK, 0, -.18));
  bench.push(rb(1.62, .04, .04, .015, 0, .32, -.18, NAVY));
  // bin: teal painted drum with a gold band, domed navy lid with a slot
  const bin = [la([[0, 0], [.28, 0], [.3, .05], [.3, .86], [.31, .9], [0, .9]], 0, 0, 0, TEAL, 20), cy(.315, .315, .06, 0, .7, 0, GOLD, 20),
    la([[0, .9], [.32, .9], [.32, .95], [.26, 1.02], [.12, 1.06], [0, 1.07]], 0, 0, 0, NAVY, 20), rb(.26, .06, .1, .02, 0, .99, .2, 0x1b2540)];
  // street lamp (near LOD; same footprint/height as the far version: lantern at 6.0): stone plinth, fluted navy pole,
  // collar, ornamental arm ring, lantern cage + cap; the glass is emissive (shared lampGlass)
  const pole = [la([[0, 0], [.32, 0], [.32, .12], [.24, .2], [.2, .55], [.24, .62], [0, .62]], 0, 0, 0, STONE, 16), cy(.1, .14, 5.0, 0, 3.1, 0, NAVY, 12),
    cy(.17, .17, .1, 0, .7, 0, GOLD, 16), cy(.16, .16, .08, 0, 5.55, 0, GOLD, 16), la([[0, 5.6], [.2, 5.6], [.24, 5.68], [.12, 5.75], [0, 5.75]], 0, 0, 0, NAVY, 14),
    la([[0, 6.38], [.42, 6.38], [.46, 6.46], [.2, 6.7], [.06, 6.82], [.08, 6.95], [0, 6.98]], 0, 0, 0, NAVY, 16)];
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; pole.push(cy(.025, .025, .66, Math.cos(a) * .3, 6.06, Math.sin(a) * .3, NAVY, 6)); }
  for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; pole.push(cy(.022, .022, 3.8, Math.cos(a) * .115, 2.6, Math.sin(a) * .115, 0x3a4a64, 5)); }   // flutes
  const glass = [la([[0, 5.72], [.2, 5.74], [.3, 6.0], [.3, 6.34], [.24, 6.4], [0, 6.4]], 0, 0, 0, 0xffffff, 16)];
  // wall lantern (bracket on a facade, faces +z): back plate, scroll arm, lantern
  const wall = [rb(.18, .4, .05, .02, 0, 0, .025, NAVY), rb(.05, .05, .42, .02, 0, .1, .22, NAVY), la([[0, .2], [.16, .2], [.2, .25], [.08, .36], [0, .38]], 0, 0, .44, NAVY, 12),
    cy(.14, .1, .06, 0, -.22, .44, NAVY, 12)];
  const wallGlass = [la([[0, -.2], [.12, -.19], [.15, 0], [.15, .16], [.12, .2], [0, .2]], 0, 0, .44, 0xffffff, 12)];
  // planter box (1.6 x .7 x .6 stucco with a terracotta band) + pot (terracotta)
  const planter = [rb(1.6, .62, .7, .06, 0, .31, 0, CREAM), rb(1.64, .08, .74, .03, 0, .6, 0, TERRA), rb(1.5, .05, .6, .02, 0, .58, 0, 0x5a4232)];
  const pot = [la([[0, 0], [.2, 0], [.26, .06], [.3, .42], [.34, .46], [.3, .5], [0, .48]], 0, 0, 0, TERRA, 18)];
  return { bench: merge(bench), bin: merge(bin), pole: merge(pole), glass: merge(glass), wall: merge(wall), wallGlass: merge(wallGlass), planter: merge(planter), pot: merge(pot) };
}
