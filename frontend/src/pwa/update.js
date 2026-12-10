// Service worker e atualização do app. A versão nova só é aplicada num momento seguro: fora da mesa
// (nunca no meio de uma mão) — ao trocar de tela ou quando o app vai para o segundo plano.
import { registerSW } from 'virtual:pwa-register';

let updateSW = null;
let pending = false;
const listeners = new Set();
export const onUpdateReady = (fn) => { listeners.add(fn); fn(pending); return () => listeners.delete(fn); };
const safeNow = () => !window.location.pathname.startsWith('/game/');

export function applyUpdateIfSafe() {
  if (pending && updateSW && safeNow()) { pending = false; updateSW(true); }
}

export function initServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() { pending = true; listeners.forEach((fn) => fn(true)); },
    onRegisteredSW(_url, reg) {
      // procura versão nova de hora em hora e ao voltar para o app
      if (!reg) return;
      setInterval(() => reg.update().catch(() => {}), 3600_000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    },
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') applyUpdateIfSafe(); });
  // o service worker avisa quando chega push (para atualizar a caixa de mensagens)
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'push-received') window.dispatchEvent(new CustomEvent('submundo:inbox'));
  });
}
