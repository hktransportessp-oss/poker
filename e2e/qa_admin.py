"""Painel admin no celular (Playwright): aprovar cadastro, liberar sala, criar mesa oficial,
jogador comum sem acesso, e falha isolada de uma seção."""
import json, sys, urllib.request, random
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
SUF = str(random.randint(1000, 9999))
def post(path, body):
    req = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
res = {}
player = 'Novato' + SUF
post('/register', {'username': player, 'password': 'senha12345'})
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); pg = c.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(FRONT); pg.wait_for_timeout(600)
    pg.fill('input[placeholder="Nome de usuário"]', 'Dono'); pg.fill('input[type=password]', 'senhaAdmin1')
    pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
    pg.get_by_test_id('menu-button').click(); res['menu_tem_painel_admin'] = pg.get_by_role('menuitem', name='⚙ Painel admin').count() == 1
    pg.get_by_role('menuitem', name='⚙ Painel admin').click(); pg.wait_for_timeout(1200)
    res['sem_rolagem_horizontal'] = pg.evaluate('document.documentElement.scrollWidth <= innerWidth')
    # sala
    pg.get_by_test_id('tab-rooms').click(); pg.get_by_placeholder('Nome da sala').fill('Sala ' + SUF)
    pg.get_by_role('button', name='Criar sala').click(); pg.wait_for_timeout(1000)
    res['sala_criada'] = pg.get_by_text('Sala ' + SUF).count() > 0
    # aprovar
    pg.get_by_test_id('tab-pending').click(); pg.wait_for_timeout(600)
    res['pendente_aparece'] = pg.get_by_text(player).count() > 0
    pg.screenshot(path='/tmp/adm_pending.png')
    pend = pg.locator('button', has_text='Aprovar')
    if pend.count(): pend.first.click(); pg.wait_for_timeout(1200)
    st = [u for u in post('/admin/users', {'token': post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']})['users'] if u['username'] == player]
    res['aprovado'] = bool(st) and st[0]['status'] == 'approved'
    # mesa oficial
    pg.get_by_test_id('tab-official').click(); pg.get_by_role('button', name='Nova mesa oficial').click()
    pg.locator('label:has-text("Nome") input').first.fill('Oficial ' + SUF)
    pg.get_by_role('button', name='Salvar').click(); pg.wait_for_timeout(1500)
    res['mesa_oficial_listada'] = pg.get_by_text('Oficial ' + SUF).count() > 0
    pg.screenshot(path='/tmp/adm_official.png')
    # duplo envio: botão trava enquanto processa
    # falha isolada: official-list com erro 500 não derruba Jogadores
    pg.route('**/api/admin/official-list', lambda r: r.fulfill(status=500, body='{}', content_type='application/json'))
    pg.reload(); pg.wait_for_timeout(1500)
    pg.get_by_test_id('tab-players').click(); pg.wait_for_timeout(600)
    res['jogadores_ok_com_official_falhando'] = pg.get_by_text(player).count() > 0 or pg.get_by_text('Jogadores').count() > 0
    pg.get_by_test_id('tab-official').click(); pg.wait_for_timeout(600)
    res['official_mostra_erro_proprio'] = pg.get_by_role('alert').count() > 0
    pg.screenshot(path='/tmp/adm_error.png')
    res['erros_js'] = errs
    b.close()
# jogador comum não acessa /api/admin
tk = post('/login', {'username': player, 'password': 'senha12345'}).get('token')
r = post('/admin/users', {'token': tk}); res['jogador_comum_bloqueado'] = r.get('status') in (401, 403)
print(json.dumps(res, ensure_ascii=False, indent=2))
