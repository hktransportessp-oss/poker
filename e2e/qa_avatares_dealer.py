"""Avatares e dealer, com duas contas reais no tamanho do iPhone (Playwright). Uso:
   python e2e/qa_avatares_dealer.py [front] [back]      Saída: capturas + vídeo em docs/screenshots/submundo-estilo/"""
import json, sys, time, urllib.request, random, subprocess, os, glob
from playwright.sync_api import sync_playwright

FRONT = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173'
BACK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:3000'
OUT = 'docs/screenshots/submundo-estilo'; VID = '/tmp/vid'
SUF = str(random.randint(1000, 9999))
def post(path, body):
    r = urllib.request.Request(BACK + '/api' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    return json.load(urllib.request.urlopen(r))
R = {}
def check(k, v, extra=''):
    R[k] = bool(v); print(('OK   ' if v else 'FALHA'), k, extra)

adm = post('/login', {'username': 'Dono', 'password': 'senhaAdmin1'})['token']
room = post('/admin/room-create', {'token': adm, 'name': 'AV' + SUF})['room']
names = {'Ana' + SUF: 'blefadora', 'Bia' + SUF: 'cartola'}
for n, av in names.items():
    post('/register', {'username': n, 'password': 'senha12345', 'avatar': av})
    u = [x for x in post('/admin/users', {'token': adm})['users'] if x['username'] == n][0]
    post('/admin/approve', {'token': adm, 'userId': u['id'], 'roomIds': [room['id']]})
post('/admin/official-save', {'token': adm, 'roomId': room['id'], 'name': 'Mesa AV ' + SUF, 'mode': 'tournament', 'startingChips': 1000, 'smallBlind': 10, 'bigBlind': 20})
A, B = list(names)

OVERLAP = """() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return {x: b.left, y: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom}; };
  const d = document.querySelector('[data-testid=dealer]'); if (!d) return {erro: 'sem dealer'};
  const D = r(d), hits = [];
  const inter = (a, c) => Math.max(0, Math.min(a.r, c.r) - Math.max(a.x, c.x)) * Math.max(0, Math.min(a.b, c.b) - Math.max(a.y, c.y));
  document.querySelectorAll('[data-testid^=seat-], .seat2-avatar, [data-testid=community-cards], [data-testid=pot], .comm-slot').forEach((el) => {
    const a = inter(D, r(el)); if (a > 4) hits.push({alvo: el.getAttribute('data-testid') || el.className, area: Math.round(a)});
  });
  return {dealer: D, hits};
}"""
SEATS = """() => [...document.querySelectorAll('[data-testid^=seat-]')].map(s => ({
  nome: s.querySelector('.seat-name')?.textContent, fichas: s.querySelector('.seat-chips')?.textContent,
  avatar: s.querySelector('[data-avatar]')?.getAttribute('data-avatar'), relogio: !!s.querySelector('.seat2-clock'),
  nomeVisivel: (() => { const e = s.querySelector('.seat-name'); const b = e && e.getBoundingClientRect(); return !!b && b.width > 8; })() }))"""

def login(c, n):
    pg = c.new_page(); pg.errors = []; pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    pg.goto(FRONT); pg.wait_for_selector('[data-testid=arena-login]'); pg.click('[data-testid=arena-login]'); pg.wait_for_timeout(400)
    pg.fill('input[placeholder="Nome de usuário"]', n); pg.fill('input[type=password]', 'senha12345')
    pg.get_by_role('button', name='Entrar no salão').click(); pg.wait_for_timeout(1500)
    return pg

def act(pg):
    for sel in ('.action-btn--call', '.action-btn--check'):
        btn = pg.locator(sel)
        if btn.count() and btn.first.is_visible(): btn.first.click(); pg.wait_for_timeout(250); return True
    return False

os.makedirs(VID, exist_ok=True)
for f in glob.glob(VID + '/*'): os.remove(f)
with sync_playwright() as p:
    b = p.chromium.launch()
    ca = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, record_video_dir=VID, record_video_size={'width': 390, 'height': 844})
    cb = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    t_ctx = time.time()
    a, bb = login(ca, A), login(cb, B)
    frames_b = []
    def _fr(payload):
        try:
            m = json.loads(payload)
            if m.get('type') == 'gameState': frames_b.append({pl['name']: pl.get('avatar') for pl in m['state']['players']})
        except Exception: pass
    bb.on('websocket', lambda w: w.on('framereceived', lambda f: _fr(f if isinstance(f, str) else f.get('payload') if isinstance(f, dict) else str(f))))
    a.get_by_text('Mesa AV ' + SUF).first.click(); a.wait_for_timeout(1200)
    lobby_id = a.url.rstrip('/').split('/')[-1]
    bb.goto(f'{FRONT}/convite/{lobby_id}'); bb.wait_for_timeout(2000)
    for pg in (a, bb): pg.get_by_role('button', name='Sentar').click(); pg.wait_for_timeout(500)
    # estado inicial da pose estática: a imagem do dealer carregou e é visível antes de qualquer animação
    idle = a.evaluate("() => { const i = document.querySelector('.dealer-idle'); return i && i.complete && i.naturalWidth > 0 }")
    check('dealer: pose estática carregada antes da animação', idle)
    t_ready = time.time()
    for pg in (a, bb): pg.get_by_role('button', name='Pronto', exact=True).click(); pg.wait_for_timeout(300)
    # início da mão: a animação de distribuição dispara pelo evento existente (handInProgress)
    a.wait_for_selector('[data-testid=dealer-anim]', timeout=8000)
    t_deal = time.time()
    check('dealer: animação de distribuição disparou no início da mão', True)
    a.wait_for_timeout(450); ov0 = a.evaluate(OVERLAP)
    a.screenshot(path=f'{OUT}/dealer_distribuindo_celular.png')
    # joga até o flop e captura os avatares nos assentos
    t0 = time.time(); flop = False
    while time.time() - t0 < 60 and not flop:
        for pg in (a, bb): act(pg)
        flop = a.locator('[data-testid=community-cards] > div').nth(0).locator('.card, [class*=card]').count() > 0 and a.evaluate("() => document.querySelectorAll('[data-testid=community-cards] > div:not(.comm-slot)').length >= 3")
        a.wait_for_timeout(250)
    check('mão chegou ao flop', flop)
    a.wait_for_timeout(1400)
    ov1 = a.evaluate(OVERLAP)
    for tag, ov in (('início da mão', ov0), ('flop', ov1)):
        check(f'dealer não cobre assentos, cartas nem pote ({tag})', not ov.get('hits'), json.dumps(ov.get('hits')))
    sa, sb = a.evaluate(SEATS), bb.evaluate(SEATS)
    check('A vê o avatar de B e o seu', {s['nome']: s['avatar'] for s in sa} == {A: 'blefadora', B: 'cartola'}, json.dumps(sa))
    check('B vê o avatar de A e o seu', {s['nome']: s['avatar'] for s in sb} == {A: 'blefadora', B: 'cartola'})
    check('assentos mantêm nome e saldo visíveis', all(s['nomeVisivel'] and s['fichas'] for s in sa + sb))
    check('cronômetro presente no assento de quem joga', any(s['relogio'] for s in sa + sb), '(na vez de alguém)')
    a.screenshot(path=f'{OUT}/avatares_assentos_celular.png')
    # trocar de retrato com a mesa aberta (a escolha agora fica na área do cliente; aqui vai direto pela API
    # que a tela de Aparência usa): o outro jogador vê ao vivo
    a.evaluate("fetch(location.protocol + '//' + location.hostname + ':3000/api/avatar', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token: localStorage.getItem('pokerToken'), avatar: 'veterano'})})"); t_click = time.time()
    a.wait_for_timeout(700)
    seen_b = bb.evaluate(SEATS)
    while {s['nome']: s['avatar'] for s in seen_b}.get(A) != 'veterano' and time.time() - t_click < 8:
        bb.wait_for_timeout(250); seen_b = bb.evaluate(SEATS)
    print('   últimos quadros de B (avatar de A):', [f.get(A) for f in frames_b[-4:]])
    print('   visibilidade de B:', bb.evaluate('document.visibilityState'), '| avatares no DOM de B:', bb.evaluate("[...document.querySelectorAll('[data-avatar]')].map(e=>e.dataset.avatar)"))
    print('   B viu o novo retrato após', round(time.time() - t_click, 1), 's')
    check('B vê o novo retrato de A ao vivo (veterano)', {s['nome']: s['avatar'] for s in seen_b}.get(A) == 'veterano', json.dumps(seen_b))
    check('escolha salva na conta (/me)', post('/me', {'token': post('/login', {'username': A, 'password': 'senha12345'})['token']})['avatar'] == 'veterano')
    # recarregar: a escolha continua para os dois
    for pg in (a, bb): pg.reload(); pg.wait_for_timeout(2500)
    ra, rb = a.evaluate(SEATS), bb.evaluate(SEATS)
    check('após recarregar, A continua veterano para A e para B', {s['nome']: s['avatar'] for s in ra}.get(A) == 'veterano' and {s['nome']: s['avatar'] for s in rb}.get(A) == 'veterano', json.dumps([ra, rb])[:200])
    check('sem erros de JS', not a.errors and not bb.errors, str(a.errors + bb.errors))
    # movimento reduzido: só a pose estática
    cr = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, reduced_motion='reduce')
    r = login(cr, A); r.goto(f'{FRONT}/convite/{lobby_id}'); r.wait_for_timeout(2500)
    rm = r.evaluate("() => ({ reduzido: document.querySelector('[data-testid=dealer]')?.dataset.reduced, anim: !!document.querySelector('[data-testid=dealer-anim]'), img: !!document.querySelector('.dealer-idle') })")
    check('movimento reduzido: dealer em pose estática, sem animação', rm['reduzido'] == '1' and not rm['anim'] and rm['img'], json.dumps(rm))
    # vídeo: fecha o contexto e corta a janela da distribuição
    t_vid_end = time.time()
    ca.close(); cb.close(); cr.close(); b.close()

vids = glob.glob(VID + '/*.webm')
if vids:
    start = max(0, t_deal - t_ctx - 1.2)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{start:.2f}', '-t', '6', '-i', vids[0], '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', f'{OUT}/dealer_distribuindo.mp4'], check=False)
print('\nRESUMO:', sum(R.values()), 'ok,', sum(1 for v in R.values() if not v), 'falhas', [k for k, v in R.items() if not v])
