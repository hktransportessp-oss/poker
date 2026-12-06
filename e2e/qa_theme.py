"""Aparência (Playwright): tema padrão, troca de tema e verso das cartas, persistência após recarregar; capturas celular e desktop."""
import re, json, sys, urllib.request, random
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
SUF = str(random.randint(1000, 9999))
def post(path, body):
    r = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    return json.load(urllib.request.urlopen(r))
adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'TH' + SUF})['room']
post('/admin/official-save', {'token': adm, 'roomId': room['id'], 'name': 'Mesa TH ' + SUF, 'mode': 'tournament', 'startingChips': 1000, 'smallBlind': 10, 'bigBlind': 20})
res = {}
def login_and_sit(pg):
    pg.goto(FRONT); pg.wait_for_timeout(600)
    pg.fill('input[placeholder="Nome de usuário"]', 'Dono'); pg.fill('input[type=password]', 'senhaAdmin1')
    pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
    (pg.locator('[data-testid=room-select]').select_option(label='TH' + SUF) if pg.locator('[data-testid=room-select]').count() else None); pg.wait_for_timeout(300)
    pg.get_by_text('Mesa TH ' + SUF).first.click(); pg.wait_for_timeout(1200)
with sync_playwright() as p:
    b = p.chromium.launch()
    # celular
    c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True); pg = c.new_page()
    login_and_sit(pg)
    res['tema_padrao'] = pg.evaluate("document.documentElement.className")
    pg.screenshot(path='/tmp/shot_mobile_table.png')
    def open_settings():
        pg.locator('button').filter(has=pg.locator('svg')).last.click(); pg.wait_for_timeout(400)
    open_settings()
    pg.screenshot(path='/tmp/shot_mobile_settings.png')
    res['menu_dentro_da_tela'] = pg.evaluate("""(()=>{
      const h=[...document.querySelectorAll('span')].find(e=>/configura/i.test(e.textContent)&&e.children.length===0);if(!h)return false;
      let el=h,best=h;while(el.parentElement&&el.parentElement.getBoundingClientRect().width<innerWidth){el=el.parentElement;best=el}
      const r=best.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth})()""")
    pg.get_by_role('button', name='Tema').first.click(); pg.wait_for_timeout(300)
    pg.get_by_text('Meia-noite Dourada').first.click(); pg.wait_for_timeout(400)
    res['tema_trocou'] = 'theme-midnight' in pg.evaluate("document.documentElement.className")
    open_settings()
    pg.get_by_role('button', name='Verso da carta').first.click(); pg.wait_for_timeout(300)
    pg.screenshot(path='/tmp/shot_mobile_backs.png')
    before = pg.evaluate("localStorage.getItem('pokerCardBack')")
    cands = pg.locator('button.flex-col:has(span.text-xs)')
    n = cands.count(); res['versos_disponiveis'] = n
    cands.nth(n - 1).click(); pg.wait_for_timeout(300)
    now = pg.evaluate("localStorage.getItem('pokerCardBack')")
    res['verso_escolhido'] = now
    res['verso_trocou'] = now not in (None, 'classic')
    saved = pg.evaluate("({t:localStorage.getItem('pokerTheme'),c:localStorage.getItem('pokerCardBack')})")
    pg.reload(); pg.wait_for_timeout(2500)
    res['preferencia_voltou_apos_recarregar'] = 'theme-midnight' in pg.evaluate("document.documentElement.className")
    res['localStorage'] = pg.evaluate("({t:localStorage.getItem('pokerTheme'),c:localStorage.getItem('pokerCardBack')})")
    res['verso_persistiu'] = res['localStorage']['c'] == saved['c']
    c.close()
    # desktop (tema padrão)
    c2 = b.new_context(viewport={'width': 1280, 'height': 800}); pg2 = c2.new_page(); login_and_sit(pg2)
    pg2.screenshot(path='/tmp/shot_desktop_table.png')
    pg2.goto(FRONT + '/lobby'); pg2.wait_for_timeout(1500); pg2.screenshot(path='/tmp/shot_desktop_lobby.png')
    b.close()
print(json.dumps(res, ensure_ascii=False, indent=2))
