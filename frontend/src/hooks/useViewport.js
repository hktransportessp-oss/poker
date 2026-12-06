import { useState, useEffect, useRef } from 'react';

/**
 * Mede a área realmente visível do navegador (inclusive no iPhone, onde a barra
 * de endereço e o teclado mudam a altura) e as áreas seguras (notch / barra home).
 *
 * Também grava as variáveis CSS --vv-top e --vvh, usadas pela mesa para ocupar
 * exatamente a área visível.
 */
function readSafeAreas() {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;' +
    'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const r = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
  probe.remove();
  return r;
}

function isTextField(el) {
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export function useViewport() {
  const [vp, setVp] = useState(() => ({
    width: window.innerWidth,
    height: window.visualViewport?.height ?? window.innerHeight,
    top: window.visualViewport?.offsetTop ?? 0,
    stableHeight: window.innerHeight,
    keyboardOpen: false,
    safe: { top: 0, right: 0, bottom: 0, left: 0 },
  }));
  const stableRef = useRef({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    const update = () => {
      const vv = window.visualViewport;
      const width = Math.round(vv?.width ?? window.innerWidth);
      const height = Math.round(vv?.height ?? window.innerHeight);
      const top = Math.round(vv?.offsetTop ?? 0);
      const st = stableRef.current;
      // Largura mudou (girou o aparelho) → recomeça a referência de altura estável.
      if (Math.abs(width - st.w) > 40) { st.w = width; st.h = height; }
      const shrunk = height < st.h - 120;
      const keyboardOpen = shrunk && isTextField(document.activeElement);
      if (!keyboardOpen) st.h = height;
      document.documentElement.style.setProperty('--vvh', `${height}px`);
      document.documentElement.style.setProperty('--vv-top', `${top}px`);
      setVp({ width, height, top, stableHeight: st.h, keyboardOpen, safe: readSafeAreas() });
    };
    update();
    const vv = window.visualViewport;
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);

  return vp;
}

/**
 * Calcula o desenho da mesa para a área visível.
 * Em telas pequenas (celular) os assentos ficam compactos e distribuídos numa elipse
 * que cabe entre a barra superior e a barra de ações.
 * Em telas grandes retorna { mobile: false } e a mesa usa o desenho original.
 */
export function computeStageLayout(vp, seatCount) {
  const W = vp.width;
  const H = vp.stableHeight;
  const mobile = W < 768 || (H < 520 && W < 1000);
  if (!mobile) return { mobile: false };

  const landscape = W > H;
  // Retrato: cabeçalho (logo + barra) em cima e grade 2x2 de ações embaixo.
  // Paisagem (celular deitado): reserva menor, ações em uma linha.
  const headerH = landscape ? 48 : 120;
  const controlsH = landscape ? 70 : 142;
  const topReserve = Math.max(vp.safe.top, 0) + headerH;
  const bottomReserve = Math.max(vp.safe.bottom, 0) + controlsH;
  const padX = 4 + Math.max(vp.safe.left, vp.safe.right, 0);
  const areaH = Math.max(H - topReserve - bottomReserve, 200);
  const areaW = W - padX * 2;
  const cx = W / 2;
  const cy = topReserve + areaH / 2;

  const n = Math.max(seatCount, 2);
  // Assento = cartas (parte atrás da placa) + placa com nome e fichas.
  const baseSeatW = landscape ? 96 : n > 6 ? 84 : n > 4 ? 94 : 100;
  const dims = (sw) => {
    const cw = Math.max(18, Math.round((sw - 18) / 2));
    const ch = Math.round(cw * 1.4);
    return { cw, ch, sh: Math.round(ch * 0.72) + 44 };
  };
  // Cartas do jogador local: maiores, num leque acima da placa.
  const selfScale = landscape ? 1 : 1.3;
  const place = (sw) => {
    const d = dims(sw);
    const selfExtra = Math.round(d.ch * selfScale * 0.72) + 44 - d.sh;
    const rx = Math.max(areaW / 2 - sw / 2 - 2, 40);
    const ry = Math.max(areaH / 2 - (d.sh + selfExtra) / 2, 40);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * 2 * Math.PI + Math.PI / 2;
      pts.push([rx * Math.cos(ang), ry * Math.sin(ang)]);
    }
    return { d, rx, ry, pts };
  };
  const fits = (sw) => {
    const { d, pts } = place(sw);
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++)
        if (Math.abs(pts[i][0] - pts[j][0]) < sw + 2 && Math.abs(pts[i][1] - pts[j][1]) < d.sh + 2) return false;
    return true;
  };
  let seatW = Math.round(Math.min(baseSeatW, Math.max(56, areaW * 0.3)));
  while (seatW > 54 && !fits(seatW)) seatW -= 2;
  const { d, rx, ry, pts } = place(seatW);
  const cardW = d.cw;
  const cardH = d.ch;
  const seatH = d.sh;

  // Mesa oval vertical: a borda passa por baixo das placas dos assentos.
  const a = Math.min(rx + seatW * 0.32, areaW / 2);
  const b = ry;

  // Cinco cartas comunitárias sempre cabem dentro do oval.
  const commGap = 3;
  // Se algum assento fica na altura das cartas (laterais), as cinco cartas usam só o vão entre eles.
  const sideSeat = pts.some(([x, y]) => Math.abs(y) < ry * 0.45 && Math.abs(x) > rx * 0.5);
  const inner = sideSeat ? areaW - 2 * seatW - 8 : a * 2 * 0.86;
  const commW = Math.max(18, Math.min(46, Math.floor((inner - commGap * 4) / 5)));
  const commH = Math.round(commW * 1.4);

  return { mobile: true, W, H, cx, cy, rx, ry, a, b, seatW, seatH, cardW, cardH, selfScale, commW, commH, commGap, topReserve, bottomReserve, headerH, controlsH, landscape };
}
