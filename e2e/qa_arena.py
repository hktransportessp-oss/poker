"""Arena (home pública) na rota real, em 320/390/430/1440 px. Backend em REGISTRATION_MODE=declared. Dados fictícios.
   Uso: python e2e/qa_arena.py [front] [back]   Saída: docs/screenshots/arena/"""
import json, sys, time, random, urllib.request, datetime
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = 'docs/screenshots/arena'; SUF = str(random.randint(1000, 9999)); R = {}
def post(path, body):
    r = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    try: return json.load(urllib.request.urlopen(r))
    except urllib.error.HTTPError as e: return json.load(e)
def check(k, v, extra=''):
    R[k] = bool(v); print(('OK   ' if v else 'FALHA'), k, extra)
today = datetime.date.today(); adult = f'{today.year - 30}-{today.month:02d}-{today.day:02d}'

# ---- semeia torneios reais (fichas, capacidade e inscritos variados) ----
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'Arena' + SUF})['room']
users = []
for i in range(5):
    n = f'Arn{i}{SUF}'; post('/register', {'username': n, 'password': 'senha12345', 'birthDate': adult})
    u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == n][0]
    post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
    users.append(post('/login', {'username': n, 'password': 'senha12345'})['token'])
start = int(time.time() * 1000) + 6 * 3600 * 1000
specs = [(2, 100, 1), (6, 250, 4), (6, 500, 3), (2, 1000, 2), (6, 2000, 5), (6, 5000, 2)]
for cap, chips, fill in specs:
    tid = post('/admin/tournament-save', {'token': adm, 'roomId': room['id'], 'name': f'T{chips}', 'startAt': start, 'minPlayers': 2, 'maxPlayers': cap, 'startingChips': chips, 'smallBlind': 10, 'levelMinutes': 5})['id']
    for tok in users[:fill]: post('/tournaments/register', {'token': tok, 'id': tid})

def hscroll(pg): return pg.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')
def inside(pg, sel, W):
    return pg.evaluate('''([s,W]) => [...document.querySelectorAll(s)].every(e => { const r = e.getBoundingClientRect(); return r.left >= -0.5 && r.right <= W + 0.5; })''', [sel, W])

with sync_playwright() as p:
    b = p.chromium.launch()
    for W, H in ((320, 700), (390, 844), (430, 932), (1440, 900)):
        ctx = b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2 if W < 600 else 1, is_mobile=W < 600, has_touch=W < 600)
        pg = ctx.new_page(); pg.goto(FRONT); pg.wait_for_selector('[data-testid=arena-grid]', timeout=15000)
        t = f'{W}px'
        check(f'{t}: Arena abre em / sem login', pg.is_visible('[data-testid=arena]') and '/lobby' not in pg.url)
        check(f'{t}: 6 cards reais', pg.locator('[data-testid=arena-card]').count() == 6)
        cols = pg.evaluate("getComputedStyle(document.querySelector('.arena-grid')).gridTemplateColumns.split(' ').length")
        check(f'{t}: colunas', cols == (2 if W < 360 else 3 if W < 900 else 4), str(cols))
        check(f'{t}: sem rolagem horizontal', not hscroll(pg))
        check(f'{t}: cabeçalho cabe', inside(pg, '.arena-head button, .arena-head h1', W))
        check(f'{t}: menu inferior cabe', inside(pg, '.arena-nav button', W))
        check(f'{t}: botões Participar cabem', inside(pg, '.arena-join', W))
        pg.evaluate('window.scrollTo(0, document.body.scrollHeight)'); pg.wait_for_timeout(300)
        ok = pg.evaluate("document.querySelector('.arena-copy').getBoundingClientRect().bottom <= document.querySelector('.arena-nav').getBoundingClientRect().top + 0.5")
        check(f'{t}: rodapé e aviso 18+ livres do menu fixo', ok)
        check(f'{t}: rodapé cabe', inside(pg, '.arena-foot-grid *, .arena-18 *', W))
        pg.evaluate('window.scrollTo(0, 0)')
        if W == 390:
            pg.screenshot(path=f'{OUT}/arena-390-topo.png')
            pg.evaluate('window.scrollTo(0, document.body.scrollHeight)'); pg.wait_for_timeout(300); pg.screenshot(path=f'{OUT}/arena-390-rodape.png'); pg.evaluate('window.scrollTo(0, 0)')
            # página inteira: o menu é fixo, então vai para o fim do fluxo só nesta captura
            pg.add_style_tag(content='.arena-nav{position:relative!important;margin-top:44px}'); pg.screenshot(path=f'{OUT}/arena-390-pagina-inteira.png', full_page=True)
            pg.evaluate("document.querySelector('.arena-nav').style.setProperty('position','fixed','important')")
        if W == 1440: pg.screenshot(path=f'{OUT}/arena-1440.png', full_page=True)
        if W == 320: pg.screenshot(path=f'{OUT}/arena-320.png', full_page=True)
        if W == 430: pg.screenshot(path=f'{OUT}/arena-430.png', full_page=True)
        if W == 390:
            # filtros
            pg.click('[data-testid=filter-hu]'); n_hu = pg.locator('[data-testid=arena-card]').count()
            pg.click('[data-testid=filter-six]'); n_six = pg.locator('[data-testid=arena-card]').count()
            pg.click('[data-testid=filter-all]'); n_all = pg.locator('[data-testid=arena-card]').count()
            check('filtros: Heads-up 2, 6-max 4, Todos 6', (n_hu, n_six, n_all) == (2, 4, 6), str((n_hu, n_six, n_all)))
            check('torneio lotado desabilitado', pg.locator('[data-testid=arena-join]:disabled').count() == 1 and 'Lotado' in pg.inner_text('.arena-grid'))
            check('ocupação como inscritos', '4/6 inscritos' in pg.inner_text('.arena-grid'))
            # Participar -> login com contexto
            pg.locator('[data-testid=arena-join]:not([disabled])').first.click(); pg.wait_for_selector('[data-testid=arena-auth]')
            check('Participar abre o login com o torneio escolhido', 'participar do torneio' in pg.inner_text('[data-testid=arena-auth]'))
            pg.keyboard.press('Escape'); check('Esc fecha o login', not pg.is_visible('[data-testid=arena-auth]'))
            pg.click('[data-testid=arena-register]'); pg.wait_for_selector('[data-testid=reg-birth]')
            check('Criar conta segue o modo do backend (declarado: pede nascimento)', pg.is_visible('[data-testid=reg-birth]') and not pg.is_visible('[data-testid=reg-cpf]'))
            pg.screenshot(path=f'{OUT}/criar-conta-390.png'); pg.keyboard.press('Escape')
            pg.click('[data-testid=nav-play]'); check('Jogar leva ao login', pg.is_visible('[data-testid=arena-auth]')); pg.keyboard.press('Escape')
            # login real -> salão com o torneio escolhido
            pg.locator('[data-testid=arena-join]:not([disabled])').first.click(); pg.wait_for_selector('input[placeholder="Nome de usuário"]')
            pg.fill('input[placeholder="Nome de usuário"]', f'Arn0{SUF}'); pg.fill('input[type=password]', 'senha12345'); pg.get_by_role('button', name='Entrar no salão').click()
            pg.wait_for_url('**/lobby', timeout=15000); pg.wait_for_selector('[data-testid=pending-tour]', timeout=8000)
            check('pós-login: salão abre em Torneios com o aviso do torneio escolhido', True)
            pg.goto(FRONT + '/'); pg.wait_for_url('**/lobby', timeout=8000); check('logado em / volta ao salão', True)
        ctx.close()
    # painel admin
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); pg = ctx.new_page(); pg.goto(FRONT)
    pg.wait_for_selector('[data-testid=arena-login]'); pg.click('[data-testid=arena-login]'); pg.wait_for_selector('input[placeholder="Nome de usuário"]')
    pg.fill('input[placeholder="Nome de usuário"]', 'Dono'); pg.fill('input[type=password]', 'senhaAdmin1'); pg.get_by_role('button', name='Entrar no salão').click()
    pg.wait_for_url('**/lobby', timeout=15000); pg.goto(FRONT + '/admin'); pg.wait_for_selector('text=Pendentes', timeout=15000)
    check('painel admin acessível com conta autorizada', True); ctx.close()
    # estados: erro e vazio
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); pg = ctx.new_page()
    pg.route('**/api/arena', lambda r: r.fulfill(status=500, body='{}')); pg.goto(FRONT); pg.wait_for_selector('[data-testid=arena-error]', timeout=10000)
    check('estado de erro com nova tentativa', pg.is_visible('text=Tentar de novo')); pg.screenshot(path=f'{OUT}/arena-erro-390.png'); ctx.close()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); pg = ctx.new_page()
    pg.route('**/api/arena', lambda r: r.fulfill(status=200, content_type='application/json', body='{"tournaments":[]}')); pg.goto(FRONT); pg.wait_for_selector('[data-testid=arena-empty]', timeout=10000)
    check('estado de lista vazia (sem torneios simulados)', pg.locator('[data-testid=arena-card]').count() == 0); ctx.close()
    b.close()
print('\nRESUMO:', sum(R.values()), '/', len(R)); sys.exit(0 if all(R.values()) else 1)
