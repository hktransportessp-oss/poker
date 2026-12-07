"""Carteira: tocar no saldo do lobby abre a carteira (saldo disponível, em mesa e extrato) no celular.
Uso: python3 e2e/qa_carteira.py [FRONT] [BACK] [PASTA_PRINTS]"""
import json, sys, urllib.request, random, os
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = sys.argv[3] if len(sys.argv) > 3 else 'docs/screenshots/carteira'
os.makedirs(OUT, exist_ok=True)
SUF = str(random.randint(1000, 9999))
def post(path, body):
    req = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'Sala ' + SUF})['room']
post('/admin/settings-set', {'token': adm, 'manualApproval': False})
name = 'Carteira' + SUF
post('/register', {'username': name, 'password': 'senha12345'})
u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == name][0]
post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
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
    bal = pg.get_by_test_id('balance')
    res['saldo_e_botao'] = bal.evaluate('e => e.tagName') == 'BUTTON'
    box = bal.bounding_box(); res['alvo_toque_44px'] = box['height'] >= 44 and box['width'] >= 44
    shown = int(''.join(ch for ch in bal.inner_text() if ch.isdigit()))
    pg.screenshot(path=f'{OUT}/lobby_saldo_390.png')
    bal.tap(); pg.wait_for_timeout(800)
    modal = pg.get_by_test_id('wallet-modal')
    res['carteira_abre'] = modal.count() == 1 and modal.is_visible()
    avail = int(''.join(ch for ch in pg.get_by_test_id('wallet-available').inner_text() if ch.isdigit()))
    res['disponivel_igual_ao_saldo'] = avail == shown
    res['em_mesa_zero'] = pg.get_by_test_id('wallet-inplay').inner_text().strip() == '0'
    pg.get_by_test_id('wallet-extrato-training').tap(); pg.wait_for_timeout(600)
    txt = modal.inner_text()
    res['mostra_extrato'] = 'Extrato' in txt and 'Bônus de boas-vindas' in txt
    res['sem_rolagem_horizontal'] = pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    mb = modal.bounding_box(); res['cabe_na_tela'] = mb['x'] >= 0 and mb['x'] + mb['width'] <= 390
    pg.screenshot(path=f'{OUT}/carteira_390.png')
    pg.get_by_label('Fechar').first.tap(); pg.wait_for_timeout(300)
    res['fecha'] = pg.get_by_test_id('wallet-modal').count() == 0
    pg.get_by_test_id('menu-button').tap(); pg.wait_for_timeout(300)
    pg.get_by_text('Carteira e extrato').tap(); pg.wait_for_timeout(600)
    res['menu_abre_a_mesma_carteira'] = pg.get_by_test_id('wallet-modal').count() == 1
    res['sem_erros_js'] = not errs
    b.close()
print(json.dumps(res, ensure_ascii=False, indent=1))
sys.exit(0 if all(res.values()) else 1)
