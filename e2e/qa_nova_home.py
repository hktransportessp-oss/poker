# QA da nova página inicial (visitante): composição, ausência dos itens removidos, responsividade e menu.
# Uso: com o frontend em http://localhost:5173 -> python3 e2e/qa_nova_home.py
import sys
from playwright.sync_api import sync_playwright

URL = 'http://localhost:5173/'
SIZES = [(320, 640), (390, 844), (768, 1024), (1024, 768), (1440, 900), (1920, 1080), (844, 390), (1180, 820)]
fails = []
def check(ok, msg):
    print(('OK  ' if ok else 'FALHA ') + msg)
    if not ok: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    for w, h in SIZES:
        pg = b.new_page(viewport={'width': w, 'height': h})
        pg.goto(URL); pg.wait_for_selector('[data-testid=home-table]')
        txt = pg.inner_text('body')
        check(pg.evaluate('document.documentElement.scrollWidth') <= w, f'{w}x{h}: sem rolagem horizontal')
        check('Mesa de demonstração' not in txt, f'{w}x{h}: sem "Mesa de demonstração"')
        check('Texas Hold’em entre amigos' in txt and 'Proibido para menores de 18 anos' in txt, f'{w}x{h}: título e aviso 18+')
        check('Source Serif' not in pg.evaluate("getComputedStyle(document.querySelector('.arena')).fontFamily"), f'{w}x{h}: home em Outfit')
        # primeira dobra: a mesa e o botão Criar conta aparecem sem rolar (celular em retrato e desktop)
        if h >= 640 and w <= h or w >= 900:
            reg = pg.get_by_test_id('arena-register').bounding_box(); nav_y = pg.locator('.arena-nav').bounding_box()['y']
            check(reg['y'] + reg['height'] <= nav_y + 1 if w < 900 else reg['y'] + reg['height'] <= h, f'{w}x{h}: Criar conta visível sem rolar')
        # só o chip central do menu diz "Jogar": nenhum outro botão visível com esse texto
        check(pg.get_by_role('button', name='Jogar', exact=True).count() == 1, f'{w}x{h}: único botão "Jogar" (menu)')
        check(pg.locator('.pill, .arena-grid').count() == 0, f'{w}x{h}: sem filtros nem grade de mesas')
        navbtns = pg.locator('.arena-nav button')
        check(navbtns.count() == 5, f'{w}x{h}: cinco itens no menu')
        small = [i for i in range(navbtns.count()) if (lambda r: r['width'] < 44 or r['height'] < 44)(navbtns.nth(i).bounding_box())]
        check(not small, f'{w}x{h}: alvos de toque >= 44px')
        # menu fixo não cobre o aviso 18+ nem o copyright ao rolar até o fim
        pg.evaluate('window.scrollTo(0, document.body.scrollHeight)'); pg.wait_for_timeout(200)
        nav_top = pg.locator('.arena-nav').bounding_box()['y']
        copy = pg.locator('.arena-copy').bounding_box()
        check(copy['y'] + copy['height'] <= nav_top + 1, f'{w}x{h}: menu não cobre rodapé')
        pg.screenshot(path=f'docs/screenshots/nova_home/qa_{w}x{h}.png')
        pg.close()
    # navegação (visitante): itens abrem o login existente
    pg = b.new_page(viewport={'width': 390, 'height': 844}); pg.goto(URL); pg.wait_for_selector('[data-testid=home-table]')
    pg.get_by_test_id('arena-login').click(); check(pg.get_by_test_id('arena-auth').is_visible(), 'Entrar abre o login'); pg.keyboard.press('Escape')
    pg.get_by_test_id('arena-register').click(); check(pg.get_by_test_id('arena-auth').is_visible(), 'Criar conta abre o cadastro'); pg.keyboard.press('Escape')
    pg.get_by_test_id('nav-play').click(); check(pg.get_by_test_id('arena-auth').is_visible(), 'Jogar leva ao login'); pg.keyboard.press('Escape')
    pg.get_by_role('button', name='Perfil').click(); check(pg.get_by_test_id('arena-auth').is_visible(), 'Perfil pede login'); pg.keyboard.press('Escape')
    pg.get_by_role('button', name='Ranking').click(); pg.wait_for_timeout(300); check(pg.get_by_test_id('arena-auth').count() == 0, 'Ranking abre sem login')
    b.close()
sys.exit(1 if fails else 0)
