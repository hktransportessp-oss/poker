"""Carteira dupla (fichas de treino e fichas compradas) no celular, com o livro simulado e a compra em sandbox.
Sobe o backend com PURCHASED_WALLET=local e PAYMENTS_MODE=sandbox (porta 3000) e o front em 5173 antes de rodar.
Uso: python3 e2e/qa_carteira_dupla.py [FRONT] [BACK] [PASTA_PRINTS]"""
import json, sys, urllib.request, random, os
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = sys.argv[3] if len(sys.argv) > 3 else 'docs/screenshots/carteira_dupla'
os.makedirs(OUT, exist_ok=True)
SUF = str(random.randint(1000, 9999))
def post(path, body):
    req = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'Sala ' + SUF})['room']
post('/admin/settings-set', {'token': adm, 'manualApproval': False})
mesa = dict(token=adm, roomId=room['id'], mode='cash', capacity=2, minBuy=500, maxBuy=2000, startingChips=1000, smallBlind=10, bigBlind=20)
assert post('/admin/official-save', {**mesa, 'name': 'Mesa Comprada ' + SUF, 'wallet': 'purchased'}).get('ok')
assert post('/admin/official-save', {**mesa, 'name': 'Mesa Treino ' + SUF}).get('ok')
name = 'Dupla' + SUF
post('/register', {'username': name, 'password': 'senha12345'})
u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == name][0]
post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
digits = lambda s: int(''.join(ch for ch in s if ch.isdigit()) or 0)
res = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(FRONT); pg.wait_for_timeout(500)
    pg.get_by_test_id('arena-login').first.click(); pg.wait_for_timeout(300)
    pg.fill('input[placeholder="Nome de usuário"]', name); pg.fill('input[type=password]', 'senha12345')
    pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
    pg.goto(FRONT + '/lobby'); pg.wait_for_timeout(1500)
    pg.get_by_test_id('balance').tap(); pg.wait_for_timeout(800)
    modal = pg.get_by_test_id('wallet-modal')
    res['abre_pelo_saldo'] = modal.is_visible()
    res['duas_abas'] = pg.get_by_test_id('wallet-tab-training').is_visible() and pg.get_by_test_id('wallet-tab-purchased').is_visible()
    t = modal.inner_text()
    res['treino_botoes'] = 'Resgatar bônus' in t or 'Bônus em' in t
    res['treino_ver_extrato'] = 'Ver extrato' in t
    res['treino_saldo_e_em_jogo'] = digits(pg.get_by_test_id('wallet-available').inner_text()) > 0 and pg.get_by_test_id('wallet-inplay').inner_text().strip() == '0'
    pg.screenshot(path=f'{OUT}/aba_treino_390.png')
    pg.get_by_test_id('wallet-extrato-training').tap(); pg.wait_for_timeout(600)
    res['treino_extrato_abre'] = 'Bônus de boas-vindas' in modal.inner_text()
    # --- fichas compradas
    pg.get_by_test_id('wallet-tab-purchased').tap(); pg.wait_for_timeout(500)
    t = modal.inner_text()
    res['comprada_botoes'] = 'Comprar fichas' in t and 'Ver extrato' in t
    res['comprada_saldo_zero'] = digits(pg.get_by_test_id('wallet-purchased-available').inner_text()) == 0
    res['comprada_aviso_sandbox'] = pg.get_by_test_id('purchases-sandbox').is_visible()
    pg.screenshot(path=f'{OUT}/aba_comprada_390.png')
    pg.get_by_test_id('wallet-buy').tap(); pg.wait_for_timeout(300)
    pg.get_by_test_id('package-pkg-exemplo').tap(); pg.wait_for_timeout(400)
    res['confirma_preco_e_carteira'] = 'R$ 10,00' in pg.get_by_test_id('purchase-confirm-price').inner_text() and 'Fichas compradas' in pg.get_by_test_id('purchase-confirm-wallet').inner_text()
    pg.get_by_test_id('purchase-confirm-ok').tap(); pg.wait_for_timeout(700)
    res['aguardando_pagamento'] = 'Aguardando pagamento' in pg.get_by_test_id('payment-pending').inner_text()
    pg.get_by_test_id('wallet-extrato-purchased').tap(); pg.wait_for_timeout(700)
    res['extrato_pendente'] = pg.get_by_test_id('purchased-status').first.inner_text().startswith('Aguardando pagamento')
    res['saldo_ainda_zero'] = digits(pg.get_by_test_id('wallet-purchased-available').inner_text()) == 0
    pg.screenshot(path=f'{OUT}/compra_pendente_390.png')
    pg.get_by_test_id('payment-sandbox-confirm').tap(); pg.wait_for_timeout(1800)
    res['saldo_creditado'] = digits(pg.get_by_test_id('wallet-purchased-available').inner_text()) == 10000
    res['extrato_concluido'] = pg.get_by_test_id('purchased-status').first.inner_text().startswith('Concluída')
    pg.screenshot(path=f'{OUT}/compra_concluida_390.png')
    res['sem_rolagem_horizontal'] = pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    mb = modal.bounding_box(); res['cabe_na_tela'] = mb['x'] >= 0 and mb['x'] + mb['width'] <= 390
    # --- sentar na mesa de fichas compradas
    pg.get_by_label('Fechar').first.tap(); pg.wait_for_timeout(400)
    card = pg.get_by_test_id('lobby-card').filter(has_text='Mesa Comprada')
    res['lobby_marca_fichas_compradas'] = card.get_by_test_id('lobby-purchased').is_visible()
    card.first.click(); pg.wait_for_timeout(1500)
    pg.get_by_role('button', name='Sentar').first.click(); pg.wait_for_timeout(500)
    res['entrada_mostra_carteira_comprada'] = 'Fichas compradas' in pg.get_by_role('dialog').inner_text() and digits(pg.get_by_test_id('buyin-wallet').inner_text()) == 10000
    pg.screenshot(path=f'{OUT}/entrada_mesa_comprada_390.png')
    pg.get_by_test_id('buyin-input').fill('1200'); pg.get_by_test_id('buyin-confirm').click(); pg.wait_for_timeout(1500)
    s = json.load(urllib.request.urlopen(urllib.request.Request(BACK + '/api/wallets', json.dumps({'token': post('/login', {'username': name, 'password': 'senha12345'})['token']}).encode(), {'content-type': 'application/json'})))
    res['reserva_no_servidor'] = s['purchased']['inPlay'] == 1200 and s['purchased']['available'] == 8800 and s['training']['inPlay'] == 0
    pg.get_by_test_id('table-back').click(); pg.wait_for_timeout(300)
    pg.get_by_test_id('exit-confirm').click(); pg.wait_for_timeout(1500)
    pg.goto(FRONT + '/lobby'); pg.wait_for_timeout(1500)
    pg.get_by_test_id('balance').tap(); pg.wait_for_timeout(600)
    pg.get_by_test_id('wallet-tab-purchased').tap(); pg.wait_for_timeout(400)
    pg.get_by_test_id('wallet-extrato-purchased').tap(); pg.wait_for_timeout(1500)
    rows = pg.get_by_test_id('purchased-row').all_inner_texts()
    joined = ' | '.join(rows)
    res['extrato_entrada_com_mesa'] = 'Entrada na mesa' in joined and 'Mesa Comprada' in joined and 'Reservado: 1.200' in joined
    res['extrato_saida_voltou'] = 'Saída da mesa' in joined and 'Voltou para a carteira: 1.200' in joined
    res['saldo_final_certo'] = digits(pg.get_by_test_id('wallet-purchased-available').inner_text()) == 10000 and pg.get_by_test_id('wallet-purchased-inplay').inner_text().strip() == '0'
    pg.screenshot(path=f'{OUT}/extrato_mesa_390.png')
    res['sem_erros_js'] = not errs
    b.close()
print(json.dumps(res, ensure_ascii=False, indent=1))
sys.exit(0 if all(res.values()) else 1)
