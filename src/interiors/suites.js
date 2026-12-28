// VIP suites (owner: game-interior-suites). Brief section 11 + section 12 (photoreal override).
// Four hospitality boxes tucked under the east roof, between the top of the upper tier and the roof slab,
// joined by a shared corridor behind them. Each suite: glass sliding door from the corridor, lounge with
// scanned sofa / lounge chair / ottoman / coffee table / TV, a catering counter with food, a glazed front with
// a second sliding door onto a balcony row of six padded seats behind a glass balustrade that looks straight
// at the real pitch (windowView: the exterior renders through the glass).
// Read-only state: S.suites (built suites) decides how many of the four boxes are open, the existing VIP
// occupancy formula (price + hype) decides how many guests are in them. Nothing is written.
// Triggers: counter -> ctx.openPanel('vip') (existing VIP suites panel); balcony rail -> ctx.playMatch({from:'suites'})
// (cameras.js plays its 'suite' kickoff shot from cameras.balcony); balcony seat -> in-room 28->85 mm reveal.
// Notes: design/interior-suites-notes.md
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import * as DR from './_dress.js';   // interiors pass 2026-12-28: code-built stylized furniture + dressing (brief section 13)

// ---- layout (world units; 1 m ~ 1.3 u so a 2.4 u person matches the scanned furniture) ----
const Y = 19.6;                         // floor: above the top upper-tier row (18.4) and its crowd, below the roof (25)
const XB = 48.4;                        // balcony edge / glass balustrade (faces west to the pitch)
const XG = 51.4;                        // full-height glazing between lounge and balcony
const XC = 58.2;                        // corridor wall
const XE = 61.0;                        // east wall (inside the steel facade ring at x 61.2)
const H = 4.0, HC = 3.4;                // suite / corridor ceiling height
const N = 4, SW = 7.2, PITCH = 7.4;     // suites, inner width, spacing (z)
const ZN = -16.2, ZS = 18.2;            // corridor ends (north / south lift lobby)
const FS = 1.3;                         // scanned-furniture scale (metres -> world units)
const zc = i => (1.5 - i) * PITCH;      // Suite 1 is nearest the entrance (south, +z)
const DOOR_DZ = -.8, DOOR_W = 1.8;      // door opening centre offset / width (both doors)

const FINISH = [   // per-suite finishes: oak / stone / club teal / navy & gold
  { name: 'oak', floor: ['WoodFloor051', 0xc29a6c, .55, 2.2], accent: ['WoodFloor051', 0x6e4a2e, .5, 1.6], leather: 0x6b3a22, counter: ['WoodFloor051', 0x8a6040, .45, 1.6], trim: 0xb08a5a, cove: 0xffd3a0 },
  { name: 'stone', floor: ['Marble012', 0xe9e4da, .18, 3.0], accent: ['Marble012', 0xcdbfa8, .3, 2.4], leather: 0xd9cdb8, counter: ['Marble012', 0x4a4744, .22, 2.0], trim: 0xc3cad4, cove: 0xffe4c4 },
  { name: 'club', floor: ['Carpet012', 0x2c6b66, .95, 2.0], accent: ['Plaster001', 0x17a99a, .85, 3.0], leather: 0x0f5f58, counter: ['Marble012', 0xf2efe8, .2, 2.0], trim: 0xffc857, cove: 0xd6fff8 },
  { name: 'navy', floor: ['Carpet012', 0x2a3148, .95, 2.0], accent: ['WoodFloor051', 0x2a2f45, .55, 1.6], leather: 0x1b2540, counter: ['Marble012', 0x23252b, .2, 2.0], trim: 0xffc857, cove: 0xffd9a8 },
];

let rectInit = false;

export async function load(ctx) {
  const { THREE, assets, renderer, engine } = ctx;
  const tierName = (ctx.quality && ctx.quality()) || window.QUALITY || 'high';
  const TIER = { low: 0, medium: 1, high: 2, cinematic: 3 }[tierName] ?? 2;
  const RM = !!ctx.reducedMotion;
  const S = ctx.state ? ctx.state() : null;
  const player = ctx.refs && ctx.refs.player;
  const cam = ctx.camera;

  // ---- read-only game data ----
  const built = S ? S.suites : 20;
  const OPEN = Math.max(1, Math.min(N, Math.ceil(built / 10)));      // 1-10 built -> 1 box open ... 31-40 -> all 4
  let occ = .8;
  if (S) { const n = S.next || {}; const h = S.hype + (n.social ? 3 : 0) + (n.clinic ? 2 : 0); occ = Math.min(1, Math.max(.1, 1.15 - S.suitePrice / 7000 + h / 250)); }  // same formula as sim(), display only
  const GUESTS = Math.max(1, Math.min(4, Math.round(occ * 4)));
  const club = (S && S.name) || 'Capital City CF';
  const rnd = mulberry(11 + ((S && S.match) || 0));

  const disposables = [];
  const track = x => (x && disposables.push(x), x);
  const group = new THREE.Group(); group.name = 'suites';
  const stats = { tris: 0 };

  // ---- interior environment (reflections) : RoomEnvironment PMREM, applied per material ----
  let envTex = null;
  try {
    const pm = new THREE.PMREMGenerator(renderer); const re = new RoomEnvironment(); envTex = track(pm.fromScene(re, .04).texture);
    re.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose && o.material.dispose(); } }); pm.dispose();
  } catch (e) { console.warn('[suites] env', e); }
  const lit = (m, k = .55) => { if (envTex) { m.envMap = envTex; m.envMapIntensity = k; } return track(m); };
  const pbr = (name, color, rough, scale, extra = {}) => { const { env = .5, ...rest } = extra; return lit(assets.pbr(name, { color, roughness: rough, worldUV: scale, macro: { scale: scale * 4, strength: .08 }, ...rest }), env); };
  const std = (o, k) => lit(new THREE.MeshStandardMaterial(o), k);
  const phys = (o, k) => lit(new THREE.MeshPhysicalMaterial(o), k);

  // ---- shared materials ----
  const M = {
    marble: pbr('Marble012', 0xeae6de, .16, 3.2, { env: .8 }),
    plaster: pbr('Plaster001', 0xded3c2, .9, 3),
    walnut: pbr('WoodFloor051', 0x5d3f28, .5, 1.6),
    tiles: pbr('Tiles074', 0xb9b2a6, .6, 2.2),
    slab: pbr('Concrete049', 0x9d978d, .85, 4),
    ceil: std({ color: 0xebe7df, roughness: .95 }, .3),
    soffit: pbr('WoodFloor051', 0x9c7754, .6, 1.8),
    bronze: pbr('Metal032', 0x4a3d31, .32, 1.5, { metalness: 1, env: 1 }),
    steel: pbr('Metal032', 0xc8ced6, .25, 1.2, { metalness: 1, env: 1 }),
    black: std({ color: 0x111214, roughness: .35, metalness: .2 }, .8),
    glass: phys({ color: 0xb8c8d2, roughness: .02, metalness: 0, transparent: true, opacity: .14, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }, 1.4),
    glassDark: phys({ color: 0x0a0d11, roughness: .04, transparent: true, opacity: .72, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }, 1.4),
    frost: phys({ color: 0xe6ecef, roughness: .5, transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide }, .6),
    blind: std({ color: 0x8b8378, roughness: .95, side: THREE.DoubleSide }, .1),
    ceramic: std({ color: 0xf4f1ea, roughness: .25 }, .9),
    food: std({ vertexColors: true, roughness: .55 }, .5),
    bottle: phys({ color: 0x2f4a33, roughness: .05, transmission: 0, transparent: true, opacity: .82, clearcoat: 1 }, 1.2),
    wine: phys({ color: 0xffffff, roughness: .02, transparent: true, opacity: .25, clearcoat: 1, depthWrite: false }, 1.5),
    cove: std({ color: 0xffffff, emissive: 0xffd3a0, emissiveIntensity: 3.2 }, 0),
    lampDisc: std({ color: 0xffffff, emissive: 0xfff0dc, emissiveIntensity: 2.8 }, 0),
    ledOk: std({ color: 0x17c3b2, emissive: 0x17c3b2, emissiveIntensity: 2.6 }, 0),
    ledLock: std({ color: 0x3a2a10, emissive: 0xff9a2a, emissiveIntensity: .9 }, 0),
    shelfGlow: std({ color: 0xffffff, emissive: 0xffc890, emissiveIntensity: 2.2 }, 0),
    rubber: std({ color: 0x1c1c1e, roughness: .8 }, .2),
    lift: pbr('Metal032', 0xb7bcc2, .3, .8, { metalness: 1, env: 1 }),
  };
  Object.values(M).forEach(m => { if (m.transparent) m.userData.noAO = true; });
  const F = FINISH.map((f, i) => ({
    floor: pbr(f.floor[0], f.floor[1], f.floor[2], f.floor[3], { env: f.floor[2] < .3 ? .9 : .4 }),
    accent: pbr(f.accent[0], f.accent[1], f.accent[2], f.accent[3]),
    counter: pbr(f.counter[0], f.counter[1], f.counter[2], f.counter[3], { env: .8 }),
    leather: phys({ color: f.leather, roughness: .42, sheen: .4, sheenRoughness: .5, sheenColor: new THREE.Color(f.leather).multiplyScalar(1.4), clearcoat: .25, clearcoatRoughness: .5 }, .6),
    trim: pbr('Metal032', f.trim, .28, 1.2, { metalness: 1, env: 1 }),
    cove: std({ color: 0xffffff, emissive: f.cove, emissiveIntensity: 3 }, 0),
  }));
  // locked suites: same shell but nearly no light, so they read dark through the glass
  const dark = { floor: std({ color: 0x1d1c1b, roughness: .8 }, .04), wall: std({ color: 0x24221f, roughness: .9 }, .04) };

  // ---- geometry batching: everything static is merged per material (one draw per material per batch) ----
  const batches = new Map();
  const tmpO = new THREE.Object3D();
  function put(batch, mat, geo, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1, opt = {}) {
    tmpO.position.set(x, y, z); tmpO.rotation.set(rx, ry, rz); tmpO.scale.set(sx, sy, sz); tmpO.updateMatrix();
    let g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(tmpO.matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (mat.vertexColors && !g.attributes.color) { const c = new THREE.Color(opt.color ?? 0xffffff), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const key = batch + '|' + mat.uuid + '|' + (opt.noShadow ? 0 : 1);
    if (!batches.has(key)) batches.set(key, { batch, mat, geos: [], cast: !opt.noShadow });
    batches.get(key).geos.push(g);
    geo !== g && geo.userData.temp && geo.dispose();
  }
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const box = (b, m, cx, cy, cz, w, h, d, ry = 0, opt) => put(b, m, BOX, cx, cy, cz, ry, 0, 0, w, h, d, opt);
  const cyl = (rt, rb, h, seg = 20) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.userData.temp = true; return g; };
  const rbox = (w, h, d, r) => { const g = new RoundedBoxGeometry(w, h, d, 3, r); g.userData.temp = true; return g; };
  const lathe = (pts, seg = 18) => { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); g.userData.temp = true; return g; };
  const sphere = (r, w = 10, h = 8) => { const g = new THREE.SphereGeometry(r, w, h); g.userData.temp = true; return g; };

  // ======================================================================= shell: slab, corridor
  const midX = (XB + XE) / 2;
  box('shell', M.slab, midX, Y - .35, (ZN + ZS) / 2, XE - XB + .4, .7, ZS - ZN + .4);                // structural slab (seen from the balcony)
  // corridor floor / ceiling / walls
  box('shell', M.marble, (XC + XE) / 2, Y - .01, (ZN + ZS) / 2, XE - XC, .02, ZS - ZN);
  box('shell', M.ceil, (XC + XE) / 2, Y + HC + .06, (ZN + ZS) / 2, XE - XC, .12, ZS - ZN);
  box('shell', M.plaster, XE + .1, Y + H / 2, (ZN + ZS) / 2, .2, H, ZS - ZN);                         // east wall
  box('shell', M.walnut, XE - .03, Y + .6, (ZN + ZS) / 2, .06, 1.2, ZS - ZN);                         // walnut wainscot
  box('shell', M.bronze, XE - .05, Y + 1.22, (ZN + ZS) / 2, .07, .04, ZS - ZN);
  box('shell', M.black, XE - .04, Y + .06, (ZN + ZS) / 2, .08, .12, ZS - ZN);                         // skirting
  box('shell', M.plaster, (XC + XE) / 2, Y + H / 2, ZN - .1, XE - XC + .4, H, .2);                     // north end
  // south lift lobby: wall with two brushed lift doors (exit)
  box('shell', M.walnut, (XC + XE) / 2, Y + H / 2, ZS + .1, XE - XC + .4, H, .2);
  for (const dz of [-.75, .75]) { box('shell', M.lift, (XC + XE) / 2 + dz, Y + 1.25, ZS - .02, 1.4, 2.5, .06); }
  box('shell', M.bronze, (XC + XE) / 2, Y + 1.27, ZS - .03, 3.1, 2.6, .03);
  box('shell', M.black, (XC + XE) / 2, Y + 1.25, ZS - .06, .03, 2.5, .04);
  box('shell', M.ledOk, (XC + XE) / 2, Y + 2.75, ZS - .06, .5, .06, .03, 0, { noShadow: true });
  // corridor cove light (indirect strip along the east wall) + downlights
  box('shell', M.cove, XE - .25, Y + HC - .05, (ZN + ZS) / 2, .12, .03, ZS - ZN - .6, 0, { noShadow: true });
  for (let z = ZN + 2; z < ZS - 1; z += 3.2) put('shell', M.lampDisc, cyl(.16, .16, .02, 16), (XC + XE) / 2 - .2, Y + HC - .005, z, 0, 0, 0, 1, 1, 1, { noShadow: true });
  // corridor west wall between and around the suite doors
  const seg = (z0, z1) => { if (z1 - z0 < .01) return; box('shell', M.plaster, XC, Y + H / 2, (z0 + z1) / 2, .2, H, z1 - z0); box('shell', M.walnut, XC + .12, Y + .6, (z0 + z1) / 2, .05, 1.2, z1 - z0); box('shell', M.black, XC + .13, Y + .06, (z0 + z1) / 2, .06, .12, z1 - z0); };
  let zPrev = ZN;
  const doorsZ = [];
  for (let i = N - 1; i >= 0; i--) { const d0 = zc(i) + DOOR_DZ - DOOR_W / 2, d1 = d0 + DOOR_W; doorsZ.push([i, d0, d1]); }
  doorsZ.sort((a, b) => a[1] - b[1]).forEach(([i, d0, d1]) => { seg(zPrev, d0); zPrev = d1; box('shell', M.plaster, XC, Y + 2.7 + (H - 2.7) / 2, (d0 + d1) / 2, .2, H - 2.7, DOOR_W); });
  seg(zPrev, ZS);
  // corridor art: framed club-colour abstracts (original, generated), with picture lights
  const artTex = [0, 1, 2].map(k => track(artCanvas(THREE, k)));
  const artM = artTex.map(t => std({ map: t, roughness: .6 }, .2));
  [-9.9, 0, 9.9].forEach((z, k) => {
    box('shell', M.black, XE - .06, Y + 2.05, z, .05, 1.5, 2.3);
    put('shell', artM[k], new THREE.PlaneGeometry(2.1, 1.3), XE - .09, Y + 2.05, z, -Math.PI / 2);
    box('shell', M.bronze, XE - .2, Y + 2.88, z, .2, .05, 1.2);
    box('shell', M.shelfGlow, XE - .28, Y + 2.86, z, .03, .02, 1.1, 0, { noShadow: true });
  });

  // ======================================================================= suites
  const suites = [];
  const SEAT_Z = [-2.6, -1.56, -.52, .52, 1.56, 2.6];
  const SEAT_X = 49.3;
  for (let i = 0; i < N; i++) {
    const z0 = zc(i), open = i < OPEN, f = F[i], b = 'suite' + i, dz0 = z0 + DOOR_DZ - DOOR_W / 2, dz1 = dz0 + DOOR_W;
    const floorM = open ? f.floor : dark.floor, wallM = open ? M.plaster : dark.wall, accM = open ? f.accent : dark.wall;
    const s = { i, z: z0, open, batch: b, detail: 'detail' + i };
    suites.push(s);
    // floors: lounge + balcony; ceiling; party walls
    box(b, floorM, (XG + XC) / 2, Y - .01, z0, XC - XG, .02, SW);
    box(b, M.tiles, (XB + XG) / 2, Y - .01, z0, XG - XB, .02, SW + .2);
    box(b, M.ceil, (XG + XC) / 2, Y + H + .06, z0, XC - XG, .12, SW);
    box(b, M.soffit, (XB + XG) / 2, Y + H - .2 + .06, z0, XG - XB + .2, .12, SW + .2);                // balcony soffit (lower, warm wood)
    box(b, M.slab, XB - .05, Y + H - .3, z0, .3, .6, SW + .2);                                         // roof edge fascia
    for (const side of [-1, 1]) {
      const zw = z0 + side * (SW / 2 + .1);
      box(b, side < 0 ? accM : wallM, (XG + XC) / 2, Y + H / 2, zw, XC - XG, H, .2);
      put(b, M.frost, new THREE.PlaneGeometry(XG - XB - .2, 2.2), (XB + XG) / 2 + .05, Y + 1.1, zw, 0, 0, 0, 1, 1, 1, { noShadow: true });   // frosted privacy fin
      box(b, M.bronze, (XB + XG) / 2 + .05, Y + 2.22, zw, XG - XB - .2, .05, .06);
    }
    // ---- glazing line (lounge / balcony) with sliding door
    const gl = (za, zb) => { if (zb - za < .05) return; put(b, M.glass, new THREE.PlaneGeometry(zb - za, H - .1), XG, Y + (H - .1) / 2, (za + zb) / 2, Math.PI / 2, 0, 0, 1, 1, 1, { noShadow: true }); };
    gl(z0 - SW / 2, dz0); gl(dz1, z0 + SW / 2);
    for (const zm of [z0 - SW / 2 + .03, dz0, dz1, z0 + SW / 2 - .03, z0 + 2.0]) box(b, M.bronze, XG, Y + H / 2, zm, .08, H, .06);
    box(b, M.bronze, XG, Y + H - .05, z0, .12, .1, SW); box(b, M.bronze, XG, Y + .03, z0, .12, .06, SW);
    if (open) { gl(dz0 - DOOR_W + .1, dz0 + .05); put(b, M.glass, new THREE.PlaneGeometry(DOOR_W, H - .2), XG + .1, Y + (H - .2) / 2, dz0 - DOOR_W / 2 + .1, Math.PI / 2, 0, 0, 1, 1, 1, { noShadow: true }); box(b, M.bronze, XG + .1, Y + H / 2, dz0 - DOOR_W + .1, .05, H - .2, .05); }   // door slid open behind the fixed pane
    else {
      gl(dz0, dz1);
      // blinds drawn: the locked box stays dark inside
      box(b, M.blind, XG + .12, Y + H / 2, z0, .02, H - .2, SW - .1);
    }
    // ---- corridor door (glass slider + frame + sign + status LED)
    box(b, M.bronze, XC - .02, Y + 2.72, (dz0 + dz1) / 2, .26, .08, DOOR_W + .1);
    for (const zz of [dz0, dz1]) box(b, M.bronze, XC - .02, Y + 1.35, zz, .26, 2.7, .06);
    if (open) { put(b, M.glass, new THREE.PlaneGeometry(DOOR_W - .1, 2.6), XC - .16, Y + 1.32, dz1 + DOOR_W / 2 - .1, Math.PI / 2, 0, 0, 1, 1, 1, { noShadow: true }); box(b, M.bronze, XC - .16, Y + 1.32, dz1 + DOOR_W - .12, .04, 2.6, .04); box(b, M.steel, XC - .2, Y + 1.25, dz1 + .12, .03, 1.1, .03); }
    else { put(b, M.glassDark, new THREE.PlaneGeometry(DOOR_W - .1, 2.6), XC - .02, Y + 1.32, (dz0 + dz1) / 2, Math.PI / 2, 0, 0, 1, 1, 1, { noShadow: true }); box(b, M.steel, XC + .1, Y + 1.25, dz0 + .15, .03, 1.1, .03); }
    const signT = track(signCanvas(THREE, i + 1, open)); const signM = std({ map: signT, emissiveMap: signT, emissive: 0xffffff, emissiveIntensity: open ? 1.3 : .5, roughness: .4 }, .3);
    box(b, M.black, XC + .14, Y + 3.05, (dz0 + dz1) / 2, .04, .42, 1.5);
    put(b, signM, new THREE.PlaneGeometry(1.42, .36), XC + .165, Y + 3.05, (dz0 + dz1) / 2, Math.PI / 2, 0, 0, 1, 1, 1, { noShadow: true });
    box(b, open ? M.ledOk : M.ledLock, XC + .15, Y + 1.45, dz1 + .2, .03, .16, .05, 0, { noShadow: true });

    // ---- balcony: glass balustrade, riser, six padded seats
    put(b, M.glass, new THREE.PlaneGeometry(SW + .2, 1.38), XB + .1, Y + .72, z0, Math.PI / 2, 0, 0, 1, 1, 1, { noShadow: true });
    box(b, f.trim, XB + .1, Y + 1.45, z0, .12, .06, SW + .2);                                           // handrail cap
    box(b, M.bronze, XB + .1, Y + .03, z0, .14, .06, SW + .2);
    for (const zz of [-3.5, -1.2, 1.2, 3.5]) box(b, M.bronze, XB + .1, Y + .72, z0 + zz, .05, 1.42, .05);
    box(b, M.slab, SEAT_X - .05, Y + .11, z0, 1.2, .22, SW - .2);                                       // seat riser
    box(b, f.trim, SEAT_X + .56, Y + .2, z0, .03, .03, SW - .3, 0, { noShadow: true });
    const leather = open ? f.leather : dark.wall;
    SEAT_Z.forEach(sz => seatGeo(b, leather, f.trim, SEAT_X, Y + .22, z0 + sz));
    // balcony downlights
    for (const zz of [-2, 0, 2]) put(b, M.lampDisc, cyl(.12, .12, .02, 14), 50.2, Y + H - .2 - .005, z0 + zz, 0, 0, 0, 1, 1, 1, { noShadow: true });

    // ---- lounge feature walls
    // north: catering wall (accent) with lit back shelves; south: TV wall
    box(b, accM, (XG + XC) / 2 + .6, Y + H / 2, z0 - SW / 2 + .03, XC - XG - 1.6, H - .02, .06);
    box(b, accM, (XG + XC) / 2 - .2, Y + H / 2, z0 + SW / 2 - .03, 4.6, H - .02, .06);
    // skirting + ceiling cove (indirect light all round the lounge)
    for (const side of [-1, 1]) box(b, M.black, (XG + XC) / 2, Y + .06, z0 + side * (SW / 2 - .02), XC - XG, .12, .04);
    if (open) {
      for (const side of [-1, 1]) box(b, f.cove, (XG + XC) / 2, Y + H - .08, z0 + side * (SW / 2 - .25), XC - XG - .8, .03, .1, 0, { noShadow: true });
      box(b, f.cove, XC - .3, Y + H - .08, z0, .1, .03, SW - .8, 0, { noShadow: true });
    }
    box(b, M.ceil, (XG + XC) / 2, Y + H - .12, z0, XC - XG - 1.2, .06, SW - 1.2);                      // dropped ceiling panel (cove shadow line)

    // ---- catering counter (north side), food and back bar (detail batch: hidden when far)
    const d = s.detail, CX0 = 53.8, CX1 = 57.8, CZ = z0 - SW / 2 + .5;
    const cMat = open ? f.counter : dark.wall;
    box(b, cMat, (CX0 + CX1) / 2, Y + .6, CZ, CX1 - CX0, 1.2, .8);
    box(b, open ? M.marble : dark.wall, (CX0 + CX1) / 2 - .15, Y + 1.24, CZ + .02, CX1 - CX0 + .3, .08, .95);
    box(b, M.black, (CX0 + CX1) / 2, Y + .05, CZ + .38, CX1 - CX0 - .1, .1, .04);
    if (open) {
      box(b, f.trim, (CX0 + CX1) / 2, Y + 1.05, CZ + .41, CX1 - CX0 - .2, .03, .02, 0, { noShadow: true });
      // back-bar shelves with glow strips
      for (const yy of [2.05, 2.75]) { box(d, M.walnut, (CX0 + CX1) / 2, Y + yy, z0 - SW / 2 + .22, CX1 - CX0, .05, .36); box(d, M.shelfGlow, (CX0 + CX1) / 2, Y + yy - .035, z0 - SW / 2 + .36, CX1 - CX0 - .1, .015, .02, 0, { noShadow: true }); }
      for (let k = 0; k < 9; k++) { const bx = CX0 + .25 + k * .42, h = .34 + (k % 3) * .04; put(d, k % 4 === 1 ? M.wine : M.bottle, lathe([[0, 0], [.07, 0], [.075, .02], [.075, h * .62], [.03, h * .82], [.026, h], [0, h]], 12), bx, Y + 2.08, z0 - SW / 2 + .2); put(d, M.bottle, lathe([[0, 0], [.06, 0], [.065, .2], [.025, .3], [0, .3]], 10), bx + .2, Y + 2.78, z0 - SW / 2 + .2); }
      foodProps(d, CX0, CX1, CZ, Y + 1.28);
    }

    // ---- TV wall: wall-mounted panel with a live-look canvas (club broadcast frame), credenza under it
    const TX = (XG + XC) / 2 - .2, TZ = z0 + SW / 2 - .08;
    if (open) {
      box(d, M.black, TX, Y + 2.15, TZ - .04, 2.7, 1.55, .07);
      const scrT = track(screenCanvas(THREE, club, i)); const scrM = std({ map: scrT, emissiveMap: scrT, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: .2 }, .6);
      put(d, scrM, new THREE.PlaneGeometry(2.6, 1.46), TX, Y + 2.15, TZ - .08, Math.PI, 0, 0, 1, 1, 1, { noShadow: true });
      box(d, M.walnut, TX, Y + .32, TZ - .32, 3.1, .6, .55);
      box(d, M.black, TX, Y + .03, TZ - .32, 3.0, .06, .5);
      box(d, f.trim, TX, Y + .63, TZ - .32, 3.12, .02, .57);
    }
    // contact shadows / baked AO decal for the suite floor
    const aoT = track(aoCanvas(THREE, z0, open));
    const aoM = track(new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: aoT, transparent: true, opacity: open ? .72 : .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    aoM.userData.noAO = true;
    put(b, aoM, new THREE.PlaneGeometry(XC - XB, SW), (XB + XC) / 2, Y + .006, z0, 0, -Math.PI / 2, 0, 1, 1, 1, { noShadow: true });
  }
  // corridor contact shadow (wall edges)
  {
    const t = track(corridorAO(THREE)); const m = track(new THREE.MeshBasicMaterial({ color: 0, alphaMap: t, transparent: true, opacity: .6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); m.userData.noAO = true;
    put('shell', m, new THREE.PlaneGeometry(XE - XC, ZS - ZN), (XC + XE) / 2, Y + .006, (ZN + ZS) / 2, 0, -Math.PI / 2, 0, 1, 1, 1, { noShadow: true });
  }

  function seatGeo(b, leather, trim, x, y, z) {
    // padded stadium-club seat facing west (-x): steel pedestal, upholstered cushion + tilted back, arm pads
    put(b, M.steel, cyl(.05, .07, .3, 12), x + .05, y + .15, z);
    put(b, M.steel, cyl(.16, .18, .03, 16), x + .05, y + .015, z);
    put(b, leather, rbox(.62, .16, .7, .06), x - .02, y + .38, z);
    put(b, leather, rbox(.16, .78, .7, .07), x + .36, y + .78, z, 0, 0, -.2);
    put(b, leather, rbox(.12, .1, .48, .04), x + .32, y + 1.12, z, 0, 0, -.2);       // head pad
    for (const s of [-1, 1]) { put(b, trim, rbox(.5, .05, .07, .02), x + .02, y + .58, z + s * .38); put(b, M.black, rbox(.06, .2, .05, .02), x + .2, y + .48, z + s * .38); }
  }
  function foodProps(d, x0, x1, cz, y) {
    // chafing dishes (steel), platters with canapes, fruit bowl, stacked plates, glasses, ice bucket
    const zf = cz + .05;
    for (const px of [x0 + .6, x0 + 1.55]) {
      put(d, M.steel, cyl(.3, .27, .12, 24), px, y + .06, zf);
      put(d, M.steel, lathe([[0, .3], [.08, .29], [.2, .22], [.28, .08], [.3, 0], [0, 0]], 24), px, y + .12, zf);
      put(d, M.black, cyl(.03, .03, .05, 8), px, y + .44, zf);
      for (const s of [-1, 1]) put(d, M.steel, cyl(.02, .02, .14, 6), px + s * .26, y - .04, zf + .12);
    }
    // platter with canapes (vertex colours)
    const pX = x0 + 2.45;
    put(d, M.ceramic, cyl(.34, .32, .03, 28), pX, y + .015, zf);
    const cols = [0xd9a066, 0xe9d8b4, 0x9b3b2b, 0x5d7d3a, 0xf0c47a, 0xc2693e];
    for (let k = 0; k < 14; k++) { const a = k * 2.4, r = .08 + (k % 3) * .08; put(d, M.food, rbox(.07, .035, .07, .012), pX + Math.cos(a) * r, y + .05, zf + Math.sin(a) * r, a, 0, 0, 1, 1, 1, { color: cols[k % cols.length] }); }
    // fruit bowl
    const fX = x0 + 3.25;
    put(d, M.ceramic, lathe([[0, 0], [.1, 0], [.2, .06], [.24, .14], [.22, .14], [.18, .07], [0, .03]], 24), fX, y, zf - .1);
    const fc = [0xff8a1e, 0xff8a1e, 0x9bc23a, 0xc4201e, 0xf2d03a, 0xff8a1e, 0x9bc23a];
    fc.forEach((c, k) => { const a = k / fc.length * Math.PI * 2; put(d, M.food, sphere(.055), fX + Math.cos(a) * .1, y + .13 + (k % 2) * .03, zf - .1 + Math.sin(a) * .1, 0, 0, 0, 1, 1, 1, { color: c }); });
    // plates + glasses + ice bucket with bottle
    for (let k = 0; k < 5; k++) put(d, M.ceramic, cyl(.15, .13, .012, 22), x0 + 3.7, y + .008 + k * .014, zf + .2);
    for (let k = 0; k < 6; k++) put(d, M.wine, lathe([[0, 0], [.04, 0], [.04, .005], [.006, .01], [.006, .1], [.03, .12], [.045, .17], [.04, .23], [.038, .23], [.043, .17], [.028, .125], [0, .12]], 14), x0 + .35 + k * .12, y, zf + .3);
    put(d, M.steel, lathe([[0, 0], [.1, 0], [.12, .22], [.115, .22], [.095, .01], [0, .01]], 22), x0 + 2.0, y, zf - .22);
    put(d, M.bottle, lathe([[0, 0], [.045, 0], [.046, .17], [.018, .26], [.016, .32], [0, .32]], 12), x0 + 2.0, y + .06, zf - .22, 0, 0, .15);
  }

  // ---- build meshes from batches
  const batchMeshes = {};
  for (const [, B] of batches) {
    const geo = mergeGeometries(B.geos, false); B.geos.forEach(g => g.dispose()); if (!geo) continue; track(geo);
    const mesh = new THREE.Mesh(geo, B.mat); mesh.castShadow = B.cast && !B.mat.transparent; mesh.receiveShadow = true;
    if (B.mat.transparent || B.mat.userData.noAO) mesh.userData.noAO = true;
    mesh.renderOrder = B.mat.transparent ? 2 : 0;
    group.add(mesh); (batchMeshes[B.batch] = batchMeshes[B.batch] || []).push(mesh);
    stats.tris += geo.attributes.position.count / 3;
  }
  BOX.dispose();

  // ======================================================================= interiors pass 2026-12-28: code-built furniture
  // (on the old scanned-model footprints and colliders), rugs, pendants, sconces, art; one kit (about 7 draws) per open
  // suite inside its detail group, so the existing cull still hides it with the suite
  const SPAL = [   // per finish: sofa, frame, chair, pillows, rug colours, pendant metal
    { sofa: 0xd8c6a8, frame: 0xb89a74, chair: 0x8a4a2c, pil: [DR.PAL.terracotta, DR.PAL.sage, DR.PAL.cream], rug: ['#c9a27a', '#f1e4cb', '#7f9a86', '#d9835f'], metal: DR.PAL.brass },
    { sofa: 0x9fb2a4, frame: 0x7f9a86, chair: 0xe7bfae, pil: [DR.PAL.cream, DR.PAL.clay, DR.PAL.powder], rug: ['#d8c8ae', '#f4efe6', '#62778c', '#c4906f'], metal: DR.PAL.steel },
    { sofa: 0x1f7f76, frame: 0x17605a, chair: 0xe5b25d, pil: [DR.PAL.gold, DR.PAL.cream, DR.PAL.coral], rug: ['#1b4d4a', '#f1e4cb', '#ffc857', '#17c3b2'], metal: DR.PAL.brass },
    { sofa: 0x34445c, frame: 0x26324a, chair: 0xc97f63, pil: [DR.PAL.gold, DR.PAL.cream, DR.PAL.teal], rug: ['#1b2540', '#e9cfa3', '#ffc857', '#a9bfd0'], metal: DR.PAL.brass },
  ];
  const kits = [];
  function dressSuite(s, g, z0, TX) {
    const K = DR.makeKit(THREE, g, { seed: 30 + s.i, envMap: envTex, artSize: 1024 }); kits.push(K); const P = DR.PAL, sp = SPAL[s.i], at = (x, y, z, ry = 0) => K.at(x, y, z, ry);
    DR.rug(K, at(TX, Y, z0 + 1.55), 3.8, 2.7, { style: s.i % 2 ? 'lattice' : 'field', colors: sp.rug, edge: 0x3a3f4a });
    DR.sofa(K, at(TX, Y, z0 + .85, 0), { len: 2.45, depth: 1.05, seatH: .58, color: sp.sofa, frame: sp.frame, pillows: sp.pil, leg: sp.metal });
    DR.coffeeTable(K, at(TX, Y, z0 + 2.05, 0), { w: 1.75, d: .95, h: .46, top: s.i === 3 ? 0x2a2d36 : P.chalk, base: s.i === 1 ? P.stone : P.walnutD });
    DR.armchair(K, at(52.75, Y, z0 + 2.15, Math.PI / 2 + .35), { color: sp.chair, seatH: .56, depth: 1.05, len: 1.2, backH: 1.25, leg: P.walnutD, pillow: P.cream });
    { const q = at(57.35, Y, z0 + 2.0, -Math.PI / 2);   // tufted ottoman
      q.box(K.M.satin, sp.chair, .95, .36, .78, 0, .26, 0, .12); q.box(K.M.satin, sp.frame, .9, .08, .74, 0, .06, 0, .03);
      for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) q.sph(K.M.satin, sp.frame, .025, -.3 + a * .3, .445, -.17 + b * .34); }
    DR.stool(K, at(53.25, Y, z0 - SW / 2 + .55), { seatH: 1.0, color: sp.chair, leg: sp.metal });
    DR.pendant(K, at(TX, Y + H, z0 + 2.05), { style: s.i % 2 ? 'dome' : 'globe', drop: 1.25, r: s.i % 2 ? .45 : .3, color: sp.metal });
    // credenza styling where the scanned TV stood: vase with stems, books, sculpture
    { const q = at(TX + 1.15, Y + .64, z0 + SW / 2 - .42);
      q.lathe(K.M.satin, s.i === 2 ? P.cream : P.terracotta, [[0, 0], [.07, 0], [.12, .1], [.1, .28], [.05, .36], [.06, .4], [0, .4]], 0, 0, 0, 22);
      for (let k = 0; k < 5; k++) q.cyl(K.M.paint, P.leafD, .006, .006, .5, (k - 2) * .03, .55, (k % 2) * .02, 4, (k - 2) * .12);
      for (let k = 0; k < 5; k++) q.sph(K.M.satin, [P.blush, P.butter, P.cream, P.coral, P.sage][k], .045, (k - 2) * .09, .8 + (k % 2) * .05, (k % 2) * .03);
      [P.navy, P.cream, P.rust].forEach((c, k) => q.box(K.M.paint, c, .3, .05, .22, -.75, .025 + k * .052, 0, .006, .15 * k));
      q.sph(K.M.metal, sp.metal, .09, -2.3, .09, 0); }
    // art on the corridor-side wall, sconces either side of the TV
    DR.artwork(K, at(XC - .1, Y + 2.2, z0 + 2.0, -Math.PI / 2), 1.5, 1.05, 4 + s.i);
    for (const sx of [-1, 1]) DR.sconce(K, at(TX + sx * 1.8, Y + 2.2, z0 + SW / 2 - .06, Math.PI), { color: sp.metal });
    { const fc = [P.oak, P.stone, P.tealD, P.navy][s.i], CZf = z0 - SW / 2 + .5 + .4;   // fluted counter front (on the counter collider face)
      DR.panelWall(K, at(55.8, Y + .12, CZf), 3.95, .98, { color: fc, gap: fc, board: .16, cap: false }); }
    // dropped-ceiling feature: slatted timber raft over the lounge, warm reveal
    for (let k = 0; k < 9; k++) K.root.box(K.M.satin, P.oak, .07, .05, 2.6, 53.1 + k * .5, Y + H - .17, z0 + 1.6, .01);
    K.flush();
  }
  function dressCorridor() {
    const K = DR.makeKit(THREE, group, { seed: 77, envMap: envTex, artSize: 1024 }); kits.push(K); const P = DR.PAL, at = (x, y, z, ry = 0) => K.at(x, y, z, ry);
    // runner rug, plants on the old scanned-plant spots, timber ceiling beams, sconces between the paintings
    DR.rug(K, at((XC + XE) / 2 + .1, Y, (ZN + ZS) / 2 - .5), 1.5, ZS - ZN - 4.5, { colors: ['#34445c', '#e9cfa3', '#c97f63', '#ffc857'], edge: 0x26324a, res: 256 });
    DR.plant(K, at(XE - .55, Y, ZS - 1.0), { kind: 'fig', h: 2.4, s: 1.05, pot: P.cream });
    DR.plant(K, at(XE - .55, Y, ZN + .7, 2.1), { kind: 'palm', h: 2.2, s: 1.0, pot: P.terracotta });
    for (let z = ZN + 2 + 1.6; z < ZS - 1; z += 3.2) { K.root.box(K.M.satin, P.oakL, XE - XC - .1, .07, .22, (XC + XE) / 2, Y + HC - .035, z, .02); K.root.box(K.M.glow, 0, XE - XC - .5, .008, .03, (XC + XE) / 2, Y + HC - .072, z, 0); }
    for (const z of [-4.95, 4.95, -14.4, 14.4]) DR.sconce(K, at(XE, Y + 2.15, z, -Math.PI / 2));
    K.flush();
  }
  // ======================================================================= scanned furniture (Poly Haven)
  const detailGroups = suites.map(() => { const g = new THREE.Group(); group.add(g); return g; });
  async function placeModel(id, parent, x, y, z, ry, sc = FS, tint) {
    let m = null; try { m = await assets.polyhaven(id); } catch (e) { m = null; }
    if (!m) return null;
    m.position.set(x, y, z); m.rotation.y = ry; m.scale.setScalar(sc);
    m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material) { const mm = o.material.clone(); if (envTex) { mm.envMap = envTex; mm.envMapIntensity = .6; } if (tint) mm.color && mm.color.multiply(new THREE.Color(tint)); o.material = track(mm); } stats.tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
    parent.add(m); return m;
  }
  const jobs = [];
  suites.forEach(s => {
    if (!s.open) return;
    const g = detailGroups[s.i], z0 = s.z, TX = (XG + XC) / 2 - .2;
    dressSuite(s, g, z0, TX);
  });
  dressCorridor();
  await Promise.all(jobs);


  // ======================================================================= lights
  if (TIER >= 2 && !rectInit) { try { RectAreaLightUniformsLib.init(); rectInit = true; } catch (e) { } }
  // fix loop 1 (perf P1-3): one light rig that follows the suite you are in (moved, never added/removed, so no shader
  // recompiles), instead of 2-3 lights per open suite. Corridor: 2 points. Locked/other suites read by their emissive coves.
  const lights = []; let rig = null;
  const firstOpen = suites.find(s => s.open);
  if (firstOpen) {
    let L;
    if (TIER >= 2 && rectInit) { L = new THREE.RectAreaLight(FINISH[firstOpen.i].cove, 7, 3.4, 4.2); }
    else { L = new THREE.PointLight(FINISH[firstOpen.i].cove, 34, 12, 2); }
    const P = new THREE.PointLight(0xffd8ac, 14, 6, 2);                                     // counter / back bar
    const B = TIER >= 1 ? new THREE.PointLight(0xffe2c0, 8, 6, 2) : null;                  // balcony soffit
    [L, P, B].forEach(x => { if (x) { group.add(x); lights.push(x); } });
    rig = { L, P, B, at: -1 };
  }
  function placeRig(i) {
    if (!rig || rig.at === i || !suites[i] || !suites[i].open) return; rig.at = i;
    const z0 = suites[i].z;
    if (rig.L.isRectAreaLight) { rig.L.position.set((XG + XC) / 2, Y + H - .15, z0 + .6); rig.L.lookAt((XG + XC) / 2, Y, z0 + .6); }
    else rig.L.position.set((XG + XC) / 2, Y + H - .6, z0 + .6);
    rig.L.color.setHex(FINISH[i].cove);
    rig.P.position.set(55.8, Y + 3.0, z0 - SW / 2 + 1.0);
    if (rig.B) rig.B.position.set(50.2, Y + H - .6, z0);
  }
  if (firstOpen) placeRig(firstOpen.i);
  // corridor: ~40 % below the old total (visual P2-4)
  for (const z of [ZS - 6, ZN + 8]) { const L = new THREE.PointLight(0xffd9b0, 14, 14, 2); L.position.set((XC + XE) / 2, Y + HC - .4, z); group.add(L); lights.push(L); }
  group.add(new THREE.HemisphereLight(0xfff1e0, 0x2e2822, .15));

  // ======================================================================= guests (ctx.characters, else the shared base rig)
  const mixers = [], people = [];
  const JACKETS = [0x1f2a3d, 0x2b2b2e, 0x6b5a44, 0x23364d, 0x111214, 0x51657a, 0x17766d], SHIRTS = [0xe9ecef, 0xbfd4ea, 0xf3efe6, 0xd8c8b0, 0x17c3b2];
  const PANTS = [0x1a1d24, 0x2d2b29, 0x3b3f47, 0x4a3d2e, 0xcbbd9f], SKIN = [0xffffff, 0xf0d8c8, 0xc89878, 0x9a6a4e, 0x6a4632, 0xe8c0a0];
  const HAIR_M = ['Hair_SimpleParted', 'Hair_Buzzed', 'Hair_Beard'], HAIR_F = ['Hair_Long', 'Hair_Buns', 'Hair_Long'], HAIRC = [0x2a1d14, 0x0f0c0a, 0x5a3c22, 0x8a6a42, 0x9a948c];
  const pick = a => a[Math.floor(rnd() * a.length)];
  const guestJobs = [];
  suites.forEach(s => {
    if (!s.open) return;
    const z0 = s.z;
    const slots = [
      { x: SEAT_X + .12, z: z0 + SEAT_Z[2], ry: -Math.PI / 2, clip: 'Sitting_Talking_Loop', sit: true },
      { x: SEAT_X + .12, z: z0 + SEAT_Z[3], ry: -Math.PI / 2, clip: 'Sitting_Idle_Loop', sit: true },
      { x: 55.6, z: z0 + 1.0, ry: 0, clip: 'Sitting_Talking_Loop', sit: true, sofa: true },
      { x: 56.6, z: z0 - SW / 2 + 1.45, ry: Math.PI - .4, clip: 'Idle_Talking_Loop', sit: false },
      { x: SEAT_X + .12, z: z0 + SEAT_Z[4], ry: -Math.PI / 2, clip: 'Sitting_Idle_Loop', sit: true },
    ];
    for (let k = 0; k < GUESTS; k++) { const sl = slots[k], female = rnd() < .45; guestJobs.push(spawnGuest(s.i, sl, female)); }
  });
  await Promise.race([Promise.all(guestJobs), new Promise(r => setTimeout(r, 6000))]);

  async function spawnGuest(si, sl, female) {
    const o = { female, pose: sl.sit ? 'sit' : 'idle', clip: sl.clip, interior: true, x: sl.x, y: Y, z: sl.z, yaw: sl.ry, seed: si * 10 + people.length,
      outfit: { jacket: pick(JACKETS), shirt: pick(SHIRTS), pants: pick(PANTS), skin: pick(SKIN), hair: pick(female ? HAIR_F : HAIR_M), hairColor: pick(HAIRC) } };
    const C = ctx.characters; let root = null, external = false;
    if (C && typeof C.spawn === 'function') {
      try { const r = await C.spawn('guest', o); root = r && (r.isObject3D ? r : r.object || r.root); external = !!root; } catch (e) { console.warn('[suites] characters.spawn', e); }
    }
    if (!root) root = await fallbackPerson(o);
    if (!root) return;
    if (root.parent) root.parent.remove(root);
    if (!external) root.scale.setScalar(1.27);
    let yOff = sl.sit && !external ? (sl.sofa ? -.02 : .2) : 0, back = 0;
    if (external) {
      // fix loop 1 (visual P1-6): sit the posed pelvis on the cushion (the clip is evaluated by spawn, so the bone height is real)
      const h = new THREE.Group(); root.rotation.y = Math.PI; root.position.set(0, 0, 0); h.add(root); root = h;   // spawned people face -z, seats here are +z
      if (sl.sit) { h.updateMatrixWorld(true); let pel = null; h.traverse(b => { if (!pel && b.isBone && /^pelvis$/i.test(b.name)) pel = b; });
        if (pel) { const pp = new THREE.Vector3().setFromMatrixPosition(pel.matrixWorld); yOff = (sl.sofa ? .58 : .7) + .06 - pp.y; back = .08 + pp.z; } }
    }
    root.position.set(sl.x - Math.sin(sl.ry) * back, Y + yOff, sl.z - Math.cos(sl.ry) * back); root.rotation.y = sl.ry;
    root.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = true; } });   // fix loop 2 (perf P1-1): cullable
    detailGroups[si].add(root); people.push({ root, external });
  }
  async function fallbackPerson(o) {
    // Only while characters.js exports no spawn(): the shared Quaternius base rig the character animator uses
    // (assets/characters), smart-casual outfit via a material tint. No custom rig.
    const root = await assets.model(o.female ? 'characters/female.glb' : 'characters/male.glb', { shadows: true }).catch(() => null);
    if (!root) return null;
    const bones = {}; root.traverse(b => { if (b.isBone) bones[b.name] = b; });
    let body = null; root.traverse(m => { if (m.isSkinnedMesh && /superhero/i.test((m.material && m.material.name) || m.name)) body = m; });
    if (body) body.material = outfitMaterial(body.material, o.female, o.outfit);
    if (TIER >= 1 && o.outfit.hair) {
      const h = await assets.model('characters/' + o.outfit.hair + '.glb').catch(() => null);
      if (h && body) { const list = []; h.traverse(x => { if (x.isSkinnedMesh) list.push(x); });
        list.forEach(sk => { const nsk = new THREE.Skeleton(sk.skeleton.bones.map(b => bones[b.name] || b), sk.skeleton.boneInverses); const bm = sk.bindMatrix.clone(); body.parent.add(sk); sk.bind(nsk, bm); sk.material = track(sk.material.clone()); sk.material.color.setHex(o.outfit.hairColor); }); }
    }
    const clips = await assets.animations('animations/UAL1_Standard.glb').catch(() => null);
    const clip = clips && (clips.find(c => c.name === o.clip) || clips.find(c => c.name === 'Idle_Loop'));
    if (clip) { const mx = new THREE.AnimationMixer(root); const a = mx.clipAction(clip); a.play(); a.time = rnd() * clip.duration; a.timeScale = RM ? 0 : .85 + rnd() * .3; mx.update(0); mixers.push(mx); }
    root.traverse(m => { if (m.isMesh) stats.tris += (m.geometry.index ? m.geometry.index.count : 0) / 3; });
    return root;
  }
  function outfitMaterial(src, female, of) {
    const m = track(src.clone());
    const Hh = female ? 1.767 : 1.81, Xx = female ? .834 : .929;
    const u = { uJ: { value: new THREE.Color(of.jacket) }, uS: { value: new THREE.Color(of.shirt) }, uP: { value: new THREE.Color(of.pants) }, uSk: { value: new THREE.Color(of.skin) }, uDim: { value: new THREE.Vector2(Hh, Xx) } };
    if (envTex) { m.envMap = envTex; m.envMapIntensity = .4; }
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vBP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBP = position;');
      sh.fragmentShader = 'varying vec3 vBP;\nuniform vec3 uJ, uS, uP, uSk; uniform vec2 uDim;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          float hN = vBP.y / uDim.x, ax = abs(vBP.x) / uDim.y;
          float headM = smoothstep(.836, .846, hN) * (1.0 - step(.05, abs(vBP.x) / uDim.x) * step(hN, .88));
          float handM = smoothstep(.79, .80, ax);
          float cloth = (1.0 - headM) * (1.0 - handM);
          float vNeck = step(0.0, vBP.z) * step(hN, .845) * step(abs(vBP.x) / uDim.x, max(0.0, (hN - .74)) * .3);
          vec3 cc = mix(uP, uJ, smoothstep(.505, .515, hN));
          cc = mix(cc, uS, vNeck);
          cc = mix(cc, uS, smoothstep(.765, .772, ax));
          cc = mix(cc, vec3(.035, .03, .028), 1.0 - smoothstep(.05, .056, hN));
          diffuseColor.rgb = mix(diffuseColor.rgb * uSk, cc, cloth);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .8, cloth);');
    };
    m.customProgramCacheKey = () => 'suite-outfit';
    return m;
  }

  // ======================================================================= interaction data
  const bounds = [{ minX: XC + .2, maxX: XE - .2, minZ: ZN + .25, maxZ: ZS - .25 }];
  const colliders = [];
  const triggers = [], cameras = {};
  const first = suites[0];
  suites.forEach(s => {
    const z0 = s.z, dz = z0 + DOOR_DZ;
    if (!s.open) {
      triggers.push({ id: 'locked-' + (s.i + 1), x: XC + .9, z: dz, r: 1.3, label: `Suite ${s.i + 1} is locked: manage the VIP suites`, panel: 'vip' });
      return;
    }
    bounds.push({ minX: XC - 1.4, maxX: XC + 1.4, minZ: dz - DOOR_W / 2 + .02, maxZ: dz + DOOR_W / 2 - .02 });      // corridor door
    bounds.push({ minX: XG + .2, maxX: XC - .15, minZ: z0 - SW / 2 + .1, maxZ: z0 + SW / 2 - .1 });                // lounge
    bounds.push({ minX: XG - 1.45, maxX: XG + 1.4, minZ: dz - DOOR_W / 2 + .02, maxZ: dz + DOOR_W / 2 - .02 });    // balcony door
    bounds.push({ minX: SEAT_X + .55, maxX: XG - .1, minZ: z0 - SW / 2 + .05, maxZ: z0 + SW / 2 - .05 });          // balcony lane behind the seats
    const TX = (XG + XC) / 2 - .2;
    colliders.push({ x: 55.8, z: z0 - SW / 2 + .5, hw: 2.15, hd: .5 }, { x: 53.25, z: z0 - SW / 2 + .55, hw: .35, hd: .35 },
      { x: TX, z: z0 + .85, hw: 1.2, hd: .55 }, { x: TX, z: z0 + 2.05, hw: 1.0, hd: .62 }, { x: 52.75, z: z0 + 2.15, hw: .75, hd: .75 },
      { x: 57.35, z: z0 + 2.0, hw: .45, hd: .55 }, { x: TX, z: z0 + SW / 2 - .35, hw: 1.6, hd: .35 });
    triggers.push({ id: 'counter-' + (s.i + 1), x: 55.6, z: z0 - SW / 2 + 1.55, r: 1.5, label: 'Manage the VIP suites', panel: 'vip' });
    triggers.push({ id: 'balcony-' + (s.i + 1), x: 50.7, z: dz, r: 1.1, label: 'Watch the match from the balcony', onUse: c => { aimBalcony(s); const p = (c && c.playMatch) || ctx.playMatch; if (p) p({ from: 'suites' }); } });
    const seatT = { id: 'seat-' + (s.i + 1), x: 50.7, z: z0 + 2.1, r: 1.2, label: 'Take a balcony seat', onUse: () => toggleSeat(s, seatT) };
    triggers.push(seatT);
  });
  const lounge = z0 => ({ pos: [57.7, Y + 2.7, z0 + SW / 2 - .5], look: [51.6, Y + 1.1, z0 - 1.6], fov: 46.4 });   // 28 mm
  Object.assign(cameras, {
    corridor: { pos: [XC + 1.5, Y + 2.3, ZS - .6], look: [XC + .6, Y + 1.3, ZN + 6], fov: 53.13 },
    lounge: lounge(first.z),
    counter: { pos: [54.2, Y + 2.3, first.z + .6], look: [56.4, Y + 1.25, first.z - SW / 2 + .3], fov: 39.6 },
    'balcony-wide': { pos: [XG - .25, Y + 2.6, first.z + SW / 2 - .4], look: [20, Y - 9, first.z - 6], fov: 46.4 },
    balcony: { pos: [XG - .5, Y + 2.35, first.z - 2.1], look: [0, 1, 0], fov: 16.1 },                                    // 85 mm, from the empty end of the row
  });
  function aimBalcony(s) { const c = cameras.balcony; c.pos[0] = XG - .5; c.pos[1] = Y + 2.35; c.pos[2] = s.z - 2.1; }

  // ---- balcony seat: 28 -> 85 mm reveal over the pitch (cut under reduced motion); E again / any move stands up
  let seated = null;
  const ease = u => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), lA = new THREE.Vector3(), lB = new THREE.Vector3();
  function toggleSeat(s, trig) {
    if (seated) { stand(); return; }
    aimBalcony(s);
    seated = { s, t: 0, trig, px: player ? player.position.x : 0, pz: player ? player.position.z : 0 };
    trig.label = 'Stand up';
    if (player) player.visible = false;
  }
  function stand() {
    if (!seated) return;
    seated.trig.label = 'Take a balcony seat'; seated = null;
    if (player) player.visible = true;
    if (cam) { cam.fov = 53.13; cam.updateProjectionMatrix(); }
  }
  function seatCam(dt) {
    if (!seated || !cam) return;
    if (player && Math.hypot(player.position.x - seated.px, player.position.z - seated.pz) > .05) { stand(); return; }
    seated.t += dt;
    const u = RM ? 1 : ease(Math.min(1, seated.t / 3.2)), z0 = seated.s.z + 1.56;
    vA.set(XG + .6, Y + 2.7, z0 + 1.2); vB.set(SEAT_X + .3, Y + 1.95, z0);
    lA.set(SEAT_X - 3, Y + .2, z0 - .6); lB.set(0, 1, 0);
    cam.position.lerpVectors(vA, vB, u);
    lA.lerp(lB, u); cam.lookAt(lA);
    cam.fov = 46.4 + (16.1 - 46.4) * u; cam.updateProjectionMatrix();
  }

  // ---- detail culling: full furniture / guests only in the suite you are in, or the ones beside you in the corridor
  function cull() {
    if (!player) return;
    const px = player.position.x, pz = player.position.z;
    // the suite you are in (or the nearest open one from the corridor) owns the light rig
    let cur = -1, bd = 1e9; suites.forEach(s => { const d = Math.abs(pz - s.z); if (s.open && d < bd) { bd = d; cur = s.i; } });
    if (cur >= 0) placeRig(cur);
    suites.forEach(s => {
      let on = false, shell = true;
      if (px < XC) { on = Math.abs(pz - s.z) < SW / 2 + .2; shell = on || (px < XG && Math.abs(pz - s.z) < PITCH * 1.05); }   // inside a suite: neighbours only from the balcony
      else on = Math.abs(pz - s.z) < PITCH * 1.05;
      detailGroups[s.i].visible = on;
      (batchMeshes[s.detail] || []).forEach(m => { m.visible = on; });
      (batchMeshes[s.batch] || []).forEach(m => { m.visible = shell; });
    });
  }
  cull();

  const spawn = { x: XC + 1.4, y: Y, z: ZS - 2.0, yaw: 0 };
  return {
    group, spawn,
    exits: [{ x: XC + 1.4, z: ZS - .8, r: 1.4, label: 'Back to the concourse' }],
    // sittable seats for main.js SIT: balcony seats the guests do not use (0, 1, 5) and the free end of each sofa
    seats: suites.filter(s => s.open).flatMap(s => [...[0, 1, 5].map(k => ({ id: `balcony-${s.i}-${k}`, x: SEAT_X + .12, y: Y + .7, z: s.z + SEAT_Z[k], yaw: Math.PI / 2, floor: Y })),
      { id: `sofa-${s.i}`, x: (XG + XC) / 2 - .2 - 1.0, y: Y + .58, z: s.z + 1.0, yaw: Math.PI, floor: Y }]),
    triggers, cameras, bounds, colliders,
    ceiling: Y + HC + .5,
    windowView: true,
    windows: [{ min: [XB - .6, Y - .8, zc(N - 1) - SW / 2 - .3], max: [XG + .15, Y + H + .2, zc(0) + SW / 2 + .3] }],   // fix loop 1: frustum gate for the stadium window set
    envIntensity: (engine && engine.TOD && engine.tod && engine.TOD[engine.tod] && engine.TOD[engine.tod].env) || .42,
    environment: null,
    camBack: 3.2, camUp: 2.1,
    stats: Object.assign(stats, { open: OPEN, guests: GUESTS, occ: +occ.toFixed(2) }),
    update(dt) {
      cull();
      for (const m of mixers) m.update(dt);
      seatCam(dt);
    },
    dispose() {
      stand();
      people.forEach(p => { if (p.external && ctx.characters) { const C = ctx.characters; try { (C.release || C.despawn || (() => {}))(p.root); } catch (e) { } } });
      mixers.forEach(m => m.stopAllAction());
      group.traverse(o => { if (o.isLight && o.dispose) o.dispose(); });
      // scanned furniture geometry is shared with the asset cache: only dispose what this module created
      disposables.forEach(x => x && x.dispose && x.dispose());
      kits.forEach(k => k.dispose());
    },
  };
}

/* ------------------------------------------------------------------ canvas textures (generated, original) */
function signCanvas(THREE, n, open) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#0c0f14'; g.fillRect(0, 0, 512, 128);
  g.fillStyle = open ? '#17c3b2' : '#7a5a2a'; g.fillRect(0, 118, 512, 10);
  g.font = '600 64px Barlow, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = open ? '#f4efe6' : '#8a8378'; g.fillText('SUITE ' + n, 256, 60);
  if (!open) { g.strokeStyle = '#ff9a2a'; g.lineWidth = 5; g.strokeRect(440, 52, 34, 30); g.beginPath(); g.arc(457, 52, 12, Math.PI, 0); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function screenCanvas(THREE, club, k) {
  // broadcast-style frame: striped pitch seen from a high camera, players as dots, score strip with the club name
  const c = document.createElement('canvas'); c.width = 1024; c.height = 576; const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 576); grd.addColorStop(0, '#2f6e34'); grd.addColorStop(1, '#3f8f42'); g.fillStyle = grd; g.fillRect(0, 0, 1024, 576);
  for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)'; g.beginPath(); g.moveTo(i * 100 - 120, 576); g.lineTo(i * 100 - 20, 576); g.lineTo(i * 85 + 80, 120); g.lineTo(i * 85, 120); g.fill(); }
  g.fillStyle = '#1a2a3a'; g.fillRect(0, 0, 1024, 120);
  for (let i = 0; i < 400; i++) { g.fillStyle = ['#17c3b2', '#f4f1ea', '#ffc857', '#2b3a55'][i % 4]; g.fillRect((i * 37) % 1024, 20 + ((i * 53) % 90), 6, 8); }
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 4; g.beginPath(); g.moveTo(60, 540); g.lineTo(964, 540); g.lineTo(880, 140); g.lineTo(144, 140); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(512, 140); g.lineTo(512, 540); g.stroke(); g.beginPath(); g.ellipse(512, 330, 90, 50, 0, 0, Math.PI * 2); g.stroke();
  const pl = [[300, 300], [380, 420], [450, 250], [520, 360], [600, 280], [640, 450], [700, 330], [760, 230], [420, 480], [560, 210]];
  pl.forEach(([x, y], i) => { g.fillStyle = i % 2 ? '#ff5d5d' : '#17c3b2'; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x - 8, y + 8, 16, 4); });
  g.fillStyle = '#fff'; g.beginPath(); g.arc(540, 330, 6, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(12,16,26,.88)'; g.fillRect(40, 30, 360, 46); g.fillStyle = '#17c3b2'; g.fillRect(40, 30, 8, 46);
  g.font = '600 26px Barlow, Arial, sans-serif'; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(club.toUpperCase().slice(0, 18), 60, 54);
  g.fillStyle = '#ffc857'; g.fillText('LIVE', 330, 54);
  const vg = g.createRadialGradient(512, 288, 200, 512, 288, 620); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.35)'); g.fillStyle = vg; g.fillRect(0, 0, 1024, 576);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function artCanvas(THREE, k) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320; const g = c.getContext('2d');
  const pal = [['#e9e1d3', '#17c3b2', '#1b2540', '#ffc857'], ['#1b2540', '#f4f1ea', '#17c3b2', '#ff5d5d'], ['#d9c9ae', '#1b2540', '#ffc857', '#17c3b2']][k];
  g.fillStyle = pal[0]; g.fillRect(0, 0, 512, 320);
  let s = 7 + k * 13; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9; i++) { g.fillStyle = pal[1 + i % 3]; g.globalAlpha = .55 + r() * .4; const w = 60 + r() * 220, h = 8 + r() * 70; g.save(); g.translate(r() * 512, r() * 320); g.rotate((r() - .5) * .6); g.fillRect(-w / 2, -h / 2, w, h); g.restore(); }
  g.globalAlpha = 1; g.strokeStyle = pal[2]; g.lineWidth = 3; g.beginPath(); g.arc(256 + (k - 1) * 80, 160, 70, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${r() * .05})`; g.fillRect(r() * 512, r() * 320, 2, 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// floor AO / contact shadows: plane covers x XB..XC (u: west->east), z z0-SW/2..z0+SW/2 (v: north->south after rotation)
function aoCanvas(THREE, z0, open) {
  const W = 512, Hh = 376; const c = document.createElement('canvas'); c.width = W; c.height = Hh; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, Hh);
  const sx = W / (XC - XB), sz = Hh / SW;
  const X = x => (x - XB) * sx, Z = z => (z - (z0 - SW / 2)) * sz;
  g.filter = 'blur(10px)'; g.fillStyle = 'rgba(255,255,255,.55)';
  // walls: inner edge darkening
  g.fillRect(0, 0, W, 10); g.fillRect(0, Hh - 10, W, 10); g.fillRect(W - 10, 0, 10, Hh);
  g.fillRect(X(XG) - 4, 0, 8, Hh);
  const blob = (x, z, w, d, a = .8, bl = 8) => { g.filter = `blur(${bl}px)`; g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(X(x - w / 2), Z(z - d / 2), w * sx, d * sz); };
  // seat riser and seats
  blob(49.25, z0, 1.35, SW - .1, .55, 6);
  if (open) {
    const TX = (XG + XC) / 2 - .2;
    blob(TX, z0 + .85, 2.4, 1.1, .85); blob(TX, z0 + 2.05, 1.9, 1.15, .6, 12); blob(52.75, z0 + 2.15, 1.25, 1.4, .7); blob(57.35, z0 + 2.0, .85, 1.0, .7);
    blob(55.8, z0 - SW / 2 + .5, 4.2, 1.0, .9, 6); blob(53.25, z0 - SW / 2 + .55, .6, .6, .6); blob(TX, z0 + SW / 2 - .32, 3.2, .6, .8, 6);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}
function corridorAO(THREE) {
  // plane: u along z (ZN->ZS), v along x (XC->XE) after the double rotation
  const c = document.createElement('canvas'); c.width = 96; c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 96, 1024); g.filter = 'blur(8px)'; g.fillStyle = 'rgba(255,255,255,.6)';
  g.fillRect(0, 0, 9, 1024); g.fillRect(87, 0, 9, 1024); g.fillRect(0, 0, 96, 10); g.fillRect(0, 1014, 96, 10);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
