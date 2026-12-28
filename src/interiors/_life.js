// Build 4: people who live in the interiors. They walk their own routes inside the room bounds (avoiding the room
// colliders), idle, check phones and chat in pairs. When the owner comes close they look at him. Press E to talk:
// the person stops, faces him and answers with a gesture. Office staff also open the existing panels (finance, season).
// Visual and behavioural only: no economy, no new UI (the existing E prompt shows "Talk to ...").
import { inRoom } from '../npc-roster.js';
import * as Dlg from '../dialogue.js';
const TALK_R = 2.2, LOOK_R = 3.2;
const ang = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];

export function attach(room, id, ctx) {
  const list = inRoom(id); const C = ctx.characters;
  if (!list.length || !C || typeof C.spawn !== 'function' || !room.group) return null;
  const tier = (ctx.quality && ctx.quality()) || 'high', cap = tier === 'low' ? 1 : tier === 'medium' ? Math.min(3, list.length) : list.length;
  const G = room.group, o = G.position, B = room.bounds || [], COL = room.colliders || [];
  // interiors pass 2026-12-28: rooms can keep people out of fixed-camera sight lines (room.lifeAvoid: [{minX,maxX,minZ,maxZ}], world)
  const AV = room.lifeAvoid || [];
  const free = (x, z, r) => (!B.length || B.some(b => x - r >= b.minX && x + r <= b.maxX && z - r >= b.minZ && z + r <= b.maxZ)) && !COL.some(c => Math.abs(x - c.x) < c.hw + r && Math.abs(z - c.z) < c.hd + r)
    && !AV.some(a => x + r > a.minX && x - r < a.maxX && z + r > a.minZ && z - r < a.maxZ);
  const clear = (x0, z0, x1, z1) => { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .3); for (let i = 1; i <= n; i++) if (!free(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, .38)) return false; return true; };
  const sp = room.spawn || { x: o.x, z: o.z }, fy = (sp.y ?? o.y) - o.y;
  const spot = (from, tries = 40) => { for (let k = 0; k < tries; k++) { const b = pick(B.length ? B : [{ minX: o.x - 3, maxX: o.x + 3, minZ: o.z - 3, maxZ: o.z + 3 }]); const x = rnd(b.minX, b.maxX), z = rnd(b.minZ, b.maxZ);
    if (!free(x, z, .55) || Math.hypot(x - sp.x, z - sp.z) < 1.6) continue; if (from && !clear(from.x, from.z, x, z)) continue; return { x, z }; } return null; };
  const spotNear = (from, h, rad) => { for (let k = 0; k < 30; k++) { const q = spot(from, 1); if (q && Math.hypot(q.x - h.x, q.z - h.z) < rad) return q; } return null; };
  const P = [];
  list.slice(0, cap).forEach((r, i) => {
    const s = spot(null); if (!s) return;
    let g = null; try { g = C.spawn(r.avatar || 'pedestrian', { seed: 4100 + i * 31 + id.length * 7, female: r.female, outfit: r.outfit, number: r.number, pose: 'idle' }); } catch (e) { g = null; }
    if (!g) return; if (g.parent) g.parent.remove(g); g.name = 'life-' + id + '-' + i; G.add(g);
    P.push({ r, g, home: s, x: s.x, z: s.z, h: Math.random() * 6.28, v: 0, wp: null, wait: rnd(.5, 3), talkT: 0, gestT: 0, lookT: 0, pose: '' });
  });
  const play = (p, n, d) => { const rig = p.g.userData.rig; if (rig && rig.T && rig.T.clips[n]) rig.play(n, d, .15); };
  const pose = (p, n) => { if (n === 'phone') { if (p.gestT <= 0) { play(p, 'phone', 3); p.gestT = 2.9; } n = 'Idle_Loop'; } if (p.pose !== n) { p.pose = n; try { p.g.userData.setPose(n); } catch (e) { /* ignore */ } } };
  const near = pl => { let b = null, bd = TALK_R; for (const p of P) { const d = Math.hypot(p.x - pl.x, p.z - pl.z); if (d < bd) { bd = d; b = p; } } return b; };
  let lastPl = null, plSpd = 0;
  return {
    people: P,
    prompt(ob) { const p = near(ob.position); return p ? `<kbd>E</kbd>Talk to ${p.r.name || p.r.role}` : ''; },
    interact(ob) {
      const p = near(ob.position); if (!p) return false;
      p.talkT = 1e9; p.wp = null; p.v = 0; p.h = Math.atan2(ob.position.x - p.x, ob.position.z - p.z); play(p, 'nod', 1.2);
      let S0 = null; try { S0 = ctx.state && ctx.state(); } catch (e) { S0 = null; }
      Dlg.open({ entry: p.r, vars: Dlg.clubVars(S0), anchor: () => p,
        onReact: rc => { if (rc === 'leave') { p.talkT = 0; p.wait = 0; p.wp = spot(p); return; } play(p, rc === 'serve' ? 'Interact' : rc, rc === 'selfie' ? 2.4 : 1.5); },
        onAction: a => { if (a && a.panel && ctx.openPanel) ctx.openPanel(a.panel); },
        onClose: () => { if (p.talkT > 0) p.talkT = .8; } });
      try { ctx.bus && ctx.bus.emit('npcTalk', { room: id, id: p.r.id }); } catch (e) { /* ignore */ }
      return true;
    },
    update(dt, pl) {
      if (lastPl) plSpd = Math.hypot(pl.x - lastPl[0], pl.z - lastPl[1]) / Math.max(dt, 1e-3); lastPl = [pl.x, pl.z];
      for (const p of P) {
        p.gestT -= dt; const dpl = Math.hypot(pl.x - p.x, pl.z - p.z), toPl = Math.atan2(pl.x - p.x, pl.z - p.z);
        if (p.talkT > 0) { p.talkT -= dt; p.v = 0; p.h += ang(toPl, p.h) * Math.min(1, dt * 6); pose(p, 'Idle_Talking_Loop'); }
        else if (p.wait > 0) {
          p.wait -= dt; p.v = Math.max(0, p.v - dt * 4);
          if (dpl < LOOK_R && plSpd < .6) { p.h += ang(toPl, p.h) * Math.min(1, dt * 3); if (p.lookT <= 0 && Math.random() < dt * .6) { p.lookT = 8; play(p, Math.random() < .5 ? 'nod' : 'wave', 1.4); } }
          else { const mate = P.find(q => q !== p && q.wait > 0 && Math.hypot(q.x - p.x, q.z - p.z) < 2.6); if (mate) { p.h += ang(Math.atan2(mate.x - p.x, mate.z - p.z), p.h) * Math.min(1, dt * 2); pose(p, 'Idle_Talking_Loop'); } else pose(p, p.idle || 'Idle_Loop'); }
          if (p.wait <= 0) p.wp = p.r.routine === 'desk' ? spotNear(p, p.home, 2.6) : spot(p); if (p.wait <= 0 && !p.wp) p.wait = rnd(3, 7);
        } else if (p.wp) {
          const dx = p.wp.x - p.x, dz = p.wp.z - p.z, d = Math.hypot(dx, dz);
          if (d < .3) { p.wp = null; p.wait = rnd(3, 8); p.idle = pick(p.r.idle || ['Idle_Loop']); }
          else {
            let want = Math.atan2(dx, dz); const plAhead = dpl < 1.6 && Math.abs(ang(toPl, want)) < .9; if (plAhead) want += ang(toPl, want) > 0 ? -1.2 : 1.2;   // give way to the owner
            p.h += ang(want, p.h) * Math.min(1, dt * 5); p.v += ((plAhead ? .6 : 1.5) - p.v) * Math.min(1, dt * 3);
            const nx = p.x + Math.sin(p.h) * p.v * dt, nz = p.z + Math.cos(p.h) * p.v * dt;
            if (free(nx, nz, .35) && Math.hypot(nx - pl.x, nz - pl.z) > .7) { p.x = nx; p.z = nz; } else { p.wp = null; p.wait = rnd(.4, 1.2); }
            pose(p, 'Idle_Loop');
          }
        } else { p.wait = rnd(1, 4); p.idle = pick(p.r.idle || ['Idle_Loop']); }
        if (p.lookT > 0) p.lookT -= dt;
        p.g.position.set(p.x - o.x, fy, p.z - o.z); p.g.rotation.y = p.h + Math.PI; try { p.g.userData.setSpeed(p.v); } catch (e) { /* ignore */ }
      }
    },
    dispose() { Dlg.close(true); for (const p of P) { try { C.release ? C.release(p.g) : null; } catch (e) { /* ignore */ } if (p.g.parent) p.g.parent.remove(p.g); } P.length = 0; },
  };
}
