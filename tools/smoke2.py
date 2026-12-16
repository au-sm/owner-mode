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

    page.evaluate("""(()=>{const e=__game.engine,c=__game.cam;e.onBeforeRender(()=>{const p=window.__pose;if(!p)return;c.position.fromArray(p.pos);c.lookAt(new __game.THREE.Vector3(...p.look));if(p.fov&&c.fov!==p.fov){c.fov=p.fov;c.updateProjectionMatrix()}})})()""")
    DOORS = {'owner-office': (-14, 53), 'suites': (72, 9), 'media-center': (29, 49), 'locker-room': (5, 46)}
    VIEWS = {'owner-office': ['window', 'desk', 'lounge', 'trophies'], 'suites': ['balcony-wide', 'balcony'], 'media-center': ['press-wide', 'podium-close', 'booth'], 'locker-room': ['lockers-wide', 'tactics', 'tunnel']}
    out = {}
    for did, (x, z) in DOORS.items():
        page.evaluate(f"__game.refs.player.position.set({x},0,{z})"); page.wait_for_timeout(400); page.keyboard.press('KeyE')
        page.wait_for_function(f"__game.interiors.active&&__game.interiors.active.id==='{did}'&&!__game.interiors.busy()", timeout=30000)
        page.wait_for_timeout(3000)
        r = {'cams': page.evaluate("Object.keys(__game.interiors.active.cameras)")}
        for v in VIEWS[did]:
            ok = page.evaluate(f"(()=>{{const c=__game.interiors.active.cameras['{v}'];if(!c)return false;window.__pose=c;return true}})()")
            if not ok: continue
            page.wait_for_timeout(1500); shot(page, f'12_{did}_{v}')
            r[v] = page.evaluate(FPS_JS, 2)
        page.evaluate("window.__pose=null; const c=__game.cam; c.fov=53.13; c.updateProjectionMatrix()")
        if did == 'suites':
            t = page.evaluate("__game.interiors.active.triggers.find(t=>/^(counter|locked)-/.test(t.id))")
            page.evaluate(f"__game.refs.player.position.x={t['x']};__game.refs.player.position.z={t['z']}"); page.wait_for_timeout(500)
            page.keyboard.press('KeyE'); page.wait_for_timeout(1200)
            r['counter'] = [t['id'], page.evaluate("(()=>{const m=document.querySelector('.modal.on:not(#intro)');return m?m.innerText.replace(/\\s+/g,' ').slice(0,90):null})()")]
            shot(page, '13_suites_vip_panel')
            page.evaluate("document.querySelectorAll('.modal.on').forEach(m=>{if(m.id!=='intro')m.classList.remove('on')})")
        page.evaluate("__game.interiors.exit()"); page.wait_for_function("!__game.interiors.active&&!__game.interiors.busy()", timeout=15000); page.wait_for_timeout(500)
        out[did] = r
    log('rooms', out)
    for tier in ['low','medium','high']:
        page.evaluate(f"window.QUALITY='{tier}'"); page.wait_for_timeout(2000)
        page.evaluate("__game.refs.player.position.set(-14,0,53)"); page.keyboard.press('KeyE')
        page.wait_for_function("__game.interiors.active&&!__game.interiors.busy()", timeout=30000); page.wait_for_timeout(2500)
        log('office_'+tier, page.evaluate(FPS_JS, 4)); shot(page, f'14_office_{tier}')
        page.evaluate("__game.interiors.exit()"); page.wait_for_function("!__game.interiors.active&&!__game.interiors.busy()", timeout=15000)
    page.evaluate("window.QUALITY='high'")
    log('console_errors', errors)
    log('console_warnings', warns[:40])
    json.dump(results, open(os.path.join(OUT, 'smoke_results.json'), 'w'), indent=1)
    b.close()
srv.shutdown()
