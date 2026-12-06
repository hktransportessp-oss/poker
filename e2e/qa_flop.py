# Captura a mesa real com o flop aberto e os 4 controles (iPhone emulado), e de novo após recarregar.
# Uso (raiz do repo; backend :3000 e vite :5173): python3 e2e/qa_flop.py <rotulo> [prefs-json]
#   ex.: python3 e2e/qa_flop.py padrao        |  python3 e2e/qa_flop.py legado '{"pokerCardBack":"classic","pokerTheme":"midnight"}'
import subprocess,time,os,sys,json
from playwright.sync_api import sync_playwright
LABEL=sys.argv[1]; PREFS=json.loads(sys.argv[2]) if len(sys.argv)>2 else {}
OUT='docs/screenshots/submundo-estilo'; os.makedirs(OUT,exist_ok=True)
suf=('F'+str(int(time.time())))[-6:]; go='/tmp/go'+suf
bots=subprocess.Popen(['node','e2e/qa_setup.mjs','6','3000',suf],stdout=subprocess.PIPE,text=True)
t=time.time()
while 'PRONTO' not in bots.stdout.readline():
  if time.time()-t>60: raise SystemExit('bots')
init="(()=>{const p=%s;if(!sessionStorage.__seeded){for(const k in p)localStorage.setItem(k,p[k]);sessionStorage.__seeded='1';}})()"%json.dumps(PREFS)
def flop_ready(pg):
  return pg.locator('[data-testid=community-cards] > :not(.comm-slot)').count()>=3 and pg.locator('.action-bar .action-btn').count()>=4
with sync_playwright() as p:
  b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True)
  c.add_init_script(init); pg=c.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
  pg.goto('http://localhost:5173'); pg.wait_for_timeout(800)
  pg.fill('input[placeholder="Nome de usuário"]','Humano'+suf); pg.fill('input[type=password]','senha12345')
  pg.get_by_role('button',name='Entrar no salão').click(); pg.wait_for_timeout(1000)
  (pg.locator('[data-testid=room-select]').select_option(label='Mobile') if pg.locator('[data-testid=room-select]').count() else None); pg.wait_for_timeout(300)
  pg.get_by_text('Mesa Mobile'+suf,exact=True).first.click(); pg.wait_for_timeout(1000)
  pg.get_by_role('button',name='Sentar').click(); pg.wait_for_timeout(600)
  pg.get_by_role('button',name='Pronto',exact=True).click(); open(go,'w').write('1')
  ok=False
  for _ in range(120):
    if flop_ready(pg): ok=True; break
    bar=pg.locator('.action-bar')
    if bar.count() and pg.locator('[data-testid=community-cards] > :not(.comm-slot)').count()<3:
      for nome in ('Passar','Pagar'):
        bt=pg.locator('.action-bar .action-btn',has_text=nome)
        if bt.count(): bt.first.click(); break
    pg.wait_for_timeout(500)
  pg.wait_for_timeout(700)
  print('flop+4 controles:',ok,flush=True)
  pg.screenshot(path=f'{OUT}/{LABEL}_flop_celular.png')
  info=pg.evaluate("""()=>({botoes:[...document.querySelectorAll('.action-bar .action-btn')].map(e=>e.innerText.replace(/\\n/g,' ')),
    fundoBtn:[...document.querySelectorAll('.action-bar .action-btn')].map(e=>getComputedStyle(e).backgroundImage.slice(0,60)),
    versoNaMesa:(document.querySelector('[data-back]')||{dataset:{}}).dataset.back||null,versoSalvo:localStorage.pokerCardBack||null,tema:document.documentElement.className})""")
  print(json.dumps(info,ensure_ascii=False),flush=True)
  scan=pg.evaluate("""()=>{
    const rgb=(c)=>{const m=c.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const [r,g,b,a=1]=m[1].split(',').map(Number);return {r,g,b,a};};
    const hsl=({r,g,b})=>{r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;let h=0;if(d){if(mx===r)h=((g-b)/d)%6;else if(mx===g)h=(b-r)/d+2;else h=(r-g)/d+4;h*=60;if(h<0)h+=360;}const l=(mx+mn)/2;const sat=d?d/(1-Math.abs(2*l-1)):0;return {h,s:sat,l};};
    const out=[];const seen=new Set();
    const turn=(e)=>e.closest('.is-active,.seat2-turn,.seat2-clock,.seat2-plate.is-active')||e.matches('.seat2-turn,.seat2-clock,svg,svg *');
    document.querySelectorAll('body *').forEach(e=>{
      const cs=getComputedStyle(e);
      for(const [prop,val] of [['color',cs.color],['bg',cs.backgroundColor],['border',cs.borderTopColor],['bgimg',cs.backgroundImage]]){
        const cols=prop==='bgimg'?(val.match(/rgba?\\([^)]+\\)/g)||[]):[val];
        for(const c of cols){const k=rgb(c);if(!k||k.a<0.35)continue;const o=hsl(k);
          if(o.s>0.28&&o.l>0.12&&o.l<0.9){const cls=(e.className&&e.className.baseVal!==undefined?e.className.baseVal:e.className)||e.tagName;
            const key=prop+'|'+String(cls).slice(0,50)+'|'+Math.round(o.h/20);if(seen.has(key))continue;seen.add(key);
            out.push({prop,cls:String(cls).slice(0,60),cor:c,matiz:Math.round(o.h),turno:!!turn(e)});}}}});
    return out;}""")
  print('cores_cromaticas:',json.dumps(scan,ensure_ascii=False),flush=True)
  # aviso do dealer: nunca pode cobrir cartas, pote ou assentos
  cob=[]
  for _ in range(40):
    r=pg.evaluate("""()=>{const n=document.querySelector('[data-testid=table-notice]');if(!n)return null;const a=n.getBoundingClientRect();
      const hit=[...document.querySelectorAll('.seat2-plate,.seat2-cards,.pot-pill,[data-testid=community-cards] > *')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;}).length;
      return {texto:n.innerText.slice(0,40),cobre:hit};}""")
    if r: cob.append(r)
    pg.wait_for_timeout(150)
  print('aviso:',json.dumps(cob[:6],ensure_ascii=False),'| max cobre:',max([x['cobre'] for x in cob],default=None),flush=True)
  pg.reload(); pg.wait_for_timeout(2500)
  for _ in range(40):
    if flop_ready(pg): break
    pg.wait_for_timeout(500)
  pg.screenshot(path=f'{OUT}/{LABEL}_flop_apos_recarregar_celular.png')
  info2=pg.evaluate("()=>({versoNaMesa:(document.querySelector('[data-back]')||{dataset:{}}).dataset.back||null,tema:document.documentElement.className})")
  print('apos recarregar:',flop_ready(pg),json.dumps(info2),'erros JS:',errs,flush=True); b.close()
bots.kill()
