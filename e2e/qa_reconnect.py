"""Reconexão no meio da mão (Playwright): derruba o WebSocket de uma sessão durante a mão,
confere "Reconectando…", a volta ao mesmo assento/mão e a conservação das fichas."""
import json, sys, time, urllib.request, random
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
SUF = str(random.randint(1000, 9999))
def post(path, body):
    r = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    return json.load(urllib.request.urlopen(r))
INIT = """(()=>{const W=window.WebSocket;window.__socks=[];window.WebSocket=function(u,p){const s=p?new W(u,p):new W(u);if(String(u).includes(':3000')||String(u).includes('onrender'))window.__socks.push(s);return s};
window.WebSocket.prototype=W.prototype;['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(k=>window.WebSocket[k]=W[k]);})()"""
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'RC' + SUF})['room']
names = ['Ana' + SUF, 'Bia' + SUF]
for n in names:
    post('/register', {'username': n, 'password': 'senha12345'})
    u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == n][0]
    post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
tok = {n: post('/login', {'username': n, 'password': 'senha12345'})['token'] for n in names}
post('/admin/official-save', {'token': adm, 'roomId': room['id'], 'name': 'Mesa RC ' + SUF, 'mode': 'tournament', 'startingChips': 1000, 'smallBlind': 10, 'bigBlind': 20})
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(); pgs = []
    for n in names:
        c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        pg = c.new_page(); pg.add_init_script(INIT); pg.on('pageerror', lambda e: print('ERRO JS', e))
        pg.goto(FRONT); pg.wait_for_timeout(600)
        pg.fill('input[placeholder="Nome de usuário"]', n); pg.fill('input[type=password]', 'senha12345')
        pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
        pg.get_by_text('Mesa RC ' + SUF).first.click(); pg.wait_for_timeout(1000)
        pg.get_by_role('button', name='Sentar').click(); pg.wait_for_timeout(400)
        pgs.append(pg)
    for pg in pgs: pg.get_by_role('button', name='Pronto', exact=True).click(); pg.wait_for_timeout(300)
    a = pgs[0]
    for _ in range(40):
        if any(pg.locator('.action-bar').count() for pg in pgs): break
        a.wait_for_timeout(300)
    hole_before = a.locator('.seat--compact').count()
    a.evaluate("window.__socks.forEach(s=>s.close())")
    seen = False
    for _ in range(30):
        if a.get_by_text('Reconectando').count(): seen = True; break
        a.wait_for_timeout(100)
    res['mostrou_reconectando'] = seen
    ok = False
    for _ in range(80):
        if not a.get_by_text('Reconectando').count() and a.locator('.seat--compact').count() >= 2: ok = True; break
        a.wait_for_timeout(250)
    res['voltou_a_mesa'] = ok
    res['url_ainda_na_mesa'] = '/game/' in a.url
    res['assentos_depois'] = a.locator('.seat--compact').count()
    # recarregar a página (F5 / Safari recarregando a aba) no meio da mão
    a.reload(); a.wait_for_timeout(500)
    ok2 = False
    for _ in range(80):
        if '/game/' in a.url and a.locator('.seat--compact').count() >= 2: ok2 = True; break
        a.wait_for_timeout(250)
    res['recarregar_pagina_volta_a_mesa'] = ok2
    res['url_apos_recarregar'] = a.url.split('/')[-2] if '/game/' in a.url else a.url
    # terminar a mão e conferir fichas
    t0 = time.time()
    while time.time() - t0 < 60:
        for pg in pgs:
            for sel in ('.action-btn--call', '.action-btn--check'):
                btn = pg.locator(sel)
                if btn.count() and btn.first.is_visible(): btn.first.click(); pg.wait_for_timeout(200); break
        a.wait_for_timeout(300)
        if time.time() - t0 > 25: break
    a.screenshot(path='/tmp/rc_a.png')
    b.close()
tot = sum(post('/me', {'token': tok[n]})['chips'] for n in names)
res['fichas_total'] = tot
print(json.dumps(res, ensure_ascii=False, indent=2))
