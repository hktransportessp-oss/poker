# Matriz mobile: python e2e/qa_mobile.py 2,6,10 320x640,375x667,390x844,430x932  (rodar na raiz do repo; backend em :3000 e frontend dev em :5173)
import subprocess,time,os,sys,json
from playwright.sync_api import sync_playwright
Ns=[int(x) for x in sys.argv[1].split(',')]; sizes=[tuple(map(int,s.split('x'))) for s in sys.argv[2].split(',')]
MEASURE="""()=>{const vw=innerWidth,vh=innerHeight;const out=[];
 const chk=(sel,name)=>document.querySelectorAll(sel).forEach((e,i)=>{const r=e.getBoundingClientRect();
  if(r.width&&(r.left<-0.5||r.top<-0.5||r.right>vw+0.5||r.bottom>vh+0.5))out.push(name+i+' fora '+[r.left,r.top,r.right,r.bottom].map(Math.round));});
 chk('.seat2--mobile','seat');chk('.action-bar','bar');chk('.action-bar .action-btn','btn');
 const small=[...document.querySelectorAll('.action-bar .action-btn')].filter(e=>{const r=e.getBoundingClientRect();return r.height<44||r.width<44}).map(e=>e.innerText.replace(/\\n/g,' ')+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height));
 const seats=[...document.querySelectorAll('.seat2--mobile .seat2-plate')].map(e=>e.getBoundingClientRect());let ov=0;
 for(let i=0;i<seats.length;i++)for(let j=i+1;j<seats.length;j++){const a=seats[i],b=seats[j];if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)ov++;}
 const bar=document.querySelector('.action-bar');let hit=0;if(bar){const br=bar.getBoundingClientRect();seats.forEach(s=>{if(s.left<br.right&&br.left<s.right&&s.top<br.bottom&&br.top<s.bottom)hit++;});}
 const labels=[...document.querySelectorAll('.action-bar .action-btn')].map(e=>e.innerText.replace(/\\n/g,' ')).join(' / ');
 const comm=document.querySelectorAll('[data-testid=community-cards] > *');const cr=[...comm].map(e=>e.getBoundingClientRect());
 const commOk=cr.length===5&&cr.every(r=>r.left>=0&&r.right<=vw);
 const me=document.querySelector('.seat2-plate.is-self');let selfSob=-1;if(me&&bar){const mr=me.getBoundingClientRect(),br=bar.getBoundingClientRect();selfSob=(mr.left<br.right&&br.left<mr.right&&mr.top<br.bottom&&br.top<mr.bottom)?1:0;
  const sc=me.closest('.seat2').querySelector('.seat2-cards').getBoundingClientRect();selfSob=selfSob||(sc.bottom>br.top?1:0);}
 const hs=document.documentElement.scrollWidth>vw;
 const dl=document.querySelector('[data-testid=dealer]');let dealerHits=[];if(dl){const D=dl.getBoundingClientRect();const it=(a,c)=>Math.max(0,Math.min(a.right,c.right)-Math.max(a.left,c.left))*Math.max(0,Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top));document.querySelectorAll('[data-testid^=seat-],.seat2-avatar,[data-testid=community-cards],[data-testid=pot]').forEach(e=>{if(it(D,e.getBoundingClientRect())>4)dealerHits.push(e.getAttribute('data-testid')||e.className)})}
 return {dealerSobre:dealerHits,fora:out,comunitarias5:commOk,rolagemH:hs,localSobreBarra:selfSob,pequenos:small,sobreposicoes:ov,seatsSobBarra:hit,assentos:seats.length,botoes:labels};}"""
with sync_playwright() as p:
  b=p.chromium.launch()
  for N in Ns:
    for (W,H) in sizes:
      suf=f'{N}{W}'; go=f'/tmp/go{suf}'
      if os.path.exists(go): os.remove(go)
      bots=subprocess.Popen(['node','e2e/qa_setup.mjs',str(N),'3000',suf],stdout=subprocess.PIPE,text=True)
      t=time.time()
      while True:
        l=bots.stdout.readline()
        if 'PRONTO' in l: break
        if time.time()-t>60: print('timeout bots'); break
      c=b.new_context(viewport={'width':W,'height':H},device_scale_factor=2,is_mobile=True,has_touch=True)
      pg=c.new_page(); pg.on('pageerror',lambda e:print('PAGEERR',e))
      pg.goto('http://localhost:5173'); pg.wait_for_timeout(800); pg.screenshot(path=f'/tmp/l_{W}.png')
      pg.fill('input[placeholder="Nome de usuário"]','Humano'+suf); pg.fill('input[type=password]','senha12345')
      pg.get_by_role('button',name='Entrar no salão').click(); pg.wait_for_timeout(1000)
      (pg.locator('[data-testid=room-select]').select_option(label='Mobile') if pg.locator('[data-testid=room-select]').count() else None); pg.wait_for_timeout(300)
      pg.get_by_text('Mesa Mobile'+suf,exact=True).first.click(); pg.wait_for_timeout(1000)
      pg.get_by_role('button',name='Sentar').click(); pg.wait_for_timeout(600)
      pg.get_by_role('button',name='Pronto',exact=True).click(); pg.wait_for_timeout(300)
      open(go,'w').write('1')
      got=False
      for _ in range(50):
        if pg.locator('.action-bar').count(): got=True;break
        pg.wait_for_timeout(400)
      pg.wait_for_timeout(300)
      pg.screenshot(path=f'docs/screenshots/submundo-estilo/matriz/mao_{N}j_{W}px.png')
      r=pg.evaluate(MEASURE); print(f'N={N} {W}x{H}','vez' if got else 'SEM-VEZ',json.dumps(r,ensure_ascii=False),flush=True)
      if got:
        pg.get_by_role('button',name='Aumentar').click(); pg.wait_for_timeout(300)
        pg.screenshot(path=f'docs/screenshots/submundo-estilo/matriz/aumentar_{N}j_{W}px.png')
        pn=pg.evaluate("()=>{const r=document.querySelector('.raise-panel').getBoundingClientRect();return r.left>=-0.5&&r.right<=innerWidth+0.5&&r.top>=-0.5&&r.bottom<=innerHeight+0.5}")
        print(f'  painel Aumentar dentro da tela: {pn}',flush=True)
      if N==6 and W==390 and got:
        inp=pg.locator('.raise-input'); inp.focus(); pg.set_viewport_size({'width':W,'height':480}); pg.wait_for_timeout(500)
        pg.screenshot(path='docs/screenshots/submundo-estilo/matriz/aumentar_teclado_390px.png')
        pr=pg.evaluate("()=>{const r=document.querySelector('.raise-panel').getBoundingClientRect();const v=visualViewport;return {top:r.top,bottom:r.bottom,vvh:v.height,confirm:document.querySelector('.raise-panel .action-btn').getBoundingClientRect().bottom}}")
        print('teclado',pr)
      c.close(); bots.kill()
  b.close()
