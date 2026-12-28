# Integration smoke test for owner-mode (Phase 5). Serves the folder in-process on 127.0.0.1 for the test only.
import json, os, sys, threading, time, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT = '/Users/Apple/Desktop/Claude_Projects/owner-mode'
OUT = os.path.join(ROOT, 'shots/integrate')
os.makedirs(OUT, exist_ok=True)
MODE = sys.argv[1] if len(sys.argv) > 1 else 'all'

class Q(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

errors, warns, results = [], [], {}
def log(k, v): results[k] = v; print(k, json.dumps(v) if not isinstance(v, str) else v, flush=True)

FPS_JS = """async (sec)=>{return await new Promise(r=>{let n=0,t0=performance.now(),last=t0,worst=0;
 function f(now){n++;worst=Math.max(worst,now-last);last=now;if(now-t0<sec*1000)requestAnimationFrame(f);else{const i=__game.engine.info();r({fps:+(n*1000/(now-t0)).toFixed(1),worstMs:+worst.toFixed(1),calls:i.calls,tris:i.tris,pr:i.pixelRatio})}}requestAnimationFrame(f)})}"""

def shot(page, name):
    p = os.path.join(OUT, name + '.png'); page.screenshot(path=p); return p

with sync_playwright() as pw:
    b = pw.chromium.launch(headless=True, args=['--use-angle=metal', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'])
    page = b.new_page(viewport={'width': 1440, 'height': 900})
    page.on('console', lambda m: (errors if m.type == 'error' else warns if m.type == 'warning' else []).append(m.text[:300]))
    page.on('pageerror', lambda e: errors.append('PAGEERROR ' + str(e)[:300]))
    page.on('requestfailed', lambda r: errors.append('REQFAIL ' + r.url[-80:] + ' ' + (r.failure or '')))
    t0 = time.time()
    page.goto(f'http://127.0.0.1:{PORT}/index.html?q=high')
    page.wait_for_function('window.__ready===true', timeout=90000)
    log('boot_s', round(time.time() - t0, 1))
    mods = page.evaluate('Object.keys(__game.modules)')
    log('modules', mods)
    page.fill('#nm', 'Harbour Test FC'); page.click('#bStart')
    page.wait_for_timeout(5500)
    page.keyboard.press('Escape')
    shot(page, '01_boot_golden')

    # fps per tier, walking (hold W) then still
    fps = {}
    for tier in ['low', 'medium', 'high', 'cinematic']:
        page.evaluate(f"window.QUALITY='{tier}'"); page.wait_for_timeout(2500)
        page.keyboard.down('KeyW'); w = page.evaluate(FPS_JS, 5); page.keyboard.up('KeyW')
        fps[tier] = {'walk': w}
        shot(page, f'02_walk_{tier}')
    log('fps_walk', fps)
    page.evaluate("window.QUALITY='high'"); page.wait_for_timeout(1500)
    page.evaluate("__game.refs.player.position.set(0,0,62)")
    page.wait_for_timeout(1500)
    page.click('#bCam'); page.wait_for_timeout(3000)
    log('fps_drone_high', page.evaluate(FPS_JS, 5)); shot(page, '03_drone_high'); page.click('#bCam'); page.wait_for_timeout(1500)

    # phone + job
    page.keyboard.press('KeyP'); page.wait_for_timeout(600)
    ph = page.evaluate("!!document.querySelector('#phone.on')"); shot(page, '04_phone')
    acc = page.evaluate("(()=>{const b=document.querySelector('#phone [data-j]');if(!b)return false;b.click();return true})()")
    page.wait_for_timeout(1200); log('phone_open_and_job', {'phone': ph, 'jobAccepted': acc}); shot(page, '05_job_started')

    # interiors via E at each door
    doors = page.evaluate("(()=>{const o=[];__game.scene.traverse(x=>{if(x.userData.door)o.push({id:x.userData.door})});return o})()")
    DOORS = {'owner-office': (-14, 53), 'media-center': (29, 49), 'suites': (72, 9), 'locker-room': (5, 46)}  # locker room last: the walk-out starts from inside it
    inter = {}
    for did, (x, z) in DOORS.items():
        page.evaluate("document.querySelectorAll('.modal.on').forEach(m=>{if(m.id!=='intro')m.classList.remove('on')})")
        page.evaluate(f"__game.refs.player.position.set({x},0,{z})"); page.wait_for_timeout(400)
        page.keyboard.press('KeyE')
        try: page.wait_for_function(f"__game.interiors.active&&__game.interiors.active.id==='{did}'&&!__game.interiors.busy()", timeout=30000)
        except Exception as e: inter[did] = {'entered': False}; continue
        page.wait_for_timeout(2500)
        r = {'entered': True, 'fps': page.evaluate(FPS_JS, 4)}
        shot(page, f'10_{did}_spawn')
        trig = page.evaluate("__game.interiors.active.triggers.map(t=>({id:t.id,x:t.x,z:t.z,panel:t.panel||null,use:!!t.onUse}))")
        r['triggers'] = [t['id'] for t in trig]
        # use the panel triggers (not match starters) and check the panel opens
        used = {}
        for t in trig:
            if t['id'].startswith(('window', 'balcony-', 'tactics', 'tunnel', 'locked-')) and not t['panel']: continue
            if t['id'] in ('tactics', 'tunnel', 'tunnel-door', 'tunnel-mouth', 'window'): continue
            if t['id'].startswith('balcony-') or t['id'].startswith('counter-') and t['id'] != 'counter-1': continue
            if t['id'].startswith('locked-') and used: continue
            page.evaluate(f"__game.refs.player.position.x={t['x']};__game.refs.player.position.z={t['z']}"); page.wait_for_timeout(500)
            page.keyboard.press('KeyE'); page.wait_for_timeout(1200)
            used[t['id']] = page.evaluate("(()=>{const m=document.querySelector('.modal.on:not(#intro)');return m?m.id+':'+(m.querySelector('.tag')||m).textContent.trim().slice(0,40):null})()")
            shot(page, f'11_{did}_{t["id"]}')
            page.evaluate("document.querySelectorAll('.modal.on').forEach(m=>{if(m.id!=='intro')m.classList.remove('on')})"); page.wait_for_timeout(300)
        r['used'] = used
        cams = page.evaluate("Object.keys(__game.interiors.active.cameras||{})")
        r['cameras'] = cams
        inter[did] = r
        if did == 'locker-room':
            continue  # leave via the walk-out below
        page.evaluate("__game.interiors.exit()")
        page.wait_for_function("!__game.interiors.active&&!__game.interiors.busy()", timeout=15000)
        page.wait_for_timeout(500)
    log('interiors', inter)

    # locker room -> tunnel walk-out -> full match at High
    if not page.evaluate("__game.interiors.active&&__game.interiors.active.id==='locker-room'"):
        page.evaluate("__game.refs.player.position.set(5,0,46)"); page.keyboard.press('KeyE')
        page.wait_for_function("__game.interiors.active&&__game.interiors.active.id==='locker-room'&&!__game.interiors.busy()", timeout=30000)
    from_seen = page.evaluate("window.__kick=null;__game.bus.on('kickoff',d=>window.__kick=d);true")
    t = page.evaluate("__game.interiors.active.triggers.find(t=>/tactic/.test(t.id))||__game.interiors.active.triggers.find(t=>/tunnel/.test(t.id))")
    page.evaluate(f"__game.refs.player.position.x={t['x']};__game.refs.player.position.z={t['z']}"); page.wait_for_timeout(500)
    page.keyboard.press('KeyE'); page.wait_for_timeout(1800); shot(page, '20_walkout_mid')
    page.wait_for_function("!!__game.live", timeout=30000)
    log('kickoff', page.evaluate("window.__kick&&{from:window.__kick.from,opp:window.__kick.opp}"))
    page.wait_for_timeout(1500); shot(page, '21_kickoff_opener')
    page.wait_for_timeout(3000)
    log('fps_match_high', page.evaluate(FPS_JS, 8)); shot(page, '22_match_live')
    goals = page.evaluate("window.__goals=[];__game.bus.on('goal',d=>__goals.push(d));true")
    page.wait_for_function("!__game.live", timeout=120000)
    page.wait_for_timeout(1000)
    rep = page.evaluate("(()=>{const r=document.querySelector('#report.on');return r?r.innerText.slice(0,200):null})()")
    log('match_report', rep); shot(page, '23_report')
    page.evaluate("document.querySelector('#rbody [data-close]').click()"); page.wait_for_timeout(800)

    # media center after the match: press-conference screen
    page.evaluate("__game.refs.player.position.set(29,0,49)"); page.wait_for_timeout(300); page.keyboard.press('KeyE')
    page.wait_for_function("__game.interiors.active&&__game.interiors.active.id==='media-center'&&!__game.interiors.busy()", timeout=30000)
    page.wait_for_timeout(2500)
    t = page.evaluate("__game.interiors.active.triggers.find(t=>t.id==='podium')")
    page.evaluate(f"__game.refs.player.position.x={t['x']};__game.refs.player.position.z={t['z']}"); page.wait_for_timeout(500)
    page.keyboard.press('KeyE'); page.wait_for_timeout(1500)
    log('press_panel', page.evaluate("(()=>{const m=document.querySelector('.modal.on:not(#intro)');return m?m.id+' | '+m.innerText.replace(/\\s+/g,' ').slice(0,160):null})()"))
    shot(page, '30_press_report')
    page.evaluate("document.querySelectorAll('.modal.on').forEach(m=>{if(m.id!=='intro')m.classList.remove('on')})"); page.wait_for_timeout(2500)
    shot(page, '31_press_room_after_match')
    page.evaluate("__game.interiors.exit()"); page.wait_for_function("!__game.interiors.active&&!__game.interiors.busy()", timeout=15000)

    # suites balcony -> match from the suite (kickoff.from = suites), skip to the end
    page.evaluate("__game.refs.player.position.set(72,0,9)"); page.keyboard.press('KeyE')
    page.wait_for_function("__game.interiors.active&&__game.interiors.active.id==='suites'&&!__game.interiors.busy()", timeout=30000)
    t = page.evaluate("__game.interiors.active.triggers.find(t=>/^balcony-/.test(t.id))")
    if t:
        page.evaluate(f"__game.refs.player.position.x={t['x']};__game.refs.player.position.z={t['z']}"); page.wait_for_timeout(500)
        page.keyboard.press('KeyE'); page.wait_for_function("!!__game.live", timeout=30000); page.wait_for_timeout(2500)
        log('suites_kickoff', page.evaluate("window.__kick&&window.__kick.from")); shot(page, '40_suite_balcony_kickoff')
        page.evaluate("__game.skipLive()"); page.wait_for_function("!__game.live", timeout=30000); page.wait_for_timeout(600)
        page.evaluate("document.querySelector('#rbody [data-close]').click()"); page.wait_for_timeout(500)

    # owner office window -> kickoff from office
    page.evaluate("__game.refs.player.position.set(-14,0,53)"); page.keyboard.press('KeyE')
    page.wait_for_function("__game.interiors.active&&__game.interiors.active.id==='owner-office'&&!__game.interiors.busy()", timeout=30000)
    t = page.evaluate("__game.interiors.active.triggers.find(t=>t.id==='window')")
    page.evaluate(f"__game.refs.player.position.x={t['x']};__game.refs.player.position.z={t['z']}"); page.wait_for_timeout(500)
    page.keyboard.press('KeyE'); page.wait_for_function("!!__game.live", timeout=30000); page.wait_for_timeout(2500)
    log('office_kickoff', page.evaluate("window.__kick&&window.__kick.from")); shot(page, '41_office_window_kickoff')
    page.evaluate("__game.skipLive()"); page.wait_for_function("!__game.live", timeout=30000); page.wait_for_timeout(600)
    page.evaluate("document.querySelector('#rbody [data-close]').click()"); page.wait_for_timeout(500)

    # season end (test profile only): jump to the last match, play it, then N for the season review
    page.evaluate("__game.S.match=19")
    page.keyboard.press('KeyN'); page.wait_for_function("!!__game.live", timeout=15000); page.wait_for_timeout(800)
    page.evaluate("__game.skipLive()"); page.wait_for_function("!__game.live", timeout=30000); page.wait_for_timeout(600)
    page.evaluate("document.querySelector('#rbody [data-close]').click()"); page.wait_for_timeout(500)
    page.keyboard.press('KeyN'); page.wait_for_timeout(800)
    log('season_end', page.evaluate("(()=>{const r=document.querySelector('#report.on');return r?r.innerText.replace(/\\s+/g,' ').slice(0,160):null})()"))
    shot(page, '50_season_review')
    page.evaluate("document.querySelector('#bNext').click()"); page.wait_for_timeout(500)

    # night bookmarks for the record
    page.evaluate("__game.setNight(true)"); page.wait_for_timeout(4000); page.click('#bCam'); page.wait_for_timeout(3000)
    log('fps_drone_night_high', page.evaluate(FPS_JS, 5)); shot(page, '60_drone_night')
    page.click('#bCam'); page.evaluate("__game.setNight(false)"); page.wait_for_timeout(1000)

    log('console_errors', errors)
    log('console_warnings', warns[:40])
    json.dump(results, open(os.path.join(OUT, 'smoke_results.json'), 'w'), indent=1)
    b.close()
srv.shutdown()
