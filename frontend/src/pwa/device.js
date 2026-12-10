// Plataforma, modo instalado e o id aleatório do app instalado (sem fingerprinting: só um número guardado no próprio app).
export function platform() {
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  // iPadOS se apresenta como Mac: tela de toque com Safari de Mac é iPad
  if (/iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return 'other';
}
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
export const isIos = () => platform() === 'ios';

const KEY = 'pokerInstallId';
export function installId() {
  let id = null;
  try { id = localStorage.getItem(KEY); } catch { /* armazenamento bloqueado */ }
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    const b = new Uint8Array(18); crypto.getRandomValues(b);
    id = `app_${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
    try { localStorage.setItem(KEY, id); } catch { /* fica só nesta sessão */ }
  }
  return id;
}
