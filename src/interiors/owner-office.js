// Owner's office (owner: game-interior-owner-office). Brief section 11 + section 12 (photoreal override).
// An executive box hung over the south gate at the halfway line, y = 18, with a floor-to-ceiling glass wall facing
// north over the pitch. Entry from the corridor door in the south wall; the desk faces the door with the window behind.
// West: lounge (sofa, two arm chairs, coffee table, wall display with the live season board).
// East: backlit walnut trophy cabinet (one cup per completed season, read from the save) and a worn bookshelf.
// Scanned furniture: assets/models (Poly Haven, CC0). Procedural: office chair, trophies, monitor, memorabilia, shell.
// Lighting: RectAreaLight ceiling slots (High+) or points (Low/Medium), a shadowed key spot over the desk (High+),
// desk lamp, trophy spot, per-material interior PMREM env map rebuilt per time of day, contact-shadow and edge-AO
// decals (baked look on every tier; GTAO adds to it on High+).
// Triggers: desk -> ctx.openPanel('finance'); trophy cabinet -> ctx.openPanel('season');
//           window -> ctx.playMatch({from:'owner-office'}) (the same call as the N key; kickoff carries from).
// Read-only: ctx.state() feeds the screens and the trophy count. Nothing here writes game state.
// Budget (High): 60K tris / 70 draws for the room; see design/interior-owner-office-notes.md for measurements.

const SC = 1.35;                       // metres -> game units (person 2.4 u ~ 1.78 m)
const W = 14, D = 9, H = 4;            // interior size in game units
const ORIGIN = [0, 18, 46];            // floor centre (world). Glass wall at z = 41.5, south touchline at z = 23
const SEASON = 20;
import * as DR from './_dress.js';   // interiors pass 2026-12-28: code-built stylized furniture + set dressing (brief section 13)
const money = n => { const a = Math.abs(n), s = n < 0 ? '-$' : '$'; return a >= 1e6 ? s + (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? s + Math.round(a / 1e3) + 'K' : s + Math.round(a); };
const num = n => Math.round(n).toLocaleString('en-US');

// per-tier triangle ratios for the scanned models (1 = original). High fits the 60K room budget.
const LOD = {
  low: { desk_lamp_arm_01: .14, CoffeeTable_01: .25, modern_arm_chair_01: .3, wooden_bookshelf_worn: .3, potted_plant_01: .3, potted_plant_04: .2, modern_ceiling_lamp_01: .35, metal_office_desk: .6, Sofa_01: .7 },
  high: { desk_lamp_arm_01: .22, CoffeeTable_01: .38, modern_arm_chair_01: .35, wooden_bookshelf_worn: .4, potted_plant_01: .3, potted_plant_04: .3, modern_ceiling_lamp_01: .35, metal_office_desk: .7, Sofa_01: .8 },
};
LOD.medium = LOD.high; LOD.cinematic = {};

// practicals per time of day: [ceiling slots, desk lamp, pendants, trophy light, env window radiance, env interior]
const TOD_LIGHT = {
  day: { slots: .55, lamp: .35, pend: .5, trophy: .8, envWin: 3.2, envIn: .7, winCol: 0xdfeaff, glassEnv: 1 },
  golden: { slots: .8, lamp: .7, pend: .8, trophy: 1, envWin: 2.2, envIn: .8, winCol: 0xffc08a, glassEnv: 1 },
  dusk: { slots: .9, lamp: 1, pend: .75, trophy: 1.1, envWin: .55, envIn: .9, winCol: 0x8c86c8, glassEnv: 1 },
  night: { slots: .8, lamp: 1, pend: .5, trophy: 1.2, envWin: .08, envIn: 1, winCol: 0x1a2440, glassEnv: 1 },
  nosun: { slots: .6, lamp: .4, pend: .55, trophy: .85, envWin: 2.4, envIn: .75, winCol: 0xe6ebf0, glassEnv: 1 },   // no direct sun: neutral sky through the glass
};

let live = null, hooked = false, keyEvery = 3, KIT = null;      // the loaded room (one at a time) for engine listeners registered once

export async function load(ctx) {
  const { THREE, assets, engine, renderer } = ctx;
  const tier = (ctx.quality && ctx.quality()) || 'high';
  const hi = tier === 'high' || tier === 'cinematic';
  const [BGU, RBG, RAL, MS] = await Promise.all([
    import('three/addons/utils/BufferGeometryUtils.js').catch(() => null),
    import('three/addons/geometries/RoundedBoxGeometry.js').catch(() => null),
    import('three/addons/lights/RectAreaLightUniformsLib.js').catch(() => null),
    import('three/addons/libs/meshopt_simplifier.module.js').catch(() => null),
  ]);
  const Simp = MS && MS.MeshoptSimplifier; if (Simp) await Simp.ready.catch(() => null);
  const RoundedBox = RBG ? RBG.RoundedBoxGeometry : null;
  const [x0, y0, z0] = ORIGIN;
  const group = new THREE.Group(); group.name = 'owner-office'; group.position.set(x0, y0, z0);
  const disp = new Set(); const T = x => (x && disp.add(x), x);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const mtx = (x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? V3(s, s, s) : V3(s[0], s[1], s[2]));
  const S0 = (() => { try { return ctx.state && ctx.state(); } catch (e) { return null; } })();

  /* ---------------- interior environment map (rebuilt per time of day) ---------------- */
  const envScene = new THREE.Scene();
  const envMats = {};
  {
    const box = (w, h, d, c, x, y, z) => { const m = new THREE.MeshBasicMaterial({ color: c, side: THREE.BackSide }); const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); envScene.add(me); return m; };
    envMats.room = box(W, H, D, 0xffffff, 0, H / 2 - 2, 0);   // camera sits 2 u above the floor
    const quad = (w, h, x, y, z, rx, ry) => { const m = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }); const me = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); me.position.set(x, y, z); me.rotation.set(rx, ry, 0); envScene.add(me); return m; };
    envMats.win = quad(W - .4, H - .2, 0, H / 2 - 2, -D / 2 + .05, 0, 0);
    envMats.slotA = quad(10, .3, 0, H - 2.05, -1.4, Math.PI / 2, 0);
    envMats.slotB = quad(10, .3, 0, H - 2.05, 2, Math.PI / 2, 0);
    envMats.floor = quad(W - .1, D - .1, 0, -1.98, 0, -Math.PI / 2, 0);
    envMats.east = quad(4, 2.4, W / 2 - .05, -.4, -.6, 0, -Math.PI / 2);   // backlit trophy wall
    envMats.west = quad(3, 1.7, -W / 2 + .05, .1, -.4, 0, Math.PI / 2);   // wall display
  }
  let envRT = null;
  const allMats = new Set();          // every interior material: receives envMap
  function buildEnv(tod) {
    const L = TOD_LIGHT[tod] || TOD_LIGHT.golden;
    const lin = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
    envMats.room.color.copy(lin(0xd8c8b2, .16 * L.envIn + L.envWin * .025));
    envMats.floor.color.copy(lin(0x6a4a32, .2 * L.envIn + L.envWin * .05));
    envMats.win.color.copy(lin(L.winCol, L.envWin));
    envMats.slotA.color.copy(lin(0xffd2a0, 4 * L.slots)); envMats.slotB.color.copy(envMats.slotA.color);
    envMats.east.color.copy(lin(0xffd9a8, .9 * L.trophy));
    envMats.west.color.copy(lin(0x5fd6cf, .35));
    try {
      const gen = new THREE.PMREMGenerator(renderer);
      const rt = gen.fromScene(envScene, .035, .1, 40);
      gen.dispose();
      const old = envRT; envRT = rt;
      allMats.forEach(m => { m.envMap = rt.texture; m.needsUpdate = true; });
      if (old) old.dispose();
    } catch (e) { console.warn('[owner-office] env', e); }
  }

  /* ---------------- materials ---------------- */
  const mats = [];
  const reg = (m, envI = 1) => { m.envMapIntensity = envI; allMats.add(m); mats.push(m); return T(m); };
  const tintWhenReady = (m, hex) => { if (m.userData.ready) m.userData.ready.then(ok => { if (ok) m.color.setHex(hex); }); return m; };
  const M = {
    wood: reg(assets.pbr('WoodFloor051', { color: 0x7a5a3e, worldUV: 2.4, macro: { scale: 6, strength: .08 } }), .9),
    marble: reg(tintWhenReady(assets.pbr('Marble012', { color: 0xe6d8c2, worldUV: 2.2, macro: { scale: 5, strength: .05 }, roughness: .18 }), 0xf1e4cf), 1.2),
    carpet: reg(tintWhenReady(assets.pbr('Carpet012', { color: 0x4b4f57, worldUV: 1.6, macro: { scale: 4, strength: .1 } }), 0x9a958c), .4),
    plaster: reg(tintWhenReady(assets.pbr('Plaster001', { color: 0xe4dacb, worldUV: 3.5, macro: { scale: 5, strength: .05 } }), 0xeee3d3), .7),
    ceil: reg(tintWhenReady(assets.pbr('Plaster001', { color: 0xf0ebe3, worldUV: 4, roughness: .95 }), 0xf6f1ea), .6),
    walnut: reg(tintWhenReady(assets.pbr('WoodFloor051', { color: 0x4a3020, worldUV: 1.1, macro: { scale: 3, strength: .07 }, roughness: .45 }), 0x6e4a33), 1),
    bronze: reg(tintWhenReady(assets.pbr('Metal032', { color: 0x7a6650, worldUV: 1, metalness: .55, roughness: .4 }), 0x9a8262), 1),   // painted bronze (was near black)
    steel: reg(tintWhenReady(assets.pbr('Metal032', { color: 0xc3cad4, worldUV: .6, metalness: 1, roughness: .3 }), 0xd9dee4), 1),
    concrete: reg(assets.pbr('Concrete034', { color: 0xb9b4aa, worldUV: 3 }), .6),
    brass: reg(new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 1, roughness: .28 })),
    gold: reg(new THREE.MeshPhysicalMaterial({ color: 0xf3c35a, metalness: 1, roughness: .16, clearcoat: .4, clearcoatRoughness: .1 }), 1.4),
    silver: reg(new THREE.MeshPhysicalMaterial({ color: 0xe2e6ea, metalness: 1, roughness: .12, clearcoat: .4 }), 1.4),
    black: reg(new THREE.MeshStandardMaterial({ color: 0x232838, roughness: .36, metalness: .15 })),   // ink navy, never black (brief 13)
    leather: reg(new THREE.MeshPhysicalMaterial({ color: 0x6e3a24, roughness: .46, sheen: .4, sheenRoughness: .6, sheenColor: new THREE.Color(0xb07a58) }), .8),   // cognac leather
    glass: reg(new THREE.MeshPhysicalMaterial({ color: 0xbfd3dc, roughness: .04, metalness: 0, transparent: true, opacity: .1, clearcoat: 1, clearcoatRoughness: .02, depthWrite: false, side: THREE.DoubleSide }), .6),
    shelfGlass: reg(new THREE.MeshPhysicalMaterial({ color: 0xd8efe8, roughness: .05, transparent: true, opacity: .28, clearcoat: 1, depthWrite: false }), 1),
    led: T(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffd2a0, emissiveIntensity: 6 })),
    ledWarm: T(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffc98f, emissiveIntensity: 3 })),
    teal: reg(new THREE.MeshStandardMaterial({ color: 0x0f3b3a, emissive: 0x17c3b2, emissiveIntensity: .9, roughness: .3 })),
    paper: reg(new THREE.MeshStandardMaterial({ color: 0xeee8dc, roughness: .9 }), .4),
  };
  M.glass.userData.noCast = M.shelfGlass.userData.noCast = M.led.userData.noCast = M.ledWarm.userData.noCast = true;
  M.wood.userData.noCast = M.marble.userData.noCast = M.carpet.userData.noCast = M.ceil.userData.noCast = true;
  // the floor and walls keep their own normal/rough maps; a little extra polish on the travertine and wood
  M.wood.userData.ready && M.wood.userData.ready.then(ok => { if (ok) { M.wood.roughness = .85; M.wood.color.setHex(0xc9b9a6); } });

  /* ---------------- geometry batching: one draw per material ---------------- */
  const batches = new Map();
  const norm = g => {
    if (!g.index) { const n = g.attributes.position.count, idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.morphAttributes = {}; g.clearGroups(); return g;
  };
  const put = (geo, mat, m) => { const g = norm(geo.clone()); g.applyMatrix4(m); if (!batches.has(mat)) batches.set(mat, []); batches.get(mat).push(g); geo.dispose(); return g; };
  const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const rbox = (w, h, d, r = .03, seg = 2) => RoundedBox ? new RoundedBox(w, h, d, seg, Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001)) : boxG(w, h, d);
  const B = (mat, w, h, d, x, y, z, ry = 0, r = 0) => put(r ? rbox(w, h, d, r) : boxG(w, h, d), mat, mtx(x, y, z, ry));
  function flush() {
    for (const [mat, list] of batches) {
      const g = BGU ? BGU.mergeGeometries(list, false) : null;
      const add = geo => { const me = new THREE.Mesh(T(geo), mat); me.castShadow = !mat.userData.noCast; me.receiveShadow = true; if (mat.transparent) me.userData.noAO = true; group.add(me); };
      if (g) { add(g); list.forEach(x => x.dispose()); } else list.forEach(add);
    }
    batches.clear();
  }

  /* ---------------- shell: floor zones, walls, ceiling, window wall, terrace ---------------- */
  const hw = W / 2, hd = D / 2;
  const ENTRY = 2.2;                                            // marble foyer from z = ENTRY to the door wall
  B(M.wood, W, .2, hd + ENTRY, 0, -.1, (-hd + ENTRY) / 2);
  B(M.marble, W, .2, hd - ENTRY, 0, -.1, (ENTRY + hd) / 2);
  B(M.brass, W, .012, .05, 0, .004, ENTRY);
  B(M.marble, W + .8, .05, .5, 0, -.02, -hd - .25);               // stone sill under the glass
  B(M.ceil, W, .2, D, 0, H + .1, 0);
  // walls (interior faces at +-hw / +-hd); south wall has the corridor door opening (x -1.1..1.1, h 3.1)
  B(M.plaster, .2, H, D, -hw - .1, H / 2, 0);
  B(M.plaster, .2, H, D, hw + .1, H / 2, 0);
  B(M.plaster, hw - 1.1, H, .2, -(hw + 1.1) / 2, H / 2, hd + .1);
  B(M.plaster, hw - 1.1, H, .2, (hw + 1.1) / 2, H / 2, hd + .1);
  B(M.plaster, 2.2, H - 3.1, .2, 0, 3.1 + (H - 3.1) / 2, hd + .1);
  // walnut wall panelling behind the trophy cabinet and the lounge display (vertical boards, shadow gaps)
  for (let i = 0; i < 9; i++) B(M.walnut, .04, 3.4, .62, hw - .02, 1.7 + .1, -3.15 + i * .63);
  for (let i = 0; i < 6; i++) B(M.walnut, .04, 3.4, .62, -hw + .02, 1.8, -2.15 + i * .63);
  // skirting + shadow-gap crown
  [[-hw + .01, 0, .02, D], [hw - .01, 0, .02, D]].forEach(([x, , w, d]) => B(M.walnut, w, .12, d, x, .06, 0));
  B(M.walnut, hw - 1.1, .12, .02, -(hw + 1.1) / 2, .06, hd - .01); B(M.walnut, hw - 1.1, .12, .02, (hw + 1.1) / 2, .06, hd - .01);
  // ceiling: recessed linear light slots + perimeter cove bulkhead
  for (const z of [-1.4, 2]) { B(M.black, 10.2, .02, .36, 0, H - .002, z); B(M.led, 10, .02, .22, 0, H - .02, z); }
  B(M.ceil, W, .3, .7, 0, H - .15, hd - .35); B(M.ceil, .7, .3, D, -hw + .35, H - .15, 0); B(M.ceil, .7, .3, D, hw - .35, H - .15, 0);
  B(M.ledWarm, W - 1.4, .02, .05, 0, H - .31, hd - .72); B(M.ledWarm, .05, .02, D - 1.4, -hw + .72, H - .31, 0); B(M.ledWarm, .05, .02, D - 1.4, hw - .72, H - .31, 0);
  // window wall: full-height glass, slim bronze mullions every 2.33 u, head and sill
  const panes = 6;
  for (let i = 0; i <= panes; i++) B(M.bronze, .07, H, .14, -hw + i * W / panes, H / 2, -hd - .05);
  B(M.bronze, W, .12, .16, 0, H - .06, -hd - .05); B(M.bronze, W, .06, .16, 0, .03, -hd - .05);
  B(M.glass, W, H - .1, .02, 0, H / 2, -hd - .05);
  // exterior terrace under the glass: stone slab, glass balustrade, steel handrail, soffit (hides the drop)
  B(M.concrete, W + 1, .35, 3, 0, -.2, -hd - 1.6);
  B(M.marble, W + .4, .04, 2.7, 0, -.01, -hd - 1.5);
  B(M.glass, W + .4, 1.4, .03, 0, .72, -hd - 2.95);
  B(M.steel, W + .4, .06, .08, 0, 1.44, -hd - 2.95);
  for (const i of [0, 6]) B(M.steel, .05, 1.4, .05, -W / 2 - .2 + i * (W + .4) / 6, .7, -hd - 2.95);   // fix loop 2 (P1-4): frameless glass, end posts only
  B(M.concrete, W + 1, .6, .3, 0, -.45, -hd - 3.05);
  // corridor door: walnut double leaf, bronze frame, steel pulls
  B(M.bronze, 2.4, .1, .26, 0, 3.15, hd + .02); B(M.bronze, .1, 3.15, .26, -1.15, 1.575, hd + .02); B(M.bronze, .1, 3.15, .26, 1.15, 1.575, hd + .02);
  B(M.walnut, 1.08, 3.08, .08, -.55, 1.54, hd + .08, 0, .01); B(M.walnut, 1.08, 3.08, .08, .55, 1.54, hd + .08, 0, .01);
  for (const s of [-1, 1]) { B(M.steel, .04, 1.1, .04, s * .12, 1.45, hd - .03); B(M.steel, .04, .04, .08, s * .12, 1.0, hd + .01); B(M.steel, .04, .04, .08, s * .12, 1.9, hd + .01); }

  /* ---------------- canvases: desk monitor, wall season board, memorabilia atlas ---------------- */
  const fontsReady = document.fonts ? Promise.race([Promise.all([document.fonts.load('600 40px Barlow'), document.fonts.load('80px Anton')]), new Promise(r => setTimeout(r, 1500))]).catch(() => null) : Promise.resolve();
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const tex = c => { const t = T(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const scrRes = tier === 'low' ? 512 : 1024;
  const deskC = cv(scrRes, scrRes * 9 / 16), wallC = cv(scrRes, scrRes * 9 / 16), memC = cv(1024, 1024);
  const deskT = tex(deskC), wallT = tex(wallC), memT = tex(memC);
  const screenMat = t => reg(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.25, roughness: .22, metalness: 0 }), .5);
  M.deskScr = screenMat(deskT); M.wallScr = screenMat(wallT);
  M.mem = reg(new THREE.MeshStandardMaterial({ map: memT, roughness: .7 }), .4);

  function panelBG(g, w, h) {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0a1622'); gr.addColorStop(1, '#0d2430'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(23,195,178,.08)'; g.lineWidth = 1; for (let x = 0; x < w; x += w / 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  }
  function drawDesk(st) {
    const g = deskC.getContext('2d'), w = deskC.width, h = deskC.height, k = w / 1024;
    panelBG(g, w, h); g.textBaseline = 'alphabetic';
    if (!st) { g.fillStyle = '#5fd6cf'; g.font = `600 ${40 * k}px Barlow, sans-serif`; g.fillText('CLUB ACCOUNTS', 48 * k, 90 * k); return; }
    g.fillStyle = '#17c3b2'; g.fillRect(48 * k, 46 * k, 8 * k, 46 * k);
    g.fillStyle = '#e8f3f2'; g.font = `700 ${38 * k}px Barlow, sans-serif`; g.fillText(String(st.name || '').toUpperCase().slice(0, 28), 70 * k, 84 * k);
    g.fillStyle = '#8fb3b6'; g.font = `600 ${26 * k}px Barlow, sans-serif`; g.fillText(`Season ${st.season} · Match ${Math.min(st.match + 1, SEASON)} of ${SEASON}`, 70 * k, 120 * k);
    g.fillStyle = '#8fb3b6'; g.font = `600 ${24 * k}px Barlow, sans-serif`; g.fillText('CASH', 48 * k, 200 * k);
    g.fillStyle = '#ffffff'; g.font = `${118 * k}px Anton, Impact, sans-serif`; g.fillText(money(st.cash), 44 * k, 320 * k);
    const p = st.cash - st.start; g.fillStyle = p >= 0 ? '#5fe0a0' : '#ff7a6e'; g.font = `700 ${30 * k}px Barlow, sans-serif`;
    g.fillText(`${p >= 0 ? '▲' : '▼'} ${money(p)} this season`, 48 * k, 368 * k);
    // record tiles
    const rec = st.rec || [0, 0, 0], lab = ['W', 'D', 'L'], col = ['#17c3b2', '#ffc857', '#ff5d5d'];
    rec.forEach((v, i) => { const x = (620 + i * 128) * k; g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x, 160 * k, 112 * k, 150 * k); g.fillStyle = col[i]; g.fillRect(x, 160 * k, 112 * k, 6 * k);
      g.fillStyle = '#ffffff'; g.font = `${76 * k}px Anton, Impact, sans-serif`; g.textAlign = 'center'; g.fillText(String(v), x + 56 * k, 262 * k); g.fillStyle = '#8fb3b6'; g.font = `700 ${22 * k}px Barlow, sans-serif`; g.fillText(lab[i], x + 56 * k, 296 * k); g.textAlign = 'left'; });
    // fan rating bar
    g.fillStyle = '#8fb3b6'; g.font = `600 ${22 * k}px Barlow, sans-serif`; g.fillText(`FAN RATING ${Math.round(st.hype)}/100`, 620 * k, 362 * k);
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(620 * k, 376 * k, 368 * k, 12 * k); g.fillStyle = '#17c3b2'; g.fillRect(620 * k, 376 * k, 368 * k * Math.max(0, Math.min(1, st.hype / 100)), 12 * k);
    // last match strip
    g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(0, 440 * k, w, 136 * k);
    g.fillStyle = '#8fb3b6'; g.font = `600 ${22 * k}px Barlow, sans-serif`; g.fillText('LAST MATCH', 48 * k, 482 * k);
    g.fillStyle = '#e8f3f2'; g.font = `700 ${34 * k}px Barlow, sans-serif`;
    const L = st.last; g.fillText(L ? `${L.gf} – ${L.ga}  v ${L.opp}` : 'Season opener to come', 48 * k, 530 * k);
    if (L) { g.fillStyle = '#8fb3b6'; g.font = `600 ${24 * k}px Barlow, sans-serif`; g.textAlign = 'right'; g.fillText(`${num(L.att)} / ${num(L.cap)} fans`, w - 48 * k, 530 * k); g.textAlign = 'left'; }
  }
  function drawWall(st) {
    const g = wallC.getContext('2d'), w = wallC.width, h = wallC.height, k = w / 1024;
    panelBG(g, w, h);
    g.fillStyle = '#17c3b2'; g.font = `700 ${26 * k}px Barlow, sans-serif`; g.fillText('SEASON BOARD', 56 * k, 76 * k);
    if (!st) return;
    g.fillStyle = '#e8f3f2'; g.font = `${64 * k}px Anton, Impact, sans-serif`; g.fillText(`SEASON ${st.season}`, 56 * k, 150 * k);
    const rec = st.rec || [0, 0, 0], played = rec[0] + rec[1] + rec[2];
    g.fillStyle = '#ffffff'; g.font = `${150 * k}px Anton, Impact, sans-serif`; g.fillText(`${rec[0]}-${rec[1]}-${rec[2]}`, 52 * k, 320 * k);
    g.fillStyle = '#8fb3b6'; g.font = `600 ${24 * k}px Barlow, sans-serif`; g.fillText('WON · DRAWN · LOST', 58 * k, 360 * k);
    // matches played: 20 pips
    for (let i = 0; i < SEASON; i++) { g.fillStyle = i < played ? '#17c3b2' : 'rgba(255,255,255,.12)'; g.fillRect((58 + i * 44) * k, 400 * k, 34 * k, 14 * k); }
    g.fillStyle = '#8fb3b6'; g.fillText(`${played} of ${SEASON} played`, 58 * k, 452 * k);
    // right column
    const rows = [['CASH', money(st.cash)], ['FANS', `${Math.round(st.hype)}/100`], ['CAPACITY', num(st.cap)], ['TEAM', String(Math.round(st.team))]];
    rows.forEach(([a, b], i) => { const y = (110 + i * 80) * k; g.textAlign = 'right'; g.fillStyle = '#8fb3b6'; g.font = `600 ${20 * k}px Barlow, sans-serif`; g.fillText(a, w - 56 * k, y); g.fillStyle = '#ffffff'; g.font = `700 ${38 * k}px Barlow, sans-serif`; g.fillText(b, w - 56 * k, y + 40 * k); g.textAlign = 'left'; });
    g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(0, 500 * k, w, 76 * k);
    const L = st.last; g.fillStyle = '#e8f3f2'; g.font = `600 ${28 * k}px Barlow, sans-serif`;
    g.fillText(L ? `Last: ${st.name} ${L.gf}–${L.ga} ${L.opp}` : `${st.name} · first home match to come`, 56 * k, 548 * k);
  }
  function drawMem(st) {
    // atlas: 2 framed shirts (left/right halves of the top 640 px), ball panel strip, plaque, book spines row
    const g = memC.getContext('2d');
    g.fillStyle = '#f3efe6'; g.fillRect(0, 0, 1024, 1024);
    const name = (st && st.name ? st.name : 'Capital City CF').toUpperCase();
    const shirt = (ox, body, trim, numCol, n, label) => {
      g.save(); g.translate(ox, 0);
      g.fillStyle = '#1c1f24'; g.fillRect(0, 0, 512, 640);                       // dark backing board
      g.fillStyle = '#26292f'; g.fillRect(24, 24, 464, 592);
      g.translate(256, 120);
      g.beginPath(); g.moveTo(-70, -60); g.quadraticCurveTo(0, -30, 70, -60); g.lineTo(190, -10); g.lineTo(160, 90); g.lineTo(120, 70); g.lineTo(120, 380); g.lineTo(-120, 380); g.lineTo(-120, 70); g.lineTo(-160, 90); g.lineTo(-190, -10); g.closePath();
      const gr = g.createLinearGradient(-150, 0, 150, 380); gr.addColorStop(0, body); gr.addColorStop(.55, body); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fill();
      g.globalAlpha = .18; g.fillStyle = '#fff'; for (let y = -40; y < 380; y += 9) g.fillRect(-120, y, 240, 2); g.globalAlpha = 1;   // fabric weave
      g.strokeStyle = trim; g.lineWidth = 12; g.beginPath(); g.moveTo(-70, -60); g.quadraticCurveTo(0, -10, 70, -60); g.stroke();
      g.lineWidth = 8; g.beginPath(); g.moveTo(190, -10); g.lineTo(160, 90); g.moveTo(-190, -10); g.lineTo(-160, 90); g.stroke();
      g.fillStyle = numCol; g.textAlign = 'center'; g.font = '160px Anton, Impact, sans-serif'; g.fillText(n, 0, 250);
      g.font = '700 30px Barlow, sans-serif'; g.fillText(label, 0, 80);
      g.restore();
      g.fillStyle = '#c9a25a'; g.fillRect(ox + 176, 560, 160, 34); g.fillStyle = '#2a2014'; g.font = '700 18px Barlow, sans-serif'; g.textAlign = 'center'; g.fillText(label === 'CAPTAIN' ? 'FIRST HOME SEASON' : 'CLUB CENTENARY KIT', ox + 256, 583); g.textAlign = 'left';
    };
    shirt(0, '#17c3b2', '#1b2540', '#1b2540', '10', 'CAPTAIN');
    shirt(512, '#1b2540', '#ffc857', '#ffc857', '7', name.slice(0, 18));
    // plaque (y 640..760): record engraving
    g.fillStyle = '#2b2118'; g.fillRect(0, 640, 512, 120); g.fillStyle = '#d7b46a'; g.fillRect(16, 656, 480, 88); g.fillStyle = '#3a2a14'; g.textAlign = 'center';
    g.font = '700 26px Barlow, sans-serif'; g.fillText(name.slice(0, 26), 256, 694); g.font = '600 22px Barlow, sans-serif';
    g.fillText(st ? `SEASON ${st.season} · W${st.rec[0]} D${st.rec[1]} L${st.rec[2]}` : 'OWNER', 256, 728); g.textAlign = 'left';
    // football panels (512..1024 x 640..1024): white leather with dark pentagons
    g.fillStyle = '#f4f2ec'; g.fillRect(512, 640, 512, 384); g.fillStyle = '#1d2230';
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { const cx = 540 + i * 90 + (j % 2) * 45, cy = 670 + j * 95; g.beginPath(); for (let a = 0; a < 5; a++) { const t = a / 5 * Math.PI * 2 - Math.PI / 2; g.lineTo(cx + Math.cos(t) * 22, cy + Math.sin(t) * 22); } g.fill(); }
    g.strokeStyle = '#2a2f3a'; g.lineWidth = 2; g.font = 'italic 600 30px Barlow, sans-serif'; g.fillStyle = '#1b2540'; g.fillText('No. 10', 760, 1000);
    // book spines (0..512 x 760..1024)
    const cols = ['#5a2a22', '#1b2540', '#3d4a3a', '#7a6248', '#2f2f35', '#8c3b2e', '#c8b89a', '#22443f', '#6b5a7a', '#4a3020'];
    for (let i = 0; i < 32; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(i * 16, 760, 16, 264); g.fillStyle = 'rgba(255,215,140,.55)'; g.fillRect(i * 16 + 3, 800 + (i * 37) % 60, 10, 3); g.fillRect(i * 16 + 3, 960, 10, 2); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(i * 16 + 14, 760, 2, 264); }
    memT.needsUpdate = true;
  }
  const uvRect = (geo, u0, v0, u1, v1) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0)); return geo; };
  const memPlane = (w, h, px0, py0, px1, py1) => uvRect(new THREE.PlaneGeometry(w, h), px0 / 1024, 1 - py1 / 1024, px1 / 1024, 1 - py0 / 1024);

  /* ---------------- desk zone (centre, window behind) ---------------- */
  const DZ = -2.25;                                               // desk centre z
  // owner's chair (procedural): five-star base, chrome column, leather seat and high back, arms
  {
    const cz = DZ - 1.25, m0 = mtx(0, 0, cz, 0);                 // faces +z (towards the desk/door); was rotated PI (back to the desk), fixed for the sit system
    const at = (geo, mat, x, y, z, ry = 0, rx = 0, rz = 0) => put(geo, mat, m0.clone().multiply(mtx(x, y, z, ry, rx, rz)));
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; at(rbox(.07, .06, .5, .02), M.steel, Math.sin(a) * .25, .13, Math.cos(a) * .25, a, -.12); at(new THREE.SphereGeometry(.05, 10, 8), M.black, Math.sin(a) * .5, .05, Math.cos(a) * .5); }
    at(new THREE.CylinderGeometry(.04, .05, .5, 16), M.steel, 0, .42, 0);
    at(new THREE.CylinderGeometry(.09, .09, .14, 16), M.black, 0, .2, 0);
    at(rbox(.72, .14, .7, .06, 3), M.leather, 0, .72, .02);
    at(rbox(.68, 1.05, .14, .06, 3), M.leather, 0, 1.38, -.33, 0, -.12);
    at(rbox(.36, .16, .12, .05, 3), M.leather, 0, 1.98, -.4, 0, -.12);
    for (const s of [-1, 1]) { at(rbox(.06, .32, .06, .02), M.steel, s * .4, .88, .0); at(rbox(.11, .05, .38, .02), M.leather, s * .4, 1.05, .02); }
  }
  // monitor (procedural, 34" ultrawide on a stand), angled toward the door side so visitors see it too
  const monM = mtx(.35, 1.075, DZ - .22, Math.PI - .32);
  put(rbox(1.36, .6, .035, .012), M.black, monM.clone().multiply(mtx(0, .52, 0)));
  put(new THREE.PlaneGeometry(1.3, .545), M.deskScr, monM.clone().multiply(mtx(0, .52, .019)));
  put(rbox(.07, .42, .04, .01), M.bronze, monM.clone().multiply(mtx(0, .2, -.06)));
  put(rbox(.34, .02, .24, .01), M.bronze, monM.clone().multiply(mtx(0, .01, -.04)));
  // leather desk pad, notebook, pen, framed photo
  B(M.leather, 1.0, .01, .55, -.35, 1.08, DZ - .05, 0, .004);
  B(M.paper, .32, .025, .42, -.1, 1.095, DZ - .02, .2, .006);
  B(M.black, .012, .012, .22, .1, 1.11, DZ - .05, .4);
  put(rbox(.24, .3, .02, .008), M.walnut, mtx(-.95, 1.22, DZ - .4, Math.PI + .25, -.12));

  /* ---------------- lounge (west) ---------------- */
  const LX = -4.25, LZ = -.5;
  // credenza under the wall display + the display itself (finance screen 2)
  B(M.walnut, .62, .78, 3.8, -hw + .33, .39, LZ, 0, .02);
  B(M.bronze, .64, .04, 3.82, -hw + .33, .8, LZ);
  for (let i = 0; i < 4; i++) B(M.black, .01, .6, .02, -hw + .645, .4, LZ - 1.425 + i * .95);
  put(rbox(.06, 1.86, 3.26, .02), M.black, mtx(-hw + .05, 2.25, LZ));
  put(new THREE.PlaneGeometry(3.18, 1.79), M.wallScr, mtx(-hw + .081, 2.25, LZ, Math.PI / 2));
  // brass plaque + signed ball (in a glass cube) on the credenza
  put(memPlane(.5, .12, 0, 640, 512, 760), M.mem, mtx(-hw + .5, 1.0, LZ + 1.4, Math.PI / 2, -.35));

  /* ---------------- trophy cabinet (east) ---------------- */
  const TX = hw - .3, TZ = -.6, TL = 4.9;                       // cabinet centre x, z, length
  B(M.walnut, .56, .95, TL, TX, .475, TZ, 0, .02);              // closed base
  B(M.bronze, .58, .03, TL + .02, TX, .965, TZ);
  for (let i = 0; i < 3; i++) B(M.black, .01, .75, .015, TX - .285, .48, TZ - TL / 2 + (i + 1) * TL / 4);
  B(M.walnut, .5, .08, TL, TX, 3.05, TZ);                       // canopy
  for (const s of [-1, 1]) B(M.walnut, .5, 2.1, .08, TX, 2.0, TZ + s * (TL / 2 - .04));
  for (const z of [-TL / 6, TL / 6]) B(M.walnut, .48, 2.1, .04, TX, 2.0, TZ + z);   // bay dividers
  for (const y of [1.75, 2.45]) B(M.shelfGlass, .44, .02, TL - .1, TX, y, TZ);
  B(M.ledWarm, .02, 2.0, .03, hw - .05, 2.0, TZ - TL / 2 + .12); B(M.ledWarm, .02, 2.0, .03, hw - .05, 2.0, TZ + TL / 2 - .12);   // back edge strips
  B(M.ledWarm, .3, .01, TL - .2, TX, 3.005, TZ);                // canopy downlight strip
  B(M.teal, .01, .06, TL - .1, TX - .29, .93, TZ);               // club accent line on the base lip
  // trophies: one cup per completed season (save: season - 1), display only; empty bays keep a plinth
  const won = S0 ? Math.max(0, Math.min(6, (S0.season || 1) - 1)) : 0;
  const slots = []; for (let r = 0; r < 2; r++) for (let b = 0; b < 3; b++) slots.push([r ? 1.77 : 1.0, TZ + (b - 1) * TL / 3]);
  const cupProfile = [[0, 0], [.13, 0], [.13, .05], [.07, .07], [.035, .12], [.03, .3], [.05, .34], [.09, .38], [.15, .5], [.17, .62], [.16, .64], [0, .58]].map(([x, y]) => new THREE.Vector2(x, y));
  const tallProfile = [[0, 0], [.1, 0], [.1, .04], [.04, .08], [.025, .45], [.06, .5], [.11, .72], [.12, .8], [.03, .84], [.05, .9], [0, .93]].map(([x, y]) => new THREE.Vector2(x, y));
  slots.forEach(([y, z], i) => {
    const m0 = mtx(TX - .02, y, z);
    if (i < won) {
      const kind = i % 3, met = kind === 1 ? M.silver : M.gold;
      put(boxG(.32, .16, .32), M.black, m0.clone().multiply(mtx(0, .08, 0)));
      put(memPlane(.2, .05, 0, 640, 512, 760), M.mem, m0.clone().multiply(mtx(-.161, .08, 0, -Math.PI / 2)));
      if (kind === 2) { put(new THREE.CylinderGeometry(.2, .2, .025, 40), met, m0.clone().multiply(mtx(0, .38, 0, 0, 0, Math.PI / 2))); put(new THREE.CylinderGeometry(.03, .05, .22, 12), met, m0.clone().multiply(mtx(0, .27, 0))); }
      else {
        put(new THREE.LatheGeometry(kind ? tallProfile : cupProfile, 40), met, m0.clone().multiply(mtx(0, .16, 0, 0, 0, 0, kind ? .75 : .8)));
        if (!kind) for (const s of [-1, 1]) put(new THREE.TorusGeometry(.08, .012, 8, 20, Math.PI), met, m0.clone().multiply(mtx(0, .6, s * .14, s > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0)));
      }
    } else {   // fix loop 2 (visual P2-4/N9): empty bays hold the club's heritage silverware (smaller, silver/brass), so the
      // cabinet is never bare; the season cups (gold, plaqued plinth) still mark completed seasons
      const kind = (i + 1) % 3, met = i % 2 ? M.silver : M.brass;
      put(rbox(.26, .06, .26, .01), M.black, m0.clone().multiply(mtx(0, .03, 0)));
      if (kind === 2) { put(new THREE.CylinderGeometry(.16, .16, .02, 40), met, m0.clone().multiply(mtx(0, .27, 0, 0, 0, Math.PI / 2))); put(new THREE.CylinderGeometry(.025, .04, .16, 12), met, m0.clone().multiply(mtx(0, .14, 0))); }
      else put(new THREE.LatheGeometry(kind ? tallProfile : cupProfile, 40), met, m0.clone().multiply(mtx(0, .06, 0, 0, 0, 0, kind ? .55 : .6)));
    }
  });
  // top shelf memorabilia: signed ball in a glass cube, pennant, framed team sheet
  const ballM = mtx(TX - .02, 2.47, TZ);
  put(new THREE.BoxGeometry(.3, .02, .3), M.walnut, ballM.clone().multiply(mtx(0, .01, 0)));
  put(new THREE.BoxGeometry(.3, .3, .3), M.shelfGlass, ballM.clone().multiply(mtx(0, .17, 0)));
  put(uvRect(new THREE.SphereGeometry(.11, 24, 16), .5, 0, 1, .375), M.mem, ballM.clone().multiply(mtx(0, .13, 0)));
  put(memPlane(.34, .44, 0, 0, 512, 640), M.mem, mtx(hw - .3, 2.72, TZ - TL / 3, -Math.PI / 2));
  put(memPlane(.34, .44, 512, 0, 1024, 640), M.mem, mtx(hw - .3, 2.72, TZ + TL / 3, -Math.PI / 2));

  /* ---------------- south wall: framed shirts flank the door ---------------- */
  for (const [x, px] of [[-3.4, 0], [3.4, 512]]) {
    put(rbox(1.3, 1.6, .06, .01), M.black, mtx(x, 2.15, hd - .04));
    put(memPlane(1.16, 1.45, px, 0, px + 512, 640), M.mem, mtx(x, 2.15, hd - .075, Math.PI));
    put(new THREE.PlaneGeometry(1.2, 1.5), M.glass, mtx(x, 2.15, hd - .08, Math.PI));
  }

  /* ---------------- build 4: meeting table, bar cart, TV wall, floor lamp, desk phone + papers ---------------- */
  const XCOL = [], MCH = [];
  {
    const u = SC;   // metres -> units
    // meeting table (walnut top on two steel pedestals) with four leather chairs, east of the desk
    const MX = 3.2, MZ = 1.65;
    B(M.walnut, 1.9 * u, .05 * u, .95 * u, MX, .74 * u, MZ, 0, .015);
    for (const dx of [-.55, .55]) { B(M.steel, .08 * u, .7 * u, .08 * u, MX + dx * u, .36 * u, MZ); B(M.steel, .5 * u, .03 * u, .6 * u, MX + dx * u, .015 * u, MZ); }
    for (const [cx, cz, ry] of [[-.5, -.75, 0], [.5, -.75, 0], [-.5, .75, Math.PI], [.5, .75, Math.PI]]) {
      const x = MX + cx * u, z = MZ + cz * u;
      MCH.push([x, z, ry]);   // interiors pass: upholstered chairs from the kit (dressOffice), facing the table
    }
    for (const [x, z] of [[MX - .25 * u, MZ + .1 * u], [MX + .35 * u, MZ - .12 * u]]) B(M.paper, .21 * u, .006 * u, .3 * u, x, .77 * u, z, Math.random() * .4 - .2);   // papers
    XCOL.push({ x: (x0 + MX), z: (z0 + MZ), hw: 1.35 * u, hd: 1.0 * u });
    // bar cart in the south-west corner: brass frame, two glass shelves, bottles and glasses
    const CX = -hw + .75, CZ = hd - .85;
    for (const [lx, lz] of [[-.4, -.22], [.4, -.22], [-.4, .22], [.4, .22]]) B(M.brass, .025 * u, .85 * u, .025 * u, CX + lx * u, .43 * u, CZ + lz * u);
    for (const y of [.25, .8]) B(M.shelfGlass, .84 * u, .015 * u, .48 * u, CX, y * u, CZ);
    for (let i = 0; i < 5; i++) { const x = CX + (-.3 + i * .15) * u, mat = [M.glass, M.teal, M.brass, M.glass, M.black][i];
      put(new THREE.CylinderGeometry(.035 * u, .04 * u, .26 * u, 10), mat, mtx(x, (.8 + .14) * u, CZ - .05 * u)); put(new THREE.CylinderGeometry(.012 * u, .02 * u, .08 * u, 8), mat, mtx(x, (.8 + .31) * u, CZ - .05 * u)); }
    for (let i = 0; i < 3; i++) put(new THREE.CylinderGeometry(.035 * u, .03 * u, .09 * u, 10), M.shelfGlass, mtx(CX + (-.2 + i * .2) * u, (.25 + .05) * u, CZ + .08 * u));
    XCOL.push({ x: (x0 + CX), z: (z0 + CZ), hw: .6 * u, hd: .4 * u });
    // floor lamp by the meeting table
    const FX = 1.75, FZ = hd - .6;
    B(M.bronze, .3 * u, .02 * u, .3 * u, FX, .01 * u, FZ); B(M.bronze, .025 * u, 1.55 * u, .025 * u, FX, .78 * u, FZ);
    put(new THREE.CylinderGeometry(.16 * u, .22 * u, .3 * u, 20, 1, true), M.paper, mtx(FX, 1.6 * u, FZ));
    XCOL.push({ x: (x0 + FX), z: (z0 + FZ), hw: .25 * u, hd: .25 * u });
    // desk phone and a paper stack on the desk
    B(M.black, .2 * u, .05 * u, .17 * u, -.75 * u, .79 * u, DZ - .1 * u, .3, .01); B(M.black, .05 * u, .04 * u, .2 * u, -.83 * u, .83 * u, DZ - .1 * u, .3, .01);
    for (let i = 0; i < 4; i++) B(M.paper, .21 * u, .004 * u, .297 * u, .55 * u, (.765 + i * .005) * u, DZ + .05 * u, .08 * i);
  }
  // TV wall (south wall, west of the door): live view of the pitch on a slim screen, own canvas, no batching
  let tvTex = null;
  {
    const c = document.createElement('canvas'); c.width = 512; c.height = 288; const g2 = c.getContext('2d');
    for (let i = 0; i < 12; i++) { g2.fillStyle = i % 2 ? '#2f7d3a' : '#368a42'; g2.fillRect(i * 512 / 12, 0, 512 / 12 + 1, 288); }
    g2.strokeStyle = 'rgba(255,255,255,.85)'; g2.lineWidth = 3; g2.strokeRect(24, 20, 464, 248); g2.beginPath(); g2.moveTo(256, 20); g2.lineTo(256, 268); g2.stroke();
    g2.beginPath(); g2.arc(256, 144, 40, 0, Math.PI * 2); g2.stroke(); g2.strokeRect(24, 84, 60, 120); g2.strokeRect(428, 84, 60, 120);
    g2.fillStyle = '#17C3B2'; for (const [x, y] of [[150, 110], [190, 170], [230, 130], [300, 150], [340, 100], [380, 190]]) { g2.beginPath(); g2.arc(x, y, 6, 0, 7); g2.fill(); }
    g2.fillStyle = '#FF5D5D'; for (const [x, y] of [[270, 120], [320, 200], [360, 140], [410, 160], [210, 90]]) { g2.beginPath(); g2.arc(x, y, 6, 0, 7); g2.fill(); }
    g2.fillStyle = 'rgba(10,14,22,.75)'; g2.fillRect(20, 250, 170, 30); g2.fillStyle = '#fff'; g2.font = 'bold 18px sans-serif'; g2.fillText('LIVE  PITCH CAM', 30, 271);
    tvTex = T(new THREE.CanvasTexture(c)); tvTex.colorSpace = THREE.SRGBColorSpace;
    const tvM = T(new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false })); tvM.color.setScalar(.85);
    const TVX = -5.3, u = SC;
    put(rbox(1.75 * u, 1.0 * u, .05, .01), M.black, mtx(TVX, 1.75 * u, hd - .04));
    const scr = new THREE.Mesh(T(new THREE.PlaneGeometry(1.68 * u, .93 * u)), tvM); scr.position.set(TVX, 1.75 * u, hd - .07); scr.rotation.y = Math.PI; scr.castShadow = false; scr.userData.noAO = true; group.add(scr);
  }

  /* ---------------- bookshelf books (one instanced draw) ---------------- */
  // positions follow the scanned shelf, placed later at BX/BZ facing -x
  const BX = hw - .45, BZ = 3.15;

  /* ---------------- contact shadows + edge AO (baked look, every tier) ---------------- */
  const blobC = cv(128, 128); { const g = blobC.getContext('2d'), gr = g.createRadialGradient(64, 64, 8, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(.55, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const edgeC = cv(4, 128); { const g = edgeC.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(.35, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); }
  const decal = (c, op) => { const m = T(new THREE.MeshBasicMaterial({ map: tex(c), transparent: true, opacity: op, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2 })); m.map.colorSpace = THREE.NoColorSpace; m.userData.noCast = true; return m; };
  M.blob = decal(blobC, .62); M.edge = decal(edgeC, .5);
  const blob = (x, z, w, d, ry = 0, y = .035) => put(new THREE.PlaneGeometry(w, d), M.blob, mtx(x, y, z, ry, -Math.PI / 2));
  // floor/wall junction gradients (edge AO) on all four walls + ceiling edges
  const edge = (len, x, y, z, ry, rx) => put(new THREE.PlaneGeometry(len, .55), M.edge, mtx(x, y, z, ry, rx));
  edge(W, 0, .004, hd - .27, Math.PI, -Math.PI / 2); edge(W, 0, .004, -hd + .27, 0, -Math.PI / 2);
  // floor strips: plane faces up, gradient dark at the wall
  [[W, 0, hd - .275, 0], [D, -hw + .275, 0, -Math.PI / 2], [D, hw - .275, 0, Math.PI / 2]].forEach(([len, x, z, ry]) => put(new THREE.PlaneGeometry(len, .55), M.edge, mtx(x, .006, z, ry, -Math.PI / 2)));
  [[-hw + .005, 0, Math.PI / 2], [hw - .005, 0, -Math.PI / 2]].forEach(([x, z, ry]) => put(new THREE.PlaneGeometry(D, .55), M.edge, mtx(x, .275, z, ry)));
  put(new THREE.PlaneGeometry(W, .55), M.edge, mtx(0, .275, hd - .005, Math.PI));
  // the gradient texture is dark at v=1 (top of the plane); flip the floor ones so the dark side meets the wall
  // (built above with rotation -PI/2, plane +y -> -z, which points at the wall for the south strip; others rotated to match)

  /* ---------------- scanned furniture ---------------- */
  const before = new Set(assets.cacheKeys ? assets.cacheKeys() : []);
  const ratio = LOD[tier] || LOD.high;
  const modelGeos = [], modelMats = [], ownGltf = new Map();
  const simplify = (g, r) => {
    if (!Simp || r >= .999 || !g.index) return g;
    try {
      const pos = g.attributes.position.array instanceof Float32Array && !g.attributes.position.isInterleavedBufferAttribute ? g.attributes.position.array : Float32Array.from({ length: g.attributes.position.count * 3 }, (_, i) => g.attributes.position.getComponent(i / 3 | 0, i % 3));
      const idx = new Uint32Array(g.index.array), target = Math.max(3, Math.floor(idx.length * r / 3) * 3);
      let out;
      const nrm = g.attributes.normal, uv = g.attributes.uv;
      if (Simp.simplifyWithAttributes && nrm && uv) {
        const n = pos.length / 3, at = new Float32Array(n * 5);
        for (let i = 0; i < n; i++) { at[i * 5] = nrm.getX(i); at[i * 5 + 1] = nrm.getY(i); at[i * 5 + 2] = nrm.getZ(i); at[i * 5 + 3] = uv.getX(i); at[i * 5 + 4] = uv.getY(i); }
        out = Simp.simplifyWithAttributes(idx, pos, 3, at, 5, [.4, .4, .4, 1.5, 1.5], null, target, .05)[0];
      } else out = Simp.simplify(idx, pos, 3, target, .05)[0];
      if (out && out.length >= 3) g.setIndex(new THREE.BufferAttribute(out, 1));
    } catch (e) { console.warn('[owner-office] simplify', e); }
    return g;
  };
  async function place(id, x, z, ry = 0, o = {}) {
    let src = null; try { src = await assets.polyhaven(id); } catch (e) { src = null; }
    if (!src) return null;
    if (!before.has('gltf:models/' + id + '.glb')) { const gl = await assets.gltf('models/' + id + '.glb'); if (gl) ownGltf.set(id, gl); }
    src.updateMatrixWorld(true);
    const byMat = new Map();
    src.traverse(m => { if (m.isMesh && m.geometry) { const g = m.geometry.clone(); for (const k of Object.keys(g.attributes)) { const a = g.attributes[k]; if (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array) || a.normalized) { const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c); g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); } } g.applyMatrix4(m.matrixWorld); const mat = Array.isArray(m.material) ? m.material[0] : m.material; if (!byMat.has(mat)) byMat.set(mat, []); byMat.get(mat).push(norm(g)); } });
    const root = new THREE.Group(); root.name = id;
    const r = o.ratio !== undefined ? o.ratio : (ratio[id] !== undefined ? ratio[id] : 1);
    for (const [mat0, list] of byMat) {
      let g = list.length > 1 && BGU ? BGU.mergeGeometries(list, false) : list[0];
      if (list.length > 1 && g) list.forEach(x => x.dispose());
      if (!g) continue;
      g = simplify(g, r);
      const mat = mat0.clone(); reg(mat, o.env !== undefined ? o.env : .9);
      if (o.tune) o.tune(mat, mat0);
      const me = new THREE.Mesh(g, mat); me.castShadow = o.cast !== false; me.receiveShadow = true;
      if (mat.transparent || mat.alphaTest > 0) me.userData.noAO = !!mat.transparent;
      modelGeos.push(g); root.add(me);
    }
    root.scale.setScalar(o.s || SC); root.position.set(x, o.y || 0, z); root.rotation.y = ry;
    group.add(root);
    return root;
  }
  // model forward axes were checked in renders: desk drawers/modesty panel face +z; seating faces +z
  // interiors pass 2026-12-28 (brief 13): code-built stylized furniture on the old scanned-model footprints, plus set
  // dressing (painted rugs, walnut wainscot, lounge coffer with slats + cove, pendants, sconces, art, lit shelving).
  // Nothing here moves a seat, trigger or collider; the dressing sits on existing footprints or in the wall bands.
  function dressOffice() {
    const K = DR.makeKit(THREE, group, { seed: 11 }); KIT = K; disp.add(K);
    [K.M.paint, K.M.satin, K.M.shade].forEach(m => reg(m, .45)); reg(K.M.metal, 1.1); reg(K.M.glass, .6); reg(K.art().m, .2);
    const P = DR.PAL, at = K.at, club = (S0 && S0.name ? S0.name : 'Capital City CF');
    // rugs (lounge: navy field + medallion; desk: cream lattice)
    DR.rug(K, at(LX, 0, LZ), 5.2, 5.2, { style: 'field', colors: ['#2e3d57', '#e9cfa3', '#17c3b2', '#c97f63'] });
    DR.rug(K, at(0, 0, -2.6), 4.8, 3.2, { colors: ['#e9dcc4', '#b59f7a', '#c97f63', '#34445c'], edge: 0x8a6a4a });
    // desk zone
    DR.execDesk(K, at(0, 0, DZ, Math.PI), { w: 2.8, d: 1.3, h: 1.075 });
    { const q = at(-.95, 1.075, DZ - .05, .5);   // banker's lamp
      q.cyl(K.M.metal, P.brass, .13, .15, .03, 0, .015, 0, 24); q.cyl(K.M.metal, P.brass, .018, .018, .42, 0, .22, 0, 8);
      q.box(K.M.metal, P.brass, .02, .02, .16, 0, .42, .07, .005);
      const sh = q.at(0, .46, .16); sh.cyl(K.M.satin, P.tealD, .17, .17, .4, 0, 0, 0, 20, 0, Math.PI / 2, true); sh.box(K.M.glow, 0, .36, .01, .2, 0, -.07, 0); }
    DR.plant(K, at(.98, 1.075, DZ + .3), { kind: 'snake', h: 1.25, s: .42, pot: P.terracotta });
    for (const s of [-1, 1]) DR.pendant(K, at(s * .85, H, DZ), { style: 'drum', drop: 1.2, r: .32 });
    // lounge
    DR.sofa(K, at(LX + 1.55, 0, LZ, -Math.PI / 2), { len: 2.5, depth: 1.0, seatH: .6, color: P.navy, backH: 1.12, pillows: [P.cream, P.ochre, P.teal, P.blush] });
    DR.armchair(K, at(LX, 0, LZ - 2.05, 0), { color: P.cognac, seatH: .56, pillow: P.cream, leg: P.walnutD });
    DR.armchair(K, at(LX, 0, LZ + 1.95, Math.PI), { color: P.cognac, seatH: .56, pillow: P.sage, leg: P.walnutD });
    DR.coffeeTable(K, at(LX, 0, LZ, Math.PI / 2), { w: 1.9, d: .95, h: .48, top: P.stone, base: P.walnutD });
    DR.pendant(K, at(LX, H, LZ), { style: 'dome', drop: .9, r: .5, color: P.brass });
    { // credenza styling (where the scanned TV stood): vase, brass orb sculpture, books
      const q = at(-hw + .36, .82, LZ - 1.45);
      q.lathe(K.M.satin, P.terracotta, [[0, 0], [.08, 0], [.14, .12], [.12, .32], [.06, .42], [.07, .48], [0, .48]], 0, 0, -.2, 24);
      q.box(K.M.satin, P.stone, .2, .12, .2, 0, .06, .35, .02); q.sph(K.M.metal, P.brass, .1, 0, .22, .35);
      [P.navy, P.cream, P.rust].forEach((c, i) => q.box(K.M.paint, c, .26, .05, .34 - i * .03, 0, .025 + i * .052, .85, .006, .1 * i)); }
    // lounge ceiling coffer: dropped walnut frame, slats, warm cove (above every camera)
    { const x0c = -6.3, x1c = -2.2, z0c = -3.3, z1c = 2.3, cx = (x0c + x1c) / 2, cz = (z0c + z1c) / 2, wq = x1c - x0c, dq = z1c - z0c, y = H - .14;
      K.root.box(K.M.satin, P.walnut, wq, .22, .18, cx, y, z0c, .03); K.root.box(K.M.satin, P.walnut, wq, .22, .18, cx, y, z1c, .03);
      K.root.box(K.M.satin, P.walnut, .18, .22, dq, x0c, y, cz, .03); K.root.box(K.M.satin, P.walnut, .18, .22, dq, x1c, y, cz, .03);
      K.root.box(K.M.glow, 0, wq - .24, .012, .03, cx, y + .1, z0c + .1); K.root.box(K.M.glow, 0, wq - .24, .012, .03, cx, y + .1, z1c - .1);
      for (let i = 0; i < 14; i++) K.root.box(K.M.satin, P.oak, .07, .06, dq - .2, x0c + .25 + i * (wq - .5) / 13, H - .05, cz, .015); }
    // south wall: walnut wainscot with a brass dado either side of the door, sconces, lit club name over the door
    for (const s of [-1, 1]) { const xc = s * (hw + 1.3) / 2, wq = hw - 1.3;
      DR.panelWall(K, at(xc, 0, hd, Math.PI), wq, 1.15, { color: P.walnut, board: .34, cap: false });
      K.root.box(K.M.metal, P.brass, wq, .04, .07, xc, 1.17, hd - .05, .01);
      DR.sconce(K, at(s * 1.85, 2.45, hd, Math.PI)); }
    DR.plate(K, at(0, 3.5, hd, Math.PI), 1.9, .3, club.toUpperCase(), { bg: '#1b2540', fg: '#ffc857', accent: '#17c3b2', res: 512, resH: 80 });
    // west wall art over the bar cart, east lit shelving (on the old scanned bookshelf footprint)
    DR.artwork(K, at(-hw, 2.35, 3.0, Math.PI / 2), 1.15, 1.35, 2);
    DR.shelving(K, at(BX, 0, BZ, -Math.PI / 2), { w: 1.85, h: 2.75, d: .62, rows: 5, back: P.navy, wood: P.walnut });
    // window-corner plants (old scanned-plant footprints)
    DR.plant(K, at(hw - .75, 0, -hd + .75, .4), { kind: 'fig', h: 2.7, s: 1.25, pot: P.cream });
    DR.plant(K, at(-hw + .75, 0, -hd + .75, 2.1), { kind: 'palm', h: 2.4, s: 1.2, pot: P.cream });
    // trophy cabinet: navy suede back panel, lit shelf edges, fluted walnut base front with brass pulls
    K.root.box(K.M.paint, P.navyD, .03, 2.0, TL - .2, hw - .07, 2.0, TZ);
    for (const y of [1.75, 2.45, 3.0]) K.root.box(K.M.glow, 0, .012, .012, TL - .3, TX - .2, y - .03, TZ);
    DR.panelWall(K, at(TX - .29, 0, TZ, -Math.PI / 2), TL - .06, .86, { color: P.walnut, board: .24, cap: false });
    for (let i = 0; i < 4; i++) K.root.box(K.M.metal, P.brass, .03, .025, .2, TX - .34, .78, TZ - TL / 2 + (i + .5) * TL / 4, .008);
    // meeting chairs
    for (const [x, z, ry] of MCH) DR.chair(K, at(x, 0, z, ry), { seatH: .68, w: .66, d: .6, color: P.cognac, leg: P.walnutD });
    K.flush();
  }
  dressOffice();
  // contact shadow blobs under furniture
  blob(0, DZ, 3.2, 1.7); blob(0, DZ - 1.25, 1.2, 1.2);
  blob(LX + 1.55, LZ, 1.3, 2.7); blob(LX, LZ - 2.05, 1.3, 1.3); blob(LX, LZ + 1.95, 1.3, 1.3); blob(LX, LZ, 1.6, 2.2);
  blob(-hw + .4, LZ, .95, 4.2); blob(TX, TZ, .95, 5.3, 0, .012); blob(BX, BZ, 1.05, 2.2, 0, .012);
  blob(hw - .75, -hd + .75, 1.1, 1.1, 0, .012); blob(-hw + .75, -hd + .75, 1.1, 1.1, 0, .012);

  flush();

  /* ---------------- lights ---------------- */
  if (RAL && RAL.RectAreaLightUniformsLib) try { RAL.RectAreaLightUniformsLib.init(); } catch (e) { /* already initialised */ }
  const lights = { rect: [], point: [], key: null, lamp: null, trophy: null, fill: null };
  const warm = 0xffd2a0, warmLamp = 0xffc387;
  for (const z of [-1.4, 2]) {
    if (RAL) { const L = new THREE.RectAreaLight(warm, 6, 10, .22); L.position.set(0, H - .03, z); L.rotation.x = -Math.PI / 2; group.add(L); lights.rect.push(L); }
    const P = new THREE.PointLight(warm, 18, 0, 2); P.position.set(z < 0 ? -2.5 : 2.5, H - .5, z); group.add(P); lights.point.push(P);
    const P2 = new THREE.PointLight(warm, 18, 0, 2); P2.position.set(z < 0 ? 2.5 : -2.5, H - .5, z); group.add(P2); lights.point.push(P2);
  }
  lights.key = new THREE.SpotLight(warm, 60, 14, .95, .85, 2); lights.key.position.set(0, H - .05, DZ + .9); lights.key.target.position.set(0, 0, DZ - .3);
  group.add(lights.key, lights.key.target);
  lights.lamp = new THREE.PointLight(warmLamp, 4, 6, 2); lights.lamp.position.set(-.95 + .25, 1.075 + .78, DZ + .1); group.add(lights.lamp);
  lights.trophy = new THREE.SpotLight(0xffe0b8, 30, 8, .45, 1, 2); lights.trophy.position.set(hw - 2.8, H - .1, TZ); lights.trophy.target.position.set(TX - .2, 1.2, TZ); group.add(lights.trophy, lights.trophy.target);   // fix loop 2: aimed at the shelf fronts, off the back panel
  const hemi = new THREE.HemisphereLight(0xfff0dc, 0x4a3828, .12); group.add(hemi);

  function applyQuality(q) {
    const H2 = q === 'high' || q === 'cinematic';
    lights.rect.forEach(L => L.visible = H2); lights.point.forEach(L => L.visible = !H2 || !RAL);
    lights.key.castShadow = H2;
    // fix loop 2 (perf P1-1): High refreshes the key shadow every 3rd frame (room is static; only people move), Cinematic every frame
    lights.key.shadow.autoUpdate = q === 'cinematic'; lights.key.shadow.needsUpdate = true; keyEvery = q === 'cinematic' ? 0 : 3;
    if (H2) { const s = q === 'cinematic' ? 2048 : 1024; lights.key.shadow.mapSize.set(s, s); lights.key.shadow.bias = -.0004; lights.key.shadow.normalBias = .02; lights.key.shadow.radius = 3; if (lights.key.shadow.map) { lights.key.shadow.map.dispose(); lights.key.shadow.map = null; } }
    lights.trophy.visible = q !== 'low';
  }
  function applyTOD(tod) {
    const L = TOD_LIGHT[tod] || TOD_LIGHT.golden;
    // the engine raises exposure at dusk/night (1.2 / 1.35 vs .9): scale the practicals so the room keeps its golden-hour balance
    const P = engine.TOD && engine.TOD[tod], k = P && P.exposure ? Math.min(1, .9 / P.exposure) : 1, ke = k * k;
    lights.rect.forEach(r => r.intensity = 7 * L.slots * k); lights.point.forEach(p => p.intensity = 16 * L.slots * k);
    lights.key.intensity = 55 * L.pend * k; lights.lamp.intensity = 2.6 * L.lamp * k; lights.trophy.intensity = 20 * L.trophy * k;
    hemi.intensity = .06 + .1 * (L.envWin / 3);
    M.led.emissiveIntensity = 6 * L.slots * ke; M.ledWarm.emissiveIntensity = 3.2 * L.trophy * ke;
    M.ceil.emissive.setHex(0xfff0dc); M.ceil.emissiveIntensity = .05 * L.slots * k;   // fake ceiling bounce from the lit floor
    M.deskScr.emissiveIntensity = M.wallScr.emissiveIntensity = 1.25 * ke;
    group.traverse(o => { if (o.isMesh) { const m = o.material; if (m.userData.pend) m.emissiveIntensity = Math.min(1.2, 2 * L.pend * ke); if (m.userData.lampBulb) m.emissiveIntensity = Math.min(2, 3 * L.lamp * ke); } });   // fix loop 2 (P2-4, P3-5): no blown globes
    if (KIT) { KIT.M.glow.emissiveIntensity = 2.4 * Math.max(.7, L.slots) * ke; KIT.M.shade.emissiveIntensity = (.5 + 1.2 * L.pend) * ke; }
    M.glass.envMapIntensity = L.glassEnv;
    buildEnv(tod);
  }

  /* ---------------- screens: live, read-only ---------------- */
  // the room loads behind the 0.4 s fade: wait (max 4 s) for the PBR maps so it never pops in untextured
  await Promise.race([Promise.all(mats.map(m => m.userData.ready).filter(Boolean)), new Promise(r => setTimeout(r, 4000))]).catch(() => null);
  await fontsReady;
  let lastKey = '';
  function refresh(force) {
    let st = null; try { st = ctx.state && ctx.state(); } catch (e) { st = null; }
    const key = st ? JSON.stringify([st.name, st.cash, st.rec, st.match, st.season, st.hype, st.cap, st.team, st.last]) : 'none';
    if (!force && key === lastKey) return; lastKey = key;
    drawDesk(st); drawWall(st); deskT.needsUpdate = wallT.needsUpdate = true;
  }
  drawMem(S0); refresh(true);

  // optional: a staff member from the character module (never our own rig)
  let staff = null;
  try {
    const C = ctx.characters;
    if (C && typeof C.spawn === 'function') {
      staff = await Promise.race([Promise.resolve(C.spawn('staff', { x: x0 + 4.6, y: y0, z: z0 + 2.2, yaw: -Math.PI / 2 - .5, anim: 'idle', interior: true })), new Promise(r => setTimeout(() => r(null), 2500))]);
      if (staff && staff.isObject3D) { if (staff.parent) staff.parent.remove(staff); staff.position.set(4.6, 0, 2.2); staff.rotation.y = -Math.PI / 2 - .5; group.add(staff); } else staff = null;
    }
  } catch (e) { staff = null; }

  const tod0 = engine.tod || 'golden';
  applyQuality(tier); applyTOD(tod0);
  const api = { applyTOD, applyQuality, entryPos: new THREE.Vector3(x0 - .4, y0 + 2.4, z0 + hd - .35) };
  live = api;
  if (!hooked && engine.onTimeOfDay) { hooked = true; engine.onTimeOfDay(t => live && live.applyTOD(t)); if (engine.onQuality) engine.onQuality(q => live && live.applyQuality(q)); }

  let acc = 0, keyN = 0;
  // fix loop 2 (P2-4): the fixed 'entry' camera sits right behind the spawn point; hide the owner rig while it is used
  const prig = () => ctx.refs && ctx.refs.player && ctx.refs.player.getObjectByName('om-rig');
  let hidRig = null; const entryHide = () => { const c = ctx.camera, e = live && api.entryPos; if (!c || !e) return; const near = c.position.distanceToSquared(e) < .09, r = prig();
    if (near && r && r.visible) { r.visible = false; hidRig = r; } else if (!near && hidRig) { hidRig.visible = true; hidRig = null; } };
  const WX = x => x0 + x, WZ = z => z0 + z;
  return {
    group,
    spawn: { x: WX(0), y: y0, z: WZ(2.9), yaw: 0 },
    exits: [{ x: WX(0), z: WZ(hd - .5), r: 1.3, label: 'Take the lift down' }],
    // sittable seats for main.js SIT (seat top y, facing yaw in the player convention: forward = (-sin yaw, -cos yaw))
    seats: [{ id: 'desk-chair', x: WX(0), y: y0 + .79, z: WZ(DZ - 1.25), yaw: Math.PI, floor: y0 },
      { id: 'sofa-a', x: WX(LX + 1.5), y: y0 + .6, z: WZ(LZ - .55), yaw: Math.PI / 2, floor: y0 }, { id: 'sofa-b', x: WX(LX + 1.5), y: y0 + .6, z: WZ(LZ + .55), yaw: Math.PI / 2, floor: y0 },
      { id: 'armchair-n', x: WX(LX), y: y0 + .56, z: WZ(LZ - 2.05), yaw: Math.PI, floor: y0 }, { id: 'armchair-s', x: WX(LX), y: y0 + .56, z: WZ(LZ + 1.95), yaw: 0, floor: y0 }],
    triggers: [
      { id: 'desk', x: WX(0), z: WZ(DZ + 1.35), r: 1.6, label: 'Check the club finances', panel: 'finance' },
      { id: 'trophies', x: WX(hw - 1.4), z: WZ(TZ), r: 1.5, label: 'Review the season', panel: 'season' },
      { id: 'window', x: WX(3.3), z: WZ(-hd + .9), r: 1.4, label: 'Watch kickoff from the window', onUse: c => { const p = (c && c.playMatch) || ctx.playMatch; if (p) p({ from: 'owner-office' }); } },
    ],
    cameras: {
      window: { pos: [WX(4.9), y0 + 2.7, WZ(-1.2)], look: [WX(-1.5), y0 - 6, WZ(-34)], fov: 27 },   // fix loop 1 (P2-4): mullion on a third, transom off the pitch        // 50 mm over-shoulder to the pitch
      entry: { pos: [WX(-.4), y0 + 2.4, WZ(hd - .35)], look: [WX(0), y0 + 1.2, WZ(-3.5)], fov: 53.13 },   // 24 mm from the door
      desk: { pos: [WX(-1.9), y0 + 2.65, WZ(-hd + .35)], look: [WX(.6), y0 + 1.2, WZ(1.8)], fov: 53.13 },  // behind the owner's chair
      lounge: { pos: [WX(-6.3), y0 + 1.95, WZ(-3.7)], look: [WX(-1.6), y0 + .9, WZ(2.8)], fov: 46.4 },   // fix loop 2 (P2-4): sofa + wall art, window out of frame
      trophies: { pos: [WX(2.9), y0 + 1.75, WZ(TZ + .35)], look: [WX(hw - .3), y0 + 1.4, WZ(TZ)], fov: 46.4 },   // square on to the backlit cabinet, the dark pane out of frame
      kickoff: { pos: [WX(.5), y0 + 2.1, WZ(-hd - 1.2)], look: [0, -2, 0], fov: 39.6 },                        // from the terrace rail
    },
    // interiors pass: office people keep out of the window camera's sight line (it looked through an NPC's head)
    lifeAvoid: [{ minX: WX(1.9), maxX: WX(hw), minZ: WZ(-hd), maxZ: WZ(-.3) }],
    bounds: [{ minX: WX(-hw + .35), maxX: WX(hw - .35), minZ: WZ(-hd + .35), maxZ: WZ(hd - .3) }],
    colliders: [...XCOL,
      { x: WX(0), z: WZ(DZ), hw: 1.4, hd: .7 }, { x: WX(0), z: WZ(DZ - 1.25), hw: .5, hd: .5 },
      { x: WX(LX + 1.55), z: WZ(LZ), hw: .5, hd: 1.2 }, { x: WX(LX), z: WZ(LZ - 2.05), hw: .55, hd: .55 }, { x: WX(LX), z: WZ(LZ + 1.95), hw: .55, hd: .55 },
      { x: WX(LX), z: WZ(LZ), hw: .5, hd: 1.0 }, { x: WX(-hw + .33), z: WZ(LZ), hw: .33, hd: 1.9 },
      { x: WX(TX), z: WZ(TZ), hw: .3, hd: TL / 2 }, { x: WX(BX), z: WZ(BZ), hw: .4, hd: .95 },
      { x: WX(hw - .75), z: WZ(-hd + .75), hw: .4, hd: .4 }, { x: WX(-hw + .75), z: WZ(-hd + .75), hw: .4, hd: .4 },
    ],
    ceiling: y0 + H,
    windowView: true, skipNames: ["world-facade"],   // the office hangs inside the facade ring: leave the fins and concourse glass out of the window view
    windows: [{ min: [WX(-hw - .3), y0 - .5, WZ(-hd - 3.3)], max: [WX(hw + .3), y0 + H + .3, WZ(-hd + .05)] }],   // fix loop 1: frustum gate for the stadium window set
    envIntensity: (engine.TOD && engine.TOD[tod0] && engine.TOD[tod0].env) || .42,   // scene env (exterior through the glass) stays as outside
    environment: null,
    camBack: 3.5, camUp: 2,
    update(dt, t, c2) { entryHide();
      acc += dt; if (acc > 1) { acc = 0; refresh(false); } if (keyEvery && lights.key.castShadow && (++keyN % keyEvery) === 0) lights.key.shadow.needsUpdate = true; },
    dispose() {
      if (hidRig) { hidRig.visible = true; hidRig = null; }
      if (live === api) live = null;
      if (staff && ctx.characters && ctx.characters.despawn) try { ctx.characters.despawn(staff); } catch (e) { /* ignore */ }
      group.traverse(o => { if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose(); if (o.isInstancedMesh) o.dispose(); });
      modelGeos.forEach(g => g.dispose());
      disp.forEach(x => x && x.dispose && x.dispose());
      if (envRT) envRT.dispose(); envScene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      // free the glTF data this room introduced (shared entries that other modules loaded first stay)
      for (const [id, g] of ownGltf) {
        if (g.scene) g.scene.traverse(m => { if (m.isMesh) { m.geometry.dispose(); [].concat(m.material).forEach(mm => { for (const p in mm) if (mm[p] && mm[p].isTexture) mm[p].dispose(); mm.dispose(); }); } });
        if (assets.evict) assets.evict('gltf:models/' + id + '.glb');
      }
    },
  };
}
