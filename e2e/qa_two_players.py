"""Partida completa entre duas sessões independentes (Playwright). Uso:
   python e2e/qa_two_players.py [http://localhost:5173] [http://localhost:3000]
Requer backend (DB de teste, ADMIN_USERNAME=Dono ADMIN_PASSWORD=senhaAdmin1) e frontend em modo dev."""
import json, sys, time, urllib.request, random
from playwright.sync_api import sync_playwright

FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
SUF = str(random.randint(1000, 9999))

def post(path, body):
    r = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    return json.load(urllib.request.urlopen(r))

INIT = """(()=>{const L=window.__ws={msgs:[],opens:0,closes:[],urls:[]};const W=window.WebSocket;
window.WebSocket=function(u,p){const s=p?new W(u,p):new W(u);L.opens++;L.urls.push([Date.now(),location.pathname]);
 s.addEventListener('message',e=>{try{const m=JSON.parse(e.data);const rec={t:Date.now(),type:m.type};
  if(m.type==='gameState'){const st=m.state;rec.hand=st.handInProgress;rec.cur=st.currentPlayerId;rec.round=st.currentRound;rec.pot=st.pot;
   rec.holes=st.players.map(p=>({id:p.id,name:p.name,revealed:!!p.revealed,cards:(p.holeCards||[]).map(c=>c.rank)}));rec.chips=st.players.map(p=>p.chips);}
  L.msgs.push(rec)}catch(_){}});
 s.addEventListener('close',e=>L.closes.push({t:Date.now(),code:e.code}));return s};
window.WebSocket.prototype=W.prototype;['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(k=>window.WebSocket[k]=W[k]);})()"""

adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'QA' + SUF})['room']
names = ['Ana' + SUF, 'Bia' + SUF]
for n in names:
    post('/register', {'username': n, 'password': 'senha12345', 'avatar': 'mulher' if n.startswith('Ana') else 'homem'})
    u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == n][0]
    post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
tok = {n: post('/login', {'username': n, 'password': 'senha12345'})['token'] for n in names}
bal0 = {n: post('/me', {'token': tok[n]})['chips'] for n in names}
post('/admin/official-save', {'token': adm, 'roomId': room['id'], 'name': 'Mesa QA ' + SUF, 'mode': 'tournament', 'startingChips': 1000, 'smallBlind': 10, 'bigBlind': 20})

results = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    pages = {}
    for n in names:
        c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        pg = c.new_page(); pg.add_init_script(INIT)
        pg.errors = []; pg.on('pageerror', lambda e, pg=pg: pg.errors.append(str(e)))
        pg.goto(FRONT); pg.wait_for_timeout(600)
        pg.fill('input[placeholder="Nome de usuário"]', n); pg.fill('input[type=password]', 'senha12345')
        pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
        pages[n] = pg
    a, bb = pages[names[0]], pages[names[1]]
    a.get_by_text('Mesa QA ' + SUF).first.click(); a.wait_for_timeout(1200)
    lobby_id = a.url.rstrip('/').split('/')[-1]
    bb.goto(f'{FRONT}/convite/{lobby_id}'); bb.wait_for_timeout(2000)
    results['convite_mesma_mesa'] = lobby_id in bb.url
    for pg in (a, bb):
        pg.get_by_role('button', name='Sentar').click(); pg.wait_for_timeout(500)
    for pg in (a, bb):
        pg.get_by_role('button', name='Pronto', exact=True).click(); pg.wait_for_timeout(300)

    hands_done, t0, last_act = 0, time.time(), time.time()
    seen_hand = False
    while time.time() - t0 < 120 and hands_done < 1:
        for pg in (a, bb):
            btn = pg.locator('.action-btn--call')
            if btn.count() and btn.first.is_visible():
                btn.first.click(); last_act = time.time(); pg.wait_for_timeout(250)
            else:
                chk = pg.locator('.action-btn--check')
                if chk.count() and chk.first.is_visible(): chk.first.click(); last_act = time.time(); pg.wait_for_timeout(250)
        msgs = a.evaluate('window.__ws.msgs.filter(m=>m.type=="gameState")')
        hs = [m['hand'] for m in msgs]
        if any(hs): seen_hand = True
        if seen_hand and hs and not hs[-1]: hands_done = 1
        a.wait_for_timeout(300)
    results['mao_completa'] = hands_done == 1
    a.wait_for_timeout(1500)

    # análise de WebSocket: lacunas entre gameState e privacidade das cartas
    for n, pg in pages.items():
        log = pg.evaluate('window.__ws')
        gs = [m for m in log['msgs'] if m['type'] == 'gameState']
        gaps = [gs[i + 1]['t'] - gs[i]['t'] for i in range(len(gs) - 1)]
        me = next((h for m in gs for h in m['holes'] if h['name'] == n), None)
        leaks = [h['name'] for m in gs for h in m['holes'] if h['name'] != n and not h['revealed'] and any(c != '?' for c in h['cards'])]
        results[n] = {'conexoes': log['opens'], 'onde_abriu': [u[1] for u in log['urls']], 'fechamentos': log['closes'], 'gameStates': len(gs),
                      'maior_lacuna_ms': max(gaps) if gaps else None, 'vazou_cartas_alheias': sorted(set(leaks)), 'erros_js': pg.errors}
    a.screenshot(path='docs/screenshots/submundo-estilo/personagens_dois_jogadores_a.png'); bb.screenshot(path='docs/screenshots/submundo-estilo/personagens_dois_jogadores_b.png')
    b.close()

bal1 = {n: post('/me', {'token': tok[n]})['chips'] for n in names}
results['saldo_total_antes'] = sum(bal0.values()); results['saldo_total_depois'] = sum(bal1.values())
print(json.dumps(results, ensure_ascii=False, indent=2))
