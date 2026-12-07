"""Preços e entradas no painel (celular 390 px e desktop): pacotes, permissões, torneio com inscrição, confirmação de preço, auditoria.
Sobe o backend com PURCHASED_WALLET=local PAYMENTS_MODE=sandbox (porta 3000) e o front em 5173 antes de rodar.
Uso: python3 e2e/qa_precos_entradas.py [FRONT] [BACK] [PASTA_PRINTS]"""
import json, sys, urllib.request, random, os
from datetime import datetime, timedelta
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = sys.argv[3] if len(sys.argv) > 3 else 'docs/screenshots/precos_entradas'
os.makedirs(OUT, exist_ok=True)
SUF = str(random.randint(1000, 9999))
def post(path, body):
    req = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'Sala ' + SUF})['room']
post('/admin/settings-set', {'token': adm, 'manualApproval': False})
def mk(name):
    post('/register', {'username': name, 'password': 'senha12345'})
    u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == name][0]
    post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
    return u
jog = 'Jog' + SUF; dele = 'Del' + SUF
mk(jog); ud = mk(dele)
res = {}
def login(pg, name):
    pg.goto(FRONT); pg.wait_for_timeout(500)
    pg.get_by_test_id('arena-login').first.click(); pg.wait_for_timeout(300)
    pg.fill('input[placeholder="Nome de usuário"]', name); pg.fill('input[type=password]', 'senha12345')
    pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------------- proprietário (desktop): pacotes pelo painel
    dctx = b.new_context(viewport={'width': 1280, 'height': 900}); d = dctx.new_page()
    errs = []; d.on('pageerror', lambda e: errs.append(str(e)))
    dctx.add_init_script(f"localStorage.setItem('pokerToken','{adm}'); localStorage.setItem('pokerPlayerName','Dono')")
    d.goto(FRONT + '/admin'); d.wait_for_timeout(2000)
    res['dono_ve_abas_novas'] = all(d.get_by_test_id(f'tab-{t}').is_visible() for t in ['packages', 'finance', 'access', 'tournaments', 'official'])
    d.get_by_test_id('tab-packages').click(); d.wait_for_timeout(600)
    res['pacote_exemplo_listado'] = d.get_by_test_id('pkg-row-Pacote de teste').is_visible()
    d.get_by_test_id('pkg-new').click()
    d.get_by_test_id('pkg-name').fill('Pacote ouro'); d.get_by_test_id('pkg-chips').fill('120000'); d.get_by_test_id('pkg-price').fill('100,00')
    res['preview_preco'] = 'R$ 100,00' in d.inner_text('body')
    d.get_by_test_id('pkg-save').click(); d.wait_for_timeout(900)
    res['pacote_criado'] = d.get_by_test_id('pkg-row-Pacote ouro').is_visible()
    d.get_by_test_id('pkg-new').click(); d.get_by_test_id('pkg-name').fill('Ruim'); d.get_by_test_id('pkg-chips').fill('100'); d.get_by_test_id('pkg-price').fill('abc')
    res['preco_invalido_bloqueia'] = d.get_by_test_id('pkg-save').is_disabled()
    d.get_by_role('button', name='Cancelar').first.click()
    d.get_by_test_id('pkg-edit-Pacote ouro').click(); d.get_by_test_id('pkg-price').fill('90,00'); d.get_by_test_id('pkg-save').click(); d.wait_for_timeout(900)
    res['pacote_editado'] = 'R$ 90,00' in d.get_by_test_id('pkg-row-Pacote ouro').inner_text()
    d.screenshot(path=f'{OUT}/painel_pacotes_desktop.png')
    # ---------------- jogador (celular): vê os ativos e confirma o preço
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    login(pg, jog); pg.goto(FRONT + '/lobby'); pg.wait_for_timeout(1500)
    pg.get_by_test_id('balance').tap(); pg.wait_for_timeout(700)
    pg.get_by_test_id('wallet-tab-purchased').tap(); pg.get_by_test_id('wallet-buy').tap(); pg.wait_for_timeout(500)
    t = pg.get_by_test_id('purchase-packages').inner_text().replace('\xa0', ' ')
    res['loja_mostra_cadastrados'] = 'Pacote de teste' in t and 'Pacote ouro' in t and 'R$ 90,00' in t and 'R$ 10,00' in t
    pg.screenshot(path=f'{OUT}/loja_390.png')
    # desativa o ouro: some da loja
    d.get_by_test_id('pkg-toggle-Pacote ouro').click(); d.wait_for_timeout(900)
    res['desativado_marcado'] = 'Desativado' in d.get_by_test_id('pkg-row-Pacote ouro').inner_text()
    pg.get_by_test_id('wallet-buy').tap(); pg.get_by_test_id('wallet-buy').tap(); pg.wait_for_timeout(800)
    res['desativado_some_da_loja'] = 'Pacote ouro' not in pg.get_by_test_id('purchase-packages').inner_text()
    pg.get_by_test_id('package-pkg-exemplo').tap(); pg.wait_for_timeout(300)
    c = pg.get_by_test_id('purchase-confirm').inner_text().replace('\xa0', ' ')
    res['confirmacao_preco_carteira'] = 'R$ 10,00' in c and 'Fichas compradas' in c and '10.000' in c
    pg.screenshot(path=f'{OUT}/confirmar_compra_390.png')
    pg.get_by_test_id('purchase-confirm-back').tap(); pg.wait_for_timeout(200)
    res['voltar_nao_cria_cobranca'] = pg.get_by_test_id('payment-pending').count() == 0
    pg.get_by_test_id('package-pkg-exemplo').tap(); pg.get_by_test_id('purchase-confirm-ok').tap(); pg.wait_for_timeout(700)
    pg.get_by_test_id('payment-sandbox-confirm').tap(); pg.wait_for_timeout(1500)
    # ---------------- torneio com inscrição em fichas compradas (proprietário cria pelo painel)
    d.get_by_test_id('tab-tournaments').click(); d.wait_for_timeout(500)
    d.get_by_role('button', name='Agendar torneio').click()
    d.locator('select').first.select_option(index=0)
    d.locator('input[maxlength="40"]').fill('Torneio ' + SUF)
    d.locator('input[type=datetime-local]').fill((datetime.now() + timedelta(hours=2)).strftime('%Y-%m-%dT%H:%M'))
    d.get_by_test_id('t-entry-kind').select_option('fee'); d.get_by_test_id('t-entry-wallet').select_option('purchased')
    d.get_by_test_id('t-entry-fee').fill('2000'); d.get_by_test_id('t-starting').fill('10000')
    d.screenshot(path=f'{OUT}/painel_torneio_desktop.png')
    d.get_by_role('button', name='Agendar', exact=True).click(); d.wait_for_timeout(900)
    res['torneio_listado_com_inscricao'] = 'inscrição 2.000 fichas (fichas compradas)' in d.inner_text('body') and 'pilha inicial 10.000' in d.inner_text('body')
    # jogador vê e confirma a inscrição
    pg.goto(FRONT + '/lobby'); pg.wait_for_timeout(1500)
    pg.get_by_test_id('lobby-tab-torneios').tap()
    pg.wait_for_timeout(800)
    res['card_mostra_inscricao'] = '2.000 fichas' in pg.get_by_test_id('tour-entry').first.inner_text() and 'Fichas compradas' in pg.get_by_test_id('tour-entry').first.inner_text()
    pg.get_by_test_id('tour-register').first.tap(); pg.wait_for_timeout(400)
    res['confirma_inscricao'] = '2.000 fichas' in pg.get_by_test_id('tour-confirm-fee').inner_text() and 'Fichas compradas' in pg.get_by_test_id('tour-confirm-wallet').inner_text()
    pg.screenshot(path=f'{OUT}/confirmar_inscricao_390.png')
    pg.get_by_test_id('tour-confirm-ok').tap(); pg.wait_for_timeout(1500)
    res['inscrito_pago'] = 'pagou 2.000' in pg.inner_text('body')
    pg.get_by_test_id('balance').tap(); pg.wait_for_timeout(600)
    pg.get_by_test_id('wallet-tab-purchased').tap(); pg.wait_for_timeout(400)
    res['saldo_comprado_desceu'] = pg.get_by_test_id('wallet-purchased-available').inner_text().replace('.', '').strip().startswith('8000')
    pg.get_by_test_id('wallet-extrato-purchased').tap(); pg.wait_for_timeout(700)
    res['extrato_inscricao'] = 'Inscrição no torneio' in pg.get_by_test_id('wallet-modal').inner_text()
    pg.screenshot(path=f'{OUT}/extrato_inscricao_390.png')
    # ---------------- permissão delegada: só a parte dela
    d.get_by_test_id('tab-access').click(); d.wait_for_timeout(500)
    d.get_by_test_id('access-search').fill(dele); d.wait_for_timeout(500)
    d.get_by_test_id(f'perm-{dele}-packages_edit').click(); d.wait_for_timeout(1500)
    res['permissao_marcada'] = d.get_by_test_id(f'perm-{dele}-packages_edit').is_checked()
    d.screenshot(path=f'{OUT}/painel_acessos_desktop.png')
    dl = b.new_context(viewport={'width': 1280, 'height': 900}); x = dl.new_page(); x.on('pageerror', lambda e: errs.append(str(e)))
    login(x, dele); x.goto(FRONT + '/admin'); x.wait_for_timeout(1500)
    res['delegado_ve_so_pacotes'] = x.get_by_test_id('tab-packages').is_visible() and x.get_by_test_id('tab-finance').count() == 0 and x.get_by_test_id('tab-access').count() == 0 and x.get_by_test_id('tab-players').count() == 0 and x.get_by_test_id('tab-official').count() == 0
    x.get_by_test_id('pkg-new').click(); x.get_by_test_id('pkg-name').fill('Pacote do delegado'); x.get_by_test_id('pkg-chips').fill('500'); x.get_by_test_id('pkg-price').fill('1,50'); x.get_by_test_id('pkg-save').click(); x.wait_for_timeout(900)
    res['delegado_cria_pacote'] = x.get_by_test_id('pkg-row-Pacote do delegado').is_visible()
    # auditoria na tela do proprietário
    d.get_by_test_id('tab-settings').click(); d.wait_for_timeout(1200)
    a = d.get_by_test_id('audit-list').inner_text()
    res['auditoria_antes_depois'] = 'R$ 100,00 → R$ 90,00' in a and dele in a and 'Concedeu permissão' in a
    d.screenshot(path=f'{OUT}/auditoria_desktop.png')
    res['sem_erros_js'] = not errs
    b.close()
print(json.dumps(res, indent=1, ensure_ascii=False))
bad = [k for k, v in res.items() if not v]
print('FALHOU:', bad) if bad else print('TUDO OK', len(res))
sys.exit(1 if bad else 0)
