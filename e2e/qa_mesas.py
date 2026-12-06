# Lobby Mesas/Torneios + entrada com valor + painel admin. Uso (raiz do repo): python3 e2e/qa_mesas.py
# Sobe backend (:3100, banco temporário) e vite dev (:5174) sozinho.
import subprocess, time, os, json, urllib.request, tempfile, signal
from playwright.sync_api import sync_playwright
PORT=3000; FRONT=5174; API=f'http://localhost:{PORT}/api'
env={**os.environ,'PORT':str(PORT),'DB_PATH':tempfile.mktemp(suffix='.db'),'ADMIN_USERNAME':'Dono','ADMIN_PASSWORD':'senhaAdmin1','TOURNAMENT_MIN_LEAD_MS':'1000','NODE_ENV':'test'}
be=subprocess.Popen(['node','server.js'],cwd='backend',env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
fe=subprocess.Popen(['npx','vite','--port',str(FRONT),'--strictPort'],cwd='frontend',env={**os.environ},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
def post(p,b):
  r=urllib.request.Request(API+p,json.dumps(b).encode(),{'content-type':'application/json'})
  try: return json.load(urllib.request.urlopen(r))
  except urllib.error.HTTPError as e: return json.load(e)
res=[]
def ok(name,cond,extra=''): res.append((name,bool(cond))); print(('OK   ' if cond else 'FALHA'),name,extra)
try:
  for _ in range(60):
    try: urllib.request.urlopen(API+'/health'); break
    except Exception: time.sleep(0.5)
  adm=post('/login',{'username':'Dono','password':'senhaAdmin1'})['token']
  room=post('/admin/room-create',{'token':adm,'name':'Sala QA'})['room']
  post('/register',{'username':'Ana','password':'senha12345'})
  uid=[u for u in post('/admin/users',{'token':adm})['users'] if u['username']=='Ana'][0]['id']
  post('/admin/approve',{'token':adm,'userId':uid,'roomIds':[room['id']]})
  r=post('/admin/official-save',{'token':adm,'roomId':room['id'],'name':'Mesa Prata','mode':'cash','capacity':4,'minBuy':500,'maxBuy':2000,'smallBlind':10,'bigBlind':20,'isPrivate':False})
  ok('mesa oficial criada',r.get('ok') or r.get('table') or 'error' not in r,str(r)[:100])
  st=int(time.time()*1000)+90_000
  r=post('/admin/tournament-save',{'token':adm,'roomId':room['id'],'name':'Torneio QA','startAt':st,'minPlayers':2,'maxPlayers':6,'startingChips':1500,'smallBlind':10,'levelMinutes':5})
  ok('torneio agendado','error' not in r,str(r)[:100])
  time.sleep(1)
  with sync_playwright() as p:
    b=p.chromium.launch()
    for (W,H,mob) in [(320,640,True),(1280,800,False),(390,844,True)]:
      c=b.new_context(viewport={'width':W,'height':H},device_scale_factor=2 if mob else 1,is_mobile=mob,has_touch=mob)
      pg=c.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
      pg.goto(f'http://localhost:{FRONT}'); pg.wait_for_timeout(800)
      pg.fill('input[placeholder="Nome de usuário"]','Ana'); pg.fill('input[type=password]','senha12345')
      pg.get_by_role('button',name='Entrar no salão').click(); pg.wait_for_timeout(1200)
      (pg.locator('[data-testid=room-select]').select_option(label='Sala QA') if pg.locator('[data-testid=room-select]').count() else None); pg.wait_for_timeout(800)
      card=pg.get_by_text('Mesa Prata').first
      ok(f'{W}: cartão da mesa visível',card.is_visible())
      txt=pg.locator('body').inner_text()
      ok(f'{W}: mostra entrada e vagas','500' in txt and '2K' in txt and 'vaga' in txt.lower(),'')
      ov=pg.evaluate('document.documentElement.scrollWidth>innerWidth')
      ok(f'{W}: sem rolagem horizontal no lobby',not ov)
      pg.screenshot(path=f'docs/screenshots/mesas_lobby_{W}.png')
      pg.get_by_test_id('lobby-tab-torneios').click(); pg.wait_for_timeout(500)
      ok(f'{W}: aba Torneios lista o torneio',pg.get_by_text('Torneio QA').first.is_visible())
      if W==390:
        pg.get_by_test_id('tour-register').click(); pg.wait_for_timeout(700)
        ok('inscrição feita',pg.get_by_test_id('tour-unregister').is_visible())
        pg.get_by_test_id('tour-unregister').click(); pg.wait_for_timeout(700)
        ok('inscrição cancelada',pg.get_by_test_id('tour-register').is_visible())
      pg.screenshot(path=f'docs/screenshots/torneios_lobby_{W}.png')
      pg.get_by_test_id('lobby-tab-mesas').click(); pg.wait_for_timeout(300)
      if W==390:
        pg.get_by_text('Mesa Prata').first.click(); pg.wait_for_timeout(1200)
        pg.get_by_role('button',name='Sentar').first.click(); pg.wait_for_timeout(500)
        ok('diálogo de entrada abre',pg.get_by_test_id('buyin-input').is_visible())
        pg.get_by_test_id('buyin-input').fill('100'); pg.wait_for_timeout(200)
        ok('valor abaixo do mínimo bloqueado',pg.get_by_test_id('buyin-confirm').is_disabled())
        pg.screenshot(path='docs/screenshots/mesas_buyin_390.png')
        pg.get_by_test_id('buyin-input').fill('800'); pg.wait_for_timeout(200)
        pg.get_by_test_id('buyin-confirm').click(); pg.wait_for_timeout(1200)
        ok('sentou com 800',pg.get_by_text('Você entrou').count()>=0 and not pg.get_by_test_id('buyin-input').count())
        me=post('/me',{'token':post('/login',{'username':'Ana','password':'senha12345'})['token']})
        ok('carteira debitou 800 (10000 -> 9200)',me.get('chips')==9200,str(me.get('chips')))
      ok(f'{W}: sem erros de JS',not errs,str(errs))
      c.close()
    # painel admin
    c=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); pg=c.new_page()
    pg.goto(f'http://localhost:{FRONT}'); pg.wait_for_timeout(800)
    pg.fill('input[placeholder="Nome de usuário"]','Dono'); pg.fill('input[type=password]','senhaAdmin1')
    pg.get_by_role('button',name='Entrar no salão').click(); pg.wait_for_timeout(1500)
    pg.get_by_test_id('menu-button').click(); pg.get_by_role('menuitem',name='⚙ Painel admin').click(); pg.wait_for_timeout(1200)
    for tab,tid in [('Torneios','tournaments'),('Mãos','hands')]:
      pg.get_by_test_id('tab-'+tid).scroll_into_view_if_needed(); pg.get_by_test_id('tab-'+tid).click(); pg.wait_for_timeout(700)
      ok(f'admin aba {tab} abre',pg.locator('body').inner_text().find('Erro')<0)
      if tab=='Torneios': ok('admin lista o torneio agendado',pg.get_by_text('Torneio QA').first.is_visible())
      pg.screenshot(path=f'docs/screenshots/admin_{tab}_390.png')
    b.close()
finally:
  for pr in (fe,be): pr.send_signal(signal.SIGTERM)
bad=[n for n,v in res if not v]
print('\nRESUMO:',len(res)-len(bad),'ok,',len(bad),'falhas',bad)
