// Acessibilidade: tamanho do texto, alto contraste, menos movimento e avisos para leitor de tela.
// Fica salvo neste aparelho. O tamanho do texto vale no app todo; na mesa fica limitado a 125% para as cartas e
// os lugares não se sobreporem (a mesa já tem as próprias opções de leitura nas cartas).
const KEY = 'pokerA11y';
export const TEXT_SCALES = [100, 125, 150, 200];
const DEFAULTS = { textScale: 100, highContrast: false, reduceMotion: false, announce: true };

export function loadA11y() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
export function saveA11y(patch) {
  const next = { ...loadA11y(), ...patch };
  if (!TEXT_SCALES.includes(next.textScale)) next.textScale = 100;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* sem armazenamento: vale só agora */ }
  applyA11y();
  window.dispatchEvent(new CustomEvent('submundo:a11y', { detail: next }));
  return next;
}

export function applyA11y(pathname = window.location.pathname) {
  const a = loadA11y();
  const html = document.documentElement;
  const atTable = pathname.startsWith('/game/');
  const scale = atTable ? Math.min(a.textScale, 125) : a.textScale;
  html.style.fontSize = scale === 100 ? '' : `${scale}%`;
  html.classList.toggle('a11y-contrast', !!a.highContrast);
  html.classList.toggle('a11y-reduce-motion', !!a.reduceMotion);
}
