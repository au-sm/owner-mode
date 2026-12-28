// Media center (owner: game-interior-media-center). Brief section 11 + section 12 (photoreal override).
// Press conference room under the south stand (sponsor backdrop wall, stage, podium, mic table, 4 rows of
// reporter chairs, camera riser with tripods, studio lighting, projector screen) plus a glass broadcast booth
// whose window and monitors show a live render of the pitch from the broadcast gantry.
// Visual only: the podium opens the existing last-match report (result + fan-rating change) via
// ctx.openPanel('finance'). No state is written. Notes: design/interior-media-center-notes.md
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import * as DR from './_dress.js';   // interiors pass 2026-12-28: stylized set dressing (brief section 13)

const O = [30, -40, 44];                 // underground pocket (exterior hidden, no window view)
const W = 16, D = 13, H = 4.6;           // press room: x -8..8, z -6.5..6.5 (local)
const BX0 = -12.8, BX1 = -8.2, BZ = 3.2, BH = 3.2;   // broadcast booth: x -12.8..-8.2, z -3.2..3.2
const STAGE_H = .32, STAGE_Z0 = -6.4, STAGE_Z1 = -3.6;
const FEED_POS = [0, 23, 50], FEED_LOOK = [0, 0, -6];  // broadcast gantry on the south stand roof edge

export async function load(ctx) {
  const { THREE, assets, scene, renderer, engine } = ctx;
  const tierName = (ctx.quality && ctx.quality()) || window.QUALITY || 'high';
  const TIER = { low: 0, medium: 1, high: 2, cinematic: 3 }[tierName] ?? 2;
  const RM = !!ctx.reducedMotion;
  const S = ctx.state ? ctx.state() : null;
  const LM = ctx.lastMatch ? ctx.lastMatch() : null;
  const club = (S && S.name) || 'Capital City CF';
  const rnd = mulberry(7 + ((S && S.match) || 0));

  const disposables = [];
  const track = x => (x && disposables.push(x), x);
  const group = new THREE.Group(); group.name = 'media-center'; group.position.set(O[0], O[1], O[2]);
  const stats = { tris: 0, meshes: 0, characters: 0, charTris: 0 };

  /* ------------------------------------------------------------ materials */
  const M = {
    carpet: track(assets.pbr('Carpet012', { color: 0x4a515e, roughness: .97, worldUV: 1.6, macro: { scale: 7, strength: .07 }, aoIntensity: .6 })),
    stage: track(assets.pbr('Carpet012', { color: 0x23262d, roughness: .98, worldUV: 1.2 })),
    wall: track(assets.pbr('Plaster001', { color: 0xd6d0c6, roughness: .92, worldUV: 2.6, macro: { scale: 6, strength: .05 } })),
    slat: track(assets.pbr('WoodFloor051', { color: 0xc49a6c, roughness: .55, worldUV: 1.4, normalScale: .6 })),
    walnut: track(assets.pbr('WoodFloor051', { color: 0x4a2e1c, roughness: .42, worldUV: 1.1 })),
    ceil: track(assets.pbr('Concrete034', { color: 0x3d4862, roughness: .95, worldUV: 3 })),   // painted navy deck
    steel: track(assets.pbr('Metal032', { color: 0xc3cad4, metalness: 1, roughness: .35, worldUV: .7 })),
    fabric: track(assets.pbr('Carpet012', { color: 0x1d4e57, roughness: 1, worldUV: .45, normalScale: .8 })),
    boothFloor: track(assets.pbr('Carpet012', { color: 0x30343c, roughness: .98, worldUV: 1.2 })),
    blackMetal: track(new THREE.MeshStandardMaterial({ color: 0x3a4152, metalness: .55, roughness: .45 })),   // charcoal-navy paint
    chrome: track(new THREE.MeshStandardMaterial({ color: 0xe4e7ec, metalness: 1, roughness: .14 })),
    plastic: track(new THREE.MeshStandardMaterial({ color: 0x2a3040, roughness: .55 })),
    leather: track(new THREE.MeshPhysicalMaterial({ color: 0x2f4a6a, roughness: .5, sheen: .5, sheenColor: new THREE.Color(0x7f9ac0), clearcoat: .2, clearcoatRoughness: .5 })),   // navy-blue upholstery
    foam: track(new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 1 })),
    rubber: track(new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: .9 })),
    paper: track(new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: .9 })),
    lens: track(new THREE.MeshPhysicalMaterial({ color: 0x0a0d12, roughness: .05, metalness: .2, clearcoat: 1, iridescence: .6, iridescenceIOR: 1.5 })),
    glass: track(new THREE.MeshPhysicalMaterial({ color: 0xcad7de, roughness: .03, metalness: 0, transparent: true, opacity: .12, depthWrite: false, clearcoat: 1, envMapIntensity: 1.6, side: THREE.DoubleSide })),
    water: track(new THREE.MeshPhysicalMaterial({ color: 0xdfeef5, roughness: .02, transmission: 0, transparent: true, opacity: .35, depthWrite: false, clearcoat: 1 })),
    ledWhite: track(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff1de, emissiveIntensity: 7 })),
    ledTeal: track(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x17c3b2, emissiveIntensity: 3.2 })),
    ledRed: track(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff2a2a, emissiveIntensity: 4 })),
    softbox: track(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff6ea, emissiveIntensity: 5 })),
    fresnel: track(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffe3bd, emissiveIntensity: 9 })),
    panelGlow: track(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff4e6, emissiveIntensity: 4.5 })),
    screenOff: track(new THREE.MeshStandardMaterial({ color: 0x050608, roughness: .12, metalness: .1 })),
  };
  M.glass.userData.noAO = true; M.water.userData.noAO = true;
  ['ledWhite', 'ledTeal', 'ledRed', 'softbox', 'fresnel', 'panelGlow', 'glass', 'water'].forEach(k => (M[k].userData.noShadow = true));

  /* ------------------------------------------------------------ canvas textures (in-world print, existing names only) */
  const canvasTex = (w, h, draw, aniso = 8) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.needsUpdate = true; track(t); return t;
  };
  const FONT = '"Barlow", "Helvetica Neue", Arial, sans-serif';
  const initials = club.split(/\s+/).map(w => w[0]).join('').slice(0, 4).toUpperCase();
  function crest(g, cx, cy, s) {           // original club crest: shield, teal field, gold harbour waves, star, initials
    g.save(); g.translate(cx, cy); g.scale(s, s);
    const shield = () => { g.beginPath(); g.moveTo(-1, -1.05); g.lineTo(1, -1.05); g.lineTo(1, .15); g.bezierCurveTo(1, .75, .45, 1.05, 0, 1.25); g.bezierCurveTo(-.45, 1.05, -1, .75, -1, .15); g.closePath(); };
    shield(); g.fillStyle = '#0b1b2b'; g.fill();
    g.save(); g.scale(.86, .86); g.translate(0, .02); shield(); g.fillStyle = '#17c3b2'; g.fill(); g.clip();
    g.strokeStyle = '#ffc857'; g.lineWidth = .085;
    for (let i = 0; i < 3; i++) { g.beginPath(); const y = .22 + i * .24; for (let x = -1.1; x <= 1.1; x += .05) g.lineTo(x, y + Math.sin(x * 5.2 + i) * .07); g.stroke(); }
    g.fillStyle = '#0b1b2b'; g.fillRect(-1.2, -.42, 2.4, .5);
    g.restore();
    g.fillStyle = '#ffc857'; star(g, 0, -.72, .2);
    g.fillStyle = '#ffffff'; g.font = `800 ${.36}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(initials, 0, -.16);
    g.restore();
  }
  function star(g, x, y, r) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill(); }
  const sponsorName = S && S.sponsor && S.sponsor.name ? S.sponsor.name : null;
  const brands = [
    { kind: 'club' },
    { kind: 'text', text: 'PLAZA BREWING CO.', color: '#ffc857', font: `italic 700 64px Georgia, "Times New Roman", serif`, rule: '#ffc857' },
    { kind: 'text', text: 'VOLT MOTORS', color: '#ffffff', font: `900 72px ${FONT}`, bolt: true },
  ];
  if (sponsorName) brands.splice(1, 0, { kind: 'text', text: sponsorName.toUpperCase(), color: '#e8f6f4', font: `800 60px ${FONT}`, rule: '#17c3b2' });
  const backdropTex = canvasTex(3072, 1104, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0d2236'); gr.addColorStop(.55, '#0a1a2a'); gr.addColorStop(1, '#071320'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.globalAlpha = .06; g.strokeStyle = '#17c3b2'; g.lineWidth = 3; for (let x = -h; x < w; x += 46) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke(); } g.globalAlpha = 1;
    const cols = 6, rows = 4, cw = w / cols, rh = h / rows;
    for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
      const x = (c + .5 + (r % 2 ? .5 : 0)) * cw, y = (r + .5) * rh, b = brands[((c + 6) * 1 + r * 2) % brands.length];
      if (b.kind === 'club') {
        crest(g, x - cw * .27, y, rh * .27);
        g.fillStyle = '#ffffff'; g.font = `800 ${Math.round(rh * .2)}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
        const words = club.toUpperCase().split(' '); const l1 = words.slice(0, Math.ceil(words.length / 2)).join(' '), l2 = words.slice(Math.ceil(words.length / 2)).join(' ');
        fitText(g, l1, x - cw * .12, y - rh * .1, cw * .44); g.fillStyle = '#17c3b2'; fitText(g, l2 || 'FOOTBALL CLUB', x - cw * .12, y + rh * .13, cw * .44);
      } else {
        g.font = b.font; g.fillStyle = b.color; g.textAlign = 'center'; g.textBaseline = 'middle';
        fitText(g, b.text, x, y, cw * .82, 'center');
        if (b.rule) { g.fillStyle = b.rule; g.fillRect(x - cw * .22, y + rh * .2, cw * .44, 5); }
        if (b.bolt) { g.fillStyle = '#17c3b2'; g.beginPath(); const bx = x - cw * .43, by = y; g.moveTo(bx + 14, by - 34); g.lineTo(bx - 6, by + 4); g.lineTo(bx + 6, by + 4); g.lineTo(bx - 4, by + 36); g.lineTo(bx + 22, by - 8); g.lineTo(bx + 9, by - 8); g.closePath(); g.fill(); }
      }
    }
    // printed vinyl: faint vignette + fabric grain
    const v = g.createRadialGradient(w / 2, h / 2, h * .2, w / 2, h / 2, w * .7); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = v; g.fillRect(0, 0, w, h);
    const id = g.getImageData(0, 0, w, h), d = id.data; for (let i = 0; i < d.length; i += 4) { const n = (rnd() - .5) * 7; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(id, 0, 0);
  }, 16);
  function fitText(g, t, x, y, maxW, align = 'left') { g.textAlign = align; const m = g.measureText(t).width; if (m > maxW) { g.save(); g.translate(x, y); g.scale(maxW / m, 1); g.fillText(t, 0, 0); g.restore(); } else g.fillText(t, x, y); }
  const skirtTex = canvasTex(2048, 256, (g, w, h) => {
    g.fillStyle = '#0b1b2b'; g.fillRect(0, 0, w, h); g.fillStyle = '#17c3b2'; g.fillRect(0, h - 18, w, 6);
    crest(g, w / 2 - 520, h * .46, 88); g.fillStyle = '#fff'; g.font = `800 92px ${FONT}`; g.textBaseline = 'middle'; fitText(g, club.toUpperCase(), w / 2 - 420, h * .48, 1100);
  });
  const podiumTex = canvasTex(512, 1024, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#102539'); gr.addColorStop(1, '#08131f'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    crest(g, w / 2, h * .36, 150); g.fillStyle = '#fff'; g.font = `800 54px ${FONT}`; g.textBaseline = 'middle'; fitText(g, club.toUpperCase(), w / 2, h * .66, w * .84, 'center');
    g.fillStyle = '#17c3b2'; g.fillRect(w * .2, h * .72, w * .6, 6);
  });
  const projTex = canvasTex(1280, 800, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0e2a3c'); gr.addColorStop(1, '#06121d'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#17c3b2'; g.fillRect(0, 0, w, 10); crest(g, 120, 120, 62);
    g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.font = `800 50px ${FONT}`; fitText(g, club.toUpperCase(), 210, 120, 980);
    if (LM) {
      const res = LM.gf > LM.ga ? 'WIN' : LM.gf === LM.ga ? 'DRAW' : 'LOSS';
      g.fillStyle = '#ffc857'; g.font = `700 40px ${FONT}`; g.fillText(`MATCH ${LM.match} · ${res}`, 80, 250);
      g.fillStyle = '#fff'; g.font = `800 150px ${FONT}`; g.textAlign = 'center'; g.fillText(`${LM.gf} – ${LM.ga}`, w / 2, 420);
      g.font = `600 46px ${FONT}`; fitText(g, `${club}  v  ${LM.opp}`, w / 2, 540, w - 160, 'center');
      const dh = LM.dh || 0; g.fillStyle = dh >= 0 ? '#17c3b2' : '#ff5d5d'; g.font = `800 56px ${FONT}`;
      g.fillText(`FAN RATING ${Math.round(LM.hype)}/100 (${dh >= 0 ? '+' : ''}${dh})`, w / 2, 660);
    } else {
      g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = `800 92px ${FONT}`; g.fillText('MEDIA CENTER', w / 2, 400);
      g.fillStyle = '#17c3b2'; g.font = `600 44px ${FONT}`; g.fillText(`SEASON ${(S && S.season) || 1}`, w / 2, 500);
    }
  }, 8);
  const statTex = canvasTex(640, 360, (g, w, h) => {
    g.fillStyle = '#071520'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff2a2a'; g.fillRect(24, 22, 84, 34); g.fillStyle = '#fff'; g.font = `800 24px ${FONT}`; g.textBaseline = 'middle'; g.fillText('LIVE', 38, 40);
    g.font = `700 30px ${FONT}`; fitText(g, club.toUpperCase(), 128, 40, 480);
    const rec = (S && S.rec) || [0, 0, 0]; const rows = [['Match', `${(S && S.match) || 0} / 20`], ['Record', `W${rec[0]} D${rec[1]} L${rec[2]}`], ['Fan rating', `${Math.round((S && S.hype) || 45)}/100`]];
    if (LM) rows.unshift(['Last', `${LM.gf} – ${LM.ga} ${LM.opp}`]);
    rows.forEach(([k, v], i) => { const y = 110 + i * 58; g.fillStyle = i % 2 ? '#0c2131' : '#0f2a3d'; g.fillRect(24, y - 24, w - 48, 48); g.fillStyle = '#8fb7c9'; g.font = `600 24px ${FONT}`; g.fillText(k, 40, y); g.fillStyle = '#fff'; g.font = `700 26px ${FONT}`; g.textAlign = 'right'; fitText(g, v, w - 40, y, 360, 'right'); g.textAlign = 'left'; });
  });
  const onAirTex = canvasTex(256, 64, (g, w, h) => { g.fillStyle = '#1a0505'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff3b30'; g.font = `800 40px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ON AIR', w / 2, h / 2 + 2); });
  const exitTex = canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#0d7a3e'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = `800 58px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EXIT', w / 2, h / 2 + 3); });
  // fix loop 1: invented outlet names only on the mic flags
  const flagLabels = ['TIDEWATER TV', 'BAYSIDE 98', 'COAST 24', 'PIER NEWS', 'HARBOUR FM'], flagCols = ['#c62828', '#1565c0', '#f9a825', '#2e7d32', '#6a1b9a'];
  const flagTex = canvasTex(1280, 128, (g, w, h) => flagLabels.forEach((t, i) => { g.fillStyle = flagCols[i]; g.fillRect(i * 256, 0, 256, h); g.fillStyle = '#fff'; g.font = `800 52px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; fitText(g, t, i * 256 + 128, h / 2 + 2, 230, 'center'); }));
  const blobTex = canvasTex(128, 128, (g, w, h) => { const r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(.5, 'rgba(0,0,0,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); }, 1);
  const flareTex = canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.18, 'rgba(235,244,255,.85)'); r.addColorStop(1, 'rgba(200,220,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }, 1);
  Object.assign(M, {
    backdrop: track(new THREE.MeshStandardMaterial({ map: backdropTex, roughness: .48, metalness: 0, emissive: 0xffffff, emissiveMap: backdropTex, emissiveIntensity: .05 })),
    skirt: track(new THREE.MeshStandardMaterial({ map: skirtTex, roughness: .6 })),
    podiumFace: track(new THREE.MeshPhysicalMaterial({ map: podiumTex, roughness: .35, clearcoat: 1 })),
    projection: track(new THREE.MeshBasicMaterial({ map: projTex, color: new THREE.Color(1.1, 1.1, 1.1) })),
    stat: track(new THREE.MeshBasicMaterial({ map: statTex, color: new THREE.Color(.9, .9, .9) })),
    onAir: track(new THREE.MeshBasicMaterial({ map: onAirTex, color: new THREE.Color(3, 3, 3) })),
    exitSign: track(new THREE.MeshBasicMaterial({ map: exitTex, color: new THREE.Color(1.6, 1.6, 1.6) })),
    flags: track(new THREE.MeshStandardMaterial({ map: flagTex, roughness: .5 })),
  });
  ['projection', 'stat', 'onAir', 'exitSign'].forEach(k => { M[k].userData.noShadow = true; });

  /* ------------------------------------------------------------ static geometry, merged per material */
  const buckets = new Map(), monitorScreens = [];
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
  const temps = [];
  const G = geo => (temps.push(geo), geo);
  const mat4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => { _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); Array.isArray(s) ? _s.set(s[0], s[1], s[2]) : _s.set(s, s, s); return new THREE.Matrix4().compose(_v.set(x, y, z), _q, _s); };
  function putM(mat, geo, m) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.morphAttributes = {}; g.applyMatrix4(m);
    let b = buckets.get(mat); if (!b) buckets.set(mat, b = []); b.push(g);
  }
  const put = (mat, geo, x, y, z, rx, ry, rz, s) => putM(mat, geo, mat4(x, y, z, rx, ry, rz, s));
  const box = (mat, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) => put(mat, G(new THREE.BoxGeometry(w, h, d)), x, y, z, rx, ry, rz);
  const rbox = (mat, w, h, d, r, x, y, z, ry = 0, rx = 0, rz = 0) => put(mat, G(new RoundedBoxGeometry(w, h, d, 2, r)), x, y, z, rx, ry, rz);
  const cyl = (mat, r0, r1, h, x, y, z, seg = 12, rx = 0, ry = 0, rz = 0) => put(mat, G(new THREE.CylinderGeometry(r0, r1, h, seg)), x, y, z, rx, ry, rz);
  // rod between two points
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  function rod(mat, p, q, r, seg = 8) {
    _a.set(...p); _b.set(...q); const len = _a.distanceTo(_b); const geo = G(new THREE.CylinderGeometry(r, r, len, seg, 1, true));
    const dir = _b.clone().sub(_a).normalize(); const qq = new THREE.Quaternion().setFromUnitVectors(_up, dir);
    putM(mat, geo, new THREE.Matrix4().compose(_a.clone().add(_b).multiplyScalar(.5), qq, new THREE.Vector3(1, 1, 1)));
  }

  // --- shell: floor, ceiling, walls
  box(M.carpet, W, .1, D, 0, -.05, 0);
  box(M.ceil, W + .4, .12, D + .4, 0, H + .06, 0);
  box(M.wall, W + .4, H, .2, 0, H / 2, -D / 2 - .1);                                     // north (behind backdrop)
  box(M.wall, 13.4, H, .2, -1.3, H / 2, D / 2 + .1); box(M.wall, .6, H, .2, 7.7, H / 2, D / 2 + .1); box(M.wall, 2, H - 2.5, .2, 6.4, 2.5 + (H - 2.5) / 2, D / 2 + .1); // south, door gap x 5.4..7.4
  box(M.wall, .2, H, D, W / 2 + .1, H / 2, 0);                                            // east
  box(M.wall, .2, H, D / 2 - BZ, -W / 2 - .1, H / 2, -(BZ + D / 2) / 2); box(M.wall, .2, H, D / 2 - BZ, -W / 2 - .1, H / 2, (BZ + D / 2) / 2); // west, booth opening z -3.2..3.2
  box(M.wall, .2, H - BH, 2 * BZ, -W / 2 - .1, BH + (H - BH) / 2, 0);                     // header over the booth glass
  // skirting (black) and a teal LED cove along the walls at floor level
  box(M.plastic, W, .1, .03, 0, .05, -D / 2 + .015); box(M.plastic, .03, .1, D, W / 2 - .015, .05, 0); box(M.plastic, 13.4, .1, .03, -1.3, .05, D / 2 - .015);
  // timber acoustic slat panels on the north wall either side of the backdrop and along the east wall (upper band)
  for (let x = -7.9; x < 7.9; x += .09) { if (Math.abs(x) < 5.15) continue; box(M.slat, .05, H - .1, .05, x, H / 2, -D / 2 + .03); }
  box(M.plastic, 2.75, H - .1, .02, -6.55, H / 2, -D / 2 + .005); box(M.plastic, 2.75, H - .1, .02, 6.55, H / 2, -D / 2 + .005);
  for (let z = -6.4; z < 6.4; z += .09) box(M.slat, .05, 1.6, .05, W / 2 - .03, H - .9, z);
  box(M.plastic, .02, 1.6, D - .1, W / 2 - .005, H - .9, 0);
  // ceiling: exposed black deck, acoustic baffles over the audience
  for (let z = -1.6; z <= 5.6; z += 1.2) box(M.ceil, 12, .45, .06, 0, H - .26, z);

  // --- stage + backdrop
  box(M.stage, 12, STAGE_H, STAGE_Z1 - STAGE_Z0, 0, STAGE_H / 2, (STAGE_Z0 + STAGE_Z1) / 2);
  box(M.plastic, 12, STAGE_H - .02, .02, 0, STAGE_H / 2, STAGE_Z1 + .01);
  box(M.ledTeal, 12, .015, .015, 0, .03, STAGE_Z1 + .03);
  box(M.stage, .9, .16, .5, -6.45, .08, -4.4); box(M.stage, .9, .16, .5, 6.45, .08, -4.4);  // side steps
  const BDW = 10.2, BDH = 3.62;
  put(M.backdrop, G(new THREE.PlaneGeometry(BDW, BDH)), 0, STAGE_H + BDH / 2, -6.33);
  box(M.blackMetal, BDW + .12, .06, .08, 0, STAGE_H + BDH + .03, -6.36); box(M.blackMetal, .06, BDH, .08, -BDW / 2 - .03, STAGE_H + BDH / 2, -6.36); box(M.blackMetal, .06, BDH, .08, BDW / 2 + .03, STAGE_H + BDH / 2, -6.36);
  box(M.ledWhite, BDW, .02, .02, 0, STAGE_H + BDH + .09, -6.3);                           // grazing LED cove on top of the backdrop

  // --- mic table (on stage)
  const TX = .5, TZ = -5.0, TW = 4.2, TD = .8, TY = STAGE_H + .75;
  rbox(M.walnut, TW, .05, TD, .012, TX, TY - .025, TZ);
  put(M.skirt, G(new THREE.PlaneGeometry(TW, .62)), TX, TY - .36, TZ + TD / 2 + .005);
  box(M.plastic, TW, .62, .02, TX, TY - .36, TZ + TD / 2 - .006);
  for (const sx of [-1, 1]) box(M.blackMetal, .04, .7, TD - .1, TX + sx * (TW / 2 - .1), STAGE_H + .35, TZ);
  // three executive chairs behind the table
  const tableSeats = [-1.25, 0, 1.25].map(d => TX + d);
  tableSeats.forEach(x => execChair(x, STAGE_H, TZ - .78, 0));
  // microphones, water, name cards
  tableSeats.forEach((x, i) => {
    tableMic(x, TY, TZ + .02, Math.PI);
    cyl(M.water, .032, .028, .12, x + .32, TY + .06, TZ - .05, 14); cyl(M.water, .034, .034, .22, x + .45, TY + .11, TZ + .12, 14);
    cyl(M.paper, .0345, .0345, .07, x + .45, TY + .15, TZ + .12, 14);
    put(M.walnut, G(new THREE.BoxGeometry(.24, .09, .004)), x - .35, TY + .045, TZ + .2, -.35, 0, 0);
  });

  // --- podium (lectern) on stage left
  const PX = -4.1, PZ = -4.35;
  rbox(M.walnut, .78, 1.08, .52, .02, PX, STAGE_H + .54, PZ);
  put(M.podiumFace, G(new THREE.PlaneGeometry(.66, 1.0)), PX, STAGE_H + .58, PZ + .265);
  rbox(M.walnut, .86, .05, .6, .015, PX, STAGE_H + 1.12, PZ - .01, 0, -.18);
  box(M.ledTeal, .74, .012, .012, PX, STAGE_H + 1.09, PZ + .3);
  tableMic(PX - .12, STAGE_H + 1.15, PZ + .12, Math.PI - .25, .3); tableMic(PX + .12, STAGE_H + 1.15, PZ + .12, Math.PI + .25, .3);
  // media handheld mics with branded flags (clipped to the lectern edge)
  for (let i = 0; i < 5; i++) {
    const a = -.5 + i * .25, x = PX + Math.sin(a) * .3, z = PZ + .1 + Math.cos(a) * .05, y = STAGE_H + 1.2 + (i % 2) * .025;
    const tilt = -.55; cyl(M.plastic, .016, .012, .2, x, y, z + .05, 10, tilt, a);
    put(M.foam, G(new THREE.SphereGeometry(.03, 12, 8)), x, y + .09 * Math.cos(tilt), z + .05 - .09 * Math.sin(tilt));
    const fg = G(new THREE.BoxGeometry(.065, .065, .065)); const uv = fg.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 5);
    put(M.flags, fg, x, y + .02, z + .05 - .02 * Math.sin(tilt), tilt, a);
  }

  // --- projector screen model (stage right) + ceiling projector
  // --- reporter chairs: 4 rows x 4 seats (centre aisle for the camera line)
  const ROWS = [-1.7, -.45, .8, 2.05], COLS = [-2.55, -1.45, 1.45, 2.55], seats = [];
  ROWS.forEach((z, r) => COLS.forEach((x, c) => { const ry = Math.PI + (x < 0 ? -.06 : .06) * (r + 1) * .5; seats.push({ x, z, ry, r, c }); reporterChair(x, z, ry); }));

  // --- camera riser at the back + tripods
  const RZ0 = 4.1, RZ1 = 6.35, RYH = .5;
  box(M.stage, 8, RYH, RZ1 - RZ0, 0, RYH / 2, (RZ0 + RZ1) / 2); box(M.plastic, 8, RYH - .02, .02, 0, RYH / 2, RZ0 - .01);
  box(M.stage, .6, .25, .45, 4.3, .125, 5.6);                                                    // step
  for (const x of [-3.95, 3.95]) rod(M.steel, [x, RYH, RZ0 + .05], [x, RYH + 1, RZ0 + .05], .02);
  rod(M.steel, [-3.95, RYH + 1, RZ0 + .05], [3.95, RYH + 1, RZ0 + .05], .02); rod(M.steel, [-3.95, RYH + .5, RZ0 + .05], [3.95, RYH + .5, RZ0 + .05], .014);
  const ENG = [[-1.6, RYH, 4.95], [1.6, RYH, 4.95]];
  ENG.forEach(([x, y, z]) => { const aim = Math.atan2(x - PX * .4, z + 4.8); tripod(x, y, z, 1.3); engCam(x, y + 1.36, z, aim); });

  // photographers' tripods at the front corners and the riser centre (Camera_01 on top + hot-shoe flash)
  const photoSpots = [[0, RYH, 5.05, 1.45], [-6.2, 0, -2.6, 1.42], [6.2, 0, -2.6, 1.42], [-6.6, 0, .9, 1.48]];
  const nPhoto = [2, 2, 3, 4][TIER], nCam01 = [0, 0, 1, 2][TIER];   // Camera_01 is 27K tris: real model on the first nCam01 tripods, procedural bodies on the rest
  const flashPoints = [];
  photoSpots.slice(0, nPhoto).forEach(([x, y, z, h]) => {
    tripod(x, y, z, h);
    const aim = Math.atan2(x - (PX + 2), z - TZ);
    cyl(M.blackMetal, .03, .035, .05, x, y + h + .025, z, 10);
    flashPoints.push({ x, y: y + h + .2, z, aim, cam: true });
  });

  // studio key lights: two LED softboxes on stands at the side aisles, aimed at the podium/table
  const SOFT = [[-5.5, .4], [5.4, .2]], softAim = [];
  SOFT.forEach(([x, z]) => {
    tripod(x, 0, z, 2.05, .5);
    const tgt = new THREE.Vector3(x < 0 ? PX + 1 : TX, 1.5, -4.8), from = new THREE.Vector3(x, 2.35, z);
    const dir = tgt.clone().sub(from).normalize(); const yaw = Math.atan2(dir.x, dir.z), pitch = -Math.asin(dir.y);
    const m = mat4(x, 2.35, z, pitch, yaw, 0);
    putM(M.blackMetal, G(new THREE.BoxGeometry(.72, .72, .16)), m);
    putM(M.softbox, G(new THREE.PlaneGeometry(.64, .64)), m.clone().multiply(mat4(0, 0, .081)));
    putM(M.blackMetal, G(new THREE.BoxGeometry(.05, .3, .05)), m.clone().multiply(mat4(0, -.42, -.05)));
    for (const s of [-1, 1]) { putM(M.blackMetal, G(new THREE.BoxGeometry(.72, .006, .22)), m.clone().multiply(mat4(0, s * .36, .16, s * .5))); putM(M.blackMetal, G(new THREE.BoxGeometry(.006, .72, .22)), m.clone().multiply(mat4(s * .36, 0, .16, 0, -s * .5))); }
    softAim.push({ from, tgt });
  });

  // lighting truss over the stage edge with fresnel fixtures
  const TRZ = -2.5, TRY = 4.05;
  for (const [dy, dz] of [[0, 0], [.3, 0], [0, .3], [.3, .3]]) rod(M.steel, [-6.6, TRY + dy, TRZ + dz], [6.6, TRY + dy, TRZ + dz], .022, 8);
  for (let x = -6.6; x < 6.6 - .01; x += .3) { rod(M.steel, [x, TRY, TRZ], [x + .3, TRY + .3, TRZ], .009, 5); rod(M.steel, [x, TRY, TRZ + .3], [x + .3, TRY + .3, TRZ + .3], .009, 5); rod(M.steel, [x, TRY, TRZ], [x + .3, TRY, TRZ + .3], .009, 5); }
  for (const x of [-6.4, 0, 6.4]) rod(M.blackMetal, [x, TRY + .3, TRZ + .15], [x, H, TRZ + .15], .012);
  const FRES = [-4.3, -1.4, 1.5, 4.2], fresnels = [];
  FRES.forEach((x, i) => {
    const tgt = new THREE.Vector3(i === 0 ? PX : x * .5, i === 0 ? 1.4 : 1.2, i === 0 ? PZ : -5.2), from = new THREE.Vector3(x, TRY - .28, TRZ + .15);
    const dir = tgt.clone().sub(from).normalize(); const m = new THREE.Matrix4().compose(from, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir), new THREE.Vector3(1, 1, 1));
    putM(M.blackMetal, G(new THREE.CylinderGeometry(.11, .13, .32, 16)), m);
    putM(M.fresnel, G(new THREE.CircleGeometry(.1, 20)), m.clone().multiply(mat4(0, -.165, 0, Math.PI / 2)));
    putM(M.blackMetal, G(new THREE.TorusGeometry(.15, .01, 6, 16, Math.PI)), m.clone().multiply(mat4(0, .02, 0, 0, Math.PI / 2)));
    rod(M.blackMetal, [x, TRY, TRZ + .15], [from.x, from.y + .12, from.z], .012);
    fresnels.push({ from, tgt });
  });
  // linear LED fixtures over the audience
  const LINES = [-3.6, 0, 3.6];
  LINES.forEach(x => { box(M.blackMetal, .16, .07, 6.6, x, H - .5, 2.2); box(M.panelGlow, .13, .01, 6.5, x, H - .54, 2.2); rod(M.blackMetal, [x, H - .47, -.8], [x, H, -.8], .006); rod(M.blackMetal, [x, H - .47, 5.2], [x, H, 5.2], .006); });

  // wall TV on the east wall (live feed) + room sign
  box(M.plastic, .06, 1.2, 2.08, W / 2 - .06, 2.25, 1.6);
  // exit door (south-east) with sign
  box(M.walnut, .96, 2.4, .06, 5.92, 1.2, D / 2 + .02); box(M.walnut, .96, 2.4, .06, 6.88, 1.2, D / 2 + .02);
  box(M.blackMetal, 2.08, .08, .1, 6.4, 2.44, D / 2); box(M.blackMetal, .06, 2.44, .1, 5.37, 1.22, D / 2); box(M.blackMetal, .06, 2.44, .1, 7.43, 1.22, D / 2);
  for (const x of [5.7, 7.1]) rod(M.chrome, [x - .25, 1.02, D / 2 - .05], [x + .25, 1.02, D / 2 - .05], .015);
  put(M.exitSign, G(new THREE.PlaneGeometry(.42, .16)), 6.4, 2.72, D / 2 - .01, 0, Math.PI, 0);
  // movie pass 2026-12-28 (environment): a proper entrance on the inside too: bevelled walnut casing, glass vision
  // panels in both leaves, kick plates, a teal-lit header strip, warm wall sconces and an entrance mat
  box(M.walnut, .16, 2.62, .2, 5.29, 1.31, D / 2 - .06); box(M.walnut, .16, 2.62, .2, 7.51, 1.31, D / 2 - .06); box(M.walnut, 2.38, .18, .2, 6.4, 2.6, D / 2 - .06);
  for (const x of [5.92, 6.88]) { box(M.screenOff, .46, 1.3, .012, x, 1.55, D / 2 - .016); box(M.blackMetal, .54, 1.38, .008, x, 1.55, D / 2 - .009); box(M.chrome, .8, .2, .012, x, .16, D / 2 - .012); }
  box(M.ledTeal, 2.1, .035, .035, 6.4, 2.98, D / 2 - .03);
  for (const x of [4.85, 7.86]) { box(M.blackMetal, .16, .44, .05, x, 2.1, D / 2 - .03); box(M.panelGlow, .1, .34, .03, x, 2.1, D / 2 - .07); }
  box(M.stage, 2.4, .012, 1.4, 6.4, .006, D / 2 - .78);

  // --- broadcast booth (glass partition to the press room, angled window over the pitch)
  box(M.boothFloor, BX1 - BX0 + .2, .1, 2 * BZ, (BX0 + BX1) / 2 - .1, -.05, 0);
  box(M.ceil, BX1 - BX0 + .3, .12, 2 * BZ + .4, (BX0 + BX1) / 2 - .1, BH + .06, 0);
  box(M.wall, BX1 - BX0 + .2, BH, .2, (BX0 + BX1) / 2 - .1, BH / 2, -BZ - .1); box(M.wall, BX1 - BX0 + .2, BH, .2, (BX0 + BX1) / 2 - .1, BH / 2, BZ + .1);
  // acoustic panels inside the booth (dark fabric)
  box(M.fabric, 3.6, 1.4, .04, (BX0 + BX1) / 2, 1.9, -BZ + .02); box(M.fabric, 3.6, 1.4, .04, (BX0 + BX1) / 2, 1.9, BZ - .02);
  // glass partition (x = -8.1) with door opening z 0.9..2.7
  const GX = -W / 2 - .1;
  put(M.glass, G(new THREE.PlaneGeometry(4.1, BH)), GX, BH / 2, -1.15, 0, Math.PI / 2, 0);
  put(M.glass, G(new THREE.PlaneGeometry(.5, BH)), GX, BH / 2, 2.95, 0, Math.PI / 2, 0);
  put(M.glass, G(new THREE.PlaneGeometry(1.8, BH - 2.45)), GX, 2.45 + (BH - 2.45) / 2, 1.8, 0, Math.PI / 2, 0);
  for (const z of [-3.2, -1.15, .9, 2.7, 3.2]) box(M.blackMetal, .1, BH, .06, GX, BH / 2, z);
  box(M.blackMetal, .1, .06, 2 * BZ, GX, BH - .03, 0); box(M.blackMetal, .1, .06, 4.1, GX, .03, -1.15); box(M.blackMetal, .1, .06, 1.8, GX, 2.45, 1.8);
  put(M.onAir, G(new THREE.PlaneGeometry(.5, .125)), GX + .07, 2.82, 1.8, 0, Math.PI / 2, 0);
  box(M.plastic, .04, .15, .54, GX + .03, 2.82, 1.8);
  // pitch window (x = -12.8), sill + angled glass + mullions; gantry rail and roof edge outside for parallax
  const WX = BX0, WIN0 = .95, WIN1 = BH - .12, tilt = .12;
  box(M.wall, .25, WIN0, 2 * BZ, WX - .1, WIN0 / 2, 0); box(M.wall, .25, BH - WIN1, 2 * BZ, WX - .1, WIN1 + (BH - WIN1) / 2, 0);
  put(M.glass, G(new THREE.PlaneGeometry(2 * BZ, WIN1 - WIN0)), WX - .12, (WIN0 + WIN1) / 2, 0, 0, Math.PI / 2, tilt);
  for (const z of [-BZ, -1.07, 1.07, BZ]) box(M.blackMetal, .08, WIN1 - WIN0, .07, WX - .12, (WIN0 + WIN1) / 2, z, 0, 0, tilt);
  box(M.blackMetal, .14, .05, 2 * BZ, WX - .1, WIN0, 0); box(M.blackMetal, .14, .05, 2 * BZ, WX - .14, WIN1, 0);
  for (const z of [-3.0, -1, 1, 3.0]) rod(M.steel, [WX - 1.2, -1, z], [WX - 1.2, 1.0, z], .025);
  rod(M.steel, [WX - 1.2, 1.0, -6], [WX - 1.2, 1.0, 6], .03); rod(M.steel, [WX - 1.2, .45, -6], [WX - 1.2, .45, 6], .02);
  box(M.blackMetal, 3, .3, 14, WX - 1.6, BH + .5, 0);                                         // roof edge above the gantry
  box(M.stage, 3, .1, 14, WX - 1.5, -1.05, 0);                                               // gantry deck
  // commentary desk along the window
  const DX = WX + .55;
  rbox(M.walnut, .95, .05, 5.9, .012, DX, .76, 0);
  box(M.plastic, .03, .72, 5.9, DX + .45, .38, 0);
  const POS = [-1.45, 1.45];
  POS.forEach((z, i) => {
    monitor(DX - .22, .78, z - .42, Math.PI / 2 - .25, .55, 'feed'); monitor(DX - .22, .78, z + .42, Math.PI / 2 + .25, .55, 'stat');
    rbox(M.plastic, .2, .05, .32, .01, DX + .05, .785, z, 0);                                 // talkback unit
    for (let k = 0; k < 4; k++) box(k === 0 ? M.ledRed : M.ledTeal, .02, .006, .03, DX + .05 + (k % 2) * .06 - .03, .812, z - .09 + Math.floor(k / 2) * .07);
    tableMic(DX + .05, .785, z + .14, Math.PI / 2, .35);
    officeChair(DX + .95, z, -Math.PI / 2 + (i ? .15 : -.15));
  });

  /* merge */
  for (const [mat, list] of buckets) {
    const geo = mergeGeometries(list, false); list.forEach(g => g.dispose()); if (!geo) continue; track(geo);
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = !mat.userData.noShadow; mesh.receiveShadow = true;
    if (mat.userData.noAO) mesh.userData.noAO = true;
    if (mat === M.glass || mat === M.water) mesh.renderOrder = 2;
    group.add(mesh); stats.tris += geo.attributes.position.count / 3; stats.meshes++; (stats.byMat = stats.byMat || {})[Object.keys(M).find(k => M[k] === mat)] = geo.attributes.position.count / 3;
  }
  temps.forEach(g => g.dispose()); buckets.clear();

  /* ------------------------------------------------------------ interiors pass 2026-12-28: set dressing (wall bands, stage
     corners, desk top; no collider or seat is moved) */
  {
    const K = DR.makeKit(THREE, group, { seed: 23, artSize: 1024, litSize: 512, glowI: 2.4 }); track(K); const P = DR.PAL, at = K.at;
    // south wall over the camera riser: framed match photography (painted), picture lights
    [-5.6, -2.0, 1.6].forEach((x, i) => DR.artwork(K, at(x, 3.25, D / 2, Math.PI), 1.9, 1.05, 2 + i * 3, { frame: P.walnutD }));
    // east wall: sconces either side of the live TV, a felt band under the slats
    for (const z of [-.2, 3.4]) DR.sconce(K, at(W / 2, 2.25, z, -Math.PI / 2), { color: P.brass });
    K.root.box(K.M.paint, 0x2f4f5a, .04, .5, D - .3, W / 2 - .02, 1.85, 0, .02);
    // west wall either side of the booth glass: oak fluted panels with lit caps
    for (const zc of [-(BZ + D / 2) / 2, (BZ + D / 2) / 2]) DR.panelWall(K, at(-W / 2, 0, zc, Math.PI / 2), D / 2 - BZ - .1, 2.6, { color: P.oak, gap: P.walnutD, board: .22 });
    // stage corners (behind the walkable line): tall plants
    DR.plant(K, at(-7.3, STAGE_H, -5.7), { kind: 'fig', h: 2.6, s: 1.15, pot: P.cream });
    DR.plant(K, at(7.3, STAGE_H, -5.7, 1.3), { kind: 'palm', h: 2.4, s: 1.1, pot: P.terracotta });
    // booth: plant on the desk end, warm strip under the desk lip
    DR.plant(K, at(DX, .785, 2.7), { kind: 'snake', h: 1.0, s: .36, pot: P.terracotta });
    K.root.box(K.M.glow, 0, .015, .015, 5.7, DX - .46, .72, 0);
    DR.panelWall(K, at(DX + .47, 0, 0, Math.PI / 2), 5.8, .7, { color: P.oak, gap: P.walnutD, board: .16, cap: false });   // fluted oak desk front
    for (const z of [-BZ + .03, BZ - .03]) { const q = at((BX0 + BX1) / 2, 1.9, z, z < 0 ? 0 : Math.PI);   // oak frames round the felt panels + sconces
      q.box(K.M.satin, P.oak, 3.75, .07, .05, 0, .74, .02, .015); q.box(K.M.satin, P.oak, 3.75, .07, .05, 0, -.74, .02, .015);
      q.box(K.M.satin, P.oak, .07, 1.55, .05, -1.84, 0, .02, .015); q.box(K.M.satin, P.oak, .07, 1.55, .05, 1.84, 0, .02, .015);
      DR.sconce(K, q.at(0, 1.05, 0), { color: P.brass }); }
    // centre aisle runner (flush, the camera line)
    DR.rug(K, at(0, 0, .5), 1.5, 6.6, { colors: ['#2f4a6a', '#e9cfa3', '#17c3b2', '#ffc857'], edge: 0x26324a, res: 256 });
    K.flush();
  }
  /* ------------------------------------------------------------ live pitch feed (render target from the broadcast gantry) */
  const FEED = [{ w: 512, h: 288, every: 0 }, { w: 768, h: 432, every: 6 }, { w: 1024, h: 576, every: 3 }, { w: 1600, h: 900, every: 1 }][TIER];
  const rt = track(new THREE.WebGLRenderTarget(FEED.w, FEED.h, { type: THREE.HalfFloatType, samples: TIER >= 2 ? 4 : 0, depthBuffer: true }));
  rt.texture.generateMipmaps = false;
  const feedCam = new THREE.PerspectiveCamera(62, 16 / 9, .5, 1400); feedCam.position.set(...FEED_POS); feedCam.lookAt(...FEED_LOOK); feedCam.layers.set(0);
  feedCam.updateMatrixWorld(true);
  const extEnv = scene.environment, extRot = scene.environmentRotation ? scene.environmentRotation.clone() : null;
  M.feed = track(new THREE.MeshBasicMaterial({ map: rt.texture, color: new THREE.Color(1, 1, 1) }));
  M.feedWin = track(new THREE.MeshBasicMaterial({ map: rt.texture, color: new THREE.Color(1, 1, 1), fog: false }));
  M.feed.userData.noShadow = true;
  const addMesh = (geo, mat, x, y, z, ry = 0, rx = 0, opts = {}) => { const me = new THREE.Mesh(track(geo), mat); me.position.set(x, y, z); me.rotation.set(rx, ry, 0, 'YXZ'); me.castShadow = !!opts.cast; me.receiveShadow = !!opts.receive; if (opts.noAO) me.userData.noAO = true; group.add(me); stats.tris += triCount(geo); stats.meshes++; return me; };
  // backplate behind the booth window (acts as the view over the pitch)
  const BP = addMesh(new THREE.PlaneGeometry(36, 20.25), M.feedWin, WX - 14, 1.2, 0, Math.PI / 2, 0, { noAO: true });
  BP.frustumCulled = false;
  // wall TV screen + booth monitor screens use the same feed; stat monitors use the canvas
  addMesh(new THREE.PlaneGeometry(2.0, 1.12), M.feed, W / 2 - .095, 2.25, 1.6, -Math.PI / 2, 0, { noAO: true });
  monitorScreens.forEach(s => addMesh(new THREE.PlaneGeometry(.5, .28), s.kind === 'feed' ? M.feed : M.stat, s.x, s.y, s.z, s.ry, 0, { noAO: true }));
  let feedFrame = 0, feedDone = false;
  const feedFog = new THREE.FogExp2(0xffffff, .001);
  function renderFeed() {
    const r = renderer; if (!r) return;
    const P = engine && engine.TOD && engine.TOD[engine.tod];
    const prevRT = r.getRenderTarget(), prevFog = scene.fog, prevEnv = scene.environment, prevEI = scene.environmentIntensity;
    const prevRot = scene.environmentRotation ? scene.environmentRotation.clone() : null;
    const dome = engine && engine.dome, sky = engine && engine.skyProc; const dp = dome && dome.position.clone(), sp = sky && sky.position.clone();
    try {
      if (P && P.fog) { feedFog.color.setHex(P.fog[0]); feedFog.density = P.fog[1]; scene.fog = feedFog; }
      if (extEnv) { scene.environment = extEnv; if (extRot && scene.environmentRotation) scene.environmentRotation.copy(extRot); }
      if (P && P.env !== undefined) scene.environmentIntensity = P.env;
      if (dome) dome.position.copy(feedCam.position); if (sky) sky.position.copy(feedCam.position);
      r.setRenderTarget(rt); r.clear(); r.render(scene, feedCam);
    } catch (e) { console.warn('[media-center] feed', e); }
    finally {
      r.setRenderTarget(prevRT); scene.fog = prevFog; scene.environment = prevEnv; scene.environmentIntensity = prevEI;
      if (prevRot && scene.environmentRotation) scene.environmentRotation.copy(prevRot);
      if (dome) dome.position.copy(dp); if (sky) sky.position.copy(sp);
    }
  }
  // exposure balance: exterior light is far brighter than the room, so scale the feed down (window a bit brighter than the screens)
  const feedGain = () => { const tod = engine && engine.tod; return { day: .5, golden: .62, dusk: 1.2, night: 1.6, nosun: .55 }[tod] || .7; };
  M.feed.color.setScalar(feedGain() * .9); M.feedWin.color.setScalar(feedGain() * .75);

  /* ------------------------------------------------------------ models: projector screen + Camera_01 */
  const proj = await assets.polyhaven('projector_screen').catch(() => null);
  if (proj) {
    proj.scale.setScalar(2.3); proj.position.set(5.55, STAGE_H, -4.85); proj.rotation.y = -.42; group.add(proj);
    proj.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; stats.tris += triCount(o.geometry); stats.meshes++; } });
    proj.updateMatrixWorld(true);
    const scr = proj.getObjectByName('projector_screen');
    let bb = null; if (scr) { scr.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); bb = o.geometry.boundingBox.clone(); } }); }
    // projected image on the fabric (screen bounds measured from the model, inset)
    const sw = bb ? (bb.max.x - bb.min.x) * .9 : .95, sh = bb ? (bb.max.y - bb.min.y) * .82 : .8, scy = bb ? (bb.min.y + bb.max.y) / 2 + .02 : .1;
    const img = new THREE.Mesh(track(new THREE.PlaneGeometry(sw, Math.min(sh, sw * .625))), M.projection);
    img.position.set(0, scy, (bb ? bb.max.z : 0) + .006); img.userData.noAO = true;
    (scr || proj).add(img);
  } else {
    addMesh(new THREE.PlaneGeometry(2.4, 1.5), M.projection, 5.55, 2.3, -4.85, -.42, 0, { noAO: true });
  }
  // ceiling projector aimed at the screen
  addMesh(new RoundedBoxGeometry(.42, .14, .36, 2, .02), M.plastic, 1.2, H - .6, -1.2, -.7);
  addMesh(new THREE.CircleGeometry(.035, 16), M.ledWhite, 1.2 + Math.sin(-.7 + Math.PI) * .0, H - .6, -1.2, -.7 + Math.PI).position.set(1.2 + .19 * Math.sin(-.7 - Math.PI), H - .6, -1.2 + .19 * Math.cos(-.7 - Math.PI));
  addMesh(new THREE.CylinderGeometry(.012, .012, .45, 6), M.blackMetal, 1.2, H - .3, -1.2);

  const cam01 = await assets.gltf('models/Camera_01.glb').catch(() => null);
  const flashMeshes = [];
  if (cam01) {
    const src = []; cam01.scene.updateMatrixWorld(true); cam01.scene.traverse(o => { if (o.isMesh && !/strap/i.test(o.name + (o.parent ? o.parent.name : ''))) src.push(o); });
    // one InstancedMesh per primitive: all tripod cameras = 5 draw calls
    const n = Math.min(nCam01, flashPoints.length);
    if (n > 0) src.forEach(o => {
      const im = new THREE.InstancedMesh(o.geometry, o.material, n); im.castShadow = im.receiveShadow = true;
      flashPoints.forEach((p, i) => im.setMatrixAt(i, mat4(p.x, p.y - .17, p.z, 0, p.aim + Math.PI, 0, 1.15).multiply(o.matrixWorld)));
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); group.add(im); stats.tris += triCount(o.geometry) * n; stats.meshes++;
    });
  }
  // hot-shoe flash heads (emissive face pulses on each flash)
  flashPoints.forEach((p, fi) => {
    const g2 = new THREE.Group(); g2.position.set(p.x, p.y - .17, p.z); g2.rotation.y = p.aim + Math.PI; group.add(g2);
    if (!cam01 || fi >= nCam01) {   // procedural DSLR body + zoom lens
      const bd = new THREE.Mesh(track(new RoundedBoxGeometry(.15, .1, .08, 2, .012)), M.plastic); bd.position.set(-.03, .05, .0); g2.add(bd);
      const ln = new THREE.Mesh(track(new THREE.CylinderGeometry(.036, .034, .13, 18)), M.plastic); ln.rotation.x = Math.PI / 2; ln.position.set(-.01, .05, .1); g2.add(ln);
      const gl = new THREE.Mesh(track(new THREE.CircleGeometry(.03, 18)), M.lens); gl.position.set(-.01, .05, .166); g2.add(gl);
      [bd, ln].forEach(x => (x.castShadow = true)); stats.tris += 600;
    }
    const body = new THREE.Mesh(track(new RoundedBoxGeometry(.07, .1, .06, 2, .008)), M.plastic); body.position.set(-.03, .12, .02); g2.add(body);
    const head = new THREE.Mesh(track(new RoundedBoxGeometry(.085, .05, .075, 2, .008)), M.plastic); head.position.set(-.03, .195, .02); g2.add(head);
    const fm = track(new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xe8f0ff, emissiveIntensity: 0, roughness: .3 }));
    const face = new THREE.Mesh(track(new THREE.PlaneGeometry(.07, .035)), fm); face.position.set(-.03, .195, .0585); g2.add(face);
    stats.tris += 2 * 2 * 12 * 4; stats.meshes += 3;
    flashMeshes.push({ mat: fm, group: g2, p });
  });

  /* ------------------------------------------------------------ contact shadows (instanced radial decals = 1 draw) */
  const blobs = [];
  seats.forEach(s => blobs.push([s.x, 0, s.z + .05, .75, .75, .5]));
  tableSeats.forEach(x => blobs.push([x, STAGE_H, TZ - .78, .8, .8, .5]));
  blobs.push([TX, STAGE_H, TZ, TW + .8, TD + .9, .45], [PX, STAGE_H, PZ, 1.2, .95, .6], [0, 0, RZ0 - .1, 8.4, .5, .4]);
  photoSpots.slice(0, nPhoto).forEach(([x, y, z]) => blobs.push([x, y, z, 1.1, 1.1, .45]));
  ENG.forEach(([x, y, z]) => blobs.push([x, y, z, 1.2, 1.2, .45]));
  SOFT.forEach(([x, z]) => blobs.push([x, 0, z, 1.2, 1.2, .4]));
  blobs.push([DX + .1, 0, 0, 1.4, 6.2, .5]); POS.forEach(z => blobs.push([DX + .95, 0, z, .9, .9, .5]));
  blobs.push([0, 0, STAGE_Z1 + .05, 12.4, .35, .5]);                                          // stage edge occlusion
  const blobM = track(new THREE.MeshBasicMaterial({ map: blobTex, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, opacity: 1 }));
  blobM.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor = vec4(0.0, 0.0, 0.0, sampledDiffuseColor.a * vOp);').replace('void main() {', 'varying float vOp;\nvoid main() {'); sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute float aOp; varying float vOp;\nvoid main() { vOp = aOp;'); };
  const blobGeo = track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  blobGeo.setAttribute('aOp', new THREE.InstancedBufferAttribute(new Float32Array(blobs.map(b => b[5])), 1));
  const blobIM = new THREE.InstancedMesh(blobGeo, blobM, blobs.length); blobIM.userData.noAO = true; blobIM.renderOrder = 1;
  blobs.forEach((b, i) => blobIM.setMatrixAt(i, mat4(b[0], b[1] + .004, b[2], 0, 0, 0, [b[3], 1, b[4]])));
  blobIM.instanceMatrix.needsUpdate = true; blobIM.computeBoundingSphere(); group.add(blobIM); stats.meshes++;

  /* ------------------------------------------------------------ lighting (studio rig) + interior env map */
  RectAreaLightUniformsLib.init();
  const lights = [];
  const addL = l => (group.add(l), lights.push(l), l);
  addL(new THREE.HemisphereLight(0xfff0e0, 0x2a2622, .32));
  // truss spots: key on the podium (shadowed on High+), wash on the table/backdrop
  fresnels.forEach((f, i) => {
    if (i === 3) return;
    const sl = new THREE.SpotLight(0xffe6c8, i === 0 ? 55 : 42, 14, i === 0 ? .32 : .5, .7, 2);
    sl.position.copy(f.from); sl.target.position.copy(f.tgt); group.add(sl.target);
    if ((i === 0 && TIER >= 2) || (i === 2 && TIER >= 3)) { sl.castShadow = true; sl.shadow.mapSize.set(TIER >= 3 ? 2048 : 1024, TIER >= 3 ? 2048 : 1024); sl.shadow.bias = -.0004; sl.shadow.normalBias = .02; sl.shadow.radius = 4; sl.shadow.camera.near = .5; sl.shadow.camera.far = 12; sl.shadow.camera.layers.enableAll(); }
    else if (i === 0 && TIER === 1) { sl.castShadow = true; sl.shadow.mapSize.set(1024, 1024); sl.shadow.bias = -.0004; sl.shadow.normalBias = .02; sl.shadow.camera.layers.enableAll(); }
    addL(sl);
  });
  // backdrop wash (grazing from the cove)
  { const sl = new THREE.SpotLight(0xfff0dc, 30, 7, .9, .8, 2); sl.position.set(0, H - .15, -5.3); sl.target.position.set(0, 1.4, -6.4); group.add(sl.target); addL(sl); }
  if (TIER >= 2) {
    softAim.forEach(({ from, tgt }) => { const ra = new THREE.RectAreaLight(0xfff4e8, 9, .64, .64); ra.position.copy(from); ra.lookAt(tgt.clone().add(group.position)); addL(ra); });
    const ra = new THREE.RectAreaLight(0xfff2e2, 3.2, 8.5, 6.4); ra.position.set(0, H - .56, 2.2); ra.rotation.x = -Math.PI / 2; addL(ra);
    const rb = new THREE.RectAreaLight(0xfff0dc, 4, 3.6, 4.8); rb.position.set((BX0 + BX1) / 2, BH - .05, 0); rb.rotation.x = -Math.PI / 2; addL(rb);
  } else {
    softAim.forEach(({ from, tgt }) => { const sl = new THREE.SpotLight(0xfff4e8, 14, 12, .7, 1, 2); sl.position.copy(from); sl.target.position.copy(tgt); group.add(sl.target); addL(sl); });
    for (const z of [.2, 4.2]) { const pl = new THREE.PointLight(0xfff2e2, 14, 12, 2); pl.position.set(0, H - .8, z); addL(pl); }
    const pb = new THREE.PointLight(0xfff0dc, 6, 7, 2); pb.position.set((BX0 + BX1) / 2, BH - .4, 0); addL(pb);
  }
  // flash light (one pooled point light, only lit during a flash)
  const flashL = addL(new THREE.PointLight(0xeef4ff, 0, 9, 2));
  const flares = [];
  for (let i = 0; i < 2; i++) { const sp = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: flareTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }))); sp.scale.setScalar(.6); sp.visible = false; sp.userData.noAO = true; group.add(sp); flares.push(sp); }

  let environment = null;
  try {
    const pm = new THREE.PMREMGenerator(renderer); const re = new RoomEnvironment(); environment = pm.fromScene(re, .04).texture; track(environment);
    re.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose && o.material.dispose(); } }); pm.dispose();
  } catch (e) { console.warn('[media-center] env', e); }

  /* ------------------------------------------------------------ people (ctx.characters if it can spawn, else shared rig fallback) */
  const mixers = [], people = [];
  const nRep = [5, 8, 12, 16][TIER];
  const seatOrder = [5, 6, 1, 2, 9, 10, 0, 3, 13, 14, 4, 7, 8, 11, 12, 15].map(i => seats[i]).filter(Boolean);
  const JACKETS = [0x1f2a3d, 0x2b2b2e, 0x3c4a3a, 0x5b2f2f, 0x23364d, 0x6e6e6a, 0x3a2f44, 0x111214, 0x51657a, 0x2f3b2a];
  const SHIRTS = [0xe9ecef, 0xbfd4ea, 0xf3efe6, 0x1b1c20, 0xd8c8b0];
  const PANTS = [0x1a1d24, 0x2d2b29, 0x3b3f47, 0x23262e, 0x15161a];
  const SKIN = [0xffffff, 0xf0d8c8, 0xc89878, 0x9a6a4e, 0x6a4632, 0xe8c0a0];
  const HAIR_M = ['Hair_SimpleParted', 'Hair_Buzzed', 'Hair_Beard', 'Hair_SimpleParted'], HAIR_F = ['Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale', 'Hair_Long'];
  const HAIRC = [0x2a1d14, 0x0f0c0a, 0x5a3c22, 0x8a6a42, 0x9a948c, 0x1c1410];
  const jobs = [];
  for (let i = 0; i < Math.min(nRep, seatOrder.length); i++) {
    const s = seatOrder[i], female = rnd() < .42;
    jobs.push(spawnPerson('reporter', { female, pose: 'sit', clip: rnd() < .35 ? 'Sitting_Talking_Loop' : 'Sitting_Idle_Loop', seed: i, outfit: pickOutfit(female) }).then(p => {
      if (!p) return; seatPerson(p.root, s.x, 0, s.z, s.ry, .5); people.push(p);
      // notepad on the lap, or a compact camera for every third reporter
      const prop = new THREE.Group(); const lap = new THREE.Vector3(0, .63, -.2);
      if (i % 3 === 2) { const b = new THREE.Mesh(track(new RoundedBoxGeometry(.13, .09, .07, 2, .01)), M.plastic); const l = new THREE.Mesh(track(new THREE.CylinderGeometry(.03, .03, .07, 14)), M.lens); l.rotation.x = Math.PI / 2; l.position.set(.02, 0, .06); prop.add(b, l); prop.rotation.set(-.2, 0, 0); }
      else { const pad = new THREE.Mesh(track(new THREE.BoxGeometry(.15, .012, .21)), M.paper); const cv = new THREE.Mesh(track(new THREE.BoxGeometry(.152, .004, .212)), M.plastic); cv.position.y = -.008; const pen = new THREE.Mesh(track(new THREE.CylinderGeometry(.004, .004, .14, 6)), M.blackMetal); pen.rotation.set(Math.PI / 2, 0, .6); pen.position.set(.05, .012, 0); prop.add(pad, cv, pen); prop.rotation.set(-.42, .12, 0); }
      prop.position.copy(lap); prop.traverse(o => { if (o.isMesh) o.castShadow = true; });
      const holder = new THREE.Group(); holder.position.set(s.x, 0, s.z); holder.rotation.y = s.ry; holder.add(prop); group.add(holder);
    }));
  }
  // club spokesperson at the mic table (High+), so the room reads as a conference in progress
  if (TIER >= 2) jobs.push(spawnPerson('spokesperson', { female: false, pose: 'sit', clip: 'Sitting_Talking_Loop', seed: 30, outfit: { ...pickOutfit(false, 0x0b1b2b), shirt: 0xe9ecef } }).then(p => {
    if (!p) return; seatPerson(p.root, tableSeats[1], STAGE_H, TZ - .78, 0, .53); people.push(p);
  }));
  // commentators in the booth, facing the window, with headsets
  const nCom = TIER >= 1 ? 2 : 1;
  for (let i = 0; i < nCom; i++) {
    const z = POS[i];
    jobs.push(spawnPerson('commentator', { female: i === 1, pose: 'sit', clip: 'Sitting_Talking_Loop', seed: 40 + i, outfit: pickOutfit(i === 1, i ? 0x23364d : 0x2b2b2e) }).then(p => {
      if (!p) return; seatPerson(p.root, DX + .95, 0, z, -Math.PI / 2 + (i ? .15 : -.15), .515); people.push(p);
      const head = findBone(p.root, /^head$/i); if (head) attachRigid(head, headset(), p.root, new THREE.Vector3(0, .12, 0));
    }));
  }
  // headsets resting on the desk where nobody sits
  for (let i = nCom; i < 2; i++) { const hs = headset(); hs.position.set(DX + .1, .8, POS[i] - .2); hs.rotation.set(Math.PI / 2.2, 0, 0); group.add(hs); }
  await Promise.all(jobs.map(j => j.catch(e => console.warn('[media-center] person', e))));
  people.forEach(p => { stats.characters++; p.root.traverse(o => { if (o.isMesh) stats.charTris += triCount(o.geometry); }); });

  /* ------------------------------------------------------------ flashes */
  let clock = 0, nextFlash = 1.2 + rnd() * 2, burstUntil = LM ? 2.5 : 0, flashT = -1, flashIdx = 0;
  const flashEnabled = !RM && flashPoints.length > 0;
  function fire(tNow) {
    const p = flashPoints[(flashIdx = (flashIdx + 1 + Math.floor(rnd() * 3)) % flashPoints.length)];
    const fm = flashMeshes.find(f => f.p === p); flashT = tNow; flashL.position.set(p.x, p.y + .05, p.z);
    flashL.userData.src = fm; const sp = flares[flashIdx % flares.length]; sp.position.set(p.x - Math.sin(p.aim) * .05, p.y + .03, p.z - Math.cos(p.aim) * .05); sp.visible = true; sp.userData.t = tNow;
  }
  function updateFlashes(tNow) {
    if (!flashEnabled) return;
    const inBurst = tNow < burstUntil;
    if (tNow >= nextFlash && (LM || inBurst)) { fire(tNow); nextFlash = tNow + (inBurst ? .12 + rnd() * .45 : 2.5 + rnd() * 4.5); }
    const k = flashT < 0 ? 0 : Math.max(0, 1 - (tNow - flashT) / .09);
    flashL.intensity = k * k * 140;
    flashMeshes.forEach(f => { f.mat.emissiveIntensity = flashL.userData.src === f ? k * 60 : 0; });
    flares.forEach(sp => { if (!sp.visible) return; const kk = Math.max(0, 1 - (tNow - sp.userData.t) / .1); sp.material.opacity = kk * .8; sp.scale.setScalar(.25 + kk * .3); if (kk <= 0) sp.visible = false; });
  }

  /* ------------------------------------------------------------ room record */
  const wx = x => O[0] + x, wz = z => O[2] + z;
  let atPodium = false, capPosed = false;
  if (!feedDone) { renderFeed(); feedDone = true; }
  const room = {
    group,
    spawn: { x: wx(6.4), y: O[1], z: wz(4.9), yaw: .55 },
    exits: [{ x: wx(6.4), z: wz(5.8), r: 1.5, label: 'Back outside' }],
    // sittable reporter chairs for main.js SIT (the ones no reporter uses on this tier); chairs face the stage (ry ~ PI, +z frame)
    seats: seatOrder.slice(nRep).map(s => ({ id: `press-${s.r}-${s.c}`, x: wx(s.x), y: O[1] + .5, z: wz(s.z), yaw: s.ry + Math.PI, floor: O[1] })),
    triggers: [{
      id: 'podium', x: wx(PX + .2), z: wz(-3.0), r: 1.8, label: 'Hold the press conference',
      onUse(c) {
        burstUntil = clock + 8; nextFlash = clock + .15;
        // fix loop 1 (visual P2-1): the owner steps behind the lectern facing the room; back to the trigger when the panel closes
        const I = ctx.interiors; if (I && I.posePlayer) { I.posePlayer({ x: wx(PX), y: O[1] + STAGE_H, z: wz(PZ - .55), yaw: Math.PI }); atPodium = true; }
        (c || ctx).openPanel('finance');
      },
    }],
    cameras: {
      'press-wide': { pos: [wx(-1.1), O[1] + 2.15, wz(3.6)], look: [wx(-.6), O[1] + 1.35, wz(-5.2)], fov: 37.8 },    // 35 mm
      'podium-close': { pos: [wx(-2.33), O[1] + 2.05, wz(.41)], look: [wx(PX), O[1] + 2.12, wz(PZ - .55)], fov: 16.1 }, // fix loop 2 (P2-1): head-to-chest, lectern + mic flags in the lower third // 85 mm, 3/4 from the audience side
      'booth': { pos: [wx(-8.6), O[1] + 1.75, wz(2.6)], look: [wx(-12.6), O[1] + 1.2, wz(-1.2)], fov: 45 },
    },
    bounds: [
      { minX: wx(-7.65), maxX: wx(7.65), minZ: wz(STAGE_Z1 + .35), maxZ: wz(6.2) },
      { minX: wx(-8.9), maxX: wx(-7.3), minZ: wz(.95), maxZ: wz(2.65) },
      { minX: wx(BX0 + .25), maxX: wx(BX1 - .05), minZ: wz(-BZ + .25), maxZ: wz(BZ - .25) },
    ],
    colliders: [
      ...[[-1.98, 1.03], [1.98, 1.03]].flatMap(([x, hw]) => [{ x: wx(x), z: wz(.18), hw, hd: 2.25 }]),
      { x: wx(0), z: wz((RZ0 + RZ1) / 2), hw: 4.05, hd: (RZ1 - RZ0) / 2 + .05 },
      ...SOFT.map(([x, z]) => ({ x: wx(x), z: wz(z), hw: .45, hd: .45 })),
      ...photoSpots.slice(1, nPhoto).map(([x, y, z]) => ({ x: wx(x), z: wz(z), hw: .45, hd: .45 })),
      { x: wx(DX), z: wz(0), hw: .55, hd: 3 },
      ...POS.map(z => ({ x: wx(DX + .95), z: wz(z), hw: .35, hd: .35 })),
    ],
    ceiling: O[1] + H,
    windowView: false, envIntensity: .35, environment, exposure: null, fov: 53.13,
    stats,
    update(dt, t) {
      clock += dt;
      // capture (trailer shot 12): the owner is at the lectern for the podium close-up
      if (!capPosed && window.__capture && window.__capture.active) { capPosed = true; const I = ctx.interiors; if (I && I.posePlayer) I.posePlayer({ x: wx(PX), y: O[1] + STAGE_H, z: wz(PZ - .55), yaw: Math.PI }); }
      if (atPodium && !document.querySelector('.modal.on')) { atPodium = false; const I = ctx.interiors; if (I && I.posePlayer) I.posePlayer({ x: wx(PX + .2), y: O[1], z: wz(-3.0), yaw: Math.PI }); }
      for (const m of mixers) m.update(dt);
      const pl = ctx.refs && ctx.refs.player; if (pl) room.ceiling = O[1] + (pl.position.x < wx(-8.1) ? BH : H);
      if (FEED.every > 0 && (++feedFrame % FEED.every) === 0) renderFeed();
      updateFlashes(clock);
    },
    dispose() {
      mixers.forEach(m => m.stopAllAction());
      people.forEach(p => { if (p.external && ctx.characters && ctx.characters.release) { try { ctx.characters.release(p.root); } catch (e) { } } });
      group.traverse(o => { if (o.isInstancedMesh && o.dispose) o.dispose(); });
      lights.forEach(l => { if (l.shadow && l.shadow.map) l.shadow.map.dispose(); if (l.dispose) l.dispose(); });
      disposables.forEach(x => { try { x.dispose && x.dispose(); } catch (e) { } });
    },
  };
  window.__mediaCenter = { stats, renderFeed, feedCam, room, FEED, people, burst: () => { burstUntil = clock + 8; nextFlash = clock; } };
  return room;

  /* ================================================================ helpers (hoisted) */
  function triCount(geo) { return geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3; }
  function tableMic(x, y, z, ry = 0, lean = .45) {
    const m = mat4(x, y, z, 0, ry, 0);
    putM(M.blackMetal, G(new THREE.CylinderGeometry(.055, .06, .025, 20)), m.clone().multiply(mat4(0, .0125, 0)));
    putM(M.ledRed, G(new THREE.TorusGeometry(.012, .003, 6, 16)), m.clone().multiply(mat4(0, .026, .03, Math.PI / 2)));
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, .02, 0), new THREE.Vector3(0, .14, 0), new THREE.Vector3(0, .25, lean * .12), new THREE.Vector3(0, .31, lean * .32)]);
    putM(M.blackMetal, G(new THREE.TubeGeometry(curve, 20, .0055, 6)), m);
    const tip = curve.getPoint(1), tan = curve.getTangent(1);
    const hm = m.clone().multiply(new THREE.Matrix4().compose(tip, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan), new THREE.Vector3(1, 1, 1)));
    putM(M.plastic, G(new THREE.CylinderGeometry(.011, .009, .06, 12)), hm.clone().multiply(mat4(0, .03, 0)));
    putM(M.ledRed, G(new THREE.CylinderGeometry(.0115, .0115, .006, 12)), hm.clone().multiply(mat4(0, .062, 0)));
    putM(M.foam, G(new THREE.CapsuleGeometry(.017, .04, 4, 10)), hm.clone().multiply(mat4(0, .095, 0)));
  }
  function reporterChair(x, z, ry) {
    const m = mat4(x, 0, z, 0, ry, 0);
    putM(M.fabric, G(new RoundedBoxGeometry(.5, .08, .48, 1, .03)), m.clone().multiply(mat4(0, .46, 0)));
    putM(M.fabric, G(new RoundedBoxGeometry(.48, .44, .06, 1, .025)), m.clone().multiply(mat4(0, .8, -.24, -.12)));
    putM(M.blackMetal, G(new THREE.BoxGeometry(.44, .03, .42)), m.clone().multiply(mat4(0, .41, 0)));
    for (const sx of [-1, 1]) {
      // sled-base side frame (chrome tube)
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(sx * .23, .42, .2), new THREE.Vector3(sx * .24, .02, .24), new THREE.Vector3(sx * .24, .01, -.2), new THREE.Vector3(sx * .23, .42, -.22), new THREE.Vector3(sx * .23, .98, -.3)], false, 'catmullrom', .1);
      putM(M.chrome, G(new THREE.TubeGeometry(c, 12, .011, 5)), m);
    }
  }
  function execChair(x, y, z, ry) {
    const m = mat4(x, y, z, 0, ry, 0);
    putM(M.leather, G(new RoundedBoxGeometry(.56, .1, .52, 2, .04)), m.clone().multiply(mat4(0, .48, 0)));
    putM(M.leather, G(new RoundedBoxGeometry(.54, .66, .09, 2, .04)), m.clone().multiply(mat4(0, .9, -.26, -.1)));
    putM(M.chrome, G(new THREE.CylinderGeometry(.025, .03, .3, 10)), m.clone().multiply(mat4(0, .28, 0)));
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; putM(M.chrome, G(new THREE.BoxGeometry(.04, .025, .3)), m.clone().multiply(mat4(Math.sin(a) * .14, .07, Math.cos(a) * .14, 0, a))); putM(M.rubber, G(new THREE.SphereGeometry(.025, 6, 4)), m.clone().multiply(mat4(Math.sin(a) * .29, .025, Math.cos(a) * .29))); }
    for (const sx of [-1, 1]) putM(M.chrome, G(new THREE.BoxGeometry(.04, .03, .34)), m.clone().multiply(mat4(sx * .3, .68, -.02)));
  }
  function officeChair(x, z, ry) {
    const m = mat4(x, 0, z, 0, ry, 0);
    putM(M.fabric, G(new RoundedBoxGeometry(.5, .09, .48, 2, .035)), m.clone().multiply(mat4(0, .47, 0)));
    putM(M.plastic, G(new RoundedBoxGeometry(.46, .55, .06, 2, .025)), m.clone().multiply(mat4(0, .9, -.24, -.08)));
    putM(M.blackMetal, G(new THREE.CylinderGeometry(.022, .026, .32, 10)), m.clone().multiply(mat4(0, .28, 0)));
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + .3; putM(M.plastic, G(new THREE.BoxGeometry(.035, .03, .28)), m.clone().multiply(mat4(Math.sin(a) * .13, .07, Math.cos(a) * .13, 0, a))); putM(M.rubber, G(new THREE.SphereGeometry(.024, 6, 4)), m.clone().multiply(mat4(Math.sin(a) * .27, .024, Math.cos(a) * .27))); }
  }
  function tripod(x, y, z, h, spread = .38) {
    const top = [x, y + h - .06, z];
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI * 2 + .5, fx = x + Math.sin(a) * spread, fz = z + Math.cos(a) * spread;
      rod(M.blackMetal, top, [x + Math.sin(a) * spread * .55, y + h * .45, z + Math.cos(a) * spread * .55], .016, 8);
      rod(M.steel, [x + Math.sin(a) * spread * .55, y + h * .45, z + Math.cos(a) * spread * .55], [fx, y + .03, fz], .011, 8);
      cyl(M.rubber, .02, .022, .03, fx, y + .015, fz, 6);
      rod(M.blackMetal, [x, y + h * .4, z], [x + Math.sin(a) * spread * .5, y + h * .4 - .02, z + Math.cos(a) * spread * .5], .006, 5);
    }
    cyl(M.blackMetal, .03, .03, h * .5, x, y + h * .7, z, 10);
  }
  function engCam(x, y, z, ry) {
    const m = mat4(x, y, z, 0, ry + Math.PI, 0);
    putM(M.blackMetal, G(new THREE.BoxGeometry(.16, .1, .16)), m.clone().multiply(mat4(0, -.02, 0)));   // fluid head
    putM(M.plastic, G(new RoundedBoxGeometry(.17, .22, .42, 2, .02)), m.clone().multiply(mat4(0, .14, -.02)));
    putM(M.plastic, G(new THREE.CylinderGeometry(.06, .065, .28, 18)), m.clone().multiply(mat4(0, .15, .31, Math.PI / 2)));
    putM(M.lens, G(new THREE.CircleGeometry(.055, 18)), m.clone().multiply(mat4(0, .15, .451)));
    putM(M.plastic, G(new THREE.BoxGeometry(.14, .12, .06)), m.clone().multiply(mat4(0, .15, .48)));
    putM(M.plastic, G(new RoundedBoxGeometry(.07, .07, .14, 2, .01)), m.clone().multiply(mat4(-.12, .22, .02)));  // viewfinder
    putM(M.blackMetal, G(new THREE.BoxGeometry(.03, .05, .26)), m.clone().multiply(mat4(0, .28, .02)));       // handle
    putM(M.plastic, G(new THREE.BoxGeometry(.1, .16, .06)), m.clone().multiply(mat4(0, .12, -.26)));          // battery
    putM(M.foam, G(new THREE.CapsuleGeometry(.018, .12, 4, 8)), m.clone().multiply(mat4(.06, .3, .22, Math.PI / 2)));
    putM(M.ledRed, G(new THREE.BoxGeometry(.02, .01, .01)), m.clone().multiply(mat4(0, .26, .2)));          // tally
    rod(M.blackMetal, [x, y - .02, z], [x + Math.sin(ry) * .5, y - .18, z + Math.cos(ry) * .5], .011, 6);     // pan bar
  }
  function monitor(x, y, z, ry, w, kind) {
    const m = mat4(x, y, z, 0, ry, 0), hgt = w * .5625;
    putM(M.blackMetal, G(new THREE.BoxGeometry(.18, .012, .14)), m);
    putM(M.blackMetal, G(new THREE.BoxGeometry(.03, .2, .02)), m.clone().multiply(mat4(0, .1, -.03)));
    putM(M.plastic, G(new RoundedBoxGeometry(w + .03, hgt + .03, .03, 2, .008)), m.clone().multiply(mat4(0, .2 + hgt / 2, 0)));
    const p = new THREE.Vector3(0, .2 + hgt / 2, .0165).applyMatrix4(m);
    monitorScreens.push({ x: p.x, y: p.y, z: p.z, ry, kind });
  }
  function headset() {
    const hs = new THREE.Group();
    const band = new THREE.Mesh(track(new THREE.TorusGeometry(.095, .009, 6, 20, Math.PI)), M.plastic); band.rotation.y = Math.PI / 2; hs.add(band);
    for (const s of [-1, 1]) { const cup = new THREE.Mesh(track(new THREE.CylinderGeometry(.045, .045, .03, 16)), M.leather); cup.rotation.x = Math.PI / 2; cup.rotation.z = Math.PI / 2; cup.position.set(s * .095, -.01, 0); hs.add(cup); }
    const boom = new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-.1, -.02, 0), new THREE.Vector3(-.09, -.07, .06), new THREE.Vector3(-.04, -.1, .11)]), 10, .004, 5)), M.blackMetal); hs.add(boom);
    const cap = new THREE.Mesh(track(new THREE.SphereGeometry(.013, 10, 8)), M.foam); cap.position.set(-.04, -.1, .11); hs.add(cap);
    hs.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return hs;
  }
  function pickOutfit(female, jacket) {
    return { jacket: jacket ?? JACKETS[Math.floor(rnd() * JACKETS.length)], shirt: SHIRTS[Math.floor(rnd() * SHIRTS.length)], pants: PANTS[Math.floor(rnd() * PANTS.length)],
      skin: SKIN[Math.floor(rnd() * SKIN.length)], hair: (female ? HAIR_F : HAIR_M)[Math.floor(rnd() * 4)], hairColor: HAIRC[Math.floor(rnd() * HAIRC.length)] };
  }
  function seatPerson(root, x, y, z, ry, seatTop = .5) {
    // put the pelvis bone (as posed by the sitting clip) just above the seat cushion, slightly toward the backrest
    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.updateMatrixWorld(true);
    const pel = findBone(root, /^pelvis$/i); const off = pel ? new THREE.Vector3().setFromMatrixPosition(pel.matrixWorld) : new THREE.Vector3(0, .5, 0);
    const back = .07, want = new THREE.Vector3(0, seatTop + .07, -back);         // character-local: -z = toward the backrest
    root.position.set(want.x - off.x, want.y - off.y, want.z - off.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, y, z));
    root.rotation.y = ry; root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); group.add(root);
  }
  function findBone(root, re) { let b = null; root.traverse(o => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; }
  function attachRigid(bone, obj, root, offset) {
    // place obj upright relative to the character root at the bone's bind position, then parent it to the bone
    root.updateMatrixWorld(true);
    const bw = bone.matrixWorld.clone(), want = new THREE.Matrix4().compose(new THREE.Vector3().setFromMatrixPosition(bw).add(offset.clone().applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()))), root.getWorldQuaternion(new THREE.Quaternion()), new THREE.Vector3(1, 1, 1));
    const local = bw.clone().invert().multiply(want); local.decompose(obj.position, obj.quaternion, obj.scale); bone.add(obj);
  }
  async function spawnPerson(kind, o) {
    const C = ctx.characters;
    if (C && typeof C.spawn === 'function') {
      try {
        const r = await C.spawn(kind, o);
        const obj = r && (r.isObject3D ? r : r.object || r.root);
        // fix loop 1 (visual P1-6): characters.spawn people face local -z; seatPerson works in a +z-forward frame
        if (obj) { const h = new THREE.Group(); obj.rotation.y = Math.PI; obj.position.set(0, 0, 0); h.add(obj); return { root: h, inner: obj, mixer: null, external: true }; }
      } catch (e) { console.warn('[media-center] characters.spawn', e); }
    }
    return fallbackPerson(o);
  }
  async function fallbackPerson(o) {
    // Fallback only while characters.js has no spawn(): the shared Quaternius base rig from assets/characters
    // (same files the character animator uses), with a procedural business outfit and hair. No custom rigs.
    const root = await assets.model(o.female ? 'characters/female.glb' : 'characters/male.glb', { shadows: true });
    if (!root) return null;
    const bones = {}; root.traverse(b => { if (b.isBone) bones[b.name] = b; });
    let body = null;
    root.traverse(m => { if (m.isSkinnedMesh && /superhero/i.test((m.material && m.material.name) || m.name)) body = m; });
    if (body) body.material = outfitMaterial(body.material, o.female, o.outfit);
    root.traverse(m => { if (m.isSkinnedMesh && /eyebrow/i.test(m.name)) { m.material = track(m.material.clone()); m.material.color.setHex(o.outfit.hairColor).multiplyScalar(.6); } });
    if (o.outfit.hair) {
      const h = await assets.model('characters/' + o.outfit.hair + '.glb').catch(() => null);
      if (h && body) {
        const list = []; h.traverse(x => { if (x.isSkinnedMesh) list.push(x); });
        list.forEach(s => {
          const sk = new THREE.Skeleton(s.skeleton.bones.map(b => bones[b.name] || b), s.skeleton.boneInverses);
          const bm = s.bindMatrix.clone(); body.parent.add(s); s.bind(sk, bm);
          s.material = track(s.material.clone()); s.material.color.setHex(o.outfit.hairColor); s.castShadow = true;
        });
      }
    }
    const clips = await assets.animations('animations/UAL1_Standard.glb').catch(() => null);
    const clip = clips && (clips.find(c => c.name === o.clip) || clips.find(c => c.name === 'Sitting_Idle_Loop'));
    let mixer = null;
    if (clip) { mixer = new THREE.AnimationMixer(root); const a = mixer.clipAction(clip); a.play(); a.time = rnd() * clip.duration; a.timeScale = .85 + rnd() * .3; mixer.update(0); mixers.push(mixer); }
    return { root, mixer, external: false };
  }
  function outfitMaterial(src, female, of) {
    const m = track(src.clone());
    const Hh = female ? 1.767 : 1.81, Xx = female ? .834 : .929;
    const u = { uJ: { value: new THREE.Color(of.jacket) }, uS: { value: new THREE.Color(of.shirt) }, uP: { value: new THREE.Color(of.pants) }, uSk: { value: new THREE.Color(of.skin) }, uDim: { value: new THREE.Vector2(Hh, Xx) } };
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
          float n = fract(sin(dot(floor(vBP * 700.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          cc *= .94 + .06 * n;
          diffuseColor.rgb = mix(diffuseColor.rgb * uSk, cc, cloth);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .82, cloth);')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n vec3 geoN = normal;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(mix(normal, geoN, cloth * .8));');
    };
    m.customProgramCacheKey = () => 'mc-outfit';
    return m;
  }
}

// small deterministic RNG (seeded from the match counter) so the room dresses the same way every visit
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
