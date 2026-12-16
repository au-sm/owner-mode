// Placeholder room shell used by the interior stubs until each interior builder replaces its module.
// Builds floor / walls / ceiling with PBR sets from assets/textures, ceiling light panels and warm practicals.
// Builders may keep using it (it is cheap) or delete the import and author their own geometry.
export function shell(ctx, o) {
  const { THREE, assets } = ctx;
  const { origin = [0, 0, 0], w = 12, d = 10, h = 3.6, floor = 'WoodFloor051', wall = 'Plaster001', floorColor = 0x8a6a4a, wallColor = 0xd9cdbb,
    window: win = null, lightColor = 0xffe2bf, lightPower = 90 } = o;
  const g = new THREE.Group(); g.position.set(origin[0], origin[1], origin[2]);
  const disposables = [];
  const track = x => (disposables.push(x), x);
  const floorM = track(assets.pbr(floor, { color: floorColor, roughness: .6, worldUV: 2.5 }));
  const wallM = track(assets.pbr(wall, { color: wallColor, roughness: .9, worldUV: 3, macro: { scale: 6, strength: .06 } }));
  const ceilM = track(new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: .95 }));
  const glassM = track(new THREE.MeshPhysicalMaterial({ color: 0x9fb4c4, roughness: .03, metalness: 0, transparent: true, opacity: .18, clearcoat: 1, depthWrite: false }));
  const add = (geo, m, x, y, z, ry = 0) => { const me = new THREE.Mesh(track(geo), m); me.position.set(x, y, z); me.rotation.y = ry; me.castShadow = me.receiveShadow = true; g.add(me); return me; };
  add(new THREE.BoxGeometry(w, .2, d), floorM, 0, -.1, 0);
  add(new THREE.BoxGeometry(w, .2, d), ceilM, 0, h + .1, 0);
  // walls: north (-z), south (+z), west (-x), east (+x); the window side becomes glass with a low sill
  const sides = { north: [0, -d / 2, w, 0], south: [0, d / 2, w, 0], west: [-w / 2, 0, d, Math.PI / 2], east: [w / 2, 0, d, Math.PI / 2] };
  for (const [k, [x, z, len, ry]] of Object.entries(sides)) {
    if (win === k) { add(new THREE.BoxGeometry(len, .9, .2), wallM, x, .45, z, ry); const gl = add(new THREE.BoxGeometry(len, h - .9, .05), glassM, x, .9 + (h - .9) / 2, z, ry); gl.castShadow = false; gl.userData.noAO = true; }
    else add(new THREE.BoxGeometry(len, h, .2), wallM, x, h / 2, z, ry);
  }
  // ceiling light panels (emissive, bloom on High+) and a few warm point lights
  const panelM = track(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: lightColor, emissiveIntensity: 2 }));
  const nx = Math.max(1, Math.round(w / 4)), nz = Math.max(1, Math.round(d / 4));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const px = -w / 2 + (i + .5) * w / nx, pz = -d / 2 + (j + .5) * d / nz;
    const p = add(new THREE.BoxGeometry(1.4, .04, 1.4), panelM, px, h - .02, pz); p.castShadow = false;
    if ((i + j) % 2 === 0) { const L = new THREE.PointLight(lightColor, lightPower / (nx * nz) * 2, Math.max(w, d) * 1.5, 2); L.position.set(px, h - .4, pz); g.add(L); }
  }
  g.add(new THREE.HemisphereLight(0xfff1e0, 0x3a3028, .25));
  const ox = origin[0], oz = origin[2];
  return {
    group: g, floorY: origin[1],
    bounds: [{ minX: ox - w / 2 + .3, maxX: ox + w / 2 - .3, minZ: oz - d / 2 + .3, maxZ: oz + d / 2 - .3 }],
    ceiling: origin[1] + h,
    add, materials: { floorM, wallM, ceilM, glassM, panelM },
    dispose() { disposables.forEach(x => x.dispose && x.dispose()); },
  };
}
