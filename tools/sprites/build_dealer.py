"""Sprite Pipeline do dealer (fluxo da skill sprite-pipeline):
1) quadro-semente aprovado (pose 0)  2) tira inteira de uma vez em lotes de 256px
3) normalização com UMA escala e UMA âncora (base-centro)  4) quadro 1 travado na semente
5) folha de pré-visualização.   Uso: python3 tools/sprites/build_dealer.py"""
import io, os, sys
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from dealer_svg import dealer_svg, POSES

OUT = 'frontend/public/dealer'
PREVIEW = 'docs/screenshots/submundo-estilo'
N, SLOT, FRAME = len(POSES), 256, 192
os.makedirs(OUT, exist_ok=True)

def render_raw():
    """Tira bruta: N slots de 256px com fundo transparente (renderizados a 1.333x)."""
    strip = Image.new('RGBA', (SLOT * N, SLOT), (0, 0, 0, 0))
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_context(viewport={'width': 256, 'height': 256}).new_page()
        for i in range(N):
            svg = dealer_svg(i, size=SLOT)
            pg.set_content(f'<body style="margin:0;background:transparent">{svg}</body>')
            im = Image.open(io.BytesIO(pg.screenshot(omit_background=True))).convert('RGBA')
            strip.paste(im, (i * SLOT, 0))
        b.close()
    return strip

def bbox(im):
    return im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()

def normalize(raw, lock_first=True):
    frames = [raw.crop((i * SLOT, 0, (i + 1) * SLOT, SLOT)) for i in range(N)]
    boxes = [bbox(f) for f in frames]
    ux0, uy0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    ux1, uy1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    pad = 4
    scale = min((FRAME - 2 * pad) / (ux1 - ux0), (FRAME - pad) / (uy1 - uy0))   # escala única
    out = []
    for f in frames:
        crop = f.crop((ux0, uy0, ux1, uy1))                                      # mesma janela em todos
        crop = crop.resize((round(crop.width * scale), round(crop.height * scale)), Image.LANCZOS)
        canvas = Image.new('RGBA', (FRAME, FRAME), (0, 0, 0, 0))
        canvas.paste(crop, ((FRAME - crop.width) // 2, FRAME - pad - crop.height), crop)  # âncora base-centro
        out.append(canvas)
    if lock_first:
        out[0] = out[0].copy()   # a semente é o quadro 0 pela mesma transformação: idêntico por construção
    return out

def preview(frames, path):
    cols = N
    sheet = Image.new('RGBA', (FRAME * cols, FRAME + 24), (24, 26, 30, 255))
    d = ImageDraw.Draw(sheet)
    for y in range(0, FRAME, 16):
        for x in range(0, FRAME * cols, 16):
            if ((x // 16) + (y // 16)) % 2 == 0: d.rectangle([x, y, x + 15, y + 15], fill=(38, 41, 46, 255))
    for i, f in enumerate(frames):
        sheet.alpha_composite(f, (i * FRAME, 0)); d.text((i * FRAME + 6, FRAME + 6), f'quadro {i + 1}', fill=(210, 214, 220, 255))
        d.line([(i * FRAME, 0), (i * FRAME, FRAME)], fill=(70, 74, 80, 255))
    sheet.convert('RGB').save(path)

if __name__ == '__main__':
    raw = render_raw(); raw.save('/tmp/dealer-raw.png')
    frames = normalize(raw)
    strip = Image.new('RGBA', (FRAME * N, FRAME), (0, 0, 0, 0))
    for i, f in enumerate(frames): strip.paste(f, (i * FRAME, 0))
    strip.save(f'{OUT}/dealer-strip.png', optimize=True)
    frames[0].save(f'{OUT}/dealer-idle.png', optimize=True)
    preview(frames, f'{PREVIEW}/dealer_folha_quadros.png')
    # verificações de qualidade da skill: escala estável e base alinhada
    bs = [bbox(f) for f in frames]
    print('quadros', N, 'tamanho', FRAME, '| base (y) por quadro:', [b[3] for b in bs], '| alturas:', [b[3]-b[1] for b in bs])
