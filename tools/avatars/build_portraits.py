"""Retratos semirrealistas (vetor) dos jogadores do Submundo. 12 adultos originais, mesmo enquadramento (busto, 128x128).
Uso: python3 tools/avatars/build_portraits.py   ->  frontend/public/avatars/<id>.svg
Cada retrato é um arquivo próprio: o navegador baixa só os que aparecem na tela."""
import os

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'frontend', 'public', 'avatars')

SKIN = {
    'claro':   dict(hi='#f6dcc8', base='#e6bb9b', sh='#b98462', blush='#d98c80'),
    'sardas':  dict(hi='#fae3d4', base='#efc7ac', sh='#c9917a', blush='#e29a8c'),
    'oliva':   dict(hi='#e9c19a', base='#d1a176', sh='#98693f', blush='#c4806a'),
    'moreno':  dict(hi='#d9a77e', base='#bb8559', sh='#7f522f', blush='#b0705a'),
    'negro':   dict(hi='#a8714c', base='#84552f', sh='#4f301b', blush='#8c4f3a'),
    'asiatico':dict(hi='#f3d6b4', base='#e0b68c', sh='#ac7f59', blush='#d68f80'),
}
EYE = dict(castanho='#4a2f1d', escuro='#241711', verde='#4d7a52', azul='#5c7a94', mel='#7d5a2a')

def grad(id_, c1, c2, x1=0, y1=0, x2=1, y2=1):
    return f'<linearGradient id="{id_}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient>'

def face(sk, age=40, jaw=1.0, nose=1.0, eyes='amendoado', eye='castanho', lip='#b5675c', lipfull=1.0, smile=0.0,
         brow='#2a1c15', browtilt=0, freckles=False, stubble=None, brow_w=1.0):
    S = SKIN[sk]; ec = EYE[eye]
    cx = 64
    j = jaw
    # cabeça
    head = (f'M64 25 C{64+17*j:.1f} 25 {64+23*j:.1f} 37 {64+22*j:.1f} 52 C{64+21*j:.1f} 67 {64+16*j:.1f} 80 64 86 '
            f'C{64-16*j:.1f} 80 {64-21*j:.1f} 67 {64-22*j:.1f} 52 C{64-23*j:.1f} 37 {64-17*j:.1f} 25 64 25 Z')
    wr = min(1.0, max(0.0, (age - 38) / 30))   # rugas
    o = []
    # pescoço
    nk = [f'<path d="M53 76 L52 106 L76 106 L75 76 Z" fill="url(#neck)"/>',
          f'<path d="M53 82 C58 92 70 92 75 82 L75 76 L53 76 Z" fill="{S["sh"]}" opacity=".55"/>']
    # orelhas
    for sx in (-1, 1):
        ex = 64 + sx * 22.5 * j
        o.append(f'<ellipse cx="{ex:.1f}" cy="56" rx="3.6" ry="6.6" fill="{S["base"]}"/><ellipse cx="{ex - sx*0.4:.1f}" cy="56.5" rx="1.7" ry="4" fill="{S["sh"]}" opacity=".55"/>')
    o.append(f'<path d="{head}" fill="url(#face)"/>')
    # luz e sombra suaves do rosto
    o.append(f'<ellipse cx="{64-8*j:.1f}" cy="45" rx="14" ry="9" fill="{S["hi"]}" opacity=".45"/>')
    o.append(f'<path d="M{64+22*j:.1f} 52 C{64+21*j:.1f} 67 {64+16*j:.1f} 80 64 86 C{64+8*j:.1f} 80 {64+14*j:.1f} 66 {64+14*j:.1f} 50 Z" fill="{S["sh"]}" opacity=".30"/>')
    for sx in (-1, 1):
        o.append(f'<ellipse cx="{64+sx*13*j:.1f}" cy="65" rx="6.4" ry="4.4" fill="{S["blush"]}" opacity=".18"/>')
    # olhos
    for sx in (-1, 1):
        x = 64 + sx * 9.2
        y = 52.5
        if eyes == 'asiatico':
            w, h = 6.2, 2.7; slant = -sx * -0.9
        else:
            w, h = 6.0, 3.3; slant = 0
        o.append(f'<ellipse cx="{x:.1f}" cy="{y-2.2:.1f}" rx="{w+1.2}" ry="3" fill="{S["sh"]}" opacity=".22"/>')
        o.append(f'<path d="M{x-w:.1f} {y+slant:.1f} Q{x:.1f} {y-h*2:.1f} {x+w:.1f} {y-slant:.1f} Q{x:.1f} {y+h*0.9:.1f} {x-w:.1f} {y+slant:.1f} Z" fill="#f3ede6"/>')
        o.append(f'<clipPath id="e{int(sx>0)}"><path d="M{x-w:.1f} {y+slant:.1f} Q{x:.1f} {y-h*2:.1f} {x+w:.1f} {y-slant:.1f} Q{x:.1f} {y+h*0.9:.1f} {x-w:.1f} {y+slant:.1f} Z"/></clipPath>')
        o.append(f'<g clip-path="url(#e{int(sx>0)})"><circle cx="{x:.1f}" cy="{y-0.4:.1f}" r="{2.7 if eyes!="asiatico" else 2.4}" fill="{ec}"/><circle cx="{x:.1f}" cy="{y-0.4:.1f}" r="1.2" fill="#0d0907"/><circle cx="{x-0.9:.1f}" cy="{y-1.3:.1f}" r=".7" fill="#fff" opacity=".9"/></g>')
        o.append(f'<path d="M{x-w-0.3:.1f} {y+slant:.1f} Q{x:.1f} {y-h*2.1:.1f} {x+w+0.3:.1f} {y-slant:.1f}" fill="none" stroke="#1d130e" stroke-width="1.5" stroke-linecap="round"/>')
        if eyes != 'asiatico':
            o.append(f'<path d="M{x-w+1:.1f} {y-h*1.5:.1f} Q{x:.1f} {y-h*2.7:.1f} {x+w-1:.1f} {y-h*1.5:.1f}" fill="none" stroke="{S["sh"]}" stroke-width=".7" opacity=".7"/>')
        # sobrancelhas
        by = 44.6 + browtilt * 0
        a, b = (x - 6.4, x + 6.4)
        tilt = 1.0 * browtilt * sx
        o.append(f'<path d="M{a:.1f} {by + (0.8 if sx>0 else -0.2) + tilt*0:.1f} Q{x:.1f} {by-2.8:.1f} {b:.1f} {by + (-0.2 if sx>0 else 0.8):.1f}" fill="none" stroke="{brow}" stroke-width="{2.1*brow_w:.1f}" stroke-linecap="round"/>')
    # nariz
    n = nose
    o.append(f'<path d="M64 50 L64 63" stroke="{S["hi"]}" stroke-width="1.6" opacity=".55" stroke-linecap="round"/>')
    o.append(f'<path d="M{64-4.2*n:.1f} 66.5 Q{64-3.2*n:.1f} 69.5 64 69.6 Q{64+3.2*n:.1f} 69.5 {64+4.2*n:.1f} 66.5" fill="none" stroke="{S["sh"]}" stroke-width="1.5" stroke-linecap="round" opacity=".85"/>')
    o.append(f'<path d="M{64+3.4*n:.1f} 56 Q{64+5.2*n:.1f} 64 {64+4.2*n:.1f} 66" fill="none" stroke="{S["sh"]}" stroke-width="1.3" opacity=".5" stroke-linecap="round"/>')
    o.append(f'<ellipse cx="64" cy="66" rx="2.4" ry="1.5" fill="{S["hi"]}" opacity=".5"/>')
    # boca
    my = 75.6
    up = 1.5 * lipfull; lo = 2.3 * lipfull
    sm = smile
    o.append(f'<path d="M{64-7.2:.1f} {my-sm:.1f} Q{64-3.6:.1f} {my-up-1:.1f} 64 {my-up+0.4:.1f} Q{64+3.6:.1f} {my-up-1:.1f} {64+7.2:.1f} {my-sm:.1f} Q64 {my+0.6:.1f} {64-7.2:.1f} {my-sm:.1f} Z" fill="{lip}"/>')
    o.append(f'<path d="M{64-6.8:.1f} {my-sm+0.2:.1f} Q64 {my+lo+1.2:.1f} {64+6.8:.1f} {my-sm+0.2:.1f} Q64 {my+0.4:.1f} {64-6.8:.1f} {my-sm+0.2:.1f} Z" fill="{lip}"/>')
    o.append(f'<path d="M{64-6.8:.1f} {my-sm+0.2:.1f} Q64 {my+1.1:.1f} {64+6.8:.1f} {my-sm+0.2:.1f}" fill="none" stroke="#2b100c" stroke-width="1" opacity=".75" stroke-linecap="round"/>')
    o.append(f'<ellipse cx="64" cy="{my+lo*0.7:.1f}" rx="2.6" ry=".8" fill="#fff" opacity=".28"/>')
    o.append(f'<path d="M{64-3.5:.1f} {my+lo+3:.1f} Q64 {my+lo+4.4:.1f} {64+3.5:.1f} {my+lo+3:.1f}" fill="none" stroke="{S["sh"]}" stroke-width="1" opacity=".35" stroke-linecap="round"/>')
    if wr > 0:
        a = 0.18 + 0.4 * wr
        o.append(f'<g fill="none" stroke="{S["sh"]}" stroke-width=".9" opacity="{a:.2f}" stroke-linecap="round">'
                 f'<path d="M{64-9:.1f} 37 Q64 34.5 {64+9:.1f} 37"/><path d="M{64-7:.1f} 40 Q64 38.2 {64+7:.1f} 40"/>'
                 f'<path d="M{64-13:.1f} 66 Q{64-15:.1f} 72 {64-10:.1f} 77"/><path d="M{64+13:.1f} 66 Q{64+15:.1f} 72 {64+10:.1f} 77"/>'
                 f'<path d="M{64-10:.1f} 55 q-2 2 -1 4"/><path d="M{64+10:.1f} 55 q2 2 1 4"/></g>')
    if freckles:
        pts = [(55, 61), (58, 63), (52, 64), (60, 60), (73, 61), (70, 63), (76, 64), (68, 60), (57, 66), (71, 66), (53, 58), (75, 58)]
        o.append('<g fill="#b9704f" opacity=".5">' + ''.join(f'<circle cx="{x}" cy="{y}" r=".7"/>' for x, y in pts) + '</g>')
    if stubble:
        o.append(f'<path d="M{64-17*j:.1f} 64 C{64-16*j:.1f} 78 {64-9*j:.1f} 85 64 86 C{64+9*j:.1f} 85 {64+16*j:.1f} 78 {64+17*j:.1f} 64 C{64+10*j:.1f} 70 {64+8*j:.1f} 72 64 72 C{64-8*j:.1f} 72 {64-10*j:.1f} 70 {64-17*j:.1f} 64 Z" fill="{stubble}" opacity=".30"/>')
    defs = (grad('face', S['hi'], S['base'], 0.15, 0.0, 0.85, 1.0).replace('</linearGradient>', f'<stop offset="1" stop-color="{S["sh"]}"/></linearGradient>').replace('<stop offset="1" stop-color="%s"/><stop' % S['base'], '<stop offset=".55" stop-color="%s"/><stop' % S['base'], 1)
            + grad('neck', S['base'], S['sh'], 0, 0, 0, 1))
    return defs, ''.join(nk), ''.join(o)

def svg(bg, defs, body, neck='', front_hair='', back_hair='', clothes='', extras='', body_extras=''):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 1 108 108" role="img" aria-hidden="true">'
            f'<defs>{grad("bg", bg[0], bg[1], 0, 0, 0, 1)}{defs}</defs>'
            f'<rect width="128" height="128" fill="url(#bg)"/>'
            f'<ellipse cx="64" cy="64" rx="60" ry="46" fill="#ffffff" opacity=".05"/>'
            f'{back_hair}{neck}<g transform="translate(0 -8)">{clothes}{body_extras}</g>{body}{front_hair}{extras}</svg>')

def torso(c1, c2, collar=''):
    return (f'<defs>{grad("cl", c1, c2, 0, 0, 0, 1)}</defs>'
            f'<path d="M6 128 C6 108 30 98 64 98 C98 98 122 108 122 128 Z" fill="url(#cl)"/>'
            f'<path d="M6 128 C6 108 30 98 64 98 C98 98 122 108 122 128 Z" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="1"/>' + collar)

def hair_grad(id_, c, hi):
    return grad(id_, hi, c, 0, 0, 0.6, 1)

# ---------- cabelos ----------
def cap_hair(c, hi, part=True, volume=0):
    d = (f'<defs>{hair_grad("hr", c, hi)}</defs>'
         f'<path d="M41 54 C37 {32-volume} 48 {17-volume} 65 {17-volume} C82 {17-volume} 91 {31-volume} 87 54 C86 44 82 36 72 33 C62 31 48 34 41 54 Z" fill="url(#hr)"/>')
    if part:
        d += f'<path d="M58 22 C64 28 74 31 86 40" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="1.2"/><path d="M48 30 C56 25 68 24 78 28" fill="none" stroke="{hi}" stroke-opacity=".5" stroke-width="1"/>'
    return d

def fade_hair(c, hi):
    return (f'<defs>{hair_grad("hr", c, hi)}</defs>'
            f'<path d="M42 52 C40 34 50 24 64 24 C78 24 88 34 86 52 C85 43 80 36 64 35 C48 36 43 43 42 52 Z" fill="url(#hr)"/>')

def curls_hair(c, hi):
    pts = [(46, 38, 8), (54, 29, 8.5), (65, 25, 9), (76, 29, 8.5), (84, 38, 8), (44, 48, 6), (86, 48, 6), (58, 33, 7), (71, 33, 7)]
    return f'<defs>{hair_grad("hr", c, hi)}</defs>' + ''.join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="url(#hr)"/>' for x, y, r in pts)

def swept_hair(c, hi):
    return (f'<defs>{hair_grad("hr", c, hi)}</defs>'
            f'<path d="M40 52 C34 30 48 14 68 15 C88 16 96 32 87 52 C86 42 82 34 70 31 C58 29 46 34 40 52 Z" fill="url(#hr)"/>'
            f'<path d="M48 30 C58 21 74 20 84 30" fill="none" stroke="{hi}" stroke-opacity=".55" stroke-width="1.2"/>')

def grey_short(c, hi):
    return (f'<defs>{hair_grad("hr", c, hi)}</defs>'
            f'<path d="M41 54 C38 36 47 24 64 23 C81 24 90 36 87 54 C86 46 83 40 78 37 C74 33 68 31 64 32 C60 31 54 33 50 37 C45 40 42 46 41 54 Z" fill="url(#hr)"/>')

def bun_hair(c, hi):
    back = f'<defs>{hair_grad("hr", c, hi)}</defs><circle cx="64" cy="15" r="9" fill="url(#hr)"/>'
    front = (f'<path d="M41 56 C37 33 48 20 64 20 C80 20 91 33 87 56 C86 42 78 33 64 33 C50 33 42 42 41 56 Z" fill="url(#hr)"/>'
             f'<path d="M48 28 C58 22 70 22 80 28" fill="none" stroke="{hi}" stroke-opacity=".5" stroke-width="1"/>')
    return back, front

def long_wavy(c, hi, length=118):
    back = (f'<defs>{hair_grad("hr", c, hi)}</defs>'
            f'<path d="M38 50 C30 70 36 {length-20} 28 {length} L100 {length} C92 {length-20} 98 70 90 50 C88 28 76 18 64 18 C52 18 40 28 38 50 Z" fill="url(#hr)"/>')
    front = (f'<path d="M40 56 C36 34 48 20 66 20 C84 21 92 36 88 58 C87 46 80 36 66 34 C56 33 46 40 40 56 Z" fill="url(#hr)"/>'
             f'<path d="M44 40 C50 30 62 28 74 32" fill="none" stroke="{hi}" stroke-opacity=".5" stroke-width="1.2"/>')
    return back, front

def bob(c, hi):
    back = (f'<defs>{hair_grad("hr", c, hi)}</defs>'
            f'<path d="M36 58 C32 30 46 17 64 17 C82 17 96 30 92 58 C93 76 90 86 86 90 L42 90 C38 86 35 76 36 58 Z" fill="url(#hr)"/>')
    front = (f'<path d="M41 60 C38 34 50 22 66 22 C84 24 91 38 87 60 C86 46 78 36 64 35 C52 35 44 44 41 60 Z" fill="url(#hr)"/>'
             f'<path d="M46 34 C54 27 68 25 80 30" fill="none" stroke="{hi}" stroke-opacity=".6" stroke-width="1.2"/>')
    return back, front

def beard(c, hi, mustache_only=False):
    if mustache_only:
        return f'<path d="M52 71 C56 68 60 69 64 71 C68 69 72 68 76 71 C74 75 68 74 64 73 C60 74 54 75 52 71 Z" fill="{c}"/>'
    return (f'<defs>{hair_grad("bd", c, hi)}</defs>'
            f'<path d="M43 60 C42 80 52 92 64 92 C76 92 86 80 85 60 C83 70 79 72 76 71 C72 69 68 71 64 72 C60 71 56 69 52 71 C49 72 45 70 43 60 Z" fill="url(#bd)"/>'
            f'<path d="M57 79 Q64 83 71 79" fill="none" stroke="#7a2b24" stroke-width="2" stroke-linecap="round" opacity=".0"/>')

def glasses(kind='rect', col='#1b1b1f'):
    if kind == 'round':
        return (f'<g fill="#9fd4ff" fill-opacity=".10" stroke="{col}" stroke-width="1.6"><circle cx="54.8" cy="52" r="8.6"/><circle cx="73.2" cy="52" r="8.6"/></g>'
                f'<path d="M63.4 51 Q64 50 64.6 51" stroke="{col}" stroke-width="1.5" fill="none"/><path d="M46.2 51 L41 49 M81.8 51 L87 49" stroke="{col}" stroke-width="1.5"/>')
    return (f'<g fill="#9fd4ff" fill-opacity=".10" stroke="{col}" stroke-width="1.7"><rect x="46" y="46.5" width="17" height="11" rx="2.6"/><rect x="65" y="46.5" width="17" height="11" rx="2.6"/></g>'
            f'<path d="M63 50 L65 50" stroke="{col}" stroke-width="1.5"/><path d="M46 49.5 L41 48 M82 49.5 L87 48" stroke="{col}" stroke-width="1.5"/>')

def build():
    os.makedirs(OUT, exist_ok=True)
    P = {}
    # 1 estrategista: homem ~40, cabelo castanho repartido, óculos retangulares, terno grafite e gravata prata
    d, nk, f = face('claro', age=40, jaw=1.02, nose=1.0, eye='castanho', lip='#b06a5c', smile=0.8, brow='#2b1d16', stubble='#3b2b22')
    P['estrategista'] = svg(('#20242b', '#101216'), d,
        f, front_hair=cap_hair('#33241b', '#6a4d3a') + glasses('rect'),
        clothes=torso('#3a3f48', '#1c1f25',
            '<path d="M64 98 L50 128 L64 112 L78 128 Z" fill="#eceef0"/><path d="M60.5 104 L67.5 104 L69 124 L64 128 L59 124 Z" fill="#aeb4bd"/><path d="M64 98 L47 104 L52 128 L58 110 Z M64 98 L81 104 L76 128 L70 110 Z" fill="#2a2e35"/>'))
    # 2 dama: mulher ~45, coque escuro, batom vinho, vestido preto com broche de espadas
    d, nk, f = face('claro', age=44, jaw=0.94, nose=0.92, eye='escuro', lip='#7d2630', lipfull=1.1, smile=0.6, brow='#1d1511', brow_w=0.9)
    back, front = bun_hair('#1d1814', '#4a403a')
    P['dama'] = svg(('#262a33', '#12141a'), d, f, neck=nk, front_hair=front, back_hair=back,
        body_extras='<g transform="translate(86 108) scale(.55)" fill="#d9dde2"><path d="M0 -9 C4.5 -4.2 9 -1.8 9 2.2 C9 5.2 6.6 6.8 4.4 6.8 C3 6.8 1.7 6.2 .9 5 L2 11.4 L-2 11.4 L-.9 5 C-1.7 6.2 -3 6.8 -4.4 6.8 C-6.6 6.8 -9 5.2 -9 2.2 C-9 -1.8 -4.5 -4.2 0 -9Z"/></g>',
        extras='<ellipse cx="41.2" cy="63" rx="1.8" ry="2.6" fill="#e8ecef"/><ellipse cx="86.8" cy="63" rx="1.8" ry="2.6" fill="#e8ecef"/>',
        clothes=torso('#23262c', '#101114', '<path d="M46 100 C52 110 76 110 82 100 L82 104 C74 114 54 114 46 104 Z" fill="#14151a"/>'))
    # 3 veterano: homem ~63, cabelo e barba grisalhos, cardigã marinho
    d, nk, f = face('moreno', age=63, jaw=1.06, nose=1.1, eye='castanho', lip='#9a5a4c', smile=0.2, brow='#9a9da3', brow_w=1.25)
    P['veterano'] = svg(('#1f2630', '#0f1217'), d, f, neck=nk, front_hair=grey_short('#b9bcc2', '#e7e9ec') + beard('#aeb1b7', '#e0e2e6'),
        clothes=torso('#1f3350', '#0f1b2e', '<path d="M64 98 L64 128" stroke="#0a111d" stroke-width="2"/><circle cx="64" cy="108" r="1.6" fill="#d9c9a2"/><circle cx="64" cy="118" r="1.6" fill="#d9c9a2"/><path d="M48 100 L64 112 L80 100" fill="#e8dfc8" opacity=".9"/>'))
    # 4 sombra: pessoa de capuz, rosto na sombra (adulta, pele morena)
    d, nk, f = face('moreno', age=35, jaw=1.0, nose=1.0, eye='escuro', lip='#8e5546', smile=-0.2, brow='#14100e')
    hood_back = '<defs>' + grad('hd', '#2b2f37', '#0e1014', 0, 0, 0, 1) + '</defs><path d="M30 128 C24 80 32 24 64 16 C96 24 104 80 98 128 Z" fill="url(#hd)"/>'
    hood_front = ('<path d="M38 60 C34 30 46 17 64 17 C82 17 94 30 90 60 C88 40 80 30 64 30 C48 30 40 40 38 60 Z" fill="#171a1f"/>'
                  '<path d="M40 52 C44 38 54 32 64 32 C74 32 84 38 88 52 L84 54 C80 42 72 38 64 38 C56 38 48 42 44 54 Z" fill="#000" opacity=".5"/>'
                  '<path d="M40 70 C46 90 58 98 64 98 C70 98 82 90 88 70 C84 80 76 86 64 86 C52 86 44 80 40 70 Z" fill="#0c0e11" opacity=".55"/>')
    P['sombra'] = svg(('#1a1d23', '#0b0c0f'), d, f, neck=nk, front_hair=hood_front, back_hair=hood_back,
        clothes=torso('#1b1e24', '#0b0c0f'))
    # 5 blefadora: mulher ~35, cabelo longo ondulado castanho, jaqueta bordô, argolas douradas
    d, nk, f = face('oliva', age=34, jaw=0.96, nose=0.95, eye='mel', lip='#9b3a3f', lipfull=1.2, smile=1.4, brow='#2a1a12')
    back, front = long_wavy('#3a2216', '#7a4d30')
    P['blefadora'] = svg(('#2a1f28', '#120d12'), d, f, neck=nk, front_hair=front, back_hair=back,
        extras='<g fill="none" stroke="#d9b45a" stroke-width="1.6"><circle cx="41.5" cy="68" r="3.8"/><circle cx="86.5" cy="68" r="3.8"/></g>',
        clothes=torso('#5b1f2e', '#2b0d16', '<path d="M64 98 L52 112 L64 128 L76 112 Z" fill="#e8d9b8" opacity=".92"/><path d="M52 98 L64 118 L76 98" fill="none" stroke="#2b0d16" stroke-width="1.4"/>'))
    # 6 cartola: homem ~50, cartola, bigode, fraque, camisa creme
    d, nk, f = face('claro', age=50, jaw=1.0, nose=1.05, eye='azul', lip='#a3665a', smile=0.5, brow='#4b3a2c', brow_w=1.2)
    hat_back = ('<defs>' + grad('ht', '#2d3138', '#0d0e11', 0, 0, 0, 1) + '</defs>'
                '<g transform="translate(0 3)"><ellipse cx="64" cy="33" rx="34" ry="6" fill="url(#ht)"/>'
                '<path d="M45 33 L47 4 C56 1 72 1 81 4 L83 33 Z" fill="url(#ht)"/>'
                '<path d="M46 27 L82 27 L82.6 32 L45.4 32 Z" fill="#d7c9a0"/></g>')
    P['cartola'] = svg(('#22252c', '#0e1014'), d, f, neck=nk,
        front_hair='<path d="M42 50 C41 40 45 35 50 33 L42 33 Z M86 50 C87 40 83 35 78 33 L86 33 Z" fill="#4b3a2c"/>' + beard('#4b3a2c', '#7b6652', mustache_only=True),
        back_hair=hat_back,
        clothes=torso('#202328', '#0c0d10', '<path d="M64 98 L52 128 L64 116 L76 128 Z" fill="#f0e6cd"/><path d="M58 100 L64 108 L70 100 L64 98 Z" fill="#14151a"/><path d="M64 98 L46 104 L52 128 L56 112 Z M64 98 L82 104 L76 128 L72 112 Z" fill="#17191d"/>'))
    # 7 banqueiro: homem ~38, pele negra, barba curta aparada, cabelo baixo, terno azul-marinho e lenço creme
    d, nk, f = face('negro', age=38, jaw=1.04, nose=1.15, eye='escuro', lip='#6b3328', lipfull=1.25, smile=0.9, brow='#140d09', stubble='#0e0907')
    P['banqueiro'] = svg(('#1b2840', '#0b111d'), d, f, neck=nk, front_hair=fade_hair('#120c09', '#3a2a20') + beard('#150e0b', '#2f231b').replace('<path d="M57', '<path d="M57').replace('fill="url(#bd)"', 'fill="url(#bd)" opacity=".92"'),
        clothes=torso('#173366', '#0a1a38', '<path d="M64 98 L50 128 L64 112 L78 128 Z" fill="#f4e5c4"/><path d="M64 98 L47 104 L52 128 L58 110 Z M64 98 L81 104 L76 128 L70 110 Z" fill="#102a58"/><path d="M80 112 L88 110 L88 118 L80 120 Z" fill="#f4e5c4"/>'))
    # 8 diplomata: mulher ~56, pele negra, cachos curtos com fios grisalhos, óculos redondos, blazer esmeralda
    d, nk, f = face('negro', age=56, jaw=0.98, nose=1.1, eye='castanho', lip='#7b3b35', lipfull=1.2, smile=0.8, brow='#2a2420')
    P['diplomata'] = svg(('#183029', '#0a1512'), d, f, neck=nk, front_hair=curls_hair('#4a4642', '#bdb9b2') + glasses('round', '#c9a24a'),
        extras='<g fill="#f4e5c4"><circle cx="41.5" cy="64" r="1.7"/><circle cx="86.5" cy="64" r="1.7"/></g>',
        clothes=torso('#0f6b4c', '#073a29', '<path d="M64 98 L50 128 L64 110 L78 128 Z" fill="#f3ead2"/><path d="M64 98 L46 106 L52 128 L58 108 Z M64 98 L82 106 L76 128 L70 108 Z" fill="#0a523a"/>'))
    # 9 apostador: homem ~28, traços asiáticos, cabelo preto penteado para trás, barba rala, jaqueta de couro
    d, nk, f = face('asiatico', age=28, jaw=0.98, nose=0.9, eyes='asiatico', eye='escuro', lip='#a96a5a', smile=1.0, brow='#0f0b09', stubble='#1a1310')
    P['apostador'] = svg(('#241e2a', '#100c14'), d, f, neck=nk, front_hair=swept_hair('#0c0908', '#3b322d'),
        clothes=torso('#2b2420', '#120e0c', '<path d="M64 98 L56 128 M64 98 L72 128" stroke="#0a0807" stroke-width="2"/><path d="M40 106 C44 112 46 120 46 128" stroke="#4b3d34" stroke-width="1.2" fill="none"/><path d="M50 100 L64 114 L78 100" fill="#e9dfc9" opacity=".85"/>'))
    # 10 ruiva: mulher ~30, sardas, cabelo ruivo ondulado médio, olhos verdes, casaco marinho
    d, nk, f = face('sardas', age=30, jaw=0.94, nose=0.9, eye='verde', lip='#b5555a', lipfull=1.1, smile=1.3, brow='#7a3a1e', freckles=True, brow_w=0.9)
    back, front = long_wavy('#a2441e', '#d9743a', length=100)
    P['ruiva'] = svg(('#1d2a3d', '#0c121b'), d, f, neck=nk, front_hair=front, back_hair=back,
        clothes=torso('#1c3560', '#0c1a33', '<path d="M64 98 L54 128" stroke="#0a1426" stroke-width="2"/><path d="M52 100 L64 116 L76 100" fill="#f4e5c4" opacity=".9"/>'))
    # 11 capitão: homem ~48, careca, bigode, pele oliva, gola alta marinho
    d, nk, f = face('oliva', age=48, jaw=1.08, nose=1.1, eye='escuro', lip='#8d523f', smile=0.3, brow='#1f1713', brow_w=1.25)
    P['capitao'] = svg(('#1a2a3a', '#0a1119'), d, f, neck=nk,
        front_hair=beard('#1f1713', '#4a3a2f', mustache_only=True) + '<path d="M42 52 C41 42 44 38 47 36 C45 42 44 47 43 54 Z M86 52 C87 42 84 38 81 36 C83 42 84 47 85 54 Z" fill="#2a1f19" opacity=".9"/>',
        clothes=torso('#17305a', '#0a1830', '<path d="M46 99 C50 106 78 106 82 99 L82 110 C76 116 52 116 46 110 Z" fill="#1d3d72"/><path d="M52 112 L76 112" stroke="#f4e5c4" stroke-width="1.6"/>'))
    # 12 madame: mulher ~66, pele morena clara, cabelo prateado em corte chanel, colar de pérolas, blusa creme
    d, nk, f = face('oliva', age=66, jaw=0.96, nose=0.95, eye='castanho', lip='#a1363f', lipfull=1.0, smile=0.7, brow='#a9a7a4')
    back, front = bob('#c9ccd2', '#f1f2f4')
    pearls = ''.join(f'<circle cx="{x}" cy="{y}" r="2.1" fill="#f6f1e6" stroke="#cfc6b0" stroke-width=".5"/>' for x, y in [(48, 103), (51, 107), (55, 110), (60, 112), (64, 113), (68, 112), (73, 110), (77, 107), (80, 103)])
    P['madame'] = svg(('#2a2230', '#120e15'), d, f, neck=nk, front_hair=front, back_hair=back, body_extras=pearls,
        clothes=torso('#f1e7cf', '#cfc2a2', '<path d="M52 98 C56 106 72 106 76 98" fill="none" stroke="#b7a982" stroke-width="1.2"/>'))
    for k, v in P.items():
        with open(os.path.join(OUT, f'{k}.svg'), 'w') as fh:
            fh.write(v)
    return P

if __name__ == '__main__':
    P = build()
    print('ok', len(P), {k: len(v) for k, v in P.items()})
