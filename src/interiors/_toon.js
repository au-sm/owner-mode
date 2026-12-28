// _toon.js  (movie pass 2026-12-28, environment artist): shared "painted animated-film set" look for world, concourse
// and interior materials (design/brief.md section 13). It chains onto any MeshStandard/Physical material (keeps every
// earlier onBeforeCompile patch: world UVs, facades, baked light, wet roads) and adds:
//   - texture detail toned down toward the texture's own average colour (top mip): photo noise becomes a soft painted wash
//   - a fixed painted key ramp (3 soft steps on the world normal), so forms read without direct sun (TOD 'nosun' default)
//   - a soft contact-AO band above the floor (uGround), tops slightly brighter, gentle brush-stroke colour variation
//   - normal maps at 30 %, softer specular (glossy reflections stay on glass / screens: skip those materials)
// Cost: ~25 ALU per fragment, no texture fetches except one extra (biased) map lookup. No new draw calls.
const KEY = [-.42, .78, .46];   // painted key from the plaza side (south-west, high); never a real light

export function toonify(m, o = {}) {
  if (!m || m.userData.toon || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) return m;
  if (m.transparent && (m.opacity ?? 1) < .6) return m;            // glass sheets stay glossy
  const det = o.detail ?? .38, lo = o.shade ?? .80, hi = o.lit ?? 1.05, ao = o.ao ?? .72, ground = o.ground ?? 0,
    aoH = o.aoH ?? 2.4, spec = o.spec ?? .7, brush = o.brush ?? .07, nrm = o.normal ?? .3,
    sat = o.sat ?? 1.14, gloss = o.gloss ?? .14;   // brief section 14 (cute toy): a little more paint saturation + a soft toy-plastic highlight
  const tc = o.tint !== undefined ? new m.color.constructor(o.tint) : null, tint = tc ? [tc.r, tc.g, tc.b] : [1, 1, 1];   // linear multiplier, survives map loads
  m.userData.toon = { det, lo, hi, ao, ground, aoH, spec, brush };
  const U = { uToonGround: { value: ground } };
  m.userData.toonU = U;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uToonGround = U.uToonGround;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW; varying vec3 vTN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  { vec4 tW = vec4(transformed, 1.0); vec3 tN = objectNormal;
    #ifdef USE_INSTANCING
      tW = instanceMatrix * tW; tN = mat3(instanceMatrix) * tN;
    #endif
    tW = modelMatrix * tW; vTW = tW.xyz; vTN = normalize(mat3(modelMatrix) * tN); }`);
    const f = n => n.toFixed(3);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vTW; varying vec3 vTN; uniform float uToonGround;
float tH(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}
float tNz(vec2 p){vec2 i=floor(p),q=fract(p);q=q*q*(3.-2.*q);return mix(mix(tH(i),tH(i+vec2(1,0)),q.x),mix(tH(i+vec2(0,1)),tH(i+vec2(1,1)),q.x),q.y);}`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
  { vec4 tS = texture2D(map, vMapUv); vec4 tA = texture2D(map, vMapUv, 14.);
    tS.rgb = mix(tA.rgb, tS.rgb, ${f(det)}); diffuseColor *= tS; }
#endif
  diffuseColor.rgb *= vec3(${tint.map(f).join(',')});
  { float tl = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)); diffuseColor.rgb = max(mix(vec3(tl), diffuseColor.rgb, ${f(sat)}), 0.); }`)
      .replace('#include <aomap_fragment>', `{ vec3 nW = normalize(vTN); if (!gl_FrontFacing) nW = -nW;
  float k = dot(nW, normalize(vec3(${KEY.join(',')})));
  float ramp = .5 * smoothstep(-.42, -.18, k) + .5 * smoothstep(.22, .46, k);
  float sh = mix(${f(lo)}, ${f(hi)}, ramp) * (1. + .06 * max(nW.y, 0.));
  float h = vTW.y - uToonGround;
  float cao = mix(${f(ao)}, 1., smoothstep(0., ${f(aoH)}, h)) ;
  cao = mix(1., cao, step(.5, 1. - abs(nW.y)) * .85 + .15);          // contact AO mostly on walls
  float bs = 1. + ${f(brush)} * (tNz(vTW.xz * .35 + vTW.y * .21) + .5 * tNz(vTW.zy * 1.3 + vTW.x * .7) - .75);
  float s = sh * cao * bs;
  reflectedLight.directDiffuse *= s; reflectedLight.indirectDiffuse *= s;
  reflectedLight.directSpecular *= ${f(spec)}; reflectedLight.indirectSpecular *= ${f(spec)} * mix(.6, 1., cao);
  { vec3 tV = normalize(cameraPosition - vTW), tHh = normalize(tV + normalize(vec3(${KEY.join(',')}))); float tg = pow(max(dot(nW, tHh), 0.), 36.) + .25 * pow(max(dot(nW, tHh), 0.), 6.);
    reflectedLight.indirectSpecular += vec3(1., .98, .94) * tg * ${f(gloss)} * cao; } }
#include <aomap_fragment>`);
  };
  const pk = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => pk() + `|toon${det},${lo},${hi},${ao},${aoH},${spec},${brush},${sat},${gloss},${tint.join(',')}`;
  const soften = () => { if (m.normalMap && m.normalScale && !m.userData.toonN) { m.normalScale.multiplyScalar(nrm); m.userData.toonN = 1; } };
  soften(); if (m.userData.ready && m.userData.ready.then) m.userData.ready.then(soften);
  m.needsUpdate = true; return m;
}

/** toonify every eligible material under a root (rooms, concourse). skip(mat, mesh) -> true leaves a material alone. */
export function toonifyTree(root, o = {}, skip) {
  const seen = new Set();
  root.traverse(x => {
    if (!x.isMesh || x.isSprite || x.isSkinnedMesh) return;
    for (let q = x; q; q = q.parent) if (q.userData && (q.userData.role || q.userData.person || q.userData.rig)) return;   // people keep their own cel shading
    for (const m of [].concat(x.material || [])) {
      if (!m || seen.has(m)) continue; seen.add(m);
      if (skip && skip(m, x)) continue;
      // screens, emissive signage and mirror-like metals keep their look
      if (m.emissiveMap || (m.emissive && m.emissiveIntensity > 1.5 && m.emissive.getHex() !== 0)) continue;
      if (m.metalness > .85 && m.roughness < .2) continue;
      toonify(m, o);
    }
  });
  return seen.size;
}
