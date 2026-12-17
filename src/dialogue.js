// Dialogue panel (build 4): name + role, a line picked by club state, up to 3 replies.
// Keys 1/2/3 choose, Esc leaves; buttons work with mouse and touch. Purely conversational: replies trigger cosmetic
// reactions and may open an EXISTING panel (host decides via onAction). No economy effects.
let el = null, cur = null, timer = 0;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = n => { const a = Math.abs(n), s = n < 0 ? '-$' : '$'; return a >= 1e6 ? s + (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? s + Math.round(a / 1e3) + 'K' : s + Math.round(a); };

/** club variables for line templates, from the read-only state snapshot S */
export function clubVars(S) {
  if (!S) return {};
  const r = S.rec || [0, 0, 0], L = S.last;
  return { club: S.name, cash: money(S.cash), fans: Math.round(S.hype), record: `W${r[0]} D${r[1]} L${r[2]}`, match: S.match, season: S.season, next: (S.match | 0) + 1,
    ticket: '$' + S.ticket, food: '$' + S.food, last: L ? `${L.gf}-${L.ga} against ${L.opp}` : 'no result yet',
    _topic: { win: L && L.gf > L.ga, draw: L && L.gf === L.ga, loss: L && L.gf < L.ga, first: !S.match, rich: S.cash >= (S.start || 12e6), broke: S.cash < (S.start || 12e6) * .5, happy: S.hype >= 60, unhappy: S.hype < 45 } };
}
function pickLine(entry, v) {
  const L = entry.lines || {}, T = v._topic || {}, pool = [];
  for (const k of Object.keys(L)) if ((k === 'any' || T[k]) && L[k].length) pool.push(...L[k].map(x => ({ x, w: k === 'any' ? 1 : 2 })));
  if (!pool.length) return 'Hello.';
  const tot = pool.reduce((a, p) => a + p.w, 0); let r = Math.random() * tot; let s = pool[0].x; for (const p of pool) { r -= p.w; if (r <= 0) { s = p.x; break; } }
  return s.replace(/\{(\w+)\}/g, (m, k) => v[k] !== undefined ? v[k] : m);
}
function ensure() {
  if (el) return el;
  const st = document.createElement('style');
  st.textContent = `#npcDlg{position:fixed;left:50%;bottom:92px;transform:translateX(-50%) translateY(12px);width:min(560px,92vw);background:rgba(14,18,28,.94);color:#f4f4f0;border:1px solid rgba(23,195,178,.55);border-radius:14px;padding:14px 16px 12px;font:15px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45);z-index:60;opacity:0;pointer-events:none;transition:opacity .18s,transform .18s}
#npcDlg.on{opacity:1;pointer-events:auto;transform:translateX(-50%) translateY(0)}
#npcDlg .nm{font-weight:700;font-size:16px}#npcDlg .rl{color:#17C3B2;font-size:12px;letter-spacing:.06em;text-transform:uppercase;margin-left:8px}
#npcDlg .tx{margin:8px 0 10px;min-height:2.6em}#npcDlg .ch{display:flex;flex-wrap:wrap;gap:8px}
#npcDlg button{flex:1 1 150px;background:#1B2540;color:#f4f4f0;border:1px solid rgba(255,255,255,.14);border-radius:9px;padding:9px 10px;font:inherit;font-size:14px;cursor:pointer;text-align:left;touch-action:manipulation}
#npcDlg button:hover,#npcDlg button:focus{border-color:#17C3B2;outline:none}#npcDlg kbd{display:inline-block;min-width:18px;text-align:center;background:#FFC857;color:#14181f;border-radius:4px;font-weight:700;font-size:12px;margin-right:7px;padding:0 4px}
#npcDlg .x{position:absolute;right:10px;top:8px;background:none;border:0;color:#9aa3b2;flex:none;padding:2px 6px;font-size:13px}
@media (prefers-reduced-motion:reduce){#npcDlg{transition:none}}`;
  document.head.appendChild(st);
  el = document.createElement('div'); el.id = 'npcDlg'; el.setAttribute('role', 'dialog'); document.body.appendChild(el);
  addEventListener('keydown', e => {
    if (!cur) return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    const m = /^(Digit|Numpad)([1-3])$/.exec(e.code); if (m) { e.preventDefault(); e.stopImmediatePropagation(); choose(+m[2] - 1); }
  }, true);
  return el;
}
export const isOpen = () => !!cur;
/** open({entry, vars, onReact(reaction), onAction(action), onClose()}) */
export function open(o) {
  ensure(); if (cur) close(true);
  cur = o; clearTimeout(timer);
  const e = o.entry, ch = (e.choices || []).slice(0, 3);
  el.innerHTML = `<button class="x" aria-label="Leave">Esc</button><div><span class="nm">${esc(e.name || e.role)}</span>${e.name ? `<span class="rl">${esc(e.role)}</span>` : ''}</div>
<div class="tx">${esc(pickLine(e, o.vars || {}))}</div><div class="ch">${ch.map((c, i) => `<button data-i="${i}"><kbd>${i + 1}</kbd>${esc(c.label)}</button>`).join('')}</div>`;
  el.querySelector('.x').onclick = () => close();
  el.querySelectorAll('.ch button').forEach(b => { b.onclick = ev => { ev.stopPropagation(); choose(+b.dataset.i); }; });
  el.classList.add('on');
}
export function choose(i) {
  if (!cur || cur.done) return; const c = (cur.entry.choices || [])[i]; if (!c) return;
  const o = cur; o.done = true;
  try { o.onReact && o.onReact(c.reaction || 'nod', c); } catch (e) { console.warn('[dialogue] react', e); }
  if (c.reaction === 'leave' && !c.reply) { close(); return; }
  el.querySelector('.tx').textContent = c.reply || '…'; el.querySelector('.ch').innerHTML = '';
  timer = setTimeout(() => { if (cur === o) { close(); if (c.action) try { o.onAction && o.onAction(c.action); } catch (e) { console.warn('[dialogue] action', e); } } }, c.action ? 900 : 1700);
}
export function close(silent) {
  if (!cur) return; const o = cur; cur = null; clearTimeout(timer); if (el) el.classList.remove('on');
  if (!silent) try { o.onClose && o.onClose(); } catch (e) { /* ignore */ }
}
/** host calls each frame: closes when the owner walks away from the person */
export function tick(pos) { if (cur && cur.anchor) { const a = cur.anchor(); if (!a || Math.hypot(a.x - pos.x, a.z - pos.z) > 3.6) close(); } }
