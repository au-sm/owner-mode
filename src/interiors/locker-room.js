// Locker room + players' tunnel (owner: game-interior-locker-room). Brief §11 + §12 (photoreal override).
// Under the south stand, world origin (0,-40,40), underground pocket with no window view.
//   Locker room 20 x 14 u (x -10..10, z -7..7), 24 oak lockers (west wall 12, south wall 12) with canvas nameplates
//   and hung home shirts (names/numbers per squad slot, kit colours read from the live squad meshes), benches,
//   tactics board (Poly Haven standing_chalkboard_01) chalked with the game's formation (refs.squads home slots),
//   physio table, drinks fridge, crest carpet; tiled showers through an east doorway; a 33 u concrete tunnel with
//   gold LED coves and a backlit crest wall, ending in floodlight spill from the pitch.
// Triggers: tactics board / tunnel -> short in-room walk-out (camera + walkers) -> ctx.playMatch({from:'locker-room'}).
//   Physio table -> ctx.openPanel('training'). No economy is touched.
// Static geometry is merged per material (one draw per material). All coordinates below are LOCAL to the room group.
import * as BGU from 'three/addons/utils/BufferGeometryUtils.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import * as DR from './_dress.js';   // interiors pass 2026-12-28: stylized set dressing (brief section 13)

const ORIGIN = [0, -40, 40];
const H = 4.6;           // locker room ceiling
const TH = 3.9;          // tunnel ceiling
const TZ1 = -40;         // tunnel mouth (local z)
const LW = 1.08, LD = 0.8, LH = 2.95; // locker width / depth / height (1 m = 1.35 u)
const TEAL = 0x17c3b2, GOLD = 0xffc857, NAVY = 0x1b2540;
const SURNAMES = ['Okafor', 'Lindqvist', 'Moreau', 'Haddad', 'Santos', 'Novak', 'Ibarra', 'Tanaka', 'Brennan', 'Duarte', 'Mensah', 'Varga',
  'Castell', 'Reyes', 'Holm', 'Ferreira', 'Dubois', 'Kaya', 'Petrov', 'Osei', 'Marchetti', 'Andersen', 'Romero', 'Bakker', 'Nakamura',
  'Quinn', 'Lowe', 'Adeyemi', 'Moretti', 'Sato', 'Ndiaye', 'Costa', 'Blanco', 'Weber', 'Laurent', 'Mendes', 'Ortega', 'Hughes', 'Doyle',
  'Jansen', 'Vidal', 'Aziz', 'Navarro', 'Okonkwo', 'Strand', 'Galvan', 'Mirza', 'Kovac', 'Achterberg', 'Pereira', 'Sorensen', 'Takeda'];

const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const rng = seed => { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };
const hex = n => '#' + (n >>> 0).toString(16).padStart(6, '0');

export async function load(ctx) {
  const { THREE, assets } = ctx;
  const tier = (ctx.quality && ctx.quality()) || window.QUALITY || 'high';
  const LOW = tier === 'low', HI = tier === 'high' || tier === 'cinematic', CINE = tier === 'cinematic';
  const RM = !!ctx.reducedMotion;
  const S = (ctx.state && ctx.state()) || {};
  const clubName = S.name || 'Capital City CF';
  const [OX, OY, OZ] = ORIGIN;

  const group = new THREE.Group(); group.name = 'locker-room'; group.position.set(OX, OY, OZ);
  const owned = new Set();                          // everything we create and must dispose
  const own = x => (x && owned.add(x), x);
  const warmTile = m => { const prev = m.onBeforeCompile; m.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float l = dot(diffuseColor.rgb, vec3(.2126,.7152,.0722)); diffuseColor.rgb = vec3(.4,.38,.35) * mix(.84, 1.1, clamp((l - .35) * 1.4 + .5, 0., 1.)); }`); };
    const pk = m.customProgramCacheKey.bind(m); m.customProgramCacheKey = () => pk() + '|warmtile'; m.needsUpdate = true; return m; };

  await fontsReady();

  /* ---------------- squad, kit, formation (display only, read from game state) ---------------- */
  const kit = readKit(ctx);
  const squad = buildSquad(ctx, clubName, S);

  /* ---------------- materials ---------------- */
  const tint = (m, c) => { m.userData.ready && m.userData.ready.then(ok => { if (ok) m.color.set(c); }); return m; };
  const M = {
    // fix loop 2 (orchestrator + visual P3-4): Tiles101 (CC0) relief and grout; its blue glaze is desaturated to a low-contrast
    // warm grey in the shader, so the floor reads as one honed porcelain tile with a faint pattern, not a checkerboard
    tile: warmTile(own(assets.pbr('Tiles101', { color: 0x8a847c, roughness: .8, worldUV: 2.4, normalScale: .8, macro: { scale: 7, strength: .1 } }))),
    showerFloor: own(assets.pbr('Tiles074', { color: 0x8a847c, roughness: .3, worldUV: 3.2, macro: { scale: 5, strength: .12 } })),
    marble: own(assets.pbr('Marble012', { color: 0xe8e6e2, roughness: .35, worldUV: 2.4 })),
    plaster: tint(own(assets.pbr('Plaster001', { color: 0xe9e5dc, roughness: .9, worldUV: 3, macro: { scale: 8, strength: .05 } })), 0xf1ede4),
    navyWall: tint(own(assets.pbr('Plaster001', { color: NAVY, roughness: .8, worldUV: 3, macro: { scale: 8, strength: .06 } })), 0x2a3658),
    ceiling: own(assets.pbr('Plaster001', { color: 0xdedbd4, roughness: .95, worldUV: 4 })),
    oak: tint(own(assets.pbr('WoodFloor051', { color: 0x9a7650, roughness: .55, worldUV: 1.8, normalScale: .6 })), 0xd8c0a0),
    tunnelWall: tint(own(assets.pbr('Concrete042A', { color: 0x9a948a, roughness: 1, normalScale: .7, worldUV: 2.6, macro: { scale: 10, strength: .16 } })), 0xc9c6c0),   // fix loop 2: board-formed concrete (CC0)
    tunnelFloor: tint(own(assets.pbr('Concrete049', { color: 0x55585e, roughness: .55, normalScale: .3, worldUV: 2.5, macro: { scale: 12, strength: .14 } })), 0x9a9da3),
    concrete: tint(own(assets.pbr('Concrete034', { color: 0x9c978e, roughness: 1, normalScale: .4, worldUV: 3, macro: { scale: 10, strength: .1 } })), 0xbab5ab),
    steel: own(assets.pbr('Metal032', { color: 0xc3cad4, roughness: .7, metalness: 1, worldUV: 1.2 })),
    dark: own(new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: .55, metalness: .6 })),
    rubber: own(new THREE.MeshStandardMaterial({ color: 0x121315, roughness: .7 })),
    lockerBack: own(new THREE.MeshPhysicalMaterial({ color: 0x1d2742, roughness: .85, sheen: 1, sheenColor: new THREE.Color(0x4a5a88), sheenRoughness: .6 })),
    leather: own(new THREE.MeshPhysicalMaterial({ color: 0x1f2a48, roughness: .42, clearcoat: .35, clearcoatRoughness: .4, sheen: .4, sheenColor: new THREE.Color(0x6f7fae) })),
    towel: own(new THREE.MeshPhysicalMaterial({ color: 0xf3f1ec, roughness: 1, sheen: 1, sheenColor: new THREE.Color(0xffffff), sheenRoughness: .8 })),
    teal: own(new THREE.MeshStandardMaterial({ color: 0x0b0f12, emissive: 0x9ff7ee, emissiveIntensity: 3.2 })),
    gold: own(new THREE.MeshStandardMaterial({ color: 0x1a140a, emissive: 0xffb43a, emissiveIntensity: 2.6 })),
    panel: own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e2, emissiveIntensity: 4 })),
    glass: own(new THREE.MeshPhysicalMaterial({ color: 0xdfe9ee, roughness: .04, metalness: 0, transparent: true, opacity: .16, clearcoat: 1, depthWrite: false })),
    fridgeIn: own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xd9f6ff, emissiveIntensity: 1.6 })),
    bottle: own(new THREE.MeshPhysicalMaterial({ color: 0x17c3b2, roughness: .15, transmission: 0, clearcoat: 1, emissive: 0x0e6e66, emissiveIntensity: .6 })),
  };
  M.glass.userData.noAO = true;

  /* ---------------- merged geometry buckets ---------------- */
  const buckets = new Map();
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
  function put(key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = null) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s);
    if (parent) _m.premultiply(parent);
    geo.applyMatrix4(_m);
    if (geo.index === null) geo = geo; // all generators below are indexed
    let b = buckets.get(key); if (!b) buckets.set(key, b = []); b.push(geo);
  }
  const box = (key, w, h, d, x, y, z, ry = 0, parent = null, rx = 0, rz = 0) => put(key, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz, parent);
  const cyl = (key, r, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 12, parent = null, r2 = r) => put(key, new THREE.CylinderGeometry(r, r2, h, seg), x, y, z, rx, ry, rz, parent);

  /* ---------------- room shell ---------------- */
  box('tile', 20, .2, 14, 0, -.1, 0);
  box('ceiling', 20.6, .2, 14.6, 0, H + .1, 0);
  // north wall with tunnel opening x[-1.7,1.7] h 3.6
  box('navyWall', 8.3, H, .3, -5.85, H / 2, -7.15); box('navyWall', 8.3, H, .3, 5.85, H / 2, -7.15); box('navyWall', 3.4, H - 3.6, .3, 0, 3.6 + (H - 3.6) / 2, -7.15);
  // east wall with shower doorway z[-1.3,1.7] h 3.2: navy wainscot 1.3 u, plaster above
  for (const [z0, z1] of [[-7, -1.3], [1.7, 7]]) { const L = z1 - z0, zc = (z0 + z1) / 2; box('navyWall', .3, 1.3, L, 10.15, .65, zc); box('plaster', .3, H - 1.3, L, 10.15, 1.3 + (H - 1.3) / 2, zc); }
  box('plaster', .3, H - 3.2, 3, 10.15, 3.2 + (H - 3.2) / 2, .2);
  box('gold', .02, .03, 5.7, 9.99, 1.32, -4.15); box('gold', .02, .03, 5.3, 9.99, 1.32, 4.35);   // gold pinstripe on the wainscot
  // south wall with exit door x[5.4,8.1] h 3.3
  box('plaster', 15.4, H, .3, -2.3, H / 2, 7.15); box('plaster', 1.9, H, .3, 9.05, H / 2, 7.15); box('plaster', 2.7, H - 3.3, .3, 6.75, 3.3 + (H - 3.3) / 2, 7.15);
  box('dark', 1.3, 3.25, .08, 6.1, 1.63, 6.98); box('dark', 1.3, 3.25, .08, 7.42, 1.63, 6.98);              // double door leaves
  box('steel', .04, .9, .06, 6.68, 1.5, 6.9); box('steel', .04, .9, .06, 6.84, 1.5, 6.9);                   // pull handles
  box('glass', .5, .9, .02, 6.1, 2.3, 6.93); box('glass', .5, .9, .02, 7.42, 2.3, 6.93);
  box('steel', 2.8, .08, .12, 6.75, 3.3, 7.0);
  box('plaster', .3, H, 14.6, -10.15, H / 2, 0);  // west wall (behind lockers)
  // ceiling: three linear luminaires + HVAC slots
  for (const z of [-3.6, 0, 3.6]) { box('dark', 13.2, .08, .56, -.6, H - .04, z); box('panel', 12.8, .03, .36, -.6, H - .085, z); }
  for (const x of [-7.5, 6.5]) for (const z of [-5.2, 5.2]) box('dark', 1.4, .03, .5, x, H - .015, z);
  // sign over the tunnel door (club name, backlit), clock on the east wall
  box('dark', 3.2, .7, .08, 0, 4.08, -6.97);

  /* ---------------- lockers ---------------- */
  const plateTex = own(makeNameplates(squad)), plateEm = own(makeNameplates(squad, true));
  const shirtTex = own(makeShirts(squad, kit));
  plateTex.colorSpace = THREE.SRGBColorSpace; shirtTex.colorSpace = THREE.SRGBColorSpace;
  shirtTex.anisotropy = plateTex.anisotropy = 8;
  M.plate = own(new THREE.MeshStandardMaterial({ map: plateTex, emissiveMap: plateEm, emissive: 0xffffff, emissiveIntensity: 2.2, roughness: .18, metalness: .1 }));
  M.shirt = own(new THREE.MeshPhysicalMaterial({ map: shirtTex, alphaTest: .5, side: THREE.DoubleSide, roughness: .78, sheen: .6, sheenColor: new THREE.Color(0xffffff), sheenRoughness: .5 }));

  const lockerMats = [];
  for (let i = 0; i < 24; i++) {
    const west = i < 12, k = west ? i : i - 12;
    // west wall faces +x (ry=+90deg), south wall faces -z (ry=180deg)
    const pos = west ? [-10 + LD / 2, 0, -6.48 + LW / 2 + k * LW] : [-9.2 + LW / 2 + k * LW, 0, 7 - LD / 2];
    const ry = west ? Math.PI / 2 : Math.PI;
    const P = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
    lockerMats.push(P);
    buildLocker(i, P);
  }
  function buildLocker(i, P) {
    const fz = LD / 2;
    box('oak', .05, LH, LD, -LW / 2 + .025, LH / 2, 0, 0, P); box('oak', .05, LH, LD, LW / 2 - .025, LH / 2, 0, 0, P);
    box('lockerBack', LW - .1, LH - .14, .04, 0, LH / 2 + .07, -fz + .03, 0, P);
    box('oak', LW - .1, .62, LD - .02, 0, LH - .31, -.01, 0, P);                       // top cabinet
    box('oak', LW - .1, .05, LD, 0, LH - .025, 0, 0, P);
    box('teal', LW - .16, .025, .03, 0, LH - .64, fz - .07, 0, P);                       // LED under the cabinet
    box('oak', LW - .1, .05, LD - .06, 0, .52, -.03, 0, P);                             // boot shelf
    box('dark', LW, .14, LD - .05, 0, .07, -.03, 0, P);                                  // kick plate
    cyl('steel', .016, LW - .12, 0, LH - .9, -.02, 0, 0, Math.PI / 2, 8, P);           // hanging rail
    cyl('steel', .012, .14, 0, LH - .97, -.02, 0, 0, 0, 6, P);                          // hanger hook
    box('steel', .5, .02, .02, 0, LH - 1.04, .03, 0, P, 0, 0);                            // hanger bar
    // boots (pair) on the shelf
    box('rubber', .13, .13, .34, -.12, .62, .05, .08, P); box('rubber', .13, .13, .34, .1, .62, .04, -.05, P);
    // nameplate on the cabinet door
    const pg = new THREE.PlaneGeometry(.96, .32); atlasUV(pg, i % 4, Math.floor(i / 4), 4, 6, 2048, 1024, 512, 170);
    put('plate', pg, 0, LH - .32, fz - .005, 0, 0, 0, P);
    // shirt (back view: name + number), draped plane with alpha silhouette
    const sg = shirtGeo(i); atlasUV(sg, i % 6, Math.floor(i / 6), 6, 5, 2048, 2048, 341, 409);
    put('shirt', sg, 0, LH - .92 - .6, .06, 0, 0, 0, P);
  }
  function shirtGeo(i) {
    const g = new THREE.PlaneGeometry(1.0, 1.2, 12, 14), p = g.attributes.position, r = rng(77 + i * 13), ph = r() * 6, ph2 = r() * 6;
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), down = (.6 - y) / 1.2;
      let z = -.16 * Math.pow(Math.abs(x) / .5, 2) * (y > .1 ? 1 : .7);                // wraps around the hanger
      z += (.022 * Math.sin(x * 15 + ph) + .012 * Math.sin(x * 31 + ph2)) * down;       // folds deepen toward the hem
      p.setXYZ(v, x * (1 - .05 * down), y, z);
    }
    g.computeVertexNormals(); return g;
  }
  function atlasUV(g, c, r, cols, rows, W, Hh, cw, ch) {
    const uv = g.attributes.uv;
    for (let v = 0; v < uv.count; v++) uv.setXY(v, (c * cw + uv.getX(v) * cw) / W, 1 - ((r + 1) * ch - uv.getY(v) * ch) / Hh);
  }

  /* ---------------- benches ---------------- */
  function bench(x0, z0, len, alongX) {
    const w = .62, y = .64;
    if (alongX) box('oak', len, .08, w, x0, y, z0); else box('oak', w, .08, len, x0, y, z0);
    const n = Math.max(2, Math.round(len / 2.4) + 1);
    for (let k = 0; k < n; k++) {
      const t = -len / 2 + .3 + k * (len - .6) / (n - 1);
      const [x, z] = alongX ? [x0 + t, z0] : [x0, z0 + t];
      box('steel', alongX ? .06 : w - .08, y - .04, alongX ? w - .08 : .06, x, (y - .04) / 2, z);
    }
    if (alongX) box('teal', len - .4, .02, .02, x0, .1, z0 + w / 2 - .06); else box('teal', .02, .02, len - .4, x0 + w / 2 - .06, .1, z0);
  }
  bench(-8.55, -.5, 11.2, false);
  bench(-2.3, 5.55, 10.6, true);
  // folded towels on the benches
  for (const [x, z] of [[-8.55, -5.2], [-8.55, -1.0], [-8.55, 3.4], [-6.0, 5.55], [-.5, 5.55], [2.2, 5.55]]) box('towel', .42, .1, .32, x, .73, z, .2);

  /* ---------------- tactics board, physio table, fridge, hamper, carpet, clock ---------------- */
  // physio table along x at (6.5, -4.2)
  const PT = [6.5, -4.2];
  box('leather', 2.6, .16, .95, PT[0], 1.0, PT[1]); box('steel', 2.4, .08, .8, PT[0], .88, PT[1]);
  for (const sx of [-1.1, 1.1]) for (const sz of [-.33, .33]) cyl('steel', .04, .86, PT[0] + sx, .43, PT[1] + sz, 0, 0, 0, 8);
  box('steel', 2.2, .04, .7, PT[0], .22, PT[1]);
  cyl('towel', .1, .8, PT[0] - 1.05, 1.17, PT[1], Math.PI / 2, 0, 0, 12);
  box('towel', .5, .06, .4, PT[0] + .7, 1.11, PT[1] + .05, .1);
  // trolley with taping kit next to it
  box('steel', .7, .04, .5, 4.4, .9, -4.3); box('steel', .7, .04, .5, 4.4, .45, -4.3);
  for (const sx of [-.32, .32]) for (const sz of [-.22, .22]) cyl('steel', .02, .9, 4.4 + sx, .45, -4.3 + sz, 0, 0, 0, 6);
  for (let k = 0; k < 5; k++) cyl('towel', .06, .07, 4.2 + k * .1, .955, -4.35 + (k % 2) * .12, 0, 0, 0, 10);
  // drinks fridge (glass front) on the north wall
  const FR = [8.6, -6.45];
  box('dark', 1.5, 2.9, .9, FR[0], 1.45, FR[1]); box('fridgeIn', 1.3, 2.5, .02, FR[0], 1.5, FR[1] + .3);
  box('glass', 1.36, 2.6, .03, FR[0], 1.5, FR[1] + .46);
  for (let s = 0; s < 4; s++) { box('steel', 1.3, .02, .6, FR[0], .55 + s * .6, FR[1]); for (let b = 0; b < 6; b++) cyl('bottle', .055, .32, FR[0] - .5 + b * .2, .72 + s * .6, FR[1] + .15, 0, 0, 0, 8); }
  // kit hamper beside the tunnel door
  box('dark', 1.1, .08, .8, 3.6, .1, -6.1); box('towel', 1.0, .55, .7, 3.6, .45, -6.1);
  for (const sx of [-.53, .53]) box('dark', .04, .9, .8, 3.6 + sx, .5, -6.1);
  // wall clock (east wall)
  cyl('dark', .42, .06, 9.97, 3.5, -4.0, 0, 0, Math.PI / 2, 24); cyl('towel', .37, .02, 9.93, 3.5, -4.0, 0, 0, Math.PI / 2, 24);
  box('dark', .01, .24, .03, 9.91, 3.6, -4.0); box('dark', .01, .03, .3, 9.91, 3.5, -3.88);

  /* ---------------- tunnel ---------------- */
  const tL = -7 - TZ1, tC = (-7 + TZ1) / 2;
  box('tunnelFloor', 4.6, .2, tL + 2, 0, -.1, tC - 1);
  box('tunnelWall', .3, TH, tL, -2.15, TH / 2, tC); box('tunnelWall', .3, TH, tL, 2.15, TH / 2, tC);
  box('concrete', 4.6, .25, tL, 0, TH + .125, tC);
  for (let z = -9; z > TZ1 + 1; z -= 3.3) box('concrete', 4.3, .32, .34, 0, TH - .16, z);       // exposed beams
  for (let z = -10.65; z > TZ1 + 1; z -= 6.6) { cyl('dark', .2, .04, 0, TH - .02, z, 0, 0, 0, 16); cyl('panel', .15, .02, 0, TH - .04, z, 0, 0, 0, 16); }
  // gold LED coves at floor and ceiling, both sides; steel handrail on the east wall
  for (const sx of [-1.97, 1.97]) { box('gold', .04, .04, tL - .4, sx, .06, tC); box('gold', .03, .03, tL - .4, sx * .99, TH - .36, tC); }
  box('steel', .05, .05, tL - 3, 1.92, 1.25, tC - 1); for (let z = -9; z > TZ1 + 2; z -= 4) box('steel', .12, .05, .05, 1.97, 1.25, z);
  // crest wall: recessed dark panel + gold frame on the west wall
  const CZ = -20;
  box('dark', .06, 3.1, 5.4, -1.98, 1.9, CZ);
  box('gold', .03, .035, 5.4, -1.94, .33, CZ); box('gold', .03, .035, 5.4, -1.94, 3.47, CZ);
  box('gold', .03, 3.14, .035, -1.94, 1.9, CZ - 2.7); box('gold', .03, 3.14, .035, -1.94, 1.9, CZ + 2.7);
  // tunnel mouth: concrete portal, short ramp of grass out to the light
  box('concrete', .7, TH + .4, .6, -2.35, (TH + .4) / 2, TZ1); box('concrete', .7, TH + .4, .6, 2.35, (TH + .4) / 2, TZ1); box('concrete', 5.4, .5, .6, 0, TH + .15, TZ1);

  /* ---------------- shower room (x 10..18, z -5..5) ---------------- */
  box('showerFloor', 8, .2, 10, 14, -.1, 0);
  box('ceiling', 8, .2, 10, 14, 3.9, 0);
  box('marble', 8, 3.8, .3, 14, 1.9, -5.15); box('marble', 8, 3.8, .3, 14, 1.9, 5.15); box('marble', .3, 3.8, 10.6, 18.15, 1.9, 0);
  for (const [z0, z1] of [[-5, -1.3], [1.7, 5]]) box('marble', .04, 3.8, z1 - z0, 10.32, 1.9, (z0 + z1) / 2);
  box('marble', .04, .6, 3, 10.32, 3.5, .2);
  box('steel', .5, .02, 9.4, 16.6, .005, 0);                       // floor drain channel
  for (let k = 0; k < 4; k++) {
    const z = -3.75 + k * 2.5;
    cyl('steel', .035, 2.4, 17.92, 1.9, z, 0, 0, 0, 8);
    cyl('steel', .03, .45, 17.75, 3.05, z, 0, 0, Math.PI / 2, 8);
    cyl('steel', .17, .05, 17.55, 3.0, z, 0, 0, 0, 20);
    cyl('steel', .07, .1, 17.92, 1.45, z, 0, 0, Math.PI / 2, 12);
    if (k < 3) box('glass', 1.5, 2.6, .03, 17.2, 1.4, z + 1.25);
  }
  for (let z = -4; z <= 4; z += 1.1) cyl('steel', .025, .12, 10.4, 2.4, z, 0, 0, Math.PI / 2, 6); // towel hooks
  box('oak', .5, .08, 4, 11, .62, -2.9); box('steel', .4, .58, .06, 11, .3, -4.6); box('steel', .4, .58, .06, 11, .3, -1.2);

  /* ---------------- canvas-textured singles: carpet crest, tunnel crest, sign, pitch backdrop ---------------- */
  const crestTex = own(makeCrest(clubName)); crestTex.colorSpace = THREE.SRGBColorSpace;
  const carpetSet = await assets.textureSet('Carpet012', { maps: ['normal', 'roughness'] });
  const carpetM = own(new THREE.MeshStandardMaterial({ map: crestTex, roughness: 1, color: 0xd8d8d8, ...carpetSet }));
  if (carpetSet.normalMap) { carpetSet.normalMap = carpetSet.normalMap.clone(); carpetSet.normalMap.repeat.set(6, 6); carpetSet.normalMap.needsUpdate = true; carpetM.normalMap = own(carpetSet.normalMap); }
  if (carpetSet.roughnessMap) { const t = own(carpetSet.roughnessMap.clone()); t.repeat.set(6, 6); t.needsUpdate = true; carpetM.roughnessMap = t; }
  const carpet = mesh(new THREE.CircleGeometry(2.7, 64), carpetM, -1.2, .012, .3); carpet.rotation.x = -Math.PI / 2; carpet.castShadow = false;
  const crestWall = mesh(new THREE.PlaneGeometry(3.0, 3.0), own(new THREE.MeshStandardMaterial({ map: crestTex, emissiveMap: crestTex, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: .4, transparent: true, alphaTest: .05 })), -1.93, 1.9, CZ);
  crestWall.rotation.y = Math.PI / 2; crestWall.castShadow = false; crestWall.userData.noAO = true;
  const signTex = own(makeSign(clubName)); signTex.colorSpace = THREE.SRGBColorSpace;
  const sign = mesh(new THREE.PlaneGeometry(3.0, .6), own(new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 2.4, roughness: .3 })), 0, 4.08, -6.92);
  sign.castShadow = false;
  const pitchTex = own(makePitch()); pitchTex.colorSpace = THREE.SRGBColorSpace;
  const pitchM = own(new THREE.MeshBasicMaterial({ map: pitchTex, color: new THREE.Color().setRGB(1.25, 1.25, 1.3), toneMapped: true, fog: false }));   // clamp (P2-5)
  const backdrop = mesh(new THREE.PlaneGeometry(44, 22), pitchM, 0, 6, TZ1 - 14); backdrop.castShadow = backdrop.receiveShadow = false; backdrop.userData.noAO = true;
  // fix loop 2 (visual P2-5): the mouth shows the real bowl. One render of the exterior (layer 0) from the stadium's own
  // tunnel canopy (0, 1.7, 26.6) into a HDR target, with an off-axis frustum that matches this 44 x 22 card seen from the
  // mouth; refreshed when the time of day changes. The painted card stays as the fallback.
  let bowlRT = null;
  const renderBowl = () => {
    const R = ctx.renderer || (ctx.engine && ctx.engine.renderer); if (!R || !ctx.scene) return;
    try {
      if (!bowlRT) { bowlRT = own(new THREE.WebGLRenderTarget(LOW ? 1024 : 2048, LOW ? 512 : 1024, { type: THREE.HalfFloatType })); bowlRT.texture.colorSpace = THREE.LinearSRGBColorSpace; }
      const cam = new THREE.PerspectiveCamera(); cam.layers.set(0); cam.position.set(0, 1.7, 26.6); cam.lookAt(0, 1.7, 0); cam.updateMatrixWorld(true);
      const k = 1 / 14, eye = 1.7; cam.projectionMatrix.makePerspective(-22 * k, 22 * k, (17 - eye) * k, (-5 - eye) * k, .5, 600); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      const prev = R.getRenderTarget(), had = group.parent; if (had) had.remove(group);
      R.setRenderTarget(bowlRT); R.clear(); R.render(ctx.scene, cam); R.setRenderTarget(prev); if (had) had.add(group);
      pitchM.map = bowlRT.texture; pitchM.color.setRGB(1, 1, 1); pitchM.needsUpdate = true;
    } catch (e) { console.warn('[locker-room] bowl view', e); }
  };
  renderBowl();
  const grassM = own(assets.pbr('Grass004', { color: 0x3e8a3f, roughness: .9, worldUV: 3 }));
  const grass = mesh(new THREE.PlaneGeometry(30, 14), grassM, 0, .01, TZ1 - 7); grass.rotation.x = -Math.PI / 2;
  // light shafts spilling from the mouth (additive, no depth write)
  const shaftTex = own(gradientTex('shaft'));
  const shaftM = own(new THREE.MeshBasicMaterial({ map: shaftTex, color: 0xcfdcff, transparent: true, opacity: HI ? .09 : .06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  for (const [x, ry] of [[-.9, .05], [.2, -.03], [1.1, .08]]) {
    const s = mesh(new THREE.PlaneGeometry(2.2, 14), shaftM, x, 1.9, TZ1 + 6.5); s.rotation.set(-Math.PI / 2 + .16, 0, ry); s.castShadow = s.receiveShadow = false; s.userData.noAO = true; s.renderOrder = 2; s.visible = false; // user request 2026-12-18: no sunlight (tunnel light shafts off)
  }
  const glow = mesh(new THREE.PlaneGeometry(5, 4.4), own(new THREE.MeshBasicMaterial({ map: own(gradientTex('radial')), color: new THREE.Color().setRGB(1.1, 1.15, 1.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })), 0, 1.9, TZ1 - .4);
  glow.castShadow = glow.receiveShadow = false; glow.userData.noAO = true;

  /* ---------------- contact shadows (baked-looking AO decals) ---------------- */
  const aoStrip = own(gradientTex('strip')), aoBlob = own(gradientTex('radial'));
  const aoM = own(new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: aoStrip, transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  const blobM = own(new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: aoBlob, transparent: true, opacity: .55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  const aoGeos = [], blobGeos = [];
  // strip: v=1 at the dark edge. len along the edge, w into the room, edge position, yaw so the dark edge faces the wall
  const strip = (len, w, x, z, ry, y = .004) => { const g = new THREE.PlaneGeometry(len, w); g.rotateX(-Math.PI / 2); g.translate(0, 0, -w / 2); g.rotateY(ry); g.translate(x, y, z); aoGeos.push(g); };
  strip(12.96, .9, -9.2, -.02, -Math.PI / 2);          // west locker fronts (dark edge at x=-9.2)
  strip(12.96, .9, -2.72, 6.2, Math.PI);                // south locker fronts
  strip(20, .7, 0, -7, 0); strip(13.6, .7, 10, 0, Math.PI / 2);
  strip(tL, .5, -2, tC, -Math.PI / 2); strip(tL, .5, 2, tC, Math.PI / 2);
  strip(10, .5, 14, -5, 0); strip(10, .5, 14, 5, Math.PI); strip(10, .5, 18, 0, Math.PI / 2);
  const blob = (w, d, x, z) => { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); g.translate(x, .006, z); blobGeos.push(g); };
  blob(1.3, 11.8, -8.55, -.5); blob(11.2, 1.3, -2.3, 5.55); blob(3.2, 1.6, PT[0], PT[1]); blob(2.0, 1.5, FR[0], FR[1] + .3); blob(1.4, 1.1, 3.6, -6.1); blob(1.0, .9, 4.4, -4.3);
  const aoMesh = mesh(BGU.mergeGeometries(aoGeos), aoM, 0, 0, 0); aoMesh.castShadow = aoMesh.receiveShadow = false; aoMesh.userData.noAO = true; aoMesh.renderOrder = 1;
  const blobMesh = mesh(BGU.mergeGeometries(blobGeos), blobM, 0, 0, 0); blobMesh.castShadow = blobMesh.receiveShadow = false; blobMesh.userData.noAO = true; blobMesh.renderOrder = 1;
  aoGeos.forEach(g => g.dispose()); blobGeos.forEach(g => g.dispose());

  /* ---------------- flush buckets: one mesh per material ---------------- */
  const noShadowCast = new Set(['panel', 'teal', 'gold', 'glass', 'fridgeIn', 'plate', 'tile', 'showerFloor', 'tunnelFloor', 'ceiling']);
  for (const [key, geos] of buckets) {
    const merged = BGU.mergeGeometries(geos.map(g => g.index ? g : g), false); geos.forEach(g => g.dispose());
    if (!merged) { console.warn('[locker-room] merge failed', key); continue; }
    const m = mesh(merged, M[key], 0, 0, 0); m.name = 'lr-' + key;
    m.castShadow = !noShadowCast.has(key); m.receiveShadow = key !== 'panel' && key !== 'glass';
    if (key === 'glass' || key === 'panel' || key === 'teal' || key === 'gold') m.userData.noAO = true;
    if (key === 'glass') m.renderOrder = 3;
  }
  function mesh(geo, mat, x, y, z) { own(geo); const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; group.add(m); return m; }

  /* ---------------- tactics board (Poly Haven model) with the formation chalked on ---------------- */
  const TB = [-5.0, -6.15];
  const chalkTex = own(makeChalk(squad.formation)); chalkTex.colorSpace = THREE.SRGBColorSpace;
  let board = null;
  try {
    board = await assets.polyhaven('standing_chalkboard_01');
    if (board) {
      board.scale.setScalar(1.9); board.position.set(TB[0], 0, TB[1]); group.add(board);
      board.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (/_board$/i.test(o.material && o.material.name || '')) { const g = own(o.geometry.clone()), P = g.attributes.position, uv = g.attributes.uv; g.computeBoundingBox(); const bb = g.boundingBox;   // planar UVs: the whole chalk drawing on each face
            for (let k = 0; k < P.count; k++) uv.setXY(k, (P.getX(k) - bb.min.x) / (bb.max.x - bb.min.x), (P.getY(k) - bb.min.y) / (bb.max.y - bb.min.y));
            uv.needsUpdate = true; o.geometry = g;
            o.material = M.board = own(new THREE.MeshStandardMaterial({ map: chalkTex, roughness: .92, color: 0xffffff })); } } });
    }
  } catch (e) { console.warn('[locker-room] chalkboard', e); }
  if (!board) { // fallback: wall-mounted board
    const b = mesh(new THREE.PlaneGeometry(2.6, 1.8), own(new THREE.MeshStandardMaterial({ map: chalkTex, roughness: .9 })), TB[0], 2.1, -6.98); b.castShadow = false;
  }

  /* ---------------- interiors pass 2026-12-28: set dressing (no colliders moved; everything sits on existing footprints,
     in the wall bands or overhead) ---------------- */
  {
    const K = DR.makeKit(THREE, group, { seed: 41, artSize: 512, litSize: 1024, glowI: 2.4 }); owned.add(K); const P = DR.PAL, at = K.at;
    // padded bench cushions (navy leather, teal piping), segmented; seat height for SIT stays at .68 (cushion top .72)
    for (let k = 0; k < 8; k++) { const z = -5.95 + k * 1.37; K.root.box(K.M.satin, P.navy, .54, .05, 1.3, -8.55, .705, z, .02); }
    for (let k = 0; k < 8; k++) { const x = -7.4 + k * 1.31; K.root.box(K.M.satin, P.navy, 1.24, .05, .54, x, .705, 5.55, .02); }
    K.root.box(K.M.teal, 0, .01, .012, 11.0, -8.55 + .275, .69, -.5); K.root.box(K.M.teal, 0, 10.4, .012, .01, -2.3, .69, 5.55 - .275);
    // locker crown: navy fascia with a gold reveal over both runs
    K.root.box(K.M.satin, P.navyD, .12, .5, 12.98, -9.2 + .06, 3.28, 0, .03); K.root.box(K.M.glow, 0, .02, .015, 12.8, -9.2 + .13, 3.04, 0);
    K.root.box(K.M.satin, P.navyD, 12.98, .5, .12, -9.2 + 6.48, 3.28, 6.2 - .06, .03); K.root.box(K.M.glow, 0, 12.8, .015, .02, -9.2 + 6.48, 3.04, 6.2 - .13);
    K.root.box(K.M.paint, 0xe9dfcf, .9, .06, 12.98, -9.6, 3.56, 0); K.root.box(K.M.paint, 0xe9dfcf, 12.98, .06, .9, -2.72, 3.56, 6.6);
    // north wall behind the physio corner: oak slat panelling with a lit cap
    DR.panelWall(K, at(6.0, 0, -7.0), 3.4, 3.3, { color: P.oak, gap: P.walnutD, board: .2 });
    DR.panelWall(K, at(-5.45, 0, -7.0), 7.1, 3.3, { color: 0x2c3a5e, gap: P.navyD, board: .26 });   // fluted navy wall behind the tactics board
    // east wall: acoustic felt panels above the wainscot (clear of the clock)
    [[2.6, P.tealD], [4.1, P.sageD], [5.6, P.navy]].forEach(([z, c]) => K.root.box(K.M.paint, c, .06, 1.7, 1.3, 9.97, 2.6, z, .05));
    // ceiling: round coffer ring over the crest carpet (between the luminaires) with a warm reveal
    K.root.torus(K.M.satin, P.navyD, 2.9, .09, -1.2, H - .06, .3, Math.PI / 2); K.root.torus(K.M.glow, 0, 2.72, .02, -1.2, H - .1, .3, Math.PI / 2);
    // tunnel: rubber runner with teal edge lines (flush), lit club-stripe panels above the east handrail
    K.root.box(K.M.paint, 0x2b303b, 2.4, .012, -7 - TZ1 - 2.5, 0, .006, (-7 + TZ1) / 2 - .4);
    for (const sx of [-1.25, 1.25]) K.root.box(K.M.teal, 0, .05, .014, -7 - TZ1 - 3, sx, .008, (-7 + TZ1) / 2 - .4);
    const stripe = K.lit().cell(128, 320, (g, W2, H2) => { const gr = g.createLinearGradient(0, 0, 0, H2); gr.addColorStop(0, '#1b2540'); gr.addColorStop(1, '#0f3f4a'); g.fillStyle = gr; g.fillRect(0, 0, W2, H2);
      g.fillStyle = '#17c3b2'; g.fillRect(W2 * .18, 0, W2 * .14, H2); g.fillStyle = '#ffc857'; g.fillRect(W2 * .42, 0, W2 * .06, H2); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(W2 * .58, 0, W2 * .03, H2); });
    for (const z of [-13.5, -26.5, -33]) { const q = at(2.0, 2.35, z, -Math.PI / 2); q.box(K.M.metal, P.charcoal, .9, 1.9, .06, 0, 0, .03, .02); q.quad(K.lit().m, stripe, .8, 1.8, 0, 0, .065); }
    K.flush();
  }

  /* ---------------- lighting ---------------- */
  if (HI) RectAreaLightUniformsLib.init();
  const W = new THREE.Vector3();
  const toWorld = (x, y, z) => W.set(OX + x, OY + y, OZ + z).clone();
  group.add(new THREE.HemisphereLight(0xf3efe6, 0x2a2622, LOW ? .55 : .3));
  if (HI) {
    for (const z of [-3.6, 0, 3.6]) { const L = new THREE.RectAreaLight(0xfff1de, 9, 12.8, .36); L.position.set(-.6, H - .1, z); group.add(L); L.lookAt(toWorld(-.6, 0, z)); }
    // soft wash on the locker rows from the cabinet LEDs
    if (CINE) {   // cinematic only: soft wash on the locker rows from the cabinet LEDs (two extra area lights cost ~8 fps on High)
      const wW = new THREE.RectAreaLight(0xcff8ff, 5, 12.9, .3); wW.position.set(-9.0, LH - .7, -.02); group.add(wW); wW.lookAt(toWorld(-9.3, .6, -.02));
      const wS = new THREE.RectAreaLight(0xcff8ff, 5, 12.9, .3); wS.position.set(-2.72, LH - .7, 6.4); group.add(wS); wS.lookAt(toWorld(-2.72, .6, 6.7));
    }
    const tm = new THREE.RectAreaLight(0xe4ecff, 4, 4, 3.6); tm.position.set(0, 1.9, TZ1 + .2); group.add(tm); tm.lookAt(toWorld(0, 1.4, -20));
  } else {
    for (const x of [-5.5, 3.5]) { const L = new THREE.PointLight(0xfff1de, 22, 0, 2); L.position.set(x, H - .6, 0); group.add(L); }
    const L2 = new THREE.PointLight(0xcff8ff, 6, 0, 2); L2.position.set(-6.5, 2.2, 3.5); group.add(L2);
  }
  const key = new THREE.SpotLight(0xfff0dc, LOW ? 40 : 55, 0, 1.15, .9, 2); key.position.set(-2.5, H - .2, .8); key.target.position.set(-4.5, 0, 1.6);
  group.add(key, key.target);
  if (!LOW) { key.castShadow = true; key.shadow.mapSize.setScalar(CINE ? 2048 : 1024); key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = CINE ? 6 : 4; key.shadow.camera.near = .5; key.shadow.camera.far = 14; }
  // tunnel downlights (warm), crest light, floodlight spill from the pitch
  const tz = LOW ? [-14, -28] : CINE ? [-10.65, -17.25, -23.85, -30.45, -37.05] : [-12, -23.85, -35];
  for (const z of tz) { const L = new THREE.PointLight(0xffd9a8, LOW ? 14 : CINE ? 7 : 10, 0, 2); L.position.set(0, TH - .4, z); group.add(L); }
  const cl = new THREE.PointLight(0xffc857, 4, 0, 2); cl.position.set(-.8, 2.2, CZ); group.add(cl);
  const flood = new THREE.SpotLight(0xdfe8ff, 1100, 0, .42, .6, 2); flood.position.set(0, 7, TZ1 - 12); flood.target.position.set(0, 0, -16);
  group.add(flood, flood.target);
  if (CINE) { flood.castShadow = true; flood.shadow.mapSize.setScalar(CINE ? 2048 : 1024); flood.shadow.bias = -.0003; flood.shadow.normalBias = .03; flood.shadow.camera.near = 4; flood.shadow.camera.far = 50; }
  // showers + fridge
  for (const z of [-2.2, 2.4]) { const L = new THREE.PointLight(0xeaf2ff, 10, 0, 2); L.position.set(14.2, 3.4, z); group.add(L); }
  const fl = new THREE.PointLight(0xcff6ff, 2.5, 0, 2); fl.position.set(FR[0], 1.5, FR[1] + 1); group.add(fl);

  /* ---------------- interior environment map (PMREM of a simplified light rig) ---------------- */
  let envRT = null;
  try { envRT = buildEnv(THREE, ctx.renderer); } catch (e) { console.warn('[locker-room] env', e); }

  /* ---------------- players (ctx.characters, built by game-character-animator) ---------------- */
  const actors = [];
  const SEATS = [   // ordered by priority: the first N (per tier) are spawned
    { x: -8.5, z: -4.3, ry: Math.PI / 2, pose: 'sit', slot: 2 }, { x: -4.3, z: -3.4, ry: Math.PI, pose: 'idle', slot: 9, walker: true },
    { x: -2.0, z: 5.5, ry: Math.PI, pose: 'sit', slot: 18 }, { x: -5.9, z: -3.8, ry: Math.PI * .92, pose: 'idle', slot: 10, walker: true },
    { x: -8.5, z: 1.1, ry: Math.PI / 2, pose: 'sit', slot: 6 }, { x: -8.5, z: -1.6, ry: Math.PI / 2, pose: 'sit', slot: 4 },
    { x: -8.5, z: 3.8, ry: Math.PI / 2, pose: 'sit', slot: 8 }, { x: .8, z: 5.5, ry: Math.PI, pose: 'sit', slot: 21 },
    { x: -3.0, z: -2.4, ry: Math.PI * 1.05, pose: 'idle', slot: 1, walker: true }, { x: -5.2, z: 5.5, ry: Math.PI, pose: 'sit', slot: 15 },
    { x: 5.8, z: -3.0, ry: Math.PI * .5, pose: 'idle', slot: 0, walker: true }, { x: -8.5, z: -3.0, ry: Math.PI / 2, pose: 'sit', slot: 13 },
  ];
  const nActors = { low: 2, medium: 3, high: 3, cinematic: 10 }[tier] ?? 3;   // fix loop 2: High 3 rigs (tri budget)   // ~15K tris per rig: High stays near the 80K room budget
  const FACE = Math.PI;   // characters.js rigs face -z; SEATS give the facing direction as a +z yaw
  const spawnFn = ctx.characters && (ctx.characters.spawn || ctx.characters.spawnPlayer);
  if (typeof spawnFn === 'function') {
    for (let k = 0; k < Math.min(nActors, SEATS.length); k++) {
      const s = SEATS[k], pl = squad.players[s.alt ?? s.slot] || squad.players[k];
      try {
        const o = await spawnFn.call(ctx.characters, pl.gk ? 'home-gk' : 'home', { team: 'home', kit: pl.gk ? 'home-gk' : 'home', shirt: pl.gk ? kit.gk : kit.shirt, shorts: kit.shorts, number: pl.num, name: pl.name, pose: s.pose, anim: s.pose, seatHeight: .64, seed: hash(pl.name), context: 'locker-room' });
        if (!o || !o.isObject3D) continue;
        o.position.set(s.x, s.pose === 'sit' ? .1 : 0, s.z); o.rotation.y = s.ry + FACE; group.add(o);
        o.traverse(c => { if (c.isMesh) c.castShadow = c.receiveShadow = true; });
        actors.push({ o, s, home: [s.x, s.z, s.ry] });
      } catch (e) { console.warn('[locker-room] spawn', e); break; }
    }
  }
  // characters.js spawn API: g.userData.setPose(state) / setSpeed(u per s) blend idle -> walk; the module updates the rig itself
  const setAnim = (o, name) => { try { if (name === 'walk') { o.userData.setPose && o.userData.setPose('Idle_Loop'); o.userData.setSpeed && o.userData.setSpeed(3.4); } else { o.userData.setSpeed && o.userData.setSpeed(0); o.userData.setPose && o.userData.setPose(name); } } catch (e) { /* optional */ } };

  /* ---------------- stadium noise bed (muffled in the room, opens up toward the mouth) ---------------- */
  const sound = startCrowd(ctx);

  /* ---------------- walk-out (tactics board or tunnel) ---------------- */
  const loc = (x, y, z) => [OX + x, OY + y, OZ + z];
  const WALK = [ // camera keys, world space; starts at the locker room side of the tunnel door (brief: 35 mm handheld, tunnel 24 mm)
    { t: 0, pos: loc(-.9, 1.95, -3.6), look: loc(0, 1.7, -14), fov: 37.8 },
    { t: .35, pos: loc(.5, 1.85, -9.5), look: loc(0, 1.75, -26), fov: 45 },
    { t: .75, pos: loc(-.4, 1.8, -24), look: loc(0, 2.0, TZ1 - 6), fov: 53.1 },
    { t: 1, pos: loc(0, 1.75, -33.5), look: loc(0, 2.4, TZ1 - 14), fov: 53.1 },
  ];
  let walk = null;
  const cam = ctx.camera, _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function startWalkout(c) {
    if (walk) return;
    const dur = RM ? 1.1 : 3.6;
    const go = () => { walk = null; try { ctx.engine && ctx.engine.setExposure && ctx.engine.setExposure(1); } catch (e) { } (c || ctx).playMatch({ from: 'locker-room' }); };
    if (ctx.cameras && typeof ctx.cameras.lockerWalkout === 'function') {
      try { if (ctx.cameras.lockerWalkout({ path: WALK, duration: dur, actors: actors.map(a => a.o), done: go }) !== false) { walk = { ext: true }; return; } } catch (e) { console.warn('[locker-room] cameras.lockerWalkout', e); }
    }
    walk = { t: 0, dur, go, savedFov: cam.fov };
    actors.forEach((a, k) => { if (a.s.walker || a.s.pose === 'sit') { a.walk = { delay: a.s.walker ? 0 : .25 + k * .05, lane: (k % 2 ? .7 : -.7) }; setAnim(a.o, 'walk'); } });
  }
  function samplePath(u) {
    let i = 0; while (i < WALK.length - 2 && u > WALK[i + 1].t) i++;
    const A = WALK[i], B = WALK[i + 1], k = Math.min(1, Math.max(0, (u - A.t) / (B.t - A.t))), s = k * k * (3 - 2 * k);
    _a.fromArray(A.pos).lerp(_b.fromArray(B.pos), s); const pos = _a.clone();
    _a.fromArray(A.look).lerp(_b.fromArray(B.look), s);
    return { pos, look: _a.clone(), fov: A.fov + (B.fov - A.fov) * s };
  }

  const ox = OX, oz = OZ, w = (x0, x1, z0, z1) => ({ minX: ox + x0, maxX: ox + x1, minZ: oz + z0, maxZ: oz + z1 });
  const useWalk = c => startWalkout(c);
  let mouthAdapted = false;
  return {
    group,
    spawn: { x: ox + 6.75, y: OY, z: oz + 4.4, yaw: 0 },
    exits: [{ x: ox + 6.75, z: oz + 6.2, r: 1.6, label: 'Back outside' }],
    // sittable bench places for main.js SIT (the ones this tier's players do not use)
    seats: SEATS.slice(Math.min(nActors, actors.length || nActors)).filter(s => s.pose === 'sit').map(s => ({ id: 'bench-' + s.slot, x: ox + s.x, y: OY + .68, z: oz + s.z, yaw: s.ry + Math.PI, floor: OY })),
    triggers: [
      { id: 'tactics', x: ox + TB[0], z: oz + TB[1] + 1.6, r: 1.9, label: 'Team talk and kick off', onUse: useWalk },
      { id: 'tunnel', x: ox, z: oz - 6.4, r: 1.8, label: 'Lead the team out', onUse: useWalk },
      { id: 'tunnel-mouth', x: ox, z: oz + TZ1 + 2.5, r: 2.2, label: 'Walk out onto the pitch', onUse: useWalk },
      { id: 'physio', x: ox + PT[0], z: oz + PT[1] + 1.3, r: 1.7, label: 'Squad and training', panel: 'training' },
    ],
    cameras: {
      'lockers-wide': { pos: loc(8.6, 2.6, 4.4), look: loc(-6.5, 1.4, -1.5), fov: 53.1 },
      'lockers-35': { pos: loc(-3.5, 1.7, 1.0), look: loc(-9.4, 1.7, -2.2), fov: 37.8 },
      'tactics': { pos: loc(-3.2, 2.0, -1.5), look: loc(-5.0, 1.7, -6.1), fov: 37.8 },
      'physio': { pos: loc(3.2, 2.3, -.8), look: loc(6.8, .9, -4.6), fov: 45 },
      'showers': { pos: loc(11.0, 2.0, 4.2), look: loc(17.5, 1.4, -2.5), fov: 53.1 },
      'tunnel': { pos: loc(0.3, 1.8, -9.5), look: loc(0, 1.9, -30), fov: 53.1 },
      'walkout-start': { pos: WALK[0].pos, look: WALK[0].look, fov: WALK[0].fov },
      'walkout-end': { pos: WALK[3].pos, look: WALK[3].look, fov: WALK[3].fov },
    },
    walkout: { keys: WALK, duration: RM ? 1.1 : 3.6 },   // for cameras.js (cameras.lockerWalkout) and capture shot lists
    bounds: [w(-9.2, 9.8, -6.8, 6.85), w(-1.9, 1.9, TZ1 + .4, -5.0), w(8.5, 11.5, -1.3, 1.7), w(10.2, 17.6, -4.8, 4.8)],
    colliders: [
      { x: ox + PT[0], z: oz + PT[1], hw: 1.35, hd: .55 }, { x: ox + 4.4, z: oz - 4.3, hw: .4, hd: .3 },
      { x: ox + TB[0], z: oz + TB[1], hw: .95, hd: .75 }, { x: ox + FR[0], z: oz + FR[1], hw: .8, hd: .5 }, { x: ox + 3.6, z: oz - 6.1, hw: .6, hd: .45 },
      { x: ox + 17.2, z: oz - 2.5, hw: .8, hd: .05 }, { x: ox + 17.2, z: oz, hw: .8, hd: .05 }, { x: ox + 17.2, z: oz + 2.5, hw: .8, hd: .05 },
      { x: ox + 11, z: oz - 2.9, hw: .3, hd: 2.0 },
      { x: ox - 8.7, z: oz - .7, hw: .55, hd: 5.9 }, { x: ox - 2.7, z: oz + 6.05, hw: 6.55, hd: .85 },   // benches + locker fronts
    ],
    ceiling: OY + TH,
    windowView: false, envIntensity: LOW ? .55 : .45, environment: envRT ? envRT.texture : null, exposure: 1.0, fov: 53.13,
    camBack: 3.5, camUp: 2,
    squad,                       // display data (names, numbers) for other modules
    update(dt, t) {
      sound && sound.update(ctx.refs && ctx.refs.player, OZ);
      if (!walk) { // static cameras near the mouth (walkout-end, capture) get the adapted exposure too, ramped over 1.2 s
        const near = cam.position.z - OZ < TZ1 + 16, E = ctx.engine;
        if (near !== mouthAdapted && E && E.rampExposure) { mouthAdapted = near; E.rampExposure(near ? .7 : 1, 1.2); }
      }
      if (walk && !walk.ext) {
        walk.t += dt; const u = Math.min(1, walk.t / walk.dur);
        const p = RM ? (u < .5 ? { pos: _a.fromArray(WALK[1].pos).clone(), look: _b.fromArray(WALK[1].look).clone(), fov: WALK[1].fov } : { pos: _a.fromArray(WALK[3].pos).clone(), look: _b.fromArray(WALK[3].look).clone(), fov: WALK[3].fov }) : samplePath(u);
        if (!RM) p.pos.y += Math.sin(t * 7.1) * .012 + Math.sin(t * 2.3) * .02;          // gentle handheld
        cam.position.copy(p.pos); cam.lookAt(p.look); if (Math.abs(cam.fov - p.fov) > .01) { cam.fov = p.fov; cam.updateProjectionMatrix(); }
        try { ctx.engine && ctx.engine.setExposure && ctx.engine.setExposure(1 - .3 * u * u * (3 - 2 * u)); } catch (e) { }   // fix loop 1 (P2-5): eyes adapt to the floodlight, no white card
        for (const a of actors) {
          if (!a.walk) continue; const tt = Math.max(0, walk.t - a.walk.delay);
          if (!tt) continue;
          const tx = a.walk.lane, tzz = -6.5 - tt * 3.4; const o = a.o;
          const dx = tx - o.position.x, dz = tzz - o.position.z, d = Math.hypot(dx, dz);
          if (d > .05) { const sp = Math.min(d, 4.2 * dt * 3); o.position.x += dx / d * Math.min(sp, d); o.position.z += dz / d * Math.min(sp, d); o.rotation.y = Math.atan2(dx, dz) + FACE; if (o.position.y) o.position.y = 0; }
        }
        if (walk.t >= walk.dur) walk.go();
      }
    },
    dispose() {
      try { ctx.engine && ctx.engine.setExposure && ctx.engine.setExposure(1); } catch (e) { }
      if (walk && walk.savedFov) { cam.fov = walk.savedFov; cam.updateProjectionMatrix(); }
      walk = null;
      sound && sound.stop();
      for (const a of actors) group.remove(a.o);   // characters.js frees rigs that lose their parent for 2 s
      group.traverse(o => { if (o.isLight && o.dispose) o.dispose(); });
      owned.forEach(x => { try { x.dispose && x.dispose(); } catch (e) { } });
      if (envRT) envRT.dispose();
      owned.clear();
    },
  };

  /* =============================== helpers =============================== */
  function gradientTex(kind) {
    const c = document.createElement('canvas'); c.width = kind === 'strip' ? 4 : 128; c.height = kind === 'strip' ? 64 : 128; const g = c.getContext('2d');
    if (kind === 'strip') { const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, '#fff'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = '#000'; g.fillRect(0, 0, 4, 64); g.fillStyle = gr; g.fillRect(0, 0, 4, 64); }
    else if (kind === 'radial') { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, '#fff'); gr.addColorStop(.45, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
    else { // shaft: bright at the mouth end (top, v=1), fading along its length and to both sides
      const gy = g.createLinearGradient(0, 0, 0, 128); gy.addColorStop(0, 'rgba(255,255,255,1)'); gy.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gy; g.fillRect(0, 0, 128, 128);
      g.globalCompositeOperation = 'destination-in'; const gx = g.createLinearGradient(0, 0, 128, 0); gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(.5, 'rgba(0,0,0,1)'); gx.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gx; g.fillRect(0, 0, 128, 128);
    }
    const t = new THREE.CanvasTexture(c); if (kind === 'strip') { t.colorSpace = THREE.NoColorSpace; } return t;
  }

  function makeNameplates(sq, emissive = false) {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const g = c.getContext('2d');
    g.fillStyle = emissive ? '#000' : '#0b1222'; g.fillRect(0, 0, 2048, 1024);
    sq.players.forEach((p, i) => {
      const x = (i % 4) * 512, y = Math.floor(i / 4) * 170;
      g.save(); g.translate(x, y);
      if (!emissive) { const gr = g.createLinearGradient(0, 0, 0, 170); gr.addColorStop(0, '#16213a'); gr.addColorStop(1, '#090f1c'); g.fillStyle = gr; g.fillRect(4, 4, 504, 162); g.strokeStyle = '#2c3a5c'; g.lineWidth = 3; g.strokeRect(6, 6, 500, 158); }
      // teal light line along the bottom edge
      g.fillStyle = emissive ? '#59e8da' : '#17c3b2'; g.fillRect(14, 148, 484, 6);
      g.textBaseline = 'middle';
      g.fillStyle = emissive ? '#a5853c' : '#ffc857'; g.font = '400 112px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.fillText(String(p.num), 92, 80);
      g.fillStyle = emissive ? '#2a6f69' : '#17c3b2'; g.fillRect(170, 28, 3, 108);
      g.textAlign = 'left'; g.fillStyle = emissive ? '#9a9a9a' : '#f4f1ea'; g.font = '700 58px Barlow, Arial, sans-serif';
      const nm = p.name.toUpperCase(); let fs = 58; while (g.measureText(nm).width > 300 && fs > 30) { fs -= 2; g.font = `700 ${fs}px Barlow, Arial, sans-serif`; }
      g.fillText(nm, 194, 68);
      g.font = '600 26px Barlow, Arial, sans-serif'; g.fillStyle = emissive ? '#3b8c85' : '#7fd8cf'; g.fillText(p.pos + (p.captain ? '  ·  C' : ''), 196, 116);
      if (p.star) { g.fillStyle = emissive ? '#a5853c' : '#ffc857'; star(g, 470, 40, 16); }
      g.restore();
    });
    const t = new THREE.CanvasTexture(c); if (emissive) t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function star(g, x, y, r) { g.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * .45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill(); }

  function makeShirts(sq, kt) {
    const W = 2048, Hh = 2048, cw = 341, ch = 409; const c = document.createElement('canvas'); c.width = W; c.height = Hh; const g = c.getContext('2d');
    g.clearRect(0, 0, W, Hh);
    sq.players.forEach((p, i) => {
      const x0 = (i % 6) * cw, y0 = Math.floor(i / 6) * ch; const base = p.gk ? kt.gk : kt.shirt, trim = p.gk ? NAVY : GOLD;
      g.save(); g.translate(x0, y0); g.scale(cw, ch);
      const path = () => { g.beginPath(); g.moveTo(.38, .07); g.quadraticCurveTo(.5, .1, .62, .07); g.lineTo(.8, .11); g.lineTo(.985, .33); g.lineTo(.875, .45); g.lineTo(.78, .34); g.lineTo(.79, .965); g.quadraticCurveTo(.5, .985, .21, .965); g.lineTo(.22, .34); g.lineTo(.125, .45); g.lineTo(.015, .33); g.lineTo(.2, .11); g.closePath(); };
      path(); g.fillStyle = hex(base); g.fill();
      g.save(); path(); g.clip();
      // tonal pinstripes + side shading + fabric noise
      g.globalAlpha = .07; g.fillStyle = '#fff'; for (let s = .2; s < .8; s += .035) g.fillRect(s, 0, .006, 1);
      g.globalAlpha = 1; const sh = g.createLinearGradient(0, 0, 1, 0); sh.addColorStop(0, 'rgba(0,0,0,.28)'); sh.addColorStop(.25, 'rgba(0,0,0,0)'); sh.addColorStop(.75, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = sh; g.fillRect(0, 0, 1, 1);
      const r = rng(hash(p.name)); g.fillStyle = 'rgba(255,255,255,.035)'; for (let k = 0; k < 400; k++) g.fillRect(r(), r(), .004, .003);
      // sleeve cuffs + collar
      g.strokeStyle = hex(trim); g.lineWidth = .028; g.beginPath(); g.moveTo(.975, .345); g.lineTo(.885, .44); g.moveTo(.025, .345); g.lineTo(.115, .44); g.stroke();
      g.lineWidth = .03; g.beginPath(); g.moveTo(.37, .075); g.quadraticCurveTo(.5, .115, .63, .075); g.stroke();
      g.restore();
      g.restore();
      // name + number (pixel space for crisp text)
      g.save(); g.translate(x0, y0); g.textAlign = 'center'; g.textBaseline = 'middle';
      const nm = p.name.toUpperCase(); let fs = 34; g.font = `700 ${fs}px Barlow, Arial, sans-serif`; while (g.measureText(nm).width > cw * .5 && fs > 18) { fs -= 1; g.font = `700 ${fs}px Barlow, Arial, sans-serif`; }
      const txt = p.gk ? '#ffffff' : '#ffffff', edge = hex(p.gk ? NAVY : NAVY);
      g.fillStyle = txt; g.fillText(nm, cw / 2, ch * .25);
      g.font = '400 150px Anton, Impact, sans-serif'; g.lineWidth = 8; g.strokeStyle = edge; g.strokeText(String(p.num), cw / 2, ch * .55);
      g.fillStyle = txt; g.fillText(String(p.num), cw / 2, ch * .55);
      g.lineWidth = 2.5; g.strokeStyle = hex(GOLD); g.strokeText(String(p.num), cw / 2, ch * .55);
      g.restore();
    });
    return new THREE.CanvasTexture(c);
  }

  function drawCrest(g, s, name) { // original crest: shield, harbour waves, lighthouse with two beams, club name banner
    g.save(); g.scale(s / 1024, s / 1024);
    const shield = () => { g.beginPath(); g.moveTo(512, 70); g.bezierCurveTo(660, 120, 780, 120, 850, 110); g.lineTo(850, 470); g.bezierCurveTo(850, 700, 680, 850, 512, 940); g.bezierCurveTo(344, 850, 174, 700, 174, 470); g.lineTo(174, 110); g.bezierCurveTo(244, 120, 364, 120, 512, 70); g.closePath(); };
    shield(); g.fillStyle = '#ffc857'; g.fill();
    g.save(); g.translate(512, 505); g.scale(.92, .92); g.translate(-512, -505); shield(); g.fillStyle = '#1b2540'; g.fill(); g.clip();
    // beams
    g.fillStyle = 'rgba(255,200,87,.33)'; g.beginPath(); g.moveTo(512, 380); g.lineTo(120, 230); g.lineTo(120, 330); g.closePath(); g.fill(); g.beginPath(); g.moveTo(512, 380); g.lineTo(900, 230); g.lineTo(900, 330); g.closePath(); g.fill();
    // waves
    for (let k = 0; k < 3; k++) { g.fillStyle = ['#17c3b2', '#119c8f', '#0c7a70'][k]; g.beginPath(); g.moveTo(100, 690 + k * 60); for (let x = 100; x <= 930; x += 10) g.lineTo(x, 690 + k * 60 + Math.sin(x / 42 + k) * 16); g.lineTo(930, 1000); g.lineTo(100, 1000); g.fill(); }
    // lighthouse
    g.fillStyle = '#f4f1ea'; g.beginPath(); g.moveTo(470, 690); g.lineTo(488, 420); g.lineTo(536, 420); g.lineTo(554, 690); g.closePath(); g.fill();
    g.fillStyle = '#ff5d5d'; g.fillRect(478, 520, 68, 34); g.fillRect(470, 620, 84, 34);
    g.fillStyle = '#ffc857'; g.fillRect(482, 350, 60, 66); g.fillStyle = '#1b2540'; g.fillRect(476, 336, 72, 16); g.beginPath(); g.moveTo(476, 338); g.lineTo(512, 300); g.lineTo(548, 338); g.fill();
    g.restore();
    // banner
    g.fillStyle = '#17c3b2'; g.beginPath(); g.moveTo(120, 150); g.lineTo(904, 150); g.lineTo(880, 250); g.lineTo(144, 250); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; let fs = 74; g.font = `400 ${fs}px Anton, Impact, sans-serif`;
    const nm = name.toUpperCase(); while (g.measureText(nm).width > 700 && fs > 30) { fs -= 2; g.font = `400 ${fs}px Anton, Impact, sans-serif`; } g.fillText(nm, 512, 202);
    g.restore();
  }
  function makeCrest(name) {
    const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
    // carpet field (navy with teal ring) behind the crest; the tunnel wall plane uses alphaTest on the same texture
    g.clearRect(0, 0, 1024, 1024);
    g.fillStyle = '#18213a'; g.beginPath(); g.arc(512, 512, 512, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#17c3b2'; g.lineWidth = 18; g.beginPath(); g.arc(512, 512, 470, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#ffc857'; g.lineWidth = 6; g.beginPath(); g.arc(512, 512, 440, 0, Math.PI * 2); g.stroke();
    g.save(); g.translate(512 - 300, 512 - 320); drawCrest(g, 600, name); g.restore();
    return new THREE.CanvasTexture(c);
  }
  function makeSign(name) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 205; const g = c.getContext('2d');
    g.fillStyle = '#05070c'; g.fillRect(0, 0, 1024, 205);
    g.fillStyle = '#ffc857'; g.textAlign = 'center'; g.textBaseline = 'middle'; let fs = 120; g.font = `400 ${fs}px Anton, Impact, sans-serif`;
    const nm = name.toUpperCase(); while (g.measureText(nm).width > 900 && fs > 40) { fs -= 4; g.font = `400 ${fs}px Anton, Impact, sans-serif`; }
    g.shadowColor = '#ffc857'; g.shadowBlur = 18; g.fillText(nm, 512, 108);
    return new THREE.CanvasTexture(c);
  }
  function makePitch() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'), r = rng(9);
    const sky = g.createLinearGradient(0, 0, 0, 260); sky.addColorStop(0, '#0d1430'); sky.addColorStop(1, '#4a5a8a'); g.fillStyle = sky; g.fillRect(0, 0, 1024, 260);
    // stands: two tiers with crowd speckle
    g.fillStyle = '#1a2033'; g.fillRect(0, 120, 1024, 160);
    for (let k = 0; k < 9000; k++) { const x = r() * 1024, y = 125 + r() * 150; const p = r(); g.fillStyle = p < .55 ? '#17c3b2' : p < .7 ? '#f0f0f0' : p < .78 ? '#ff5d5d' : '#5d6478'; g.globalAlpha = .45 + r() * .5; g.fillRect(x, y, 2, 2); }
    g.globalAlpha = 1; g.fillStyle = '#0b0e18'; g.fillRect(0, 196, 1024, 8);
    // floodlight glows
    for (const x of [90, 380, 640, 930]) { const gr = g.createRadialGradient(x, 70, 0, x, 70, 120); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.15, 'rgba(230,240,255,.85)'); gr.addColorStop(1, 'rgba(230,240,255,0)'); g.fillStyle = gr; g.fillRect(x - 120, 0, 240, 200); }
    // ad boards + pitch with mown stripes
    g.fillStyle = '#17c3b2'; g.fillRect(0, 276, 1024, 16); g.fillStyle = '#ffc857'; for (let x = 0; x < 1024; x += 256) g.fillRect(x + 128, 276, 128, 16);
    for (let k = 0; k < 10; k++) { g.fillStyle = k % 2 ? '#4f9a49' : '#5aa752'; g.fillRect(0, 292 + k * 22, 1024, 22); }
    const haze = g.createLinearGradient(0, 230, 0, 512); haze.addColorStop(0, 'rgba(255,255,255,.35)'); haze.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = haze; g.fillRect(0, 230, 1024, 282);
    return new THREE.CanvasTexture(c);
  }
  function makeChalk(form) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1280; const g = c.getContext('2d'), r = rng(31);
    g.fillStyle = '#1d2621'; g.fillRect(0, 0, 1024, 1280);
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(220,230,220,${.015 + r() * .03})`; g.beginPath(); g.ellipse(r() * 1024, r() * 1280, 60 + r() * 160, 20 + r() * 60, r() * 3, 0, 7); g.fill(); } // old erased smudges
    const chalk = (fn, col = 'rgba(240,240,232,.85)', wdt = 7) => { for (let p = 0; p < 3; p++) { g.save(); g.translate((r() - .5) * 2.5, (r() - .5) * 2.5); g.strokeStyle = col; g.globalAlpha = p ? .35 : .8; g.lineWidth = wdt * (p ? .6 : 1); g.lineCap = 'round'; g.beginPath(); fn(); g.stroke(); g.restore(); } };
    // pitch (vertical, attacking up)
    const X0 = 130, Y0 = 210, PW = 764, PH = 980;
    chalk(() => g.rect(X0, Y0, PW, PH)); chalk(() => { g.moveTo(X0, Y0 + PH / 2); g.lineTo(X0 + PW, Y0 + PH / 2); });
    chalk(() => g.arc(X0 + PW / 2, Y0 + PH / 2, 110, 0, 7)); chalk(() => g.rect(X0 + PW / 2 - 200, Y0, 400, 150)); chalk(() => g.rect(X0 + PW / 2 - 200, Y0 + PH - 150, 400, 150));
    g.fillStyle = 'rgba(240,240,232,.85)'; g.font = '400 110px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.fillText(form.label, 512, 150);
    // players: game FORM x in [-32,6] attacks +x -> board y; z in [-16,16] -> board x
    const map = ([x, z]) => [X0 + PW / 2 + z / 20 * (PW / 2), Y0 + PH - 60 - (x + 34) / 44 * (PH - 120)];
    form.slots.forEach(([x, z], i) => {
      const [px, py] = map([x, z]);
      if (i === 0) chalk(() => g.arc(px, py, 30, 0, 7), 'rgba(255,200,87,.9)'); else chalk(() => { g.moveTo(px - 26, py - 26); g.lineTo(px + 26, py + 26); g.moveTo(px + 26, py - 26); g.lineTo(px - 26, py + 26); }, 'rgba(255,255,255,.9)', 8);
    });
    // runs: arrows from wide midfielders and strikers
    const arrow = (a, b, col) => chalk(() => { g.moveTo(a[0], a[1]); g.quadraticCurveTo((a[0] + b[0]) / 2 + 40, (a[1] + b[1]) / 2, b[0], b[1]); const an = Math.atan2(b[1] - a[1], b[0] - a[0]); g.moveTo(b[0], b[1]); g.lineTo(b[0] - 30 * Math.cos(an - .45), b[1] - 30 * Math.sin(an - .45)); g.moveTo(b[0], b[1]); g.lineTo(b[0] - 30 * Math.cos(an + .45), b[1] - 30 * Math.sin(an + .45)); }, col, 6);
    const sl = form.slots;
    const wide = sl.filter(([x]) => x > -15 && x < 0).sort((a, b) => a[1] - b[1]);
    if (wide.length >= 2) { const a = map(wide[0]), b = map(wide[wide.length - 1]); arrow([a[0], a[1] - 40], [a[0] + 10, a[1] - 320], 'rgba(127,216,207,.9)'); arrow([b[0], b[1] - 40], [b[0] - 10, b[1] - 320], 'rgba(127,216,207,.9)'); }
    sl.filter(([x]) => x >= 0).forEach(s => { const a = map(s); arrow([a[0], a[1] - 40], [a[0] + (a[0] < 512 ? 60 : -60), a[1] - 150], 'rgba(255,200,87,.9)'); });
    return new THREE.CanvasTexture(c);
  }

  function buildEnv(THREE, renderer) {
    if (!renderer) return null;
    const sc = new THREE.Scene();
    const roomM = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(.06, .065, .075), side: THREE.BackSide });
    const room = new THREE.Mesh(new THREE.BoxGeometry(20, 4.6, 14), roomM); room.position.y = 2.3; sc.add(room);
    const lm = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(9, 8.4, 7.6) });
    const strips = [];
    for (const z of [-3.6, 0, 3.6]) { const m = new THREE.Mesh(new THREE.BoxGeometry(12.8, .05, .36), lm); m.position.set(-.6, 4.5, z); sc.add(m); strips.push(m); }
    const tm = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(.6, 1.6, 1.5) });
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(.1, .05, 13), tm); t1.position.set(-9.1, 2.3, 0); sc.add(t1);
    const gm = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.4, 1.6, .5) });
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(3.4, .5, .1), gm); t2.position.set(0, 4.1, -6.9); sc.add(t2);
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3, 3.2, 3.6) })); mouth.position.set(0, 1.7, -6.95); sc.add(mouth);
    const floorM = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(.11, .1, .09) });
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(20, 14), floorM); fl.rotation.x = -Math.PI / 2; fl.position.y = .01; sc.add(fl);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(sc, 0, .1, 60, { position: new THREE.Vector3(0, 1.7, 0) });
    pm.dispose();
    sc.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    return rt;
  }
}

/* ------------------------------ module-level helpers ------------------------------ */
async function fontsReady() {
  if (!document.fonts || !document.fonts.load) return;
  try { await Promise.race([Promise.all([document.fonts.load('400 100px Anton'), document.fonts.load('700 50px Barlow'), document.fonts.load('600 26px Barlow')]), new Promise(r => setTimeout(r, 1200))]); } catch (e) { }
}

function readKit(ctx) {
  const out = { shirt: TEAL, shorts: 0xffffff, gk: GOLD };
  try {
    const sq = ctx.refs && ctx.refs.squads && ctx.refs.squads[0]; if (!sq) return out;
    const torso = p => p.children.find(c => c.isMesh && Math.abs(c.position.y - 1.47) < .02);
    const a = torso(sq[1]), k = torso(sq[0]);
    if (a && a.material && a.material.color) out.shirt = a.material.color.getHex();
    if (k && k.material && k.material.color) out.gk = k.material.color.getHex();
    const leg = sq[1].userData.legs && sq[1].userData.legs[0]; const lm = leg && leg.children.find(c => c.isMesh);
    if (lm && lm.material && lm.material.color) out.shorts = lm.material.color.getHex();
  } catch (e) { }
  return out;
}

// 24 squad slots. The game stores the starting XI as 11 positioned slots (refs.squads[0], userData.home = [x,z]) but no
// player names, so names are generated deterministically from the club name (same club -> same names every visit).
function buildSquad(ctx, clubName, S) {
  const FALLBACK = [[-32, 0], [-22, -14], [-22, -5], [-22, 5], [-22, 14], [-8, -16], [-8, -5], [-8, 5], [-8, 16], [6, -6], [6, 6]];
  let slots = FALLBACK;
  try { const sq = ctx.refs && ctx.refs.squads && ctx.refs.squads[0]; if (sq && sq.length) slots = sq.map(p => (p.userData.home || [0, 0]).slice()); } catch (e) { }
  // lines (GK excluded) by x
  const xs = [...new Set(slots.slice(1).map(s => Math.round(s[0])))].sort((a, b) => a - b);
  const lines = xs.map(x => slots.slice(1).filter(s => Math.round(s[0]) === x));
  const label = lines.map(l => l.length).join('-');
  const posName = ['DF', 'MF', 'FW'];
  const lineNums = [[2, 5, 4, 3, 12], [7, 6, 8, 11, 14], [9, 10, 19]];
  const r = rng(hash(clubName + '|squad'));
  const pool = SURNAMES.slice(); for (let k = pool.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [pool[k], pool[j]] = [pool[j], pool[k]]; }
  const players = [];
  players.push({ num: 1, name: pool[0], pos: 'GK', gk: true, xi: true });
  lines.forEach((l, li) => {
    const sorted = l.slice().sort((a, b) => a[1] - b[1]);
    sorted.forEach((s, k) => players.push({ num: (lineNums[Math.min(li, 2)] || [])[k] || 0, name: '', pos: posName[Math.min(li, lines.length - 1 === li ? 2 : li)] || 'MF', xi: true }));
  });
  // forwards are the last line; earlier lines DF then MF
  players.slice(1).forEach(p => { });
  const used = new Set(players.map(p => p.num).filter(Boolean));
  let next = 12; const fresh = () => { while (used.has(next)) next++; used.add(next); return next; };
  players.forEach(p => { if (!p.num) p.num = fresh(); });
  while (players.length < 24) { const n = fresh(); players.push({ num: n, name: '', pos: n === 13 || n === 23 ? 'GK' : ['DF', 'MF', 'FW'][players.length % 3], gk: n === 13 || n === 23 }); }
  players.forEach((p, i) => { if (!p.name) p.name = pool[i % pool.length]; });
  // captain: the second centre-back (#4); stars signed in the Training center get a gold star on their plate
  const cap = players.find(p => p.num === 4) || players[1]; cap.captain = true;
  const stars = Math.max(0, Math.min(3, S.stars | 0));
  players.filter(p => p.pos === 'FW' || p.pos === 'MF').slice(0, stars).forEach(p => (p.star = true));
  return { players, formation: { label, slots } };
}

// Stadium noise through the tunnel: a filtered noise bed routed to the game's master bus. Muffled in the room, opens up
// (louder, brighter) toward the tunnel mouth. Only runs if the game's AudioContext already exists (sound on).
function startCrowd(ctx) {
  let AC = null, master = null;
  try { AC = ctx.refs && ctx.refs.audioCtx && ctx.refs.audioCtx(); master = ctx.refs && ctx.refs.audioMaster && ctx.refs.audioMaster(); } catch (e) { }
  if (!AC || !master) return null;
  const n = AC.sampleRate * 3, buf = AC.createBuffer(2, n, AC.sampleRate), r = rng(4242);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < n; i++) { const w = r() * 2 - 1; b0 = .997 * b0 + w * .029; b1 = .985 * b1 + w * .032; b2 = .95 * b2 + w * .048; d[i] = (b0 + b1 + b2 + w * .02) * 2.2; }
    const X = 2000; for (let i = 0; i < X; i++) { const k = i / X; d[i] = d[i] * k + d[n - X + i] * (1 - k); } }
  const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.Q.value = .4;
  const g = AC.createGain(); g.gain.value = 0;
  src.connect(lp).connect(g).connect(master); src.start();
  return {
    update(player, oz) {
      if (!player) return; const z = player.position.z - oz;            // local z: 0 room centre, -7 tunnel door, -40 mouth
      const k = Math.min(1, Math.max(0, (-z - 6) / 34)), now = AC.currentTime;
      g.gain.setTargetAtTime(.02 + .2 * k * k, now, .25); lp.frequency.setTargetAtTime(260 + 2600 * k * k, now, .25);
    },
    stop() { try { const now = AC.currentTime; g.gain.setTargetAtTime(0, now, .05); src.stop(now + .3); setTimeout(() => { try { src.disconnect(); lp.disconnect(); g.disconnect(); } catch (e) { } }, 400); } catch (e) { } },
  };
}
