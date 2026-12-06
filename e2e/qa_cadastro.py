"""Cadastro verificado no tamanho do iPhone (Playwright). Requer backend em REGISTRATION_MODE=required com provedor simulado.
   Uso: python e2e/qa_cadastro.py [front]  — dados fictícios; saída em docs/screenshots/cadastro/"""
import sys, random, datetime
from playwright.sync_api import sync_playwright
FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
OUT = 'docs/screenshots/cadastro'
SUF = str(random.randint(1000, 9999)); R = {}
def check(k, v, extra=''):
    R[k] = bool(v); print(('OK   ' if v else 'FALHA'), k, extra)
def dv(d):
    s = sum(x * (len(d) + 1 - i) for i, x in enumerate(d)); r = (s * 10) % 11; return 0 if r == 10 else r
def cpf(b9):
    d = [int(c) for c in b9]; d.append(dv(d)); d.append(dv(d)); return ''.join(map(str, d))
today = datetime.date.today()
adult = f'{today.year - 30}-{today.month:02d}-{today.day:02d}'; minor = f'{today.year - 17}-{today.month:02d}-{today.day:02d}'
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); pg.goto(FRONT); pg.wait_for_selector('text=Criar conta', timeout=15000)
    pg.get_by_role('button', name='Criar conta').first.click(); pg.wait_for_selector('[data-testid=reg-cpf]')
    check('campos de identidade visíveis', pg.is_visible('[data-testid=reg-fullname]') and pg.is_visible('[data-testid=reg-birth]'))
    pg.fill('input[placeholder="Nome de usuário"]', 'Cad' + SUF); pg.fill('input[type=password]', 'senha12345')
    pg.fill('[data-testid=reg-fullname]', 'Maria Conferida da Silva'); pg.fill('[data-testid=reg-cpf]', cpf('012345678'))
    check('máscara do CPF mantém zero à esquerda', pg.input_value('[data-testid=reg-cpf]') == f"{cpf('012345678')[:3]}.{cpf('012345678')[3:6]}.{cpf('012345678')[6:9]}-{cpf('012345678')[9:]}", pg.input_value('[data-testid=reg-cpf]'))
    pg.fill('[data-testid=reg-birth]', minor)
    pg.screenshot(path=f'{OUT}/01-form-iphone.png', full_page=True)
    pg.get_by_role('button', name='Enviar cadastro').click(); pg.wait_for_selector('#err-birthDate')
    check('menor de 18: erro em português junto ao campo', '18 anos' in pg.inner_text('#err-birthDate'), pg.inner_text('#err-birthDate'))
    pg.screenshot(path=f'{OUT}/02-erro-menor-iphone.png', full_page=True)
    pg.fill('[data-testid=reg-birth]', adult); pg.fill('[data-testid=reg-cpf]', '11111111111')
    pg.get_by_role('button', name='Enviar cadastro').click(); pg.wait_for_selector('#err-cpf')
    check('CPF inválido: erro junto ao campo', 'CPF inválido' in pg.inner_text('#err-cpf'))
    pg.fill('[data-testid=reg-cpf]', cpf('012345678'))
    overflow = pg.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')
    check('sem rolagem horizontal no celular', not overflow)
    pg.get_by_role('button', name='Enviar cadastro').click(); pg.wait_for_selector('text=conferidos', timeout=8000)
    check('mensagem de dados conferidos após envio', True)
    pg.screenshot(path=f'{OUT}/03-enviado-iphone.png', full_page=True)
    # divergente: nome sem "Conferida" no provedor simulado
    pg.get_by_role('button', name='Criar conta').first.click(); pg.wait_for_selector('[data-testid=reg-cpf]')
    pg.fill('input[placeholder="Nome de usuário"]', 'Div' + SUF); pg.fill('input[type=password]', 'senha12345')
    pg.fill('[data-testid=reg-fullname]', 'Joao Divergente Souza'); pg.fill('[data-testid=reg-cpf]', cpf('111444777')); pg.fill('[data-testid=reg-birth]', adult)
    pg.get_by_role('button', name='Enviar cadastro').click(); pg.wait_for_selector('text=não conferem', timeout=8000)
    check('divergência explicada ao usuário', True)
    b.close()
print('\nRESUMO:', sum(R.values()), '/', len(R)); sys.exit(0 if all(R.values()) else 1)
