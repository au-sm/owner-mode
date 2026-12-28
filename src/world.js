// world.js  (owner: game-environment-artist)
// Photoreal "Harbour Light" district per design/brief.md section 12. Visual only: legacy objects are hidden with
// layers.disable(0) (so they leave the camera, shadow and raycast passes) and rebuilt as merged / instanced geometry.
// Colliders, AREAS, S, labels, markers, doors and every gameplay position are untouched (read from ctx.refs).
// Notes, budgets and hooks: design/environment-notes.md
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as SL from './stadium-layout.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toonify } from './interiors/_toon.js';   // movie pass 2026-12-28: painted animated-film set look (brief section 13)
import { DOORS } from './interiors/index.js';     // door positions only (read, never changed)
import * as TR from './interiors/_trees.js';      // interiors + trees pass 2026-12-28: cartoon trees, shrubs, street furniture built in code

let T = null, C = null, A = null;
const U = { uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uWind: { value: 1 } };
const S = { lods: [], lodT: 0, lodCam: null, upper: [], upperLegacy: [], roofG: null, facG: null, spots: [], cones: [], night: 0,
  floods: false, tier: 'high', mats: {}, glow: null, legacyAd: null, tod: 'golden', ready: false, seats: null, flags: {} };
const ATTRS = ['position', 'normal', 'uv', 'color', 'aFac'];

/* ---------------- small helpers ---------------- */
function rngf(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const M4 = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), new T.Vector3(sx, sy, sz));
function prep(g) {
  const q = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(q.attributes)) if (!ATTRS.includes(k)) q.deleteAttribute(k);
  q.morphAttributes = {}; const n = q.attributes.position.count;
  if (!q.attributes.normal) q.computeVertexNormals();
  if (!q.attributes.uv) q.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2));
  if (!q.attributes.color) q.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  if (!q.attributes.aFac) q.setAttribute('aFac', new T.BufferAttribute(new Float32Array(n * 4), 4));
  q.clearGroups(); return q;
}
class Batch {
  constructor() { this.l = []; }
  add(g, m, col, fac) {
    const q = prep(g); if (m) q.applyMatrix4(m);
    if (col !== undefined && col !== null) { const c = col.isColor ? col : new T.Color(col), a = q.attributes.color; for (let i = 0; i < a.count; i++) a.setXYZ(i, c.r, c.g, c.b); }
    if (fac) { const a = q.attributes.aFac; for (let i = 0; i < a.count; i++) a.setXYZW(i, fac[0], fac[1], fac[2], fac[3]); }
    this.l.push(q); return q;
  }
  box(w, h, d, x, y, z, ry = 0, col, fac) { return this.add(new T.BoxGeometry(w, h, d), M4(x, y, z, ry), col, fac); }
  // movie pass: bevelled / rounded box (cartoon shape language: no razor edges on hero architecture)
  rbox(w, h, d, r, x, y, z, ry = 0, col, seg = 2) { const rr = Math.max(.005, Math.min(r, w / 2 - .002, h / 2 - .002, d / 2 - .002)); return this.add(new RoundedBoxGeometry(w, h, d, seg, rr), M4(x, y, z, ry), col); }
  mesh(mat, { cast = true, recv = true, name = '' } = {}) {
    if (!this.l.length) return null;
    const g = mergeGeometries(this.l, false); this.l = []; g.computeBoundingSphere();
    const m = new T.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = recv; m.name = 'world-' + name; m.userData.part = 'world'; return m;
  }
}
function hide(o) { if (o) o.traverse(x => x.layers.disable(0)); }
// chain a shader patch onto a material (keeps the assets.worldMaterial patch)
function patch(m, key, f) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { if (prev) prev.call(m, sh, r); f(sh); };
  const pk = m.customProgramCacheKey.bind(m); m.customProgramCacheKey = () => pk() + '|' + key; m.needsUpdate = true; return m;
}
function inj(sh, st, anchor, code, before) {
  const k = st === 'v' ? 'vertexShader' : 'fragmentShader', a = `#include <${anchor}>`;
  if (!sh[k].includes(a)) { console.warn('[world] missing chunk', anchor); return; }
  sh[k] = sh[k].replace(a, before ? code + '\n' + a : a + '\n' + code);
}
const GLSL_N = `
float wh1(float n){return fract(sin(n)*43758.5453);}
float wh2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float wn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(wh2(i),wh2(i+vec2(1,0)),f.x),mix(wh2(i+vec2(0,1)),wh2(i+vec2(1,1)),f.x),f.y);}
float wfbm(vec2 p){return wn(p)*.55+wn(p*2.07+3.1)*.3+wn(p*4.3+7.7)*.15;}`;
function useU(sh, names) { names.forEach(n => sh.uniforms[n] = U[n]); }
function canvas(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; }
function ctex(c, srgb = true, rep) { const t = new T.CanvasTexture(c); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = 8; if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; } return t; }
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);

/* ---------------- materials ---------------- */
function vertFac(sh) {
  inj(sh, 'v', 'common', 'attribute vec4 aFac; varying vec4 vFac; varying vec2 vFacUv;');
  inj(sh, 'v', 'begin_vertex', 'vFac = aFac; vFacUv = uv;');
  inj(sh, 'f', 'common', 'varying vec4 vFac; varying vec2 vFacUv;');
}
function wetPatch(sh, amount, rMin = .06) {
  // wet-night look: darker albedo, mirror-like puddles (reflect the HDRI / lit sky through the env map)
  inj(sh, 'f', 'map_fragment', `float rWet = uWet * ${amount.toFixed(2)} * (.35 + .65 * smoothstep(.42,.68,wfbm(vWPosM.xz*.07)));
  diffuseColor.rgb *= 1. - .45 * rWet;`);
  inj(sh, 'f', 'roughnessmap_fragment', `roughnessFactor = mix(roughnessFactor, ${rMin.toFixed(2)}, rWet);`);
}
function makeMaterials() {
  const M = S.mats, P = (n, o) => A.pbr(n, o);
  const ground = (name, key, o, extra) => { const m = P(name, o); return patch(m, key, sh => { useU(sh, ['uWet', 'uTime', 'uNight']); inj(sh, 'f', 'common', 'uniform float uWet,uTime,uNight;' + GLSL_N); extra && extra(sh); }); };
  M.road = ground('Road012A', 'road', { color: 0x3b3d42, roughness: 1, worldUV: 7, macro: { scale: 38, strength: .25 } }, sh => {
    inj(sh, 'f', 'map_fragment', `{ vec2 p=vWPosM.xz, ap=abs(p); float paint=0.;
      float onEW=step(ap.x,124.)*step(124.,ap.y)*step(ap.y,136.), onNS=step(ap.y,124.)*step(124.,ap.x)*step(ap.x,136.);
      float dEW=abs(ap.y-130.), dNS=abs(ap.x-130.);
      float cwEW=step(abs(p.x),3.2)+step(abs(abs(p.x)-70.),3.2), cwNS=step(abs(p.y),3.2)+step(abs(abs(p.y)-70.),3.2);
      paint+=onEW*(1.-cwEW)*(step(dEW,.09)*step(.5,fract(p.x/6.))+step(abs(dEW-5.35),.08));
      paint+=onNS*(1.-cwNS)*(step(dNS,.09)*step(.5,fract(p.y/6.))+step(abs(dNS-5.35),.08));
      paint+=onEW*cwEW*step(dEW,5.)*step(.5,fract(p.x*1.25));
      paint+=onNS*cwNS*step(dNS,5.)*step(.5,fract(p.y*1.25));
      float bEW=step(abs(ap.y-191.),5.)*step(ap.x,186.), bNS=step(abs(ap.x-191.),5.)*step(ap.y,186.);
      paint+=bEW*step(abs(ap.y-191.),.08)*step(.5,fract(p.x/6.))+bNS*step(abs(ap.x-191.),.08)*step(.5,fract(p.y/6.));
      float inLot=step(84.5,p.x)*step(p.x,119.5)*step(46.5,p.y)*step(p.y,77.5);
      float lx=fract((p.x-85.9)/4.2), rz=fract((p.y-47.4)/8.);
      paint+=inLot*step(min(lx,1.-lx)*4.2,.07)*step(rz,.62);
      paint=clamp(paint,0.,1.)*(.55+.45*smoothstep(.25,.6,wfbm(p*.9)));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.77,.72),paint);
      // fix loop 2: concrete gutter strip at both kerbs, manhole covers in the lane centres, tyre polish in the wheel paths
      float dE=min(abs(max(ap.x,ap.y)-124.),abs(max(ap.x,ap.y)-136.)); float gut=(1.-step(.55,dE))*(onEW+onNS);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.46,.45,.43)*(.9+.2*wn(p*4.)),gut*.85);
      float lc=onEW*abs(dEW-2.7)+onNS*abs(dNS-2.7); float ax=onEW*p.x+onNS*p.y; float mh=length(vec2(fract(ax/37.)*37.-18.5,lc));
      float cov=(1.-smoothstep(.78,.82,mh))*(onEW+onNS); float rim=cov*(1.-smoothstep(.0,.06,abs(mh-.78)));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.16,.17)*(.8+.4*step(.5,fract(mh*9.))),cov); diffuseColor.rgb*=1.-.5*rim;
      float wp=(onEW*(1.-cwEW)*(2.-smoothstep(.2,.6,abs(dEW-1.4))-smoothstep(.2,.6,abs(dEW-4.0)))+onNS*(1.-cwNS)*(2.-smoothstep(.2,.6,abs(dNS-1.4))-smoothstep(.2,.6,abs(dNS-4.0))));
      diffuseColor.rgb*=1.-.08*wp; rTyre=wp; rCov=cov; }`);
    inj(sh, 'f', 'common', 'float rTyre; float rCov;');
    inj(sh, 'f', 'roughnessmap_fragment', 'roughnessFactor = mix(roughnessFactor, .55, rTyre*.5); roughnessFactor = mix(roughnessFactor, .35, rCov);');
    wetPatch(sh, 1);
  });
  M.sidewalk = ground('Concrete034', 'sidewalk', { color: 0xb9b4aa, roughness: 1, worldUV: 3, macro: { scale: 25, strength: .2 } }, sh => {
    inj(sh, 'f', 'map_fragment', `{ vec2 c=vWPosM.xz/1.6, g=fract(c); float e=min(min(g.x,1.-g.x),min(g.y,1.-g.y)); float j=1.-smoothstep(.006,.02,e);
      float h=wh2(floor(c)); diffuseColor.rgb*=(.88+.2*h)*(1.-.4*j)*(1.-.12*(1.-smoothstep(.0,.08,e)));
      diffuseColor.rgb*=1.-smoothstep(.55,.85,wfbm(vWPosM.xz*.08))*.2; diffuseColor.rgb*=vec3(1.,.97,.92); }`);   // fix loop 2: slab tints, worn edges, grime
    wetPatch(sh, .7);
  });
  // fix loop 2 (orchestrator: plaza read flat): three paving types by ring (hex pavers, large granite slabs in running bond,
  // basalt setts on the bands/spokes), per-slab tint, open joints, edge grime, damp patches with low roughness, gum spots
  M.plaza = ground('PavingStones130', 'plaza', { color: 0xd9c9ae, roughness: 1, worldUV: 2.4, normalScale: 1.4, macro: { scale: 22, strength: .26 } }, sh => {
    inj(sh, 'f', 'common', 'float pDamp; float pJoint;');
    inj(sh, 'f', 'map_fragment', `{ vec2 p=vWPosM.xz; float r=length(p/vec2(1.,.92)); float an=atan(p.y,p.x);
      float rb=step(abs(mod(r,18.)-9.),.75)*step(52.,r); float spk=step(abs(fract(an/6.2832*36.)-.5)*r*6.2832/36.,.6)*step(56.,r);
      float band=max(rb,spk); float ring=floor(r/18.); float slabs=(1.-band)*step(.5,mod(ring,2.));
      // granite slabs, running bond in polar courses (1.2 x 2.4 u)
      float cr=r/1.2, ci=floor(cr), sl=(an*max(r,1.)+mod(ci,2.)*1.2)/2.4, si=floor(sl); vec2 f=vec2(fract(cr),fract(sl));
      float jS=1.-smoothstep(.018,.035,min(min(f.x,1.-f.x)*1.2,min(f.y,1.-f.y)*2.4)); float hS=wh2(vec2(ci,si));
      vec3 gran=vec3(.80,.78,.74)*(.86+.22*hS)*(1.-.45*jS)*(.92+.16*wn(p*3.1+hS*17.));
      // basalt setts on bands and spokes (.45 u squares)
      vec2 q=p/.45; vec2 fq=fract(q); float jB=1.-smoothstep(.04,.09,min(min(fq.x,1.-fq.x),min(fq.y,1.-fq.y))); float hB=wh2(floor(q));
      vec3 bas=vec3(.36,.36,.37)*(.8+.35*hB)*(1.-.5*jB);
      vec3 base=diffuseColor.rgb*(.9+.2*wh2(floor(p*2.3)));
      diffuseColor.rgb=mix(mix(base,gran,slabs),bas,band); pJoint=mix(mix(0.,jS,slabs),jB,band);
      // grime: low-frequency dirt, darker toward the lawn edge and the gates, gum spots
      float dirt=smoothstep(.45,.85,wfbm(p*.045))*.22+smoothstep(96.,111.,r)*.18; diffuseColor.rgb*=1.-dirt;
      float gum=step(.985,wh2(floor(p*6.)))*step(.6,wn(p*.3)); diffuseColor.rgb*=1.-.45*gum;
      // damp patches (always a little, more at night through uWet)
      pDamp=smoothstep(.62,.74,wfbm(p*.06+vec2(3.7,1.3)))*(1.-band*.5); diffuseColor.rgb*=1.-.28*pDamp; }`);
    // movie pass: an inlaid stone compass medallion on the main gate approach (terracotta field, cream 8-point star,
    // teal ring, gold centre) and a cream border band along the lawn edge
    inj(sh, 'f', 'roughnessmap_fragment', `{ vec2 mq=vWPosM.xz-vec2(0.,82.); float mr=length(mq), ma=atan(mq.y,mq.x);
      float star=mr/(7.*(.42+.58*pow(abs(cos(ma*4.)),6.)+.0*ma)); float star2=mr/(5.2*(.4+.6*pow(abs(cos(ma*4.+.785)),6.)));
      vec3 mc=diffuseColor.rgb;
      if(mr<8.6){ float k=wh2(floor(vWPosM.xz*3.2))*.12+.94; mc=vec3(.70,.42,.30)*k;
        if(star2<1.) mc=vec3(.80,.70,.52)*k; if(star<1.) mc=vec3(.88,.83,.72)*k; if(mr<1.1) mc=vec3(.86,.68,.32);
        if(abs(mr-7.95)<.42) mc=vec3(.28,.56,.54)*k; if(abs(mr-8.5)<.08||abs(mr-7.42)<.06||abs(star-1.)*mr<.05) mc*=.72; }
      float re=length(vWPosM.xz/vec2(112.,103.)); mc=mix(mc,vec3(.88,.84,.76)*(.95+.1*wh2(floor(vWPosM.xz*2.))),step(.965,re)*step(re,.985));
      diffuseColor.rgb=mc; }`, true);
    inj(sh, 'f', 'roughnessmap_fragment', 'roughnessFactor = mix(roughnessFactor, .14, pDamp*.85); roughnessFactor = mix(roughnessFactor, 1., pJoint*.5);');
    wetPatch(sh, .55, .3); // fix loop 2 (N10): wet plaza floor .3, no glitter speckle
  });
  M.city = ground('PavingStones130', 'city', { color: 0xc8b89c, roughness: 1, worldUV: 2.6, macro: { scale: 40, strength: .25 } }, sh => wetPatch(sh, .55));
  M.lawn = ground('Grass004', 'lawn', { color: 0x5a7a3a, roughness: 1, worldUV: 3, macro: { scale: 22, strength: .3 } }, sh => {
    sh.uniforms.uDirt = { value: S.dirtTex };
    inj(sh, 'f', 'common', 'uniform sampler2D uDirt;');
    inj(sh, 'f', 'map_fragment', `{ vec3 dc=texture2D(uDirt,vWPosM.xz*.22).rgb; float dm=smoothstep(.5,.8,wfbm(vWPosM.xz*.035)); diffuseColor.rgb=mix(diffuseColor.rgb,dc,dm*.65)*vec3(.95,1.,.86);
      float mw=step(.5,fract((vWPosM.x+vWPosM.z*.02)/3.2)); diffuseColor.rgb*=mix(.9,1.07,mw)*(.9+.2*wfbm(vWPosM.xz*.11)); }`);   // fix loop 2: mower stripes, patchy
  });
  M.curb = P('Concrete049', { color: 0xc4bfb5, roughness: 1, worldUV: 2, macro: { scale: 20, strength: .2 } });
  M.concrete = P('Concrete049', { color: 0xb9b4aa, roughness: 1, worldUV: 4, macro: { scale: 30, strength: .18 }, vertexColors: true });
  M.roofing = P('Concrete034', { color: 0x8e8a84, roughness: 1, worldUV: 3, macro: { scale: 18, strength: .3 }, vertexColors: true });
  M.trim = P('Plaster001', { color: 0xece5d8, roughness: .9, worldUV: 2, vertexColors: true });
  M.wood = P('WoodFloor051', { color: 0x8a6a4a, roughness: 1, worldUV: 2.2, vertexColors: true });
  M.steel = P('Metal032', { color: 0xdfe3e8, roughness: .55, metalness: .85, worldUV: 3, vertexColors: true });
  M.dark = P('Metal032', { color: 0x2a2e34, roughness: .6, metalness: .7, worldUV: 3, vertexColors: true });
  M.steel.userData.ready.then(() => M.steel.color.setHex(0xe4e8ec)); M.dark.userData.ready.then(() => M.dark.color.setHex(0x30343a));
  M.accent = new T.MeshStandardMaterial({ color: 0x17c3b2, roughness: .35, metalness: .4, emissive: 0x17c3b2, emissiveIntensity: .05, vertexColors: true });
  M.fin = new T.MeshPhysicalMaterial({ color: 0xfff4dc, roughness: .28, metalness: .35, clearcoat: .5 });
  M.white = new T.MeshStandardMaterial({ color: 0xf6f6f3, roughness: .3, metalness: .2, vertexColors: true });
  // facades with procedural windows, shutters, sills, shopfronts and interior-mapped rooms (stucco + brick)
  const facade = (name, key, o) => patch(P(name, o), key, sh => {
    useU(sh, ['uNight']); vertFac(sh);
    inj(sh, 'f', 'common', 'uniform float uNight; vec3 fEmit; float fGlass; float fShut;' + GLSL_N);
    inj(sh, 'f', 'map_fragment', FACADE_GLSL);
    inj(sh, 'f', 'roughnessmap_fragment', 'if(fGlass>.5) roughnessFactor=.04; if(fShut>.5) roughnessFactor=.65;');
    inj(sh, 'f', 'metalnessmap_fragment', 'if(fGlass>.5||fShut>.5) metalnessFactor=0.;');
    inj(sh, 'f', 'normal_fragment_maps', 'if(fGlass>.5) normal=nonPerturbedNormal;');
    inj(sh, 'f', 'emissivemap_fragment', 'totalEmissiveRadiance+=fEmit;');
  });
  M.stucco = facade('Plaster001', 'stucco', { color: 0xe6d3b3, roughness: 1, worldUV: 3, macro: { scale: 14, strength: .22 }, vertexColors: true });
  M.brick = facade('Bricks105', 'brick', { color: 0xb07a55, roughness: 1, worldUV: 2.6, macro: { scale: 16, strength: .2 }, vertexColors: true });
  // modern office facades: the metalness map is the glass mask -> random lit windows at night
  const office = (name, cols, scale) => {
    const m = patch(P(name, { color: 0x666a70, roughness: 1, metalness: .7, worldUV: scale, macro: { scale: 60, strength: .12 }, vertexColors: true }), 'off' + name, sh => {
      useU(sh, ['uNight']);
      inj(sh, 'f', 'common', 'uniform float uNight; vec3 oEmit;' + GLSL_N);
      inj(sh, 'f', 'metalnessmap_fragment', `oEmit=vec3(0.);
      #if defined(USE_MAP) && defined(USE_METALNESSMAP)
        { float gm=texture2D(metalnessMap,vMetalnessMapUv).b; vec2 cell=floor(vMapUv*vec2(${cols.toFixed(1)},12.)); float rh=wh2(cell+vec2(17.,3.)+floor(vWPosM.y/400.));
          float lit=step(rh,mix(.02,.28,uNight)); vec3 lc=mix(vec3(1.,.7,.42),vec3(.9,.88,.82),step(.8,fract(rh*7.)));
          oEmit=lc*gm*lit*uNight*(.4+.8*fract(rh*13.))*.16; }
      #endif`);
      inj(sh, 'f', 'emissivemap_fragment', 'totalEmissiveRadiance+=oEmit;');
    });
    A.texture(`textures/${name}/metalness${window.QUALITY === 'low' ? '_512' : window.QUALITY === 'cinematic' ? '' : '_1k'}.jpg`, {}).then(t => { if (t) { m.metalnessMap = t; m.needsUpdate = true; } });
    return m;
  };
  // movie pass: the photo facade sets (Facade021A/022A/024A) are no longer used on towers (see M.curtain)
  void office;
  // movie pass: painted curtain walls for every office tower (replaces the photo facade sets on towers; 4 bay styles,
  // spandrel colour per building, mullions, painted sky reflection, lit rooms at night). aFac = (floorH, bayW, seed, baseY)
  M.curtain = patch(new T.MeshStandardMaterial({ color: 0xffffff, roughness: .8, metalness: 0, vertexColors: true }), 'curtain', sh => {
    useU(sh, ['uNight']); vertFac(sh);
    inj(sh, 'v', 'common', 'varying vec3 vCW;'); inj(sh, 'v', 'project_vertex', '{ vec4 cw=vec4(transformed,1.); cw=modelMatrix*cw; vCW=cw.xyz; }');
    inj(sh, 'f', 'common', 'uniform float uNight; varying vec3 vCW; vec3 cEmit; float cGl;' + GLSL_N);
    inj(sh, 'f', 'map_fragment', CURTAIN_GLSL);
    inj(sh, 'f', 'roughnessmap_fragment', 'roughnessFactor=mix(roughnessFactor,.18,cGl);');
    inj(sh, 'f', 'emissivemap_fragment', 'totalEmissiveRadiance+=cEmit;');
  });
  // terracotta barrel-tile hip roofs (procedural on top of world position)
  M.tiles = patch(A.worldMaterial(new T.MeshStandardMaterial({ color: 0xb4623c, roughness: .78, vertexColors: true }), { scale: 0, macro: { scale: 12, strength: .25 } }), 'tiles', sh => {
    inj(sh, 'f', 'common', 'vec2 tB; vec3 tPW;' + GLSL_N);
    inj(sh, 'f', 'map_fragment', `{ vec3 tN=normalize(cross(dFdx(vWPosM),dFdy(vWPosM))); if(tN.y<0.)tN=-tN; vec2 dh=normalize(tN.xz+1e-4); vec2 pp=vec2(-dh.y,dh.x);
      float a=dot(vWPosM.xz,pp)/.4, b=dot(vWPosM.xz,dh)/.45; float ch=sin(fract(a)*6.2832); float row=fract(b);
      diffuseColor.rgb*=(.72+.4*wh2(vec2(floor(a),floor(b))))*(.82+.18*ch)*(1.-.4*smoothstep(.82,1.,row));
      tB=vec2(cos(fract(a)*6.2832)*.5, 0.); tPW=vec3(pp.x,0.,pp.y); }`);
    inj(sh, 'f', 'normal_fragment_maps', 'normal=normalize(normal+(viewMatrix*vec4(tPW*tB.x*.7,0.)).xyz);');
  });
  // glass: stadium concourse, shopfronts (emissive interiors), tower cores
  const concourse = ctex(canvas(512, 256, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let f = 0; f < 3; f++) { const y = h - (f + 1) * h / 3; const gr = g.createLinearGradient(0, y, 0, y + h / 3); gr.addColorStop(0, '#ffe2b0'); gr.addColorStop(.15, '#5a4630'); gr.addColorStop(1, '#2a2018'); g.fillStyle = gr; g.fillRect(0, y + 4, w, h / 3 - 8);
      for (let x = 8; x < w; x += 32) { g.fillStyle = '#fff4dc'; g.fillRect(x, y + 6, 14, 3); }
      for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(10,8,6,.7)'; const x = Math.random() * w; g.fillRect(x, y + h / 3 - 30, 5, 22); } } }), true, true);
  M.glass = new T.MeshStandardMaterial({ color: 0x223340, roughness: .06, metalness: .75, emissive: 0xffffff, emissiveMap: concourse, emissiveIntensity: .05, vertexColors: true, envMapIntensity: .55 });
  // movie pass: stadium glazing reads as a designed curtain wall: 2.1 m mullions (on the fin rhythm), transoms at the slab
  // levels, a painted teal-to-sky gradient in the panes, white powder-coated frames (no emissive on the frames)
  patch(M.glass, 'glassMull', sh => {
    inj(sh, 'f', 'common', 'float gFr;');
    inj(sh, 'f', 'map_fragment', `{ gFr=0.;
      #ifdef USE_EMISSIVEMAP
      vec2 gu=vEmissiveMapUv*vec2(30.,23.8); float mx=fract(gu.x/2.1), my=gu.y;
      float mul=1.-step(.035,min(mx,1.-mx)*2.1); float mid=1.-step(.018,abs(mx-.5)*2.1);
      float tr=0.; for(int i=0;i<6;i++){ float yy=float(i)==0.?.12:float(i)==1.?4.55:float(i)==2.?9.9:float(i)==3.?14.:float(i)==4.?18.6:23.4; tr=max(tr,1.-step(.07,abs(my-yy))); }
      gFr=max(max(mul,tr),mid*.0);
      diffuseColor.rgb=mix(mix(vec3(.05,.13,.19),vec3(.16,.30,.40),smoothstep(0.,24.,my)),vec3(.92,.91,.88),gFr);
      #endif
    }`);
    inj(sh, 'f', 'roughnessmap_fragment', 'roughnessFactor=mix(roughnessFactor,.45,gFr);');
    inj(sh, 'f', 'metalnessmap_fragment', 'metalnessFactor=mix(.32,.05,gFr);');
    inj(sh, 'f', 'emissivemap_fragment', 'totalEmissiveRadiance*=1.-gFr;');
  });
  const shopInt = ctex(canvas(512, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fff1d6'); gr.addColorStop(.25, '#8a6a48'); gr.addColorStop(1, '#3a2a1c'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const cols = ['#17c3b2', '#ffffff', '#1b2540', '#ffc857', '#ff5d5d']; for (let x = 10; x < w; x += 46) for (let y = 70; y < 200; y += 44) { g.fillStyle = cols[(x + y) % 5]; g.fillRect(x, y, 30, 34); }
    for (let x = 0; x < w; x += 64) { g.fillStyle = '#fffbe8'; g.fillRect(x + 10, 8, 40, 5); } }), true);
  M.shopGlass = new T.MeshStandardMaterial({ color: 0x0f161b, roughness: .05, metalness: .5, emissive: 0xffffff, emissiveMap: shopInt, emissiveIntensity: .25 });
  M.awning = patch(new T.MeshStandardMaterial({ color: 0xffffff, roughness: .85, side: T.DoubleSide, vertexColors: true }), 'awning', sh => {
    vertFac(sh); inj(sh, 'f', 'color_fragment', 'if(vFac.x>.5) diffuseColor.rgb=mix(vec3(.92,.89,.82),diffuseColor.rgb,step(.5,fract(vFacUv.x)));');
  });
  M.rail = A.worldMaterial(new T.MeshStandardMaterial({ color: 0x24282c, roughness: .45, metalness: .7, side: T.DoubleSide, alphaTest: .5,
    map: ctex(canvas(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 6); g.fillRect(0, 58, 64, 6); for (let x = 0; x < 64; x += 16) g.fillRect(x, 0, 4, 64); }), true, true) }), { scale: 1.1 });
  M.net = A.worldMaterial(new T.MeshStandardMaterial({ color: 0xf2f2f2, roughness: .8, side: T.DoubleSide, alphaTest: .45,
    map: ctex(canvas(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(0, 0, 64, 64); }), true, true) }), { scale: .16 });
  M.seat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .45, side: T.DoubleSide, alphaTest: .5, vertexColors: true,
    map: ctex(canvas(128, 128, (g) => { g.clearRect(0, 0, 128, 128); const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, '#e8e8e8'); gr.addColorStop(1, '#bdbdbd'); g.fillStyle = gr;
      g.beginPath(); g.roundRect(10, 4, 108, 58, 14); g.fill(); g.fillStyle = '#d0d0d0'; g.beginPath(); g.roundRect(8, 70, 112, 50, 10); g.fill(); }), true, true) });
  M.etfe = patch(new T.MeshPhysicalMaterial({ color: 0xf3f0ea, roughness: .32, metalness: 0, clearcoat: .7, clearcoatRoughness: .2, sheen: .3, sheenColor: new T.Color(0xffffff), vertexColors: true }), 'etfe', sh => {
    inj(sh, 'f', 'normal_fragment_maps', `{ float c=fract(vFacUvE.x); float bump=sin(c*3.14159); normal=normalize(normal+(viewMatrix*vec4(0.,0.,0.,0.)).xyz); diffuseColor.rgb*=.86+.14*bump; }`);
    inj(sh, 'v', 'common', 'varying vec2 vFacUvE;'); inj(sh, 'v', 'begin_vertex', 'vFacUvE=uv;'); inj(sh, 'f', 'common', 'varying vec2 vFacUvE;');
  });
  M.pitchLines = null;
  M.lampGlass = new T.MeshStandardMaterial({ color: 0xfff1d0, roughness: .2, emissive: 0xffc77a, emissiveIntensity: 0 });
  M.flood = new T.MeshStandardMaterial({ color: 0xf8faff, roughness: .2, emissive: 0xf4f8ff, emissiveIntensity: 0 });
  M.screen = new T.MeshBasicMaterial({ map: ctex(canvas(1024, 448, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0b2a3a'); gr.addColorStop(.5, '#0e6f68'); gr.addColorStop(1, '#17c3b2'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.1)'; for (let x = 0; x < w; x += 6) g.fillRect(x, 0, 1, h); g.fillStyle = '#ffc857'; g.font = '700 120px Barlow, Arial, sans-serif'; g.textAlign = 'center'; g.fillText('FAN ZONE', w / 2, h / 2 + 40);
    g.fillStyle = '#fff'; g.font = '600 40px Barlow, Arial, sans-serif'; g.fillText('MATCH DAY · LIVE MUSIC · STREET FOOD', w / 2, h / 2 + 110); })), toneMapped: false });
  M.signs = makeSigns();
  // movie pass: practical warm light strips (canopy soffits, crown reveals, sconces, pendants), lit-lobby door glass
  M.warmLight = new T.MeshStandardMaterial({ color: 0xfff3dc, emissive: 0xffd9a0, emissiveIntensity: .6, roughness: .4, vertexColors: true });
  const lobby = ctex(canvas(256, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fff1d2'); gr.addColorStop(.18, '#d8a86c'); gr.addColorStop(.75, '#6b4a33'); gr.addColorStop(1, '#3a281c'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,248,230,.75)'; for (let x = 20; x < w; x += 72) g.fillRect(x, 10, 34, 6); g.fillStyle = 'rgba(30,20,14,.35)'; g.fillRect(0, h * .78, w, h * .22);
    const rg = g.createLinearGradient(0, 0, w, h); rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(.45, 'rgba(255,255,255,.22)'); rg.addColorStop(.55, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, h); }), true);
  M.doorGlass = new T.MeshStandardMaterial({ color: 0x1d2a30, map: lobby, emissive: 0xffffff, emissiveMap: lobby, emissiveIntensity: .32, roughness: .08, metalness: .25 });
  M.dress = makeDress();
  M.lobbyGlass = new T.MeshPhysicalMaterial({ color: 0xd8ecf4, roughness: .05, metalness: 0, transparent: true, opacity: .2, depthWrite: false, clearcoat: 1, envMapIntensity: 1.1, side: T.DoubleSide });   // architecture pass: see-through lobby glass
  M.shrub = new T.MeshStandardMaterial({ color: 0x5d8c4c, roughness: .9, flatShading: true });
  M.sea = patch(A.worldMaterial(new T.MeshStandardMaterial({ color: 0x1a4652, roughness: .07, metalness: 0 }), { scale: 0 }), 'sea', sh => {
    useU(sh, ['uTime']); inj(sh, 'f', 'common', 'uniform float uTime;' + GLSL_N);
    inj(sh, 'f', 'normal_fragment_maps', `{ vec2 sp=vWPosM.xz; float tt=uTime; vec2 g=vec2(0.);
      g+=vec2(.8,.6)*cos(dot(sp,vec2(.8,.6))*.35+tt*1.1)*.10; g+=vec2(-.5,.86)*cos(dot(sp,vec2(-.5,.86))*.9+tt*1.7)*.06;
      g+=vec2(.2,-.98)*cos(dot(sp,vec2(.2,-.98))*2.1+tt*2.3)*.035; g+=(vec2(wn(sp*.7+tt*.25),wn(sp*.7-tt*.25+5.))-.5)*.1;
      g*=clamp(1.-length(sp-cameraPosition.xz)/900.,.15,1.); normal=normalize((viewMatrix*vec4(normalize(vec3(-g.x,1.,-g.y)),0.)).xyz); }`);
  });
  // movie pass 2026-12-28 (brief section 13): painted set look on every opaque world surface (photo detail toned down,
  // painted key ramp, contact AO above the ground, brush variation). Glass, water, screens and lit signs keep their look.
  const TO = { road: { detail: .45, spec: .8 }, sidewalk: { detail: .4 }, plaza: { detail: .5, spec: .8, tint: 0xfff0dc }, city: { detail: .4 }, lawn: { detail: .45, brush: .1 },
    curb: { detail: .35 }, concrete: { detail: .3 }, roofing: { detail: .3 }, trim: { detail: .3 }, wood: { detail: .55 }, steel: { detail: .4, spec: .9 },
    dark: { detail: .4, spec: .85 }, accent: {}, fin: { spec: .8 }, white: {}, stucco: { detail: .28 }, brick: { detail: .5 }, tiles: {}, awning: { ao: .85 },
    seat: { ao: .9, brush: .04 }, etfe: { ao: 1, spec: .8 }, curtain: { ao: .85, brush: .04, spec: .9 }, shrub: { ao: .7, brush: .12, spec: .3 }, rail: { ao: 1 }, net: { ao: 1, brush: 0 } };
  for (const k in TO) if (M[k]) toonify(M[k], TO[k]);
  return M;
}

const FACADE_GLSL = `
fEmit=vec3(0.); fGlass=0.; fShut=0.;
vec3 fNw=normalize(cross(dFdx(vWPosM),dFdy(vWPosM)));
vec3 fVw=normalize(vWPosM-cameraPosition); if(dot(fNw,fVw)>0.) fNw=-fNw;
if(vFac.x>.5){
 float fh=vFac.x, bw=vFac.y, seed=vFac.z, shopF=mod(vFac.w,2.), nF=floor(vFac.w/2.+.01);
 float fl=floor(vWPosM.y/fh), fv=fract(vWPosM.y/fh);
 float nb=vFacUv.y, u=vFacUv.x, bay=floor(u), fu=fract(u);
 float inside=step(0.,u)*step(u,nb)*step(fl,nF-.5);
 bool shop=shopF>.5&&fl<.5;
 vec2 lo=shop?vec2(.05,.03):vec2(.28,.26), hi=shop?vec2(.95,.79):vec2(.72,.86);
 vec2 q=vec2(fu,fv);
 float inY=step(lo.y,q.y)*step(q.y,hi.y);
 float win=step(lo.x,q.x)*step(q.x,hi.x)*inY*inside;
 vec2 de=vec2(min(q.x-lo.x,hi.x-q.x)*bw,min(q.y-lo.y,hi.y-q.y)*fh);
 float rs=wh2(vec2(bay,fl)+seed*7.13);
 float hasSh=step(.45,fract(seed*3.71))*(shop?0.:1.);
 float sw=(hi.x-lo.x)*.5;
 float shO=(step(lo.x-sw,q.x)*step(q.x,lo.x)+step(hi.x,q.x)*step(q.x,hi.x+sw))*inY*inside*hasSh*step(.3,rs);
 float shC=win*hasSh*(1.-step(.3,rs));
 float sill=inside*step(lo.x-.05,q.x)*step(q.x,hi.x+.05)*step(lo.y-.05,q.y)*step(q.y,lo.y)*(shop?0.:1.);
 float lint=inside*step(lo.x-.03,q.x)*step(q.x,hi.x+.03)*step(hi.y,q.y)*step(q.y,hi.y+.035)*(shop?0.:1.);
 float od=max(max(lo.x-q.x,q.x-hi.x)*bw,max(lo.y-q.y,q.y-hi.y)*fh);
 float halo=inside*(1.-win)*(1.-smoothstep(0.,.22,od));
 diffuseColor.rgb*=1.-.22*halo*(1.-hasSh);
 float pal=mod(floor(seed*5.3),5.);
 vec3 shc=pal<.5?vec3(.13,.26,.16):pal<1.5?vec3(.10,.21,.33):pal<2.5?vec3(.27,.16,.09):pal<3.5?vec3(.08,.31,.30):vec3(.36,.37,.35);
 if(shO+shC>.5){ diffuseColor.rgb=shc*(.72+.28*step(.45,fract(q.y*fh/.1))); fShut=1.; }
 else if(sill+lint>.5){ diffuseColor.rgb=vec3(.83,.80,.73); }
 else if(win>.5){
  if(min(de.x,de.y)<(shop?.09:.065)){ diffuseColor.rgb=shop?vec3(.05,.05,.055):vec3(.82,.81,.77)*(1.-.7*uNight); }
  else {
   float dist=length(vWPosM-cameraPosition);
   vec3 Tw=normalize(cross(vec3(0.,1.,0.),fNw));
   float ww=(hi.x-lo.x)*bw, wh=(hi.y-lo.y)*fh, dep=shop?5.5:3.6;
   vec3 rp=vec3((q.x-lo.x)/(hi.x-lo.x),(q.y-lo.y)/(hi.y-lo.y),0.);
   vec3 rd=vec3(dot(fVw,Tw)/ww,fVw.y/wh,max(dot(fVw,-fNw),.02)/dep);
   vec3 bmin=vec3(-.6,-.3,0.), bmax=vec3(1.6,1.18,1.);
   vec3 tf=max((bmin-rp)/rd,(bmax-rp)/rd);
   float t=min(min(tf.x,tf.y),tf.z); vec3 h=rp+rd*t;
   float rh=wh2(vec2(bay*1.37+seed*3.1,fl*2.11+seed));
   vec3 wallC=mix(vec3(.76,.70,.62),vec3(.58,.66,.70),step(.6,rh))*(.8+.2*wh1(rh*91.));
   if(shop) wallC=mix(vec3(.9,.86,.78),vec3(.55,.75,.72),step(.5,rh));
   vec3 c;
   if(t==tf.z){ c=wallC; float fx=fract(rh*13.)*1.2-.1; c*=1.-.6*step(h.y,.08+.3*fract(rh*7.))*step(abs(h.x-fx),.3);
     if(shop) c*=1.-.5*step(.5,fract(h.x*3.))*step(h.y,.6); }
   else if(t==tf.y){ c=rd.y>0.?vec3(.86,.85,.82):mix(vec3(.36,.25,.16),vec3(.5,.47,.42),step(.5,fract(rh*5.))); }
   else c=wallC*.82;
   c*=mix(1.,.5,clamp(h.z,0.,1.));
   if(dist>240.) c=vec3(.25,.27,.3);
   float lit=step(wh1(rh*37.),mix(.03,.18,uNight)+(shop?.5:0.));
   vec3 lc=mix(vec3(1.,.66,.38),vec3(.92,.9,.86),fract(rh*3.)+.3*wh1(fl+seed*5.))*(.4+.8*fract(rh*29.));
   float cg=(t==tf.y&&rd.y>0.)?smoothstep(.6,0.,length(h.xz-vec2(.5))):0.;
   float cur=step(.74,fract(rh*17.))*(shop?0.:1.);
   if(cur>.5){ c=vec3(.85,.8,.7)*(.85+.15*sin(q.x*bw*24.)); fEmit=lc*c*lit*uNight*.14; }
   else fEmit=(c*.2+lc*cg*.32)*lc*lit*uNight*(shop?1.4:1.);
   diffuseColor.rgb=c*(cur>.5?.55:.2); fGlass=1.-cur;
  }
 }
}`;

// movie pass 2026-12-28: painted curtain wall (office towers). Styles by seed: 0 ribbon windows + spandrel bands,
// 1 full-height glass grid, 2 deep punched windows, 3 framed double bays. vColor = spandrel / frame colour per building.
const CURTAIN_GLSL = `
cEmit=vec3(0.); cGl=0.;
if(vFac.x>.5){
 float fh=vFac.x, bw=vFac.y, seed=vFac.z, y0=vFac.w;
 float yy=vCW.y-y0, fl=floor(yy/fh), fv=fract(yy/fh);
 float u=vFacUv.x, nb=vFacUv.y, bay=floor(u), fu=fract(u);
 float st=floor(fract(seed*.731)*4.);
 vec3 wallC=diffuseColor.rgb;
 vec3 nw=normalize(cross(dFdx(vCW),dFdy(vCW))); vec3 vw=normalize(vCW-cameraPosition); if(dot(nw,vw)>0.) nw=-nw;
 float inB=step(0.,u)*step(u,nb);
 vec2 lo=vec2(.07,.14), hi=vec2(.93,.96); float sub=2.;
 if(st<.5){ lo=vec2(-1.,.34); hi=vec2(2.,.93); sub=3.; }
 else if(st<1.5){ lo=vec2(.0,.06); hi=vec2(1.,1.); sub=2.; }
 else if(st<2.5){ lo=vec2(.24,.2); hi=vec2(.76,.88); sub=1.; }
 float win=step(lo.x,fu)*step(fu,hi.x)*step(lo.y,fv)*step(fv,hi.y)*(st<.5?step(-.6,u)*step(u,nb+.6):inB);
 vec3 frameC=mix(vec3(.93,.92,.88),vec3(.16,.18,.21),step(.55,fract(seed*3.17)));
 if(st>2.5) frameC=wallC*.55;
 float ms=fract(u*sub); float mull=1.-step(.05,min(ms,1.-ms)*bw/sub);
 float slab=1.-step(.05,min(fv,1.-fv)*fh);
 float tran=1.-step(.03,abs(fv-.78)*fh);
 vec3 c=wallC*(.92+.08*smoothstep(0.,.3,fv));
 c*=1.-.18*(1.-smoothstep(0.,.12,abs(fv-lo.y)*fh))*step(fv,lo.y);
 if(win>.5){
  float rh=wh2(vec2(bay,fl)+seed*7.31);
  vec3 r=reflect(vw,nw);
  float gs=fract(seed*5.1);
  vec3 gt=gs<.45?vec3(.20,.42,.58):gs<.7?vec3(.22,.48,.46):gs<.88?vec3(.50,.42,.32):vec3(.30,.34,.48);
  vec3 sky=mix(gt*.45,mix(gt,vec3(.80,.88,.95),.38),smoothstep(-.3,.6,r.y));
  sky*=.92+.16*wh2(vec2(bay*3.1,fl*1.7)+seed);
  float streak=smoothstep(.42,.5,fract((vCW.x+vCW.z)*.021+vCW.y*.013))*(1.-smoothstep(.5,.62,fract((vCW.x+vCW.z)*.021+vCW.y*.013)));
  sky+=streak*.12;
  float blind=step(.55,rh)*step(hi.y-.18-.25*fract(rh*7.),fv);
  sky=mix(sky,vec3(.86,.84,.78),blind*.75);
  c=sky; cGl=1.-blind*.6;
  if(mull+tran*step(.5,st)*(1.-step(1.5,st))>.5){ c=frameC; cGl=0.; }
  float lit=step(wh1(rh*37.),mix(.04,.22,uNight));
  vec3 lc=mix(vec3(1.,.70,.42),vec3(.93,.88,.78),fract(rh*3.));
  float gl=.35+.65*smoothstep(.0,.9,fv);   // warm glow brighter toward the ceiling (painted room light, not a white tile)
  cEmit=lc*lit*uNight*(.45+.55*fract(rh*29.))*cGl*.26*gl + sky*.10*cGl*(1.-uNight);
 } else {
  if(slab>.5) c=wallC*.78;
  if(st>1.5&&st<2.5){ float pd=max(lo.x-fu,fu-hi.x)*bw; c*=1.-.25*(1.-smoothstep(0.,.18,pd))*step(lo.y,fv)*step(fv,hi.y); }
 }
 diffuseColor.rgb=c;
}`;
function makeSigns() {
  const names = ['PANETTERIA SOLE', 'CAFFÈ MAREA', 'GELATERIA ONDA', 'FARMACIA', 'LIBRERIA FARO', 'TRATTORIA SCOGLIERA', 'PESCHERIA PORTO', 'OTTICA LUCE',
    'FIORI MIRTO', 'BAR LANTERNA', 'PASTICCERIA RIVA', 'FERRAMENTA NODO', 'MERCATO AZZURRO', 'PIZZERIA CORALLO', 'HOTEL BELVISTA', 'TABACCHI',
    'TICKETS', 'CLUB STORE', 'STREET FOOD', 'GELATO', 'BEVANDE', 'TRAINING CENTRE', 'PARKING', 'STADIUM', 'VIP LOUNGE', 'MEDIA', 'OWNERS CLUB', 'PLAYERS'];
  const bg = ['#1b2540', '#7a2e1e', '#0e5b57', '#2f5c7a', '#f2ede2', '#3d4a2c', '#5a2a4a', '#202020'];
  const c = canvas(2048, 1024, (g) => {
    names.forEach((n, i) => { const x = (i % 4) * 512, y = Math.floor(i / 4) * 128; const b = i >= 16 ? '#0b1220' : bg[i % bg.length]; g.fillStyle = b; g.fillRect(x + 2, y + 2, 508, 124);
      g.strokeStyle = i >= 16 ? '#17c3b2' : '#d8c08a'; g.lineWidth = 5; g.strokeRect(x + 10, y + 10, 492, 108);
      g.fillStyle = i >= 16 ? '#ffffff' : (b === '#f2ede2' ? '#1b2540' : '#f6e7c6'); g.textAlign = 'center'; g.textBaseline = 'middle';
      let fs = 62; g.font = `700 ${fs}px Georgia, 'Times New Roman', serif`; if (i >= 16) g.font = `700 ${fs}px Barlow, Arial, sans-serif`;
      while (g.measureText(n).width > 460 && fs > 20) { fs -= 2; g.font = g.font.replace(/\d+px/, fs + 'px'); }
      g.fillText(n, x + 256, y + 66); });
  });
  const t = ctex(c);
  S.signCount = names.length; S.signIndex = n => names.indexOf(n);
  return new T.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: .12, roughness: .5, vertexColors: true });
}
// movie pass 2026-12-28: dressing atlas (door signs, kiosk menus, box-office boards, store banners). 2048x2048, lit.
const DRESS = {}; const DOOR_TXT = { 'owner-office': ["OWNER'S OFFICE", 'EXECUTIVE LIFT · LEVEL 3'], 'locker-room': ["PLAYERS' ENTRANCE", 'LOCKER ROOM · TEAM ONLY'],
  'media-center': ['MEDIA CENTER', 'PRESS ROOM · BROADCAST'], suites: ['VIP SUITES', 'HOSPITALITY LIFT · LEVEL 4'] };
function makeDress() {
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const FONT = (wt, px) => `${wt} ${px}px Barlow, 'Helvetica Neue', Arial, sans-serif`;
  const tiles = [];
  const tile = (name, x, y, w, h, f) => { DRESS[name] = [x, y, w, h]; tiles.push([x, y, w, h, f]); };
  DOORS.forEach((d, i) => tile('door-' + d.id, (i % 2) * 1024, Math.floor(i / 2) * 160, 1024, 160, (g, w, h) => {
    const [a, b] = DOOR_TXT[d.id] || [d.label.toUpperCase(), ''];
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#22304e'); gr.addColorStop(1, '#141c30'); g.fillStyle = gr; rr(g, 4, 4, w - 8, h - 8, 34); g.fill();
    g.strokeStyle = '#ffc857'; g.lineWidth = 5; rr(g, 14, 14, w - 28, h - 28, 26); g.stroke();
    g.fillStyle = '#17c3b2'; g.beginPath(); g.arc(92, h / 2, 46, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = FONT(800, 54); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), 92, h / 2 + 2);
    g.textAlign = 'left'; g.font = FONT(800, 64); g.fillStyle = '#ffffff'; g.fillText(a, 168, h / 2 - 16); g.font = FONT(600, 30); g.fillStyle = '#ffd98a'; g.fillText(b, 170, h / 2 + 40); }));
  const MENUS = [['STREET FOOD', '#d9573f', [['Panino', '7.00'], ['Fries', '4.00'], ['Arancini', '5.50'], ['Lemonade', '3.50']]],
    ['GELATO', '#17a89a', [['Cone', '3.50'], ['Coppa', '5.00'], ['Affogato', '4.50'], ['Granita', '4.00']]],
    ['BEVANDE', '#c9852d', [['Water', '2.00'], ['Soda', '3.00'], ['Beer', '6.00'], ['Espresso', '2.50']]]];
  MENUS.forEach(([t, c, items], i) => tile('menu-' + i, i * 512, 320, 512, 384, (g, w, h) => {
    g.fillStyle = '#2b2a28'; rr(g, 0, 0, w, h, 26); g.fill(); g.fillStyle = '#3a3936'; rr(g, 14, 14, w - 28, h - 28, 18); g.fill();
    g.fillStyle = c; rr(g, 30, 26, w - 60, 74, 37); g.fill(); g.fillStyle = '#fff'; g.font = FONT(800, 46); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, w / 2, 64);
    items.forEach(([n, pz], k) => { const y = 140 + k * 58; g.textAlign = 'left'; g.fillStyle = '#f4ecd8'; g.font = FONT(600, 38); g.fillText(n, 50, y); g.textAlign = 'right'; g.fillStyle = '#ffc857'; g.font = FONT(700, 38); g.fillText(pz, w - 50, y);
      g.fillStyle = 'rgba(244,236,216,.25)'; for (let x = 60 + g.measureText(n).width; x < w - 150; x += 14) g.fillRect(x, y + 10, 5, 3); }); }));
  tile('tix-board', 1536, 320, 512, 384, (g, w, h) => { g.fillStyle = '#16203a'; rr(g, 0, 0, w, h, 26); g.fill(); g.fillStyle = '#17c3b2'; g.fillRect(0, 96, w, 8);
    g.fillStyle = '#fff'; g.font = FONT(800, 52); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BOX OFFICE', w / 2, 52);
    [['MATCHDAY', 'OPEN'], ['MEMBERS', 'WINDOW 1'], ['FAMILY', 'WINDOW 2'], ['COLLECT', 'WINDOW 4']].forEach(([a, b], k) => { const y = 150 + k * 58; g.textAlign = 'left'; g.fillStyle = '#e8eef8'; g.font = FONT(600, 36); g.fillText(a, 40, y); g.textAlign = 'right'; g.fillStyle = k ? '#ffc857' : '#5ef0c8'; g.font = FONT(700, 34); g.fillText(b, w - 40, y); }); });
  for (let i = 0; i < 2; i++) tile('banner-' + i, i * 256, 704, 256, 1024, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, i ? '#1b2540' : '#17c3b2'); gr.addColorStop(1, i ? '#26365e' : '#0f8f84'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffc857'; g.fillRect(0, 0, w, 26); g.fillRect(0, h - 26, w, 26);
    g.beginPath(); g.moveTo(w / 2, 150); g.lineTo(w / 2 + 70, 190); g.lineTo(w / 2 + 60, 300); g.quadraticCurveTo(w / 2, 360, w / 2, 370); g.quadraticCurveTo(w / 2, 360, w / 2 - 60, 300); g.lineTo(w / 2 - 70, 190); g.closePath(); g.fill();
    g.fillStyle = i ? '#1b2540' : '#17c3b2'; g.beginPath(); g.arc(w / 2, 255, 32, 0, 7); g.fill();
    g.save(); g.translate(w / 2, 640); g.rotate(-Math.PI / 2); g.fillStyle = '#fff'; g.font = FONT(800, 76); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i ? 'NEW KIT' : 'HOME KIT', 0, 0); g.restore(); });
  tile('store-fascia', 512, 704, 1024, 192, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#e8e2d6'); g.fillStyle = gr; rr(g, 4, 4, w - 8, h - 8, 60); g.fill();
    g.fillStyle = '#17c3b2'; rr(g, 24, 24, 144, 144, 40); g.fill(); g.fillStyle = '#ffc857'; g.beginPath(); g.arc(96, 96, 40, 0, 7); g.fill();
    g.fillStyle = '#1b2540'; g.font = FONT(800, 92); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('CLUB STORE', 200, h / 2 - 8); g.font = FONT(600, 30); g.fillStyle = '#5a6478'; g.fillText('KITS · SCARVES · SOUVENIRS', 206, h / 2 + 58); });
  ['STREET FOOD', 'GELATO', 'BEVANDE'].forEach((n, i) => tile('ksign-' + i, 512 + i * 512, 896, 512, 128, (g, w, h) => { g.fillStyle = '#fbf6ea'; rr(g, 4, 4, w - 8, h - 8, 58); g.fill(); g.strokeStyle = ['#d9573f', '#17a89a', '#c9852d'][i]; g.lineWidth = 10; rr(g, 12, 12, w - 24, h - 24, 50); g.stroke();
    g.fillStyle = '#1b2540'; g.font = FONT(800, 60); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, w / 2, h / 2 + 3); }));
  for (let i = 0; i < 4; i++) tile('win-' + i, 512 + i * 128, 1024, 128, 128, (g, w, h) => { g.fillStyle = '#ffc857'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.fillStyle = '#1b2540'; g.font = FONT(800, 72); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), 64, 68); });
  tile('tickets', 1024, 1024, 1024, 192, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#17c3b2'); gr.addColorStop(1, '#0e8f85'); g.fillStyle = gr; rr(g, 4, 4, w - 8, h - 8, 70); g.fill();
    g.fillStyle = '#fff'; g.font = FONT(800, 104); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TICKETS', w / 2, h / 2 + 4); });
  const c = canvas(2048, 2048, g => { g.clearRect(0, 0, 2048, 2048); tiles.forEach(([x, y, w, h, f]) => { g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); f(g, w, h); g.restore(); }); });
  const t = ctex(c); t.anisotropy = 8;
  return new T.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: .35, roughness: .45, transparent: false, alphaTest: .5, side: T.DoubleSide });
}
function dressGeo(w, h, name) {
  const g = new T.PlaneGeometry(w, h), uv = g.attributes.uv, [x, y, tw, th] = DRESS[name];
  for (let k = 0; k < uv.count; k++) { const u = uv.getX(k), v = uv.getY(k); uv.setXY(k, (x + (.004 + u * .992) * tw) / 2048, 1 - (y + (1 - (.004 + v * .992)) * th) / 2048); }
  return g;
}
// a sign quad (front only) using tile i of the atlas
function signGeo(w, h, i) {
  const g = new T.PlaneGeometry(w, h), uv = g.attributes.uv, col = i % 4, row = Math.floor(i / 4);
  for (let k = 0; k < uv.count; k++) { const u = uv.getX(k), v = uv.getY(k); uv.setXY(k, (col + .01 + u * .98) / 4, 1 - (row + 1 - (.02 + v * .96)) / 8); }
  return g;
}

/* ---------------- building kit ---------------- */
const FACES = (x0, z0, x1, z1) => [
  { n: [0, 1], p0: [x0, z1], p1: [x1, z1] }, { n: [1, 0], p0: [x1, z1], p1: [x1, z0] },
  { n: [0, -1], p0: [x1, z0], p1: [x0, z0] }, { n: [-1, 0], p0: [x0, z0], p1: [x0, z1] }];
// walls with per-face bay UVs: uv = (bay coordinate, bay count); aFac = (floorH, bayW, seed, shop + 2*floors)
function walls(B, x0, z0, x1, z1, y0, y1, o = {}) {
  const fh = o.fh || 4, pad = o.pad ?? .6, out = [];
  for (const f of FACES(x0, z0, x1, z1)) {
    const len = Math.hypot(f.p1[0] - f.p0[0], f.p1[1] - f.p0[1]);
    const nb = Math.max(1, Math.floor((len - 2 * pad) / (o.bay || 3.4))), bw = (len - 2 * pad) / nb;
    const shop = o.shop === 'all' || (o.shop && o.shop[0] === f.n[0] && o.shop[1] === f.n[1]) ? 1 : 0;
    const nF = o.floors ?? Math.round(y1 / fh);
    const fac = o.noWin ? [0, 0, 0, 0] : [fh, bw, o.seed || 0, o.facW ?? (shop + 2 * nF)];
    const pos = [], uv = [], tx = (f.p1[0] - f.p0[0]) / len, tz = (f.p1[1] - f.p0[1]) / len;
    const quad = (sa, sb, ya, yb) => { const ua = (sa - pad) / bw, ub = (sb - pad) / bw, A = [f.p0[0] + tx * sa, f.p0[1] + tz * sa], B = [f.p0[0] + tx * sb, f.p0[1] + tz * sb];
      pos.push(A[0], ya, A[1], B[0], ya, B[1], B[0], yb, B[1], A[0], ya, A[1], B[0], yb, B[1], A[0], yb, A[1]); uv.push(ua, nb, ub, nb, ub, nb, ua, nb, ub, nb, ua, nb); };
    const cut = o.cut && o.cut.n[0] === f.n[0] && o.cut.n[1] === f.n[1] ? o.cut : null;   // architecture pass: lobby opening
    if (cut) { const ca = (len - cut.w) / 2, cb = (len + cut.w) / 2; quad(0, ca, y0, y1); quad(cb, len, y0, y1); if (cut.top < y1) quad(ca, cb, cut.top, y1); f.cutA = ca; f.cutB = cb; }
    else quad(0, len, y0, y1);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    const nn = []; for (let i = 0; i < pos.length / 3; i++) nn.push(f.n[0], 0, f.n[1]); g.setAttribute('normal', new T.Float32BufferAttribute(nn, 3));
    B.add(g, null, o.color, fac); out.push({ f, len, nb, bw, pad, shop, nF });
  }
  return out;
}
function cap(B, x0, z0, x1, z1, y, col) { const g = new T.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-Math.PI / 2); B.add(g, M4((x0 + x1) / 2, y, (z0 + z1) / 2), col); }
function hipRoof(B, x0, z0, x1, z1, y, col) {
  const o = .55; x0 -= o; z0 -= o; x1 += o; z1 += o; const w = x1 - x0, d = z1 - z0, h = Math.min(w, d) * .5 * .5, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const r = Math.min(w, d) / 2; const ra = w >= d ? [[x0 + r, cz], [x1 - r, cz]] : [[cx, z0 + r], [cx, z1 - r]];
  const P = (x, z, yy) => [x, yy, z], Y = y + h, pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const A_ = P(x0, z0, y), B_ = P(x1, z0, y), C_ = P(x1, z1, y), D_ = P(x0, z1, y), R0 = P(ra[0][0], ra[0][1], Y), R1 = P(ra[1][0], ra[1][1], Y);
  if (w >= d) { tri(D_, C_, R1); tri(D_, R1, R0); tri(B_, A_, R0); tri(B_, R0, R1); tri(A_, D_, R0); tri(C_, B_, R1); }
  else { tri(C_, B_, R0); tri(C_, R0, R1); tri(A_, D_, R1); tri(A_, R1, R0); tri(B_, A_, R0); tri(D_, C_, R1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); B.add(g, null, col);
}
// movie pass: richer, tasteful painted palette (sand, terracotta, cream, ochre, blush, chalk, butter, sage, rust, powder blue)
// brief section 14 (cute toy style): sunny yellow, sky blue, mint, coral, cream, grass green, peach, lilac, butter, chalk
// (same lengths as before, so the seeded lot sequence and every footprint are unchanged)
const STUCCO = [0xffd76a, 0x8fd0f5, 0x9fe6c4, 0xff9a82, 0xfff1d6, 0xa9dc84, 0xffc49a, 0xc9b8f0, 0xffe9a0, 0xfaf5ea];
const OFFICE_PAL = [0x7cc0ea, 0x7fd6b4, 0xf6cf5a, 0xf59a80, 0xf3ead6, 0x4a6a9e, 0xb5a4e6, 0x4fc3b5];
// a full building: walls + cornice + parapet + roof + rooftop clutter + balconies + shopfront awnings/signs
function building(K, r, o) {
  let { x0, z0, x1, z1 } = r; const R = o.rng, style = o.style, H = o.floors * 4, seed = R() * 10;
  const isOff = style.startsWith('office');
  if (isOff) (S.offices || (S.offices = [])).push({ ...r, H, podium: !!o.podium, detail: o.detail, shop: o.shop });
  const tint = style === 'stucco' ? new T.Color(STUCCO[Math.floor(R() * STUCCO.length)]) : style === 'brick' ? new T.Color(0xffffff).multiplyScalar(.85 + R() * .2) : new T.Color(OFFICE_PAL[Math.floor(R() * OFFICE_PAL.length)]);
  const WB = isOff ? K.curtain : K[style];
  let y0 = 0;
  let y2 = 0, rU = null;
  if (isOff && o.podium) {
    // architecture pass: podium with a glazed street lobby, tower set back above it (separate RNG: lot sequence unchanged)
    const R2 = rngf(Math.floor(seed * 1e5) + 77), lw = Math.min(11, Math.max(7, (Array.isArray(o.shop) && o.shop[0] ? z1 - z0 : x1 - x0) * .42));
    const pw = walls(K.stucco, x0, z0, x1, z1, 0, 4.4, { fh: 4.4, floors: 1, seed, shop: o.shop || 'all', color: 0xf1e4cb, bay: 4, cut: Array.isArray(o.shop) ? { n: o.shop, w: lw, top: 4.0 } : null });
    K.trim.rbox(x1 - x0 + .7, .5, z1 - z0 + .7, .2, (x0 + x1) / 2, 4.6, (z0 + z1) / 2, 0, 0xf4efe6, 1);
    const F = pw.find(q => q.f.cutA !== undefined); if (F) lobby(K, F, lw, seed, R2);
    const sb = 1.2 + R2() * 1.6, w0 = x1 - x0, d0 = z1 - z0;
    if (w0 > 12 && d0 > 12) { terrace(K, { x0, z0, x1, z1 }, sb, R2); x0 += sb; z0 += sb; x1 -= sb; z1 -= sb; }
    y0 = 4.4;
    if (H > 40 && R2() < .6) { y2 = 4.4 + Math.round((H - 4.4) * (.55 + R2() * .15) / 4) * 4; const s2 = 1.4 + R2() * 1.2; if (x1 - x0 > 10 + 2 * s2 && z1 - z0 > 10 + 2 * s2) rU = { x0: x0 + s2, z0: z0 + s2, x1: x1 - s2, z1: z1 - s2 }; else y2 = 0; }
  }
  const fl = walls(WB, x0, z0, x1, z1, y0, y2 || H, isOff ? { fh: 4, seed, color: tint, bay: 2.6 + R() * 1.8, facW: y0 } : { fh: 4, seed, shop: o.shop, color: tint, bay: style === 'brick' ? 3.0 : 3.4 });
  if (rU) { const R3 = rngf(Math.floor(seed * 1e5) + 91), bw2 = 2.6 + R3() * 1.8; walls(WB, rU.x0, rU.z0, rU.x1, rU.z1, y2, H, { fh: 4, seed, color: tint, bay: bw2, facW: y0 });
    officeDress(K, { x0, z0, x1, z1 }, y2, y0, seed, tint, R3, -1); terrace(K, { x0, z0, x1, z1 }, rU.x0 - x0, R3, y2 + 1.4);
    x0 = rU.x0; z0 = rU.z0; x1 = rU.x1; z1 = rU.z1; }
  if (isOff) officeDress(K, { x0, z0, x1, z1 }, H, y2 || y0, seed, tint, R, o.detail);
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const hip = style === 'stucco' && o.floors <= 5 && R() < .45;
  if (!isOff) { K.trim.box(w + .7, .45, d + .7, cx, H - .1, cz, 0, 0xeee7da); if (o.floors > 1) K.trim.box(w + .3, .22, d + .3, cx, 4.05, cz, 0, 0xe6dccb); K.trim.box(w + .4, .7, d + .4, cx, .35, cz, 0, 0xcfc6b6); }
  if (hip) { hipRoof(K.tiles, x0, z0, x1, z1, H + .1, new T.Color(0xffffff).multiplyScalar(.85 + R() * .25)); }
  else {
    cap(K.roofing, x0, z0, x1, z1, H, 0xffffff);
    const pc = K.trim, pt = .3, ph = 1;
    pc.box(w, ph, pt, cx, H + ph / 2, z0 + pt / 2, 0, tint); pc.box(w, ph, pt, cx, H + ph / 2, z1 - pt / 2, 0, tint);
    pc.box(pt, ph, d, x0 + pt / 2, H + ph / 2, cz, 0, tint); pc.box(pt, ph, d, x1 - pt / 2, H + ph / 2, cz, 0, tint);
    if (o.detail >= 0) {
      const n = 1 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) { const ax = x0 + 2 + R() * (w - 4), az = z0 + 2 + R() * (d - 4); K.dark.box(1.6 + R(), 1.1, 1.2 + R(), ax, H + .55, az, 0, 0xb8bcc2); }
      if (!isOff && R() < .75) { const nt = 1 + Math.floor(R() * 2); for (let i = 0; i < nt; i++) { const tx = x0 + 2.5 + R() * (w - 5), tz = z0 + 2.5 + R() * (d - 5);
        K.dark.add(new T.CylinderGeometry(.75, .75, 1.5, 12), M4(tx, H + 1.55, tz), 0x9aa0a6); K.dark.box(1.4, .8, .12, tx, H + .4, tz, 0, 0x555a60); K.dark.box(.12, .8, 1.4, tx, H + .4, tz, 0, 0x555a60); } }
      if (R() < .5) { const ax = x0 + 1.5 + R() * (w - 3), az = z0 + 1.5 + R() * (d - 3), ah = 3 + R() * 5; K.dark.add(new T.CylinderGeometry(.05, .07, ah, 5), M4(ax, H + ah / 2, az), 0x9a9a9a); }
      if (R() < .6) walls(WB, cx - 1.6, cz - 1.4, cx + 1.6, cz + 1.4, H, H + 3, { noWin: true, color: isOff ? tint.clone().multiplyScalar(.85) : tint });
      if (!isOff || R() < .8) cap(K.roofing, cx - 1.6, cz - 1.4, cx + 1.6, cz + 1.4, H + 3, 0xdddddd);
    }
  }
  // balconies (residential, near ring only)
  if (style === 'stucco' && o.detail > 0 && R() < .65) {
    const alt = R() < .5, glassRail = R() < .3;
    for (const F of fl) {
      if (F.nb < 2) continue; const n = F.f.n, tx = (F.f.p1[0] - F.f.p0[0]) / F.len, tz = (F.f.p1[1] - F.f.p0[1]) / F.len, ry = Math.atan2(n[0], n[1]);
      for (let f = 1; f < o.floors; f++) for (let i = 0; i < F.nb; i++) {
        if (alt && (i + f) % 2) continue; const s = F.pad + (i + .5) * F.bw, px = F.f.p0[0] + tx * s + n[0] * .5, pz = F.f.p0[1] + tz * s + n[1] * .5, bwid = F.bw * .8, y = f * 4 + .82;
        K.trim.add(new T.BoxGeometry(bwid, .14, 1.0), M4(px, y, pz, ry), 0xe8e1d4);
        K.rail.add(new T.BoxGeometry(bwid, 1.0, .04), M4(px + n[0] * .48, y + .57, pz + n[1] * .48, ry));
        if (glassRail) K.rail.add(new T.BoxGeometry(.04, 1.0, 1.0), M4(px - tx * bwid / 2, y + .57, pz - tz * bwid / 2, ry));
      }
    }
  }
  // shopfronts: signs + awnings + wall lanterns on the street face
  if (o.shop && o.shop !== 'all' && o.detail > 0) {
    const F = fl.find(q => q.shop); if (F) {
      const n = F.f.n, tx = (F.f.p1[0] - F.f.p0[0]) / F.len, tz = (F.f.p1[1] - F.f.p0[1]) / F.len, ry = Math.atan2(n[0], n[1]);
      for (let i = 0; i < F.nb; i += 2) {
        const nbs = Math.min(2, F.nb - i), s = F.pad + (i + nbs / 2) * F.bw, wdt = nbs * F.bw - .3, px = F.f.p0[0] + tx * s, pz = F.f.p0[1] + tz * s;
        K.signs.add(signGeo(Math.min(wdt * .8, 6.5), .62, Math.floor(R() * 16)), M4(px + n[0] * .1, 3.68, pz + n[1] * .1, ry));
        if (R() < .7) { const col = new T.Color([0xb8322a, 0x1f5c4a, 0x24476b, 0xc58b2a, 0x6b2d4a, 0x2e7f7a][Math.floor(R() * 6)]);
          K.awning.add(awningGeo(wdt, 1.5), M4(px + n[0] * .05, 3.3, pz + n[1] * .05, ry), col, [R() < .6 ? 1 : 0, 0, 0, 0]); }
        K.lanterns.push({ x: px - tx * (wdt / 2 + .1) + n[0] * .05, y: 2.6, z: pz - tz * (wdt / 2 + .1) + n[1] * .05, ry });
        if (R() < .5) K.pots.push({ x: px + tx * wdt * .42 + n[0] * .7, z: pz + tz * wdt * .42 + n[1] * .7, ry: R() * 6 });
      }
    }
  }
}
// architecture pass: glazed street lobby cut into the podium face: stone floor, lit ceiling cove + pendants, coloured
// back wall with a lit logo plate, reception desk, lift doors, planters, bevelled entrance canopy with downlights.
// It sits inside the lot footprint (the building collider), so nothing changes for walking.
const LOBBY_WALL = [0x9fe0c8, 0xa9d4f0, 0xf6e39a, 0xf7b39b, 0xc9b8f0];
function lobby(K, F, lw, seed, R) {
  const f = F.f, len = F.len, tx = (f.p1[0] - f.p0[0]) / len, tz = (f.p1[1] - f.p0[1]) / len, sc = (f.cutA + f.cutB) / 2, D = 6.2;
  const cx = f.p0[0] + tx * sc, cz = f.p0[1] + tz * sc, ry = Math.atan2(f.n[0], f.n[1]);
  const L = (x, y, z) => M4(cx + Math.cos(ry) * x + Math.sin(ry) * z, y, cz - Math.sin(ry) * x + Math.cos(ry) * z, ry);
  const col = LOBBY_WALL[Math.floor(R() * LOBBY_WALL.length)];
  K.trim.add(new T.BoxGeometry(lw, .04, D), L(0, .02, -D / 2), 0xf1e4cb);
  for (let i = 1; i < 4; i++) K.wood.add(new T.BoxGeometry(lw - .2, .045, .06), L(0, .021, -i * D / 4), 0x9aa3ad);
  K.trim.add(new T.BoxGeometry(lw, .12, D), L(0, 4.0, -D / 2), 0xf4efe6);
  K.trim.add(new T.BoxGeometry(lw, 4.0, .14), L(0, 2.0, -D), col);
  for (const sx of [-1, 1]) K.trim.add(new T.BoxGeometry(.14, 4.0, D), L(sx * lw / 2, 2.0, -D / 2), 0xf4efe6);
  K.warm.add(new T.BoxGeometry(lw - .8, .05, .22), L(0, 3.9, -.7)); K.warm.add(new T.BoxGeometry(lw - .8, .05, .22), L(0, 3.9, -D + .5));
  K.warm.add(new RoundedBoxGeometry(2.6, .62, .08, 1, .2), L(0, 2.85, -D + .1));
  for (const sx of [-1, 0, 1]) { K.warm.add(new T.SphereGeometry(.26, 10, 7), L(sx * lw / 3.2, 3.0, -D / 2 + .3)); K.dark.add(new T.CylinderGeometry(.015, .015, .75, 4), L(sx * lw / 3.2, 3.55, -D / 2 + .3), 0x8d949b); }
  K.wood.add(new RoundedBoxGeometry(3.3, 1.02, .82, 1, .24), L(0, .53, -D + 1.9), 0xc49a6c);
  K.trim.add(new RoundedBoxGeometry(3.5, .09, .98, 1, .04), L(0, 1.07, -D + 1.9), 0xf4efe6);
  K.warm.add(new T.BoxGeometry(3.1, .05, .02), L(0, .22, -D + 1.48));
  for (const sx of [-1, 1]) { K.steel.add(new T.BoxGeometry(1.15, 2.4, .05), L(sx * (lw / 2 - 1.35), 1.2, -D + .1)); K.trim.add(new RoundedBoxGeometry(1.5, 2.7, .1, 1, .04), L(sx * (lw / 2 - 1.35), 1.35, -D + .06), 0xb59f7a);
    K.trim.add(new RoundedBoxGeometry(.72, .62, .72, 1, .2), L(sx * (lw / 2 - .65), .31, -1.1), 0xf1e4cb); K.white.add(new T.SphereGeometry(.42, 8, 6), L(sx * (lw / 2 - .65), .92, -1.1), 0x6cc070);
    K.white.add(new T.CylinderGeometry(.32, .32, .42, 18), L(sx * 1.1, .21, -2.3), sx > 0 ? 0xff7a66 : 0xffc857); }
  // glazing: clear glass, mullions, transom, double door with push bars
  K.lobbyGlass.add(new T.PlaneGeometry(lw, 4.0), L(0, 2.0, -.06));
  const nm = Math.max(3, Math.round(lw / 1.7)); for (let i = 0; i <= nm; i++) { const x = -lw / 2 + i * lw / nm; if (Math.abs(x) < 1.25 && i !== 0 && i !== nm) continue; K.dark.add(new T.BoxGeometry(.09, 4.0, .14), L(x, 2.0, -.06), 0x22304f); }
  K.dark.add(new T.BoxGeometry(lw, .1, .14), L(0, 3.0, -.06), 0x22304f); for (const x of [-1.2, 0, 1.2]) K.dark.add(new T.BoxGeometry(.1, 3.0, .16), L(x, 1.5, -.05), 0x22304f);
  for (const x of [-.6, .6]) K.steel.add(new T.BoxGeometry(.9, .05, .06), L(x, 1.05, .03));
  // canopy (bevelled cantilever) with downlights and a gold nose
  K.white.add(new RoundedBoxGeometry(lw + 1.4, .34, 2.5, 1, .15), L(0, 4.16, 1.22), 0xf4efe6);
  K.white.add(new RoundedBoxGeometry(lw + 1.45, .1, .14, 1, .04), L(0, 4.12, 2.44), 0xffc857);
  for (let i = 0; i < 4; i++) K.warm.add(new T.CylinderGeometry(.16, .16, .03, 8), L(-lw / 2 + (i + .5) * lw / 4, 3.98, 1.25));
  K.lanterns.push({ x: cx + Math.cos(ry) * (lw / 2 + .45) + Math.sin(ry) * .05, y: 2.6, z: cz - Math.sin(ry) * (lw / 2 + .45) + Math.cos(ry) * .05, ry });
}
// podium / setback roof terrace: timber deck, glass rail, planters with round bushes, striped umbrellas
function terrace(K, r, sb, R, yTop) {
  const y = yTop ?? 4.86, { x0, z0, x1, z1 } = r, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  K.wood.add(new T.BoxGeometry(w, .06, d), M4(cx, y - .03, cz), 0xc9a27a);
  for (const [px, pz, rw, rd] of [[cx, z0 + .12, w, .04], [cx, z1 - .12, w, .04], [x0 + .12, cz, .04, d], [x1 - .12, cz, .04, d]]) { K.lobbyGlass.add(new T.BoxGeometry(rw, 1.0, rd), M4(px, y + .5, pz)); K.white.add(new RoundedBoxGeometry(Math.max(rw, .1), .08, Math.max(rd, .1), 1, .03), M4(px, y + 1.03, pz), 0xf4efe6); }
  const n = Math.min(3, Math.max(2, Math.floor(w / 7)));
  for (let i = 0; i < n; i++) { const px = x0 + (i + .5) * w / n; for (const pz of [z0 + sb * .5, z1 - sb * .5]) { if (R() < .35) continue;
    K.trim.add(new RoundedBoxGeometry(1.1, .6, .7, 1, .2), M4(px, y + .3, pz), 0xf1e4cb); K.white.add(new T.SphereGeometry(.4, 8, 6), M4(px, y + .8, pz, 0, 1.45, .85, 1), 0x6cc070); } }
  for (let i = 0; i < 2; i++) { if (R() < .3) continue; const px = x0 + w * (.25 + .5 * i), pz = R() < .5 ? z0 + sb * .5 : z1 - sb * .5;
    K.steel.add(new T.CylinderGeometry(.04, .04, 2.3, 6), M4(px, y + 1.15, pz));
    const cg = new T.ConeGeometry(1.25, .45, 12, 1, true).toNonIndexed(), ca = new Float32Array(cg.attributes.position.count * 3), c1 = new T.Color(R() < .5 ? 0xff7a66 : 0x7cc8f0), c2 = new T.Color(0xf4efe6);
    for (let v = 0; v < cg.attributes.position.count; v++) { const c = Math.floor(v / 3) % 2 ? c1 : c2; ca.set([c.r, c.g, c.b], v * 3); } cg.setAttribute('color', new T.BufferAttribute(ca, 3));
    K.white.add(cg, M4(px, y + 2.45, pz)); }
}
// movie pass: architectural dressing for office towers: rounded corner piers, floor ledges or vertical fins by style,
// a bevelled crown with a lit reveal, louvred plant screen, optional spire. All merged into existing batches (0 new draws).
function officeDress(K, r, H, y0, seed, tint, R, detail) {
  const { x0, z0, x1, z1 } = r, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, st = Math.floor(((seed * .731) % 1) * 4);
  const pier = tint.clone().multiplyScalar(st === 3 ? .7 : 1.08), hh = H - y0, sg = detail > 0 ? 2 : 1;   // far rings: 1-segment chamfers (tri budget)
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) K.trim.rbox(.9, hh + .2, .9, .3, x, y0 + hh / 2, z, 0, pier, sg);
  if (st === 0 || st === 3) { const step = st === 0 ? 4 : 8, lc = pier.clone().multiplyScalar(.96); for (let y = y0 + step; y < H - .5; y += step) { if (detail > 0) K.trim.rbox(w + .5, .28, d + .5, .1, cx, y, cz, 0, lc, 1); else K.trim.box(w + .5, .28, d + .5, cx, y, cz, 0, lc); } }
  if (st === 2 && detail >= 0) {
    for (const f of FACES(x0, z0, x1, z1)) { const len = Math.hypot(f.p1[0] - f.p0[0], f.p1[1] - f.p0[1]), n = Math.max(2, Math.round(len / 3.2)), tx = (f.p1[0] - f.p0[0]) / len, tz = (f.p1[1] - f.p0[1]) / len;
      for (let i = 1; i < n; i++) { const s = i * len / n; K.trim.box(.22, hh, .55, f.p0[0] + tx * s + f.n[0] * .27, y0 + hh / 2, f.p0[1] + tz * s + f.n[1] * .27, Math.atan2(f.n[0], f.n[1]), pier); } }
  }
  // crown: overhanging bevelled cap + lit reveal + plant screen with louvres
  K.trim.rbox(w + 1.1, .55, d + 1.1, .22, cx, H + 1.15, cz, 0, pier, sg);
  K.warm.box(w + .7, .12, d + .7, cx, H + .82, cz);
  if (detail >= 0) {
    const sw = Math.min(w - 4, 9), sd = Math.min(d - 4, 7);
    if (sw > 2 && sd > 2) { for (let i = 0; i <= 8; i++) { const yy = H + 1.6 + i * .3; K.dark.box(sw, .08, .12, cx, yy, cz - sd / 2, 0, 0x8d949b); K.dark.box(sw, .08, .12, cx, yy, cz + sd / 2, 0, 0x8d949b); K.dark.box(.12, .08, sd, cx - sw / 2, yy, cz, 0, 0x8d949b); K.dark.box(.12, .08, sd, cx + sw / 2, yy, cz, 0, 0x8d949b); }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.dark.box(.18, 2.7, .18, cx + sx * sw / 2, H + 2.75, cz + sz * sd / 2, 0, 0x6c737a); }
    if (R() < .35 && H > 36) { K.steel.add(new T.CylinderGeometry(.08, .35, 9, 8), M4(cx, H + 5.5, cz)); K.warm.add(new T.SphereGeometry(.28, 10, 8), M4(cx, H + 10.1, cz)); }
  }
}
function awningGeo(w, dep) {
  const dy = .55, pos = [], uv = [], hw = w / 2, s = w / .32;
  const q = (a, b, c, d, ua, ub) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); uv.push(ua, 0, ub, 0, ub, 1, ua, 0, ub, 1, ua, 1); };
  q([-hw, -dy, dep], [hw, -dy, dep], [hw, 0, 0], [-hw, 0, 0], 0, s);
  q([-hw, -dy - .32, dep], [hw, -dy - .32, dep], [hw, -dy, dep], [-hw, -dy, dep], 0, s);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}

/* ---------------- city ---------------- */
function lotRect(o, aC, w, dF, dep) {
  const al = [Math.abs(o[1]), Math.abs(o[0])];
  const ax = [al[0] * (aC - w / 2) + o[0] * dF, al[0] * (aC + w / 2) + o[0] * (dF + dep)], az = [al[1] * (aC - w / 2) + o[1] * dF, al[1] * (aC + w / 2) + o[1] * (dF + dep)];
  return { x0: Math.min(...ax), x1: Math.max(...ax), z0: Math.min(...az), z1: Math.max(...az) };
}
function buildCity(K) {
  const R = rngf(1207);
  const sides = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  // ring 1: the 44 legacy city-block lots (centres at +-168, step 30), now a continuous street wall with shopfronts
  for (const o of sides) for (let a = -150; a <= 150; a += 30) {
    const corner = Math.abs(a) === 150, wTot = corner ? 22 : 29, split = !corner && R() < .5;
    const parts = split ? [[a - wTot / 4, wTot / 2], [a + wTot / 4, wTot / 2]] : [[a, wTot]];
    for (const [ac, w] of parts) {
      const dep = 18 + R() * 10, r = lotRect(o, ac, w, 156, dep), pick = R();
      const style = pick < .58 ? 'stucco' : pick < .72 ? 'brick' : 'office';
      const floors = style.startsWith('office') ? 9 + Math.floor(R() * 7) : 4 + Math.floor(R() * 5);
      building(K, r, { rng: R, style, floors, shop: [-o[0], -o[1]], detail: 1, podium: true });
    }
  }
  // rings 2 and 3 (no ring on the north: that is the waterfront)
  for (const [dF, step, fl0, fl1, ofs] of [[198, 32, 5, 13, 16], [238, 36, 6, 22, 0]]) for (const o of sides) {
    if (o[1] === -1) continue;
    for (let a = -dF - 10 + ofs; a <= dF + 10; a += step) {
      if (o[0] !== 0 && a < -200) continue;
      const w = step - 3 - R() * 3, dep = 20 + R() * 12, r = lotRect(o, a, w, dF + R() * 3, dep), pick = R();
      const style = pick < .5 ? 'stucco' : pick < .62 ? 'brick' : 'office';
      const floors = style.startsWith('office') ? fl0 + 4 + Math.floor(R() * (fl1 - fl0)) : fl0 + Math.floor(R() * 4);
      building(K, r, { rng: R, style, floors, detail: 0 });
    }
  }
  // waterfront: low pavilions along the north promenade + harbour lights
  for (let a = -180; a <= 180; a += 45) building(K, lotRect([0, -1], a, 12, 200, 6), { rng: R, style: 'stucco', floors: 1, detail: 0, shop: 'all' });
}

/* ---------------- ground, roads, sea ---------------- */
function rectFrame(o, i) { const s = new T.Shape(); s.moveTo(-o, -o); s.lineTo(o, -o); s.lineTo(o, o); s.lineTo(-o, o); s.closePath(); if (i) { const h = new T.Path(); h.moveTo(-i, -i); h.lineTo(-i, i); h.lineTo(i, i); h.lineTo(i, -i); h.closePath(); s.holes.push(h); } return s; }
function flat(shape, y, seg) { const g = new T.ShapeGeometry(shape, seg || 12); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; }
function buildGround(add) {
  const M = S.mats;
  // outer city floor (stops at the sea wall on the north)
  const outer = new T.Shape(); outer.moveTo(-1400, 212); outer.lineTo(1400, 212); outer.lineTo(1400, -1400); outer.lineTo(-1400, -1400); outer.closePath();
  const hole = new T.Path(); hole.moveTo(-142, -142); hole.lineTo(-142, 142); hole.lineTo(142, 142); hole.lineTo(142, -142); hole.closePath(); outer.holes.push(hole);
  const mk = (g, m, name, recv = true) => { const me = new T.Mesh(g, m); me.receiveShadow = recv; me.name = 'world-' + name; me.userData.part = 'world'; add(me); return me; };
  mk(flat(outer, 0), M.city, 'city-floor');
  const SWB = new Batch(); SWB.add(flat(rectFrame(142, 136), .02)); SWB.add(flat(rectFrame(124, 118), .02)); add(SWB.mesh(M.sidewalk, { cast: false, name: 'sidewalks' }));
  const RDB = new Batch(); RDB.add(flat(rectFrame(136, 124), -.08));
  const lawn = rectFrame(118); const el = new T.Path(); el.absellipse(0, 0, 112, 103, 0, Math.PI * 2, true); lawn.holes.push(el);
  mk(flat(lawn, 0, 96), M.lawn, 'lawn');
  const pl = new T.Shape(); pl.absellipse(0, 0, 112, 103, 0, Math.PI * 2, false); const PP = new Batch(); PP.add(flat(pl, .01, 128));
  for (const [x, z, w, d] of [[0, 110.5, 14, 15], [0, -110.5, 14, 15], [115, 0, 6, 14], [-115, 0, 6, 14]]) { const g = new T.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); PP.add(g, M4(x, .012, z)); }
  add(PP.mesh(M.plaza, { cast: false, name: 'plaza' }));
  // fix loop 2 (orchestrator): bevelled granite edging kerb where the plaza meets the lawn (swept rounded profile, 1 draw)
  { const prof = [[-.2, 0], [-.2, .09], [-.17, .135], [-.1, .15], [.1, .15], [.17, .135], [.2, .09], [.2, 0]], N = 512, pos = [], nor = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) { const t = i / N * Math.PI * 2, x = Math.cos(t) * 112, z = Math.sin(t) * 103, tx = -Math.sin(t) * 112, tz = Math.cos(t) * 103, tl = Math.hypot(tx, tz), nx = tz / tl, nz = -tx / tl;
      prof.forEach(([o, y], k) => { pos.push(x + nx * o, y, z + nz * o); const a = k > 0 && k < prof.length - 1 ? Math.atan2(y - .07, o) : (o < 0 ? Math.PI : 0); nor.push(nx * Math.cos(a), Math.sin(a), nz * Math.cos(a)); uv.push(0, 0); }); }
    const P = prof.length; for (let i = 0; i < N; i++) { const t = (i + .5) / N * Math.PI * 2, x = Math.cos(t) * 112, z = Math.sin(t) * 103; if ((Math.abs(x) < 7.6 && Math.abs(z) > 90) || (Math.abs(z) < 7.6 && Math.abs(x) > 100)) continue; for (let k = 0; k < P - 1; k++) { const a = i * P + k, b2 = a + P; idx.push(a, b2, a + 1, a + 1, b2, b2 + 1); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const kb = mk(g, M.curb, 'plaza-kerb'); kb.castShadow = false;
    // straight granite edging where the lawn meets the inner sidewalk and along the 4 gate approaches (gaps for the paths)
    const KS = new T.Shape(); KS.moveTo(-.12, -.06); KS.lineTo(.12, -.06); KS.lineTo(.12, .06); KS.lineTo(-.12, .06); KS.closePath();
    const LB = new Batch(), run = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0); if (len < .5) return; const e = new T.ExtrudeGeometry(KS, { depth: len, bevelEnabled: true, bevelThickness: .03, bevelSize: .035, bevelSegments: 2 }); e.translate(0, 0, -len / 2);
      LB.add(e, M4((x0 + x1) / 2, .07, (z0 + z1) / 2, Math.atan2(x1 - x0, z1 - z0))); };
    const E = 117.85;
    for (const sg of [-1, 1]) { run(-E, sg * E, -7.6, sg * E); run(7.6, sg * E, E, sg * E); run(sg * E, -E, sg * E, -7.6); run(sg * E, 7.6, sg * E, E);
      for (const sx of [-1, 1]) { run(sx * 7.12, sg * 102.6, sx * 7.12, sg * 117.7); run(sg * 111.8, sx * 7.12, sg * 117.7, sx * 7.12); } }
    add(LB.mesh(M.curb, { cast: false, name: 'lawn-kerbs' })); }
  const lot = new T.PlaneGeometry(36, 32); lot.rotateX(-Math.PI / 2); lot.translate(102, .035, 62); RDB.add(lot);
  // back streets
  const BS = RDB;
  BS.add(flat(rectFrame(196, 186), .03));
  for (const r of [[-236, 226, 236, 236], [226, -196, 236, 236], [-236, -196, -226, 236]]) { const g = new T.PlaneGeometry(r[2] - r[0], r[3] - r[1]); g.rotateX(-Math.PI / 2); BS.add(g, M4((r[0] + r[2]) / 2, .03, (r[1] + r[3]) / 2)); }
  add(BS.mesh(M.road, { cast: false, name: 'roads' }));
  // bevelled curbs on both road edges
  const CB = new T.Shape(); CB.moveTo(-.15, -.14); CB.lineTo(.15, -.14); CB.lineTo(.15, 0); CB.lineTo(-.15, 0); CB.closePath();
  const KB = new Batch();
  for (const e of [124, 136]) for (const s of [-1, 1]) {
    const len = e * 2 + .3, g = new T.ExtrudeGeometry(CB, { depth: len, bevelEnabled: true, bevelThickness: .03, bevelSize: .04, bevelSegments: 2 }); g.translate(0, 0, -len / 2);
    const off = e === 124 ? -.15 : .15;
    KB.add(g, M4(s * (e + off), .04, 0)); KB.add(g, M4(0, .04, s * (e + off), Math.PI / 2));
  }
  add(KB.mesh(M.curb, { cast: false, name: 'curbs' }));
  // sea + sea wall + promenade railing
  const sea = new T.PlaneGeometry(4000, 1800, 1, 1); sea.rotateX(-Math.PI / 2); sea.translate(0, -1.3, -212 - 900);
  const sm = mk(sea, M.sea, 'sea'); sm.userData.noAO = true;
  S.K.concrete.box(2900, 1.6, .8, 0, -.6, -212.4); S.K.rail.box(2900, 1.0, .04, 0, .6, -211.6);
}

/* ---------------- stadium ---------------- */
function stadiumParams() { const st = C.refs.stadium; return { sp: st.superellipse, GW: .15 }; }
// quad strip along the bowl for one profile edge (k0,y0)->(k1,y1); visible side normal = cross(dt, ds)
function sweep(B, t0, t1, n, k0, y0, k1, y1, o = {}) {
  const sp = S.sp, pos = new Float32Array((n + 1) * 2 * 3), nor = new Float32Array((n + 1) * 2 * 3), uv = new Float32Array((n + 1) * 2 * 2);
  let arc = 0, prev = null; const e = 1e-3;
  for (let i = 0; i <= n; i++) {
    const t = t0 + (t1 - t0) * i / n, a = sp(t, k0), b = sp(t, k1);
    if (prev) arc += Math.hypot(a[0] - prev[0], a[1] - prev[1]); prev = a;
    const ta = sp(t + e, (k0 + k1) / 2), tb = sp(t - e, (k0 + k1) / 2); const dt = new T.Vector3(ta[0] - tb[0], 0, ta[1] - tb[1]).normalize();
    const ds = new T.Vector3(b[0] - a[0], y1 - y0, b[1] - a[1]).normalize(); const nn = new T.Vector3().crossVectors(dt, ds).normalize();
    pos.set([a[0], y0, a[1], b[0], y1, b[1]], i * 6); nor.set([nn.x, nn.y, nn.z, nn.x, nn.y, nn.z], i * 6);
    const u = arc / (o.u || 4); uv.set([u, o.v0 ?? 0, u, o.v1 ?? 1], i * 4);
  }
  const idx = []; for (let i = 0; i < n; i++) { const a = i * 2, b = (i + 1) * 2; idx.push(a, b, b + 1, a, b + 1, a + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(idx);
  return B.add(g, null, o.col);
}
function profile(B, t0, t1, n, pts, o) { for (let i = 0; i < pts.length - 1; i++) sweep(B, t0, t1, n, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], o); }
function endCap(B, t, pts) {
  const sh = new T.Shape(pts.map(p => new T.Vector2(p[0], p[1])));
  for (const flip of [false, true]) {
    const g = new T.ShapeGeometry(sh), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = p.getX(i), y = p.getY(i), q = S.sp(t, k); p.setXYZ(i, q[0], y, q[1]); }
    if (flip) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const tmp = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = tmp; } }
    g.computeVertexNormals(); B.add(g);
  }
}
// seat rows on a tread: back (alpha-tested seat silhouettes) + pan, aisles every ~14 segments
function seatRow(B, t0, t1, n, kBack, y, list, tier) {
  const sp = S.sp, seatW = .72, kf = kBack - .028;
  const runs = []; let s = 0; for (let i = 1; i <= n; i++) if (i % 14 === 0 || i === n) { runs.push([s, i - (i === n ? 0 : 1)]); s = i; }
  for (const [a, b] of runs) {
    if (b - a < 2) continue; const ta = t0 + (t1 - t0) * a / n, tb = t0 + (t1 - t0) * b / n, m = b - a;
    sweep(B, ta, tb, m, kBack - .004, y + .3, kBack - .012, y + .95, { u: seatW, v0: .5, v1: 1, col: S.seatCol });
    sweep(B, ta, tb, m, kf, y + .45, kBack - .006, y + .45, { u: seatW, v0: 0, v1: .5, col: S.seatCol });
    if (list) { let arc = 0, prev = sp(ta, kf); for (let i = 1; i <= m * 4; i++) { const t = ta + (tb - ta) * i / (m * 4), q = sp(t, kf); arc += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q;
      if (arc >= seatW) { arc -= seatW; const c = sp(t, (kf + kBack) / 2); list.push(c[0], y + .45, c[1], Math.atan2(-c[0], -c[1]), tier); } } }
  }
}
/* ---------- walk-in lower bowl (2026-12-16) ---------- */
// t-range algebra: full ranges minus cut lists
function subR(R, cuts) {
  let out = R.map(r => r.slice());
  for (const c of cuts) { const nx = []; for (const r of out) { if (c[1] <= r[0] || c[0] >= r[1]) { nx.push(r); continue; } if (c[0] > r[0]) nx.push([r[0], c[0]]); if (c[1] < r[1]) nx.push([c[1], r[1]]); } out = nx; }
  return out.filter(r => r[1] - r[0] > 1e-5);
}
function interR(A, B) { const out = []; for (const a of A) for (const b of B) { const q = [Math.max(a[0], b[0]), Math.min(a[1], b[1])]; if (q[1] - q[0] > 1e-5) out.push(q); } return out; }
const segN = (r, N) => Math.max(2, Math.ceil(N * (r[1] - r[0]) / (SL.TB - SL.TA)));
// top surface profile (k, y) from k0 to k1 along rows (or aisle half steps), with vertical steps
function topProfile(k0, k1, aisle) {
  const f = k => k >= SL.KTOP ? SL.DECK : aisle ? SL.aisleY(k) : SL.rowY(SL.rowIdx(k));
  const bs = []; for (let i = 0; i <= 2 * SL.NROW; i++) bs.push(SL.K0 + i * SL.DK / 2); bs.push(SL.KTOP);
  const pts = [[k0, f(k0 + 1e-6)]]; let y = pts[0][1];
  for (const b of bs) { if (b <= k0 + 1e-6 || b >= k1 - 1e-6) continue; const y2 = f(b + 1e-6); if (Math.abs(y2 - y) > 1e-6) { pts.push([b, y], [b, y2]); y = y2; } }
  pts.push([k1, y]); return pts;
}
function seatRowR(B, ranges, kBack, y, list, tier) {
  const sp = S.sp, seatW = .72, kf = kBack - .028;
  for (const [ta, tb] of ranges) {
    const m = segN([ta, tb], 240); if (tb - ta < 1e-4) continue;
    sweep(B, ta, tb, m, kBack - .004, y + .3, kBack - .012, y + .95, { u: seatW, v0: .5, v1: 1, col: S.seatCol });
    sweep(B, ta, tb, m, kf, y + .45, kBack - .006, y + .45, { u: seatW, v0: 0, v1: .5, col: S.seatCol });
    if (list) { let arc = seatW * .5, prev = sp(ta, kf); for (let i = 1; i <= m * 6; i++) { const t = ta + (tb - ta) * i / (m * 6), q = sp(t, kf); arc += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q;
      if (arc >= seatW) { arc -= seatW; const c = sp(t, (kf + kBack) / 2); list.push(c[0], y + .45, c[1], Math.atan2(-c[0], -c[1]), tier); } } }
  }
}
function buildLowerBowl(CB, SB, seats) {
  const N = 240, full = [[SL.TA, SL.TB]], AIS = SL.AISLES, PB = new Batch(), RB = new Batch();
  const rise = 0xd5d0c6, isA = t => !!SL.inRanges(t, AIS);
  // front wall (pitch side, .875 high so the owner can hop onto row 1), cut at the front vomitories
  for (const r of subR(full, SL.FV_R)) sweep(CB, r[0], r[1], segN(r, N), 0, 0, 0, SL.Y0, { col: 0xcfcac0 });
  const cutFor = i => [...AIS, ...(i <= 3 ? SL.FV_R : []), ...(i >= 8 && i <= 12 ? SL.MV_R : [])];
  const E = []; for (let i = 0; i < SL.NROW; i++) E.push(subR(full, cutFor(i)));
  for (let i = 0; i < SL.NROW; i++) {
    const k0 = i === 0 ? 0 : SL.K0 + i * SL.DK, k1 = SL.K0 + (i + 1) * SL.DK, y = SL.rowY(i), yN = i < SL.NROW - 1 ? SL.rowY(i + 1) : SL.DECK;
    for (const r of E[i]) sweep(CB, r[0], r[1], segN(r, N), k0, y, k1, y, {});
    // riser at k1 = front face of row i+1 (or the back wall): over E[i+1] where row i exists, else from the tunnel ceiling
    const up = i < SL.NROW - 1 ? E[i + 1] : subR(full, AIS);
    for (const q of interR(up, E[i])) sweep(CB, q[0], q[1], segN(q, N), k1, y, k1, yN, { col: rise });
    if (i === 3) for (const q of interR(up, SL.FV_R)) sweep(CB, q[0], q[1], 4, k1, SL.FV_CEIL, k1, yN, { col: rise });
    if (i === 12) for (const q of interR(up, SL.MV_R)) sweep(CB, q[0], q[1], 4, k1, SL.soffit(k1), k1, yN, { col: rise });
    // seats (no seats on the mid-vomitory floor row)
    seatRowR(SB, i === 7 ? subR(E[i], SL.MV_R) : E[i], k1, y, seats, 0);
  }
  // stepped aisles: two half steps per row, yellow nosings, centre handrail on posts
  const hY = k => SL.Y0 + (k - SL.K0) * SL.DY / SL.DK + SL.DY / 4;
  for (const r of AIS) {
    const n = 3;
    for (let h = 0; h < 2 * SL.NROW; h++) {
      const ka = h === 0 ? 0 : SL.K0 + h * SL.DK / 2, kb = SL.K0 + (h + 1) * SL.DK / 2, y = SL.Y0 + h * SL.DY / 2, yN = h < 2 * SL.NROW - 1 ? y + SL.DY / 2 : SL.DECK;
      sweep(CB, r[0], r[1], n, ka, y, kb, y, {}); sweep(CB, r[0], r[1], n, kb, y, kb, yN, { col: rise });
      if (h > 0) sweep(PB, r[0], r[1], n, ka, y + .004, ka + .0035, y + .004, { col: 0xd9b23a });
      // aisle side faces where the aisle half step stands above the row tread next to it
      if (h % 2 === 1) for (const te of [r[0], r[1]]) { const out = te === r[0] ? r[0] - 1e-4 : r[1] + 1e-4; if (isA(out) || !SL.inBowlT(out)) continue;
        const i = h >> 1; const cutHere = cutFor(i).some(c => out >= c[0] && out <= c[1]) && !AIS.some(c => out >= c[0] && out <= c[1]); if (cutHere) continue;
        endCap(CB, te, [[ka, SL.rowY(i)], [kb, SL.rowY(i)], [kb, y], [ka, y]]); }
    }
    sweep(CB, r[0], r[1], n, SL.KTOP, SL.DECK, SL.KF, SL.DECK, {});
    const tc = (r[0] + r[1]) / 2, a = S.sp(tc, SL.K0 + .02), b = S.sp(tc, SL.KTOP - .02), ya = hY(SL.K0 + .02) + .9, yb = hY(SL.KTOP - .02) + .9;
    const L = Math.hypot(b[0] - a[0], yb - ya, b[1] - a[1]), mid = new T.Vector3((a[0] + b[0]) / 2, (ya + yb) / 2, (a[1] + b[1]) / 2);
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(b[0] - a[0], yb - ya, b[1] - a[1]).normalize());
    RB.add(new T.CylinderGeometry(.03, .03, L, 8), new T.Matrix4().compose(mid, q, new T.Vector3(1, 1, 1)));
    for (let k = SL.K0 + .06; k < SL.KTOP - .02; k += SL.DK * 2.5) { const p = S.sp(tc, k), yy = SL.aisleY(k); RB.add(new T.CylinderGeometry(.025, .025, hY(k) + .9 - yy, 6), M4(p[0], (yy + hY(k) + .9) / 2, p[1])); }
  }
  // deck behind the top row (between aisles)
  for (const r of subR(full, AIS)) sweep(CB, r[0], r[1], segN(r, N), SL.KTOP, SL.DECK, SL.KF, SL.DECK, {});
  // vomitory trench + tunnel walls (cut faces follow the neighbour's profile: rows or the aisle beside them)
  const wallAt = (t, pts) => endCap(CB, t, pts.filter((p, i) => !i || Math.abs(p[0] - pts[i - 1][0]) > 1e-7 || Math.abs(p[1] - pts[i - 1][1]) > 1e-7));
  for (const r of SL.FV_R) {
    for (const [te, out] of [[r[0], r[0] - 1e-4], [r[1], r[1] + 1e-4]]) {
      const pr = topProfile(0, SL.KPF, isA(out)); wallAt(te, [[0, 0], [0, SL.Y0], ...pr, [SL.KPF, SL.FV_CEIL], [SL.KI, SL.FV_CEIL], [SL.KI, 0]]);
    }
    sweep(CB, r[0], r[1], 6, 0, .006, SL.KI, .006, { col: 0xb8b3aa });                     // trench + tunnel floor
    sweep(CB, r[0], r[1], 6, SL.KI, SL.FV_CEIL, SL.KPF, SL.FV_CEIL, { col: 0xc9c4ba });      // tunnel ceiling (faces down)
  }
  for (const r of SL.MV_R) {
    for (const [te, out] of [[r[0], r[0] - 1e-4], [r[1], r[1] + 1e-4]]) {
      const pr = topProfile(SL.KMV0, SL.KPM, isA(out)); wallAt(te, [[SL.KMV0, SL.MEZZ], ...pr, [SL.KPM, SL.soffit(SL.KPM)], [SL.KM, SL.soffit(SL.KM)], [SL.KM, SL.MEZZ]]);
      wallAt(te, [[SL.KI, SL.MEZZ_UNDER], [SL.KM, SL.MEZZ_UNDER], [SL.KM, SL.MEZZ], [SL.KI, SL.MEZZ]]);
    }
    sweep(CB, r[0], r[1], 6, SL.K0 + 8 * SL.DK, SL.MEZZ, SL.KM, SL.MEZZ, {});                // trench floor
    sweep(CB, r[0], r[1], 6, SL.KM, SL.MEZZ_UNDER, SL.KI, SL.MEZZ_UNDER, { col: 0xc9c4ba }); // bridge underside over the ground concourse
  }
  // end caps at the south gap: the stand section with the concourse (ground + upper) left open
  for (const t of [SL.TA, SL.TB]) wallAt(t, [[0, 0], [0, SL.Y0], ...topProfile(0, SL.KF, false), [SL.KF, SL.soffit(SL.KF)], [SL.KI, SL.soffit(SL.KI)], [SL.KI, 0]]);
  S.aisleMeshes = [PB, RB];
}
/* ---------- movie pass 2026-12-28: layered facade + designed entrances ---------- */
// door portal frames (same placement rule as interiors/index.js markers: 1.6 u behind the trigger, facing the approach)
function portalSpots() { return DOORS.map(d => ({ d, x: d.x - 1.6 * Math.sin(d.ry), z: d.z - 1.6 * Math.cos(d.ry), ry: d.ry })); }
// t ranges along the facade that are free of gates, lift bridges, stair towers and door portals
function facadeRanges(PORT, pad = 4.6) {
  const N = 720, out = []; let cur = null;
  const gate = SL.GATE_R.map(r => [r[0] - .012, r[1] + .012]), xb = SL.XBRIDGE_R.map(r => [r[0] - .03, r[1] + .03]);
  const towers = [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4].map(t => S.sp(t, 1.32));
  for (let i = 0; i < N; i++) {
    const t0 = SL.TA + (SL.TB - SL.TA) * i / N, t1 = SL.TA + (SL.TB - SL.TA) * (i + 1) / N, tm = (t0 + t1) / 2, q = S.sp(tm, 1.2);
    const ok = !SL.inRanges(SL.tnorm(tm), gate) && !SL.inRanges(SL.tnorm(tm), xb) && !towers.some(c => Math.hypot(c[0] - q[0], c[1] - q[1]) < 7.6) && !PORT.some(P => Math.hypot(P.x - q[0], P.z - q[1]) < pad);
    if (ok) { if (cur) cur[1] = t1; else { cur = [t0, t1]; out.push(cur); } } else cur = null;
  }
  return out.filter(r => r[1] - r[0] > .004);
}
function facadeLayers(PORT) {
  const K = S.K, R = facadeRanges(PORT), n = r => Math.max(2, Math.ceil((r[1] - r[0]) * 90));
  for (const r of R) {
    // stone plinth: two steps up to the glass, inside the facade collision band (k 1.12 - 1.2)
    sweep(K.white, r[0], r[1], n(r), 1.2, .22, 1.2, 0, { col: 0xd9d1c2 }); sweep(K.white, r[0], r[1], n(r), 1.162, .22, 1.2, .22, { col: 0xebe5d8 });
    sweep(K.white, r[0], r[1], n(r), 1.162, .44, 1.162, .22, { col: 0xd9d1c2 }); sweep(K.white, r[0], r[1], n(r), 1.118, .44, 1.162, .44, { col: 0xebe5d8 });
    // projecting canopy (soffit downlight strip, teal fascia line)
    sweep(K.white, r[0], r[1], n(r), 1.115, 5.95, 1.275, 5.95, { col: 0xf3f1ec }); sweep(K.white, r[0], r[1], n(r), 1.275, 5.6, 1.115, 5.6, { col: 0xe6e2da });
    sweep(K.white, r[0], r[1], n(r), 1.275, 5.95, 1.275, 5.6, { col: 0xf3f1ec });
    sweep(K.accent, r[0], r[1], n(r), 1.2765, 5.9, 1.2765, 5.8, {});
    sweep(K.warm, r[0], r[1], n(r), 1.215, 5.59, 1.2, 5.59, {});
    // slab ledges on the glass at the deck and roof-bridge levels
    for (const y of [9.9, 14.2]) { sweep(K.white, r[0], r[1], n(r), 1.118, y + .22, 1.152, y + .22, { col: 0xf3f1ec }); sweep(K.white, r[0], r[1], n(r), 1.152, y + .22, 1.152, y, { col: 0xeae6df }); sweep(K.white, r[0], r[1], n(r), 1.152, y, 1.118, y, { col: 0xd8d4cc }); }
  }
}
// a double glass door set (frames, glass, push bars, pull handles, transom) on the local plane z = 0, facing local +z
function doorSet(K, P, o = {}) {
  const W = o.w || 3.5, Hd = o.hd || 2.7, Ht = o.ht || 3.85, ry = P.ry, cs = Math.cos(ry), sn = Math.sin(ry);
  const at = (x, y, z) => [P.x + cs * x + sn * z, y, P.z - sn * x + cs * z];
  const bx = (B, w, h, d, x, y, z, col) => { const q = at(x, y, z); B.box(w, h, d, q[0], q[1], q[2], ry, col); };
  const cyl = (B, r, len, x, y, z, rot, col) => { const q = at(x, y, z); const g = new T.CylinderGeometry(r, r, len, 10); if (rot === 'x') g.rotateZ(Math.PI / 2); B.add(g, M4(q[0], q[1], q[2], ry), col); };
  const leaf = 1.2, side = (W - 2 * leaf) / 2, FR = 0x2c3138;
  // glass: leaves, sidelights, transom (lit lobby behind)
  for (const s of [-1, 1]) { bx(K.doorGlass, leaf - .14, Hd - .34, .025, s * leaf / 2, .22 + (Hd - .34) / 2 + .03, 0); bx(K.doorGlass, side - .1, Hd - .1, .025, s * (leaf + side / 2), Hd / 2, -.03); }
  bx(K.doorGlass, W - .1, Ht - Hd - .12, .025, 0, (Hd + Ht) / 2, -.03);
  // frames: outer stiles, meeting stiles, top/kick rails, transom bar
  for (const s of [-1, 1]) {
    bx(K.dark, .09, Hd, .1, s * .045, Hd / 2, .02, FR); bx(K.dark, .09, Hd, .1, s * (leaf - .045), Hd / 2, .02, FR);
    bx(K.dark, leaf, .22, .1, s * leaf / 2, .11, .02, FR); bx(K.dark, leaf, .09, .1, s * leaf / 2, Hd - .045, .02, FR);
    bx(K.dark, .1, Ht, .12, s * (W / 2 - .05), Ht / 2, 0, FR);
    // push bar (with standoffs) and long pull handle at the meeting stile
    cyl(K.steel, .028, leaf - .32, s * leaf / 2, 1.05, .12, 'x'); for (const e of [-1, 1]) bx(K.steel, .05, .05, .1, s * leaf / 2 + e * (leaf / 2 - .2), 1.05, .07);
    cyl(K.steel, .022, 1.0, s * .16, 1.15, .14); for (const e of [-1, 1]) bx(K.steel, .04, .04, .1, s * .16, 1.15 + e * .42, .08);
  }
  bx(K.dark, W, .1, .12, 0, Hd + .05, 0, FR); bx(K.dark, W, .1, .12, 0, Ht - .05, 0, FR);
  return { at, bx, cyl };
}
function buildPortals(K) {
  const LOBBY = { 'media-center': 'vestibule', 'owner-office': 'slim', 'locker-room': 'slim', suites: 'slim' };
  for (const P of portalSpots()) {
    const { at, bx } = doorSet(K, P), ry = P.ry, kind = LOBBY[P.d.id] || 'slim';
    const rb = (B, w, h, d, r, x, y, z, col) => { const q = at(x, y, z); B.rbox(w, h, d, r, q[0], q[1], q[2], ry, col); };
    const STONE = 0xece4d4, NAVY = 0x1b2540;
    // surround: bevelled jambs + head, a lit sign on the head, a recessed reveal behind the glass
    for (const s of [-1, 1]) rb(K.trim, .56, 4.85, 1.0, .12, s * 2.03, 2.42, .02, STONE);
    rb(K.trim, 4.62, .98, 1.0, .12, 0, 4.36, .02, STONE);
    { const q = at(0, 4.36, .535); K.dress.add(dressGeo(3.9, .61, 'door-' + P.d.id), M4(q[0], q[1], q[2], ry)); }
    bx(K.dark, 3.56, 3.9, .08, 0, 1.95, -.46, 0x3b3328);
    // canopy with downlights and tie rods, teal nose line
    rb(K.white, 5.5, .32, 2.9, .12, 0, 5.12, 1.2, 0xf4f2ee); bx(K.accent, 5.4, .08, .02, 0, 5.12, 2.66);
    for (const x of [-1.6, 0, 1.6]) { const q = at(x, 4.95, 1.5); K.warm.add(new T.CylinderGeometry(.15, .15, .03, 14), M4(q[0], q[1], q[2])); }
    for (const s of [-1, 1]) { const a = new T.Vector3(...at(s * 2.4, 5.25, 2.45)), b = new T.Vector3(...at(s * 2.4, 6.7, -.3)), m = a.clone().add(b).multiplyScalar(.5), L = a.distanceTo(b);
      K.steel.add(new T.CylinderGeometry(.03, .03, L, 6), new T.Matrix4().compose(m, new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize()), new T.Vector3(1, 1, 1))); }
    // threshold: two shallow granite steps (8 cm) + mat; wall sconces; planters with clipped shrubs
    rb(K.white, 5.7, .05, 3.0, .02, 0, .025, 1.5, 0xcfc8bc); rb(K.white, 4.7, .09, 2.2, .03, 0, .045, 1.1, 0xe2dccf); bx(K.dark, 2.5, .012, 1.3, 0, .096, .75, 0x2b2d30);
    for (const s of [-1, 1]) { bx(K.dark, .3, .62, .06, s * 2.62, 2.65, .55, NAVY); rb(K.warm, .2, .46, .14, .05, s * 2.62, 2.65, .62);
      rb(K.trim, .95, .72, .95, .16, s * 3.25, .36, .55, 0xb7a58d); const q = at(s * 3.25, 1.05, .55); K.shrub.add(new T.IcosahedronGeometry(.55, 2), M4(q[0], q[1], q[2], 0, 1, .9, 1)); }
    if (kind === 'vestibule') {
      // media center: a clad entrance block projecting from the stadium glass (inside the facade collision band)
      rb(K.trim, 6.6, 6.4, 3.4, .3, 0, 3.2, -2.2, 0xe9e2d5);
      rb(K.accent, 6.7, .3, 3.5, .1, 0, 6.35, -2.2); for (const s of [-1, 1]) rb(K.trim, .7, 6.5, .7, .25, s * 3.35, 3.25, -.6, 0xf4efe6);
    } else {
      // free-standing portals: return walls + a roof cap so the door reads as an entrance pavilion, not a slab
      for (const s of [-1, 1]) rb(K.trim, .3, 4.85, 1.6, .1, s * 2.15, 2.42, -.85, 0xdcd3c2);
      rb(K.white, 4.7, .3, 2.0, .1, 0, 4.98, -.6, 0xf4f2ee);
    }
  }
}
function buildStadium(add) {
  const M = S.mats, sp = S.sp, refs = C.refs, GW = .15, tA = Math.PI / 2 + GW, tB = Math.PI / 2 - GW + Math.PI * 2, N = 240;
  const seats = [];
  S.seatCol = new T.Color(0x17c3b2);
  const CB = new Batch(), SB = new Batch(), LB = new Batch();
  // lower bowl (walk-in stadium 2026-12-16): 16 raked rows from src/stadium-layout.js, low front wall, vomitory cuts,
  // stepped aisles, trench and tunnel walls, concourse-open end caps. Physics reads the same layout numbers.
  buildLowerBowl(CB, SB, seats);
  for (const r of subR([[tA, tB]], SL.AISLES)) sweep(LB, r[0], r[1], segN(r, N), 1.02, 8.75, 1.02, 9.85, { u: 70 });
  for (const r of SL.AISLES) sweep(LB, r[0], r[1], 2, 1.0225, 9.02, 1.0225, 9.85, { u: 70 });
  // stadium inner floor between pitch run-off and bowl front (concrete moat)
  add(CB.mesh(M.concrete, { name: 'bowl' })); add(SB.mesh(M.seat, { name: 'seats-lower' }));
  if (S.aisleMeshes) { const [PB, RB] = S.aisleMeshes; const pm = PB.mesh(M.nosing || (M.nosing = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .55, vertexColors: true })), { cast: false, name: 'aisle-nosing' }); if (pm) { pm.userData.noAO = true; add(pm); } add(RB.mesh(M.steel, { name: 'aisle-rails' })); }
  const adMap = S.adTex;
  S.ledMat = adMap ? new T.MeshBasicMaterial({ map: adMap, toneMapped: false, color: 0xdddddd }) : refs.ledM;
  { const lm = LB.mesh(S.ledMat, { cast: false, name: 'led-ribbon' }); lm.userData.noAO = true; add(lm); }
  // upper tiers (visibility mirrors refs.upper[i].visible, which the game drives from S.seatLvl)
  for (let L = 1; L <= 3; L++) {
    const kL = .55 + .15 * L, top = [12, 15.2, 18.4][L - 1], kf = kL - .075, kb = kL + .075;
    const ub = new Batch(), us = new Batch(), ul = new Batch(), un = new Batch(), ur = new Batch();
    if (!S.ledRibbon) S.ledRibbon = ledMaterial(0);
    // the board side behind the scoreboard keeps tier 3 open
    const ranges = L === 3 ? [[tA, Math.PI * 1.5 - .3], [Math.PI * 1.5 + .3, tB]] : [[tA, tB]];
    for (const [r0, r1] of ranges) {
      const nn = Math.max(8, Math.round(N * (r1 - r0) / (tB - tA)));
      const uf = top - 1.2 - 1.6;
      if (L === 1) { profile(ub, r0, r1, nn, [[kf, uf], [kf, top - 1.2 + 1.05], [kf + .012, top - 1.2 + 1.05], [kf + .012, top - 1.2]], {}); sweep(ul, r0, r1, nn, kf - .004, uf + .2, kf - .004, uf + 1.45, { u: 70 }); }
      else { profile(ub, r0, r1, nn, [[kf + .02, uf - .02], [kf - .002, uf - .02], [kf - .006, uf + .1], [kf - .006, top - 1.32], [kf - .002, top - 1.2], [kf + .01, top - 1.2]], { col: 0xf4efe6 });   // architecture pass: bevelled tier fascia
        sweep(ur, r0, r1, nn, kf - .0075, uf + .28, kf - .0075, top - 1.48, { u: 1 }); }   // animated LED ribbon (club palette)
      const UT = SL.UTIERS[L - 1], AIS = UT.aisles.filter(a => a[0] >= r0 && a[1] <= r1), FREE = subR([[r0, r1]], AIS);
      for (let r = 0; r < 4; r++) {
        const kc = kL + (r - 1.5) * .0375, y = top + (r - 1.5) * .8, k0 = kc - .01875, k1 = kc + .01875;
        sweep(ub, r0, r1, nn, k0, y, k1, y, {});
        for (const fr of FREE) sweep(ub, fr[0], fr[1], Math.max(2, Math.round(nn * (fr[1] - fr[0]) / (r1 - r0))), k1, y, k1, r < 3 ? y + .8 : y + 1.1, { col: 0xd5d0c6 });
        // aisle half steps (two .4 m steps per row) with yellow nosings
        for (const a of AIS) { sweep(ub, a[0], a[1], 2, kc, y, kc, y + .4, { col: 0xd5d0c6 }); sweep(ub, a[0], a[1], 2, kc, y + .4, k1, y + .4, {}); sweep(ub, a[0], a[1], 2, k1, y + .4, k1, r < 3 ? y + .8 : y + 1.1, { col: 0xd5d0c6 });
          { const PB = un; sweep(PB, a[0], a[1], 2, kc - .002, y + .402, kc + .003, y + .402, { col: 0xf2c230 }); sweep(PB, a[0], a[1], 2, k0 - .002, y + .002, k0 + .003, y + .002, { col: 0xf2c230 }); } }
        seatRowR(us, FREE, k1, y, seats, L);
      }
      sweep(ub, r0, r1, nn, kb, top + 1.2 + 1.1, kb + .03, top + 1.2 + 1.1, {});
      sweep(ub, r0, r1, nn, kb + .03, top + 1.2 + 1.1, kb + .03, uf + 3.2, {});
      sweep(ub, r0, r1, nn, kb + .03, uf + 3.2, kf, uf, { col: 0xcfcac0 });
      const cp = [[kf, uf], [kf, top - .15], [kb + .03, top + 2.3], [kb + .03, uf + 3.2]];
      endCap(ub, r0, cp);
      if (r1 === tB) { const k3 = kb - .0375, sl = k => (top - .15) + (k - kf) / (kb + .03 - kf) * 2.45;   // TB end open on row 4 for the lift landing
        endCap(ub, r1, [[kf, uf], [kb + .03, uf + 3.2], [kb + .03, top + 1.2], [k3, top + 1.2], [k3, sl(k3)], [kf, top - .15]]); }
      else endCap(ub, r1, cp);
    }
    const g = new T.Group(); g.name = 'world-upper-' + L; g.userData.part = 'world';
    [ub.mesh(M.concrete, { name: 'upper-' + L }), us.mesh(M.seat, { name: 'upper-seats-' + L }), ul.mesh(S.ledMat, { cast: false, name: 'upper-led' }), un.mesh(M.nosing || M.concrete, { cast: false, name: 'upper-nosing-' + L }), ur.mesh(S.ledRibbon, { cast: false, name: 'upper-ribbon-' + L })].forEach(m => m && g.add(m));
    add(g); S.upper.push(g);
  }
  S.seats = new Float32Array(seats);
  // roof group follows refs.roof.position.y (the roof rises 3.3 per built tier)
  const RG = new T.Group(); RG.name = 'world-roof'; RG.userData.part = 'world'; S.roofG = RG; add(RG);
  const RT = new Batch(), RU = new Batch(), RS = new Batch();
  const n2 = 220, T0 = 0, T1 = Math.PI * 2;
  sweep(RT, T0, T1, n2, .12, 25.4, 1.3, 24.2, { u: 4.2 }); sweep(RU, T0, T1, n2, 1.3, 23.6, .12, 24.9, { u: 6 });
  sweep(RU, T0, T1, n2, .12, 24.9, .12, 25.4, {}); sweep(RU, T0, T1, n2, 1.3, 24.2, 1.3, 23.6, {});
  for (let i = 0; i < 88; i++) {
    const t = i / 88 * Math.PI * 2, a = sp(t, .12), b = sp(t, 1.3), m = sp(t, .7), ry = Math.atan2(b[0] - a[0], b[1] - a[1]), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    RS.add(new T.BoxGeometry(.28, .35, L), M4(m[0], 25.0, m[1], ry, 1, 1, 1, Math.atan2(1.2, L) * -1));
    // architecture pass: the deep plate beams are replaced by the cantilever trusses in buildArch()
  }
  sweep(RS, T0, T1, n2, .115, 24.55, .115, 24.85, { col: 0xffffff });
  RG.add(RT.mesh(M.etfe, { name: 'roof-etfe' })); RG.add(RU.mesh(M.white, { name: 'roof-under' })); RG.add(RS.mesh(M.steel, { name: 'roof-steel' }));
  // facade: concourse glass + twisted steel fins (group scaled to the roof height)
  const FG = new T.Group(); FG.name = 'world-facade'; FG.userData.part = 'world'; S.facG = FG; add(FG);
  const GB = new Batch(); for (const r of subR([[tA, tB]], [...SL.GATE_R, ...SL.XBRIDGE_R])) sweep(GB, r[0], r[1], segN(r, N), 1.12, 23.8, 1.12, 0, { u: 30, v0: 1, v1: 0 });
  for (const r of SL.XBRIDGE_R) { const yb = SL.MEZZ + 2.55; sweep(GB, r[0], r[1], 4, 1.12, 23.8, 1.12, yb, { u: 30, v0: 1, v1: yb / 23.8 }); sweep(GB, r[0], r[1], 4, 1.12, SL.MEZZ - .3, 1.12, 0, { u: 30, v0: (SL.MEZZ - .3) / 23.8, v1: 0 }); }   // lift bridge openings
  for (const r of SL.GATE_R) sweep(GB, r[0], r[1], 8, 1.12, 23.8, 1.12, SL.GATE_H + .35, { u: 30, v0: 1, v1: (SL.GATE_H + .35) / 23.8 }); sweep(GB, tB - Math.PI * 2, tA, 30, 1.12, 23.8, 1.12, 14, { u: 30, v0: 1, v1: .41 }); sweep(GB, tA, tB, N, 1.115, 9.9, 1.115, 23.8, { u: 30, v0: .41, v1: 1 });
  FG.add(GB.mesh(M.glass, { name: 'concourse-glass' }));
  const fins = []; { let arc = 0, prev = sp(0, 1.18); for (let i = 1; i <= 4000; i++) { const t = i / 4000 * Math.PI * 2, q = sp(t, 1.18); arc += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; if (arc >= 2.1) { arc = 0; fins.push(t); } } }
  const fin = new T.BoxGeometry(.2, 1, 1.1); const FI = new T.InstancedMesh(fin, S.mats.fin, fins.length); const o = new T.Object3D();
  const PORT = portalSpots();
  fins.forEach((t, i) => { const q = sp(t, 1.18), q2 = sp(t + .001, 1.18); if (PORT.some(P => Math.hypot(P.x - q[0], P.z - q[1]) < 4.4)) { o.position.set(0, -50, 0); o.scale.set(1e-4, 1e-4, 1e-4); o.updateMatrix(); FI.setMatrixAt(i, o.matrix); return; } const _u = 0, gap = Math.abs(Math.atan2(Math.sin(t - Math.PI / 2), Math.cos(t - Math.PI / 2))) < GW + .01, gate = SL.inRanges(SL.tnorm(t), SL.GATE_R.map(r => [r[0] - .004, r[1] + .004])); if (SL.inRanges(SL.tnorm(t), SL.XBRIDGE_R.map(r => [r[0] - .004, r[1] + .004]))) { o.position.set(0, -50, 0); o.scale.set(1e-4, 1e-4, 1e-4); o.updateMatrix(); FI.setMatrixAt(i, o.matrix); return; } const y0 = gap ? 14 : gate ? SL.GATE_H + .35 : 0;
    o.position.set(q[0], (y0 + 23.8) / 2, q[1]); o.rotation.set(0, Math.atan2(q2[0] - q[0], q2[1] - q[1]) + Math.PI / 2 + Math.sin(t * 9) * .45, 0); o.scale.set(1, 23.8 - y0, 1); o.updateMatrix(); FI.setMatrixAt(i, o.matrix); });
  FI.castShadow = FI.receiveShadow = true; FI.name = 'world-fins'; FG.add(FI); S.finsIM = FI; S.finT = fins;
  facadeLayers(PORT);
  // gateway bridge over the south entrance
  profile(S.K.concrete, tB - Math.PI * 2, tA, 30, [[1.0, 14], [1.25, 14], [1.25, 15.2], [1.0, 15.2], [1.0, 14]], {});
  // corner stair towers (legacy colliders at sp(t,1.32), r 5)
  const TB = new Batch(), TG = new Batch(), TS = new Batch(), TL = new Batch();
  [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4].forEach(t => {
    const [x, z] = sp(t, 1.32);
    TG.add(new T.CylinderGeometry(4.2, 4.2, 28, 32, 1), M4(x, 14, z));
    const n = 150, pos = [], idx = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 6, y = i / n * 26 + .3; for (const r of [4.25, 5.7]) pos.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r); if (i < n) { const b = i * 2; idx.push(b, b + 2, b + 3, b, b + 3, b + 1); } }
    const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); rg.setIndex(idx); rg.computeVertexNormals(); TB.add(rg);
    const rg2 = rg.clone(); rg2.translate(0, -.35, 0); const ix = rg2.index.array; for (let i = 0; i < ix.length; i += 3) { const q = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = q; } rg2.computeVertexNormals(); TB.add(rg2);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; TS.add(new T.BoxGeometry(.18, 28, .7), M4(x + Math.cos(a) * 5.9, 14, z + Math.sin(a) * 5.9, -a)); }
    TS.add(new T.CylinderGeometry(6.1, 6.1, 1.2, 32), M4(x, 28.2, z)); TL.add(new T.CylinderGeometry(6.15, 6.15, .35, 32, 1, true), M4(x, 27.9, z));
  });
  add(TB.mesh(M.concrete, { name: 'tower-ramps' })); S.TG = TG; add(TS.mesh(M.steel, { name: 'tower-fins' })); TL.l.forEach(g => S.K.led.l.push(g));
  // floodlight masts on the roof's inner corners + spots under the roof edge (fixes roof hot spots)
  const MB = new Batch(), heads = [];
  [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sz], i) => {
    const t = Math.atan2(sz, sx), q = sp(t < 0 ? t + Math.PI * 2 : t, .16), hx = q[0], hz = q[1], yaw = Math.atan2(-hx, -hz);
    MB.add(new T.CylinderGeometry(.3, .45, 10, 10), M4(hx, 30.2, hz)); MB.add(new T.BoxGeometry(4.6, 3.2, .35), M4(hx - Math.sin(yaw) * .4, 35.6, hz - Math.cos(yaw) * .4, yaw, 1, 1, 1, -.5));
    heads.push({ x: hx, z: hz, yaw, sx, sz });
  });
  RG.add(MB.mesh(M.steel, { name: 'masts' }));
  S.heads = heads;
  const FB = new Batch(); heads.forEach(h => { for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) FB.add(new T.BoxGeometry(.9, .7, .2), M4(h.x - Math.sin(h.yaw) * .25 + Math.cos(h.yaw) * (c - 1.5) * 1.05, 34.7 + r * .95, h.z - Math.cos(h.yaw) * .25 - Math.sin(h.yaw) * (c - 1.5) * 1.05, h.yaw, 1, 1, 1, -.5)); });
  heads.forEach(h => FB.add(new T.BoxGeometry(5, .4, .9), M4(h.x * .97, 24.15, h.z * .97, h.yaw)));
  const fm = FB.mesh(M.flood, { cast: false, name: 'flood-heads' }); fm.userData.noAO = true; RG.add(fm);
  // fake volumetric cones (night, High+)
  const coneM = new T.ShaderMaterial({ uniforms: { uNight: U.uNight, uOn: { value: 0 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: 'varying float vL; varying vec3 vN; varying vec3 vV; varying float vD; void main(){ vL=uv.y; vec4 w=modelMatrix*vec4(position,1.); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); vD=length(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }',
    // movie pass (cinematics TODO 4): stylized haze: rim-weighted, bright at the lamp, fading along the beam and near the lens
    fragmentShader: 'uniform float uOn; varying float vL; varying vec3 vN; varying vec3 vV; varying float vD; void main(){ float rim=pow(abs(dot(normalize(vN),vV)),1.5); float a=.05*rim*pow(clamp(vL,0.,1.),1.6)*smoothstep(4.,20.,vD)*uOn; gl_FragColor=vec4(vec3(1.,.945,.84)*a,1.); }' });
  const cg = [];
  heads.forEach(h => {
    const from = new T.Vector3(h.x, 35.5, h.z), to = new T.Vector3(h.sx * 6, 0, h.sz * 4), L = from.distanceTo(to);
    const g = new T.CylinderGeometry(1.2, 15, L, 28, 1, true); g.translate(0, -L / 2, 0);
    g.applyMatrix4(new T.Matrix4().compose(from, new T.Quaternion().setFromUnitVectors(new T.Vector3(0, -1, 0), to.clone().sub(from).normalize()), new T.Vector3(1, 1, 1))); cg.push(g);
  });
  { const m = new T.Mesh(mergeGeometries(cg), coneM); m.userData.noAO = true; m.renderOrder = 5; m.frustumCulled = false; m.name = 'world-flood-cone'; RG.add(m); S.cones.push(m); }
  S.coneM = coneM;
  // spots: under the roof inner edge, aimed across the pitch
  // fix loop 1 (visual P1-1): 8 broadcast spots, 2 per mast, cross-throw onto a 2x4 grid (x +-12/+-28, z +-9) for an even pitch
  refs.spots.forEach((s, i) => { const h = heads[i % 4], far = i >= 4; s.userData.base = [h.x * .97 + (far ? -h.sx * 2.5 : 0), 23.4, h.z * .97]; s.angle = .95; s.penumbra = .9; s.target.position.set(h.sx * (far ? 12 : 28), far ? 0 : -3, -h.sz * 9); /* fix loop 2 (N3): outer spots 3 u lower, less stand spill */ s.target.updateMatrixWorld(); });
  // pitch, run-off, goals, nets, corner flags, dugouts, tunnel
  const lines = canvas(2048, 1502, (g, W, H) => {
    const sx = W / 90, sz = H / 66, X = x => (x + 45) * sx, Z = z => (z + 33) * sz; g.clearRect(0, 0, W, H); g.strokeStyle = '#fff'; g.lineWidth = .13 * sx; g.fillStyle = '#fff';
    g.strokeRect(X(-35), Z(-23), 70 * sx, 46 * sz); g.beginPath(); g.moveTo(X(0), Z(-23)); g.lineTo(X(0), Z(23)); g.stroke();
    g.beginPath(); g.ellipse(X(0), Z(0), 6.1 * sx, 6.1 * sz, 0, 0, 7); g.stroke();
    for (const s of [-1, 1]) {
      const gx = s * 35; g.strokeRect(Math.min(X(gx), X(gx - s * 11)), Z(-13.5), 11 * sx, 27 * sz); g.strokeRect(Math.min(X(gx), X(gx - s * 3.7)), Z(-6.2), 3.7 * sx, 12.4 * sz);
      g.beginPath(); g.ellipse(X(gx - s * 7.3), Z(0), .18 * sx, .18 * sz, 0, 0, 7); g.fill();
      g.save(); g.beginPath(); g.rect(s < 0 ? X(-24) : 0, 0, s < 0 ? W : X(24), H); g.clip(); g.beginPath(); g.ellipse(X(gx - s * 7.3), Z(0), 6.1 * sx, 6.1 * sz, 0, 0, 7); g.stroke(); g.restore();
      for (const zz of [-1, 1]) { g.beginPath(); g.ellipse(X(gx), Z(zz * 23), .7 * sx, .7 * sz, 0, 0, 7); g.stroke(); }
    }
    g.beginPath(); g.ellipse(X(0), Z(0), .18 * sx, .18 * sz, 0, 0, 7); g.fill();
  });
  const lt = ctex(lines, false); lt.anisotropy = 16;
  const pitchMat = (key, cx, cz, w, h, sw, linesTex) => patch(A.pbr('Grass004', { color: 0x3e8a3f, roughness: 1, worldUV: 2.4, macro: { scale: 9, strength: .12 } }), key, sh => {
    if (linesTex) sh.uniforms.uLines = { value: linesTex };
    inj(sh, 'f', 'common', (linesTex ? 'uniform sampler2D uLines;' : '') + GLSL_N);
    inj(sh, 'f', 'map_fragment', `{ vec2 p=vWPosM.xz-vec2(${cx.toFixed(1)},${cz.toFixed(1)}); float sx=mod(floor((p.x+${(w / 2).toFixed(1)})/${sw.toFixed(1)}),2.), sz=mod(floor((p.y+${(h / 2).toFixed(1)})/${sw.toFixed(1)}),2.);
      diffuseColor.rgb*=vec3(.86,1.,.8)*(sx>.5?1.14:.88)*(sz>.5?1.03:.97);
      ${linesTex ? 'float lm=texture2D(uLines,vec2((p.x+45.)/90.,1.-(p.y+33.)/66.)).r; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.9),lm*.95);' : ''} }`);
    inj(sh, 'f', 'roughnessmap_fragment', `roughnessFactor=max(roughnessFactor,.93);`); // fix loop 1 (P1-1): no stripe gloss, near-Lambertian grass
  });
  S.mats.pitch = pitchMat('pitch', 0, 0, 70, 46, 5, lt); toonify(S.mats.pitch, { detail: .5, ao: 1, brush: .05, spec: .6, sat: 1, gloss: 0 });
  for (const k of ['pitch']) if (S.mats[k].normalScale) S.mats[k].normalScale.set(.35, .35);
  const pg = new T.PlaneGeometry(90, 66); pg.rotateX(-Math.PI / 2); pg.translate(0, .06, 0); const pm = new T.Mesh(pg, S.mats.pitch); pm.receiveShadow = true; pm.name = 'world-pitch'; add(pm);
  S.mats.train = pitchMat('train', 30, -100, 30, 20, 2.5, null);
  const tg = new T.PlaneGeometry(30, 20); tg.rotateX(-Math.PI / 2); tg.translate(30, .07, -100); const tm = new T.Mesh(tg, S.mats.train); tm.receiveShadow = true; tm.name = 'world-training-pitch'; add(tm);
  const WB = new Batch(), NB = new Batch();
  for (const s of [-1, 1]) {
    const gx = s * 35.06, hw = 3.66, gh = 2.44, dB = 2.0, dT = 1.0;
    for (const z of [-hw, hw]) { WB.add(new T.CylinderGeometry(.07, .07, gh, 10), M4(gx, gh / 2, z)); WB.add(new T.CylinderGeometry(.03, .03, Math.hypot(dB - dT, gh), 6), M4(gx + s * (dB + dT) / 2, gh / 2, z, 0, 1, 1, 1, 0, s * Math.atan2(dB - dT, gh))); }
    WB.add(new T.CylinderGeometry(.07, .07, hw * 2, 10), M4(gx, gh, 0, 0, 1, 1, 1, Math.PI / 2));
    // nets: back (slanted), sides, roof
    const back = new T.PlaneGeometry(hw * 2, Math.hypot(dB - dT, gh)); NB.add(back, M4(gx + s * (dB + dT) / 2, gh / 2, 0, Math.PI / 2, 1, 1, 1, 0, 0).multiply(M4(0, 0, 0, 0, 1, 1, 1, -s * Math.atan2(dB - dT, gh))));
    const roofN = new T.PlaneGeometry(dT, hw * 2); roofN.rotateX(-Math.PI / 2); NB.add(roofN, M4(gx + s * dT / 2, gh, 0));
    for (const z of [-hw, hw]) { const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute([gx, 0, z, gx + s * dB, 0, z, gx + s * dT, gh, z, gx, 0, z, gx + s * dT, gh, z, gx, gh, z], 3)); sg.computeVertexNormals(); NB.add(sg); }
    for (const z of [-23, 23]) { WB.add(new T.CylinderGeometry(.03, .03, 1.6, 6), M4(s * 35, .8, z)); }
  }
  WB.l.forEach(g => S.K.white.l.push(g)); const nm = NB.mesh(M.net, { cast: false, name: 'nets' }); nm.userData.noAO = true; add(nm);
  // dugouts + players' tunnel canopy
  const DB = new Batch(), DG = new Batch();
  // architecture pass: dugouts with curved bevelled canopies + bucket seats; the players' tunnel (the old half-tube sat
  // below the ground) is now a ribbed telescopic canopy behind the ad-board line (z 26.3 to 32) with a framed, lit portal.
  const EX = (shape, depth, bev = .06) => new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 1, curveSegments: 9 });
  const arcShape = (pts, th) => { const sh = new T.Shape(); pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])); for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; sh.lineTo(p[0], p[1] - th); } sh.closePath(); return sh; };
  for (const x of [-9, 9]) {
    const pts = []; for (let i = 0; i <= 14; i++) { const z = 28.6 - i / 14 * 2.15, y = -1.6 + Math.sqrt(16 - (z - 28.6) ** 2); pts.push([z, y + .02]); }
    const g = EX(arcShape(pts, .12), 7.0, .05); g.rotateY(-Math.PI / 2); g.translate(x + 3.5, 0, 0); DB.add(g, null, 0x17c3b2);            // canopy shell (teal toy plastic)
    for (const e of [-1, 0, 1]) { const rib = EX(arcShape(pts, .2), .14, .03); rib.rotateY(-Math.PI / 2); rib.translate(x + e * 3.45 + .07, .04, 0); DB.add(rib, null, 0xf4efe6); }
    DB.rbox(7.2, 2.3, .22, .08, x, 1.15, 28.62, 0, 0x22304f);                                            // back wall (ink navy)
    DB.rbox(7.0, .12, .3, .05, x, 2.18, 28.45, 0, 0xffc857);                                              // gold header strip
    DB.rbox(6.9, .3, .62, .12, x, .26, 28.15, 0, 0xf4efe6);                                               // bench plinth
    for (let i = 0; i < 9; i++) { const sx = x - 3.1 + i * .775; DB.rbox(.56, .12, .48, .06, sx, .48, 28.12, 0, i % 2 ? 0xff7a66 : 0x17c3b2); DB.rbox(.56, .55, .1, .05, sx, .78, 28.4, 0, i % 2 ? 0xff7a66 : 0x17c3b2); }
    for (const e of [-1, 1]) DG.box(.06, 1.9, 2.0, x + e * 3.5, .95, 27.6);
  }
  { const z0 = 26.3, z1 = 32, R = 1.95, spring = .55, ring = (r0, r1) => { const sh = new T.Shape(); sh.moveTo(r1, 0); sh.lineTo(r1, spring); sh.absarc(0, spring, r1, 0, Math.PI, false); sh.lineTo(-r1, 0); sh.lineTo(-r0, 0); sh.lineTo(-r0, spring);
      const h = new T.Path(); sh.absarc(0, spring, r0, Math.PI, 0, true); sh.lineTo(r0, 0); sh.closePath(); return sh; };
    const shell = EX(ring(R - .1, R), z1 - z0 - .4, .05); shell.translate(0, 0, z0 + .2); DB.add(shell, null, 0x17c3b2);
    for (let z = z0 + 1.2; z < z1 - .5; z += 1.25) { const rb = EX(ring(R, R + .14), .16, .04); rb.translate(0, 0, z); DB.add(rb, null, 0xf4efe6); }
    const pf = EX(ring(R - .05, R + .55), .45, .12); pf.translate(0, 0, z0 - .05); DB.add(pf, null, 0xf4efe6);                        // framed portal
    const pg = EX(ring(R + .55, R + .7), .5, .05); pg.translate(0, 0, z0 - .08); DB.add(pg, null, 0xffc857);
    DB.rbox(2.6, .5, .3, .12, 0, spring + R + .85, z0 + .1, 0, 0x22304f);                                  // header plate
    S.K.warm.box(.36, .05, z1 - z0 - .8, 0, spring + R - .14, (z0 + z1) / 2);                              // lit ceiling strip
    for (let z = z0 + .7; z < z1 - .4; z += 1.25) for (const sx of [-1, 1]) S.K.warm.box(.05, .5, .3, sx * (R - .13), spring + .55, z);   // wall wash lights
    S.K.wood.box(1.9, .02, z1 - z0, 0, .075, (z0 + z1) / 2, 0, 0x2a3a4f); S.K.wood.box(.08, .021, z1 - z0, -.98, .076, (z0 + z1) / 2, 0, 0x17c3b2); S.K.wood.box(.08, .021, z1 - z0, .98, .076, (z0 + z1) / 2, 0, 0x17c3b2);
    S.tunnelRib = { z0, R, spring }; }
  DB.l.forEach(g => S.K.white.l.push(g)); DG.l.forEach(g => S.TG.l.push(g)); add(S.TG.mesh(M.glass, { cast: false, name: 'glass' }));
  // scoreboard frame (legacy board plane kept, backing box hidden)
  const SBb = new Batch(); SBb.box(25.4, 10.2, .7, 0, 19, -44.5); SBb.box(.3, 2, .3, -8, 24.6, -44.5); SBb.box(.3, 2, .3, 8, 24.6, -44.5); SBb.l.forEach(g => S.K.dark.l.push(g));
  // housings behind the legacy LED ad boards
  const AH = new Batch(); C.refs.parts('ad-boards').forEach(b => { if (!b.isMesh) return; b.updateMatrix(); const w = b.geometry.parameters.width; const g = new T.BoxGeometry(w + .2, 1.35, .3); const m = b.matrix.clone().multiply(M4(0, -.05, 0)); const dir = new T.Vector3(0, 0, -1).applyQuaternion(b.quaternion); const mm = new T.Matrix4().makeTranslation(dir.x * -.3 * Math.sign(b.position.x || b.position.z), 0, dir.z * -.3); AH.add(g, b.matrix.clone().premultiply(new T.Matrix4().makeTranslation(Math.sign(b.position.x) * .3, -.02, Math.sign(b.position.z) * .3)), 0x1a1d22); });
  AH.l.forEach(g => S.K.dark.l.push(g));
  buildArch(add, PORT);
}

/* ---------------- architecture pass 2026-12-28: structure for the venue (roof, stands, facade) ---------------- */
// User: "make sure better and sophisticated structure now in the buildings and inside the venue" + brief section 14 (cute toy
// style). Visual only: nothing here is walkable or collides; everything sits overhead, inside existing solids/bands, or flush.
const V3 = (x, y, z) => new T.Vector3(x, y, z), YUP = () => new T.Vector3(0, 1, 0);
const lin = h => { const c = new T.Color(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };   // Color() is linear (ColorManagement)
// cylinder between two points
function strut(B, a, b, r, col, seg = 6, open = false) {
  const v = new T.Vector3().subVectors(b, a), L = v.length(); if (L < 1e-3) return;
  B.add(new T.CylinderGeometry(r, r, L, seg, 1, open), new T.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new T.Quaternion().setFromUnitVectors(YUP(), v.normalize()), V3(1, 1, 1)), col);
}
// box (optionally bevelled) between two points; w = across, h = local up
function bar(B, a, b, w, h, col, r = 0, seg = 2) {
  const L = a.distanceTo(b); if (L < 1e-3) return;
  const m = new T.Matrix4().lookAt(a, b, YUP()); m.setPosition(a.clone().add(b).multiplyScalar(.5));
  const g = r > 0 ? new RoundedBoxGeometry(w, h, L, seg, Math.min(r, w / 2 - .002, h / 2 - .002, L / 2 - .002)) : new T.BoxGeometry(w, h, L);
  B.add(g, m, col);
}
// LED ribbon / video screen: unlit, animated in the club palette (teal, gold, coral, sky, mint on navy). No text.
// mode 0 = ribbon (uv.x in metres along the ring, uv.y 0..1), mode 1 = video screen (uv 0..1). Reduced motion: frozen.
function ledMaterial(mode) {
  return new T.ShaderMaterial({
    uniforms: { uTime: U.uTime, uNight: U.uNight, uRM: { value: S.reduced ? 0 : 1 } },
    vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float uTime,uNight,uRM; varying vec2 vU;
vec3 pal(float i){ i=mod(i,5.); return i<1.?${lin(0x17c3b2)}:i<2.?${lin(0xffc857)}:i<3.?${lin(0xff5d5d)}:i<4.?${lin(0x7cc8f0)}:${lin(0x8fe3b0)}; }
void main(){ float t=uTime*uRM; vec2 u=vU; vec3 bg=${lin(0x1b2540)}; vec3 c=bg;
${mode === 0 ? `
 float seg=floor((u.x+t*1.5)/26.), ph=mod(seg+floor(t/7.),3.);
 if(ph<1.){ float ch=fract((u.x-t*5.)/1.6+abs(u.y-.5)*.9); c=mix(bg,pal(floor((u.x-t*5.)/1.6)),step(.5,ch)); }
 else if(ph<2.){ float w=sin(u.x*.32-t*2.4)*.5+.5; c=mix(pal(floor(u.x/9.+t*.3)),pal(floor(u.x/9.+t*.3)+1.),w)*(.55+.45*sin(u.x*1.3+t*3.)); }
 else { vec2 g=vec2(fract(u.x/.5),u.y); float d=length(g-.5); float pulse=.5+.5*sin(floor(u.x/.5)*.7-t*6.); c=mix(bg,pal(floor(u.x/4.)),(1.-smoothstep(.22,.3,d))*(.35+.65*pulse)); }
 c=mix(c,${lin(0xf4efe6)},(1.-smoothstep(.0,.06,u.y))*.0+step(.93,u.y)*.25+step(u.y,.07)*.25);
 float dot=smoothstep(.5,.15,length(fract(vec2(u.x*14.,u.y*9.))-.5)); c*=.72+.28*dot;` : `
 vec2 p=u-vec2(.5,.56); p.x*=1.78; float r=length(p), a=atan(p.y,p.x);
 float rays=step(.5,fract(a/6.2832*12.+t*.25)); c=mix(${lin(0x223a6a)},${lin(0x2c4f8a)},rays);
 c=mix(c,pal(2.+floor(t/3.)),1.-smoothstep(.36,.38,r)); c=mix(c,${lin(0xf4efe6)},1.-smoothstep(.29,.31,r));
 c=mix(c,${lin(0x17c3b2)},1.-smoothstep(.24,.26,r));
 float star=abs(cos(a*2.5+t*.8))*.09+.1; c=mix(c,${lin(0xffc857)},1.-smoothstep(star-.01,star+.01,r));
 float tick=step(u.y,.16); float ch=step(.5,fract((u.x-t*.12)*14.)); c=mix(c,mix(${lin(0x1b2540)},pal(floor((u.x-t*.12)*14.)),ch*.9),tick);
 c=mix(c,${lin(0xffc857)},step(.155,u.y)*step(u.y,.175));
 float px=smoothstep(.5,.2,length(fract(u*vec2(160.,90.))-.5)); c*=.8+.2*px;`}
 gl_FragColor=vec4(c*(1.05+.9*uNight),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
}
// waving cloth (flags, bunting): sway grows away from the attached edge (uv.x for flags, 1-uv.y for pennants)
function clothMaterial(key, pennant) {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .5, vertexColors: true, side: T.DoubleSide });
  return patch(m, 'cloth-' + key, sh => { useU(sh, ['uTime', 'uWind']); inj(sh, 'v', 'common', 'uniform float uTime,uWind;');
    inj(sh, 'v', 'begin_vertex', pennant
      ? `{ float ph=0.;\n#ifdef USE_INSTANCING\nph=instanceMatrix[3].x*.7+instanceMatrix[3].z*.5;\n#endif\n float w=1.-uv.y; transformed+=normal*sin(uTime*3.1+ph)*.09*w*uWind; transformed.y+=sin(uTime*2.3+ph*1.3)*.02*w*uWind; }`
      : `{ float w=uv.x; transformed+=normal*(sin(uv.x*9.-uTime*6.3+position.x*.3+position.z*.3)*.07+sin(uv.x*4.-uTime*3.7)*.04)*w*uWind; transformed.y-=w*w*.03; }`); });
}
const tPlusW = (t, k, m) => SL.tAtArc(SL.arcAtT(t, k) + m, k);
function buildArch(add, PORT) {
  const M = S.mats, sp = S.sp, RG = S.roofG, FG = S.facG, GAPW = .16, GW = .15;
  const inGap = t => Math.abs(Math.atan2(Math.sin(t - Math.PI / 2), Math.cos(t - Math.PI / 2))) < GAPW;
  const P = (t, k, y) => { const q = sp(t, k); return V3(q[0], y, q[1]); };
  const yU = k => 24.9 + (k - .12) / 1.18 * (23.6 - 24.9);          // roof underside (world-roof, before the tier offset)
  const yT = k => 25.4 + (k - .12) / 1.18 * (24.2 - 25.4);          // roof top
  const corner = t => [1, 3, 5, 7].some(i => Math.abs(Math.atan2(Math.sin(t - i * Math.PI / 4), Math.cos(t - i * Math.PI / 4))) < .1);
  S.ledRibbon = S.ledRibbon || ledMaterial(0); S.ledScreen = ledMaterial(1);
  const RW = new Batch(), RY = new Batch(), RL = new Batch(), RC = new Batch(), WRB = new Batch();   // roof: white, webs, ribbon, lamps, cables, accent
  const CREAM = 0xf4efe6, GOLD = 0xffc857, SKY = 0x7cc8f0, CORAL = 0xff7a66, TEAL = 0x17c3b2, NAVY = 0x22304f;
  /* ---- 1. primary cantilever trusses: top chord under the roof skin, deepening toward the facade bearing ---- */
  const NT = 52, KS = [.13, .25, .37, .49, .61, .73, .85, .97, 1.09], dep = k => .32 + 2.1 * Math.pow(Math.max(0, (k - .13) / .96), 1.15);
  const trussT = [];
  for (let i = 0; i < NT; i++) { const t = (i + .5) / NT * Math.PI * 2; if (inGap(t)) continue; trussT.push(t);
    const top = KS.map(k => P(t, k, yU(k) - .06)), bot = KS.map(k => P(t, k, yU(k) - dep(k)));
    for (let j = 0; j < KS.length - 1; j++) { bar(RW, top[j], top[j + 1], .38, .36, CREAM); bar(RW, bot[j], bot[j + 1], .46, .46, CREAM);
      strut(RY, j % 2 ? top[j] : bot[j], j % 2 ? bot[j + 1] : top[j + 1], .09, GOLD, 6, true); }
    KS.forEach((k, j) => strut(RY, top[j], bot[j], .1, GOLD, 6, true));
    // bearing knuckle on the facade ring beam (rounded, toy-chunky)
    RW.rbox(.9, .7, .9, .3, bot[KS.length - 1].x, bot[KS.length - 1].y - .15, bot[KS.length - 1].z, 0, CREAM, 1);
  }
  // compression / edge ring beam over the facade line, purlins between trusses
  profile(RW, 0, Math.PI * 2, 240, [[1.115, 22.0], [1.085, 22.0], [1.085, 22.5], [1.115, 22.5]], { col: CREAM });
  for (const k of [.25, .49, .73, .97]) profile(RW, 0, Math.PI * 2, 220, [[k + .006, yU(k) - .3], [k - .006, yU(k) - .3], [k - .006, yU(k) - .02], [k + .006, yU(k) - .02]], { col: 0xe8e2d6 });
  /* ---- 2. translucent skylight band (inner roof ring): painted polycarbonate panels, glowing softly by day ---- */
  const SKYM = patch(new T.MeshStandardMaterial({ color: 0xf6f3ea, roughness: .35, emissive: 0xfff6e0, emissiveIntensity: 1, side: T.DoubleSide }), 'skylight', sh => {
    useU(sh, ['uNight']); inj(sh, 'f', 'common', 'uniform float uNight; varying vec2 vSU;'); inj(sh, 'v', 'common', 'varying vec2 vSU;'); inj(sh, 'v', 'uv_vertex', 'vSU=uv;');
    inj(sh, 'f', 'emissivemap_fragment', `{ vec2 g=vec2(fract(vSU.x/1.0),fract(vSU.y*4.)); float e=min(min(g.x,1.-g.x)*1.,min(g.y,1.-g.y)*.25); float j=smoothstep(.0,.045,e);
      float cell=.85+.15*sin(floor(vSU.x)*1.7+floor(vSU.y*4.)*2.3); totalEmissiveRadiance*=j*cell*(.38*(1.-uNight)+.05); diffuseColor.rgb*=mix(.55,1.,j); }`); });
  { const SB2 = new Batch(); sweep(SB2, 0, Math.PI * 2, 220, .5, yU(.5) - .015, .14, yU(.14) - .015, { u: 2.4 }); const m = SB2.mesh(SKYM, { cast: false, name: 'roof-skylight' }); m.userData.noAO = true; RG.add(m); }
  /* ---- 3. fascia + gutter at the inner edge (chunky, bevelled) with an LED ribbon on its face ---- */
  profile(RW, 0, Math.PI * 2, 240, [[.15, 23.95], [.112, 23.95], [.1, 24.22], [.1, 25.38], [.11, 25.66], [.15, 25.66]], { col: CREAM });
  profile(RW, 0, Math.PI * 2, 240, [[.1495, 23.94], [.112, 23.94]], { col: TEAL });
  sweep(RL, 0, Math.PI * 2, 240, .0985, 24.38, .0985, 25.2, { u: 1 });
  /* ---- 4. floodlight gantry: catwalk under the fascia, rail, lamp heads every ~3.6 m (bloom at night) ---- */
  const gk = .17, gy = 23.55, lamps = [];
  for (const r of [[GAPW + Math.PI / 2, Math.PI * 2 + Math.PI / 2 - GAPW]]) {
    profile(RW, r[0], r[1], 200, [[gk + .03, gy - .12], [gk - .03, gy - .12], [gk - .03, gy], [gk + .03, gy]], { col: 0xdcd6ca });
    sweep(RW, r[0], r[1], 200, gk - .031, gy + .02, gk - .031, gy + 1.05, { col: 0xdcd6ca });   // toe board / rail panel
    const L0 = 2 * Math.PI * 46; for (let s = 0; s < L0; s += 3.6) { const t = r[0] + (r[1] - r[0]) * s / L0; if (t > r[1]) break; lamps.push(t); }
  }
  { const n = lamps.length, hg = new RoundedBoxGeometry(.95, .62, .42, 1, .14), fg = new T.CircleGeometry(.27, 16); fg.translate(0, 0, .212);
    const HB = new T.InstancedMesh(prep(hg), M.white, n), FL = new T.InstancedMesh(fg, M.flood, n * 2), o = new T.Object3D();
    lamps.forEach((t, i) => { const p = P(t, gk - .02, gy - .45), c = V3(0, 0, 0); o.position.copy(p); o.lookAt(c.x, 0, c.z); o.rotateX(.62); o.updateMatrix(); HB.setMatrixAt(i, o.matrix);
      for (const s of [-1, 1]) { o.updateMatrix(); const m = o.matrix.clone().multiply(new T.Matrix4().makeTranslation(s * .23, 0, 0)); FL.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m); }
      strut(RC, P(t, gk - .02, gy - .2), P(t, gk - .02, gy), .04, 0x8d949b, 5); });
    HB.name = 'world-gantry-lamps'; FL.name = 'world-gantry-lenses'; FL.userData.noAO = true; HB.castShadow = false; FL.castShadow = false; RG.add(HB); RG.add(FL); }
  /* ---- 5. tension masts on the roof crown with stays to the inner edge and the back span (+ waving pennants) ---- */
  const flagG = []; const FLAGC = [TEAL, GOLD, CORAL, SKY];
  trussT.forEach((t, i) => { if (i % 4 !== 1 || corner(t)) return; const km = .8, base = P(t, km, yT(km) - .05), tip = P(t, km, yT(km) + 6.2);
    strut(RW, base, tip, .2, CREAM, 10); RW.add(new T.SphereGeometry(.32, 12, 8), new T.Matrix4().makeTranslation(tip.x, tip.y + .2, tip.z), GOLD);
    for (const [kk, yy] of [[.16, yT(.16) + .05], [.45, yT(.45) + .05], [1.26, yT(1.26) + .05]]) strut(RC, V3(tip.x, tip.y - .3, tip.z), P(t, kk, yy), .035, 0xb9c0c7, 5);
    flagG.push({ x: tip.x, y: tip.y - .2, z: tip.z, ry: Math.atan2(tip.x, tip.z) + Math.PI / 2, col: FLAGC[i % 4] }); });
  /* ---- 6. back span crown band (top layer of the facade) ---- */
  profile(RW, 0, Math.PI * 2, 240, [[1.25, 24.8], [1.31, 24.8], [1.326, 24.42], [1.326, 21.4], [1.31, 20.95], [1.25, 20.95]], { col: CREAM });
  sweep(RW, 0, Math.PI * 2, 240, 1.3275, 23.95, 1.3275, 23.45, { col: GOLD });
  sweep(RW, 0, Math.PI * 2, 240, 1.3275, 22.0, 1.3275, 21.8, { col: TEAL });
  // crown roundels: painted porthole windows in the crown band (cute, readable from the plaza)
  for (let i = 0; i < 96; i++) { const t = (i + .5) / 96 * Math.PI * 2, q = P(t, 1.3262, 22.7), f = SL.frame(t, 1.3262); RW.add(new T.CylinderGeometry(.42, .42, .06, 10), M4(q.x + f.nx * .03, q.y, q.z + f.nz * .03, Math.atan2(f.nx, f.nz), 1, 1, 1, Math.PI / 2), 0x7cc8f0); }
  /* ---- 7. external structural ribs carrying the roof (inside the facade collision band at ground) ---- */
  S.ribT = []; const FR = new Batch(), FA = new Batch(); let arc = 0, prev = sp(0, 1.18), lastRib = -99;
  const blocked = t => { const tn = SL.tnorm(t); if (inGap(t) || corner(t)) return true; if (SL.inRanges(tn, [...SL.GATE_R, ...SL.XBRIDGE_R].map(r => [r[0] - .03, r[1] + .03]))) return true;
    const q = sp(t, 1.18); return PORT.some(Pp => Math.hypot(Pp.x - q[0], Pp.z - q[1]) < 6.5); };
  for (let i = 1; i <= 4000; i++) { const t = i / 4000 * Math.PI * 2, q = sp(t, 1.18); arc += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q;
    if (arc - lastRib < 12.6 || blocked(t)) continue; lastRib = arc;
    const a = P(t, 1.16, 0), b = P(t, 1.272, 23.75), fr = SL.frame(t, 1.16);
    bar(FR, a, b, 1.75, 1.0, CORAL, .4);
    bar(FR, P(t, 1.272, 23.75), P(t, 1.262, 24.3), 1.75, 1.0, CORAL, .4, 1);                             // knee into the crown
    FR.rbox(2.3, .7, 1.25, .3, a.x, .35, a.z, Math.atan2(fr.nx, fr.nz), 0xf1e4cb, 1);                      // plinth shoe
    const kc = y => 1.16 + .112 * y / 23.75 + .0285; bar(FR, P(t, kc(6.6), 6.6), P(t, kc(20.5), 20.5), .42, .08, CREAM, .035, 1);   // gold inlay on the rib face
    S.ribT.push(t);
  }
  if (S.finsIM) { const z = new T.Matrix4().compose(V3(0, -50, 0), new T.Quaternion(), V3(1e-4, 1e-4, 1e-4)); S.finT.forEach((t, i) => { const q = sp(t, 1.18); if (S.ribT.some(rt => { const r = sp(rt, 1.18); return Math.hypot(r[0] - q[0], r[1] - q[1]) < 1.3; })) S.finsIM.setMatrixAt(i, z); }); S.finsIM.instanceMatrix.needsUpdate = true; }
  { const m = FR.mesh(M.white, { name: 'facade-ribs' }); FG.add(m); }
  /* ---- 8. hospitality / suite band between the lower and upper tiers (inner face of the facade over the deck) ---- */
  const tA = Math.PI / 2 + GW, tB = Math.PI / 2 - GW + Math.PI * 2, KB = 1.1105;
  const PB0 = Math.PI * 1.5 - .14, PB1 = Math.PI * 1.5 + .14;    // press box (north, halfway line, under the scoreboard)
  for (const r of subR([[tA, tB]], [[PB0, PB1]])) {
    const g = sweep(S.K.curtain, r[0], r[1], segN(r, 240), KB, 10.02, KB, 13.08, { u: 3.2, v0: 9999, v1: 9999 }); const fa = g.attributes.aFac; for (let i = 0; i < fa.count; i++) fa.setXYZW(i, 3.06, 3.2, .5, 10.02);
    g.attributes.color.array.fill(1);
  }
  const HW = S.K.white, HL = WRB;
  profile(HW, tA, tB, 240, [[KB + .004, 13.08], [KB - .018, 13.08], [KB - .024, 13.2], [KB - .024, 13.42], [KB - .016, 13.52], [KB + .004, 13.52]], { col: CREAM });   // soffit ledge (flush, 13 m)
  profile(HW, tA, tB, 240, [[KB + .004, 14.32], [KB - .012, 14.32], [KB - .016, 14.45], [KB + .004, 14.45]], { col: CREAM });
  sweep(HL, tA, tB, 240, KB - .0125, 13.56, KB - .0125, 14.3, { u: 1 });
  // press box: navy frame, raked glazing, warm desk light
  sweep(HW, PB0, PB1, 30, KB - .004, 9.92, KB - .004, 10.25, { col: NAVY });   // flush sill (the deck stays clear)
  { const g = sweep(S.K.curtain, PB0, PB1, 30, KB - .006, 10.25, KB - .03, 12.9, { u: 2.0, v0: 9999, v1: 9999 }); const fa = g.attributes.aFac; for (let i = 0; i < fa.count; i++) fa.setXYZW(i, 2.65, 2.0, .5, 10.25);
    for (let i = 0; i < 14; i++) { const t = PB0 + (PB1 - PB0) * (i + .5) / 14, q = P(t, KB - .026, 11.05); S.K.warm.add(new T.SphereGeometry(.13, 8, 6), new T.Matrix4().makeTranslation(q.x, q.y, q.z)); }
    sweep(HW, PB0, PB1, 30, KB - .027, 10.86, KB - .027, 10.98, { col: 0xc49a6c }); }   // desk line + lamps behind the raked glass
  for (const t of [PB0, (PB0 + PB1) / 2 - .07, (PB0 + PB1) / 2, (PB0 + PB1) / 2 + .07, PB1]) bar(HW, P(t, KB - .006, 10.25), P(t, KB - .03, 12.9), .2, .16, NAVY, .06);
  profile(HW, PB0, PB1, 30, [[KB + .004, 12.9], [KB - .04, 12.9], [KB - .04, 13.08], [KB + .004, 13.08]], { col: NAVY });
  // upper suite band rides with the roof (RG), so it stays above the highest built tier: painted glazing + ledge + ribbon
  { const UB = RW, CUR = new Batch();
    for (const r of subR([[tA, tB]], [[PB0, PB1]])) { const g = sweep(CUR, r[0], r[1], segN(r, 240), KB, 18.2, KB, 20.9, { u: 3.6, v0: 9999, v1: 9999 }); const fa = g.attributes.aFac; for (let i = 0; i < fa.count; i++) fa.setXYZW(i, 2.7, 3.6, .5, 18.2); }
    profile(UB, tA, tB, 240, [[KB + .004, 17.55], [KB - .016, 17.55], [KB - .022, 17.7], [KB - .022, 18.05], [KB - .014, 18.2], [KB + .004, 18.2]], { col: CREAM });
    profile(UB, tA, tB, 240, [[KB + .004, 20.9], [KB - .014, 20.9], [KB - .02, 21.05], [KB + .004, 21.05]], { col: CREAM });
    RG.add(CUR.mesh(M.curtain, { name: 'suite-band-upper' }));
    sweep(RL, tA, tB, 240, KB - .0225, 17.62, KB - .0225, 18.12, { u: 1 }); }
  if (S.tunnelRib) { const q = S.tunnelRib; WRB.add(new T.PlaneGeometry(2.3, .36), M4(0, q.spring + q.R + .85, q.z0 - .06, Math.PI)); }
  // front vomitory mouths in the bowl: bevelled teal frame + cream jambs + an LED header strip (flush with the riser)
  { const VB = S.K.white, VL = WRB, kp = SL.KPF;
    for (const v of SL.FV) { const [t0, t1] = v.r;
      profile(VB, t0, t1, 6, [[kp + .002, 2.4], [kp - .009, 2.4], [kp - .011, 2.5], [kp - .011, 2.93], [kp - .009, 3.02], [kp + .002, 3.02]], { col: TEAL });
      for (const t of [t0, t1]) bar(VB, P(t, kp - .006, 0), P(t, kp - .006, 2.42), .2, .16, CREAM, .06);
      sweep(VL, tPlusW(t0, kp, .25), tPlusW(t1, kp, -.25), 6, kp - .0115, 2.56, kp - .0115, 2.86, { u: 1 }); }
  }
  /* ---- 9. corner video screens hung from the roof (SW / SE), animated club graphics ---- */
  const VS = new Batch(), VW = RW;
  for (const t of [Math.PI * .75, Math.PI * .25]) { const k = .36, c = P(t, k, 20.6), yaw = Math.atan2(-c.x, -c.z);
    VW.rbox(9.2, 5.4, .6, .28, c.x, c.y, c.z, yaw, NAVY); VW.rbox(9.5, .5, .8, .2, c.x, c.y + 2.85, c.z, yaw, GOLD);
    for (const s of [-1, 1]) strut(VW, V3(c.x + Math.cos(yaw) * s * 3.4, c.y + 3, c.z - Math.sin(yaw) * s * 3.4), V3(c.x + Math.cos(yaw) * s * 3.4, yU(k) - .1, c.z - Math.sin(yaw) * s * 3.4), .06, 0x8d949b);
    const pg = new T.PlaneGeometry(8.5, 4.75); VS.add(pg, M4(c.x + Math.sin(yaw) * .31, c.y, c.z + Math.cos(yaw) * .31, yaw)); }
  { const s = VS.mesh(S.ledScreen, { cast: false, name: 'corner-screens' }); s.userData.noAO = true; RG.add(s); }
  /* ---- 10. flags on the roof masts and the four corner flags; bunting under the facade canopy ---- */
  { const cm = clothMaterial('flag', false), RFB = new Batch(), CF = new Batch(); S.clothM = cm;
    for (const f of flagG) { const g = new T.PlaneGeometry(1.6, .95, 10, 2); g.translate(.8, -.48, 0); RFB.add(g, M4(f.x, f.y, f.z, f.ry), f.col); }
    for (const [x, z, col] of [[-35, -23, CORAL], [35, -23, GOLD], [-35, 23, GOLD], [35, 23, CORAL]]) { const g = new T.PlaneGeometry(.5, .36, 8, 1); g.translate(.25, -.18, 0); CF.add(g, M4(x, 1.6, z, x < 0 ? 0 : Math.PI), col); }
    RG.add(RFB.mesh(cm, { cast: false, name: 'roof-flags' })); add(CF.mesh(cm, { cast: false, name: 'corner-flags' })); }
  { // bunting: pennant strings under the facade canopy nose (y ~5.1, above head and camera height), skipped at gates
    const tri = new T.BufferGeometry(); tri.setAttribute('position', new T.Float32BufferAttribute([-.2, 0, 0, .2, 0, 0, 0, -.42, 0], 3)); tri.setAttribute('uv', new T.Float32BufferAttribute([0, 1, 1, 1, .5, 0], 2)); tri.computeVertexNormals();
    const pts = []; let arc2 = 0, pv = sp(0, 1.268);
    for (let i = 1; i <= 6000; i++) { const t = i / 6000 * Math.PI * 2, q = sp(t, 1.268); arc2 += Math.hypot(q[0] - pv[0], q[1] - pv[1]); pv = q; if (arc2 < .62) continue; arc2 = 0;
      const tn = SL.tnorm(t); if (inGap(t) || corner(t) || SL.inRanges(tn, [...SL.GATE_R, ...SL.XBRIDGE_R].map(r => [r[0] - .02, r[1] + .02])) || PORT.some(Pp => Math.hypot(Pp.x - q[0], Pp.z - q[1]) < 5)) continue;
      pts.push(t); }
    const BI = new T.InstancedMesh(tri, clothMaterial('pennant', true), pts.length), o = new T.Object3D(), col = new T.Color(), BC = [TEAL, GOLD, CORAL, SKY, 0x8fe3b0, CREAM];
    pts.forEach((t, i) => { const q = sp(t, 1.268), f = SL.frame(t, 1.268), sag = .28 * Math.pow(Math.sin(Math.PI * ((i % 9) + .5) / 9), 1); o.position.set(q[0], 5.5 - sag, q[1]); o.rotation.set(0, Math.atan2(f.nx, f.nz), 0); o.updateMatrix(); BI.setMatrixAt(i, o.matrix); BI.setColorAt(i, col.setHex(BC[i % 6])); });
    BI.name = 'world-bunting'; BI.castShadow = false; add(BI);
    const SR = new Batch(); for (let i = 0; i + 1 < pts.length; i++) { const a = sp(pts[i], 1.268), b = sp(pts[i + 1], 1.268); if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1.2) continue; const sa = .28 * Math.sin(Math.PI * ((i % 9) + .5) / 9), sb = .28 * Math.sin(Math.PI * (((i + 1) % 9) + .5) / 9); strut(SR, V3(a[0], 5.5 - sa, a[1]), V3(b[0], 5.5 - sb, b[1]), .012, 0xf4efe6, 4); }
    SR.l.forEach(g => S.K.white.l.push(g)); }
  // merged meshes (architecture pass perf): one draw per material per group
  RG.add(RW.mesh(M.white, { name: 'roof-truss' })); RG.add(RY.mesh(M.white, { cast: false, name: 'roof-webs' })); RG.add(RC.mesh(M.steel, { cast: false, name: 'roof-cables' }));
  { const l = RL.mesh(S.ledRibbon, { cast: false, name: 'roof-ribbon' }); l.userData.noAO = true; RG.add(l); }
  { const l = WRB.mesh(S.ledRibbon, { cast: false, name: 'arch-ribbons' }); if (l) { l.userData.noAO = true; add(l); } }
}

/* ---------------- district (hero) buildings at the legacy footprints ---------------- */
// movie pass: rounded corner piers, stone plinth and an optional bevelled crown for the small district buildings
function dressBox(K, x0, z0, x1, z1, H, col, o = {}) {
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) K.trim.rbox(.7, H + .1, .7, .22, x, (H + .1) / 2, z, 0, col);
  if (o.plinth !== false) K.white.rbox(x1 - x0 + .36, .42, z1 - z0 + .36, .1, (x0 + x1) / 2, .21, (z0 + z1) / 2, 0, 0xcfc4b0);
  if (o.crown !== false) K.trim.rbox(x1 - x0 + .7, .38, z1 - z0 + .7, .14, (x0 + x1) / 2, H + .12, (z0 + z1) / 2, 0, col);
}
function buildDistrict(K, add) {
  const R = rngf(77), si = n => S.signIndex(n);
  // ticket office (18,62) 10x7x6 + canopy
  walls(K.stucco, 13, 58.5, 23, 65.5, 0, 6, { fh: 6, floors: 1, shop: 'all', color: 0xd9c9ae, bay: 3.2, seed: 2 }); cap(K.roofing, 13, 58.5, 23, 65.5, 6);
  // movie pass: box office: bevelled roof slab with teal fascia, corner piers, stone plinth, 4 service windows with
  // counters, hoods and numbers, a lit rounded TICKETS sign on posts, the matchday board on the side
  K.white.rbox(12.2, .5, 9.2, .2, 18, 6.3, 62, 0, 0xf6f4ef); K.accent.rbox(12.3, .26, 9.3, .1, 18, 6.0, 62); K.warm.box(11.6, .05, .1, 18, 6.04, 66.4);
  dressBox(K, 13, 58.5, 23, 65.5, 6, 0xf3eee4, { crown: false });
  for (let i = 0; i < 4; i++) { const x = 18 + (i - 1.5) * 2.4;
    K.dark.box(1.95, .1, .1, x, 2.62, 65.56, 0, 0x2c3138); K.dark.box(1.95, .1, .1, x, 1.13, 65.56, 0, 0x2c3138); for (const e of [-1, 1]) K.dark.box(.1, 1.6, .1, x + e * .93, 1.88, 65.56, 0, 0x2c3138);
    K.doorGlass.box(1.8, 1.45, .02, x, 1.88, 65.52); K.wood.rbox(1.9, .09, .55, .035, x, 1.13, 65.8, 0, 0xc49a6c);
    K.awning.add(awningGeo(2.1, .62), M4(x, 3.05, 65.52), 0x17a89a, [1, 0, 0, 0]);
    K.dress.add(dressGeo(.44, .44, 'win-' + i), M4(x, 2.42 + .5, 65.53)); K.dark.add(new T.CylinderGeometry(.09, .09, .03, 12), M4(x + .75, 1.45, 65.56, 0, 1, 1, 1, Math.PI / 2), 0x55595f); }
  K.dress.add(dressGeo(5.8, 1.09, 'tickets'), M4(18, 7.25, 65.95)); for (const x of [15.6, 20.4]) K.dark.box(.14, .7, .14, x, 6.75, 65.9, 0, 0x30343a);
  K.dress.add(dressGeo(2.6, 1.95, 'tix-board'), M4(23.04, 2.9, 62, Math.PI / 2)); K.dark.box(.06, 2.15, 2.8, 23.02, 2.9, 62, 0, 0x1b2540);
  // kiosks (6x3.6x5) + striped canopies
  [[-38, 0xff5d5d, 'STREET FOOD'], [-29, 0x17c3b2, 'GELATO'], [-20, 0xff5d5d, 'BEVANDE']].forEach(([x, col, n]) => {
    walls(K.stucco, x - 3, 59.5, x + 3, 64.5, 0, 3.6, { fh: 3.6, floors: 1, shop: 'all', color: 0xf1ece2, bay: 2.6, seed: x });
    cap(K.roofing, x - 3, 59.5, x + 3, 64.5, 3.6);
    // movie pass: rounded roof cap, scalloped striped front awning, bevelled counter with a light top, menus on both
    // sides and an A-frame chalkboard, pendant lamps, a lit rounded name sign on posts
    const ki = [-38, -29, -20].indexOf(x);
    K.white.rbox(6.7, .34, 5.7, .15, x, 3.78, 62, 0, 0xf6f3ec); K.awning.rbox(6.8, .14, 5.8, .06, x, 3.98, 62, 0, col);
    K.awning.add(awningGeo(6.4, 1.55), M4(x, 3.42, 64.5), col, [1, 0, 0, 0]);
    K.wood.rbox(5.8, 1.0, .55, .08, x, .5, 64.85, 0, 0xb98c5e); K.white.rbox(6.05, .08, .8, .03, x, 1.04, 64.92, 0, 0xf1ece2);
    for (const e of [-1, 1]) { K.dress.add(dressGeo(1.7, 1.27, 'menu-' + ki), M4(x + e * 3.03, 2.1, 62.3, e * Math.PI / 2)); K.warm.add(new T.SphereGeometry(.13, 10, 8), M4(x + e * 1.6, 2.72, 65.15)); K.dark.box(.02, .5, .02, x + e * 1.6, 3.0, 65.15, 0, 0x222222); }
    K.warm.add(new T.SphereGeometry(.13, 10, 8), M4(x, 2.72, 65.15)); K.dark.box(.02, .5, .02, x, 3.0, 65.15, 0, 0x222222);
    { const ax = x + 2.3, az = 66.2; for (const e of [-1, 1]) { K.dress.add(dressGeo(.62, .46, 'menu-' + ki), M4(ax, .52, az + e * .13, e > 0 ? 0 : Math.PI, 1, 1, 1, e * -.27)); } K.wood.box(.66, .04, .3, ax, .03, az, 0, 0x8a6a4a); }
    K.dress.add(dressGeo(4.3, 1.07, 'ksign-' + ki), M4(x, 4.75, 64.75)); for (const e of [-1, 1]) K.dark.box(.1, .5, .1, x + e * 1.6, 4.12, 64.7, 0, 0x30343a);
    dressBox(K, x - 3, 59.5, x + 3, 64.5, 3.6, 0xf6f2ea, { crown: false, plinth: false });
    K.pots.push({ x: x + 3.4, z: 65.5, ry: R() * 6 });
  });
  // team store (46,66) 16x12x9
  walls(K.stucco, 38, 60, 54, 72, 0, 9, { fh: 4.5, floors: 2, shop: 'all', color: 0xf2eee6, bay: 3.8, seed: 5 }); cap(K.roofing, 38, 60, 54, 72, 9);
  // movie pass: club store: rounded teal crown band, lit fascia sign, canopy with downlights, glass entrance doors,
  // kit banners on brackets, corner piers and plinth
  K.accent.rbox(16.5, 1.3, 12.5, .3, 46, 8.5, 66); K.white.rbox(16.9, .3, 12.9, .12, 46, 9.3, 66, 0, 0xf6f4ef);
  K.dress.add(dressGeo(9.4, 1.76, 'store-fascia'), M4(46, 8.55, 72.6)); K.dark.box(9.6, 1.9, .3, 46, 8.55, 72.42, 0, 0x1b2540);
  K.white.rbox(9.2, .32, 2.9, .12, 46, 4.62, 73.4, 0, 0xf6f4ef); K.accent.box(9.1, .08, .02, 46, 4.62, 74.86);
  for (const x of [-3.2, -1.1, 1.1, 3.2]) K.warm.add(new T.CylinderGeometry(.15, .15, .03, 14), M4(46 + x, 4.45, 73.7));
  doorSet(K, { x: 46, z: 72.03, ry: 0 }, { w: 3.5, hd: 2.7, ht: 3.7 });
  for (const [x, b] of [[39.6, 0], [52.4, 1], [43.0, 1], [49.0, 0]]) { K.dress.add(dressGeo(1.0, 3.6, 'banner-' + b), M4(x, 6.55, 72.32)); K.steel.box(1.3, .06, .4, x, 8.4, 72.2, 0, 0xc9ced4); K.steel.box(1.3, .06, .4, x, 4.72, 72.2, 0, 0xc9ced4); }
  for (const z of [63.5, 68.5]) { K.dress.add(dressGeo(1.0, 3.6, 'banner-' + (z > 66 ? 1 : 0)), M4(54.32, 6.55, z, Math.PI / 2)); K.dress.add(dressGeo(1.0, 3.6, 'banner-' + (z > 66 ? 0 : 1)), M4(37.68, 6.55, z, -Math.PI / 2)); }
  dressBox(K, 38, 60, 54, 72, 9, 0xf7f3ec, { crown: false });
  // marketing tower (-92,24) 16x16x44 + crown
  building(K, { x0: -100, z0: 16, x1: -84, z1: 32 }, { rng: R, style: 'officeA', floors: 11, detail: -1, podium: true, shop: 'all' });
  K.accent.box(17, 2, 17, -92, 45, 24); K.led.box(17.1, .18, 17.1, -92, 44.1, 24); K.led.box(17.1, .18, 17.1, -92, 45.9, 24); K.dark.add(new T.CylinderGeometry(.12, .2, 10, 6), M4(-92, 51, 24));
  // sponsorship office (-92,-20) 14x14x16
  building(K, { x0: -99, z0: -27, x1: -85, z1: -13 }, { rng: R, style: 'officeC', floors: 4, detail: 0, podium: true, shop: 'all' });
  // VIP pavilion (88,-8) 12x22x14 + covered walkway to the suites door (72,9)
  walls(K.stucco, 82, -19, 94, 3, 0, 4.5, { fh: 4.5, floors: 1, shop: 'all', color: 0xd9c9ae, bay: 4, seed: 9 });
  walls(K.curtain, 82, -19, 94, 3, 4.5, 14, { fh: 4.75, seed: .5, bay: 3, color: 0x2f3e55, facW: 4.5 }); cap(K.roofing, 82, -19, 94, 3, 14); K.trim.box(12.6, .5, 22.6, 88, 4.6, -8, 0, 0xd9d2c4);
  K.dark.rbox(12.6, .8, 22.6, .25, 88, 14.4, -8, 0, 0xb8955a); K.warm.box(12.3, .1, 22.3, 88, 13.95, -8); dressBox(K, 82, -19, 94, 3, 14, 0xe9dfcc, { crown: false }); K.signs.add(signGeo(5, .9, si('VIP LOUNGE')), M4(81.85, 5.6, -8, -Math.PI / 2));
  K.white.box(9.5, .3, 5, 77.6, 4.3, 9); for (const z of [6.8, 11.2]) for (const x of [74, 81]) K.steel.add(new T.CylinderGeometry(.1, .1, 4.2, 8), M4(x, 2.1, z));
  // parking booth (84,42) 4x3x4 + barrier arm
  walls(K.stucco, 82, 40, 86, 44, 0, 3, { fh: 3, floors: 1, shop: 'all', color: 0xf2eee6, bay: 1.8, seed: 3 }); K.accent.box(4.8, .25, 4.8, 84, 3.1, 42);
  K.white.box(5, .12, .12, 88.6, 1.1, 44.5, 0, 0xd83a30); dressBox(K, 82, 40, 86, 44, 3, 0xf6f2ea, {}); K.signs.add(signGeo(3, .6, si('PARKING')), M4(84, 3.65, 44.3));
  // training center (-10,-100) 32x14x9
  walls(K.stucco, -26, -107, 6, -93, 0, 9, { fh: 4.5, floors: 2, shop: 'all', color: 0xf2eee6, bay: 4.2, seed: 11 }); cap(K.roofing, -26, -107, 6, -93, 9);
  K.trim.box(32.6, .45, 14.6, -10, 9.05, -100, 0, 0xe0dbd0); for (let i = 0; i < 6; i++) K.dark.add(new T.BoxGeometry(4, .1, 2.2), M4(-22 + i * 5, 9.8, -100, 0, 1, 1, 1, -.35), 0x1e2a44);
  K.signs.add(signGeo(9, 1.1, si('TRAINING CENTRE')), M4(-10, 7.6, -92.88)); dressBox(K, -26, -107, 6, -93, 9, 0xf4efe6, { crown: false });
  for (const x of [15.5, 44.5]) { K.white.box(.1, 1.6, .1, x, .8, -101.6); K.white.box(.1, 1.6, .1, x, .8, -98.4); K.white.box(.1, .1, 3.2, x, 1.6, -100); }
  // plaza stage (-68,86): deck, LED wall, truss, speakers
  K.dark.box(9, 2, 20, -68, 1, 86, 0, 0x222428); K.dark.box(1, 9, 20, -73, 6.5, 86, 0, 0x16181b);
  const scr = new T.PlaneGeometry(19.4, 8.4); scr.rotateY(Math.PI / 2); scr.translate(-72.47, 6.6, 86); K.screen.add(scr);
  for (const z of [75.6, 96.4]) K.steel.box(.6, 12.5, .6, -72, 6.25, z); K.steel.box(.6, .6, 21.4, -72, 12.4, 86);
  for (const z of [77.5, 94.5]) K.dark.box(1.2, 2.2, 1.2, -64.5, 3.1, z, 0, 0x101010);
  // stadium gate (legacy columns at +-9,49 + beam at y 12)
  for (const s of [-1, 1]) { K.trim.rbox(2.2, 12, 2.2, .45, s * 9, 6, 49, 0, 0xf2eee6); K.white.rbox(2.7, .8, 2.7, .2, s * 9, .4, 49, 0, 0xd9d1c2); K.accent.rbox(2.3, .25, 2.3, .1, s * 9, 3.2, 49); }
  K.accent.rbox(20.4, 2, 2.6, .5, 0, 12, 49); K.white.rbox(20.8, .3, 3.0, .12, 0, 13.1, 49, 0, 0xf6f4ef); K.warm.box(18.6, .06, .5, 0, 10.97, 49.6); K.led.box(19, .15, .15, 0, 10.95, 50.3); K.signs.add(signGeo(8, 1.3, si('STADIUM')), M4(0, 12, 50.32));
  // interior doors: designed entrance portals (movie pass, buildPortals) replace the old canopy slabs and signs
}

/* ---------------- glTF parts, instancing, LOD, impostors ---------------- */
function deq(geo) {
  const g = new T.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) { const a = geo.attributes[k]; if (!a) continue; const n = a.count, s = a.itemSize, arr = new Float32Array(n * s);
    for (let i = 0; i < n; i++) { arr[i * s] = a.getX(i); if (s > 1) arr[i * s + 1] = a.getY(i); if (s > 2) arr[i * s + 2] = a.getZ(i); } g.setAttribute(k, new T.BufferAttribute(arr, s)); }
  if (geo.index) g.setIndex(Array.from(geo.index.array));
  if (!g.attributes.normal) g.computeVertexNormals(); if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
async function glbParts(path, filter) {
  const g = await A.gltf(path); if (!g) return null; g.scene.updateMatrixWorld(true); const by = new Map();
  g.scene.traverse(o => { if (!o.isMesh || (filter && !filter(o))) return; const geo = deq(o.geometry).applyMatrix4(o.matrixWorld); const k = o.material.uuid; if (!by.has(k)) by.set(k, { mat: o.material, geos: [] }); by.get(k).geos.push(geo); });
  return [...by.values()].map(({ mat, geos }) => { const gg = geos.map(x => x.index ? x : x); return { mat, geo: gg.length > 1 ? mergeGeometries(gg.map(x => x.index ? x.toNonIndexed() : x)) : gg[0] }; });
}
function windPatch(m, amp) {
  return patch(m, 'wind' + amp, sh => {
    useU(sh, ['uTime', 'uWind']); inj(sh, 'v', 'common', 'uniform float uTime, uWind;');
    inj(sh, 'v', 'begin_vertex', `{ vec3 ip=vec3(0.);
      #ifdef USE_INSTANCING
        ip=vec3(instanceMatrix[3][0],instanceMatrix[3][1],instanceMatrix[3][2]);
      #endif
      float sw=uWind*max(0.,transformed.y-.8)*${amp.toFixed(3)};
      transformed.x+=sin(uTime*1.3+ip.x*.21+ip.z*.13)*sw+sin(uTime*3.1+position.x*2.+position.z)*sw*.3;
      transformed.z+=cos(uTime*1.1+ip.z*.19+ip.x*.07)*sw*.7; }`);
  });
}
// render a mesh set into a texture (albedo) for cross-quad impostors
function capture(parts, res = 512) {
  const sc = new T.Scene(), box = new T.Box3();
  parts.forEach(p => { const m = new T.Mesh(p.geo, new T.MeshBasicMaterial({ map: p.mat.map || null, color: p.mat.color || 0xffffff, alphaTest: .45, side: T.DoubleSide })); sc.add(m); box.expandByObject(m); });
  const sz = box.getSize(new T.Vector3()), W = Math.max(sz.x, sz.z), H = sz.y, cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const cam = new T.OrthographicCamera(-W / 2, W / 2, H, 0, -100, 100); cam.position.set(cx, box.min.y, cz + 50); cam.lookAt(cx, box.min.y, cz);
  const rt = new T.WebGLRenderTarget(Math.round(res * W / H), res, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const r = C.renderer, prevRT = r.getRenderTarget(), cc = r.getClearColor(new T.Color()), ca = r.getClearAlpha();
  r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(sc, cam); r.setRenderTarget(prevRT); r.setClearColor(cc, ca);
  sc.children.forEach(m => m.material.dispose());
  return { tex: rt.texture, W, H, base: box.min.y };
}
function impostorGeo(W, H) {
  const parts = [];
  for (let i = 0; i < 3; i++) { const g = new T.PlaneGeometry(W, H, 4, 4); g.translate(0, H / 2, 0); g.rotateY(i * Math.PI / 3); const p = g.attributes.position, n = g.attributes.normal;
    for (let k = 0; k < p.count; k++) { const v = new T.Vector3(p.getX(k) / (W / 2), .55 + (p.getY(k) / H - .5), p.getZ(k) / (W / 2)).normalize(); n.setXYZ(k, v.x, v.y, v.z); } parts.push(g); }
  return mergeGeometries(parts);
}
class LodSet {
  constructor(name, entries, near, far, o) {
    this.name = name; this.e = entries; this.o = o; this.near = []; this.far = [];
    const mk = (p, n, cast) => { if (!o.noToon) toonify(p.mat, { detail: .55, ao: .85, brush: .05 }); const m = new T.InstancedMesh(p.geo, p.mat, Math.max(1, n)); m.count = 0; m.visible = false; m.castShadow = cast; m.receiveShadow = true; m.name = 'world-lod-' + name; m.userData.part = 'world'; if (o.noAO) m.userData.noAO = true; C.scene.add(m); return m; };
    const t = S.tier || 'high';
    (near || []).forEach(p => this.near.push(mk(p, o.max, !!o.cast && t !== 'low')));
    (far || []).forEach(p => this.far.push(mk(p, entries.length, !!(o.castFar ?? o.cast) && (t === 'high' || t === 'cinematic'))));
    this.d = new Float32Array(entries.length); this.ord = entries.map((_, i) => i);
  }
  update(cp, mul) {
    const e = this.e, d = this.d; for (let i = 0; i < e.length; i++) d[i] = (e[i].x - cp.x) ** 2 + (e[i].z - cp.z) ** 2;
    this.ord.sort((a, b) => d[a] - d[b]);
    const R2 = (this.o.r * Math.sqrt(mul)) ** 2, max = Math.round(this.o.max * mul); let nn = 0, nf = 0;
    for (const i of this.ord) {
      if (nn < max && d[i] < R2 && this.near.length) { this.near.forEach(m => m.setMatrixAt(nn, e[i].m)); nn++; }
      else if (this.far.length) { this.far.forEach(m => m.setMatrixAt(nf, e[i].mf || e[i].m)); nf++; }
    }
    for (const [list, c] of [[this.near, nn], [this.far, nf]]) list.forEach(m => { m.count = c; m.visible = c > 0; m.instanceMatrix.needsUpdate = true; if (c) m.computeBoundingSphere(); });
  }
}
const ent = (x, y, z, ry, s, sf) => ({ x, z, m: M4(x, y, z, ry, s, s, s), mf: sf ? M4(x, y, z, ry, sf, sf, sf) : null });

async function buildVegetation(K) {
  // interiors + trees pass 2026-12-28 (brief 13): the scanned island / jacaranda trees are replaced by code-built cartoon
  // species (TR.treeGeometry): same positions (and the legacy palm colliders in main.js), one InstancedMesh per species
  // and LOD level, wind sway + leaf flutter in the vertex shader (off under reduced motion via uWind)
  const R = rngf(31), refs = C.refs, list = [];
  const trunk = refs.parts('palms').find(o => o.isInstancedMesh && o.geometry.type === 'CylinderGeometry');
  if (trunk) { const m = new T.Matrix4(), p = new T.Vector3(); for (let i = 0; i < trunk.count; i++) { trunk.getMatrixAt(i, m); p.setFromMatrixPosition(m); list.push([p.x, p.z]); } }
  // positions: replay the previous random sequence exactly so every tree (and its tree pit) stays where it was
  const plaza = [], blvd = [], far = [];
  list.forEach(([x, z]) => { R(); plaza.push([x, z]); K.pits.push([x, z]); });
  for (const o of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (let a = -138; a <= 138; a += 17) { const x = o[0] ? o[0] * 148 : a, z = o[1] ? o[1] * 148 : a; if (!(R() < .5)) R(); blvd.push([x, z]); K.pits.push([x, z]); }
  for (let x = -170; x <= 170; x += 21) far.push([x + R() * 4, -204]);
  // species mix (own seed): plaza ring + avenues, boulevards, the far street
  const R2 = rngf(4242), SP = ['round', 'blossom', 'cone', 'column', 'palm'], B = Object.fromEntries(SP.map(k => [k, []]));
  const pick = w => { const r = R2(); let acc = 0; for (const [k, p] of w) { acc += p; if (r < acc) return k; } return w[w.length - 1][0]; };
  plaza.forEach(q => B[pick([['round', .42], ['palm', .3], ['column', .16], ['blossom', .12]])].push(q));
  blvd.forEach(q => B[pick([['blossom', .2], ['round', .5], ['cone', .3]])].push(q));
  far.forEach(q => B[pick([['cone', .5], ['column', .25], ['round', .25]])].push(q));
  const SCALE = { round: 1.4, blossom: 1.3, cone: 1.15, column: 1.2, palm: 1.25 };
  S.treeMat = S.treeMat || TR.treeMaterial(T, U, { amp: 1 });
  const t = S.tier || 'high', nearMax = t === 'low' ? 6 : t === 'medium' ? 12 : 18;
  SP.forEach((k, si) => {
    if (!B[k].length) return;
    const es = B[k].map(([x, z]) => { const sc = SCALE[k] * (.86 + R2() * .3), w = .9 + R2() * .2, ry = R2() * 6.28; return { x, z, m: M4(x, 0, z, ry, sc * w, sc, sc * w) }; });
    const near = [{ geo: TR.treeGeometry(T, k, 0, 3 + si), mat: S.treeMat }], farG = [{ geo: TR.treeGeometry(T, k, 1, 3 + si), mat: S.treeMat }];
    S.lods.push(new LodSet('tree-' + k, es, near, farG, { r: 62, max: nearMax, cast: true }));
  });
  S.treeCount = SP.reduce((a, k) => a + B[k].length, 0);
}
async function buildProps(K) {
  const R = rngf(99), refs = C.refs, areas = refs.areas, nearArea = (x, z, d) => areas.some(a => Math.hypot(a.x - x, a.z - z) < d);
  // street lamps: legacy positions (colliders unchanged) + boulevard
  const lamps = [];
  const poles = refs.parts('street-lamps').find(o => o.isInstancedMesh);
  if (poles) { const m = new T.Matrix4(), p = new T.Vector3(); for (let i = 0; i < poles.count; i++) { poles.getMatrixAt(i, m); p.setFromMatrixPosition(m); lamps.push([p.x, p.z]); } }
  for (const o of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (let a = -132; a <= 132; a += 24) lamps.push(o[0] ? [o[0] * 145.5, a + 8] : [a + 8, o[1] * 145.5]);
  for (let x = -180; x <= 180; x += 30) lamps.push([x, -209]);
  S.lampPos = lamps;
  const PR = TR.streetProps(T, RoundedBoxGeometry); S.propM = S.propM || new T.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .15 });   // trees pass: painted street furniture
  const lampFar = [];
  { const pole = new T.CylinderGeometry(.09, .14, 6, 8); pole.translate(0, 3, 0); const lan = new T.CylinderGeometry(.32, .18, .7, 6); lan.translate(0, 6.0, 0); const top = new T.ConeGeometry(.4, .4, 6); top.translate(0, 6.55, 0);
    lampFar.push({ geo: mergeGeometries([prep(pole), prep(top)]), mat: S.mats.dark }); lampFar.push({ geo: lan, mat: S.mats.lampGlass }); }
  const lampNear = [{ geo: PR.pole, mat: S.propM }, { geo: PR.glass, mat: S.mats.lampGlass }];
  S.lods.push(new LodSet('lamps', lamps.map(([x, z]) => ({ x, z, m: M4(x, 0, z, R() * 6, 1.6, 1.6, 1.6), mf: M4(x, 0, z, 0) })), lampNear, lampFar, { r: 32, max: 3, cast: false, castFar: false }));
  // lamp light pools (additive decals, dusk/night)
  const glowM = new T.ShaderMaterial({ uniforms: { uNight: U.uNight }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float uNight; varying vec2 vUv; void main(){ float d=length(vUv-.5)*2.; float a=pow(max(0.,1.-d),2.2)*uNight*.5; gl_FragColor=vec4(vec3(1.,.72,.42)*a,1.); }' });
  const pg = new T.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
  const glow = new T.InstancedMesh(pg, glowM, lamps.length); lamps.forEach(([x, z], i) => glow.setMatrixAt(i, M4(x, .12, z, 0, 15, 1, 15))); glow.userData.noAO = true; glow.name = 'world-lamp-pools'; glow.renderOrder = 2; glow.computeBoundingSphere(); C.scene.add(glow); S.glow = glow;
  // wall lanterns by the shopfronts
  if (K.lanterns.length) S.lods.push(new LodSet('lanterns', K.lanterns.map(q => ({ x: q.x, z: q.z, m: M4(q.x, q.y, q.z, q.ry, 1.3, 1.3, 1.3) })), [{ geo: PR.wall, mat: S.propM }, { geo: PR.wallGlass, mat: S.mats.lampGlass }], null, { r: 30, max: 6, cast: false }));
  // benches + bins on the plaza ring, facing the stadium
  const benches = [], bins = [];
  for (let a = 5; a < 360; a += 15) { const r = a * Math.PI / 180, x = Math.cos(r) * 92, z = Math.sin(r) * 84; if (nearArea(x, z, 10) || Math.abs(x) < 14 && z > 0) continue; const ry = Math.atan2(-x, -z) + Math.PI; benches.push({ x, z, m: M4(x, 0, z, ry, 1.25, 1.25, 1.25) }); if (benches.length % 2) bins.push({ x: x + Math.cos(r + 1.57) * 2.2, z: z + Math.sin(r + 1.57) * 2.2, m: M4(x + Math.cos(r + 1.57) * 2.2, 0, z + Math.sin(r + 1.57) * 2.2, 0, 1.3, 1.3, 1.3) }); }
  PR.bench.rotateY(Math.PI);   // seat front toward the stadium (the old model's facing)
  S.lods.push(new LodSet('benches', benches.map(e => ({ x: e.x, z: e.z, m: e.m.clone().multiply(M4(0, 0, 0, 0, .8, .8, .8)) })), [{ geo: PR.bench, mat: S.propM }], null, { r: 70, max: 24, cast: false }));
  S.lods.push(new LodSet('bins', bins.map(e => ({ x: e.x, z: e.z, m: M4(e.x, 0, e.z, 0, 1.05, 1.05, 1.05) })), [{ geo: PR.bin, mat: S.propM }], null, { r: 60, max: 14, cast: false }));
  // hydrants, manholes, barriers, pots, planters
  const hyd = await glbParts('models/fire_hydrant.glb', o => !/aged/i.test(o.name) && !/chain/i.test(o.name));
  if (hyd) { const c = new T.Box3(); hyd.forEach(p => { p.geo.computeBoundingBox(); c.union(p.geo.boundingBox); }); hyd.forEach(p => p.geo.translate(-(c.min.x + c.max.x) / 2, 0, 0)); const es = [];
    for (const o of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (let a = -120; a <= 120; a += 48) { const x = o[0] ? o[0] * 140.8 : a + 3, z = o[1] ? o[1] * 140.8 : a + 3; es.push({ x, z, m: M4(x, 0, z, R() * 6, 1.4, 1.4, 1.4) }); }
    S.lods.push(new LodSet('hydrants', es, hyd.map(p => ({ geo: p.geo, mat: p.mat })), null, { r: 25, max: 2, cast: false })); }
  const man = await glbParts('models/water_manhole_cover.glb');
  if (man) { const es = []; for (const o of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (let a = -110; a <= 110; a += 36) { const x = o[0] ? o[0] * 128.2 : a, z = o[1] ? o[1] * 128.2 : a; es.push({ x, z, m: M4(x, -.075, z, R() * 6, 1.5, 1, 1.5) }); }
    S.lods.push(new LodSet('manholes', es, man.map(p => ({ geo: p.geo, mat: p.mat })), null, { r: 35, max: 4, cast: false })); }
  const bar = await glbParts('models/concrete_road_barrier.glb');
  if (bar) { const es = []; for (let x = 87; x <= 118; x += 1.7) es.push({ x, z: 45.2, m: M4(x, 0, 45.2, 0, 1.25, 1.25, 1.25) }); for (let z = 112; z <= 118; z += 1.7) es.push({ x: -141, z, m: M4(-141, 0, z, Math.PI / 2, 1.25, 1.25, 1.25) });
    S.lods.push(new LodSet('barriers', es, bar.map(p => ({ geo: p.geo, mat: p.mat })), null, { r: 40, max: 8, cast: false })); }
  // pots and planters: painted terracotta / stucco with cartoon shrubs (shared tree material: sways with the trees)
  const shrubPot = TR.treeGeometry(T, 'shrub', 1, 9); shrubPot.scale(.62, .62, .62); shrubPot.translate(0, .38, 0);
  if (K.pots.length) S.lods.push(new LodSet('pots', K.pots.map(q => ({ x: q.x, z: q.z, m: M4(q.x, 0, q.z, q.ry, 1.25, 1.25, 1.25) })), [{ geo: PR.pot, mat: S.propM }, { geo: shrubPot, mat: S.treeMat }], null, { r: 50, max: 40, cast: false }));
  const shrubBox = mergeGeometries([-.48, 0, .48].map((x, i) => { const g = TR.treeGeometry(T, 'shrub', 1, 11 + i); g.scale(.55, .5 + i % 2 * .12, .5); g.translate(x, .5, 0); return g; }), false);
  { const es = []; for (const z of [57, 67.5]) for (const x of [-46, -12, 27, 33]) es.push({ x, z, m: M4(x, 0, z, 0, 1.35, 1.35, 1.35) }); for (const x of [-8.5, 8.5]) for (const z of [56, 60, 64]) es.push({ x, z, m: M4(x, 0, z, Math.PI / 2, 1.35, 1.35, 1.35) });
    S.lods.push(new LodSet('planters', es, [{ geo: PR.planter, mat: S.propM }, { geo: shrubBox, mat: S.treeMat }], null, { r: 60, max: 14, cast: false })); }
}

/* ---------------- main build ---------------- */
async function build(ctx) {
  const refs = ctx.refs, scene = ctx.scene, R = rngf(5);
  S.sp = refs.stadium.superellipse;
  S.dirtTex = await A.texture('textures/Ground037/color.jpg', { srgb: true });
  if (S.dirtTex) S.dirtTex.wrapS = S.dirtTex.wrapT = T.RepeatWrapping;
  const adBoard = refs.parts('ad-boards').find(o => o.isMesh); S.legacyAd = adBoard ? adBoard.material : null; S.adTex = S.legacyAd ? S.legacyAd.map : null;
  const M = makeMaterials();
  // wait for the texture sets so meshes appear fully textured (capped)
  await withTimeout(Promise.all(Object.values(M).map(m => m && m.userData && m.userData.ready).filter(Boolean)), 12000);
  // hide legacy visuals (layers: off for camera, shadows and raycasts); toggled objects keep their own visibility logic
  [refs.ground, refs.plaza, refs.lot].forEach(hide);
  ['ground-roads', 'city-blocks', 'pitch', 'stadium-bowl', 'stadium-towers', 'stadium-gate', 'district-buildings', 'palms', 'lane-markings', 'street-lamps'].forEach(n => refs.parts(n).forEach(hide));
  refs.parts('scoreboard').forEach(o => { if (o !== refs.sb) hide(o); });
  S.upperLegacy = refs.upper;
  // retractable roof panels: restyle in place (the game moves/toggles them every frame)
  const panelGeo = (() => { const B = new Batch(); B.box(14, .35, 52, 0, .1, 0); for (const z of [-26, 26]) B.box(14.2, .7, .5, 0, 0, z); for (const x of [-7, 7]) B.box(.4, .7, 52, x, 0, 0); for (let z = -22; z <= 22; z += 8) B.box(14, .5, .25, 0, .05, z); return mergeGeometries(B.l); })();
  refs.roofPanels.forEach(p => { p.geometry = panelGeo; p.material = M.etfe; });
  const add = o => { if (o) scene.add(o); };
  const K = { stucco: new Batch(), brick: new Batch(), roofing: new Batch(), trim: new Batch(), tiles: new Batch(),
    dark: new Batch(), steel: new Batch(), rail: new Batch(), lobbyGlass: new Batch(), curtain: new Batch(), warm: new Batch(), dress: new Batch(), doorGlass: new Batch(), shrub: new Batch(), awning: new Batch(), signs: new Batch(), white: new Batch(), accent: new Batch(), led: new Batch(), wood: new Batch(), concrete: new Batch(), screen: new Batch(),
    lanterns: [], pots: [], pits: [] };
  S.K = K;
  buildGround(add);
  buildStadium(add);
  buildCity(K);
  buildDistrict(K, add);
  buildPortals(K);
  await buildVegetation(K);
  // tree pits: metal grates in the paving
  const pit = new T.RingGeometry(.35, 1.1, 16); pit.rotateX(-Math.PI / 2); K.pits.forEach(([x, z]) => { if (Math.abs(x) < 136 && Math.abs(z) < 136 || Math.abs(x) > 142 || Math.abs(z) > 142) K.dark.add(pit, M4(x, .03, z), 0x3a3c40); });
  const order = [['stucco', M.stucco], ['brick', M.brick], ['curtain', M.curtain], ['warm', M.warmLight, false, true], ['dress', M.dress, false, true], ['doorGlass', M.doorGlass, false, true], ['shrub', M.shrub, false], ['roofing', M.roofing, false], ['trim', M.trim], ['tiles', M.tiles],
    ['dark', M.dark], ['steel', M.steel], ['rail', M.rail, false, true], ['awning', M.awning, false, true], ['signs', M.signs, false, true], ['white', M.white], ['accent', M.accent, false], ['led', refs.ledM, false, true], ['wood', M.wood, false], ['concrete', M.concrete], ['screen', M.screen, false, true], ['lobbyGlass', M.lobbyGlass, false, true]];
  order.forEach(([k, m, cast, noAO]) => { const me = K[k].mesh(m, { name: k, cast: cast !== false }); if (me && noAO) me.userData.noAO = true; add(me); });
  await buildProps(K);
  S.ready = true;
}

/* ---------------- module ---------------- */
const NIGHT = { day: 0, golden: .22, dusk: .8, night: 1, nosun: 0 }, WET = { day: 0, golden: 0, dusk: .25, night: 1, nosun: 0 };
function applyTod() {
  const n = S.night, M = S.mats; U.uNight.value = n; U.uWet.value = WET[S.tod] ?? 0;
  if (M.signs) M.signs.emissiveIntensity = .12 + n * .55;
  if (M.glass) M.glass.emissiveIntensity = .04 + n * .7;
  if (M.shopGlass) M.shopGlass.emissiveIntensity = .25 + n * .6;
  if (M.lampGlass) M.lampGlass.emissiveIntensity = n > .5 ? 14 * n : n * 2;
  (S.flags.lampEmis || []).forEach(m => m.emissiveIntensity = n > .5 ? 10 * n : n * 1.5);
  if (M.accent) M.accent.emissiveIntensity = .05 + n * .5;
  if (M.warmLight) M.warmLight.emissiveIntensity = .55 + n * 2.6;
  if (M.doorGlass) M.doorGlass.emissiveIntensity = .32 + n * .9;
  if (M.dress) M.dress.emissiveIntensity = .3 + n * .75;
  if (S.ledMat && S.ledMat.color) S.ledMat.color.setScalar(n > .5 ? 1.15 : .9); // fix loop 1 (P2-6): no white clip at night
  if (S.legacyAd) S.legacyAd.color.setScalar(n > .5 ? 1.2 : 1);
}
export default {
  name: 'world',
  get seats() { return S.seats; },
  get offices() { return S.offices; },          // office lots {x0,z0,x1,z1,H,podium,detail,shop} (architecture pass)            // Float32Array [x, y(seat), z, ry(facing pitch), tier] * n
  seatStride: 5,
  uniforms: U,                                // uTime, uNight (practicals 0..1), uWet (0..1), uWind
  get materials() { return S.mats; },
  async init(ctx) {
    T = ctx.THREE; C = ctx; A = ctx.assets; S.reduced = ctx.reducedMotion; U.uWind.value = ctx.reducedMotion ? 0 : 1;
    try { await build(ctx); } catch (e) { console.warn('[world] build failed', e); }
  },
  update(dt, t, ctx) {
    if (!S.ready) return;
    if (!S.doorsHidden) { const dg = ctx.scene.getObjectByName('interior-doors'); if (dg) { dg.children.forEach(hide); S.doorsHidden = true; } }
    U.uTime.value = t;
    const refs = ctx.refs, off = refs.roof.position.y;
    S.upper.forEach((g, i) => { g.visible = !!(S.upperLegacy[i] && S.upperLegacy[i].visible); });
    if (S.upperLegacy) S.upperLegacy.forEach(u => u.layers.mask !== 0 && u.layers.disable(0));
    if (S.roofG) S.roofG.position.y = off;
    if (S.facG) S.facG.scale.y = (23.8 + off) / 23.8;
    const on = refs.spots.some(s => s.intensity > 0);
    refs.spots.forEach(s => { const b = s.userData.base; if (b) s.position.set(b[0], b[1] + off, b[2]); });
    if (on !== S.floods) { S.floods = on; S.mats.flood.emissiveIntensity = on ? 9 : 0; }
    const coneOn = on && (S.tier === 'high' || S.tier === 'cinematic') ? 1 : 0; S.cones.forEach(c => c.visible = !!coneOn); if (S.coneM) S.coneM.uniforms.uOn.value = coneOn;
    S.lodT -= dt; const cp = ctx.camera.position;
    if (S.lodT <= 0 || !S.lodCam || S.lodCam.distanceToSquared(cp) > 9) {
      S.lodT = .25; S.lodCam = (S.lodCam || new T.Vector3()).copy(cp);
      const mul = { low: .35, medium: .65, high: 1, cinematic: 1.8 }[S.tier] || 1;
      S.lods.forEach(l => l.update(cp, mul));
    }
  },
  onEvent(type, data, ctx) {},
  setQuality(tier, ctx) { S.tier = tier; S.lodT = 0;
    // fix loop 2 (perf P2-4/P3-8): Low casts no vegetation/LOD shadows; Medium keeps near-LOD casters only
    (S.lods || []).forEach(l => { l.near.forEach(m => m.castShadow = !!l.o.cast && tier !== 'low'); l.far.forEach(m => m.castShadow = !!(l.o.castFar ?? l.o.cast) && (tier === 'high' || tier === 'cinematic')); }); },
  setTimeOfDay(tod, ctx) { S.tod = tod; S.night = NIGHT[tod] ?? 0; applyTod(); },
};
