"""Dealer do Submundo: desenho vetorial parametrizado por pose (mesmo personagem em todos os quadros)."""
import math

SKIN, SKIN_D = '#dcae88', '#b98660'
INK, GRAPHITE, SILVER, SILVER_D = '#1a1210', '#2b1d15', '#F4E5C4', '#cdb98f'
NAVY, NAVY_D, SHIRT = '#12348a', '#0a2468', '#f7eed8'
SPADE = 'M0 -9 C4.5 -4.2 9 -1.8 9 2.2 C9 5.2 6.6 6.8 4.4 6.8 C3 6.8 1.7 6.2 .9 5 L2 11.4 L-2 11.4 L-.9 5 C-1.7 6.2 -3 6.8 -4.4 6.8 C-6.6 6.8 -9 5.2 -9 2.2 C-9 -1.8 -4.5 -4.2 0 -9 Z'

def arm(sx, sy, a1, a2, l1=36, l2=34):
    """Braço de 2 segmentos. Ângulos em graus a partir do 'para baixo'; positivo = para a direita do desenho."""
    ex, ey = sx + l1 * math.sin(math.radians(a1)), sy + l1 * math.cos(math.radians(a1))
    hx, hy = ex + l2 * math.sin(math.radians(a2)), ey + l2 * math.cos(math.radians(a2))
    return (ex, ey), (hx, hy)

# a1, a2 do braço que distribui + posição/ângulo da carta (None = sem carta) por quadro
POSES = [
    dict(a1=-6,  a2=-62,  card=(-18, 6, -8)),       # 0 repouso (a carta de cima ainda no baralho)
    dict(a1=-22, a2=-118, card=(-8, -14, -30)),     # 1 prepara: mão recua com a carta
    dict(a1=24,  a2=58,   card=(10, 5, 15)),        # 2 impulso: braço estica
    dict(a1=32,  a2=72,   card=(18, 10, 30)),       # 3 solta: carta no ar
    dict(a1=36,  a2=80,   card=(22, 22, 45)),       # 4 acompanha: carta longe
    dict(a1=14,  a2=-16,  card=None),               # 5 volta ao repouso
]

def card_svg(x, y, rot, w=17, h=24, alpha=1):
    return (f'<g transform="translate({x:.1f} {y:.1f}) rotate({rot})" opacity="{alpha}">'
            f'<rect x="{-w/2}" y="{-h/2}" width="{w}" height="{h}" rx="2.4" fill="#0a2468" stroke="{SILVER}" stroke-width="1.4"/>'
            f'<g transform="scale(.42)" fill="{SILVER}"><path d="{SPADE}"/></g></g>')

def dealer_svg(pose=0, size=192):
    P = POSES[pose]
    sx, sy = 128, 112   # ombro do braço que distribui
    (ex, ey), (hx, hy) = arm(sx, sy, P['a1'], P['a2'])
    lsx, lsy = 60, 112  # ombro do braço de apoio
    (lex, ley), (lhx, lhy) = arm(lsx, lsy, 10, 58, 36, 30)
    # baralho sobre a mesa, à esquerda
    deck = ''.join(f'<rect x="{34 - i*0.6}" y="{170 - i*2.2}" width="26" height="9" rx="2" fill="#0a2468" stroke="{SILVER_D}" stroke-width="1"/>' for i in range(3))
    card = ''
    if P['card']:
        cx, cy, rot = P['card']
        card = card_svg(hx + cx * (0.35 if pose == 0 else 1) , hy + cy, rot, alpha=0.95 if pose != 4 else 0.8)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="-16 0 232 192">
  <defs><linearGradient id="vest" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a43a8"/><stop offset="1" stop-color="#0a2468"/></linearGradient></defs>
  <!-- torso: camisa + colete grafite -->
  <path d="M26 192 C26 138 52 104 96 104 C140 104 166 138 166 192 Z" fill="#f7eed8"/>
  <path d="M42 192 C42 142 62 112 82 108 L96 150 L110 108 C130 112 150 142 150 192 Z" fill="url(#vest)" stroke="{SILVER_D}" stroke-width="1.2"/>
  <path d="M82 108 L96 150 L110 108" fill="none" stroke="{SILVER}" stroke-width="2.2" stroke-linejoin="round"/>
  <g transform="translate(72 150) scale(1.15)" fill="{SILVER}"><path d="{SPADE}"/></g>
  <circle cx="96" cy="164" r="1.8" fill="{SILVER}"/><circle cx="96" cy="176" r="1.8" fill="{SILVER}"/>
  <!-- pescoço e gravata borboleta -->
  <rect x="86" y="86" width="20" height="24" rx="7" fill="{SKIN_D}"/>
  <path d="M96 108 L82 101 L82 115 Z M96 108 L110 101 L110 115 Z" fill="#0a2468"/><circle cx="96" cy="108" r="3.4" fill="{SILVER_D}"/>
  <!-- cabeça -->
  <ellipse cx="96" cy="58" rx="23" ry="27" fill="{SKIN}"/>
  <path d="M73 52 C71 28 85 22 96 22 C107 22 121 28 119 52 C116 40 108 36 96 36 C84 36 76 40 73 52 Z" fill="{GRAPHITE}"/>
  <!-- viseira de crupiê -->
  <path d="M70 46 C80 30 112 30 122 46 L124 50 C112 44 80 44 68 50 Z" fill="#0a2468" stroke="{SILVER}" stroke-width="1.6"/>
  <path d="M74 45 C84 36 108 36 118 45" fill="none" stroke="{SILVER_D}" stroke-width="1.2"/>
  <ellipse cx="86.5" cy="62" rx="2.6" ry="3" fill="{INK}"/><ellipse cx="105.5" cy="62" rx="2.6" ry="3" fill="{INK}"/>
  <path d="M82 55.4 Q86.5 52.6 91 55" stroke="{INK}" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M101 55 Q105.5 52.6 110 55.4" stroke="{INK}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  <path d="M88 74 Q96 80 104 74" stroke="#8a4a40" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  <!-- braço de apoio (mão no baralho) -->
  <path d="M{lsx} {lsy} L{lex:.1f} {ley:.1f}" stroke="#f7eed8" stroke-width="19" stroke-linecap="round"/>
  <path d="M{lex:.1f} {ley:.1f} L{lhx:.1f} {lhy:.1f}" stroke="{SKIN}" stroke-width="13" stroke-linecap="round"/>
  <circle cx="{lhx:.1f}" cy="{lhy:.1f}" r="7.5" fill="{SKIN}"/>
  {deck}
  <!-- braço que distribui -->
  <path d="M{sx} {sy} L{ex:.1f} {ey:.1f}" stroke="#f7eed8" stroke-width="19" stroke-linecap="round"/>
  <path d="M{ex-5:.1f} {ey:.1f} a5 5 0 0 1 10 0" stroke="{SILVER}" stroke-width="2" fill="none" transform="rotate({P['a1']} {ex:.1f} {ey:.1f})"/>
  <path d="M{ex:.1f} {ey:.1f} L{hx:.1f} {hy:.1f}" stroke="{SKIN}" stroke-width="13" stroke-linecap="round"/>
  <circle cx="{hx:.1f}" cy="{hy:.1f}" r="7.5" fill="{SKIN}"/>
  {card}
</svg>'''
