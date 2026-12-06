# Desktop 1280x800: mesa de 6 com mão em andamento, painel Aumentar e modal Aparência. Raiz do repo; backend :3000 e vite :5173.
import subprocess,time,os
from playwright.sync_api import sync_playwright
suf='F6'; go='/tmp/go'+suf
if os.path.exists(go): os.remove(go)
bots=subprocess.Popen(['node','e2e/qa_setup.mjs','6','3000',suf],stdout=subprocess.PIPE,text=True)
t=time.time()
while 'PRONTO' not in bots.stdout.readline():
  if time.time()-t>60: raise SystemExit('timeout bots')
with sync_playwright() as p:
  b=p.chromium.launch(); pg=b.new_page(viewport={'width':1280,'height':800}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
  pg.goto('http://localhost:5173'); pg.wait_for_timeout(800)
  pg.fill('input[placeholder="Nome de usuário"]','Humano'+suf); pg.fill('input[type=password]','senha12345')
  pg.get_by_role('button',name='Entrar no salão').click(); pg.wait_for_timeout(1000)
  pg.get_by_test_id('menu-button').click(); pg.get_by_role('menuitem',name='🎨 Aparência').click(); pg.wait_for_timeout(400)
  pg.get_by_test_id('theme-midnight').click(); pg.wait_for_timeout(300)
  pg.screenshot(path='docs/screenshots/pr-mesa/aparencia_desktop.png')
  pg.get_by_test_id('theme-submundo').click(); pg.get_by_role('button',name='Fechar').click(); pg.wait_for_timeout(200)
  (pg.locator('[data-testid=room-select]').select_option(label='Mobile') if pg.locator('[data-testid=room-select]').count() else None); pg.wait_for_timeout(300)
  pg.get_by_text('Mesa Mobile'+suf,exact=True).first.click(); pg.wait_for_timeout(1000)
  pg.get_by_role('button',name='Sentar').click(); pg.wait_for_timeout(600)
  pg.get_by_role('button',name='Pronto',exact=True).click(); open(go,'w').write('1')
  for _ in range(50):
    if pg.locator('.action-bar').count(): break
    pg.wait_for_timeout(400)
  pg.wait_for_timeout(400); pg.screenshot(path='docs/screenshots/pr-mesa/mao_6j_desktop.png')
  pg.get_by_role('button',name='Aumentar').click(); pg.wait_for_timeout(300)
  pg.screenshot(path='docs/screenshots/pr-mesa/aumentar_6j_desktop.png')
  print('erros JS:',errs); b.close()
bots.kill()
