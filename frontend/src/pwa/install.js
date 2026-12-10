// Instalação do app: guarda o convite do Android, conta a instalação no servidor e avisa a interface.
import { API_BASE } from '../constants.js';
import { platform, isStandalone, installId } from './device.js';

let deferred = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(state()));
export const state = () => ({ canPrompt: !!deferred, standalone: isStandalone(), platform: platform(), installed: !!localStorage.getItem('pokerInstalledAt') });
export function onInstallState(fn) { listeners.add(fn); fn(state()); return () => listeners.delete(fn); }

/** Conta no servidor. Só chamado no evento de instalação ou abrindo instalado; o mesmo id nunca duplica. */
export function reportSeen(source) {
  const token = localStorage.getItem('pokerToken') || undefined;
  return fetch(`${API_BASE}/api/pwa/seen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ installId: installId(), platform: platform(), source, token }) }).catch(() => {});
}

/** Abertura instalada: no máximo um aviso por hora (e sempre logo depois do login, para ligar a conta). */
export function reportStandaloneOpen({ force = false } = {}) {
  if (!isStandalone()) return;
  const last = Number(localStorage.getItem('pokerInstallSeenAt') || 0);
  if (!force && Date.now() - last < 3600_000) return;
  localStorage.setItem('pokerInstallSeenAt', String(Date.now()));
  reportSeen('standalone');
}

export async function promptInstall() {
  if (!deferred) return 'unavailable';
  deferred.prompt();
  const choice = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
  deferred = null; emit();
  return choice.outcome;
}

export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; emit(); });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    localStorage.setItem('pokerInstalledAt', String(Date.now()));
    reportSeen('appinstalled');
    emit();
  });
  reportStandaloneOpen();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reportStandaloneOpen(); });
}
