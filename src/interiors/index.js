// Interior manager: doorway triggers near the stadium, 0.4 s fade, lazy import() of a room module,
// exterior hidden (camera layers) except window views, dispose() on exit.
// Room module contract (src/interiors/<id>.js):  export async function load(ctx) -> Room
//   Room = { group, spawn:{x,y,z,yaw}, exits:[{x,z,r,label?}], triggers:[{id,x,z,r,label,panel?|onUse?(ctx)}],
//            cameras:{name:{pos:[x,y,z],look:[x,y,z],fov}}, bounds:[{minX,maxX,minZ,maxZ}], colliders:[{x,z,hw,hd}],
//            ceiling, windowView, envIntensity, environment, exposure, update?(dt,t,ctx), dispose() }
// All coordinates are world space. Full documentation: design/engine-notes.md ("Interiors").
import * as Life from './_life.js';   // build 4: people living in the rooms
import { toonifyTree } from './_toon.js';   // movie pass 2026-12-28: painted animated-film finish (brief section 13)

// Door positions follow design/brief.md section 11 (south stand = +z side, east = +x). All are walkable ground
// outside the bowl's collision ring and at least 7 u from the existing area markers.
export const DOORS = [
  { id: 'owner-office', label: "Owner's office", x: -14, z: 53, ry: 0, module: () => import('./owner-office.js') },
  { id: 'locker-room', label: 'Locker room', x: 5, z: 46, ry: 0, module: () => import('./locker-room.js') },
  { id: 'media-center', label: 'Media center', x: 29, z: 49, ry: 0, module: () => import('./media-center.js') },
  { id: 'suites', label: 'VIP suites', x: 72, z: 9, ry: -Math.PI / 2, module: () => import('./suites.js') },
];
const DOOR_R = 3.2, FADE_MS = 400;

export function createInteriorManager(g) {
  const { THREE, engine, scene, cam, bus, player, ctx } = g;
  const LAYER = engine.LAYERS.INTERIOR;
  let active = null, busy = false, returnTo = null, savedFov = cam.fov;

  // fade overlay (index.html has #fade; create it if missing)
  let fade = document.getElementById('fade');
  if (!fade) { fade = document.createElement('div'); fade.id = 'fade'; document.body.appendChild(fade); }
  const setFade = on => new Promise(res => { fade.classList.toggle('on', on); setTimeout(res, FADE_MS + 20); });

  // functional door markers (environment-artist restyles/replaces these: userData.part === 'interior-door')
  const doorGroup = new THREE.Group(); doorGroup.name = 'interior-doors';
  const frameM = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: .4, metalness: .8 });
  const glassM = new THREE.MeshPhysicalMaterial({ color: 0x1a2630, roughness: .06, metalness: 0, transmission: 0, clearcoat: 1, envMapIntensity: 1.2 });
  const signM = new THREE.MeshStandardMaterial({ color: 0x17c3b2, emissive: 0x17c3b2, emissiveIntensity: 1.4 });
  DOORS.forEach(d => {
    const o = new THREE.Group(); o.position.set(d.x - 1.6 * Math.sin(d.ry), 0, d.z - 1.6 * Math.cos(d.ry)); o.rotation.y = d.ry; o.userData.part = 'interior-door'; o.userData.door = d.id; o.name = 'door-' + d.id;
    const fr = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.2, .35), frameM); fr.position.y = 2.1; fr.castShadow = fr.receiveShadow = true;
    const gl = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.7, .4), glassM); gl.position.y = 1.95;
    const sg = new THREE.Mesh(new THREE.BoxGeometry(2.6, .22, .42), signM); sg.position.y = 4.0;
    o.add(fr, gl, sg); doorGroup.add(o);
  });
  doorGroup.userData.part = 'interior-door'; scene.add(doorGroup);

  /* ---- fix loop 1 (perf P1-2, P1-6): window set, stable light set, precompile behind the fade ---- */
  const WLAYER = engine.LAYERS.WINDOW, R = g.renderer || engine.renderer;
  const SKIP_PARTS = new Set(['area-markers', 'area-labels', 'mission-markers', 'interior-door']);
  let winSet = null, extLights = null, halfSpots = null;
  const _sph = new THREE.Sphere(), _box = new THREE.Box3(), _fr = new THREE.Frustum(), _pm = new THREE.Matrix4();
  // stadium meshes near the bowl (pitch, stands, roof, crowd, scoreboard, floods, sky). Parked cars, traffic, city blocks,
  // street props and district-wide merged batches stay off: they are behind the walls or too far to read through glass.
  function buildWindowSet(room) {
    const out = []; scene.updateMatrixWorld();
    const skip = o => { for (let p = o; p; p = p.parent) { if (p === player || p === room.group || SKIP_PARTS.has(p.userData.part) || (room.skipNames && room.skipNames.includes(p.name))) return true; } return false; };
    scene.traverse(o => {
      if (!(o.isMesh || o.isPoints || o.isSprite) || !o.layers.isEnabled(0) || skip(o)) return;
      let ok = o.userData.part === 'engine-sky' || /^(om-crowd|world-flood-cone)$/.test(o.name);
      if (!ok && o.geometry) {
        let bs = null;
        if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); bs = o.boundingSphere; }
        else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); bs = o.geometry.boundingSphere; }
        if (bs) { _sph.copy(bs).applyMatrix4(o.matrixWorld); ok = Math.hypot(_sph.center.x, _sph.center.z) < 90 && _sph.radius < 100; }
      }
      if (ok) out.push({ o, cast: o.castShadow });
    });
    return out;
  }
  function exteriorLights() { const r = ctx.refs || {}; return [engine.sun, engine.fill, r.hemi, ...(r.spots || [])].filter(Boolean); }
  function setWindowMode(room, on) {
    if (on) {
      winSet = buildWindowSet(room); extLights = exteriorLights();
      winSet.forEach(w => { w.o.layers.enable(WLAYER); w.o.castShadow = false; });   // sun shadow: room casters only
      extLights.forEach(l => l.layers.enable(LAYER));                                   // same light set as before, now on layer 1
      // night: 4 of the 8 floods (twice as bright) light the view through the glass; every light also shades the room
      const sp = (ctx.refs && ctx.refs.spots) || []; halfSpots = sp.length > 4 && sp[0].visible ? sp : null;
      if (halfSpots) { halfSpots.forEach(l => { l.userData.prevI = l.intensity; l.userData.prevCast = l.castShadow; l.castShadow = false; }); const tot = halfSpots.reduce((a, l) => a + l.intensity, 0), k = tot / 4; halfSpots.forEach((l, i) => { if (i >= 4) l.visible = false; else l.intensity = k; }); }
    } else {
      (winSet || []).forEach(w => { w.o.layers.disable(WLAYER); w.o.castShadow = w.cast; });
      (extLights || []).forEach(l => l.layers.disable(LAYER));
      if (halfSpots) { halfSpots.forEach(l => { l.visible = true; if (l.userData.prevI !== undefined) l.intensity = l.userData.prevI; if (l.userData.prevCast !== undefined) l.castShadow = l.userData.prevCast; }); halfSpots = null; }
      winSet = extLights = null;
    }
  }
  // only draw the window set while a window box is in the camera frustum (desk/trophy/lounge views render the room alone)
  function windowGate() {
    const room = active; if (!room || !room.windowView) return;
    let vis = true;
    if (!room._bbox) room._bbox = new THREE.Box3().setFromObject(room.group).expandByScalar(.2);
    // a camera outside the room shell (exterior bookmarks used while inside, capture fly-bys) always sees the stadium
    if (room.windows && room.windows.length && room._bbox.containsPoint(cam.position)) {
      cam.updateMatrixWorld(); _fr.setFromProjectionMatrix(_pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      vis = room.windows.some(b => _fr.intersectsBox(_box.set(_box.min.fromArray(b.min), _box.max.fromArray(b.max))));
    }
    engine.setWindowVisible(vis);
  }
  // run inside renderer.render (scene.onBeforeRender fires before culling), so every camera placement made by game,
  // cameras.js, capture or test hooks during the frame is already final
  { const prev = scene.onBeforeRender; scene.onBeforeRender = function (r, sc, c, ...rest) { if (c === cam) windowGate(); return prev.call(this, r, sc, c, ...rest); }; }
  const waitMs = ms => new Promise(r => setTimeout(r, ms));
  async function precompile(objs) {
    if (!R || !R.compileAsync) return;
    try { await Promise.race([Promise.all(objs.map(o => R.compileAsync(o, cam, scene))), waitMs(6000)]); } catch (e) { console.warn('[interiors] precompile', e); }
  }
  function uploadTextures(root) {
    if (!R || !R.initTexture) return; const seen = new Set();
    root.traverse(o => { for (const m of [].concat(o.material || [])) { if (!m) continue; for (const k in m) { const v = m[k]; if (v && v.isTexture && !seen.has(v) && !v.isRenderTargetTexture && v.image) { seen.add(v); try { R.initTexture(v); } catch (e) { /* skip */ } } } } });
  }

  const near = (ob, list, r) => { let best = null, bd = 1e9; for (const d of list || []) { const dd = Math.hypot(d.x - ob.position.x, d.z - ob.position.z); if (dd < (d.r || r) && dd < bd) { bd = dd; best = d; } } return best; };
  const setLayer = (o, on) => o.traverse(x => { if (on) x.layers.enable(LAYER); else x.layers.disable(LAYER); });

  let loading = null;
  function enter(id) { const p = enterImpl(id); loading = p; p.finally(() => { if (loading === p) loading = null; }); return p; }
  async function enterImpl(id) {
    if (busy || active || g.isLive()) return false;
    const door = DOORS.find(d => d.id === id); if (!door) return false;
    busy = true; g.stopPlayer(); await setFade(true);
    let room = null;
    try { const mod = await door.module(); room = await mod.load(Object.assign(Object.create(ctx), { door, exit: () => exit() })); }
    catch (e) { console.warn('[interiors] load failed', id, e); }
    if (!room || !room.group) { await setFade(false); busy = false; g.toast('This area is closed right now.'); return false; }
    room.id = id; room.door = door;
    try { if (room.toon !== false) toonifyTree(room.group, Object.assign({ ground: (room.spawn && room.spawn.y) || 0, detail: .5, ao: .78, aoH: 1.6 }, room.toon || {})); } catch (e) { console.warn('[interiors] toon', e); }
    try { room.life = Life.attach(room, id, ctx); } catch (e) { console.warn('[interiors] life', e); room.life = null; }   // build 4: people living in the room
    room.group.traverse(o => { o.layers.set(LAYER); });
    returnTo = { x: player.position.x, z: player.position.z, yaw: g.getYaw() };
    setLayer(player, true);
    const sp = room.spawn || { x: 0, y: 0, z: 0, yaw: 0 };
    player.position.set(sp.x, sp.y || 0, sp.z); g.setYaw(sp.yaw || 0);
    savedFov = cam.fov; cam.fov = room.fov || 53.13; cam.updateProjectionMatrix(); // 24 mm full-frame
    engine.setInterior({ windowView: !!room.windowView, envIntensity: room.envIntensity, environment: room.environment, exposure: room.exposure });
    if (room.windowView) setWindowMode(room, true);
    // snap camera behind the player so the fade-in does not show a long lerp
    active = room;
    const c = camera(player, sp.yaw || 0, 1); if (c) { cam.position.copy(c.want); cam.lookAt(c.look); }
    // compile every program the first frame needs while the screen is black (room first, before it joins the scene, so
    // its lights are counted once), then upload its textures: no frozen frame after the fade
    await precompile([room.group]);
    scene.add(room.group);
    await precompile([player, ...(winSet || []).map(w => w.o)]);
    uploadTextures(room.group);
    engine.resetAdaptive && engine.resetAdaptive();
    bus.emit('interiorEnter', { id, room });
    await setFade(false); busy = false; return true;
  }

  async function exit() {
    if (!active || busy) return false;
    busy = true; g.stopPlayer(); await setFade(true);
    teardown();
    await precompile([scene]);   // exterior programs for the outdoor light set, behind the fade
    await setFade(false); busy = false; return true;
  }
  function teardown() {
    const room = active; if (!room) return;
    active = null;
    try { room.life && room.life.dispose(); } catch (e) { /* ignore */ }
    try { room.dispose && room.dispose(); } catch (e) { console.warn('[interiors] dispose', e); }
    scene.remove(room.group);
    if (room.windowView) setWindowMode(room, false);
    setLayer(player, false);
    const d = room.door, back = returnTo || { x: d.x + Math.sin(d.ry) * 1.5, z: d.z + Math.cos(d.ry) * 1.5, yaw: d.ry };
    player.position.set(back.x, 0, back.z); g.setYaw(back.yaw); returnTo = null;
    cam.fov = savedFov; cam.updateProjectionMatrix();
    engine.setInterior(null);
    engine.resetAdaptive && engine.resetAdaptive();
    bus.emit('interiorExit', { id: room.id });
  }
  /** Leave immediately with no fade (match start, fast travel). */
  function exitNow() { if (active) { teardown(); fade.classList.remove('on'); busy = false; } }

  function prompt(ob) {
    if (busy) return '';
    if (active) {
      const t = near(ob, active.triggers, 2.2); if (t) return `<kbd>E</kbd>${t.label}`;
      const x = near(ob, active.exits, 2.2); if (x) return `<kbd>E</kbd>${x.label || 'Back outside'}`;
      return (active.life && active.life.prompt(ob)) || '';
    }
    const d = near(ob, DOORS, DOOR_R); return d ? `<kbd>E</kbd>Enter ${d.label}` : '';
  }
  function interact(ob) {
    if (busy) return false;
    if (active) {
      const t = near(ob, active.triggers, 2.2);
      if (t) { if (t.panel) ctx.openPanel(t.panel); else if (t.onUse) t.onUse(ctx); bus.emit('interiorUse', { id: active.id, trigger: t.id }); return true; }
      const x = near(ob, active.exits, 2.2); if (x) { exit(); return true; }
      return !!(active.life && active.life.interact(ob));
    }
    const d = near(ob, DOORS, DOOR_R); if (d) { enter(d.id); return true; }
    return false;
  }
  function blocked(x, z, r) {
    const R = active; if (!R) return false;
    if (R.bounds && R.bounds.length && !R.bounds.some(b => x - r >= b.minX && x + r <= b.maxX && z - r >= b.minZ && z + r <= b.maxZ)) return true;
    for (const c of R.colliders || []) if (Math.abs(x - c.x) < c.hw + r && Math.abs(z - c.z) < c.hd + r) return true;
    return false;
  }
  // brief section 11: 24 mm, 3.5 u back, 2 u up, ceiling-clamped, kept inside the room bounds
  function camera(ob, yaw) {
    const R = active; if (!R) return null;
    const y0 = (R.spawn && R.spawn.y) || 0, back = R.camBack || 3.5, up = R.camUp || 2;
    const want = new THREE.Vector3(ob.position.x + Math.sin(yaw) * back, y0 + up, ob.position.z + Math.cos(yaw) * back);
    if (R.bounds && R.bounds.length) {
      const b = R.bounds.find(b => ob.position.x >= b.minX && ob.position.x <= b.maxX && ob.position.z >= b.minZ && ob.position.z <= b.maxZ) || R.bounds[0];
      want.x = Math.min(b.maxX + .1, Math.max(b.minX - .1, want.x)); want.z = Math.min(b.maxZ + .1, Math.max(b.minZ - .1, want.z));
      // wall collision shortened the boom: rise toward the ceiling instead so the player never fills the frame
      const lost = back - Math.hypot(want.x - ob.position.x, want.z - ob.position.z);
      if (lost > 0) { want.y += lost * .12; R._lost = lost; } else R._lost = 0;   // build 4: stay near eye level (was +.7/u: looked down at the floor)
    }
    if (R.ceiling !== undefined) want.y = Math.min(want.y, R.ceiling - .3);
    const ah = 1.2 + (R._lost || 0) * 1.1;   // look past the owner into the room (wider framing when backed against a wall)
    return { want, look: new THREE.Vector3(ob.position.x - Math.sin(yaw) * ah, y0 + 1.55, ob.position.z - Math.cos(yaw) * ah) };
  }
  function update(dt, t) { if (active && active.life) { try { active.life.update(dt, player.position); } catch (e) { console.warn('[interiors] life', e); active.life = null; } }
    if (active && active.update) { try { active.update(dt, t, ctx); } catch (e) { console.warn('[interiors] update', e); active.update = null; } } }

  return {
    DOORS, enter, exit, exitNow, prompt, interact, blocked, camera, update,
    get active() { return active; }, busy: () => busy, doors: doorGroup,
    get loading() { return loading; }, ready: () => loading || Promise.resolve(),
    /** place the player inside the active room (podium, seats); y = floor height of that spot */
    posePlayer(o) { if (!active) return; player.position.set(o.x, o.y ?? player.position.y, o.z); if (o.yaw !== undefined) g.setYaw(o.yaw); },
  };
}
