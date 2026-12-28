// Owner Mode render engine (Phase 3).
// Owns: WebGLRenderer, colour pipeline (sRGB + Neutral, movie pass), sun with 2-cascade soft shadows,
// HDRI image-based lighting per time of day (PMREM), sky dome with fog-matched horizon,
// EffectComposer post stack per quality tier, adaptive resolution, sub-frame accumulation
// for the capture path (motion blur + supersampling).
// Builders never create their own renderer or composer; they call the API below.
// API reference: design/engine-notes.md
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { assets } from './assets.js';

export const THREE_VERSION = '0.187.0';
export const TIERS = ['low', 'medium', 'high', 'cinematic'];
export const LAYERS = { EXTERIOR: 0, INTERIOR: 1, WINDOW: 2 }; // WINDOW: stadium LOD set seen through interior glass (fix loop 1)
const DEG = Math.PI / 180;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- quality tiers (design/brief.md sections 7, 8) ---------- */
const DPR = () => Math.min(window.devicePixelRatio || 1, 2);
export const TIER_SETTINGS = {
  low: { pr: () => 1, minPr: .6, shadowSize: 1024, shadowType: THREE.BasicShadowMap, shadowRadius: 0, shadowDist: 60, shadowEvery: 2,
    post: false, ao: null, bloom: null, smaa: false, dof: false, vignette: 0, grain: 0, ca: 0, outline: 0, hdriRes: ['2k'], adaptive: true },
  medium: { pr: () => 1, minPr: .65, shadowSize: 2048, shadowType: THREE.PCFShadowMap, shadowRadius: 1.5, shadowDist: 120,
    post: true, ao: null, bloom: { strength: .30, radius: .65 }, smaa: true, dof: false, vignette: .10, grain: 0, ca: 0, outline: 0, hdriRes: ['2k'], adaptive: true },
  high: { pr: () => DPR(), minPr: 1, shadowSize: 2048, shadowType: THREE.PCFShadowMap, shadowRadius: 2.5, shadowDist: 240,
    post: true, ao: { half: true, samples: 12 }, bloom: { strength: .38, radius: .72 }, smaa: true, dof: 'cutscene', vignette: .12, grain: 0, ca: 0, outline: .85, hdriRes: ['2k', '4k'], adaptive: true },
  cinematic: { pr: () => 2, minPr: 1, shadowSize: 4096, shadowType: THREE.PCFShadowMap, shadowRadius: 3, shadowDist: 320,
    post: true, ao: { half: false, samples: 16 }, bloom: { strength: .42, radius: .75 }, smaa: true, dof: 'always', vignette: .14, grain: 0, ca: 0, outline: 1, hdriRes: ['4k', '2k'], adaptive: false },
};

/* ---------- time of day (design/brief.md section 2) ---------- */
// el/az in degrees; az measured clockwise from north (-z) toward east (+x).
export const TOD = {
  day: { hdri: 'kloofendal_48d_partly_cloudy_puresky', el: 58, az: 200, color: 0xFFF4E5, intensity: 3.2, env: .38, exposure: .85,
    fog: [0xCFDCE6, .0012], hemi: [0xdfe9ff, 0x6b6250, .15], bloomThreshold: 8, grade: { sat: 1.04, contrast: 1.04, lift: [0, 0, .004], gain: [1, 1, 1] } },
  // fix loop 1 (visual P1-4): warmth lives in the key light, cool skylight in the shadows, neutral grade, thinner fog
  // fix loop 2 (visual N1): loop 1 overcorrected to grey; sun higher and stronger, warm gain, cooler/weaker skylight
  golden: { hdri: 'venice_sunset', el: 13, az: 255, color: 0xFFC08A, intensity: 3.3, env: .32, exposure: 1.0, dome: 'sky',
    fog: [0xD9BFA4, .0009], hemi: [0xC4C8CF, 0x6a5440, .14], bloomThreshold: 6, grade: { sat: 1.08, contrast: 1.06, lift: [0, 0, .004], gain: [1.045, 1, .935] } },
  dusk: { hdri: null, el: -3, fillEl: 6, az: 265, color: 0xFF8A5C, intensity: .35, env: .5, exposure: 1.2,
    fog: [0x4A4F7A, .0026], hemi: [0x8c88c8, 0x30283a, .2], bloomThreshold: 1.6, grade: { sat: 1.02, contrast: 1.05, lift: [.004, 0, .012], gain: [1, .98, 1.03] } },
  // user request 2026-12-18: "remove all the sunlight". No direct sun at all (no sun light, no sun shadows, no glare):
  // the scene is lit only by the sky (image light + hemisphere), and the sun's spot in the sky image is clamped flat.
  nosun: { hdri: 'kloofendal_48d_partly_cloudy_puresky', el: 58, az: 200, color: 0xFFFFFF, intensity: 0, env: .9, exposure: 1.0, noSun: true, clampMax: 1.4,
    fog: [0xCFD6DE, .0011], hemi: [0xe4ecf5, 0x6f6a5e, 1.1], bloomThreshold: 40, grade: { sat: 1.02, contrast: 1.03, lift: [0, 0, .004], gain: [1, 1, 1] } },
  night: { hdri: 'dikhololo_night', el: 35, az: 140, color: 0x9FB4FF, intensity: .18, env: .25, exposure: 1.35,
    fog: [0x10142A, .0016], hemi: [0x5a6a9a, 0x1a1a22, .06], bloomThreshold: 2.5, bloomMul: .667, grade: { sat: .98, contrast: 1.06, lift: [0, .002, .01], gain: [.98, 1, 1.04] } },
};

/* fix loop 1 (visual P1-4): height falloff on the scene fog. Only low streets get haze; tower tops and the sky stay
   clean. World Y is rebuilt from mvPosition (works for instanced and skinned meshes): world = mat3(view)^T (mv - t). */
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying float vFogWorldY;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tvFogWorldY = ( ( mvPosition.xyz - viewMatrix[3].xyz ) * mat3( viewMatrix ) ).y;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogWorldY;');
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('\tgl_FragColor.rgb = mix(', '\tfogFactor *= exp( - max( vFogWorldY, 0.0 ) * 0.015 );\n\tgl_FragColor.rgb = mix(');

const sunDir = (el, az) => new THREE.Vector3(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG));

/* ---------- finishing shader (movie pass, brief section 13): stylized animated-film grade ----------
   Runs in display space after tone mapping + SMAA. Aerial depth fog and a thin tinted ink line (depth + normal Sobel on
   the GTAO G-buffer, no extra scene render; High/Cinematic only), then saturation, contrast, a gentle warm white balance,
   lavender-lifted shadows, creamy highlights and a light vignette. grain/ca uniforms are kept (setPost API) but every
   tier sets them to 0 for the clean cartoon look. */
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, tNormal: { value: null }, hasDepth: { value: 0 },
    res: { value: new THREE.Vector2(1, 1) }, time: { value: 0 }, cameraNear: { value: .1 }, cameraFar: { value: 2000 },
    vignette: { value: 0 }, grain: { value: 0 }, ca: { value: 0 },
    sat: { value: 1.12 }, contrast: { value: 1.04 }, warmth: { value: .6 },
    lift: { value: new THREE.Vector3(.012, .010, .028) }, gain: { value: new THREE.Vector3(1, 1, 1) },
    outline: { value: 0 }, outlineW: { value: 1 }, ink: { value: new THREE.Vector3(.36, .33, .48) },   // multiply tint: dark plum-navy, never black
    fogColor: { value: new THREE.Vector3(.80, .86, .95) }, fogDensity: { value: .0045 }, fogStart: { value: 40 }, fogAmt: { value: .5 },
  },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: `#include <packing>
uniform sampler2D tDiffuse,tDepth,tNormal;uniform vec2 res;uniform float hasDepth,cameraNear,cameraFar,vignette,sat,contrast,warmth,outline,outlineW,fogDensity,fogStart,fogAmt,time,grain,ca;
uniform vec3 lift,gain,ink,fogColor;varying vec2 vUv;
float vz(vec2 uv){return -perspectiveDepthToViewZ(texture2D(tDepth,uv).x,cameraNear,cameraFar);}
vec3 nr(vec2 uv){return texture2D(tNormal,uv).xyz*2.-1.;}
void main(){
 vec3 c=texture2D(tDiffuse,vUv).rgb;
 if(hasDepth>.5&&texture2D(tDepth,vUv).x<1.){
  float z=vz(vUv);
  c=mix(c,fogColor,fogAmt*(1.-exp(-max(z-fogStart,0.)*fogDensity)));          // aerial perspective toward the sky tint
  if(outline>0.){
   vec2 px=outlineW/res;float Z[9];vec3 N[9];
   for(int j=0;j<3;j++)for(int i=0;i<3;i++){vec2 o=vec2(float(i-1),float(j-1))*px;Z[j*3+i]=vz(vUv+o);N[j*3+i]=nr(vUv+o);}
   float lp=max(max(Z[3]+Z[5],Z[1]+Z[7]),max(Z[0]+Z[8],Z[2]+Z[6]))*.5-Z[4];      // near side of a depth step (planes ~0, even at grazing angles)
   float ed=smoothstep(.04,.12,lp/max(z,.5));                                   // relative depth step: silhouettes
   vec3 nx=-N[0]-2.*N[3]-N[6]+N[2]+2.*N[5]+N[8],ny=-N[0]-2.*N[1]-N[2]+N[6]+2.*N[7]+N[8];
   float en=smoothstep(.9,1.8,length(nx)+length(ny));                          // crease lines (box edges, cornices)
   float e=max(ed,en*.7)*outline*(1.-smoothstep(70.,180.,z))*texture2D(tNormal,vUv).a;   // fades with distance; alpha 0 = foliage, no ink
   c=mix(c,c*ink,e);
  }
 }
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(vec3(l),c,sat);c=(c-.5)*contrast+.5;
 c*=mix(vec3(1.),vec3(1.045,1.0,.93),warmth);                                    // gentle warm white balance
 c=c*gain+lift*(1.-c);                                                           // lavender-lifted shadows, no crushed blacks
 c+=smoothstep(.75,1.,l)*vec3(.02,.015,0.);                                      // creamy highlights
 vec2 d=vUv-.5;c*=1.-vignette*smoothstep(.25,1.,dot(d,d)*2.);
 gl_FragColor=vec4(clamp(c,0.,1.),1.);}`,
};
/* G-buffer stand-in for alpha-cut materials: packed view normal, cutout from the source map (instancing/skinning via chunks) */
const _cutMats = new WeakMap();
function cutNormalMat(src) {
  let m = _cutMats.get(src); if (m) return m;
  const tex = src.alphaMap || src.map;
  m = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uvT: { value: tex.matrix }, alphaTest: { value: src.alphaTest }, useG: { value: src.alphaMap ? 1 : 0 } },
    vertexShader: `#include <common>
#include <skinning_pars_vertex>
uniform mat3 uvT;varying vec2 vUv;varying vec3 vN;
void main(){
#include <beginnormal_vertex>
#include <skinbase_vertex>
#include <skinnormal_vertex>
#include <defaultnormal_vertex>
#include <begin_vertex>
#include <skinning_vertex>
#include <project_vertex>
vN=normalize(transformedNormal);vUv=(uvT*vec3(uv,1.)).xy;}`,
    fragmentShader: `uniform sampler2D map;uniform float alphaTest,useG;varying vec2 vUv;varying vec3 vN;
void main(){vec4 t=texture2D(map,vUv);if((useG>.5?t.g:t.a)<alphaTest)discard;vec3 n=normalize(vN)*(gl_FrontFacing?1.:-1.);gl_FragColor=vec4(n*.5+.5,0.);}`,
    side: src.side,
  });
  m.allowOverride = false; m.userData.cutOf = src; _cutMats.set(src, m); return m;
}

/* People: their bodies are deformed in characters.js shaders the override cannot reproduce, and they carry their own
   inverted-hull ink. They enter the G-buffer with ink mask 0 (normal alpha), so the post line never doubles or offsets. */
const _noInk = {};
function noInkMat(side) {
  if (_noInk[side]) return _noInk[side];
  const m = new THREE.ShaderMaterial({ vertexShader: `#include <common>
#include <skinning_pars_vertex>
varying vec3 vN;
void main(){
#include <beginnormal_vertex>
#include <skinbase_vertex>
#include <skinnormal_vertex>
#include <defaultnormal_vertex>
#include <begin_vertex>
#include <skinning_vertex>
#include <project_vertex>
vN=normalize(transformedNormal);}`, fragmentShader: 'varying vec3 vN;void main(){gl_FragColor=vec4(normalize(vN)*(gl_FrontFacing?.5:-.5)+.5,0.);}', side });
  m.allowOverride = false; return (_noInk[side] = m);
}
function inkOff(o) {
  const u = o.userData; if (u.__inkOff !== undefined) return u.__inkOff;
  let off = false; for (let q = o; q; q = q.parent) { const d = q.userData; if (q.isSkinnedMesh || q.name === 'om-rig' || q.name === 'om-outline' || d.rig || d.role || d.person) { off = true; break; } }
  return (u.__inkOff = off);
}

/* Stylized grade on top of each TOD grade (sat multiplies, lift adds). Tunable at runtime: engine.style */
// Measured 2026-12-28 (shots/movie/final/grade_tests): sat 1.06 + exposure x0.92 under Neutral halves clipped paving vs 1.10/x1;
// bloom threshold .85 (cameras TODO) clipped 12-24 % of the frame in no-sun daylight, so the TOD thresholds stay (emissives/night only).
export const STYLE = { sat: 1.06, contrast: 1.0, warmth: .6, lift: [.012, .010, .028], exposure: .92, bloomThreshold: null };

/* ---------- sky dome: equirect HDR (or procedural Sky) with fog-matched horizon ---------- */
function makeHdriDome() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, rot: { value: new THREE.Matrix3() }, intensity: { value: 1 }, fogColor: { value: new THREE.Color() }, horizonFog: { value: .6 }, horizonEnd: { value: .16 }, clampMax: { value: 40 } },
    vertexShader: 'varying vec3 vDir;void main(){vDir=normalize((modelMatrix*vec4(position,0.0)).xyz);vec4 p=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0);gl_Position=p.xyww;}',
    fragmentShader: `uniform sampler2D map;uniform mat3 rot;uniform float intensity,horizonFog,horizonEnd,clampMax;uniform vec3 fogColor;varying vec3 vDir;
#include <common>
void main(){vec3 d=normalize(rot*normalize(vDir));vec2 uv=vec2(atan(d.z,d.x)*RECIPROCAL_PI2+.5,asin(clamp(d.y,-1.,1.))*RECIPROCAL_PI+.5);
 vec3 c=min(texture2D(map,uv).rgb*intensity,vec3(clampMax));
 float f=horizonFog*(1.-smoothstep(-.02,horizonEnd,vDir.y));c=mix(c,fogColor,f);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: true,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(950, 48, 24), mat);
  m.frustumCulled = false; m.renderOrder = -1000; m.userData.noAO = true; m.userData.part = 'engine-sky'; m.name = 'engine-sky';
  return m;
}

class Engine {
  constructor() {
    this.renderer = null; this.scene = null; this.camera = null; this.host = null;
    this.tier = 'high'; this.tod = 'golden'; this.composer = null; this.passes = {};
    this.sun = null; this.fill = null; this.hemi = null;
    this.exposureMul = 1; this.envCache = new Map(); this._todToken = 0; this._listeners = { tod: [], quality: [], beforeRender: [], afterRender: [] };
    this.interior = null; this.dof = { enabled: false, focus: 20, aperture: .00012, maxblur: .006 };
    this.capture = false; this.fixedSize = null; this.adaptive = { pr: 1, acc: 0, frames: 0, good: 0 };
    this.stats = { fps: 0, calls: 0, tris: 0, pixelRatio: 1 }; this._fpsAcc = 0; this._fpsN = 0;
    this.reducedMotion = reducedMotion; this.assets = assets; this.TOD = TOD; this.LAYERS = LAYERS; this.style = STYLE;
  }

  /** Create the WebGLRenderer and attach it to host. Throws if WebGL is unavailable (main.js shows its message). */
  createRenderer(host) {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1;   // movie pass: Neutral keeps saturated cartoon paint (AgX greyed it)
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    // fix loop 1 (perf P1-1): GTAO's normal pass and Bokeh's depth pass are full scene renders and re-ran the shadow maps.
    // Shadows now render once per frame: render()/accumAdd() raise needsUpdate right before the first scene render.
    r.shadowMap.autoUpdate = false; this._shadowFrame = 0;
    r.setClearColor(0x0a0c14, 1);
    host.appendChild(r.domElement);
    this.renderer = r; this.host = host; assets.setRenderer(r);
    this.pmrem = new THREE.PMREMGenerator(r);
    return r;
  }

  /** Sun light with built-in 2-cascade shadows (three r187 SunLight). Legacy code treats it like a DirectionalLight. */
  createSun(color, intensity) {
    const s = new SunLight(color, intensity);
    s.castShadow = true; s.shadow.bias = -.0004; s.shadow.normalBias = .04;
    this.sun = s;
    return s;
  }

  /** Called once by main.js after the legacy scene exists. */
  attach({ scene, camera, hemi }) {
    this.scene = scene; this.camera = camera; this.hemi = hemi;
    camera.layers.enable(LAYERS.EXTERIOR);
    scene.fog = new THREE.FogExp2(0xE9A77F, .002);
    this.dome = makeHdriDome(); scene.add(this.dome);
    this.skyProc = new Sky(); this.skyProc.scale.setScalar(900); clampSky(this.skyProc.material, 24); this.skyProc.visible = false; this.skyProc.userData.noAO = true; this.skyProc.userData.part = 'engine-sky'; scene.add(this.skyProc);
    // weak fill from the opposite side of the sun (dusk "fill at 6 deg", and keeps faces off pure black)
    this.fill = new THREE.DirectionalLight(0xffffff, 0); this.fill.castShadow = false; scene.add(this.fill); scene.add(this.fill.target);
    scene.add(this.sun.target || new THREE.Object3D());
    this.setQuality(this.pickDefaultTier(), { silent: true });
  }

  pickDefaultTier() {
    const q = new URLSearchParams(location.search).get('q');
    if (q && TIERS.includes(q)) return q;
    try { const s = localStorage.getItem('ownerMode_quality'); if (s && TIERS.includes(s) && s !== 'cinematic') return s; } catch (e) { /* storage off */ }
    if ((navigator.hardwareConcurrency || 8) <= 4 || matchMedia('(pointer:coarse)').matches) return 'medium';
    return 'high';
  }

  get settings() { return TIER_SETTINGS[this.tier]; }

  /* ---------- quality ---------- */
  setQuality(tier, opt = {}) {
    if (!TIERS.includes(tier)) return;
    const prevType = this.renderer.shadowMap.type;
    this.tier = tier; const T = this.settings;
    if (!opt.silent && tier !== 'cinematic') { try { localStorage.setItem('ownerMode_quality', tier); } catch (e) { /* ignore */ } }
    this.adaptive.pr = T.pr();
    const r = this.renderer;
    r.shadowMap.type = T.shadowType;
    if (this.sun) {
      const sh = this.sun.shadow;
      sh.mapSize.set(T.shadowSize, T.shadowSize); sh.radius = T.shadowRadius; sh.camera.near = .5; sh.camera.far = T.shadowDist;
      if (sh.map) { sh.map.dispose(); sh.map = null; }
    }
    if (prevType !== T.shadowType && this.scene) this.scene.traverse(o => { const ms = o.material ? [].concat(o.material) : []; ms.forEach(m => m.needsUpdate = true); });
    this.buildComposer();
    this.resize();
    this._emit('quality', tier);
    if (this.tod && this.scene && !opt.silent) this.setTimeOfDay(this.tod, { instant: true });
  }

  buildComposer() {
    if (this.composer) { this.composer.passes.forEach(p => p.dispose && p.dispose()); this.composer.dispose(); this.composer = null; this.passes = {}; }
    const T = this.settings; if (!T.post || !this.scene) return;
    const r = this.renderer, w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 0 });
    const c = new EffectComposer(r, rt);
    const P = this.passes;
    P.render = new RenderPass(this.scene, this.camera); c.addPass(P.render);
    if (T.ao) {
      const g = new GTAOPass(this.scene, this.camera, w, h);
      g.output = GTAOPass.OUTPUT.Default; g.blendIntensity = .75;
      g.updateGtaoMaterial({ radius: .6, distanceExponent: 1.2, thickness: 1.2, scale: 1, samples: T.ao.samples, distanceFallOff: 1, screenSpaceRadius: false });
      g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
      // transparent meshes, alpha-cut cards, sprites, sky and anything tagged noAO stay out of the AO G-buffer
      const ov = g._overrideVisibility.bind(g);
      g._overrideVisibility = function () {
        ov(); const cache = this._visibilityCache;
        this.scene.traverse(o => {
          if (!o.visible) return; const m = o.material;
          if (o.isSprite || o.userData.noAO || (m && !Array.isArray(m) && (m.transparent || m.depthWrite === false || m.isShaderMaterial && !m.lights))) { o.visible = false; cache.push(o); }
          // movie pass: alpha-cut cards (leaves, rails, nets, seat cards) draw with a cutout normal material instead of the
          // override (which made them solid quads: box AO and box ink lines). Normal alpha 0 = no ink on foliage noise.
          else if (o.isMesh && inkOff(o)) { swaps.push(o, m); o.material = noInkMat(m && !Array.isArray(m) ? m.side : THREE.FrontSide); }   // people: own cel shading + hull ink (characters.js)
          else if (o.isMesh && m && !Array.isArray(m) && m.alphaTest > 0 && (m.map || m.alphaMap)) { swaps.push(o, m); o.material = cutNormalMat(m); }
        });
      };
      const swaps = [], rv = g._restoreVisibility.bind(g);
      g._restoreVisibility = function () { rv(); for (let i = 0; i < swaps.length; i += 2) swaps[i].material = swaps[i + 1]; swaps.length = 0; };
      if (T.ao.half) { const ss = g.setSize.bind(g); g.setSize = (W, H) => ss(Math.max(1, W >> 1), Math.max(1, H >> 1)); }
      P.gtao = g; c.addPass(g);
    }
    if (T.dof) { P.bokeh = new BokehPass(this.scene, this.camera, { focus: 20, aperture: .0001, maxblur: .005 }); P.bokeh.enabled = !reducedMotion && T.dof === 'always'; c.addPass(P.bokeh); }
    if (T.bloom) { P.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), T.bloom.strength, T.bloom.radius, 1.0); c.addPass(P.bloom); }
    P.output = new OutputPass(); c.addPass(P.output);
    if (T.smaa) { P.smaa = new SMAAPass(); c.addPass(P.smaa); }
    P.finish = new ShaderPass(FinishShader); c.addPass(P.finish);
    const U = P.finish.uniforms; U.vignette.value = T.vignette; U.grain.value = T.grain || 0; U.ca.value = reducedMotion ? 0 : (T.ca || 0);
    U.cameraNear.value = this.camera.near; U.cameraFar.value = this.camera.far;
    if (P.gtao && T.outline) {                       // reuse GTAO's normal+depth G-buffer: no extra scene render
      const nrt = P.gtao.normalRenderTarget;
      U.tDepth.value = nrt.depthTexture; U.tNormal.value = nrt.texture; U.hasDepth.value = 1; U.outline.value = T.outline;
      U.outlineW.value = 1;
    }
    this.composer = c;
    this._applyGrade(); this._applyFog();
  }
  /** Finish-pass aerial fog + outline strength for the current TOD / room (movie pass). */
  _applyFog() {
    const f = this.passes.finish; if (!f) return; const U = f.uniforms, P = TOD[this.tod] || TOD.nosun, T = this.settings, o = this.interior;
    const c = new THREE.Color().setHex(P.fog[0], THREE.LinearSRGBColorSpace); U.fogColor.value.set(c.r, c.g, c.b);
    const night = this.tod === 'night';
    U.fogAmt.value = o && !o.windowView ? 0 : night ? .35 : .5; U.fogStart.value = night ? 60 : 40;
    if (U.hasDepth.value) U.outline.value = (T.outline || 0) * (o ? .6 : 1);
  }

  /* ---------- time of day ---------- */
  /** Switch lighting preset: 'day' | 'golden' | 'dusk' | 'night'. Resolves when the HDRI is ready (falls back to procedural sky). */
  setTimeOfDay(name, opt = {}) {
    const p = this._setTOD(name, opt); this.pending = p;
    p.finally(() => { if (this.pending === p) this.pending = null; });
    return p;
  }
  syncSunShadow() { const P = TOD[this.tod]; if (this.sun && P) this.sun.castShadow = P.el > 0 && !P.noSun && !this.interior && !this.floodShadow; }
  async _setTOD(name, opt = {}) {
    const P = TOD[name]; if (!P || !this.scene) return;
    this.tod = name; const token = ++this._todToken;
    const sc = this.scene, sun = this.sun;
    const key = sunDir(P.el, P.az);
    sun.position.copy(key).multiplyScalar(200); sun.color.setHex(P.color); sun.intensity = P.intensity;
    sun.castShadow = P.el > 0 && !P.noSun && !this.interior && !this.floodShadow; // floodShadow: High+ night match, the 2 shadowed floods replace the moon cascade (same shadow budget) // fix loop 2 (perf P1-1): no sun shadow pass inside any room
    if (P.fillEl !== undefined) { this.fill.position.copy(sunDir(P.fillEl, P.az)).multiplyScalar(200); this.fill.color.setHex(P.color); this.fill.intensity = .45; }
    else { this.fill.position.copy(sunDir(25, P.az + 180)).multiplyScalar(200); this.fill.color.setHex(P.hemi[0]); this.fill.intensity = P.intensity * .04; }
    if (this.hemi) { this.hemi.color.setHex(P.hemi[0]); this.hemi.groundColor.setHex(P.hemi[1]); this.hemi.intensity = P.hemi[2]; }
    if (!this.interior) { sc.fog = sc.fog && sc.fog.isFogExp2 ? sc.fog : new THREE.FogExp2(0, 0); sc.fog.color.setHex(P.fog[0]); sc.fog.density = P.fog[1]; }
    this.baseExposure = P.exposure; this._applyExposure();
    if (this.passes.bloom) { this.passes.bloom.threshold = STYLE.bloomThreshold ?? P.bloomThreshold; if (this.settings.bloom) this.passes.bloom.strength = this.settings.bloom.strength * (P.bloomMul || 1); }
    this._applyGrade(); this._applyFog();
    this.dome.material.uniforms.fogColor.value.setHex(P.fog[0]);
    // environment
    let env = null;
    if (P.hdri) env = await this._loadHdri(P.hdri, key);
    if (token !== this._todToken) return; // superseded
    if (env) {
      sc.environment = env.pmrem; sc.environmentIntensity = P.env; sc.environmentRotation.set(0, env.rotY, 0);
      sc.background = null; this.skyProc.visible = false; this.dome.visible = true;
      const u = this.dome.material.uniforms; u.map.value = env.tex; u.rot.value.setFromMatrix4(new THREE.Matrix4().makeRotationY(env.rotY)).transpose();
      u.clampMax.value = P.clampMax || 40;
      u.intensity.value = P.env * (name === 'night' ? 1.6 : 1); u.horizonFog.value = name === 'night' ? 1 : .55; u.horizonEnd.value = name === 'night' ? .58 : .16; /* fix loop 2 (visual P2-3): 35 deg */ // fix loop 1 (visual P2-3): the night HDRI horizon is forest; fade it into sea haze
      if (P.dome === 'sky') { this._skyUniforms(P, name); this.dome.visible = false; this.skyProc.visible = true; }
    } else {
      // procedural sky (dusk preset, or HDRI missing)
      const s = this.skyProc, u = this._skyUniforms(P, name);
      const es = new THREE.Scene(); const sk = new Sky(); sk.scale.setScalar(50); sk.material.uniforms.sunPosition.value.copy(u.sunPosition.value);
      ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'].forEach(k => sk.material.uniforms[k].value = u[k].value); es.add(sk);
      if (this._procEnv) this._procEnv.dispose();
      this._procEnv = this.pmrem.fromScene(es); sk.geometry.dispose(); sk.material.dispose();
      sc.environment = this._procEnv.texture; sc.environmentIntensity = P.env * (name === 'night' ? .15 : 1); sc.environmentRotation.set(0, 0, 0);
      this.dome.visible = false; s.visible = true; sc.background = null;
    }
    if (this.interior) this._applyInterior();
    this._emit('tod', name);
    // warm the other preset the game will need next (golden <-> night) so match start does not hitch
    if (!opt.noPreload) { const other = name === 'night' ? TOD.golden : TOD.night; if (other.hdri) setTimeout(() => this._loadHdri(other.hdri, sunDir(other.el, other.az)), 1500); }
  }

  _skyUniforms(P, name) {
    const u = this.skyProc.material.uniforms, el = Math.max(P.el, -4);
    u.turbidity.value = name === 'dusk' ? 4 : name === 'golden' ? 3.5 : 7; u.rayleigh.value = name === 'night' ? .2 : name === 'golden' ? 2.0 : 2.4; // fix loop 1: blue zenith at golden
    u.mieCoefficient.value = name === 'golden' ? .004 : .006; u.mieDirectionalG.value = .86;
    u.sunPosition.value.copy(sunDir(el, P.az));
    if (u.cloudCoverage) { u.cloudCoverage.value = name === 'golden' ? .45 : .35; u.cloudDensity.value = .45; u.time.value = 0; }
    return u;
  }
  async _loadHdri(id, keyDir) {
    const res = this.settings.hdriRes, ckey = id + '@' + res[0];
    if (this.envCache.has(ckey)) return this.envCache.get(ckey);
    const cands = [];
    for (const r of res) cands.push(`hdri/${id}_${r}.hdr`);
    const p = (async () => {
      const tex = await assets.loadHDR(cands);
      if (!tex) return null;
      const pm = this.pmrem.fromEquirectangular(tex).texture;
      // align the HDRI's own sun with our key light azimuth so sky, reflections and shadows agree
      const hd = brightestDir(tex);
      const rotY = hd ? Math.atan2(keyDir.x, keyDir.z) - Math.atan2(hd.x, hd.z) : 0;
      return { tex, pmrem: pm, rotY, sunDirHdri: hd };
    })();
    this.envCache.set(ckey, p);
    // keep at most 2 HDRIs resident (texture memory budget)
    if (this.envCache.size > 2) { const [k, v] = this.envCache.entries().next().value; this.envCache.delete(k); v.then(e => { if (e && e.tex !== this.dome.material.uniforms.map.value) { e.tex.dispose(); e.pmrem.dispose(); } }); }
    return p;
  }

  onTimeOfDay(fn) { this._listeners.tod.push(fn); }
  onQuality(fn) { this._listeners.quality.push(fn); }
  onBeforeRender(fn) { this._listeners.beforeRender.push(fn); }
  _emit(k, v) { for (const f of this._listeners[k]) { try { f(v); } catch (e) { console.warn('[engine] listener', e); } } }

  /* ---------- exposure, grade, DOF ---------- */
  setExposure(mul) { this.exposureMul = mul; this._applyExposure(); }
  _applyExposure() { const e = (this.interior && this.interior.exposure) || this.baseExposure || 1; this.renderer.toneMappingExposure = e * this.exposureMul * (STYLE.exposure || 1); }
  setGrade(g) { this._gradeOverride = g; this._applyGrade(); }
  _applyGrade() {
    const f = this.passes.finish; if (!f) return;
    const g = this._gradeOverride || (TOD[this.tod] || TOD.golden).grade; const u = f.uniforms;
    u.sat.value = g.sat * STYLE.sat; u.contrast.value = g.contrast * STYLE.contrast; u.warmth.value = STYLE.warmth;
    u.lift.value.fromArray(g.lift).add(new THREE.Vector3().fromArray(STYLE.lift)); u.gain.value.fromArray(g.gain);
  }
  /** Depth of field. High tier: only when a cutscene/replay asks. Cinematic: always on (auto-focus unless focus given). */
  setDOF(o) { Object.assign(this.dof, o); const b = this.passes.bokeh; if (!b) return; b.enabled = !reducedMotion && (this.settings.dof === 'always' || !!this.dof.enabled); }
  /** Override post amounts at runtime: {vignette, grain, ca, bloom} */
  setPost(o) { const f = this.passes.finish; if (f) { ['vignette', 'grain', 'ca'].forEach(k => { if (o[k] !== undefined) f.uniforms[k].value = o[k]; }); } if (o.bloom !== undefined && this.passes.bloom) this.passes.bloom.strength = o.bloom; }

  /* ---------- interiors ---------- */
  /** Enter interior lighting mode. o = {windowView, envIntensity, environment, exposure, fog}. null to leave. */
  setInterior(o) {
    const cam = this.camera;
    if (o) {
      // fix loop 1 (perf P1-2): window rooms no longer render layer 0 (the whole district). They render the room (layer 1)
      // plus the stadium window set (layer 2), and layer 2 only while the glass is in the frustum (setWindowVisible).
      this.interior = o; cam.layers.enable(LAYERS.INTERIOR); cam.layers.disable(LAYERS.EXTERIOR);
      if (this.sun) this.sun.castShadow = false; // fix loop 2 (perf P1-1): rooms fake the sun patch, no cascade pass
      if (o.windowView) cam.layers.enable(LAYERS.WINDOW); else cam.layers.disable(LAYERS.WINDOW);
      this._applyInterior(); this._applyFog();
    } else {
      this.interior = null; cam.layers.disable(LAYERS.INTERIOR); cam.layers.disable(LAYERS.WINDOW); cam.layers.enable(LAYERS.EXTERIOR);
      this.setTimeOfDay(this.tod, { instant: true, noPreload: true });
    }
    this._applyExposure();
  }
  /** Window rooms: show/hide the stadium window set (layer 2). Does not change the light set, so no shader recompiles. */
  setWindowVisible(on) { const cam = this.camera; if (!this.interior || !this.interior.windowView) return; if (on) cam.layers.enable(LAYERS.WINDOW); else cam.layers.disable(LAYERS.WINDOW); }
  /** Exposure multiplier ramp over sec seconds (tunnel walk-outs). Instant under reduced motion. */
  rampExposure(mul, sec = 1.2) { if (reducedMotion || sec <= 0) { this._ramp = null; this.setExposure(mul); return; } this._ramp = { from: this.exposureMul, to: mul, t: 0, d: sec }; }
  _applyInterior() {
    const o = this.interior, sc = this.scene; if (!o) return;
    if (o.environment) { sc.environment = o.environment; sc.environmentRotation.set(0, 0, 0); }
    sc.environmentIntensity = o.envIntensity !== undefined ? o.envIntensity : .35;
    if (!o.windowView) sc.fog = null;
  }

  /* ---------- size, adaptive resolution ---------- */
  resize() {
    const r = this.renderer; if (!r) return;
    const w = this.fixedSize ? this.fixedSize[0] : innerWidth, h = this.fixedSize ? this.fixedSize[1] : innerHeight;
    const pr = this.fixedSize ? 1 : this.adaptive.pr;
    r.setPixelRatio(pr); r.setSize(w, h, !this.fixedSize);
    if (this.fixedSize) { r.domElement.style.width = '100%'; r.domElement.style.height = '100%'; }
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    if (this.passes.finish) this.passes.finish.uniforms.res.value.set(w * pr, h * pr);
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    this.stats.pixelRatio = pr;
  }
  _adapt(dt) {
    const T = this.settings, A = this.adaptive; if (!T.adaptive || this.capture || this.fixedSize) return;
    A.acc += dt; A.frames++;
    if (A.acc < 2) return;
    const fps = A.frames / A.acc; A.acc = 0; A.frames = 0;
    // fix loop 1 (perf P2-7): recover +0.1 per 2 s window above 58.5 fps; a drop below 55 fps lowers pr and caps the
    // recovery one step lower for 20 s, so pr settles instead of see-sawing (each step reallocates the render targets)
    const base = T.pr(); A.ceilT = Math.max(0, (A.ceilT || 0) - 2); const cap = A.ceilT > 0 ? Math.min(base, A.ceil) : base;
    if (fps < 45 && A.pr > T.minPr + 1e-3) { A.pr = Math.max(T.minPr, +(A.pr - .1).toFixed(2)); A.ceil = A.pr; A.ceilT = 20; A.good = 0; this.resize(); }
    else if (fps > 52 && A.pr < cap - 1e-3) { A.pr = Math.min(cap, +(A.pr + .1).toFixed(2)); A.good = 0; this.resize(); }
    else A.good = 0;
  }
  /** Back to the tier's base pixel ratio (scene changes: interior enter/exit, full time). */
  resetAdaptive() { const T = this.settings; if (!T.adaptive || this.capture || this.fixedSize) return; this.adaptive.acc = 0; this.adaptive.frames = 0; this.adaptive.ceilT = 0; if (Math.abs(this.adaptive.pr - T.pr()) > 1e-3) { this.adaptive.pr = T.pr(); this.resize(); } }

  /* ---------- per-frame ---------- */
  /** Render one frame. dt in seconds (used for adaptive resolution, grain animation). */
  render(dt = 1 / 60) {
    const r = this.renderer, sc = this.scene, cam = this.camera;
    r.info.reset();
    if (this._ramp) { const q = this._ramp; q.t += dt; const u = Math.min(1, q.t / q.d), e = u * u * (3 - 2 * u); this.exposureMul = q.from + (q.to - q.from) * e; this._applyExposure(); if (u >= 1) this._ramp = null; }
    this._emit('beforeRender', dt);
    this.dome.position.copy(cam.position); this.skyProc.position.copy(cam.position);
    if (this.passes.bokeh && this.passes.bokeh.enabled) this._updateDOF();
    if (this.passes.finish) { const U = this.passes.finish.uniforms; U.cameraNear.value = cam.near; U.cameraFar.value = cam.far; }
    if (this.passes.finish) this.passes.finish.uniforms.time.value = reducedMotion ? 0 : (this.passes.finish.uniforms.time.value + dt) % 1000;
    this._armShadows();
    if (this.composer) this.composer.render(dt); else r.render(sc, cam);
    this._fpsAcc += dt; this._fpsN++;
    if (this._fpsAcc >= 1) { this.stats.fps = this._fpsN / this._fpsAcc; this._fpsAcc = 0; this._fpsN = 0; }
    this.stats.calls = r.info.render.calls; this.stats.tris = r.info.render.triangles;
    this._adapt(dt);
  }
  /** Shadow maps render on the next scene render only (once per frame; Low refreshes every 2nd frame). */
  _armShadows(force) { const every = this.settings.shadowEvery || 1; if (force || every <= 1 || (this._shadowFrame++ % every) === 0) this.renderer.shadowMap.needsUpdate = true; }
  _updateDOF() {
    const b = this.passes.bokeh.uniforms, d = this.dof;
    let focus = d.focus; const tgt = d.target || this.focusTarget;
    if (d.auto !== false && tgt) focus = this.camera.position.distanceTo(tgt);
    // blur grows with |1/focus - 1/depth|: scale the aperture down for distant subjects (drone shots stay sharp)
    b.focus.value = focus; b.aperture.value = d.aperture * Math.min(1, 20 / Math.max(1, focus)); b.maxblur.value = d.maxblur;
  }

  /* ---------- accumulation (capture: motion blur + supersampling) ---------- */
  accumBegin() {
    const w = this.renderer.domElement.width, h = this.renderer.domElement.height;
    if (!this._accRT || this._accRT.width !== w || this._accRT.height !== h) {
      if (this._accRT) this._accRT.dispose();
      this._accRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
      const q = (frag, blending) => new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: frag, blending, depthTest: false, depthWrite: false, transparent: blending !== THREE.NoBlending, toneMapped: false }));
      this._accAdd = q('uniform sampler2D t;uniform float k;varying vec2 vUv;void main(){gl_FragColor=vec4(texture2D(t,vUv).rgb*k,1.);}', THREE.AdditiveBlending);
      this._accAdd.material.blendSrcAlpha = THREE.OneFactor;
      this._accOut = q('uniform sampler2D t;varying vec2 vUv;void main(){gl_FragColor=vec4(texture2D(t,vUv).rgb,1.);}', THREE.NoBlending);
      this._accScene = new THREE.Scene(); this._accCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    }
    const r = this.renderer; r.setRenderTarget(this._accRT); r.setClearColor(0, 1); r.clear(); r.setRenderTarget(null); r.setClearColor(0x0a0c14, 1);
  }
  /** Render the current state into the accumulator with weight 1/n and sub-pixel jitter (jx, jy in pixels). */
  accumAdd(n, jx = 0, jy = 0) {
    const r = this.renderer, cam = this.camera, c = this.composer;
    const w = r.domElement.width, h = r.domElement.height;
    if (jx || jy) cam.setViewOffset(w, h, jx, jy, w, h);
    this._emit('beforeRender', 0);
    this.dome.position.copy(cam.position); this.skyProc.position.copy(cam.position);
    if (this.passes.bokeh && this.passes.bokeh.enabled) this._updateDOF();
    let tex; this._armShadows(true);
    if (c) { c.renderToScreen = false; c.render(0); tex = c.readBuffer.texture; c.renderToScreen = true; }
    else { if (!this._plainRT || this._plainRT.width !== w) { this._plainRT && this._plainRT.dispose(); this._plainRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }); } r.setRenderTarget(this._plainRT); r.render(this.scene, cam); r.setRenderTarget(null); tex = this._plainRT.texture; }
    if (jx || jy) cam.clearViewOffset();
    this._accAdd.material.uniforms.t.value = tex; this._accAdd.material.uniforms.k.value = 1 / n;
    this._accScene.children.length = 0; this._accScene.add(this._accAdd);
    const at = r.autoClear; r.autoClear = false; r.setRenderTarget(this._accRT); r.render(this._accScene, this._accCam); r.setRenderTarget(null); r.autoClear = at;
  }
  accumEnd() {
    const r = this.renderer; this._accOut.material.uniforms.t.value = this._accRT.texture;
    this._accScene.children.length = 0; this._accScene.add(this._accOut);
    const tm = r.toneMapping; r.toneMapping = THREE.NoToneMapping; const cs = r.outputColorSpace; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.setRenderTarget(null); r.render(this._accScene, this._accCam);
    r.toneMapping = tm; r.outputColorSpace = cs;
  }

  /** Fix the drawing buffer size (capture). null returns to window size. */
  setFixedSize(w, h) { this.fixedSize = w ? [w, h] : null; this.resize(); }

  info() { const r = this.renderer.info; return { tier: this.tier, tod: this.tod, fps: +this.stats.fps.toFixed(1), pixelRatio: this.stats.pixelRatio, calls: this.stats.calls, tris: this.stats.tris, geometries: r.memory.geometries, textures: r.memory.textures, programs: (r.programs || []).length }; }
}

/* Clamp procedural sky radiance so the sun disc blooms like a lens, not a white-out. */
function clampSky(mat, max) {
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <tonemapping_fragment>', `gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(${max.toFixed(1)}));\n#include <tonemapping_fragment>`); };
  mat.customProgramCacheKey = () => 'skyclamp' + max; mat.needsUpdate = true;
}

/* Find the brightest direction in the upper hemisphere of an equirect HDR DataTexture (the sun / moon). */
function brightestDir(tex) {
  const img = tex.image; if (!img || !img.data) return null;
  const { width: W, height: H, data } = img; const half = data instanceof Uint16Array;
  const dec = half ? THREE.DataUtils.fromHalfFloat : (v => v);
  let best = -1, bx = 0, by = 0; const step = Math.max(1, W >> 9);
  for (let y = 0; y < H >> 1; y += step) for (let x = 0; x < W; x += step) {
    const i = (y * W + x) * 4; const l = dec(data[i]) * .2126 + dec(data[i + 1]) * .7152 + dec(data[i + 2]) * .0722;
    if (l > best) { best = l; bx = x; by = y; }
  }
  // texture uploads with flipY: row 0 is the top of the sky (v = 1)
  const u = (bx + .5) / W, v = 1 - (by + .5) / H;
  const phi = (u - .5) * Math.PI * 2, lat = (v - .5) * Math.PI;
  return new THREE.Vector3(Math.cos(lat) * Math.cos(phi), Math.sin(lat), Math.cos(lat) * Math.sin(phi));
}

export const engine = new Engine();
export default engine;
