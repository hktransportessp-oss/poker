// Service worker do Submundo Poker (estratégia injectManifest do vite-plugin-pwa).
// Guarda só o app (HTML, JS, CSS, ícones e imagens públicas). Nada de /api, sessão, carteira, painel ou mesa:
// isso sempre vem do servidor. Sem conexão, o app abre e mostra "Reconectando".
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

self.__WB_DISABLE_DEV_LOGS = true;
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//, /^\/ws/, /^\/socket/, /\.[a-z0-9]+$/i] }));

self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

// Só rotas internas do próprio app
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') ? u : '/');
const report = (d, kind) => (d ? fetch('/api/push/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ d, kind }) }).catch(() => {}) : Promise.resolve());

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Submundo Poker', body: event.data?.text() || '' }; }
  const title = data.title || 'Submundo Poker';
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body: data.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', lang: 'pt-BR',
      tag: data.campaign ? `campanha-${data.campaign}` : undefined, data: { url: safeUrl(data.url), d: data.d },
    }),
    report(data.d, 'displayed'),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => list.forEach((c) => c.postMessage({ type: 'push-received' }))),
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url, d } = event.notification.data || {};
  const target = new URL(safeUrl(url), self.location.origin).href;
  event.waitUntil(Promise.all([
    report(d, 'clicked'),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) {
        // não troca de tela no meio de uma mão: só traz o app para a frente
        if (!new URL(open.url).pathname.startsWith('/game/')) await open.navigate(target).catch(() => {});
        return open.focus();
      }
      return self.clients.openWindow(target);
    }),
  ]));
});
