// characters.js  (owner: game-character-animator)
// People, match players, referees, staff, crowd and cars for Owner Mode (design/brief.md §4, §5, §12).
// Visual only: the game keeps moving its legacy Groups (ctx.refs.PEOPLE, traffic, cart). This module hides their
// primitive children, attaches skinned Quaternius characters / procedural PBR cars as children, and drives
// animation from each Group's frame-to-frame motion. No gameplay value, collider, path or radius is changed.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V3 = THREE.Vector3, Q = THREE.Quaternion;
const TIERS = {
  low:       { crowd: .4, pool: 0,  cull: 95,  shadow: 0,  lod1: 8,  lod2: 22,  cell: [40, 80],  far: 4 },
  medium:    { crowd: .7, pool: 4,  cull: 125, shadow: 18, lod1: 12, lod2: 30,  cell: [64, 128], far: 3 },
  high:      { crowd: 1,  pool: 8,  cull: 160, shadow: 28, lod1: 15, lod2: 38,  cell: [64, 128], far: 2 },
  cinematic: { crowd: 1,  pool: 28, cull: 240, shadow: 90, lod1: 45, lod2: 130, cell: [64, 128], far: 1 },
};
const PERSON_H = 2.4, PLAYER_SCALE = .85;
let tier = TIERS.high, tierName = 'high', CTX = null, TOD = 'golden';
const rngOf = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
const C = h => new THREE.Color(h);

/* ------------------------------------------------------------------ movie pass 2026-12-28: original cartoon people (user request)
 Default STYLE 'cartoon': Quaternius base bodies + hair (CC0), soft 3-step toon ramp on direct light, a subtle rim light, an
 inverted-hull outline on High/Cinematic at LOD0, seeded per-person proportions (height, width, head size), 8 skin tones,
 code-built hair (curly, ponytail, cap) and accessories (glasses, backpack, lanyard, headset). ?people=real (or
 window.PEOPLE_STYLE='real') keeps the Rocketbox path unchanged. */
const STYLE = (() => { try { const q = new URLSearchParams(location.search).get('people'); return q === 'real' || window.PEOPLE_STYLE === 'real' ? 'real' : 'cartoon'; } catch (e) { return 'cartoon'; } })();
const CARTOON = STYLE === 'cartoon';
const TOON_GLSL = /* glsl */`
uniform float omRimK;
float omToon(float x) { return .14 * smoothstep(-.45, -.12, x) + .48 * smoothstep(-.04, .1, x) + .38 * smoothstep(.36, .5, x); }
`;
// toon ramp on the diffuse term only (specular/sheen keep the physical dotNL, so grazing GGX never blows up)
const TOON_RE = THREE.ShaderChunk.lights_physical_pars_fragment
  .replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color; vec3 omIrrT = omToon( dot( geometryNormal, directLight.direction ) ) * directLight.color;')
  .replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', 'reflectedLight.directDiffuse += omIrrT * diffuseBRDF * ( 1.0 - F );');
const TOON_U = { omRimK: { value: .55 } };
/** soft cel ramp on every direct light + rim; works on MeshStandard/MeshPhysical (keeps IBL, area and point lights) */
function toonify(sh) {
  if (!CARTOON) return;
  sh.uniforms.omRimK = TOON_U.omRimK;
  sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', TOON_GLSL + TOON_RE)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { float omF = 1. - saturate(dot(normalize(normal), normalize(vViewPosition))); float omRm = smoothstep(.5, .82, omF);
        reflectedLight.indirectDiffuse += (reflectedLight.indirectDiffuse * 1.6 + reflectedLight.directDiffuse * .22) * omRm * omRimK;
        reflectedLight.directSpecular *= .55; }`);
}
const ACC_MATS = new Map();
function accMat(col, rough = .6, metal = 0) {
  const k = col + ':' + rough + ':' + metal; if (ACC_MATS.has(k)) return ACC_MATS.get(k);
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: metal, envMapIntensity: .6 });
  m.onBeforeCompile = toonify; m.customProgramCacheKey = () => 'omAcc' + (CARTOON ? 'T' : ''); ACC_MATS.set(k, m); return m;
}
// realistic palettes with a few brights (user: variety); skin multipliers on the base texture, light -> deep
const SKIN8 = [[1.2, 1.2, 1.24], [1.1, 1.06, 1.04], [1, 1, 1], [.9, .84, .76], [.76, .66, .56], [.6, .5, .42], [.45, .36, .3], [.3, .23, .19]];
const HAIRC8 = [0x14100d, 0x14100d, 0x2e1d12, 0x2e1d12, 0x4f3420, 0x6b4a2c, 0x7a3a1e, 0xa8743e, 0xd6b46a, 0x8f8c88, 0xc8c5c0];
const TOPS = [0x1F2A44, 0x3B4A66, 0x6b6e73, 0x2b2b2e, 0x6B7349, 0x4f5d3a, 0xC8B08A, 0x4A6283, 0x7a2e3a, 0x8c3b2f, 0xF2F0EA, 0xFFFFFF, 0x9DB4C0,
  0xE2B33C, 0x2E8B7A, 0xC84B5B, 0x5B6CC8, 0xF08A3C, 0x88B04B, 0xB57EDC];
const BOTS = [0x1F2A44, 0x2A3550, 0x3B4A66, 0x4A6283, 0x3a3c40, 0x1b1c1f, 0x6b6e73, 0xC2B08E, 0x6B7349, 0x5a4632, 0xE9E4D8, 0x7a2e3a];
const SHOES8 = [0x1a1a1a, 0xf2f2f2, 0x5a3b26, 0x2c3444, 0x8a8a8a, 0xC84B5B, 0x3a2a1e, 0xE2B33C];
const CAPS = [0x1F2A44, 0x17C3B2, 0xC84B5B, 0xF2F0EA, 0x2b2b2e, 0xE2B33C, 0x4f5d3a];
const BAGS = [0x2b2b2e, 0x1F2A44, 0x6B7349, 0xC84B5B, 0x8c6a45, 0x4A6283];
// hair: GLB styles plus code-built ('curly', 'pony', 'cap'); [] = bald / shaved
const HAIR_M8 = [['Hair_SimpleParted'], ['Hair_Buzzed'], ['Hair_Buzzed', 'Hair_Beard'], ['Hair_SimpleParted', 'Hair_Beard'], [], ['Hair_Beard'], ['curly'], ['cap'], ['Hair_Buzzed', 'cap'], ['curly', 'Hair_Beard']];
const HAIR_F8 = [['Hair_Long'], ['Hair_Buns'], ['Hair_BuzzedFemale'], ['pony'], ['curly'], ['Hair_Long', 'cap'], ['pony', 'cap'], ['Hair_BuzzedFemale', 'pony']];
const vary = (r, a, b) => a + r() * (b - a);
/** per-person body proportions + accessories (seeded) */
function cartoonBody(r, kind) {
  const staff = /^(vendor|staff|steward|server)$/.test(kind), media = /^(reporter|press|commentator|spokesperson)$/.test(kind), player = /^(home|away|home-gk|away-gk|referee|player)$/.test(kind);
  const acc = [];
  if (!player) { if (r() < .24) acc.push('glasses'); if (!staff && !media && r() < .2) acc.push('backpack'); }
  if (staff || kind === 'steward') acc.push('lanyard');
  if (media) acc.push(r() < .5 ? 'headset' : 'lanyard');
  return { hvar: player ? vary(r, .95, 1.05) : vary(r, .92, 1.08), wvar: player ? vary(r, .96, 1.05) : vary(r, .95, 1.06), head: player ? vary(r, 1.06, 1.14) : vary(r, 1.08, 1.2), acc,
    bag: pick(r, BAGS), lens: r() < .3 ? 0x1a1a1a : pick(r, [0x2b2b2e, 0x7a2e3a, 0x8c6a45, 0x3B4A66]), cap: pick(r, CAPS) };
}
// neighbours differ: score candidate looks against the last people made and keep the least similar one
const RECENT = [];
const sigOf = k => [k.sex, (k.hair || []).join('+'), k.hairColor, k.top, k.bottom, k.skin, (k.accs || []).join('+')];
function similarity(a, b) { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] === b[i]) n += i === 1 || i === 3 ? 2 : 1; return n; }
function distinct(gen, seed, tries = 7) {
  let best = null, bs = 1e9;
  for (let k = 0; k < tries; k++) {
    const look = gen(rngOf(seed + k * 7919)), sg = sigOf(look); let s = 0; for (const q of RECENT) s = Math.max(s, similarity(sg, q));
    if (s < bs) { bs = s; best = look; } if (s <= 2) break;
  }
  RECENT.push(sigOf(best)); if (RECENT.length > 14) RECENT.shift(); return best;
}
function shiftHex(hex, r, amt = .14) { const c = new THREE.Color(hex), h = {}; c.getHSL(h); c.setHSL((h.h + (r() - .5) * .06 + 1) % 1, THREE.MathUtils.clamp(h.s + (r() - .5) * .2, 0, 1), THREE.MathUtils.clamp(h.l + (r() < .5 ? -amt : amt), .06, .94)); return c.getHex(); }

/* ------------------------------------------------------------------ palettes (brief §3, §4) */
const SKIN = [[1.18, 1.2, 1.25], [1, 1, 1], [.75, .70, .64], [.45, .37, .31], [.22, .16, .13]];
const HAIRC = [0x17110d, 0x2e1d12, 0x5a3820, 0x7a3a1e, 0xb08a58, 0x8a8a86];
const PED_TOP = [0xE8DCC4, 0xC8B08A, 0x4A6283, 0x6B7349, 0xB5603E, 0xF2F0EA, 0x1F2A44, 0x2b2b2e, 0x9DB4C0, 0xD98E6A];
const PED_BOT = [0x3B4A66, 0x2A3550, 0xC2B08E, 0x3a3c40, 0x1b1c1f, 0x6B7349, 0xE9E4D8];
const SHOES = [0x1a1a1a, 0xf2f2f2, 0x5a3b26, 0x2c3444, 0x8a8a8a];
const FAN_TOP = [0x17C3B2, 0x17C3B2, 0x17C3B2, 0xF4F4F0, 0xF4F4F0, 0x17C3B2, 0x0F8C80, 0xF4F4F0, 0x1B2540, 0x6b6e73, 0x2b2b2e, 0xC8B08A, 0x4A6283];
const KIT = {
  home:     { top: 0x17C3B2, bottom: 0xF4F4F0, sock: 0x17C3B2, acc: 0xFFC857, num: 0xFFC857 },
  'home-gk':{ top: 0xFFC857, bottom: 0x1B2540, sock: 0x1B2540, acc: 0x1B2540, num: 0x1B2540, glove: 0xF4F4F0 },
  away:     { top: 0xFF5D5D, bottom: 0x1B2540, sock: 0x1B2540, acc: 0xF4F4F0, num: 0xF4F4F0 },
  'away-gk':{ top: 0x7B5CD6, bottom: 0x3A2A70, sock: 0x7B5CD6, acc: 0xF4F4F0, num: 0xF4F4F0, glove: 0x1a1a1a },
  referee:  { top: 0xB8E34A, bottom: 0x141518, sock: 0x141518, acc: 0x141518, num: 0x141518 },
};

/* ------------------------------------------------------------------ body shader (procedural clothing on the base mesh) */
const REGION_GLSL = /* glsl */`
uniform vec4 uL1; // shoulderX, wristX, neckY, waistY
uniform vec4 uL2; // kneeY, ankleY, armGuardY, H
uniform vec4 uF1; // sleeveX, legEndY, sockTopY, accent
uniform vec4 uF2; // suit, hiVis, glove, number(0 none)
struct OmR { float top, bottom, shoe, sock, acc, glove, vshirt, tie, band, arm, torso, sole, lapel, button, cuff, collar, hemline; };
float omS(float e, float x){ return smoothstep(e - .003, e + .003, x); }
OmR omRegions(vec3 p){
  OmR r; float ax = abs(p.x);
  r.arm = omS(uL1.x, ax) * omS(uL2.z, p.y);
  float front = smoothstep(-.01, .02, p.z);
  float neck = uL1.z - .035 * front * (1. - smoothstep(0., .075, ax)) + .10 * smoothstep(.06, .13, ax);
  r.torso = (1. - r.arm) * omS(uL1.w, p.y) * (1. - omS(neck, p.y));
  float sleeve = r.arm * (1. - omS(uF1.x, ax));
  r.top = max(r.torso, sleeve);
  float legs = (1. - r.arm) * (1. - omS(uL1.w, p.y));
  float hem = legs * uF2.x * omS(uL1.w - .17, p.y);  // suit jacket hangs below the waist
  r.top = max(r.top, hem); legs *= 1. - hem;
  r.shoe = legs * (1. - omS(uL2.y + .035, p.y));
  r.sole = r.shoe * (1. - omS(.012, p.y));
  r.sock = legs * (1. - r.shoe) * step(.001, uF1.z) * (1. - omS(uF1.z, p.y));
  r.bottom = legs * (1. - r.shoe) * (1. - r.sock) * omS(uF1.y, p.y);
  float collar = r.torso * omS(neck - .016, p.y);
  float cuff = sleeve * omS(uF1.x - .02, ax);
  r.acc = max(collar, cuff) * uF1.w * (1. - uF2.x);
  r.glove = r.arm * omS(uL1.y - .015, ax) * uF2.z;
  float dn = uL1.z - p.y;
  float vw = .085 * clamp(1. - dn / .26, 0., 1.);                       // jacket opening narrows to the top button
  r.vshirt = r.torso * uF2.x * front * (1. - omS(vw, ax));
  r.tie = r.vshirt * (1. - omS(.016 - dn * .012 + step(dn, .03) * .004, ax)) * omS(-.01, dn);
  r.lapel = r.torso * uF2.x * front * (1. - r.vshirt) * (1. - omS(vw + .045 * clamp(1. - dn / .30, 0., 1.) + .004, ax));
  r.collar = uF2.x * (1. - r.arm) * omS(neck - .002, p.y) * (1. - omS(neck + .045 - .02 * front, p.y)) * (1. - omS(.085, ax));
  r.hemline = uF2.x * (1. - r.arm) * (omS(uL1.w - .178, p.y) * (1. - omS(uL1.w - .15, p.y)) + (1. - front) * (1. - omS(.004, ax)) * omS(uL1.w - .17, p.y) * (1. - omS(uL1.w + .05, p.y)));
  float bt = r.torso * uF2.x * front * (1. - omS(.008, length(vec2(p.x, dn - .285)))) + r.torso * uF2.x * front * (1. - omS(.008, length(vec2(p.x, dn - .37))));
  r.button = clamp(bt, 0., 1.);
  r.cuff = sleeve * uF2.x * omS(uF1.x - .025, ax);
  float b1 = omS(uL1.w + .10, p.y) * (1. - omS(uL1.w + .13, p.y));
  float b2 = omS(uL1.w + .19, p.y) * (1. - omS(uL1.w + .22, p.y));
  r.band = r.top * uF2.y * max(b1, b2);
  return r;
}`;

const NUMTEX = (() => {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const g = c.getContext('2d');
  g.clearRect(0, 0, 2048, 256); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let n = 1; n <= 16; n++) { g.font = '700 200px "Barlow Condensed", "Arial Narrow", Arial, sans-serif'; g.fillStyle = '#fff'; g.fillText(String(n), (n - 1) * 128 + 64, 136, 120); }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
})();

function bodyMaterial(T, look, physical, outlineOf) {
  const src = T.bodyMat;
  const P = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new P({ map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: null, roughness: 1, metalness: 0, side: outlineOf ? THREE.BackSide : THREE.FrontSide });
  if (src.normalScale) m.normalScale.copy(src.normalScale);
  if (CARTOON) m.normalScale.multiplyScalar(.3);   // cartoon: soft, mostly flat surfaces
  if (outlineOf) { m.defines = { OM_OUTLINE: '' }; m.userData.u = outlineOf.userData.u; m.polygonOffset = true; m.polygonOffsetFactor = 5; m.polygonOffsetUnits = 10; }
  if (physical) { m.sheen = .35; m.sheenRoughness = .55; m.sheenColor = new THREE.Color(0xffd8c8); }
  const U = m.userData.u = {
    uL1: { value: T.L1 }, uL2: { value: T.L2 }, uAx: { value: T.AX }, uBuild: { value: new THREE.Vector4() },
    uF1: { value: new THREE.Vector4() }, uF2: { value: new THREE.Vector4() },
    uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() }, uShoe: { value: new THREE.Color() },
    uSock: { value: new THREE.Color() }, uAcc: { value: new THREE.Color() }, uGlove: { value: new THREE.Color() },
    uShirt: { value: new THREE.Color(0xf4f4f0) }, uTie: { value: new THREE.Color(0xff5d5d) },
    uSkinMul: { value: new THREE.Vector3(1, 1, 1) }, uNumCol: { value: new THREE.Color() }, uNumTex: { value: NUMTEX },
    uMaskMode: { value: 0 }, uSheenCloth: { value: physical ? 1 : 0 }, uOutW: { value: .0045 }, uFoot: { value: T.FOOT || new THREE.Vector4() },
  };
  if (outlineOf) Object.assign(U, outlineOf.userData.u); else applyLook(m, T, look);
  if (outlineOf) m.userData.u = U;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    // fix loop 1 (visual P1-5): clothes are no longer paint on a bodybuilder. Cloth regions take a Taubin-smoothed copy of
    // the body (aSmooth, aSmoothN: muscle definition removed, volume kept), sit looser on the body, and uBuild reshapes
    // non-athletes (x: limb girth, y: shoulder/lat width, z: belly, w: cloth smoothing amount). Bind space, T-pose.
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;\nattribute vec3 aSmooth; attribute vec3 aSmoothN; uniform vec4 uBuild, uAx, uFoot; uniform float uOutW;\n' + REGION_GLSL)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        OmR omRv = omRegions(position);
        float omClothV = clamp(omRv.top + omRv.bottom + omRv.sock * .5, 0., 1.) * (1. - omRv.glove) * uBuild.w;
        objectNormal = normalize(mix(objectNormal, aSmoothN, omClothV));`)
      .replace('#include <morphtarget_vertex>', `
        // movie pass: the female base mesh has a tiptoe (heel) foot that the shared clips fold into a spike behind the
        // ankle; its foot is collapsed into the ankle and a flat shoe (re-based from the male shoe) is worn instead
        if (uFoot.x > .5 && position.y < uFoot.y) transformed = vec3(sign(position.x) * uFoot.z, uFoot.y - .015, uFoot.w);
        #ifdef OM_OUTLINE
        transformed += normalize(objectNormal) * uOutW;
        #endif
        #include <morphtarget_vertex>`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBind = position; { OmR r = omRv;
        transformed += aSmooth * omClothV;
        float ax = abs(transformed.x), sx = sign(transformed.x);
        // shoulders / lats: narrower upper torso; arms follow so they stay attached
        float up = smoothstep(uL1.w, uL1.w + .3, transformed.y) * (1. - smoothstep(uL1.z - .02, uL1.z + .08, transformed.y));
        // fix loop 2 (visual P2-5): the shift fades out along the upper arm, so forearms, hands and fingers keep their bind offsets
        // (a constant shift there was rotated by the finger bones into the stretched 'claw' hands)
        transformed.x -= sx * uBuild.y * min(ax, uL1.x) * up * (1. - smoothstep(uL1.x, uL1.x + .24, ax));
        // arm girth around the T-pose arm axis (uAx.xy), legs around the thigh axis (x uAx.z, z uAx.w -> ankle uL2.y)
        float armW = smoothstep(uL1.x - .07, uL1.x + .02, ax) * (1. - r.glove) * (1. - smoothstep(uL1.y - .05, uL1.y - .01, ax));   // hands untouched
        transformed.yz = mix(transformed.yz, uAx.xy + (transformed.yz - uAx.xy) * (1. - uBuild.x), armW);
        // leg girth around the thigh/calf axis (x .114), glutes included
        float legW = (1. - armW) * (1. - smoothstep(uL1.w - .2, uL1.w - .06, transformed.y)) * (1. - r.shoe) * smoothstep(.02, .07, ax);
        float zc = mix(uAx.w - .052, uAx.w, smoothstep(uL2.y, uL1.w - .1, transformed.y));
        vec2 lq = vec2(ax - uAx.z, transformed.z - zc) * (1. - uBuild.x * (.75 + .25 * smoothstep(uL2.x, uL1.w - .1, transformed.y)));
        transformed.x = mix(transformed.x, sx * (uAx.z + lq.x), legW); transformed.z = mix(transformed.z, zc + lq.y, legW);
        // belly (heavy build)
        transformed.z += uBuild.z * exp(-pow((transformed.y - uL1.w + .06) / .14, 2.)) * smoothstep(-.03, .07, position.z) * (1. - smoothstep(.07, .19, ax)) * (1. - armW);
        // fix loop 2 (visual P2-5): a suit jacket falls straight from the small of the back over the seat, so the buttocks
        // no longer read through it (back half of the jacket below the waist is pushed out to one vertical plane)
        { float jb = uF2.x * (1. - armW) * max(r.top, r.hemline) * (1. - smoothstep(-.02, .03, position.z)) * (1. - smoothstep(uL1.w - .04, uL1.w + .08, position.y)) * (1. - r.arm) * smoothstep(uL1.w - .2, uL1.w - .1, position.y) * smoothstep(.02, .06, abs(position.x));
          float zp = uAx.w - .14; transformed.z = mix(transformed.z, min(transformed.z, zp), jb); }
        transformed += normal * (r.top * (.013 + .014 * uF2.x) + uF2.x * (1. - r.arm) * smoothstep(uL1.w + .05, uL1.w - .12, position.y) * smoothstep(uL1.w - .2, uL1.w - .15, position.y) * .03 + r.bottom * (.018 + .008 * uF2.x) - r.shoe * .012 + r.sock * .005 + r.glove * .008 - r.vshirt * .0 + r.lapel * .0 + r.collar * .008)   /* fix loop 2: no displacement step at the shirt V / lapel (it rendered as a jagged edge) */; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBind; uniform vec3 uTop, uBottom, uShoe, uSock, uAcc, uGlove, uShirt, uTie, uSkinMul, uNumCol;
      uniform sampler2D uNumTex; uniform float uMaskMode, uSheenCloth;\n` + REGION_GLSL)
      .replace('#include <map_fragment>', `
        vec4 omTex = texture2D(map, vMapUv);
        OmR R = omRegions(vBind);
        float wv = .94 + .06 * sin(vBind.x * 1400.) * sin(vBind.y * 1400. + vBind.z * 900.);
        vec3 omC = omTex.rgb * uSkinMul;
        omC = mix(omC, uTop * wv, R.top);
        omC = mix(omC, vec3(.82, .84, .86), R.band);
        omC = mix(omC, uAcc, R.acc);
        omC = mix(omC, uTop * 1.55 + .012, R.lapel);
        omC = mix(omC, uShirt * wv, max(max(R.vshirt, R.cuff), R.collar));
        omC = mix(omC, uTop * .3, R.hemline);
        omC = mix(omC, vec3(.02), R.button);
        omC = mix(omC, uTie, R.tie);
        omC = mix(omC, uBottom * wv, R.bottom);
        omC = mix(omC, uSock * wv, R.sock);
        omC = mix(omC, uShoe, R.shoe);
        omC = mix(omC, vec3(.9), R.sole * step(.5, dot(uShoe, vec3(.33))) + R.sole * .0);
        omC = mix(omC, uGlove, R.glove);
        // shirt number on the back, small one on the chest
        if (uF2.w > .5) {
          float y0 = uL1.w + .10, y1 = uL1.z - .07;
          vec2 nuv = vec2(vBind.x / .26 + .5, (vBind.y - y0) / (y1 - y0));
          float inB = R.torso * step(vBind.z, -.02) * step(0., nuv.x) * step(nuv.x, 1.) * step(0., nuv.y) * step(nuv.y, 1.);
          float nm = texture2D(uNumTex, vec2((uF2.w - 1. + 1. - nuv.x) / 16., nuv.y)).a * inB;
          vec2 cuv = vec2((vBind.x - .09) / .07 + .5, (vBind.y - (uL1.z - .13)) / .07 + .5);
          float inC = R.torso * step(.02, vBind.z) * step(0., cuv.x) * step(cuv.x, 1.) * step(0., cuv.y) * step(cuv.y, 1.);
          float cm = texture2D(uNumTex, vec2((uF2.w - 1. + cuv.x) / 16., cuv.y)).a * inC;
          omC = mix(omC, uNumCol, max(nm, cm));
        }
        float omCloth = clamp(R.top + R.bottom + R.sock + R.shoe + R.glove + R.collar, 0., 1.);
        diffuseColor *= vec4(omC, omTex.a);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .82, R.top + R.bottom + R.sock);
        roughnessFactor = mix(roughnessFactor, .38, R.shoe);
        roughnessFactor = mix(roughnessFactor, .5, R.tie + R.band);
        roughnessFactor = mix(roughnessFactor, .42, R.lapel);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, omCloth * .95));`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (uMaskMode > .5) gl_FragColor = vec4(clamp(R.top + R.acc + R.band, 0., 1.), 1. - clamp(omCloth, 0., 1.), clamp(R.bottom + R.sock, 0., 1.), 1.);
        #ifdef OM_OUTLINE
        gl_FragColor = vec4(omC * .16 + .006, 1.);
        #endif`);
    toonify(sh);
    if (physical) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_SHEEN
        material.sheenColor = mix(vec3(.18, .10, .08), diffuseColor.rgb * .9 + .05, omCloth) * uSheenCloth;
        material.sheenRoughness = mix(.45, .8, omCloth);
        #endif`);
  };
  m.customProgramCacheKey = () => 'omBody3' + (physical ? 'P' : 'S') + (CARTOON ? 'T' : '') + (outlineOf ? 'O' : '');
  return m;
}
function applyLook(m, T, k) {
  const U = m.userData.u, L = T.lm;
  const sleeveX = k.sleeve === 'long' ? L.wristX - .012 : k.sleeve === 'none' ? L.shoulderX : L.shoulderX + .5 * (L.elbowX - L.shoulderX);
  const legEnd = k.legs === 'long' ? L.ankleY + .02 : L.kneeY + .09;
  U.uF1.value.set(sleeveX, legEnd, k.sock ? L.kneeY - .035 : 0, k.acc != null ? 1 : 0);
  U.uF2.value.set(k.suit ? 1 : 0, k.hivis ? 1 : 0, k.glove != null ? 1 : 0, k.number || 0);
  U.uTop.value.set(k.top); U.uBottom.value.set(k.bottom); U.uShoe.value.set(k.shoe ?? 0x1a1a1a);
  U.uSock.value.set(k.sock ?? k.bottom); U.uAcc.value.set(k.acc ?? 0); U.uGlove.value.set(k.glove ?? 0);
  U.uNumCol.value.set(k.num ?? 0xffffff); if (k.shirt != null) U.uShirt.value.set(k.shirt); if (k.tie != null) U.uTie.value.set(k.tie);
  U.uSkinMul.value.fromArray(CARTOON ? SKIN8[THREE.MathUtils.clamp(k.skin ?? 2, 0, 7)] : SKIN[k.skin ?? 1]);
  const B = BUILDS[k.build || 'athletic'] || BUILDS.athletic; U.uBuild.value.set(B[0], B[1], B[2], k.cloth ?? B[3]);
}
// brief section 4: three builds. [limb girth cut, shoulder/lat cut, belly, cloth smoothing]
const BUILDS = { athletic: [.04, .06, 0, .8], average: [.34, .42, .012, 1], heavy: [.16, .24, .05, 1] };   // fix loop 2 (visual P2-5): narrower shoulders/lats, slimmer arms
const buildFor = r => { const x = r(); return x < .68 ? 'average' : x < .88 ? 'heavy' : 'athletic'; };

/* Taubin-smoothed body (low-pass on the welded mesh) -> per-vertex displacement + normal, shared by all LODs */
function clothSmooth(t) {
  const g = t.lods[0], P = g.attributes.position, n = P.count, idx = g.index.array;
  const key = new Map(), weld = new Int32Array(n); let m = 0;
  for (let i = 0; i < n; i++) { const k = Math.round(P.getX(i) * 1e4) + ',' + Math.round(P.getY(i) * 1e4) + ',' + Math.round(P.getZ(i) * 1e4); let w = key.get(k); if (w === undefined) { w = m++; key.set(k, w); } weld[i] = w; }
  const pos = new Float32Array(m * 3); for (let i = 0; i < n; i++) { const w = weld[i]; pos[w * 3] = P.getX(i); pos[w * 3 + 1] = P.getY(i); pos[w * 3 + 2] = P.getZ(i); }
  const nb = Array.from({ length: m }, () => new Set());
  for (let i = 0; i < idx.length; i += 3) { const a = weld[idx[i]], b = weld[idx[i + 1]], c = weld[idx[i + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  const NB = nb.map(x => Int32Array.from(x)); let cur = pos.slice(), nxt = new Float32Array(m * 3);
  // plain Laplacian (shrinks: removes muscle relief), then the shrink is given back along the smoothed normal below
  for (let it = 0; it < 30; it++) {
    const f = .5;
    for (let v = 0; v < m; v++) { const L = NB[v]; if (!L.length) { nxt[v * 3] = cur[v * 3]; nxt[v * 3 + 1] = cur[v * 3 + 1]; nxt[v * 3 + 2] = cur[v * 3 + 2]; continue; }
      let x = 0, y = 0, z = 0; for (let j = 0; j < L.length; j++) { const u = L[j] * 3; x += cur[u]; y += cur[u + 1]; z += cur[u + 2]; }
      const k = 1 / L.length; nxt[v * 3] = cur[v * 3] + f * (x * k - cur[v * 3]); nxt[v * 3 + 1] = cur[v * 3 + 1] + f * (y * k - cur[v * 3 + 1]); nxt[v * 3 + 2] = cur[v * 3 + 2] + f * (z * k - cur[v * 3 + 2]); }
    [cur, nxt] = [nxt, cur];
  }
  // normals of the smoothed surface (area weighted, welded)
  const wn = new Float32Array(m * 3), A = new V3(), Bv = new V3(), Cv = new V3();
  for (let i = 0; i < idx.length; i += 3) { const a = weld[idx[i]], b = weld[idx[i + 1]], c = weld[idx[i + 2]];
    A.fromArray(cur, a * 3); Bv.fromArray(cur, b * 3).sub(A); Cv.fromArray(cur, c * 3).sub(A); Bv.cross(Cv);
    for (const q of [a, b, c]) { wn[q * 3] += Bv.x; wn[q * 3 + 1] += Bv.y; wn[q * 3 + 2] += Bv.z; } }
  { // give back the average shrink (2-ring mean of (orig - smooth) . n), so cloth keeps the body's volume but loses its relief
    const sd = new Float32Array(m); for (let v = 0; v < m; v++) { A.fromArray(wn, v * 3).normalize(); sd[v] = (pos[v * 3] - cur[v * 3]) * A.x + (pos[v * 3 + 1] - cur[v * 3 + 1]) * A.y + (pos[v * 3 + 2] - cur[v * 3 + 2]) * A.z; }
    let a1 = sd; for (let k = 0; k < 8; k++) { const a2 = new Float32Array(m); for (let v = 0; v < m; v++) { const L = NB[v]; let q = a1[v]; for (let j = 0; j < L.length; j++) q += a1[L[j]]; a2[v] = q / (L.length + 1); } a1 = a2; }
    for (let v = 0; v < m; v++) { A.fromArray(wn, v * 3).normalize(); const o = Math.max(0, a1[v]); cur[v * 3] += A.x * o; cur[v * 3 + 1] += A.y * o; cur[v * 3 + 2] += A.z * o; }
  }
  const d = new Float32Array(n * 3), nn = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const w = weld[i]; d[i * 3] = cur[w * 3] - P.getX(i); d[i * 3 + 1] = cur[w * 3 + 1] - P.getY(i); d[i * 3 + 2] = cur[w * 3 + 2] - P.getZ(i);
    A.fromArray(wn, w * 3).normalize(); nn[i * 3] = A.x; nn[i * 3 + 1] = A.y; nn[i * 3 + 2] = A.z; }
  const aS = new THREE.BufferAttribute(d, 3), aN = new THREE.BufferAttribute(nn, 3);
  for (const lg of new Set(t.lods)) { lg.setAttribute('aSmooth', aS); lg.setAttribute('aSmoothN', aN); }
}

/* ------------------------------------------------------------------ templates, clips, synthesized clips */
const T = {}; const HAIRLOD = new Map(); let HAIRG = {}, hairMats = new Map(), ANIM_PELVIS = .9167, simplifier = null;
async function loadTemplate(A, sex, raw, srcOnly) {
  const g = await A.gltf(`characters/${sex === 'm' ? 'male' : 'female'}.glb`); if (!g) throw new Error('character glb missing');
  const scene = g.scene; let body, eyes, brows;
  scene.traverse(o => { if (o.isSkinnedMesh) { if (o.material.name === 'MI_Eyes') eyes = o; else if (/hero/i.test(o.name)) body = o; else brows = o; } });
  const sk = body.skeleton, bpos = n => { const i = sk.bones.findIndex(b => b.name === n); return new V3().setFromMatrixPosition(sk.boneInverses[i].clone().invert()); };
  body.geometry.computeBoundingBox(); const H = body.geometry.boundingBox.max.y;
  const sL = Math.sign(bpos('upperarm_l').x) || 1;
  const lm = { H, sL, shoulderX: Math.abs(bpos('upperarm_l').x) + .035, elbowX: Math.abs(bpos('lowerarm_l').x), wristX: Math.abs(bpos('hand_l').x),
    neckY: bpos('neck_01').y + .005, waistY: bpos('spine_01').y + .01, kneeY: bpos('calf_l').y, ankleY: bpos('foot_l').y };
  const t = { sex, scene, body, eyes, brows, H, lm, bodyMat: body.material,
    L1: new THREE.Vector4(lm.shoulderX, lm.wristX, lm.neckY, lm.waistY), L2: new THREE.Vector4(lm.kneeY, lm.ankleY, lm.waistY + .12, H),
    AX: (() => { const a = bpos('upperarm_l'), h = bpos('thigh_l'); return new THREE.Vector4(a.y, a.z, Math.abs(h.x), h.z); })() };
  { const f = bpos('foot_l'); t.FOOT = new THREE.Vector4(sex === 'f' && !srcOnly && T.m && T.m.shoeGeo ? 1 : 0, lm.ankleY + .02, Math.abs(f.x), f.z); }
  t.lods = srcOnly ? [body.geometry, body.geometry, body.geometry] : await buildLods(body.geometry); t.shoeGeo = srcOnly ? null : t.FOOT.x > .5 ? shoesFrom(T.m, t) : buildShoes(t);
  if (!srcOnly) try { clothSmooth(t); } catch (e) { console.warn('[characters] cloth smoothing', e); const z = new THREE.BufferAttribute(new Float32Array(body.geometry.attributes.position.count * 3), 3); for (const lg of new Set(t.lods)) { lg.setAttribute('aSmooth', z); lg.setAttribute('aSmoothN', body.geometry.attributes.normal); } }
  const pelZ = scene.getObjectByName('pelvis').position.z;
  t.clips = prepClips(raw, pelZ / ANIM_PELVIS);
  synthAll(t); measure(t);
  return t;
}
async function buildLods(geo, R = [.3, .1]) {
  try {
    if (!simplifier) { const m = await import('three/addons/libs/meshopt_simplifier.module.js'); simplifier = m.MeshoptSimplifier; await simplifier.ready; }
    const pos = geo.attributes.position, P = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i); }
    const idx = new Uint32Array(geo.index.array);
    const mk = (ratio, err) => {
      const [ni] = simplifier.simplify(idx, P, 3, Math.floor(idx.length * ratio / 3) * 3, err, ['LockBorder']);
      const g2 = new THREE.BufferGeometry(); for (const k in geo.attributes) g2.setAttribute(k, geo.attributes[k]);
      g2.setIndex(new THREE.BufferAttribute(ni, 1)); return g2;
    };
    return [geo, mk(R[0], .01), mk(R[1], .05)];
  } catch (e) { console.warn('[characters] no LOD simplifier', e); return [geo, geo, geo]; }
}
function prepClips(raw, ps) {
  const out = {};
  for (const c of raw) {
    const tr = [];
    for (const t of c.tracks) {
      const [bn, prop] = t.name.split('.');
      if (prop === 'scale' || /_leaf/.test(bn)) continue;
      if (prop === 'position') { if (bn !== 'pelvis') continue; const t2 = t.clone(); for (let i = 0; i < t2.values.length; i++) t2.values[i] *= ps; tr.push(t2); }
      else tr.push(t);
    }
    out[c.name] = new THREE.AnimationClip(c.name, c.duration, tr);
  }
  return out;
}
const _a = new V3(), _b = new V3(), _q = new Q(), _pq = new Q(), _wq = new Q(), _d = new V3();
function aimBone(root, bone, child, dir, w = 1) {
  if (w <= 0) return;
  const p0 = bone.getWorldPosition(_a), cur = child.getWorldPosition(_b).sub(p0).normalize();
  _d.copy(dir).normalize(); if (w < 1) _d.lerp(cur, 1 - w).normalize();
  _q.setFromUnitVectors(cur, _d); bone.getWorldQuaternion(_wq).premultiply(_q);
  bone.parent.getWorldQuaternion(_pq); bone.quaternion.copy(_pq.invert().multiply(_wq)); root.updateMatrixWorld(true);
}
function rotBone(root, bone, axis, ang) {
  _q.setFromAxisAngle(axis, ang); bone.getWorldQuaternion(_wq).premultiply(_q);
  bone.parent.getWorldQuaternion(_pq); bone.quaternion.copy(_pq.invert().multiply(_wq)); root.updateMatrixWorld(true);
}
function synth(t, name, dur, fps, bases, mod, opt = {}) {
  const rig = SkeletonUtils.clone(t.scene), mixer = new THREE.AnimationMixer(rig);
  const acts = bases.map(([n, w]) => { const a = mixer.clipAction(t.clips[n]); a.play(); a.setEffectiveWeight(w); return a; });
  const B = {}; rig.traverse(o => { if (o.isBone) B[o.name] = o; });
  const names = Object.keys(B).filter(n => !/_leaf/.test(n));
  const N = Math.round(dur * fps) + 1, times = new Float32Array(N), qv = {}, pv = new Float32Array(N * 3);
  names.forEach(n => qv[n] = new Float32Array(N * 4));
  // 2026-12-16: restore the rest pose before every sample. Bones without a track in the base clip kept the previous
  // frame's rotBone/aimBone offset, so spine/head bends accumulated (the kick folded the torso ~70 deg backwards).
  const rest = names.map(n => B[n].quaternion.clone()), restP = B.pelvis.position.clone();
  for (let i = 0; i < N; i++) {
    const tt = i / fps, u = Math.min(1, tt / dur); times[i] = tt;
    names.forEach((n, k) => B[n].quaternion.copy(rest[k])); B.pelvis.position.copy(restP);
    acts.forEach(a => { const d = a.getClip().duration; a.time = opt.fixed != null ? opt.fixed * d : (u * d) % d; });
    mixer.update(0); rig.updateMatrixWorld(true);
    const pel = mod(B, u, tt, rig) || 0;
    names.forEach(n => B[n].quaternion.toArray(qv[n], i * 4));
    B.pelvis.position.toArray(pv, i * 3); pv[i * 3 + 2] += pel;
  }
  const tracks = names.map(n => new THREE.QuaternionKeyframeTrack(n + '.quaternion', times, qv[n]));
  tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pv));
  t.clips[name] = new THREE.AnimationClip(name, dur, tracks);
}
function synthAll(t) {
  const s = t.lm.sL, v = (x, y, z) => new V3(x, y, z), X = v(1, 0, 0), Y = v(0, 1, 0), Z = v(0, 0, 1);
  const arms = (B, r, ul, ll, ur, lr, w = 1) => {
    aimBone(r, B.upperarm_l, B.lowerarm_l, v(s * ul[0], ul[1], ul[2]), w); aimBone(r, B.lowerarm_l, B.hand_l, v(s * ll[0], ll[1], ll[2]), w);
    aimBone(r, B.upperarm_r, B.lowerarm_r, v(-s * ur[0], ur[1], ur[2]), w); aimBone(r, B.lowerarm_r, B.hand_r, v(-s * lr[0], lr[1], lr[2]), w);
  };
  synth(t, 'cheer', 1, 30, [['Idle_Loop', 1]], (B, u, tt, r) => {
    const b = .5 - .5 * Math.cos(u * Math.PI * 2), p = .5 - .5 * Math.cos(u * Math.PI * 4);
    arms(B, r, [.42, .86 + .1 * p, .12], [.2, 1, .12 - .15 * p], [.42, .86 + .1 * (1 - p), .12], [.2, 1, .12 - .15 * (1 - p)]);
    rotBone(r, B.spine_02, X, -.08 * b); return .045 * b;
  });
  synth(t, 'clap', .9, 30, [['Idle_Loop', 1]], (B, u, tt, r) => {
    const o = .5 + .5 * Math.cos(u * Math.PI * 4);
    arms(B, r, [.3, -.6, .74], [-.85 + .5 * o, .32, .42 + .4 * o], [.3, -.6, .74], [-.85 + .5 * o, .32, .42 + .4 * o]);
  });
  synth(t, 'groan', 1.6, 20, [['Idle_Loop', 1]], (B, u, tt, r) => {
    arms(B, r, [.7, .45, .3], [-.65, .6, .1], [.7, .45, .3], [-.65, .6, .1]);
    rotBone(r, B.spine_02, X, .14); rotBone(r, B.Head, X, .18 + .05 * Math.sin(u * Math.PI * 2));
  });
  // build 4: social gestures for interactive people (wave, nod, phone check, selfie)
  const dn = [[.15, -1, .05], [.1, -1, .15]];
  synth(t, 'wave', 1.6, 30, [['Idle_Loop', 1]], (B, u, tt, r) => { const w = Math.sin(u * Math.PI * 6), e = Math.min(1, Math.sin(u * Math.PI) * 3);
    arms(B, r, dn[0], dn[1], [.75, .6, .15], [.12 + .38 * w, 1, .15], e); rotBone(r, B.Head, Z, .06 * w * e); });
  synth(t, 'nod', 1.2, 30, [['Idle_Loop', 1]], (B, u, tt, r) => { rotBone(r, B.Head, X, .22 * Math.max(0, Math.sin(u * Math.PI * 4)) * Math.sin(u * Math.PI)); });
  synth(t, 'phone', 3, 15, [['Idle_Loop', 1]], (B, u, tt, r) => { arms(B, r, dn[0], dn[1], [.18, -.75, .5], [-.3, .3, .9]); rotBone(r, B.Head, X, .32 + .03 * Math.sin(u * Math.PI * 2)); });
  synth(t, 'selfie', 2.4, 30, [['Idle_Loop', 1]], (B, u, tt, r) => { const e = Math.min(1, Math.sin(u * Math.PI) * 2.5);
    arms(B, r, [.5, -.4, .6], [-.6, .2, .6], [.35, .5, .8], [.3, .55, .8], e); rotBone(r, B.Head, Z, -.12 * e); });
  synth(t, 'dejected', 2.5, 12, [['Idle_Loop', 1]], (B, u, tt, r) => { rotBone(r, B.spine_02, X, .22); rotBone(r, B.Head, X, .38); });
  synth(t, 'celebrate', t.clips.Jog_Fwd_Loop.duration, 30, [['Jog_Fwd_Loop', 1]], (B, u, tt, r) => {
    arms(B, r, [.95, .22, -.12], [.95, .3, -.05], [.95, .22, -.12], [.95, .3, -.05]);
    rotBone(r, B.spine_03, Z, .12 * Math.sin(u * Math.PI * 2));
  });
  synth(t, 'gk_ready', 2.5, 12, [['Idle_Loop', .55], ['Crouch_Idle_Loop', .45]], (B, u, tt, r) => {
    arms(B, r, [.45, -.5, .72], [.25, -.15, .95], [.45, -.5, .72], [.25, -.15, .95], .85);
  });
  // kick: short wind-up, strike at ~0.15 s, follow-through, recover (right foot)
  const K = [[0, v(0, -1, .05), v(0, -1, 0)], [.12, v(0, -.85, -.5), v(0, -.2, -.98)], [.26, v(0, -.55, .84), v(0, -.5, .87)],
             [.5, v(0, -.2, .98), v(0, -.12, .99)], [.8, v(0, -.9, .3), v(0, -.95, -.15)], [1, v(0, -1, .05), v(0, -1, 0)]];
  synth(t, 'kick', .62, 40, [['Idle_Loop', 1]], (B, u, tt, r) => {
    let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
    const f = THREE.MathUtils.smoothstep((u - K[i][0]) / (K[i + 1][0] - K[i][0]), 0, 1);
    const env = Math.min(1, u / .08) * Math.min(1, (1 - u) / .2);
    aimBone(r, B.thigh_r, B.calf_r, K[i][1].clone().lerp(K[i + 1][1], f), env); aimBone(r, B.calf_r, B.foot_r, K[i][2].clone().lerp(K[i + 1][2], f), env);
    arms(B, r, [.85, -.15, .3], [.8, -.2, .4], [.4, -.7, -.55], [.2, -.8, -.4], env * .9);
    rotBone(r, B.spine_02, X, -.18 * env);
  }, { fixed: 0 });
}

// modeled shoes: rounded last-shaped box per foot, skinned to foot (heel) and ball (toe) bones of the same skeleton
function buildShoes(t) {
  const pos = t.body.geometry.attributes.position, bones = t.body.skeleton.bones, bi = n => bones.findIndex(b => b.name === n);
  const parts = [];
  for (const side of [1, -1]) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); if (y > t.lm.ankleY + .03 || Math.sign(x) !== side) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const w = x1 - x0 + .02, d = z1 - z0 + .03, h = t.lm.ankleY + .03, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2 + .006;
    const up = new RoundedBoxGeometry(w, h, d, 2, .042); up.translate(cx, h / 2 + .012, cz);
    const so = new RoundedBoxGeometry(w + .01, .022, d + .012, 1, .01); so.translate(cx, .011, cz);
    const sideName = (side === t.lm.sL) ? 'l' : 'r', fI = bi('foot_' + sideName), bI = bi('ball_' + sideName);
    for (const [g, sole] of [[up, 0], [so, 1]]) {
      const P = g.attributes.position, n = P.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const z = P.getZ(i), y = P.getY(i), x = P.getX(i), u = THREE.MathUtils.clamp((z - cz) / (d / 2), -1, 1), toe = THREE.MathUtils.smoothstep(u, .05, 1);
        if (!sole) { const heel = THREE.MathUtils.smoothstep(-u, .3, 1); P.setY(i, .012 + (y - .012) * (1 - .62 * toe) * (1 - .1 * heel)); P.setX(i, cx + (x - cx) * (1 - .3 * toe * toe)); }
        else P.setX(i, cx + (x - cx) * (1 - .15 * toe * toe));
        const wb = THREE.MathUtils.smoothstep(u, .15, .55); si.set([fI, bI, 0, 0], i * 4); sw.set([1 - wb, wb, 0, 0], i * 4);
        col.set(sole ? [.28, .28, .28] : [1, 1, 1], i * 3);
      }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals(); parts.push(g);
    }
  }
  return mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
}
/** the male shoe re-based onto another template's foot/ball bones (v' = Bind_t x inv(Bind_m) x v per bone, blended) */
function shoesFrom(m, t) {
  const g = m.shoeGeo.clone(), P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const mb = m.body.skeleton, tb = t.body.skeleton, map = new Map(), v = new V3(), a = new V3(), b = new V3();
  const xf = i => { if (map.has(i)) return map.get(i); const n = mb.bones[i].name, j = tb.bones.findIndex(q => q.name === n);
    const M = j < 0 ? new THREE.Matrix4() : tb.boneInverses[j].clone().invert().multiply(mb.boneInverses[i]); const r = { j: Math.max(0, j), M }; map.set(i, r); return r; };
  for (let k = 0; k < P.count; k++) {
    const i0 = SI.getX(k), i1 = SI.getY(k), w0 = SW.getX(k), w1 = SW.getY(k), A = xf(i0), B = xf(i1);
    v.fromBufferAttribute(P, k); a.copy(v).applyMatrix4(A.M); b.copy(v).applyMatrix4(B.M); a.multiplyScalar(w0).addScaledVector(b, w1);
    P.setXYZ(k, a.x, a.y, a.z); SI.setXYZW(k, A.j, B.j, 0, 0);
  }
  g.computeVertexNormals(); g.boundingBox = g.boundingSphere = null; return g;
}
// foot-plant speed of each locomotion clip, in model metres per second, plus the left-foot phase offset
function measure(t) {
  const rig = SkeletonUtils.clone(t.scene), mixer = new THREE.AnimationMixer(rig); const fl = rig.getObjectByName('foot_l'), fr = rig.getObjectByName('foot_r');
  t.speed = {}; t.phase = {};
  for (const n of ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'celebrate']) {
    const c = t.clips[n], a = mixer.clipAction(c); a.play(); const S = 64, P = [];
    for (let i = 0; i <= S; i++) { a.time = c.duration * i / S; mixer.update(0); rig.updateMatrixWorld(true); P.push([fl.getWorldPosition(new V3()), fr.getWorldPosition(new V3())]); }
    a.stop(); const vs = []; let maxZ = -1e9, ph = 0;
    for (const k of [0, 1]) {
      // stance = lowest quarter of the foot's height curve; ground speed = regression slope of -z over time
      let idx = [...Array(S).keys()].sort((i, j) => P[i][k].y - P[j][k].y).slice(0, S / 4).sort((i, j) => i - j);
      if (idx[idx.length - 1] - idx[0] > S / 2) idx = idx.map(i => i < S / 2 ? i + S : i);
      const tt = idx.map(i => i * c.duration / S), zz = idx.map(i => P[i % S][k].z), mt = tt.reduce((a, b) => a + b) / tt.length, mz = zz.reduce((a, b) => a + b) / zz.length;
      let num = 0, den = 0; tt.forEach((x, i) => { num += (x - mt) * (zz[i] - mz); den += (x - mt) ** 2; }); vs.push(-num / (den || 1));
      for (let i = 0; i < S; i++) if (k === 0 && P[i][k].z > maxZ) { maxZ = P[i][k].z; ph = i / S; }
    }
    t.speed[n] = Math.max(.5, (vs[0] + vs[1]) / 2 || 1.2); t.phase[n] = ph;
  }
}

/* ------------------------------------------------------------------ Rig: one skinned person */
const RIGS = [];
const HAIR_STYLES = { m: [['Hair_SimpleParted'], ['Hair_Buzzed'], ['Hair_Buzzed', 'Hair_Beard'], ['Hair_SimpleParted', 'Hair_Beard'], ['Hair_Buzzed']], f: [['Hair_Long'], ['Hair_Buns'], ['Hair_BuzzedFemale'], ['Hair_Long']] };
function hairMaterial(src, col) {
  const k = src.uuid + col; if (hairMats.has(k)) return hairMats.get(k);
  const m = src.clone(); m.color = new THREE.Color(col).multiplyScalar(1.15); m.roughness = .55; m.side = THREE.DoubleSide; m.alphaTest = m.alphaTest || .3;
  if (CARTOON) { m.roughness = .62; if (m.normalScale) m.normalScale.multiplyScalar(.4); m.onBeforeCompile = toonify; m.customProgramCacheKey = () => 'omHairT'; }
  hairMats.set(k, m); return m;
}
// fix loop 2 (visual P2-5): relaxed-hand layer applied after every clip (the clips leave spread, hooked "claw" fingers):
// fingers 01-03 curl a little (proximal most), the thumb tucks 15 deg. Undone before the mixer runs, so it never accumulates.
const FINGER_AX = new V3(0, 0, 1);
function relaxHands(rig, on) {
  if (!(window.__fingerK > 0) && !rig.fingerOn) return;   // off by default: fixing the build shift (below) removed the claws; the clips' loose fist reads relaxed
  if (!rig.fingerQ) { rig.fingerQ = []; const sk = rig.body && rig.body.skeleton; if (!sk) return;
    const ax = window.__fingerAxis ? new V3(...window.__fingerAxis) : FINGER_AX, k = window.__fingerK ?? 0;
    for (const b of sk.bones) { const m = /^(index|middle|ring|pinky|thumb)_0([123])_([lr])$/.exec(b.name); if (!m) continue;
      const thumb = m[1] === 'thumb', j = +m[2], side = m[3] === 'l' ? 1 : -1;
      const ang = (thumb ? [.0, .26, .12][j - 1] : [.5, .35, .12][j - 1]) * k * side * (m[1] === 'pinky' ? 1.15 : m[1] === 'index' ? .85 : 1);
      const q = new Q().setFromAxisAngle(ax, ang); rig.fingerQ.push([b, q, q.clone().invert()]); } }
  if (on === !!rig.fingerOn) return; rig.fingerOn = on;
  for (const [b, q, qi] of rig.fingerQ) b.quaternion.multiply(on ? q : qi);
}
/* code-built cartoon hair and accessories in body bind space (metres, y up, +z = face), shared per template */
function cartoonGeo(t) {
  if (t.cg) return t.cg;
  const P = t.body.geometry.attributes.position, hb = new THREE.Box3(), chest = { f: -1e9, b: 1e9 };
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (y > t.lm.neckY + .06 && Math.abs(x) < .2) hb.expandByPoint(new V3(x, y, z));
    if (Math.abs(x) < .09 && y > t.lm.waistY + .2 && y < t.lm.neckY - .05) { chest.f = Math.max(chest.f, z); chest.b = Math.min(chest.b, z); } }
  const c = hb.getCenter(new V3()), h = hb.getSize(new V3()).multiplyScalar(.5);
  let eyeY = c.y, eyeZ = hb.max.z - .02; if (t.eyes) { t.eyes.geometry.computeBoundingBox(); const eb = t.eyes.geometry.boundingBox; eyeY = (eb.min.y + eb.max.y) / 2; eyeZ = eb.max.z; }
  const cg = t.cg = { c, h, eyeY, eyeZ };
  const r = rngOf(77), sph = [];
  for (let i = 0; i < 34; i++) {                                        // curls: a cloud of small spheres over the crown and back
    const th = r() * Math.PI * 2, el = -.25 + r() * 1.6, fz = Math.cos(th);
    if (fz > .35 && el < .75) continue;
    const g = new THREE.IcosahedronGeometry(.034 + r() * .02, 1), k = 1.02;
    g.translate(c.x + h.x * k * Math.cos(el) * Math.sin(th), c.y + h.y * k * Math.sin(el) + .01, c.z + h.z * k * Math.cos(el) * fz); sph.push(g);
  }
  cg.curly = mergeGeometries(sph.map(g => g.index ? g.toNonIndexed() : g));
  { const tail = new THREE.CapsuleGeometry(.034, .17, 4, 10); tail.rotateX(-.35); tail.translate(c.x, c.y - h.y * .25, c.z - h.z * 1.08);
    const tie = new THREE.TorusGeometry(.03, .011, 6, 12); tie.rotateX(Math.PI / 2 - .35); tie.translate(c.x, c.y + h.y * .12, c.z - h.z * 1.0);
    cg.pony = mergeGeometries([tail.toNonIndexed(), tie.toNonIndexed()]); }
  { const crown = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * .5); crown.scale(h.x * 1.2, h.y * .95, h.z * 1.22); crown.translate(c.x, c.y + h.y * .16, c.z - h.z * .04);
    const brim = new THREE.CylinderGeometry(h.x * .95, h.x * .95, .014, 18, 1, false, -Math.PI / 2, Math.PI); brim.scale(1.05, 1, 1.3); brim.rotateX(.1); brim.translate(c.x, c.y + h.y * .2, c.z + h.z * .62);
    cg.cap = mergeGeometries([crown.toNonIndexed(), brim.toNonIndexed()]); }
  { const parts = [], ex = Math.max(.03, h.x * .34), lz = eyeZ + .016;
    for (const s of [-1, 1]) { const ring = new THREE.TorusGeometry(.024, .0042, 6, 18); ring.translate(c.x + s * ex, eyeY, lz); parts.push(ring);
      const tm = new THREE.BoxGeometry(.006, .006, h.z * 1.05); tm.translate(c.x + s * (ex + .024), eyeY + .004, lz - h.z * .52); parts.push(tm); }
    const br = new THREE.BoxGeometry(ex * 2 - .046, .005, .005); br.translate(c.x, eyeY + .006, lz); parts.push(br);
    cg.glasses = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g)); }
  { const band = new THREE.TorusGeometry(h.x * 1.08, .008, 6, 20, Math.PI); band.translate(c.x, c.y + h.y * .05, c.z - h.z * .1);
    const parts = [band]; for (const s of [-1, 1]) { const cup = new THREE.CylinderGeometry(.034, .034, .022, 14); cup.rotateZ(Math.PI / 2); cup.translate(c.x + s * h.x * 1.06, c.y - h.y * .1, c.z - h.z * .1); parts.push(cup); }
    const mic = new THREE.BoxGeometry(.006, .006, h.z * 1.1); mic.rotateY(.35); mic.translate(c.x - h.x * .75, c.y - h.y * .42, c.z + h.z * .45); parts.push(mic);
    cg.headset = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g)); }
  { const yb = (t.lm.waistY + t.lm.neckY) / 2 + .03, bag = new RoundedBoxGeometry(.25, .3, .11, 2, .03); bag.translate(0, yb, chest.b - .055);
    cg.backpack = bag; }
  { const ring = new THREE.TorusGeometry(.085, .0045, 5, 20); ring.rotateX(Math.PI / 2 + .55); ring.translate(0, t.lm.neckY - .04, (chest.f + chest.b) / 2 + .03);
    const card = new THREE.BoxGeometry(.055, .075, .006); card.translate(0, t.lm.neckY - .17, chest.f + .01);
    cg.lanyard = mergeGeometries([ring.toNonIndexed(), card.toNonIndexed()]); }
  return cg;
}
class Rig {
  constructor(look) {
    if (look.rb && RBT[look.rb]) { this.initRB(look); return; }
    const t = this.T = T[look.sex || 'm']; this.look = look;
    this.root = SkeletonUtils.clone(t.scene); this.root.name = 'om-rig';
    const meshes = []; this.root.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    this.body = meshes.find(m => m.material === t.bodyMat || /hero/i.test(m.name));
    this.eyes = meshes.find(m => m.material.name === 'MI_Eyes'); this.brows = meshes.find(m => m !== this.body && m !== this.eyes);
    this.body.material = bodyMaterial(t, look, !!look.physical);
    const hc = look.hairColor ?? HAIRC[1];
    if (this.brows) this.brows.material = hairMaterial(this.brows.material, hc);
    this.hair = [];
    const bmap = new Map(this.body.skeleton.bones.map(b => [b.name, b]));
    for (const h of look.hair || []) {
      const g = HAIRG[h]; if (!g) continue; let src = null; g.scene.traverse(o => { if (o.isSkinnedMesh && !src) src = o; });
      if (!src) continue;
      if (!g.lods) g.lods = HAIRLOD.get(src.geometry) || [src.geometry, src.geometry, src.geometry];
      const hm = new THREE.SkinnedMesh(src.geometry, hairMaterial(src.material, hc)); hm.userData.lods = g.lods;
      hm.bind(new THREE.Skeleton(src.skeleton.bones.map(b => bmap.get(b.name)), src.skeleton.boneInverses), src.bindMatrix);
      this.body.parent.add(hm); this.hair.push(hm);
    }
    if (look.shoes !== false) {
      const sm = new THREE.MeshStandardMaterial({ color: look.shoe ?? 0x1a1a1a, vertexColors: true, roughness: look.suit ? .42 : .62, metalness: 0, envMapIntensity: .6 });
      if (CARTOON) { sm.onBeforeCompile = toonify; sm.customProgramCacheKey = () => 'omShoeT'; }
      this.shoes = new THREE.SkinnedMesh(t.shoeGeo, sm); this.shoes.bind(this.body.skeleton, this.body.bindMatrix); this.body.parent.add(this.shoes); this.hair.push(this.shoes);
    }
    this.meshes = [this.body, this.eyes, this.brows, ...this.hair].filter(Boolean);
    this.meshes.forEach(m => { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = true; });
    this.scale = (look.height || PERSON_H) / t.H * (look.hvar || 1); this._init(look);
    if (CARTOON) this.cartoonize(look);
  }
  /** movie pass: code-built hair + accessories (rigid on Head / spine_03), head size, width, inverted-hull outline */
  cartoonize(look) {
    const t = this.T, sk = this.body.skeleton, G = cartoonGeo(t); this.accM = [];
    this.root.updateMatrixWorld(true);
    const bone = n => sk.bones.find(b => b.name === n);
    const put = (bn, geo, mat) => { const b = bone(bn); if (!b || !geo) return; const m = new THREE.Mesh(geo, mat);
      m.matrixAutoUpdate = false; m.matrix.copy(b.matrixWorld).invert().multiply(this.body.matrixWorld); m.castShadow = false; m.receiveShadow = true; b.add(m); this.accM.push(m); };
    const hair = look.hair || [], hc = look.hairColor ?? HAIRC8[2];
    if (hair.includes('curly')) put('Head', G.curly, accMat(new THREE.Color(hc).multiplyScalar(1.15).getHex(), .75));
    if (hair.includes('pony')) put('Head', G.pony, accMat(new THREE.Color(hc).multiplyScalar(1.15).getHex(), .65));
    if (hair.includes('cap')) put('Head', G.cap, accMat(look.cap ?? 0x1F2A44, .7));
    const acc = look.accs || [];
    if (acc.includes('glasses')) put('Head', G.glasses, accMat(look.lens ?? 0x1a1a1a, .35, .2));
    if (acc.includes('headset')) put('Head', G.headset, accMat(0x222428, .4, .3));
    if (acc.includes('backpack')) put('spine_03', G.backpack, accMat(look.bag ?? 0x2b2b2e, .8));
    if (acc.includes('lanyard')) put('spine_03', G.lanyard, accMat(look.lanyard ?? 0x17C3B2, .5));
    const hb = bone('Head'); if (hb && look.headK) hb.scale.setScalar(look.headK);
    if (look.wvar) { this.root.scale.x *= look.wvar; this.root.scale.z *= Math.sqrt(look.wvar); }
    if (!look.noOutline) {
      const om = bodyMaterial(t, look, false, this.body.material), o = new THREE.SkinnedMesh(this.body.geometry, om);
      o.bind(sk, this.body.bindMatrix); o.castShadow = false; o.receiveShadow = false; o.frustumCulled = true; o.visible = false; o.name = 'om-outline';
      this.body.parent.add(o); this.outline = o;
    }
  }
  _init(look) {
    this.root.scale.setScalar(this.scale); this.root.rotation.y = Math.PI;
    this.mixer = new THREE.AnimationMixer(this.root); this.acts = {}; this.w = {}; this.tw = {};
    this.phi = Math.random(); this.speed = 0; this.over = null; this.overT = 0; this.state = look.state || null;
    this.acc = 0; this.frame = 0; this.lod = -1; this.headLook = 0;
    RIGS.push(this);
  }
  initRB(look) {
    const t = this.T = RBT[look.rb]; rbEnsure(t); this.rb = true; this.look = look;
    this.root = SkeletonUtils.clone(t.scene); this.root.name = 'om-rig'; this.hair = [];
    const meshes = []; this.root.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    for (const m of meshes) { const k = m.userData.rbKind; m.material = rbMaterial(t, k, look, m); if (k === 'body') this.body = m; else if (k === 'op') this.hairMesh = m; }
    this.meshes = meshes; meshes.forEach(m => { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = true; });
    // Rocketbox bodies keep their real proportions (women ~1.70 m, men ~1.80 m) on the game's 2.4 u = 1.8 m scale unless a height is forced
    this.scale = look.height ? look.height / t.H : PERSON_H / 1.8 * (look.hvar || 1); this._init(look);
  }
  act(n) {
    let a = this.acts[n]; if (a) return a; const c = this.T.clips[n]; if (!c) return null;
    a = this.acts[n] = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); this.w[n] = 0; this.tw[n] = 0; return a;
  }
  /** one-shot or timed overlay (crossfaded in/out) */
  play(n, dur, fade = .15, fit) { if (!this.act(n)) return; this.over = n; this.overT = dur ?? this.T.clips[n].duration; this.overFade = fade; this.overScale = fit && dur ? this.T.clips[n].duration / dur : 1; const a = this.acts[n]; a.reset(); a.play(); a.timeScale = this.overScale; }
  setState(n) { this.state = n; }
  update(dt, dist) {
    const t = this.T, m = Math.max(0, this.speed / (this.scale || 1));
    // locomotion weights by speed (model m/s); anchors measured from foot plants
    const sW = t.speed.Walk_Loop, sJ = t.speed.Jog_Fwd_Loop, sR = t.speed.Sprint_Loop;
    const ss = THREE.MathUtils.smoothstep;
    let wI = 1 - ss(m, .08 * sW, .55 * sW), wW = 0, wJ = 0, wR = 0, rest = 1 - wI;
    const j = ss(m, 1.05 * sW, .95 * sJ), r = ss(m, 1.05 * sJ, .92 * sR);
    wR = rest * r; wJ = rest * (1 - r) * j; wW = rest * (1 - r) * (1 - j);
    const idleName = this.state || 'Idle_Loop';
    const tgt = { [idleName]: wI, Walk_Loop: wW, Jog_Fwd_Loop: wJ, Sprint_Loop: wR };
    if (this.celebrateRun && m > .3 * sJ) { tgt.celebrate = wJ + wR + wW; tgt.Jog_Fwd_Loop = tgt.Sprint_Loop = tgt.Walk_Loop = 0; }
    // overlay
    let ow = 0;
    if (this.over) { this.overT -= dt; if (this.overT <= 0) this.over = null; else ow = 1; }
    for (const k in tgt) tgt[k] *= 1 - ow;
    let on = this.over; if (on === 'cheer' && this.celebrateRun && m > .3 * sJ) { on = 'celebrate'; this.act('celebrate'); }
    if (on) tgt[on] = (tgt[on] || 0) + ow;
    for (const k in this.tw) if (!(k in tgt)) this.tw[k] = 0;
    for (const k in tgt) { if (tgt[k] > 0 || this.acts[k]) { this.act(k); this.tw[k] = tgt[k]; } }
    const fk = 1 - Math.exp(-dt / Math.max(.05, this.over ? this.overFade : .14));
    // shared gait phase so walk/jog/run blends keep both feet in sync
    let rate = 0, wsum = 0;
    for (const n of ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'celebrate']) { const w = this.tw[n] || 0; if (w > 0) { rate += w * THREE.MathUtils.clamp(m / t.speed[n], .55, 1.9) / t.clips[n].duration; wsum += w; } }
    if (wsum > 0) this.phi = (this.phi + dt * rate / wsum) % 1;
    for (const k in this.acts) {
      const a = this.acts[k]; this.w[k] += (this.tw[k] - this.w[k]) * fk; if (this.w[k] < .002 && this.tw[k] === 0) this.w[k] = 0;
      a.setEffectiveWeight(this.w[k]);
      if (k in t.speed) { a.timeScale = 0; a.time = ((this.phi + t.phase[k]) % 1) * t.clips[k].duration; }
      else if (k === this.over) { a.timeScale = this.overScale || 1; a.setLoop(/kick|Sitting_(Enter|Exit)/.test(k) ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = true; }
    }
    relaxHands(this, false); this.mixer.update(dt); relaxHands(this, true);
  }
  setLOD(dist) {
    const L = dist < tier.lod1 ? 0 : dist < tier.lod2 ? 1 : 2;
    if (this.rb) { if (L !== this.lod) { this.lod = L; for (const m of this.meshes) { const l = this.T.lods && this.T.lods[m.userData.rbKind]; if (l) m.geometry = l[L]; } if (this.hairMesh) this.hairMesh.visible = L < 2 || !!this.look.hero; } }
    else if (L !== this.lod) { this.lod = L; this.body.geometry = this.T.lods[L]; if (this.eyes) this.eyes.visible = L < 1; if (this.brows) this.brows.visible = L < 1;
      for (const h of this.hair) { if (h.userData.lods) h.geometry = h.userData.lods[L]; } if (this.shoes) this.shoes.visible = L < 2;
      if (this.accM) for (const a of this.accM) a.visible = L < 2;
      if (this.outline) this.outline.geometry = this.body.geometry; }
    // inverted-hull outline: High/Cinematic, LOD0, not in tight close-ups (hull pokes through cloth seams there)
    if (this.outline) this.outline.visible = false && L === 0 && dist > (this.look.hero ? 7 : 4.5) && dist < 18 && (tierName === 'high' || tierName === 'cinematic');
    // fix loop 2 (visual N3): match players and officials cast on High+ at broadcast distance (flood + sun shadow fans)
    const sh = this.isPlayer && (tierName === 'high' || tierName === 'cinematic') ? dist < 95 : dist < tier.shadow && L < 2; for (const m of this.meshes) m.castShadow = sh && (m === this.body || m === this.shoes || m.userData.rbKind === 'head');
  }
  /** evaluate the current state clip at full weight right away (spawned props read bone positions on the same frame) */
  snapPose() {
    const n = this.state || 'Idle_Loop', a = this.act(n);
    if (a) { for (const k in this.acts) { this.w[k] = this.tw[k] = k === n ? 1 : 0; this.acts[k].setEffectiveWeight(this.w[k]); } a.time = this.phi * a.getClip().duration; }
    this.mixer.update(0); this.root.updateMatrixWorld(true);
  }
  dispose() {
    const i = RIGS.indexOf(this); if (i >= 0) RIGS.splice(i, 1); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root);
    if (this.rb) this.meshes.forEach(m => m.material.dispose()); else { this.body.material.dispose(); if (this.shoes) this.shoes.material.dispose(); if (this.outline) this.outline.material.dispose(); }
    const sk = new Set(); this.meshes.forEach(m => m.skeleton && sk.add(m.skeleton)); sk.forEach(k => k.dispose());   // bone textures (fix loop 1, perf P2-11)
  }
}
function randLook(r, o = {}, kind = 'pedestrian') {
  const sex = o.sex || (r() < .5 ? 'm' : 'f');
  if (CARTOON) {
    const B = cartoonBody(r, kind), hair = pick(r, sex === 'f' ? HAIR_F8 : HAIR_M8).slice(), grey = r() < .12;
    if (hair.includes('pony') && !hair.some(h => /^Hair_/.test(h))) hair.unshift('Hair_BuzzedFemale');
    return { sex, skin: Math.floor(r() * 8), hair, hairColor: grey ? pick(r, [0x8f8c88, 0xc8c5c0]) : pick(r, HAIRC8), shoe: pick(r, SHOES8),
      top: pick(r, TOPS), bottom: pick(r, BOTS), sleeve: r() < .55 ? 'short' : 'long', legs: r() < .8 ? 'long' : 'short', build: buildFor(r),
      hvar: B.hvar, wvar: B.wvar, headK: B.head, accs: B.acc, bag: B.bag, lens: B.lens, cap: B.cap, ...o };
  }
  const rb = RB_OK ? rbPick(sex === 'f' ? 'pedF' : 'pedM', r) : null, hvar = .96 + r() * .08;
  return { rb, hvar, sex, skin: Math.floor(r() * 5), hair: pick(r, HAIR_STYLES[sex]), hairColor: pick(r, HAIRC), shoe: pick(r, SHOES),
    top: pick(r, PED_TOP), bottom: pick(r, PED_BOT), sleeve: r() < .55 ? 'short' : 'long', legs: r() < .8 ? 'long' : 'short', build: buildFor(r), ...o };
}


/* ------------------------------------------------------------------ Rocketbox avatars (2026-12-16, MIT, see assets/CREDITS.md)
   assets/characters/rocketbox/*.glb were converted offline from the Microsoft Rocketbox FBX/TGA files: Biped bones renamed to
   the UE-style names used here (pelvis, spine_01..03, neck_01, Head, clavicle/upperarm/lowerarm/hand_l|r, thigh/calf/foot/ball,
   finger chains) so interiors keep finding 'pelvis'/'Head'; spec maps turned into roughness; one material group each for
   body, head and the alpha-tested hair/lash cards; a wardrobe mask in the body material's emissive slot (R top, G bottom,
   B socks on the football kits). Animation: the existing UAL clips plus the clips synthesized above (cheer, kick, celebrate,
   gk_ready ...) are retargeted per avatar at first use: the Rocketbox A-pose rest is aimed onto the Quaternius T-pose rest,
   then every frame's world rotation delta of each source bone is applied to the matching target bone (bone axes do not
   matter), pelvis translation scaled by hip height. */
const RB_SETS = {
  owner: ['Business_Male_02'], kit: ['Sports_Male_02', 'Sports_Male_03'],
  bizM: ['Business_Male_01', 'Business_Male_03'], bizF: ['Business_Female_01', 'Business_Female_04'],
  security: ['Security_Male_01'], medical: ['Medical_Male_01'],
  pedM: ['Male_Adult_01', 'Male_Adult_06', 'Male_Adult_08', 'Male_Adult_12'], pedF: ['Female_Adult_01', 'Female_Adult_05', 'Female_Adult_08', 'Female_Adult_12'],
};
const RBT = {}; let RB_OK = false;
const rbHas = n => RB_OK && !!RBT[n];
const rbPick = (set, r) => { const a = RB_SETS[set].filter(n => RBT[n]); return a.length ? a[Math.floor(r() * a.length) % a.length] : null; };
let rbLoader = null;
async function rbLoad(name) {
  if (!rbLoader) {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
    rbLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  }
  const g = await rbLoader.loadAsync(new URL('../assets/characters/rocketbox/' + name + '.glb', import.meta.url).href);
  // texture cap per tier (own loader: assets.js would cap anything under 2 m at 512 px on High)
  const hero = name === RB_SETS.owner[0], cap = tierName === 'low' ? (hero ? 1024 : 256) : tierName === 'medium' ? (hero ? 1024 : 512) : 4096;
  const jobs = [];
  g.scene.traverse(o => { if (!o.isMesh) return; for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) { const t = o.material[k], im = t && t.image; if (!im || Math.max(im.width, im.height) <= cap) continue;
    if (t.userData.rbScaled) continue; t.userData.rbScaled = true; const s = cap / Math.max(im.width, im.height);
    jobs.push(createImageBitmap(im, { resizeWidth: Math.round(im.width * s), resizeHeight: Math.round(im.height * s), resizeQuality: 'high' }).then(b => { t.image = b; t.needsUpdate = true; }).catch(() => 0)); } });
  await Promise.all(jobs);
  const meshes = []; g.scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  const t = { rb: true, name, sex: /Female/.test(name) ? 'f' : 'm', scene: g.scene, meshes: {}, hero };
  for (const m of meshes) { const k = /op/.test(m.material.name) ? 'op' : /head/.test(m.material.name) ? 'head' : 'body'; t.meshes[k] = m; m.userData.rbKind = k;
    const mt = m.material; if (k === 'body' && mt.emissiveMap) { t.mask = mt.emissiveMap; t.mask.colorSpace = THREE.NoColorSpace; t.mask.needsUpdate = true; mt.emissiveMap = null; mt.emissive.setRGB(0, 0, 0); } }
  g.scene.updateMatrixWorld(true);
  // vertex attributes are quantized and still in the FBX Z-up frame; the exact attribute -> scene (metres, y up, +z front)
  // transform is boneWorld(bind) x boneInverse of any bone. Shirt numbers are projected in that space (centimetres).
  const bm = t.meshes.body, sk = bm.skeleton, bw = n => sk.bones.find(b => b.name === n).getWorldPosition(new V3()).multiplyScalar(100);
  const i3 = sk.bones.findIndex(b => b.name === 'spine_03'); t.a2s = new THREE.Matrix4().multiplyMatrices(sk.bones[i3].matrixWorld, sk.boneInverses[i3]);
  const sp3 = bw('spine_03'); t.lmB = { waistY: bw('spine_01').y, neckY: bw('neck_01').y, cx: sp3.x, cz: sp3.z };
  t.H = new THREE.Box3().setFromObject(g.scene).max.y;
  return t;
}
async function rbLods(t) {
  for (const k in t.meshes) { const m = t.meshes[k]; (t.lods || (t.lods = {}))[k] = k === 'op' ? [m.geometry, m.geometry, m.geometry] : await buildLods(m.geometry, k === 'head' ? [.45, .16] : [.35, .12]); }
}
// ---- retargeting
const RB_CHILD = { clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', hand_l: 'middle_01_l', thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l' };
for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) { RB_CHILD[f + '_01_l'] = f + '_02_l'; RB_CHILD[f + '_02_l'] = f + '_03_l'; }
for (const k of Object.keys(RB_CHILD)) RB_CHILD[k.replace(/_l$/, '_r')] = RB_CHILD[k].replace(/_l$/, '_r');
const _rq = new Q(), _rq2 = new Q(), _rp = new V3(), _rs = new V3(), _rm = new THREE.Matrix4();
function rbPrep(t) {
  const src = SkeletonUtils.clone(T.m.scene), dst = SkeletonUtils.clone(t.scene);
  src.updateMatrixWorld(true); dst.updateMatrixWorld(true);
  const SB = {}, DB = {}; src.traverse(o => { if (o.isBone) SB[o.name] = o; }); dst.traverse(o => { if (o.isBone) DB[o.name] = o; });
  const order = []; dst.traverse(o => { if (o.isBone && SB[o.name] && !/^rb_|^Bip01$|^root$/.test(o.name)) order.push(o.name); });
  const wp = (b, v) => b.getWorldPosition(v || new V3());
  // aim the A-pose limbs, hands, feet and fingers onto the source rest directions
  for (const n of order) { const c = RB_CHILD[n]; if (!c || !DB[c] || !SB[c]) continue;
    aimBone(dst, DB[n], DB[c], wp(SB[c]).sub(wp(SB[n])));
    if (/^hand_/.test(n) && DB['index_01' + n.slice(4)] && DB['pinky_01' + n.slice(4)]) {   // palm roll around the hand axis
      const sfx = n.slice(4), ax = wp(DB[c]).sub(wp(DB[n])).normalize();
      const a = wp(DB['index_01' + sfx]).sub(wp(DB['pinky_01' + sfx])), b = wp(SB['index_01' + sfx]).sub(wp(SB['pinky_01' + sfx]));
      a.addScaledVector(ax, -a.dot(ax)).normalize(); b.addScaledVector(ax, -b.dot(ax)).normalize();
      let ang = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)); if (new V3().crossVectors(a, b).dot(ax) < 0) ang = -ang;
      if (Math.abs(ang) < 1.6) rotBone(dst, DB[n], ax, ang);
    } }
  dst.updateMatrixWorld(true);
  const K = {}, PW = {}, wq = (o, q) => { o.matrixWorld.decompose(_rp, q, _rs); return q; };
  for (const n of order) K[n] = wq(SB[n], new Q()).invert().multiply(wq(DB[n], new Q()));
  for (const n of order) { const p = DB[n].parent; if (!order.includes(p.name)) PW[p.name] = wq(p, new Q()); }
  const restQ = {}; for (const n of order) restQ[n] = DB[n].quaternion.clone();
  const sp0 = wp(SB.pelvis), dp0 = wp(DB.pelvis);
  return { src, dst, SB, DB, order, K, PW, restQ, sp0, dp0, ratio: dp0.y / Math.max(.01, sp0.y), pInv: DB.pelvis.parent.matrixWorld.clone().invert() };
}
function rbClip(t, name) {
  const sc = T.m && T.m.clips[name]; if (!sc) return null;
  const P = t.rt || (t.rt = rbPrep(t)), { SB, DB, order, K, PW } = P;
  const mixer = new THREE.AnimationMixer(P.src), a = mixer.clipAction(sc); a.play();
  const fps = 30, N = Math.max(2, Math.round(sc.duration * fps) + 1), times = new Float32Array(N), qv = {}, pv = new Float32Array(N * 3), W = {};
  order.forEach(n => { qv[n] = new Float32Array(N * 4); W[n] = new Q(); });
  const S = new Q(), wpos = new V3();
  for (let i = 0; i < N; i++) {
    const tt = sc.duration * i / (N - 1); times[i] = tt; a.time = Math.min(tt, sc.duration - 1e-4); mixer.update(0); P.src.updateMatrixWorld(true);
    for (const n of order) {
      SB[n].matrixWorld.decompose(_rp, S, _rs); W[n].copy(S).multiply(K[n]);
      const pn = DB[n].parent.name, pw = W[pn] && order.includes(pn) ? W[pn] : PW[pn];
      _rq.copy(pw).invert().multiply(W[n]); _rq.toArray(qv[n], i * 4);
    }
    SB.pelvis.getWorldPosition(wpos).sub(P.sp0).multiplyScalar(P.ratio).add(P.dp0).applyMatrix4(P.pInv); wpos.toArray(pv, i * 3);
  }
  a.stop(); mixer.uncacheRoot(P.src);
  const tracks = order.map(n => new THREE.QuaternionKeyframeTrack(n + '.quaternion', times, qv[n]));
  tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pv));
  return new THREE.AnimationClip(name, sc.duration, tracks);
}
function rbEnsure(t) {
  if (t.ready) return; t.ready = true;
  t.clips = new Proxy({}, { get(o, k) { if (typeof k !== 'string') return undefined; if (k in o) return o[k]; const c = rbClip(t, k); if (c) o[k] = c; return c; },
    has(o, k) { return k in o || !!(T.m && T.m.clips[k]); } });
  measure(t);
}
// ---- materials: PBR from the converted maps; kit recolour + numbers on the shirt; wardrobe mask output for the crowd bake
function rbMaterial(t, kind, look, mesh) {
  const src = mesh.material, hero = !!look.hero, P = hero ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new P({ name: src.name, map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: null, roughness: 1, metalness: 0,
    side: kind === 'op' ? THREE.DoubleSide : THREE.FrontSide, alphaTest: kind === 'op' ? (hero ? .42 : .5) : 0, transparent: false });
  if (src.normalScale) m.normalScale.copy(src.normalScale);
  if (kind === 'op') { m.normalMap = null; m.roughness = .55; m.envMapIntensity = .6; return m; }
  if (hero) {   // skin and wool sheen; a soft wrap on the head (cheap subsurface stand-in)
    m.sheen = kind === 'head' ? .22 : .5; m.sheenRoughness = kind === 'head' ? .45 : .75; m.sheenColor = new THREE.Color(kind === 'head' ? 0xe8b0a0 : 0x6a7088);
    m.specularIntensity = kind === 'head' ? .55 : .35;
  }
  const kit = look.kit, U = m.userData.u = {
    uMask: { value: t.mask || null }, uMode: { value: kit ? 1 : 0 }, uMaskMode: { value: 0 }, uWrap: { value: kind === 'head' ? (hero ? .35 : .2) : 0 },
    uTop: { value: new THREE.Color(kit ? kit.top : 0x808080) }, uBottom: { value: new THREE.Color(kit ? kit.bottom : 0x808080) }, uSock: { value: new THREE.Color(kit ? (kit.sock ?? kit.bottom) : 0x808080) },
    uK: { value: new THREE.Vector3(kit ? 1 : 0, kit && kit.bottom != null ? 1 : 0, kit && kit.sock != null ? 1 : 0) },
    uNum: { value: new THREE.Vector4(look.number || 0, t.lmB.waistY + 9, t.lmB.neckY - 6, 0) }, uNumB: { value: new THREE.Vector2(t.lmB.cx, t.lmB.cz) }, uA2S: { value: t.a2s }, uNumCol: { value: new THREE.Color(kit && kit.num != null ? kit.num : 0xffffff) }, uNumTex: { value: NUMTEX },
  };
  const useMask = kind === 'body' && !!t.mask;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    if (useMask) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBindRB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBindRB = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uMask, uNumTex; uniform float uMode, uMaskMode, uWrap; uniform vec3 uTop, uBottom, uSock, uK, uNumCol; uniform vec4 uNum; uniform vec2 uNumB; uniform mat4 uA2S;
      ${useMask ? 'varying vec3 vBindRB;' : ''}`);
    if (useMask) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      vec4 rbT = texture2D(map, vMapUv); vec4 rbM = texture2D(uMask, vMapUv);
      vec3 rbC = rbT.rgb; float rbL = dot(rbT.rgb, vec3(.2126, .7152, .0722));
      float rbTop = smoothstep(.25, .6, rbM.r) * uK.x, rbBot = smoothstep(.25, .6, rbM.g) * uK.y, rbSock = smoothstep(.25, .6, rbM.b) * uK.z;
      // knit texture so the flat kit colour does not read as plastic
      float rbKnit = .94 + .06 * sin(vMapUv.x * 3800.) * sin(vMapUv.y * 3800.);
      rbC = mix(rbC, uTop * rbKnit, rbTop); rbC = mix(rbC, uBottom * rbKnit, rbBot); rbC = mix(rbC, uSock * rbKnit, rbSock);
      if (uNum.x > .5) {   // back number (bind space in cm): centred, waist+9 .. neck-6
        vec3 rbB = (uA2S * vec4(vBindRB, 1.)).xyz * 100.; rbB.x -= uNumB.x; rbB.z -= uNumB.y;
        vec2 nuv = vec2(rbB.x / 26. + .5, (rbB.y - uNum.y) / (uNum.z - uNum.y));
        float inB = rbTop * step(rbB.z, -4.) * step(0., nuv.x) * step(nuv.x, 1.) * step(0., nuv.y) * step(nuv.y, 1.);
        float nm = texture2D(uNumTex, vec2((uNum.x - 1. + 1. - nuv.x) / 16., nuv.y)).a * inB;
        vec2 cuv = vec2((rbB.x - 9.) / 7. + .5, (rbB.y - (uNum.z - 5.)) / 7. + .5);
        float inC = rbTop * step(4., rbB.z) * step(0., cuv.x) * step(cuv.x, 1.) * step(0., cuv.y) * step(cuv.y, 1.);
        float cm = texture2D(uNumTex, vec2((uNum.x - 1. + cuv.x) / 16., cuv.y)).a * inC;
        rbC = mix(rbC, uNumCol, max(nm, cm));
      }
      diffuseColor *= vec4(rbC, 1.);`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      if (uMaskMode > 1.5) gl_FragColor = vec4(rbM.rgb, 1.); else if (uMaskMode > .5) gl_FragColor = vec4(clamp(rbM.r, 0., 1.), 0., clamp(rbM.g + rbM.b, 0., 1.), 1.);`);
    else sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (uMaskMode > .5) gl_FragColor = vec4(0., 0., 0., 1.);');
    if (U.uWrap.value > 0) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      // skin: a little light wraps past the terminator and picks up a warm tint (subsurface stand-in)
      reflectedLight.directDiffuse += reflectedLight.indirectDiffuse * vec3(.55, .22, .14) * uWrap;`);
  };
  m.customProgramCacheKey = () => 'omRB2' + (hero ? 'P' : 'S') + (useMask ? 'M' : '') + (U.uWrap.value > 0 ? 'W' : '');
  return m;
}
function rbSetColors(rig, c) {
  for (const m of rig.meshes) { const U = m.material.userData.u; if (!U) continue;
    if (c.top != null) { U.uTop.value.set(c.top); U.uK.value.x = c.topK ?? 1; } if (c.bottom != null) { U.uBottom.value.set(c.bottom); U.uK.value.y = c.bottomK ?? 1; }
    if (c.sock != null) { U.uSock.value.set(c.sock); U.uK.value.z = 1; } if (c.number != null) U.uNum.value.x = c.number; }
}

/* ------------------------------------------------------------------ people wrappers (legacy groups) */
const PEOPLE = []; // {group, rig, prev:V3, yaw, kind}
function hideLegacy(g) { for (const c of g.children) if (c.name !== 'om-rig' && c.name !== 'om-car') c.visible = false; }
function wrapPerson(group, look, kind) {
  hideLegacy(group); const rig = new Rig(look); group.add(rig.root);
  const p = { group, rig, prev: group.position.clone(), yaw: group.rotation.y, kind, speedS: 0, cool: 0 };
  group.userData.rig = rig;   // build 4: gestures for interactive district fans
  PEOPLE.push(p); return p;
}
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/* ------------------------------------------------------------------ movie pass: smooth motion layer (visual only)
 The game moves each legacy Group with instant speed changes and snapped headings. The rig under it follows a filtered
 copy: velocity low-passed (tau) with a position correction and a hard offset clamp (the rig never strays more than ~0.4 u
 from the gameplay position, never runs ahead of it on a stop), heading turned with a critically damped rate limited by
 ground speed, a lean into turns (roll) and on acceleration (pitch). Animation weights and playback rate use the filtered
 speed, so blends follow real motion and feet do not slide. District pedestrians also get a visual separation offset from
 each other and the owner. Teleports (> 3 u in a frame) reset the follower. */
let OWNER_POS = null;
const MOTION = { owner: { tau: .09, k: 9, clamp: .5, turn: [11, 6], lean: 1 }, fan: { tau: .2, k: 5, clamp: .55, turn: [6.5, 4.5], lean: .6 },
  player: { tau: .12, k: 7, clamp: .38, turn: [9, 6], lean: .8 }, ref: { tau: .14, k: 6, clamp: .3, turn: [6, 6], lean: .3 }, staff: { tau: .2, k: 4, clamp: 0, turn: [5, 5], lean: 0 } };
function setOwnerMotion(o = {}) { if (OWNER) OWNER.input = o; }   // optional hint from main.js (see design/characters-notes.md, INTEGRATOR TODO)
function follow(w, dt, cp) {
  const g = w.group, P = g.position, rig = w.rig, R = rig.root, M = w.player ? MOTION.owner : w.refIdx !== undefined ? MOTION.ref : w.team !== undefined ? MOTION.player : w.static ? MOTION.staff : MOTION.fan;
  let f = w.f; const gy = g.rotation.y;
  if (!f || dt <= 0 || Math.hypot(P.x - f.gx, P.z - f.gz) > 3) {
    f = w.f = { x: P.x, z: P.z, gx: P.x, gz: P.z, vx: 0, vz: 0, yaw: gy, yr: 0, roll: 0, pitch: 0, sp: 0, spPrev: 0, acc: 0 };
    if (dt <= 0) return;
  }
  const gvx = (P.x - f.gx) / dt, gvz = (P.z - f.gz) / dt; f.gx = P.x; f.gz = P.z;
  const a = 1 - Math.exp(-dt / M.tau);
  f.vx += (gvx - f.vx) * a; f.vz += (gvz - f.vz) * a;
  const tx = P.x + (w.avx || 0), tz = P.z + (w.avz || 0);
  f.x += (f.vx + (tx - f.x) * M.k) * dt; f.z += (f.vz + (tz - f.z) * M.k) * dt;
  const seated = rig.sitOff || w.drv || rig.state === 'Sitting_Idle_Loop';
  let ox = f.x - P.x, oz = f.z - P.z; const ol = Math.hypot(ox, oz), cl = seated ? 0 : M.clamp;
  if (ol > cl) { const k = cl / (ol || 1); ox *= k; oz *= k; f.x = P.x + ox; f.z = P.z + oz; }
  const sp = Math.hypot(f.vx, f.vz); f.sp = sp;
  f.acc += ((sp - f.spPrev) / dt - f.acc) * Math.min(1, dt * 6); f.spPrev = sp;
  // heading: the owner faces his real direction of travel, everyone else the game's facing (referees watch the ball)
  const want = w.player && sp > .6 && !seated ? Math.atan2(-f.vx, -f.vz) : gy;
  const s01 = THREE.MathUtils.smoothstep(sp, 1, 9), maxR = THREE.MathUtils.lerp(M.turn[0], M.turn[1], s01);
  const err = angDiff(want, f.yaw), yrT = THREE.MathUtils.clamp(err * 9, -maxR, maxR);
  f.yr += (yrT - f.yr) * Math.min(1, dt * 16); f.yaw += f.yr * dt; if (!w.player && Math.abs(angDiff(want, f.yaw)) > 2.9 && sp < .2) f.yaw = want;   // a still person told to face away: no 3 s pirouette
  const rollT = CTX.reducedMotion ? 0 : THREE.MathUtils.clamp(-f.yr * Math.min(sp, 9) * .011 * M.lean, -.13, .13), pitchT = CTX.reducedMotion ? 0 : THREE.MathUtils.clamp(f.acc * .005 * M.lean, -.05, .07);
  f.roll += (rollT - f.roll) * Math.min(1, dt * 7); f.pitch += (pitchT - f.pitch) * Math.min(1, dt * 6);
  w.speedS = sp; rig.speed = sp; w.yaw = f.yaw;
  if (w.gk && w.dive) return;
  R.rotation.order = 'YXZ'; R.rotation.y = Math.PI + angDiff(f.yaw, gy);
  if (!w.gk) { R.rotation.z = f.roll; R.rotation.x = -f.pitch; }
  if (!seated && !w.gk) { const c = Math.cos(gy), s = Math.sin(gy); R.position.x = ox * c - oz * s; R.position.z = ox * s + oz * c; }
}
/** district pedestrians: anticipatory visual separation (closest approach within 1.2 s) from each other and the owner;
 each side steps along the closest-approach vector, so head-on walkers pass shoulder to shoulder (|offset| <= .5 u) */
function avoid(dt) {
  const F = []; for (const w of PEOPLE) if (w.kind === 'fan' && w.f && w.group.visible && (!w.group.parent || w.group.parent.visible)) { w._px = 0; w._pz = 0; F.push(w); }
  const k = Math.min(1, dt * 7), R0 = .9;
  const pair = (A, ax, az, avx, avz, bx, bz, bvx, bvz, wA, wB, B) => {
    let px = ax - bx, pz = az - bz; const vx = avx - bvx, vz = avz - bvz, v2 = vx * vx + vz * vz;
    if (px * px + pz * pz > 16) return;
    const ts = v2 > 1e-4 ? THREE.MathUtils.clamp(-(px * vx + pz * vz) / v2, 0, 1.2) : 0;
    let cx = px + vx * ts, cz = pz + vz * ts, dc = Math.hypot(cx, cz); if (dc >= R0) return;
    if (dc < 1e-3) { cx = -vz; cz = vx; dc = Math.hypot(cx, cz) || 1; if (dc < 1e-3) { cx = 1; cz = 0; dc = 1; } }
    const st = (R0 - dc) / R0 * (1 - ts / 1.6) * .55 / dc;
    A._px += cx * st * wA; A._pz += cz * st * wA; if (B) { B._px -= cx * st * wB; B._pz -= cz * st * wB; }
  };
  for (let i = 0; i < F.length; i++) { const A = F[i], a = A.group.position;
    for (let j = i + 1; j < F.length; j++) { const B = F[j], b = B.group.position; pair(A, a.x, a.z, A.f.vx, A.f.vz, b.x, b.z, B.f.vx, B.f.vz, 1, 1, B); }
    if (OWNER_POS && Math.abs(OWNER_POS.y - a.y) < 1.5) { const of = OWNER && OWNER.f; pair(A, a.x, a.z, A.f.vx, A.f.vz, OWNER_POS.x, OWNER_POS.z, of ? of.vx : 0, of ? of.vz : 0, 2, 0, null); } }
  for (const w of F) { let px = w._px, pz = w._pz; const l = Math.hypot(px, pz); if (l > .5) { px *= .5 / l; pz *= .5 / l; }
    w.avx = (w.avx || 0) + (px - (w.avx || 0)) * k; w.avz = (w.avz || 0) + (pz - (w.avz || 0)) * k; }
}
/** heads turn toward the owner when he is close and in front; otherwise an occasional idle glance around */
const _nh = { f: new V3(), p: new V3(), Y: new V3(0, 1, 0) };
function npcHead(rig, dt, sp) {
  if (rig.lod > 0 || CTX.reducedMotion && !OWNER_POS) return;
  const B = rig.hb || (rig.hb = [rig.root.getObjectByName('neck_01'), rig.root.getObjectByName('Head')]); if (!B[1]) return;
  rig.root.getWorldDirection(_nh.f); rig.root.getWorldPosition(_nh.p);
  const body = Math.atan2(_nh.f.x, _nh.f.z); let want = 0;
  if (OWNER_POS && Math.abs(OWNER_POS.y - _nh.p.y) < 1.6) { const dx = OWNER_POS.x - _nh.p.x, dz = OWNER_POS.z - _nh.p.z, d = Math.hypot(dx, dz);
    if (d < 5.5 && d > .3) { const rel = angDiff(Math.atan2(dx, dz), body); if (Math.abs(rel) < 2) want = THREE.MathUtils.clamp(rel, -1.05, 1.05) * (1 - THREE.MathUtils.smoothstep(d, 4, 5.5)); } }
  if (want === 0 && sp < .5 && !CTX.reducedMotion) { rig.glT = (rig.glT ?? Math.random() * 4) - dt; if (rig.glT <= 0) { rig.glT = 2 + Math.random() * 5; rig.gl = Math.random() < .45 ? 0 : (Math.random() - .5) * 1.3; } want = rig.gl || 0; }
  rig.headLook += (want - rig.headLook) * Math.min(1, dt * 3.2); if (!isFinite(rig.headLook)) rig.headLook = 0;
  if (Math.abs(rig.headLook) < .01) return;
  rig.root.updateMatrixWorld(true);
  if (B[0]) rotBone(rig.root, B[0], _nh.Y, rig.headLook * .4); rotBone(rig.root, B[1], _nh.Y, rig.headLook * .6);
}

/* ------------------------------------------------------------------ crowd: baked impostor atlas + near skinned pool */
const CROWD = { mesh: null, n: 0, exc: .12, excT: .12, excAway: .1, groan: 0, groanAway: 0, pulses: [], legacyVer: -1, visible: null, pos: null, pool: [], info: null };
const CR_V = CARTOON ? 6 : 4, CR_A = 8, CR_F = 16;
const CR_VARIANTS = CARTOON ? [{ sex: 'm', hair: ['Hair_SimpleParted'], hairColor: HAIRC8[2], skin: 2, headK: 1.1 }, { sex: 'm', hair: ['curly', 'Hair_Beard'], hairColor: HAIRC8[0], skin: 2, headK: 1.12 },
  { sex: 'm', hair: ['cap'], hairColor: HAIRC8[1], skin: 2, headK: 1.08, cap: 0x17C3B2 }, { sex: 'f', hair: ['Hair_Long'], hairColor: HAIRC8[6], skin: 2, headK: 1.1 },
  { sex: 'f', hair: ['Hair_BuzzedFemale', 'pony'], hairColor: HAIRC8[8], skin: 2, headK: 1.12 }, { sex: 'f', hair: ['Hair_Buns'], hairColor: HAIRC8[0], skin: 2, headK: 1.06 }] : [{ sex: 'm', hair: ['Hair_SimpleParted'], hairColor: HAIRC[1], skin: 1 }, { sex: 'm', hair: ['Hair_Buzzed', 'Hair_Beard'], hairColor: HAIRC[0], skin: 1 },
  { sex: 'f', hair: ['Hair_Long'], hairColor: HAIRC[3], skin: 1 }, { sex: 'f', hair: ['Hair_Buns'], hairColor: HAIRC[0], skin: 1 }];
const BAKE_TOP = 0xb4b4b4, BAKE_BOT = 0x808080;
const RB_CROWD = ['Male_Adult_06', 'Male_Adult_12', 'Female_Adult_01', 'Female_Adult_08'];   // crowd impostors baked from Rocketbox bodies
function bakeCrowd(renderer) {
  const [cw, ch] = tier.cell, cols = 32, rows = Math.ceil(CR_V * CR_A * CR_F / cols);
  const mk = srgb => { const rt = new THREE.WebGLRenderTarget(cols * cw, rows * ch, { depthBuffer: true }); rt.texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; rt.texture.generateMipmaps = true; rt.texture.minFilter = THREE.LinearMipmapLinearFilter; rt.texture.anisotropy = 4; return rt; };
  const colRT = mk(true), maskRT = mk(false);
  const sc = new THREE.Scene(); sc.add(new THREE.AmbientLight(0xffffff, .75)); const dl = new THREE.DirectionalLight(0xffffff, .9); sc.add(dl, dl.target);
  const cam = new THREE.OrthographicCamera(-.6, .6, 1.25, -1.25, .1, 20);
  const black = new THREE.MeshBasicMaterial({ color: 0 });
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha(), prevAuto = renderer.autoClear;
  const prevSM = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false;
  const frames = []; for (let i = 0; i < 4; i++) frames.push(['Idle_Loop', i / 4]); for (let i = 0; i < 8; i++) frames.push(['cheer', i / 8]); frames.push(['groan', 0], ['groan', .5], ['clap', 0], ['clap', .25]);
  renderer.autoClear = false;
  for (const rt of [colRT, maskRT]) { renderer.setRenderTarget(rt); renderer.setClearColor(rt === colRT ? 0x5a4a40 : 0, 0); renderer.clear(); }
  const VAR = RB_OK && RB_CROWD.every(rbHas) ? RB_CROWD.map(n => ({ rb: n, sex: /Female/.test(n) ? 'f' : 'm', kit: { top: BAKE_TOP, bottom: BAKE_BOT } })) : CR_VARIANTS;
  VAR.forEach((vlook, vi) => {
    const rig = new Rig({ ...vlook, top: BAKE_TOP, bottom: BAKE_BOT, shoe: 0x262626, sleeve: 'short', legs: 'long', height: vlook.sex === 'm' ? 1.81 : 1.77, noOutline: true });
    rig.root.scale.setScalar(1); rig.root.rotation.y = 0; sc.add(rig.root); const RM = [...rig.meshes, ...(rig.accM || [])]; RM.forEach(m => m.frustumCulled = false);
    const origMats = RM.map(m => m.material);
    frames.forEach(([clip, u], fi) => {
      rig.mixer.stopAllAction(); const a = rig.mixer.clipAction(rig.T.clips[clip]); a.play(); a.time = u * a.getClip().duration; rig.mixer.update(0);
      rig.root.updateMatrixWorld(true);
      for (let ai = 0; ai < CR_A; ai++) {
        const ang = ai / CR_A * Math.PI * 2, el = .26; cam.position.set(Math.sin(ang) * 6 * Math.cos(el), 1.1 + 6 * Math.sin(el), Math.cos(ang) * 6 * Math.cos(el)); cam.lookAt(0, 1.1, 0);
        dl.position.copy(cam.position).add(new V3(0, 6, 0)); dl.target.position.set(0, 1, 0);
        const idx = (vi * CR_A + ai) * CR_F + fi, cx = (idx % cols) * cw, cy = Math.floor(idx / cols) * ch;
        for (const rt of [colRT, maskRT]) {
          const mask = rt === maskRT; rig.body.material.userData.u.uMaskMode.value = mask ? 1 : 0;
          RM.forEach((m, k) => m.material = m === rig.body ? origMats[k] : mask ? black : origMats[k]);
          rt.viewport.set(cx, cy, cw, ch); rt.scissor.set(cx, cy, cw, ch); rt.scissorTest = true; renderer.setRenderTarget(rt);
          renderer.render(sc, cam);
        }
      }
    });
    RM.forEach((m, k) => m.material = origMats[k]); sc.remove(rig.root); rig.dispose();
  });
  for (const rt of [colRT, maskRT]) { rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height); }
  renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevA); renderer.autoClear = prevAuto; renderer.shadowMap.enabled = prevSM;
  return { colRT, maskRT, cols, rows };
}
function buildCrowd(ctx) {
  const legacy = ctx.refs.crowd, list = ctx.refs.crowdAll; if (!legacy || !list) return;
  const atlas = bakeCrowd(ctx.renderer); CROWD.atlas = atlas;
  const n = list.length, geo = new THREE.PlaneGeometry(1.2, 2.5); geo.translate(0, 1.1, 0);
  const ig = new THREE.InstancedBufferGeometry(); ig.index = geo.index; ig.attributes.position = geo.attributes.position; ig.attributes.uv = geo.attributes.uv; ig.attributes.normal = geo.attributes.normal;
  const r = rngOf(911), info = new Float32Array(n * 4), shirt = new Float32Array(n * 3), skin = new Float32Array(n * 3), pants = new Float32Array(n * 3), c = new THREE.Color();
  CROWD.pos = []; CROWD.look = [];
  list.forEach((p, i) => {
    const ang = Math.atan2(p[2], p[0]), away = ang > -2.55 && ang < -1.95 ? 1 : 0;  // north-west corner = away end
    const v = CARTOON ? (i ? (CROWD.look[i - 1].v + 1 + Math.floor(r() * (CR_V - 1))) % CR_V : 0) : Math.floor(r() * CR_V), top = away ? pick(r, [0xFF5D5D, 0xFF5D5D, 0x1B2540, 0xF4F4F0]) : pick(r, FAN_TOP), sk = Math.floor(r() * (CARTOON ? 8 : 5)), bot = pick(r, CARTOON ? BOTS : PED_BOT);
    info.set([v, r(), away, .05 + r() * .9], i * 4);
    c.set(top).toArray(shirt, i * 3); new THREE.Color().fromArray(CARTOON ? SKIN8[sk].map(x => x / 1) : SKIN[sk]).toArray(skin, i * 3); c.set(bot).toArray(pants, i * 3);
    CROWD.pos.push(new V3(p[0], p[1] - .45, p[2])); CROWD.look.push({ v, top, sk, bot, away });
  });
  ig.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4)); ig.setAttribute('aShirt', new THREE.InstancedBufferAttribute(shirt, 3));
  ig.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3)); ig.setAttribute('aPants', new THREE.InstancedBufferAttribute(pants, 3));
  CROWD.info = info;
  const mat = new THREE.MeshStandardMaterial({ map: atlas.colRT.texture, alphaTest: .45, roughness: .92, metalness: 0, side: THREE.DoubleSide });
  const U = CROWD.U = { uTime: { value: 0 }, uExc: { value: .1 }, uExcAway: { value: .1 }, uGroan: { value: 0 }, uGroanAway: { value: 0 }, uMask: { value: atlas.maskRT.texture }, uGrid: { value: new THREE.Vector2(atlas.cols, atlas.rows) }, uCalm: { value: ctx.reducedMotion ? 1 : 0 } };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aInfo; attribute vec3 aShirt, aSkin, aPants; uniform float uTime, uExc, uExcAway, uGroan, uGroanAway, uCalm; uniform vec2 uGrid;
      varying vec3 vShirt, vSkin, vPants;`)
      .replace('#include <beginnormal_vertex>', `
      vec3 omC = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
      vec2 toC = cameraPosition.xz - omC.xz; toC = length(toC) > 1e-4 ? normalize(toC) : vec2(0., 1.);
      vec3 objectNormal = normalize(vec3(toC.x, .45, toC.y));`)
      .replace('#include <begin_vertex>', `
      vec2 face = normalize(-omC.xz + vec2(1e-4)); vec2 xw = vec2(face.y, -face.x);
      float ang = atan(dot(toC, xw), dot(toC, face));
      float ai = mod(floor(ang / 0.7853982 + .5) + 8., 8.);
      float thr = aInfo.w, ex = aInfo.z > .5 ? uExcAway : uExc, gr = aInfo.z > .5 ? uGroanAway : uGroan, fr;
      float hop = 0.;
      if (gr > thr) fr = 12. + mod(floor(uTime * 1.3 + aInfo.y * 2.), 2.);
      else if (ex > thr && uCalm < .5) { float ph = fract(uTime * (1. + .3 * fract(aInfo.y * 7.)) + aInfo.y); fr = 4. + floor(ph * 8.); }
      else if (ex * 1.7 > thr) fr = 14. + mod(floor(uTime * 4. + aInfo.y * 4.), 2.);
      else fr = floor(fract(uTime * .35 + aInfo.y) * 4.);
      float cell = (aInfo.x * 8. + ai) * 16. + fr;
      vMapUv = (vec2(mod(cell, uGrid.x), floor(cell / uGrid.x)) + uv) / uGrid;
      vShirt = aShirt; vSkin = aSkin; vPants = aPants;
      vec3 transformed = vec3(toC.y, 0., -toC.x) * position.x + vec3(0., position.y, 0.);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uMask; varying vec3 vShirt, vSkin, vPants;')
      .replace('#include <map_fragment>', `
      vec4 omT = texture2D(map, vMapUv); vec3 mk = texture2D(uMask, vMapUv).rgb;
      vec3 mul = vec3(1. - clamp(mk.r + mk.g + mk.b, 0., 1.)) + mk.r * vShirt / .456 + mk.g * vSkin + mk.b * vPants / .216;
      diffuseColor *= vec4(omT.rgb * mul, omT.a);`);
  };
  mat.customProgramCacheKey = () => 'omCrowd1';
  const mesh = new THREE.InstancedMesh(ig, mat, n); mesh.name = 'om-crowd'; mesh.castShadow = false; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.userData.noAO = false; ctx.scene.add(mesh); CROWD.mesh = mesh; CROWD.n = n; CROWD.visible = new Uint8Array(n); CROWD.hidden = new Uint8Array(n);
  legacy.visible = false; legacy.layers.disable(0);
  const hash = i => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); }; CROWD.hash = hash;
}
const _m4 = new THREE.Matrix4(), _e = new Float32Array(16);
function syncCrowd(ctx, force) {
  const legacy = ctx.refs.crowd, M = CROWD.mesh; if (!M) return;
  if (!force && legacy.instanceMatrix.version === CROWD.legacyVer && !CROWD.dirty) return;
  CROWD.legacyVer = legacy.instanceMatrix.version; CROWD.dirty = false;
  const a = legacy.instanceMatrix.array, s = 2.04 / 1.81;
  for (let i = 0; i < CROWD.n; i++) {
    const vis = a[i * 16] > .01 && CROWD.hash(i) < tier.crowd; CROWD.visible[i] = vis ? 1 : 0;
    const p = CROWD.pos[i], k = vis && !CROWD.hidden[i] ? s * (.94 + CROWD.hash(i + 7) * .12) : 0;
    _m4.makeScale(k, k, k).setPosition(p.x, p.y, p.z); M.setMatrixAt(i, _m4);
  }
  M.instanceMatrix.needsUpdate = true;
}
function updateCrowd(dt, t, ctx) {
  if (!CROWD.mesh) return; syncCrowd(ctx);
  const live = ctx.refs.allP && ctx.refs.allP[0] && ctx.refs.allP[0].visible, ball = ctx.refs.ball;
  let base = live ? .3 : .1, away = live ? .25 : .08;
  if (live && ball) { const ax = Math.abs(ball.position.x); base += THREE.MathUtils.smoothstep(ax, 18, 32) * .3; }
  if (ctx.refs.crowd.position.y > .01) base = 1;  // legacy goal celebration bounce
  let g = 0, ga = 0;
  CROWD.pulses = CROWD.pulses.filter(p => (p.t -= dt) > 0);
  for (const p of CROWD.pulses) { const f = Math.min(1, p.t / .8); if (p.kind === 'exc') { if (p.side !== 'away') base = Math.max(base, p.lv * f); if (p.side !== 'home') away = Math.max(away, p.lv * f); } else { if (p.side !== 'away') g = Math.max(g, p.lv * f); if (p.side !== 'home') ga = Math.max(ga, p.lv * f); } }
  const k = 1 - Math.exp(-dt * 2.5);
  CROWD.exc += (base - CROWD.exc) * k; CROWD.excAway += (away - CROWD.excAway) * k; CROWD.groan += (g - CROWD.groan) * k * 2; CROWD.groanAway += (ga - CROWD.groanAway) * k * 2;
  const U = CROWD.U; U.uTime.value = t; U.uExc.value = CROWD.exc; U.uExcAway.value = CROWD.excAway; U.uGroan.value = CROWD.groan; U.uGroanAway.value = CROWD.groanAway;
  updatePool(dt, ctx);
}
// near-camera LOD: the nearest visible seats get real skinned fans
let poolTimer = 0;
function updatePool(dt, ctx) {
  const cam = ctx.camera, P = CROWD.pool;
  while (P.length < tier.pool) { const r = rngOf(500 + P.length); const rig = new Rig({ ...randLook(r), sleeve: 'short', height: 2.04, kit: { top: 0x808080 } }); const g = new THREE.Group(); g.add(rig.root); g.visible = false; ctx.scene.add(g); P.push({ g, rig, idx: -1 }); }
  while (P.length > tier.pool) { const p = P.pop(); if (p.idx >= 0) { CROWD.hidden[p.idx] = 0; CROWD.dirty = true; } ctx.scene.remove(p.g); p.rig.dispose(); }
  if (!P.length) return;
  poolTimer -= dt;
  if (poolTimer <= 0) {
    poolTimer = .4; const cp = cam.position, fw = cam.getWorldDirection(new V3()), cand = [];
    for (let i = 0; i < CROWD.n; i++) { if (!CROWD.visible[i]) continue; const p = CROWD.pos[i], dx = p.x - cp.x, dy = p.y + 1 - cp.y, dz = p.z - cp.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 30 * 30) continue; const d = Math.sqrt(d2); if ((dx * fw.x + dy * fw.y + dz * fw.z) / d < .55) continue; cand.push([d2, i]); }
    cand.sort((a, b) => a[0] - b[0]); const want = new Set(cand.slice(0, P.length).map(c => c[1]));
    for (const p of P) if (p.idx >= 0 && !want.has(p.idx)) { CROWD.hidden[p.idx] = 0; p.idx = -1; p.g.visible = false; CROWD.dirty = true; }
    const used = new Set(P.map(p => p.idx));
    for (const i of want) {
      if (used.has(i)) continue; const p = P.find(q => q.idx < 0); if (!p) break;
      p.idx = i; CROWD.hidden[i] = 1; CROWD.dirty = true; const L = CROWD.look[i];
      if (p.rig.rb) rbSetColors(p.rig, { top: L.top }); else applyLook(p.rig.body.material, p.rig.T, { ...p.rig.look, top: L.top, bottom: L.bot, skin: L.sk });
      const q = CROWD.pos[i]; p.g.position.copy(q); p.g.rotation.y = Math.atan2(-q.x, -q.z); p.g.visible = true;
      p.rig.root.rotation.y = 0; p.away = L.away; p.thr = CROWD.info[i * 4 + 3];
    }
  }
  for (const p of P) {
    if (p.idx < 0) continue;
    const ex = p.away ? CROWD.excAway : CROWD.exc, gr = p.away ? CROWD.groanAway : CROWD.groan;
    const st = gr > p.thr ? 'groan' : ex > p.thr && !CTX.reducedMotion ? 'cheer' : ex * 1.7 > p.thr ? 'clap' : 'Idle_Loop';
    p.rig.setState(st); p.rig.speed = 0; p.rig.update(dt); p.rig.setLOD(cam.position.distanceTo(p.g.position));
  }
}

/* ------------------------------------------------------------------ cars: procedural PBR bodies */
function flakeTex() {
  const n = 256, d = new Uint8Array(n * n * 4), r = rngOf(42);
  for (let i = 0; i < n * n; i++) { const a = r() * 6.283, m = Math.pow(r(), 3) * .9; d.set([128 + Math.cos(a) * m * 127, 128 + Math.sin(a) * m * 127, 255, 255], i * 4); }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5); t.needsUpdate = true; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; return t;
}
// trim atlas: [sRGB color, roughness, metalness]
const TRIM = [[0x121212, .92, 0], [0x0b0c0e, .5, 0], [0xdde2e8, .1, 1], [0xbfc4ca, .26, 1], [0x5f6062, .45, .9], [0xb3261e, .35, 0],
  [0xe8e8e2, .5, 0], [0x1e1f22, .85, 0], [0x34373c, .35, .85], [0xFFC857, .35, 0], [0x17C3B2, .3, 0], [0xd9d6cf, .12, 0], [0x3a0b0b, .2, 0], [0x1B2540, .3, 0], [0xF2C230, .3, 0], [0x8a2be2, .3, 0], [0xC8B596, .62, 0]];   // + seat: cart bench (fix loop 2)
const TC = { rubber: 0, plastic: 1, chrome: 2, rim: 3, disc: 4, caliper: 5, plate: 6, interior: 7, darkrim: 8, gold: 9, teal: 10, lensW: 11, lensR: 12, navy: 13, taxi: 14, seat: 16 };
let MAT = null;
function carMaterials() {
  if (MAT) return MAT;
  const n = TRIM.length, col = new Uint8Array(n * 4), orm = new Uint8Array(n * 4), c = new THREE.Color();
  TRIM.forEach(([h, r, m], i) => { c.set(h); const s = c.clone().convertLinearToSRGB(); col.set([c.r * 255, c.g * 255, c.b * 255, 255].map((x, k) => k < 3 ? [s.r, s.g, s.b][k] * 255 : 255), i * 4); orm.set([255, r * 255, m * 255, 255], i * 4); });
  const tc = new THREE.DataTexture(col, n, 1); tc.colorSpace = THREE.SRGBColorSpace; tc.needsUpdate = true;
  const to = new THREE.DataTexture(orm, n, 1); to.needsUpdate = true;
  const flakes = flakeTex();
  MAT = {
    trim: new THREE.MeshStandardMaterial({ map: tc, roughnessMap: to, metalnessMap: to, roughness: 1, metalness: 1 }),
    paint: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, metalness: .55, roughness: .38, clearcoat: 1, clearcoatRoughness: .04, normalMap: flakes, normalScale: new THREE.Vector2(.12, .12), envMapIntensity: 1.25 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1117, metalness: .1, roughness: .04, transparent: true, opacity: .84, envMapIntensity: 1.8, clearcoat: 1, clearcoatRoughness: 0 }),
    head: new THREE.MeshStandardMaterial({ color: 0xf2f4f8, emissive: 0xfff3dd, emissiveIntensity: .5, roughness: .1, metalness: 0 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x5a0a0a, emissive: 0xff1a12, emissiveIntensity: .4, roughness: .15 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x5a0a0a, emissive: 0xff1a12, emissiveIntensity: 6, roughness: .15 }),
  };
  [TC.rubber, TC.plastic].forEach(() => 0);
  MAT.glass.userData.noAO = true;
  return MAT;
}
function cellUV(geo, cell) { const n = geo.attributes.position.count, uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = (cell + .5) / TRIM.length; uv[i * 2 + 1] = .5; } geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo; }
const ni = g => (g.index ? g.toNonIndexed() : g);
function prep(g, keepUV) { g = ni(g); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; }
let LO = false; // fix loop 1 (perf P1-5): low-poly build for static parked cars
const rbox = (w, h, d, r = .06, seg = 2) => new RoundedBoxGeometry(w, h, d, LO ? 1 : seg, Math.min(r, w / 2.05, h / 2.05, d / 2.05));

// polygon helpers (shape space: x = s along the car, front negative; y = height)
function clipPoly(pts, keep) { // keep(p) -> signed value >= 0 inside (linear)
  const out = [];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], fa = keep(a), fb = keep(b);
    if (fa >= 0) out.push(a); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
  return out;
}
function insetConvex(pts, d) { // pts counter-clockwise
  const n = pts.length, L = [];
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; L.push([a[0] + nx * d, a[1] + ny * d, dx, dy]); }
  const out = [];
  for (let i = 0; i < n; i++) { const p = L[(i + n - 1) % n], q = L[i], den = p[2] * q[3] - p[3] * q[2]; if (Math.abs(den) < 1e-9) { out.push([q[0], q[1]]); continue; }
    const t = ((q[0] - p[0]) * q[3] - (q[1] - p[1]) * q[2]) / den; out.push([p[0] + p[2] * t, p[1] + p[3] * t]); }
  return out;
}
const ccw = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a > 0 ? pts : pts.slice().reverse(); };
function splinePts(pts, n = 8) { const c = new THREE.SplineCurve(pts.map(p => new THREE.Vector2(p[0], p[1]))); return c.getPoints(pts.length * n).map(v => [v.x, v.y]); }

const STYLES = {
  sedan: { L: 6.0, W: 2.45, R: .46, axles: [-1.8, 1.8], sill: .34, belt: 1.22, roof: 1.95, taper: .2,
    front: [[-2.98, .36], [-3.05, .62], [-3.0, .88], [-2.8, 1.02], [-2.2, 1.12], [-1.45, 1.22]], rear: [[1.6, 1.24], [2.3, 1.27], [2.85, 1.22], [3.02, 1.04], [3.05, .72], [2.98, .40]],
    green: [[-1.45, 1.2], [-.45, 1.86], [.25, 1.95], [.95, 1.92], [1.6, 1.22]], pillars: [.2], headY: .9, tailY: 1.0 },
  hatch: { L: 5.3, W: 2.4, R: .44, axles: [-1.62, 1.62], sill: .33, belt: 1.2, roof: 1.93, taper: .2,
    front: [[-2.6, .34], [-2.67, .6], [-2.62, .86], [-2.42, 1.0], [-1.9, 1.08], [-1.25, 1.2]], rear: [[2.45, 1.22], [2.62, 1.12], [2.67, .8], [2.6, .38]],
    green: [[-1.25, 1.18], [-.3, 1.86], [.6, 1.93], [1.9, 1.9], [2.5, 1.7], [2.62, 1.2]], pillars: [.38, 1.75], headY: .88, tailY: 1.25 },
  suv: { L: 6.2, W: 2.6, R: .54, axles: [-1.85, 1.85], sill: .52, belt: 1.55, roof: 2.32, taper: .16,
    front: [[-3.04, .52], [-3.12, .8], [-3.08, 1.15], [-2.85, 1.32], [-2.1, 1.43], [-1.35, 1.55]], rear: [[2.75, 1.58], [2.98, 1.5], [3.1, 1.2], [3.1, .85], [3.02, .54]],
    green: [[-1.35, 1.53], [-.5, 2.22], [.4, 2.32], [2.5, 2.3], [2.92, 2.15], [3.0, 1.56]], pillars: [.32, 1.85], headY: 1.15, tailY: 1.45 },
  van: { L: 6.6, W: 2.65, R: .5, axles: [-2.15, 2.1], sill: .46, belt: 1.45, roof: 2.75, taper: .07,
    front: [[-3.25, .46], [-3.33, .75], [-3.29, 1.1], [-3.0, 1.32], [-2.55, 1.45]], rear: [[3.28, 1.46], [3.33, 1.1], [3.3, .48]],
    green: [[-2.55, 1.43], [-1.7, 2.45], [-1.2, 2.75], [3.15, 2.75], [3.3, 2.62], [3.3, 1.45]], pillars: [-.9, .5, 1.95], headY: 1.05, tailY: 1.6 },
  bus: { L: 16, W: 3.3, R: .72, axles: [-4.7, 4.3], sill: .55, belt: 1.75, roof: 4.45, taper: .04,
    front: [[-7.98, .55], [-8.05, 1.1], [-8.0, 1.75]], rear: [[7.98, 1.76], [8.03, 1.1], [7.98, .55]],
    green: [[-8.0, 1.73], [-7.95, 3.9], [-7.6, 4.45], [7.7, 4.45], [8.0, 4.15], [8.0, 1.75]], pillars: [-6.2, -4.4, -2.6, -.8, 1, 2.8, 4.6, 6.4], headY: 1.1, tailY: 1.5 },
};
STYLES.taxi = { ...STYLES.sedan, taxi: true };

function wheelGeometry(N = 22) { // unit wheel: radius 1, width 1, axis X, outer face +X; N = radial segments
  const parts = [];
  const prof = [[.66, -.5], [.9, -.5], [.97, -.42], [1, -.3], [1, .3], [.97, .42], [.9, .5], [.66, .5]].map(p => new THREE.Vector2(p[0], p[1]));
  const tire = new THREE.LatheGeometry(prof, N); tire.rotateZ(-Math.PI / 2); parts.push(cellUV(prep(tire), TC.rubber));
  const barrel = new THREE.CylinderGeometry(.66, .66, .9, N, 1, true); barrel.rotateZ(Math.PI / 2); parts.push(cellUV(prep(barrel), TC.rim));
  const back = new THREE.CircleGeometry(.66, Math.min(18, N)); back.rotateY(-Math.PI / 2); back.translate(-.3, 0, 0); parts.push(cellUV(prep(back), TC.plastic));
  const disc = new THREE.CylinderGeometry(.5, .5, .06, Math.min(18, N)); disc.rotateZ(Math.PI / 2); disc.translate(.05, 0, 0); parts.push(cellUV(prep(disc), TC.disc));
  for (let i = 0; i < 5; i++) { const sp = new THREE.BoxGeometry(.08, .6, .13); sp.translate(0, .33, 0); sp.rotateX(i / 5 * Math.PI * 2); sp.translate(.33, 0, 0); parts.push(cellUV(prep(sp), TC.rim)); }
  const hub = new THREE.CylinderGeometry(.14, .17, .12, 12); hub.rotateZ(Math.PI / 2); hub.translate(.36, 0, 0); parts.push(cellUV(prep(hub), TC.chrome));
  const lip = new THREE.TorusGeometry(.66, .035, N < 16 ? 3 : 6, N); lip.rotateY(Math.PI / 2); lip.translate(.42, 0, 0); parts.push(cellUV(prep(lip), TC.chrome));
  return mergeGeometries(parts);
}
const WHEEL_W = { sedan: .5, hatch: .48, suv: .58, van: .52, bus: .7, taxi: .5, cart: .5 };

// builds one car; returns {paint, glass, trim, head, tail} geometries (car space, front = -z) + wheel slots
function buildCar(styleName, paintHex, opt = {}) { LO = !!opt.lo; try { return buildCarImpl(styleName, paintHex, opt); } finally { LO = false; } }
function buildCarImpl(styleName, paintHex, opt = {}) {
  const S = STYLES[styleName], { L, W, R } = S, hw = W / 2, ar = R + .08, SP = opt.lo ? 2 : 6;
  const fy = y => y < S.belt ? 1 : 1 - S.taper * Math.pow(Math.min(1, (y - S.belt) / (S.roof - S.belt)), 1.3);
  const gs = s => 1 - .12 * Math.pow(Math.max(0, (Math.abs(s) - (L / 2 - 1.0)) / 1.0), 2);
  const deform = g => { const p = g.attributes.position, nm = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), bar = y < S.belt ? 1 + .02 * (1 - Math.pow((y - S.belt * .6) / (S.belt * .5), 2)) : 1, k = fy(y) * gs(z) * Math.max(.96, bar);
      p.setX(i, x * k); if (nm) { _a.set(nm.getX(i) / k, nm.getY(i), nm.getZ(i)).normalize(); nm.setXYZ(i, _a.x, _a.y, _a.z); } }
    return g; };
  const extrude = (pts, depth, bevel = 0, holes = []) => {
    const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); holes.forEach(h => sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1])))));
    const g = new THREE.ExtrudeGeometry(sh, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: Math.min(bevel * .6, .035), bevelSegments: opt.lo ? 1 : 4, curveSegments: opt.lo ? 3 : 8 });
    g.translate(0, 0, -depth / 2 + bevel); g.rotateY(-Math.PI / 2); return toCreasedNormals(g, .55); // shape x -> z (front -z), depth -> x
  };
  const out = { paint: [], glass: [], trim: [], head: [], tail: [], wheels: [] };
  // lower body outline (counter-clockwise: bottom front -> bottom rear -> rear -> top -> front)
  const top = splinePts(S.front, SP).concat([[S.green[0][0] + .02, S.belt], [S.green[S.green.length - 1][0] - .02, S.belt]]).concat(splinePts(S.rear, SP));
  const bottom = []; const [a0, a1] = S.axles;
  bottom.push([S.rear[S.rear.length - 1][0], S.sill]);
  for (const ax of [a1, a0]) { bottom.push([ax + ar, S.sill]); const KA = opt.lo ? 6 : 12; for (let k = 0; k <= KA; k++) { const t = k / KA * Math.PI; bottom.push([ax + Math.cos(t) * ar, R + Math.sin(t) * ar]); } bottom.push([ax - ar, S.sill]); }
  bottom.push([S.front[0][0], S.sill]);
  const lower = ccw(top.slice().reverse().concat(bottom.slice().reverse()));
  out.paint.push(deform(prep(extrude(lower, W, .27))));
  // greenhouse: glass block, side frames with window holes, roof cap
  const gh = ccw(splinePts(S.green.slice(0, -1), SP).concat([S.green[S.green.length - 1]]));
  out.glass.push(deform(prep(extrude(gh, W - .1, .05))));
  const win = ccw(insetConvex(gh, -.085).length ? insetConvex(ccw(gh), .085) : gh);
  const holes = []; const cuts = [-1e9, ...S.pillars, 1e9];
  for (let i = 0; i < cuts.length - 1; i++) { let h = clipPoly(win, p => p[0] - (cuts[i] + .07)); h = clipPoly(h, p => (cuts[i + 1] - .07) - p[0]); if (h.length > 2) holes.push(h.reverse()); }
  for (const sd of [-1, 1]) { const f = prep(extrude(gh, .1, 0, holes)); f.translate(sd * (hw - .1 + .05) + 0, 0, 0); out.paint.push(deform(f)); }
  const roofY = Math.max(...gh.map(p => p[1])), cap = clipPoly(gh, p => p[1] - (roofY - .07));
  if (cap.length > 2) { const c = prep(extrude(ccw(cap), W - .06, .04)); c.translate(0, .012, 0); out.paint.push(deform(c)); }
  // arch liners, sills, bumpers, grille, lights, mirrors, handles, plates, interior
  for (const ax of S.axles) { const lin = new THREE.CylinderGeometry(ar - .02, ar - .02, W - .3, 14, 1, true, Math.PI / 2, Math.PI); lin.rotateZ(Math.PI / 2); lin.translate(0, R, ax); out.trim.push(cellUV(prep(lin), TC.plastic)); }
  const fz = S.front[1][0], rz = S.rear[S.rear.length - 2][0];
  const sill = rbox(.12, .18, (S.axles[1] - S.axles[0]) - ar * 2 - .1, .05); for (const sd of [-1, 1]) { const g = sill.clone(); g.translate(sd * (hw + .02), S.sill + .12, (S.axles[0] + S.axles[1]) / 2); out.trim.push(cellUV(prep(g), TC.plastic)); }
  const fb = rbox(W * .96, .22, .3, .1); fb.translate(0, S.sill + .1, fz + .12); out.trim.push(cellUV(prep(fb), TC.plastic));
  const rb = rbox(W * .96, .22, .3, .1); rb.translate(0, S.sill + .1, rz - .12); out.trim.push(cellUV(prep(rb), TC.plastic));
  if (styleName !== 'bus') { const gr = rbox(W * .42, .2, .12, .05); gr.translate(0, S.headY - .12, fz + .02); out.trim.push(cellUV(prep(gr), TC.plastic));
    const gs2 = rbox(W * .44, .04, .13, .02); gs2.translate(0, S.headY - .01, fz + .02); out.trim.push(cellUV(prep(gs2), TC.chrome)); }
  else { const gr = rbox(W * .7, .5, .1, .05); gr.translate(0, .85, fz + .03); out.trim.push(cellUV(prep(gr), TC.plastic)); }
  for (const sd of [-1, 1]) {
    const hl = rbox(styleName === 'bus' ? .5 : .52, .17, .22, .07); hl.translate(sd * (hw - .42), S.headY, fz + .06); out.head.push(prep(hl));
    const tl = rbox(.5, .16, .2, .06); tl.translate(sd * (hw - .36), S.tailY, rz - .06); out.tail.push(prep(tl));
    const tl2 = rbox(.08, .14, .4, .04); tl2.translate(sd * (hw - .04), S.tailY, rz - .25); out.tail.push(prep(tl2));
    if (styleName !== 'bus') { const mir = rbox(.16, .14, .24, .05); mir.translate(sd * (hw * fy(S.belt + .1) + .08), S.belt + .14, S.green[0][0] + .45); out.paint.push(prep(mir)); }
    for (const z of [S.axles[0] + ar + .5, (S.pillars[0] ?? 0) + .45]) { if (styleName === 'bus') break; const h = rbox(.03, .05, .22, .015); h.translate(sd * (hw + .055), S.belt - .12, z); out.trim.push(cellUV(prep(h), TC.chrome)); }
    const cal = new THREE.BoxGeometry(.06, .22, .25); cal.translate(sd * (hw - .3), R + .12, S.axles[0] + .12); out.trim.push(cellUV(prep(cal), opt.sport ? TC.caliper : TC.disc));
  }
  for (const [z, d] of [[fz - .04, 1], [rz + .04, -1]]) { const pl = new THREE.BoxGeometry(.75, .2, .02); pl.translate(0, S.sill + .32, z - d * .02); out.trim.push(cellUV(prep(pl), TC.plate)); }
  if (styleName !== 'bus' && !opt.lo) { // simple cabin interior seen through the tinted glass
    const wI = W - .7, gz0 = S.green[0][0], gz1 = S.green[S.green.length - 1][0];
    const dash = rbox(wI, .25, .5, .08); dash.translate(0, S.belt + .02, gz0 + .7); out.trim.push(cellUV(prep(dash), TC.interior));
    for (const z of [gz0 + 1.45, gz0 + 2.35]) { if (z > gz1 - .3) continue; for (const sd of z < gz0 + 2 ? [-1, 1] : [0]) { const sb = rbox(sd ? wI / 2.3 : wI, .65, .16, .07); sb.translate(sd * wI / 4, S.belt + .25, z); out.trim.push(cellUV(prep(sb), TC.interior)); } }
    const sw = new THREE.TorusGeometry(.17, .025, 6, 16); sw.rotateX(-.4); sw.translate(-hw * .42, S.belt + .2, gz0 + .95); out.trim.push(cellUV(prep(sw), TC.plastic));
  }
  if (S.taxi) { const sg = rbox(.9, .22, .32, .06); sg.translate(0, roofY + .13, .25); out.head.push(prep(sg)); }
  if (styleName === 'bus' || styleName === 'van') { // club livery stripe
    for (const sd of [-1, 1]) { const st = new THREE.BoxGeometry(.02, .16, L * .9); st.translate(sd * (hw + .03), S.belt - .32, 0); out.trim.push(cellUV(prep(st), TC.gold)); }
  }
  const wr = WHEEL_W[styleName] || .5;
  for (const ax of S.axles) for (const sd of [-1, 1]) out.wheels.push({ x: sd * (hw - wr / 2 - .04), y: R, z: ax, r: R, w: wr, side: sd, front: ax === S.axles[0] });
  const col = new THREE.Color(paintHex), paint = mergeGeometries(out.paint.map(prep)); tint(paint, col);
  return { style: styleName, paint, glass: mergeGeometries(out.glass), trim: mergeGeometries(out.trim), head: mergeGeometries(out.head), tail: mergeGeometries(out.tail), wheels: out.wheels, L, W };
}
function tint(g, col) { const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.toArray(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
// fix loop 2 (orchestrator): the club utility cart rebuilt as a real vehicle (was a white box with flat panels):
// extruded side profile with wheel arches, cowl and rear-body bevels, rubber footwell mat, two-tone bench seat, dash,
// raked steering column + 3-spoke wheel, framed windscreen, roof canopy on 4 struts, chrome nose bar, inset round
// headlamps, tail lamps, rear rack, plastic fender flares. Same 3.7 x 2.1 footprint and wheel slots (gameplay unchanged).
function strutGeo(a, b, r) { const d = new V3().subVectors(b, a), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, 10); g.translate(0, L / 2, 0);
  g.applyMatrix4(new THREE.Matrix4().compose(a, new Q().setFromUnitVectors(new V3(0, 1, 0), d.normalize()), new V3(1, 1, 1))); return g; }
function buildCart(paintHex) {
  const P = [], Tm = [], G = [], H = [], Tl = []; const W = 2.1, hw = W / 2, BW = W - .34;
  const ext = (pts, depth, bev, cs = 8) => { const sh = new THREE.Shape(ccw(pts).map(p => new THREE.Vector2(p[0], p[1])));
    const g = new THREE.ExtrudeGeometry(sh, { depth: depth - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: Math.min(bev * .8, .07), bevelSegments: 4, curveSegments: cs });
    g.translate(0, 0, -depth / 2 + bev); g.rotateY(-Math.PI / 2); return toCreasedNormals(g, .6); };
  // side profile (shape x = along the car, front negative; y up)
  const top = splinePts([[-1.92, .44], [-1.95, .66], [-1.86, .9], [-1.62, 1.08], [-1.3, 1.16], [-1.0, 1.12], [-.74, .98]], 6)
    .concat([[-.62, .56], [.02, .56]]).concat(splinePts([[.1, .7], [.2, .93], [.42, 1.0], [1.55, 1.0], [1.86, .9], [1.95, .66], [1.93, .44]], 6));
  const bot = []; const arch = (cx, r, n) => { for (let k = 0; k <= n; k++) { const t = k / n * Math.PI; bot.push([cx + Math.cos(t) * r, .42 + Math.sin(t) * r]); } };
  bot.push([1.9, .3]); arch(1.25, .5, 12); bot.push([.72, .3], [-.72, .3]); arch(-1.25, .5, 12); bot.push([-1.9, .3]);
  P.push(prep(ext(top.slice().reverse().concat(bot.slice().reverse()), BW, .1)));
  // footwell mat (rubber) and sill trim strips (chrome)
  const mat = rbox(BW - .1, .04, .82, .02); mat.translate(0, .58, -.4); Tm.push(cellUV(prep(mat), TC.rubber));
  for (const sd of [-1, 1]) { const st = rbox(.03, .05, 3.2, .02); st.translate(sd * (BW / 2 + .02), .5, 0); Tm.push(cellUV(prep(st), TC.chrome)); }
  // fender flares (black plastic, half tori over the wheels)
  for (const z of [-1.25, 1.25]) for (const sd of [-1, 1]) { const f = new THREE.TorusGeometry(.54, .06, 6, 18, Math.PI); f.rotateY(Math.PI / 2); f.scale(1, 1, 1); f.translate(sd * (BW / 2 - .02), .42, z); Tm.push(cellUV(prep(f), TC.plastic)); }
  // dash, steering column, 3-spoke wheel
  const dash = rbox(BW - .1, .26, .34, .1); dash.translate(0, 1.02, -.78); Tm.push(cellUV(prep(dash), TC.plastic));
  const swC = new V3(-.42, 1.62, -.42), col = strutGeo(new V3(-.42, 1.02, -.86), swC, .035); Tm.push(cellUV(prep(col), TC.plastic));
  const tilt = new THREE.Matrix4().makeRotationX(-.62), sw = new THREE.TorusGeometry(.2, .028, 8, 28); sw.applyMatrix4(tilt); sw.translate(swC.x, swC.y, swC.z); Tm.push(cellUV(prep(sw), TC.rubber));
  for (let k = 0; k < 3; k++) { const sp = new THREE.BoxGeometry(.03, .19, .02); sp.translate(0, .095, 0); sp.rotateZ(k * 2.094 + Math.PI); sp.applyMatrix4(tilt); sp.translate(swC.x, swC.y, swC.z); Tm.push(cellUV(prep(sp), TC.darkrim)); }
  const hub = new THREE.CylinderGeometry(.06, .06, .05, 14); hub.rotateX(Math.PI / 2); hub.applyMatrix4(tilt); hub.translate(swC.x, swC.y, swC.z); Tm.push(cellUV(prep(hub), TC.teal));
  // two-tone bench: cushion + backrest with piping, seat base skirt
  const cush = rbox(BW - .16, .2, .82, .09, 3); cush.translate(0, 1.1, .52); Tm.push(cellUV(prep(cush), TC.seat));
  const back = rbox(BW - .16, .62, .16, .08, 3); back.rotateX(-.12); back.translate(0, 1.56, .98); Tm.push(cellUV(prep(back), TC.seat));
  for (const y of [1.21, 1.87]) { const pip = rbox(BW - .14, .03, .05, .015); pip.translate(0, y, y > 1.5 ? 1.02 : .92); Tm.push(cellUV(prep(pip), TC.interior)); }
  for (const sd of [-1, 1]) { const arm = rbox(.06, .05, .55, .02); arm.translate(sd * (BW / 2 - .05), 1.42, .75); Tm.push(cellUV(prep(arm), TC.chrome)); }
  // roof canopy (painted club teal, drip edge) on 4 struts; framed windscreen
  const roof = rbox(W + .12, .08, 2.95, .035, 3); roof.translate(0, 2.66, .22); Tm.push(cellUV(prep(roof), TC.teal));
  const drip = rbox(W + .16, .04, 2.99, .02); drip.translate(0, 2.61, .22); Tm.push(cellUV(prep(drip), TC.plastic));
  for (const sd of [-1, 1]) {
    Tm.push(cellUV(prep(strutGeo(new V3(sd * .84, 1.1, -1.08), new V3(sd * .9, 2.62, -.98), .035)), TC.darkrim));
    Tm.push(cellUV(prep(strutGeo(new V3(sd * .84, 1.0, 1.62), new V3(sd * .9, 2.62, 1.52), .035)), TC.darkrim));
  }
  const wsTilt = Math.atan2(.1, 1.52);
  const ws = rbox(1.66, 1.22, .02, .01); ws.rotateX(wsTilt); ws.translate(0, 1.98, -1.02); G.push(prep(ws));
  for (const y of [1.36, 2.6]) { const fr = rbox(1.74, .04, .04, .015); fr.translate(0, y, y > 2 ? -.97 : -1.07); Tm.push(cellUV(prep(fr), TC.plastic)); }
  // nose: chrome bar, grille slot, inset round headlamps; rear: bumper, tail lamps, rack
  const bar = rbox(BW + .1, .08, .1, .04); bar.translate(0, .44, -1.98); Tm.push(cellUV(prep(bar), TC.chrome));
  const gr = rbox(.9, .1, .04, .03); gr.translate(0, .72, -1.95); Tm.push(cellUV(prep(gr), TC.plastic));
  for (const sd of [-1, 1]) {
    const bez = new THREE.CylinderGeometry(.13, .14, .06, 20); bez.rotateX(Math.PI / 2); bez.translate(sd * .55, .86, -1.88); Tm.push(cellUV(prep(bez), TC.chrome));
    const hl = new THREE.CylinderGeometry(.105, .105, .05, 20); hl.rotateX(Math.PI / 2); hl.translate(sd * .55, .86, -1.9); H.push(prep(hl));
    const tl = rbox(.26, .12, .05, .03); tl.translate(sd * .62, .78, 1.95); Tl.push(prep(tl));
    const tlb = rbox(.3, .16, .03, .02); tlb.translate(sd * .62, .78, 1.935); Tm.push(cellUV(prep(tlb), TC.plastic));
  }
  const rb = rbox(BW + .06, .14, .14, .05); rb.translate(0, .4, 1.96); Tm.push(cellUV(prep(rb), TC.plastic));
  for (const sd of [-1, 1]) Tm.push(cellUV(prep(strutGeo(new V3(sd * .6, 1.0, 1.72), new V3(sd * .6, 1.55, 1.78), .022)), TC.chrome));
  for (const y of [1.3, 1.55]) { const rr = new THREE.CylinderGeometry(.022, .022, 1.2, 8); rr.rotateZ(Math.PI / 2); rr.translate(0, y, 1.78); Tm.push(cellUV(prep(rr), TC.chrome)); }
  const plate = new THREE.BoxGeometry(.5, .16, .02); plate.translate(0, .62, 1.99); Tm.push(cellUV(prep(plate), TC.plate));
  const paint = mergeGeometries(P); tint(paint, new THREE.Color(paintHex));
  const wheels = []; for (const z of [-1.25, 1.25]) for (const sd of [-1, 1]) wheels.push({ x: sd * 1.0, y: .42, z, r: .42, w: .34, side: sd, front: z < 0 });
  return { style: 'cart', paint, glass: mergeGeometries(G), trim: mergeGeometries(Tm), head: mergeGeometries(H), tail: mergeGeometries(Tl), wheels, L: 3.9, W };
}
const VEH = []; // {group, car, meshes, prev, speed, spin, steer, yaw, tailMesh}
let WHEELS = null, FLARES = null, POOLS = null;
function carGroup(car, opt = {}) {
  const M = carMaterials(), g = new THREE.Group(); g.name = 'om-car';
  const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
  add(car.paint, M.paint); add(car.trim, M.trim); add(car.glass, M.glass, false); add(car.head, M.head, false); const tail = add(car.tail, M.tail, false);
  if (opt.wheels) { const wg = WHEEL_GEO; for (const w of car.wheels) { const m = new THREE.Mesh(wg, M.trim); m.position.set(w.x, w.y, w.z); m.scale.set(w.w, w.r, w.r); if (w.side < 0) m.rotation.y = Math.PI; m.castShadow = true; g.add(m); } }
  return { g, tail };
}
let WHEEL_GEO = null;
function wrapVehicle(ctx, group, car) {
  hideLegacy(group); const { g, tail } = carGroup(car); group.add(g);
  VEH.push({ group, car, tail, body: g, prev: group.position.clone(), speed: 0, spin: 0, steer: 0, yaw: group.rotation.y, vPrev: 0, vy: group.rotation.y, vyr: 0, pit: 0, rol: 0, accS: 0 });
}
function buildVehicles(ctx) {
  WHEEL_GEO = wheelGeometry();
  const refs = ctx.refs, r = rngOf(77);
  const PAINT = [0xEDEBE6, 0x3A3D42, 0x1F2A44, 0xC9B48F, 0x8FA58C, 0xE3645A, 0x0E0F11, 0xA9AFB6, 0x7A1C1C, 0xF4F4F2];
  const styles = ['sedan', 'hatch', 'suv', 'taxi', 'van', 'sedan', 'hatch', 'suv', 'sedan'];
  (refs.traffic || []).forEach((g, i) => { const st = styles[i % styles.length]; wrapVehicle(ctx, g, buildCar(st, st === 'taxi' ? 0xF2C230 : st === 'van' ? 0xF4F4F2 : PAINT[(i * 3) % PAINT.length], { sport: i % 3 === 0 })); });
  if (refs.cart) wrapVehicle(ctx, refs.cart, buildCart(0xF4F1EA));
  // instanced wheels for every moving vehicle (1 draw call)
  const nW = VEH.reduce((a, v) => a + v.car.wheels.length, 0);
  WHEELS = new THREE.InstancedMesh(WHEEL_GEO, carMaterials().trim, nW); WHEELS.castShadow = true; WHEELS.receiveShadow = true; WHEELS.frustumCulled = true; WHEELS.name = 'om-wheels'; ctx.scene.add(WHEELS);
  // parked cars: merged by material (static, lights off)
  const parked = refs.parts('parked-cars'); parked.forEach(o => { o.visible = false; });
  const pp = []; for (let rr = 0; rr < 4; rr++) for (let c = 0; c < 8; c++) { if ((rr * 8 + c) % 5 === 3) continue; pp.push([88 + c * 4.2, 50 + rr * 8]); }
  // fix loop 1 (perf P1-5): low-poly cars, 10-sided wheels, two cullable chunks (front rows / back rows + bus), no shadow casting
  const WLO = wheelGeometry(10);
  const chunks = [{ paint: [], glass: [], trim: [] }, { paint: [], glass: [], trim: [] }], mtx = new THREE.Matrix4(), cache = {};
  const PST = ['sedan', 'hatch', 'suv', 'sedan', 'hatch', 'van', 'suv', 'sedan'];
  pp.forEach(([x, z], i) => {
    const buckets = chunks[z < 62 ? 0 : 1];
    const st = pick(r, PST), col = PAINT[Math.floor(r() * PAINT.length)], key = st + col;
    const car = cache[key] || (cache[key] = buildCar(st, col, { lo: true }));
    mtx.makeRotationY(r() < .5 ? 0 : Math.PI).setPosition(x, 0, z + .3);
    buckets.paint.push(car.paint.clone().applyMatrix4(mtx)); buckets.glass.push(car.glass.clone().applyMatrix4(mtx));
    const tr = [car.trim, tint(car.head.clone(), new THREE.Color()), car.tail].map(gg => { const q = gg.clone(); q.deleteAttribute('color'); if (gg === car.head) cellUV(q, TC.lensW); if (gg === car.tail) cellUV(q, TC.lensR); return q.applyMatrix4(mtx); });
    buckets.trim.push(...tr);
    for (const w of car.wheels) { const wm = new THREE.Matrix4().compose(new V3(w.x, w.y, w.z), new Q().setFromEuler(new THREE.Euler(0, w.side < 0 ? Math.PI : 0, 0)), new V3(w.w, w.r, w.r)); buckets.trim.push(WLO.clone().applyMatrix4(mtx.clone().multiply(wm))); }
  });
  const buckets = chunks[1];
  // team bus parked by the lot (decor only, no collider; the legacy scene had none for parked cars either)
  const bus = buildCar('bus', 0x17C3B2, { lo: true }); const bm = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(104, 0, 87);
  buckets.paint.push(bus.paint.clone().applyMatrix4(bm)); buckets.glass.push(bus.glass.clone().applyMatrix4(bm));
  buckets.trim.push(bus.trim.clone().applyMatrix4(bm), cellUV(bus.head.clone(), TC.lensW).applyMatrix4(bm), cellUV(bus.tail.clone(), TC.lensR).applyMatrix4(bm));
  for (const w of bus.wheels) { const wm = new THREE.Matrix4().compose(new V3(w.x, w.y, w.z), new Q().setFromEuler(new THREE.Euler(0, w.side < 0 ? Math.PI : 0, 0)), new V3(w.w, w.r, w.r)); buckets.trim.push(WLO.clone().applyMatrix4(bm.clone().multiply(wm))); }
  const M = carMaterials(), park = new THREE.Group(); park.name = 'om-parked';
  const strip = g => { const q = g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) q.deleteAttribute(k); return q; };
  chunks.forEach(bk => {
    const pm = new THREE.Mesh(mergeGeometries(bk.paint.map(strip)), M.paint), gm = new THREE.Mesh(mergeGeometries(bk.glass.map(g => { g.deleteAttribute('color'); return g; })), M.glass),
      tm = new THREE.Mesh(mergeGeometries(bk.trim.map(g => { if (g.attributes.color) g.deleteAttribute('color'); return g; })), M.trim);
    [pm, gm, tm].forEach(m => { m.castShadow = false; m.receiveShadow = true; m.geometry.computeBoundingSphere(); }); park.add(pm, gm, tm);
  });
  WLO.dispose();
  { // baked-look contact shadows under the parked cars and the bus (one draw, no shadow pass)
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g2 = c.getContext('2d'), gr = g2.createRadialGradient(32, 64, 8, 32, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.55, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 128);
    const at = new THREE.CanvasTexture(c), geos = [];
    pp.forEach(([x, z]) => { const q = new THREE.PlaneGeometry(2.9, 5.6); q.rotateX(-Math.PI / 2); q.translate(x, .07, z + .3); geos.push(q); });
    { const q = new THREE.PlaneGeometry(4.2, 15); q.rotateX(-Math.PI / 2); q.rotateY(Math.PI / 2); q.translate(104, .07, 87); geos.push(q); }
    const sh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: at, transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    sh.userData.noAO = true; sh.renderOrder = 1; sh.name = 'om-parked-shadow'; park.add(sh);
  }
  ctx.scene.add(park);
  // night light flares (1 draw) and headlight pools on the road (1 draw)
  const fc = document.createElement('canvas'); fc.width = fc.height = 64; const fg = fc.getContext('2d'), gr = fg.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); fg.fillStyle = gr; fg.fillRect(0, 0, 64, 64);
  const ft = new THREE.CanvasTexture(fc);
  const nF = VEH.length * 4, fgeo = new THREE.BufferGeometry(); fgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nF * 3), 3)); fgeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nF * 3), 3));
  FLARES = new THREE.Points(fgeo, new THREE.PointsMaterial({ map: ft, size: 1.4, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  FLARES.frustumCulled = false; FLARES.userData.noAO = true; FLARES.visible = false; ctx.scene.add(FLARES);
  const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
  POOLS = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ map: ft, color: 0xffe9c4, transparent: true, opacity: .32, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: true }), VEH.length);
  POOLS.frustumCulled = false; POOLS.userData.noAO = true; POOLS.visible = false; POOLS.renderOrder = 2; ctx.scene.add(POOLS);
}
const _ym = new THREE.Matrix4(), _wm = new THREE.Matrix4(), _lm = new THREE.Matrix4(), _qq = new Q(), _eu = new THREE.Euler(), _pv = new V3(), _sv = new V3();
function updateVehicles(dt, ctx) {
  if (!WHEELS) return; let wi = 0, fi = 0; const night = TOD === 'night' || TOD === 'dusk';
  const fp = FLARES.geometry.attributes.position, fcol = FLARES.geometry.attributes.color;
  const drivenV = ctx.__driven;
  VEH.forEach((v, vi) => {
    const g = v.group; g.updateMatrixWorld();
    const dx = g.position.x - v.prev.x, dz = g.position.z - v.prev.z; v.prev.copy(g.position);
    const fwdX = -Math.sin(g.rotation.y), fwdZ = -Math.cos(g.rotation.y);
    let sp = dt > 0 ? (dx * fwdX + dz * fwdZ) / dt : 0; if (Math.abs(sp) > 60) sp = v.speed;
    const acc = (sp - v.speed) / Math.max(dt, 1e-3); v.speed += (sp - v.speed) * Math.min(1, dt * 10);
    // movie pass: traffic headings snap 90 deg at the loop corners; the body turns through them at a speed-scaled rate
    // (critically damped), and the body pitches on acceleration/braking and rolls in turns (suspension feel). The driven
    // car follows main.js's continuous yaw directly, and is not tilted (the driver rig is parented to the Group)
    const driven = v === drivenV;
    if (driven || dt <= 0 || Math.abs(sp) < .05 && Math.abs(angDiff(g.rotation.y, v.vy)) > 1.4 && v.speed < .5) { v.vy = g.rotation.y; v.vyr = 0; }
    else { const maxR = .35 + Math.abs(v.speed) / 6.5, e = angDiff(g.rotation.y, v.vy), t = THREE.MathUtils.clamp(e * 5, -maxR, maxR); v.vyr += (t - v.vyr) * Math.min(1, dt * 6); v.vy += v.vyr * dt; }
    const yr = dt > 0 ? angDiff(v.vy, v.yaw) / dt : 0; v.yaw = v.vy;
    v.accS += (acc - v.accS) * Math.min(1, dt * 5);
    const pT = driven || CTX.reducedMotion ? 0 : THREE.MathUtils.clamp(v.accS * .004, -.035, .035), rT = driven || CTX.reducedMotion ? 0 : THREE.MathUtils.clamp(yr * v.speed * .004, -.03, .03);
    v.pit += (pT - v.pit) * Math.min(1, dt * 4); v.rol += (rT - v.rol) * Math.min(1, dt * 4);
    const rel = angDiff(v.vy, g.rotation.y); v.body.rotation.set(v.pit, rel, v.rol, 'YXZ'); v.body.updateMatrix();
    _ym.makeRotationY(rel).premultiply(g.matrixWorld);
    v.steer += (THREE.MathUtils.clamp(yr * .35, -.45, .45) - v.steer) * Math.min(1, dt * 8);
    v.spin = (v.spin - v.speed * dt / v.car.wheels[0].r) % (Math.PI * 2);
    const braking = v === drivenV && (acc < -8 && v.speed > 1 || ctx.__brakeKey);
    v.tail.material = braking ? carMaterials().brake : carMaterials().tail;
    for (const w of v.car.wheels) {
      _eu.set(v.spin, (w.front ? v.steer : 0) + (w.side < 0 ? Math.PI : 0), 0, 'YXZ'); if (w.side < 0) _eu.x = -v.spin;
      _lm.compose(_pv.set(w.x, w.y, w.z), _qq.setFromEuler(_eu), _sv.set(w.w, w.r, w.r)); _wm.multiplyMatrices(_ym, _lm);
      if (!g.visible) _wm.makeScale(0, 0, 0); WHEELS.setMatrixAt(wi++, _wm);
    }
    if (night) {
      const S = STYLES[v.car.style] || { headY: .95, tailY: .8, L: 3.7, W: 2.1 }, hz = -(v.car.L / 2) - .1, tz = v.car.L / 2 + .1;
      for (const [x, y, z, c] of [[-.7, S.headY, hz, [1, .95, .85]], [.7, S.headY, hz, [1, .95, .85]], [-.7, S.tailY, tz, [1, .08, .05]], [.7, S.tailY, tz, [1, .08, .05]]]) {
        _pv.set(x * v.car.W / 2.4, y, z).applyMatrix4(_ym); fp.setXYZ(fi, _pv.x, _pv.y, _pv.z); const k = c[1] < .5 ? (v.tail.material === carMaterials().brake ? 1.6 : .7) : 1.4; fcol.setXYZ(fi++, c[0] * k, c[1] * k, c[2] * k);
      }
      _pv.set(0, .06, hz - 5.2).applyMatrix4(_ym); _lm.compose(_pv, _qq.setFromEuler(_eu.set(0, v.vy, 0)), _sv.set(v.car.W * 1.9, 1, 10)); POOLS.setMatrixAt(vi, _lm);
    }
  });
  WHEELS.instanceMatrix.needsUpdate = true; WHEELS.computeBoundingSphere(); // fix loop 1 (perf P3-14): cullable
  FLARES.visible = POOLS.visible = night; if (night) { fp.needsUpdate = fcol.needsUpdate = true; POOLS.instanceMatrix.needsUpdate = true; }
}
function setCarLights(tod) {
  const M = carMaterials(); const n = tod === 'night' ? 1 : tod === 'dusk' ? .7 : 0;
  M.head.emissiveIntensity = n ? 1.5 * n : tod === 'golden' ? .9 : .5; M.tail.emissiveIntensity = n ? 1.2 * n : .35; M.brake.emissiveIntensity = n ? 12 : 7;
}

/* ------------------------------------------------------------------ match: players, referees, event mapping */
const MATCH = { refs: [], ballPrev: null, ballV: new V3(), live: false, cele: 0, side: null };
function makeLook(role, i, r) {
  const k = KIT[role], sex = 'm';
  const B = CARTOON ? cartoonBody(r, role) : null;
  return { sex, skin: Math.floor(r() * (CARTOON ? 8 : 5)), hair: CARTOON ? pick(r, HAIR_M8.filter(h => !h.includes('cap'))) : pick(r, HAIR_STYLES.m), hairColor: pick(r, CARTOON ? HAIRC8.slice(0, 9) : HAIRC.slice(0, 5)), top: k.top, bottom: k.bottom, sock: k.sock, acc: k.acc,
    ...(B ? { hvar: B.hvar, wvar: B.wvar, headK: B.head } : {}),
    num: k.num, number: role === 'referee' ? 0 : i + 1, glove: k.glove, build: 'athletic', cloth: .65,
    rb: RB_OK ? rbPick('kit', r) : null, kit: { top: k.top, bottom: k.bottom, sock: k.sock, num: k.num }, shoe: pick(r, [0x111111, 0xf2f2f2, 0xFFC857, 0xFF5D5D, 0x1B2540]), sleeve: 'short', legs: 'short', height: PERSON_H * PLAYER_SCALE, physical: tierName === 'cinematic' };
}
function buildMatch(ctx) {
  const r = rngOf(2024);
  (ctx.refs.squads || []).forEach((sq, tm) => sq.forEach((p, i) => { const role = p.userData.role; const w = wrapPerson(p, CARTOON ? distinct(rr => makeLook(role, i, rr), 2024 + tm * 997 + i * 37) : makeLook(role, i, r), role); w.rig.isPlayer = true; w.team = tm; w.gk = i === 0; if (w.gk) w.rig.setState('gk_ready'); }));
  // one referee and two assistants (visual only; follow the ball, never touch it)
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group(); g.visible = false; g.name = 'om-referee-' + i; ctx.scene.add(g);
    const w = wrapPerson(g, makeLook('referee', 0, r), 'referee'); w.rig.isPlayer = true; w.refIdx = i; MATCH.refs.push(w);
  }
  // fix loop 2 (visual N3): soft blob contact shadows under players and officials (1 draw). Full strength on Low/Medium
  // (no flood shadow maps there); a faint contact darkening on High+ so feet never float
  const c = document.createElement('canvas'); c.width = c.height = 64; const g2 = c.getContext('2d'), gr = g2.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64);
  const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
  MATCH.blobs = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 32);
  MATCH.blobs.userData.noAO = true; MATCH.blobs.renderOrder = 1; MATCH.blobs.frustumCulled = false; MATCH.blobs.visible = false; MATCH.blobs.name = 'om-player-blobs'; ctx.scene.add(MATCH.blobs);
}
const _bm = new THREE.Matrix4();
function updateBlobs(live) {
  const B = MATCH.blobs; if (!B) return; B.visible = !!live; if (!live) return;
  const lo = tierName === 'low' || tierName === 'medium'; B.material.opacity = lo ? .55 : .28; let n = 0;
  for (const w of PEOPLE) { if ((w.team === undefined && w.refIdx === undefined) || !w.group.visible || n >= 32) continue; const p = w.group.position; _bm.makeScale(lo ? 1.6 : 1.1, 1, lo ? 1.6 : 1.1).setPosition(p.x, .075, p.z); B.setMatrixAt(n++, _bm); }
  B.count = n; B.instanceMatrix.needsUpdate = true;
}
function updateMatch(dt, ctx) {
  const allP = ctx.refs.allP || [], live = allP.length && allP[0].visible, ball = ctx.refs.ball;
  if (live && !MATCH.live) { MATCH.refs.forEach((w, i) => { w.group.position.set(i === 0 ? -4 : i === 1 ? -18 : 18, 0, i === 0 ? 8 : i === 1 ? 24.6 : -24.6); w.prev.copy(w.group.position); }); MATCH.ballPrev = null; }
  MATCH.live = live; MATCH.refs.forEach(w => w.group.visible = !!live); updateBlobs(live);
  if (!live || !ball) return;
  const bp = ball.position;
  // referees
  MATCH.refs.forEach((w, i) => {
    const g = w.group; let tx, tz;
    if (i === 0) { tx = bp.x - 6; tz = bp.z + (bp.z > 0 ? -7 : 7); } else { const sgn = i === 1 ? -1 : 1; tx = THREE.MathUtils.clamp(bp.x, sgn < 0 ? -34 : 0, sgn < 0 ? 0 : 34); tz = i === 1 ? 24.6 : -24.6; }
    const dx = tx - g.position.x, dz = tz - g.position.z, d = Math.hypot(dx, dz), v = Math.min(d * 1.6, i ? 6 : 7);
    if (d > .2) { g.position.x += dx / d * v * dt; g.position.z += dz / d * v * dt; }
    const fx = bp.x - g.position.x, fz = bp.z - g.position.z; g.rotation.y = Math.atan2(-fx, -fz);
  });
  // kicks: ball velocity jumps while a player is touching it -> that player's kick clip
  if (MATCH.ballPrev && dt > 0) {
    const nv = _pv.copy(bp).sub(MATCH.ballPrev).divideScalar(dt);
    if (nv.length() < 60 && nv.distanceTo(MATCH.ballV) > 5 && nv.length() > 6) {
      let best = null, bd = 2.2; for (const w of PEOPLE) { if (w.team === undefined) continue; const d = Math.hypot(w.group.position.x - bp.x, w.group.position.z - bp.z); if (d < bd) { bd = d; best = w; } }
      if (best && best.cool <= 0) { best.rig.play('kick', .6, .08); best.cool = .7; }
    }
    MATCH.ballV.copy(nv);
  }
  MATCH.ballPrev = (MATCH.ballPrev || new V3()).copy(bp);
  // keeper dive when a shot comes at his goal
  for (const w of PEOPLE) if (w.gk) {
    const side = w.team === 0 ? -1 : 1, toward = Math.sign(MATCH.ballV.x) === side && Math.abs(MATCH.ballV.x) > 12, near = Math.abs(bp.x - w.group.position.x) < 9;
    if (toward && near && !w.dive) { w.dive = { t: 0, dir: Math.sign(bp.z - w.group.position.z) || 1 }; w.rig.play('cheer', .9, .06); }
  }
}
function diveUpdate(w, dt) {
  const R = w.rig.root; if (!w.dive) { R.position.set(0, 0, 0); R.rotation.z = 0; return; }
  w.dive.t += dt; const u = w.dive.t / .9, e = Math.sin(Math.min(1, u) * Math.PI);
  R.rotation.z = -w.dive.dir * 1.25 * Math.min(1, u * 2.2) * (u < 1 ? 1 : 0); R.position.x = w.dive.dir * 1.6 * Math.min(1, u * 1.8); R.position.y = .7 * e;
  if (u > 1.4) w.dive = null;
}

/* ------------------------------------------------------------------ staff (static, visual only) */
function buildStaff(ctx) {
  const r = rngOf(31), add = (x, z, ry, look, state) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; g.name = 'om-staff'; ctx.scene.add(g); const w = wrapPerson(g, look, 'staff'); w.rig.setState(state); w.static = true; return w; };
  for (const x of [-38, -29, -20]) add(x + 1.2, 65.4, Math.PI, { ...randLook(r), top: 0x1B2540, bottom: 0x2a2c30, sleeve: 'short', acc: 0x17C3B2, kit: { top: 0x1B2540 } }, x === -29 ? 'Interact' : 'Idle_Talking_Loop');
  for (const sx of [-1, 1]) add(sx * 6.5, 53.5, Math.PI + sx * .3, { ...randLook(r), top: 0xF2C230, hivis: true, bottom: 0x1d1f24, sleeve: 'long', rb: RB_OK ? rbPick('security', r) : null, kit: null }, 'Idle_Loop');
}

/* ------------------------------------------------------------------ spawn API for interiors */
const SPAWNED = [];
function spawn(kind = 'pedestrian', opts = {}) {
  const seed0 = opts.seed ?? (SPAWNED.length * 97 + 13);
  const look = distinct(r => { let look;
  if (KIT[kind]) look = makeLook(kind, (opts.number || 1) - 1, r);
  else if (kind === 'owner') look = OWNER_LOOK();
  else if (kind === 'reporter' || kind === 'press') look = { ...randLook(r, {}, kind), top: CARTOON ? pick(r, TOPS) : 0x3a3d42, bottom: CARTOON ? pick(r, BOTS) : 0x2a2c30, sleeve: 'long', legs: 'long' };
  else if (kind === 'steward') look = { ...randLook(r, {}, kind), top: 0xF2C230, hivis: true, bottom: 0x1d1f24, sleeve: 'long' };
  else if (kind === 'vendor' || kind === 'staff') look = { ...randLook(r, {}, kind), top: 0x1B2540, bottom: 0x2a2c30, acc: 0x17C3B2 };
  else if (kind === 'fan') look = { ...randLook(r, {}, kind), top: pick(r, FAN_TOP) };
  else look = randLook(r, {}, kind);
  if (opts.number != null) look.number = opts.number; if (opts.scale) look.height = PERSON_H * opts.scale;
  // fix loop 1 (visual P1-6): honour sex, outfit {jacket, shirt, pants, skin (hex), hair, hairColor, tie} and clip
  const human = !KIT[kind] && kind !== 'owner';
  if (human && opts.female !== undefined) { const sx = opts.female ? 'f' : 'm'; if (look.sex !== sx) { look.sex = sx; look.hair = pick(r, HAIR_STYLES[sx]); } }
  const of = human ? opts.outfit : null;
  if (of) {
 if (of.jacket != null) { look.top = CARTOON && r() < .55 ? shiftHex(of.jacket, r, .1) : of.jacket; look.suit = true; look.sleeve = 'long'; look.legs = 'long'; look.acc = null; look.hivis = false; }
    if (of.shirt != null) look.shirt = of.shirt; if (of.pants != null) look.bottom = CARTOON && r() < .4 ? pick(r, BOTS) : of.pants;
    if (of.skin != null) { const c = new THREE.Color(of.skin), l = (c.r + c.g + c.b) / 3; look.skin = CARTOON ? THREE.MathUtils.clamp(Math.round((.92 - l) / .75 * 7 + (r() - .5) * 2), 0, 7) : l > .97 ? 0 : l > .55 ? 1 : l > .3 ? 2 : l > .12 ? 3 : 4; }
    if (of.hair && !(CARTOON && r() < .6)) look.hair = of.hair === 'Hair_Beard' ? ['Hair_Buzzed', 'Hair_Beard'] : (look.sex === 'f' && !/Long|Buns|Female/.test(of.hair)) ? ['Hair_Long'] : (look.sex === 'm' && /Long|Buns|Female/.test(of.hair)) ? ['Hair_SimpleParted'] : [of.hair];
    if (of.hairColor != null && !(CARTOON && r() < .4)) look.hairColor = of.hairColor;
    look.tie = of.tie ?? (look.sex === 'f' || r() < .45 ? (look.shirt ?? 0xf4f4f0) : pick(r, [0x1B2540, 0x5b2f2f, 0x17766d, 0x3a3d42, 0x8a6a42]));
    look.shoe = pick(r, [0x1a1a1a, 0x2b1a10, 0x3a2a1e]);
  }
  if (!look.build) look.build = opts.build || (KIT[kind] ? 'athletic' : kind === 'owner' ? 'average' : buildFor(r));
  if (RB_OK && !KIT[kind] && kind !== 'owner') {   // Rocketbox wardrobe per role
    const f = look.sex === 'f', set = /^(reporter|press|guest|vip|suit|business)$/.test(kind) || (of && of.jacket != null) ? (f ? 'bizF' : 'bizM') : kind === 'steward' ? 'security'
      : /^(physio|medical|doctor)$/.test(kind) ? 'medical' : (f ? 'pedF' : 'pedM');
    look.rb = rbPick(set, r) || look.rb; look.kit = kind === 'vendor' || kind === 'staff' ? { top: 0x1B2540 } : kind === 'fan' ? { top: look.top } : null;
  }
  return look; }, seed0 * 13 + 5);
  const g = new THREE.Group(); g.name = 'om-spawn-' + kind; const rig = new Rig(look); g.add(rig.root);
  g.userData.forward = -1;   // spawned people face local -z (the rig root is turned by PI); seat with that in mind
  const pose = { idle: 'Idle_Loop', talk: 'Idle_Talking_Loop', sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop', type: 'Sitting_Talking_Loop', cheer: 'cheer', clap: 'clap', dejected: 'dejected', drive: 'Driving_Loop', serve: 'Interact', ready: 'gk_ready' }[opts.pose || 'idle'] || opts.pose;
  const clip = opts.clip && rig.T.clips[opts.clip] ? opts.clip : pose;
  rig.setState(clip); rig.speed = opts.speed || 0; rig.snapPose(); SPAWNED.push({ g, rig, age: 0 }); g.userData.rig = rig;
  g.userData.setPose = p => rig.setState(p); g.userData.setSpeed = s => { rig.speed = s; };
  return g;
}

/** release a spawned person (or anything that contains one): stops updates, frees bone textures and materials */
function release(obj) {
  if (!obj) return;
  for (let i = SPAWNED.length - 1; i >= 0; i--) {
    const s = SPAWNED[i]; let hit = false;
    for (let p = s.g; p; p = p.parent) if (p === obj) { hit = true; break; }
    if (!hit) for (let p = obj; p; p = p.parent) if (p === s.g) { hit = true; break; }
    if (!hit) continue;
    if (s.g.parent) s.g.parent.remove(s.g); s.rig.dispose(); SPAWNED.splice(i, 1);
  }
}
const attached = g => { let p = g; while (p.parent) p = p.parent; return !!p.isScene; };

/* ------------------------------------------------------------------ owner (the player avatar) */
const OWNER_LOOK = () => ({ sex: 'm', skin: 1, hair: ['Hair_SimpleParted'], hairColor: 0x2a1c12, top: 0x1d2741, bottom: 0x1d2741, suit: true, shirt: 0xf3f1ec, tie: 0xE0524C, build: 'average',
  shoe: 0x2b1a10, sleeve: 'long', legs: 'long', physical: true, rb: rbHas(RB_SETS.owner[0]) ? RB_SETS.owner[0] : null, hero: true, headK: 1.08, skin: CARTOON ? 2 : 1 });
let OWNER = null;
const _hq = new Q(), _hv = new V3();
const _hv2 = new THREE.Vector3();
function ownerHeadLook(dt, ctx) {
  if (!OWNER || !OWNER.group.visible) return; const w = OWNER, rig = w.rig, head = rig.root.getObjectByName('Head'), neck = rig.root.getObjectByName('neck_01'); if (!head) return;
  // look along the camera's view direction when the body is mostly still, clamped to +-50 degrees
  const cd = ctx.camera.getWorldDirection(_hv); const camYaw = Math.atan2(-cd.x, -cd.z);
  let rel = angDiff(camYaw, w.yaw);
  // fix loop 2 (visual P2-1): a camera in front of the owner (press close-ups, photo mode) gets eye contact within ~10 deg
  // of the lens instead of a 50-degree profile turn along the view direction
  if (Math.abs(rel) > 1.9) { const gp = w.group.getWorldPosition(_hv2), cp = ctx.camera.position, toCam = Math.atan2(-(cp.x - gp.x), -(cp.z - gp.z)); rel = angDiff(toCam, w.yaw) * .85; }
  rel = THREE.MathUtils.clamp(rel, -.9, .9);
  const want = (Math.abs(rel) > .1 ? rel : 0) * (1 - THREE.MathUtils.smoothstep(w.rig.speed, 2, 9) * .6);
  w.headLook = (w.headLook || 0) + (want - (w.headLook || 0)) * Math.min(1, dt * 4); if (!isFinite(w.headLook)) w.headLook = 0;
  rig.root.updateMatrixWorld(true);
  for (const [b, f] of [[neck, .4], [head, .6]]) if (b) rotBone(rig.root, b, new V3(0, 1, 0), w.headLook * f);
}

/* ------------------------------------------------------------------ owner sitting (main.js SIT: playerSit / playerStand / playerStood) */
const _sp = new V3();
function sitPelvis(t) {   // pelvis position of the sitting pose relative to the unscaled rig root (cached per template)
  if (t._sitPel) return t._sitPel;
  const rig = SkeletonUtils.clone(t.scene), mx = new THREE.AnimationMixer(rig), c = t.clips.Sitting_Idle_Loop; if (!c) return null;
  const a = mx.clipAction(c); a.play(); mx.update(0); rig.updateMatrixWorld(true);
  const pel = rig.getObjectByName('pelvis'); t._sitPel = pel.getWorldPosition(new V3()); a.stop(); mx.uncacheRoot(rig); return t._sitPel;
}
function ownerSit(seat) {
  if (!OWNER || !seat) return; const rig = OWNER.rig, p = sitPelvis(rig.T); if (!p) return;
  const s = rig.scale, gy = OWNER.group.position.y, clear = .12;    // pelvis joint ~9 cm above the cushion
  rig.sitOff = new V3(s * p.x, (seat.y ?? gy + .6) - gy + clear - s * p.y, s * p.z); rig.sitW = rig.sitW || 0; rig.sitTgt = 1; rig.sitRate = 1 / 1.0;
  rig.setState('Sitting_Idle_Loop'); rig.play('Sitting_Enter', 1.05, .2, true);
  // a stand seat: hide the crowd figure that occupies it
  if (CROWD.pos && /^stand/.test(seat.id || '')) { rig.crowdHid = []; CROWD.pos.forEach((q, i) => { if (Math.hypot(q.x - seat.x, q.z - seat.z) < 1 && Math.abs(q.y + .45 - seat.y) < 1.2 && !CROWD.hidden[i]) { CROWD.hidden[i] = 1; rig.crowdHid.push(i); } }); CROWD.dirty = true; }
}
function ownerStand(instant) {
  if (!OWNER) return; const rig = OWNER.rig; rig.setState(null); rig.sitTgt = 0; rig.sitRate = 1 / .9;
  if (instant) { rig.over = null; rig.sitW = 0; rig.sitOff = null; rig.root.position.set(0, 0, 0); } else rig.play('Sitting_Exit', .95, .15, true);
}
function ownerSitUpdate(dt) {
  if (!OWNER) return; const rig = OWNER.rig; if (!rig.sitOff) return;
  rig.sitW += Math.sign(rig.sitTgt - rig.sitW) * Math.min(Math.abs(rig.sitTgt - rig.sitW), dt * rig.sitRate);
  const k = THREE.MathUtils.smoothstep(rig.sitW, 0, 1); rig.root.position.copy(rig.sitOff).multiplyScalar(k);
}

/* ------------------------------------------------------------------ owner driving (user request 2026-12-16: the driver stays visible)
 main.js still hides the player group while driving and owns all driving / exit logic; on vehicleEnter the owner's rig root is
 re-parented to the vehicle group at a per-style driver-seat offset (left side, on the cushion, facing forward), holds
 Sitting_Idle_Loop at speed 0 (no walk cycles from the vehicle's motion) and reaches for the wheel with a 2-bone arm IK.
 vehicleExit puts the rig back under the player group (main.js has already placed the player at its usual exit spot). */
function driverSeat(car) {
  if (car.style === 'cart') return { seat: new V3(-.42, 1.2, .45), wheel: new V3(-.42, 1.6, -.42), wr: .2 };
  const S = STYLES[car.style] || STYLES.sedan, hw = car.W / 2, gz0 = S.green[0][0];
  return { seat: new V3(-hw * .42, Math.min(S.belt - .45, S.roof - 1.33), gz0 + 1.28), wheel: new V3(-hw * .42, S.belt + .18, gz0 + .95), wr: .17 };
}
const _ik = { s: new V3(), e: new V3(), h: new V3(), t: new V3(), u: new V3(), n: new V3(), pole: new V3(), m: new THREE.Matrix4() };
function armIK(root, up, lo, hand, T, pole) {
  const S = up.getWorldPosition(_ik.s), E = lo.getWorldPosition(_ik.e), H = hand.getWorldPosition(_ik.h);
  const a = S.distanceTo(E), b = E.distanceTo(H); let d = S.distanceTo(T); if (a < 1e-4 || b < 1e-4) return;
  d = THREE.MathUtils.clamp(d, Math.abs(a - b) + 1e-3, (a + b) * .995);
  const u = _ik.u.copy(T).sub(S).normalize(), n = _ik.n.copy(pole).addScaledVector(u, -pole.dot(u)).normalize();
  const ca = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  const Ep = new V3().copy(S).addScaledVector(u, a * ca).addScaledVector(n, a * sa);
  aimBone(root, up, lo, Ep.clone().sub(S)); aimBone(root, lo, hand, new V3().copy(T).sub(lo.getWorldPosition(new V3())));
}
function ownerDriveEnter(v) {
  if (!OWNER || !v) return; const rig = OWNER.rig, w = OWNER, p = sitPelvis(rig.T); if (!p) return;
  ownerStand(true); const ds = driverSeat(v.car), sc = rig.scale;
  w.drv = { v, ds, off: new V3(ds.seat.x + sc * p.x, ds.seat.y + .1 - sc * p.y, ds.seat.z + sc * p.z) };
  v.group.add(rig.root); rig.root.position.copy(w.drv.off); rig.root.rotation.set(0, Math.PI, 0);
  rig.setState('Sitting_Idle_Loop'); rig.speed = 0; w.speedS = 0; w.headLook = 0;
}
function ownerDriveExit() {
  if (!OWNER || !OWNER.drv) return; const w = OWNER, rig = w.rig; w.drv = null;
  w.group.add(rig.root); rig.root.position.set(0, 0, 0); rig.setState(null); rig.over = null; rig.speed = 0; w.speedS = 0;
  w.prev.copy(w.group.position); w.yaw = w.group.rotation.y; rig.root.rotation.y = Math.PI;
}
const _dv = new V3(), _gp = [new V3(), new V3()];
function ownerDriveUpdate(dt, ctx) {
  const w = OWNER, rig = w.rig, dr = w.drv, g = dr.v.group;
  rig.speed = 0; w.speedS = 0; rig.root.position.copy(dr.off); rig.root.rotation.set(0, Math.PI, 0);
  const d = g.getWorldPosition(_dv).distanceTo(ctx.camera.position); rig.root.visible = d < tier.cull; if (!rig.root.visible) return;
  rig.setLOD(d); rig.update(dt, d);
  if (d > 30) return;                       // hands on the wheel (2-bone IK toward two grips on the rim)
  g.updateMatrixWorld(true); rig.root.updateMatrixWorld(true);
  const B = n => rig.root.getObjectByName(n), ds = dr.ds;
  const pel = B('pelvis'); if (!pel) return; const pw = pel.getWorldPosition(new V3()), lx = new V3(1, 0, 0).transformDirection(g.matrixWorld);
  for (const sfx of ['_l', '_r']) {
    const up = B('upperarm' + sfx), lo = B('lowerarm' + sfx), hand = B('hand' + sfx); if (!up || !lo || !hand) continue;
    const side = Math.sign(hand.getWorldPosition(new V3()).sub(pw).dot(lx)) || (sfx === '_l' ? -1 : 1);
    const T = g.localToWorld(new V3(ds.wheel.x + side * ds.wr * .85, ds.wheel.y - ds.wr * .15, ds.wheel.z));
    const pole = new V3(side * .6, -1, .3).transformDirection(g.matrixWorld);
    armIK(rig.root, up, lo, hand, T, pole);
  }
}

/* ------------------------------------------------------------------ module */
const stats = { rigs: 0, tris: {}, calls: {} };
export default {
  name: 'characters',
  crowd: { excite(level = 1, seconds = 3, side = 'home') { CROWD.pulses.push({ kind: 'exc', lv: level, t: seconds, side }); }, groan(level = 1, seconds = 2.5, side = 'home') { CROWD.pulses.push({ kind: 'groan', lv: level, t: seconds, side }); }, get level() { return CROWD.exc; } },
  spawn, release, despawn: release, stats, RIGS, CROWD, VEH, SkeletonUtils, get __Tm() { return T.m; }, RBT, setOwnerMotion, style: STYLE, get PEOPLE() { return PEOPLE; },
  async init(ctx) {
    CTX = ctx; tierName = ctx.quality(); tier = TIERS[tierName] || TIERS.high; TOD = ctx.engine.tod || 'golden';
    const A = ctx.assets, t0 = performance.now();
    const ag = await A.gltf('animations/UAL1_Standard.glb'); if (!ag) throw new Error('animations missing');
    ANIM_PELVIS = ag.scene.getObjectByName('pelvis').position.z;
    // Rocketbox avatars (all people seen up close); the Quaternius male stays loaded as the retargeting source (its clips +
    // synthesized clips), and the full Quaternius set is only built as a fallback if a Rocketbox file is missing
    const rbNames = CARTOON ? [] : [...new Set(Object.values(RB_SETS).flat())];   // movie pass: cartoon people skip the Rocketbox load
    const rbT = await Promise.all(rbNames.map(n => rbLoad(n).catch(e => { console.warn('[characters] rocketbox', n, e); return null; })));
    for (const t of rbT) if (t) { await rbLods(t); RBT[t.name] = t; }
    RB_OK = Object.keys(RBT).length > 0; const rbAll = rbNames.length > 0 && rbT.every(Boolean); stats.rocketbox = Object.keys(RBT).length; stats.style = STYLE;
    if (!rbAll) {
      const hairNames = ['Hair_SimpleParted', 'Hair_Buzzed', 'Hair_Beard', 'Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'];
      const hg = await Promise.all(hairNames.map(n => A.gltf(`characters/${n}.glb`))); hairNames.forEach((n, i) => { if (hg[i]) HAIRG[n] = hg[i]; });
      for (const g of hg) if (g) { let src = null; g.scene.traverse(o => { if (o.isSkinnedMesh && !src) src = o; }); if (src && src.geometry.index) HAIRLOD.set(src.geometry, await buildLods(src.geometry, [.35, .12])); }
    }
    T.m = await loadTemplate(A, 'm', ag.animations, rbAll); if (!rbAll) T.f = await loadTemplate(A, 'f', ag.animations); else T.f = T.m;
    const r = rngOf(7);
    for (const p of ctx.refs.PEOPLE || []) {
      const role = p.userData.role;
      if (role === 'player') { OWNER = wrapPerson(p, OWNER_LOOK(), 'player'); OWNER.player = true; }
      else if (role === 'fan') wrapPerson(p, CARTOON ? distinct(rr => randLook(rr, {}, 'pedestrian'), 7000 + (p.id || 0) * 31) : randLook(r), 'fan');
    }
    buildMatch(ctx); buildStaff(ctx);
    try { buildCrowd(ctx); } catch (e) { console.warn('[characters] crowd', e); }
    try { buildVehicles(ctx); } catch (e) { console.warn('[characters] vehicles', e); }
    setCarLights(TOD);
    ctx.bus.on('playerJump', () => { if (OWNER) OWNER.rig.play('Jump_Loop', .62, .06); });
    ctx.bus.on('playerLand', () => { if (OWNER) OWNER.rig.play('Jump_Land', .3, .05); });
    ctx.bus.on('playerSit', d => ownerSit(d && d.seat)); ctx.bus.on('playerStand', d => ownerStand(d && d.instant));
    ctx.bus.on('playerStood', () => { if (OWNER) { const r = OWNER.rig; r.sitOff = null; r.sitW = 0; r.root.position.set(0, 0, 0); if (r.crowdHid) { r.crowdHid.forEach(i => CROWD.hidden[i] = 0); r.crowdHid = null; CROWD.dirty = true; } } });
    ctx.bus.on('vehicleEnter', d => { ctx.__driven = VEH.find(v => v.group === d.vehicle) || null; if (ctx.__driven) ownerDriveEnter(ctx.__driven); });
    ctx.bus.on('vehicleExit', () => { ctx.__driven = null; ownerDriveExit(); });
    addEventListener('keydown', e => { if (e.code === 'KeyS' || e.code === 'ArrowDown') ctx.__brakeKey = true; });
    addEventListener('keyup', e => { if (e.code === 'KeyS' || e.code === 'ArrowDown') ctx.__brakeKey = false; });
    stats.initMs = Math.round(performance.now() - t0); stats.rigs = RIGS.length;
  },
  update(dt, t, ctx) {
    const cp = ctx.camera.position; let fr = (this._f = (this._f || 0) + 1);
    OWNER_POS = OWNER && OWNER.group.visible ? OWNER.group.position : (ctx.__driven ? ctx.__driven.group.position : null); avoid(dt);
    for (const w of PEOPLE) {
      const g = w.group; w.cool -= dt;
      if (w === OWNER && w.drv) { if (!w.drv.v.group.parent) ownerDriveExit(); else { ownerDriveUpdate(dt, ctx); continue; } }
      if (!g.visible || (g.parent && !g.parent.visible)) { w.prev.copy(g.position); continue; }
      follow(w, dt, cp);   // movie pass: visual follower (eased start/stop, rate-limited turns, lean, avoidance); game Group untouched
      const d = Math.hypot(g.position.x - cp.x, g.position.z - cp.z);
      w.rig.root.visible = d < tier.cull; if (!w.rig.root.visible) continue;
      w.rig.setLOD(d);
      const every = d > tier.lod2 ? tier.far + 1 : d > tier.lod1 ? Math.max(1, tier.far) : 1;
      w.rig.acc += dt; if (!w.player && (fr + PEOPLE.indexOf(w)) % every) continue;
      w.rig.update(w.rig.acc, d); w.rig.acc = 0;
      if (w.gk) diveUpdate(w, dt);
      else if (!w.player && d < tier.lod1) npcHead(w.rig, dt, w.f ? w.f.sp : 0);
    }
    ownerSitUpdate(dt); ownerHeadLook(dt, ctx);
    for (let i = SPAWNED.length - 1; i >= 0; i--) { const s = SPAWNED[i]; if (!attached(s.g)) { if ((s.age += dt) > 2) { s.rig.dispose(); SPAWNED.splice(i, 1); } continue; } s.age = 0; s.rig.update(dt); const sd = cp.distanceTo(s.g.getWorldPosition(_pv)); s.rig.setLOD(sd); if (sd < tier.lod1 && s.g.visible) npcHead(s.rig, dt, s.rig.speed); }
    try { updateMatch(dt, ctx); } catch (e) { console.warn('[characters] match', e); }
    updateCrowd(dt, t, ctx); updateVehicles(dt, ctx);
  },
  onEvent(type, d, ctx) {
    if (type === 'kickoff') { this.crowd.excite(.85, 2.5, 'home'); this.crowd.excite(.85, 2.5, 'away'); }
    if (type === 'goal') {
      const scorer = d.tm, side = scorer === 0 ? 'home' : 'away', other = scorer === 0 ? 'away' : 'home';
      this.crowd.excite(1, 5.5, side); this.crowd.groan(.95, 3.5, other);
      for (const w of PEOPLE) if (w.team !== undefined) { if (w.team === scorer) { w.rig.celebrateRun = true; w.rig.play('cheer', 2.2, .2); setTimeout(() => { w.rig.celebrateRun = false; }, 2600); } else w.rig.play('dejected', 2.4, .3); }
    }
    if (type === 'fulltime') {
      const [a, b] = d.score || [0, 0];
      for (const w of PEOPLE) if (w.team !== undefined) { const won = (w.team === 0 ? a > b : b > a); w.rig.play(a === b ? 'clap' : won ? 'cheer' : 'dejected', 2.6, .3); }
      if (a > b) this.crowd.excite(1, 4, 'home'); else if (b > a) { this.crowd.excite(1, 4, 'away'); this.crowd.groan(.8, 3, 'home'); } else this.crowd.excite(.5, 3, 'home');
    }
    if (type === 'matchEnd') { for (const w of PEOPLE) { w.rig.over = null; w.dive = null; } }
  },
  setQuality(q, ctx) {
    tierName = q; tier = TIERS[q] || TIERS.high; CROWD.dirty = true;
    if (WHEELS) WHEELS.castShadow = q !== 'low'; // fix loop 2 (perf P2-4): no wheel casting on Low
    for (const w of PEOPLE) w.rig.lod = -1;
  },
  setTimeOfDay(tod, ctx) { TOD = tod; setCarLights(tod); },
};
