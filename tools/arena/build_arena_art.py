"""Gera as miniaturas de mesa (vista de cima) da Arena: 3 feltros x 2 formatos (6 lugares e heads-up). Uso: python tools/arena/build_arena_art.py"""
import os
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'frontend', 'public', 'arena')
FELTS = {  # (centro, borda)
    'azul': ('#2f8f9d', '#14525e'),
    'verde': ('#4f8a33', '#27501a'),
    'dourado': ('#b79a5c', '#7a6330'),
}
W, H = 160, 104
def chair(x, y, w, h, rot=0):
    return (f'<g transform="translate({x} {y}) rotate({rot})"><rect x="{-w/2}" y="{-h/2}" width="{w}" height="{h}" rx="{min(w,h)*0.32:.1f}" fill="url(#leather)" stroke="#1d0f08" stroke-width="1"/>'
            f'<rect x="{-w/2+2}" y="{-h/2+2}" width="{w-4}" height="{h*0.38:.1f}" rx="2" fill="#ffffff" opacity=".12"/></g>')
def studs(cx, cy, rx, ry, n=22):
    import math
    return ''.join(f'<circle cx="{cx+rx*math.cos(2*math.pi*i/n):.1f}" cy="{cy+ry*math.sin(2*math.pi*i/n):.1f}" r="1.5" fill="#e8c978" stroke="#6b4a14" stroke-width=".4"/>' for i in range(n))
def svg(felt, seats):
    c, e = FELTS[felt]
    if seats == 6:
        ch = ''.join([chair(52, 17, 24, 17), chair(108, 17, 24, 17), chair(52, 87, 24, 17, 180), chair(108, 87, 24, 17, 180), chair(11, 52, 17, 24, -90), chair(149, 52, 17, 24, 90)])
    else:
        ch = chair(11, 52, 17, 26, -90) + chair(149, 52, 17, 26, 90)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 5 152 92" role="img" aria-hidden="true">
<defs>
<linearGradient id="leather" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5a3a"/><stop offset="1" stop-color="#4a2a18"/></linearGradient>
<linearGradient id="rail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a6a42"/><stop offset=".5" stop-color="#6b4226"/><stop offset="1" stop-color="#3b2212"/></linearGradient>
<radialGradient id="felt" cx=".5" cy=".42" r=".7"><stop offset="0" stop-color="{c}"/><stop offset="1" stop-color="{e}"/></radialGradient>
</defs>
<rect width="{W}" height="{H}" rx="10" fill="#0b2a6b" opacity=".0"/>
{ch}
<ellipse cx="80" cy="52" rx="64" ry="35" fill="url(#rail)" stroke="#20120a" stroke-width="1.2"/>
{studs(80, 52, 60, 31)}
<ellipse cx="80" cy="52" rx="54" ry="27" fill="url(#felt)" stroke="#1a1208" stroke-width="1"/>
<ellipse cx="80" cy="52" rx="46" ry="21" fill="none" stroke="#f4e5c4" stroke-opacity=".28" stroke-width=".8"/>
</svg>'''
os.makedirs(OUT, exist_ok=True)
for felt in FELTS:
    for seats, tag in ((6, 'six'), (2, 'hu')):
        with open(os.path.join(OUT, f'mesa-{felt}-{tag}.svg'), 'w') as f: f.write(svg(felt, seats))
print('ok', sorted(os.listdir(OUT)))
