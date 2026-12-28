// _dress.js  (interiors + trees pass 2026-12-28, environment artist): a set-dresser kit for the interiors in the
// "high-end animated feature" style of design/brief.md section 13. Every piece is built in code from bevelled /
// rounded primitives with vertex colours, then merged into a handful of shared materials (one draw per material):
//   paint (matte), satin (lacquer / leather / fabric sheen), metal (brushed brass / steel, painted), glass,
//   glow (warm practicals: cove strips, shades, sconces), teal (club accent light), plus two canvas atlases:
//   art (rugs, paintings, book spines: lit by the room) and lit (signage, emissive).
// Rooms call makeKit() once, build furniture with the helpers, then kit.flush(). Nothing here has a trigger or a
// collider: rooms keep their own (furniture is placed on the existing footprints).
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PAL = {   // brief section 13 palette + interior finishes
  walnut: 0x7a4f35, walnutD: 0x5a3826, oak: 0xc49a6c, oakL: 0xdcb98c, cream: 0xf1e4cb, chalk: 0xf4efe6, sand: 0xe9cfa3,
  terracotta: 0xd9835f, ochre: 0xe5b25d, blush: 0xe7bfae, butter: 0xf0d791, sage: 0xb4c7b2, sageD: 0x7f9a86, rust: 0xc97f63,
  powder: 0xa9bfd0, stone: 0xd8c8ae, slate: 0x62778c, clay: 0xc4906f, navy: 0x34445c, navyD: 0x1b2540, bronze: 0xb59f7a,
  teal: 0x17c3b2, tealD: 0x0f7f76, gold: 0xffc857, coral: 0xff5d5d, brass: 0xd6b06a, steel: 0xc9d0d8, charcoal: 0x3a3f4a,
  cognac: 0xa8603a, leaf: 0x6f9a58, leafD: 0x4a7445, leafL: 0x9cc07a, pot: 0xe8dccb, ink: 0x2a3142,
};
const rng = seed => { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };

export function makeKit(THREE, group, o = {}) {
  const disp = new Set(); const T = x => (x && disp.add(x), x);
  const R = rng(o.seed || 7);
  const env = o.envMap || null;
  const std = (p, envI = .5) => { const m = T(new THREE.MeshStandardMaterial(p)); if (env) { m.envMap = env; m.envMapIntensity = envI; } return m; };
  const M = {
    paint: std({ color: 0xffffff, vertexColors: true, roughness: .82 }, .25),
    satin: std({ color: 0xffffff, vertexColors: true, roughness: .42 }, .55),
    metal: std({ color: 0xffffff, vertexColors: true, roughness: .32, metalness: .65 }, .9),
    glass: std({ color: 0xcfe0e4, roughness: .05, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }, .8),
    glow: T(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: o.warm || 0xffcf94, emissiveIntensity: o.glowI || 2.6 })),
    teal: T(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: PAL.teal, emissiveIntensity: 1.9 })),
    shade: std({ color: 0xfff3df, roughness: .7, emissive: 0xffc98f, emissiveIntensity: 1.6, side: THREE.DoubleSide }),   // lit fabric / opal shades
  };
  M.glass.userData.noCast = M.glow.userData.noCast = M.teal.userData.noCast = M.shade.userData.noCast = true;
  M.glass.userData.noAO = true;

  /* ---- atlases: art (diffuse, lit by the room) + lit (emissive signage) ---- */
  const atl = (size, emissive) => {
    const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
    g.fillStyle = emissive ? '#000' : '#888'; g.fillRect(0, 0, size, size);
    const t = T(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = emissive ? T(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.1, roughness: .5 }))
      : std({ map: t, roughness: .8 }, .2);
    if (!emissive) m.userData.toon = { painted: 1 };   // canvases are already painted: keep their colours (toonify skips flagged materials)
    let x = 0, y = 0, row = 0;
    return { c, g, t, m, size,
      cell(w, h, draw) { if (x + w > size) { x = 0; y += row + 4; row = 0; } if (y + h > size) { console.warn('[dress] atlas full'); return { u0: 0, v0: 0, u1: .01, v1: .01 }; }
        g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(g, w, h); g.restore();
        const r = { u0: x / size, v0: 1 - (y + h) / size, u1: (x + w) / size, v1: 1 - y / size }; x += w + 4; row = Math.max(row, h); t.needsUpdate = true; return r; } };
  };
  let ART = null, LIT = null;
  const art = () => ART || (ART = atl(o.artSize || 2048, false));
  const lit = () => LIT || (LIT = atl(o.litSize || 1024, true));

  /* ---- batching ---- */
  const batches = new Map();
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const M4 = (x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), typeof s === 'number' ? V3(s, s, s) : V3(s[0], s[1], s[2]));
  const _c = new THREE.Color();
  function norm(g, col) {
    if (!g.index) { const n = g.attributes.position.count, idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.color || col !== undefined) {
      _c.set(col ?? 0xffffff);
      const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    g.morphAttributes = {}; g.clearGroups(); return g;
  }
  const put = (geo, mat, m, col) => { const g = norm(geo, col); if (m) g.applyMatrix4(m); if (!batches.has(mat)) batches.set(mat, []); batches.get(mat).push(g); return g; };
  const rboxG = (w, h, d, r = .03, seg = 2) => { const rr = Math.max(.002, Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001)); return new RoundedBoxGeometry(w, h, d, seg, rr); };
  const uvRect = (geo, r) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, r.u0 + uv.getX(i) * (r.u1 - r.u0), r.v0 + uv.getY(i) * (r.v1 - r.v0)); return geo; };

  // placer: every helper works in a local frame (furniture faces +z, base at y = 0) that is pushed with at()
  function placer(P) {
    const W = m => P ? P.clone().multiply(m) : m;
    const p = {
      mat: P, W,
      at(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) { return placer(W(M4(x, y, z, ry, rx, rz, s))); },
      geo(g, mat, col, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) { return put(g, mat, W(M4(x, y, z, ry, rx, rz, s)), col); },
      box(mat, col, w, h, d, x, y, z, r = 0, ry = 0, rx = 0, rz = 0) { return put(r ? rboxG(w, h, d, r) : new THREE.BoxGeometry(w, h, d), mat, W(M4(x, y, z, ry, rx, rz)), col); },
      cyl(mat, col, rt, rb, h, x, y, z, seg = 20, rx = 0, rz = 0, open = false) { return put(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), mat, W(M4(x, y, z, 0, rx, rz)), col); },
      sph(mat, col, r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 14) { return put(new THREE.SphereGeometry(r, seg, Math.max(6, seg * .7 | 0)), mat, W(M4(x, y, z, 0, 0, 0, [sx, sy, sz])), col); },
      lathe(mat, col, pts, x, y, z, seg = 24, s = 1) { return put(new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), seg), mat, W(M4(x, y, z, 0, 0, 0, s)), col); },
      torus(mat, col, r, t, x, y, z, rx = 0, ry = 0, arc = Math.PI * 2) { return put(new THREE.TorusGeometry(r, t, 8, 24, arc), mat, W(M4(x, y, z, ry, rx)), col); },
      // plane mapped to an atlas rect, facing +z
      quad(mat, rect, w, h, x, y, z, ry = 0, rx = 0) { return put(uvRect(new THREE.PlaneGeometry(w, h), rect), mat, W(M4(x, y, z, ry, rx)), 0xffffff); },
    };
    return p;
  }
  const root = placer(null);

  function flush() {
    const out = [];
    for (const [mat, list] of batches) {
      if (!list.length) continue;
      const g = mergeGeometries(list, false); list.forEach(x => x.dispose()); if (!g) continue; T(g);
      const me = new THREE.Mesh(g, mat); me.castShadow = !mat.userData.noCast; me.receiveShadow = true; me.name = 'dress';
      if (mat.transparent) { me.userData.noAO = true; me.renderOrder = 2; }
      group.add(me); out.push(me);
    }
    batches.clear(); return out;
  }
  return { M, PAL, R, root, at: (...a) => root.at(...a), put, rboxG, uvRect, M4, V3, art, lit, flush, T, track: T,
    dispose() { disp.forEach(x => x && x.dispose && x.dispose()); disp.clear(); } };
}

/* =========================================================================================== painters (canvas) */
export function paintRug(g, w, h, o = {}) {
  const c = o.colors || ['#2e3d57', '#f1e4cb', '#17c3b2', '#c97f63'];
  g.fillStyle = c[0]; g.fillRect(0, 0, w, h);
  const b = Math.min(w, h) * .07;
  if (o.runner) {
    g.fillStyle = c[1]; g.fillRect(b * .6, 0, b * .35, h); g.fillRect(w - b * .95, 0, b * .35, h);
    g.fillStyle = c[2]; g.fillRect(b * 1.25, 0, b * .12, h); g.fillRect(w - b * 1.37, 0, b * .12, h);
    g.globalAlpha = .5; g.strokeStyle = c[3]; g.lineWidth = b * .1; const sx = (w - b * 3.4) / 2, s = h / 4;
    for (let y = -2 * s; y < h + s; y += 2 * s) { g.beginPath(); g.moveTo(w / 2, y); g.lineTo(w / 2 + sx, y + s); g.lineTo(w / 2, y + 2 * s); g.lineTo(w / 2 - sx, y + s); g.closePath(); g.stroke(); }
    g.globalAlpha = 1; return;
  }
  g.strokeStyle = c[1]; g.lineWidth = b * .35; g.strokeRect(b * .6, b * .6, w - b * 1.2, h - b * 1.2);
  g.strokeStyle = c[2]; g.lineWidth = b * .12; g.strokeRect(b * 1.25, b * 1.25, w - b * 2.5, h - b * 2.5);
  if (o.style === 'field') {   // soft painted field with a centre medallion
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * .55); gr.addColorStop(0, 'rgba(255,255,255,.10)'); gr.addColorStop(1, 'rgba(0,0,0,.08)'); g.fillStyle = gr; g.fillRect(b * 1.4, b * 1.4, w - b * 2.8, h - b * 2.8);
    g.strokeStyle = c[1]; g.lineWidth = b * .14; g.beginPath(); g.ellipse(w / 2, h / 2, w * .2, h * .2, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = c[3]; g.beginPath(); g.ellipse(w / 2, h / 2, w * .07, h * .07, 0, 0, Math.PI * 2); g.fill();
  } else {   // geometric lattice
    g.globalAlpha = .55; g.strokeStyle = c[1]; g.lineWidth = b * .08; const s = b * 1.6;
    for (let x = b * 1.6; x < w - b * 1.6; x += s) for (let y = b * 1.6; y < h - b * 1.6; y += s) { g.beginPath(); g.moveTo(x + s / 2, y); g.lineTo(x + s, y + s / 2); g.lineTo(x + s / 2, y + s); g.lineTo(x, y + s / 2); g.closePath(); g.stroke(); }
    g.globalAlpha = 1;
  }
  // soft fabric pile
  g.globalAlpha = .05; for (let i = 0; i < 900; i++) { g.fillStyle = i % 2 ? '#fff' : '#000'; g.fillRect((i * 97.13) % w, (i * 57.7) % h, 3, 3); } g.globalAlpha = 1;
}
export function paintArt(g, w, h, seed = 1, pal) {
  const r = rng(seed * 7919 + 3), P = pal || ['#f1e4cb', '#d9835f', '#e5b25d', '#34445c', '#17c3b2', '#b4c7b2', '#a9bfd0', '#c97f63'];
  const pick = () => P[(r() * P.length) | 0];
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, P[0]); bg.addColorStop(1, '#e9cfa3'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const kind = seed % 3;
  if (kind === 0) {   // layered hills + sun (painted landscape)
    g.fillStyle = P[2]; g.beginPath(); g.arc(w * (.3 + r() * .4), h * .32, w * .12, 0, 7); g.fill();
    for (let k = 0; k < 4; k++) { g.fillStyle = [P[6], P[5], P[1], P[3]][k]; g.beginPath(); g.moveTo(0, h); let y0 = h * (.45 + k * .12);
      for (let x = 0; x <= w; x += w / 8) g.quadraticCurveTo(x - w / 16, y0 - h * .08 * (r() + .3), x, y0 + (r() - .5) * h * .05); g.lineTo(w, h); g.fill(); }
  } else if (kind === 1) {   // mid-century shapes
    for (let i = 0; i < 7; i++) { g.fillStyle = pick(); g.globalAlpha = .85; const x = r() * w, y = r() * h, s = (.12 + r() * .25) * w;
      if (i % 3 === 0) { g.beginPath(); g.arc(x, y, s / 2, 0, 7); g.fill(); } else if (i % 3 === 1) g.fillRect(x - s / 2, y - s / 4, s, s / 2); else { g.beginPath(); g.moveTo(x, y - s / 2); g.lineTo(x + s / 2, y + s / 2); g.lineTo(x - s / 2, y + s / 2); g.fill(); } }
    g.globalAlpha = 1; g.strokeStyle = P[3]; g.lineWidth = w * .012; g.beginPath(); g.moveTo(w * .1, h * .8); g.bezierCurveTo(w * .4, h * .2, w * .6, h * .9, w * .9, h * .3); g.stroke();
  } else {   // stadium at dusk: bowl arc, floodlights, pitch stripe
    const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#34445c'); s.addColorStop(.6, '#d9835f'); s.addColorStop(1, '#e5b25d'); g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b2540'; g.beginPath(); g.ellipse(w / 2, h * .82, w * .48, h * .3, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#4d8a4f'; g.beginPath(); g.ellipse(w / 2, h * .86, w * .32, h * .08, 0, 0, 7); g.fill();
    for (const fx of [.12, .88]) { g.fillStyle = '#1b2540'; g.fillRect(w * fx - 2, h * .25, 4, h * .45); g.fillStyle = '#fff3c8'; g.fillRect(w * fx - 10, h * .22, 20, 8); }
  }
  // brush texture
  g.globalAlpha = .06; for (let i = 0; i < 260; i++) { g.strokeStyle = i % 2 ? '#fff' : '#000'; g.lineWidth = 2 + r() * 4; const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - .5) * 40, y + (r() - .5) * 12); g.stroke(); } g.globalAlpha = 1;
}
export function paintSign(g, w, h, text, o = {}) {
  g.fillStyle = o.bg || '#101826'; g.fillRect(0, 0, w, h);
  if (o.bar !== false) { g.fillStyle = o.accent || '#17c3b2'; g.fillRect(0, h - h * .1, w, h * .1); }
  g.fillStyle = o.fg || '#f4efe6'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = h * (o.size || .48); g.font = `${o.weight || 700} ${fs}px ${o.font || 'Barlow, sans-serif'}`;
  while (g.measureText(text).width > w * .9 && fs > 6) { fs *= .92; g.font = `${o.weight || 700} ${fs}px ${o.font || 'Barlow, sans-serif'}`; }
  if (o.track) g.letterSpacing = o.track;
  g.fillText(text, w / 2, h * (o.bar === false ? .52 : .46));
}
export function paintSpines(g, w, h, seed = 3) {
  const r = rng(seed), cols = ['#7a3b2e', '#34445c', '#4a6b5a', '#c4906f', '#2f3442', '#b5584a', '#e9cfa3', '#1f5c58', '#6b5a7a', '#5a3826', '#d9b25d', '#a9bfd0'];
  let x = 0; while (x < w) { const bw = 10 + r() * 14; g.fillStyle = cols[(r() * cols.length) | 0]; g.fillRect(x, 0, bw, h); g.fillStyle = 'rgba(255,225,160,.6)'; g.fillRect(x + 2, h * (.15 + r() * .1), bw - 4, 3); g.fillRect(x + 2, h * .85, bw - 4, 2); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + bw - 2, 0, 2, h); x += bw; }
}

/* =========================================================================================== furniture */
// All builders: p = placer (local frame faces +z, base y = 0). Sizes in game units (1 m ~ 1.35 u).
export function sofa(k, p, o = {}) {
  const { M } = k, L = o.len || 2.6, D = o.depth || 1.05, SH = o.seatH || .6, c = o.color ?? PAL.navy, frame = o.frame ?? c, leg = o.leg ?? PAL.brass, n = o.cushions || 3;
  const armW = o.armW ?? .2, backH = o.backH ?? 1.05, arms = o.arms !== false;
  const inner = L - (arms ? armW * 2 : 0);
  p.box(M.satin, frame, L, SH - .26, D, 0, .16 + (SH - .26) / 2, 0, .06);                         // plinth / base
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl(M.metal, leg, .028, .02, .16, sx * (L / 2 - .12), .08, sz * (D / 2 - .1), 10);
  for (let i = 0; i < n; i++) { const w = inner / n; p.box(M.satin, c, w - .02, .2, D - .3, -inner / 2 + w * (i + .5), SH - .08, .1, .07); }   // seat cushions
  p.box(M.satin, frame, L, backH - SH + .2, .22, 0, SH - .1 + (backH - SH + .2) / 2, -D / 2 + .11, .07);     // back frame
  for (let i = 0; i < n; i++) { const w = inner / n; p.box(M.satin, c, w - .03, backH - SH - .02, .2, -inner / 2 + w * (i + .5), SH + (backH - SH) / 2 + .02, -D / 2 + .3, .08, 0, -.12); }
  if (arms) for (const s of [-1, 1]) { p.box(M.satin, frame, armW, SH + .12, D, s * (L / 2 - armW / 2), .16 + (SH + .12 - .16) / 2 + .08, 0, .08); }
  const pc = o.pillows || [PAL.cream, PAL.ochre];
  pc.forEach((col, i) => { const s = i % 2 ? 1 : -1, x = s * (inner / 2 - .3 - (i >> 1) * .38); p.box(M.paint, col, .4, .4, .14, x, SH + .25, -D / 2 + .44, .07, s * .15, -.2); });
}
export function armchair(k, p, o = {}) { sofa(k, p, Object.assign({ len: 1.15, depth: 1.0, cushions: 1, pillows: [o.pillow ?? PAL.cream], armW: .2 }, o)); }
export function chair(k, p, o = {}) {   // dining / meeting chair: upholstered shell on tapered legs
  const { M } = k, SH = o.seatH || .62, c = o.color ?? PAL.cognac, leg = o.leg ?? PAL.walnutD, W = o.w || .62, D = o.d || .6;
  p.box(M.satin, c, W, .12, D, 0, SH - .06, 0, .05);
  p.box(M.satin, c, W - .04, .55, .1, 0, SH + .3, -D / 2 + .06, .05, 0, -.14);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl(o.metalLeg ? M.metal : M.satin, leg, .025, .018, SH - .1, sx * (W / 2 - .07), (SH - .1) / 2, sz * (D / 2 - .07), 8, sz * .06, -sx * .06);
}
export function stool(k, p, o = {}) {
  const { M } = k, SH = o.seatH || 1.0, c = o.color ?? PAL.cognac;
  p.cyl(M.satin, c, .24, .22, .1, 0, SH - .05, 0, 22); p.cyl(M.metal, o.leg ?? PAL.brass, .035, .035, SH - .1, 0, (SH - .1) / 2, 0, 10);
  p.cyl(M.metal, o.leg ?? PAL.brass, .22, .25, .03, 0, .015, 0, 22); p.torus(M.metal, o.leg ?? PAL.brass, .17, .014, 0, SH * .38, 0, Math.PI / 2);
}
export function coffeeTable(k, p, o = {}) {
  const { M } = k, w = o.w || 1.5, d = o.d || .85, h = o.h || .48;
  p.box(M.satin, o.top ?? PAL.stone, w, .07, d, 0, h - .035, 0, .03);
  p.box(M.satin, o.base ?? PAL.walnut, w - .3, h - .07, d - .3, 0, (h - .07) / 2, 0, .04);
  p.box(M.metal, PAL.brass, w - .28, .02, d - .28, 0, h - .08, 0, .005);
  if (o.decor !== false) {   // books stack + bowl
    [PAL.navy, PAL.terracotta, PAL.cream].forEach((c, i) => p.box(M.paint, c, .36 - i * .03, .045, .26 - i * .02, -w * .22, h + .025 + i * .047, 0, .006, .2 * i));
    p.lathe(M.satin, PAL.sage, [[0, 0], [.06, 0], [.16, .06], [.18, .1], [.17, .1], [.05, .02], [0, .02]], w * .2, h, 0, 24);
  }
}
export function sideTable(k, p, o = {}) {
  const { M } = k, h = o.h || .62, r = o.r || .26;
  p.cyl(M.satin, o.top ?? PAL.walnut, r, r, .05, 0, h - .025, 0, 28); p.cyl(M.metal, PAL.brass, .03, .03, h - .05, 0, (h - .05) / 2, 0, 10); p.cyl(M.metal, PAL.brass, r * .7, r * .75, .03, 0, .015, 0, 24);
}
// executive desk: bevelled top with a leather inlay, two pedestals with drawer reveals + brass pulls, modesty panel,
// a warm LED strip under the top lip
export function execDesk(k, p, o = {}) {
  const { M } = k, w = o.w || 2.8, d = o.d || 1.3, h = o.h || 1.075, wood = o.wood ?? PAL.walnut;
  p.box(M.satin, wood, w, .08, d, 0, h - .04, 0, .035);
  p.box(M.satin, o.inlay ?? PAL.navyD, w * .42, .008, d * .5, -w * .1, h + .002, d * .05, .003);
  const pw = .62;
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - pw / 2 - .04);
    p.box(M.satin, wood, pw, h - .1, d - .12, x, (h - .1) / 2 + .02, 0, .03);
    for (let i = 0; i < 3; i++) { const y = .17 + i * .29; p.box(M.satin, o.drawer ?? PAL.walnutD, pw - .06, .25, .02, x, y + .12, d / 2 - .05, .01); p.box(M.metal, PAL.brass, .18, .025, .03, x, y + .19, d / 2 - .025, .008); }
    p.box(M.paint, PAL.ink, pw - .02, .04, d - .16, x, .02, 0, .01);   // shadow plinth
  }
  p.box(M.satin, wood, w - pw * 2 - .1, .55, .05, 0, h - .1 - .3, -d / 2 + .14, .015);   // modesty panel
  p.box(M.glow, 0, w - .2, .012, .02, 0, h - .085, d / 2 - .06);                         // under-lip warm strip (faces the visitor)
}
export function credenza(k, p, o = {}) {
  const { M } = k, w = o.w || 3.6, d = o.d || .6, h = o.h || .78, wood = o.wood ?? PAL.walnut, n = o.doors || 4;
  p.box(M.satin, wood, w, h - .1, d, 0, .1 + (h - .1) / 2, 0, .025);
  p.box(M.satin, o.top ?? PAL.stone, w + .04, .04, d + .03, 0, h + .02, 0, .012);
  for (let i = 0; i < n; i++) { const x = -w / 2 + (i + .5) * w / n; for (let f = 0; f < 6; f++) p.box(M.satin, o.flute ?? PAL.walnutD, .05, h - .26, .02, x - w / n * .36 + f * w / n * .144, .1 + (h - .1) / 2, d / 2 + .005, .012); }
  for (const s of [-1, 1]) for (const z of [-1, 1]) p.cyl(M.metal, PAL.brass, .025, .02, .1, s * (w / 2 - .1), .05, z * (d / 2 - .08), 8);
}
// open shelving with lit shelves: frame, shelves, warm strip under each shelf, books (atlas) and objects
export function shelving(k, p, o = {}) {
  const { M } = k, w = o.w || 1.9, h = o.h || 2.7, d = o.d || .5, rows = o.rows || 4, wood = o.wood ?? PAL.walnut, R = k.R;
  p.box(M.paint, o.back ?? PAL.navy, w, h, .04, 0, h / 2, -d / 2 + .02);
  for (const s of [-1, 1]) p.box(M.satin, wood, .06, h, d, s * (w / 2 - .03), h / 2, 0, .015);
  p.box(M.satin, wood, w, .08, d, 0, h - .04, 0, .02); p.box(M.satin, wood, w, .12, d, 0, .06, 0, .02);
  const spines = o.spines || k.art().cell(256, 96, (g, W, H) => paintSpines(g, W, H, 5));
  const gap = (h - .2) / rows;
  for (let r = 0; r < rows; r++) {
    const y = .12 + r * gap;
    if (r) p.box(M.satin, wood, w - .1, .045, d - .03, 0, y, 0, .01);
    p.box(M.glow, 0, w - .14, .01, .02, 0, y + gap - .06, d / 2 - .07);   // strip under the shelf above
    // books: 1-2 runs of spines per shelf (atlas quads on a dark block), plus an object
    let x = -w / 2 + .1; const top = y + .025;
    while (x < w / 2 - .25) {
      if (R() < .3) { // object: vase / sphere / bookends
        const c = [PAL.terracotta, PAL.cream, PAL.sage, PAL.ochre, PAL.brass][(R() * 5) | 0];
        if (R() < .5) p.lathe(M.satin, c, [[0, 0], [.06, 0], [.09, .08], [.07, .2], [.035, .26], [.045, .3], [0, .3]], x + .1, top, 0, 18);
        else p.sph(M.satin, c, .08, x + .1, top + .08, 0);
        x += .24; continue;
      }
      const run = .3 + R() * .35, bh = gap * (.55 + R() * .2);
      p.box(M.paint, PAL.ink, run, bh, d * .62, x + run / 2, top + bh / 2, -.02);
      const u0 = R() * .5, rr = { u0: spines.u0 + (spines.u1 - spines.u0) * u0, v0: spines.v0, u1: spines.u0 + (spines.u1 - spines.u0) * Math.min(1, u0 + run / 1.2), v1: spines.v1 };
      p.quad(k.art().m, rr, run, bh, x + run / 2, top + bh / 2, -.02 + d * .31 + .002);
      x += run + .06;
    }
  }
}
export function plant(k, p, o = {}) {   // cartoon potted plant: rounded pot + clustered leaf blobs or long leaves
  const { M } = k, R = k.R, h = o.h || 1.8, kind = o.kind || 'fig', pc = o.pot ?? PAL.pot, s = o.s || 1;
  const pr = .28 * s, ph = .5 * s;
  p.lathe(M.satin, pc, [[0, 0], [pr * .78, 0], [pr * .95, ph * .15], [pr, ph * .9], [pr * 1.06, ph], [pr * .9, ph], [0, ph * .96]], 0, 0, 0, 28);
  p.cyl(M.paint, 0x5a4232, pr * .88, pr * .88, .02, 0, ph * .93, 0, 20);
  const greens = [PAL.leafD, PAL.leaf, PAL.leafL, 0x5f8a4e, 0x86b06a];
  if (kind === 'fig') {     // fiddle-leaf style: stem + layered big leaves
    p.cyl(M.paint, 0x6b4a32, .025 * s, .035 * s, h - ph, 0, ph + (h - ph) / 2, 0, 8);
    const n = 18;
    for (let i = 0; i < n; i++) { const t = i / n, a = i * 2.4, y = ph + (h - ph) * (.3 + .7 * t), rr = (.06 + .12 * (1 - t)) * s;
      const q = p.at(Math.sin(a) * rr, y, Math.cos(a) * rr, a, -.35 - .4 * (1 - t));     // leaf on a short petiole, tilted out and down
      q.sph(M.satin, greens[(R() * 5) | 0], .16 * s, 0, 0, .14 * s, .75, .16, 1.25, 10); }
  } else if (kind === 'palm') { // arching fronds
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28 + R() * .3, L = (.55 + R() * .3) * s * h * .5;
      for (let j = 0; j < 6; j++) { const t = (j + .5) / 6, r = t * L, y = ph + .15 + Math.sin(t * 2.2) * L * .6 - t * t * L * .25;
        const q = p.at(Math.sin(a) * r, y, Math.cos(a) * r, a, .3 - t * 1.1);
        q.sph(M.satin, greens[(i + j) % 5], .11 * s * (1.1 - t * .5), 0, 0, 0, 1.6, .14, .7, 8); } }
  } else if (kind === 'snake') { // upright blades
    for (let i = 0; i < 11; i++) { const a = R() * 6.28, r = R() * pr * .6, hh = (.45 + R() * .5) * h * .6; p.box(M.satin, greens[i % 5], .07 * s, hh, .025 * s, Math.cos(a) * r, ph + hh / 2, Math.sin(a) * r, .012, a, (R() - .5) * .25, (R() - .5) * .25); }
  } else {                   // clipped round shrub / topiary ball
    for (let i = 0; i < 7; i++) { const a = i * 2.1, r = i ? .18 * s : 0; p.sph(M.satin, greens[i % 5], .3 * s, Math.cos(a) * r, ph + .32 * s + (i ? .06 : .14) * s, Math.sin(a) * r, 1, .9, 1, 14); }
  }
}
export function rug(k, p, w, d, o = {}) {
  const res = o.res || 512;
  if (d / w > 2.5) {   // runner: segments share one cell with side borders only (seamless along its length)
    const n = Math.ceil(d / (w * 2.5)), sl = d / n;
    const r = k.art().cell(Math.round(res / 2), res, (g, W, H) => paintRug(g, W, H, Object.assign({}, o, { runner: true })));
    p.box(k.M.paint, o.edge ?? 0x2a2f3c, w, .02, d, 0, .01, 0, .008);
    for (let i = 0; i < n; i++) p.quad(k.art().m, r, w - .04, sl - (i === 0 || i === n - 1 ? .02 : 0), 0, .022, -d / 2 + sl * (i + .5), 0, -Math.PI / 2);
    return;
  }
  const W = w >= d ? res : Math.round(res * w / d), H = w >= d ? Math.round(res * d / w) : res;
  const r = k.art().cell(W, H, (g, W2, H2) => paintRug(g, W2, H2, o));
  p.box(k.M.paint, o.edge ?? 0x2a2f3c, w, .02, d, 0, .01, 0, .008);
  p.quad(k.art().m, r, w - .04, d - .04, 0, .022, 0, 0, -Math.PI / 2);
}
export function artwork(k, p, w, h, seed, o = {}) {   // framed painting with a brass picture light
  const r = k.art().cell(o.res || 384, Math.round((o.res || 384) * h / w), (g, W, H) => paintArt(g, W, H, seed, o.pal));
  p.box(k.M.satin, o.frame ?? PAL.walnutD, w + .12, h + .12, .05, 0, 0, .025, .015);
  p.box(k.M.paint, PAL.chalk, w + .02, h + .02, .01, 0, 0, .052);
  p.quad(k.art().m, r, w - .06, h - .06, 0, 0, .059);
  if (o.light !== false) { p.box(k.M.metal, PAL.brass, w * .5, .05, .06, 0, h / 2 + .16, .12, .02); p.box(k.M.glow, 0, w * .46, .012, .02, 0, h / 2 + .135, .14); p.cyl(k.M.metal, PAL.brass, .012, .012, .14, 0, h / 2 + .12, .06, 6, Math.PI / 2); }
}
export function pendant(k, p, o = {}) {   // canopy + cable + shade with a lit inside (style drum | globe | cone | dome)
  const { M } = k, drop = o.drop || 1.0, st = o.style || 'drum', c = o.color ?? PAL.brass, r = o.r || .3;
  p.cyl(M.metal, c, .08, .08, .03, 0, -.015, 0, 16);
  p.cyl(M.paint, 0x2a2a2a, .006, .006, drop, 0, -drop / 2, 0, 4);
  const y = -drop;
  if (st === 'globe') { p.sph(M.shade, 0xffffff, r, 0, y - r * .9, 0, 1, 1, 1, 18); p.cyl(M.metal, c, .05, .07, .06, 0, y, 0, 12); }
  else if (st === 'cone') { p.cyl(M.metal, c, .05, r, r * 1.1, 0, y - r * .55, 0, 24, 0, 0, true); p.cyl(M.glow, 0, r * .9, r * .9, .01, 0, y - r * 1.08, 0, 20); }
  else if (st === 'dome') { p.lathe(M.metal, c, [[0, 0], [.06, 0], [r * .7, -r * .25], [r, -r * .62], [r * .98, -r * .64], [0, -r * .1]], 0, y, 0, 28); p.cyl(M.glow, 0, r * .85, r * .85, .01, 0, y - r * .6, 0, 20); }
  else { p.cyl(M.shade, 0xffffff, r, r, r * .8, 0, y - r * .4, 0, 28, 0, 0, true); p.torus(M.metal, c, r, .012, 0, y, 0, Math.PI / 2); p.torus(M.metal, c, r, .012, 0, y - r * .8, 0, Math.PI / 2); p.cyl(M.glow, 0, r * .9, r * .9, .01, 0, y - r * .75, 0, 20); }
}
export function sconce(k, p, o = {}) {    // wall sconce on a wall facing +z: back plate, arm, opal glow cylinder (up/down wash)
  const { M } = k, c = o.color ?? PAL.brass;
  p.box(M.metal, c, .12, .32, .03, 0, 0, .015, .01);
  p.box(M.metal, c, .04, .04, .14, 0, 0, .09, .01);
  p.cyl(M.shade, 0xffffff, .09, .09, .3, 0, 0, .17, 18);
  p.torus(M.metal, c, .092, .01, 0, .15, .17, Math.PI / 2); p.torus(M.metal, c, .092, .01, 0, -.15, .17, Math.PI / 2);
}
export function cove(k, p, len, o = {}) { p.box(o.teal ? k.M.teal : k.M.glow, 0, o.axis === 'z' ? .03 : len, .02, o.axis === 'z' ? len : .03, 0, 0, 0); }
// counter with a bevelled stone top, fluted front panels, recessed kick with a warm strip (front faces +z)
export function counter(k, p, o = {}) {
  const { M } = k, w = o.w || 3, d = o.d || .7, h = o.h || 1.1, front = o.front ?? PAL.oak, top = o.top ?? PAL.chalk;
  p.box(M.satin, top, w + .06, .07, d + .06, 0, h - .035, 0, .025);
  p.box(M.satin, front, w, h - .2, d, 0, .12 + (h - .2) / 2, 0, .02);
  const n = Math.max(4, Math.round(w / .12));
  for (let i = 0; i < n; i++) p.cyl(M.satin, o.flute ?? front, .035, .035, h - .28, -w / 2 + (i + .5) * w / n, .12 + (h - .28) / 2 + .02, d / 2 + .005, 8);
  p.box(M.paint, PAL.ink, w - .08, .12, d - .1, 0, .06, -.04, .01);
  p.box(M.glow, 0, w - .12, .015, .02, 0, .125, d / 2 - .06);
  if (o.rail !== false) p.cyl(M.metal, PAL.brass, .025, .025, w - .1, 0, .3, d / 2 + .1, 10, 0, Math.PI / 2);
}
// wall panelling: vertical fluted boards with shadow gaps + a lit cap, on a wall facing +z, centred at x 0
export function panelWall(k, p, w, h, o = {}) {
  const { M } = k, n = Math.max(3, Math.round(w / (o.board || .3))), c = o.color ?? PAL.walnut;
  p.box(M.paint, o.gap ?? PAL.walnutD, w, h, .02, 0, h / 2, .01);
  for (let i = 0; i < n; i++) p.box(M.satin, c, w / n - .025, h - .04, .045, -w / 2 + (i + .5) * w / n, h / 2, .04, .018);
  if (o.cap !== false) { p.box(M.satin, c, w + .04, .06, .12, 0, h + .03, .06, .02); p.box(M.glow, 0, w - .06, .012, .02, 0, h - .02, .1); }
}
// framed name plate / sign on a wall facing +z (lit atlas)
export function plate(k, p, w, h, text, o = {}) {
  const r = k.lit().cell(o.res || Math.round(256 * w / h), o.resH || 64, (g, W, H) => paintSign(g, W, H, text, o));
  if (o.frame !== false) p.box(k.M.metal, o.frameColor ?? PAL.brass, w + .04, h + .04, .02, 0, 0, .01, .006);
  p.quad(k.lit().m, r, w, h, 0, 0, .022);
}
