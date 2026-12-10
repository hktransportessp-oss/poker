// Notificações push: compatibilidade, permissão (sempre pedida num toque do jogador) e assinatura no servidor.
import { API_BASE } from '../constants.js';
import { platform, isStandalone, installId } from './device.js';

const post = (path, body) => fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ token: localStorage.getItem('pokerToken') || undefined, ...body }) }).then((r) => r.json());

const b64ToBytes = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** 'unsupported' | 'needs-install' (iPhone fora do app instalado) | 'blocked' | 'off' | 'on' | 'server-off' */
export async function pushStatus() {
  // iPhone/iPad só recebem push no app instalado na Tela de Início (iOS 16.4+)
  if (platform() === 'ios' && !isStandalone()) return 'needs-install';
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  const cfg = await post('push/config', { endpoint: sub?.endpoint }).catch(() => ({ enabled: false }));
  if (!cfg.enabled) return 'server-off';
  if (Notification.permission === 'granted' && sub && cfg.status === 'active') return 'on';
  return 'off';
}

/** Chamar só a partir de um toque do jogador. */
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const cfg = await post('push/config', {});
  if (!cfg.enabled) return 'server-off';
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.publicKey) });
  const r = await post('push/subscribe', { subscription: sub.toJSON(), installId: installId(), platform: platform() });
  return r.ok ? 'on' : 'off';
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await post('push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  return 'off';
}

/** Depois do login, liga a assinatura já existente à conta (sem pedir permissão de novo). */
export async function relinkPush() {
  if (!('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) post('push/subscribe', { subscription: sub.toJSON(), installId: installId(), platform: platform() }).catch(() => {});
}

export const getPromo = () => post('me/notification-prefs', {}).then((r) => r.promo).catch(() => null);
export const setPromo = (promo) => post('me/notification-prefs', { promo });
