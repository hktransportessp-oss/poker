import json,urllib.request,sys
from playwright.sync_api import sync_playwright
API='http://localhost:3000/api'
def post(p,b):
    r=urllib.request.Request(API+p,json.dumps(b).encode(),{'content-type':'application/json'});return json.load(urllib.request.urlopen(r))
out=sys.argv[1]
adm=post('/login',{'username':'Dono','password':'senhaAdmin1'})['token']
rooms=post('/admin/rooms',{'token':adm})['rooms']
room=next((r for r in rooms if r['name']=='Salão Principal'),None) or post('/admin/room-create',{'token':adm,'name':'Salão Principal'})['room']
n='Lobby'+str(__import__('time').time_ns())[-5:]
post('/register',{'username':n,'password':'senha12345','avatar':'mulher'})
u=[x for x in post('/admin/users',{'token':adm})['users'] if x['username']==n][0]
post('/admin/approve',{'token':adm,'userId':u['id'],'roomIds':[room['id']]})
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True).new_page()
    pg.goto('http://localhost:5173'); pg.wait_for_timeout(1200)
    pg.fill('input[placeholder="Nome de usuário"]',n); pg.fill('input[type=password]','senha12345'); pg.keyboard.press('Enter'); pg.wait_for_timeout(2500)
    pg.screenshot(path=out, full_page=True); b.close()
