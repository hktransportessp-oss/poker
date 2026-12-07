"""Painel de operação (etapa 1): bots por mesa, resumo, filtro, aviso do lobby e configurações.
Uso: python3 e2e/qa_painel_bots.py [FRONT] [BACK] [PASTA_PRINTS]"""
import json, sys, urllib.request, random, os
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = sys.argv[3] if len(sys.argv) > 3 else 'docs/screenshots/painel-bots'
os.makedirs(OUT, exist_ok=True)
SUF = str(random.randint(1000, 9999))
def post(path, body):
    req = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'Sala ' + SUF})['room']
mk = lambda name, **o: post('/admin/official-save', {'token': adm, 'roomId': room['id'], 'name': name, 'mode': 'cash', 'capacity': 2, 'minBuy': 500, 'maxBuy': 500, 'smallBlind': 10, 'bigBlind': 20, **o})['id']
t1 = mk('Treino HU ' + SUF, allowBots=True)
t2 = mk('Heads-up livre ' + SUF)
t3 = mk('Mesa de 6 ' + SUF, capacity=6, minBuy=1000, maxBuy=2000)
post('/admin/settings-set', {'token': adm, 'manualApproval': False}); post('/admin/notice-clear', {'token': adm})
for n in ['Jogadora' + SUF, 'Lobby' + SUF]:
    post('/register', {'username': n, 'password': 'senha12345'})
    u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == n][0]
    post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
res = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    def login(pg, user, pwd):
        pg.goto(FRONT); pg.wait_for_timeout(500)
        pg.get_by_test_id('arena-login').first.click(); pg.wait_for_timeout(300)
        pg.fill('input[placeholder="Nome de usuário"]', user); pg.fill('input[type=password]', pwd)
        pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
    # ---- jogadora entra na mesa de treino pelo celular e senta
    mob = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); jp = mob.new_page()
    errs = []; jp.on('pageerror', lambda e: errs.append(str(e)))
    login(jp, 'Jogadora' + SUF, 'senha12345')
    # ---- admin no desktop
    dsk = b.new_context(viewport={'width': 1280, 'height': 900}); ap = dsk.new_page(); ap.on('pageerror', lambda e: errs.append(str(e)))
    login(ap, 'Dono', 'senhaAdmin1')
    ap.goto(FRONT + '/admin'); ap.wait_for_timeout(1500)
    res['resumo_visivel'] = ap.get_by_test_id('admin-summary').count() == 1
    ap.get_by_test_id('tab-official').click(); ap.wait_for_timeout(800)
    res['mesas_listadas'] = all(ap.get_by_test_id(f'table-row-{n}').count() == 1 for n in ['Treino HU ' + SUF, 'Heads-up livre ' + SUF, 'Mesa de 6 ' + SUF])
    res['status_bots_treino'] = 'permitidos' in ap.get_by_test_id('table-status-Treino HU ' + SUF).inner_text()
    ap.screenshot(path=f'{OUT}/painel_mesas_1280.png', full_page=True)
    # filtro
    ap.get_by_test_id('filter-bots').click(); ap.wait_for_timeout(300)
    res['filtro_so_autorizadas'] = ap.get_by_test_id('table-row-Treino HU ' + SUF).count() == 1 and ap.get_by_test_id('table-row-Mesa de 6 ' + SUF).count() == 0
    ap.get_by_test_id('filter-all').click()
    # mesa de 6 lugares não aceita bots (caixa desabilitada)
    res['mesa_de_6_sem_bots'] = ap.get_by_test_id('bots-toggle-Mesa de 6 ' + SUF).is_disabled()
    # liga bots na mesa livre pelo painel
    ap.get_by_test_id('bots-toggle-Heads-up livre ' + SUF).click(); ap.wait_for_timeout(1200)
    res['ligou_bots_na_lista'] = post('/admin/official-list', {'token': adm})['tables'] and [t for t in post('/admin/official-list', {'token': adm})['tables'] if t['id'] == t2][0]['allowBots'] is True
    # ---- jogadora: entra na mesa e senta; o bot aparece
    jp.goto(FRONT + '/lobby'); jp.wait_for_timeout(1500)
    card = jp.locator('.lobby-card', has_text='Treino HU ' + SUF)
    res['card_treino_no_lobby'] = jp.get_by_test_id('lobby-training').count() >= 1
    jp.screenshot(path=f'{OUT}/lobby_treino_390.png')
    card.first.click(); jp.wait_for_timeout(1500)
    sit = jp.get_by_role('button', name='Sentar')
    if sit.count(): sit.first.click(); jp.wait_for_timeout(500)
    conf = jp.get_by_test_id('buyin-confirm')
    if conf.count(): conf.click()
    jp.wait_for_timeout(2500)
    res['adversario_sentou_na_mesa'] = any(n in jp.inner_text('body') for n in ['Aurora', 'Cadu', 'Dora', 'Gil'])
    res['selo_treino'] = jp.get_by_test_id('training-badge').count() == 1
    res['sem_rolagem_horizontal_mesa'] = jp.evaluate('document.documentElement.scrollWidth <= innerWidth')
    jp.screenshot(path=f'{OUT}/mesa_treino_bot_390.png')
    # resumo no painel (dados reais)
    ap.get_by_test_id('tab-official').click(); ap.wait_for_timeout(6000)
    s = post('/admin/summary', {'token': adm})['summary']
    res['resumo_real'] = s['humansConnected'] >= 2 and s['botsSeated'] >= 1 and s['botTablesAuthorized'] >= 2
    ap.screenshot(path=f'{OUT}/painel_resumo_bots_1280.png', full_page=True)
    # ---- salas: toggle por mesa
    ap.get_by_test_id('tab-rooms').click(); ap.wait_for_timeout(600)
    res['salas_mostram_mesas_e_bots'] = ap.get_by_test_id('room-tables-Sala ' + SUF).count() == 1
    ap.screenshot(path=f'{OUT}/painel_salas_1280.png', full_page=True)
    # ---- configurações: aprovação manual + aviso
    ap.get_by_test_id('tab-settings').click(); ap.wait_for_timeout(800)
    res['aprovacao_manual_desligada_por_padrao'] = not ap.get_by_test_id('manual-approval').is_checked()
    ap.get_by_test_id('notice-text').fill('Manutenção hoje às 23h. As mesas fecham ao fim da mão.')
    ap.get_by_test_id('notice-publish').click(); ap.wait_for_timeout(1500)
    res['aviso_no_painel'] = ap.get_by_test_id('notice-current').count() == 1
    ap.get_by_test_id('manual-approval').click(); ap.wait_for_timeout(1200)
    ap.screenshot(path=f'{OUT}/painel_configuracoes_1280.png', full_page=True)
    # aviso chega ao lobby da jogadora (volta ao salão)
    ctx3 = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); lp = ctx3.new_page(); lp.on('pageerror', lambda e: errs.append(str(e)))
    login(lp, 'Lobby' + SUF, 'senha12345'); lp.wait_for_timeout(1500)
    res['aviso_no_lobby'] = lp.get_by_test_id('lobby-notice').count() == 1
    lp.screenshot(path=f'{OUT}/lobby_aviso_390.png')
    # retirar o aviso
    ap.get_by_test_id('notice-clear').click(); ap.wait_for_timeout(1500)
    res['aviso_retirado'] = ap.get_by_test_id('notice-current').count() == 0
    # painel no celular
    mob2 = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); mp = mob2.new_page(); mp.on('pageerror', lambda e: errs.append(str(e)))
    login(mp, 'Dono', 'senhaAdmin1'); mp.goto(FRONT + '/admin'); mp.wait_for_timeout(1500)
    mp.get_by_test_id('tab-official').click(); mp.wait_for_timeout(800)
    res['painel_celular_sem_rolagem_horizontal'] = mp.evaluate('document.documentElement.scrollWidth <= innerWidth')
    mp.screenshot(path=f'{OUT}/painel_mesas_390.png', full_page=True)
    res['sem_erros_js'] = errs == []
    if errs: print('ERROS JS:', errs[:3])
    b.close()
# limpeza: volta a aprovação manual ao padrão e remove o aviso
post('/admin/settings-set', {'token': adm, 'manualApproval': False}); post('/admin/notice-clear', {'token': adm})
print(json.dumps(res, indent=1, ensure_ascii=False))
print('RESULTADO:', 'OK' if all(res.values()) else 'FALHOU', f'{sum(res.values())}/{len(res)}')
