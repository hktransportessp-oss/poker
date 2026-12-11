"""Teste visual do Truco e do Pife no celular (390 px): Arena, salão com seletor de jogo, confirmação, mesa, saldo
insuficiente com compra no sandbox e volta para a mesa, e o painel. Backend em BACK (sandbox) e front em FRONT.
Uso: python3 e2e/qa_cartas_ui.py [FRONT] [BACK] [PASTA_PRINTS]"""
import json, sys, os, subprocess, random, urllib.request
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = sys.argv[3] if len(sys.argv) > 3 else 'docs/screenshots/truco_pife'
PORT = BACK.rsplit(':', 1)[1]
os.makedirs(OUT, exist_ok=True)
SUF = str(random.randint(1000, 9999))
def post(path, body):
    req = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
post('/admin/settings-set', {'token': adm, 'manualApproval': False})
post('/admin/card-game-active', {'token': adm, 'game': 'pife', 'wallet': 'purchased', 'active': True})
name = 'Mesa' + SUF
post('/register', {'username': name, 'password': 'senha12345'})
u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == name][0]
post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': []})
res = {}; procs = []
def bots(table, n, prefix, buy=False):
    p = subprocess.Popen(['node', 'e2e/qa_cartas_bots.mjs', PORT, table, str(n), prefix + SUF, '1' if buy else '0'], stdout=subprocess.PIPE, text=True)
    procs.append(p); p.stdout.readline(); return p
try:
  with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    # Arena pública
    pg.goto(FRONT); pg.wait_for_timeout(1200)
    games = pg.get_by_test_id('arena-games')
    games.scroll_into_view_if_needed()
    res['arena_4_modalidades'] = all(pg.get_by_test_id(f'arena-game-{g}').is_visible() for g in ['poker', 'truco_paulista', 'truco_mineiro', 'pife'])
    res['arena_gratis_e_compradas'] = all(pg.get_by_test_id(f'arena-{g}-{m}').is_visible() for g in ['poker', 'truco_paulista', 'truco_mineiro', 'pife'] for m in ['gratis', 'paga'])
    games.screenshot(path=f'{OUT}/arena_jogos_390.png')
    # entrar pela Arena escolhendo Truco Paulista
    pg.get_by_test_id('arena-truco_paulista-gratis').tap(); pg.wait_for_timeout(400)
    pg.fill('input[placeholder="Nome de usuário"]', name); pg.fill('input[type=password]', 'senha12345')
    pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(2000)
    res['salao_abre_no_jogo_escolhido'] = pg.get_by_test_id('cg-lobby-truco_paulista').is_visible()
    res['aba_jogo_marcada'] = pg.get_by_test_id('game-tab-truco_paulista').get_attribute('aria-selected') == 'true'
    pg.wait_for_timeout(600)
    pg.screenshot(path=f'{OUT}/salao_paulista_390.png', full_page=True)
    res['pagas_pausadas_avisa'] = pg.get_by_test_id('cg-none-purchased').is_visible()
    # confirmação
    pg.get_by_test_id('cg-enter-ct-paulista-gratis').tap(); pg.wait_for_timeout(400)
    c = pg.get_by_test_id('cg-confirm')
    res['confirma_modalidade'] = pg.get_by_test_id('cg-confirm-game').inner_text() == 'Truco Paulista'
    res['confirma_entrada'] = '1.000' in pg.get_by_test_id('cg-confirm-entry').inner_text()
    res['confirma_premio'] = '4.000' in pg.get_by_test_id('cg-confirm-prize').inner_text() and '2.000 para cada' in pg.get_by_test_id('cg-confirm-prize').inner_text()
    res['confirma_taxa'] = '0%' in pg.get_by_test_id('cg-confirm-fee').inner_text()
    c.screenshot(path=f'{OUT}/confirmar_entrada_390.png')
    pg.get_by_test_id('cg-confirm-ok').tap(); pg.wait_for_timeout(1500)
    res['vai_para_mesa'] = '/cartas/' in pg.url and pg.get_by_test_id('cg-waiting').is_visible()
    pg.screenshot(path=f'{OUT}/truco_espera_390.png')
    bots('ct-paulista-gratis', 3, 'Tb')
    pg.wait_for_selector('[data-testid=cg-truco]', timeout=15000)
    res['mesa_truco_aparece'] = True
    played = 0
    for _ in range(80):
        pg.wait_for_timeout(400)
        if pg.get_by_test_id('cg-accept').is_visible():
            pg.screenshot(path=f'{OUT}/truco_pedido_390.png'); res['recebe_pedido_de_truco'] = True
            pg.get_by_test_id('cg-accept').tap(); continue
        if pg.get_by_test_id('cg-play').is_visible():
            pg.locator('[data-testid=cg-my-hand] button').first.tap(); pg.wait_for_timeout(150)
            if played == 0: pg.screenshot(path=f'{OUT}/truco_minha_vez_390.png')
            pg.get_by_test_id('cg-play').tap(); played += 1
            if played >= 3: break
    res['joga_cartas_pela_tela'] = played >= 3
    pg.wait_for_timeout(800)
    pg.screenshot(path=f'{OUT}/truco_mesa_390.png')
    pg.get_by_test_id('cg-exit').tap(); pg.wait_for_timeout(300)
    pg.get_by_test_id('cg-leave-ok').tap(); pg.wait_for_timeout(1200)
    res['desistencia_mostra_resultado'] = pg.get_by_test_id('cg-over').is_visible()
    pg.screenshot(path=f'{OUT}/truco_desistencia_390.png')
    pg.get_by_test_id('cg-over-back').tap(); pg.wait_for_timeout(1200)
    # Pife com fichas compradas: sem saldo → compra → volta para a confirmação
    pg.get_by_test_id('game-tab-pife').tap(); pg.wait_for_timeout(1200)
    pg.get_by_test_id('cg-enter-ct-pife-paga').tap(); pg.wait_for_timeout(300)
    res['confirma_carteira_comprada'] = 'Fichas compradas' in pg.get_by_test_id('cg-confirm-wallet').inner_text()
    res['confirma_taxa_5'] = '5%' in pg.get_by_test_id('cg-confirm-fee').inner_text() and '500' in pg.get_by_test_id('cg-confirm-fee').inner_text()
    pg.get_by_test_id('cg-confirm-ok').tap(); pg.wait_for_timeout(1000)
    res['sem_saldo_oferece_compra'] = pg.get_by_test_id('cg-buy').is_visible()
    pg.screenshot(path=f'{OUT}/pife_sem_saldo_390.png')
    pg.get_by_test_id('cg-buy').tap(); pg.wait_for_timeout(1200)
    res['carteira_abre_em_compradas'] = pg.get_by_test_id('wallet-tab-purchased').get_attribute('aria-selected') == 'true'
    pg.get_by_test_id('wallet-buy').tap(); pg.wait_for_timeout(300)
    pg.get_by_test_id('package-pkg-exemplo').tap(); pg.wait_for_timeout(300)
    pg.get_by_test_id('purchase-confirm-ok').tap(); pg.wait_for_timeout(700)
    pg.get_by_test_id('payment-sandbox-confirm').tap(); pg.wait_for_timeout(1800)
    pg.get_by_role('button', name='Fechar').first.tap(); pg.wait_for_timeout(700)
    res['volta_para_confirmacao_da_mesa'] = pg.get_by_test_id('cg-confirm').is_visible() and 'Fichas compradas' in pg.get_by_test_id('cg-confirm-wallet').inner_text()
    pg.get_by_test_id('cg-confirm-ok').tap(); pg.wait_for_timeout(1500)
    res['entra_no_pife_pago'] = pg.get_by_test_id('cg-waiting').is_visible()
    bots('ct-pife-paga', 1, 'Pb', buy=True)
    pg.wait_for_selector('[data-testid=cg-pife]', timeout=15000)
    for _ in range(40):
        pg.wait_for_timeout(400)
        if not pg.get_by_test_id('cg-draw-stock').is_disabled(): break
    pg.screenshot(path=f'{OUT}/pife_minha_vez_390.png')
    res['pife_9_cartas'] = pg.locator('[data-testid=cg-my-hand] button').count() == 9
    pg.get_by_test_id('cg-draw-stock').tap(); pg.wait_for_timeout(700)
    res['pife_compra_10'] = pg.locator('[data-testid=cg-my-hand] button').count() == 10
    pg.get_by_test_id('cg-knock-check').tap(); pg.wait_for_timeout(700)
    res['pife_bater_confere_no_servidor'] = pg.get_by_test_id('cg-no-knock').is_visible() or pg.get_by_test_id('cg-knock').is_visible()
    pg.locator('[data-testid=cg-my-hand] button').first.tap(); pg.wait_for_timeout(150)
    pg.get_by_test_id('cg-discard').tap(); pg.wait_for_timeout(800)
    res['pife_descarta_9'] = pg.locator('[data-testid=cg-my-hand] button').count() == 9
    pg.screenshot(path=f'{OUT}/pife_mesa_390.png')
    # reconexão: recarrega a página no meio da partida
    pg.reload(); pg.wait_for_timeout(2500)
    res['recarregar_volta_para_partida'] = pg.get_by_test_id('cg-pife').is_visible() and pg.locator('[data-testid=cg-my-hand] button').count() >= 9
    pg.get_by_test_id('cg-exit').tap(); pg.wait_for_timeout(300); pg.get_by_test_id('cg-leave-ok').tap(); pg.wait_for_timeout(1000)
    # painel
    a = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True).new_page()
    a.goto(FRONT); a.wait_for_timeout(800)
    a.get_by_test_id('arena-login').first.click(); a.wait_for_timeout(300)
    a.fill('input[placeholder="Nome de usuário"]', 'Dono'); a.fill('input[type=password]', 'senhaAdmin1')
    a.get_by_role('button', name='Entrar no salão').click(); a.wait_for_timeout(1500)
    a.goto(FRONT + '/admin'); a.wait_for_timeout(1500)
    a.get_by_test_id('tab-cards').click(); a.wait_for_timeout(1500)
    res['painel_aba_truco_pife'] = a.get_by_test_id('admin-cards').is_visible()
    res['painel_partidas_com_premio'] = 'prêmio 9.500' in a.get_by_test_id('cm-list').inner_text() or a.locator('[data-testid=cm-list] details').count() > 0
    a.screenshot(path=f'{OUT}/painel_truco_pife_390.png', full_page=True)
    res['sem_erros_js'] = not errs
    if errs: print('ERROS', errs[:3])
finally:
    for pr in procs: pr.kill()
print(json.dumps(res, indent=1, ensure_ascii=False))
print('FALHAS:', [k for k, v in res.items() if v is not True])
