"""Home da Arena: mesas abertas da sala pública, Participar, Ranking, páginas legais e botões do rodapé/menu.
Uso: python3 e2e/qa_home_mesas.py [FRONT] [BACK] [PASTA_PRINTS]"""
import json, sys, urllib.request, random, os
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = sys.argv[3] if len(sys.argv) > 3 else 'docs/screenshots/home-mesas'
os.makedirs(OUT, exist_ok=True)
SUF = str(random.randint(1000, 9999))
def post(path, body):
    req = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
post('/admin/settings-set', {'token': adm, 'manualApproval': False, 'publicRoomId': None})
room = post('/admin/room-create', {'token': adm, 'name': 'Publica ' + SUF})['room']
mk = lambda name, **o: post('/admin/official-save', {'token': adm, 'roomId': room['id'], 'name': name, 'mode': 'cash', 'smallBlind': 5, 'bigBlind': 10, **o})
mk('HU 100 ' + SUF, capacity=2, minBuy=100, maxBuy=100, allowBots=True)
mk('Seis 500 ' + SUF, capacity=6, minBuy=500, maxBuy=500)
mk('Seis 2000 ' + SUF, capacity=6, minBuy=2000, maxBuy=2000)
res = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    # 1) sem sala pública: home vazia, sem quebrar
    pg.goto(FRONT); pg.wait_for_timeout(1200)
    res['vazio_sem_sala_publica'] = pg.get_by_test_id('arena-empty').count() == 1
    # 2) admin define a sala pública: as mesas aparecem
    post('/admin/settings-set', {'token': adm, 'publicRoomId': room['id']})
    pg.goto(FRONT); pg.wait_for_timeout(1500)
    res['tres_mesas_na_home'] = pg.get_by_test_id('arena-table').count() == 3
    res['sem_nome_de_mesa_na_home'] = 'HU 100' not in pg.inner_text('body') and 'Seis 500' not in pg.inner_text('body')
    pg.screenshot(path=f'{OUT}/home_mesas_390.png', full_page=True)
    # filtros
    pg.get_by_test_id('filter-hu').tap(); pg.wait_for_timeout(300)
    res['filtro_heads_up'] = pg.get_by_test_id('arena-table').count() == 1
    pg.get_by_test_id('filter-six').tap(); pg.wait_for_timeout(300)
    res['filtro_6max'] = pg.get_by_test_id('arena-table').count() == 2
    pg.get_by_test_id('filter-all').tap(); pg.wait_for_timeout(300)
    # botões da home
    pg.get_by_label('Rodapé').get_by_text('Ranking').tap(); pg.wait_for_timeout(700)
    res['ranking_abre'] = pg.get_by_test_id('ranking-modal').count() == 1
    pg.screenshot(path=f'{OUT}/ranking_390.png')
    pg.get_by_label('Fechar').first.tap(); pg.wait_for_timeout(300)
    for label, key in [('Termos de uso', 'termos'), ('Política de privacidade', 'privacidade'), ('Jogo responsável', 'jogo')]:
        pg.get_by_label('Rodapé').get_by_text(label).tap(); pg.wait_for_timeout(400)
        res['legal_' + key] = pg.get_by_test_id('legal-modal').count() == 1 and label.split()[0] in pg.get_by_test_id('legal-modal').inner_text()
        pg.get_by_label('Fechar').first.tap(); pg.wait_for_timeout(250)
    pg.get_by_role('navigation', name='Navegação principal').get_by_text('Ranking').tap(); pg.wait_for_timeout(500)
    res['ranking_pelo_menu_inferior'] = pg.get_by_test_id('ranking-modal').count() == 1
    pg.get_by_label('Fechar').first.tap(); pg.wait_for_timeout(250)
    pg.get_by_label('Rodapé').get_by_text('Perfil').tap(); pg.wait_for_timeout(400)
    res['perfil_pede_login'] = pg.get_by_test_id('arena-auth').count() == 1
    pg.get_by_label('Fechar').first.tap(); pg.wait_for_timeout(250)
    res['sem_rolagem_horizontal'] = pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    # 3) Participar -> cadastro -> login -> cai na mesa escolhida
    name = 'Novo' + SUF
    post('/register', {'username': name, 'password': 'senha12345'})
    pg.locator('[data-testid=arena-table]').filter(has_text='500').get_by_test_id('arena-table-join').tap(); pg.wait_for_timeout(500)
    res['participar_pede_login'] = pg.get_by_test_id('arena-auth').count() == 1
    pg.fill('input[placeholder="Nome de usuário"]', name); pg.fill('input[type=password]', 'senha12345')
    pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(3500)
    txt = pg.inner_text('body')
    res['entrou_na_mesa_escolhida'] = '/game/' in pg.url and 'Seis 500' in txt
    res['pronto_para_sentar_com_500'] = 'SENTAR' in txt.upper() and '500' in txt
    pg.screenshot(path=f'{OUT}/apos_participar_390.png')
    res['sem_erros_js'] = not errs
    # restaura
    post('/admin/settings-set', {'token': adm, 'publicRoomId': None})
    b.close()
print(json.dumps(res, ensure_ascii=False, indent=1))
sys.exit(0 if all(res.values()) else 1)
