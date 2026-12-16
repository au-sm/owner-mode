// Shared asset loader for every builder module (world, characters, interiors, ...).
// - Everything is cached: the same URL is fetched and decoded once.
// - Missing files never throw and never hit the network: assets/manifest.json lists what exists
//   (regenerate it with `python3 tools/make_manifest.py` after adding/removing assets).
//   A missing asset resolves to null so callers keep their procedural fallback.
// API reference: design/engine-notes.md ("Asset loader").
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const CDN = 'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/';
export const ASSET_BASE = new URL('../assets/', import.meta.url).href;
const TEXTURE_MAPS = { color: 'map', normal: 'normalMap', roughness: 'roughnessMap', ao: 'aoMap', metalness: 'metalnessMap', displacement: 'displacementMap', emissive: 'emissiveMap', opacity: 'alphaMap' };

let renderer = null, manifest = null, manifestP = null;
const cache = new Map();
const texLoader = new THREE.TextureLoader();
let gltfLoader = null;

function getGLTFLoader() {
  if (gltfLoader) return gltfLoader;
  const draco = new DRACOLoader().setDecoderPath(CDN + 'draco/gltf/');
  const ktx2 = new KTX2Loader().setTranscoderPath(CDN + 'basis/');
  if (renderer) ktx2.detectSupport(renderer);
  gltfLoader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  return gltfLoader;
}

// Accepts the coordinator's structured manifest ({hdri:{tod:{2k,4k}}, textures:{Name:[maps]}, models:[...], ...})
// and the flat {files:[...]} form written by tools/make_manifest.py. Produces a Set of paths relative to assets/.
function flattenManifest(j) {
  const out = new Set();
  const walk = v => { if (typeof v === 'string') { if (/\.[a-z0-9]{2,5}$/i.test(v)) out.add(v.replace(/^\/?(assets\/)?/, '')); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(j);
  if (j.textures && !Array.isArray(j.textures)) for (const [name, maps] of Object.entries(j.textures)) if (Array.isArray(maps)) maps.forEach(m => { if (!/\./.test(m)) out.add(`textures/${name}/${m}.jpg`); });
  return out;
}
const url = p => /^(https?:|data:|blob:)/.test(p) ? p : ASSET_BASE + p.replace(/^\/?(assets\/)?/, '');
const rel = p => p.replace(/^\/?(assets\/)?/, '');

const TEX_HERO = new Set(['Grass004', 'PavingStones130', 'Asphalt025C', 'Road012A', 'Bricks105', 'Plaster001']);
export const assets = {
  base: ASSET_BASE,
  setRenderer(r) { renderer = r; },

  /** Load assets/manifest.json once. Returns a Set of paths relative to assets/, or null if there is no manifest. */
  manifest() {
    if (!manifestP) manifestP = fetch(ASSET_BASE + 'manifest.json', { cache: 'no-cache' })
      .then(r => r.ok ? r.json() : null).then(j => { manifest = j ? flattenManifest(j) : null; return manifest; })
      .catch(() => (manifest = null));
    return manifestP;
  },
  /** true if the file is listed in the manifest (or there is no manifest at all). */
  async has(path) { const m = await this.manifest(); return !m || m.has(rel(path)); },
  /** First existing path from a candidate list (or null). */
  async first(paths) { for (const p of [].concat(paths)) if (await this.has(p)) return p; return null; },

  _cached(key, fn) { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); },

  /** Single texture. opts: {srgb, repeat:[u,v], anisotropy, flipY}. Resolves null if missing. */
  async texture(path, opts = {}) {
    if (!(await this.has(path))) return null;
    const base = await this._cached('tex:' + path, () => new Promise(res => texLoader.load(url(path), t => res(t), undefined, () => res(null))));
    if (!base) return null;
    const t = opts.repeat ? base.clone() : base;
    t.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (opts.flipY !== undefined) t.flipY = opts.flipY;
    t.anisotropy = Math.min(opts.anisotropy || 8, renderer ? renderer.capabilities.getMaxAnisotropy() : 4);
    if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
    t.needsUpdate = true;
    return t;
  },

  /**
   * PBR texture set in assets/textures/<name>/{color,normal,roughness,ao}.jpg (also tries .webp, .ktx2 is up to the optimizer).
   * Returns {map, normalMap, roughnessMap, aoMap, ...} with only the maps that exist ({} if none).
   * opts: {repeat, anisotropy, maps:['color','normal','roughness','ao']}
   */
  async textureSet(name, opts = {}) {
    const tier = (() => { try { return window.QUALITY || 'high'; } catch (e) { return 'high'; } })();
    // fix loop 1 (perf P1-4a): tier-sized variants made offline from the same CC0 sources (tools: macOS sips).
    // Low 512, Medium 1K, High 2K only for the ground/facade hero sets and 1K elsewhere, Cinematic full size.
    // High drops baked AO maps (GTAO runs there). KTX2 is still deferred (no encoder on this machine).
    const suf = tier === 'low' ? '_512' : tier === 'medium' ? '_1k' : tier === 'high' ? (TEX_HERO.has(name) ? '' : '_1k') : '';
    const maps = (opts.maps || ['color', 'normal', 'roughness', 'ao']).filter(k => !(k === 'ao' && tier === 'high'));
    const out = {};
    await Promise.all(maps.map(async k => {
      const p = await this.first([...(suf ? [`textures/${name}/${k}${suf}.jpg`] : []), `textures/${name}/${k}.jpg`, `textures/${name}/${k}.webp`, `textures/${name}/${k}.png`]);
      if (!p) return;
      const t = await this.texture(p, { srgb: k === 'color' || k === 'emissive', repeat: opts.repeat, anisotropy: opts.anisotropy });
      if (t) out[TEXTURE_MAPS[k]] = t;
    }));
    return out;
  },

  /**
   * Returns a MeshStandardMaterial (or MeshPhysicalMaterial if opts.physical) right away with fallback colour,
   * then fills the maps when the texture set arrives. material.userData.ready resolves to true/false.
   * opts: {color (fallback hex), roughness, metalness, normalScale, aoIntensity, worldUV: scale (units per tile), macro: {scale, strength}, physical, ...any material props}
   */
  pbr(name, opts = {}) {
    const { color = 0xbbbbbb, worldUV = 0, macro = null, physical = false, normalScale = 1, aoIntensity = 1, repeat, ...props } = opts;
    const m = new (physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ color, roughness: .85, metalness: 0, ...props });
    m.name = name;
    if (worldUV || macro) this.worldMaterial(m, { scale: worldUV || 0, macro });
    m.userData.ready = this.textureSet(name, { repeat }).then(set => {
      if (!set.map && !set.normalMap) return false;
      Object.assign(m, set);
      if (set.map) m.color.setHex(0xffffff);
      if (set.roughnessMap) m.roughness = props.roughness !== undefined ? props.roughness : 1; // map is authoritative
      if (set.normalMap) m.normalScale.set(normalScale, normalScale);
      if (set.aoMap) m.aoMapIntensity = aoIntensity;
      m.needsUpdate = true;
      return true;
    });
    return m;
  },

  /**
   * Patch a built-in material so its texture UVs come from world space (box projection on the dominant axis of the
   * world normal), so tiling never stretches on boxes of any size. scale = world units per texture tile (0 = keep mesh UVs).
   * macro = {scale: world units per noise cell (default 40), strength: 0..1 (default .18)} adds large-scale colour and
   * roughness variation so tiling never reads. Works with InstancedMesh and with normal/roughness/ao maps.
   */
  worldMaterial(material, { scale = 4, macro = null } = {}) {
    const ms = macro ? { scale: macro.scale || 40, strength: macro.strength ?? .18 } : null;
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (sh, r) => {
      if (prev) prev(sh, r);
      sh.uniforms.uWorldUvScale = { value: scale ? 1 / scale : 0 };
      sh.uniforms.uMacro = { value: new THREE.Vector2(ms ? 1 / ms.scale : 0, ms ? ms.strength : 0) };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWorldUvScale;\nvarying vec3 vWPosM;')
        .replace('#include <project_vertex>', `#include <project_vertex>
  vec4 wpM = vec4(transformed, 1.0);
  vec3 wnM = objectNormal;
  #ifdef USE_INSTANCING
    wpM = instanceMatrix * wpM; wnM = mat3(instanceMatrix) * wnM;
  #endif
  wpM = modelMatrix * wpM; wnM = normalize(mat3(modelMatrix) * wnM); vWPosM = wpM.xyz;
  if (uWorldUvScale > 0.0) {
    vec3 an = abs(wnM);
    vec2 wuv = an.y > max(an.x, an.z) ? wpM.xz * vec2(1.0, -1.0) : (an.x > an.z ? vec2(wpM.z * -sign(wnM.x), wpM.y) : vec2(wpM.x * sign(wnM.z), wpM.y));
    wuv *= uWorldUvScale;
    #ifdef USE_MAP
      vMapUv = (mapTransform * vec3(wuv, 1.0)).xy;
    #endif
    #ifdef USE_NORMALMAP
      vNormalMapUv = (normalMapTransform * vec3(wuv, 1.0)).xy;
    #endif
    #ifdef USE_ROUGHNESSMAP
      vRoughnessMapUv = (roughnessMapTransform * vec3(wuv, 1.0)).xy;
    #endif
    #ifdef USE_AOMAP
      vAoMapUv = (aoMapTransform * vec3(wuv, 1.0)).xy;
    #endif
    #ifdef USE_METALNESSMAP
      vMetalnessMapUv = (metalnessMapTransform * vec3(wuv, 1.0)).xy;
    #endif
  }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec2 uMacro; varying vec3 vWPosM;
float hM(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float nM(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hM(i),hM(i+vec2(1,0)),f.x),mix(hM(i+vec2(0,1)),hM(i+vec2(1,1)),f.x),f.y);}
float fbmM(vec2 p){return nM(p)*.55+nM(p*2.03+7.1)*.3+nM(p*4.1+3.3)*.15;}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
  float macroN = uMacro.y > 0.0 ? fbmM(vWPosM.xz * uMacro.x + vWPosM.y * uMacro.x * .5) : .5;
  diffuseColor.rgb *= mix(1.0 - uMacro.y, 1.0 + uMacro.y * .6, macroN);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor * mix(.9, 1.1, macroN), 0.02, 1.0);`);
    };
    const key = `wuv${scale}|${ms ? ms.scale + ',' + ms.strength : 0}`;
    const prevKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => prevKey() + key;
    material.needsUpdate = true;
    return material;
  },

  /** CPU alternative to worldMaterial: write box-projected UVs into a geometry (optionally through a matrix). */
  boxUV(geometry, scale = 4, matrix = null) {
    const pos = geometry.attributes.position, nor = geometry.attributes.normal; if (!nor) geometry.computeVertexNormals();
    const n = geometry.attributes.normal, uv = new Float32Array(pos.count * 2), p = new THREE.Vector3(), q = new THREE.Vector3();
    const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i); q.fromBufferAttribute(n, i); if (matrix) { p.applyMatrix4(matrix); q.applyMatrix3(nm).normalize(); }
      const ax = Math.abs(q.x), ay = Math.abs(q.y), az = Math.abs(q.z);
      let u, v; if (ay > ax && ay > az) { u = p.x; v = -p.z; } else if (ax > az) { u = -p.z * Math.sign(q.x); v = p.y; } else { u = p.x * Math.sign(q.z); v = p.y; }
      uv[i * 2] = u / scale; uv[i * 2 + 1] = v / scale;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geometry;
  },

  /** Equirect HDR (first existing candidate). Returns DataTexture (HalfFloat, EquirectangularReflectionMapping) or null. */
  async loadHDR(candidates) {
    const p = await this.first(candidates); if (!p) return null;
    return this._cached('hdr:' + p, () => new HDRLoader().loadAsync(url(p)).then(t => { t.mapping = THREE.EquirectangularReflectionMapping; return t; }).catch(e => { console.warn('[assets] HDR failed', p, e); return null; }));
  },

  /** glTF/GLB (Draco, Meshopt, KTX2 supported). Resolves the shared parsed gltf ({scene, animations, ...}) or null. */
  async gltf(path) {
    const p = await this.first([path, path.endsWith('.glb') ? path.replace(/\.glb$/, '.gltf') : path]); if (!p) return null;
    return this._cached('gltf:' + p, () => getGLTFLoader().loadAsync(url(p)).then(g => downscaleGltf(g)).catch(e => { console.warn('[assets] glTF failed', p, e); return null; }));
  },
  /** Fresh copy of a model scene (skinned meshes rebound via SkeletonUtils). opts: {shadows:true}. Shares geometry/materials. */
  async model(path, opts = {}) {
    const g = await this.gltf(path); if (!g) return null;
    const o = SkeletonUtils.clone(g.scene);
    if (opts.shadows !== false) o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    o.userData.animations = g.animations;
    return o;
  },
  /** Animation clips from a GLB (e.g. assets/animations/*.glb). [] if missing. */
  async animations(path) { const g = await this.gltf(path); return g ? g.animations : []; },
  /** Poly Haven model by id: assets/models/<id>.glb */
  polyhaven(id, opts) { return this.model(`models/${id}.glb`, opts); },

  /** Release a cached entry (textures/geometry stay alive while used elsewhere). */
  evict(key) { cache.delete(key); },
  cacheKeys() { return [...cache.keys()]; },
  SkeletonUtils,
};

/* fix loop 2 (perf P1-3): embedded GLB textures were 1024-2048 px on every tier (182 maps, ~536 MB). Resize them once at
   load, before the first upload: Low 256, Medium 512, High 1024 (512 for props under 2 m), Cinematic untouched. */
async function downscaleGltf(g) {
  if (!g || !g.scene || typeof createImageBitmap === 'undefined') return g;
  const tier = (() => { try { return window.QUALITY || 'high'; } catch (e) { return 'high'; } })();
  if (tier === 'cinematic') return g;
  let cap = tier === 'low' ? 256 : tier === 'medium' ? 512 : 1024;
  if (tier === 'high') { try { const sz = new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()); if (Math.max(sz.x, sz.y, sz.z) < 2) cap = 512; } catch (e) { /* keep */ } }
  const jobs = new Map();
  g.scene.traverse(o => { for (const m of [].concat(o.material || [])) { if (!m) continue; for (const k in m) { const t = m[k]; if (!t || !t.isTexture || !t.image) continue;
    const im = t.image, w = im.width || 0, h = im.height || 0; if (Math.max(w, h) <= cap) continue;
    if (!jobs.has(im)) { const sc = cap / Math.max(w, h); jobs.set(im, createImageBitmap(im, { resizeWidth: Math.max(1, Math.round(w * sc)), resizeHeight: Math.max(1, Math.round(h * sc)), resizeQuality: 'high' }).catch(() => null)); }
    jobs.get(im).then(nb => { if (nb && t.image === im) { t.image = nb; t.needsUpdate = true; } }); } } });
  const olds = [...jobs.keys()]; await Promise.all(jobs.values());
  olds.forEach(im => { try { if (im.close) im.close(); } catch (e) { /* ignore */ } });
  return g;
}

export default assets;
