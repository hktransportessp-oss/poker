# Capturas antes/depois com o código rodando. Uso (raiz do repo; backend :3000):
#   python3 e2e/qa_antes_depois.py http://localhost:5180 antes   |   python3 e2e/qa_antes_depois.py http://localhost:5173 depois
import subprocess,time,os,sys
from playwright.sync_api import sync_playwright
FRONT,TAG=sys.argv[1],sys.argv[2]; OUT='docs/screenshots/design-md'; os.makedirs(OUT,exist_ok=True)
def run(W,H,mobile,suf,N=6):
  go='/tmp/go'+suf
  if os.path.exists(go): os.remove(go)
  bots=subprocess.Popen(['node','e2e/qa_setup.mjs',str(N),'3000',suf],stdout=subprocess.PIPE,text=True)
  t=time.time()
  while 'PRONTO' not in bots.stdout.readline():
    if time.time()-t>60: raise SystemExit('timeout bots')
  with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':W,'height':H},device_scale_factor=2 if mobile else 1,is_mobile=mobile,has_touch=mobile); pg=c.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(FRONT); pg.wait_for_timeout(800)
    pg.fill('input[placeholder="Nome de usuário"]','Humano'+suf); pg.fill('input[type=password]','senha12345')
    pg.get_by_role('button',name='Entrar no salão').click(); pg.wait_for_timeout(1000)
    (pg.locator('[data-testid=room-select]').select_option(label='Mobile') if pg.locator('[data-testid=room-select]').count() else None); pg.wait_for_timeout(300)
    pg.get_by_text('Mesa Mobile'+suf,exact=True).first.click(); pg.wait_for_timeout(1000)
    pg.get_by_role('button',name='Sentar').click(); pg.wait_for_timeout(600)
    pg.get_by_role('button',name='Pronto',exact=True).click(); open(go,'w').write('1')
    for _ in range(60):
      if pg.locator('.action-bar').count(): break
      pg.wait_for_timeout(400)
    pg.wait_for_timeout(500)
    k='celular' if mobile else 'desktop'
    pg.screenshot(path=f'{OUT}/{TAG}_turno_{k}.png')
    pg.get_by_role('button',name='Aumentar').click(); pg.wait_for_timeout(400)
    pg.screenshot(path=f'{OUT}/{TAG}_aumentar_{k}.png')
    if mobile:
      pg.locator('.raise-input').focus(); pg.set_viewport_size({'width':W,'height':480}); pg.wait_for_timeout(500)
      pg.screenshot(path=f'{OUT}/{TAG}_aumentar_teclado_{k}.png')
    print(TAG,k,'erros JS:',errs,flush=True); b.close()
  bots.kill()
run(390,844,True,TAG[:1].upper()+'M'+str(int(time.time())%1000))
run(1280,800,False,TAG[:1].upper()+'D'+str(int(time.time())%1000))
